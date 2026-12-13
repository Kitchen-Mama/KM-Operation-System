'use strict';
// AZR-A (2026-12-13) - NO_ACTION zero refresh across month transports.
// Defect: the active draft month is read-normalized to YYYY-MM (68_ ra10NormalizeSet_) while the fact month arrives
// from the gap row as a sheet Date / explicit-GMT Date.toString (47_ r4e2Str_). KMRDV2P compared them as strings, so a
// real 0/0/0 gap returned NOT_ELIGIBLE (NO_ACTION) and the old positive suggestion stayed. Synthetic data only.
process.env.TZ = 'Asia/Taipei';
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm');
const path = require('node:path'), { execFileSync } = require('node:child_process');
const H = require('./po-main-core-helpers.cjs');
const P = require('../js/core/supply-planning-request-draft-v2-persistence.js');
const V = require('../js/core/supply-planning-request-draft-v2.js');
const R = require('../js/core/supply-planning-persistence-repository.js');

const BASE = '77611f73813665afcec69469c5f55c5165226535';
const SCOPE = { company: 'CO-A', country: 'CA', marketplace: 'MKT-1', sku: 'SYN-SKU-1', draft_purpose: 'regular' };
const GMT = { '2027-01': 'Fri Jan 01 2027 00:00:00 GMT+0800 (Taipei Standard Time)', '2027-02': 'Mon Feb 01 2027 00:00:00 GMT+0800 (Taipei Standard Time)', '2027-03': 'Mon Mar 01 2027 00:00:00 GMT+0800 (Taipei Standard Time)' };
// Same instants written by a UTC-zoned runtime: the calendar day is the PREVIOUS day in UTC.
const GMT_UTC = { '2027-01': 'Thu Dec 31 2026 16:00:00 GMT+0000 (Coordinated Universal Time)', '2027-02': 'Sun Jan 31 2027 16:00:00 GMT+0000 (Coordinated Universal Time)', '2027-03': 'Sun Feb 28 2027 16:00:00 GMT+0000 (Coordinated Universal Time)' };
const taipeiStart = ym => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5)) - 1, 1) - 8 * 3600000);

// ---- the pre-fix core, loaded from the pinned base commit (proves the reproduction, not only the fix) -----------
function baseCore() {
  const src = execFileSync('git', ['show', BASE + ':assets/js/core/supply-planning-request-draft-v2-persistence.js'], { cwd: H.root, encoding: 'utf8' });
  const mod = { exports: {} };
  const req = rel => require(path.join(H.root, 'assets/js/core', rel));
  new Function('module', 'exports', 'require', src)(mod, mod.exports, req);
  return mod.exports;
}

function fixture(core, monthsOf, depsExtra) {
  const sheets = R.createSheetSet();
  sheets.request_order_allocation_drafts.headers = V.V2_HEADERS.slice();
  sheets.recommendation_calculation_runs.headers = R.RUN_JOURNAL_HEADERS.slice();
  const command = { recommendationType: 'MONTHLY_ORDER', planningCycle: '2026-12', mode: 'ai_plan', businessScope: Object.assign({}, SCOPE), recommendation: { action: 'NEW_ORDER' }, now: '2026-12-13' };
  const facts = { ready: true, unitsPerCarton: 30, tiers: { T1: { month: '2027-01', recommendedQty: 0 }, T2: { month: '2027-02', recommendedQty: 60 }, T3: { month: '2027-03', recommendedQty: 0 } } };
  const deps = Object.assign({
    loadActiveContext: q => P.loadActiveFlat(sheets, q), computeFacts: () => facts,
    lockedApply: (plan, token, opts) => core.applyFlat(sheets, plan, token, opts)
  }, depsExtra || {});
  const row = () => P.loadActiveFlat(sheets, { recommendationType: 'MONTHLY_ORDER', planningCycle: '2026-12', businessScope: command.businessScope }).draft;
  core.generateMonthlyFlat(command, deps);               // positive draft 0/60/0 with canonical months
  command.recommendation.action = 'NO_ACTION';
  Object.keys(facts.tiers).forEach(t => { facts.tiers[t].recommendedQty = 0; facts.tiers[t].month = monthsOf(facts.tiers[t].month); });
  return { sheets, command, facts, deps, row };
}
// The SAME project month contract the server injects, reproduced for the pure tests (canonical, explicit GMT, Date).
function contractMonth(v) {
  if (typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v)) return v;
  const c = loadServer();
  return c.ra10Month_(v, c.SpreadsheetApp.getActiveSpreadsheet());
}

