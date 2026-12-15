'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const {loadBundle,loadGs,read}=require('./po-main-core-helpers.cjs');
const {extract}=require('./fixtures/po-main-frontend-extract.cjs');
function table(rows){const headers=[...new Set(rows.flatMap(Object.keys))];return {headers,rows:rows.map(r=>headers.map(k=>r[k]??''))};}
function world(platform=false){
 const c=loadGs(loadBundle(),'42_api_v1_recommendation_workspace'),sites=platform?['Amazon']:['Shopify','Target Plus'];
 const scope={company:'KM',country:'US',marketplace:sites[0],sku:'S'};
 const rows={marketplaceSkus:sites.map(marketplace=>({...scope,marketplace,site_sku:'S',inventory_condition:'NEW',marketplace_sku_status:'Active',replenishment_model:'forecast_driven'})),
 marketplaces:sites.map(marketplace=>({...scope,marketplace,marketplace_id:marketplace,fulfillment_model:platform?'platform_fulfilled':'self_fulfilled',status:'active',allocation_priority:100})),
 warehouses:[{warehouse_id:'WH',company:'KM',country:'US',warehouse_type:'3PL',is_factory_warehouse:false,is_active:true}],
 overseasInventorySnapshot:[{warehouse_id:'WH',sku:'S',wh_available_stock:100}],amazonInventorySnapshot:[{...scope,available_qty:12}],
 fcRegularForecast:sites.flatMap(marketplace=>[2026,2027].map(year=>({...scope,marketplace,year,jan:310,feb:280,mar:310,apr:300,dec:310}))),
 skuDetails:[{sku:'S',units_per_carton:10}],replenishmentDemandAllocationRules:[],fcTargetRules:[],fcSpecialEvents:[],shipments:[],shipmentLines:[]};
 const io={now:()=>0,nextSeq:()=>1,openTarget:()=>({getSheetByName(){throw Error('unexpected sheet read');}}),configMonth:()=> '2026-12',configDate:()=> '2026-12-12',
 readCanonicalSnapshots:(_ss,options)=>{if(options)assert(!options.only.includes('purchaseOrderLines'));return {snapshots:Object.fromEntries(Object.entries(rows).map(([k,r])=>[k,table(r)]))};}};
 return {c,rows,scope,run(extra={}){return c.handleRecommendationWorkspaceGet_({payload:{scope,planningProduct:'ORDER_PLANNING',readPurpose:'STOCK_DISPLAY',...extra}},io);}};
}
test('stock-only handler bypasses PO admission, global surplus and production calculation; shared stock is conserved',()=>{
 const w=world(),before=JSON.stringify(w.rows);
 for(const name of ['recoWsFormalPoLines_','recoWsOngoingGlobal_','recoWsProductionTimingInput_','recoWsBuildMonthlyProjection_'])w.c[name]=()=>{throw Error('stock display invoked '+name);};
 const e=w.run();assert.equal(e.success,true,JSON.stringify(e));assert.equal(e.meta.readPurpose,'STOCK_DISPLAY');
 const l=e.data.lines[0];assert.equal(l.blocked,false,l.blockedReason);assert.equal(l.monthlyProjection,undefined);assert.equal(l.ongoingAllocationVersion,undefined);
 assert.equal(l.recommendedQty,null);assert.equal(l.overseasAllocation.planningProduct,'ORDER_PLANNING');
 assert.equal(l.overseasAllocation.siteAllocations.reduce((n,s)=>n+s.openingQty,0),100);assert.equal(JSON.stringify(w.rows),before);
});
test('platform with no eligible overseas pool returns verified empty without invoking monthly projection',()=>{
 const w=world(true);w.rows.warehouses=[];w.rows.overseasInventorySnapshot=[];
 w.c.recoWsExpandMarketplace_=()=>{throw Error('unnecessary procurement projection');};
 const e=w.run();assert.equal(e.success,true,JSON.stringify(e));assert.equal(e.data.lines[0].platformOverseasStatus.state,'EMPTY');
});
test('platform reserve matches the full planning allocation without PO or production work',()=>{
 const w=world(true),full=w.run({readPurpose:null});assert.equal(full.success,true,JSON.stringify(full));
 for(const name of ['recoWsFormalPoLines_','recoWsOngoingGlobal_','recoWsProductionTimingInput_','recoWsBuildMonthlyProjection_'])w.c[name]=()=>{throw Error('unnecessary '+name);};
 const e=w.run();assert.equal(e.success,true,JSON.stringify(e));assert.equal(e.data.lines[0].blocked,false,e.data.lines[0].blockedReason);
 assert.deepEqual(JSON.parse(JSON.stringify(e.data.lines[0].overseasAllocation)),JSON.parse(JSON.stringify(full.data.lines[0].overseasAllocation)));
});
test('stock-only and full planning caches cannot share incomplete recommendation lines',()=>{
 const w=world(),cache={};const original=w.c.recoWsDailyWarehouse_;
 w.c.recoWsDailyWarehouse_=(r,...args)=>{r.__dailyWarehouseCache=cache;return original(r,...args);};
 const s=w.run(),p=w.run({readPurpose:null});assert.equal(s.success,true);assert.equal(p.success,true,JSON.stringify(p));
 assert.equal(s.data.lines[0].monthlyProjection,undefined);assert.equal(p.data.lines[0].monthlyProjection.length,4);
});
function uiHost(){
 const item={company:'KM',country:'US',marketplace:'Shopify',sku:'S',orderQty:123},calls=[],queue=[];
 const host={Promise,Date,requestOrderState:{data:[item]},_roOverseasScopes_:{},_roOverseasReads_:{},_roOverseasAllocationEpoch_:1,_roOverseasQueue_:queue,
 _opRecoScopeFor:x=>x,_roOverseasKey_:x=>x.sku,_roDrainOverseasAllocation_:()=>{},document:{querySelectorAll:()=>[]},
 _opGapRun_:{phase:'RUNNING'},_opGapRunAffects_:()=>true,
 window:{KM:{api:{getWorkspace:(_n,p)=>{calls.push(p);return Promise.resolve({success:true,meta:{readPurpose:'STOCK_DISPLAY',warehouseAllocationVersion:'WAREHOUSE_STOCK_18D_FC_V1',calculationDate:'2026-12-12'},data:{scope:item,pagination:{page:1,total:1,totalPages:1},dataVersion:{},lines:[{recommendationLineId:'L',sku:'S',overseasAllocation:{version:'WAREHOUSE_STOCK_18D_FC_V1',calculationDate:'2026-12-12',planningProduct:'ORDER_PLANNING',siteAllocations:[{...item,fulfillmentModel:'self_fulfilled',openingQty:7,incomingQty:0}]}}]}});}}}}};
 const c=vm.createContext(host);vm.runInContext(extract(read('assets/js/pages/request-order.js'),n=>['_roReadOverseasAllocation_','_roAllocationPages_','_roApplyOngoingPlan_'].includes(n),()=>false).map(x=>x.text).join('\n'),c);
 return {c,item,calls,queue};
}
test('running gap job does not delay inventory and ongoing errors never overwrite confirmed stock or manual quantity',async()=>{
 const {c,item,calls,queue}=uiHost();c._roReadOverseasAllocation_(item);assert.equal(queue.length,1);await queue.shift().run();
 assert.equal(calls[0].readPurpose,'STOCK_DISPLAY');assert.equal(c._roOverseasReads_.S.qty,7);
 await c._roReadOverseasAllocation_(item,true);assert.equal(item.ongoingPlanningState,'RECALCULATING');assert.equal(calls.length,1);
 c._opGapRun_.phase='DONE';c.window.KM.api.getWorkspace=()=>Promise.resolve({success:false,errors:[{code:'ONGOING_FAILED'}]});
 c._roReadOverseasAllocation_(item,true);await queue.shift().run();
 assert.equal(item.ongoingPlanningState,'ERROR');assert.match(item.ongoingPlanningError,/ONGOING_FAILED/);assert.equal(c._roOverseasReads_.S.qty,7);assert.equal(item.orderQty,123);
});
test('only the exact monthly product/date response can populate stock; confirmed cache is reused',async()=>{
 const {c,item,queue,calls}=uiHost();c._roReadOverseasAllocation_(item);await queue.shift().run();
 await c._roReadOverseasAllocation_(item);assert.equal(calls.length,1);assert.equal(queue.length,0);
 for(const mismatch of [{planningProduct:'INVENTORY'},{calculationDate:'2026-12-11'}]){
  const h=uiHost(),fetch=h.c.window.KM.api.getWorkspace;h.c.window.KM.api.getWorkspace=async(...args)=>{const e=await fetch(...args);Object.assign(e.data.lines[0].overseasAllocation,mismatch);return e;};
  h.c._roReadOverseasAllocation_(h.item);await h.queue.shift().run();assert.equal(h.c._roOverseasReads_.S.state,'ERROR');
 }
});
test('platform incoming uses only FBA master destinations; overseas incoming stays in its own column',async()=>{
 const onWay=require('../js/core/shipment-on-way-display.js'),sc={company:'KM',country:'US',marketplace:'Amazon'};
 const model={getShipments:[{...sc,shipmentId:'P',status:'in_transit',destinationWarehouseId:'FBA'},{...sc,shipmentId:'O',status:'shipped',destinationWarehouseId:'WH'}],
 getShipmentLines:[{shipmentId:'P',shipmentLineId:'PL',sku:'S',shipmentQty:80,shipmentReceivedQty:10},{shipmentId:'O',shipmentLineId:'OL',sku:'S',shipmentQty:100,shipmentReceivedQty:20}],
 getShippingPlans:[],getShippingPlanLines:[],getWarehouses:[{warehouseId:'FBA',warehouseType:'FBA'},{warehouseId:'WH',warehouseType:'3PL'}]};
 const before=JSON.stringify(model),opts={platformOnly:true,dispatchedOnly:true},r=onWay.project(model,sc,opts);
 assert.equal(r.state,'READY');assert.equal(r.totals.s,70);assert.equal(JSON.stringify(model),before);
 model.getShipments[1].destinationWarehouseId='UNKNOWN';assert.equal(onWay.project(model,sc,opts).code,'SHIPMENT_DESTINATION_TYPE_UNKNOWN');
 model.getShipments[1].destinationWarehouseId='WH';const calls=[],tables=['shipments','shipment_lines','shipping_plans','shipping_plan_lines'];
 const reader=onWay.createReader({...opts,api:{getWorkspace:async(_n,p)=>{calls.push(p);return {success:true,data:p.only[0]==='warehouses'?{warehouses:model.getWarehouses,capped:{warehouses:false},requestEcho:{only:['warehouses']}}:
 {...Object.fromEntries(tables.map((t,i)=>[t,model[['getShipments','getShipmentLines','getShippingPlans','getShippingPlanLines'][i]]])),capped:Object.fromEntries(tables.map(t=>[t,false])),requestEcho:{siteScope:p.siteScope,only:tables}}};}},adapt:()=>model});
 const a=await reader.read(sc),b=await reader.read(sc);assert.equal(a.totals.s,70);assert.equal(b,a);assert.equal(calls.length,2);
 assert.deepEqual(calls[1].only,['warehouses']);assert.equal(calls[1].siteScope,undefined);
});
test('inventory jobs precede queued ongoing work',async()=>{
 const jobs=[],queue=[],host={Promise,_roOverseasQueue_:queue,_roOverseasAllocationEpoch_:1,_roOverseasActive_:0};
 const c=vm.createContext(host);vm.runInContext(extract(read('assets/js/pages/request-order.js'),n=>n==='_roDrainOverseasAllocation_',()=>false).map(x=>x.text).join('\n'),c);
 const done=[];for(const [name,stockOnly]of [['ongoing',false],['stock',true]])done.push(new Promise(resolve=>queue.push({epoch:1,stockOnly,resolve,run:()=>{jobs.push(name);return Promise.resolve();}})));
 c._roDrainOverseasAllocation_();await Promise.all(done);assert.deepEqual(jobs,['stock','ongoing']);
});
test('stock-display release pins the modified module and keeps the exact parent non-AI-only',async()=>{
 const crypto=require('node:crypto'),r={};vm.runInNewContext(read('assets/specs/active/apps-script/01_router.gs'),r);
 const profile={...r.RTR_PRODUCTION_PROFILE_};delete profile.policy_sha256;
 assert.equal(crypto.createHash('sha256').update(JSON.stringify(profile)).digest('hex'),r.RTR_PRODUCTION_PROFILE_.policy_sha256);
 const stamp=profile.module_stamps.find(s=>s.symbol==='RECO_WS_BUILD_VERSION_').expected;assert.match(stamp,/-READFIX1-STOCKDISPLAY1-ONGOINGPERF1-GAPPROOF1-READYFCZERO1-CONDVIEWIDX1-SITEDISPLAY1$/);
 assert(read('assets/specs/active/apps-script/42_api_v1_recommendation_workspace.gs').includes('"'+stamp+'"'));
 assert(read('assets/specs/active/apps-script/63_api_v1_system_health.gs').includes('"'+stamp+'"'));
 assert(read('index.html').includes('assets/js/api/km-api-foundation.js?v=site-display-dto-20261215-v1'));
 assert(read('index.html').includes('assets/js/core/shipment-on-way-display.js?v=planning-ongoing-performance-20261212-v1'));
 for(const f of ['production-config.js','production-guard.js'])assert(read('index.html').includes(f+'?v=factory-promotion-targetplus-20261214-v1'));
 assert(read('index.html').includes('assets/js/pages/request-order.js?v=ai-plan-submitted-preserve-20261214-v1'));
 assert(read('index.html').includes('assets/css/pages/request-order.css?v=planning-gap-zh-20261213-v1'));
 assert(read('index.html').includes('assets/js/utils/scope-select-modal.js?v=planning-ai-all-20261213-v1'));
 const window={KM:{passwordAccess:{assertWriteAllowed(){}}}},c=vm.createContext({window,URL,location:{href:'https://fixture.invalid/'},navigator:{},document:{readyState:'loading',addEventListener(){},querySelectorAll:()=>[]}});
 vm.runInContext(read('production-config.js'),c);const config=window.KM_PRODUCTION_CONFIG_;
 window.fetch=async()=>({json:async()=>({success:true,production_gate:{...config,environment:'KM_PRODUCTION',policy_sha256:'1dae4b8a91b0a65f7f976942b5d01ecebeec65d9c0396a18beee2d41006c51ac',bound_equals_constant:true,module_stamps_ok:true,flat_v2:true,administration_enabled:false,ai_plan_enabled:false,order_planning_ai_plan_enabled:true}})});
 vm.runInContext(read('production-guard.js'),c);await window.KM_PRODUCTION_GUARD_.ready();assert.equal(window.KM_PRODUCTION_GUARD_.isActionAllowed('recommendation.workspace.get'),true);assert.equal(window.KM_PRODUCTION_GUARD_.isActionAllowed('requestOrderDraft.job.start'),false);
});
