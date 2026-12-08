'use strict';
/*
 * REV20 E1: a READ-ONLY eligibility preview for the notifier (kmChatApprovalPreview), through the
 * generated 86_chat_approval_notifier.gs.
 *
 * What this pins (local only; nothing is sent, deployed or triggered):
 *   - The preview answers, for the designated TEST Shipping Plan and the designated TEST Request
 *     Order only: still eligible (counted as Pending by the notifier)?, the exclusion reason, the
 *     status word, the observed time and the mode. It reuses the notifier's own functions: the
 *     wrapper's pendingRows / roPendingRows, the core's roundIdentity, the TEST plan / RO scope and
 *     the scoped sheet reader. A mutant of the shared status check changes the preview too.
 *   - ZERO WRITES, proved by spies: no property write or delete, no read of the state, the slot
 *     ledger, a webhook or a mention, no lock, no HTTP, no sheet write method, no trigger.
 *   - The native sequence it serves: new Pending -> preview eligible; real send 1 = new notice;
 *     still Pending -> real send 2 = daily; Approve / Reject / Cancel -> preview NOT eligible.
 *     Still at most two real messages; the previews add none.
 *   - TEST only on the approved Sandbox database; other orders never appear in the answer or log.
 * All ids are synthetic.
 *
 * Run:  node --test assets/tests/chat-approval-preview.test.cjs
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const ROOT = path.join(__dirname, '..', '..');
const AS = path.join(ROOT, 'assets', 'specs', 'active', 'apps-script');
const GS_PATH = path.join(AS, '86_chat_approval_notifier.gs');
const CR = String.fromCharCode(13), LF = String.fromCharCode(10);
function gsText() { return fs.readFileSync(GS_PATH, 'utf8').split(CR).join(''); }

const PROD_FP = (function () {
  const prof = fs.readFileSync(path.join(AS, '01_router.gs'), 'utf8').split('var RTR_PRODUCTION_PROFILE_ = {')[1];
  const m = prof && /"db_fp":\s*"([0-9a-f]{16})"/.exec(prof);
  if (!m) throw new Error('01_router.gs: RTR_PRODUCTION_PROFILE_.db_fp not found');
  return m[1];
})();
const PROD_DB_ID = 'SYNTHETIC-PRODUCTION-DB', OTHER_DB_ID = 'SYNTHETIC-SANDBOX-DB';
function fp16(text) { return crypto.createHash('sha256').update(String(text), 'utf8').digest('hex').slice(0, 16); }
const SPACE = 'SYNTHETIC-PREVIEW-SPACE';
const HOOK = 'https://chat.googleapis.com/v1/spaces/' + SPACE + '/messages?key=synthetickeypv&token=SYNTHETICTOKENPV';
const MENTION = '100000000000000000055';
const MIN = 60000, HOUR = 60 * MIN;
const SP_HEADER = ['shipping_plan_id', 'parent_shipping_plan_id', 'shipping_plan_no', 'status', 'plan_version', 'submitted_at', 'completed_at'];
const RO_HEADER = ['request_order_id', 'request_order_no', 'request_order_version', 'parent_request_order_id', 'company', 'request_status',
  'submitted_at', 'approved_at', 'rejected_at', 'cancelled_at', 'completed_at'];
const SP = 'SP-TESTCHAT-PV-1', SP_DECOY = 'SP-DECOY-0009';
const RO = 'RO-TESTCHAT-PV-1', RO_NO = 'REQ-TESTCHAT-PV-1', RO_DECOY = 'RO-DECOY-0009', RO_DECOY_NO = 'REQ-DECOY-0009';
const FORBIDDEN_READS = ['KM_CHATN_TEST_STATE', 'KM_CHATN_LIVE_STATE', 'KM_CHATN_TEST_SLOTS', 'KM_CHAT_APPROVAL_TEST_WEBHOOK_URL',
  'KM_CHAT_APPROVAL_LIVE_WEBHOOK_URL', 'KM_CHAT_APPROVAL_TEST_MENTION_USER_ID', 'KM_CHAT_APPROVAL_LIVE_MENTION_USER_ID'];

function tpe(day, h, m) { return Date.UTC(2026, 11, day, h - 8, m || 0, 0); }
const X_NEW = tpe(7, 14, 0), X1_DAILY = tpe(8, 10, 5), EXP = tpe(8, 11, 0);
function spRow(id, status) { return [id, id, 'W' + id, status || 'pending_approval', 1, '2026-12-07 11:00:00', '']; }
function roRow(id, no, status) { return [id, no, 1, '', 'ResTW', status || 'pending_approval', '2026-12-07 11:30:00', '', '', '', '']; }
function props(extra) {
  return Object.assign({
    KM_CHAT_APPROVAL_ENABLED: 'ENABLED', KM_CHAT_APPROVAL_MODE: 'TEST', KM_CHAT_APPROVAL_TEST_WEBHOOK_URL: HOOK,
    KM_CHAT_APPROVAL_TEST_MENTION_USER_ID: MENTION, KM_CHAT_APPROVAL_TEST_DB_FP: fp16(OTHER_DB_ID), KM_CHAT_APPROVAL_TEST_SPACE_FP: fp16(SPACE),
    KM_CHAT_APPROVAL_TEST_PLAN_FP: fp16(SP), KM_CHAT_APPROVAL_RO_ENABLED: 'ENABLED', KM_CHAT_APPROVAL_TEST_RO_FP: fp16(RO),
    KM_CHAT_APPROVAL_TEST_SEND_LIMIT: 'ONE_EACH_KIND', KM_CHAT_APPROVAL_TEST_TWO_KIND_EXPIRES_AT: String(EXP)
  }, extra || {});
}

// A service the notifier never needs: every CALL on it, at any depth, is recorded as a touch.
function recorder(W, name) {
  return new Proxy(function () {}, {
    get: function (t, k) { if (typeof k === 'symbol' || k === 'then') return undefined; return recorder(W, name + '.' + k); },
    apply: function () { W.touched.push(name); return recorder(W, name + '()'); }
  });
}

// Spies on every write path a stand-in service offers: property set/delete, sheet and range writes,
// and touch recorders for the user/document properties and locks, the caches, the trigger API, Drive,
// Mail and Gmail (REV20 review: a swallowed write elsewhere must not survive).
function gsWorld(cfg) {
  const W = { now: X_NEW, fetch: [], bodies: [], sets: [], deletes: [], reads: [], sheetWrites: [], lockCalls: 0, held: null, logs: [], touched: [] };
  const store = new Map();
  Object.keys(cfg.props || {}).forEach(function (k) { if (cfg.props[k] !== undefined) store.set(k, cfg.props[k]); });
  W.store = store;
  const pr = {
    getProperty: function (k) { W.reads.push(k); return store.has(k) ? store.get(k) : null; },
    setProperty: function (k, v) { W.sets.push(k); store.set(k, String(v)); return pr; },
    deleteProperty: function (k) { W.deletes.push(k); store.delete(k); return pr; },
    setProperties: function () { W.sets.push('*setProperties'); return pr; },
    deleteAllProperties: function () { W.deletes.push('*all'); return pr; }
  };
  function lock() {
    const me = {
      tryLock: function () { W.lockCalls++; if (W.held) return false; W.held = me; return true; },
      releaseLock: function () { if (W.held === me) W.held = null; },
      hasLock: function () { return W.held === me; }
    };
    return me;
  }
  // REV20 nit E: the spreadsheet, sheet and range stand-ins allow only getActiveSpreadsheet, getId,
  // getSheetByName, getDataRange and getValues. Any other member (getRange, setFormula, insertSheet,
  // appendRow, ...) is handed out as a recorder, so a call on it is a recorded touch.
  function only(name, obj, allowed) {
    return new Proxy(obj, { get: function (t, k) {
      if (typeof k === 'symbol' || k === 'then') return undefined;
      return allowed.indexOf(k) !== -1 ? t[k] : recorder(W, name + '.' + k);
    } });
  }
  function sheet(header, rows) {
    const range = only('Range', { getValues: function () { return [header.slice()].concat(rows.map(function (r) { return r.slice(); })); } }, ['getValues']);
    return only('Sheet', { getDataRange: function () { return range; } }, ['getDataRange']);
  }
  const RealDate = Date;
  class FakeDate extends RealDate { constructor(...a) { if (a.length === 0) super(W.now); else super(...a); } static now() { return W.now; } }
  W.sp = cfg.sp || [spRow(SP)];
  W.ro = cfg.ro === undefined ? [roRow(RO, RO_NO)] : cfg.ro;
  const sb = {
    PropertiesService: { getScriptProperties: function () { return pr; }, getUserProperties: recorder(W, 'PropertiesService.getUserProperties'),
      getDocumentProperties: recorder(W, 'PropertiesService.getDocumentProperties') },
    LockService: { getScriptLock: lock, getDocumentLock: recorder(W, 'LockService.getDocumentLock'), getUserLock: recorder(W, 'LockService.getUserLock') },
    CacheService: recorder(W, 'CacheService'),
    DriveApp: recorder(W, 'DriveApp'), MailApp: recorder(W, 'MailApp'), GmailApp: recorder(W, 'GmailApp'),
    DocumentApp: recorder(W, 'DocumentApp'), SlidesApp: recorder(W, 'SlidesApp'), FormApp: recorder(W, 'FormApp'), CalendarApp: recorder(W, 'CalendarApp'),
    SpreadsheetApp: only('SpreadsheetApp', {
      getActiveSpreadsheet: function () {
        return only('Spreadsheet', {
          getId: function () { return cfg.prod ? PROD_DB_ID : (cfg.dbId || OTHER_DB_ID); },
          getSheetByName: function (n) {
            if (n === 'shipping_plans') return sheet(SP_HEADER, W.sp);
            if (n === 'request_orders' && W.ro !== null) return sheet(RO_HEADER, W.ro);
            return null;
          }
        }, ['getId', 'getSheetByName']);
      }
    }, ['getActiveSpreadsheet']),
    ScriptApp: recorder(W, 'ScriptApp'),
    UrlFetchApp: {
      fetch: function (url, o) {
        W.fetch.push(url); W.bodies.push(JSON.parse(o.payload).text);
        return { getResponseCode: function () { return 200; }, getContentText: function () { return JSON.stringify({ name: 'spaces/' + SPACE + '/messages/M' + W.fetch.length }); }, getHeaders: function () { return {}; } };
      }
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' }, Charset: { UTF_8: 'UTF_8' },
      computeDigest: function (a, text) {
        const buf = text === PROD_DB_ID ? Buffer.concat([Buffer.from(PROD_FP, 'hex'), Buffer.alloc(24)]) : crypto.createHash('sha256').update(String(text), 'utf8').digest();
        return Array.prototype.map.call(buf, function (b) { return b > 127 ? b - 256 : b; });
      },
      getUuid: function () { return '0123456789abcdef0123456789abcdef'.replace(/(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-'); }
    },
    console: { log: function (l) { W.logs.push(String(l)); } },
    Date: FakeDate
  };
  const ctx = vm.createContext(sb);
  vm.runInContext(cfg.text || gsText(), ctx, { filename: '86_chat_approval_notifier.gs' });
  W.run = function (at) { if (at !== undefined) W.now = at; return JSON.parse(JSON.stringify(vm.runInContext('kmChatApprovalReminderRun()', ctx))); };
  W.preview = function (at) {
    if (at !== undefined) W.now = at;
    const before = { sets: W.sets.length, deletes: W.deletes.length, reads: W.reads.length, lock: W.lockCalls, fetch: W.fetch.length, sheet: W.sheetWrites.length, logs: W.logs.length, touched: W.touched.length };
    const p = JSON.parse(JSON.stringify(vm.runInContext('kmChatApprovalPreview()', ctx)));
    // ZERO WRITES and no forbidden read, for every preview call
    assert.equal(W.sets.length, before.sets, 'preview: no property write');
    assert.equal(W.deletes.length, before.deletes, 'preview: no property delete');
    assert.equal(W.lockCalls, before.lock, 'preview: no lock');
    assert.equal(W.fetch.length, before.fetch, 'preview: no HTTP');
    assert.equal(W.sheetWrites.length, before.sheet, 'preview: no sheet write');
    assert.deepEqual(W.touched.slice(before.touched), [], 'preview: no other service touched (properties, locks, caches, triggers, Drive, Mail, Gmail)');
    W.reads.slice(before.reads).forEach(function (k) { assert.equal(FORBIDDEN_READS.indexOf(k), -1, 'preview must not read ' + k); });
    assert.equal(W.logs.length, before.logs + 1, 'preview writes exactly one log line');
    p.line = W.logs[W.logs.length - 1];
    return p;
  };
  return W;
}
function clean(p) {
  const all = JSON.stringify(p);
  [SP, 'W' + SP, RO, RO_NO, SP_DECOY, RO_DECOY, RO_DECOY_NO, HOOK, SPACE, MENTION, fp16(SP), fp16(RO), fp16(OTHER_DB_ID)].forEach(function (x) {
    assert.equal(all.indexOf(x), -1, 'the preview never shows ' + x);
  });
}

test('P1 native sequence: preview eligible -> send 1 new -> send 2 daily -> Approve/Reject/Cancel -> preview not eligible; two messages only', function () {
  ['approved', 'draft', 'cancelled'].forEach(function (leftTo) {
    const W = gsWorld({ props: props(), sp: [spRow(SP), spRow(SP_DECOY)], ro: [roRow(RO, RO_NO), roRow(RO_DECOY, RO_DECOY_NO)] });
    const p0 = W.preview(X_NEW - 5 * MIN);
    assert.equal(p0.mode, 'TEST'); assert.equal(p0.outcome, 'OK');
    assert.deepEqual(p0.sp, { eligible: true, reason: 'PENDING', status: 'pending_approval' });
    assert.deepEqual(p0.ro, { eligible: true, reason: 'PENDING', status: 'pending_approval' });
    assert.equal(p0.observedAt, new Date(X_NEW - 5 * MIN).toISOString().slice(0, 19) + 'Z');
    assert.equal(W.run(X_NEW).decision, 'SEND_NEW'); assert.equal(W.fetch.length, 1);
    assert.equal(W.run(X1_DAILY).decision, 'SEND_DAILY'); assert.equal(W.fetch.length, 2);
    const p1 = W.preview(X1_DAILY + 5 * MIN);
    assert.equal(p1.sp.eligible, true); assert.equal(p1.ro.eligible, true);
    W.ro[0][5] = leftTo; W.sp[0][3] = 'approved';
    const p2 = W.preview(X1_DAILY + 10 * MIN);
    assert.deepEqual(p2.ro, { eligible: false, reason: 'NOT_PENDING', status: leftTo }, leftTo);
    assert.deepEqual(p2.sp, { eligible: false, reason: 'NOT_PENDING', status: 'approved' });
    assert.ok(p2.line.indexOf('KM_CHAT_APPROVAL_PREVIEW v=1 ') === 0, p2.line);
    assert.ok(p2.line.indexOf(' ro=0 roReason=NOT_PENDING roStatus=' + leftTo) !== -1, p2.line);
    assert.equal(W.fetch.length, 2, 'the previews add no message');
    [p0, p1, p2].forEach(clean); clean(W.logs.join(LF));
  });
});

test('P2 the preview never reads the state, the slots, a webhook or a mention, even when they exist (spied)', function () {
  const W = gsWorld({ props: props() });
  W.run(X_NEW);                                    // state and slots now exist
  const p = W.preview(X_NEW + MIN);                // W.preview asserts no forbidden read and zero writes
  assert.equal(p.sp.eligible, true);
  assert.deepEqual(Object.keys(p).sort(), ['enabled', 'line', 'mode', 'observedAt', 'outcome', 'reason', 'ro', 'sp']);
});

test('P3 refusals: OFF / LIVE mode, Production or unapproved database, missing plan or RO scope - zero writes, nothing listed', function () {
  [
    [{ props: props({ KM_CHAT_APPROVAL_MODE: undefined }) }, 'WRONG_ENVIRONMENT', 'PREVIEW_TEST_ONLY'],
    [{ props: props({ KM_CHAT_APPROVAL_MODE: 'LIVE' }), prod: true }, 'WRONG_ENVIRONMENT', 'PREVIEW_TEST_ONLY'],
    [{ props: props(), prod: true }, 'WRONG_ENVIRONMENT', 'TEST_IN_PRODUCTION'],
    [{ props: props(), dbId: 'SYNTHETIC-COPIED-PROJECT-DB' }, 'WRONG_ENVIRONMENT', 'TEST_DB_NOT_APPROVED'],
    [{ props: props({ KM_CHAT_APPROVAL_TEST_PLAN_FP: undefined }) }, 'WRONG_ENVIRONMENT', 'TEST_PLAN_SCOPE_UNSET'],
    [{ props: props({ KM_CHAT_APPROVAL_TEST_RO_FP: undefined }) }, 'WRONG_ENVIRONMENT', 'TEST_RO_SCOPE_UNSET']
  ].forEach(function (c, i) {
    const W = gsWorld(c[0]);
    const p = W.preview();
    assert.equal(p.outcome, c[1], 'case ' + i); assert.equal(p.reason, c[2], 'case ' + i);
    assert.equal(p.sp.eligible, false); assert.equal(p.ro.eligible, false);
    clean(p);
  });
});

test('P4 RO off: the RO answer is RO_OFF and request_orders is never needed; a missing designated row is NOT_FOUND', function () {
  const W = gsWorld({ props: props({ KM_CHAT_APPROVAL_RO_ENABLED: undefined, KM_CHAT_APPROVAL_TEST_RO_FP: undefined }), ro: null });
  const p = W.preview();
  assert.equal(p.outcome, 'OK'); assert.deepEqual(p.ro, { eligible: false, reason: 'RO_OFF', status: '' });
  const N = gsWorld({ props: props(), sp: [spRow(SP_DECOY)], ro: [roRow(RO_DECOY, RO_DECOY_NO)] });
  const q = N.preview();
  assert.deepEqual(q.sp, { eligible: false, reason: 'NOT_FOUND', status: '' });
  assert.deepEqual(q.ro, { eligible: false, reason: 'NOT_FOUND', status: '' });
  clean(q);
});

test('P5 shared logic: a mutant of the notifier pending check changes the preview too (it is not a copy)', function () {
  const s = gsText();
  const anchor = '      if (cell(r, idx.status) !== PENDING_STATUS) continue;\n';
  assert.equal(s.split(anchor).length, 2);
  const W = gsWorld({ props: props(), sp: [spRow(SP, 'approved')], text: s.replace(anchor, '') });
  assert.equal(W.preview().sp.eligible, true, 'mutant: an approved plan reads as eligible in the preview as well');
  const roAnchor = '      if (st !== PENDING_STATUS) continue;\n';
  assert.equal(s.split(roAnchor).length, 2);
  const R = gsWorld({ props: props(), ro: [roRow(RO, RO_NO, 'cancelled')], text: s.replace(roAnchor, '') });
  assert.equal(R.preview().ro.eligible, true, 'mutant: a cancelled order reads as eligible in the preview as well');
});

test('P6 negative control: a preview that also ran the scan would be caught by the write and read spies', function () {
  const s = gsText();
  const anchor = '    try { p = previewWith(globalServices(), globalModules()); }';
  assert.equal(s.split(anchor).length, 2);
  const W = gsWorld({ props: props(), text: s.replace(anchor, '    try { scan(); p = previewWith(globalServices(), globalModules()); }') });
  assert.throws(function () { W.preview(X_NEW); }, /preview: no property write|preview must not read|preview: no lock|preview: no HTTP/);
  assert.throws(function () { staticCheck(s.replace(anchor, '    try { scan(); p = previewWith(globalServices(), globalModules()); }')); }, /preview code calls scan/);
});

// ------------------------------------------------------------------ REV20 review (RO4)

// Static: the preview's own code (comments and strings removed) calls only these names. Every other
// call it makes is to a shared reader the runtime spies cover. A service call, a write method or the
// scan named here fails.
const PREVIEW_CALLS = ['if', 'for', 'function', 'return', 'catch', 'String', 'trim', 'indexOf', 'concat', 'forEach', 'push', 'join',
  'previewCode', 'previewNone', 'previewStatus', 'previewEntity', 'previewWith', 'previewLine', 'read', 'pick', 'roundIdentity',
  'stamp', 'getScriptProperties', 'switchState', 'getProperty', 'boundDbFingerprint', 'isFingerprint', 'testPlanScopeRefusal',
  'withRequestOrders', 'sheetAdapter', 'lineValue', 'globalServices', 'globalModules', 'emit', 'preview'];
function staticCheck(text) {
  const a = text.indexOf('// ---------------------------------------------------------------- REV20 read-only preview');
  const b = text.indexOf('\n  return {\n', a);
  assert.ok(a !== -1 && b !== -1, 'the preview block is found');
  const entry = text.split('function kmChatApprovalPreview() {\n')[1].split('\n}')[0];
  const code = (text.slice(a, b) + '\n' + entry).replace(/\/\/[^\n]*/g, '').replace(/'[^'\n]*'/g, "''");
  // REV20 nit E: no computed member access (svc['X'], f()[k], a[b]['c']) except a simple index of a
  // known local array, and no this / globalThis.
  assert.ok(!/\b(this|globalThis|self|window|eval|Function)\b/.test(code), 'preview code names this, globalThis, eval or Function');
  (code.match(/([\w$]+|\)|\])\s*\[([^\]]*)\]/g) || []).forEach(function (m) {
    const g = /^([\w$]+|\)|\])\s*\[([^\]]*)\]$/.exec(m);
    assert.ok(['values', 'header', 'row', 'rows', 'e'].indexOf(g[1]) !== -1 && /^[A-Za-z0-9_ .-]+$/.test(g[2]), 'preview code has a computed member access ' + m);
  });
  (code.match(/[A-Za-z_$][\w$]*(?=\s*\()/g) || []).forEach(function (n) {
    assert.ok(PREVIEW_CALLS.indexOf(n) !== -1, 'preview code calls ' + n);
  });
  ['PropertiesService', 'CacheService', 'LockService', 'ScriptApp', 'DriveApp', 'MailApp', 'GmailApp', 'UrlFetchApp', 'SpreadsheetApp'].forEach(function (svc) {
    const uses = code.split(svc).length - 1;
    assert.equal(uses, svc === 'PropertiesService' ? 1 : 0, 'preview code names ' + svc + ' x' + uses);
  });
  assert.equal(code.split('svc.PropertiesService.getScriptProperties()').length, 2, 'the one service use is the script properties read');
}

