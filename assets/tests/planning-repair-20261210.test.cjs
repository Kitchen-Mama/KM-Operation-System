'use strict';
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const { extract } = require('./fixtures/po-main-frontend-extract.cjs');
const { loadBundle, loadGs, plain, ledger } = require('./po-main-core-helpers.cjs');
const page = fs.readFileSync('assets/js/pages/request-order.js', 'utf8');
function ui(names, context = {}) {
  const pieces = extract(page, n => names.includes(n), () => false);
  assert.equal(pieces.length, names.length);
  const c = vm.createContext({ Promise, Object, Number, Date, JSON, ...context });
  vm.runInContext(pieces.map(p => p.text).join('\n'), c); return c;
}
const scope = { company: 'KM', country: 'US', marketplace: 'Amazon', sku: 'SKU' };
function envelope(pageNumber, count = 2) {
  return { success: true, meta: { warehouseAllocationVersion: 'DAILY_3PL_V1', calculationDate: '2026-12-10' },
    data: { scope, dataVersion: { formulaVersion: 'V1', sourceDataAsOf: 'ASOF' }, pagination: { page: pageNumber, total: count, totalPages: count },
      lines: [{ recommendationLineId: 'L' + pageNumber, sku: 'SKU' }] } };
}
test('allocation pagination works without Inventory page; rejects mixed scope, versions, identities and truncated rows', async () => {
  const c = ui(['_roAllocationPages_']);
  const r = await c._roAllocationPages_(envelope(1), n => Promise.resolve(envelope(n)), scope, () => true);
  assert.equal(r.data.lines.length, 2);
  for (const change of [
    e => { e.data.scope = { ...scope, company: 'OTHER' }; },
    e => { e.data.dataVersion.sourceDataAsOf = 'NEW'; },
    e => { e.data.lines[0].recommendationLineId = 'L1'; },
    e => { e.data.lines = []; },
    e => { e.data.pagination.total = 3; }
  ]) await assert.rejects(c._roAllocationPages_(envelope(1), n => { const e = envelope(n); change(e); return e; }, scope, () => true));
  assert.throws(() => c._roAllocationPages_(envelope(1), () => envelope(2), scope, () => false), /SUPERSEDED/);
});
test('site inventory composes platform stock and exact-SKU on-way without mutating calculation inputs', () => {
  const c = ui(['_roSiteInventoryCell_'], {
    _opGapIsLiveData_: () => true, _roFulfillment_: item => item.fulfillmentModel,
    _opNumOrNull: x => x == null ? null : Number(x), _roEsc: String, _roFmt: String,
    _roSiteReader_: () => ({ peek: () => ({ state: 'READY', totals: { sku: 80, other: 999 } }) })
  });
  const item = Object.freeze({ ...scope, fulfillmentModel: 'platform_fulfilled', siteStock: 20 });
  assert.match(c._roSiteInventoryCell_(item), />100</);
  assert.match(c._roSiteInventoryCell_(item), /stock 20 \+ shipment on the way 80/);
  assert.equal(item.siteStock, 20);
  assert.equal(c._roSiteInventoryCell_({ ...item, fulfillmentModel: 'self_fulfilled' }), '0', 'Owner-approved overseas fulfillment keeps its stock in Overseas Inventory only');
  assert.match(c._roSiteInventoryCell_({ ...item, siteStock: null }), /Unavailable/);
});
test('overseas inventory adds only canonical allocated incoming, never the shared raw pool', () => {
  const c = ui(['_roOverseasCell_'], {
    _opGapIsLiveData_: () => true, _roOverseasKey_: () => 'KEY', _roFmt: String, _roEsc: String, _roOverseasReason_: String,
    _roOverseasReads_: { KEY: { state: 'READY', qty: 7, incoming: 13, at: Date.now() } }
  });
  assert.match(c._roOverseasCell_({ thirdPartyStock: 999 }), />20</);
  c._roOverseasReads_.KEY = { state: 'ERROR', error: 'DEMAND_UNKNOWN: Target' };
  assert.match(c._roOverseasCell_({ thirdPartyStock: 999 }), /Unallocated/);
});
test('shipment display opt-in counts dispatched unreceived units once, exact site and merged-line lineage', () => {
  const K = require('../js/core/shipment-on-way-display');
  const model = { getShipments: [{ shipmentId: 'S', company: 'OTHER', country: 'US', marketplace: 'MULTI', status: 'in_transit' },
    { shipmentId: 'D', ...scope, status: 'draft' }], getShippingPlans: [{ shippingPlanId: 'P', ...scope }],
    getShippingPlanLines: [{ shippingPlanLineId: 'PL', shippingPlanId: 'P' }],
    getShipmentLines: [{ shipmentLineId: 'L', shipmentId: 'S', shippingPlanLineId: 'PL', sku: 'SKU', shipmentQty: 100, shipmentReceivedQty: 20 },
      { shipmentLineId: 'DL', shipmentId: 'D', sku: 'SKU', shipmentQty: 99 }] };
  assert.equal(K.project(model, scope, { dispatchedOnly: true }).totals.sku, 80);
  assert.equal(K.project(model, scope).totals.sku, 179, 'existing Shipping Plan policy unchanged');
  assert.equal(K.project(model, { ...scope, company: 'OTHER' }, { dispatchedOnly: true }).totals.sku, undefined);
  for (const status of ['cancelled','received','closed','delivered']) {
    model.getShipments[0].status = status; assert.equal(K.project(model, scope, { dispatchedOnly: true }).totals.sku, undefined);
  }
  model.getShipments[0].status = 'mystery'; assert.equal(K.project(model, scope, { dispatchedOnly: true }).state, 'FAILED');
  model.getShipments[0].status = 'shipped'; model.getShipmentLines.push({ ...model.getShipmentLines[0] });
  assert.equal(K.project(model, scope, { dispatchedOnly: true }).code, 'IDENTITY_DUPLICATE');
});
test('same-run Demand persists all four months; mapper reads it and total is validated T1-T3 batch, not T4 or demand', () => {
  const gs = loadGs(loadGs(loadBundle(), '42_api_v1_recommendation_workspace'), '43_api_v1_gap_materialization');
  const projection = gs.recoWsBuildMonthlyProjection_(['2027-01','2027-02','2027-03','2027-04'], 0,
    { '2027-01': 10, '2027-02': 10, '2027-03': 10, '2027-04': 1000 }, [], 40, null);
  const row = gs.gapOpMapFromLines_([{ monthlyProjection: projection }], scope, 'SKU', '2026-12');
  assert.deepEqual([row.t1_demand_qty,row.t2_demand_qty,row.t3_demand_qty,row.t4_demand_qty], [10,10,10,1000]);
  const c = ui(['_opMatToLine','_opMatSuggestedTotal_'], { _opNumOrNull: x => x == null || x === '' ? null : Number(x),
    _opYmOf_: String, _roLedgerOf_: r => gs.KMREC.readProductionLedger(r), _opMatRowFor_: () => row, _opMatRowIsCurrent_: () => true });
  assert.equal(c._opMatSuggestedTotal_(scope), 40);
  assert.deepEqual(plain(c._opMatToLine(row, scope).monthlyProjection.map(t => t.demandQty)), [10,10,10,1000]);
  delete row.t1_demand_qty; assert.equal(c._opMatToLine(row, scope).monthlyProjection[0].demandQty, null);
  const blocked = gs.gapOpMapFromLines_([{ blocked: true, blockedReason: 'NO_DATA' }], scope, 'SKU', '2026-12');
  for (const t of [1,2,3,4]) assert.equal(blocked['t' + t + '_demand_qty'], null);
});
test('new header manifest refuses pre-demand schema without writing a false complete result', () => {
  const c = loadGs(loadBundle(), '43_api_v1_gap_materialization');
  const headers = [...c.OP_GAP_HEADERS_, ...c.OP_GAP_MERGED_PRODUCTION_COLS_].filter(h => !/_demand_qty$/.test(h));
  assert.deepEqual(plain(c.gapOpMergedSchemaPreflight_(headers).missing), ['t1_demand_qty','t2_demand_qty','t3_demand_qty','t4_demand_qty']);
});
test('allocation details name missing demand and show stock without adding incoming to the stock row', () => {
  const c = ui(['_roOverseasDetailHtml_','_roOverseasReason_'], { _roFmt:String, _roEsc:String, _roOverseasKey_:()=> 'K',
    _roOverseasReads_:{ K:{state:'ERROR',error:'DAILY_ALLOCATION_DEMAND_UNKNOWN: Target'} } });
  assert.match(c._roOverseasDetailHtml_(scope),/Missing Forecast.*Target/);
  c._roOverseasReads_.K={state:'READY',at:Date.now(),incoming:80,siteKey:'HERE',reconciliation:[
    {lotId:'STOCK:WH',warehouseId:'WH',poolQty:15,unallocatedQty:1,perSite:[{siteKey:'HERE',qty:7},{siteKey:'OTHER',qty:7}]}
  ]};
  const html=c._roOverseasDetailHtml_(scope);
  assert.match(html,/on the way: 80/);assert.match(html,/<td>WH<\/td><td>15<\/td><td>7<\/td><td>1<\/td>/);
});
