'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm');
const H = require('./po-main-core-helpers.cjs');
const KMAPI = require('../js/api/km-api-foundation.js');
const { extract } = require('./fixtures/po-main-frontend-extract.cjs');
const plain = H.plain;
function table(rows) {
  const headers = [...new Set(rows.flatMap(Object.keys))];
  return {headers, rows:rows.map(r => headers.map(k => r[k] ?? ''))};
}
function world(count = 19) {
  const c = H.loadGs(H.loadBundle(), '42_api_v1_recommendation_workspace');
  c.kmSrcRevGet_ = () => 'SYNTHETIC-R1';
  const scope = {company:'KM', country:'US', marketplace:'Target Plus'};
  const sites = ['Shopify','Target Plus'], skus = Array.from({length:count}, (_,i) => 'S' + String(i).padStart(3,'0'));
  const wh = [{warehouse_id:'KM-AMZLGS',company:'KM'}, {warehouse_id:'KM-WINIT',company:'KM'}, {warehouse_id:'RESUS-WINIT',company:'ResUS'}, {warehouse_id:'KM-CA',company:'KM',country:'CA'}]
    .map(w => ({country:'US',warehouse_type:'3PL',is_active:true,is_factory_warehouse:false,...w}));
  const rows = {
    marketplaces:sites.map(marketplace => ({...scope,marketplace,fulfillment_model:'self_fulfilled',status:'active',allocation_priority:marketplace==='Shopify'?90:110.00000000000001})),
    marketplaceSkus:sites.flatMap(marketplace => skus.map(sku => ({...scope,marketplace,sku,site_sku:sku,inventory_condition:'NEW',marketplace_sku_status:'Active',replenishment_model:'forecast_driven'}))),
    warehouses:wh,
    overseasInventorySnapshot:wh.flatMap(w => skus.map(sku => ({warehouse_id:w.warehouse_id,sku,wh_available_stock:100}))),
    skuDetails:skus.map(sku => ({sku,units_per_carton:10})),
    fcRegularForecast:sites.flatMap(marketplace => skus.flatMap(sku => [2026,2027].map(year => ({...scope,marketplace,sku,year,jan:310,feb:280,mar:310,dec:310})))),
    fcSpecialEvents:[],fcTargetRules:[],replenishmentDemandAllocationRules:[],shipments:[],shipmentLines:[],amazonDailySalesSnapshot:[]
  };
  c.warehouseAllocationSnapshot_ = () => table([]);
  const io = {now:()=>0,nextSeq:()=>1,openTarget:()=>({getSheetByName:()=>null}),configMonth:()=> '2026-12',configDate:()=> '2026-12-13',
    inventoryContextForScope:()=>({calculationDate:'2026-12-13',calculationMonth:'2026-12',planningCycle:'RECO-2026-12',timezone:'America/Los_Angeles'}),
    readCanonicalSnapshots:()=>({snapshots:Object.fromEntries(Object.entries(rows).map(([k,v])=>[k,table(v)]))})};
  let projected = [];
  const original = c.recoWsExpandWarehouse_;
  c.recoWsExpandWarehouse_ = function(read,ss,sc,sku,...args) { projected.push(sku); return original(read,ss,sc,sku,...args); };
  return {scope,rows,c,skus,projected,run(payload={},requestId) { return plain(c.handleRecommendationWorkspaceGet_({requestId,payload:{scope,pagination:{page:1,size:100},...payload}},io)); }};
}
function client(getWorkspace) {
  const c = vm.createContext({Promise,Number,Error,window:{KM:{api:{getWorkspace}}}});
  vm.runInContext(extract(H.read('assets/js/pages/inventory-replenishment.js'), n => n === '_irReadDisplayPages_', () => false).map(x=>x.text).join('\n'), c);
  return c._irReadDisplayPages_;
}
test('Target Plus batches match full daily formula, shared stock, 2026/2027 FC and warehouse conservation', async () => {
  const w = world(), before = JSON.stringify(w.rows), full = w.run();
  assert.equal(full.success,true,JSON.stringify(full));
  w.projected.length = 0;
  const calls = [];
  const read = client((_name,p) => { calls.push(p); return w.run(p); });
  const combined = await read({scope:w.scope}, {});
  assert.equal(combined.success,true,JSON.stringify(combined));
  assert.equal(calls.length,3); assert.deepEqual(calls.map(x=>x.pagination.page),[1,2,3]);
  assert.deepEqual(plain(combined.data.lines),full.data.lines);
  assert.equal(combined.meta.atomicSnapshot,false);
  assert.equal(JSON.stringify(w.rows),before);
  for(const l of combined.data.lines) {
    assert.equal(l.blocked,false,l.blockedReason);
    assert.equal(l.overseasAllocation.siteAllocations.length,2);
    assert.equal(l.overseasAllocation.siteAllocations.reduce((s,r)=>s+r.openingQty,0),200);
    assert.deepEqual(l.overseasAllocation.reconciliation.map(r=>r.warehouseId).sort(),['KM-AMZLGS','KM-WINIT']);
  }
});
test('batch bound is applied before projection, without paging the shared receivers out', () => {
  const w=world(67), e=w.run({readPurpose:'SITE_INVENTORY_DISPLAY',pagination:{page:2,size:100}});
  assert.equal(e.success,true); assert.equal(e.meta.horizonFormula,'SITE_DAILY_V2');
  assert.equal(e.data.lines.length,8); assert.equal(e.data.pagination.total,67);
  assert.deepEqual([...new Set(w.projected)].sort(),w.skus.slice(8,16));
  assert(e.data.lines.every(l=>l.overseasAllocation.siteAllocations.length===2));
});
test('a timeout on a later batch never returns partial stock as a complete answer', async () => {
  const w=world(), read=client((_name,p)=>p.pagination.page===2?{success:false,errors:[{code:'REQUEST_TIMEOUT'}]}:w.run(p));
  const e=await read({scope:w.scope},{}); assert.equal(e.success,false); assert.equal(e.errors[0].code,'REQUEST_TIMEOUT'); assert.equal(e.data,undefined);
});
test('changed revision, scope, missing SKU, repeated SKU and unsupported backend fail closed', async () => {
  for(const mutate of [
    e=>{e.meta.sourceRevision='changed';}, e=>{e.data.scope.marketplace='Shopify';},
    e=>{e.data.lines.pop();}, e=>{e.data.lines[0].sku='S000';}, e=>{delete e.meta.readPurpose;}, e=>{e.meta.sourceRevision=null;}
  ]) {
    const w=world(), read=client((_name,p)=>{const e=w.run(p); if(p.pagination.page===2)mutate(e); return e;});
    await assert.rejects(read({scope:w.scope},{}),/changed|scope|missing|repeated|Update|revision/);
  }
});
test('missing stock remains blocked; it is never rendered as verified zero', async () => {
  const w=world(1); w.rows.overseasInventorySnapshot=[];
  const e=await client((_n,p)=>w.run(p))({scope:w.scope},{});
  assert.equal(e.success,true); assert.equal(e.data.lines[0].blocked,true);
  assert.equal(e.data.lines[0].overseasAllocation,undefined);
});
test('batch display is inventory-only and cannot change Order Planning calculations', () => {
  const w=world(1), v=w.c.validateRecommendationWorkspaceRequest_({scope:w.scope,planningProduct:'ORDER_PLANNING',readPurpose:'SITE_INVENTORY_DISPLAY'});
  assert.equal(v.readPurpose,null);
});
test('unknown, active-writer and changing source revisions never publish a display batch', () => {
  for(const versions of [[null,null],[false,false],['R1','R2']]) {
    const w=world(1);let i=0;w.c.kmSrcRevGet_=()=>versions[Math.min(i++,1)];
    const e=w.run({readPurpose:'SITE_INVENTORY_DISPLAY'});
    assert.equal(e.success,false);assert.equal(e.data,null);
    assert.equal(e.errors[0].code,'INVENTORY_DISPLAY_SOURCE_UNCONFIRMED');
  }
});