const SC = {};
SC.statusOther = function (text) {
  const W = gsWorld({ props: props(), sp: [spRow(SP, 'on_hold_x')], ro: [roRow(RO, RO_NO, 'awaiting_x')], text: text });
  const p = W.preview();
  assert.deepEqual(p.sp, { eligible: false, reason: 'NOT_PENDING', status: 'other' });
  assert.deepEqual(p.ro, { eligible: false, reason: 'NOT_PENDING', status: 'other' });
  assert.ok(p.line.indexOf(' spStatus=other ') !== -1 && / roStatus=other$/.test(p.line), p.line);
  assert.equal((JSON.stringify(p) + p.line).indexOf('_x'), -1, 'the cell text never appears');
};
SC.child = function (text) {
  const row = spRow(SP); row[1] = 'SP-TESTCHAT-PV-PARENT';
  const W = gsWorld({ props: props(), sp: [row], text: text });
  const p = W.preview();
  assert.deepEqual(p.sp, { eligible: false, reason: 'CHILD', status: 'pending_approval' });
  assert.ok(p.line.indexOf(' sp=0 spReason=CHILD ') !== -1, p.line);
};
SC.completed = function (text) {
  const row = spRow(SP); row[6] = '2026-12-07 12:00:00';
  const W = gsWorld({ props: props(), sp: [row], text: text });
  const p = W.preview();
  assert.deepEqual(p.sp, { eligible: false, reason: 'COMPLETED', status: 'pending_approval' });
  assert.ok(p.line.indexOf(' sp=0 spReason=COMPLETED ') !== -1, p.line);
};
SC.enabled = function (text) {
  const off = gsWorld({ props: props({ KM_CHAT_APPROVAL_ENABLED: undefined }), text: text }).preview();
  assert.equal(off.enabled, 'OFF'); assert.equal(off.sp.eligible, true, 'eligible is still answered with the notifier off');
  assert.ok(off.line.indexOf(' enabled=OFF mode=TEST ') !== -1, off.line);
  const on = gsWorld({ props: props(), text: text }).preview();
  assert.equal(on.enabled, 'ON'); assert.ok(on.line.indexOf(' enabled=ON ') !== -1, on.line);
};
SC.scanRedacts = function (text) {
  const W = gsWorld({ props: props(), text: text });
  const ctx = vm.createContext({});
  vm.runInContext(text, ctx);
  const words = vm.runInContext('KMChatApprovalNative.PREVIEW_CODES', ctx);
  assert.ok(words.length >= 8);
  Array.from(words).forEach(function (w) {
    const line = vm.runInContext('KMChatApprovalNative.reportLine({ outcome: ' + JSON.stringify(w) + ', reason: ' + JSON.stringify(w) + ' })', ctx);
    assert.ok(line.indexOf(' outcome=REDACTED reason=REDACTED ') !== -1, 'a scan report still redacts ' + w + ': ' + line);
  });
  assert.equal(W.preview().reason, '');
};
SC.static = function (text) { staticCheck(text); };
SC.touch = function (text) { gsWorld({ props: props(), text: text }).preview(); };

