'use strict';
/*
 * Chat approval notifier R5 - the candidate wrapper against STAND-IN adapters (CANDIDATE).
 *
 * Nothing here touches a network, a webhook, a spreadsheet, a Script Property, a lock or a
 * trigger. Properties, Lock, the sheet reader, HTTP and the clock are objects defined in this
 * file. Every id, plan number, token and address is synthetic; the webhook strings only have
 * the shape of one and are never requested.
 *
 * What these tests can show: the ORDER in which the wrapper uses its adapters, what it does
 * when one of them fails, and how many HTTP calls leave in each case (counted in every
 * scenario). What they cannot show: how the real lock, property store, fetch service, sheet or
 * Chat API behave. Stand-ins are written from the public documentation, not measured.
 *
 * The wrapper and the core are loaded from their source text, so the same scenarios can be run
 * against in-memory mutants of the wrapper (last test). No file is rewritten.
 *
 * Run:  node --test assets/tests/chat-approval-wrapper-stub.test.cjs
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const CORE_PATH = path.join(__dirname, '..', 'specs', 'candidates', 'chat-approval', 'chat-approval-cooldown-core.js');
const WRAP_PATH = path.join(__dirname, '..', 'specs', 'candidates', 'chat-approval-wrapper', 'chat-approval-wrapper-candidate.js');
const CR = String.fromCharCode(13), LF = String.fromCharCode(10), BACKSLASH = String.fromCharCode(92);
function readLf(p) { return fs.readFileSync(p, 'utf8').split(CR).join(''); }
const CORE_SRC = readLf(CORE_PATH), WRAP_SRC = readLf(WRAP_PATH);

function load(src) {
  const m = { exports: {} };
  new Function('module', 'exports', src + LF)(m, m.exports);
  return m.exports;
}
const CORE = load(CORE_SRC);
const WRAP = load(WRAP_SRC);

// ------------------------------------------------------------------ time and fixtures

const MIN = 60000, HOUR = 3600000, DAY = 86400000;
const BASE = Date.UTC(2026, 10, 27, 0, 0, 0, 0) - 8 * HOUR;       // 2026-11-27 00:00:00.000 Asia/Taipei
function T(day, h, m, s) { return BASE + day * DAY + h * HOUR + (m || 0) * MIN + (s || 0) * 1000; }
function taipeiStamp(ms) {
  const d = new Date(ms + 8 * HOUR);
  const p = function (n) { return (n < 10 ? '0' : '') + n; };
  return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate()) + ' ' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes()) + ':' + p(d.getUTCSeconds());
}

// The property names are spelled here on their own, not taken from the wrapper, so a wrapper
// that uses another mode's key is seen.
const K = {
  mode: 'KM_CHAT_APPROVAL_MODE',
  site: 'KM_CHAT_APPROVAL_SITE_URL',
  hook: { TEST: 'KM_CHAT_APPROVAL_TEST_WEBHOOK_URL', LIVE: 'KM_CHAT_APPROVAL_LIVE_WEBHOOK_URL' },
  mention: { TEST: 'KM_CHAT_APPROVAL_TEST_MENTION_USER_ID', LIVE: 'KM_CHAT_APPROVAL_LIVE_MENTION_USER_ID' },
  state: { TEST: 'KM_CHATN_TEST_STATE', LIVE: 'KM_CHATN_LIVE_STATE' }
};
const STATE_KEYS = [K.state.TEST, K.state.LIVE];

// Synthetic. The strings have the documented shape of a webhook address and nothing more.
const TOKEN = { TEST: 'SYNTHETICTOKENTEST', LIVE: 'SYNTHETICTOKENLIVE' };
const HOOK = {
  TEST: 'https://chat.googleapis.com/v1/spaces/SYNTHETIC-TEST/messages?key=synthetic&token=' + TOKEN.TEST,
  LIVE: 'https://chat.googleapis.com/v1/spaces/SYNTHETIC-LIVE/messages?key=synthetic&token=' + TOKEN.LIVE
};
const MENTION = { TEST: '100000000000000000001', LIVE: '100000000000000000002' };   // synthetic, not account ids
const LEAK_EXC = 'EXCEPTIONTEXTMARKER', LEAK_BODY = 'RESPONSEBODYMARKER';

// The shipping_plans range as the sheet hands it over: header row first. The column set is a
// subset of the real header (11_shipping_plan_handlers.gs:31-44), in another order on purpose.
const HEADER = ['shipping_plan_no', 'shipping_plan_id', 'parent_shipping_plan_id', 'plan_name', 'marketplace', 'status', 'plan_version', 'submitted_at', 'completed_at', 'note'];
// A plan as the server creates it: its parent is its own id (11_shipping_plan_handlers.gs:746).
function plan(id, o) {
  o = o || {};
  return ['WSP-' + id, id, o.parent === undefined ? id : o.parent, 'synthetic', o.marketplace || 'US',
    o.status === undefined ? 'pending_approval' : o.status, o.ver || 1, o.sub === undefined ? '2026-11-27 08:00:00' : o.sub, o.completed || '', ''];
}

function okBody(n) { return JSON.stringify({ name: 'spaces/SYNTHETIC/messages/M' + n, thread: { name: 'spaces/SYNTHETIC/threads/T' + n } }); }
function errBody(code) { return JSON.stringify({ error: { code: code, message: LEAK_BODY, status: 'SYNTHETIC' } }); }

// ------------------------------------------------------------------ the stand-ins

function makeWorld(o) {
  o = o || {};
  const w = {
    t: o.t === undefined ? T(0, 13, 0) : o.t,
    store: new Map(), lockOwner: null, values: [HEADER.slice()],
    http: [], events: [], violations: [], counters: {}, kindCounters: {}, faults: {},
    setMode: 'normal', setOnce: null, sheetMode: 'ok', sheetDelayMs: 0, respond: null, hook: null, idSeq: 0
  };
  const mode = o.mode === undefined ? 'LIVE' : o.mode;
  if (mode !== null) w.store.set(K.mode, mode);
  w.store.set(K.hook.TEST, HOOK.TEST); w.store.set(K.hook.LIVE, HOOK.LIVE);
  w.store.set(K.mention.TEST, MENTION.TEST); w.store.set(K.mention.LIVE, MENTION.LIVE);
  (o.plans || []).forEach(function (p) { w.values.push(p); });
  return w;
}

// Every adapter call passes here first: it is recorded, the scenario's hook runs (this is how a
// second worker is started in the middle of the first), and a planned fault is thrown.
function tick(w, worker, kind) {
  const n = w.counters[worker] || 0;
  w.counters[worker] = n + 1;
  const kk = worker + ':' + kind, nk = w.kindCounters[kk] || 0;
  w.kindCounters[kk] = nk + 1;
  w.events.push(kk);
  if (w.hook) w.hook(worker, kind, n);
  const f = w.faults[worker];
  if (!f) return;
  if (f.deadFrom !== undefined && n >= f.deadFrom) throw new Error(LEAK_EXC + ' worker is gone');
  if (f.failAt !== undefined && n === f.failAt) throw new Error(LEAK_EXC + ' planned fault');
  if (f.kind !== undefined && f.kind === kind && nk === (f.nth || 0)) throw new Error(LEAK_EXC + ' planned fault');
}

function adapters(w, worker) {
  function guard(key, what) {
    if (STATE_KEYS.indexOf(key) !== -1 && w.lockOwner !== worker) w.violations.push(what + ' of the state by ' + worker + ' without holding the lock');
  }
  return {
    props: {
      getProperty: function (key) {
        tick(w, worker, 'get:' + key);
        guard(key, 'read');
        return w.store.has(key) ? w.store.get(key) : null;
      },
      setProperty: function (key, value) {
        tick(w, worker, 'set:' + key);
        if (STATE_KEYS.indexOf(key) === -1) w.violations.push('write of a key that is not notifier state: ' + key);
        guard(key, 'write');
        if (typeof value !== 'string') { w.violations.push('a non-string was stored'); throw new Error(LEAK_EXC); }
        if (value.length > 9000) throw new Error(LEAK_EXC + ' value too large');   // the documented 9 KB per value
        const m = w.setOnce || w.setMode;
        w.setOnce = null;
        if (m === 'drop') return;                                   // accepted, not stored
        if (m === 'throw') throw new Error(LEAK_EXC + ' not stored');
        if (m === 'truncate') { w.store.set(key, value.slice(0, 40)); return; }
        w.store.set(key, value);
        if (m === 'throwAfterWrite') throw new Error(LEAK_EXC + ' stored, then failed');
      }
    },
    lock: {
      tryLock: function (ms) {
        tick(w, worker, 'lock.try');
        if (typeof ms !== 'number' || !(ms > 0) || ms > 30000) w.violations.push('tryLock wait ' + ms);
        if (w.lockOwner === null) { w.lockOwner = worker; return true; }
        return w.lockOwner === worker;
      },
      releaseLock: function () {
        tick(w, worker, 'lock.release');
        if (w.lockOwner === worker) w.lockOwner = null;
      },
      hasLock: function () { return w.lockOwner === worker; }
    },
    sheet: {
      // No write method exists: the wrapper has nothing to write a sheet with.
      readShippingPlans: function () {
        tick(w, worker, 'sheet');
        if (w.lockOwner !== worker) w.violations.push('rows read by ' + worker + ' without holding the lock');
        w.t += w.sheetDelayMs;
        if (w.sheetMode === 'throw') throw new Error(LEAK_EXC + ' sheet');
        if (w.sheetMode === 'null') return null;
        if (w.sheetMode === 'empty') return [];
        return w.values.map(function (r) { return Array.isArray(r) ? r.slice() : r; });
      }
    },
    http: {
      post: function (url, body) {
        tick(w, worker, 'http');
        if (w.lockOwner === worker) w.violations.push('HTTP call by ' + worker + ' while holding the lock');
        const n = w.http.length;
        w.http.push({ worker: worker, t: w.t, url: url, body: body });
        return w.respond ? w.respond(n) : { status: 200, body: okBody(n) };
      }
    },
    clock: { now: function () { tick(w, worker, 'clock'); return w.t; } },
    newWorkerId: function () { tick(w, worker, 'id'); w.idSeq++; return worker + 'x' + w.idSeq; }
  };
}

// ------------------------------------------------------------------ helpers

const REPORT_KEYS = ['childRows', 'decision', 'degraded', 'delivery', 'deliveryDetail', 'duplicateRows', 'health', 'httpCalls', 'httpStatus', 'invalidRows',
  'lockReleaseFailed', 'mode', 'newCount', 'outcome', 'outcomeWrite', 'pendingCount', 'reason', 'reservation', 'stateWrite'];

// The report holds code words and counts. It never holds an address, a token, an id of a
// person, a plan number, a response body or an exception text.
function checkReport(rep) {
  assert.deepEqual(Object.keys(rep).sort(), REPORT_KEYS, 'the report has exactly its fixed fields');
  const s = JSON.stringify(rep);
  [TOKEN.TEST, TOKEN.LIVE, MENTION.TEST, MENTION.LIVE, LEAK_EXC, LEAK_BODY, 'googleapis', 'users/', 'WSP-', 'https:'].forEach(function (x) {
    assert.equal(s.indexOf(x), -1, 'the report must not contain ' + x);
  });
  assert.ok(rep.outcome !== '', 'every run ends in a named outcome');
  assert.ok(rep.httpCalls === 0 || rep.httpCalls === 1);
  return rep;
}
function run(W, w, worker, core) { return checkReport(W.runScan(core || CORE, adapters(w, worker || 'A'))); }
function clean(w) { assert.deepEqual(w.violations, [], 'no adapter was used outside its rule'); }
function rawState(w, mode) { const v = w.store.get(K.state[mode || 'LIVE']); return v === undefined ? null : v; }
function st(w, mode) {
  const p = CORE.parseState(rawState(w, mode), mode || 'LIVE');
  assert.equal(p.status, 'OK', 'the stored state must be readable: ' + p.reason);
  return p.state;
}
function eventsOf(w, worker) { return w.events.filter(function (e) { return e.indexOf(worker + ':') === 0; }).map(function (e) { return e.slice(worker.length + 1); }); }
function count(w, prefix) { return w.events.filter(function (e) { return e.slice(e.indexOf(':') + 1).indexOf(prefix) === 0; }).length; }
function text(w, i) { const o = JSON.parse(w.http[i].body); assert.deepEqual(Object.keys(o), ['text']); return o.text; }
// One Space = one webhook address. No two calls to it may be less than the cooldown apart.
function assertCooldown(w) {
  const last = {};
  w.http.forEach(function (h) {
    if (last[h.url] !== undefined) assert.ok(h.t - last[h.url] >= CORE.COOLDOWN_MS, 'two calls to one Space ' + ((h.t - last[h.url]) / MIN) + ' minutes apart');
    last[h.url] = h.t;
  });
}
// A reservation given up before any HTTP call: no call, status 0, never shown as a Google answer.
function assertNotSentReport(rep) {
  assert.equal(rep.httpCalls, 0); assert.equal(rep.httpStatus, 0, 'no HTTP status: no call was made');
  assert.equal(rep.delivery, 'NOT_ATTEMPTED'); assert.equal(rep.deliveryDetail, '');
  assert.equal(rep.outcome.indexOf('SEND_'), -1); assert.notEqual(rep.delivery, 'REJECTED');
}
function two() { return [plan('P1'), plan('P2')]; }
// The scans that follow in normal operation, by another execution.
function later(W, w, minutes) { w.lockOwner = null; w.t += minutes * MIN; return run(W, w, 'B'); }

// ------------------------------------------------------------------ scenarios (each takes the wrapper under test)

const S = {};

S['mode absent / OFF / misspelt: one property is read, nothing else happens, 0 HTTP'] = function (W) {
  [null, 'OFF', '', 'test', 'Live', 'ON', ' LIVE'].forEach(function (mode) {
    const w = makeWorld({ mode: mode, plans: two() });
    const rep = run(W, w);
    assert.equal(rep.outcome, 'OFF');
    assert.equal(rep.httpCalls, 0); assert.equal(w.http.length, 0);
    assert.deepEqual(eventsOf(w, 'A'), ['get:' + K.mode], 'OFF reads the mode and nothing else');
    assert.equal(rawState(w), null);
    clean(w);
  });
};

S['config missing or malformed: NOT_CONFIGURED, no lock, no sheet read, 0 HTTP'] = function (W) {
  const cases = [
    [function (w) { w.store.delete(K.hook.LIVE); }, 'NOT_CONFIGURED', 'WEBHOOK_MISSING'],
    [function (w) { w.store.set(K.hook.LIVE, ''); }, 'NOT_CONFIGURED', 'WEBHOOK_MISSING'],
    [function (w) { w.store.set(K.hook.LIVE, HOOK.LIVE.replace('https:', 'http:')); }, 'NOT_CONFIGURED', 'WEBHOOK_MALFORMED'],
    [function (w) { w.store.set(K.hook.LIVE, 'https://example.invalid/v1/spaces/X/messages?key=k&token=t'); }, 'NOT_CONFIGURED', 'WEBHOOK_MALFORMED'],
    [function (w) { w.store.set(K.hook.LIVE, HOOK.LIVE + ' '); }, 'NOT_CONFIGURED', 'WEBHOOK_MALFORMED'],
    [function (w) { w.store.set(K.hook.LIVE, HOOK.TEST); }, 'NOT_CONFIGURED', 'WEBHOOK_SHARED_BETWEEN_MODES'],
    [function (w) { w.store.delete(K.mention.LIVE); }, 'NOT_CONFIGURED', 'MENTION_ID_MISSING'],
    [function (w) { w.store.set(K.mention.LIVE, ''); }, 'NOT_CONFIGURED', 'MENTION_ID_MISSING'],
    [function (w) { w.store.set(K.mention.LIVE, 'all'); }, 'NOT_CONFIGURED', 'MENTION_ID_MALFORMED'],
    [function (w) { w.store.set(K.mention.LIVE, 'someone@example.invalid'); }, 'NOT_CONFIGURED', 'MENTION_ID_MALFORMED'],
    [function (w) { w.store.set(K.mention.LIVE, MENTION.LIVE + ' '); }, 'NOT_CONFIGURED', 'MENTION_ID_MALFORMED'],
    [function (w) { w.faults.A = { kind: 'get:' + K.mode }; }, 'CONFIG_UNREADABLE', 'MODE'],
    [function (w) { w.faults.A = { kind: 'get:' + K.mention.LIVE }; }, 'CONFIG_UNREADABLE', 'SETTINGS']
  ];
  cases.forEach(function (c, i) {
    const w = makeWorld({ plans: two() });
    c[0](w);
    const rep = run(W, w);
    assert.equal(rep.outcome, c[1], 'case ' + i); assert.equal(rep.reason, c[2], 'case ' + i);
    assert.equal(rep.httpCalls, 0); assert.equal(w.http.length, 0, 'case ' + i + ': no HTTP call at all');
    assert.equal(count(w, 'lock.'), 0, 'no lock is taken'); assert.equal(count(w, 'sheet'), 0); assert.equal(count(w, 'set:'), 0);
    clean(w);
  });
};

// R6-CHAT-1: a webhook is bound to the Space it was created in, so isolation is about the
// destination Space, not about whether the two secret strings differ. The world runs in LIVE; the
// TEST address is changed. Every case checks: the outcome, the reason, no lock, no sheet read, no
// write, no HTTP, and that no part of either address reaches the report.
const SPACE_URL = function (space, query) { return 'https://chat.googleapis.com/v1/spaces/' + space + '/messages?' + query; };
S['TEST and LIVE destination: one Space under two different addresses is refused; a malformed address never sends'] = function (W) {
  const shared = 'WEBHOOK_SHARED_BETWEEN_MODES', bad = 'WEBHOOK_MALFORMED', other = 'WEBHOOK_OTHER_MODE_UNVERIFIABLE';
  const cases = [
    // [which mode's address is replaced, the address, expected reason ('' = sends)]
    ['TEST', SPACE_URL('SYNTHETIC-LIVE', 'key=otherkey&token=OTHERTOKEN'), shared],           // same Space, other key and token
    ['TEST', SPACE_URL('SYNTHETIC-LIVE', 'token=' + TOKEN.LIVE + '&key=synthetic'), shared],  // same address, query order swapped
    ['TEST', HOOK.LIVE, shared],                                                               // the very same address
    ['TEST', SPACE_URL('synthetic-live', 'key=k2&token=T2'), shared],                          // same Space id up to letter case: refused (cannot prove they differ)
    ['TEST', SPACE_URL('SYNTHETIC-OTHER', 'key=k2&token=T2'), ''],                             // a different Space: allowed
    ['TEST', null, ''],                                                                        // the other mode not configured: nothing to share
    ['TEST', SPACE_URL('SYNTHETIC-LIVE/../SYNTHETIC-X', 'key=k&token=t'), other],              // the other address cannot be read as one Space
    ['TEST', 'https://chat.googleapis.com/v1/spaces/SYNTHETIC-LIVE/messages', other],         // other address without key and token
    ['LIVE', SPACE_URL('SYNTHETIC-LIVE', 'key=k&token=t&key=k2'), bad],                        // a parameter twice
    ['LIVE', SPACE_URL('SYNTHETIC-LIVE', 'key=k&token=t&threadKey=x'), bad],                   // an unexpected parameter
    ['LIVE', SPACE_URL('SYNTHETIC-LIVE', 'key=k'), bad],                                       // token missing
    ['LIVE', SPACE_URL('SYNTHETIC-LIVE', 'key=&token=t'), bad],                                // empty value
    ['LIVE', SPACE_URL('SYNTHETIC-LIVE', 'key=k&token=t#frag'), bad],                          // fragment
    ['LIVE', SPACE_URL('', 'key=k&token=t'), bad],                                             // no Space id
    ['LIVE', SPACE_URL('SYNTHETIC%2FLIVE', 'key=k&token=t'), bad],                             // encoded slash in the Space id
    ['LIVE', SPACE_URL('SYNTHETIC-LIVE', 'key=k&token=t').replace('/messages?', '/messages/extra?'), bad],
    ['LIVE', SPACE_URL('SYNTHETIC-LIVE', 'key=k&token=t').replace('https://chat.googleapis.com', 'https://chat.googleapis.com:443'), bad],
    ['LIVE', SPACE_URL('SYNTHETIC-LIVE', 'key=k&token=t').replace('https://', 'https://user@'), bad],
    ['LIVE', SPACE_URL('SYNTHETIC-LIVE', 'key=k&token=t').replace('chat.googleapis.com', 'CHAT.googleapis.com'), bad]
  ];
  cases.forEach(function (c, i) {
    const w = makeWorld({ plans: two() });
    if (c[1] === null) w.store.delete(K.hook[c[0]]); else w.store.set(K.hook[c[0]], c[1]);
    const rep = run(W, w);
    const label = 'isolation case ' + i;
    if (c[2] === '') {
      assert.equal(rep.outcome, 'SEND_ACCEPTED', label); assert.equal(w.http.length, 1, label + ': one HTTP call');
    } else {
      assert.equal(rep.outcome, 'NOT_CONFIGURED', label); assert.equal(rep.reason, c[2], label);
      assert.equal(rep.httpCalls, 0, label); assert.equal(w.http.length, 0, label + ': no HTTP call at all');
      assert.equal(count(w, 'lock.'), 0, label + ': no lock'); assert.equal(count(w, 'sheet'), 0, label); assert.equal(count(w, 'set:'), 0, label);
    }
    const shown = JSON.stringify(rep);
    ['spaces/', 'token=', 'key=', 'SYNTHETIC-LIVE', 'SYNTHETIC-OTHER', TOKEN.LIVE, TOKEN.TEST, 'otherkey', 'OTHERTOKEN'].forEach(function (s) {
      assert.equal(shown.indexOf(s), -1, label + ': the report holds no part of an address');
    });
    clean(w);
  });
};

S['one scan, in order: state and rows in ONE lock hold, reservation read back, lock released, then ONE HTTP call, then the outcome under the lock again'] = function (W) {
  const w = makeWorld({ plans: two() });
  const rep = run(W, w);
  assert.equal(rep.outcome, 'SEND_ACCEPTED'); assert.equal(rep.decision, 'SEND_NEW'); assert.equal(rep.delivery, 'ACCEPTED');
  assert.equal(rep.httpCalls, 1); assert.equal(w.http.length, 1); assert.equal(rep.httpStatus, 200);
  assert.equal(rep.reservation, 'STORED'); assert.equal(rep.outcomeWrite, 'STORED'); assert.equal(rep.pendingCount, 2);
  const sk = K.state.LIVE;
  assert.deepEqual(eventsOf(w, 'A'), [
    'get:' + K.mode, 'get:' + K.hook.LIVE, 'get:' + K.mention.LIVE, 'get:' + K.site, 'get:' + K.hook.TEST,
    'get:KM_CHAT_APPROVAL_LIVE_SCHEDULE', 'id',
    'lock.try', 'clock', 'get:' + sk, 'sheet', 'clock', 'get:' + sk, 'set:' + sk, 'get:' + sk, 'lock.release',
    'http',
    'lock.try', 'get:' + sk, 'set:' + sk, 'get:' + sk, 'lock.release'
  ]);
  assert.equal(w.http[0].url, HOOK.LIVE);
  const msg = text(w, 0);
  assert.ok(msg.indexOf('<users/' + MENTION.LIVE + '>') !== -1, 'the configured mention');
  assert.equal(msg.indexOf('users/all'), -1); assert.equal(msg.indexOf('[TEST'), -1);
  assert.ok(msg.indexOf('WSP-P1') !== -1 && msg.indexOf('WSP-P2') !== -1);
  const s = st(w);
  assert.equal(s.o, 'OK'); assert.equal(s.sr, 2); assert.equal(s.c.length, 2); assert.equal(s.at, T(0, 13, 0));
  assert.equal(w.lockOwner, null);
  clean(w);
  // the next scans change nothing and send nothing
  const before = rawState(w), sets = count(w, 'set:');
  [10, 10, 60].forEach(function (m) { const r = later(W, w, m); assert.equal(r.outcome, 'SKIP_NO_NEW'); assert.equal(r.httpCalls, 0); });
  assert.equal(rawState(w), before); assert.equal(count(w, 'set:'), sets); assert.equal(w.http.length, 1);
  clean(w);
};

S['TEST and LIVE are separate: own webhook, own mention, own state; neither touches the other'] = function (W) {
  const w = makeWorld({ mode: 'TEST', plans: two() });
  const liveSeed = CORE.recoveryState(T(0, 5, 0), 'LIVE', 'seed1').raw;
  w.store.set(K.state.LIVE, liveSeed);
  let rep = run(W, w);
  assert.equal(rep.outcome, 'SEND_ACCEPTED'); assert.equal(rep.mode, 'TEST');
  assert.equal(w.http.length, 1); assert.equal(w.http[0].url, HOOK.TEST);
  let msg = text(w, 0);
  assert.ok(msg.indexOf('[TEST') === 0, 'a TEST message says so first');
  assert.ok(msg.indexOf('<users/' + MENTION.TEST + '>') !== -1); assert.equal(msg.indexOf(MENTION.LIVE), -1);
  assert.equal(rawState(w, 'LIVE'), liveSeed, 'the LIVE state is untouched by a TEST scan');
  assert.equal(st(w, 'TEST').m, 'TEST');
  assert.equal(w.events.filter(function (e) { return e.indexOf(K.state.LIVE) !== -1; }).length, 0, 'a TEST scan does not even read the LIVE state');
  assert.equal(w.events.filter(function (e) { return e.indexOf(K.mention.LIVE) !== -1; }).length, 0);
  // switched to LIVE one minute later: the TEST cooldown does not hold LIVE back, and TEST state stays
  const testState = rawState(w, 'TEST');
  w.store.set(K.mode, 'LIVE'); w.store.delete(K.state.LIVE); w.t += MIN;
  rep = run(W, w, 'B');
  assert.equal(rep.outcome, 'SEND_ACCEPTED'); assert.equal(rep.mode, 'LIVE');
  assert.equal(w.http.length, 2); assert.equal(w.http[1].url, HOOK.LIVE);
  msg = text(w, 1);
  assert.ok(msg.indexOf('<users/' + MENTION.LIVE + '>') !== -1); assert.equal(msg.indexOf(MENTION.TEST), -1); assert.equal(msg.indexOf('[TEST'), -1);
  assert.equal(rawState(w, 'TEST'), testState);
  // a TEST value under the LIVE key is refused, not adopted
  w.store.set(K.state.LIVE, testState); w.t += 4 * HOUR;
  rep = run(W, w, 'B');
  assert.equal(rep.outcome, 'STATE_UNREADABLE'); assert.equal(rep.reason, 'WRONG_MODE'); assert.equal(rep.httpCalls, 0);
  assert.equal(rawState(w, 'LIVE'), testState); assert.equal(w.http.length, 2);
  clean(w);
};

S['the unit is the row Review Approve acts on: a MULTI Combined Plan is one, a row under another parent is none'] = function (W) {
  const w = makeWorld({ plans: [
    plan('P1'),
    plan('C1', { marketplace: 'MULTI' }),                       // the Combined Plan the server creates: one row, parent = itself
    plan('K1', { parent: 'C9' }), plan('K2', { parent: 'C9' }), // refused by the server on their own; no handler was found that creates them
    plan('D1', { status: 'draft' }), plan('A1', { status: 'approved' }), plan('X1', { status: 'cancelled' }),
    plan('Z1', { completed: '2026-11-27 09:00:00' }),           // pending but Done: not on the Review page
    plan('P2', { status: ' pending_approval ' }),               // the handler trims the cell
    plan('U1', { status: 'Pending_Approval' }),                 // another spelling is another status
    plan('P3', { sub: new Date(T(0, 8, 30)) }),                 // a sheet may hand a date cell back as a date
    plan('P1')                                                  // the same plan id on a second row
  ] });
  const rep = run(W, w);
  assert.equal(rep.outcome, 'SEND_ACCEPTED');
  assert.equal(rep.pendingCount, 4); assert.equal(rep.childRows, 2); assert.equal(rep.duplicateRows, 1); assert.equal(rep.invalidRows, 0);
  const msg = text(w, 0);
  assert.ok(msg.indexOf('4 Shipping Plans') !== -1);
  ['WSP-P1', 'WSP-C1', 'WSP-P2', 'WSP-P3'].forEach(function (n) { assert.ok(msg.indexOf(n) !== -1, n); });
  ['K1', 'K2', 'D1', 'A1', 'X1', 'Z1', 'U1'].forEach(function (n) { assert.equal(msg.indexOf('WSP-' + n), -1, n); });
  assert.equal(st(w).c.length, 4);
  clean(w);
  // nothing pending, read correctly: a real "none"
  const e = makeWorld({ plans: [plan('D1', { status: 'draft' })] });
  let r = run(W, e);
  assert.equal(r.outcome, 'SKIP_NOTHING_PENDING'); assert.equal(e.http.length, 0);
  // only rows under another parent
  const k = makeWorld({ plans: [plan('K1', { parent: 'C9' })] });
  r = run(W, k);
  assert.equal(r.outcome, 'SKIP_NOTHING_PENDING'); assert.equal(r.reason, 'ONLY_CHILD_ROWS'); assert.equal(k.http.length, 0);
};

S['a failed or wrong read is never "nothing pending": named outcome, state untouched, 0 HTTP'] = function (W) {
  function seeded() {
    const w = makeWorld({ plans: two() });
    assert.equal(run(W, w).outcome, 'SEND_ACCEPTED');
    w.t += 4 * HOUR;                                            // past the cooldown: an empty read would be acted on
    return w;
  }
  const cases = [
    [function (w) { w.sheetMode = 'throw'; }, 'PENDING_READ_FAILED', 'SHEET_THREW'],
    [function (w) { w.sheetMode = 'null'; }, 'PENDING_UNREADABLE', 'NO_HEADER_ROW'],
    [function (w) { w.sheetMode = 'empty'; }, 'PENDING_UNREADABLE', 'NO_HEADER_ROW'],
    [function (w) { w.values = ['not a row']; }, 'PENDING_UNREADABLE', 'NO_HEADER_ROW'],
    [function (w) { const i = HEADER.indexOf('submitted_at'); w.values = w.values.map(function (r) { const c = r.slice(); c.splice(i, 1); return c; }); }, 'PENDING_UNREADABLE', 'COLUMN_MISSING'],
    [function (w) { w.values[0] = w.values[0].concat(['status']); }, 'PENDING_UNREADABLE', 'COLUMN_TWICE'],
    [function (w) { w.values.push('not a row'); }, 'PENDING_UNREADABLE', 'ROW_NOT_A_LIST'],
    [function (w) { for (let i = 0; i < 5001; i++) w.values.push(plan('B' + i)); }, 'PENDING_UNREADABLE', 'SNAPSHOT_TOO_LARGE'],
    [function (w) { w.faults.B = { kind: 'get:' + K.state.LIVE }; }, 'STATE_READ_FAILED', 'BEFORE_ROWS'],
    [function (w) { w.faults.B = { kind: 'get:' + K.state.LIVE, nth: 1 }; w.values.push(plan('N1', { sub: taipeiStamp(w.t - MIN) })); }, 'STATE_READ_FAILED', 'BEFORE_WRITE'],
    [function (w) { w.faults.B = { kind: 'clock' }; }, 'CLOCK_INVALID', 'CLOCK_THREW'],
    [function (w) { w.faults.B = { kind: 'clock', nth: 1 }; }, 'CLOCK_INVALID', 'CLOCK_THREW'],
    [function (w) { w.faults.B = { kind: 'id' }; }, 'WORKER_ID_UNAVAILABLE', '']
  ];
  cases.forEach(function (c, i) {
    const w = seeded(), before = rawState(w);
    c[0](w);
    const rep = run(W, w, 'B');
    assert.equal(rep.outcome, c[1], 'case ' + i); assert.equal(rep.reason, c[2], 'case ' + i);
    assert.equal(rep.httpCalls, 0); assert.equal(w.http.length, 1, 'case ' + i + ': only the seeding call');
    assert.equal(rawState(w), before, 'case ' + i + ': the state is untouched');
    assert.equal(w.lockOwner, null, 'the lock is released');
    clean(w);
  });
  // the difference it makes: a read that really shows no pending plan DOES change the state
  const w = seeded(), before = rawState(w);
  w.values = [HEADER.slice()];
  const rep = run(W, w, 'B');
  assert.equal(rep.outcome, 'SKIP_NOTHING_PENDING'); assert.equal(rep.stateWrite, 'STORED');
  assert.notEqual(rawState(w), before); assert.equal(st(w).c.length, 0); assert.equal(w.http.length, 1);
  // a state read that fails does not go on to read the sheet
  const x = seeded();
  x.faults.B = { kind: 'get:' + K.state.LIVE };
  const sheets = count(x, 'sheet');
  run(W, x, 'B');
  assert.equal(count(x, 'sheet'), sheets);
};

S['lock: busy or failing at the scan = no read, no HTTP; a release that fails = no HTTP; busy at the outcome = no overwrite, no resend'] = function (W) {
  // busy
  let w = makeWorld({ plans: two() });
  w.lockOwner = 'X';
  let rep = run(W, w);
  assert.equal(rep.outcome, 'LOCK_BUSY'); assert.equal(rep.httpCalls, 0); assert.equal(w.http.length, 0);
  assert.equal(count(w, 'sheet'), 0); assert.equal(count(w, 'get:' + K.state.LIVE), 0); assert.equal(count(w, 'set:'), 0);
  assert.equal(w.lockOwner, 'X', 'another holder is not released');
  clean(w);
  // tryLock throws
  w = makeWorld({ plans: two() });
  w.faults.A = { kind: 'lock.try' };
  rep = run(W, w);
  assert.equal(rep.outcome, 'LOCK_ERROR'); assert.equal(w.http.length, 0); assert.equal(count(w, 'sheet'), 0);
  clean(w);
  // the release after a confirmed reservation fails: no HTTP call; the reservation is settled as not sent
  w = makeWorld({ plans: two() });
  w.faults.A = { kind: 'lock.release' };
  rep = run(W, w);
  assert.equal(rep.outcome, 'LOCK_RELEASE_FAILED'); assert.equal(rep.lockReleaseFailed, true);
  assert.equal(rep.httpCalls, 0); assert.equal(w.http.length, 0);
  assert.equal(rep.reservation, 'SETTLED_NOT_SENT'); assert.equal(st(w).o, 'NS', 'stored as not sent, not as a Google refusal'); assert.equal(st(w).c.length, 0);
  assertNotSentReport(rep);
  clean(w);
  assert.equal(later(W, w, 10).outcome, 'SKIP_COOLDOWN');
  rep = later(W, w, 180);
  assert.equal(rep.outcome, 'SEND_ACCEPTED'); assert.equal(w.http.length, 1); assertCooldown(w);
  // busy when the outcome is to be stored: the call was made once; nothing is forced, nothing is resent
  w = makeWorld({ plans: two() });
  w.hook = function (worker, kind) { if (worker === 'A' && kind === 'http') w.lockOwner = 'X'; };
  rep = run(W, w);
  assert.equal(rep.outcome, 'SEND_ACCEPTED'); assert.equal(rep.httpCalls, 1); assert.equal(rep.outcomeWrite, 'LOCK_BUSY');
  assert.equal(st(w).o, 'A', 'the outcome is not stored without the lock');
  assert.equal(w.lockOwner, 'X');
  clean(w);
  w.hook = null;
  assert.equal(later(W, w, 10).httpCalls, 0);
  assert.equal(later(W, w, 6).httpCalls, 0);
  assert.equal(st(w).o, 'UNK', 'an attempt with no stored outcome becomes unknown, not unsent');
  assert.equal(later(W, w, 175).outcome, 'SKIP_NO_NEW');
  assert.equal(w.http.length, 1);
  clean(w);
};

S['reservation not stored or not confirmed by the read-back: no HTTP call'] = function (W) {
  // the write throws and nothing was stored
  let w = makeWorld({ plans: two() });
  w.setOnce = 'throw';
  let rep = run(W, w);
  assert.equal(rep.outcome, 'STATE_WRITE_FAILED'); assert.equal(rep.stateWrite, 'WRITE_FAILED'); assert.equal(rep.reservation, 'NOT_STORED');
  assert.equal(rep.httpCalls, 0); assert.equal(w.http.length, 0); assert.equal(rawState(w), null); assert.equal(w.lockOwner, null);
  rep = later(W, w, 10);
  assert.equal(rep.outcome, 'SEND_ACCEPTED'); assert.equal(w.http.length, 1);
  clean(w);
  // the write is accepted but nothing is stored: only the read-back can see it
  w = makeWorld({ plans: two() });
  w.setOnce = 'drop';
  rep = run(W, w);
  assert.equal(rep.outcome, 'READBACK_MISMATCH'); assert.equal(rep.reservation, 'NOT_STORED');
  assert.equal(rep.httpCalls, 0); assert.equal(w.http.length, 0); assert.equal(rawState(w), null);
  clean(w);
  // the write stores the value and THEN throws: no send; the stored reservation is settled as not sent
  w = makeWorld({ plans: two() });
  w.setOnce = 'throwAfterWrite';
  rep = run(W, w);
  assert.equal(rep.outcome, 'STATE_WRITE_FAILED'); assert.equal(rep.reservation, 'SETTLED_NOT_SENT');
  assert.equal(rep.httpCalls, 0); assert.equal(w.http.length, 0);
  assert.equal(st(w).o, 'NS'); assert.equal(st(w).a.length, 0); assert.equal(st(w).c.length, 0, 'its plans are not taken as told');
  assertNotSentReport(rep);
  assert.equal(later(W, w, 10).httpCalls, 0);
  assert.equal(later(W, w, 175).outcome, 'SEND_ACCEPTED');
  assert.equal(w.http.length, 1); assertCooldown(w);
  clean(w);
  // the read-back itself fails
  w = makeWorld({ plans: two() });
  w.faults.A = { kind: 'get:' + K.state.LIVE, nth: 2 };
  rep = run(W, w);
  assert.equal(rep.outcome, 'READBACK_FAILED'); assert.equal(rep.reservation, 'SETTLED_NOT_SENT');
  assert.equal(rep.httpCalls, 0); assert.equal(w.http.length, 0); assert.equal(st(w).o, 'NS');
  assertNotSentReport(rep);
  clean(w);
  // the store keeps a cut-off value: no send, and the unreadable value is left for a person
  w = makeWorld({ plans: two() });
  w.setOnce = 'truncate';
  rep = run(W, w);
  assert.equal(rep.outcome, 'READBACK_MISMATCH'); assert.equal(rep.reservation, 'UNSETTLED');
  assert.equal(rep.httpCalls, 0); assert.equal(w.http.length, 0);
  const broken = rawState(w);
  [10, 200, 1440].forEach(function (m) { const r = later(W, w, m); assert.equal(r.outcome, 'STATE_UNREADABLE'); assert.equal(r.httpCalls, 0); });
  assert.equal(rawState(w), broken); assert.equal(w.http.length, 0);
  clean(w);
  // a housekeeping write that fails is reported and sends nothing
  w = makeWorld({ plans: two() });
  run(W, w);
  w.values = [HEADER.slice(), plan('P1')];
  w.setMode = 'throw';
  rep = later(W, w, 10);
  assert.equal(rep.outcome, 'SKIP_NO_NEW'); assert.equal(rep.stateWrite, 'WRITE_FAILED'); assert.equal(rep.httpCalls, 0); assert.equal(w.http.length, 1);
  clean(w);
};

S['oversize state: a stored one is unreadable and stays; one that would be written is not written; 0 HTTP'] = function (W) {
  let w = makeWorld({ plans: two() });
  const big = new Array(4002).join('x');
  w.store.set(K.state.LIVE, big);
  let rep = run(W, w);
  assert.equal(rep.outcome, 'STATE_UNREADABLE'); assert.equal(rep.reason, 'OVERSIZED');
  assert.equal(w.http.length, 0); assert.equal(rawState(w), big); assert.equal(count(w, 'set:'), 0); assert.equal(count(w, 'sheet'), 0);
  clean(w);
  // a core that hands back too long a value (cannot happen with the real one; the guard is the wrapper's own)
  const fat = Object.assign({}, CORE, { decide: function () { const d = CORE.decide.apply(null, arguments); if (d.store) d.stateRaw = d.stateRaw + new Array(5000).join(' '); return d; } });
  w = makeWorld({ plans: two() });
  rep = run(W, w, 'A', fat);
  assert.equal(rep.outcome, 'STATE_OVERSIZE'); assert.equal(rep.httpCalls, 0); assert.equal(w.http.length, 0);
  assert.equal(count(w, 'set:'), 0); assert.equal(rawState(w), null);
  clean(w);
};

S['stale snapshot: a slow or back-dated read is refused; a state changed under the lock is not overwritten'] = function (W) {
  // the row read took longer than a snapshot may be old
  let w = makeWorld({ plans: two() });
  w.sheetDelayMs = 61000;
  let rep = run(W, w);
  assert.equal(rep.outcome, 'SNAPSHOT_STALE'); assert.equal(rep.reason, 'TOO_OLD');
  assert.equal(rep.httpCalls, 0); assert.equal(w.http.length, 0); assert.equal(count(w, 'set:'), 0); assert.equal(rawState(w), null);
  clean(w);
  // exactly at the limit it is used
  w = makeWorld({ plans: two() });
  w.sheetDelayMs = 60000;
  rep = run(W, w);
  assert.equal(rep.outcome, 'SEND_ACCEPTED'); assert.equal(w.http.length, 1);
  assert.equal(st(w).sn, T(0, 13, 0), 'the snapshot carries the time from before the rows were read');
  assert.equal(st(w).at, T(0, 13, 1), 'the cooldown runs from the decision');
  // the clock went backwards during the read
  w = makeWorld({ plans: two() });
  w.sheetDelayMs = -5000;
  rep = run(W, w);
  assert.equal(rep.outcome, 'SNAPSHOT_STALE'); assert.equal(rep.reason, 'TAKEN_AFTER_NOW'); assert.equal(w.http.length, 0);
  // a writer that ignores the lock changes the state while the rows are being read
  w = makeWorld({ plans: two() });
  const other = CORE.recoveryState(T(0, 12, 59), 'LIVE', 'other1').raw;
  w.hook = function (worker, kind) { if (worker === 'A' && kind === 'sheet') w.store.set(K.state.LIVE, other); };
  rep = run(W, w);
  assert.equal(rep.outcome, 'STATE_CHANGED_UNDER_LOCK'); assert.equal(rep.httpCalls, 0); assert.equal(w.http.length, 0);
  assert.equal(rawState(w), other, 'the value of the other writer is kept');
  assert.equal(count(w, 'set:'), 0);
  clean(w);
};

S['every HTTP result has its own class; one call per scan; an unknown delivery is never sent again as if unsent'] = function (W) {
  const timeout = function () { const e = new Error(LEAK_EXC + ' timeout'); e.kmTimeout = true; throw e; };
  const cases = [
    // respond, delivery, detail, stored outcome, calls after the cooldown
    [function (n) { return { status: 200, body: okBody(n) }; }, 'ACCEPTED', 'HTTP_2XX', 'OK', 0],
    [function () { return { status: 200, body: '' }; }, 'UNKNOWN', 'HTTP_2XX_ODD_BODY', 'UNK', 0],
    [function () { return { status: 200, body: 'ok ' + LEAK_BODY }; }, 'UNKNOWN', 'HTTP_2XX_ODD_BODY', 'UNK', 0],
    [function () { return { status: 200, body: '{}' }; }, 'UNKNOWN', 'HTTP_2XX_ODD_BODY', 'UNK', 0],
    [function () { return { status: 200, body: '[]' }; }, 'UNKNOWN', 'HTTP_2XX_ODD_BODY', 'UNK', 0],
    [function () { return { status: 200, body: JSON.stringify({ name: 'users/1' }) }; }, 'UNKNOWN', 'HTTP_2XX_ODD_BODY', 'UNK', 0],
    [function () { return { status: 200, body: JSON.stringify({ name: 7 }) }; }, 'UNKNOWN', 'HTTP_2XX_ODD_BODY', 'UNK', 0],
    [function () { return { status: 200 }; }, 'UNKNOWN', 'HTTP_2XX_ODD_BODY', 'UNK', 0],
    [function () { return { status: 204, body: '' }; }, 'UNKNOWN', 'HTTP_2XX_ODD_BODY', 'UNK', 0],
    [function (n) { return { status: 200, body: okBody(n) + new Array(100002).join(' ') }; }, 'UNKNOWN', 'HTTP_2XX_ODD_BODY', 'UNK', 0],
    [function () { return { status: 400, body: errBody(400) }; }, 'REJECTED', 'HTTP_4XX', 'REJ', 1],
    [function () { return { status: 401, body: errBody(401) }; }, 'REJECTED', 'HTTP_4XX', 'REJ', 1],
    [function () { return { status: 403, body: errBody(403) }; }, 'REJECTED', 'HTTP_4XX', 'REJ', 1],
    [function () { return { status: 404, body: errBody(404) }; }, 'REJECTED', 'HTTP_4XX', 'REJ', 1],
    [function () { return { status: 429, body: errBody(429) }; }, 'RATE_LIMITED', 'HTTP_429', 'RL', 1],
    [function () { return { status: 500, body: errBody(500) }; }, 'UNKNOWN', 'HTTP_5XX', 'UNK', 0],
    [function () { return { status: 503, body: errBody(503) }; }, 'UNKNOWN', 'HTTP_5XX', 'UNK', 0],
    [function () { return { status: 302, body: '' }; }, 'UNKNOWN', 'HTTP_OTHER', 'UNK', 0],
    [function () { return { status: 100, body: '' }; }, 'UNKNOWN', 'HTTP_OTHER', 'UNK', 0],
    [function () { throw new Error(LEAK_EXC + ' network'); }, 'UNKNOWN', 'EXCEPTION', 'UNK', 0],
    [timeout, 'UNKNOWN', 'TIMEOUT', 'UNK', 0],
    [function () { return null; }, 'UNKNOWN', 'ODD_RESPONSE', 'UNK', 0],
    [function () { return 'OK'; }, 'UNKNOWN', 'ODD_RESPONSE', 'UNK', 0],
    [function () { return { status: '200', body: okBody(0) }; }, 'UNKNOWN', 'ODD_RESPONSE', 'UNK', 0]
  ];
  cases.forEach(function (c, i) {
    const w = makeWorld({ plans: two() });
    let first = true;
    w.respond = function (n) { if (first) { first = false; return c[0](n); } return { status: 200, body: okBody(n) }; };
    const rep = run(W, w);
    assert.equal(rep.httpCalls, 1, 'case ' + i); assert.equal(w.http.length, 1, 'case ' + i + ': exactly one call, never repeated');
    assert.equal(rep.delivery, c[1], 'case ' + i); assert.equal(rep.deliveryDetail, c[2], 'case ' + i);
    assert.equal(rep.outcome, 'SEND_' + c[1]); assert.equal(rep.outcomeWrite, 'STORED', 'case ' + i);
    const s = st(w);
    assert.equal(s.o, c[3], 'case ' + i); assert.equal(s.at, T(0, 13, 0), 'the cooldown starts at the attempt whatever came back');
    assert.equal(s.c.length, c[3] === 'OK' || c[3] === 'UNK' ? 2 : 0, 'case ' + i);
    assert.equal(w.lockOwner, null);
    // inside the cooldown nothing follows, whatever the class
    [10, 10, 100].forEach(function (m) { assert.equal(later(W, w, m).httpCalls, 0, 'case ' + i); });
    // after it: a definite refusal is still un-notified; accepted and unknown are not sent again
    const rep2 = later(W, w, 70);
    assert.equal(rep2.httpCalls, c[4], 'case ' + i); assert.equal(w.http.length, 1 + c[4], 'case ' + i);
    assertCooldown(w); clean(w);
  });
};

// How many adapter calls one undisturbed sending scan makes, and where the landmarks are.
function soloShape(W) {
  const w = makeWorld({ plans: two() });
  run(W, w);
  const ev = eventsOf(w, 'A');
  return { n: ev.length, set: ev.indexOf('set:' + K.state.LIVE), http: ev.indexOf('http') };
}

S['two workers, the second started before EVERY adapter call of the first: exactly one HTTP call'] = function (W) {
  const shape = soloShape(W);
  assert.ok(shape.n >= 15 && shape.set > 0 && shape.http > shape.set);
  for (let k = 0; k <= shape.n; k++) {
    const w = makeWorld({ plans: two() });
    let fired = false, repB = null;
    w.hook = function (worker, kind, n) {
      if (worker !== 'A' || n !== k || fired) return;
      fired = true;
      w.t += 1000;
      repB = run(W, w, 'B');
    };
    const repA = run(W, w, 'A');
    if (!fired) { w.t += 1000; repB = run(W, w, 'B'); }
    assert.equal(w.http.length, 1, 'boundary ' + k + ': one message, not two and not none');
    assert.equal(repA.httpCalls + repB.httpCalls, 1, 'boundary ' + k);
    const s = st(w);
    assert.equal(s.o, 'OK', 'boundary ' + k + ': the sender stored its outcome'); assert.equal(s.c.length, 2); assert.equal(s.a.length, 0);
    assert.ok(s.rid.indexOf('-' + w.http[0].worker + 'x') > 0, 'boundary ' + k + ': the stored reservation is the sender own');
    assert.equal(w.lockOwner, null);
    clean(w);
    // and nothing follows
    assert.equal(later(W, w, 10).httpCalls, 0); assert.equal(w.http.length, 1);
  }
};

S['two workers, begin / send / settle interleaved in all 20 orders: exactly one HTTP call'] = function (W) {
  const orders = [];
  (function gen(a, b, acc) {
    if (a === 3 && b === 3) { orders.push(acc); return; }
    if (a < 3) gen(a + 1, b, acc.concat(['A']));
    if (b < 3) gen(a, b + 1, acc.concat(['B']));
  })(0, 0, []);
  assert.equal(orders.length, 20);
  orders.forEach(function (order) {
    const w = makeWorld({ plans: two() });
    const ad = { A: adapters(w, 'A'), B: adapters(w, 'B') }, step = { A: 0, B: 0 }, ticket = {};
    order.forEach(function (who) {
      w.t += 500;
      if (step[who] === 0) ticket[who] = W.begin(CORE, ad[who]);
      else if (step[who] === 1) W.send(CORE, ad[who], ticket[who]);
      else W.settle(CORE, ad[who], ticket[who]);
      step[who]++;
    });
    checkReport(ticket.A.report); checkReport(ticket.B.report);
    assert.equal(w.http.length, 1, order.join('') + ': one message');
    assert.equal(ticket.A.report.httpCalls + ticket.B.report.httpCalls, 1);
    assert.equal(st(w).o, 'OK', order.join('')); assert.equal(w.lockOwner, null);
    clean(w);
  });
};

S['one adapter call fails, at every position: nothing before the HTTP call can cause one; no second message inside the cooldown'] = function (W) {
  const shape = soloShape(W);
  for (let k = 0; k < shape.n; k++) {
    const w = makeWorld({ plans: two() });
    w.faults.A = { failAt: k };
    const rep = run(W, w, 'A');
    if (k < shape.http) {
      assert.equal(rep.httpCalls, 0, 'fault ' + k); assert.equal(w.http.length, 0, 'fault ' + k + ': no HTTP call after a failure');
      assert.equal(rep.outcome.indexOf('SEND_'), -1, 'fault ' + k); assert.equal(rep.delivery, 'NOT_ATTEMPTED');
    } else if (k === shape.http) {
      assert.equal(rep.httpCalls, 1); assert.equal(rep.delivery, 'UNKNOWN'); assert.equal(w.http.length, 0);
    } else {
      assert.equal(rep.httpCalls, 1); assert.equal(rep.delivery, 'ACCEPTED'); assert.equal(w.http.length, 1);
    }
    clean(w);
    [10, 6, 175].forEach(function (m) { later(W, w, m); });
    assertCooldown(w); clean(w);
    assert.equal(CORE.parseState(rawState(w), 'LIVE').status, 'OK', 'fault ' + k + ': the state is readable afterwards');
    // a single failure before the call costs a delay, not the notice; a call whose answer was lost is not repeated
    assert.equal(w.http.length, k === shape.http ? 0 : 1, 'fault ' + k);
  }
};

S['the worker dies at every position (crash before the HTTP call, crash between the call and the outcome write): never two messages'] = function (W) {
  const shape = soloShape(W);
  for (let k = 0; k < shape.n; k++) {
    const w = makeWorld({ plans: two() });
    w.faults.A = { deadFrom: k };
    W.runScan(CORE, adapters(w, 'A'));
    const sentByA = w.http.length;
    assert.equal(sentByA, k > shape.http ? 1 : 0, 'death at ' + k);
    clean(w);
    [10, 6, 175].forEach(function (m) { later(W, w, m); });       // the lock is freed when an execution ends
    assertCooldown(w); clean(w);
    assert.equal(CORE.parseState(rawState(w), 'LIVE').status, 'OK');
    // Died before anything was stored: the next scan sends. Died with the reservation stored but
    // before the call: NOT sent and NOT retried as new (stated limit; the plans are counted
    // at the next daily reminder that is not skipped by the cooldown). Died after the call: not sent again.
    const expected = k <= shape.set ? 1 : (k <= shape.http ? 0 : 1);
    assert.equal(w.http.length, expected, 'death at ' + k);
    // here no cooldown is running at the next daily window, so that daily reminder counts both plans
    w.lockOwner = null; w.t = T(1, 10, 7);
    const rep = run(W, w, 'B');
    assert.equal(rep.decision, 'SEND_DAILY', 'death at ' + k); assert.equal(w.http.length, expected + 1);
    assert.ok(text(w, w.http.length - 1).indexOf('2 Shipping Plans') !== -1);
    assertCooldown(w);
  }
  // the two named cases, with the worker stopped between the steps
  let w = makeWorld({ plans: two() });
  let t = W.begin(CORE, adapters(w, 'A'));                         // reservation stored and confirmed; the worker stops here
  assert.equal(t.send, true); assert.equal(w.http.length, 0); assert.equal(st(w).o, 'A'); assert.equal(w.lockOwner, null);
  assert.equal(later(W, w, 10).httpCalls, 0);
  assert.equal(later(W, w, 6).httpCalls, 0); assert.equal(st(w).o, 'UNK');
  assert.equal(later(W, w, 175).outcome, 'SKIP_NO_NEW');
  assert.equal(w.http.length, 0, 'crash between persist and HTTP: 0 calls, and no automatic resend');
  w = makeWorld({ plans: two() });
  t = W.begin(CORE, adapters(w, 'A'));
  W.send(CORE, adapters(w, 'A'), t);                               // the call is made; the worker stops before settle
  assert.equal(w.http.length, 1); assert.equal(st(w).o, 'A');
  [10, 6, 175].forEach(function (m) { assert.equal(later(W, w, m).httpCalls, 0); });
  assert.equal(st(w).o, 'UNK');
  assert.equal(w.http.length, 1, 'crash between HTTP and the outcome write: 1 call, never a second');
  clean(w);
};

S['the outcome write compares reservations: a late worker does not overwrite another worker or a settled attempt'] = function (W) {
  // A sent, then stalls. Its attempt goes stale; later B reserves for a new plan. A wakes up.
  let w = makeWorld({ plans: two() });
  const a = adapters(w, 'A'), b = adapters(w, 'B');
  const tA = W.begin(CORE, a);
  W.send(CORE, a, tA);
  assert.equal(w.http.length, 1);
  later(W, w, 16);
  assert.equal(st(w).o, 'UNK');
  w.t = T(0, 16, 10);
  w.values.push(plan('P3', { sub: taipeiStamp(w.t - MIN) }));
  const tB = W.begin(CORE, b);
  assert.equal(tB.send, true);
  const reserved = rawState(w);
  assert.equal(st(w).o, 'A'); assert.ok(st(w).rid.indexOf('-Bx') > 0);
  W.settle(CORE, a, tA);
  assert.equal(tA.report.outcomeWrite, 'RESERVATION_NOT_CURRENT');
  assert.equal(rawState(w), reserved, 'the other worker reservation is untouched');
  W.send(CORE, b, tB); W.settle(CORE, b, tB);
  assert.equal(tB.report.outcomeWrite, 'STORED'); assert.equal(st(w).o, 'OK'); assert.equal(st(w).c.length, 3);
  assert.equal(w.http.length, 2); assertCooldown(w); clean(w);
  checkReport(tA.report); checkReport(tB.report);
  // A sent, its attempt was meanwhile settled as unknown by a later scan. A's late answer is not written over it.
  w = makeWorld({ plans: two() });
  const a2 = adapters(w, 'A');
  const t2 = W.begin(CORE, a2);
  W.send(CORE, a2, t2);
  later(W, w, 16);
  const settled = rawState(w);
  assert.equal(st(w).o, 'UNK');
  W.settle(CORE, a2, t2);
  assert.equal(t2.report.outcomeWrite, 'ALREADY_SETTLED'); assert.equal(rawState(w), settled);
  // the state vanished (a person deleted the key): nothing is recreated from memory
  w = makeWorld({ plans: two() });
  const a3 = adapters(w, 'A');
  const t3 = W.begin(CORE, a3);
  W.send(CORE, a3, t3);
  w.store.delete(K.state.LIVE);
  W.settle(CORE, a3, t3);
  assert.equal(t3.report.outcomeWrite, 'STATE_ABSENT'); assert.equal(rawState(w), null);
  assert.equal(w.http.length, 1); clean(w);
};

S['one ticket, one call: send twice, settle twice, send without a confirmed reservation'] = function (W) {
  let w = makeWorld({ plans: two() });
  const a = adapters(w, 'A');
  const t = W.begin(CORE, a);
  W.send(CORE, a, t); W.send(CORE, a, t);
  assert.equal(w.http.length, 1);
  W.settle(CORE, a, t);
  const after = rawState(w), sets = count(w, 'set:');
  W.settle(CORE, a, t);
  assert.equal(rawState(w), after); assert.equal(count(w, 'set:'), sets);
  // a ticket that was refused cannot send
  w = makeWorld({ plans: two() });
  w.lockOwner = 'X';
  const b = adapters(w, 'A');
  const t2 = W.begin(CORE, b);
  W.send(CORE, b, t2); W.settle(CORE, b, t2);
  assert.equal(t2.send, false); assert.equal(w.http.length, 0); assert.equal(t2.report.outcome, 'LOCK_BUSY');
};

S['201 unchanged plans through the wrapper: one notice, then silence every 30 minutes, then the daily; 2 HTTP calls in all'] = function (W) {
  const plans = [];
  for (let i = 0; i < 201; i++) plans.push(plan('Q' + ('000' + i).slice(-3), { sub: '2026-11-27 08:' + ('0' + (i % 60)).slice(-2) + ':00' }));
  const w = makeWorld({ plans: plans });
  let rep = run(W, w);
  assert.equal(rep.outcome, 'SEND_ACCEPTED'); assert.equal(rep.health, 'DEGRADED'); assert.equal(rep.pendingCount, 201); assert.equal(rep.newCount, 201);
  assert.ok(text(w, 0).indexOf('201 Shipping Plans') !== -1);
  assert.equal(st(w).c.length, 200); assert.ok(st(w).hw > 0);
  const stored = rawState(w), sets = count(w, 'set:');
  while (w.t + 30 * MIN < T(1, 10, 0)) {
    rep = later(W, w, 30);
    assert.equal(rep.outcome, 'SKIP_NO_NEW', taipeiStamp(w.t)); assert.equal(rep.httpCalls, 0); assert.equal(rep.health, 'DEGRADED'); assert.equal(rep.newCount, 0);
  }
  assert.equal(w.http.length, 1, 'no repeat at 16:00, 19:00, ...');
  assert.equal(rawState(w), stored, 'and no state write per scan'); assert.equal(count(w, 'set:'), sets);
  w.lockOwner = null; w.t = T(1, 10, 7);
  rep = run(W, w, 'B');
  assert.equal(rep.decision, 'SEND_DAILY'); assert.equal(rep.outcome, 'SEND_ACCEPTED'); assert.equal(rep.pendingCount, 201);
  assert.ok(text(w, 1).indexOf('Daily reminder: 201 Shipping Plans') !== -1);
  assert.equal(later(W, w, 10).httpCalls, 0);
  assert.equal(w.http.length, 2); assertCooldown(w); clean(w);
};

S['daily reminder through the wrapper: sent at whatever minute the scan fires after 10:00, obeys the cooldown, no catch-up that day'] = function (W) {
  const w = makeWorld({ t: T(0, 9, 0), plans: two() });
  assert.equal(run(W, w).outcome, 'SEND_ACCEPTED');                // 09:00, new plans
  w.t = T(0, 10, 7);
  let rep = run(W, w, 'B');
  assert.equal(rep.outcome, 'SKIP_DAILY_IN_COOLDOWN'); assert.equal(rep.httpCalls, 0);
  [T(0, 10, 57), T(0, 11, 7), T(0, 12, 7), T(0, 15, 7), T(0, 23, 57)].forEach(function (at) {
    w.t = at;
    assert.equal(run(W, w, 'B').httpCalls, 0, 'no catch-up at ' + taipeiStamp(at));
  });
  assert.equal(w.http.length, 1);
  w.t = T(1, 10, 7);                                                // the trigger does not fire at 10:00:00
  rep = run(W, w, 'B');
  assert.equal(rep.decision, 'SEND_DAILY'); assert.equal(rep.outcome, 'SEND_ACCEPTED');
  w.t = T(1, 10, 17);
  rep = run(W, w, 'B');
  assert.equal(rep.outcome, 'SKIP_DAILY_ALREADY_DONE'); assert.equal(rep.httpCalls, 0);
  assert.equal(w.http.length, 2); assertCooldown(w); clean(w);
};

S['an unreadable state is never reset by the wrapper: every scan refuses, the value stays, 0 HTTP'] = function (W) {
  ['not json', '{}', '{"v":1}', CORE.recoveryState(T(0, 5, 0), 'TEST', 'seed1').raw].forEach(function (bad) {
    const w = makeWorld({ plans: two() });
    w.store.set(K.state.LIVE, bad);
    [0, 10, 200, 1440].forEach(function (m) {
      w.t += m * MIN;
      const rep = run(W, w);
      assert.equal(rep.outcome, 'STATE_UNREADABLE'); assert.equal(rep.httpCalls, 0);
    });
    assert.equal(rawState(w), bad); assert.equal(w.http.length, 0); assert.equal(count(w, 'set:'), 0); assert.equal(count(w, 'sheet'), 0);
    clean(w);
  });
};

// ------------------------------------------------------------------ run the scenarios against the candidate

Object.keys(S).forEach(function (name) { test(name, function () { S[name](WRAP); }); });

test('the stand-ins themselves: the lock excludes, a hook starts a second worker, a planned fault throws', function () {
  const w = makeWorld({});
  const a = adapters(w, 'A'), b = adapters(w, 'B');
  assert.equal(a.lock.tryLock(1000), true); assert.equal(b.lock.tryLock(1000), false); assert.equal(a.lock.tryLock(1000), true);
  b.lock.releaseLock(); assert.equal(w.lockOwner, 'A');
  a.lock.releaseLock(); assert.equal(b.lock.tryLock(1000), true);
  b.props.setProperty(K.state.LIVE, 'x'); assert.equal(b.props.getProperty(K.state.LIVE), 'x');
  assert.deepEqual(w.violations, []);
  a.props.getProperty(K.state.LIVE);
  assert.equal(w.violations.length, 1, 'a state read without the lock is recorded');
  a.http.post('u', 'b'); assert.equal(w.violations.length, 1);
  b.http.post('u', 'b'); assert.equal(w.violations.length, 2, 'an HTTP call while holding the lock is recorded');
  w.faults.A = { kind: 'clock' };
  assert.throws(function () { a.clock.now(); });
  assert.equal(a.clock.now(), w.t);
});

test('the wrapper is a self-contained candidate: no service names, no clock read, ES5, ASCII, outside the active folder, core untouched', function () {
  assert.equal(WRAP_SRC.indexOf(BACKSLASH), -1, 'no backslash in the wrapper source (keeps the scan below simple)');
  // strip comments, leaving string contents alone (the source has single-quoted strings without escapes)
  let code = '', i = 0, q = false;
  while (i < WRAP_SRC.length) {
    const c = WRAP_SRC[i], d = WRAP_SRC[i + 1];
    if (q) { code += c; if (c === "'") q = false; i++; continue; }
    if (c === "'") { q = true; code += c; i++; continue; }
    if (c === '/' && d === '*') { const e = WRAP_SRC.indexOf('*/', i + 2); assert.ok(e > 0); i = e + 2; continue; }
    if (c === '/' && d === '/') { const e = WRAP_SRC.indexOf(LF, i); i = e < 0 ? WRAP_SRC.length : e; continue; }
    code += c; i++;
  }
  ['SpreadsheetApp', 'PropertiesService', 'UrlFetchApp', 'LockService', 'CacheService', 'ScriptApp', 'Utilities', 'Session', 'Date.now', 'new Date', 'Intl', 'toLocale',
    'console', 'require(', 'fetch(', 'XMLHttpRequest', 'process.', 'Math.random', 'setTimeout', 'deleteProperty', 'deleteAllProperties', 'setProperties', 'users/all', 'KM_SRC_'].forEach(function (word) {
    assert.equal(code.indexOf(word), -1, 'the wrapper must not use ' + word);
  });
  const words = code.split(/[^A-Za-z0-9_$]+/);
  ['let', 'const', 'class', 'async', 'await', 'Map', 'Set', 'Promise', 'Symbol'].forEach(function (kw) { assert.equal(words.indexOf(kw), -1, 'ES5 only: ' + kw); });
  assert.equal(code.indexOf('=>'), -1); assert.equal(code.indexOf('`'), -1);
  for (let j = 0; j < WRAP_SRC.length; j++) { const cc = WRAP_SRC.charCodeAt(j); assert.ok(cc === 10 || (cc >= 32 && cc <= 126), 'ASCII source at ' + j); }
  assert.deepEqual(Object.keys(require(WRAP_PATH)).sort(), Object.keys(WRAP).sort());
  assert.equal(path.dirname(WRAP_PATH).split(path.sep).slice(-3).join('/'), 'specs/candidates/chat-approval-wrapper', 'candidate folder, not the active Apps Script folder');
  assert.deepEqual(fs.readdirSync(path.dirname(WRAP_PATH)), ['chat-approval-wrapper-candidate.js']);
  assert.deepEqual(fs.readdirSync(path.dirname(CORE_PATH)), ['chat-approval-cooldown-core.js'], 'the core folder still holds the core alone');
  // not loaded by the site (only *.html at the repository root is read here, nothing else)
  const ROOT = path.join(__dirname, '..', '..');
  const hits = fs.readdirSync(ROOT).filter(function (f) { return f.slice(-5) === '.html' && fs.readFileSync(path.join(ROOT, f), 'utf8').indexOf('chat-approval') !== -1; });
  assert.deepEqual(hits, []);
  // the wrapper's key names are the documented ones
  assert.equal(WRAP.MODE_KEY, K.mode); assert.equal(WRAP.SITE_URL_KEY, K.site);
  ['TEST', 'LIVE'].forEach(function (m) { assert.equal(WRAP.webhookKey(m), K.hook[m]); assert.equal(WRAP.mentionKey(m), K.mention[m]); assert.equal(WRAP.stateKey(m), K.state[m]); });
});

