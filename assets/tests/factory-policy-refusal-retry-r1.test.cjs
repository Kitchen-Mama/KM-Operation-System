'use strict';
// FACTORY-POLICY-RETRY-1 (native, Sandbox v46 auth4c, 2026-12-05). Factory Inventory's read was correctly refused by the Sandbox
// guard (SANDBOX_WRITE_NOT_ALLOWED - factoryInventory.workspace.get), but the page said "Reason: READ_FAILED · Retryable: yes",
// "Press Retry" and drew a Retry button. A policy refusal is permanent for the page session: retrying sends nothing new.
//
// Executed for REAL, in a vm in index.html order (window IS the global): core/namespace.js, core/lifecycle.js, api/km-transport.js,
// api/km-data-access.js, api/operation-system-db-api.js, api/km-loading-state.js, api/km-api-foundation.js; then
// KM.DB.loadFactoryInventoryWorkspace() and the page's own classifier and renderer (_fsReadFailure_, _fsEscHtml_, _fsStateHtml_,
// sliced verbatim from assets/js/pages/factory-stock.js).
// Modelled: the fetch the adapter calls. A guard refusal is the Sandbox guard's own error shape (sandbox-guard namedError:
// Error(code + ' - ' + detail) with e.sandboxCode = code; the real guard runs in sbx-frontend-r17-auth-composition test 20).
// The endpoint is synthetic; production-config.js is never read.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '../..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
const ENDPOINT = 'https://script.google.com/macros/s/' + 'P'.repeat(40) + '/exec';
const ADAPTER = ['assets/js/core/namespace.js', 'assets/js/core/lifecycle.js', 'assets/js/api/km-transport.js', 'assets/js/api/km-data-access.js',
  'assets/js/api/operation-system-db-api.js', 'assets/js/api/km-loading-state.js', 'assets/js/api/km-api-foundation.js'];
const FS = read('assets/js/pages/factory-stock.js');
function extractFn(src, name) {
  const at = src.indexOf('function ' + name + '(');
  assert(at >= 0, 'function not found: ' + name);
  let depth = 0;
  for (let j = src.indexOf('{', at); j < src.length; j++) { if (src[j] === '{') depth++; else if (src[j] === '}' && --depth === 0) return src.slice(at, j + 1); }
  throw Error('unbalanced: ' + name);
}
// The Sandbox guard's refusal, byte-for-byte its namedError.
function guardError(code, detail) { const e = new Error(code + (detail ? ' - ' + detail : '')); e.sandboxCode = code; return e; }

function boot(rejectWith) {
  const calls = [];
  const fetch = async (url) => { calls.push(String(url)); const r = rejectWith(); if (r && r.__body) return new Response(JSON.stringify(r.__body), { status: 200, headers: { 'content-type': 'application/json' } }); throw r; };
  const store = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), clear: () => m.clear() }; };
  const noop = () => {};
  const document = { readyState: 'complete', addEventListener: noop, removeEventListener: noop, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
    createElement: () => ({ style: {}, setAttribute: noop, appendChild: noop, addEventListener: noop }), body: { appendChild: noop, classList: { add: noop, remove: noop } } };
  const win = { URL, URLSearchParams, location: { href: 'https://example.invalid/', origin: 'https://example.invalid', pathname: '/', search: '', hash: '' }, navigator: { userAgent: 'node-test' },
    document, sessionStorage: store(), localStorage: store(), fetch, crypto: globalThis.crypto, AbortController, setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask,
    structuredClone, performance, TextEncoder, TextDecoder, console: { log: noop, info: noop, warn: noop, error: noop, debug: noop }, addEventListener: noop, removeEventListener: noop,
    dispatchEvent: () => true, CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } }, requestAnimationFrame: fn => setTimeout(fn, 0),
    getComputedStyle: () => ({}), matchMedia: () => ({ matches: false, addListener: noop, addEventListener: noop }) };
  win.window = win; win.self = win; win.globalThis = win;
  win.KM_PRODUCTION_CONFIG_ = { environment: 'KM_PRODUCTION', endpoint: ENDPOINT };
  const ctx = vm.createContext(win);
  for (const f of ADAPTER) vm.runInContext(read(f), ctx, { filename: f });
  vm.runInContext(['var _fsLoad = { status: "IDLE", error: null, requests: 0 };', extractFn(FS, '_fsReadFailure_'), extractFn(FS, '_fsEscHtml_'),
    extractFn(FS, '_fsStateHtml_')].join('\n'), ctx, { filename: 'factory-stock.js (state)' });
  return { win, ctx, calls };
}
// The page's own path: the workspace read fails, the page classifies the thrown error and renders the state.
async function pageState(rejectWith) {
  const b = boot(rejectWith);
  let thrown = null;
  try { await b.win.KM.DB.loadFactoryInventoryWorkspace(); } catch (e) { thrown = e; }
  assert(thrown, 'the read must fail');
  b.ctx.__err = thrown;
  const failure = JSON.parse(JSON.stringify(vm.runInContext('_fsLoad = { status: "ERROR", error: _fsReadFailure_(__err), requests: 1 }; _fsLoad.error', b.ctx)));
  const html = vm.runInContext('_fsStateHtml_()', b.ctx);
  return { failure, html, calls: b.calls.length, message: String(thrown.message) };
}

