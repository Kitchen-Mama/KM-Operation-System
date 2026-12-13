'use strict';
// AZR-R1 (2026-12-13, Codex review) - a DONE result whose first draft read-back failed and whose RETRIED read-back then
// lands must retire the "unfinished AI Plan" hint of that same run and scope - and nothing else. Also: a late read-back
// never resets a job that started while it waited and never toasts over a newer result. Real page functions, fake
// transport, synthetic scopes and run ids only; no network, no writes.
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const H = require('./po-main-core-helpers.cjs');

const BASE = 'b33f0dc28cfa20412519a105243caae9cd8500af';   // the reviewed candidate before this fix
const names = ['_roInspectAiPlanJob_', '_roShowExistingAiPlan_', '_roAiPlanScopeMatches_', '_roRunAiPlanJob_', '_roAiPlanDriveContinue_',
  '_roAiPlanFinishDone_', '_roAiPlanFinishCancelled_', '_roAiPlanStartDisposition_', '_roAiPlanContinueDisposition_', '_roAiPlanFailMsg_',
  '_roAiPlanDelay_', '_roAiPlanDoneMsg_', '_roAiPlanClearExistingHint_', '_roAiPlanSettleTerminal_', '_roSetAiPlanResult_',
  '_roAiPlanRecordReadback_', '_roAiPlanRetryReadback_', '_roAiPlanOverall_', '_roAiPlanSettleHintAfterReadback_', '_roAiPlanOwnsUi_',
  '_roAiPlanNum_', '_roAiPlanScopeKey_', '_roAiPlanResultVisibleFor_', '_roAiPlanShouldShowResult_'];
const extract = page => H.parser().parse(page, { ecmaVersion: 'latest', sourceType: 'script' }).body
  .filter(n => n.type === 'FunctionDeclaration' && names.includes(n.id.name)).map(n => page.slice(n.start, n.end)).join('\n');
const code = extract(H.read('assets/js/pages/request-order.js'));
const baseCode = extract(execFileSync('git', ['show', BASE + ':assets/js/pages/request-order.js'], { cwd: H.root, encoding: 'utf8', maxBuffer: 64 << 20 }).replace(/\r\n?/g, '\n'));

const SCOPE = { company: 'CO-A', country: 'CA', marketplace: 'MKT-1' };
const OTHER = { company: 'CO-B', country: 'CA', marketplace: 'MKT-1' };
const counts = () => ({ created: 0, reused: 0, regenerated: 30, needsConfirmation: 0, blockedConflict: 0, notReady: 0, committedUnverified: 0, failed: 0 });
const running = (runId, scope = SCOPE) => ({ runId, status: 'RUNNING', cursor: 12, total: 30, scope });
const done = (runId, scope = SCOPE) => ({ success: true, data: { runId, status: 'DONE', cursor: 30, total: 30, hasMore: false, counts: counts(), scope } });
const tick = () => new Promise(r => setImmediate(r));

function world(o = {}, src = code) {
  const ev = [], toasts = [], renders = [];
  const noticeEl = { hidden: true, innerHTML: '', children: [], appendChild(b) { this.children.push(b); }, getElementsByTagName() { return this.children; } };
  const readbacks = (o.readbacks || []).slice();
  const db = {
    startRequestOrderDraftJob: o.start || (async () => { ev.push('start'); return { success: true, data: { runId: 'RUN-A', status: 'RUNNING', total: 30, cursor: 0 } }; }),
    continueRequestOrderDraftJob: async id => { ev.push('continue:' + id); return { success: true, data: { status: 'DONE', cursor: 30, total: 30, hasMore: false, counts: counts() } }; },
    getRequestOrderDraftJobStatus: async id => { ev.push('status:' + id); return o.status ? o.status(id) : done('RUN-A'); },
    cancelRequestOrderDraftJob: async id => { ev.push('cancel:' + id); return { success: true }; }
  };
  const c = vm.createContext({
    console, Promise, Number, Array, String, Object,
    window: { KM: { DB: db }, confirm: () => true },
    document: { getElementById: id => id === 'ro-ai-support-notice' ? noticeEl : null,
      createElement: () => ({ attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k]; }, addEventListener(t, f) { this.click = f; } }) },
    _roExistingAiPlan_: null, _roAiPlanBatch_: null, _roAiPlanBusy: false, _roAiPlanCancelRequested: false, _roAiPlanRunId: null, _roAiPlanTotal: 0,
    _roAiPlanManualToken: 0, _roAiPlanResult: null, current: SCOPE,
    _roClearAiPlanResult_() { c._roAiPlanResult = null; }, _roAiPlanSetProgress_() {},
    _roAiPlanResetUi_() { ev.push('reset-ui'); c._roAiPlanBusy = false; c._roAiPlanCancelRequested = false; c._roAiPlanRunId = null; },
    _roNotify_: m => toasts.push(m),
    _roAiSupportNotice_: (tone, title, msg) => { noticeEl.children = []; noticeEl.hidden = false; noticeEl.innerHTML = String(msg); return true; },
    _roClearAiSupportNotice_: () => { ev.push('hint-cleared'); noticeEl.hidden = true; noticeEl.innerHTML = ''; noticeEl.children = []; },
    _roAiPlanCancelBtn_: () => null, _roCanonicalScope_: () => c.current,
    _roRenderAiPlanResult_() { renders.push(c._roAiPlanResult ? c._roAiPlanOverall_(c._roAiPlanResult) : null); },
    _roLoadCanonicalDraftsForScope_: () => { ev.push('readback'); const next = readbacks.length ? readbacks.shift() : {}; return typeof next === 'function' ? next() : Promise.resolve(next); },
    _RO_AI_PLAN_BUSY_RETRY_MS: 0, _RO_AI_PLAN_CONTINUE_DELAY_MS: 0, setTimeout: fn => Promise.resolve().then(fn)
  });
  vm.runInContext(src, c);
  return { c, ev, toasts, renders, noticeEl };
}
function gate() { let release; const p = new Promise(r => { release = r; }); return { p, release }; }

