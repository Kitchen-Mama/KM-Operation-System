'use strict';
const assert = require('node:assert/strict'), test = require('node:test');
const { loadBundle, loadGs, plain } = require('./po-main-core-helpers.cjs');
const scope = { company: 'COMPANY-A', country: 'CA', marketplace: 'Amazon' }, sku = 'SYNTHETIC-SKU';
const months = ['2027-01', '2027-02', '2027-03', '2027-04'];
function snapshot(rows) {
 const headers = [...new Set(rows.flatMap(Object.keys))];
 return { headers, rows: rows.map(r => headers.map(k => r[k] ?? '')) };
}
function world({ line = {}, header = {}, headers, extraLines = [], drift = false, lock = true } = {}) {
 const c = loadGs(loadGs(loadBundle(), '42_api_v1_recommendation_workspace'), '43_api_v1_gap_materialization');
 const poLine = { purchase_order_line_id: 'SYNTHETIC-LINE', purchase_order_id: 'SYNTHETIC-PO', request_order_line_id: 'SYNTHETIC-REQUEST',
  company: scope.company, sku, supplier_warehouse_id: 'SYNTHETIC-FACTORY', ordered_qty: 100, completed_qty: 0, shipped_qty: 0,
  requested_qty: 100, expected_completion_date: '', ...line };
 const po = { purchase_order_id: poLine.purchase_order_id, company: scope.company, order_status: 'issued', expected_completion_date: '2026-12-10', ...header };
 const lines = [poLine, ...extraLines], heads = headers || [po];
 let reads = 0, releases = 0;
 const ss = { getSpreadsheetTimeZone: () => 'Asia/Taipei', getSheetByName(name) {
  const rows = name === 'purchase_orders' ? heads : name === 'purchase_order_lines' ? lines.map(r => drift ? { ...r, ordered_qty: r.ordered_qty + 1 } : r) : null;
  if (!rows) return null;
  return { getDataRange: () => ({ getValues: () => { reads++; const s = snapshot(rows); return [s.headers, ...s.rows]; } }) };
 }};
 c.LockService = { getScriptLock: () => ({ hasLock: () => false, tryLock: () => lock, releaseLock: () => { releases++; } }) };
 c.Utilities = { formatDate(date, timezone) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const p = Object.fromEntries(parts.map(x => [x.type, x.value])); return `${p.year}-${p.month}-${p.day}`;
 }};
 const tables = { purchaseOrderLines: lines,
  requestOrderLineSources: [{ request_order_line_id: 'SYNTHETIC-REQUEST', ...scope, site_sku: 'SYNTHETIC-SITE', requested_qty: 100 }],
  marketplaceSkus: [{ ...scope, sku, site_sku: 'SYNTHETIC-SITE', inventory_condition: 'NEW', replenishment_model: 'forecast_driven' }],
  fcRegularForecast: [{ ...scope, sku, year: 2026, dec: 0 }, { ...scope, sku, year: 2027, jan: 100, feb: 100, mar: 100, apr: 100 }],
  marketplaces: [{ marketplace_id: 'SYNTHETIC-MARKET', ...scope, fulfillment_model: 'platform_fulfilled', status: 'active' }],
  warehouses: [{ warehouse_id: 'SYNTHETIC-FBA', company: scope.company, country: scope.country, warehouse_type: 'FBA', is_active: true }],
  skuDetails: [{ sku, units_per_carton: 40 }], amazonInventorySnapshot: [{ ...scope, sku, available_qty: 0 }],
  fcTargetRules: [], fcSpecialEvents: [], shipments: [], shipmentLines: [], shippingPlans: [], shippingPlanLines: [], shipmentPlanLinks: [] };
 const read = { snapshots: Object.fromEntries(Object.entries(tables).map(([k, rows]) => [k, snapshot(rows)])), __poHeaderSs: ss };
 const before = JSON.stringify({ tables, heads });
 const calc = date => ({ calculationMonth: date.slice(0, 7), calculationDate: date, planningCycle: date.slice(0, 7) });
 const run = (date = '2026-12-11') => c.recoWsOngoingRun_(read, scope.company, sku, months, calc(date));
 const events = result => Object.values(result.byReceiver).flat();
 function unchanged() { assert.equal(JSON.stringify({ tables, heads }), before); }
 return { c, read, poLine, po, run, events, unchanged, reads: () => reads, releases: () => releases,
  expand: (date = '2026-12-11') => c.recoWsExpandMarketplace_(read, scope, sku, 'SYNTHETIC-SITE', calc(date), { formulaVersion: 'synthetic', sourceDataAsOf: date }) };
}
test('blank line uses verified PO header and overdue unreceived quantity is planned at current month end', () => {
 const h = world(), r = h.run(), events = h.events(r);
 assert.equal(r.totals.totalAdmittedQty, 100); assert.equal(r.totals.totalTimedIncomingQty, 100);
 assert.equal(events.length, 1); assert.equal(events[0].eta, '2026-12-31');
 assert.deepEqual(plain(events[0].ongoingTiming), { dateSource: 'PO_HEADER', originalDate: '2026-12-10', effectiveDate: '2026-12-31', assumption: 'OVERDUE_CURRENT_MONTH_END' });
 assert.equal(h.c.recoWsOngoingAdmission_(h.read, scope.company, sku), null);
 assert.equal(h.reads(), 2); assert.equal(h.releases(), 1); h.unchanged();
});
test('line-specific future date takes priority; supply is not accelerated into T1', () => {
 const h = world({ line: { expected_completion_date: '2027-02-15' } });
 const l = h.expand(); assert.equal(l.blocked, false); assert.equal(l.ongoingTimingSources[0].dateSource, 'PO_LINE');
 assert.equal(l.ongoingTimingSources[0].effectiveDate, '2027-02-15');
 assert.deepEqual(plain(l.monthlyProjection.map(t => t.remainingGapQty)), [100, 100, 0, 100]); h.unchanged();
});
test('real workspace -> gap mapper uses header supply once and persists the assumption, not ONGOING_INCOMPLETE', () => {
 const h = world(), l = h.expand(); assert.equal(l.blocked, false); assert.equal(l.ongoingAdmission, undefined);
 assert.deepEqual(plain(l.monthlyProjection.map(t => t.remainingGapQty)), [0, 100, 100, 100]);
 const row = h.c.gapOpMapFromLines_([l], scope, sku, '2026-12');
 assert.equal(row.calculation_status, 'READY'); assert.equal(row.t1_suggested_qty, 0);
 const dto = require('../js/core/supply-recommendation.js').generateOrderPlanningRecommendation(row, { unitsPerCarton: 40 });
 assert.equal(dto.totalRecommendedQty, 200);
 assert.match(row.note, /ONGOING_DATE_FROM_PO_HEADER/); assert.match(row.note, /ONGOING_OVERDUE_ASSUMED_CURRENT_MONTH_END/);
 assert.doesNotMatch(row.note, /ONGOING_INCOMPLETE/); h.unchanged();
});
test('past months roll into this month while non-overdue current and future dates stay exact', () => {
 for (const [raw, expected] of [['2025-01-01','2026-12-31'],['2026-12-11','2026-12-11'],['2026-12-20','2026-12-20'],['2027-02-15','2027-02-15']]) {
  const h = world({ line: { expected_completion_date: raw } }); assert.equal(h.events(h.run())[0].eta, expected); h.unchanged();
 }
});
test('month-end projection handles year rollover and leap February deterministically', () => {
 for (const [date, expected] of [['2027-01-10','2027-01-31'],['2028-02-10','2028-02-29']]) {
  const h = world({ line: { expected_completion_date: '2026-01-01' } }); assert.equal(h.events(h.run(date))[0].eta, expected); h.unchanged();
 }
});
test('partially received and shipped quantities are never counted twice', () => {
 const h = world({ line: { completed_qty: 40, shipped_qty: 20 } }); const r = h.run();
 assert.equal(r.totals.totalAdmittedQty, 60); assert.equal(r.totals.totalTimedIncomingQty, 60); h.unchanged();
 const done = world({ line: { completed_qty: 100, shipped_qty: 40 } }); assert.equal(done.events(done.run()).length, 0); done.unchanged();
});
test('no date on either level stays unresolved; explicit invalid line cannot borrow valid header date', () => {
 for (const args of [{ header: { expected_completion_date: '' } }, { line: { expected_completion_date: 'not-a-date' } },
  { line: { expected_completion_date: '2027-02-30' } }, { header: { expected_completion_date: '2027-02-30' } }]) {
  const h = world(args), r = h.run(); assert.equal(r.totals.totalTimedIncomingQty, 0);
  assert(r.issues.some(x => x.code === 'ONGOING_ORDER_ETA_UNRESOLVED'));
  assert.equal(h.c.recoWsOngoingAdmission_(h.read, scope.company, sku).complete, false); h.unchanged();
 }
});
test('Date cells use spreadsheet timezone rather than stringifying a Date object', () => {
 const h = world({ header: { expected_completion_date: new Date('2027-01-03T16:00:00Z') } });
 assert.equal(h.events(h.run())[0].eta, '2027-01-04'); h.unchanged();
 const line = world({ line: { expected_completion_date: new Date('2027-01-03T16:00:00Z') } });
 assert.equal(line.events(line.run())[0].eta, '2027-01-04'); line.unchanged();
});
test('missing, duplicate, unreadable or concurrently changed headers cannot provide a fallback', () => {
 for (const args of [{ headers: [] }, { headers: [{ purchase_order_id: 'SYNTHETIC-PO', order_status: 'issued' }, { purchase_order_id: 'SYNTHETIC-PO', order_status: 'issued' }] },
  { lock: false }, { drift: true }]) {
  const h = world(args), r = h.run(); assert.equal(h.events(r).length, 0);
  assert.equal(h.c.recoWsOngoingAdmission_(h.read, scope.company, sku).complete, false); h.unchanged();
 }
});
test('cross-company header cannot lend a date, and cancelled or draft PO cannot become supply', () => {
 const bad = world({ header: { company: 'OTHER-COMPANY' } }); assert.equal(bad.run().totals.totalTimedIncomingQty, 0);
 for (const order_status of ['cancelled','draft']) { const h = world({ header: { order_status } }); assert.equal(h.events(h.run()).length, 0); h.unchanged(); }
});
test('different line dates in the same PO remain independent', () => {
 const extra = { purchase_order_line_id: 'SYNTHETIC-LINE-2', purchase_order_id: 'SYNTHETIC-PO', request_order_line_id: 'SYNTHETIC-REQUEST',
  company: scope.company, sku, supplier_warehouse_id: 'SYNTHETIC-FACTORY', ordered_qty: 100, completed_qty: 0, shipped_qty: 0, requested_qty: 100, expected_completion_date: '2027-02-15' };
 const h = world({ extraLines: [extra] }), events = h.events(h.run());
 assert.deepEqual(events.map(e => e.eta).sort(), ['2026-12-31','2027-02-15']); assert.equal(events.reduce((n,e) => n + e.qty,0),200); h.unchanged();
});

test('blank mixed-company PO header preserves line company and admits its dated supply', () => {
 const h = world({ header: { company: '' } }), r = h.run();
 assert.equal(r.totals.totalTimedIncomingQty, 100);
 assert.equal(h.poLine.company, scope.company);
 assert.equal(h.c.recoWsOngoingAdmission_(h.read, scope.company, sku), null); h.unchanged();
});

test('optional supplier date is not required and never replaces the completion date', () => {
 for (const supplier_expected_ready_date of ['', '2027-04-15']) {
  const h = world({ line: { expected_completion_date: '2027-01-15', supplier_expected_ready_date } });
  assert.equal(h.events(h.run())[0].eta, '2027-01-15'); h.unchanged();
 }
});
