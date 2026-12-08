'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{test}=require('node:test');
const root=path.resolve(__dirname,'../..'),src=path.join(root,'assets/specs/candidates/live-forecast-active-skus-20261208');
const site=process.env.FORECAST_ACTIVE_SITE?path.resolve(root,process.env.FORECAST_ACTIVE_SITE):root;
const normalize=s=>s.replace(/\r\n/g,'\n');
const page=normalize(fs.readFileSync(path.join(site,'assets/js/pages/fc-summary.js'),'utf8'));
const fixture=JSON.parse(fs.readFileSync(path.join(src,'fixtures/contract.json'),'utf8'));
const {section}=require(path.join(src,'transform.cjs'));
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const plain=x=>JSON.parse(JSON.stringify(x));
function data() {
  const markets=[{marketplace_id:'A',company:'KM',country:'US',marketplace:'Amazon'},
    {marketplace_id:'B',company:'OTHER',country:'US',marketplace:'Amazon'},
    {marketplace_id:'C',company:'KM',country:'UK',marketplace:'Amazon'}];
  function row(sku,id,status='active',extra={}) {const m=markets.find(x=>x.marketplace_id===id)||{};return {...m,marketplace_sku_id:id+'-'+sku,sku,marketplace_sku_status:status,...extra};}
  return {marketplaces:markets,marketplace_skus:[row('NEW-2027','A'),row('INACTIVE','A','inactive'),row('GONE','A','discontinued'),row('BLANK','A',''),
    row('CLOSED','A','closed'),row('SAME','A'),row('SAME','B'),row('OTHER-ONLY','B'),row('UK-ONLY','C'),
    row('ID-ONLY','A','active',{company:'',country:'',marketplace:''}),
    row('CONFLICT','B','active',{company:'KM',country:'US',marketplace:'Amazon'}),
    row('LEGACY','','active',{company:'KM',country:'US',marketplace:'Amazon',marketplace_id:''})],
    capped:{marketplaces:false,marketplace_skus:false}};
}
function world(options={}) {
  const response=options.data||data(),calls=[],nodes={},reports=[],state={mode:'single',historical:false,forecast:options.forecast||[]};
  const scope={company:'KM',country:'US',marketplace:'Amazon'};
  function node(id) {return nodes[id]||(nodes[id]={value:'',innerHTML:'',style:{},textContent:'',classList:{add(){},remove(){}},querySelectorAll:()=>[]});}
  Object.assign(node('regular-target-year'),{value:'2027'});Object.assign(node('regular-target-month'),{value:'0'});
  Object.assign(node('regular-base-year'),{value:'2026'});Object.assign(node('regular-base-month'),{value:'0'});
  Object.assign(node('regular-growth-rate'),{value:'10'});Object.assign(node('regular-update-method'),{value:'manual'});
  Object.assign(node('regular-sku'),{value:'NEW-2027'});
  const db={getSkuDetails:()=>response.marketplace_skus.map(r=>({sku:r.sku,category:'Tools',series:'S'})),
    getMarketplaceSkus:()=>{calls.push('legacy-read');return options.legacy||[];},
    importFcRegularForecastBatch:()=>{throw Error('Unexpected DB WRITE');},saveCampaignBundle:()=>{throw Error('Unexpected DB WRITE');}};
  const c=vm.createContext({Promise,Date,console,window:{KM:{DB:db,DemoData:{isEnabled:()=>!!options.demo},api:{getWorkspace:async(name,payload)=>{
    calls.push({name,payload});if(options.read) return options.read(name,payload);return {success:true,data:response};}}}},
    document:{getElementById:node,querySelector:()=>({value:state.mode==='event'?'event':'regular'}),querySelectorAll:()=>[]},
    _evtEditing_:null,_regularPreview:null,fcTargetYear:2027,REG_MONTH_KEYS:['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'],
    _evtEditingActive_:()=>state.historical,_regularSelectedSite:()=>scope,_evtSelectedSite:()=>scope,
    _fcResolveMarketplaceKey:v=>v,_fcGetMarketplaces:()=>[],_fcGetRegularForecast:()=>state.forecast,
    _regularMode:()=>state.mode,_regularMsValues:()=>null,_regularFcRows:()=>state.forecast,
    _regularCloseAllMs:()=>{},_fcIsHistoryMethod_:()=>false,_regularMethodVerdict_:()=>({ok:true}),
    _regularSourceIntegrity_:()=>({ok:true}),_fcHistoryExplicitNumber_:v=>Number.isFinite(Number(v))?Number(v):null,
    _regularRenderPreview:()=>reports.push('preview'),_setRegularSaveEnabled:on=>reports.push(['save-enabled',on]),
    _setRegularManualHelp:msg=>reports.push(['help',msg]),_regularRefusePreview_:(code,items)=>reports.push({refused:code,items}),
    _regularClearPreview:()=>{c._regularPreview=null;},
    _fcLoadPrerequisites_:async()=>{calls.push('prerequisites');},_fcEnsureBaseFcSource_:async()=>{},_fcEnsureEventSource_:async()=>{},
    showFcModal:id=>reports.push(['modal',id]),_fcClearPrereqRefusal_:()=>{},_fcPrereqNeeded_:()=>false,_fcBaseFcSourceMissing_:()=>false,
    FC_PREREQ_:{READY:'READY',UNMOUNTED:'UNMOUNTED'},_fcPrereqTransition_:false,_fcEpoch_:()=>1,_fcOwns_:()=>true,
    _fcSetNextBusy_:()=>{},_fcOpenBuilder_:mode=>reports.push(['opened',mode]),_fcShowPrereqRefusal_:error=>reports.push(['refusal',error.message])});
  // Execute the actual main adapter and real normalizers for the two requested tables.
  let adapterCode;
  const actualApi=path.join(root,'assets/js/api/operation-system-db-api.js');
  if(!process.env.FORECAST_ACTIVE_SITE&&fs.existsSync(actualApi)) {
    const api=normalize(fs.readFileSync(actualApi,'utf8'));
    const match=/window\.KM\.DB\.adaptInventoryReplenishmentWorkspace = function\(data\) \{[\s\S]*?\n\};/.exec(api);assert(match);
    adapterCode=section(api,'normalizeMarketplaceRecord')+'\n'+section(api,'normalizeMarketplaceSkuRecord')+'\n'+match[0];
  } else adapterCode=fs.readFileSync(path.join(src,'fixtures/site-inventory-adapter.js'),'utf8');
  // Other normalizers are referenced by empty arrays; invoking any means the requested two-table contract drifted.
  for(const name of new Set(Array.from(adapterCode.matchAll(/\.map\((normalize\w+)\)/g),m=>m[1])))c[name]=()=>{throw Error('Unexpected table normalizer: '+name);};
  vm.runInContext(adapterCode,c);
  for(const name of ['_regularPopulateSkuDatalist','_evtScopedMskus','_evtPopulateSkuDatalist','_regularCandidateSkus',
    '_regularExistingMonths','_regularFindFc','_regularBaseValue_','_regularBuildPreview','_regularDerivedBasePeriod_',
    '_fcPrereqAndSources_','proceedToFcMode','openAddEventModal','_getDbFcRegularData'])vm.runInContext(section(page,name),c);
  const inactive=/var _EVT_INACTIVE_STATUS = [^\n]+/.exec(page);assert(inactive);vm.runInContext(inactive[0],c);
  const start=page.indexOf('// LIVE-FORECAST-ACTIVE-SKUS-20261208:');assert(start>=0,'actual main must include authoring catalog');
  vm.runInContext(page.slice(start),c);
  return {c,db,calls,nodes,node,reports,state,scope,response,load:()=>c._fcActiveSkuLoad_()};
}

