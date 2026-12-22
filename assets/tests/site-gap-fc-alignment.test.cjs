'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { world, rows, scope, source } = require('./inventory-forecast-year.test.cjs');
const { parts } = require('./helpers/write-command-flight-world.cjs');
const HP = require('../js/core/supply-planning-horizon-projection.js');

const windows = ['D18', 'D30', 'D45', 'D90'].map((code, i) => ({ code, label: [18, 30, 45, 90][i] + ' Days' }));
function tierWorld() {
  const c = vm.createContext({ _IR_HORIZON_WINDOWS: windows });
  const names = ['escapeReplenHtml', '_irRecoHorizonNote_', '_irRecoHorizonOutlookTableHtml'];
  if (source.includes('function _irRecoTierRows_(')) names.push('_irRecoTierRows_');
  vm.runInContext(parts(source, names), c);
  return c;
}
function line(gaps, quantities = gaps) {
  return { horizons: windows.map((w, i) => ({ windowCode: w.code, gapQty: gaps[i], suggestedOrderQty: quantities[i] })) };
}
function cells(html, field) {
  return [...html.matchAll(new RegExp('data-ir-' + field + '-window="[^"]+">([^<]*)</td>', 'g'))].map(m => m[1]);
}

test('dated supply reproduces a pre-arrival shortage, not four separate orders', () => {
  // Anonymized regression using the reported quantities and dates, not a DB export.
  const r = HP.projectHorizons({ calculationDate: '2026-12-20', openingSupplyQty: 11,
    demandMode: 'sales_driven', avgSalesPerDay: 1, unitsPerCarton: 40,
    specialEventTiming: 'selling_days', specialEventDemands: [
      { startDate: '2026-12-22', endDate: '2026-12-24', dailyQty: 40, qty: 120 },
    ], incomingEvents: [
      { incomingId: 'A', eta: '2026-12-27', qty: 120 },
      { incomingId: 'B', eta: '2027-01-06', qty: 280 },
      { incomingId: 'C', eta: '2027-01-13', qty: 320 },
      { incomingId: 'D', eta: '2027-01-20', qty: 120 },
    ] });
  assert.equal(r.ready, true);
  assert.deepEqual(r.horizons.map(h => h.gapQty), [115, 115, 115, 115]);
  assert.deepEqual(r.horizons.map(h => h.suggestedOrderQty), [120, 120, 120, 120]);
});
test('primary summary shows each additional tier only once without mutating canonical cumulative facts', () => {
  const c = tierWorld(), l = line([115, 115, 115, 115], [120, 120, 120, 120]);
  const before = JSON.stringify(l);
  const html = c._irRecoHorizonOutlookTableHtml(l);
  assert.deepEqual(cells(html, 'gap'), ['115', '0', '0', '0']);
  assert.deepEqual(cells(html, 'suggested'), ['120', '0', '0', '0']);
  assert.match(html, /19.30 Days/);
  assert.match(html, /Additional Gap/);
  assert.match(html, /Covered by earlier tier/);
  assert.equal(JSON.stringify(l), before);
});
test('later shortage growth adds only the extra gap and previously-unfunded cartons', () => {
  const c = tierWorld(), html = c._irRecoHorizonOutlookTableHtml(line([1, 20, 41, 50], [40, 40, 80, 80]));
  assert.deepEqual(cells(html, 'gap'), ['1', '19', '21', '9']);
  assert.deepEqual(cells(html, 'suggested'), ['40', '0', '40', '0']);
});
test('missing or decreasing cumulative data does not become a plausible zero increment', () => {
  const c = tierWorld();
  let html = c._irRecoHorizonOutlookTableHtml(line([0, null, 50, 80], [0, null, 80, 80]));
  assert.deepEqual(cells(html, 'gap'), ['0', '—', '—', '30']);
  html = c._irRecoHorizonOutlookTableHtml(line([40, 20, 50, 80], [40, 40, 80, 80]));
  assert.deepEqual(cells(html, 'gap'), ['40', '—', '30', '30']);
});
test('async materialized read patches the same additional quantities, preserving the table', () => {
  const c = tierWorld(), identity = 'FORMULA=SITE_DAILY_V2 ALLOC=WAREHOUSE_STOCK_18D_FC_V1 FC_MISSING=ZERO CONDITION=MPSKU_V2';
  c._irUseMaterializedGapRead = () => true;
  c._irMatWarningsHtml_ = () => '';
  c._irMatState = { status: 'READY', bySku: { TEST: { calculation_status: 'READY', note: identity,
    d18_gap_qty: 115, d30_gap_qty: 115, d45_gap_qty: 115, d90_gap_qty: 115,
    d18_suggested_qty: 120, d30_suggested_qty: 120, d45_suggested_qty: 120, d90_suggested_qty: 120 } } };
  vm.runInContext(parts(source, ['_irMatNum', '_irMatFormulaCurrent_', '_irMatToLine', '_irRecoPatchSummaryCells']), c);
  const nodes = Object.fromEntries(windows.flatMap(w => ['gap', 'suggested', 'note'].map(f => [`[data-ir-${f}-window="${w.code}"]`, { textContent: 'old' }])));
  const table = { querySelector: selector => nodes[selector] };
  let replacement = false;
  const card = { querySelector: selector => selector === '[data-ir-summary]' ? table : null,
    set innerHTML(value) { replacement = true; } };
  assert.equal(c._irRecoPatchSummaryCells(card, { sku: 'TEST' }), true);
  assert.deepEqual(windows.map(w => nodes[`[data-ir-suggested-window="${w.code}"]`].textContent), ['120', '0', '0', '0']);
  assert.equal(nodes['[data-ir-note-window="D30"]'].textContent, 'Covered by earlier tier');
  assert.equal(replacement, false);
  c._irMatState.bySku.TEST.calculation_status = 'BLOCKED';
  for (const k of Object.keys(c._irMatState.bySku.TEST)) if (/^d\d+_/.test(k)) c._irMatState.bySku.TEST[k] = '';
  c._irRecoPatchSummaryCells(card, { sku: 'TEST' });
  assert.deepEqual(windows.map(w => nodes[`[data-ir-suggested-window="${w.code}"]`].textContent), ['—', '—', '—', '—']);
});
test('reference and breakdown use remaining current month plus three full target-adjusted months', () => {
  const c = world(Date.parse('2026-11-25T00:30:00Z')), IR = c.window.IRMap;
  const facts = IR.forecastWindow(rows(), [], scope);
  assert.equal(facts.currentMonth.remainingDays, 5);
  assert.equal(facts.currentMonth.adjusted, 19); // round(111 / 30 * 5)
  assert.equal(facts.referenceTotal, 534); // 19 + 112 + 201 + 202
  const html = c._irForecastBreakdownHtml_({ remainingMonth: facts.currentMonth.label,
    fcRemainingMonth: facts.currentMonth.adjusted, nextMonth: facts.months[0].label,
    next2Month: facts.months[1].label, next3Month: facts.months[2].label,
    fcNextMonth: facts.months[0].adjusted, fcNext2Month: facts.months[1].adjusted,
    fcNext3Month: facts.months[2].adjusted });
  assert.match(html, /534/);
  assert.match(html, /remaining/);
  assert.match(source, /forecast60d: fc60/); // Existing snapshot field retained, display definition changes.
  assert.match(source, /var fc60 = forecast.referenceTotal/);
});
test('current-month target applies once, event FC does not enter the general-FC display', () => {
  const c = world(), IR = c.window.IRMap;
  const rules = [2026, 2027].map(year => ({ ...scope, year, scope_type: 'sku', scope_id: scope.sku,
    nov_pct: 200, dec_pct: 200, jan_pct: 50, feb_pct: 150 }));
  const facts = IR.forecastWindow(rows(), rules, scope);
  assert.equal(facts.currentMonth.adjusted, 37); // round(round(111 * 200%) / 30 * 5)
  assert.equal(facts.referenceTotal, 665); // 37 + 224 + 101 + 303
  assert.equal(facts.months.length, 3); // Planning-only two-month share keeps its original months.
});
test('month end, leap year, year boundary and unknown source remain truthful', () => {
  const c = world(Date.parse('2026-11-30T12:00:00Z'));
  assert.equal(c.window.IRMap.forecastWindow(rows(), [], scope).currentMonth.adjusted, 0);
  const missing = rows().map(r => ({ ...r })); missing[0].nov = '';
  assert.equal(world().window.IRMap.forecastWindow(missing, [], scope).referenceTotal, null);
  const leapScope = { ...scope, country: 'US' };
  const leapRows = [{ ...leapScope, year: 2028, feb: 290, mar: 31, apr: 30, may: 31 }];
  const leap = world(Date.parse('2028-02-28T20:00:00Z')).window.IRMap.forecastWindow(leapRows, [], leapScope);
  assert.equal(leap.currentMonth.remainingDays, 1);
  assert.equal(leap.currentMonth.adjusted, 10);
  assert.equal(leap.referenceTotal, 102);
  const boundary = world(Date.parse('2027-01-01T01:00:00Z')).window.IRMap.forecastWindow(rows().map(r => ({ ...r, country: 'US' })), [], leapScope);
  assert.equal(boundary.currentMonth.ym, '2026-12');
  assert.equal(boundary.currentMonth.remainingDays, 0);
  assert.equal(boundary.referenceTotal, 606);
});
