'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const H=require('./po-main-core-helpers.cjs'),{extract}=require('./fixtures/po-main-frontend-extract.cjs');
function world(platform=true) {
 const ctx=vm.createContext({H,plain:H.plain});
 vm.runInContext(extract(H.read('assets/tests/site-inventory-display-batches-20261214.test.cjs'),n=>['world','table'].includes(n),()=>false).map(x=>x.text).join('\n'),ctx);
 const w=ctx.world(3);w.scope.marketplace='Amazon';
 for(const rows of Object.values(w.rows))for(const r of rows)if(r.marketplace==='Target Plus')r.marketplace='Amazon';
 w.rows.marketplaces.find(r=>r.marketplace==='Amazon').fulfillment_model=platform?'platform_fulfilled':'self_fulfilled';
 w.rows.marketplaceSkus.filter(r=>r.marketplace==='Amazon').forEach(r=>{r.replenishment_model='sales_driven';});
 w.rows.amazonInventorySnapshot=w.skus.map(sku=>({...w.scope,sku,available_qty:10}));
 w.rows.amazonDailySalesSnapshot=w.skus.flatMap(sku=>Array.from({length:30},(_,i)=>({...w.scope,sku,channel:'Amazon',snapshot_date:new Date(Date.UTC(2026,10,13+i)).toISOString().slice(0,10),sales_units:10})));
 w.rows.shipments=[{...w.scope,shipment_id:'DRAFT-SYNTHETIC',status:'draft',eta:'',destination_warehouse_id:platform?'FBA-SYNTHETIC':'KM-AMZLGS'}];
 w.rows.shipmentLines=w.skus.map((sku,i)=>({shipment_id:'DRAFT-SYNTHETIC',shipment_line_id:'LINE-'+i,sku,shipment_qty:1000,shipment_received_qty:0}));
 return w;
}
const display={readPurpose:'SITE_INVENTORY_DISPLAY'};
test('published baseline reproduces the coupled blank sales and stock for an undated draft',()=>{
 const w=world(),cp=require('node:child_process');
 vm.runInContext(cp.execFileSync('git',['show','d37bf9d0:assets/specs/active/apps-script/42_api_v1_recommendation_workspace.gs'],{encoding:'utf8',maxBuffer:4*1024*1024}),w.c);
 const l=w.run(display).data.lines[0];assert(l.blocked);assert.match(l.blockedReason,/PLANNED_SHIPMENT_ETA_MISSING/);
 assert(l.horizonBasis==null);assert.equal(l.overseasAllocation,undefined);
});
test('undated drafts preserve verified sales and net available stock without releasing the planning hold',()=>{
 for(const platform of [true,false]){
  const w=world(platform),before=JSON.stringify(w.rows),e=w.run(display);
  assert.equal(e.success,true,JSON.stringify(e));
  for(const l of e.data.lines){
   assert.equal(l.blocked,true);assert.match(l.blockedReason,/PLANNED_SHIPMENT_ETA_MISSING/);
   assert.equal(l.horizonBasis.avgSalesPerDay,10);assert.equal(l.horizonBasis.independentSalesDisplay,true);
   assert.equal(l.recommendedQty,null);assert(l.horizons==null);
   const view=l.availableStockDisplay;assert(view,JSON.stringify(l));
   assert.equal(view.recommendationBlocked,true);assert.equal(view.basis,'WH_AVAILABLE_STOCK_NET_OF_RESERVATIONS');
   assert.equal(view.overseasAllocation.siteAllocations.reduce((n,r)=>n+r.openingQty,0),200);
   assert(view.overseasAllocation.reconciliation.every(r=>r.poolQty===100));
   assert(view.overseasAllocation.reconciliation.every(r=>r.lotId.startsWith('STOCK:')),'undated draft must not become supply');
  }
  assert.equal(JSON.stringify(w.rows),before,'no source rows changed or reservations deducted twice');
 }
});
test('normal recommendation and Order Planning retain the identical ETA hold and no display-only values',()=>{
 const w=world();
 for(const p of [{},{planningProduct:'ORDER_PLANNING'},{planningProduct:'ORDER_PLANNING',...display}]){
  const e=w.run(p);assert.equal(e.success,true);
  for(const l of e.data.lines){assert(l.blocked);assert(l.horizonBasis==null);assert.equal(l.availableStockDisplay,undefined);assert.equal(l.recommendedQty,null);}
 }
});
test('missing, duplicate and invalid available stock never become verified zero or a shared physical total',()=>{
 for(const mutate of [w=>{w.rows.overseasInventorySnapshot=[];},w=>{w.rows.overseasInventorySnapshot.push({...w.rows.overseasInventorySnapshot[0]});},w=>{w.rows.overseasInventorySnapshot[0].wh_available_stock='bad';}]){
  const w=world();mutate(w);const l=w.run(display).data.lines[0];
  assert.equal(l.availableStockDisplay,undefined);assert(l.blocked);assert.equal(l.horizonBasis.avgSalesPerDay,10);
 }
});
test('sales quality is independent: failed trusted sales resolver cannot become an average of zero',()=>{
 const w=world();w.c.recoWsResolveSalesRate_=()=>({ok:false,reason:'SYNTHETIC_SALES_QUALITY_ERROR'});
 for(const l of w.run(display).data.lines){assert.equal(l.horizonBasis.avgSalesPerDay,null);assert.equal(l.horizonBasis.basisQualityError,'SYNTHETIC_SALES_QUALITY_ERROR');assert(l.blocked);}
});
test('existing sales basis, skipped SKU and non-ETA holds cannot be replaced with an available-stock bypass',()=>{
 const w=world(),line={blocked:true,blockedReason:'SHIPMENT_DUPLICATE_CONFLICT',recommendationMode:'MARKETPLACE_ORDER_NEED',horizonBasis:{avgSalesPerDay:7}};
 w.c.recoWsAttachDisplaySales_(line,{},w.scope,'S000',{},'MARKETPLACE');assert.equal(line.horizonBasis.avgSalesPerDay,7);
 w.c.recoWsAttachAvailableStockDisplay_(line,{},null,w.scope,'S000',null,{},{});assert.equal(line.availableStockDisplay,undefined);
 w.rows.marketplaceSkus.forEach(r=>{if(r.sku==='S000')r.marketplace_sku_status='Inactive';});
 const l=w.run(display).data.lines.find(l=>l.sku==='S000');assert(l.skipped);assert.equal(l.availableStockDisplay,undefined);assert(l.horizonBasis==null);
});
test('client renders only reconciled display stock while preserving the blocked canonical line and its sales tag',()=>{
 const w=world(),raw=w.run(display).data.lines[0],c=vm.createContext({Number,JSON,Array,String,isFinite});
 const names=['_irRecoMapLine','_irNumOrNull','_irRecoMapHorizon','_irSiteOverseasAllocation_','_irSiteOverseasProject_'];
 vm.runInContext(extract(H.read('assets/js/pages/inventory-replenishment.js'),n=>names.includes(n),()=>false).map(x=>x.text).join('\n'),c);
 const line=c._irRecoMapLine(raw);assert.equal(line.horizonBasis.independentSalesDisplay,true);assert.equal(line.blocked,true);
 c._irSiteOverseasPhysical_={scope:'C',bySku:{}};c._irAppliedScopeKey_=()=> 'C';c._irRecommendationWorkspaceEnabled=()=>true;c._irResultMatchesAppliedScope_=()=>true;
 c._irRecoState={status:'READY',scope:w.scope,linesBySku:{S000:[line]}};
 let stock=c._irSiteOverseasAllocation_('S000');assert.equal(typeof stock.qty,'number');assert.match(stock.reason,/after reservations/);
 assert.notEqual(stock.qty,200,'site attribution is not the whole shared pool');
 line.availableStockDisplay.overseasAllocation.reconciliation[0].poolQty+=1;
 stock=c._irSiteOverseasAllocation_('S000');assert.equal(stock.qty,null);assert.equal(stock.text,'Unallocated');
});