test('1. cross-layer: a Sandbox guard refusal reaches the classifier TYPED, non-retryable, and is not auto-retried', async () => {
  const r = await pageState(() => guardError('SANDBOX_WRITE_NOT_ALLOWED', 'factoryInventory.workspace.get'));
  assert.equal(r.failure.code, 'SANDBOX_WRITE_NOT_ALLOWED', JSON.stringify(r.failure));
  assert.equal(r.failure.retryable, false);
  assert.equal(r.calls, 1, 'the refused read is sent to the guard once: no automatic retry');
});

test('2. real renderer: the policy refusal shows no Retry button and no "Press Retry"; it says why', async () => {
  const r = await pageState(() => guardError('SANDBOX_WRITE_NOT_ALLOWED', 'factoryInventory.workspace.get'));
  assert.doesNotMatch(r.html, /<button/i);
  assert.doesNotMatch(r.html, /Press Retry/);
  assert.match(r.html, /Reason: SANDBOX_WRITE_NOT_ALLOWED/);
  assert.match(r.html, /Retryable: no/);
});

test('3. control: a transient network failure stays retryable and renders the manual Retry (one automatic retry, as before)', async () => {
  const r = await pageState(() => new TypeError('Failed to fetch'));
  assert.equal(r.failure.retryable, true, JSON.stringify(r.failure));
  assert.match(r.html, /<button[^>]*_fsRetryRead_[^>]*>Retry<\/button>/);
  assert.match(r.html, /Press Retry/);
  assert.equal(r.calls, 2, 'a genuine network failure keeps its one bounded automatic retry');
});

test('4. negative: a LOOKALIKE message without the guard\'s typed code is not a policy refusal (no message classification)', async () => {
  const r = await pageState(() => new Error('SANDBOX_WRITE_NOT_ALLOWED - factoryInventory.workspace.get'));
  assert.equal(r.failure.retryable, true, JSON.stringify(r.failure));
  assert.match(r.html, />Retry<\/button>/);
});

test('5. negative: a malformed typed code is not trusted as a policy code', async () => {
  const r = await pageState(() => { const e = new Error('x'); e.sandboxCode = 'not a code <b>'; return e; });
  assert.equal(r.failure.retryable, true, JSON.stringify(r.failure));
  assert.doesNotMatch(r.html, /not a code/);
});

// Review nits (2026-12-05). The guard also refuses with codes outside SANDBOX_* (a malformed request it will never send), and its
// health-gate VERDICTS (backend / pin / gate) have a different remedy than a per-action policy refusal.
test('6. a guard refusal outside SANDBOX_* (URL_UNPARSEABLE, BODY_UNPARSEABLE, KM_BODY_*, QUERY_BODY_ACTION_MISMATCH, NO_ACTION) is typed and non-retryable', async () => {
  for (const code of ['URL_UNPARSEABLE', 'BODY_UNPARSEABLE', 'KM_BODY_ACTION_MISMATCH', 'KM_BODY_UNPARSEABLE', 'QUERY_BODY_ACTION_MISMATCH', 'NO_ACTION']) {
    const r = await pageState(() => guardError(code, 'factoryInventory.workspace.get'));
    assert.equal(r.failure.code, code, JSON.stringify(r.failure));
    assert.equal(r.failure.retryable, false, code);
    assert.doesNotMatch(r.html, /<button/i, code); assert.doesNotMatch(r.html, /Press Retry/, code);
    assert.equal(r.calls, 1, code + ': no automatic retry');
  }
});

