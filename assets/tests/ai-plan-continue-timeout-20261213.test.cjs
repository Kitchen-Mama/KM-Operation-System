'use strict';
// AZR-B (2026-12-13) - AI Plan draft-job continuation: client/server time contract, unconfirmed continuation,
// resume progress, stale RUNNING hint and NO_ACTION wording. Fake transport and fake timers only; synthetic scopes.
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const H = require('./po-main-core-helpers.cjs');

const DBSRC = H.read('assets/js/api/operation-system-db-api.js');
const BASE = '77611f73813665afcec69469c5f55c5165226535';
function resolver(src, override) {
  const ctx = vm.createContext({ window: override ? { KM_REQUEST_TIMEOUT_MS: override } : {} });
  const pick = re => { const m = src.match(re); assert(m, 'missing ' + re); return m[0]; };
  vm.runInContext([pick(/var KM_WRITE_TIMEOUT_MS_ = \d+;/), pick(/var KM_READ_TIMEOUT_MS_ = \d+;/),
    pick(/var KM_ACTION_WRITE_TIMEOUT_MS_ = \{[\s\S]*?\};/), pick(/function _kmTimeoutMs_\(kind, action\) \{[\s\S]*?\n\}/)].join('\n'), ctx);
  return ctx;
}

test('continue has its own 180s write bound; every other bound and the shared write/read bounds are unchanged', () => {
  const now = resolver(DBSRC), base = resolver(execFileSync('git', ['show', BASE + ':assets/js/api/operation-system-db-api.js'], { cwd: H.root, encoding: 'utf8', maxBuffer: 64 << 20 }).replace(/\r\n?/g, '\n'));
  assert.equal(base._kmTimeoutMs_('write', 'requestOrderDraft.job.continue'), 90000);          // the reproduced mismatch
  assert.equal(now._kmTimeoutMs_('write', 'requestOrderDraft.job.continue'), 180000);
  assert.equal(now.KM_WRITE_TIMEOUT_MS_, base.KM_WRITE_TIMEOUT_MS_);
  assert.equal(now.KM_READ_TIMEOUT_MS_, base.KM_READ_TIMEOUT_MS_);
  const added = Object.keys(now.KM_ACTION_WRITE_TIMEOUT_MS_).filter(k => !(k in base.KM_ACTION_WRITE_TIMEOUT_MS_));
  assert.deepEqual(added, ['requestOrderDraft.job.continue']);
  for (const k of Object.keys(base.KM_ACTION_WRITE_TIMEOUT_MS_)) assert.equal(now.KM_ACTION_WRITE_TIMEOUT_MS_[k], base.KM_ACTION_WRITE_TIMEOUT_MS_[k], k);
  for (const a of ['requestOrderDraft.job.start', 'requestOrderDraft.job.cancel', 'someOtherWrite']) assert.equal(now._kmTimeoutMs_('write', a), base._kmTimeoutMs_('write', a), a);
  assert.equal(now._kmTimeoutMs_('read', 'requestOrderDraft.job.status'), base._kmTimeoutMs_('read', 'requestOrderDraft.job.status'));
  assert.equal(resolver(DBSRC, { write: 5000 })._kmTimeoutMs_('write', 'requestOrderDraft.job.continue'), 5000);   // operator override still wins
});

test('the 180s bound covers the 48_ slice contract (lock + worker budget) and equals its lease', () => {
  const src = H.read('assets/specs/active/apps-script/48_api_v1_request_order_draft_job.gs');
  const c = name => { const m = new RegExp('var ' + name + ' = (\\d+);').exec(src); assert(m, name); return Number(m[1]); };
  const bound = resolver(DBSRC)._kmTimeoutMs_('write', 'requestOrderDraft.job.continue');
  assert(bound >= c('REQ_DRAFT_JOB_LOCK_MS_') + c('REQ_DRAFT_JOB_WORKER_BUDGET_MS_') + 30000, 'no headroom for pre-read, the last SKU and fin');
  assert.equal(bound, c('REQ_DRAFT_JOB_LEASE_MS_'));
});

// ---- page driver, extracted by function name from the real page source -----------------------------------------
const names = ['_roInspectAiPlanJob_', '_roShowExistingAiPlan_', '_roResumeExistingAiPlan_', '_roAiPlanScopeMatches_', '_roAiPlanBatchRead_', '_roRunAiPlanBatch_',
  '_roRunAiPlanJob_', '_roAiPlanDriveContinue_', '_roAiPlanFinishDone_', '_roAiPlanFinishCancelled_', 'handleCancelRequestOrderDraftJob', '_roAiPlanStartDisposition_',
  '_roAiPlanContinueDisposition_', '_roAiPlanFailMsg_', '_roAiPlanDelay_', '_roAiPlanDoneMsg_', '_roAiPlanClearExistingHint_', '_roAiPlanSettleTerminal_'];
