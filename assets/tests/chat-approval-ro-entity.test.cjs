'use strict';
/*
 * REV19 section 4.3: Request Order Pending Approval in the Chat approval notifier, next to the
 * Shipping Plan notice, through the core candidate and the generated 86_chat_approval_notifier.gs.
 *
 * What this pins (local only; nothing is sent, deployed or triggered):
 *   - ENTITY NAMESPACE. A Request Order round is [RO, id, version, submitted_at]; a Shipping Plan
 *     round stays [id, version, submitted_at] byte for byte (the existing SP state and ledger keep
 *     their meaning). The same id in both sheets, or a resubmit of the same RO, never collides.
 *   - Separately for SP and for RO: new notice, daily still-Pending reminder, dedupe, and no
 *     reminder after the item leaves Pending (Approve / Reject / Cancel).
 *   - The original 3h cooldown and the ONE_EACH_KIND two-slot guard are kept; both entities fit in
 *     the same two messages (one combined new notice, one combined daily).
 *   - An unknown send outcome counts as used and is never resent.
 *   - DEFAULT OFF. Without KM_CHAT_APPROVAL_RO_ENABLED = ENABLED the request_orders sheet is never
 *     opened and the Shipping Plan behaviour is unchanged. In TEST the designated RO fingerprint is
 *     required; other Request Orders are never counted, listed or logged.
 *   - The RO Submit / Approve / Reject / Cancel handler (13_) and the Shipping Plan handler (11_)
 *     never name the notifier: a notify failure cannot roll back a Submit or block an approval.
 * Every outbound count is the stand-in UrlFetchApp.fetch log, recorded before it answers or throws.
 * All ids are synthetic.
 *
 * Run:  node --test assets/tests/chat-approval-ro-entity.test.cjs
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
const CORE = require(path.join(ROOT, 'assets', 'specs', 'candidates', 'chat-approval', 'chat-approval-cooldown-core.js'));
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
const SPACE = 'SYNTHETIC-RO-SPACE';
const HOOK = 'https://chat.googleapis.com/v1/spaces/' + SPACE + '/messages?key=synthetickeyro&token=SYNTHETICTOKENRO';
const MENTION = '100000000000000000066';
const MIN = 60000, HOUR = 60 * MIN;
const SP_HEADER = ['shipping_plan_id', 'parent_shipping_plan_id', 'shipping_plan_no', 'status', 'plan_version', 'submitted_at', 'completed_at'];
const RO_HEADER = ['request_order_id', 'request_order_no', 'request_order_version', 'parent_request_order_id', 'company', 'request_status',
  'submitted_at', 'approved_at', 'rejected_at', 'cancelled_at', 'completed_at'];
const SP = 'SP-TESTCHAT-RO-1', SP_DECOY = 'SP-DECOY-0001';
const RO = 'RO-TESTCHAT-0001', RO_NO = 'REQ-TESTCHAT-0001', RO_DECOY = 'RO-DECOY-0002', RO_DECOY_NO = 'REQ-DECOY-0002';
const STATE = 'KM_CHATN_TEST_STATE', SLOTS = 'KM_CHATN_TEST_SLOTS';

function tpe(day, h, m) { return Date.UTC(2026, 11, day, h - 8, m || 0, 0); }
const X_NEW = tpe(7, 14, 0), X1_DAILY = tpe(8, 10, 5), EXP = tpe(8, 11, 0);

function spRow(id, status, version, submitted) { return [id, id, 'W' + id, status || 'pending_approval', version || 1, submitted || '2026-12-07 11:00:00', '']; }
function roRow(id, no, status, version, submitted) { return [id, no, version || 1, '', 'ResTW', status || 'pending_approval', submitted || '2026-12-07 11:30:00', '', '', '', '']; }

function props(extra) {
  return Object.assign({
    KM_CHAT_APPROVAL_ENABLED: 'ENABLED', KM_CHAT_APPROVAL_MODE: 'TEST', KM_CHAT_APPROVAL_TEST_WEBHOOK_URL: HOOK,
    KM_CHAT_APPROVAL_TEST_MENTION_USER_ID: MENTION, KM_CHAT_APPROVAL_TEST_DB_FP: fp16(OTHER_DB_ID), KM_CHAT_APPROVAL_TEST_SPACE_FP: fp16(SPACE),
    KM_CHAT_APPROVAL_TEST_PLAN_FP: fp16(SP), KM_CHAT_APPROVAL_RO_ENABLED: 'ENABLED', KM_CHAT_APPROVAL_TEST_RO_FP: fp16(RO)
  }, extra || {});
}

// cfg: { props, sp (rows), ro (rows, or null = no request_orders sheet), roHeader, serve }
function gsWorld(cfg) {
  const W = { now: X_NEW, fetch: [], bodies: [], sets: [], lockCalls: 0, held: null, logs: [], opened: {} };
  const store = new Map();
  Object.keys(cfg.props || {}).forEach(function (k) { if (cfg.props[k] !== undefined) store.set(k, cfg.props[k]); });
  W.store = store;
  const pr = {
    getProperty: function (k) { return store.has(k) ? store.get(k) : null; },
    setProperty: function (k, v) { W.sets.push(k); store.set(k, String(v)); return pr; }
  };
  function lock() {
    const me = {
      tryLock: function () { W.lockCalls++; if (W.held) return false; W.held = me; return true; },
      releaseLock: function () { if (W.held === me) W.held = null; },
      hasLock: function () { return W.held === me; }
    };
    return me;
  }
  const RealDate = Date;
  class FakeDate extends RealDate { constructor(...a) { if (a.length === 0) super(W.now); else super(...a); } static now() { return W.now; } }
  W.sp = cfg.sp || [spRow(SP)];
  W.ro = cfg.ro === undefined ? [roRow(RO, RO_NO)] : cfg.ro;
  function sheet(header, rows) {
    return { getDataRange: function () { return { getValues: function () { return [header.slice()].concat(rows.map(function (r) { return r.slice(); })); } }; } };
  }
  const sb = {
    PropertiesService: { getScriptProperties: function () { return pr; } },
    LockService: { getScriptLock: lock },
    SpreadsheetApp: {
      getActiveSpreadsheet: function () {
        return {
          getId: function () { return cfg.prod ? PROD_DB_ID : OTHER_DB_ID; },
          getSheetByName: function (n) {
            W.opened[n] = (W.opened[n] || 0) + 1;
            if (n === 'shipping_plans') return sheet(SP_HEADER, W.sp);
            if (n === 'request_orders' && W.ro !== null) return sheet(cfg.roHeader || RO_HEADER, W.ro);
            return null;
          }
        };
      }
    },
    UrlFetchApp: {
      fetch: function (url, o) {
        W.fetch.push(url); W.bodies.push(JSON.parse(o.payload).text);
        if (typeof cfg.serve === 'function') return cfg.serve(url, W);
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
  W.last = function () { return W.bodies[W.bodies.length - 1] || ''; };
  return W;
}
function noDecoys(W) {
  const all = W.bodies.join(LF) + LF + W.logs.join(LF);
  [SP_DECOY, 'W' + SP_DECOY, RO_DECOY, RO_DECOY_NO].forEach(function (x) { assert.equal(all.indexOf(x), -1, x + ' never leaves the Sandbox'); });
  assert.equal(all.indexOf(HOOK), -1, 'the webhook never appears'); assert.equal(all.indexOf(SPACE), -1, 'the Space id never appears');
}

// ------------------------------------------------------------------ core: namespace and message

test('C1 round identity: SP key unchanged, RO key namespaced; same id across entities or an RO resubmit never collides', function () {
  const sp = CORE.roundIdentity({ shipping_plan_id: 'X-1', plan_version: 1, submitted_at: '2026-12-07 11:00:00' });
  assert.equal(sp.key, JSON.stringify(['X-1', '1', '2026-12-07 11:00:00']), 'the SP key is byte for byte the H2E key');
  const ro = CORE.roundIdentity({ entity: 'RO', shipping_plan_id: 'X-1', plan_version: 1, submitted_at: '2026-12-07 11:00:00' });
  assert.equal(ro.ok, true);
  assert.equal(ro.key, JSON.stringify(['RO', 'X-1', '1', '2026-12-07 11:00:00']));
  assert.notEqual(ro.digest, sp.digest, 'same id, version and time: different rounds');
  assert.equal(ro.entity, 'RO'); assert.equal(sp.entity, 'SP');
  const ro2 = CORE.roundIdentity({ entity: 'RO', shipping_plan_id: 'X-1', plan_version: 2, submitted_at: '2026-12-08 09:00:00' });
  assert.notEqual(ro2.digest, ro.digest, 'a resubmit (version 2, new submitted_at) is a new round');
  assert.equal(CORE.roundIdentity({ entity: 'PO', shipping_plan_id: 'X-1' }).ok, false, 'an unknown entity is not a round');
  // an SP id that only LOOKS like the RO key cannot reach it: the arity differs
  const fake = CORE.roundIdentity({ shipping_plan_id: 'RO', plan_version: 'X-1', submitted_at: '' });
  assert.notEqual(fake.key, ro.key);
});

test('C2 decide: the same id Pending as an SP and as an RO counts twice, not as a duplicate', function () {
  const now = tpe(7, 14, 0);
  const d = CORE.decide(now, { mode: 'TEST', webhookPresent: true, mentionUserId: MENTION }, { takenAt: now, stateRev: 0, rows: [
    { shipping_plan_id: 'X-1', parent_shipping_plan_id: 'X-1', shipping_plan_no: 'WX-1', plan_version: 1, submitted_at: '2026-12-07 11:00:00' },
    { entity: 'RO', shipping_plan_id: 'X-1', parent_shipping_plan_id: '', shipping_plan_no: 'REQ-X-1', plan_version: 1, submitted_at: '2026-12-07 11:00:00' }
  ] }, null, 'w1');
  assert.equal(d.action, 'SEND_NEW'); assert.equal(d.pendingCount, 2); assert.equal(d.duplicateRows, 0);
  assert.equal(d.summary.roPending, 1);
});

test('C3 message: SP-only text is unchanged; RO-only and combined name the entity; daily too', function () {
  const cfg = { mode: 'TEST', webhookPresent: true, mentionUserId: MENTION };
  const spOnly = CORE.buildMessage({ kind: 'N', mode: 'TEST', pendingCount: 1, newCount: 1, plans: ['WSP-1'], listedTotal: 1, roPending: 0 }, cfg).text;
  assert.equal(spOnly, ['[TEST - not a real approval request]', '<users/' + MENTION + '> 1 Shipping Plan is waiting for approval (1 new since the last notice).',
    'New: WSP-1', 'Where: Weekly Shipping Plan, status filter Pending Approval'].join(LF), 'SP-only text is byte for byte the H2E text');
  const roOnly = CORE.buildMessage({ kind: 'N', mode: 'TEST', pendingCount: 1, newCount: 1, plans: ['REQ-1'], listedTotal: 1, roPending: 1 }, cfg).text;
  assert.ok(roOnly.indexOf('1 Request Order is waiting for approval (1 new since the last notice).') !== -1, roOnly);
  assert.equal(roOnly.indexOf('Shipping Plan'), -1);
  assert.ok(roOnly.indexOf('Where: Order Planning, Request Orders, status Pending Approval') !== -1);
  const both = CORE.buildMessage({ kind: 'N', mode: 'TEST', pendingCount: 2, newCount: 2, plans: ['WSP-1', 'REQ-1'], listedTotal: 2, roPending: 1 }, cfg).text;
  assert.ok(both.indexOf('1 Shipping Plan and 1 Request Order are waiting for approval (2 new since the last notice).') !== -1, both);
  assert.ok(both.indexOf('Where: Weekly Shipping Plan, status filter Pending Approval') !== -1);
  assert.ok(both.indexOf('Where: Order Planning, Request Orders, status Pending Approval') !== -1);
  const daily = CORE.buildMessage({ kind: 'D', mode: 'TEST', pendingCount: 3, newCount: 0, plans: ['WSP-1', 'REQ-1', 'REQ-2'], listedTotal: 3, roPending: 2 }, cfg).text;
  assert.ok(daily.indexOf('Daily reminder: 1 Shipping Plan and 2 Request Orders are still waiting for approval.') !== -1, daily);
});

// ------------------------------------------------------------------ 86_: SP and RO separately

function lifecycle(entity) {
  // entity 'SP': only the designated SP is Pending (RO off); entity 'RO': only the designated RO is Pending
  const isRo = entity === 'RO';
  const W = gsWorld({
    props: isRo ? props() : props({ KM_CHAT_APPROVAL_RO_ENABLED: undefined, KM_CHAT_APPROVAL_TEST_RO_FP: undefined }),
    sp: isRo ? [spRow(SP, 'approved'), spRow(SP_DECOY)] : [spRow(SP), spRow(SP_DECOY)],
    ro: isRo ? [roRow(RO, RO_NO), roRow(RO_DECOY, RO_DECOY_NO)] : [roRow(RO_DECOY, RO_DECOY_NO)]
  });
  const name = isRo ? RO_NO : 'W' + SP;
  // new notice
  const r1 = W.run(X_NEW);
  assert.equal(r1.outcome, 'SEND_ACCEPTED', entity + ' new'); assert.equal(r1.decision, 'SEND_NEW'); assert.equal(W.fetch.length, 1);
  assert.ok(W.last().indexOf(name) !== -1, entity + ' named');
  assert.ok(W.last().indexOf(isRo ? '1 Request Order is waiting' : '1 Shipping Plan is waiting') !== -1, W.last());
  // dedupe: inside the cooldown, and after it with nothing new
  assert.equal(W.run(X_NEW + 5 * MIN).httpCalls, 0, entity + ' dedupe in cooldown');
  const r3 = W.run(X_NEW + 4 * HOUR);
  assert.equal(r3.httpCalls, 0); assert.equal(r3.decision, 'SKIP_NO_NEW', entity + ' dedupe after cooldown');
  // daily still-Pending reminder, once
  const r4 = W.run(X1_DAILY);
  assert.equal(r4.decision, 'SEND_DAILY', entity + ' daily'); assert.equal(W.fetch.length, 2);
  assert.ok(W.last().indexOf('Daily reminder: 1 ' + (isRo ? 'Request Order is' : 'Shipping Plan is')) !== -1, W.last());
  assert.equal(W.run(X1_DAILY + 10 * MIN).httpCalls, 0, entity + ' daily once');
  noDecoys(W);
  return W;
}

test('S1 SP alone (RO off): new notice, dedupe, daily, and no reminder after it leaves Pending; request_orders is never opened', function () {
  const W = lifecycle('SP');
  W.sp[0][3] = 'approved';
  const r = W.run(tpe(9, 10, 5));
  assert.equal(r.decision, 'SKIP_NOTHING_PENDING'); assert.equal(W.fetch.length, 2);
  assert.equal(W.opened.request_orders || 0, 0, 'RO off: the request_orders sheet is never opened');
});

['approved', 'cancelled', 'draft'].forEach(function (leftTo) {
  test('R1 RO alone: new notice, dedupe, daily, and no reminder after it leaves Pending to ' + leftTo, function () {
    const W = lifecycle('RO');
    W.ro[0][5] = leftTo;           // Approve / Cancel / Reject (Reject returns the RO to draft)
    const r = W.run(tpe(9, 10, 5));
    assert.equal(r.decision, 'SKIP_NOTHING_PENDING', leftTo); assert.equal(W.fetch.length, 2, 'no reminder after ' + leftTo);
  });
});

test('R2 RO resubmit after Reject (version 2, new submitted_at) is a new round: a new notice after the cooldown', function () {
  const W = gsWorld({ props: props(), sp: [spRow(SP, 'approved')], ro: [roRow(RO, RO_NO)] });
  assert.equal(W.run(X_NEW).decision, 'SEND_NEW');
  W.ro[0][5] = 'draft';
  assert.equal(W.run(X_NEW + 30 * MIN).decision, 'SKIP_NOTHING_PENDING');
  W.ro[0] = roRow(RO, RO_NO, 'pending_approval', 2, '2026-12-07 15:00:00');
  const inCool = W.run(X_NEW + 2 * HOUR);
  assert.equal(inCool.httpCalls, 0); assert.equal(inCool.decision, 'SKIP_COOLDOWN', 'the original cooldown is kept for RO');
  const r = W.run(X_NEW + 3 * HOUR + MIN);
  assert.equal(r.decision, 'SEND_NEW'); assert.equal(W.fetch.length, 2);
});

test('R3 the cooldown is shared across entities: an RO arriving 1h after an SP notice waits, then goes out', function () {
  const W = gsWorld({ props: props(), sp: [spRow(SP)], ro: [roRow(RO, RO_NO, 'draft')] });
  assert.equal(W.run(X_NEW).decision, 'SEND_NEW'); assert.ok(W.last().indexOf('Request Order') === -1);
  W.ro[0] = roRow(RO, RO_NO, 'pending_approval', 1, '2026-12-07 15:00:00');
  const r = W.run(X_NEW + HOUR);
  assert.equal(r.decision, 'SKIP_COOLDOWN'); assert.equal(W.fetch.length, 1);
  const r2 = W.run(X_NEW + 3 * HOUR + MIN);
  assert.equal(r2.decision, 'SEND_NEW'); assert.equal(W.fetch.length, 2);
  assert.ok(W.last().indexOf('1 Shipping Plan and 1 Request Order are waiting for approval (1 new') !== -1, W.last());
});

test('R4 ONE_EACH_KIND with both entities: one combined new notice, one combined daily, then 0; the ledger binds the RO scope', function () {
  const W = gsWorld({ props: props({ KM_CHAT_APPROVAL_TEST_SEND_LIMIT: 'ONE_EACH_KIND', KM_CHAT_APPROVAL_TEST_TWO_KIND_EXPIRES_AT: String(EXP) }),
    sp: [spRow(SP), spRow(SP_DECOY)], ro: [roRow(RO, RO_NO), roRow(RO_DECOY, RO_DECOY_NO)] });
  const r1 = W.run(X_NEW);
  assert.equal(r1.decision, 'SEND_NEW'); assert.equal(r1.pendingCount, 2);
  assert.ok(W.last().indexOf('W' + SP) !== -1 && W.last().indexOf(RO_NO) !== -1, 'one message names both');
  const s = JSON.parse(W.store.get(SLOTS));
  assert.equal(s.r, fp16(RO), 'the RO scope is bound'); assert.equal(s.p, fp16(SP));
  const r2 = W.run(X1_DAILY);
  assert.equal(r2.decision, 'SEND_DAILY'); assert.ok(W.last().indexOf('W' + SP) !== -1 && W.last().indexOf(RO_NO) !== -1);
  assert.equal(W.fetch.length, 2);
  const r3 = W.run(X1_DAILY + 20 * MIN);
  assert.equal(r3.httpCalls, 0); assert.equal(r3.reason, 'TEST_TWO_KIND_USED');
  // pointing the RO scope elsewhere after the first send is refused before the lock
  W.store.set('KM_CHAT_APPROVAL_TEST_RO_FP', fp16(RO_DECOY));
  const lockBefore = W.lockCalls;
  const r4 = W.run(X1_DAILY + 30 * MIN);
  assert.equal(r4.httpCalls, 0); assert.equal(W.lockCalls, lockBefore);
  assert.equal(W.fetch.length, 2, 'never more than two TEST messages');
  noDecoys(W);
});

test('R5 a ledger written without RO (H2E) does not accept a later RO scope: refused, zero HTTP', function () {
  const W = gsWorld({ props: props({ KM_CHAT_APPROVAL_TEST_SEND_LIMIT: 'ONE_EACH_KIND', KM_CHAT_APPROVAL_TEST_TWO_KIND_EXPIRES_AT: String(EXP),
    KM_CHAT_APPROVAL_RO_ENABLED: undefined, KM_CHAT_APPROVAL_TEST_RO_FP: undefined }), sp: [spRow(SP)], ro: [roRow(RO, RO_NO)] });
  assert.equal(W.run(X_NEW).decision, 'SEND_NEW');
  const raw = W.store.get(SLOTS);
  assert.equal(Object.prototype.hasOwnProperty.call(JSON.parse(raw), 'r'), false, 'RO off writes the H2E ledger shape');
  W.store.set('KM_CHAT_APPROVAL_RO_ENABLED', 'ENABLED'); W.store.set('KM_CHAT_APPROVAL_TEST_RO_FP', fp16(RO));
  const r = W.run(X1_DAILY);
  assert.equal(r.httpCalls, 0); assert.equal(r.reason, 'TEST_TWO_KIND_SCOPE_MISMATCH');
  assert.equal(W.store.get(SLOTS), raw, 'the ledger is never rewritten');
});

test('R6 an unknown RO send outcome counts as used and is never resent', function () {
  const W = gsWorld({ props: props(), sp: [spRow(SP, 'approved')], ro: [roRow(RO, RO_NO)], serve: function () { throw new Error('Timeout'); } });
  assert.equal(W.run(X_NEW).outcome, 'SEND_UNKNOWN'); assert.equal(W.fetch.length, 1);
  const r = W.run(X_NEW + 4 * HOUR);
  assert.equal(r.httpCalls, 0); assert.equal(r.decision, 'SKIP_NO_NEW');
  assert.equal(W.fetch.length, 1, 'never resent');
});

test('R7 TEST with RO enabled needs the designated RO: unset or malformed is refused before the lock', function () {
  [[undefined, 'TEST_RO_SCOPE_UNSET'], ['not-a-fingerprint', 'TEST_RO_SCOPE_MALFORMED']].forEach(function (c) {
    const W = gsWorld({ props: props({ KM_CHAT_APPROVAL_TEST_RO_FP: c[0] }) });
    const r = W.run(X_NEW);
    assert.equal(r.outcome, 'WRONG_ENVIRONMENT'); assert.equal(r.reason, c[1]);
    assert.equal(W.fetch.length, 0); assert.equal(W.lockCalls, 0); assert.deepEqual(W.sets, []);
  });
});

test('R8 an unreadable request_orders sheet (RO on) is refused, zero HTTP; a missing sheet too', function () {
  const W = gsWorld({ props: props(), roHeader: ['request_order_id', 'request_order_no', 'submitted_at'] });
  const r = W.run(X_NEW);
  assert.equal(r.outcome, 'PENDING_UNREADABLE'); assert.equal(W.fetch.length, 0);
  const M = gsWorld({ props: props(), ro: null });
  const rm = M.run(X_NEW);
  assert.equal(rm.outcome, 'PENDING_READ_FAILED'); assert.equal(M.fetch.length, 0);
});

test('R9 install default: Chat OFF reads nothing; RO switch absent never opens request_orders; no trigger in 86_', function () {
  const off = gsWorld({ props: {} });
  assert.equal(off.run(X_NEW).outcome, 'DISABLED'); assert.equal(off.fetch.length, 0); assert.equal(off.lockCalls, 0);
  assert.deepEqual(off.opened, {});
  const s = gsText();
  ['ScriptApp', 'newTrigger', 'deleteTrigger', 'deleteProperty'].forEach(function (w) { assert.equal(s.indexOf(w), -1, w); });
  assert.ok(s.indexOf("var RO_ENABLED_KEY = 'KM_CHAT_APPROVAL_RO_ENABLED';") !== -1);
  assert.ok(s.indexOf("var RO_SHEET_NAME = 'request_orders';") !== -1);
});

test('R10 the RO and SP handlers never name the notifier: a notify failure cannot roll back Submit or block approval', function () {
  ['13_procurement_handlers.gs', '11_shipping_plan_handlers.gs', '51_api_v1_request_order_workspace.gs'].forEach(function (f) {
    const src = fs.readFileSync(path.join(AS, f), 'utf8');
    ['86_chat_approval', 'KMChatApproval', 'kmChatApproval', 'KM_CHAT_APPROVAL', 'KM_CHATN_'].forEach(function (w) {
      assert.equal(src.indexOf(w), -1, f + ' must not name ' + w);
    });
  });
});

test('C4 the same RO on two rows is one round (a duplicate), like a plan', function () {
  const now = tpe(7, 14, 0);
  const row = { entity: 'RO', shipping_plan_id: 'RO-1', parent_shipping_plan_id: '', shipping_plan_no: 'REQ-1', plan_version: 1, submitted_at: '2026-12-07 11:00:00' };
  const d = CORE.decide(now, { mode: 'TEST', webhookPresent: true, mentionUserId: MENTION }, { takenAt: now, stateRev: 0, rows: [row, Object.assign({}, row)] }, null, 'w1');
  assert.equal(d.pendingCount, 1); assert.equal(d.duplicateRows, 1);
});

// Mutants of the generated text, in memory only: each new RO guard is load-bearing.
function mutantWorld(from, to, cfg) {
  const s = gsText();
  assert.equal(s.split(from).length, 2, 'mutant anchor is unique: ' + from);
  const W = gsWorld(Object.assign({}, cfg, { text: s.replace(from, to) }));
  return W;
}
test('M1 mutants: without the RO scope filter a decoy order leaks; without the status check a left order is reminded; without the r binding an H2E ledger takes RO', function () {
  const leak = mutantWorld("return fp !== '' ? onlyRowsOf(svc, values, fp, RO_ID_COLUMN) : values;", 'return values;',
    { props: props(), sp: [spRow(SP, 'approved')], ro: [roRow(RO, RO_NO), roRow(RO_DECOY, RO_DECOY_NO)] });
  leak.run(X_NEW);
  assert.ok(leak.last().indexOf(RO_DECOY_NO) !== -1, 'mutant: the decoy order reaches the message (so R1/R4 decoy checks are real)');
  const stay = mutantWorld('      if (st !== PENDING_STATUS) continue;\n      rows.push({\n        entity:', '      rows.push({\n        entity:',
    { props: props(), sp: [spRow(SP, 'approved')], ro: [roRow(RO, RO_NO)] });
  stay.run(X_NEW); stay.run(X1_DAILY);
  stay.ro[0][5] = 'approved';
  stay.run(tpe(9, 10, 5));
  assert.equal(stay.fetch.length, 3, 'mutant: an approved order is reminded (so R1 leaving-Pending is real)');
  // both binding checks (before the lock and in the claim) removed: every occurrence replaced
  const BIND = " || (o.r || '') !== scope.roFp) return 'TEST_TWO_KIND_SCOPE_MISMATCH';";
  assert.equal(gsText().split(BIND).length, 3, 'the binding is checked twice');
  const unbound = gsWorld({ text: gsText().split(BIND).join(") return 'TEST_TWO_KIND_SCOPE_MISMATCH';"),
    props: props({ KM_CHAT_APPROVAL_TEST_SEND_LIMIT: 'ONE_EACH_KIND', KM_CHAT_APPROVAL_TEST_TWO_KIND_EXPIRES_AT: String(EXP), KM_CHAT_APPROVAL_RO_ENABLED: undefined, KM_CHAT_APPROVAL_TEST_RO_FP: undefined }), sp: [spRow(SP)], ro: [roRow(RO, RO_NO)] });
  unbound.run(X_NEW);
  unbound.store.set('KM_CHAT_APPROVAL_RO_ENABLED', 'ENABLED'); unbound.store.set('KM_CHAT_APPROVAL_TEST_RO_FP', fp16(RO));
  const r = unbound.run(X1_DAILY);
  assert.equal(r.decision, 'SEND_DAILY', 'mutant: an H2E ledger takes the RO scope (so R5 is the binding)');
  assert.equal(unbound.fetch.length, 2);
});

// Review nit 4: entity labels in the listed names and an entity-neutral over-capacity note; no-RO text unchanged.
test('C5 labels: with any RO counted every listed name says SP or RO; the daily list and the capacity note stop saying plans', function () {
  const now = tpe(7, 14, 0);
  const cfg = { mode: 'TEST', webhookPresent: true, mentionUserId: MENTION };
  const rows = [
    { shipping_plan_id: 'SP-1', parent_shipping_plan_id: 'SP-1', shipping_plan_no: 'WSP-1', plan_version: 1, submitted_at: '2026-12-07 11:00:00' },
    { entity: 'RO', shipping_plan_id: 'RO-1', parent_shipping_plan_id: '', shipping_plan_no: 'REQ-1', plan_version: 1, submitted_at: '2026-12-07 11:30:00' }
  ];
  const d = CORE.decide(now, cfg, { takenAt: now, stateRev: 0, rows: rows }, null, 'w1');
  assert.deepEqual(d.summary.plans, ['SP WSP-1', 'RO REQ-1']);
  const spOnly = CORE.decide(now, cfg, { takenAt: now, stateRev: 0, rows: [rows[0]] }, null, 'w1');
  assert.deepEqual(spOnly.summary.plans, ['WSP-1'], 'no RO: no label (H2E text)');
  const daily = CORE.buildMessage({ kind: 'D', mode: 'TEST', pendingCount: 2, newCount: 0, plans: ['SP WSP-1', 'RO REQ-1'], listedTotal: 2, roPending: 1 }, cfg).text;
  assert.ok(daily.indexOf('Pending: SP WSP-1, RO REQ-1') !== -1, daily);
  assert.equal(daily.indexOf('Plans: '), -1);
  const degRo = CORE.buildMessage({ kind: 'N', mode: 'TEST', pendingCount: 2, newCount: 1, plans: ['RO REQ-1'], listedTotal: 1, roPending: 1, degraded: true }, cfg).text;
  assert.ok(degRo.indexOf('Note: more than ' + CORE.COVERED_CAP + ' approvals are pending, so only items submitted after the last notice count as new.') !== -1, degRo);
  const degSp = CORE.buildMessage({ kind: 'D', mode: 'TEST', pendingCount: 2, newCount: 0, plans: ['WSP-1', 'WSP-2'], listedTotal: 2, roPending: 0, degraded: true }, cfg).text;
  assert.equal(degSp, ['[TEST - not a real approval request]', '<users/' + MENTION + '> Daily reminder: 2 Shipping Plans are still waiting for approval.',
    'Plans: WSP-1, WSP-2', 'Note: more than ' + CORE.COVERED_CAP + ' plans are pending, so only plans submitted after the last notice count as new.',
    'Where: Weekly Shipping Plan, status filter Pending Approval'].join(LF), 'no-RO daily with the capacity note is byte for byte the H2E text');
});

// Review nit 2 (probe P6): LIVE reads the RO switch after the environment check. Pinned through the
// generated module on the Production database (synthetic stand-in), RO on and RO off.
const LIVE_PROPS = { KM_CHAT_APPROVAL_ENABLED: 'ENABLED', KM_CHAT_APPROVAL_MODE: 'LIVE', KM_CHAT_APPROVAL_LIVE_WEBHOOK_URL: HOOK,
  KM_CHAT_APPROVAL_LIVE_MENTION_USER_ID: MENTION };
const P6 = "    if (wrongEnv === null && scope.mode === 'LIVE') wrongEnv = roScopeRefusal(store, scope, 'LIVE');\n";
function liveCase(text) {
  const on = gsWorld({ prod: true, text: text, props: Object.assign({ KM_CHAT_APPROVAL_RO_ENABLED: 'ENABLED' }, LIVE_PROPS),
    sp: [spRow(SP)], ro: [roRow(RO, RO_NO), roRow(RO_DECOY, RO_DECOY_NO)] });
  return { w: on, r: on.run(X_NEW) };
}
test('L1 LIVE with the RO switch on counts every Pending Request Order (no TEST scope); LIVE with it off never opens request_orders', function () {
  const a = liveCase();
  assert.equal(a.r.mode, 'LIVE'); assert.equal(a.r.decision, 'SEND_NEW'); assert.equal(a.r.pendingCount, 3);
  assert.ok((a.w.opened.request_orders || 0) >= 1);
  assert.ok(a.w.last().indexOf('RO ' + RO_NO) !== -1 && a.w.last().indexOf('RO ' + RO_DECOY_NO) !== -1, a.w.last());
  assert.equal(a.w.last().indexOf('[TEST'), -1, 'LIVE text');
  const off = gsWorld({ prod: true, props: Object.assign({}, LIVE_PROPS), sp: [spRow(SP)], ro: [roRow(RO, RO_NO)] });
  const ro = off.run(X_NEW);
  assert.equal(ro.pendingCount, 1); assert.equal(off.opened.request_orders || 0, 0, 'RO off in LIVE: request_orders is never opened');
  // a LIVE run never reads the TEST RO scope key
  const s = gsText();
  assert.equal(s.split(P6).length, 2, 'the LIVE RO switch read is one line');
});
test('L2 mutant P6 (the LIVE RO switch read removed): RO notices silently stop in LIVE, so L1 is the pin', function () {
  const s = gsText();
  assert.equal(s.split(P6).length, 2);
  const m = liveCase(s.replace(P6, ''));
  assert.equal(m.r.pendingCount, 1, 'mutant: only the plan is counted');
  assert.equal(m.w.opened.request_orders || 0, 0, 'mutant: request_orders is never opened in LIVE');
});
