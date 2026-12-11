'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const H = new Function(read('assets/specs/active/apps-script/90_generated_supply_planning_bundle.gs') +
  '\n' + read('assets/specs/active/apps-script/42_api_v1_recommendation_workspace.gs') +
  '\n' + read('assets/specs/active/apps-script/43_api_v1_gap_materialization.gs') +
  '\nreturn {expand:recoWsExpandMarketplace_,map:gapOpMapFromLines_,key:KMMSA.receiverKeyOf,canonical:KMPS.readCanonicalSnapshots};')();
const scope = {company:'ResUS',country:'US',marketplace:'Amazon'};
const sku = 'CO1100-R';
function snapshot(rows) {
  const headers = [...new Set(rows.flatMap(r => Object.keys(r)))];
  return {headers,rows:rows.map(r => headers.map(k => r[k] == null ? '' : r[k]))};
}
function fixture(events = [], stock = 60) {
  const snapshots = {};
  const tables = {
    marketplaces:[{marketplace_id:'MP',...scope,fulfillment_model:'platform_fulfilled',status:'active'},
      {marketplace_id:'MP-KM',...scope,company:'KM',fulfillment_model:'platform_fulfilled',status:'active'}],
    warehouses:[{warehouse_id:'FBA',...scope,warehouse_type:'FBA',is_active:true}],
    skuDetails:[{sku,units_per_carton:40}],
    fcRegularForecast:[{...scope,sku,year:2026,dec:0},{...scope,sku,year:2027,jan:100,feb:100,mar:100,apr:100}],
    fcTargetRules:[],fcSpecialEvents:[],
    amazonInventorySnapshot:[{country:'US',marketplace:'Amazon',sku,available_qty:stock}],
    shipments:events.map((e,i)=>({shipment_id:'SH-'+i,...scope,status:e.status || 'shipped',destination_warehouse_id:'FBA',eta:e.eta,...e.shipment})),
    shipmentLines:events.map((e,i)=>({shipment_line_id:'SL-'+i,shipment_id:'SH-'+i,sku,shipment_qty:e.qty,shipment_received_qty:e.received || 0})),
    shippingPlans:[],shippingPlanLines:[],shipmentPlanLinks:[],purchaseOrderLines:[],requestOrderLineSources:[]
  };
  Object.entries(tables).forEach(([k,v])=>{snapshots[k]=snapshot(v);});
  return {snapshots};
}
function expand(input, allocation, calculationDate = '2026-12-31') {
  const allocations = {};
  if (allocation) allocations[H.key({...scope,sku})] = allocation;
  return H.expand(input,scope,sku,null,{calculationMonth:'2026-12',planningCycle:'2026-12',calculationDate},
    {formulaVersion:'test',sourceDataAsOf:'2026-12-31'},allocations);
}
function gaps(line) {
  assert.equal(line.blocked,false,line.blockedReason);
  assert.ok(line.monthlyProjection,'monthly projection required');
  return line.monthlyProjection.map(r=>r.remainingGapQty);
}
function test() {
  let n = 0;
  function check(name,run) {run(); n++; console.log('PASS '+name);}
  check('T1 mid-month arrival remains dated and covers T2, not T1',()=>{
    const l=expand(fixture([{eta:'2027-01-15',qty:80}]));
    assert.deepEqual(gaps(l),[40,20,100,100]);
    assert.deepEqual(l.monthlyProjection.map(r=>r.productionBatchQty),[40,40,80,120]);
  });
  check('T2 arrival covers T3; after-horizon supply never enters the plan',()=>{
    assert.deepEqual(gaps(expand(fixture([{eta:'2027-02-15',qty:70},{eta:'2027-05-01',qty:9999}]))),[40,100,30,100]);
  });
  check('opening and first-day arrival are counted exactly once',()=>{
    assert.deepEqual(gaps(expand(fixture([{eta:'2027-01-01',qty:80}]))),[0,60,100,100]);
  });
  check('cancelled, received and other-company shipments cannot reduce the gap',()=>{
    const events=[{eta:'2027-01-15',qty:80,status:'cancelled'},
      {eta:'2027-01-15',qty:80,status:'received',received:80},
      {eta:'2027-01-15',qty:80,shipment:{company:'KM'}}];
    assert.deepEqual(gaps(expand(fixture(events))),[40,100,100,100]);
  });
  check('partial receipt contributes only remaining quantity',()=>{
    assert.deepEqual(gaps(expand(fixture([{eta:'2027-01-15',qty:80,received:30,status:'partially_received'}]))),[40,50,100,100]);
  });
  check('factory and overseas offsets still reduce net production FIFO once',()=>{
    const l=expand(fixture([{eta:'2027-01-15',qty:80}]),{overseasCoveredQty:10,factoryCoveredQty:50});
    assert.deepEqual(gaps(l),[40,20,100,100]);
    assert.deepEqual(l.monthlyProjection.map(r=>r.newProductionNeedQty),[0,0,100,100]);
    assert.deepEqual(l.monthlyProjection.map(r=>r.productionBatchQty),[0,0,120,80]);
    const row=H.map([l],scope,sku,'2026-12');
    assert.equal(row.calculation_status,'READY');
    assert.equal(row.t1_suggested_qty+row.t2_suggested_qty+row.t3_suggested_qty,120);
    assert.equal(row.t3_new_production_need_qty,100);
  });
  check('missing stock remains blocked, never zero',()=>{
    const r=fixture();r.snapshots.amazonInventorySnapshot=snapshot([]);
    assert.equal(expand(r).blocked,true);
  });
  check('current-month remaining demand consumes stock before T1',()=>{
    const r=fixture([{eta:'2027-01-15',qty:80}]);
    r.snapshots.fcRegularForecast.rows[0][r.snapshots.fcRegularForecast.headers.indexOf('dec')]=310;
    const l=expand(r,null,'2026-12-21');
    assert.equal(l.currentMonthRemaining.demandQty,100);
    assert.deepEqual(gaps(l),[100,20,100,100]);
  });
  check('unknown status stays blocked even after extending the window',()=>{
    assert.equal(expand(fixture([{eta:'2027-01-15',qty:80,status:'unexpected'}])).blocked,true);
  });
  check('duplicate lineage is counted once',()=>{
    const r=fixture([{eta:'2027-01-15',qty:80}]);
    r.snapshots.shipmentLines.rows.push(r.snapshots.shipmentLines.rows[0].slice());
    assert.deepEqual(gaps(expand(r)),[40,20,100,100]);
  });
  check('unchanged projection without dated supply still deducts site stock',()=>{
    assert.deepEqual(gaps(expand(fixture())),[40,100,100,100]);
  });
  check('historical display opening reduces procurement need without posting stock',()=>{
    const r=fixture([{eta:'2027-01-15',qty:80,status:'in_transit',
      shipment:{record_origin:'IMPORT_HISTORICAL',opening_supply_mode:'DISPLAY_ONLY'}}]);
    const before=JSON.stringify(r.snapshots);
    assert.deepEqual(gaps(expand(r)),[40,20,100,100]);
    assert.equal(JSON.stringify(r.snapshots),before);
  });
  check('pending historical import and completed historical receipt stay excluded',()=>{
    const r=fixture([{eta:'2027-01-15',qty:80,status:'in_transit',
      shipment:{record_origin:'IMPORT_HISTORICAL',opening_supply_mode:'PENDING:batch'}},
      {eta:'2027-01-15',qty:80,status:'received',received:80,
        shipment:{record_origin:'IMPORT_HISTORICAL',opening_supply_mode:'DISPLAY_ONLY'}}]);
    assert.deepEqual(gaps(expand(r)),[40,100,100,100]);
  });
  check('reported demand/supply pattern reconciles after current-month use and carton carry',()=>{
    const r=fixture([
      {eta:'2026-12-17',qty:7400,status:'in_transit',
        shipment:{record_origin:'IMPORT_HISTORICAL',opening_supply_mode:'DISPLAY_ONLY'}},
      {eta:'2027-01-06',qty:1200},{eta:'2027-01-20',qty:2000}],3446);
    r.snapshots.fcRegularForecast=snapshot([
      {...scope,sku,year:2026,dec:15000},
      {...scope,sku,year:2027,jan:9813,feb:8600,mar:12670,apr:0}]);
    const l=expand(r,{factoryCoveredQty:574,overseasCoveredQty:0},'2026-12-09');
    assert.equal(l.currentMonthRemaining.demandQty,10645);
    assert.deepEqual(gaps(l),[9612,5400,12670,0]);
    assert.deepEqual(l.monthlyProjection.map(r=>r.newProductionNeedQty),[9038,5400,12670,0]);
    assert.deepEqual(l.monthlyProjection.map(r=>r.productionBatchQty),[9040,5400,12680,0]);
    assert.equal(3446+7400+3200+574+27120-10645-9813-8600-12670,12);
    assert.equal(l.monthlyProjection[3].carryOutQty,12);
  });
  console.log(n+' monthly incoming regression cases passed');
}
if (require.main === module) test();
module.exports={H,expand,snapshot};