test('REPRO (base 77611f73): Date / explicit-GMT fact months make NO_ACTION keep the old positive suggestion', () => {
  const core = baseCore();
  for (const [name, f] of [['explicit GMT string', m => GMT[m]], ['UTC-zone GMT string', m => GMT_UTC[m]]]) {
    const x = fixture(core, f);
    const out = core.generateMonthlyFlat(x.command, x.deps);
    assert.equal(out.wrote, false, name);
    assert.equal(out.outcome, 'NOT_ELIGIBLE', name);
    assert.equal(x.row().t2_recommended_qty, 60, name);
    assert.equal(x.row().t2_order_qty, 60, name);
  }
});

test('FIX (pure core): the injected month contract lets an equal calendar month refresh to zero; same draft id', () => {
  for (const [name, f] of [['canonical', m => m], ['explicit GMT', m => GMT[m]], ['UTC-zone GMT', m => GMT_UTC[m]], ['Date at Taipei month start', m => taipeiStart(m)]]) {
    const x = fixture(P, f, { normalizeMonth: contractMonth });
    const id = x.row().request_allocation_draft_id;
    for (let i = 0; i < 2; i++) {
      const out = P.generateMonthlyFlat(x.command, x.deps);
      assert.equal(out.wrote, true, name + ' run ' + i);
      const r = x.row();
      assert.deepEqual([r.t1_recommended_qty, r.t2_recommended_qty, r.t3_recommended_qty], [0, 0, 0], name);
      assert.deepEqual([r.t1_order_qty, r.t2_order_qty, r.t3_order_qty], [0, 0, 0], name);
      assert.equal(Number(r.t2_carton_qty) || 0, 0, name);
      assert.equal(r.request_allocation_draft_id, id, name);
    }
    assert.equal(x.sheets.request_order_allocation_drafts.rows.length, 1, name);
  }
});

test('FIX: without the dependency only canonical months compare; an unknown transport still fails closed', () => {
  const ok = fixture(P, m => m);
  assert.equal(P.generateMonthlyFlat(ok.command, ok.deps).wrote, true);
  const gmt = fixture(P, m => GMT[m]);
  assert.equal(P.generateMonthlyFlat(gmt.command, gmt.deps).wrote, false);
  assert.equal(gmt.row().t2_order_qty, 60);
});

test('FIX: wrong month/year, ambiguous or tz-less months, a throwing or non-canonical contract all refuse with zero writes', () => {
  const cases = [
    ['wrong month', x => { x.facts.tiers.T1.month = GMT['2027-02']; }],
    ['wrong year', x => { x.facts.tiers.T3.month = 'Mon Mar 01 2028 00:00:00 GMT+0800 (Taipei Standard Time)'; }],
    ['ISO date-only (not in the existing contract)', x => { x.facts.tiers.T1.month = '2027-01-01'; }],
    ['slash date', x => { x.facts.tiers.T1.month = '2027/01/01'; }],
    ['tz-less datetime', x => { x.facts.tiers.T1.month = '2027-01-01 00:00:00'; }],
    ['blank month', x => { x.facts.tiers.T2.month = ''; }],
    ['contract throws', x => { x.deps.normalizeMonth = () => { throw new Error('INVALID_REQUEST_MONTH'); }; }],
    ['contract returns non-canonical', x => { x.deps.normalizeMonth = () => '2027-1'; }],
    ['missing tier', x => { delete x.facts.tiers.T2; }],
    ['null quantity', x => { x.facts.tiers.T2.recommendedQty = null; }],
    ['NaN quantity', x => { x.facts.tiers.T2.recommendedQty = NaN; }],
    ['blank quantity', x => { x.facts.tiers.T2.recommendedQty = ''; }],
    ['nonzero quantity', x => { x.facts.tiers.T1.recommendedQty = 1; }],
    ['stale recommendation', x => { x.command.recommendation.stale = true; }],
    ['facts not ready', x => { x.facts.ready = undefined; }],
    ['foreign scope', x => { x.command.businessScope.company = 'CO-B'; }],
    ['other action', x => { x.command.recommendation.action = 'MANUAL_REVIEW'; }]
  ];
  for (const [name, change] of cases) {
    const x = fixture(P, m => GMT[m], { normalizeMonth: contractMonth });
    change(x);
    const before = JSON.stringify(x.sheets.request_order_allocation_drafts.rows);
    const out = P.generateMonthlyFlat(x.command, x.deps);
    assert.equal(out.wrote === true, false, name);
    assert.equal(JSON.stringify(x.sheets.request_order_allocation_drafts.rows), before, name + ' wrote');
  }
});