test('P7 Nit A: a status outside the allow-list reads other in the answer and the line', function () { SC.statusOther(gsText()); });
test('P8 Nit D: a designated plan that is a child row is CHILD, not eligible', function () { SC.child(gsText()); });
test('P9 a pending plan with completed_at set is COMPLETED, not NOT_PENDING', function () { SC.completed(gsText()); });
test('P10 Nit B: the master switch state is shown (enabled=ON/OFF); eligible with the notifier off is visible', function () { SC.enabled(gsText()); });
test('P11 Nit C: the preview words stay out of the scan list; a scan report still redacts every one of them', function () { SC.scanRedacts(gsText()); });
test('P12 static: the preview code calls no service beyond the script properties read, no write method and not the scan', function () { SC.static(gsText()); });

// Each mutant must be killed by the scenario(s) named for it; the real file passes them all.
const SWALLOW_AT = 'function previewWith(svc, mods) {\n';
const MUTANTS = [
  ['Q6 a swallowed user-property write', SWALLOW_AT, SWALLOW_AT + "    try { PropertiesService.getUserProperties().setProperty('KM_CHAT_APPROVAL_PV_SEEN', '1'); } catch (eQ) {}\n", ['touch', 'static']],
  ['Q7 a swallowed script-cache write', SWALLOW_AT, SWALLOW_AT + "    try { CacheService.getScriptCache().put('KM_CHAT_APPROVAL_PV_SEEN', '1', 60); } catch (eQ) {}\n", ['touch', 'static']],
  ['Q8 a swallowed trigger delete', SWALLOW_AT, SWALLOW_AT + "    try { ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); }); } catch (eQ) {}\n", ['touch', 'static']],
  ['Q9 a swallowed document lock', SWALLOW_AT, SWALLOW_AT + "    try { LockService.getDocumentLock().tryLock(1); } catch (eQ) {}\n", ['touch', 'static']],
  ['Q10 a swallowed mail or Drive write', SWALLOW_AT, SWALLOW_AT + "    try { MailApp.sendEmail('x', 'y', 'z'); DriveApp.createFile('x', 'y'); } catch (eQ) {}\n", ['touch', 'static']],
  ['Q11 a swallowed user-cache or user-lock touch', SWALLOW_AT, SWALLOW_AT + "    try { CacheService.getUserCache(); LockService.getUserLock(); } catch (eQ) {}\n", ['touch', 'static']],
  ['B6 a swallowed computed-member sheet write', SWALLOW_AT, SWALLOW_AT + "    try { svc['Spread' + 'sheetApp']['getActiveSpreadsheet']()['getSheetByName']('shipping_plans')['getRange'](1, 1)['setFormula']('=1'); } catch (eQ) {}\n", ['touch', 'static']],
  ['B8 a swallowed computed global document create', SWALLOW_AT, SWALLOW_AT + "    try { globalThis['Docum' + 'entApp']['create']('x'); } catch (eQ) {}\n", ['touch', 'static']],
  ['Q12 the raw status cell is returned', "    return PREVIEW_STATUS_WORDS.indexOf(v) !== -1 ? v : 'other';\n", '    return v;\n', ['statusOther']],
  ['Q13 the child rule is dropped', "    if (child) return { eligible: false, reason: 'CHILD', status: status };\n", '', ['child']],
  ['Q14 completed reads as NOT_PENDING', "status === 'pending_approval' ? pendingAside : 'NOT_PENDING'", "'NOT_PENDING'", ['completed']],
  ['Q15 the switch state is not shown', '    out.enabled = switchState(store);\n', '', ['enabled']],
  ['Q16 a preview word joins the scan list', "  var CODES = [\n    'ABSENT',", "  var CODES = [\n    'PENDING', 'ABSENT',", ['scanRedacts']]
];
test('P13 mutants Q6-Q16, B6, B8: each is killed by its scenario(s); the real file passes every scenario', function () {
  const s = gsText();
  Object.keys(SC).forEach(function (k) { SC[k](s); });
  MUTANTS.forEach(function (m) {
    assert.equal(s.split(m[1]).length, 2, m[0] + ': anchor occurs once');
    const mutant = s.replace(m[1], function () { return m[2]; });
    m[3].forEach(function (k) {
      assert.throws(function () { SC[k](mutant); }, assert.AssertionError, m[0] + ' survives scenario ' + k);
    });
    console.log('MUTANT ' + m[0].split(' ')[0] + ' killed by ' + m[3].join('+'));
  });
});