// A manual DONE whose first read-back failed, with the run's unfinished hint still on screen.
async function unconfirmed(o, src) {
  const w = world(o, src);
  w.c._roShowExistingAiPlan_(running('RUN-A'));
  const out = await w.c._roRunAiPlanJob_(SCOPE, { resumeRunId: 'RUN-A' });
  assert.equal(out.action, 'DONE');
  assert.equal(w.c._roAiPlanOverall_(w.c._roAiPlanResult), 'DRAFTS_UNCONFIRMED');
  assert(w.c._roExistingAiPlan_, 'hint kept while the drafts are unconfirmed');
  return w;
}

test('REPRO (b33f0dc2): the retried read-back confirms the drafts but the unfinished hint stays', async () => {
  const w = await unconfirmed({ readbacks: [{ ok: false }, {}] }, baseCode);
  await w.c._roAiPlanRetryReadback_();
  assert.equal(w.c._roAiPlanOverall_(w.c._roAiPlanResult), 'CONFIRMED');
  assert.equal(w.c._roExistingAiPlan_.runId, 'RUN-A');                     // the reported defect
  assert.equal(w.c._roAiPlanResult.runId, undefined);                     // the result carried no run identity
});

test('first read-back fails, retry succeeds: CONFIRMED and exactly this run\'s hint is retired', async () => {
  const w = await unconfirmed({ readbacks: [{ ok: false }, {}] });
  assert.equal(w.c._roAiPlanResult.runId, 'RUN-A');
  const before = w.ev.filter(e => /^(start|continue|cancel)/.test(e)).length;
  await w.c._roAiPlanRetryReadback_();
  assert.equal(w.c._roAiPlanOverall_(w.c._roAiPlanResult), 'CONFIRMED');
  assert.equal(w.c._roExistingAiPlan_, null);
  assert.equal(w.ev.filter(e => e === 'hint-cleared').length, 1);
  assert.equal(w.ev.filter(e => /^(start|continue|cancel)/.test(e)).length, before, 'the retry is a read only');
});

test('fail, then fail again (or thrown, or superseded null): hint kept, drafts stay unconfirmed', async () => {
  for (const second of [{ ok: false }, () => Promise.reject(new Error('read failed')), null]) {
    const w = await unconfirmed({ readbacks: [{ ok: false }, second] });
    await w.c._roAiPlanRetryReadback_();
    assert.equal(w.c._roAiPlanOverall_(w.c._roAiPlanResult), 'DRAFTS_UNCONFIRMED');
    assert.equal(w.c._roExistingAiPlan_.runId, 'RUN-A');
    assert(!w.ev.includes('hint-cleared'));
  }
});

test('retry pending while a newer result replaces this one: the late OK touches neither the new result nor the hint', async () => {
  const g = gate();
  const w = await unconfirmed({ readbacks: [{ ok: false }, () => g.p.then(() => ({}))] });
  const p = w.c._roAiPlanRetryReadback_();
  await tick();
  w.c._roSetAiPlanResult_('FAILED', { runId: 'RUN-B', counts: counts() }, SCOPE);   // a newer outcome owns the surface
  const newer = w.c._roAiPlanResult;
  g.release(); await p;
  assert.equal(w.c._roAiPlanResult, newer); assert.equal(newer.kind, 'FAILED'); assert.equal(newer.readback, null);
  assert.equal(w.c._roExistingAiPlan_.runId, 'RUN-A'); assert(!w.ev.includes('hint-cleared'));
});

