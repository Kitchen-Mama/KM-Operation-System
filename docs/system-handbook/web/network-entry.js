import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {SVGLoader} from 'three/addons/loaders/SVGLoader.js';
import {geoEquirectangular,geoPath,geoCentroid} from 'd3-geo';
import geography from './data/geography.json';

(function(){
  'use strict';
  const $=id=>document.getElementById(id),data=window.KMNetwork,M=window.KMNetworkModel,host=$('atlas-stage');
  const countryMeshes=new Map(),regionMeshes=new Map(),knownRegions=new Map(geography.regions.features.map(f=>[f.properties.code,f]));
  const isoById=new Map(Object.entries(M.countries).filter(([,v])=>v.id).map(([k,v])=>[v.id,k]));
  const countryNames=new Map(Object.entries(M.countries).map(([k,v])=>[k,v.name]));
  const countryFeatures=new Map(),labelNodes=new Map(),raycaster=new THREE.Raycaster(),pointer=new THREE.Vector2();
  const projection=geoEquirectangular().scale(180/Math.PI).translate([0,0]).reflectY(true),path=geoPath(projection),loader=new SVGLoader();
  let renderer,scene,camera,controls,observer,frame=0,lastTick=0,down=null,hover=null,failed=false,country='',subdivision='',company='',kind='all',selected=null;
  const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
  function icon(name){const i=el('i');i.dataset.lucide=name;return i;}
  function icons(){window.lucide?.createIcons();}
  function scope(){return{country,subdivision,company,kind};}
  function scopeName(){return[subdivision?knownRegions.get(subdivision)?.properties.name:countryNames.get(country),company].filter(Boolean).join(' / ')||'Global';}
  function entityMode(e){return e.kind==='site'?M.fulfillment(e.fulfillment):e.kind==='factory'?'Factory · New供給':'3PL · 履約映射待核對';}
  function rows(){return M.filter(data,scope());}
  function readOnlyDescription(e){
    const box=$('atlas-entity-focus');box.replaceChildren();box.hidden=!e;if(!e)return;
    box.append(el('h3',e.name));const dl=el('dl');
    for(const[k,v]of [['公司',e.company],['國家／區域',countryNames.get(e.country)||e.country],['州省',e.kind==='site'?'僅國家層級，未指定州省':e.state||'未提供'],['履約模式',e.kind==='site'?M.fulfillment(e.fulfillment):'依服務站點／供給資格，未由名稱推定'],['主檔分類',e.kind==='site'?'Marketplace':e.type],['資料範圍',e.kind==='site'?'市場範圍，非設施地址':'主檔行政區，非街道座標']])dl.append(el('dt',k),el('dd',v));
    box.append(dl);
  }
  function renderList(){
    const all=M.filter(data,{country,subdivision,company}),counts=M.counts(all),list=$('atlas-entities');
    $('atlas-scope-title').textContent=scopeName();$('atlas-breadcrumb').textContent=['Global',countryNames.get(country),subdivision&&knownRegions.get(subdivision)?.properties.name].filter(Boolean).join(' / ');
    for(const k of ['site','warehouse','factory'])$('atlas-'+k+'-count').textContent=String(counts[k]);
    document.querySelectorAll('[data-kind]').forEach(b=>{if(b.getAttribute('role')==='tab')b.setAttribute('aria-selected',String(b.dataset.kind===kind));});
    $('atlas-scope-note').textContent=country==='EU'?'EU沿用主檔規劃範圍；未推定分國Listing或州省。':subdivision?'站點仍列為全國市場；海外倉／工廠只列此行政區主檔。':'國家、公司及主檔履約設定；未接即時庫存或健康度。';
    list.replaceChildren();let group='';
    const records=rows().sort((a,b)=>(a.country+a.company+a.kind).localeCompare(b.country+b.company+b.kind));
    for(const e of records){
      const key=e.country+' / '+e.company;if(key!==group){group=key;list.append(el('h3',(countryNames.get(e.country)||e.country)+' / '+e.company,'entity-group'));}
      const b=el('button',undefined,'entity-row');b.type='button';b.dataset.entity=e.key;b.dataset.kind=e.kind;b.setAttribute('aria-label',e.name+' '+e.company+' '+e.country);
      const symbol=el('span',undefined,'entity-symbol');symbol.append(icon(e.kind==='site'?'store':e.kind==='factory'?'factory':'warehouse'));
      const content=el('span',undefined,'entity-content');content.append(el('span',e.name,'entity-name'),el('span',e.kind==='site'?'國家／區域市場 · '+e.country:(e.state||'州省未提供')+' · '+e.country,'entity-meta'),el('span',entityMode(e),'entity-mode'));
      b.append(symbol,content,icon('chevron-right'));b.addEventListener('click',()=>{selected=e;if(e.kind==='site')setScope(e.country,'',e);else setScope(e.country,knownRegions.has(e.subdivision)?e.subdivision:'',e);});list.append(b);
    }
    if(!records.length)list.append(el('p','此範圍沒有對應的主檔紀錄。','atlas-empty'));
    readOnlyDescription(selected);icons();updateAppearance();updateMarkers();
  }
  function options(){
    const select=$('atlas-country'),value=country;select.replaceChildren(el('option','Global'));select.firstChild.value='';
    const registered=[...new Set(M.entities(data).map(e=>e.country))];for(const code of registered){const o=el('option',code+' · '+(countryNames.get(code)||code));o.value=code;select.append(o);}
    if(value&&!registered.includes(value)){const o=el('option',countryNames.get(value)||value);o.value=value;select.append(o);}select.value=value;
    const regions=geography.regions.features.filter(f=>f.properties.country===country).sort((a,b)=>a.properties.name.localeCompare(b.properties.name));
    const states=$('atlas-state');states.replaceChildren(el('option','全部州省／行政區'));states.firstChild.value='';for(const f of regions){const o=el('option',f.properties.name);o.value=f.properties.code;states.append(o);}states.value=subdivision;states.disabled=!regions.length;
  }
  function makeMesh(f,depth){
    const d=path(f);if(!d)return null;
    const xml=document.implementation.createDocument('http://www.w3.org/2000/svg','svg',null),node=xml.createElementNS('http://www.w3.org/2000/svg','path');node.setAttribute('d',d);xml.documentElement.append(node);
    const parsed=loader.parse(new XMLSerializer().serializeToString(xml)),shapes=parsed.paths.flatMap(p=>SVGLoader.createShapes(p));if(!shapes.length)return null;
    const geometry=new THREE.ExtrudeGeometry(shapes,{depth,bevelEnabled:false,curveSegments:1,steps:1});geometry.rotateX(-Math.PI/2);
    const mesh=new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({color:'#d3e2e6',roughness:0.8,metalness:0,side:THREE.DoubleSide}));
    const edge=new THREE.LineSegments(new THREE.EdgesGeometry(geometry,35),new THREE.LineBasicMaterial({color:'#7fa2b0',transparent:true,opacity:0.55}));mesh.add(edge);return mesh;
  }
  function ensureRegions(){
    if(!scene)return;
    for(const f of geography.regions.features.filter(f=>f.properties.country===country)){
      if(regionMeshes.has(f.properties.code))continue;
      const mesh=makeMesh(f,0.33);if(!mesh)continue;mesh.userData={country,subdivision:f.properties.code};mesh.position.y=0.8;scene.add(mesh);regionMeshes.set(f.properties.code,mesh);
    }
  }
  function updateAppearance(){
    if(!scene)return;
    const visible=M.filter(data,{company});
    countryMeshes.forEach((mesh,code)=>{const records=visible.filter(e=>e.country===code),has=records.length>0;mesh.material.color.set(code===country?'#acdace':has?'#9fcabd':'#d3e2e6');mesh.position.y=has?0.3:0;mesh.children[0].material.opacity=code===country?0.9:0.5;});
    regionMeshes.forEach((mesh,code)=>{mesh.visible=mesh.userData.country===country;if(!mesh.visible)return;const has=visible.some(e=>e.kind!=='site'&&e.subdivision===code);mesh.material.color.set(code===subdivision?'#2c9b86':has?'#82b9d5':'#dbe8e8');mesh.position.y=code===subdivision?1.25:0.8;});
  }
  function pointForCountry(code){
    if(code==='EU')return[12,50];if(code==='US')return[-99,38];const f=countryFeatures.get(code);return f?geoCentroid(f):null;
  }
  function addMarker(id,text,small,point,action,isState=false){
    let b=labelNodes.get(id);if(!b){b=el('button',undefined,'atlas-marker'+(isState?' is-state':''));b.type='button';b.addEventListener('click',action);$('atlas-labels').append(b);labelNodes.set(id,b);}b.replaceChildren(el('strong',text),el('small',small));b.hidden=false;b._point=new THREE.Vector3(point[0],2,-point[1]);
  }
  function updateMarkers(){
    labelNodes.forEach(b=>b.hidden=true);
    const visible=M.filter(data,{company,kind});
    if(!country){
      for(const code of [...new Set(visible.map(e=>e.country))]){const p=pointForCountry(code);if(!p)continue;const items=visible.filter(e=>e.country===code),c=M.counts(items),groups=[...new Set(items.map(e=>e.company))].join(' · ');addMarker('c-'+code,(countryNames.get(code)||code)+' '+(c.site?' '+c.site+'站':''),groups+(c.warehouse?' / '+c.warehouse+'倉':'')+(c.factory?' / '+c.factory+'工廠':''),p,()=>setScope(code));}
    }else{
      for(const code of [...new Set(visible.filter(e=>e.country===country&&e.kind!=='site'&&knownRegions.has(e.subdivision)).map(e=>e.subdivision))]){const f=knownRegions.get(code),n=visible.filter(e=>e.subdivision===code).length;addMarker('r-'+code,f.properties.name,n+' 個倉庫／工廠主檔',geoCentroid(f),()=>setScope(country,code),true);}
    }
  }
  function positionMarkers(){
    if(!camera)return;const w=host.clientWidth,h=host.clientHeight,occupied=[];
    labelNodes.forEach(b=>{if(b.hidden||!b._point)return;const p=b._point.clone().project(camera);if(p.z<-1||p.z>1||Math.abs(p.x)>1.15||Math.abs(p.y)>1.15){b.style.visibility='hidden';return;}b.style.visibility='visible';const bw=b.offsetWidth,bh=b.offsetHeight,baseX=(p.x+1)*w/2,baseY=(1-p.y)*h/2;let placed=null;b.dataset.anchorX=String(baseX);b.dataset.anchorY=String(baseY);
      const candidates=w<500&&!country?[bw/2+6,w/2,w-bw/2-6].flatMap(x=>{const ys=[];for(let y=bh+48;y<=h-110;y+=bh+8)ys.push({x,y});return ys;}).sort((a,b)=>(a.x-baseX)**2+(a.y-baseY)**2-((b.x-baseX)**2+(b.y-baseY)**2)):[[0,0],[0,-55],[0,55],[0,-110],[0,110],[90,-30],[-90,-30],[90,55],[-90,55],[0,-165],[0,165],[160,0],[-160,0]].map(([dx,dy])=>({x:Math.max(bw/2+6,Math.min(w-bw/2-6,baseX+dx)),y:Math.max(bh+48,Math.min(h-110,baseY+dy))}));
      for(const {x,y}of candidates){const rect={l:x-bw/2-4,r:x+bw/2+4,t:y-bh-4,b:y+4};if(!occupied.some(q=>rect.l<q.r&&rect.r>q.l&&rect.t<q.b&&rect.b>q.t)){placed={x,y,rect};break;}}
      if(!placed){b.style.visibility='hidden';return;}occupied.push(placed.rect);b.style.left=placed.x+'px';b.style.top=placed.y+'px';
    });
  }
  function fit(){
    if(!camera)return;let box;
    if(subdivision&&regionMeshes.has(subdivision))box=new THREE.Box3().setFromObject(regionMeshes.get(subdivision));
    else if(country==='US')box=new THREE.Box3(new THREE.Vector3(-129,0,-51),new THREE.Vector3(-64,1,-23));
    else if(country==='EU')box=new THREE.Box3(new THREE.Vector3(-14,0,-65),new THREE.Vector3(34,1,-35));
    else if(country&&countryMeshes.has(country))box=new THREE.Box3().setFromObject(countryMeshes.get(country));
    else box=new THREE.Box3(new THREE.Vector3(-180,0,-82),new THREE.Vector3(180,1,60));
    const center=box.getCenter(new THREE.Vector3()),size=box.getSize(new THREE.Vector3()),aspect=host.clientWidth/host.clientHeight,span=Math.max(size.x/aspect,size.z*1.1,2)*1.2;
    camera.left=-span*aspect/2;camera.right=span*aspect/2;camera.top=span/2;camera.bottom=-span/2;camera.zoom=1;camera.position.copy(center).add(new THREE.Vector3(0,180,120));controls.target.copy(center);camera.lookAt(center);camera.updateProjectionMatrix();controls.update();
  }
  function setScope(nextCountry='',nextState='',entity=null){country=nextCountry;subdivision=nextState;selected=entity;options();ensureRegions();renderList();fit();$('atlas-stage').dataset.country=country;$('atlas-stage').dataset.subdivision=subdivision;}
  function resize(){if(!renderer)return;renderer.setSize(host.clientWidth,host.clientHeight,false);fit();}
  function hit(e){if(!renderer)return null;const r=renderer.domElement.getBoundingClientRect();pointer.set((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1);raycaster.setFromCamera(pointer,camera);return raycaster.intersectObjects([...regionMeshes.values(),...countryMeshes.values()].filter(m=>m.visible),false)[0]?.object||null;}
  function render(now){if(failed||document.hidden)return;controls.update();renderer.render(scene,camera);positionMarkers();if(now-lastTick>300){host.dataset.frame=String(Number(host.dataset.frame||0)+1);lastTick=now;}frame=requestAnimationFrame(render);}
  function initialize(){
    try{
      renderer=new THREE.WebGLRenderer({antialias:true,alpha:false,preserveDrawingBuffer:true});renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.5));renderer.setClearColor('#eaf2f5');renderer.outputColorSpace=THREE.SRGBColorSpace;
      renderer.domElement.setAttribute('aria-label','Global Marketplace & Warehouse 2.5D世界地圖');renderer.domElement.tabIndex=0;host.prepend(renderer.domElement);
      scene=new THREE.Scene();camera=new THREE.OrthographicCamera(-180,180,100,-100,0.1,1500);controls=new OrbitControls(camera,renderer.domElement);controls.enableRotate=false;controls.enableDamping=!matchMedia('(prefers-reduced-motion: reduce)').matches;controls.minZoom=0.5;controls.maxZoom=30;controls.mouseButtons={LEFT:THREE.MOUSE.PAN,MIDDLE:THREE.MOUSE.DOLLY,RIGHT:THREE.MOUSE.PAN};controls.touches={ONE:THREE.TOUCH.PAN,TWO:THREE.TOUCH.DOLLY_PAN};
      scene.add(new THREE.HemisphereLight('#ffffff','#7297a3',2.7));const sun=new THREE.DirectionalLight('#ffffff',2.1);sun.position.set(-80,160,60);scene.add(sun);
      for(const f of geography.countries.features){if(String(f.id).padStart(3,'0')==='010')continue;const code=isoById.get(String(f.id).padStart(3,'0'))||'country-'+f.id;countryNames.set(code,countryNames.get(code)||f.properties.name);countryFeatures.set(code,f);const mesh=makeMesh(f,0.65);if(!mesh)continue;mesh.userData={country:code};scene.add(mesh);countryMeshes.set(code,mesh);}
      renderer.domElement.addEventListener('pointerdown',e=>{down=e.button===0?{x:e.clientX,y:e.clientY}:null;});
      renderer.domElement.addEventListener('pointermove',e=>{hover=hit(e);renderer.domElement.style.cursor=hover?'pointer':'grab';});
      renderer.domElement.addEventListener('pointerup',e=>{if(down&&Math.hypot(e.clientX-down.x,e.clientY-down.y)<6){const obj=hit(e);if(obj)setScope(obj.userData.country,obj.userData.subdivision||'');}down=null;});
      renderer.domElement.addEventListener('pointercancel',()=>down=null);
      renderer.domElement.addEventListener('keydown',e=>{if(['+','=','-','Home'].includes(e.key)){e.preventDefault();if(e.key==='Home')setScope();else zoom(e.key==='-'?0.8:1.25);}});
      observer=new ResizeObserver(resize);observer.observe(host);resize();$('atlas-map-status').textContent='2.5D World / '+geography.version;$('atlas-map-status').dataset.ready='true';frame=requestAnimationFrame(render);
    }catch(e){failed=true;renderer?.dispose();$('atlas-error').hidden=false;$('atlas-error').textContent='此裝置無法顯示2.5D地圖；國家／州省選單與主檔清單仍可使用。';}
  }
  function zoom(scale){if(camera){camera.zoom=Math.max(0.5,Math.min(30,camera.zoom*scale));camera.updateProjectionMatrix();}}
  const total=M.counts(M.entities(data));$('atlas-total').textContent=total.site+' 個站點 / '+total.warehouse+' 個海外倉 / '+total.factory+' 個工廠';
  $('atlas-country').addEventListener('change',e=>setScope(e.target.value));$('atlas-state').addEventListener('change',e=>setScope(country,e.target.value));$('atlas-company').addEventListener('change',e=>{company=e.target.value;selected=null;renderList();});
  document.querySelectorAll('[data-kind]').forEach(b=>b.addEventListener('click',()=>{kind=b.dataset.kind;selected=null;renderList();}));$('atlas-reset').addEventListener('click',()=>setScope());$('atlas-plus').addEventListener('click',()=>zoom(1.25));$('atlas-minus').addEventListener('click',()=>zoom(0.8));
  document.addEventListener('visibilitychange',()=>{cancelAnimationFrame(frame);if(!document.hidden&&renderer&&!failed)frame=requestAnimationFrame(render);});
  window.addEventListener('pagehide',e=>{cancelAnimationFrame(frame);if(e.persisted)return;observer?.disconnect();controls?.dispose();scene?.traverse(obj=>{obj.geometry?.dispose();if(obj.material)(Array.isArray(obj.material)?obj.material:[obj.material]).forEach(m=>m.dispose());});renderer?.dispose();});
  window.addEventListener('pageshow',e=>{if(e.persisted&&renderer&&!failed){resize();cancelAnimationFrame(frame);frame=requestAnimationFrame(render);}});
  options();renderList();initialize();updateAppearance();updateMarkers();icons();
})();