test('FIX: duplicate active drafts and a token race still refuse; no all-zero draft is created from nothing', () => {
  const d = fixture(P, m => GMT[m], { normalizeMonth: contractMonth });
  d.sheets.request_order_allocation_drafts.rows.push(d.sheets.request_order_allocation_drafts.rows[0].slice());
  assert.equal(P.generateMonthlyFlat(d.command, d.deps).error, 'BLOCKED_CONFLICT');
  const r = fixture(P, m => GMT[m], { normalizeMonth: contractMonth });
  r.deps.lockedApply = (plan, token, opts) => {
    const edited = V.applyTierEdit(r.row(), 'T2', { order_qty: 77 }, 'owner', 'RACE').row;
    r.sheets.request_order_allocation_drafts.rows[0] = V.V2_HEADERS.map(h => edited[h] === undefined ? '' : edited[h]);
    return P.applyFlat(r.sheets, plan, token, opts);
  };
  assert.equal(P.generateMonthlyFlat(r.command, r.deps).wrote, false);
  assert.equal(r.row().t2_order_qty, 77);
  // no prior draft: NO_ACTION never creates one
  const sheets = R.createSheetSet(); sheets.request_order_allocation_drafts.headers = V.V2_HEADERS.slice(); sheets.recommendation_calculation_runs.headers = R.RUN_JOURNAL_HEADERS.slice();
  const facts = { ready: true, unitsPerCarton: 30, tiers: { T1: { month: GMT['2027-01'], recommendedQty: 0 }, T2: { month: GMT['2027-02'], recommendedQty: 0 }, T3: { month: GMT['2027-03'], recommendedQty: 0 } } };
  const out = P.generateMonthlyFlat({ recommendationType: 'MONTHLY_ORDER', planningCycle: '2026-12', mode: 'ai_plan', businessScope: Object.assign({}, SCOPE), recommendation: { action: 'NO_ACTION' }, now: '2026-12-13' },
    { loadActiveContext: q => P.loadActiveFlat(sheets, q), computeFacts: () => facts, normalizeMonth: contractMonth, lockedApply: (p, t, o) => P.applyFlat(sheets, p, t, o) });
  assert.equal(out.wrote, false);
  assert.equal(sheets.request_order_allocation_drafts.rows.length, 0);
});

test('FIX: manual Order Qty / note and a submitted tier are protected while the recommendation goes to zero', () => {
  const x = fixture(P, m => m);   // build positive with canonical, then edit, then refresh with GMT months
  x.command.recommendation.action = 'NEW_ORDER'; x.facts.tiers.T3.recommendedQty = 40; x.facts.tiers.T2.recommendedQty = 60;
  P.generateMonthlyFlat(x.command, x.deps);
  let row = V.applyTierEdit(x.row(), 'T3', { order_qty: 40, note: 'owner keeps 40' }, 'owner', 'E').row;
  row = V.applySubmit(row, ['T1'], 'owner', 'S').row;
  x.sheets.request_order_allocation_drafts.rows[0] = V.V2_HEADERS.map(h => row[h] === undefined ? '' : row[h]);
  x.command.recommendation.action = 'NO_ACTION'; x.command.confirmRegenerateOverUserEdits = true;
  Object.keys(x.facts.tiers).forEach(t => { x.facts.tiers[t].recommendedQty = 0; x.facts.tiers[t].month = GMT[x.facts.tiers[t].month]; });
  x.deps.normalizeMonth = contractMonth;
  assert.equal(P.generateMonthlyFlat(x.command, x.deps).wrote, true);
  const r = x.row();
  assert.equal(r.t3_recommended_qty, 0); assert.equal(r.t3_order_qty, 40); assert.equal(r.t3_note, 'owner keeps 40');
  assert.equal(r.t2_recommended_qty, 0); assert.equal(r.t2_order_qty, 0);
  assert.equal(r.t1_status, row.t1_status);
});