test('retry pending while the operator switches scope: the read-back is recorded, the hint is left alone', async () => {
  const g = gate();
  const w = await unconfirmed({ readbacks: [{ ok: false }, () => g.p.then(() => ({}))] });
  const p = w.c._roAiPlanRetryReadback_();
  await tick(); w.c.current = OTHER;
  g.release(); await p;
  assert.equal(w.c._roAiPlanResult.readback, 'OK');
  assert.equal(w.c._roExistingAiPlan_.runId, 'RUN-A'); assert(!w.ev.includes('hint-cleared'));
});

test('same scope, different run: a confirmed RUN-A never clears the hint of RUN-B; a same-run hint for another scope is kept too', async () => {
  const w = await unconfirmed({ readbacks: [{ ok: false }, {}] });
  w.c._roShowExistingAiPlan_(running('RUN-B'));                         // the hint now on screen is a newer run's
  await w.c._roAiPlanRetryReadback_();
  assert.equal(w.c._roAiPlanOverall_(w.c._roAiPlanResult), 'CONFIRMED');
  assert.equal(w.c._roExistingAiPlan_.runId, 'RUN-B'); assert(!w.ev.includes('hint-cleared'));
  const x = world();
  x.c._roShowExistingAiPlan_(running('RUN-A', OTHER));
  assert.equal(x.c._roAiPlanClearExistingHint_('RUN-A', SCOPE), false);
  assert.equal(x.c._roExistingAiPlan_.scope, OTHER);
  assert.equal(x.c._roAiPlanClearExistingHint_('RUN-A', OTHER), true);
});

test('every path into DONE records the verified run identity on the result', async () => {
  const normal = world();
  await normal.c._roRunAiPlanJob_(SCOPE);
  assert.equal(normal.c._roAiPlanResult.runId, 'RUN-A');
  const resumed = world({ status: () => done('RUN-R') });
  await resumed.c._roRunAiPlanJob_(SCOPE, { resumeRunId: 'RUN-R' });
  assert.equal(resumed.c._roAiPlanResult.runId, 'RUN-R');
  const reconciled = world({ status: () => done('RUN-A') });
  reconciled.c.window.KM.DB.continueRequestOrderDraftJob = async () => ({ success: false, error: { code: 'REQUEST_TIMEOUT_WRITE_INDETERMINATE' } });
  await reconciled.c._roRunAiPlanJob_(SCOPE);
  assert.equal(reconciled.c._roAiPlanResult.runId, 'RUN-A');
  const inspected = world({ status: () => done('RUN-I') });
  inspected.c._roShowExistingAiPlan_(running('RUN-I'));
  await inspected.c._roInspectAiPlanJob_();
  assert.equal(inspected.c._roAiPlanResult.runId, 'RUN-I');
  assert.equal(inspected.c._roExistingAiPlan_, null);
});

test('a late inspection read-back never resets a job that started while it waited, and never toasts over it', async () => {
  for (const [src, expectBusy] of [[code, true], [baseCode, false]]) {
    const g = gate(), s = gate();
    const w = world({ status: () => done('RUN-I'), readbacks: [() => g.p.then(() => ({}))],
      start: async () => { await s.p; return { success: true, data: { runId: 'RUN-N', status: 'RUNNING', total: 30, cursor: 0 } }; } }, src);
    const inspecting = w.c._roInspectAiPlanJob_();
    await tick();
    w.c._roRunAiPlanJob_(SCOPE);                                         // a new job starts while the read-back waits
    assert.equal(w.c._roAiPlanBusy, true);
    const toastsBefore = w.toasts.length;
    g.release(); await inspecting; await tick();
    assert.equal(w.c._roAiPlanBusy, expectBusy, src === code ? 'fix keeps the new job' : 'base reset the new job (repro)');
    if (src === code) assert.equal(w.toasts.length, toastsBefore, 'no stale toast over the newer job');
    w.c._roRunAiPlanJob_._context && w.c._roRunAiPlanJob_._context.complete({ action: 'TEST_END' });
  }
});

test('a manual DONE read-back that lands after a newer manual token does not toast or repaint as current', async () => {
  const g = gate();
  const w = world({ readbacks: [() => g.p.then(() => ({}))] });
  const p = w.c._roRunAiPlanJob_(SCOPE);
  for (let i = 0; i < 5 && !w.ev.includes('readback'); i++) await tick();
  assert(w.ev.includes('readback'));
  w.c._roAiPlanManualToken++;                                            // a newer manual action owns the result surface
  const toastsBefore = w.toasts.length;
  g.release(); await p;
  assert.equal(w.toasts.length, toastsBefore);
});
