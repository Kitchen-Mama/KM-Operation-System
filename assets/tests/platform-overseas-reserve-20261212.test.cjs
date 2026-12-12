'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),test=require('node:test');
const read=f=>fs.readFileSync('assets/specs/active/apps-script/'+f,'utf8');
const H=new Function(read('90_generated_supply_planning_bundle.gs')+'\n'+read('42_api_v1_recommendation_workspace.gs')+'\n'+read('43_api_v1_gap_materialization.gs')+
 '\nreturn {handle:handleRecommendationWorkspaceGet_,pool:gapOpReadSupplyPoolFacts_,map:gapOpMapFromLines_,expand:recoWsExpandMarketplace_};')();
function table(rows){const headers=[...new Set(rows.flatMap(Object.keys))];return {headers,rows:rows.map(r=>headers.map(k=>r[k]??''))};}
function world(options={}){
 const co=options.company||'ResUS',scope={company:co,country:'US',marketplace:'Amazon'},sku='SKU';
 const data={
  marketplaceSkus:['Amazon','Walmart','EBay'].map(marketplace=>({...scope,marketplace,sku,site_sku:marketplace==='EBay'?'SKU-USED':sku,
   inventory_condition:marketplace==='EBay'?'LIKE_NEW':'NEW',marketplace_sku_status:'Active',replenishment_model:'forecast_driven',fulfillment_model:marketplace==='Amazon'?'platform_fulfilled':'self_fulfilled'})),
  marketplaces:['Amazon','Walmart','EBay'].map(marketplace=>({...scope,marketplace,marketplace_id:marketplace,fulfillment_model:marketplace==='Amazon'?'platform_fulfilled':'self_fulfilled',status:'active',allocation_priority:marketplace==='Amazon'?100:90})),
  warehouses:[{warehouse_id:'WH',company:co,country:'US',warehouse_type:'3PL',warehouse_purpose:'GENERAL',is_active:true,is_factory_warehouse:false},
   {warehouse_id:'FBA',company:co,country:'US',warehouse_type:'FBA',is_active:true},
   {warehouse_id:'OTHER',company:'OTHER',country:'US',warehouse_type:'3PL',is_active:true},
   {warehouse_id:'USED',company:co,country:'US',warehouse_type:'3PL',warehouse_purpose:'REFURBISH',is_active:true}],
  overseasInventorySnapshot:[{warehouse_id:'WH',sku,wh_available_stock:320,snapshot_date:'2026-12-11'},
   {warehouse_id:'OTHER',sku,wh_available_stock:9999,snapshot_date:'2026-12-11'},
   {warehouse_id:'USED',sku,wh_available_stock:888,snapshot_date:'2026-12-11'}],
  replenishmentDemandAllocationRules:['Walmart','EBay'].map(marketplace=>({...scope,marketplace,allocation_rule_id:marketplace,destination_warehouse_id:'WH',forecast_allocation_ratio:1,sales_allocation_ratio:1,status:'active'})),
  fcRegularForecast:[{...scope,sku,year:2026,dec:15000},{...scope,sku,year:2027,jan:9813,feb:8600,mar:8170,apr:0},
   {...scope,marketplace:'Walmart',sku,year:2026,dec:0}],
  fcSpecialEvents:[{...scope,sku,event_fc_id:'EVENT',event_start_date:'2027-03-22',event_end_date:'2027-03-26',fc_qty:4500}],
  fcTargetRules:[],skuDetails:[{sku,units_per_carton:40}],amazonDailySalesSnapshot:[],
  amazonInventorySnapshot:[{...scope,sku,available_qty:0,fc_transfer_qty:1945,fc_processing_qty:1956}],
  shipments:[{shipment_id:'DEC',...scope,status:'in_transit',eta:'2026-12-20',destination_warehouse_id:'FBA'},
   {shipment_id:'JAN',...scope,status:'shipped',eta:'2027-01-15',destination_warehouse_id:'FBA'}],
  shipmentLines:[{shipment_id:'DEC',shipment_line_id:'DEC-L',sku,shipment_qty:7400,shipment_received_qty:0},
   {shipment_id:'JAN',shipment_line_id:'JAN-L',sku,shipment_qty:3200,shipment_received_qty:0}],
  factoryStock:[],purchaseOrderLines:[],requestOrderLineSources:[]
 };
 const sheetNames={marketplaceSkus:'marketplace_skus',marketplaces:'marketplaces',warehouses:'warehouses',overseasInventorySnapshot:'overseas_inventory_snapshot',
  replenishmentDemandAllocationRules:'replenishment_demand_allocation_rules',fcRegularForecast:'fc_regular_forecast',factoryStock:'factory_stock'};
 const snapshots=()=>Object.fromEntries(Object.entries(data).map(([k,rows])=>[k,table(rows)]));
 const ss={getSheetByName(name){const k=Object.keys(sheetNames).find(k=>sheetNames[k]===name);if(!k)return null;const grid=()=>{const t=table(data[k]);return [t.headers,...t.rows];};return {
  getLastRow:()=>grid().length,getLastColumn:()=>grid()[0].length,getDataRange:()=>({getValues:grid}),
  getRange:(r,c,nr,nc)=>({getValues:()=>grid().slice(r-1,r-1+nr).map(row=>row.slice(c-1,c-1+nc))})};}};
 function handle(marketplace='Amazon',daily=true){const io={now:()=>0,nextSeq:()=>1,openTarget:()=>ss,configMonth:()=> '2026-12',configDate:()=> '2026-12-11',readCanonicalSnapshots:()=>({snapshots:snapshots()})};
  if(daily)io.inventoryContextForScope=()=>({calculationDate:'2026-12-11',calculationMonth:'2026-12',planningCycle:'RECO-2026-12',timezone:'America/Los_Angeles'});
  const env=H.handle({payload:{scope:{...scope,marketplace},pagination:{page:1,size:100}}},io);assert.equal(env.success,true,JSON.stringify(env));return env.data.lines[0];}
 return {data,ss,scope,sku,snapshots,handle};
}
test('platform gets company/condition-scoped 3PL reserve without adding it to FBA sellable stock',()=>{
 const w=world(),before=JSON.stringify(w.data),l=w.handle();assert.equal(l.blocked,false,l.blockedReason);
 assert.equal(l.currentStockQty,3901);assert.equal(l.overseasAllocation.openingQty,320);
 assert.equal(l.overseasAllocation.siteAllocations.find(s=>s.marketplace==='Amazon').openingQty,320);
 assert.equal(JSON.stringify(w.data),before);
});
test('monthly pool ignores Like New and the explicitly skipped missing-year scope',()=>{
 const w=world(),p=H.pool(w.ss,'2026-12');assert.equal(p.overseasPoolsByKey['ResUS||US||SKU'][0].effectiveSupplyQty,320);
 assert(!p.overseasPoolsByKey['ResUS||US||SKU'].some(p=>p.warehouseId==='USED'));
});
test('a real active New self receiver keeps shared stock held instead of funding two sites',()=>{
 const w=world();w.data.fcRegularForecast.push({...w.scope,marketplace:'Walmart',sku:w.sku,year:2027,jan:100,feb:100,mar:100,apr:0});
 const p=H.pool(w.ss,'2026-12');assert(!p.overseasPoolsByKey['ResUS||US||SKU']);assert(p.heldOverseasPools.some(p=>p.reason==='SHARED_WITH_SELF_FULFILLED'));
});
test('ResUS Walmart missing next-year FC is explicitly skipped with blank recommendations',()=>{
 const w=world(),l=w.handle('Walmart',false);assert.equal(l.skipped,true);assert.match(l.blockedReason,/FORECAST_YEAR_NOT_CONFIGURED/);
 const row=H.map([l],{...w.scope,marketplace:'Walmart'},w.sku,'2026-12');assert.equal(row.calculation_status,'SKIPPED');assert.equal(row.t1_suggested_qty,null);
});
test('adding valid next-year FC resumes the skipped scope automatically',()=>{
 const w=world();w.data.fcRegularForecast.push({...w.scope,marketplace:'Walmart',sku:w.sku,year:2027,jan:100,feb:100,mar:100,apr:0});
 assert.notEqual(w.handle('Walmart',false).skipped,true);
});

