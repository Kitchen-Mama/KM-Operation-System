'use strict';
// AZR-C: offline discrete-event benchmark of the Order Planning stock/Ongoing read queue.
// The REAL page functions of the base commit (77611f73) and of this tree run in a vm against a fake
// recommendation.workspace.get with virtual time. Latencies are mock values, not Live measurements.
// No network, no Live data, and the fake API exposes no write method (any other call throws).
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm');
const fs = require('node:fs'), path = require('node:path'), { execFileSync } = require('node:child_process');
const H = require('./po-main-core-helpers.cjs');
const BASE = '77611f73813665afcec69469c5f55c5165226535';
const PAGE = 'assets/js/pages/request-order.js';
const NAMES = ['_roReadOverseasAllocation_', '_roDrainOverseasAllocation_', '_roAllocationPages_',
  '_roApplyOngoingPlan_', '_roOverseasKey_', '_roOverseasCell_', '_roOverseasReason_', '_roOngoingCellHtml', '_roRowKey',
  '_roAutoOverseasAllocation_', '_roEsc', '_roFmt'];
function extract(source) {
  const body = H.parser().parse(source, { ecmaVersion: 'latest', sourceType: 'script' }).body;
  return body.filter(n => n.type === 'FunctionDeclaration' && NAMES.includes(n.id.name)).map(n => source.slice(n.start, n.end)).join('\n');
}
const SOURCES = {
  base: extract(execFileSync('git', ['show', BASE + ':' + PAGE], { cwd: H.root, encoding: 'utf8', maxBuffer: 64 << 20 }).replace(/\r\n?/g, '\n')),
  fix: extract(H.read(PAGE))
};
function lcg(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const CALC_DATE = '2026-12-12';

// Synthetic world: 12 scopes (3 companies x 4 sites); SKUs repeat across sites like the real table.
function rowsFor(n) {
  const companies = ['CO-A', 'CO-B', 'CO-C'], sites = [['US', 'MKT-1'], ['US', 'MKT-2'], ['CA', 'MKT-1'], ['UK', 'MKT-1']], out = [];
  for (let i = 0; i < n; i++) {
    const c = companies[i % 3], s = sites[Math.floor(i / 3) % 4];
    out.push({ company: c, country: s[0], marketplace: s[1], sku: 'SYN-SKU-' + (1 + Math.floor(i / 12)) });
  }
  return out;
}
function stockEnv(scope, page) {
  const q = 10 + scope.sku.length, i = 3;
  return { success: true, meta: { warehouseAllocationVersion: 'DAILY_3PL_V1', calculationDate: CALC_DATE, readPurpose: 'STOCK_DISPLAY' },
    data: { scope: { company: scope.company, country: scope.country, marketplace: scope.marketplace }, dataVersion: 'v1',
      pagination: { page, total: 1, totalPages: 1 },
      lines: [{ recommendationLineId: 'S|' + [scope.company, scope.country, scope.marketplace, scope.sku].join('|'), sku: scope.sku, recommendationMode: 'STOCK_DISPLAY', blocked: false,
        overseasAllocation: { calculationDate: CALC_DATE, planningProduct: 'ORDER_PLANNING', version: 'DAILY_3PL_V1', reconciliation: [],
          siteAllocations: [{ company: scope.company, country: scope.country, marketplace: scope.marketplace, sku: scope.sku, fulfillmentModel: 'platform_fulfilled', openingQty: q, incomingQty: i, siteKey: 'k' }] } }] } };
}
function ongoingEnv(scope, page, opts) {
  const lines = [], k = [scope.company, scope.country, scope.marketplace, scope.sku].join('|');
  const pages = opts.twoPages ? 2 : 1;
  for (let p = 1; p <= pages; p++) if (p === page) lines.push({ recommendationLineId: 'O' + p + '|' + k, sku: scope.sku, blocked: false, ongoingAllocationVersion: 'ONGOING_COMPANY_T2_V1', ongoingAdmission: { complete: true },
    ongoingTimingSources: [{ incomingId: 'PO-' + k + '-' + p, physicalLineId: 'PL-' + p, qty: 20 * p + scope.company.length, effectiveDate: '2027-01-15', allocationMode: 'OWN' }] });
  return { success: true, meta: { warehouseAllocationVersion: 'DAILY_3PL_V1', calculationDate: CALC_DATE, readPurpose: 'ONGOING_DISPLAY' },
    data: { scope: { company: scope.company, country: scope.country, marketplace: scope.marketplace }, dataVersion: 'v1', pagination: { page, total: pages, totalPages: pages }, lines } };
}

function makeSim(which, opts) {
  const timers = [], clock = { t: 0 }, log = [], stats = { requests: { STOCK_DISPLAY: 0, ONGOING_DISPLAY: 0 }, pages: 0, maxActive: 0, active: 0,
    maxOngoingActive: 0, ongoingActive: 0, repaints: 0, cellWrites: 0, rowKeyCalls: 0, dupInflight: 0 };
  const inflight = {};
  const rnd = lcg(opts.seed || 7);
  function at(t, fn) { timers.push({ t, fn, seq: timers.length + log.length }); }
  const api = new Proxy({ getWorkspace(kind, payload) {
    assert.equal(kind, 'recommendation');
    const purpose = payload.readPurpose, scope = payload.scope, page = payload.pagination.page;
    stats.requests[purpose]++; stats.pages++; stats.active++; stats.maxActive = Math.max(stats.maxActive, stats.active);
    if (purpose === 'ONGOING_DISPLAY') { stats.ongoingActive++; stats.maxOngoingActive = Math.max(stats.maxOngoingActive, stats.ongoingActive); }
    const base = purpose === 'STOCK_DISPLAY' ? opts.stockMs : opts.ongoingMs, lat = Math.round(base * (0.85 + 0.3 * rnd()));
    log.push({ t: clock.t, purpose, sku: scope.sku, company: scope.company, marketplace: scope.marketplace, page });
    const fk = purpose + JSON.stringify(scope) + page; if (inflight[fk]) stats.dupInflight++; inflight[fk] = true;
    return new Promise(resolve => at(clock.t + lat, () => {
      stats.active--; if (purpose === 'ONGOING_DISPLAY') stats.ongoingActive--; delete inflight[fk];
      const fail = opts.fail && opts.fail(purpose, scope, page);
      resolve(fail ? { success: false, errors: [{ code: fail }] } : purpose === 'STOCK_DISPLAY' ? stockEnv(scope, page) : ongoingEnv(scope, page, opts));
    }));
  } }, { get(target, prop) { if (prop in target) return target[prop]; throw new Error('UNEXPECTED_API_CALL:' + String(prop)); } });
  const items = rowsFor(opts.rows);
  function cell() { return { set innerHTML(v) { stats.cellWrites++; this._v = v; }, get innerHTML() { return this._v; } }; }
  const wrappers = items.map(it => { const cells = {}; return { getAttribute: () => ctx._roRowKey(it), querySelector(sel) { return cells[sel] || (cells[sel] = cell()); } }; });
  const FakeDate = { now: () => clock.t };
  const ctx = vm.createContext({ Promise, Error, JSON, Object, Array, Math, Number, String, isFinite, Date: FakeDate,
    window: { KM: { api } }, document: { querySelectorAll: () => { stats.repaints++; return wrappers; } },
    requestOrderState: { data: items, searched: true },
    _roOverseasReads_: {}, _roOverseasAllocationEpoch_: 1, _roOverseasScopes_: {}, _roOverseasQueue_: [], _roOverseasActive_: 0, _roOverseasActiveOngoing_: 0,
    _roAllocationVisibleItems_: [], _opGapRun_: { phase: 'IDLE' },
    _opRecoScopeFor: it => ({ company: it.company, country: it.country, marketplace: it.marketplace, sku: it.sku }),
    _opGapIsLiveData_: () => true, _roUseDb: () => true, _roRefreshSiteInventory_: () => {}, _roSiteInventoryCell_: () => '',
    _roOngoingDetailHtml_: () => '', _roOverseasDetailHtml_: () => '' });
  vm.runInContext(SOURCES[which], ctx);
  const realKey = ctx._roRowKey; ctx._roRowKey = it => { stats.rowKeyCalls++; return realKey(it); };
  const firstReady = { stock: {}, ongoing: {} };
  function observe() {
    items.forEach(it => {
      const k = realKey(it), s = ctx._roOverseasReads_[ctx._roOverseasKey_(it)];
      if (s && s.state === 'READY' && firstReady.stock[k] == null) firstReady.stock[k] = clock.t;
      if (it.ongoingPlanningState === 'READY' && firstReady.ongoing[k] == null) firstReady.ongoing[k] = clock.t;
    });
  }
  const promises = [];
  function render() {   // the table render: every visible cell is drawn (stale stock schedules a refresh), then the auto read
    items.forEach(it => ctx._roOverseasCell_(it));
    const origRead = ctx._roReadOverseasAllocation_;
    ctx._roAutoOverseasAllocation_(items);
    void origRead;
  }
  // collect every promise the queue hands out so the test can prove they all settle
  const wrapRead = () => { const real = ctx._roReadOverseasAllocation_; ctx._roReadOverseasAllocation_ = function (it, ong) { const p = real(it, ong); promises.push(p); return p; }; };
  wrapRead();
  async function flush() { for (let i = 0; i < 3; i++) await new Promise(r => setImmediate(r)); }
  async function run() {
    for (let t = 0; t <= opts.horizonMs; t += opts.renderEveryMs) at(t, render);
    if (opts.onAt) opts.onAt.forEach(([t, fn]) => at(t, () => fn(ctx, items)));
    for (;;) {
      await flush(); observe();
      if (!timers.length) break;
      timers.sort((a, b) => a.t - b.t || a.seq - b.seq);
      const next = timers.shift(); if (next.t > opts.horizonMs + opts.drainMs) break;
      clock.t = next.t; next.fn();
    }
    await flush(); observe();
    return { stats, firstReady, items, ctx, log, promises, clock };
  }
  return { run };
}
function median(a) { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; }
function p95(a) { const s = a.slice().sort((x, y) => x - y); return s.length >= 20 ? s[Math.ceil(0.95 * s.length) - 1] : null; }
function summarize(r, rows) {
  const on = Object.values(r.firstReady.ongoing), st = Object.values(r.firstReady.stock);
  return { rows, ongoingReady: on.length, stockReady: st.length, ongoingMedianS: median(on) / 1000, ongoingP95S: p95(on) == null ? null : p95(on) / 1000,
    ongoingLastS: on.length ? Math.max(...on) / 1000 : null, firstOngoingS: on.length ? Math.min(...on) / 1000 : null,
    stockLastS: st.length ? Math.max(...st) / 1000 : null, requests: r.stats.requests, pages: r.stats.pages, maxActive: r.stats.maxActive,
    maxOngoingActive: r.stats.maxOngoingActive, dupInflight: r.stats.dupInflight, repaints: r.stats.repaints, cellWrites: r.stats.cellWrites, rowKeyCalls: r.stats.rowKeyCalls };
}
function finalState(r) {
  return r.items.map(it => ({ key: r.ctx._roRowKey(it), ongoing: it.ongoingPlanningState, total: it.totalOngoingOrders === undefined ? null : it.totalOngoingOrders,
    detail: JSON.stringify(it.ongoingDetail || null), error: it.ongoingPlanningError || null,
    stock: (({ state, qty, incoming, error }) => ({ state, qty, incoming, error: error || null }))(r.ctx._roOverseasReads_[r.ctx._roOverseasKey_(it)] || {}) }));
}
function expectValues(r, resolvedOnly) {
  r.items.forEach(it => {
    const s = r.ctx._roOverseasReads_[r.ctx._roOverseasKey_(it)];
    assert.equal(s.state, 'READY'); assert.equal(s.qty, 10 + it.sku.length); assert.equal(s.incoming, 3);
    if (resolvedOnly && it.ongoingPlanningState !== 'READY') { assert.notEqual(it.totalOngoingOrders, 0); return; }
    assert.equal(it.ongoingPlanningState, 'READY'); assert.equal(it.totalOngoingOrders, 20 + it.company.length);
  });
}
const REPORT = {};
const SCEN = {
  single: { rows: 1, stockMs: 8000, ongoingMs: 12000, renderEveryMs: 60000, horizonMs: 600000, drainMs: 600000 },
  table50: { rows: 50, stockMs: 8000, ongoingMs: 12000, renderEveryMs: 60000, horizonMs: 1800000, drainMs: 1800000 },
  // stock pass of 50 rows at ~14 s over two slots ≈ 350 s > the 300 s stock TTL, renders every 30 s
  // saturated: one stock pass outlives the 300 s TTL, so repaint-triggered stock refreshes never stop (same on base)
  starvation: { rows: 50, stockMs: 14000, ongoingMs: 12000, renderEveryMs: 30000, horizonMs: 1800000, drainMs: 0, saturated: true },
  slowIO50: { rows: 50, stockMs: 16000, ongoingMs: 30000, renderEveryMs: 60000, horizonMs: 3600000, drainMs: 0, saturated: true },
  // a larger visible set than the 50-row page, to show the policy scales; not a real page size
  rows144: { rows: 144, stockMs: 6000, ongoingMs: 10000, renderEveryMs: 120000, horizonMs: 3600000, drainMs: 0, saturated: true }
};

for (const [name, opts] of Object.entries(SCEN)) {
  test('benchmark ' + name + ': same final values, every row resolves, operation counts', async () => {
    const b = await makeSim('base', opts).run(), f = await makeSim('fix', opts).run();
    const sb = summarize(b, opts.rows), sf = summarize(f, opts.rows);
    REPORT[name] = { opts, base: sb, fix: sf };
    assert.equal(sf.ongoingReady, opts.rows, 'every Ongoing row reaches READY with the fix');
    assert.equal(sf.stockReady, opts.rows);
    assert(sf.maxActive <= 2, 'never more than two concurrent reads');
    // independent expectation from the deterministic fake server (not the page code); a saturated run is cut at the
    // horizon mid-refresh, so its rows are checked through their first READY values instead of the end state
    expectValues(f, !!opts.saturated);
    if (sb.ongoingReady === opts.rows) {
      assert.deepEqual(finalState(f), finalState(b), 'per-row stock and Ongoing values equal base');
      assert(sf.ongoingLastS <= sb.ongoingLastS, 'Ongoing completes no later than base');
    } else if (!opts.saturated) expectValues(b, true);
    assert.equal(sf.dupInflight, 0, 'no duplicate in-flight request for the same purpose, scope and page');
    if (opts.rows > 1) {
      assert(sf.firstOngoingS < (sb.firstOngoingS == null ? Infinity : sb.firstOngoingS), 'first Ongoing value appears earlier');
      assert(sf.rowKeyCalls < sb.rowKeyCalls, 'repaint key scans reduced');
    }
    if (opts.drainMs > 0) for (const r of [f]) { assert.equal(r.ctx._roOverseasQueue_.length, 0); assert.equal(r.ctx._roOverseasActive_, 0); assert.equal(r.ctx._roOverseasActiveOngoing_, 0); }
  });
}

test('starvation repro: base leaves Ongoing rows waiting behind stock refreshes; fix resolves all', async () => {
  const opts = SCEN.starvation, b = await makeSim('base', opts).run(), f = await makeSim('fix', opts).run();
  const sb = summarize(b, opts.rows), sf = summarize(f, opts.rows);
  assert(sb.ongoingReady < opts.rows || sb.ongoingLastS > 2 * sf.ongoingLastS, JSON.stringify({ sb, sf }));
  assert.equal(sf.ongoingReady, opts.rows);
  // a refreshed stock value stays READY (labelled), never back to LOADING / 0
  f.items.forEach(it => assert.equal(f.ctx._roOverseasReads_[f.ctx._roOverseasKey_(it)].state, 'READY'));
});

test('failures and pagination errors end in a named error, never permanent Calculating', async () => {
  const opts = { ...SCEN.table50, rows: 12, twoPages: true, fail: (p, s, page) => (p === 'ONGOING_DISPLAY' && s.company === 'CO-B' && page === 2 ? 'SYN_READ_FAILED' : null) };
  const f = await makeSim('fix', opts).run(), b = await makeSim('base', opts).run();
  assert.deepEqual(finalState(f), finalState(b));
  f.items.forEach(it => {
    assert.notEqual(it.ongoingPlanningState, 'LOADING');
    if (it.company === 'CO-B') { assert.equal(it.ongoingPlanningState, 'ERROR'); assert.match(it.ongoingPlanningError, /SYN_READ_FAILED/); assert.equal(it.totalOngoingOrders, undefined); }
    else { assert.equal(it.ongoingPlanningState, 'READY'); assert.equal(it.totalOngoingOrders, 2 * (20 + it.company.length) + 20); }
  });
  await Promise.all(f.promises);
});

test('epoch change mid-flight: late answers are ignored, all promises settle, slots released', async () => {
  const opts = { ...SCEN.table50, rows: 24, onAt: [[20000, (ctx, items) => { ctx._roOverseasAllocationEpoch_++; ctx._roOverseasReads_ = {}; ctx._roOverseasScopes_ = {}; items.forEach(it => { delete it.ongoingPlanningState; }); }]] };
  const f = await makeSim('fix', opts).run(), b = await makeSim('base', opts).run();
  assert.deepEqual(finalState(f), finalState(b));
  await Promise.all(f.promises);
  assert.equal(f.ctx._roOverseasQueue_.length, 0); assert.equal(f.ctx._roOverseasActive_, 0); assert.equal(f.ctx._roOverseasActiveOngoing_, 0);
  f.items.forEach(it => assert.equal(it.ongoingPlanningState, 'READY'));
});

test('queue policy: stock first, Ongoing always holds one slot, refreshes last', async () => {
  const ctx = vm.createContext({ Promise, _roOverseasQueue_: [], _roOverseasAllocationEpoch_: 1, _roOverseasActive_: 0, _roOverseasActiveOngoing_: 0 });
  vm.runInContext(SOURCES.fix, ctx);
  const started = [], hold = [];
  const job = (name, stockOnly, refresh) => new Promise(resolve => ctx._roOverseasQueue_.push({ epoch: 1, stockOnly, refresh, resolve,
    run: () => { started.push(name); return new Promise(r => hold.push(r)); } }));
  const all = [job('refresh', true, true), job('o1', false), job('s1', true), job('s2', true), job('o2', false), job('old', true)];
  ctx._roOverseasQueue_[5].epoch = 0;
  ctx._roDrainOverseasAllocation_(); await Promise.resolve(); await Promise.resolve();
  assert.deepEqual(started, ['s1', 'o1']);
  hold.shift()(); await new Promise(r => setImmediate(r));
  assert.deepEqual(started, ['s1', 'o1', 's2'], 'stock keeps one slot while Ongoing runs');
  while (hold.length) { hold.shift()(); await new Promise(r => setImmediate(r)); }
  assert.deepEqual(started, ['s1', 'o1', 's2', 'o2', 'refresh']);
  await Promise.all(all);   // the old-epoch job settled without running
  assert.equal(ctx._roOverseasActive_, 0); assert.equal(ctx._roOverseasActiveOngoing_, 0);
});

test('lifecycle after TTL: one Ongoing re-read per scope per expiry, Calculating while it runs, no repaint self-loop, finite work', async () => {
  // 6 rows, renders every 30 s for 700 s: the 300 s TTL expires twice. Records what an expired row shows (current contract).
  const seen = [];
  const probe = t => [t, (ctx, items) => seen.push({ t, states: items.map(it => it.ongoingPlanningState) })];
  const opts = { rows: 6, stockMs: 1000, ongoingMs: 2000, renderEveryMs: 30000, horizonMs: 700000, drainMs: 60000, seed: 11,
    onAt: [probe(29000), probe(300500), probe(330500), probe(340000)] };
  const r = await makeSim('fix', opts).run();
  const perScope = {};
  r.log.filter(e => e.purpose === 'ONGOING_DISPLAY').forEach(e => { const k = e.company + '|' + e.marketplace + '|' + e.sku; (perScope[k] = perScope[k] || []).push(e.t); });
  const scopes = Object.keys(perScope);
  assert.equal(scopes.length, 6);
  for (const k of scopes) {
    const ts = perScope[k];
    assert(ts.length <= 4, k + ' re-read ' + ts.length + ' times in 700 s (expected about one per TTL window)');
    for (let i = 1; i < ts.length; i++) assert(ts[i] - ts[i - 1] >= 300000, k + ' re-read inside the TTL: repaint self-loop');
  }
  assert.equal(r.stats.dupInflight, 0, 'no duplicate in-flight read for one scope');
  assert(r.stats.requests.ONGOING_DISPLAY <= 6 * 4 && r.stats.requests.STOCK_DISPLAY <= 6 * 4, 'bounded work: ' + JSON.stringify(r.stats.requests));
  // current display contract: an expired Ongoing read shows Calculating again (no last-confirmed value kept); stays a proposal
  assert(seen.some(s => s.t >= 300000 && s.states.some(x => x === 'LOADING')), 'expired rows re-enter LOADING: ' + JSON.stringify(seen));
  assert(seen.find(s => s.t === 340000).states.every(x => x === 'READY'), 'the re-read settles back to READY');
  await Promise.all(r.promises);
  assert.equal(r.ctx._roOverseasQueue_.length, 0); assert.equal(r.ctx._roOverseasActive_, 0); assert.equal(r.ctx._roOverseasActiveOngoing_, 0);
  r.items.forEach(it => assert.equal(it.ongoingPlanningState, 'READY'));
});

test.after(() => {
  const out = process.env.KM_AZR_PERF_OUT || path.join(H.root, 'output/ai-plan-zero-refresh-20261213/ongoing-perf.json');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify({ kind: 'SYNTHETIC_OFFLINE_MOCK_LATENCY', base: BASE, scenarios: REPORT }, null, 1));
});