// ---- real server path: 47_ gap row -> body -> 24_ rpoGenerateMonthlyFlatResult_ -> 68_ month contract -> KMRDV2P ----
let _server = null;
function loadServer(tz) {
  if (_server && tz === undefined) return _server;
  const ctx = H.loadBundle();
  const zone = tz === undefined ? 'Asia/Taipei' : tz;
  const ss = { getSpreadsheetTimeZone: () => zone };
  ctx.SpreadsheetApp = { getActiveSpreadsheet: () => ss, flush() {} };
  ctx.Utilities = { DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
    computeDigest(alg, value) { return Array.from(require('node:crypto').createHash(alg).update(String(value), 'utf8').digest()).map(v => v > 127 ? v - 256 : v); },
    formatDate(d, z, fmt) {
    if (fmt !== 'yyyy-MM') throw new Error('fixture supports yyyy-MM only');
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: z, year: 'numeric', month: '2-digit' }).formatToParts(d);
    return parts.find(p => p.type === 'year').value + '-' + parts.find(p => p.type === 'month').value;
  } };
  ['47_api_v1_recommendation_generation', '68_request_generation_lifecycle', '24_recommendation_orchestrator'].forEach(n => H.loadGs(ctx, n));
  if (tz === undefined) _server = ctx;
  return ctx;
}
function serverWorld(tz) {
  const ctx = loadServer(tz === undefined ? undefined : tz);
  const store = R.createSheetSet();
  store.request_order_allocation_drafts.headers = V.V2_HEADERS.slice();
  store.recommendation_calculation_runs.headers = R.RUN_JOURNAL_HEADERS.slice();
  const clone = s => JSON.parse(JSON.stringify(s));
  let writes = 0;
  ctx.rprBuildSheetSet_ = (ss, tables) => { const set = {}; tables.forEach(t => { set[t] = clone(store[t]); }); return { set, meta: {} }; };
  ctx.rpoKeyedDeltaWrite_ = (meta, set) => { writes++; Object.keys(set).forEach(t => { store[t].rows = clone(set[t].rows); }); return { verified: true }; };
  ctx.LockService = { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) };
  ctx.procurementTimestamp_ = () => '2026-12-13 10:00:00';
  const props = {}; ctx.PropertiesService = { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) };
  const gap = (needs, months) => {
    const row = H.ledger(ctx, needs, 30);
    Object.assign(row, { company: SCOPE.company, country: SCOPE.country, marketplace: SCOPE.marketplace, sku: SCOPE.sku });
    ['t1', 't2', 't3'].forEach((p, i) => { row[p + '_month'] = months[i]; });
    return row;
  };
  const run = (gapRow) => {
    const b = ctx.recGenBuildGapDraftBody_({ company: SCOPE.company, country: SCOPE.country, marketplace: SCOPE.marketplace, sku: SCOPE.sku }, gapRow, 30, { timezone: 'Asia/Taipei', planningCycle: '2026-12', mode: 'ai_plan' });
    assert.equal(b.ok, true, b.reason);
    const res = ctx.rpoGenerateMonthlyFlatResult_(b.body, { skipSchemaValidation: true });
    return (res && res.data && typeof res.data === 'object') ? res.data : res;
  };
  const row = () => P.loadActiveFlat(store, { recommendationType: 'MONTHLY_ORDER', planningCycle: '2026-12', businessScope: SCOPE }).draft;
  return { ctx, store, gap, run, row, writes: () => writes };
}
const CANON = ['2027-01', '2027-02', '2027-03'];

