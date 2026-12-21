(function(root){
  'use strict';
  const domains=['organization','rules','governance','workflows','sites','supply-chain','intelligence'];
  const colors={organization:'#bb4654',rules:'#b17826',governance:'#687982',workflows:'#238f96',sites:'#21816f','supply-chain':'#377fbb',intelligence:'#a34f76'};
  function build(data){
    const map=new Map(data.nodes.map(n=>[n.id,n]));
    function domainOf(id){let node=map.get(id);const seen=new Set();while(node&&!domains.includes(node.id)){if(seen.has(node.id))throw Error('Cyclic architecture');seen.add(node.id);node=map.get(node.parent);}return node?node.id:null;}
    const centers=domains.map((id,i)=>{const angle=-Math.PI/2+i*Math.PI*2/domains.length;return [Math.cos(angle)*18,Math.sin(angle)*18];});
    const positions=new Map([[data.rootId,[0,2.2,0]]]);
    domains.forEach((id,index)=>{
      const center=centers[index];positions.set(id,[center[0],2.0,center[1]]);
      const children=data.nodes.filter(n=>n.id!==id&&domainOf(n.id)===id);
      const rows=Math.ceil(children.length/3);
      children.forEach((node,i)=>positions.set(node.id,[center[0]+((i%3)-1)*2.5,0.4,center[1]+(Math.floor(i/3)-(rows-1)/2)*2.2]));
    });
    const nodes=data.nodes.map(n=>({id:n.id,parent:n.parent,domain:domainOf(n.id),position:positions.get(n.id),primary:n.id===data.rootId||domains.includes(n.id)}));
    if(nodes.some(n=>!n.position))throw Error('Unmapped architecture node');
    const edges=nodes.filter(n=>n.parent).map(n=>({from:n.parent,to:n.id,type:'hierarchy'}));
    data.flow.slice(1).forEach((id,i)=>edges.push({from:data.flow[i],to:id,type:'workflow'}));
    (data.relationships||[]).forEach(([from,to,name])=>{if(!map.has(from)||!map.has(to))throw Error('Unknown relationship');edges.push({from,to,type:'reference',name:typeof name==='string'?name:''});});
    const children=new Map(nodes.map(n=>[n.id,[]]));
    nodes.forEach(n=>{if(n.parent)children.get(n.parent).push(n.id);});
    children.set(data.rootId,domains.slice());
    function childTree(id){return (children.get(id)||[]).map(child=>({id:child,children:childTree(child)}));}
    function crosslinks(id){
      return [...new Set(edges.filter(e=>e.type==='workflow'&&(e.from===id||e.to===id)).map(e=>e.from===id?e.to:e.from))];
    }
    function references(id){return [...new Set(edges.filter(e=>e.type==='reference'&&(e.from===id||e.to===id)).map(e=>e.from===id?e.to:e.from))];}
    function referenceLinks(id){return references(id).map(other=>({id:other,name:relationName(data,id,other)}));}
    function related(id){return [...new Set([id,...edges.filter(e=>e.from===id||e.to===id).flatMap(e=>[e.from,e.to])])];}
    return {nodes,edges,related,domainOf,childTree,crosslinks,references,referenceLinks};
  }
  // Reading label of the existing relationship between two nodes (either direction); '' when unnamed or absent.
  function relationName(data,a,b){
    const hit=(data.relationships||[]).find(r=>(r[0]===a&&r[1]===b)||(r[0]===b&&r[1]===a));
    return hit&&typeof hit[2]==='string'?hit[2]:'';
  }
  const api={domains,colors,build,relationName};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.KMUniverseModel=api;
})(typeof globalThis!=='undefined'?globalThis:this);