test('7. a guard health-gate VERDICT is non-retryable with its own remedy (reload / pin / deployment), not the policy wording', async () => {
  for (const code of ['SANDBOX_BACKEND_UNREACHABLE', 'SANDBOX_PIN_RELEASE_MISMATCH', 'SANDBOX_GATE_ALLOWLIST_MISMATCH', 'SANDBOX_IMPORT_SCOPE_MISMATCH']) {
    const r = await pageState(() => guardError(code));
    assert.equal(r.failure.retryable, false, code);
    assert.equal(r.failure.uiState, 'NON_RETRYABLE_SANDBOX_VERDICT', code);
    assert.match(r.failure.nextAction, /reload/i, code);
    assert.doesNotMatch(r.failure.nextAction, /policy does not allow/, code);
    assert.doesNotMatch(r.html, /<button/i, code);
  }
  const p = await pageState(() => guardError('SANDBOX_WRITE_NOT_ALLOWED', 'factoryInventory.workspace.get'));
  assert.equal(p.failure.uiState, 'NON_RETRYABLE_POLICY_REFUSAL');
});

test('8. negative: the same non-SANDBOX code WITHOUT the transport\'s typed policy flag stays retryable (typed flag only)', () => {
  const b = boot(() => new TypeError('unused'));
  b.ctx.__e = Object.assign(new Error('URL_UNPARSEABLE - x'), { apiCode: 'URL_UNPARSEABLE' });
  const f = JSON.parse(JSON.stringify(vm.runInContext('_fsReadFailure_(__e)', b.ctx)));
  assert.equal(f.retryable, true, JSON.stringify(f));
});

// Review blocker (2026-12-05). env.errors[] can be a SERVER answer passed through verbatim (normalizeWorkspaceEnvelope), and every
// field on it, including details.policy_refusal, meta.__km_synthesized and meta.source, is something the server can send. The
// client-refusal decision must therefore come from OBJECT IDENTITY that only the client can create, never from a field.
const serverBody = (meta, details) => ({ __body: { success: false, data: null, meta: Object.assign({ action: 'factoryInventory.workspace.get' }, meta),
  errors: [{ code: 'SERVICE_BUSY', message: 'try later', details }] } });
test('9. negative: an HTTP-200 SERVER envelope carrying details.policy_refusal:true stays retryable (a field is not identity)', async () => {
  const control = await pageState(() => serverBody({}, {}));
  const r = await pageState(() => serverBody({}, { policy_refusal: true }));
  assert.equal(control.failure.retryable, true, JSON.stringify(control.failure));
  assert.equal(r.failure.retryable, true, JSON.stringify(r.failure));
  assert.equal(r.failure.uiState, control.failure.uiState);
  assert.equal(r.failure.uiState, 'TRANSIENT_ERROR');
  assert.match(r.html, /<button[^>]*_fsRetryRead_[^>]*>Retry<\/button>/);
});

test('10. negative: a FORGED meta.__km_synthesized / source:"transport" plus the flag still stays retryable', async () => {
  const r = await pageState(() => serverBody({ source: 'transport', __km_synthesized: true }, { policy_refusal: true, zero_write: true }));
  assert.equal(r.failure.retryable, true, JSON.stringify(r.failure));
  assert.equal(r.failure.uiState, 'TRANSIENT_ERROR');
  assert.match(r.html, />Retry<\/button>/);
});

test('11. identity: KM.api.isClientRefusal is true only for the error object the transport synthesized, never for a copy or a server error', async () => {
  const g = boot(() => guardError('URL_UNPARSEABLE', 'x'));
  assert.equal(typeof g.win.KM.api.isClientRefusal, 'function', 'KM.api.isClientRefusal is exposed');
  const env = await g.win.KM.api.getWorkspace('factoryInventory', {});
  assert.equal(env.success, false);
  assert.equal(g.win.KM.api.isClientRefusal(env.errors[0]), true, 'the pass-through keeps the synthesized object reference');
  assert.equal(g.win.KM.api.isClientRefusal(JSON.parse(JSON.stringify(env.errors[0]))), false, 'a structural copy is not the object');
  assert.equal(g.win.KM.api.isClientRefusal(Object.assign({}, env.errors[0])), false);
  assert.equal(g.win.KM.api.isClientRefusal(null), false);
  assert.equal(g.win.KM.api.isClientRefusal('x'), false);
  const s = boot(() => serverBody({ source: 'transport', __km_synthesized: true }, { policy_refusal: true }));
  const senv = await s.win.KM.api.getWorkspace('factoryInventory', {});
  assert.equal(s.win.KM.api.isClientRefusal(senv.errors[0]), false, 'a server error with the same fields is not a client refusal');
  // A transport failure that is NOT a policy refusal (network) is synthesized too, but is not a refusal.
  const n = boot(() => new TypeError('Failed to fetch'));
  const nenv = await n.win.KM.api.getWorkspace('factoryInventory', {});
  assert.equal(n.win.KM.api.isClientRefusal(nenv.errors[0]), false, 'a network failure is not a policy refusal');
});