// ------------------------------------------------------------------ mutants

const MUTANTS = [
  ['W01 the HTTP call is made INSIDE the lock (the lock is not released first)',
    'var released = release(ad.lock);', 'var released = true;'],
  ['W02 no read-back: the reservation is assumed stored',
    'try { back = props.getProperty(key); } catch (eBack) { readOk = false; }', 'back = d.stateRaw;'],
  ['W03 a failed reservation write does not stop the send',
    'try { props.setProperty(key, d.stateRaw); } catch (eSet) { wrote = false; }', 'try { props.setProperty(key, d.stateRaw); } catch (eSet) { wrote = true; }'],
  ['W04 the outcome is written without comparing reservations (whatever is stored gets settled)',
    'var ao = core.applyOutcome(cur, reservation, outcome);', 'var ao = core.applyOutcome(cur, { rid: JSON.parse(cur).rid, at: JSON.parse(cur).at, mode: reservation.mode }, outcome);'],
  ['W05 the outcome is written although the lock was busy',
    "if (!locked) return 'LOCK_BUSY';", 'if (!locked) locked = true;'],
  ['W06 the scan goes on although the lock was busy',
    "if (!locked) { fail(rep, 'LOCK_BUSY', ''); return t; }", 'if (!locked) { locked = true; }'],
  ['W07 a failed sheet read is taken as "nothing pending"',
    "try { values = ad.sheet.readShippingPlans(); } catch (eSheet) { return fail(rep, 'PENDING_READ_FAILED', 'SHEET_THREW'); }", 'try { values = ad.sheet.readShippingPlans(); } catch (eSheet) { values = [COLUMNS]; }'],
  ['W08 a range without a header is taken as "nothing pending"',
    "if (!isArray(values) || values.length < 1 || !isArray(values[0])) return { ok: false, reason: 'NO_HEADER_ROW', rows: null };", "if (!isArray(values) || values.length < 1 || !isArray(values[0])) return { ok: true, reason: '', rows: [] };"],
  ['W09 a missing column is tolerated',
    "if (!has(idx, COLUMNS[i])) return { ok: false, reason: 'COLUMN_MISSING', rows: null };", ''],
  ['W10 automatic retry after a server error',
    'res = ad.http.post(t.webhook, t.body);', 'res = ad.http.post(t.webhook, t.body); if (res && res.status >= 500) res = ad.http.post(t.webhook, t.body);'],
  ['W11 a thrown or timed-out call is stored as "definitely not delivered" (so it is announced again)',
    'outcome = { type: detail };', "outcome = { type: 'HTTP', status: 408 };"],
  ['W12 a 2xx answer with an odd body is stored as accepted',
    "else { detail = 'HTTP_2XX_ODD_BODY'; outcome = { type: 'ODD_BODY' }; }", "else { detail = 'HTTP_2XX_ODD_BODY'; outcome = { type: 'HTTP', status: status }; }"],
  ['W13 mode OFF reads a second property',
    'var g0 = core.gate({ mode: mode });', 'props.getProperty(SITE_URL_KEY); var g0 = core.gate({ mode: mode });'],
  ['W14 TEST uses the LIVE state',
    "return 'KM_CHATN_' + mode + '_STATE';", "return 'KM_CHATN_LIVE_STATE';"],
  ['W15 TEST uses the LIVE webhook',
    "return 'KM_CHAT_APPROVAL_' + mode + '_WEBHOOK_URL';", "return 'KM_CHAT_APPROVAL_LIVE_WEBHOOK_URL';"],
  ['W16 TEST uses the LIVE mention',
    "return 'KM_CHAT_APPROVAL_' + mode + '_MENTION_USER_ID';", "return 'KM_CHAT_APPROVAL_LIVE_MENTION_USER_ID';"],
  ['W17 TEST and LIVE may share one Space',
    "if (otherSpace.toLowerCase() === space.toLowerCase()) return 'WEBHOOK_SHARED_BETWEEN_MODES';", ''],
  ['W30 TEST and LIVE are compared by the whole address, not by Space',
    "if (otherSpace.toLowerCase() === space.toLowerCase()) return 'WEBHOOK_SHARED_BETWEEN_MODES';", "if (otherHook === hook) return 'WEBHOOK_SHARED_BETWEEN_MODES';"],
  ['W31 an other-mode address that cannot be read is taken as isolated',
    "if (otherSpace === '') return 'WEBHOOK_OTHER_MODE_UNVERIFIABLE';", "if (otherSpace === '') return '';"],
  ['W32 an address with only one of key and token is accepted',
    'if (parts.length !== 2) return \'\';', 'if (parts.length < 1) return \'\';'],
  ['W33 the Space id may hold any character',
    "if (!/^[A-Za-z0-9_-]{1,128}$/.test(space)) return '';", "if (space === '') return '';"],
  ['W18 a missing or malformed webhook does not stop the scan',
    "if (hookReason !== '') { fail(rep, 'NOT_CONFIGURED', hookReason); return null; }", ''],
  ['W19 rows of any status are counted',
    'if (cell(r, idx.status) !== PENDING_STATUS) continue;', ''],
  ['W20 completed plans are counted',
    "if (cell(r, idx.completed_at) !== '') continue;", ''],
  ['W21 the snapshot is stamped after the rows were read (a slow read looks fresh)',
    'var snapshot = { takenAt: takenAt, stateRev: stateRev, rows: pend.rows };', 'var snapshot = { takenAt: now, stateRev: stateRev, rows: pend.rows };'],
  ['W22 no compare before the write: a state changed under the lock is overwritten',
    "if (!core.sameState(raw, cur)) return fail(rep, 'STATE_CHANGED_UNDER_LOCK', '');", ''],
  ['W23 an unconfirmed reservation is left in the store unsettled',
    'rep.reservation = abandonInLock(core, props, key, raw, d.reservation);', "rep.reservation = 'UNSETTLED';"],
  ['W24 the response body is copied into the report',
    'if (isInt(status)) rep.httpStatus = status;', 'if (isInt(status)) { rep.httpStatus = status; rep.reason2 = String(bodyText); }'],
  ['W25 a failed lock release does not stop the send',
    't.send = armed && released;', 't.send = armed;'],
  ['W26 one ticket can send twice',
    'if (t.send !== true || t.sent === true) return;', 'if (t.send !== true) return;'],
  ['W27 an unreadable state is reset and the scan goes on',
    "if (ps.status === 'UNREADABLE') return fail(rep, 'STATE_UNREADABLE', ps.reason);", "if (ps.status === 'UNREADABLE') { raw = null; ps = core.parseState(null, conf.cfg.mode); props.setProperty(key, ''); }"],
  ['W28 the exception text is copied into the report',
    "detail = timedOut(eHttp) ? 'TIMEOUT' : 'EXCEPTION';", "detail = timedOut(eHttp) ? 'TIMEOUT' : 'EXCEPTION'; rep.reason2 = String(eHttp && eHttp.message);"],
  ['W29 the decision uses the time from before the rows were read (a slow read is not seen)',
    'var d = core.decide(now, conf.cfg, snapshot, raw, workerId);', 'var d = core.decide(takenAt, conf.cfg, snapshot, raw, workerId);'],
  // ---- R6
  ['W34 a reservation given up before any HTTP call is stored as a Google refusal (the old fake 400)',
    "var NOT_SENT = { type: 'NOT_SENT' };", "var NOT_SENT = { type: 'HTTP', status: 400 };"],
  ['W35 a call that threw (it may have gone out) is stored as not sent, so it is announced again',
    'outcome = { type: detail };', "outcome = { type: 'NOT_SENT' };"]
];