test('actual runtime parses; only scoped financial/history contracts are pinned, not index/API/page hashes',()=>{
  new vm.Script(page);for(const [name,hash] of Object.entries(fixture.unchanged_functions_sha256))assert.equal(sha(section(page,name)),hash,name);
  assert.deepEqual(fixture.backend_updates,[]);
});
test('real main adapter exposes getter-named arrays; SKU loader consumes that exact contract',async()=>{
  const w=world(),adapted=w.db.adaptInventoryReplenishmentWorkspace(w.response);
  assert(Array.isArray(adapted.getMarketplaces));assert(Array.isArray(adapted.getMarketplaceSkus));assert.equal(adapted.marketplaces,undefined);
  await w.load();assert(w.c._fcActiveSkuRows_(w.scope).some(r=>r.sku==='NEW-2027'));
});
test('one read requests only Site Inventory reference tables, without any year or business write',async()=>{
  const w=world();await Promise.all([w.load(),w.load()]);assert.equal(w.calls.length,1);
  assert.deepEqual(plain(w.calls[0]),{name:'inventoryReplenishment',payload:{only:['marketplaces','marketplace_skus'],include:{summary:false}}});
  assert.equal(JSON.stringify(w.calls).includes('2027'),false);assert.equal(JSON.stringify(w.calls).includes('forecast'),false);
});
test('Regular and Special offer next-year SKU with no selected-year forecast rows',async()=>{
  const w=world();await w.load();w.c._regularPopulateSkuDatalist();w.c._evtPopulateSkuDatalist();
  assert(w.node('regular-sku-datalist').innerHTML.includes('NEW-2027'));assert(w.node('event-sku-datalist').innerHTML.includes('NEW-2027'));
  assert.equal(w.state.forecast.length,0);assert.deepEqual(plain(w.c._regularCandidateSkus(w.scope)).map(r=>r.sku),['NEW-2027']);
});
test('active semantics match Site Inventory: inactive/discontinued excluded; blank and other statuses retained',async()=>{
  const w=world();await w.load();const skus=w.c._fcActiveSkuRows_(w.scope).map(r=>r.sku);
  assert(!skus.includes('INACTIVE'));assert(!skus.includes('GONE'));assert(skus.includes('BLANK'));assert(skus.includes('CLOSED'));
});
test('duplicate SKU across companies and countries never widens the selected scope',async()=>{
  const w=world();await w.load();let rows=w.c._fcActiveSkuRows_(w.scope);assert.equal(rows.filter(r=>r.sku==='SAME').length,1);
  assert(!rows.some(r=>r.sku==='OTHER-ONLY'||r.sku==='UK-ONLY'||r.sku==='CONFLICT'));
  rows=w.c._fcActiveSkuRows_({...w.scope,company:'OTHER'});assert(rows.some(r=>r.sku==='OTHER-ONLY'));assert.equal(rows.filter(r=>r.sku==='SAME').length,1);
});
test('incomplete or ambiguous scope refuses without full-site fallback',async()=>{
  const w=world();await w.load();assert.equal(w.c._fcActiveSkuRows_({...w.scope,company:''}).length,0);
  w.c._fcActiveSkuCatalog_.data.marketplaces.push({...w.c._fcActiveSkuCatalog_.data.marketplaces[0]});assert.equal(w.c._fcActiveSkuRows_(w.scope).length,0);
});
test('ID-only row survives Regular single/batch/datalist and Special; resolved copies preserve raw source',async()=>{
  const w=world();await w.load();w.node('regular-sku').value='ID-ONLY';
  const row=w.c._fcActiveSkuRows_(w.scope).find(r=>r.sku==='ID-ONLY');assert.equal(row.company,'KM');assert.equal(row.raw.company,'');
  assert.equal(w.c._regularCandidateSkus(w.scope)[0].sku,'ID-ONLY');w.state.mode='batch';assert(w.c._regularCandidateSkus(w.scope).some(r=>r.sku==='ID-ONLY'));
  w.c._regularPopulateSkuDatalist();w.c._evtPopulateSkuDatalist();assert(w.node('regular-sku-datalist').innerHTML.includes('ID-ONLY'));assert(w.node('event-sku-datalist').innerHTML.includes('ID-ONLY'));
});
test('canonical ID wins over conflicting legacy triple, matching Site Inventory policy',async()=>{
  const w=world();await w.load();assert(!w.c._fcActiveSkuRows_(w.scope).some(r=>r.sku==='CONFLICT'));
  const other={...w.scope,company:'OTHER'},r=w.c._fcActiveSkuRows_(other).find(x=>x.sku==='CONFLICT');assert(r);assert.equal(r.company,'OTHER');assert.equal(r.raw.company,'KM');
});
test('failed/malformed/capped catalog fails closed; no legacy or forecast fallback',async()=>{
  for(const response of [{success:false},{success:true,data:{}},{success:true,data:{...data(),capped:{marketplaces:false,marketplace_skus:true}}},{success:true,data:{...data(),capped:{}}}]) {
    const w=world({read:async()=>response,legacy:[{sku:'STALE'}]});await assert.rejects(w.load());
    assert.equal(w.c._fcActiveSkuCatalog_.data,null);assert.equal(w.c._fcActiveSkuRows_(w.scope).length,0);assert(!w.calls.includes('legacy-read'));
  }
});
test('failed load releases flight for explicit retry; late generation cannot commit after new open',async()=>{
  let fail=true;const w=world({read:async()=>{if(fail)throw Error('offline');return {success:true,data:data()};}});
  await assert.rejects(w.load());fail=false;await w.load();assert(w.c._fcActiveSkuCatalog_.data);
  let resolve;const late=world({read:()=>new Promise(r=>{resolve=r;})});const p=late.load();await Promise.resolve();await Promise.resolve();
  late.c._fcActiveSkuReset_();resolve({success:true,data:data()});await assert.rejects(p,/superseded/);assert.equal(late.c._fcActiveSkuCatalog_.data,null);
});
test('new-entry resets historical session BEFORE prerequisites for Regular and Special',async()=>{
  for(const mode of ['regular','event']) {
    const w=world();w.state.historical=true;w.c._evtEditing_={campaignId:'OLD'};
    w.c._evtEditingActive_=()=>!!w.c._evtEditing_;w.state.mode=mode;
    w.c.openAddEventModal();assert.equal(w.c._evtEditing_,null);assert.equal(w.c._fcActiveSkuNeeded_(),true);
    w.c.proceedToFcMode();await new Promise(r=>setImmediate(r));assert(w.calls.some(x=>x&&x.name==='inventoryReplenishment'));assert(w.reports.some(r=>r[0]==='opened'&&r[1]===mode));
  }
});
test('catalog load failure refuses builder entry instead of opening an empty authoring form',async()=>{
  const w=world({read:async()=>({success:false})});w.c.proceedToFcMode();await new Promise(r=>setImmediate(r));
  assert(w.reports.some(r=>r[0]==='refusal'));assert(!w.reports.some(r=>r[0]==='opened'));
});
test('Manual new 2027 SKU previews a new row without fabricating two years or a base forecast',async()=>{
  const w=world();await w.load();w.c._regularBuildPreview();const p=w.c._regularPreview;
  assert(p);assert.equal(p.targetYear,2027);assert.equal(p.rows[0].sku,'NEW-2027');assert.equal(p.rows[0].newQty,null);assert.equal(p.rows[0].base,null);
  assert(Object.values(p.rows[0].existing).every(x=>x===''));assert.equal(w.state.forecast.length,0);
});
test('Actual / previous-month methods still reject missing base data, never fabricate zero',async()=>{
  for(const method of ['actual','prevMonth']) {
    const w=world();await w.load();w.node('regular-update-method').value=method;w.c._regularBuildPreview();
    assert.equal(w.c._regularPreview,null);assert(w.reports.some(r=>r.refused==='BASE_ROW_MISSING'));
  }
});
test('missing/blank/invalid financial base cells remain distinct from an explicit zero',()=>{
  const w=world();assert.equal(w.c._regularBaseValue_(null,0).code,'BASE_ROW_MISSING');
  assert.equal(w.c._regularBaseValue_({raw:{jan:''}},0).code,'BASE_MONTH_BLANK');
  assert.equal(w.c._regularBaseValue_({raw:{jan:'oops'}},0).code,'BASE_VALUE_INVALID');
  assert.equal(w.c._regularBaseValue_({raw:{jan:0}},0).value,0);
});
test('historical event path remains available without authoring catalog; no authoring load is required',async()=>{
  const w=world({legacy:[{sku:'SAVED',company:'KM',country:'US',marketplace:'Amazon',marketplaceSkuStatus:'active'}]});w.state.historical=true;
  assert.equal(w.c._fcActiveSkuNeeded_(),false);await w.load();assert.equal(w.calls.length,0);
  assert.equal(w.c._evtScopedMskus()[0].sku,'SAVED');
});
test('historical Regular rows remain visible/editable even for inactive SKUs',()=>{
  const months={jan:3,feb:4};const w=world({forecast:[{sku:'INACTIVE',year:2026,company:'KM',country:'US',marketplace:'Amazon',...months}]});
  assert.equal(w.c._getDbFcRegularData()[0].sku,'INACTIVE');assert.equal(w.c._regularFindFc(w.state.forecast,'KM','US','Amazon','INACTIVE',2026).jan,3);
});
test('index change is exactly one Forecast cache token and commutes with unrelated PO tokens',()=>{
  const token=JSON.parse(fs.readFileSync(path.join(src,'index-token.json'),'utf8'));
  const before='<script src="'+token.find+'"></script>\n<script src="po.js?v=parent-new"></script>';
  const after=before.replace(token.find,token.replace);assert(after.includes('po.js?v=parent-new'));assert(after.includes(token.replace));
  assert(!fs.existsSync(path.join(src,'site/index.html')));
});
test('Demo single accepts a typed SKU without DB marketplaces/catalog and issues no API read',async()=>{
  const w=world({demo:true});w.node('regular-sku').value='DEMO-ONLY';
  assert.equal(w.c._fcActiveSkuNeeded_(),false);await w.load();
  assert.equal(w.c._regularCandidateSkus(w.scope)[0].sku,'DEMO-ONLY');assert.equal(w.calls.length,0);
});
test('Demo Regular datalist/batch and Special preserve legacy getter scope/status behavior without API reads',async()=>{
  const legacy=[{sku:'DEMO-A',company:'KM',country:'US',marketplace:'Amazon',marketplaceSkuStatus:'active'},
    {sku:'DEMO-INACTIVE',company:'KM',country:'US',marketplace:'Amazon',marketplaceSkuStatus:'inactive'},
    {sku:'OTHER-DEMO',company:'OTHER',country:'US',marketplace:'Amazon',marketplaceSkuStatus:'active'}];
  const w=world({demo:true,legacy});await w.load();w.c._regularPopulateSkuDatalist();w.c._evtPopulateSkuDatalist();
  assert(w.node('regular-sku-datalist').innerHTML.includes('DEMO-A'));assert(w.node('regular-sku-datalist').innerHTML.includes('DEMO-INACTIVE'));
  assert(!w.node('regular-sku-datalist').innerHTML.includes('OTHER-DEMO'));assert(w.node('event-sku-datalist').innerHTML.includes('DEMO-A'));
  assert(!w.node('event-sku-datalist').innerHTML.includes('DEMO-INACTIVE'));
  w.state.mode='batch';assert.deepEqual(plain(w.c._regularCandidateSkus(w.scope)).map(r=>r.sku),['DEMO-A','DEMO-INACTIVE']);
  assert(!w.calls.some(call=>call&&typeof call==='object'&&call.name));
});