const extractDriver = page => H.parser().parse(page, { ecmaVersion: 'latest', sourceType: 'script' }).body
  .filter(n => n.type === 'FunctionDeclaration' && names.includes(n.id.name)).map(n => page.slice(n.start, n.end)).join('\n');
const code = extractDriver(H.read('assets/js/pages/request-order.js'));
const baseCode = extractDriver(execFileSync('git', ['show', BASE + ':assets/js/pages/request-order.js'], { cwd: H.root, encoding: 'utf8', maxBuffer: 64 << 20 }).replace(/\r\n?/g, '\n'));
const SCOPE = { company: 'CO-A', country: 'CA', marketplace: 'MKT-1' };
const counts = c => Object.assign({ created: 0, reused: 0, regenerated: 30, needsConfirmation: 0, blockedConflict: 0, notReady: 0, committedUnverified: 0, failed: 0 }, c);
function el() {
  const node = { hidden: true, innerHTML: '', children: [], appendChild(b) { this.children.push(b); }, getElementsByTagName() { return this.children; } };
  return node;
}
function world(o = {}, src = code) {
  const ev = [], notices = [], progress = []; const noticeEl = el();
  const db = {
    startRequestOrderDraftJob: async () => { ev.push('start'); return { success: true, data: { runId: 'RUN-1', status: 'RUNNING', total: 30, cursor: 0 } }; },
    continueRequestOrderDraftJob: async id => { ev.push('continue:' + id); return o.continue ? o.continue(id) : { success: true, data: { status: 'DONE', cursor: 30, total: 30, hasMore: false, counts: counts() } }; },
    getRequestOrderDraftJobStatus: async id => { ev.push('status:' + id); return o.status ? o.status(id) : { success: true, data: { status: 'NONE' } }; },
    cancelRequestOrderDraftJob: async id => { ev.push('cancel:' + id); return { success: true }; }
  };
  const c = vm.createContext({
    console, Promise, Number, Array, String, Object,
    window: { KM: { DB: db }, confirm: () => true },
    document: { getElementById: id => id === 'ro-ai-support-notice' ? noticeEl : null,
      createElement: () => { const b = { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k]; }, addEventListener(t, f) { this.click = f; } }; return b; } },
    _roExistingAiPlan_: null, _roAiPlanBatch_: null, _roAiPlanBusy: false, _roAiPlanCancelRequested: false, _roAiPlanRunId: null, _roAiPlanTotal: 0, _roAiPlanManualToken: 0,
    _opGapReadinessOf_: () => ({ valid: true, ready: true, readyRows: 1, state: 'DONE', runId: 'G', cycle: '2026-12' }),
    _opGapRun_: { gen: 1, phase: 'IDLE' }, _opGapRunAffects_: () => true, _roScopeKey3_: s => [s.company, s.country, s.marketplace].join('|'),
    RO_GAP_READINESS_CONTRACT_: 'GAP_READINESS_V1', RO_GAP_KNOWN_STATES_: { DONE: 1 }, RO_GAP_READY_STATES_: { DONE: 1 }, _opMatRowCycle_: r => r.calculation_month,
    _roClearAiPlanResult_() {}, _roAiPlanSetProgress_: t => progress.push(t), _roAiPlanResetUi_() { c._roAiPlanBusy = false; c._roAiPlanCancelRequested = false; c._roAiPlanRunId = null; },
    _roAiPlanShouldShowResult_: () => false, _roNotify_: m => notices.push(m),
    _roAiSupportNotice_: (tone, title, msg) => { notices.push([tone, title, msg]); noticeEl.children = []; noticeEl.hidden = false; noticeEl.innerHTML = String(msg); return true; },
    _roClearAiSupportNotice_: () => { ev.push('hint-cleared'); noticeEl.hidden = true; noticeEl.innerHTML = ''; noticeEl.children = []; },
    _roAiPlanCancelBtn_: () => null, _roCanonicalScope_: () => SCOPE, _roSetAiPlanResult_() {}, _roRenderAiPlanResult_() {},
    _roLoadCanonicalDraftsForScope_: async () => { ev.push('readback'); return o.readback === undefined ? {} : o.readback; },
    _RO_AI_PLAN_BUSY_RETRY_MS: 0, _RO_AI_PLAN_CONTINUE_DELAY_MS: 0, setTimeout: fn => Promise.resolve().then(fn)
  });
  vm.runInContext(src, c);
  return { c, ev, notices, progress, noticeEl, db };
}
const timeout = { success: false, error: { code: 'REQUEST_TIMEOUT_WRITE_INDETERMINATE', details: { indeterminate: true } } };
const running = (cursor, runId = 'RUN-1') => ({ success: true, data: { runId, status: 'RUNNING', cursor, total: 30, scope: SCOPE } });
const done = (runId = 'RUN-1') => ({ success: true, data: { runId, status: 'DONE', cursor: 30, total: 30, hasMore: false, counts: counts(), scope: SCOPE } });