// The scenario (by the start of its name) that was written to catch each fault.
const INTENDED = {
  W01: 'two workers, begin / send / settle', W02: 'reservation not stored', W03: 'reservation not stored',
  W04: 'the outcome write compares', W05: 'lock:', W06: 'lock:', W07: 'a failed or wrong read', W08: 'a failed or wrong read',
  W09: 'a failed or wrong read', W10: 'every HTTP result', W11: 'every HTTP result', W12: 'every HTTP result',
  W13: 'mode absent', W14: 'TEST and LIVE', W15: 'TEST and LIVE', W16: 'TEST and LIVE', W17: 'config missing', W18: 'config missing',
  W19: 'the unit is', W20: 'the unit is', W21: 'stale snapshot', W22: 'stale snapshot', W23: 'reservation not stored',
  W24: 'every HTTP result', W25: 'lock:', W26: 'one ticket', W27: 'an unreadable state', W28: 'every HTTP result', W29: 'stale snapshot',
  W30: 'TEST and LIVE destination', W31: 'TEST and LIVE destination', W32: 'TEST and LIVE destination', W33: 'TEST and LIVE destination',
  W34: 'reservation not stored', W35: 'every HTTP result'
};

test('mutants: each deliberate fault in the wrapper is caught by the scenario written for it', function (t) {
  const names = Object.keys(S);
  MUTANTS.forEach(function (m) {
    assert.equal(WRAP_SRC.split(m[1]).length, 2, m[0] + ': the anchor must occur exactly once');
    const src = WRAP_SRC.split(m[1]).join(m[2]);
    assert.notEqual(src, WRAP_SRC);
    const W = load(src);                                            // a mutant must still load: a syntax error is not a kill
    assert.equal(typeof W.runScan, 'function', m[0]);
    // every scenario is run against every mutant; the scenario written for that fault must be
    // among the ones that fail, so a kill by a side effect elsewhere does not count on its own
    const killers = [];
    for (let i = 0; i < names.length; i++) {
      try { S[names[i]](W); } catch (e) {
        assert.ok(e && e.name === 'AssertionError', m[0] + ': killed by an assertion, not by a crash of the test (' + (e && e.message) + ')');
        killers.push(names[i]);
      }
    }
    assert.notEqual(killers.length, 0, m[0] + ': SURVIVED');
    const id = m[0].slice(0, 3), want = INTENDED[id];
    assert.equal(typeof want, 'string', id + ' has an intended scenario');
    assert.ok(killers.some(function (n) { return n.indexOf(want) === 0; }), m[0] + ': not caught by its own scenario "' + want + '" (caught by: ' + killers.join(' | ') + ')');
    t.diagnostic(id + ' caught by ' + killers.length + ' scenario(s), including its own: ' + want);
  });
  assert.equal(MUTANTS.length, 35);
  assert.equal(Object.keys(INTENDED).length, 35);
});
