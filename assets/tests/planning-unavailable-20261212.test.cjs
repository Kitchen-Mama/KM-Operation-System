'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {extract}=require('./fixtures/po-main-frontend-extract.cjs');
const {loadBundle,loadGs}=require('./po-main-core-helpers.cjs');
const source=fs.readFileSync('assets/js/pages/request-order.js','utf8');
function ui(names,host={}){const c=vm.createContext({Promise,Date,...host});vm.runInContext(extract(source,n=>names.includes(n),()=>false).map(x=>x.text).join('\n'),c);return c;}
test('allocation reader preserves a failed API code instead of disguising it as an incomplete answer',()=>{
 const c=ui(['_roAllocationPages_']);
 for(const code of ['REQUEST_TIMEOUT','INTERNAL_ERROR','PRODUCTION_IDENTITY_MISMATCH'])assert.throws(()=>c._roAllocationPages_({success:false,errors:[{code,message:'Synthetic read failure'}]},()=>{}, {},()=>true),new RegExp(code));
 assert.throws(()=>c._roAllocationPages_({success:true,data:{}},()=>{}, {},()=>true),/ALLOCATION_RESPONSE_INCOMPLETE/);
});
test('ongoing failure names the blocked reason and never changes manual quantity',()=>{
 const c=ui(['_roApplyOngoingPlan_','_roOngoingCellHtml','_roFmt','_roEsc']);
 const item={sku:'S',orderQty:123,totalOngoingOrders:999};
 c._roApplyOngoingPlan_(item,[{sku:'S',blocked:true,blockedReason:'ONGOING_ETA_UNRESOLVED'}]);
 assert.match(c._roOngoingCellHtml(item),/ONGOING_ETA_UNRESOLVED/);assert.equal(item.orderQty,123);
});
test('first layer uses the existing UK/GB identity while retaining source rows and exact marketplace',()=>{
 const c=loadGs(loadGs(loadBundle(),'54_api_v1_raw_inventory_owner'),'56_api_v1_ai_plan_first_layer');
 const stock={S:[{country:'GB',marketplace:'Amazon',sku:'S',snapshot_date:'2026-12-11',available_qty:160,fc_transfer_qty:0,fc_processing_qty:0}]},before=JSON.stringify(stock);
 assert.equal(c.aplSiteStock_(stock,'S','UK','Amazon'),160);assert.equal(c.aplSiteStock_(stock,'S','US','Amazon'),null);
 assert.equal(c.aplSiteStock_(stock,'S','UK','KM Walmart'),null);assert.equal(JSON.stringify(stock),before);
});
test('a SKU with no unfinished PO never expands the cross-company demand graph',()=>{
 const c=loadGs(loadBundle(),'42_api_v1_recommendation_workspace');
 c.recoWsFormalPoLines_=()=>({rows:[],excluded:{}});c.recoWsRows_=()=>{throw Error('unnecessary demand graph read');};
 const r=c.recoWsOngoingGlobal_({},'S',['2027-01','2027-02','2027-03','2027-04'],{calculationDate:'2026-12-12'});
 assert.equal(r.ready,true);assert.equal(r.totals.supply,0);
});
test('ongoing reads only its SKU and cannot write the separate warehouse stock cache',async()=>{
 const scope={company:'KM',country:'US',marketplace:'Shopify'},a={...scope,sku:'A'},b={...scope,sku:'B'},calls=[];
 const queue=[],host={requestOrderState:{data:[a,b]},_roOverseasScopes_:{},_roOverseasReads_:{},_roOverseasAllocationEpoch_:1,_roOverseasQueue_:queue,
  _opRecoScopeFor:x=>x,_roOverseasKey_:x=>x.sku,document:{querySelectorAll:()=>[]},_roDrainOverseasAllocation_:()=>{},
  window:{KM:{api:{getWorkspace:(_name,p)=>{calls.push(p);return Promise.resolve({success:true,meta:{readPurpose:'ONGOING_DISPLAY',warehouseAllocationVersion:'WAREHOUSE_STOCK_18D_FC_V1',calculationDate:'2026-12-12'},data:{scope,pagination:{page:1,total:1,totalPages:1},dataVersion:{sourceDataAsOf:'same'},lines:[{recommendationLineId:'L',sku:'A',blocked:true,blockedReason:'ONGOING_ETA_UNRESOLVED',overseasAllocation:{version:'WAREHOUSE_STOCK_18D_FC_V1',siteAllocations:[{...scope,sku:'A',fulfillmentModel:'self_fulfilled',openingQty:7,incomingQty:0}]}}]}});}}}}};
 const c=ui(['_roReadOverseasAllocation_','_roAllocationPages_','_roApplyOngoingPlan_'],host);
 c._roReadOverseasAllocation_(a,true);assert.equal(b.ongoingPlanningState,undefined);await queue[0].run();
 assert.equal(calls[0].scope.sku,'A');assert.equal(c._roOverseasReads_.A,undefined);
 assert.equal(a.ongoingPlanningError,'ONGOING_ETA_UNRESOLVED');
});
test('a running recalculation defers only the ongoing recomputation instead of competing with the writer',async()=>{
 let calls=0;const item={company:'KM',country:'US',marketplace:'Shopify',sku:'S',orderQty:30};
 const c=ui(['_roReadOverseasAllocation_'],{_opGapRun_:{phase:'RUNNING'},_opGapRunAffects_:()=>true,_roOverseasReads_:{},_roOverseasKey_:()=> 'S',
  window:{KM:{api:{getWorkspace:()=>{calls++;throw Error('must defer');}}}}});
 await c._roReadOverseasAllocation_(item,true);assert.equal(calls,0);assert.equal(item.ongoingPlanningState,'RECALCULATING');assert.equal(item.orderQty,30);
});
test('Owner zero-platform policy is exact to KM US KM Walmart and never replaces an invalid or real stock row',()=>{
 const c=loadBundle(),scope={company:'KM',country:'US',marketplace:'KM Walmart',sku:'S'},resolve=(rows,sc=scope)=>c.KMDR.resolveMarketplaceCurrentStock({rows,scope:sc});
 assert.equal(resolve([]).qty,0);assert.equal(resolve([]).policy,'KM_WALMART_ZERO_PLATFORM_V1');
 for(const sc of [{...scope,company:'ResUS'},{...scope,marketplace:'Walmart'},{...scope,country:'CA'}])assert.equal(resolve([],sc).ready,false);
 assert.equal(resolve([{...scope,available_qty:''}]).ready,false);assert.equal(resolve([{...scope,available_qty:12}]).qty,12);
 const b=loadGs(loadGs(c,'54_api_v1_raw_inventory_owner'),'56_api_v1_ai_plan_first_layer');
 assert.equal(b.aplSiteStock_({},'S','US','KM Walmart','KM'),0);assert.equal(b.aplSiteStock_({},'S','US','KM Walmart','ResUS'),null);
});
test('the new matched release fences the old DONE and exact prior deployment from AI',async()=>{
 const {read}=require('./po-main-core-helpers.cjs'),crypto=require('node:crypto');
 const r={};vm.runInNewContext(read('assets/specs/active/apps-script/01_router.gs'),r);const p={...r.RTR_PRODUCTION_PROFILE_};delete p.policy_sha256;
 assert.equal(crypto.createHash('sha256').update(JSON.stringify(p)).digest('hex'),r.RTR_PRODUCTION_PROFILE_.policy_sha256);
 for(const[file,symbol]of[['42_api_v1_recommendation_workspace.gs','RECO_WS_BUILD_VERSION_'],['46_api_v1_gap_materialization_job.gs','GAP_JOB_BUILD_VERSION_'],['56_api_v1_ai_plan_first_layer.gs','APL_BUILD_VERSION_']]){
  const stamp=new RegExp('var '+symbol+' = ["\x27]([^"\x27]+)["\x27]').exec(read('assets/specs/active/apps-script/'+file))[1];
  assert.match(stamp,/-READFIX1(?:-STOCKDISPLAY1)?(?:-ONGOINGPERF1)?(?:-GAPPROOF1)?$/);assert.equal(p.module_stamps.find(s=>s.symbol===symbol).expected,stamp);
 }
 const window={KM:{passwordAccess:{assertWriteAllowed(){}}}},c=vm.createContext({window,URL,location:{href:'https://fixture.invalid/'},navigator:{},document:{readyState:'loading',addEventListener(){},querySelectorAll:()=>[]}});
 vm.runInContext(read('production-config.js'),c);const config=window.KM_PRODUCTION_CONFIG_;
 window.fetch=async()=>({json:async()=>({success:true,production_gate:{...config,environment:'KM_PRODUCTION',policy_sha256:'4e1ad624679af1d1f6867c8dc6372af62e73b8cee10a211b1a0c3c00daefc1af',bound_equals_constant:true,module_stamps_ok:true,flat_v2:true,administration_enabled:false,ai_plan_enabled:false,order_planning_ai_plan_enabled:true}})});
 vm.runInContext(read('production-guard.js'),c);await window.KM_PRODUCTION_GUARD_.ready();assert.equal(window.KM_PRODUCTION_GUARD_.isActionAllowed('recommendation.workspace.get'),true);assert.equal(window.KM_PRODUCTION_GUARD_.isActionAllowed('requestOrderDraft.job.start'),false);
});