test('real API dispatch preserves inventory display purpose and bounds every server projection', async () => {
  const w=world(67), full=w.run(), requests=[];
  const api=KMAPI.createApiFoundation({workspaceInvoke(action,dto) {
    assert.equal(action,'recommendation.workspace.get');
    assert.equal(dto.payload.readPurpose,'SITE_INVENTORY_DISPLAY');
    assert.equal(dto.payload.planningProduct,undefined);
    w.projected.length=0;
    const env=w.run(dto.payload,dto.requestId);
    assert.equal(env.success,true,JSON.stringify(env));
    assert(new Set(w.projected).size<=8,'projection must be bounded before the handler does any SKU work');
    requests.push(dto);
    return env;
  }});
  const combined=await client(api.getWorkspace)({scope:w.scope},{});
  assert.equal(combined.success,true,JSON.stringify(combined));
  assert.equal(requests.length,9);
  assert.deepEqual(requests.map(r=>r.payload.pagination.page),[1,2,3,4,5,6,7,8,9]);
  assert.deepEqual(plain(combined.data.lines),full.data.lines);
  assert.equal(combined.meta.atomicSnapshot,false);
});

test('real DTO allows only the matching display purpose without client calculation overrides', () => {
  const api=KMAPI.createApiFoundation({});
  const build=p=>api.recommendation.buildRequestDTO(p).payload;
  assert.equal(build({readPurpose:'SITE_INVENTORY_DISPLAY'}).readPurpose,'SITE_INVENTORY_DISPLAY');
  assert.equal(build({planningProduct:'ORDER_PLANNING',readPurpose:'SITE_INVENTORY_DISPLAY'}).readPurpose,undefined);
  assert.equal(build({readPurpose:'STOCK_DISPLAY'}).readPurpose,undefined);
  assert.equal(build({readPurpose:'ONGOING_DISPLAY'}).readPurpose,undefined);
  assert.equal(build({readPurpose:'UNKNOWN'}).readPurpose,undefined);
  for(const readPurpose of ['STOCK_DISPLAY','ONGOING_DISPLAY'])
    assert.equal(build({planningProduct:'ORDER_PLANNING',readPurpose}).readPurpose,readPurpose);
  const dto=build({readPurpose:'SITE_INVENTORY_DISPLAY',calculationDate:'2099-01-01',calculationMonth:'2099-01',planningCycle:'fake',destinationWarehouseId:'fake'});
  for(const k of ['calculationDate','calculationMonth','planningCycle','destinationWarehouseId']) assert.equal(dto[k],undefined);
});

