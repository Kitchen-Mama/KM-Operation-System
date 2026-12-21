(function(){
  'use strict';
  const data=window.KMArchitecture, map=new Map(data.nodes.map(n=>[n.id,n])), $=id=>document.getElementById(id), {sections}=window.KMNodePresentation;
  const domains=data.domainIds;
  const labels={confirmed:'已定規則',current:'現況',pending:'待核對',future:'未來擴充'};
  let domain='organization',selected='organization',query='',folder='organization';
  function el(tag,text,cls){const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(cls)node.className=cls;return node;}
  function icon(name){const node=el('i');node.dataset.lucide=name;return node;}
  function icons(){if(window.lucide)window.lucide.createIcons({attrs:{'aria-hidden':'true'}});}
  function descendants(root){return data.nodes.filter(n=>{let p=n.parent;while(p){if(p===root)return true;p=map.get(p).parent;}return false;});}
  function domainOf(id){let n=map.get(id);while(n&&!domains.includes(n.id))n=map.get(n.parent);return n?n.id:'organization';}
  function choose(id){if(!map.has(id))return;domain=domainOf(id);selected=id;folder=data.nodes.some(n=>n.parent===id)?id:map.get(id).parent;query='';$('search').value='';paint();}
  function linkTo(id,text){const a=el('a',text);a.href='#'+id;a.addEventListener('click',event=>{event.preventDefault();choose(id);});return a;}
  function relationName(a,b){return window.KMUniverseModel?window.KMUniverseModel.relationName(data,a,b):'';}
  function status(node){const s=el('span',undefined,'status');s.append(el('span',undefined,'state-dot '+node.status),document.createTextNode(labels[node.status]));return s;}
  function paint(){
    const root=map.get(domain),rank=['brand-culture','companies','brand-statement','brand-story','brand-playbook','company-km','company-responsible-us','company-responsible-tw','kt','global-marketplace-warehouse','operation-user-guide','suppliers','outsourcing-suppliers','product-management'],hierarchy=['organization','sites','supply-chain'].includes(domain),items=(hierarchy&&!query?data.nodes.filter(n=>n.parent===folder):descendants(domain)).sort((a,b)=>{const x=rank.indexOf(a.id),y=rank.indexOf(b.id);return (x<0?99:x)-(y<0?99:y);}),filtered=items.filter(n=>!query||[n.label,n.subtitle,sections(n).overview].join(' ').toLowerCase().includes(query));
    $('domains').replaceChildren(...domains.map((id,i)=>{const n=map.get(id),button=el('button',undefined,'domain');button.type='button';button.setAttribute('aria-current',String(domain===id));const text=el('span');text.append(el('strong',n.label),el('small',n.subtitle));button.append(el('span','0'+(i+1),'domain-number'),text);button.addEventListener('click',()=>{domain=id;folder=id;selected=['organization','sites','supply-chain'].includes(id)?id:(data.nodes.find(child=>child.parent===id)||n).id;query='';$('search').value='';paint();});return button;}));
    $('domain-index').textContent='KITCHEN MAMA ONE / 0'+(domains.indexOf(domain)+1);$('domain-name').textContent=root.label;$('domain-description').textContent=sections(root).overview;$('domain-canvas').href='index.html?node='+encodeURIComponent(domain);
    $('catalogue').dataset.folder=hierarchy?folder:'';
    const path=[];let current=map.get(folder);while(current&&current.id!=='km'){path.unshift(current);if(current.id===domain)break;current=map.get(current.parent);}
    $('catalogue-path').replaceChildren(...(hierarchy?path.flatMap((n,i)=>{const b=el('button',n.label);b.addEventListener('click',()=>choose(n.id));return i?[icon('chevron-right'),b]:[b];}):[]));
    $('catalogue').replaceChildren(...filtered.map(n=>{const button=el('button',undefined,'item');button.type='button';button.dataset.node=n.id;button.setAttribute('aria-current',String(selected===n.id));const text=el('span');text.append(el('strong',n.label),el('small',(map.get(n.parent)||root).label+' / '+n.subtitle));button.append(el('span',undefined,'state-dot '+n.status),text,icon(n.id==='global-marketplace-warehouse'?'map':'chevron-right'));button.addEventListener('click',()=>{if(n.id==='global-marketplace-warehouse'){location.href='network.html';return;}if(hierarchy){choose(n.id);}else{selected=n.id;paint();}});return button;}));
    if(!filtered.length)$('catalogue').append(el('p','沒有符合的項目','empty'));
    const n=map.get(selected)||root,inspector=$('inspector');inspector.replaceChildren(status(n),el('h2',n.label),window.KMNodeDetails.render(n,data.sources));
    const relations=el('nav',undefined,'relations');relations.setAttribute('aria-label','項目關聯');
    const related=new Set([n.parent,...data.nodes.filter(x=>x.parent===n.id).map(x=>x.id)]);const flowIndex=data.flow.indexOf(n.id);if(flowIndex>=0){related.add(data.flow[flowIndex-1]);related.add(data.flow[flowIndex+1]);}
    data.relationships.forEach(([a,b])=>{if(a===n.id)related.add(b);if(b===n.id)related.add(a);});
    [...related].filter(id=>id&&id!=='km').forEach(id=>{const a=linkTo(id,map.get(id).label),name=relationName(n.id,id);a.prepend(icon('git-branch'));if(name){a.dataset.relation=name;a.append(el('span',name,'relation-name'));}relations.append(a);});inspector.append(relations);
    const sources=el('details',undefined,'sources');sources.append(el('summary','來源與歷史'));n.sourceIds.forEach(id=>{const s=data.sources[id],a=el('a',s.label);a.href=s.href;a.target='_blank';a.rel='noopener';sources.append(a);});inspector.append(sources);
    const notes=el('a','在畫布查看／新增筆記','command');notes.href='index.html?node='+encodeURIComponent(n.id);notes.append(icon('arrow-up-right'));inspector.append(notes);
    $('flow').replaceChildren(...data.flow.map((id,i)=>{const button=el('button');button.type='button';button.append(el('span','0'+(i+1),'flow-number'),document.createTextNode(data.flowLabels[i]));if(i<data.flow.length-1)button.append(icon('arrow-right'));button.addEventListener('click',()=>choose(id));return button;}));icons();
  }
  $('search').addEventListener('input',event=>{query=event.target.value.trim().toLowerCase();paint();});$('print').addEventListener('click',()=>window.print());
  function setMode(mode){
    const is3d=mode==='universe';$('directory-view').hidden=is3d;$('universe-view').hidden=!is3d;
    $('mode-universe').setAttribute('aria-pressed',String(is3d));$('mode-directory').setAttribute('aria-pressed',String(!is3d));
    if(window.KMUniverse)window.KMUniverse.setActive(is3d);
    else if(is3d){$('universe-error').hidden=false;$('universe-error').textContent='3D 元件未載入；分類探索與筆記仍可使用。';}
  }
  $('mode-universe').addEventListener('click',()=>setMode('universe'));$('mode-directory').addEventListener('click',()=>setMode('directory'));
  const requested=new URLSearchParams(location.search);if(map.has(requested.get('node')))choose(requested.get('node'));else paint();setMode(requested.get('mode')==='directory'?'directory':'universe');
})();
