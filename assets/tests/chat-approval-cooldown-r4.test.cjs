'use strict';
/*
 * Chat approval notifier R4 - pure-function tests for the cooldown core (CANDIDATE).
 *
 * Nothing here touches a network, a webhook, a spreadsheet, a Script Property or a trigger.
 * Every id, plan number and address is synthetic. The core is loaded from its source text so the
 * same cases can be run against in-memory mutants (last test: the kill table). A mutant is a
 * changed copy of the source text held in memory; no file is rewritten.
 *
 * R4 against R3: the R3 cases are kept. The one R3 case that REQUIRED an old plan beyond the
 * capacity to be announced again every 3 hours is replaced by its corrected oracle; new cases
 * cover snapshot order, Combined Parent / child rows, the unreadable-state procedure helpers and
 * the SHA-256 round identity.
 *
 * Run:  node --test assets/tests/chat-approval-cooldown-r4.test.cjs
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const CORE_PATH = path.join(__dirname, '..', 'specs', 'candidates', 'chat-approval', 'chat-approval-cooldown-core.js');
const SRC = fs.readFileSync(CORE_PATH, 'utf8').replace(/\r\n/g, '\n');

function load(src) {
  const m = { exports: {} };
  new Function('module', 'exports', src + '\n')(m, m.exports);
  return m.exports;
}
const CORE = load(SRC);

// ------------------------------------------------------------------ helpers

const MIN = 60000, HOUR = 3600000, DAY = 86400000;
const BASE = Date.UTC(2026, 10, 27, 0, 0, 0, 0) - 8 * HOUR;       // 2026-11-27 00:00:00.000 Asia/Taipei
function T(day, h, m, s, ms) { return BASE + day * DAY + h * HOUR + (m || 0) * MIN + (s || 0) * 1000 + (ms || 0); }

const SYNTHETIC_MENTION = '100000000000000000001';                // synthetic, not a real account id
function cfg(mode, extra) {
  return Object.assign({ mode: mode || 'LIVE', webhookPresent: true, mentionUserId: SYNTHETIC_MENTION, siteUrl: 'https://ops.example.invalid/' }, extra || {});
}
function row(id, ver, sub, no) {
  return { shipping_plan_id: id, plan_version: ver === undefined ? 1 : ver, submitted_at: sub === undefined ? '2026-11-27 08:00:00' : sub, shipping_plan_no: no === undefined ? 'WSP-' + id : no };
}
function digestOf(C, r) { return C.roundIdentity(r).digest; }

// The stamped snapshot the wrapper must hand in. revOf reads the revision from the stored JSON
// itself, not through the core, so a core that stops counting revisions is seen by the tests.
function revOf(raw) { try { const o = JSON.parse(raw); return o && Number.isInteger(o.sr) ? o.sr : 0; } catch (e) { return 0; } }
function S(raw, takenAt, rows) { return { takenAt: takenAt, stateRev: revOf(raw), rows: rows }; }
// A well-behaved caller: rows read at `now`, paired with the state it is about to decide on.
// Anything that is not a list (a failed read, a trap object) is passed through untouched.
function D(C, now, config, rows, raw, worker) { return C.decide(now, config, Array.isArray(rows) ? S(raw, now, rows) : rows, raw, worker); }
function taipeiStamp(ms) {
  const d = new Date(ms + 8 * 3600000);
  const p = function (n) { return (n < 10 ? '0' : '') + n; };
  return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate()) + ' ' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes()) + ':' + p(d.getUTCSeconds());
}
function many(n) { const out = []; for (let i = 0; i < n; i++) out.push(row('P' + ('0000' + i).slice(-4), 1, '2026-11-27 08:' + ('0' + (i % 60)).slice(-2) + ':00')); return out; }
function stateOf(C, store, mode) { const p = C.parseState(store.raw, mode || 'LIVE'); assert.equal(p.status, 'OK', 'stored state must parse: ' + p.reason); return p.state; }
function members(st) { return st.c.concat(st.a).slice().sort(); }

// The wrapper protocol, modelled without any service: decide -> store -> read back and confirm ->
// (only then) "send" -> store the outcome. `opts.outcome === 'CRASH'` = the worker died after the
// reservation and never stored an outcome.
function scan(C, store, now, config, rows, opts) {
  opts = opts || {};
  const d = D(C, now, config, rows, store.raw, opts.worker || 'w1');
  const out = { d: d, sent: false, msg: null, ao: null };
  if (d.store) {
    if (opts.storeFails) return out;
    store.raw = d.stateRaw;
  }
  if (!d.send) return out;
  if (!C.confirmStored(store.raw, d.reservation)) return out;
  out.sent = true;
  out.msg = C.buildMessage(d.summary, config);
  const outcome = opts.outcome === undefined ? { type: 'HTTP', status: 200 } : opts.outcome;
  if (outcome !== 'CRASH') {
    out.ao = C.applyOutcome(store.raw, d.reservation, outcome);
    if (out.ao.store && !opts.outcomeStoreFails) store.raw = out.ao.stateRaw;
  }
  return out;
}

function throwing(label) {
  return new Proxy({}, {
    get() { throw new Error(label + ' was read'); },
    has() { throw new Error(label + ' was read'); },
    ownKeys() { throw new Error(label + ' was read'); },
    getOwnPropertyDescriptor() { throw new Error(label + ' was read'); }
  });
}
function onlyMode(mode) {
  return new Proxy({ mode: mode }, { get(t, k) { if (k === 'mode') return t.mode; throw new Error('config.' + String(k) + ' was read'); } });
}
function mentions(text) { return text.split('<users/').length - 1; }

// ------------------------------------------------------------------ the cases (each takes a core)

const CASES = [];
function add(name, fn) { CASES.push({ name: name, fn: fn }); }

add('OFF / absent / unrecognised mode: nothing is sent, nothing is stored, nothing else is read', function (C) {
  const modes = [undefined, null, '', 'OFF', 'off', 'live', 'test', 'PROD', 'ON', 1, true];
  modes.forEach(function (m) {
    const d = D(C, T(0, 10), onlyMode(m), throwing('pending set'), throwing('state'), 'w1');
    assert.equal(d.action, 'OFF', 'mode ' + String(m));
    assert.equal(d.send, false); assert.equal(d.store, false); assert.equal(d.stateRaw, null); assert.equal(d.reservation, null);
  });
  [undefined, null, {}].forEach(function (c) {
    const d = D(C, T(0, 10), c, throwing('pending set'), throwing('state'), 'w1');
    assert.equal(d.action, 'OFF'); assert.equal(d.send, false); assert.equal(d.store, false);
  });
  assert.equal(C.buildMessage({ kind: 'N', mode: 'LIVE', pendingCount: 1, newCount: 1, plans: ['X'], listedTotal: 1 }, { mode: 'OFF' }).ok, false);
});

add('NOT_CONFIGURED: no webhook flag, no mention id, malformed mention id - never sends, never echoes', function (C) {
  const rows = throwing('pending set'), st = throwing('state');
  [false, undefined, null, 'true', 1, 'yes'].forEach(function (w) {
    const d = D(C, T(0, 9), cfg('LIVE', { webhookPresent: w }), rows, st, 'w1');
    assert.equal(d.action, 'NOT_CONFIGURED'); assert.equal(d.reason, 'WEBHOOK_MISSING'); assert.equal(d.send, false); assert.equal(d.store, false);
  });
  [undefined, null, '', 12345678901].forEach(function (id) {
    const d = D(C, T(0, 9), cfg('TEST', { mentionUserId: id }), rows, st, 'w1');
    assert.equal(d.action, 'NOT_CONFIGURED'); assert.equal(d.reason, 'MENTION_ID_MISSING'); assert.equal(d.send, false);
  });
  ['abc', '12 34567', 'users/1234567', '<users/all>', 'all', '1234', '1234567890123456789012345678901', '\uFF11\uFF12\uFF13\uFF14\uFF15\uFF16\uFF17', '123456\n', ' 1234567', '12345a'].forEach(function (id) {
    const c = cfg('LIVE', { mentionUserId: id });
    const d = D(C, T(0, 9), c, rows, st, 'w1');
    assert.equal(d.action, 'NOT_CONFIGURED', JSON.stringify(id)); assert.equal(d.reason, 'MENTION_ID_MALFORMED'); assert.equal(d.send, false); assert.equal(d.store, false);
    assert.equal(JSON.stringify(d).indexOf(id), -1, 'the refused id is not echoed');
    const m = C.buildMessage({ kind: 'N', mode: 'LIVE', pendingCount: 1, newCount: 1, plans: ['X'], listedTotal: 1 }, c);
    assert.equal(m.ok, false); assert.equal(m.text, '');
  });
  // The core never receives a webhook address. If a caller wrongly put one in the config object,
  // nothing the core returns carries it.
  const SENTINEL = 'SENTINEL-SECRET-VALUE-0000';
  const c2 = cfg('LIVE', { webhookUrl: SENTINEL, webhook: SENTINEL });
  const d2 = D(C, T(0, 12), c2, [row('A')], null, 'w1');
  assert.equal(d2.action, 'SEND_NEW');
  assert.equal(JSON.stringify(d2).indexOf(SENTINEL), -1);
  assert.equal(C.buildMessage(d2.summary, c2).text.indexOf(SENTINEL), -1);
  assert.equal(JSON.stringify(C.applyOutcome(d2.stateRaw, d2.reservation, { type: 'EXCEPTION', message: SENTINEL })).indexOf(SENTINEL), -1);
});

add('first new pending plan -> SEND_NEW; a reservation is stored before any send', function (C) {
  const s = { raw: null }, c = cfg();
  const d = D(C, T(0, 12), c, [row('A')], s.raw, 'w1');
  assert.equal(d.action, 'SEND_NEW'); assert.equal(d.send, true); assert.equal(d.store, true);
  assert.deepEqual({ kind: d.reservation.kind, at: d.reservation.at, mode: d.reservation.mode }, { kind: 'N', at: T(0, 12), mode: 'LIVE' });
  assert.equal(d.summary.pendingCount, 1); assert.equal(d.summary.newCount, 1); assert.deepEqual(d.summary.plans, ['WSP-A']);
  const st = C.parseState(d.stateRaw, 'LIVE').state;
  assert.equal(st.o, 'A', 'stored as attempting'); assert.equal(st.at, T(0, 12)); assert.deepEqual(st.c, []); assert.deepEqual(st.a, [digestOf(C, row('A'))]);
  assert.equal(C.confirmStored(null, d.reservation), false, 'not stored yet -> may not send');
  assert.equal(C.confirmStored(d.stateRaw, d.reservation), true);
});

add('second new plan 10 minutes later -> SKIP_COOLDOWN and it is NOT marked notified', function (C) {
  const s = { raw: null }, c = cfg();
  assert.equal(scan(C, s, T(0, 12), c, [row('A')]).sent, true);
  const before = s.raw;
  const r = scan(C, s, T(0, 12, 10), c, [row('A'), row('B', 1, '2026-11-27 12:09:00')]);
  assert.equal(r.d.action, 'SKIP_COOLDOWN'); assert.equal(r.sent, false); assert.equal(r.d.newCount, 1); assert.equal(r.d.pendingCount, 2);
  assert.equal(r.d.store, false); assert.equal(s.raw, before, 'state untouched');
  assert.equal(members(stateOf(C, s)).indexOf(digestOf(C, row('B', 1, '2026-11-27 12:09:00'))), -1);
});

add('boundary: 3 h minus 1 ms is still cooldown; EXACTLY 3 h sends one summary with everything accumulated', function (C) {
  const s = { raw: null }, c = cfg();
  const A = row('A'), B = row('B', 1, '2026-11-27 12:09:00'), D = row('D', 1, '2026-11-27 13:59:00');
  scan(C, s, T(0, 12), c, [A]);
  assert.equal(scan(C, s, T(0, 12, 10), c, [A, B]).d.action, 'SKIP_COOLDOWN');
  assert.equal(scan(C, s, T(0, 14), c, [A, B, D]).d.action, 'SKIP_COOLDOWN');
  const just = scan(C, s, T(0, 14, 59, 59, 999), c, [A, B, D]);
  assert.equal(just.d.action, 'SKIP_COOLDOWN'); assert.equal(just.sent, false); assert.equal(just.d.newCount, 2);
  const at = scan(C, s, T(0, 15, 0, 0, 0), c, [A, B, D]);
  assert.equal(at.d.action, 'SEND_NEW'); assert.equal(at.sent, true);
  assert.equal(at.d.summary.pendingCount, 3); assert.equal(at.d.summary.newCount, 2);
  assert.deepEqual(at.d.summary.plans, ['WSP-B', 'WSP-D'], 'only the accumulated new plans are listed');
  assert.equal(at.d.reservation.at - T(0, 12), C.COOLDOWN_MS);
  assert.deepEqual(members(stateOf(C, s)), [A, B, D].map(function (x) { return digestOf(C, x); }).sort());
});

add('nothing new after the cooldown -> SKIP_NO_NEW (an old plan is not re-announced every 3 h)', function (C) {
  const s = { raw: null }, c = cfg();
  scan(C, s, T(0, 12), c, [row('A')]);
  [T(0, 15), T(0, 18), T(0, 21), T(1, 0), T(1, 3), T(1, 6), T(1, 9, 59)].forEach(function (t) {
    const r = scan(C, s, t, c, [row('A')]);
    assert.equal(r.d.action, 'SKIP_NO_NEW'); assert.equal(r.sent, false); assert.equal(r.d.store, false);
  });
});

add('daily 10:00 with an old plan and a clear cooldown -> SEND_DAILY once; a second firing -> SKIP_DAILY_ALREADY_DONE', function (C) {
  const s = { raw: null }, c = cfg();
  scan(C, s, T(0, 14), c, [row('A')]);
  const d1 = scan(C, s, T(1, 10, 0, 0, 0), c, [row('A')]);
  assert.equal(d1.d.action, 'SEND_DAILY'); assert.equal(d1.sent, true);
  assert.equal(d1.d.summary.kind, 'D'); assert.equal(d1.d.summary.newCount, 0); assert.equal(d1.d.summary.pendingCount, 1);
  assert.ok(d1.msg.text.indexOf('Daily reminder') !== -1);
  assert.equal(stateOf(C, s).dd, '2026-11-28');
  [T(1, 10, 0, 0, 1), T(1, 10, 0, 30), T(1, 10, 20), T(1, 10, 59, 59, 999)].forEach(function (t) {
    const r = scan(C, s, t, c, [row('A')]);
    assert.equal(r.d.action, 'SKIP_DAILY_ALREADY_DONE'); assert.equal(r.sent, false);
  });
  assert.equal(scan(C, s, T(1, 13, 0), c, [row('A')]).d.action, 'SKIP_NO_NEW', 'and not again once the cooldown ends');
  assert.equal(scan(C, s, T(2, 10, 3), c, [row('A')]).d.action, 'SEND_DAILY', 'next day again');
});

add('sent at 09:00 -> the 10:00 daily is SKIP_DAILY_IN_COOLDOWN, not made up at 12:00/13:00; a NEW plan after cooldown IS sent as new', function (C) {
  const s = { raw: null }, c = cfg();
  const A = row('A'), B = row('B', 1, '2026-11-28 08:58:00'), E = row('E', 1, '2026-11-28 13:04:00');
  scan(C, s, T(0, 14), c, [A]);                                   // A is an old, already announced plan
  const nine = scan(C, s, T(1, 9), c, [A, B]);
  assert.equal(nine.d.action, 'SEND_NEW'); assert.deepEqual(nine.d.summary.plans, ['WSP-B']);
  [T(1, 10), T(1, 10, 30), T(1, 10, 59)].forEach(function (t) {
    const r = scan(C, s, t, c, [A, B]);
    assert.equal(r.d.action, 'SKIP_DAILY_IN_COOLDOWN'); assert.equal(r.sent, false);
  });
  [T(1, 11), T(1, 12), T(1, 12, 0, 0, 1), T(1, 13)].forEach(function (t) {
    const r = scan(C, s, t, c, [A, B]);
    assert.equal(r.d.action, 'SKIP_NO_NEW', 'no late daily'); assert.equal(r.sent, false);
  });
  assert.equal(stateOf(C, s).dd, '', 'no daily was recorded for that day');
  const fresh = scan(C, s, T(1, 13, 5), c, [A, B, E]);
  assert.equal(fresh.d.action, 'SEND_NEW'); assert.equal(fresh.d.summary.kind, 'N');
  assert.deepEqual(fresh.d.summary.plans, ['WSP-E']); assert.equal(fresh.d.summary.pendingCount, 3); assert.equal(fresh.d.summary.newCount, 1);
  assert.equal(scan(C, s, T(2, 10, 1), c, [A, B, E]).d.action, 'SEND_DAILY', 'the next day has its daily');
});

add('a skipped daily stays skipped inside the window too (sent 07:20; cooldown ends 10:20; 10:25 sends no daily)', function (C) {
  const s = { raw: null }, c = cfg();
  const A = row('A'), B = row('B', 1, '2026-11-28 07:19:00'), G = row('G', 1, '2026-11-28 10:29:00');
  scan(C, s, T(0, 14), c, [A]);
  assert.equal(scan(C, s, T(1, 7, 20), c, [A, B]).d.action, 'SEND_NEW');
  assert.equal(scan(C, s, T(1, 10, 0), c, [A, B]).d.action, 'SKIP_DAILY_IN_COOLDOWN');
  const late = scan(C, s, T(1, 10, 25), c, [A, B]);
  assert.equal(late.d.action, 'SKIP_DAILY_IN_COOLDOWN'); assert.equal(late.sent, false);
  const g = scan(C, s, T(1, 10, 30), c, [A, B, G]);
  assert.equal(g.d.action, 'SEND_NEW', 'a new plan after the cooldown is still announced'); assert.deepEqual(g.d.summary.plans, ['WSP-G']);
  assert.equal(stateOf(C, s).dd, '');
  // boundary of the same rule: a send at 07:00:00.000 leaves 10:00:00.000 clear
  const s2 = { raw: null };
  scan(C, s2, T(0, 14), c, [A]);
  assert.equal(scan(C, s2, T(1, 7, 0, 0, 0), c, [A, B]).d.action, 'SEND_NEW');
  assert.equal(scan(C, s2, T(1, 10, 0, 0, 0), c, [A, B]).d.action, 'SEND_DAILY');
  const s3 = { raw: null };
  scan(C, s3, T(0, 14), c, [A]);
  assert.equal(scan(C, s3, T(1, 7, 0, 0, 1), c, [A, B]).d.action, 'SEND_NEW');
  assert.equal(scan(C, s3, T(1, 10, 0, 0, 0), c, [A, B]).d.action, 'SKIP_DAILY_IN_COOLDOWN');
});

add('daily window edges: 09:59:59.999 no, 10:00:00.000 yes, 10:59 yes, 10:59:59.999 yes, 11:00:00.000 no, a late firing at 11:05 no', function (C) {
  const c = cfg(), A = row('A');
  function at(t) { const s = { raw: null }; scan(C, s, T(0, 14), c, [A]); return scan(C, s, t, c, [A]).d.action; }
  assert.equal(at(T(1, 9, 59, 59, 999)), 'SKIP_NO_NEW');
  assert.equal(at(T(1, 10, 0, 0, 0)), 'SEND_DAILY');
  assert.equal(at(T(1, 10, 0, 0, 1)), 'SEND_DAILY');
  assert.equal(at(T(1, 10, 59)), 'SEND_DAILY');
  assert.equal(at(T(1, 10, 59, 59, 999)), 'SEND_DAILY');
  assert.equal(at(T(1, 11, 0, 0, 0)), 'SKIP_NO_NEW');
  assert.equal(at(T(1, 11, 5)), 'SKIP_NO_NEW');
  assert.equal(at(T(1, 12)), 'SKIP_NO_NEW');
  assert.equal(at(T(1, 22)), 'SKIP_NO_NEW');
  assert.equal(C.inDailyWindow(T(1, 9, 59, 59, 999)), false);
  assert.equal(C.inDailyWindow(T(1, 10)), true);
  assert.equal(C.inDailyWindow(T(1, 10, 59, 59, 999)), true);
  assert.equal(C.inDailyWindow(T(1, 11)), false);
  assert.equal(C.dailyWindowStart(T(1, 0, 0)), T(1, 10)); assert.equal(C.dailyWindowStart(T(1, 23, 59, 59, 999)), T(1, 10));
  // 10:00 UTC is 18:00 Taipei: not the window. 02:00 UTC is.
  assert.equal(C.inDailyWindow(Date.UTC(2026, 10, 28, 10, 0, 0)), false);
  assert.equal(C.inDailyWindow(Date.UTC(2026, 10, 28, 2, 0, 0)), true);
});

add('crossing midnight Taipei while the UTC date differs', function (C) {
  const c = cfg(), A = row('A'), B = row('B', 1, '2026-11-27 23:40:00');
  assert.equal(C.taipeiDay(T(0, 23, 59, 59, 999)), '2026-11-27');
  assert.equal(C.taipeiDay(T(1, 0, 0, 0, 0)), '2026-11-28');
  assert.equal(new Date(T(1, 0, 0, 0, 0)).toISOString().slice(0, 10), '2026-11-27', 'UTC is still the previous date');
  assert.equal(C.taipeiDay(T(1, 7, 59, 59, 999)), '2026-11-28');
  assert.equal(new Date(T(1, 7, 59, 59, 999)).toISOString().slice(0, 10), '2026-11-27');
  assert.equal(C.taipeiDay(Date.UTC(2026, 11, 31, 16, 0, 0)), '2027-01-01', 'year end');
  assert.equal(C.taipeiDay(Date.UTC(2028, 1, 28, 16, 0, 0)), '2028-02-29', 'leap day');
  const s = { raw: null };
  assert.equal(scan(C, s, T(0, 10, 5), c, [A]).d.action, 'SEND_DAILY');
  assert.equal(stateOf(C, s).dd, '2026-11-27');
  assert.equal(scan(C, s, T(0, 23, 30), c, [A, B]).d.action, 'SEND_NEW');
  assert.equal(scan(C, s, T(1, 0, 10), c, [A, B, row('H', 1, '2026-11-28 00:05:00')]).d.action, 'SKIP_COOLDOWN', 'the cooldown does not reset at midnight');
  assert.equal(scan(C, s, T(1, 2, 29, 59, 999), c, [A, B, row('H', 1, '2026-11-28 00:05:00')]).d.action, 'SKIP_COOLDOWN');
  assert.equal(scan(C, s, T(1, 2, 30), c, [A, B, row('H', 1, '2026-11-28 00:05:00')]).d.action, 'SEND_NEW');
  const d = scan(C, s, T(1, 10, 2), c, [A, B, row('H', 1, '2026-11-28 00:05:00')]);
  assert.equal(d.d.action, 'SEND_DAILY', 'yesterday\'s daily does not count for today');
  assert.equal(stateOf(C, s).dd, '2026-11-28');
});

add('zero pending never sends - at any hour, with or without state - and keeps the cooldown and the daily mark', function (C) {
  const c = cfg();
  [T(0, 3), T(0, 10), T(0, 10, 30), T(0, 15), T(1, 10)].forEach(function (t) {
    const d = D(C, t, c, [], null, 'w1');
    assert.equal(d.action, 'SKIP_NOTHING_PENDING'); assert.equal(d.send, false); assert.equal(d.store, false); assert.equal(d.stateRaw, null);
  });
  const s = { raw: null };
  scan(C, s, T(0, 10, 1), c, [row('A'), row('B')]);                 // a daily, 2 plans
  const before = stateOf(C, s);
  [T(0, 10, 20), T(0, 12), T(0, 14), T(1, 10, 0)].forEach(function (t) {
    const r = scan(C, s, t, c, []);
    assert.equal(r.d.action, 'SKIP_NOTHING_PENDING'); assert.equal(r.sent, false);
    const now = stateOf(C, s);
    assert.equal(now.at, before.at); assert.equal(now.dd, before.dd); assert.equal(now.rid, before.rid); assert.equal(now.k, before.k); assert.equal(now.o, before.o);
    assert.deepEqual(now.c, [], 'only the rounds that left are forgotten');
  });
  const s2 = { raw: null };
  scan(C, s2, T(0, 12), c, [row('A')]);
  scan(C, s2, T(0, 12, 20), c, []);
  assert.equal(scan(C, s2, T(0, 12, 40), c, [row('Z', 1, '2026-11-27 12:39:00')]).d.action, 'SKIP_COOLDOWN', 'an empty scan did not clear the cooldown');
});

add('a plan approved between scans leaves the pending set and the next message', function (C) {
  const s = { raw: null }, c = cfg(), A = row('A'), B = row('B');
  scan(C, s, T(0, 12), c, [A, B]);
  const r = scan(C, s, T(0, 12, 30), c, [B]);
  assert.equal(r.d.action, 'SKIP_NO_NEW'); assert.equal(r.d.pendingCount, 1); assert.equal(r.d.store, true);
  assert.deepEqual(members(stateOf(C, s)), [digestOf(C, B)]);
  const d = scan(C, s, T(1, 10), c, [B]);
  assert.equal(d.d.action, 'SEND_DAILY'); assert.equal(d.d.summary.pendingCount, 1); assert.deepEqual(d.d.summary.plans, ['WSP-B']);
  assert.equal(d.msg.text.indexOf('WSP-A'), -1);
  assert.equal(scan(C, s, T(1, 10, 30), c, []).d.action, 'SKIP_NOTHING_PENDING', 'all handled');
});

add('reject -> resubmit is a new approval round (new identity), even when no scan saw it leave', function (C) {
  const c = cfg();
  const v1 = row('A', 1, '2026-11-27 11:59:00'), v2 = row('A', 2, '2026-11-27 12:20:00');
  assert.notEqual(digestOf(C, v1), digestOf(C, v2));
  const s = { raw: null };
  scan(C, s, T(0, 12), c, [v1]);
  const r = scan(C, s, T(0, 12, 30), c, [v2]);                       // rejected and resubmitted between two scans
  assert.equal(r.d.action, 'SKIP_COOLDOWN'); assert.equal(r.d.newCount, 1);
  const again = scan(C, s, T(0, 15), c, [v2]);
  assert.equal(again.d.action, 'SEND_NEW'); assert.equal(again.d.summary.newCount, 1);
  assert.deepEqual(members(stateOf(C, s)), [digestOf(C, v2)]);
  // with the rejection seen by a scan in between
  const s2 = { raw: null };
  scan(C, s2, T(0, 12), c, [v1]);
  assert.equal(scan(C, s2, T(0, 12, 10), c, []).d.action, 'SKIP_NOTHING_PENDING');
  assert.equal(scan(C, s2, T(0, 15), c, [v2]).d.action, 'SEND_NEW');
});

add('Shipment Draft cancelled, plan back in Pending: recognised from the pending set (same identity and changed identity)', function (C) {
  const c = cfg(), A = row('A', 1, '2026-11-27 11:59:00');
  // (a) What the real data gives: the cancel does not touch plan_version or submitted_at, so the
  //     identity is unchanged. A scan saw the plan leave Pending -> on return it is new again.
  const s = { raw: null };
  scan(C, s, T(0, 12), c, [A]);
  assert.equal(scan(C, s, T(0, 13), c, []).d.action, 'SKIP_NOTHING_PENDING');     // approved, now a Shipment Draft
  const back = scan(C, s, T(0, 13, 20), c, [A]);                                   // draft cancelled
  assert.equal(back.d.action, 'SKIP_COOLDOWN'); assert.equal(back.d.newCount, 1);
  assert.equal(scan(C, s, T(0, 15), c, [A]).d.action, 'SEND_NEW');
  // (b) Same identity, but approved AND cancelled between two scans: no scan saw it leave, so it
  //     cannot be told apart from a plan that simply stayed pending. Not announced as new; the
  //     daily scan covers it.
  const s2 = { raw: null };
  scan(C, s2, T(0, 12), c, [A]);
  assert.equal(scan(C, s2, T(0, 15, 30), c, [A]).d.action, 'SKIP_NO_NEW');
  assert.equal(scan(C, s2, T(1, 10), c, [A]).d.action, 'SEND_DAILY');
  // (c) Any change to any of the three identity parts is a new round.
  [row('A', 2, '2026-11-27 11:59:00'), row('A', 1, '2026-11-27 13:19:00'), row('A2', 1, '2026-11-27 11:59:00')].forEach(function (changed) {
    const s3 = { raw: null };
    scan(C, s3, T(0, 12), c, [A]);
    const r = scan(C, s3, T(0, 15), c, [changed]);
    assert.equal(r.d.action, 'SEND_NEW'); assert.equal(r.d.summary.newCount, 1);
  });
});

add('service restart: the decision depends only on the stored string', function (C) {
  const c = cfg(), s = { raw: null };
  scan(C, s, T(0, 12), c, [row('A')]);
  const copy = { raw: String(s.raw) };                               // "another process" with nothing in memory
  const C2 = load(SRC);
  assert.equal(scan(C2, copy, T(0, 12, 30), c, [row('A'), row('B')]).d.action, 'SKIP_COOLDOWN');
  assert.equal(scan(C2, copy, T(0, 15), c, [row('A'), row('B')]).d.action, 'SEND_NEW');
});

add('duplicate trigger firing: the same decide twice, with the reservation stored, is a skip the second time', function (C) {
  const c = cfg(), s = { raw: null }, rows = [row('A')];
  const first = scan(C, s, T(0, 12), c, rows, { outcome: 'CRASH' });   // reservation stored, outcome not yet
  assert.equal(first.sent, true);
  const second = scan(C, s, T(0, 12), c, rows, { worker: 'w2' });
  assert.equal(second.sent, false); assert.equal(second.d.action, 'SKIP_NO_NEW');
  const withNew = scan(C, s, T(0, 12), c, rows.concat([row('B')]), { worker: 'w3' });
  assert.equal(withNew.sent, false); assert.equal(withNew.d.action, 'SKIP_COOLDOWN');
  const s2 = { raw: null };
  scan(C, s2, T(0, 14), c, rows);
  assert.equal(scan(C, s2, T(1, 10, 0, 5), c, rows, { outcome: 'CRASH' }).d.action, 'SEND_DAILY');
  const dup = scan(C, s2, T(1, 10, 0, 5), c, rows, { worker: 'w2' });
  assert.equal(dup.d.action, 'SKIP_DAILY_ALREADY_DONE'); assert.equal(dup.sent, false);
});

add('two workers at once: both decide from the same state, only the one whose reservation is stored proceeds', function (C) {
  const c = cfg(), rows = [row('A')], basis = null;
  const store = { raw: basis };
  const a = D(C, T(0, 12), c, rows, basis, 'workerA');
  const b = D(C, T(0, 12), c, rows, basis, 'workerB');
  assert.equal(a.action, 'SEND_NEW'); assert.equal(b.action, 'SEND_NEW');
  assert.notEqual(a.reservation.rid, b.reservation.rid);
  // compare under the lock: A is first
  assert.equal(C.sameState(basis, store.raw), true);
  store.raw = a.stateRaw;
  assert.equal(C.confirmStored(store.raw, a.reservation), true);
  // B arrives: what is stored is no longer what it decided from -> it may not store, it re-decides
  assert.equal(C.sameState(basis, store.raw), false);
  assert.equal(C.confirmStored(store.raw, b.reservation), false);
  const b2 = D(C, T(0, 12), c, rows, store.raw, 'workerB');
  assert.equal(b2.send, false); assert.equal(b2.action, 'SKIP_NO_NEW');
  // R4: the snapshot B read was paired with the state BEFORE A's reservation. Presented against
  // the state that is stored now, it is refused outright.
  const bLate = C.decide(T(0, 12), c, { takenAt: T(0, 12), stateRev: 0, rows: rows }, store.raw, 'workerB');
  assert.equal(bLate.action, 'SNAPSHOT_STALE'); assert.equal(bLate.reason, 'STATE_REVISION_MISMATCH'); assert.equal(bLate.send, false); assert.equal(bLate.store, false);
  // Even a worker that skipped the comparison and overwrote: only ONE reservation reads back as stored.
  const store2 = { raw: null };
  store2.raw = a.stateRaw; store2.raw = b.stateRaw;
  assert.equal(C.confirmStored(store2.raw, a.reservation), false);
  assert.equal(C.confirmStored(store2.raw, b.reservation), true);
  assert.equal(C.sameState(undefined, null), true); assert.equal(C.sameState('', null), true);
  assert.equal(C.sameState('x', 'x'), true); assert.equal(C.sameState('x', 'y'), false); assert.equal(C.sameState(null, 'x'), false);
});

add('a state write that fails means no send (never send without a stored reservation)', function (C) {
  const c = cfg(), s = { raw: null };
  const r = scan(C, s, T(0, 12), c, [row('A')], { storeFails: true });
  assert.equal(r.d.action, 'SEND_NEW'); assert.equal(r.sent, false); assert.equal(s.raw, null);
  assert.equal(C.confirmStored(s.raw, r.d.reservation), false);
  assert.equal(C.confirmStored('', r.d.reservation), false);
  assert.equal(C.confirmStored('{', r.d.reservation), false);
  assert.equal(C.confirmStored(r.d.stateRaw, null), false);
  assert.equal(scan(C, s, T(0, 12, 10), c, [row('A')]).sent, true, 'the next scan simply tries again: nothing was sent or stored');
  const d = D(C, T(0, 12), c, [row('A')], null, 'bad id!');
  assert.equal(d.send, false); assert.equal(d.action, 'RESERVATION_ID_INVALID');
});

add('outcome classes: 2xx, 4xx, 429, 5xx, timeout, exception - the cooldown always stays; only a definite refusal is announced again', function (C) {
  const c = cfg();
  const A = row('A'), B = row('B', 1, '2026-11-27 12:05:00');
  const table = [
    [{ type: 'HTTP', status: 200 }, 'OK'], [{ type: 'HTTP', status: 204 }, 'OK'], [{ type: 'HTTP', status: 299 }, 'OK'],
    [{ type: 'HTTP', status: 199 }, 'UNK'], [{ type: 'HTTP', status: 300 }, 'UNK'],
    [{ type: 'HTTP', status: 400 }, 'REJ'], [{ type: 'HTTP', status: 401 }, 'REJ'], [{ type: 'HTTP', status: 403 }, 'REJ'], [{ type: 'HTTP', status: 404 }, 'REJ'], [{ type: 'HTTP', status: 499 }, 'REJ'],
    [{ type: 'HTTP', status: 429 }, 'RL'],
    [{ type: 'HTTP', status: 500 }, 'UNK'], [{ type: 'HTTP', status: 502 }, 'UNK'], [{ type: 'HTTP', status: 503 }, 'UNK'], [{ type: 'HTTP', status: 599 }, 'UNK'],
    [{ type: 'TIMEOUT' }, 'UNK'], [{ type: 'EXCEPTION' }, 'UNK'],
    [{ type: 'HTTP', status: 302 }, 'UNK'], [{ type: 'HTTP', status: 100 }, 'UNK'], [{ type: 'HTTP', status: 0 }, 'UNK'],
    [{ type: 'HTTP', status: '200' }, 'UNK'], [{ type: 'HTTP' }, 'UNK'], [{ status: 200 }, 'UNK'], [null, 'UNK'], ['200', 'UNK']
  ];
  table.forEach(function (pair) {
    const outcome = pair[0], cls = pair[1], label = JSON.stringify(outcome) + ' -> ' + cls;
    assert.equal(C.classifyOutcome(outcome), cls, label);
    const told = cls === 'OK' || cls === 'UNK';
    const s = { raw: null };
    const first = scan(C, s, T(0, 12), c, [A], { outcome: outcome });
    assert.equal(first.sent, true, label); assert.equal(first.ao.ok, true, label);
    assert.equal(first.ao.outcomeClass, cls, label); assert.equal(first.ao.counted, told, label);
    assert.equal(first.ao.nextSendNotBefore, T(0, 15), label);
    const st = stateOf(C, s);
    assert.equal(st.at, T(0, 12), label + ': the cooldown start is unchanged'); assert.equal(st.o, cls); assert.deepEqual(st.a, []);
    assert.deepEqual(st.c, told ? [digestOf(C, A)] : [], label);
    const soon = scan(C, s, T(0, 12, 10), c, [A, B]);
    assert.equal(soon.d.action, 'SKIP_COOLDOWN', label + ': no immediate resend'); assert.equal(soon.sent, false);
    assert.equal(soon.d.newCount, told ? 1 : 2, label);
    assert.equal(scan(C, s, T(0, 14, 59, 59, 999), c, [A, B]).sent, false, label);
    const later = scan(C, s, T(0, 15), c, [A, B]);
    assert.equal(later.d.action, 'SEND_NEW', label);
    assert.deepEqual(later.d.summary.plans, told ? ['WSP-B'] : ['WSP-A', 'WSP-B'], label);
    // without any new plan: a told round waits for the daily; a refused one is tried again as new
    const s2 = { raw: null };
    scan(C, s2, T(0, 12), c, [A], { outcome: outcome });
    assert.equal(scan(C, s2, T(0, 15), c, [A]).d.action, told ? 'SKIP_NO_NEW' : 'SEND_NEW', label);
  });
  // a refused DAILY is not attempted a second time that day
  const s3 = { raw: null };
  scan(C, s3, T(0, 14), c, [A]);
  assert.equal(scan(C, s3, T(1, 10), c, [A], { outcome: { type: 'HTTP', status: 403 } }).d.action, 'SEND_DAILY');
  assert.equal(scan(C, s3, T(1, 10, 30), c, [A]).d.action, 'SKIP_DAILY_ALREADY_DONE');
  assert.equal(scan(C, s3, T(1, 13), c, [A]).d.action, 'SKIP_NO_NEW');
  assert.equal(scan(C, s3, T(2, 10), c, [A]).d.action, 'SEND_DAILY');
});

// R6: a reservation that the caller gave up before making ANY HTTP call is its own class. It is
// not a Google refusal (no answer came back) and has no HTTP status. Like a refusal its plans
// stay un-notified; like every other outcome it keeps the cooldown that the reservation started.
add('NOT_SENT: a reservation given up before any HTTP call is class NS, not a refusal; un-notified, cooldown from the reservation kept', function (C) {
  const c = cfg();
  const A = row('A'), B = row('B', 1, '2026-11-27 12:05:00');
  assert.equal(C.classifyOutcome({ type: 'NOT_SENT' }), 'NS');
  assert.equal(C.classifyOutcome({ type: 'NOT_SENT', status: 0 }), 'NS');
  // contradictory evidence (a status other than 0 with "not sent") is not proof: unknown
  [{ type: 'NOT_SENT', status: 400 }, { type: 'NOT_SENT', status: 200 }, { type: 'NOT_SENT', status: '0' }, { type: 'NOT_SENT', status: null }, { type: 'not_sent' }, { type: 'ABANDONED' }].forEach(function (o) {
    assert.equal(C.classifyOutcome(o), 'UNK', JSON.stringify(o));
  });
  const s = { raw: null };
  const first = scan(C, s, T(0, 12), c, [A], { outcome: { type: 'NOT_SENT' } });
  assert.equal(first.ao.ok, true); assert.equal(first.ao.outcomeClass, 'NS'); assert.equal(first.ao.counted, false);
  assert.equal(first.ao.nextSendNotBefore, T(0, 15), 'the cooldown runs from the reservation: not exempted');
  let st = stateOf(C, s);
  assert.equal(st.o, 'NS'); assert.notEqual(st.o, 'REJ', 'never stored as a Google refusal');
  assert.equal(st.at, T(0, 12), 'the cooldown start is unchanged'); assert.deepEqual(st.c, []); assert.deepEqual(st.a, []); assert.equal(st.ha, 0);
  assert.equal(C.diagnoseState(s.raw, 'LIVE').outcome, 'NS');
  // a second outcome for the same reservation is refused
  assert.equal(C.applyOutcome(s.raw, first.d.reservation, { type: 'HTTP', status: 200 }).code, 'ALREADY_SETTLED');
  // inside the cooldown nothing; after it both plans are new (A was never told)
  const soon = scan(C, s, T(0, 12, 10), c, [A, B]);
  assert.equal(soon.d.action, 'SKIP_COOLDOWN'); assert.equal(soon.d.newCount, 2);
  assert.equal(scan(C, s, T(0, 14, 59, 59, 999), c, [A, B]).sent, false);
  const later = scan(C, s, T(0, 15), c, [A, B]);
  assert.equal(later.d.action, 'SEND_NEW'); assert.deepEqual(later.d.summary.plans, ['WSP-A', 'WSP-B']);
  // the state is not rolled back to what it was before the reservation
  const s2 = { raw: null };
  scan(C, s2, T(0, 12), c, [A]);
  const before = s2.raw;
  const second = scan(C, s2, T(0, 15), c, [A, B], { outcome: { type: 'NOT_SENT' } });
  assert.equal(second.d.action, 'SEND_NEW'); assert.notEqual(s2.raw, before);
  st = stateOf(C, s2);
  assert.equal(st.at, T(0, 15)); assert.equal(st.o, 'NS'); assert.deepEqual(st.c, [digestOf(C, A)], 'what an earlier message told stays told');
  assert.equal(scan(C, s2, T(0, 16), c, [A, B]).d.action, 'SKIP_COOLDOWN');
  // a daily given up before sending: dd stays, so it is not attempted a second time that day (no catch-up)
  const s3 = { raw: null };
  scan(C, s3, T(0, 14), c, [A]);
  assert.equal(scan(C, s3, T(1, 10), c, [A], { outcome: { type: 'NOT_SENT' } }).d.action, 'SEND_DAILY');
  assert.equal(stateOf(C, s3).o, 'NS');
  assert.equal(scan(C, s3, T(1, 10, 30), c, [A]).d.action, 'SKIP_DAILY_ALREADY_DONE');
  assert.equal(scan(C, s3, T(1, 13), c, [A]).d.action, 'SKIP_NO_NEW', 'A was told by the earlier message; a daily not sent does not make it new');
  assert.equal(scan(C, s3, T(2, 10), c, [A]).d.action, 'SEND_DAILY');
  // over capacity: a not-sent message proposes no watermark that survives
  const s4 = { raw: null }, big = many(C.COVERED_CAP + 3);
  const over = scan(C, s4, T(0, 12), c, big, { outcome: { type: 'NOT_SENT' } });
  assert.equal(over.d.send, true); st = stateOf(C, s4);
  assert.equal(st.o, 'NS'); assert.equal(st.hw, 0); assert.equal(st.ha, 0); assert.equal(st.c.length, 0);
});

add('applyOutcome refuses a reservation that is not the stored one, a second outcome, and an unreadable state', function (C) {
  const c = cfg(), s = { raw: null };
  const d = D(C, T(0, 12), c, [row('A')], null, 'w1');
  s.raw = d.stateRaw;
  const other = { rid: d.reservation.rid.replace(/w1$/, 'w9'), at: d.reservation.at, kind: 'N', mode: 'LIVE' };
  assert.equal(C.applyOutcome(s.raw, other, { type: 'HTTP', status: 200 }).code, 'RESERVATION_NOT_CURRENT');
  assert.equal(C.applyOutcome(s.raw, { rid: d.reservation.rid, at: d.reservation.at + 1, kind: 'N', mode: 'LIVE' }, { type: 'HTTP', status: 200 }).code, 'RESERVATION_NOT_CURRENT');
  assert.equal(C.applyOutcome(s.raw, { rid: d.reservation.rid, at: d.reservation.at, kind: 'N', mode: 'TEST' }, { type: 'HTTP', status: 200 }).code, 'STATE_UNREADABLE');
  assert.equal(C.applyOutcome(null, d.reservation, { type: 'HTTP', status: 200 }).code, 'STATE_ABSENT');
  assert.equal(C.applyOutcome('{', d.reservation, { type: 'HTTP', status: 200 }).code, 'STATE_UNREADABLE');
  assert.equal(C.applyOutcome(s.raw, null, { type: 'HTTP', status: 200 }).code, 'RESERVATION_MISSING');
  const ok = C.applyOutcome(s.raw, d.reservation, { type: 'HTTP', status: 400 });
  assert.equal(ok.ok, true); s.raw = ok.stateRaw;
  const twice = C.applyOutcome(s.raw, d.reservation, { type: 'HTTP', status: 200 });
  assert.equal(twice.ok, false); assert.equal(twice.code, 'ALREADY_SETTLED'); assert.equal(twice.store, false);
  [other, null].forEach(function (r) { assert.equal(C.applyOutcome(s.raw, r, { type: 'HTTP', status: 200 }).store, false); });
});

add('stale "attempting" reservation: no automatic resend; it is settled as unknown and the cooldown runs from the attempt', function (C) {
  const c = cfg(), A = row('A'), B = row('B', 1, '2026-11-27 12:30:00'), s = { raw: null };
  const first = scan(C, s, T(0, 12), c, [A], { outcome: 'CRASH' });
  assert.equal(first.sent, true); assert.equal(stateOf(C, s).o, 'A');
  const young = scan(C, s, T(0, 12, 5), c, [A]);
  assert.equal(young.d.action, 'SKIP_NO_NEW'); assert.equal(young.d.store, false); assert.equal(stateOf(C, s).o, 'A');
  assert.equal(scan(C, s, T(0, 12, 14, 59, 999), c, [A]).d.store, false);
  const settled = scan(C, s, T(0, 12, 15), c, [A]);
  assert.equal(settled.d.action, 'SKIP_NO_NEW'); assert.equal(settled.sent, false); assert.equal(settled.d.store, true);
  let st = stateOf(C, s);
  assert.equal(st.o, 'UNK'); assert.deepEqual(st.a, []); assert.deepEqual(st.c, [digestOf(C, A)]); assert.equal(st.at, T(0, 12));
  const late = C.applyOutcome(s.raw, first.d.reservation, { type: 'HTTP', status: 400 });
  assert.equal(late.ok, false); assert.equal(late.code, 'ALREADY_SETTLED');
  assert.equal(scan(C, s, T(0, 12, 40), c, [A, B]).d.action, 'SKIP_COOLDOWN');
  assert.equal(scan(C, s, T(0, 14, 59, 59, 999), c, [A, B]).sent, false);
  const next = scan(C, s, T(0, 15), c, [A, B]);
  assert.equal(next.d.action, 'SEND_NEW'); assert.deepEqual(next.d.summary.plans, ['WSP-B'], 'the unknown attempt is not repeated');
  // no new plan: nothing until the next day's daily
  const s2 = { raw: null };
  scan(C, s2, T(0, 12), c, [A], { outcome: 'CRASH' });
  [T(0, 15), T(0, 18), T(1, 9)].forEach(function (t) { assert.equal(scan(C, s2, t, c, [A]).sent, false); });
  assert.equal(scan(C, s2, T(1, 10), c, [A]).d.action, 'SEND_DAILY');
  // an outcome whose write failed is the same case
  const s3 = { raw: null };
  scan(C, s3, T(0, 12), c, [A], { outcome: { type: 'HTTP', status: 429 }, outcomeStoreFails: true });
  assert.equal(stateOf(C, s3).o, 'A');
  assert.equal(scan(C, s3, T(0, 15), c, [A]).d.action, 'SKIP_NO_NEW');
  // a stale attempt that was the daily still counts as that day's daily
  const s4 = { raw: null };
  scan(C, s4, T(0, 14), c, [A]);
  scan(C, s4, T(1, 10), c, [A], { outcome: 'CRASH' });
  assert.equal(scan(C, s4, T(1, 10, 40), c, [A]).d.action, 'SKIP_DAILY_ALREADY_DONE');
});

add('state corrupt / truncated / oversized / wrong shape -> STATE_UNREADABLE: no send, no overwrite', function (C) {
  const c = cfg(), rows = [row('A')];
  const good = D(C, T(0, 12), c, rows, null, 'w1').stateRaw;
  const obj = JSON.parse(good);
  function variant(change) { const o = JSON.parse(good); change(o); return JSON.stringify(o); }
  const bad = [
    ['{', 'NOT_JSON'], [good.slice(0, Math.floor(good.length / 2)), 'NOT_JSON'], [good.slice(0, good.length - 1), 'NOT_JSON'],
    ['null', 'NOT_AN_OBJECT'], ['[]', 'NOT_AN_OBJECT'], ['"x"', 'NOT_AN_OBJECT'], ['7', 'NOT_AN_OBJECT'], ['{}', 'FIELDS'], ['SENT', 'NOT_JSON'], ['true', 'NOT_AN_OBJECT'],
    [variant(function (o) { o.extra = 1; }), 'FIELDS'], [variant(function (o) { delete o.dd; }), 'FIELDS'], [variant(function (o) { delete o.c; }), 'FIELDS'],
    [variant(function (o) { o.v = 1; }), 'VERSION'], [variant(function (o) { o.v = 3; }), 'VERSION'], [variant(function (o) { o.m = 'PROD'; }), 'MODE_FIELD'],
    // the R3 layout (ovf, no sr / sn / hw / ha) is not read as an R4 state
    [variant(function (o) { delete o.sr; delete o.sn; delete o.hw; delete o.ha; o.ovf = 0; o.v = 1; }), 'FIELDS'],
    [variant(function (o) { o.at = -1; }), 'STAMP'], [variant(function (o) { o.at = 0; }), 'STAMP'], [variant(function (o) { o.at = 1.5; }), 'STAMP'], [variant(function (o) { o.at = String(o.at); }), 'STAMP'], [variant(function (o) { o.at = null; }), 'STAMP'],
    [variant(function (o) { o.k = 'X'; }), 'KIND'], [variant(function (o) { o.o = 'SENT'; }), 'OUTCOME'],
    [variant(function (o) { o.rid = ''; }), 'RESERVATION_ID'], [variant(function (o) { o.rid = 'a b'; }), 'RESERVATION_ID'], [variant(function (o) { o.rid = 5; }), 'RESERVATION_ID'],
    [variant(function (o) { o.dd = '27/11/2026'; }), 'DAILY_DAY'], [variant(function (o) { o.dd = '2026-11-29'; }), 'DAILY_DAY'], [variant(function (o) { o.dd = null; }), 'DAILY_DAY'],
    [variant(function (o) { o.c = 'x'; }), 'SETS'], [variant(function (o) { o.a = null; }), 'SETS'],
    [variant(function (o) { o.c = ['zz']; }), 'SET_MEMBER'], [variant(function (o) { o.c = [7]; }), 'SET_MEMBER'], [variant(function (o) { o.c = ['ABCDEF01234$']; }), 'SET_MEMBER'],
    [variant(function (o) { o.c = ['ABCDEF0123456']; }), 'SET_MEMBER'], [variant(function (o) { o.c = ['3fa9c1d2e4b']; }), 'SET_MEMBER'],
    [variant(function (o) { o.c = [o.a[0]]; }), 'SET_DUPLICATE'],
    [variant(function (o) { o.o = 'OK'; }), 'SETS'],
    [variant(function (o) { o.sr = 0; }), 'REVISION'], [variant(function (o) { o.sr = 1.5; }), 'REVISION'], [variant(function (o) { o.sr = '1'; }), 'REVISION'], [variant(function (o) { o.sr = null; }), 'REVISION'],
    [variant(function (o) { o.sn = 0; }), 'SNAPSHOT_STAMP'], [variant(function (o) { o.sn = '1'; }), 'SNAPSHOT_STAMP'], [variant(function (o) { o.sn = o.at - C.SNAPSHOT_MAX_AGE_MS - 1; }), 'SNAPSHOT_STAMP'],
    [variant(function (o) { o.hw = -1; }), 'WATERMARK'], [variant(function (o) { o.hw = o.at + 1; }), 'WATERMARK'], [variant(function (o) { o.hw = true; }), 'WATERMARK'],
    [variant(function (o) { o.ha = o.at + 1; }), 'WATERMARK'], [variant(function (o) { o.ha = null; }), 'WATERMARK'],
    [variant(function (o) { o.a = []; o.o = 'UNK'; o.ha = o.at; }), 'WATERMARK'],
    [good + new Array(C.MAX_STATE_CHARS).join(' '), 'OVERSIZED'],
    [obj, 'NOT_A_STRING'], [12345, 'NOT_A_STRING'], [true, 'NOT_A_STRING'], [[good], 'NOT_A_STRING']
  ];
  bad.forEach(function (pair, i) {
    const p = C.parseState(pair[0], 'LIVE');
    assert.equal(p.status, 'UNREADABLE', 'variant ' + i); assert.equal(p.reason, pair[1], 'variant ' + i); assert.equal(p.state, null);
    [T(0, 12, 10), T(0, 16), T(1, 10)].forEach(function (t) {
      const d = D(C, t, c, rows.concat([row('B')]), pair[0], 'w1');
      assert.equal(d.action, 'STATE_UNREADABLE', 'variant ' + i); assert.equal(d.send, false); assert.equal(d.store, false); assert.equal(d.stateRaw, null);
    });
  });
  const over = variant(function (o) { o.c = []; for (let i = 0; i < C.COVERED_CAP; i++) o.c.push(('00000000000' + i.toString(16)).slice(-12)); });
  assert.equal(C.parseState(over, 'LIVE').reason, 'SET_OVER_CAP', 'cap + 1 members is refused');
  // a stamp from the future (beyond a 5-minute tolerance) is not trusted either
  const fut = D(C, T(0, 11), c, rows, good, 'w1');
  assert.equal(fut.action, 'STATE_UNREADABLE'); assert.equal(fut.reason, 'STAMP_IN_FUTURE'); assert.equal(fut.send, false);
  const futSnap = variant(function (o) { o.sn = o.at + 6 * MIN; });
  const fs2 = D(C, T(0, 12, 0, 30), c, rows, futSnap, 'w1');
  assert.equal(fs2.action, 'STATE_UNREADABLE'); assert.equal(fs2.reason, 'SNAPSHOT_STAMP_IN_FUTURE'); assert.equal(fs2.send, false); assert.equal(fs2.store, false);
  // R4: a clock a few minutes BEHIND the stored stamps is not a broken state, but its snapshot is
  // older than the last one applied, so that scan does nothing (R3 treated it as plain cooldown).
  const behind = D(C, T(0, 11, 57), c, rows.concat([row('B')]), good, 'w1');
  assert.equal(behind.action, 'SNAPSHOT_STALE'); assert.equal(behind.reason, 'OLDER_THAN_APPLIED'); assert.equal(behind.send, false); assert.equal(behind.store, false);
});

add('unreadable state is never reset by the core: every later scan refuses too, whatever the pending set or the hour', function (C) {
  const c = cfg();
  ['{', 'SENT', '{"v":2}', '[]'].forEach(function (raw) {
    const s = { raw: raw };
    for (let day = 0; day < 4; day++) {
      [T(day, 0, 5), T(day, 9), T(day, 10), T(day, 10, 30), T(day, 13), T(day, 23)].forEach(function (t) {
        [[], [row('A')], many(C.COVERED_CAP + 5)].forEach(function (rows) {
          const r = scan(C, s, t, c, rows);
          assert.equal(r.d.action, 'STATE_UNREADABLE'); assert.equal(r.sent, false); assert.equal(r.d.store, false); assert.equal(r.d.stateRaw, null);
        });
      });
    }
    assert.equal(s.raw, raw, 'the unreadable value is still exactly what was stored');
    assert.equal(C.applyOutcome(raw, { rid: 'x-y', at: 1, kind: 'N', mode: 'LIVE' }, { type: 'HTTP', status: 200 }).store, false);
  });
});

add('diagnoseState describes an unreadable value without its content (no digest, no reservation id, no stamp)', function (C) {
  const c = cfg(), s = { raw: null };
  scan(C, s, T(0, 12), c, [row('A'), row('B')]);
  const good = s.raw, st = JSON.parse(good);
  const ok = C.diagnoseState(good, 'LIVE');
  assert.equal(ok.status, 'OK'); assert.equal(ok.json, true); assert.equal(ok.setSizes, '2+0'); assert.equal(ok.version, '2'); assert.equal(ok.modeField, 'LIVE');
  assert.equal(ok.kind, 'N'); assert.equal(ok.outcome, 'OK'); assert.equal(ok.stampDay, '2026-11-27'); assert.equal(ok.length, good.length);
  assert.deepEqual(ok.missingFields, []); assert.equal(ok.unknownFieldCount, 0);
  const SECRET = 'SENTINEL-PRIVATE-0000';
  const samples = [
    good.slice(0, good.length - 7), good.replace('"v":2', '"v":9'), JSON.stringify(Object.assign({}, st, { extra: SECRET })),
    JSON.stringify(Object.assign({}, st, { rid: SECRET })), JSON.stringify({ note: SECRET }), SECRET, '{"c":["' + SECRET + '"]}',
    JSON.stringify(Object.assign({}, st, { m: SECRET, k: SECRET, o: SECRET, dd: SECRET, at: SECRET, v: SECRET })), good + new Array(5 * C.MAX_STATE_CHARS).join('x')
  ];
  samples.forEach(function (raw, i) {
    const dg = C.diagnoseState(raw, 'LIVE'), text = JSON.stringify(dg);
    assert.equal(dg.status, 'UNREADABLE', 'sample ' + i); assert.ok(dg.reason !== '', 'sample ' + i);
    assert.equal(text.indexOf(SECRET), -1, 'sample ' + i + ': content is not echoed');
    assert.equal(text.indexOf(st.rid), -1, 'sample ' + i + ': no reservation id');
    st.c.forEach(function (dgst) { assert.equal(text.indexOf(dgst), -1, 'sample ' + i + ': no round digest'); });
    assert.equal(text.indexOf(String(st.at)), -1, 'sample ' + i + ': no stamp');
    assert.equal(dg.length, raw.length); assert.ok(/^[A-Za-z0-9_-]{12}$/.test(dg.fingerprint));
    assert.equal(dg.fingerprint, crypto.createHash('sha256').update(raw, 'utf8').digest('base64url').slice(0, 12), 'the fingerprint lets two people confirm they hold the same value');
  });
  assert.equal(C.diagnoseState(samples[2], 'LIVE').unknownFieldCount, 1);
  assert.deepEqual(C.diagnoseState('{"v":2}', 'LIVE').knownFields, ['v']); assert.equal(C.diagnoseState('{"v":2}', 'LIVE').missingFields.length, 12);
  assert.equal(C.diagnoseState(good, 'TEST').reason, 'WRONG_MODE');
  [null, undefined, '', 5, {}, [good]].forEach(function (raw) { const dg = C.diagnoseState(raw, 'LIVE'); assert.equal(dg.fingerprint, ''); assert.equal(dg.json, false); });
  assert.equal(C.diagnoseState(null, 'LIVE').status, 'ABSENT');
});

add('recoveryState (approved manual restore): readable again, and the "a message may have gone out" risk is kept', function (C) {
  const c = cfg(), A = row('A', 1, '2026-11-26 09:00:00'), B = row('B', 1, '2026-11-27 13:30:00');
  // restored at 13:00 - after today's window
  const rec = C.recoveryState(T(0, 13), 'LIVE', 'RESTORE1');
  assert.equal(rec.ok, true); assert.equal(rec.nextSendNotBefore, T(0, 16));
  const st = C.parseState(rec.raw, 'LIVE').state;
  assert.equal(st.at, T(0, 13)); assert.equal(st.o, 'UNK', 'unknown - neither "sent" nor "not sent"'); assert.equal(st.dd, '2026-11-27', 'today\'s daily may have happened');
  assert.deepEqual(st.c, [], 'which plans were told is lost and is not invented'); assert.deepEqual(st.a, []); assert.equal(st.hw, 0);
  assert.equal(C.parseState(rec.raw, 'TEST').status, 'UNREADABLE');
  const s = { raw: rec.raw };
  [T(0, 13, 0, 0, 1), T(0, 13, 10), T(0, 15, 59, 59, 999)].forEach(function (t) {
    const r = scan(C, s, t, c, [A, B]);
    assert.equal(r.d.action, 'SKIP_COOLDOWN', 'a full cooldown from the restore'); assert.equal(r.sent, false);
  });
  const after = scan(C, s, T(0, 16), c, [A, B]);
  assert.equal(after.d.action, 'SEND_NEW'); assert.equal(after.d.summary.newCount, 2, 'one summary of everything pending, as on first switch-on');
  assert.equal(scan(C, s, T(0, 19), c, [A, B]).d.action, 'SKIP_NO_NEW', 'and old plans are not repeated after that');
  // restored inside the window: no daily that day; the next day has one
  const s2 = { raw: C.recoveryState(T(1, 10, 20), 'LIVE', 'RESTORE2').raw };
  assert.equal(scan(C, s2, T(1, 10, 30), c, [A]).d.action, 'SKIP_DAILY_ALREADY_DONE');
  assert.equal(scan(C, s2, T(2, 10, 0), c, [A]).d.action, 'SEND_DAILY');
  // restored before the window: the daily is not marked done, and the cooldown rule decides it
  const early = C.parseState(C.recoveryState(T(1, 6), 'LIVE', 'RESTORE3').raw, 'LIVE').state;
  assert.equal(early.dd, '');
  const s3 = { raw: C.recoveryState(T(1, 6), 'LIVE', 'RESTORE3').raw };
  assert.equal(scan(C, s3, T(1, 10), c, [A]).d.action, 'SEND_DAILY', '06:00 + 3 h is before 10:00');
  const s4 = { raw: C.recoveryState(T(1, 8), 'LIVE', 'RESTORE4').raw };
  assert.equal(scan(C, s4, T(1, 10), c, [A]).d.action, 'SKIP_DAILY_IN_COOLDOWN');
  // it is a procedure step with checked inputs, not a default
  assert.equal(C.recoveryState(T(0, 13), 'OFF', 'X').ok, false); assert.equal(C.recoveryState(T(0, 13), undefined, 'X').ok, false);
  assert.equal(C.recoveryState(NaN, 'LIVE', 'X').ok, false); assert.equal(C.recoveryState(T(0, 13), 'LIVE', '').ok, false); assert.equal(C.recoveryState(T(0, 13), 'LIVE', 'a b').ok, false);
});

add('"no record" is never read as SENT: absent, null and empty state all mean nothing was notified', function (C) {
  const c = cfg();
  [null, undefined, ''].forEach(function (raw) {
    assert.equal(C.parseState(raw, 'LIVE').status, 'ABSENT');
    const d = D(C, T(0, 15), c, [row('A'), row('B')], raw, 'w1');
    assert.equal(d.action, 'SEND_NEW'); assert.equal(d.summary.newCount, 2);
  });
});

add('TEST and LIVE state are separate: neither mode reads the other one\'s state', function (C) {
  const live = cfg('LIVE'), tst = cfg('TEST'), rows = [row('A')];
  const sLive = { raw: null }, sTest = { raw: null };
  assert.equal(scan(C, sTest, T(0, 12), tst, rows).sent, true);
  assert.equal(stateOf(C, sTest, 'TEST').m, 'TEST');
  // LIVE handed the TEST string (a wiring mistake): refused, not adopted
  const wrong = D(C, T(0, 12, 10), live, rows, sTest.raw, 'w1');
  assert.equal(wrong.action, 'STATE_UNREADABLE'); assert.equal(wrong.reason, 'WRONG_MODE'); assert.equal(wrong.send, false); assert.equal(wrong.store, false);
  assert.equal(C.parseState(sTest.raw, 'LIVE').reason, 'WRONG_MODE');
  // LIVE with its own (empty) state is not held back by TEST's cooldown
  const l = scan(C, sLive, T(0, 12, 10), live, rows);
  assert.equal(l.d.action, 'SEND_NEW'); assert.equal(l.sent, true);
  const back = D(C, T(0, 12, 20), tst, rows, sLive.raw, 'w1');
  assert.equal(back.action, 'STATE_UNREADABLE'); assert.equal(back.reason, 'WRONG_MODE');
  assert.equal(C.confirmStored(sLive.raw, { rid: stateOf(C, sLive).rid, at: stateOf(C, sLive).at, mode: 'TEST' }), false);
  assert.ok(l.msg.text.indexOf('[TEST') === -1);
  assert.ok(C.buildMessage(D(C, T(0, 16), tst, rows.concat([row('B')]), sTest.raw, 'w1').summary, tst).text.indexOf('[TEST - not a real approval request]') === 0);
  assert.equal(C.buildMessage(l.d.summary, tst).ok, false, 'a LIVE summary is not rendered under a TEST configuration');
});

// CORRECTED ORACLE. The R3 case here was named "... beyond the cap the extra rounds are announced
// again, never dropped" and asserted SEND_NEW at 15:00 for 201 unchanged plans. The review of
// 2026-11-30 found that this is the wrong policy: an old plan gets the daily reminder only.
add('over capacity (corrected oracle): 201 unchanged pending plans are NOT announced as new at 15:00, 18:00, ... - only the daily counts them', function (C) {
  const c = cfg(), cap = C.COVERED_CAP;
  // exactly at the capacity: everything remembered one by one, health OK
  const s = { raw: null };
  const full = scan(C, s, T(0, 12), c, many(cap));
  assert.equal(full.d.action, 'SEND_NEW'); assert.equal(full.d.health, 'OK'); assert.equal(full.d.degraded, null); assert.equal(full.d.summary.degraded, false);
  let st = stateOf(C, s);
  assert.equal(st.c.length, cap); assert.equal(st.hw, 0); assert.equal(st.ha, 0); assert.ok(s.raw.length <= C.MAX_STATE_CHARS);
  const quiet = scan(C, s, T(0, 15), c, many(cap));
  assert.equal(quiet.d.action, 'SKIP_NO_NEW'); assert.equal(quiet.d.health, 'OK');
  // capacity + 1: the reviewer's probe
  const s1 = { raw: null }, rows = many(cap + 1);
  const one = scan(C, s1, T(0, 12), c, rows);
  assert.equal(one.d.action, 'SEND_NEW'); assert.equal(one.d.summary.pendingCount, cap + 1); assert.equal(one.d.summary.newCount, cap + 1);
  assert.equal(one.d.health, 'DEGRADED', 'the condition is reported, not hidden'); assert.equal(one.d.summary.degraded, true);
  assert.deepEqual(one.d.degraded, { reason: 'PENDING_OVER_CAPACITY', capacity: cap, remembered: cap, judgedByWatermark: 1, assumedTold: 0, undated: 0 });
  assert.ok(one.msg.text.indexOf('Note: more than ' + cap + ' plans are pending') !== -1, 'the approver is told too');
  st = stateOf(C, s1);
  assert.equal(st.c.length, cap, 'the set is bounded'); assert.equal(st.hw, T(0, 12), 'the accepted message left its snapshot time as the watermark'); assert.equal(st.ha, 0);
  assert.ok(s1.raw.length <= C.MAX_STATE_CHARS);
  const frozen = s1.raw;
  [T(0, 13), T(0, 15), T(0, 15, 0, 0, 1), T(0, 18), T(0, 21), T(1, 0), T(1, 3), T(1, 6), T(1, 9, 59)].forEach(function (t) {
    const r = scan(C, s1, t, c, rows);
    assert.equal(r.d.action, 'SKIP_NO_NEW', 'an already counted old plan is never re-sent as new'); assert.equal(r.sent, false);
    assert.equal(r.d.newCount, 0); assert.equal(r.d.health, 'DEGRADED'); assert.equal(r.d.degraded.assumedTold, 1); assert.equal(r.d.degraded.remembered, cap);
    assert.equal(r.d.store, false, 'and the steady condition costs no write');
  });
  assert.equal(s1.raw, frozen);
  const daily = scan(C, s1, T(1, 10), c, rows);
  assert.equal(daily.d.action, 'SEND_DAILY', 'the daily reminder still covers every pending plan'); assert.equal(daily.d.summary.pendingCount, cap + 1); assert.equal(daily.d.health, 'DEGRADED');
  assert.equal(scan(C, s1, T(1, 13), c, rows).d.action, 'SKIP_NO_NEW');
  // far beyond the capacity, several cooldowns
  const s2 = { raw: null }, big = many(cap + 50);
  scan(C, s2, T(0, 12), c, big);
  [T(0, 15), T(0, 18), T(0, 21)].forEach(function (t) {
    const r = scan(C, s2, t, c, big);
    assert.equal(r.d.action, 'SKIP_NO_NEW'); assert.equal(r.d.degraded.assumedTold, 50); assert.equal(r.d.degraded.judgedByWatermark, 50);
  });
  assert.equal(stateOf(C, s2).c.length, cap); assert.ok(s2.raw.length <= C.MAX_STATE_CHARS);
});

add('over capacity: a plan SUBMITTED after the last notice is still announced as new, alone, once', function (C) {
  const c = cfg(), cap = C.COVERED_CAP, rows = many(cap + 1), s = { raw: null };
  scan(C, s, T(0, 12), c, rows);
  const N1 = row('N1', 1, '2026-11-27 13:00:00', 'WSP-NEW-1');
  const wait = scan(C, s, T(0, 13, 5), c, rows.concat([N1]));
  assert.equal(wait.d.action, 'SKIP_COOLDOWN'); assert.equal(wait.d.newCount, 1); assert.equal(wait.d.health, 'DEGRADED');
  const told = scan(C, s, T(0, 15), c, rows.concat([N1]));
  assert.equal(told.d.action, 'SEND_NEW'); assert.equal(told.d.summary.newCount, 1); assert.deepEqual(told.d.summary.plans, ['WSP-NEW-1']);
  assert.equal(told.d.summary.pendingCount, cap + 2); assert.equal(told.d.health, 'DEGRADED');
  assert.equal(stateOf(C, s).hw, T(0, 15), 'the watermark moved to the new notice');
  [T(0, 18), T(0, 21), T(1, 9)].forEach(function (t) {
    const r = scan(C, s, t, c, rows.concat([N1]));
    assert.equal(r.d.action, 'SKIP_NO_NEW', 'and it is not announced again'); assert.equal(r.d.degraded.assumedTold, 2);
  });
  // submitted_at as a date value (how a sheet may return the cell) is read the same way
  const s2 = { raw: null };
  scan(C, s2, T(0, 12), c, rows);
  const N2 = row('N2', 1, new Date(T(0, 13)), 'WSP-NEW-2');
  assert.deepEqual(scan(C, s2, T(0, 15), c, rows.concat([N2])).d.summary.plans, ['WSP-NEW-2']);
  assert.equal(C.submittedMs('2026-11-27 13:00:00'), T(0, 13)); assert.equal(C.submittedMs(' 2026-11-27T13:00:00 '), T(0, 13)); assert.equal(C.submittedMs(new Date(T(0, 13))), T(0, 13));
  ['', 'S123', '2026-13-01 00:00:00', '2026-02-30 00:00:00', '2026-11-27 24:00:00', '2026-11-27 13:00', '27/11/2026 13:00:00', null, undefined, 5, {}, new Date(NaN)].forEach(function (v) {
    assert.equal(C.submittedMs(v), null, String(v));
  });
});

add('over capacity: a refused message leaves no watermark (never "told"); an unknown outcome and a stale attempt do', function (C) {
  const c = cfg(), cap = C.COVERED_CAP, rows = many(cap + 1);
  [{ type: 'HTTP', status: 403 }, { type: 'HTTP', status: 429 }].forEach(function (outcome) {
    const s = { raw: null };
    scan(C, s, T(0, 12), c, rows, { outcome: outcome });
    const st = stateOf(C, s);
    assert.deepEqual(st.c, []); assert.equal(st.hw, 0, 'a refused message is not treated as having counted anything'); assert.equal(st.ha, 0);
    const again = scan(C, s, T(0, 15), c, rows);
    assert.equal(again.d.action, 'SEND_NEW'); assert.equal(again.d.summary.newCount, cap + 1, 'all of them are still new, not only the remembered ones');
  });
  [{ type: 'HTTP', status: 503 }, { type: 'TIMEOUT' }, 'CRASH'].forEach(function (outcome) {
    const s = { raw: null };
    scan(C, s, T(0, 12), c, rows, { outcome: outcome });
    if (outcome === 'CRASH') {
      const st0 = stateOf(C, s);
      assert.equal(st0.o, 'A'); assert.equal(st0.ha, T(0, 12)); assert.equal(st0.hw, 0);
      const inflight = scan(C, s, T(0, 12, 5), c, rows);
      assert.equal(inflight.d.action, 'SKIP_NO_NEW', 'while the attempt is in flight its plans are not new'); assert.equal(inflight.d.health, 'DEGRADED');
    }
    const r = scan(C, s, T(0, 15), c, rows);
    assert.equal(r.d.action, 'SKIP_NO_NEW', 'unknown counts as told: no repeat as new'); assert.equal(r.sent, false);
    const st = stateOf(C, s);
    assert.equal(st.o, 'UNK'); assert.equal(st.hw, T(0, 12)); assert.equal(st.ha, 0); assert.equal(st.c.length, cap);
  });
  // a refusal AFTER an accepted over-capacity notice keeps the earlier watermark and nothing more
  const s3 = { raw: null };
  scan(C, s3, T(0, 12), c, rows);
  const N1 = row('N1', 1, '2026-11-27 13:00:00');
  assert.equal(scan(C, s3, T(0, 15), c, rows.concat([N1]), { outcome: { type: 'HTTP', status: 400 } }).d.action, 'SEND_NEW');
  assert.equal(stateOf(C, s3).hw, T(0, 12));
  const retry = scan(C, s3, T(0, 18), c, rows.concat([N1]));
  assert.equal(retry.d.action, 'SEND_NEW'); assert.equal(retry.d.summary.newCount, 1, 'only the refused new plan is retried; the old ones stay quiet');
});

add('over capacity: the stated limits - a plan submitted in the last 2 minutes before the notice repeats at most once; an unreadable submitted_at is never 3-hourly and is counted', function (C) {
  const c = cfg(), cap = C.COVERED_CAP;
  // (a) submitted 30 s before the notice, beyond the capacity: the watermark margin cannot prove
  //     it was counted, so it is announced ONE more time and then stays quiet.
  const late = row('LATE', 1, '2026-11-27 11:59:30', 'WSP-LATE');
  const rows = many(cap).concat([late]), s = { raw: null };
  assert.equal(scan(C, s, T(0, 12), c, rows).d.summary.newCount, cap + 1);
  const rep = scan(C, s, T(0, 15), c, rows);
  assert.equal(rep.d.action, 'SEND_NEW'); assert.deepEqual(rep.d.summary.plans, ['WSP-LATE']); assert.equal(rep.d.summary.newCount, 1);
  [T(0, 18), T(0, 21), T(1, 0)].forEach(function (t) { assert.equal(scan(C, s, t, c, rows).d.action, 'SKIP_NO_NEW', 'once, not every 3 hours'); });
  // exactly on the margin
  const edge = row('EDGE', 1, taipeiStamp(T(0, 12) - C.WATERMARK_MARGIN_MS)), under = row('UNDER', 1, taipeiStamp(T(0, 12) - C.WATERMARK_MARGIN_MS - 1000));
  const s2 = { raw: null }, rows2 = many(cap).concat([under, edge]);
  scan(C, s2, T(0, 12), c, rows2);
  const e = scan(C, s2, T(0, 15), c, rows2);
  assert.equal(e.d.summary.newCount, 1); assert.equal(e.d.degraded.assumedTold, 1);
  // (b) a submitted_at that is not a time
  const odd = row('ODD', 1, 'not a time', 'WSP-ODD');
  const rows3 = many(cap).concat([odd]), s3 = { raw: null };
  assert.equal(scan(C, s3, T(0, 12), c, rows3).d.summary.newCount, cap + 1, 'the first notice does count it');
  [T(0, 15), T(0, 18), T(0, 21)].forEach(function (t) {
    const r = scan(C, s3, t, c, rows3);
    assert.equal(r.d.action, 'SKIP_NO_NEW'); assert.equal(r.d.degraded.undated, 1, 'reported, so it is not a silent drop'); assert.equal(r.d.degraded.assumedTold, 1);
  });
  // below the capacity an unreadable submitted_at changes nothing: identity does not need a time
  const s4 = { raw: null };
  assert.equal(scan(C, s4, T(0, 12), c, [odd]).d.action, 'SEND_NEW');
  assert.equal(scan(C, s4, T(0, 15), c, [odd, row('ODD2', 1, 'also not a time')]).d.summary.newCount, 1);
});

add('over capacity ends: once the backlog fits, every plan is remembered one by one again, health returns to OK and leave-and-return is seen', function (C) {
  const c = cfg(), cap = C.COVERED_CAP, big = many(cap + 50), s = { raw: null };
  scan(C, s, T(0, 12), c, big);
  assert.equal(scan(C, s, T(0, 15), c, big).d.health, 'DEGRADED');
  // while over capacity, a plan that leaves and returns is NOT seen as new (stated limit)
  const remembered = new Set(stateOf(C, s).c);
  const beyond = big.filter(function (x, i) { return i >= 60 && !remembered.has(digestOf(C, x)); })[0];
  assert.ok(beyond, 'a plan that is pending, not individually remembered, and still pending after the 60 approvals below');
  const without = big.filter(function (x) { return x !== beyond; });
  assert.equal(scan(C, s, T(0, 15, 10), c, without).d.action, 'SKIP_NO_NEW');
  const back = scan(C, s, T(0, 15, 20), c, big);
  assert.equal(back.d.action, 'SKIP_NO_NEW'); assert.equal(back.d.health, 'DEGRADED'); assert.equal(back.d.newCount, 0);
  // 60 of the oldest are approved: 190 pending, which fits
  const fits = big.slice(60);
  const settle = scan(C, s, T(0, 18), c, fits);
  assert.equal(settle.d.action, 'SKIP_NO_NEW', 'ending the condition sends nothing'); assert.equal(settle.sent, false);
  assert.equal(settle.d.health, 'OK'); assert.equal(settle.d.degraded, null); assert.equal(settle.d.store, true);
  const st = stateOf(C, s);
  assert.equal(st.hw, 0); assert.equal(st.c.length, cap - 10);
  assert.deepEqual(members(st), fits.map(function (x) { return digestOf(C, x); }).sort());
  assert.equal(scan(C, s, T(0, 21), c, fits).d.action, 'SKIP_NO_NEW');
  // now the same leave-and-return IS seen
  const gone = fits.filter(function (x) { return x !== beyond; });
  assert.equal(scan(C, s, T(0, 21, 10), c, gone).d.store, true);
  const ret = scan(C, s, T(0, 21, 20), c, fits);
  assert.equal(ret.d.action, 'SEND_NEW'); assert.deepEqual(ret.d.summary.plans, ['WSP-' + beyond.shipping_plan_id]); assert.equal(ret.d.health, 'OK');
  // dropping to zero pending also ends it
  const s2 = { raw: null };
  scan(C, s2, T(0, 12), c, big);
  const zero = scan(C, s2, T(0, 13), c, []);
  assert.equal(zero.d.action, 'SKIP_NOTHING_PENDING'); assert.equal(zero.d.health, 'OK'); assert.equal(stateOf(C, s2).hw, 0);
  assert.equal(scan(C, s2, T(0, 15), c, [big[0]]).d.action, 'SEND_NEW', 'a plan that left and came back is new');
});

add('reviewer probe 1 (2026-11-30), replayed: 201 pending, accepted at 12:00, nothing new -> 15:00 is not SEND_NEW', function (C) {
  const c = cfg('TEST'), start = Date.UTC(2026, 10, 30, 4);
  const pending = []; for (let i = 0; i < 201; i++) pending.push({ shipping_plan_id: 'SYN-' + i, plan_version: 1, submitted_at: '2026-11-30 11:00:00', shipping_plan_no: 'SYN-' + i });
  const first = D(C, start, c, pending, null, 'w1');
  assert.equal(first.action, 'SEND_NEW');
  const stored = C.applyOutcome(first.stateRaw, first.reservation, { type: 'HTTP', status: 200 }).stateRaw;
  const second = D(C, start + 3 * HOUR, c, pending, stored, 'w2');
  assert.equal(second.action, 'SKIP_NO_NEW'); assert.equal(second.newCount, 0); assert.equal(second.send, false); assert.equal(second.health, 'DEGRADED');
});

add('snapshot order: a snapshot taken BEFORE a plan was covered cannot remove it later (reviewer probe 2, replayed)', function (C) {
  const c = cfg(), A = row('A'), B = row('B', 1, '2026-11-27 14:30:00'), s = { raw: null };
  scan(C, s, T(0, 12), c, [A]);
  // a slow worker reads the pending rows now - only A is pending - and then stalls
  const old = S(s.raw, T(0, 14, 59, 59, 999), [A]);
  const viaAB = scan(C, s, T(0, 15), c, [A, B]);
  assert.equal(viaAB.d.action, 'SEND_NEW'); assert.deepEqual(viaAB.d.summary.plans, ['WSP-B']);
  const covered = s.raw;
  // the slow worker arrives with its old snapshot
  const late = C.decide(T(0, 15, 0, 0, 1), c, old, s.raw, 'slow');
  assert.equal(late.action, 'SNAPSHOT_STALE'); assert.equal(late.reason, 'STATE_REVISION_MISMATCH');
  assert.equal(late.send, false); assert.equal(late.store, false); assert.equal(late.stateRaw, null);
  assert.equal(s.raw, covered);
  assert.deepEqual(members(stateOf(C, s)), [digestOf(C, A), digestOf(C, B)].sort(), 'B is still remembered as told');
  [T(0, 18), T(0, 18, 0, 0, 1), T(0, 21)].forEach(function (t) {
    assert.equal(scan(C, s, t, c, [A, B]).d.action, 'SKIP_NO_NEW', 'so the current snapshot does not announce B again');
  });
  // each of the two checks stands alone:
  // (1) the old snapshot presented with the CURRENT revision but its true (older) time
  const olderTime = C.decide(T(0, 15, 0, 0, 1), c, { takenAt: T(0, 14, 59, 59, 999), stateRev: revOf(s.raw), rows: [A] }, s.raw, 'slow');
  assert.equal(olderTime.action, 'SNAPSHOT_STALE'); assert.equal(olderTime.reason, 'OLDER_THAN_APPLIED'); assert.equal(olderTime.store, false);
  // (2) the old snapshot presented with a fresh time but the revision it was really paired with
  const olderRev = C.decide(T(0, 15, 0, 0, 1), c, { takenAt: T(0, 15, 0, 0, 1), stateRev: old.stateRev, rows: [A] }, s.raw, 'slow');
  assert.equal(olderRev.action, 'SNAPSHOT_STALE'); assert.equal(olderRev.reason, 'STATE_REVISION_MISMATCH'); assert.equal(olderRev.store, false);
  // a snapshot of the same instant as the last applied one is not older
  assert.equal(C.decide(T(0, 15), c, S(s.raw, T(0, 15), [A, B]), s.raw, 'w').action, 'SKIP_NO_NEW');
});

add('snapshot freshness and shape: unstamped, too old, from the future, or oversized is refused with no state change', function (C) {
  const c = cfg(), A = row('A'), B = row('B', 1, '2026-11-27 12:05:00'), s = { raw: null };
  scan(C, s, T(0, 12), c, [A, B]);
  const rev = revOf(s.raw), before = s.raw;
  function at(now, snapshot) { const d = C.decide(now, c, snapshot, s.raw, 'w'); assert.equal(d.send, false); assert.equal(d.store, false); assert.equal(s.raw, before); return d.action + '/' + d.reason; }
  // a read that is more than a minute old is not decided on, even when nothing else is wrong with it
  assert.equal(at(T(0, 12, 10), { takenAt: T(0, 12, 10) - C.SNAPSHOT_MAX_AGE_MS - 1, stateRev: rev, rows: [A] }), 'SNAPSHOT_STALE/TOO_OLD');
  assert.equal(at(T(0, 12, 10), { takenAt: T(0, 12, 10) + 1, stateRev: rev, rows: [A] }), 'SNAPSHOT_STALE/TAKEN_AFTER_NOW');
  [undefined, null, '1', 1.5, 0, -5, NaN].forEach(function (t) { assert.equal(at(T(0, 12, 10), { takenAt: t, stateRev: rev, rows: [A] }), 'SNAPSHOT_STALE/TAKEN_AT_INVALID'); });
  [undefined, null, String(rev), rev + 1, rev - 1].forEach(function (r) { assert.equal(at(T(0, 12, 10), { takenAt: T(0, 12, 10), stateRev: r, rows: [A] }), 'SNAPSHOT_STALE/STATE_REVISION_MISMATCH'); });
  assert.equal(at(T(0, 12, 10), [A]), 'PENDING_UNREADABLE/SNAPSHOT_NOT_STAMPED');
  assert.equal(at(T(0, 12, 10), { takenAt: T(0, 12, 10), stateRev: rev }), 'PENDING_UNREADABLE/ROWS_NOT_AN_ARRAY');
  const huge = []; for (let i = 0; i <= C.SNAPSHOT_ROWS_MAX; i++) huge.push(A);
  assert.equal(at(T(0, 12, 10), { takenAt: T(0, 12, 10), stateRev: rev, rows: huge }), 'PENDING_UNREADABLE/SNAPSHOT_TOO_LARGE');
  // exactly at the age limit it is used
  const ok = C.decide(T(0, 12, 10), c, { takenAt: T(0, 12, 10) - C.SNAPSHOT_MAX_AGE_MS, stateRev: rev, rows: [A] }, s.raw, 'w');
  assert.equal(ok.action, 'SKIP_NO_NEW'); assert.equal(ok.store, true);
  // with no state yet the paired revision is 0
  assert.equal(C.decide(T(0, 12), c, { takenAt: T(0, 12), stateRev: 0, rows: [A] }, null, 'w').action, 'SEND_NEW');
  assert.equal(C.decide(T(0, 12), c, { takenAt: T(0, 12), stateRev: 1, rows: [A] }, null, 'w').action, 'SNAPSHOT_STALE');
});

add('every stored change raises the state revision by exactly one and records the snapshot time', function (C) {
  const c = cfg(), A = row('A'), B = row('B'), s = { raw: null };
  const d = D(C, T(0, 12), c, [A, B], null, 'w1');
  s.raw = d.stateRaw;
  assert.equal(JSON.parse(s.raw).sr, 1); assert.equal(JSON.parse(s.raw).sn, T(0, 12));
  s.raw = C.applyOutcome(s.raw, d.reservation, { type: 'HTTP', status: 200 }).stateRaw;
  assert.equal(JSON.parse(s.raw).sr, 2); assert.equal(JSON.parse(s.raw).sn, T(0, 12), 'an outcome is not a snapshot');
  const noChange = scan(C, s, T(0, 12, 10), c, [A, B]);
  assert.equal(noChange.d.store, false); assert.equal(JSON.parse(s.raw).sr, 2);
  const prune = scan(C, s, T(0, 12, 20), c, [A]);
  assert.equal(prune.d.store, true); assert.equal(JSON.parse(s.raw).sr, 3); assert.equal(JSON.parse(s.raw).sn, T(0, 12, 20));
  scan(C, s, T(0, 15), c, [A, B]);                                   // reservation + outcome
  assert.equal(JSON.parse(s.raw).sr, 5); assert.equal(JSON.parse(s.raw).sn, T(0, 15));
  const frozen = s.raw;
  const stale = C.decide(T(0, 15, 0, 30), c, { takenAt: T(0, 14, 59, 50), stateRev: 5, rows: [A] }, s.raw, 'w9');
  assert.equal(stale.action, 'SNAPSHOT_STALE'); assert.equal(stale.reason, 'OLDER_THAN_APPLIED'); assert.equal(s.raw, frozen);
});

add('granularity: one unit = one plan the Review page can approve; the children of a Combined Parent are not counted or listed', function (C) {
  const c = cfg();
  function unit(id, parent, sub, no) { const r = row(id, 1, sub || '2026-11-27 08:00:00', no); r.parent_shipping_plan_id = parent; return r; }
  const parent = unit('CP-1', 'CP-1', '2026-11-27 08:00:00', 'WSP-COMBINED-1');
  const child1 = unit('CH-1', 'CP-1', '2026-11-27 07:00:00', 'WSP-CHILD-1'), child2 = unit('CH-2', ' CP-1 ', '2026-11-27 07:30:00', 'WSP-CHILD-2');
  const solo = unit('ST-1', '', '2026-11-27 09:00:00', 'WSP-SOLO-1'), soloSelf = unit('ST-2', 'ST-2', '2026-11-27 09:30:00', 'WSP-SOLO-2'), legacy = row('ST-3', 1, '2026-11-27 09:40:00', 'WSP-SOLO-3');
  assert.equal(C.roundIdentity(child1).isChild, true); assert.equal(C.roundIdentity(child2).isChild, true);
  [parent, solo, soloSelf, legacy, unit('ST-4', null), unit('ST-5', undefined), unit('ST-6', '   ')].forEach(function (r) { assert.equal(C.roundIdentity(r).isChild, false); });
  const s = { raw: null };
  const all = [child1, child2, parent, solo, soloSelf, legacy];
  const r = scan(C, s, T(0, 12), c, all);
  assert.equal(r.d.action, 'SEND_NEW');
  assert.equal(r.d.pendingCount, 4, 'the Combined Parent once + three standalone plans'); assert.equal(r.d.newCount, 4); assert.equal(r.d.childRows, 2);
  assert.deepEqual(r.d.summary.plans, ['WSP-COMBINED-1', 'WSP-SOLO-1', 'WSP-SOLO-2', 'WSP-SOLO-3']);
  assert.ok(r.msg.text.indexOf(' 4 Shipping Plans are waiting') !== -1); assert.equal(r.msg.text.indexOf('CHILD'), -1);
  const st = stateOf(C, s);
  assert.deepEqual(members(st), [parent, solo, soloSelf, legacy].map(function (x) { return digestOf(C, x); }).sort(), 'no child digest is stored');
  // the parent is approved: its children do not become a count of their own
  const afterParent = scan(C, s, T(0, 12, 30), c, [child1, child2, solo, soloSelf, legacy]);
  assert.equal(afterParent.d.pendingCount, 3); assert.equal(afterParent.d.childRows, 2); assert.equal(afterParent.d.newCount, 0);
  // only child rows pending (their parent is not): nothing the approver can act on -> no message
  const s2 = { raw: null };
  [T(0, 12), T(1, 10)].forEach(function (t) {
    const only = scan(C, s2, t, c, [child1, child2]);
    assert.equal(only.d.action, 'SKIP_NOTHING_PENDING'); assert.equal(only.d.reason, 'ONLY_CHILD_ROWS'); assert.equal(only.sent, false); assert.equal(only.d.childRows, 2);
  });
  // the same plan id on two rows counts once
  const s3 = { raw: null };
  const dup = scan(C, s3, T(0, 12), c, [solo, unit('ST-1', '', '2026-11-27 09:00:01', 'WSP-SOLO-1'), solo]);
  assert.equal(dup.d.pendingCount, 1); assert.equal(dup.d.duplicateRows, 2); assert.equal(stateOf(C, s3).c.length, 1);
  // a child that is uncombined (its parent reference returns to itself) is a unit from then on
  const s4 = { raw: null };
  scan(C, s4, T(0, 12), c, [parent, child1]);
  const freed = unit('CH-1', 'CH-1', '2026-11-27 07:00:00', 'WSP-CHILD-1');
  const un = scan(C, s4, T(0, 15), c, [parent, freed]);
  assert.equal(un.d.action, 'SEND_NEW'); assert.deepEqual(un.d.summary.plans, ['WSP-CHILD-1']); assert.equal(un.d.pendingCount, 2);
  // over capacity the children still do not count towards it
  const s5 = { raw: null }, kids = [];
  for (let i = 0; i < 300; i++) kids.push(unit('K-' + i, 'CP-1'));
  const cap = scan(C, s5, T(0, 12), c, many(C.COVERED_CAP - 1).concat([parent]).concat(kids));
  assert.equal(cap.d.pendingCount, C.COVERED_CAP); assert.equal(cap.d.childRows, 300); assert.equal(cap.d.health, 'OK');
});

add('1,000 pending rows: fast, bounded state, bounded message', function (C) {
  const c = cfg(), rows = [];
  for (let i = 0; i < 1000; i++) rows.push(row('SP-' + ('000000' + i).slice(-6), 1 + (i % 3), '2026-11-2' + (i % 7) + ' 0' + (i % 10) + ':15:00', 'WSP-20261127-' + (i + 1)));
  const t0 = process.hrtime.bigint();
  const s = { raw: null };
  const r = scan(C, s, T(0, 12), c, rows);
  const again = scan(C, s, T(0, 15), c, rows);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  assert.equal(r.d.action, 'SEND_NEW'); assert.equal(r.d.summary.pendingCount, 1000); assert.equal(r.d.summary.plans.length, C.LIST_CAP);
  assert.ok(r.msg.ok); assert.ok(r.msg.text.length <= 700, 'message length ' + r.msg.text.length);
  assert.ok(r.msg.text.indexOf(' and 990 more') !== -1);
  assert.ok(s.raw.length <= C.MAX_STATE_CHARS);
  assert.equal(r.d.health, 'DEGRADED'); assert.ok(r.msg.text.indexOf('Note: more than ') !== -1);
  assert.equal(again.d.action, 'SKIP_NO_NEW', 'R4: 800 plans beyond the capacity are not announced again'); assert.equal(again.sent, false);
  assert.equal(again.d.health, 'DEGRADED'); assert.equal(again.d.degraded.assumedTold, 1000 - C.COVERED_CAP); assert.equal(again.d.degraded.undated, 0);
  assert.ok(ms < 3000, 'two scans of 1,000 rows took ' + ms.toFixed(1) + ' ms');
});

add('message: count, capped plan numbers ("and N more"), site entry, exactly one mention from configuration', function (C) {
  const c = cfg();
  const plans = []; for (let i = 1; i <= 50; i++) plans.push('WSP-20261127-' + i);
  const m = C.buildMessage({ kind: 'N', mode: 'LIVE', pendingCount: 57, newCount: 50, plans: plans, listedTotal: 50 }, c);
  assert.equal(m.ok, true);
  const lines = m.text.split('\n');
  assert.equal(lines.length, 4);
  assert.equal(lines[0], '<users/' + SYNTHETIC_MENTION + '> 57 Shipping Plans are waiting for approval (50 new since the last notice).');
  assert.equal(lines[1], 'New: ' + plans.slice(0, 10).join(', ') + ' and 40 more');
  assert.equal(lines[2], 'Open: https://ops.example.invalid/');
  assert.equal(lines[3], 'Where: Weekly Shipping Plan, status filter Pending Approval');
  assert.equal(mentions(m.text), 1);
  const d = C.buildMessage({ kind: 'D', mode: 'LIVE', pendingCount: 1, newCount: 0, plans: ['WSP-1'], listedTotal: 1 }, c);
  assert.equal(d.text.split('\n')[0], '<users/' + SYNTHETIC_MENTION + '> Daily reminder: 1 Shipping Plan is still waiting for approval.');
  assert.equal(d.text.split('\n')[1], 'Plans: WSP-1');
  ['', undefined, 'http://ops.example.invalid/', 'javascript:alert(1)', 'https://ops.example.invalid/<users/all>', 'https://ops.example.invalid/ x', 'https://a.invalid/?q=1', 'https://' + new Array(300).join('a') + '.invalid/'].forEach(function (u) {
    const t = C.buildMessage({ kind: 'D', mode: 'LIVE', pendingCount: 1, newCount: 0, plans: ['WSP-1'], listedTotal: 1 }, cfg('LIVE', { siteUrl: u })).text;
    assert.equal(t.indexOf('Open:'), -1, String(u).slice(0, 30)); assert.equal(mentions(t), 1); assert.ok(t.indexOf('Where: ') !== -1);
  });
  [{ kind: 'N', mode: 'LIVE', pendingCount: 0, newCount: 0, plans: [], listedTotal: 0 }, null, { kind: 'X', mode: 'LIVE', pendingCount: 1 }, { kind: 'N', mode: 'LIVE', pendingCount: 1.5 }].forEach(function (sm) {
    assert.equal(C.buildMessage(sm, c).ok, false);
  });
  for (const k of ['freight', 'tax', 'cost', 'carton', '@all', 'users/all']) assert.equal(m.text.toLowerCase().indexOf(k), -1, k);
});

add('escaping: < > & backtick * _ ~ newline and a mention-like string inside a plan number cannot form markup', function (C) {
  const c = cfg();
  const hostile = ['<users/all>', '<users/999999999>', 'A<B', 'A>B', 'A&amp;B', 'A`B`', '*bold*', '_it_', '~st~', 'line1\nline2', 'line1\r\nline2', 'tab\there', '@all', '<https://evil.example|click>', 'https://evil.example/x', 'evil.example', '\u202Eabc', '\uFF1Cusers/all\uFF1E', '\u200B', '', '   ', new Array(200).join('X'), 'WSP-20261127-3', 'A [b] {c} | d \\ e " f \' g'];
  const m = C.buildMessage({ kind: 'D', mode: 'LIVE', pendingCount: 99, newCount: 0, plans: hostile.slice(0, 10), listedTotal: 10 }, c);
  const m2 = C.buildMessage({ kind: 'N', mode: 'LIVE', pendingCount: 99, newCount: 9, plans: hostile.slice(10, 20), listedTotal: 10 }, c);
  const m3 = C.buildMessage({ kind: 'N', mode: 'TEST', pendingCount: 99, newCount: 9, plans: hostile.slice(20), listedTotal: 4 }, cfg('TEST'));
  [m, m2, m3].forEach(function (x) {
    assert.equal(x.ok, true);
    const lines = x.text.split('\n');
    const planLine = lines.filter(function (l) { return /^(Plans|New): /.test(l); });
    assert.equal(planLine.length, 1, 'user text cannot add a line');
    assert.ok(/^(Plans|New): [A-Za-z0-9 #()+,?.\-]*$/.test(planLine[0]), planLine[0]);
    assert.equal(mentions(x.text), 1); assert.equal(x.text.split('<').length - 1, 1, 'the only "<" is the configured mention');
    assert.equal(x.text.split('>').length - 1, 1);
    for (const ch of ['&', '`', '*', '_', '~', '@', '|', '\r', '\t', '\\', '"', '\u202E', '\u200B', '\uFF1C']) assert.equal(x.text.indexOf(ch), -1, JSON.stringify(ch));
    assert.equal(x.text.indexOf('users/all'), -1); assert.equal(x.text.indexOf('evil.example'), -1); assert.equal(x.text.indexOf('https://evil'), -1);
  });
  assert.equal(C.cleanText('<users/all>'), '?users?all?');
  assert.equal(C.cleanText('WSP-20261127-3'), 'WSP-20261127-3');
  assert.equal(C.cleanText(''), '(no number)'); assert.equal(C.cleanText(null), '(no number)'); assert.equal(C.cleanText('   '), '(no number)');
  assert.equal(C.cleanText(new Array(200).join('X')).length, 40);
  assert.equal(C.cleanText('a\nb'), 'a?b');
  // through decide: the plan number of a real row is cleaned the same way; a blank number falls back to the plan id
  const d = D(C, T(0, 12), c, [row('SP-1', 1, '2026-11-27 08:00:00', '<users/all> *x*'), row('SP-2', 1, '2026-11-27 08:01:00', '')], null, 'w1');
  const t = C.buildMessage(d.summary, c).text;
  assert.equal(mentions(t), 1); assert.ok(t.indexOf('New: ?users?all? ?x?, SP-2') !== -1, t);
});

add('property size: the worst-case serialised state stays under the stated maximum, in bytes', function (C) {
  const c = cfg('LIVE', { mentionUserId: '123456789012345678901234567890' });
  const rows = []; for (let i = 0; i < 500; i++) rows.push(row('SP-' + i, 9999, '2099-12-31 23:59:59'));
  const far = Date.UTC(2199, 11, 31, 2, 30, 0);                       // a long stamp, inside a daily window
  const d = D(C, far, c, rows, null, 'WWWWWWWWWWWWWWWWWWWWWWWW');
  assert.equal(d.action, 'SEND_DAILY');
  const worst = C.applyOutcome(d.stateRaw, d.reservation, { type: 'HTTP', status: 503 }).stateRaw;
  [d.stateRaw, worst].forEach(function (raw) {
    assert.ok(raw.length <= C.MAX_STATE_CHARS, 'length ' + raw.length);
    assert.equal(Buffer.byteLength(raw, 'utf8'), raw.length, 'ASCII only: characters = bytes');
    assert.ok(/^[\x20-\x7e]*$/.test(raw));
  });
  assert.ok(C.MAX_STATE_CHARS <= 4500, 'the maximum is at most half of a 9 KB property value');
  assert.ok(d.stateRaw.length > 3000, 'this really is the full-set case: ' + d.stateRaw.length);
  assert.equal(C.COVERED_CAP, 200); assert.equal(C.COOLDOWN_MS, 3 * HOUR);
  const st = C.parseState(d.stateRaw, 'LIVE').state;
  st.a.push('0123456789ab');
  assert.equal(C.serialiseState(st).ok, false, 'the core cannot produce a state above the cap');
  assert.equal(C.serialiseState({ v: 2, m: 'LIVE', at: 1, k: 'N', o: 'OK', rid: 'x', dd: '', c: [], a: [], sr: 1, sn: 1, hw: 0, ha: 0 }).ok, false, 'nor any state it would refuse to read');
  // the largest numbers the extra R4 fields can hold still fit
  const big = JSON.parse(worst); big.sr = Number.MAX_SAFE_INTEGER; big.hw = big.at; big.sn = big.at + 86400000;
  const bigRaw = JSON.stringify(big);
  assert.equal(C.parseState(bigRaw, 'LIVE').status, 'OK'); assert.ok(bigRaw.length <= C.MAX_STATE_CHARS, 'length ' + bigRaw.length);
});

// The identity is the first 72 bits of SHA-256. It is checked against the platform's own SHA-256,
// which proves the function is the standard one. It does NOT prove "no collisions": that rests on
// the usual assumption that truncated SHA-256 behaves like a uniform random function (design, 6).
add('round identity: plan id + plan version + submitted_at; stable, normalised; equals truncated SHA-256', function (C) {
  const a = C.roundIdentity(row('SP-1', 1, '2026-11-27 08:00:00'));
  assert.equal(a.ok, true); assert.ok(/^[A-Za-z0-9_-]{12}$/.test(a.digest));
  assert.equal(a.key, '["SP-1","1","2026-11-27 08:00:00"]');
  function ref(key) { return crypto.createHash('sha256').update(key, 'utf8').digest('base64url').slice(0, 12); }
  assert.equal(a.digest, ref(a.key));
  const ids = ['x', 'SP-1', '\u8a08\u756b-7', 'emoji-\ud83d\ude00', 'lone-\ud800-x', '\u00e9\u00e8', new Array(56).join('a'), new Array(57).join('a'), new Array(65).join('b'), new Array(120).join('c'), new Array(5000).join('d'), '"quoted"\\', '<users/all>'];
  ids.forEach(function (id) {
    [1, 2, 17].forEach(function (v) {
      ['', '2026-11-27 08:00:00', new Date(1795867200000)].forEach(function (sub) {
        const r = C.roundIdentity(row(id, v, sub));
        assert.equal(r.digest, ref(r.key), JSON.stringify(id).slice(0, 30));
      });
    });
  });
  for (let i = 0; i < 3000; i++) {
    const r = C.roundIdentity(row('SP-' + (i % 700), 1 + Math.floor(i / 700), '2026-11-27 08:00:0' + (i % 7)));
    assert.equal(r.digest, ref(r.key));
  }
  assert.equal(C.roundIdentity(row('SP-1', '1', '2026-11-27 08:00:00')).digest, a.digest);
  assert.equal(C.roundIdentity(row('SP-1', '1.0', ' 2026-11-27 08:00:00 ')).digest, a.digest);
  assert.equal(C.roundIdentity(row(' SP-1 ', '', '2026-11-27 08:00:00')).digest, a.digest, 'a blank version is version 1, as the Submit handler reads it');
  assert.equal(C.roundIdentity({ shipping_plan_id: 'SP-1', submitted_at: '2026-11-27 08:00:00' }).digest, a.digest);
  assert.notEqual(C.roundIdentity(row('SP-1', 2, '2026-11-27 08:00:00')).digest, a.digest);
  assert.notEqual(C.roundIdentity(row('SP-1', 1, '2026-11-27 08:00:01')).digest, a.digest);
  assert.notEqual(C.roundIdentity(row('SP-2', 1, '2026-11-27 08:00:00')).digest, a.digest);
  assert.notEqual(C.roundIdentity(row('SP-1', 1, '')).digest, a.digest);
  const dt = new Date(Date.UTC(2026, 10, 27, 0, 0, 0));
  assert.equal(C.roundIdentity(row('SP-1', 1, dt)).digest, C.roundIdentity(row('SP-1', 1, new Date(dt.getTime()))).digest, 'a Date cell gives a stable identity');
  [null, undefined, 'x', 5, {}, { shipping_plan_id: '' }, { shipping_plan_id: '   ' }, { shipping_plan_id: null }, { shipping_plan_id: {} }].forEach(function (bad) {
    assert.equal(C.roundIdentity(bad).ok, false);
  });
});

add('rows without a plan id are ignored and counted; a repeated row counts once; a failed read is not "zero pending"', function (C) {
  const c = cfg();
  const d = D(C, T(0, 12), c, [row('A'), row('A'), { shipping_plan_id: '' }, null, row('B')], null, 'w1');
  assert.equal(d.action, 'SEND_NEW'); assert.equal(d.pendingCount, 2); assert.equal(d.invalidRows, 2);
  const only = D(C, T(0, 12), c, [{ shipping_plan_id: '' }], null, 'w1');
  assert.equal(only.action, 'SKIP_NOTHING_PENDING'); assert.equal(only.reason, 'ONLY_INVALID_ROWS'); assert.equal(only.send, false);
  const s = { raw: null };
  scan(C, s, T(0, 12), c, [row('A')]);
  [null, undefined, 'x', {}, 5].forEach(function (bad) {
    const r = D(C, T(0, 13), c, bad, s.raw, 'w1');
    assert.equal(r.action, 'PENDING_UNREADABLE'); assert.equal(r.send, false); assert.equal(r.store, false, 'the remembered rounds are not forgotten');
    const r2 = C.decide(T(0, 13), c, { takenAt: T(0, 13), stateRev: revOf(s.raw), rows: bad }, s.raw, 'w1');
    assert.equal(r2.action, 'PENDING_UNREADABLE'); assert.equal(r2.reason, 'ROWS_NOT_AN_ARRAY'); assert.equal(r2.send, false); assert.equal(r2.store, false);
  });
  [NaN, Infinity, -1, 0, 1.5, '1', null, undefined].forEach(function (t) {
    const r = D(C, t, c, [row('A')], null, 'w1');
    assert.equal(r.action, 'CLOCK_INVALID'); assert.equal(r.send, false); assert.equal(r.store, false);
  });
});

// ------------------------------------------------------------------ randomised simulation

function rng32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// One run: `days` days of scans every 5-15 minutes with random submits, approvals, rejections,
// resubmits, Shipment-Draft cancels, state-write failures, HTTP failures and worker crashes.
// The oracle below is written independently of the core (its own clock arithmetic, its own
// "who was told" set) and every scan is compared with it.
function simulate(C, seed, days) {
  const R = rng32(seed);
  const mode = seed % 2 ? 'LIVE' : 'TEST';
  const RATE = [0.004, 0.02, 0.07][seed % 3];        // quiet, normal and busy Spaces (new plans per scan)
  const config = cfg(mode);
  const store = { raw: null };
  const plans = [];
  let serial = 0;
  let now = BASE + Math.floor(R() * DAY);
  const end = now + days * DAY;
  const told = new Set();            // oracle: rounds a message counted, outcome accepted or unknown, still pending
  const counted = new Set();         // every round any stored reservation ever counted
  const dailyDone = {};
  const stats = { scans: 0, sendNew: 0, sendDaily: 0, dailySkippedDays: {}, refused: 0, unknown: 0, storeFail: 0, zeroScans: 0, staleReplays: 0 };
  let lastAt = null, prevSnap = null;
  function fail(msg) { throw new Error('seed ' + seed + ' @' + new Date(now + 8 * HOUR).toISOString().replace('Z', '+08') + ' : ' + msg); }

  while (now < end) {
    // ---- business events since the previous scan
    if (plans.filter(function (p) { return p.status === 'pending'; }).length < 9 && R() < RATE) {
      plans.push({ id: 'SP-' + seed + '-' + (++serial), ver: 1, sub: taipeiStamp(now), status: 'pending' });
    }
    plans.forEach(function (p) {
      const x = R();
      if (p.status === 'pending') { if (x < 0.012) p.status = 'approved'; else if (x < 0.017) p.status = 'draft'; }
      else if (p.status === 'draft') { if (x < 0.15) { p.ver += 1; p.sub = taipeiStamp(now); p.status = 'pending'; } }
      else if (p.status === 'approved') { if (x < 0.004) p.status = 'pending'; else if (x < 0.05) p.status = 'done'; }
    });
    const rows = plans.filter(function (p) { return p.status === 'pending'; }).map(function (p) { return { shipping_plan_id: p.id, plan_version: p.ver, submitted_at: p.sub, shipping_plan_no: 'WSP-' + p.id }; });
    const digests = rows.map(function (r) { return C.roundIdentity(r).digest; });
    const pendingSet = new Set(digests);

    // ---- oracle
    const local = now + 8 * HOUR, dayIndex = Math.floor(local / DAY), msOfDay = local - dayIndex * DAY;
    const inWin = msOfDay >= 10 * HOUR && msOfDay < 11 * HOUR;
    const winStart = now - msOfDay + 10 * HOUR;
    const fresh = digests.filter(function (d) { return !told.has(d); });
    let expected;
    if (rows.length === 0) expected = 'SKIP_NOTHING_PENDING';
    else if (inWin && !dailyDone[dayIndex] && (lastAt === null || lastAt + 3 * HOUR <= winStart)) expected = 'SEND_DAILY';
    else if (fresh.length > 0 && (lastAt === null || now - lastAt >= 3 * HOUR)) expected = 'SEND_NEW';
    else if (inWin && dailyDone[dayIndex]) expected = 'SKIP_DAILY_ALREADY_DONE';
    else if (inWin) { expected = 'SKIP_DAILY_IN_COOLDOWN'; stats.dailySkippedDays[dayIndex] = 1; }
    else expected = fresh.length === 0 ? 'SKIP_NO_NEW' : 'SKIP_COOLDOWN';

    // ---- the scan
    stats.scans++;
    // R4: now and then a slow worker turns up with the snapshot of the previous scan. It must be
    // refused and must change nothing, whatever happened in between.
    if (prevSnap !== null && R() < 0.05) {
      const sd = C.decide(now, config, prevSnap, store.raw, 'slow' + stats.scans);
      if (sd.action !== 'SNAPSHOT_STALE' || sd.send || sd.store) fail('the previous scan\'s snapshot was accepted: ' + sd.action);
      stats.staleReplays++;
    }
    const snapNow = S(store.raw, now, rows);
    const d = C.decide(now, config, snapNow, store.raw, 'w' + stats.scans);
    prevSnap = snapNow;
    if (d.action !== expected) fail('expected ' + expected + ', got ' + d.action + ' (' + d.reason + ')');
    if (d.health !== 'OK' || d.degraded !== null) fail('DEGRADED below the capacity');
    if (d.childRows !== 0 || d.duplicateRows !== 0) fail('row accounting');
    if (d.send !== (expected === 'SEND_NEW' || expected === 'SEND_DAILY')) fail('send flag');
    if (d.send && rows.length === 0) fail('a send with zero pending');
    if (rows.length === 0) stats.zeroScans++;
    const storeFails = R() < 0.03;
    if (d.store && storeFails) { stats.storeFail++; }
    else {
      if (d.store) {
        store.raw = d.stateRaw;
        Array.from(told).forEach(function (x) { if (!pendingSet.has(x)) told.delete(x); });
      }
      if (d.send) {
        if (!C.confirmStored(store.raw, d.reservation)) fail('reservation not confirmed');
        if (lastAt !== null && now - lastAt < 3 * HOUR) fail('two reservations ' + (now - lastAt) + ' ms apart');
        if (d.summary.pendingCount !== rows.length) fail('message count');
        if (d.summary.newCount !== fresh.length) fail('new count ' + d.summary.newCount + ' vs ' + fresh.length);
        if (d.reservation.kind === 'D') {
          if (!inWin) fail('daily outside the window');
          if (dailyDone[dayIndex]) fail('second daily on one Taipei day');
          dailyDone[dayIndex] = true; stats.sendDaily++;
          digests.forEach(function (x) { counted.add(x); });
        } else { stats.sendNew++; }
        fresh.forEach(function (x) { counted.add(x); });
        lastAt = now;
        const msg = C.buildMessage(d.summary, config);
        if (!msg.ok || mentions(msg.text) !== 1 || msg.text.length > 700) fail('message');
        if (msg.text.indexOf(' ' + rows.length + ' Shipping Plan') === -1) fail('message does not state the pending count');
        const x = R();
        const outcome = x < 0.68 ? { type: 'HTTP', status: 200 } : x < 0.75 ? { type: 'HTTP', status: 400 } : x < 0.80 ? { type: 'HTTP', status: 429 }
          : x < 0.86 ? { type: 'HTTP', status: 503 } : x < 0.91 ? { type: 'TIMEOUT' } : x < 0.95 ? { type: 'EXCEPTION' } : 'CRASH';
        let cls = 'UNK';
        if (outcome !== 'CRASH') {
          const ao = C.applyOutcome(store.raw, d.reservation, outcome);
          if (!ao.ok) fail('outcome refused: ' + ao.code);
          if (R() < 0.03) { cls = 'UNK'; } else { store.raw = ao.stateRaw; cls = outcome.type === 'HTTP' ? (outcome.status === 200 ? 'OK' : outcome.status === 503 ? 'UNK' : 'REFUSED') : 'UNK'; }
        }
        if (cls === 'REFUSED') stats.refused++; else { if (cls === 'UNK') stats.unknown++; fresh.forEach(function (x2) { told.add(x2); }); }
      }
    }

    // ---- invariants on what is stored
    if (store.raw !== null) {
      const p = C.parseState(store.raw, mode);
      if (p.status !== 'OK') fail('stored state unreadable: ' + p.reason);
      if (store.raw.length > C.MAX_STATE_CHARS) fail('state too long');
      const mem = p.state.c.concat(p.state.a);
      mem.forEach(function (x) { if (!counted.has(x)) fail('a round is marked notified although no message counted it'); });
      if (mem.length !== told.size) fail('notified set size ' + mem.length + ' vs oracle ' + told.size);
      mem.forEach(function (x) { if (!told.has(x)) fail('notified set differs from the oracle'); });
      if (lastAt !== null && p.state.at !== lastAt) fail('cooldown start moved');
      if (C.parseState(store.raw, mode === 'LIVE' ? 'TEST' : 'LIVE').status !== 'UNREADABLE') fail('readable by the other mode');
    } else if (told.size !== 0) fail('oracle has told rounds but nothing is stored');

    now += 5 * MIN + Math.floor(R() * 10 * MIN);
  }
  stats.dailySkippedDays = Object.keys(stats.dailySkippedDays).length;
  return stats;
}

add('light simulation: 12 seeds x 14 days against the independent oracle', function (C) {
  for (let seed = 1; seed <= 12; seed++) simulate(C, seed, 14);
});

// ------------------------------------------------------------------ registration

for (const k of CASES) test(k.name, function () { k.fn(CORE); });

test('randomised simulation: 500 seeds x 14 days, scans every 5-15 minutes, random submits / approvals / failures', function () {
  const total = { scans: 0, sendNew: 0, sendDaily: 0, dailySkippedDays: 0, refused: 0, unknown: 0, storeFail: 0, zeroScans: 0, staleReplays: 0 };
  for (let seed = 1000; seed < 1500; seed++) {
    const s = simulate(CORE, seed, 14);
    for (const k of Object.keys(total)) total[k] += s[k];
  }
  console.log('SIMULATION 500 runs x 14 days: ' + JSON.stringify(total));
  // the run really exercised every branch it claims to
  assert.ok(total.scans > 900000); assert.ok(total.sendNew > 5000); assert.ok(total.sendDaily > 1500);
  assert.ok(total.dailySkippedDays > 300); assert.ok(total.refused > 500); assert.ok(total.unknown > 500);
  assert.ok(total.storeFail > 100); assert.ok(total.zeroScans > 1000); assert.ok(total.staleReplays > 10000);
});

// Around the capacity, with churn. No oracle for WHICH plans are remembered: only bounds that must
// hold whatever the capacity is.
//   upper: a plan counted as new was not counted by an accepted / unknown message since it last
//          entered the pending set (as far as the scans could see);
//   lower: a plan on its first approval round that no such message counted IS counted as new
//          (a genuinely new Submit is never dropped, also over capacity).
// So with nothing new and nothing returned, a SEND_NEW is impossible.
function simulateAroundCapacity(C, seed, days) {
  const R = rng32(seed * 7919 + 11);
  const config = cfg('LIVE'), store = { raw: null };
  const ARRIVE = [0.004, 0.2, 0.5][seed % 3];        // quiet (the daily reminder gets its turn), steady, growing
  const plans = [];
  let serial = 0, now = BASE + 3 * DAY, lastAt = null, prevPending = new Set();
  const stats = { scans: 0, sendNew: 0, sendDaily: 0, degradedScans: 0, okScans: 0, maxPending: 0, minPending: 1e9, returned: 0, refused: 0 };
  for (let i = 0; i < 230; i++) plans.push({ id: 'Q' + seed + '-' + (++serial), sub: taipeiStamp(BASE + Math.floor(R() * 3 * DAY) - HOUR), status: 'pending', counted: false, first: true });
  const end = now + days * DAY;
  function fail(msg) { throw new Error('capacity seed ' + seed + ' @' + taipeiStamp(now) + ' : ' + msg); }
  while (now < end) {
    if (R() < ARRIVE) plans.push({ id: 'Q' + seed + '-' + (++serial), sub: taipeiStamp(now - 3 * MIN - Math.floor(R() * 6 * MIN)), status: 'pending', counted: false, first: true });
    plans.forEach(function (p) {
      const x = R();
      // Once a plan has left Pending, a later return is a RETURN (its submitted_at is the old one),
      // not a new Submit - also when it left before any scan saw it. Over capacity a return is
      // not recognised; that is the stated limit, so it is outside the lower bound.
      if (p.status === 'pending') { if (x < 0.0016) { p.status = 'approved'; p.first = false; } }
      else if (p.status === 'approved') { if (x < 0.01) { p.status = 'pending'; stats.returned++; } else if (x < 0.06) p.status = 'done'; }
    });
    const pend = plans.filter(function (p) { return p.status === 'pending'; });
    pend.forEach(function (p) { if (!prevPending.has(p.id)) { if (p.seen) p.first = false; p.counted = false; } p.seen = true; });
    prevPending = new Set(pend.map(function (p) { return p.id; }));
    const rows = pend.map(function (p) { return { shipping_plan_id: p.id, parent_shipping_plan_id: p.id, plan_version: 1, submitted_at: p.sub, shipping_plan_no: 'WSP-' + p.id }; });
    const upper = pend.filter(function (p) { return !p.counted; }).length;
    const lower = pend.filter(function (p) { return !p.counted && p.first; }).length;
    stats.scans++; stats.maxPending = Math.max(stats.maxPending, pend.length); stats.minPending = Math.min(stats.minPending, pend.length);
    const d = D(C, now, config, rows, store.raw, 'q' + stats.scans);
    if (d.health === 'DEGRADED') stats.degradedScans++; else stats.okScans++;
    if (d.pendingCount !== pend.length) fail('pending count');
    if (d.newCount > upper) fail('counted as new although already counted by a message: ' + d.newCount + ' > ' + upper);
    if (d.newCount < lower) fail('a genuinely new plan was dropped: ' + d.newCount + ' < ' + lower);
    if (d.action === 'SEND_NEW' && upper === 0) fail('SEND_NEW with nothing new');
    if (d.store) store.raw = d.stateRaw;
    if (d.send) {
      if (!C.confirmStored(store.raw, d.reservation)) fail('reservation not confirmed');
      if (lastAt !== null && now - lastAt < 3 * HOUR) fail('two reservations inside one cooldown');
      lastAt = now;
      if (d.reservation.kind === 'D') stats.sendDaily++; else stats.sendNew++;
      const msg = C.buildMessage(d.summary, config);
      if (!msg.ok || msg.text.length > 800 || mentions(msg.text) !== 1) fail('message');
      const x = R();
      const outcome = x < 0.8 ? { type: 'HTTP', status: 200 } : x < 0.9 ? { type: 'HTTP', status: 403 } : { type: 'HTTP', status: 503 };
      const ao = C.applyOutcome(store.raw, d.reservation, outcome);
      if (!ao.ok) fail('outcome refused');
      store.raw = ao.stateRaw;
      if (ao.counted) pend.forEach(function (p) { p.counted = true; }); else stats.refused++;
    }
    if (store.raw !== null) {
      const p = C.parseState(store.raw, 'LIVE');
      if (p.status !== 'OK') fail('stored state unreadable: ' + p.reason);
      if (store.raw.length > C.MAX_STATE_CHARS || p.state.c.length + p.state.a.length > C.COVERED_CAP) fail('state not bounded');
      if (pend.length <= C.COVERED_CAP && p.state.o !== 'A' && p.state.hw !== 0 && !d.send) fail('a watermark is kept although everything pending fits');
    }
    now += 10 * MIN;
  }
  return stats;
}

test('around the capacity, randomised: 6 seeds x 6 days of churn across the capacity - never "new" twice, never a new Submit dropped, state bounded', function () {
  const total = { scans: 0, sendNew: 0, sendDaily: 0, degradedScans: 0, okScans: 0, maxPending: 0, minPending: 1e9, returned: 0, refused: 0 };
  for (let seed = 1; seed <= 6; seed++) {
    const s = simulateAroundCapacity(CORE, seed, 6);
    for (const k of Object.keys(total)) total[k] = k === 'maxPending' ? Math.max(total[k], s[k]) : k === 'minPending' ? Math.min(total[k], s[k]) : total[k] + s[k];
  }
  console.log('CAPACITY SIMULATION 6 runs x 6 days: ' + JSON.stringify(total));
  assert.ok(total.maxPending > CORE.COVERED_CAP + 20, 'the runs really went over the capacity'); assert.ok(total.minPending < CORE.COVERED_CAP, 'and came back under it');
  assert.ok(total.degradedScans > 500); assert.ok(total.okScans > 100); assert.ok(total.sendNew > 30); assert.ok(total.sendDaily >= 3); assert.ok(total.returned > 50); assert.ok(total.refused > 3);
});

test('the core is a pure, self-contained candidate: no services, no clock read, no ES6 syntax, not referenced by the site', function () {
  const code = SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
  for (const word of ['SpreadsheetApp', 'PropertiesService', 'UrlFetchApp', 'LockService', 'CacheService', 'ScriptApp', 'Utilities', 'Session', 'Date.now', 'new Date()', 'Intl', 'toLocale', 'getTimezoneOffset', 'getHours', 'getDate()', 'console', 'require(', 'fetch(', 'XMLHttpRequest', 'googleapis', 'hooks', 'process.', 'Math.random', 'setTimeout']) {
    assert.equal(code.indexOf(word), -1, 'the core must not use ' + word);
  }
  assert.equal((code.match(/new Date\(/g) || []).length, 1, 'one Date construction, from the passed-in time');
  for (const re of [/=>/, /\blet\b/, /\bconst\b/, /`/, /\bclass\b/, /\basync\b/, /\bawait\b/, /\bMath\.imul\b/, /\.padStart\b/, /\.includes\(/, /\bObject\.assign\b/, /\bnew (Set|Map)\b/]) {
    assert.equal(re.test(code), false, 'ES5 only: ' + re);
  }
  assert.ok(/^[\x09\x0a\x20-\x7e]*$/.test(SRC), 'ASCII source');
  assert.deepEqual(Object.keys(require(CORE_PATH)).sort(), Object.keys(CORE).sort(), 'the CommonJS export is the same object shape');
  // not loaded by the site: no page at the repository root names the candidate, and the
  // candidate folder holds this one file (only *.html at the root is read here, nothing else)
  const ROOT = path.join(__dirname, '..', '..');
  const hits = [];
  for (const f of fs.readdirSync(ROOT)) if (/\.html$/.test(f) && fs.readFileSync(path.join(ROOT, f), 'utf8').indexOf('chat-approval') !== -1) hits.push(f);
  assert.deepEqual(hits, []);
  assert.deepEqual(fs.readdirSync(path.dirname(CORE_PATH)), ['chat-approval-cooldown-core.js']);
  assert.equal(path.dirname(CORE_PATH).split(path.sep).slice(-3).join('/'), 'specs/candidates/chat-approval', 'candidate folder, not the active Apps Script folder');
});

// ------------------------------------------------------------------ mutants

const MUTANTS = [
  ['M01 boundary: exactly 3 h is still cooldown (>= became >)',
    'return nowMs - lastAt < COOLDOWN_MS;', 'return nowMs - lastAt <= COOLDOWN_MS;'],
  ['M02 plans arriving inside the cooldown are marked notified',
    "return skip(fresh.length === 0 ? 'SKIP_NO_NEW' : 'SKIP_COOLDOWN', blocked);",
    "if (st) { for (i = 0; i < fresh.length && st.c.length + st.a.length < COVERED_CAP; i++) st.c.push(fresh[i].digest); changed = true; } return skip(fresh.length === 0 ? 'SKIP_NO_NEW' : 'SKIP_COOLDOWN', blocked);"],
  ['M03 skipped daily is sent later, once the cooldown ends',
    "else if (st && st.at + COOLDOWN_MS > dailyWindowStart(now)) daily = 'SKIPPED';", "else if (st && cooldownActive(st.at, now)) daily = 'SKIPPED';"],
  ['M04 daily window never closes (a late firing still sends the daily)',
    'return nowMs >= start && nowMs < start + HOUR_MS;', 'return nowMs >= start;'],
  ['M05 per-plan cooldown: a new plan ignores the shared cooldown',
    'var inCooldown = st ? cooldownActive(st.at, now) : false;', 'var inCooldown = false;'],
  ['M06 over capacity: the R3 policy - a plan that is not remembered is new again every 3 hours (watermark ignored)',
    'if (mark > 0 && (r.submittedMs === null || r.submittedMs < mark - WATERMARK_MARGIN_MS)) {', 'if (false) {'],
  ['M07 an unknown outcome clears the cooldown',
    'st.ha = 0;\n    st.o = cls;', "st.ha = 0;\n    st.o = cls;\n    if (cls === 'UNK') st.at = st.at - COOLDOWN_MS;"],
  ['M08 LIVE reads TEST state (mode check removed)',
    "if (o.m !== mode) return unreadable('WRONG_MODE');", ''],
  ['M09 missing webhook falls back to sending',
    "if (config.webhookPresent !== true) return { action: 'NOT_CONFIGURED', reason: 'WEBHOOK_MISSING' };", ''],
  ['M10 malformed mention id accepted',
    "if (!/^[0-9]{5,30}$/.test(id)) return { action: 'NOT_CONFIGURED', reason: 'MENTION_ID_MALFORMED' };", ''],
  ['M11 "no record" read as already sent',
    'var changed = false, covered = {};', 'var changed = false, covered = {};\n    if (!st) { for (i = 0; i < rounds.length; i++) covered[rounds[i].digest] = 1; }'],
  ['M12 a refused message (4xx / 429) counts as delivered',
    "var counted = cls === 'OK' || cls === 'UNK';", 'var counted = true;'],
  ['M13 zero pending can send',
    "if (rounds.length === 0) return skip('SKIP_NOTHING_PENDING', invalid > 0 ? 'ONLY_INVALID_ROWS' : (children > 0 ? 'ONLY_CHILD_ROWS' : ''));", ''],
  ['M14 user text not cleaned',
    ".replace(/[^A-Za-z0-9 #()+,\\-]/g, '?')", ''],
  ['M15 an outcome from a reservation that is not the stored one is accepted',
    "if (st.rid !== reservation.rid || st.at !== reservation.at) return no('RESERVATION_NOT_CURRENT');", ''],
  ['M16 oversized state accepted',
    "if (raw.length > MAX_STATE_CHARS) return unreadable('OVERSIZED');", ''],
  ['M17 rounds that left Pending are never forgotten (re-entry not recognised)',
    'if (present[st.c[i]] === 1) c2.push(st.c[i]);', 'c2.push(st.c[i]);'],
  ['M18 read-back confirmation always true (two workers both proceed)',
    "return ps.state.rid === reservation.rid && ps.state.at === reservation.at && ps.state.o === 'A';", 'return true;'],
  ['M19 the daily can be sent twice a day (daily mark not recorded, window rule off)',
    "if (st && st.dd === taipeiDay(now)) daily = 'DONE';\n      // The daily reminder", "if (false) daily = 'DONE';\n      else if (st && st.k === 'N' && st.at + COOLDOWN_MS > dailyWindowStart(now)) daily = 'SKIPPED';\n      else if (true) daily = 'DUE';\n      // The daily reminder"],
  ['M20 plan-number list not capped',
    'for (i = 0; i < src.length && i < LIST_CAP; i++) shown.push(cleanText(src[i]));', 'for (i = 0; i < src.length; i++) shown.push(cleanText(src[i]));'],
  ['M21 a stale attempt is forgotten instead of settled as unknown (its rounds are sent again)',
    "st.c = st.c.concat(st.a); st.a = []; st.o = 'UNK';", "st.a = []; st.o = 'UNK';"],
  ['M22 the daily ignores the cooldown',
    "else if (st && st.at + COOLDOWN_MS > dailyWindowStart(now)) daily = 'SKIPPED';", ''],
  // ---- R4 rules
  ['M23 over capacity: every plan that is not remembered is taken as told, even one submitted after the last notice (silent drop)',
    'if (mark > 0 && (r.submittedMs === null || r.submittedMs < mark - WATERMARK_MARGIN_MS)) {', 'if (mark > 0) {'],
  ['M24 over capacity: a REFUSED message still leaves its watermark (plans look told that never were)',
    'if (counted && st.ha > 0) st.hw = st.ha;', 'if (st.ha > 0) st.hw = st.ha;'],
  ['M25 over capacity: the reservation proposes no watermark',
    'ha: over ? takenAt : 0', 'ha: 0'],
  ['M26 over capacity: an attempt that is settled as unknown drops its watermark',
    'if (st.ha > 0) st.hw = st.ha;\n        st.ha = 0; changed = true;', 'st.ha = 0; changed = true;'],
  ['M27 over capacity ends by forgetting: the watermark is dropped without remembering the plans it stood for',
    'for (i = 0; i < assumed.length; i++) st.c.push(assumed[i].digest);', ''],
  ['M28 over capacity is not reported (health stays OK)',
    "out.health = 'DEGRADED';", ''],
  ['M29 over capacity: no margin on the watermark',
    'var WATERMARK_MARGIN_MS = 120000;', 'var WATERMARK_MARGIN_MS = 0;'],
  ['M30 snapshot order: the paired state revision is not checked',
    "if (snapshot.stateRev !== (st ? st.sr : 0)) return 'STATE_REVISION_MISMATCH';", ''],
  ['M31 snapshot order: a snapshot older than the last applied one is accepted',
    "if (st && snapshot.takenAt < st.sn) return 'OLDER_THAN_APPLIED';", ''],
  ['M32 snapshot freshness: no age limit',
    "if (now - snapshot.takenAt > SNAPSHOT_MAX_AGE_MS) return 'TOO_OLD';", ''],
  ['M33 snapshot order: a stored housekeeping change does not raise the revision',
    'st.sr = st.sr + 1; st.sn = takenAt;', 'st.sn = takenAt;'],
  ['M34 snapshot order: a stored outcome does not raise the revision',
    'st.o = cls;\n    st.sr = st.sr + 1;', 'st.o = cls;'],
  ['M35 granularity: the children of a Combined Parent are counted',
    'if (r.isChild) { children++; continue; }', ''],
  ['M36 granularity: the same plan on two rows is counted twice',
    "if (seenPlan['#' + r.planId] === 1) { duplicates++; continue; }", ''],
  ['M37 unreadable state is reset automatically (read as "no state")',
    "if (ps.status === 'UNREADABLE') return plain('STATE_UNREADABLE', ps.reason);", ''],
  ['M38 restore after an unreadable state starts with the cooldown already over',
    "v: 2, m: mode, at: now, k: 'N', o: 'UNK', rid: now.toString(36) + '-' + operatorToken,", "v: 2, m: mode, at: now - COOLDOWN_MS, k: 'N', o: 'UNK', rid: now.toString(36) + '-' + operatorToken,"],
  ['M39 restore inside or after the daily window leaves today\'s daily open',
    "dd: now >= dailyWindowStart(now) ? taipeiDay(now) : '', c: [], a: [], sr: 1, sn: now, hw: 0, ha: 0", "dd: '', c: [], a: [], sr: 1, sn: now, hw: 0, ha: 0"],
  ['M40 the diagnosis echoes a stored field',
    "if (o.m === 'TEST' || o.m === 'LIVE') out.modeField = o.m;", 'out.modeField = o.m;'],
  ['M41 round identity is not the stated hash (18 bits lost)',
    's += B64URL.charAt((n >>> 18) & 63) +', 's += B64URL.charAt(0) +'],
  // ---- R6
  ['M42 a reservation given up before any HTTP call is recorded as a Google refusal',
    "return (outcome.status === undefined || outcome.status === 0) ? 'NS' : 'UNK';", "return (outcome.status === undefined || outcome.status === 0) ? 'REJ' : 'UNK';"],
  ['M43 "not sent" with contradictory evidence (a status) is accepted as proof',
    "return (outcome.status === undefined || outcome.status === 0) ? 'NS' : 'UNK';", "return 'NS';"]
];

test('mutants: every seeded fault in the core is caught by the cases above (kill table)', function () {
  function runAll(C) {
    const failed = [];
    for (const k of CASES) { try { k.fn(C); } catch (e) { failed.push(k.name); } }
    return failed;
  }
  assert.deepEqual(runAll(load(SRC)), [], 'the unmutated source passes every case when loaded the same way');
  const table = [];
  let survivors = 0;
  for (const m of MUTANTS) {
    const parts = SRC.split(m[1]);
    assert.equal(parts.length, 2, 'mutant anchor must occur exactly once: ' + m[0]);
    const mutated = parts.join(m[2]);
    assert.notEqual(mutated, SRC);
    let failed;
    try { failed = runAll(load(mutated)); } catch (e) { failed = ['(mutant does not load: ' + e.message + ')']; }
    if (failed.length === 0) survivors++;
    table.push({ mutant: m[0], killedBy: failed.length, first: failed.length ? failed[0].slice(0, 70) : 'SURVIVED' });
  }
  console.log('MUTANT KILL TABLE (' + MUTANTS.length + ' mutants, ' + CASES.length + ' cases each)');
  for (const r of table) console.log('  ' + (r.killedBy ? 'KILLED  ' : 'SURVIVED') + ' by ' + String(r.killedBy).padStart(2) + '  ' + r.mutant + '  | first: ' + r.first);
  assert.equal(survivors, 0, survivors + ' mutant(s) survived');
  assert.ok(MUTANTS.length >= 8);
});