test('INTEGRATION 47_->24_->68_->KMRDV2P: sheet Date, explicit GMT and canonical gap months all retire 0/60/0 to 0/0/0', () => {
  for (const [name, months] of [
    ['sheet Date (Taipei month start = previous UTC day)', CANON.map(taipeiStart)],
    ['explicit GMT string', CANON.map(m => GMT[m])],
    ['UTC-zone GMT string', CANON.map(m => GMT_UTC[m])],
    ['canonical', CANON.slice()]
  ]) {
    const w = serverWorld();
    const first = w.run(w.gap([0, 60, 0, 0], months));
    assert.equal(first.wrote, true, name + ' positive ' + JSON.stringify(H.plain(first)).slice(0, 600));
    assert.equal(w.row().t2_order_qty, 60, name);
    const id = w.row().request_allocation_draft_id;
    for (let i = 0; i < 2; i++) {
      const out = w.run(w.gap([0, 0, 0, 0], months));
      assert.equal(out.wrote, true, name + ' zero ' + i + ' ' + JSON.stringify(H.plain(out)).slice(0, 200));
      const r = w.row();
      assert.deepEqual([r.t1_recommended_qty, r.t2_recommended_qty, r.t3_recommended_qty].map(Number), [0, 0, 0], name);
      assert.deepEqual([r.t1_order_qty, r.t2_order_qty, r.t3_order_qty].map(Number), [0, 0, 0], name);
      assert.equal(r.request_allocation_draft_id, id, name);
    }
    assert.equal(w.store.request_order_allocation_drafts.rows.length, 1, name);
  }
});

test('INTEGRATION: no prior draft -> NO_ACTION writes nothing; a month in another calendar month refuses', () => {
  const w = serverWorld();
  const none = w.run(w.gap([0, 0, 0, 0], CANON.map(taipeiStart)));
  assert.equal(none.wrote === true, false);
  assert.equal(w.store.request_order_allocation_drafts.rows.length, 0);
  assert.equal(w.writes(), 0);
  const v = serverWorld();
  v.run(v.gap([0, 60, 0, 0], CANON.map(taipeiStart)));
  const shifted = CANON.map(taipeiStart); shifted[0] = new Date(shifted[0].getTime() - 1000);   // 1s earlier = Dec in Taipei
  const out = v.run(v.gap([0, 0, 0, 0], shifted));
  assert.equal(out.wrote === true, false);
  assert.equal(v.row().t2_order_qty, 60);
});

test('INTEGRATION: an unconfirmable spreadsheet time zone refuses the zero refresh (no guessed month)', () => {
  const w = serverWorld('');
  // the positive draft is written with canonical months (no zone needed); the zero facts arrive as Dates
  assert.equal(w.run(w.gap([0, 60, 0, 0], CANON.slice())).wrote, true);
  const out = w.run(w.gap([0, 0, 0, 0], CANON.map(taipeiStart)));
  assert.equal(out.wrote === true, false);
  assert.equal(w.row().t2_order_qty, 60);
});

test('INTEGRATION: a manual T3 Order Qty is kept while its recommendation goes to 0 (the CA manual-tier case)', () => {
  const w = serverWorld();
  assert.equal(w.run(w.gap([0, 0, 40, 0], CANON.map(taipeiStart))).wrote, true);
  const edited = V.applyTierEdit(w.row(), 'T3', { order_qty: 40, note: 'manual' }, 'owner', 'E').row;
  w.store.request_order_allocation_drafts.rows[0] = V.V2_HEADERS.map(h => edited[h] === undefined ? '' : edited[h]);
  const out = w.run(w.gap([0, 0, 0, 0], CANON.map(taipeiStart)));
  assert.equal(out.wrote, true);
  const r = w.row();
  assert.equal(Number(r.t3_recommended_qty), 0);
  assert.equal(Number(r.t3_order_qty), 40);
  assert.equal(r.t3_note, 'manual');
  assert.equal(String(r.t3_user_edited).toUpperCase(), 'TRUE');
});