test('90s client expiry while the slice still runs: ONE status read, no blind CONTINUE/START, explicit resume offered', async () => {
  const w = world({ continue: () => timeout, status: () => running(10) });
  const out = await w.c._roRunAiPlanJob_(SCOPE);
  assert.equal(out.code, 'AI_PLAN_CONTINUE_UNCONFIRMED');
  assert.deepEqual(w.ev, ['start', 'continue:RUN-1', 'status:RUN-1']);
  assert.equal(w.c._roExistingAiPlan_.cursor, 10);
  assert.equal(w.noticeEl.children.length, 1);
  assert.equal(w.noticeEl.children[0].getAttribute('data-ai-plan-hint-run'), 'RUN-1');
});

test('expiry after the backend already finished: the status DONE (strict counts) converges with a read-back', async () => {
  const w = world({ continue: () => timeout, status: () => done() });
  const out = await w.c._roRunAiPlanJob_(SCOPE);
  assert.equal(out.action, 'DONE'); assert.equal(out.readback, true);
  assert.deepEqual(w.ev, ['start', 'continue:RUN-1', 'status:RUN-1', 'readback']);
  const bad = world({ continue: () => timeout, status: () => { const d = done(); d.data.counts.regenerated = 29; return d; } });   // sum != cursor
  assert.equal((await bad.c._roRunAiPlanJob_(SCOPE)).action, 'FAIL');
  assert(!bad.ev.includes('readback'));
});

test('an unreadable, foreign-run or foreign-scope status never becomes success and sends nothing more', async () => {
  for (const status of [() => { throw new Error('read failed'); }, () => ({ success: false }), () => running(10, 'RUN-OTHER'),
    () => ({ success: true, data: { runId: 'RUN-1', status: 'RUNNING', cursor: 10, total: 30, scope: { company: 'CO-B', country: 'CA', marketplace: 'MKT-1' } } })]) {
    const w = world({ continue: () => timeout, status });
    const out = await w.c._roRunAiPlanJob_(SCOPE);
    assert.notEqual(out.action, 'DONE');
    assert.equal(w.ev.filter(e => e.startsWith('continue')).length, 1);
    assert(!w.ev.includes('readback'));
  }
});

test('resume starts at the confirmed cursor; a run that is already DONE converges read-only and retires its hint', async () => {
  const r = world({ status: () => running(12), continue: () => ({ success: true, data: { status: 'DONE', cursor: 30, total: 30, hasMore: false, counts: counts() } }) });
  r.c._roExistingAiPlan_ = running(12).data;
  await r.c._roRunAiPlanJob_(SCOPE, { resumeRunId: 'RUN-1' });
  assert(r.progress.some(t => /12 \/ 30/.test(t)), r.progress.join(','));
  assert(!r.progress.some(t => /\b0 \/ 30/.test(t)));
  assert(!r.ev.includes('start'));
  const d = world({ status: () => done() });
  d.c._roShowExistingAiPlan_(running(12).data);
  const out = await d.c._roRunAiPlanJob_(SCOPE, { resumeRunId: 'RUN-1' });
  assert.equal(out.action, 'DONE');
  assert.deepEqual(d.ev, ['status:RUN-1', 'readback', 'hint-cleared']);
  assert.equal(d.c._roExistingAiPlan_, null);
});

test('the RUNNING hint is kept on a failed read-back and is never cleared by another run', async () => {
  const f = world({ status: () => done(), readback: { ok: false } });
  f.c._roShowExistingAiPlan_(running(12).data);
  await f.c._roRunAiPlanJob_(SCOPE, { resumeRunId: 'RUN-1' });
  assert(f.c._roExistingAiPlan_); assert(!f.ev.includes('hint-cleared'));
  const o = world();
  o.c._roShowExistingAiPlan_(running(12, 'RUN-OLD').data);
  await o.c._roRunAiPlanJob_(SCOPE);   // a different run (RUN-1) finishes
  assert.equal(o.c._roExistingAiPlan_.runId, 'RUN-OLD'); assert(!o.ev.includes('hint-cleared'));
  assert.equal(o.c._roAiPlanClearExistingHint_('RUN-OLD'), true);
});

