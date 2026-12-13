'use strict';
// AZR-§6 (2026-12-13) - the detail panel's "Current Month Remaining Demand" summary reads the SAME validated
// same-run GAP_TRACE_V1 evidence as the Gap window. Policy 0 is labelled apart from a source 0; no matching trace
// stays 待確認 (never 0). Synthetic scope, real 42_/43_ evidence writers, real page functions.
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm');
const { read, loadBundle, loadGs, plain } = require('./po-main-core-helpers.cjs');
const { extract } = require('./fixtures/po-main-frontend-extract.cjs');

function row(forecast) {
  const ctx = loadBundle(); loadGs(ctx, '42_api_v1_recommendation_workspace'); loadGs(ctx, '43_api_v1_gap_materialization');
  const scope = { company: 'CO-A', country: 'CA', marketplace: 'MKT-1' }, months = ['2027-01', '2027-02', '2027-03', '2027-04'];
  const incoming = [{ qty: 1597, eta: '2026-12-25', incomingId: 'SRC-1', sourceType: 'SHIPMENT' }];
  const demands = Object.fromEntries(months.map((m, i) => [m, [729, 343, 343, 0][i]]));
  const projection = ctx.recoWsBuildMonthlyProjection_(months, 718, demands, incoming, 40, null, 885, '2026-12-31', 0, 0);
  const pdm = Object.fromEntries(months.map(m => [m, { regularBase: demands[m], targetPct: 100, adjustedRegular: demands[m], special: 0 }]));
  const current = { ready: true, ym: '2026-12', remainingDays: 20, requiredByDate: '2026-12-31', demand: 885, forecast: forecast || null };
  const evidence = ctx.recoWsGapEvidence_(projection, 718, current, incoming, pdm, '2026-12-11', 'allocated overseas stock');
  const r = plain(ctx.gapOpMapFromLines_([{ monthlyProjection: projection, gapEvidence: evidence }], scope, 'SYN-SKU-1', '2026-12'));
  r.note = ctx.gapNoteFinalize_(r.note, ctx.gapNoteIdentity_('2026-12-11', '2026-12-12 16:00:00', 'RUN-A', 'Asia/Taipei'), false);
  return r;
}
const names = ['_roGapEvidence_', '_roCurrentMonthRemainingText_', '_opNoteParse_', '_opNumOrNull'];
const frontend = extract(read('assets/js/pages/request-order.js'), n => names.includes(n), n => n === '_OP_NOTE_CALC_RX_').map(x => x.text).join('\n');
function page(stored, opts = {}) {
  const c = vm.createContext({ console, window: {}, _opYmOf_: v => String(v).slice(0, 7),
    _opMatRowFor_: () => stored, _opGapProvisionalFor_: () => !!opts.provisional, _opMatRowIsCurrent_: r => !!r && opts.current !== false });
  vm.runInContext(frontend, c);
  return c;
}
const zero = provenance => ({ policy: 'READY_MISSING_ZERO_V1', provenance, regularBase: 0, targetPct: 100, adjustedRegular: 0, special: 885 });

test('same-run trace fills the summary that used to show "--" in Live (no demo engine on the row)', () => {
  const stored = row();
  assert.equal(page(stored)._roCurrentMonthRemainingText_({ sku: 'SYN-SKU-1' }, null), (885).toLocaleString());
});

test('policy 0 and source 0 are labelled apart; actual FC carries no label', () => {
  assert.match(page(row(zero('DEFAULT_ZERO_MISSING_YEAR')))._roCurrentMonthRemainingText_({}, null), /依規則以 0 計/);
  assert.match(page(row(zero('DEFAULT_ZERO_BLANK_MONTH')))._roCurrentMonthRemainingText_({}, null), /依規則以 0 計/);
  const explicit = Object.assign(zero('EXPLICIT_ZERO'));
  assert.match(page(row(explicit))._roCurrentMonthRemainingText_({}, null), /來源明確填 0/);
  const actual = { policy: 'READY_MISSING_ZERO_V1', provenance: 'ACTUAL', regularBase: 885, targetPct: 100, adjustedRegular: 885, special: 0 };
  assert.equal(page(row(actual))._roCurrentMonthRemainingText_({}, null), (885).toLocaleString());
});

test('no matching trace stays 待確認 (never 0); stale, provisional or tampered rows never borrow a number', () => {
  const noTrace = row(); noTrace.note = 'No trace';
  assert.equal(page(noTrace)._roCurrentMonthRemainingText_({}, null), '待確認');
  const tampered = row(); tampered.company = 'CO-B';
  assert.equal(page(tampered)._roCurrentMonthRemainingText_({}, null), '待確認');
  assert.equal(page(row(), { provisional: true })._roCurrentMonthRemainingText_({}, null), '待確認');
  assert.equal(page(row(), { current: false })._roCurrentMonthRemainingText_({}, null), '待確認');
  assert.equal(page(null)._roCurrentMonthRemainingText_({}, null), '--');
  for (const t of ['待確認', '--']) assert.doesNotMatch(t, /^0/);
});