test('Amazon stock attribution and normalized sales basis survive the real paged API path unchanged', async () => {
  const w=world(19);
  w.scope.marketplace='Amazon';
  for(const tableRows of Object.values(w.rows)) for(const row of tableRows)
    if(row.marketplace==='Target Plus') row.marketplace='Amazon';
  w.rows.marketplaces.find(r=>r.marketplace==='Amazon').fulfillment_model='platform_fulfilled';
  w.rows.marketplaceSkus.filter(r=>r.marketplace==='Amazon').forEach(r=>{r.replenishment_model='sales_driven';});
  w.rows.amazonInventorySnapshot=w.skus.map(sku=>({...w.scope,sku,available_qty:10}));
  w.rows.amazonDailySalesSnapshot=w.skus.flatMap(sku=>Array.from({length:30},(_,i)=>({...w.scope,sku,channel:'Amazon',
    snapshot_date:new Date(Date.UTC(2026,10,13+i)).toISOString().slice(0,10),sales_units:10})));
  const full=w.run();
  assert.equal(full.success,true,JSON.stringify(full));
  assert(full.data.lines.every(l=>l.horizonBasis?.avgSalesPerDay===10),JSON.stringify(full.data.lines[0]));
  const api=KMAPI.createApiFoundation({workspaceInvoke(_action,dto){return w.run(dto.payload,dto.requestId);}});
  const combined=await client(api.getWorkspace)({scope:w.scope},{});
  assert.equal(combined.success,true,JSON.stringify(combined));
  assert.deepEqual(plain(combined.data.lines),full.data.lines);
  assert(combined.data.lines.every(l=>l.horizonBasis.avgSalesPerDay===10 && l.overseasAllocation));
});
