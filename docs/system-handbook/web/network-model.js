(function(root){
  'use strict';
  const countries={US:{name:'美國',id:'840'},CA:{name:'加拿大',id:'124'},UK:{name:'英國',id:'826'},EU:{name:'EU 規劃範圍',id:null},DE:{name:'德國',id:'276'},AU:{name:'澳洲',id:'036'},JP:{name:'日本',id:'392'},CN:{name:'中國',id:'156'},TW:{name:'台灣',id:'158'}};
  function entities(data){return[...data.sites.map(x=>({...x,kind:'site'})),...data.warehouses.filter(x=>x.type!=='FBA').map(x=>({...x,kind:x.type==='FACTORY'?'factory':'warehouse'}))];}
  function filter(data,{country='',subdivision='',company='',kind='all'}={}){return entities(data).filter(e=>(!country||e.country===country)&&(!company||e.company===company)&&(kind==='all'||e.kind===kind)&&(!subdivision||e.kind==='site'||e.subdivision===subdivision));}
  function counts(rows){return{site:rows.filter(e=>e.kind==='site').length,warehouse:rows.filter(e=>e.kind==='warehouse').length,factory:rows.filter(e=>e.kind==='factory').length};}
  function fulfillment(value){return{platform_fulfilled:'Platform Fulfilled',self_fulfilled:'Self Fulfilled',hybrid:'Hybrid'}[value]||'未設定';}
  const api={countries,entities,filter,counts,fulfillment};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.KMNetworkModel=api;
})(typeof globalThis!=='undefined'?globalThis:this);
