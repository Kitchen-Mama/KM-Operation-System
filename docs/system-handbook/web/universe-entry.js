import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
import {createGalaxy,galaxyRadius} from './universe-galaxy.js';

(function(){
  'use strict';
  const $=id=>document.getElementById(id),data=window.KMArchitecture,model=window.KMUniverseModel;
  const map=new Map(data.nodes.map(n=>[n.id,n])),layout=model.build(data),statusNames={confirmed:'已定規則',current:'現況',pending:'待核對',future:'未來擴充'};
  const host=$('universe-stage'),labels=$('universe-labels'),details=$('universe-details');
  let renderer,scene,camera,controls,observer,galaxy,frame=0,active=false,selected=data.rootId,domain='',pointerDown=null,hovered=null,lastTime=0,failed=false;
  let tween=null,overview=true,focusRadius=0,stageWidth=0,stageHeight=0;
  const meshes=new Map(),lines=[],labelMap=new Map(),expandedChildren=new Set(),raycaster=new THREE.Raycaster(),pointer=new THREE.Vector2();
  const motion=matchMedia('(prefers-reduced-motion: reduce)'),overviewDirection=new THREE.Vector3(0.75,1.05,1.2).normalize();
  function element(tag,text,cls){const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(cls)el.className=cls;return el;}
  function icon(name){const el=element('i');el.dataset.lucide=name;return el;}
  function icons(){if(window.lucide)window.lucide.createIcons({attrs:{'aria-hidden':'true'}});}
  function fail(message){$('universe-error').textContent=message;$('universe-error').hidden=false;$('universe-error').setAttribute('role','alert');}
  function inDomain(item){return !domain||item.id===data.rootId||item.domain===domain;}
  function visible(item){
    if(!inDomain(item))return false;
    if(item.primary||item.id===data.rootId||item.id===selected||map.get(item.id).parent===selected)return true;
    let node=map.get(selected);while(node){if(node.id===item.id)return true;node=map.get(node.parent);}return false;
  }
  function nodeButton(id,glyph){
    const button=element('button');button.type='button';button.dataset.node=id;
    button.append(icon(glyph),element('span',map.get(id).label));button.addEventListener('click',()=>{select(id);details.querySelector('h2').focus();});return button;
  }
  function childList(branches){
    const list=element('ul',undefined,'universe-children');
    branches.forEach(branch=>{
      const item=element('li'),row=element('div',undefined,'universe-child-row');
      row.append(nodeButton(branch.id,branch.children.length?'folder-tree':'circle-dot'));item.append(row);
      if(branch.children.length){
        const descendants=childList(branch.children),toggle=element('button',undefined,'universe-child-toggle');
        descendants.id='universe-children-'+branch.id;toggle.type='button';toggle.append(icon('chevron-right'));toggle.setAttribute('aria-controls',descendants.id);
        function update(open){
          descendants.hidden=!open;toggle.setAttribute('aria-expanded',String(open));
          toggle.title=(open?'收合 ':'展開 ')+map.get(branch.id).label;toggle.setAttribute('aria-label',toggle.title);
        }
        toggle.addEventListener('click',()=>{const open=descendants.hidden;if(open)expandedChildren.add(branch.id);else expandedChildren.delete(branch.id);update(open);});
        update(expandedChildren.has(branch.id));row.append(toggle);item.append(descendants);
      }
      list.append(item);
    });return list;
  }
  function relationGroup(title,contents){
    const nav=element('nav',undefined,'universe-relations');nav.setAttribute('aria-label',title);
    nav.append(element('h3',title),...contents);details.append(nav);
  }
  function paintDetails(){
    const node=map.get(selected),heading=element('h2',node.label);
    heading.tabIndex=-1;
    const content=window.KMNodeDetails.render(node,data.sources);
    details.replaceChildren(element('p',statusNames[node.status],'universe-status '+node.status),heading,content.firstChild);
    const children=layout.childTree(selected),crosslinks=layout.crosslinks(selected);
    if(children.length)relationGroup('下層項目',[childList(children)]);
    details.append(content);
    if(node.parent)relationGroup('上層項目',[nodeButton(node.parent,'corner-left-up')]);
    if(crosslinks.length)relationGroup('流程關聯',crosslinks.map(id=>nodeButton(id,'link-2')));
    const references=layout.referenceLinks(selected);
    if(references.length)relationGroup('規則／資料關聯',references.map(link=>{const button=nodeButton(link.id,'git-branch');if(link.name){button.dataset.relation=link.name;button.append(element('span',link.name,'relation-name'));}return button;}));
    if(selected==='source-coverage'){
      const groups=data.coverage.map(row=>{
        const group=element('div',undefined,'universe-coverage-row');
        group.append(element('p',row.cells.join('、')+' · '+row.summary));
        row.nodes.filter(id=>id!==selected).forEach(id=>group.append(nodeButton(id,'arrow-up-right')));return group;
      });
      relationGroup('原表逐列去向',groups);
    }
    const sources=element('details',undefined,'sources');sources.append(element('summary','來源與歷史'));node.sourceIds.forEach(id=>{const s=data.sources[id],a=element('a',s.label);a.href=s.href;a.target='_blank';a.rel='noopener';sources.append(a);});details.append(sources);
    const note=element('a','查看規則與新增筆記','command');note.href='index.html?node='+encodeURIComponent(selected);note.append(icon('arrow-up-right'));details.append(note);icons();
    $('universe-selection').textContent=node.label;$('universe-selection').dataset.node=selected;
    $('universe-node').value=selected;
    details.parentElement.scrollTop=0;
  }
  function updateAppearance(){
    host.dataset.visibleNodes=String(layout.nodes.filter(visible).length);
    const related=new Set(layout.related(selected));
    layout.nodes.forEach(item=>{
      const mesh=meshes.get(item.id),base=model.colors[item.domain],on=related.has(item.id),isSelected=item.id===selected;
      mesh.visible=visible(item);
      if(item.id===data.rootId){galaxy.stars.material.opacity=isSelected?0.92:0.7;return;}
      mesh.material.color.set(isSelected?base:on?'#f2f7f5':'#ffffff');
      mesh.material.emissive.set(isSelected?base:'#000000');mesh.material.emissiveIntensity=isSelected?0.12:0;
      mesh.material.opacity=selected===data.rootId||on?1:0.42;
      mesh.userData.edge.material.color.set(isSelected?base:on?base:'#bac6cb');
      mesh.userData.edge.material.opacity=selected===data.rootId||on?0.9:0.26;
    });
    lines.forEach(record=>{const from=meshes.get(record.edge.from),to=meshes.get(record.edge.to),on=related.has(record.edge.from)&&related.has(record.edge.to);record.line.visible=from.visible&&to.visible;record.line.material.opacity=on?0.8:record.edge.type==='workflow'?0.28:0.19;record.line.material.color.set(on?'#c54a5c':record.edge.type==='workflow'?'#397fbd':'#8f9fa8');});
  }
  function select(id,showOverview=false){
    if(!map.has(id))return;
    if(id==='global-marketplace-warehouse'&&!showOverview){location.href='network.html';return;}
    const d=layout.domainOf(id);if(domain&&d&&domain!==d){domain=d;$('universe-domain').value=d;populateNodes();}
    selected=id;paintDetails();
    if(renderer){updateAppearance();if(showOverview)fit(true);else focus(id);}
  }
  function populateNodes(){
    const option=id=>{const node=element('option',map.get(id).label);node.value=id;return node;},groups=[option(data.rootId)];
    for(const id of model.domains){if(domain&&id!==domain)continue;const group=element('optgroup');group.label=map.get(id).label;group.append(option(id));
      const append=(parent,depth)=>{for(const child of data.nodes.filter(n=>n.parent===parent)){const node=option(child.id);node.textContent=(depth?'  '.repeat(depth):'')+child.label;group.append(node);append(child.id,depth+1);}};
      append(id,0);groups.push(group);
    }
    $('universe-node').replaceChildren(...groups);
  }
  function setPose(target,position){
    controls.target.copy(target);camera.position.copy(position);controls.update();camera.updateMatrixWorld();
  }
  function rotate(enabled){
    if(controls)controls.autoRotate=enabled;
    const button=$('universe-rotate');button.setAttribute('aria-pressed',String(enabled));button.title=enabled?'暫停旋轉':'自動旋轉';button.setAttribute('aria-label',button.title);
  }
  function moveTo(target,position,animate){
    tween=null;
    if(!animate||motion.matches){setPose(target,position);return;}
    const damping=controls.enableDamping;
    controls.enableDamping=false;controls.update();controls.enableDamping=damping;
    tween={start:performance.now(),fromTarget:controls.target.clone(),fromPosition:camera.position.clone(),target,position};
  }
  function fit(animate){
    const box=new THREE.Box3();layout.nodes.filter(visible).forEach(n=>{
      const extent=n.id===data.rootId?new THREE.Vector3(galaxyRadius,0.8,galaxyRadius):new THREE.Vector3(1.7,0.55,1.3);
      const point=new THREE.Vector3(...n.position);box.expandByPoint(point.clone().add(extent));box.expandByPoint(point.sub(extent));
    });
    const center=box.getCenter(new THREE.Vector3()),size=box.getSize(new THREE.Vector3());
    const distance=Math.max(size.x,size.z,size.y)/2/Math.tan(THREE.MathUtils.degToRad(camera.fov/2))/Math.min(camera.aspect,1)*1.22;
    const probe=camera.clone();let fitted=distance;
    for(let pass=0;pass<3;pass++){
      probe.position.copy(center).addScaledVector(overviewDirection,fitted);probe.lookAt(center);probe.updateMatrixWorld();
      let extent=0;for(const x of [box.min.x,box.max.x])for(const y of [box.min.y,box.max.y])for(const z of [box.min.z,box.max.z]){const p=new THREE.Vector3(x,y,z).project(probe);extent=Math.max(extent,Math.abs(p.x),Math.abs(p.y));}
      if(extent<=0.87)break;fitted*=extent/0.87;
    }
    overview=true;focusRadius=0;
    if(animate)rotate(false);
    moveTo(center,center.clone().addScaledVector(overviewDirection,fitted),animate);
  }
  function focus(id){
    overview=false;rotate(false);
    const item=meshes.get(id),target=item.position.clone(),direction=camera.position.clone().sub(controls.target).normalize();
    focusRadius=id===data.rootId?galaxyRadius:model.domains.includes(id)?1.75:0.95;
    moveTo(target,target.clone().addScaledVector(direction,focusDistance()),true);
  }
  function focusDistance(){return Math.max(controls.minDistance,(focusRadius+0.55)/Math.tan(THREE.MathUtils.degToRad(camera.fov/2))/Math.min(1,camera.aspect)*1.15);}
  function interrupt(){
    tween=null;overview=false;focusRadius=0;rotate(false);
  }
  function motionChanged(){
    $('universe-rotate').disabled=motion.matches;
    if(!controls)return;
    controls.enableDamping=!motion.matches;
    if(motion.matches){rotate(false);if(tween)moveTo(tween.target,tween.position,false);}
  }
  function resize(){
    if(!renderer)return;const width=host.clientWidth,height=host.clientHeight;if(width<1||height<1)return;
    if(width===stageWidth&&height===stageHeight)return;
    stageWidth=width;stageHeight=height;renderer.setSize(width,height,false);camera.aspect=width/height;camera.updateProjectionMatrix();
    if(overview)fit(Boolean(tween));
    else if(focusRadius){
      const target=(tween?tween.target:controls.target).clone(),offset=(tween?tween.position:camera.position).clone().sub(target),distance=focusDistance();
      if(offset.length()<distance)moveTo(target,target.clone().add(offset.setLength(distance)),Boolean(tween));
    }
  }
  function positionLabels(){
    const width=host.clientWidth,height=host.clientHeight,occupied=[],placedLabels=new Set();
    const related=new Set(layout.related(selected));
    const candidates=layout.nodes.filter(visible).filter(n=>n.primary||n.id===selected||n.id===hovered||domain&&related.has(n.id));
    candidates.sort((a,b)=>(a.id===selected?-3:a.id===hovered?-2:a.primary?-1:0)-(b.id===selected?-3:b.id===hovered?-2:b.primary?-1:0));
    candidates.forEach(item=>{
      const pos=new THREE.Vector3(...item.position);pos.y+=item.id===data.rootId?1.0:item.primary?0.65:0.4;pos.project(camera);
      if(pos.z>1||pos.z< -1||Math.abs(pos.x)>1.04||Math.abs(pos.y)>1.04)return;
      const label=labelMap.get(item.id);label.classList.toggle('is-primary',item.primary);label.classList.toggle('is-selected',item.id===selected);label.hidden=false;
      const w=label.offsetWidth,h=label.offsetHeight,x=Math.max(w/2+5,Math.min(width-w/2-5,(pos.x+1)/2*width)),originalY=(-pos.y+1)/2*height;
      let placed=null;
      for(const shift of item.primary?[0,-w-8,w+8]:[0]){
        const labelX=Math.max(w/2+5,Math.min(width-w/2-5,x+shift));
        for(const offset of item.primary?[0,...Array.from({length:7},(_,i)=>[-(i+1)*(h+8),(i+1)*(h+8)]).flat()]:[0]){
          const y=originalY+offset,rect={x:labelX-w/2,y:y-h,width:w,height:h};
          if(y-h<62||y>height-80)continue;
          if(occupied.some(r=>rect.x<r.x+r.width+6&&rect.x+rect.width+6>r.x&&rect.y<r.y+r.height+4&&rect.y+rect.height+4>r.y))continue;
          placed={rect,y,x:labelX};break;
        }
        if(placed)break;
      }
      if(!placed){label.hidden=true;return;}
      occupied.push(placed.rect);placedLabels.add(label);label.style.left=placed.x+'px';label.style.top=placed.y+'px';
    });
    labelMap.forEach(label=>{label.hidden=!placedLabels.has(label);});
  }
  function render(now){
    if(!active||!renderer)return;
    if(tween){
      const progress=THREE.MathUtils.clamp((now-tween.start)/580,0,1),eased=progress*progress*(3-2*progress);
      setPose(controls.target.lerpVectors(tween.fromTarget,tween.target,eased),camera.position.lerpVectors(tween.fromPosition,tween.position,eased));
      if(progress===1)tween=null;
    }else controls.update();
    renderer.render(scene,camera);positionLabels();
    if(now-lastTime>500){$('universe-stage').dataset.frame=String(Number($('universe-stage').dataset.frame||0)+1);lastTime=now;}
    frame=requestAnimationFrame(render);
  }
  function hit(event){
    if(!renderer)return null;const rect=renderer.domElement.getBoundingClientRect();pointer.set((event.clientX-rect.left)/rect.width*2-1,-(event.clientY-rect.top)/rect.height*2+1);raycaster.setFromCamera(pointer,camera);
    const hits=raycaster.intersectObjects([...meshes.values()].filter(m=>m.visible).map(m=>m.userData.pick||m),false);return hits.length?hits[0].object.userData.id:null;
  }
  function initialize(){
    if(failed)return false;
    if(renderer)return true;
    try{
      renderer=new THREE.WebGLRenderer({antialias:true,alpha:false,preserveDrawingBuffer:true});renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.75));renderer.setClearColor('#f5f8f8');renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
      renderer.domElement.setAttribute('aria-label',data.title+' 3D 架構場景');renderer.domElement.setAttribute('role','img');renderer.domElement.tabIndex=0;host.prepend(renderer.domElement);
      renderer.domElement.addEventListener('webglcontextlost',event=>{event.preventDefault();failed=true;active=false;cancelAnimationFrame(frame);fail('3D 繪圖已中斷，請切回分類探索，或重新開啟預覽。');});
      scene=new THREE.Scene();camera=new THREE.PerspectiveCamera(40,1,0.1,250);controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=!motion.matches;controls.dampingFactor=0.1;controls.maxPolarAngle=Math.PI/2-0.08;controls.minPolarAngle=0.15;controls.minDistance=5;controls.maxDistance=130;controls.autoRotateSpeed=0.35;controls.enablePan=true;
      controls.addEventListener('start',interrupt);
      scene.add(new THREE.HemisphereLight('#ffffff','#c5d1d3',2.8));const light=new THREE.DirectionalLight('#ffffff',3.2);light.position.set(6,18,8);light.castShadow=true;light.shadow.mapSize.set(1024,1024);Object.assign(light.shadow.camera,{left:-18,right:18,top:18,bottom:-18,near:1,far:60});scene.add(light);
      const ground=new THREE.Mesh(new THREE.PlaneGeometry(100,100),new THREE.ShadowMaterial({color:'#566772',opacity:0.15}));ground.rotation.x=-Math.PI/2;ground.position.y=-0.1;ground.receiveShadow=true;scene.add(ground);
      const grid=new THREE.GridHelper(44,22,'#d3dfe1','#e5edef');grid.position.y=-0.08;grid.material.transparent=true;grid.material.opacity=0.75;scene.add(grid);
      layout.nodes.forEach(item=>{
        let mesh;
        if(item.id===data.rootId){
          galaxy=createGalaxy();mesh=galaxy.group;mesh.userData.pick=galaxy.pick;galaxy.pick.userData.id=item.id;
        }else{
          const size=item.primary?[3.1,0.55,1.3]:[1.55,0.4,0.85];
          const geometry=new RoundedBoxGeometry(...size,2,0.08);mesh=new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({color:'#ffffff',roughness:0.55,metalness:0.04,transparent:true}));mesh.castShadow=true;mesh.receiveShadow=true;
          const box=new THREE.BoxGeometry(...size),edge=new THREE.LineSegments(new THREE.EdgesGeometry(box),new THREE.LineBasicMaterial({color:model.colors[item.domain],transparent:true,opacity:0.8}));box.dispose();mesh.add(edge);mesh.userData.edge=edge;
        }
        mesh.position.set(...item.position);mesh.userData.id=item.id;meshes.set(item.id,mesh);scene.add(mesh);
        const label=element('button',map.get(item.id).label,'universe-label');label.type='button';label.hidden=true;label.dataset.node=item.id;label.title=map.get(item.id).label;label.setAttribute('aria-label','選取 '+map.get(item.id).label);label.addEventListener('click',()=>select(item.id));labels.append(label);labelMap.set(item.id,label);
      });
      layout.edges.forEach(edge=>{const a=new THREE.Vector3(...meshes.get(edge.from).position.toArray()),b=new THREE.Vector3(...meshes.get(edge.to).position.toArray());const curve=new THREE.QuadraticBezierCurve3(a,new THREE.Vector3((a.x+b.x)/2,Math.max(a.y,b.y)+(edge.type==='workflow'?0.8:0.3),(a.z+b.z)/2),b);const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(24)),new THREE.LineBasicMaterial({color:'#8e9fa7',transparent:true,opacity:0.25}));scene.add(line);lines.push({edge,line});});
      renderer.domElement.addEventListener('pointerdown',e=>{pointerDown=e.isPrimary&&e.button===0?{id:e.pointerId,x:e.clientX,y:e.clientY}:null;});
      renderer.domElement.addEventListener('pointerup',e=>{if(pointerDown?.id===e.pointerId&&Math.hypot(e.clientX-pointerDown.x,e.clientY-pointerDown.y)<7){const id=hit(e);if(id)select(id);}pointerDown=null;});
      renderer.domElement.addEventListener('pointercancel',()=>{pointerDown=null;});
      renderer.domElement.addEventListener('pointermove',e=>{
        if(pointerDown?.id===e.pointerId&&Math.hypot(e.clientX-pointerDown.x,e.clientY-pointerDown.y)>=7)pointerDown=null;
        hovered=hit(e);renderer.domElement.style.cursor=hovered?'pointer':'grab';
      });
      renderer.domElement.addEventListener('pointerleave',()=>{hovered=null;});
      renderer.domElement.addEventListener('keydown',event=>{if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)){event.preventDefault();interrupt();const offset=camera.position.clone().sub(controls.target),s=new THREE.Spherical().setFromVector3(offset);if(event.key==='ArrowLeft')s.theta-=0.12;if(event.key==='ArrowRight')s.theta+=0.12;if(event.key==='ArrowUp')s.phi=Math.max(0.2,s.phi-0.1);if(event.key==='ArrowDown')s.phi=Math.min(Math.PI/2-0.1,s.phi+0.1);camera.position.copy(controls.target).add(new THREE.Vector3().setFromSpherical(s));controls.update();}});
      observer=new ResizeObserver(resize);observer.observe(host);resize();updateAppearance();$('universe-ready').textContent='3D 全貌';$('universe-ready').dataset.ready='true';return true;
    }catch(error){failed=true;active=false;if(renderer)renderer.dispose();renderer=null;fail('此裝置目前無法顯示 3D；分類探索與筆記仍可使用。');$('universe-ready').textContent='3D 不可用';return false;}
  }
  function setActive(value){active=value&&!document.hidden;cancelAnimationFrame(frame);if(active&&initialize()){resize();frame=requestAnimationFrame(render);}else if(failed)active=false;}
  $('universe-domain').replaceChildren(element('option','全部架構'),...model.domains.map(id=>{const o=element('option',map.get(id).label);o.value=id;return o;}));
  $('universe-domain').firstChild.value='';
  $('universe-domain').addEventListener('change',event=>{domain=event.target.value;populateNodes();select(domain||data.rootId,true);});
  $('universe-node').addEventListener('change',event=>select(event.target.value));
  $('universe-reset').addEventListener('click',()=>{domain='';$('universe-domain').value='';populateNodes();select(data.rootId,true);});
  $('universe-rotate').addEventListener('click',()=>{if(!controls||motion.matches)return;const enabled=!controls.autoRotate;interrupt();rotate(enabled);});
  function zoom(factor){if(camera){interrupt();camera.position.sub(controls.target).multiplyScalar(factor).add(controls.target);controls.update();}}
  $('universe-plus').addEventListener('click',()=>zoom(0.82));$('universe-minus').addEventListener('click',()=>zoom(1.22));
  $('universe-image').addEventListener('click',()=>{if(!renderer)return;renderer.render(scene,camera);renderer.domElement.toBlob(blob=>{if(!blob)return;const url=URL.createObjectURL(blob),a=element('a');a.href=url;a.download='Universal-KM-3D.png';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);},'image/png');});
  document.addEventListener('visibilitychange',()=>setActive(!$('universe-view').hidden));
  motion.addEventListener('change',motionChanged);
  window.addEventListener('pagehide',event=>{active=false;cancelAnimationFrame(frame);if(event.persisted)return;motion.removeEventListener('change',motionChanged);if(observer)observer.disconnect();if(controls)controls.dispose();if(renderer){scene.traverse(object=>{if(object.geometry)object.geometry.dispose();if(object.material)(Array.isArray(object.material)?object.material:[object.material]).forEach(material=>material.dispose());});if(galaxy)galaxy.sprite.dispose();renderer.dispose();}});
  window.addEventListener('pageshow',event=>{if(event.persisted)setActive(!$('universe-view').hidden);});
  motionChanged();populateNodes();paintDetails();window.KMUniverse={setActive};
})();
