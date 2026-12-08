'use strict';
/*
 * CHAT-E2E package H, REV11 (DA-2): the Sandbox-only TEST limit ONE_EACH_KIND, through the
 * generated module 86_chat_approval_notifier.gs.
 *
 * What this pins (Owner has NOT approved running it; this is preparation only):
 *   - at most ONE new notice (kind N) and at most ONE daily reminder (kind D), two in total, for the
 *     one designated TEST plan towards the one approved TEST Space, before a fixed expiry;
 *   - each slot is bound to its kind, the plan fingerprint, the Space fingerprint and the expiry,
 *     and records the reservation id; it is claimed under the lock before the state reservation
 *     and before any HTTP call, and never reset (reload, restart, day change);
 *   - a new notice cannot take the daily slot and the reverse; the daily slot needs the new slot
 *     used first; a new notice is refused 09:50-11:00 Taipei;
 *   - an existing TEST state (ONE_SEND / used / audit) is kept byte for byte: two-kind refuses it;
 *   - wrong plan, wrong Space, changed or passed expiry: refused before the lock, zero HTTP;
 *   - an unknown outcome uses its slot: never resent;
 *   - ordinary TEST and ONE_SEND write no slot ledger; no trigger exists.
 * Every count of outside calls is the stand-in UrlFetchApp.fetch call log, recorded BEFORE the
 * stand-in answers or throws, and every refusal case has a send in the same world as its control,
 * so an early block in the stand-in cannot pass for the gate.
 *
 * Run:  node --test assets/tests/chat-approval-two-kind-limit.test.cjs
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
const SPACE = 'SYNTHETIC-TWO-KIND-SPACE', OTHER_SPACE = 'SYNTHETIC-OTHER-SPACE';
function hookFor(space) { return 'https://chat.googleapis.com/v1/spaces/' + space + '/messages?key=synthetickeytk&token=SYNTHETICTOKENTK'; }
const MENTION = '100000000000000000077';
const MIN = 60000, HOUR = 60 * MIN;
const HEADER = ['shipping_plan_id', 'parent_shipping_plan_id', 'shipping_plan_no', 'status', 'plan_version', 'submitted_at', 'completed_at'];
const PLAN = 'SP-TESTCHAIN-1', OTHER_PLAN = 'SP-OTHER-0042';
const SLOTS = 'KM_CHATN_TEST_SLOTS', STATE = 'KM_CHATN_TEST_STATE';
const LIMIT = 'KM_CHAT_APPROVAL_TEST_SEND_LIMIT', EXPIRES = 'KM_CHAT_APPROVAL_TEST_TWO_KIND_EXPIRES_AT';

// Taipei = UTC+8. Day X = 2026-12-07.
function tpe(day, h, m) { return Date.UTC(2026, 11, day, h - 8, m || 0, 0); }
const X_NEW = tpe(7, 14, 0);            // day X 14:00, outside 09:50-11:00
const X1_DAILY = tpe(8, 10, 5);         // day X+1 10:05, inside the 10:00 window
const EXP = tpe(8, 11, 0);              // fixed expiry: day X+1 11:00

function planRow(id, version, submitted) { return [id, id, 'W' + id, 'pending_approval', version || 1, submitted || '2026-12-07 11:00:00', '']; }

function baseProps(extra) {
  return Object.assign({
    KM_CHAT_APPROVAL_ENABLED: 'ENABLED', KM_CHAT_APPROVAL_MODE: 'TEST', KM_CHAT_APPROVAL_TEST_WEBHOOK_URL: hookFor(SPACE),
    KM_CHAT_APPROVAL_TEST_MENTION_USER_ID: MENTION, KM_CHAT_APPROVAL_TEST_DB_FP: fp16(OTHER_DB_ID), KM_CHAT_APPROVAL_TEST_SPACE_FP: fp16(SPACE),
    KM_CHAT_APPROVAL_TEST_PLAN_FP: fp16(PLAN), KM_CHAT_APPROVAL_TEST_SEND_LIMIT: 'ONE_EACH_KIND', KM_CHAT_APPROVAL_TEST_TWO_KIND_EXPIRES_AT: String(EXP)
  }, extra || {});
}

// cfg: { props, rows, store (a Map to share = a restart of the same project), serve(url) }
function gsWorld(cfg) {
  const W = { now: X_NEW, fetch: [], bodies: [], sets: [], lockCalls: 0, held: null, logs: [] };
  const store = cfg.store || new Map();
  if (!cfg.store) Object.keys(cfg.props || {}).forEach(function (k) { store.set(k, cfg.props[k]); });
  W.store = store;
  const props = {
    getProperty: function (k) { return store.has(k) ? store.get(k) : null; },
    setProperty: function (k, v) { W.sets.push(k); if (typeof cfg.failSet === 'function' && cfg.failSet(k, W)) throw new Error('Service error'); store.set(k, String(v)); return props; }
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
  const rows = cfg.rows || [planRow(PLAN)];
  W.rows = rows;
  const sb = {
    PropertiesService: { getScriptProperties: function () { return props; } },
    LockService: { getScriptLock: lock },
    SpreadsheetApp: {
      getActiveSpreadsheet: function () {
        return {
          getId: function () { return OTHER_DB_ID; },
          getSheetByName: function (n) {
            if (n !== 'shipping_plans') return null;
            return { getDataRange: function () { return { getValues: function () { return [HEADER.slice()].concat(rows.map(function (r) { return r.slice(); })); } }; } };
          }
        };
      }
    },
    UrlFetchApp: {
      fetch: function (url, o) {
        // recorded first: a throwing or odd answer below is still one real outside call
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
  W.slots = function () { return store.has(SLOTS) ? JSON.parse(store.get(SLOTS)) : null; };
  return W;
}

function assertZero(W, r, reason, label, fetchBefore) {
  assert.equal(r.httpCalls, 0, label + ': httpCalls 0');
  assert.equal(W.fetch.length, fetchBefore, label + ': no real outside call');
  if (reason) assert.equal(r.reason, reason, label + ': reason');
}

test('T1 type N sends 1; a same-type resend (same day, after the cooldown, a new round of the plan) sends 0 and leaves the daily slot free', function () {
  const W = gsWorld({ props: baseProps() });
  const r1 = W.run(X_NEW);
  assert.equal(r1.outcome, 'SEND_ACCEPTED'); assert.equal(r1.decision, 'SEND_NEW'); assert.equal(W.fetch.length, 1, 'one real call');
  const s = W.slots();
  assert.ok(s && s.N && typeof s.N.r === 'string' && s.N.r !== '', 'the N slot holds the reservation id');
  assert.equal(s.D, null, 'the D slot is untouched');
  assert.equal(s.p, fp16(PLAN)); assert.equal(s.s, fp16(SPACE)); assert.equal(s.e, EXP);
  assertZero(W, W.run(X_NEW + 5 * MIN), '', 'resend 5 min later', 1);
  // a new round of the same plan after the 3h cooldown: the core would send N; the slot refuses it, under the lock
  W.rows.length = 0; W.rows.push(planRow(PLAN, 2, '2026-12-07 15:00:00'));
  const lockBefore = W.lockCalls;
  const r3 = W.run(X_NEW + 4 * HOUR);
  assertZero(W, r3, 'TEST_TWO_KIND_SLOT_USED', 'same-type resend after the cooldown', 1);
  assert.ok(W.lockCalls > lockBefore, 'refused inside the lock (the core decided N)');
  assert.equal(W.slots().D, null, 'a manual new notice never takes the daily slot');
});

test('T2 next day, still Pending: exactly 1 daily; a same-day or next-day resend sends 0; total 2', function () {
  const W = gsWorld({ props: baseProps() });
  assert.equal(W.run(X_NEW).decision, 'SEND_NEW');
  const r = W.run(X1_DAILY);
  assert.equal(r.outcome, 'SEND_ACCEPTED'); assert.equal(r.decision, 'SEND_DAILY'); assert.equal(W.fetch.length, 2);
  assert.ok(W.bodies[1].indexOf('Daily reminder') !== -1);
  const s = W.slots();
  assert.ok(s.N && s.D && s.N.r !== s.D.r, 'two slots, two reservation ids');
  const lockBefore = W.lockCalls;
  assertZero(W, W.run(X1_DAILY + 15 * MIN), 'TEST_TWO_KIND_USED', 'same-day resend', 2);
  assert.equal(W.lockCalls, lockBefore, 'both slots used: refused before the lock');
  assertZero(W, W.run(tpe(9, 10, 5)), '', 'next-day resend (X+2 10:05)', 2);
  assertZero(W, W.run(tpe(9, 14, 0)), '', 'X+2 afternoon', 2);
  assert.equal(W.fetch.length, 2, 'never more than two TEST messages');
});

test('T3 the daily slot is not taken first: a 10:05 run with the new slot unused sends 0 and writes nothing', function () {
  const W = gsWorld({ props: baseProps() });
  const r = W.run(tpe(7, 10, 5));
  assertZero(W, r, 'TEST_TWO_KIND_ORDER', 'daily before new', 0);
  assert.deepEqual(W.sets, [], 'no state, no slot written');
  // control in the same world: the new notice still goes out later, and only into N
  assert.equal(W.run(X_NEW).decision, 'SEND_NEW'); assert.equal(W.fetch.length, 1);
  assert.equal(W.slots().D, null);
});

test('T4 a new notice is refused 09:50-11:00 Taipei; 09:49 and 11:00 are allowed', function () {
  const W = gsWorld({ props: baseProps() });
  assertZero(W, W.run(tpe(7, 9, 50)), 'TEST_TWO_KIND_NEW_BLACKOUT', '09:50', 0);
  assertZero(W, W.run(tpe(7, 9, 59)), 'TEST_TWO_KIND_NEW_BLACKOUT', '09:59', 0);
  assert.deepEqual(W.sets, []);
  const a = gsWorld({ props: baseProps() });
  assert.equal(a.run(tpe(7, 9, 49)).decision, 'SEND_NEW', '09:49 allowed'); assert.equal(a.fetch.length, 1);
  const b = gsWorld({ props: baseProps() });
  assert.equal(b.run(tpe(7, 11, 0)).decision, 'SEND_NEW', '11:00 allowed'); assert.equal(b.fetch.length, 1);
});

test('T5 wrong plan, wrong Space, passed / changed / malformed / too-far expiry: refused before the lock, zero HTTP', function () {
  // after the N send the slots are bound to plan, Space and expiry
  const W = gsWorld({ props: baseProps(), rows: [planRow(PLAN), planRow(OTHER_PLAN)] });
  assert.equal(W.run(X_NEW).decision, 'SEND_NEW'); assert.equal(W.fetch.length, 1);
  function refused(mut, at, reason, label) {
    const saved = {};
    Object.keys(mut).forEach(function (k) { saved[k] = W.store.has(k) ? W.store.get(k) : undefined; if (mut[k] === undefined) W.store.delete(k); else W.store.set(k, mut[k]); });
    const lockBefore = W.lockCalls, setsBefore = W.sets.length;
    const r = W.run(at);
    assertZero(W, r, reason, label, 1);
    assert.equal(r.outcome, 'WRONG_ENVIRONMENT', label);
    assert.equal(W.lockCalls, lockBefore, label + ': no lock'); assert.equal(W.sets.length, setsBefore, label + ': no write');
    Object.keys(saved).forEach(function (k) { if (saved[k] === undefined) W.store.delete(k); else W.store.set(k, saved[k]); });
  }
  refused({ KM_CHAT_APPROVAL_TEST_PLAN_FP: fp16(OTHER_PLAN) }, X1_DAILY, 'TEST_TWO_KIND_SCOPE_MISMATCH', 'another plan');
  refused({ KM_CHAT_APPROVAL_TEST_WEBHOOK_URL: hookFor(OTHER_SPACE), KM_CHAT_APPROVAL_TEST_SPACE_FP: fp16(OTHER_SPACE) }, X1_DAILY, 'TEST_TWO_KIND_SCOPE_MISMATCH', 'another Space');
  refused({ KM_CHAT_APPROVAL_TEST_WEBHOOK_URL: hookFor(OTHER_SPACE) }, X1_DAILY, 'TEST_DESTINATION_NOT_APPROVED', 'webhook not the approved Space');
  refused({ [EXPIRES]: String(EXP + HOUR) }, X1_DAILY, 'TEST_TWO_KIND_SCOPE_MISMATCH', 'expiry extended after the first send');
  refused({}, EXP, 'TEST_TWO_KIND_EXPIRED', 'at the expiry');
  refused({}, EXP + 22 * HOUR, 'TEST_TWO_KIND_EXPIRED', 'the next day after the expiry');
  refused({ [EXPIRES]: undefined }, X1_DAILY, 'TEST_TWO_KIND_EXPIRY_MALFORMED', 'expiry removed');
  refused({ [EXPIRES]: '2026-12-08T03:00:00Z' }, X1_DAILY, 'TEST_TWO_KIND_EXPIRY_MALFORMED', 'expiry not epoch ms');
  refused({ [LIMIT]: 'ONE_EACH' }, X1_DAILY, 'TEST_APPROVAL_UNSET', 'unknown limit value');
  refused({ [SLOTS]: '{not json' }, X1_DAILY, 'TEST_TWO_KIND_LEDGER_UNREADABLE', 'ledger unreadable');
  // control: with everything restored the daily goes out
  assert.equal(W.run(X1_DAILY).decision, 'SEND_DAILY'); assert.equal(W.fetch.length, 2);
  // an expiry more than 72h ahead is refused before anything is sent
  const far = gsWorld({ props: baseProps({ [EXPIRES]: String(X_NEW + 73 * HOUR) }) });
  const rf = far.run(X_NEW);
  assertZero(far, rf, 'TEST_TWO_KIND_EXPIRY_TOO_FAR', 'expiry too far', 0); assert.equal(far.lockCalls, 0);
});

test('T6 an existing TEST state (ONE_SEND / used / audit) is kept byte for byte: two-kind refuses, never clears it', function () {
  const one = gsWorld({ props: baseProps({ [LIMIT]: 'ONE_SEND', [EXPIRES]: undefined }) });
  one.store.delete(EXPIRES);
  assert.equal(one.run(X_NEW).outcome, 'SEND_ACCEPTED'); assert.equal(one.fetch.length, 1);
  const before = one.store.get(STATE);
  assert.ok(typeof before === 'string' && before !== '');
  assert.equal(one.store.has(SLOTS), false, 'ONE_SEND writes no slot ledger');
  one.store.set(LIMIT, 'ONE_EACH_KIND'); one.store.set(EXPIRES, String(EXP));
  [X_NEW + 4 * HOUR, X1_DAILY].forEach(function (at, i) {
    const r = one.run(at);
    assertZero(one, r, 'TEST_TWO_KIND_STATE_PREEXISTS', 'run ' + i, 1);
  });
  assert.equal(one.store.get(STATE), before, 'the existing state is untouched');
  assert.equal(one.store.has(SLOTS), false);
});

test('T7 an unknown outcome uses its slot: never resent; the other type stays available', function () {
  const W = gsWorld({ props: baseProps(), serve: function () { throw new Error('Timeout'); } });
  const r1 = W.run(X_NEW);
  assert.equal(r1.outcome, 'SEND_UNKNOWN'); assert.equal(W.fetch.length, 1, 'the attempt is one real call');
  assert.ok(W.slots().N, 'the N slot is used by the unknown attempt');
  W.rows.length = 0; W.rows.push(planRow(PLAN, 2, '2026-12-07 15:00:00'));
  const r2 = W.run(X_NEW + 4 * HOUR);
  assertZero(W, r2, '', 'after the cooldown, a new round', 1);
  assert.equal(r2.reason, 'TEST_TWO_KIND_SLOT_USED', 'the core would send N again; the used slot refuses it');
  // the other type: next day 10:05 the daily slot is still free and is used once (the stand-in still times out)
  const r3 = W.run(X1_DAILY);
  assert.equal(r3.decision, 'SEND_DAILY'); assert.equal(r3.outcome, 'SEND_UNKNOWN'); assert.equal(W.fetch.length, 2);
  assertZero(W, W.run(X1_DAILY + 10 * MIN), 'TEST_TWO_KIND_USED', 'after two unknown attempts', 2);
});

test('T8 the quota survives reload, restart and day change: a fresh project instance on the same properties refuses', function () {
  const W = gsWorld({ props: baseProps() });
  W.run(X_NEW); W.run(X1_DAILY);
  assert.equal(W.fetch.length, 2);
  const restarted = gsWorld({ store: W.store });
  [X1_DAILY + MIN, X1_DAILY + 30 * MIN].forEach(function (at, i) {
    assertZero(restarted, restarted.run(at), 'TEST_TWO_KIND_USED', 'restart run ' + i, 0);
  });
  assert.equal(restarted.lockCalls, 0);
  // the ledger is never rewritten after both slots are used
  const raw = W.store.get(SLOTS);
  restarted.run(X1_DAILY + 40 * MIN);
  assert.equal(W.store.get(SLOTS), raw);
});

test('T9 ordinary TEST and ONE_SEND write no slot ledger; only a TEST scan gets the slot gate; the module has no trigger', function () {
  const p = baseProps(); delete p[LIMIT]; delete p[EXPIRES];
  const W = gsWorld({ props: p });
  assert.equal(W.run(X_NEW).outcome, 'SEND_ACCEPTED');
  W.sets.forEach(function (k) { assert.equal(k, STATE, 'ordinary TEST writes only its state'); });
  const p1 = baseProps({ [LIMIT]: 'ONE_SEND' }); delete p1[EXPIRES];
  const O = gsWorld({ props: p1 });
  assert.equal(O.run(X_NEW).outcome, 'SEND_ACCEPTED'); assert.equal(O.fetch.length, 1);
  O.sets.forEach(function (k) { assert.equal(k, STATE, 'ONE_SEND writes only its state'); });
  assert.equal(O.store.has(SLOTS), false, 'ONE_SEND writes no slot ledger');
  const s = gsText();
  ['ScriptApp', 'newTrigger', 'deleteTrigger', 'deleteProperty'].forEach(function (w) { assert.equal(s.indexOf(w), -1, w); });
  // LIVE (Production only, not reachable in this Sandbox harness) never gets the gate: source check
  assert.ok(s.indexOf("slotGate: (scope.twoKind === true && scope.mode === 'TEST') ? slotGate(store, scope) : null") !== -1, 'the gate is TEST only');
  assert.ok(s.indexOf("var TEST_SLOTS_KEY = 'KM_CHATN_TEST_SLOTS';") !== -1, 'the ledger key is the TEST one');
});

// Mutants of the generated text, in memory only: each shows that the gate (not the stand-in) is what
// stops a real outside call, and that the in-lock claim holds even when the pre-lock check is gone.
function mutated(from, to) {
  const s = gsText();
  assert.equal(s.split(from).length, 2, 'mutant anchor is unique: ' + from);
  return s.replace(from, to);
}
test('T10 mutants: without the in-lock claim the same-type resend IS a real call; without the pre-lock check the in-lock claim still sends 0', function () {
  const noClaim = mutated('if (slotCode !== null) return fail(', 'if (slotCode === "never") return fail(');
  const W = gsWorld({ props: baseProps(), text: noClaim });
  assert.equal(W.run(X_NEW).decision, 'SEND_NEW');
  W.rows.length = 0; W.rows.push(planRow(PLAN, 2, '2026-12-07 15:00:00'));
  W.run(X_NEW + 4 * HOUR);
  assert.equal(W.fetch.length, 2, 'mutant: the second N reaches UrlFetchApp (so T1 is not an early block of the stand-in)');
  const noPre = mutated("if (o.N !== null && o.D !== null) return 'TEST_TWO_KIND_USED';", '');
  const P = gsWorld({ props: baseProps({ [EXPIRES]: String(tpe(8, 23, 0)) }), text: noPre });
  P.run(X_NEW); P.run(X1_DAILY);
  assert.equal(P.fetch.length, 2);
  P.rows.length = 0; P.rows.push(planRow(PLAN, 2, '2026-12-08 13:30:00'));
  const r = P.run(tpe(8, 14, 0));       // after the cooldown: the core decides N again
  assert.equal(P.fetch.length, 2, 'the in-lock claim alone still refuses');
  assert.equal(r.reason, 'TEST_TWO_KIND_SLOT_USED');
  const noOrder = mutated("if (reservation.kind === 'D' && o.N === null) return 'TEST_TWO_KIND_ORDER';", '');
  const O = gsWorld({ props: baseProps(), text: noOrder });
  O.run(tpe(7, 10, 5));
  assert.equal(O.fetch.length, 1, 'mutant: a daily before the new notice would be a real call (T3 is the order rule)');
});

// N4: an in-lock slot refusal has its own outcome, with the TEST_TWO_KIND_* detail as the reason.
// Pre-lock refusals stay WRONG_ENVIRONMENT (T5).
test('T11 an in-lock slot refusal reports outcome TEST_SLOT_REFUSED with the detail as its reason', function () {
  const W = gsWorld({ props: baseProps() });
  const r0 = W.run(tpe(7, 10, 5));
  assert.equal(r0.outcome, 'TEST_SLOT_REFUSED'); assert.equal(r0.reason, 'TEST_TWO_KIND_ORDER'); assert.equal(W.fetch.length, 0);
  assert.equal(W.run(X_NEW).decision, 'SEND_NEW');
  W.rows.length = 0; W.rows.push(planRow(PLAN, 2, '2026-12-07 15:00:00'));
  const r1 = W.run(X_NEW + 4 * HOUR);
  assert.equal(r1.outcome, 'TEST_SLOT_REFUSED'); assert.equal(r1.reason, 'TEST_TWO_KIND_SLOT_USED'); assert.equal(W.fetch.length, 1);
  const line = W.logs[W.logs.length - 1];
  assert.ok(line.indexOf(' outcome=TEST_SLOT_REFUSED ') !== -1, 'the report line keeps the outcome');
  assert.ok(line.indexOf(' reason=TEST_TWO_KIND_SLOT_USED ') !== -1, 'the report line keeps the detail');
});

// N2: the claim is written before the state reservation. If the state write fails, nothing is sent
// and the slot stays used (fail closed): that kind is spent for this scope.
test('T12 claim OK, state write fails: 0 sends, the slot stays used, a re-run is refused', function () {
  const W = gsWorld({ props: baseProps(), failSet: function (k, w) { return k === STATE && w.failState === true; } });
  W.failState = true;
  const r = W.run(X_NEW);
  assert.equal(r.outcome, 'STATE_WRITE_FAILED'); assert.equal(r.httpCalls, 0); assert.equal(W.fetch.length, 0);
  assert.ok(W.slots() && W.slots().N, 'the N slot is used'); assert.equal(W.slots().D, null);
  assert.equal(W.store.has(STATE), false, 'no state was stored');
  W.failState = false;
  const r2 = W.run(X_NEW + 5 * MIN);
  assert.equal(r2.outcome, 'TEST_SLOT_REFUSED'); assert.equal(r2.reason, 'TEST_TWO_KIND_SLOT_USED');
  assert.equal(W.fetch.length, 0, 'never sent');
});

// N3: per the core, an N sent at or before 07:00 Taipei leaves that day's 10:00 daily due.
test('T13 timing: N at 06:59 allows the same-day 10:05 daily; N at 07:01 moves the daily to the next day', function () {
  const A = gsWorld({ props: baseProps() });
  assert.equal(A.run(tpe(7, 6, 59)).decision, 'SEND_NEW');
  assert.equal(A.run(tpe(7, 10, 5)).decision, 'SEND_DAILY'); assert.equal(A.fetch.length, 2);
  const B = gsWorld({ props: baseProps() });
  assert.equal(B.run(tpe(7, 7, 1)).decision, 'SEND_NEW');
  const rb = B.run(tpe(7, 10, 5));
  assert.equal(rb.decision, 'SKIP_DAILY_IN_COOLDOWN'); assert.equal(B.fetch.length, 1);
  assert.equal(B.run(X1_DAILY).decision, 'SEND_DAILY'); assert.equal(B.fetch.length, 2);
});
