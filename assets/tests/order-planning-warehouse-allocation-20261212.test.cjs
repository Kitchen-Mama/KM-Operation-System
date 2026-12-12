'use strict';
const fs = require('node:fs'), assert = require('node:assert/strict');
const read = f => fs.readFileSync('assets/specs/active/apps-script/' + f, 'utf8');
const H = new Function(read('90_generated_supply_planning_bundle.gs') + '\n' + read('42_api_v1_recommendation_workspace.gs') +
  '\n' + read('43_api_v1_gap_materialization.gs') + '\nreturn {handle:handleRecommendationWorkspaceGet_,map:gapOpMapFromLines_};')();
function table(rows) { const headers = [...new Set(rows.flatMap(Object.keys))]; return {headers, rows:rows.map(r=>headers.map(k=>r[k] ?? ''))}; }
function objects(t) { return t.rows.map(r=>Object.fromEntries(t.headers.map((k,i)=>[k,r[i]]))); }
function world(options = {}) {
  const sites = ['Shopify','Target Plus'], snapshots = {
    marketplaceSkus:table(sites.map(marketplace=>({company:'KM',country:'US',marketplace,sku:'SKU',site_sku:'SKU',
      marketplace_sku_status:'Active',inventory_condition:'NEW',replenishment_model:'forecast_driven',fulfillment_model:'self_fulfilled'}))),
    marketplaces:table(sites.map(marketplace=>({company:'KM',country:'US',marketplace,marketplace_id:marketplace,
      fulfillment_model:'self_fulfilled',status:'active',allocation_priority:marketplace==='Shopify'?90:105}))),
    skuDetails:table([{sku:'SKU',units_per_carton:10}]),
    warehouses:table([{warehouse_id:'WH',company:'KM',country:'US',warehouse_type:'3PL',is_active:true,is_factory_warehouse:false}]),
    replenishmentDemandAllocationRules:table([]),
    fcRegularForecast:table(sites.flatMap(marketplace=>[2026,2027].map(year=>({company:'KM',country:'US',marketplace,sku:'SKU',year,
      jan:310,feb:280,mar:310,apr:300,may:310,jun:300,jul:310,aug:310,sep:300,oct:310,nov:300,dec:310})))),
    overseasInventorySnapshot:table(options.missingStock?[]:[{warehouse_id:'WH',sku:'SKU',wh_available_stock:options.stock ?? 15,snapshot_date:'2026-11-24'}]),
    fcSpecialEvents:table([]),fcTargetRules:table([]),amazonDailySalesSnapshot:table([]),
    shipments:table(options.shipments||[]),shipmentLines:table(options.shipmentLines||[])
  };
  const cache = {}, ss = {getSheetByName:()=>null};
  function handle(marketplace, daily = false) {
    const io = {now:()=>0,nextSeq:()=>1,openTarget:()=>ss,configMonth:()=> '2026-11',configDate:()=> '2026-11-24',
      readCanonicalSnapshots:()=>({snapshots,__dailyWarehouseCache:cache})};
    if(daily) io.inventoryContextForScope=()=>({calculationDate:'2026-11-24',calculationMonth:'2026-11',planningCycle:'RECO-2026-11',timezone:'America/Los_Angeles'});
    const env=H.handle({requestId:'SYNTHETIC',payload:{scope:{company:'KM',country:'US',marketplace},pagination:{page:1,size:100}}},io);
    assert.equal(env.success,true,JSON.stringify(env));return env.data.lines[0];
  }
  return {snapshots,handle};
}
let passed=0;
function test(name,run){run();passed++;console.log('PASS '+name);}
function ready(line){assert.equal(line.blocked,false,line.blockedReason);assert.equal(line.monthlyProjection.length,4);}
test('monthly self fulfillment works without legacy rules, shares or sales history',()=>{
  const w=world(), before=JSON.stringify(w.snapshots), shop=w.handle('Shopify'),target=w.handle('Target Plus');
  ready(shop);ready(target);assert.deepEqual([shop.currentStockQty,target.currentStockQty],[10,5]);
  assert.deepEqual(shop.monthlyProjection.map(r=>r.demandQty),[310,310,280,310]);
  assert.equal(H.map([shop],{company:'KM',country:'US',marketplace:'Shopify'},'SKU','2026-11').calculation_status,'READY');
  assert.equal(JSON.stringify(w.snapshots),before);
});
test('cache never mixes daily and monthly demand projections',()=>{
  for(const dailyFirst of [false,true]){const w=world();const a=w.handle('Shopify',dailyFirst),b=w.handle('Shopify',!dailyFirst);
    const monthly=dailyFirst?b:a,daily=dailyFirst?a:b;ready(monthly);assert.equal(daily.blocked,false);
    assert.equal(monthly.monthlyProjection[0].month,'2026-12');
    assert.equal(monthly.overseasAllocation.planningProduct,'ORDER_PLANNING');
    assert.equal(daily.overseasAllocation.planningProduct,'INVENTORY');}
});
test('warehouse stock remains unknown, never a zero fallback',()=>{assert.equal(world({missingStock:true}).handle('Shopify').blocked,true);});
test('site request order cannot change allocation',()=>{const w=world();assert.equal(w.handle('Target Plus').currentStockQty,5);assert.equal(w.handle('Shopify').currentStockQty,10);});
test('stock is conserved across two sites and carton carry stays monthly',()=>{
  const w=world({stock:10000}),a=w.handle('Shopify'),b=w.handle('Target Plus');ready(a);ready(b);
  assert.equal(a.currentStockQty+b.currentStockQty,10000);
  for(const l of [a,b]) { assert.equal(l.monthlyProjection.reduce((n,r)=>n+r.productionBatchQty,0),0);
    assert.equal(l.overseasAllocation.reconciliation[0].allocatedQty,10000); }
});
test('materialized recommendation uses net monthly batches instead of FC demand',()=>{
  const w=world({stock:1000}),l=w.handle('Shopify');ready(l);assert.equal(l.currentStockQty,500);
  const row=H.map([l],{company:'KM',country:'US',marketplace:'Shopify'},'SKU','2026-11');
  const recommendation=require('../js/core/supply-recommendation.js').generateOrderPlanningRecommendation(row,{unitsPerCarton:10});
  assert.equal(recommendation.totalRecommendedQty,460);
  assert.equal(l.monthlyProjection.slice(0,3).reduce((n,r)=>n+r.demandQty,0),900);
});
test('monthly event prep timing does not become daily selling timing',()=>{
  const w=world({stock:0});w.snapshots.fcSpecialEvents=table([{company:'KM',country:'US',marketplace:'Shopify',sku:'SKU',
    event_fc_id:'EVENT',event_start_date:'2026-12-20',event_end_date:'2026-12-20',fc_qty:60,status:'active'}]);
  const m=w.handle('Shopify'),d=w.handle('Shopify',true);ready(m);assert.equal(d.blocked,false);
  assert.equal(m.monthlyProjection[0].demandQty,370);
  assert.equal(m.horizons[0].demandQty-d.horizons[0].demandQty,60);
});
test('lineage-owned incoming belongs to one site, never both',()=>{
  const w=world({stock:0,shipments:[{shipment_id:'SHIP',company:'KM',country:'US',marketplace:'Target Plus',status:'in_transit',eta:'2026-12-15',destination_warehouse_id:'WH'}],
    shipmentLines:[{shipment_line_id:'LINE',shipment_id:'SHIP',sku:'SKU',shipment_qty:100,shipment_received_qty:20,destination_warehouse_id:'WH'}]});
  const a=w.handle('Shopify'),b=w.handle('Target Plus');ready(a);ready(b);
  assert.deepEqual([a.qualifiedIncomingQty,b.qualifiedIncomingQty],[0,80]);
  assert.deepEqual(b.monthlyProjection.map(r=>r.remainingGapQty),[310,230,280,310]);
});
test('dated historical display-only incoming funds monthly procurement without posting stock',()=>{
  const w=world({stock:0,shipments:[{shipment_id:'HIST',company:'KM',country:'US',marketplace:'Target Plus',status:'in_transit',eta:'2026-12-15',destination_warehouse_id:'WH',record_origin:'IMPORT_HISTORICAL',opening_supply_mode:'DISPLAY_ONLY'}],
    shipmentLines:[{shipment_line_id:'HL',shipment_id:'HIST',sku:'SKU',shipment_qty:100,shipment_received_qty:20,destination_warehouse_id:'WH'}]});
  const before=JSON.stringify(w.snapshots),l=w.handle('Target Plus');ready(l);
  assert.equal(l.currentStockQty,0);assert.equal(l.qualifiedIncomingQty,80);assert.equal(JSON.stringify(w.snapshots),before);
});
test('zero FC has a defined zero demand and does not force equal stock shares',()=>{
  const w=world();w.snapshots.fcRegularForecast=table(objects(w.snapshots.fcRegularForecast).map(r=>Object.fromEntries(Object.entries(r).map(([k,v])=>[k,/^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)$/.test(k)?0:v]))));
  const a=w.handle('Shopify'),b=w.handle('Target Plus');ready(a);ready(b);
  assert.deepEqual([a.currentStockQty,b.currentStockQty],[0,0]);
  assert.equal(a.overseasAllocation.reconciliation[0].unallocatedQty,15);
  assert.equal(a.monthlyProjection.reduce((n,r)=>n+r.productionBatchQty,0),0);
});
test('invalid FC is not silently replaced by zero',()=>{
  const w=world();w.snapshots.fcRegularForecast.rows[0][w.snapshots.fcRegularForecast.headers.indexOf('dec')]=-1;
  assert.equal(w.handle('Shopify').blocked,true);
});
test('sales-driven receiver without a rate stays blocked',()=>{
  const w=world();w.snapshots.marketplaceSkus=table(objects(w.snapshots.marketplaceSkus).map(r=>({...r,replenishment_model:'sales_driven'})));
  assert.equal(w.handle('Shopify').blocked,true);
});
test('refurbished and other-company pools cannot fund New',()=>{
  for(const change of [{warehouse_purpose:'REFURBISH'},{company:'OTHER'}]){const w=world();w.snapshots.warehouses=table(objects(w.snapshots.warehouses).map(r=>({...r,...change})));
    assert.equal(w.handle('Shopify').blocked,true);}
});
test('Like New remains excluded from procurement',()=>{
  const w=world();w.snapshots.marketplaceSkus=table(objects(w.snapshots.marketplaceSkus).map(r=>({...r,inventory_condition:'LIKE_NEW'})));
  const l=w.handle('Shopify');assert.equal(l.skipped,true);assert.equal(l.blockedReason,'LIKE_NEW_NOT_PLANNED');
});
test('inactive receiver cannot dilute the active site stock',()=>{
  const w=world();w.snapshots.marketplaceSkus=table(objects(w.snapshots.marketplaceSkus).map(r=>({...r,marketplace_sku_status:r.marketplace==='Target Plus'?'Inactive':'Active'})));
  const a=w.handle('Shopify');ready(a);assert.equal(a.currentStockQty,15);
});
if(require.main===module) console.log(passed+' monthly warehouse allocation cases passed');