test('a late answer from a superseded run is ignored', async () => {
  let release; const gate = new Promise(r => { release = r; });
  const w = world({ continue: async () => { await gate; return { success: true, data: { status: 'DONE', cursor: 30, total: 30, hasMore: false, counts: counts() } }; } });
  const p = w.c._roRunAiPlanJob_(SCOPE);
  await new Promise(r => setImmediate(r));
  w.c._roAiPlanRunId = 'RUN-NEWER';
  release(); await new Promise(r => setImmediate(r)); await new Promise(r => setImmediate(r));
  assert(!w.ev.includes('readback'));
  w.c._roRunAiPlanJob_._context.complete({ action: 'TEST_END' }); await p;
});

test('NO_ACTION reads "不需新增訂單" and stays apart from genuinely not-ready rows', () => {
  const w = world();
  const zero = { created: 0, reused: 0, regenerated: 0, needsConfirmation: 0, blockedConflict: 0, notReady: 3, committedUnverified: 0, failed: 0 };
  assert.match(w.c._roAiPlanDoneMsg_(zero, { NO_ACTION: 3 }), /3 不需新增訂單/);
  assert.match(w.c._roAiPlanDoneMsg_(zero, { NO_ACTION: 3 }), /No new draft was needed/);
  const mixed = w.c._roAiPlanDoneMsg_(zero, { NO_ACTION: 1 });
  assert.match(mixed, /2 not ready/); assert.match(mixed, /1 不需新增訂單/); assert.match(mixed, /with issues|created 0/);
});

test('REPRO (base 77611f73 page): expiry fails with no status read; resume shows 0 / total; a DONE run refuses resume', async () => {
  const t = world({ continue: () => timeout, status: () => running(10) }, baseCode);
  const out = await t.c._roRunAiPlanJob_(SCOPE);
  assert.equal(out.action, 'FAIL'); assert.deepEqual(t.ev, ['start', 'continue:RUN-1']); assert.equal(t.c._roExistingAiPlan_, null);
  const r = world({ status: () => running(12), continue: () => ({ success: true, data: { status: 'DONE', cursor: 30, total: 30, hasMore: false, counts: counts() } }) }, baseCode);
  await r.c._roRunAiPlanJob_(SCOPE, { resumeRunId: 'RUN-1' });
  assert(r.progress.some(x => /\b0 \/ 30/.test(x)), r.progress.join(','));
  const d = world({ status: () => done() }, baseCode);
  const res = await d.c._roRunAiPlanJob_(SCOPE, { resumeRunId: 'RUN-1' });
  assert.equal(res.code, 'AI_PLAN_START_ERROR'); assert(!d.ev.includes('readback'));
});

test('All: an unconfirmed continuation on site 2 stops the queue, keeps site 1, and still offers the exact resume', async () => {
  const S2 = { company: 'CO-B', country: 'CA', marketplace: 'MKT-1' };
  let runs = 0; const owner = {};
  const w = world({
    continue: id => owner[id] === 'S2' ? timeout : { success: true, data: { status: 'DONE', cursor: 30, total: 30, hasMore: false, counts: counts() } },
    status: id => id === null ? { success: true, data: { status: 'NONE' } } : { success: true, data: { runId: id, status: 'RUNNING', cursor: 5, total: 30, scope: S2 } }
  });
  w.db.startRequestOrderDraftJob = async s => { const id = 'RUN-' + (++runs); owner[id] = s.company === 'CO-B' ? 'S2' : 'S1'; w.ev.push('start:' + id); return { success: true, data: { runId: id, status: 'RUNNING', total: 30, cursor: 0 } }; };
  w.db.getOrderPlanningGap = async () => ({ success: true, data: { rows: [{ calculation_status: 'READY', calculation_month: '2026-12' }], gap_readiness: { contract: 'GAP_READINESS_V1', product: 'ORDER_PLANNING', state: 'DONE', ready: true, run_id: 'G', cycle_key: '2026-12', job_status: 'DONE', lineage: { checked: 1, matching: 1, mismatched: 0 } } } });
  const out = await w.c._roRunAiPlanBatch_({ all: true, scopes: [SCOPE, S2] });
  assert.equal(out.code, "AI_PLAN_CONTINUE_UNCONFIRMED", JSON.stringify(out) + w.ev.join(",")); assert.equal(out.action, "STOPPED"); assert.equal(out.completed, 1);
  assert.equal(w.ev.filter(e => e.startsWith('start:')).length, 2);
  assert.equal(w.ev.filter(e => e === 'continue:RUN-2').length, 1);
  assert.equal(w.noticeEl.children.length, 1);
  assert.equal(w.noticeEl.children[0].getAttribute('data-ai-plan-hint-run'), 'RUN-2');
  assert.match(w.noticeEl.innerHTML, /已完成 1 個站點/);
});