test('an invalid existing future-year FC stays blocked for review, not hidden as missing',()=>{
 const w=world();w.data.fcRegularForecast.push({...w.scope,marketplace:'Walmart',sku:w.sku,year:2027,jan:'invalid',feb:100,mar:100,apr:0});
 const l=w.handle('Walmart',false);assert.notEqual(l.skipped,true);assert.equal(l.blocked,true);assert(!/FORECAST_YEAR_NOT_CONFIGURED/.test(l.blockedReason||''));
});
test('KM Target is skipped only while its next-year FC is absent',()=>{
 const w=world({company:'KM'});
 for(const k of ['marketplaceSkus','marketplaces','fcRegularForecast','replenishmentDemandAllocationRules'])for(const r of w.data[k])if(r.marketplace==='Walmart')r.marketplace='Target';
 assert.equal(w.handle('Target',false).skipped,true);
 w.data.fcRegularForecast.push({...w.scope,marketplace:'Target',sku:w.sku,year:2027,jan:0,feb:0,mar:0,apr:0});
 assert.notEqual(w.handle('Target',false).skipped,true);
});
test('an unconfigured platform with no inventory source cannot acquire automatic 3PL membership',()=>{
 const w=world();w.data.marketplaces.push({...w.scope,marketplace:'Other Platform',marketplace_id:'MP-OTHER',fulfillment_model:'platform_fulfilled',status:'active',allocation_priority:50});
 w.data.marketplaceSkus.push({...w.data.marketplaceSkus[0],marketplace:'Other Platform'});
 w.data.fcRegularForecast.push({...w.scope,marketplace:'Other Platform',sku:w.sku,year:2027,jan:9999,feb:9999,mar:9999,apr:0});
 assert.equal(w.handle().overseasAllocation.openingQty,320);
});
test('dated receipts preserve the T1 gap; 3PL reduces net procurement once',()=>{
 const w=world(),r={snapshots:w.snapshots()},alloc={};
 alloc['ResUS||US||Amazon||SKU']={overseasCoveredQty:320,factoryCoveredQty:2730};
 const l=H.expand(r,w.scope,w.sku,w.sku,{calculationDate:'2026-12-11',calculationMonth:'2026-12',planningCycle:'RECO-2026-12'},{formulaVersion:'TEST',sourceDataAsOf:'2026-12-11'},alloc);
 assert.deepEqual(l.monthlyProjection.map(r=>r.remainingGapQty),[8189,5400,12670,0]);
 assert.deepEqual(l.monthlyProjection.map(r=>r.productionBatchQty),[5160,5400,12680,0]);
});