// REV22: the Sandbox has no designated TEST Shipping Plan (Codex read-only preflight 2026-12-05) and the
// two real Pending plans must never be used. TEST still requires KM_CHAT_APPROVAL_TEST_PLAN_FP, so an
// RO-only test sets it to the fingerprint of a placeholder text that is no plan id: the plan scope then
// hands the wrapper ZERO plan rows. This pins that path end to end with real Pending decoy plans present.
test('RS1 RO-only TEST (plan fingerprint of a placeholder): preview -> new -> daily -> Cancel -> preview; real plans never counted or named; 2 messages max', function () {
  const NO_PLAN = 'KM-CHAT-NO-TEST-PLAN';
  const W = gsWorld({ props: props({ KM_CHAT_APPROVAL_TEST_PLAN_FP: fp16(NO_PLAN) }), sp: [spRow(SP_DECOY), spRow('SP-REAL-PENDING-2')],
    ro: [roRow(RO, RO_NO), roRow(RO_DECOY, RO_DECOY_NO)] });
  const p0 = W.preview(X_NEW - 5 * MIN);
  assert.equal(p0.outcome, 'OK');
  assert.deepEqual(p0.sp, { eligible: false, reason: 'NOT_FOUND', status: '' });
  assert.deepEqual(p0.ro, { eligible: true, reason: 'PENDING', status: 'pending_approval' });
  const n = W.run(X_NEW);
  assert.equal(n.decision, 'SEND_NEW'); assert.equal(n.pendingCount, 1); assert.equal(W.fetch.length, 1);
  assert.equal(W.run(X_NEW + 2 * MIN).httpCalls, 0, 'dedupe: a repeat right after sends nothing');
  const d = W.run(X1_DAILY);
  assert.equal(d.decision, 'SEND_DAILY'); assert.equal(d.pendingCount, 1); assert.equal(W.fetch.length, 2);
  W.bodies.forEach(function (b) {
    assert.ok(b.indexOf(RO_NO) !== -1, 'the TEST order is named');
    [SP_DECOY, 'SP-REAL-PENDING-2', RO_DECOY_NO, NO_PLAN].forEach(function (x) { assert.equal(b.indexOf(x), -1, 'never named: ' + x); });
  });
  W.ro[0][5] = 'cancelled';
  const p1 = W.preview(X1_DAILY + 10 * MIN);
  assert.deepEqual(p1.ro, { eligible: false, reason: 'NOT_PENDING', status: 'cancelled' });
  const after = W.run(X1_DAILY + 15 * MIN);
  assert.equal(after.reason, 'TEST_TWO_KIND_USED'); assert.equal(after.httpCalls, 0);
  assert.equal(W.fetch.length, 2, 'two real messages in total; the previews and later runs add none');
});
