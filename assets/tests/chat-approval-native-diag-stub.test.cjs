'use strict';
/*
 * Chat approval R12 - the TEST-only service diagnostic candidate against STAND-IN services.
 *
 * Nothing here touches a network, a webhook or any Google service. PropertiesService, LockService
 * and console are stand-ins defined in this file and placed in a vm context together with the one
 * candidate file. Every secret-shaped value is synthetic and is never requested.
 *
 * What these tests can show: which calls the diagnostic makes, in which order, on which key; that
 * it refuses unless the mode property is exactly TEST, before any lock or write; that it never
 * writes or deletes any key but its own marker; that the report is one fixed line of code words;
 * and that the file is unmounted. What they cannot show: how the real lock and the real property
 * store behave. That is exactly what the diagnostic is for, and it has NOT been run on a real
 * project: NOT RUN.
 *
 * R13: the mode and the marker are checked only while the lock is held. A stand-in writer acts
 * inside tryLock (whileWaiting) to model what happens while the run waits; the marker value is
 * this run's own nonce, and only a marker that reads back as that value is ever deleted.
 *
 * Run:  node --test assets/tests/chat-approval-native-diag-stub.test.cjs
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const DIAG_PATH = path.join(__dirname, '..', 'specs', 'candidates', 'chat-approval-native', 'chat-approval-native-diagnostic-candidate.js');
const CR = String.fromCharCode(13), LF = String.fromCharCode(10), BACKSLASH = String.fromCharCode(92);
const SRC = fs.readFileSync(DIAG_PATH, 'utf8').split(CR).join('');

const MARKER_KEY = 'KM_CHATN_TEST_DIAG_MARKER', MARKER_VALUE = 'KM_DIAG_MARKER_V1';
const MODE_KEY = 'KM_CHAT_APPROVAL_MODE';
const TOKEN = 'SYNTHETICTOKENDIAG', LEAK = 'EXCEPTIONTEXTMARKERDIAG';
const PROTECTED = {
  KM_CHAT_APPROVAL_ENABLED: 'ENABLED', KM_CHATN_TEST_STATE: 'STATE-' + TOKEN, KM_CHATN_LIVE_STATE: 'LIVESTATE-' + TOKEN,
  KM_CHAT_APPROVAL_TEST_WEBHOOK_URL: 'HOOK-' + TOKEN, KM_CHAT_APPROVAL_TEST_MENTION_USER_ID: 'MENTION-' + TOKEN,
  KM_CHAT_APPROVAL_LIVE_WEBHOOK_URL: 'LIVEHOOK-' + TOKEN, KM_CHAT_APPROVAL_LIVE_MENTION_USER_ID: 'LIVEMENTION-' + TOKEN
};
const SECRETS = [TOKEN, LEAK];
const LINE_KEYS = ['v', 'at', 'layer', 'mode', 'outcome', 'reason', 'lockAcquire', 'lockHeld', 'propWrite', 'propRead', 'propDelete',
  'markerLeft', 'lockRelease', 'lockFreed', 'httpCalls', 'sheetReads'];

function world(src, cfg) {
  cfg = cfg || {};
  const W = { calls: [], logs: [], held: false, other: 0 };
  const store = new Map();
  Object.keys(PROTECTED).forEach(function (k) { store.set(k, PROTECTED[k]); });
  if (cfg.mode !== undefined) store.set(MODE_KEY, cfg.mode);
  if (cfg.marker !== undefined) store.set(MARKER_KEY, cfg.marker);
  W.store = store;
  W.before = JSON.stringify(Array.from(store.entries()).filter(function (e) { return e[0] !== MARKER_KEY && e[0] !== MODE_KEY; }));
  W.setDone = false; W.delDone = false; W.written = [];
  const props = {
    getProperty: function (k) {
      W.calls.push('get:' + k);
      if (cfg.getThrows === k) throw new Error(LEAK + TOKEN);
      if (k === MARKER_KEY && cfg.readbackThrows && W.setDone && !W.delDone) throw new Error(LEAK + TOKEN);
      if (k === MARKER_KEY && cfg.verifyThrows && W.delDone) throw new Error(LEAK + TOKEN);
      return store.has(k) ? store.get(k) : null;
    },
    setProperty: function (k, v) {
      W.calls.push('set:' + k); W.setDone = true; W.written.push(String(v));
      if (cfg.setThrows) throw new Error(LEAK + TOKEN);
      store.set(k, cfg.wrongReadback ? 'other' : String(v));
      if (cfg.setThrowsAfterStore) throw new Error(LEAK + TOKEN);
      return props;
    },
    deleteProperty: function (k) { W.calls.push('del:' + k); W.delDone = true; if (cfg.deleteThrows) throw new Error(LEAK); store.delete(k); return props; }
  };
  const lock = {
    tryLock: function (ms) {
      W.calls.push('tryLock'); if (cfg.tryLockThrows) throw new Error(LEAK + TOKEN); if (cfg.busy) return false;
      // whatever another writer does while this run waits for the lock happens here, before tryLock returns
      if (cfg.whileWaiting) cfg.whileWaiting(store);
      W.held = true; return true;
    },
    releaseLock: function () { W.calls.push('release'); if (cfg.releaseThrows) throw new Error(LEAK); if (!cfg.stuck) W.held = false; },
    hasLock: function () { W.calls.push('hasLock'); return cfg.notHeld ? false : W.held; }
  };
  const sb = {
    PropertiesService: { getScriptProperties: function () { if (cfg.storeThrows) throw new Error(LEAK); return props; } },
    LockService: { getScriptLock: function () { W.calls.push('getScriptLock'); return lock; } },
    // any other service touched is recorded; the diagnostic must not reach for them
    SpreadsheetApp: new Proxy({}, { get: function (o, p) { W.other++; return undefined; } }),
    UrlFetchApp: new Proxy({}, { get: function (o, p) { W.other++; return undefined; } }),
    ScriptApp: new Proxy({}, { get: function (o, p) { W.other++; return undefined; } }),
    console: { log: function () { W.logs.push(Array.prototype.slice.call(arguments).join(' ')); } }
  };
  // an unexpected throw inside the critical section: the per-run nonce cannot be drawn
  if (cfg.randomThrows) sb.Math = { floor: Math.floor, random: function () { throw new Error(LEAK + TOKEN); } };
  const ctx = vm.createContext(sb);
  vm.runInContext(src, ctx);
  W.run = function (args) {
    assert.equal(vm.runInContext('typeof kmChatApprovalTestServiceProbe', ctx), 'function', 'the public probe entry exists');
    const before = W.logs.length;
    ctx.__args = args || [];
    const r = JSON.parse(JSON.stringify(vm.runInContext('kmChatApprovalTestServiceProbe.apply(null, __args)', ctx)));
    const lines = W.logs.slice(before);
    assert.equal(lines.length, 1, 'exactly one log line per run');
    SECRETS.forEach(function (s) { assert.equal(lines[0].indexOf(s), -1, 'the line holds no secret'); assert.equal(JSON.stringify(r).indexOf(s), -1, 'the answer holds no secret'); });
    return { report: r, line: lines[0], f: parse(lines[0]) };
  };
  return W;
}

function parse(line) {
  const parts = line.split(' ');
  assert.equal(parts[0], 'KM_CHAT_DIAG_REPORT');
  const o = {}, keys = [];
  parts.slice(1).forEach(function (p) { const i = p.indexOf('='); keys.push(p.slice(0, i)); o[p.slice(0, i)] = p.slice(i + 1); });
  assert.deepEqual(keys, LINE_KEYS, 'fixed keys in a fixed order');
  assert.ok(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(o.at) || o.at === '-', 'at is a UTC time to the second');
  return o;
}

function noProtectedTouched(W) {
  assert.equal(JSON.stringify(Array.from(W.store.entries()).filter(function (e) { return e[0] !== MARKER_KEY && e[0] !== MODE_KEY; })), W.before, 'no protected key changed');
  W.calls.forEach(function (c) {
    if (c.indexOf('set:') === 0 || c.indexOf('del:') === 0) assert.equal(c.slice(4), MARKER_KEY, 'writes and deletes name only the marker key: ' + c);
    if (c.indexOf('get:') === 0) assert.ok([MODE_KEY, MARKER_KEY].indexOf(c.slice(4)) !== -1, 'reads name only mode and the marker: ' + c);
  });
  assert.equal(W.other, 0, 'no sheet, fetch or trigger service was touched');
}

const S = {};

S['refuses unless mode is exactly TEST: no lock, no write, no delete'] = function (src) {
  [undefined, 'LIVE', 'test', ' TEST', 'TEST ', '', 'OFF'].forEach(function (m, i) {
    const W = world(src, { mode: m });
    const o = W.run();
    assert.equal(o.f.outcome, 'REFUSED', 'case ' + i); assert.equal(o.f.reason, 'MODE_NOT_TEST', 'case ' + i);
    assert.deepEqual(W.calls, ['get:' + MODE_KEY], 'case ' + i + ': one read of the mode and nothing else');
    ['lockAcquire', 'lockHeld', 'propWrite', 'propRead', 'propDelete', 'lockRelease', 'lockFreed'].forEach(function (k) { assert.equal(o.f[k], 'NOT_RUN', 'case ' + i + ' ' + k); });
    noProtectedTouched(W);
  });
};

S['a missing or throwing store is refused without a lock'] = function (src) {
  const A = world(src, { mode: 'TEST', storeThrows: true }); const a = A.run();
  assert.equal(a.f.outcome, 'REFUSED'); assert.equal(a.f.reason, 'STORE_UNAVAILABLE'); assert.ok(A.calls.indexOf('tryLock') === -1);
  const B = world(src, { mode: 'TEST', getThrows: MODE_KEY }); const b = B.run();
  assert.equal(b.f.outcome, 'REFUSED'); assert.equal(b.f.reason, 'MODE_UNREADABLE'); assert.ok(B.calls.indexOf('tryLock') === -1);
};

S['pass: the real service chain in order, only the marker written then deleted'] = function (src) {
  const W = world(src, { mode: 'TEST' });
  const o = W.run();
  // R13 pin move: the marker is first read INSIDE the held lock, after the mode is read again there.
  // The old pin (marker read before getScriptLock) encoded the out-of-lock race and is gone.
  assert.deepEqual(W.calls, ['get:' + MODE_KEY, 'getScriptLock', 'tryLock', 'hasLock', 'get:' + MODE_KEY, 'get:' + MARKER_KEY,
    'set:' + MARKER_KEY, 'get:' + MARKER_KEY, 'del:' + MARKER_KEY, 'get:' + MARKER_KEY, 'release', 'hasLock'], 'call order');
  // the written value is this run's own: fixed text plus a per-run nonce, never printed
  assert.equal(W.written.length, 1);
  assert.equal(W.written[0].indexOf(MARKER_VALUE + '.'), 0, 'fixed prefix then the run nonce');
  assert.ok(W.written[0].length > (MARKER_VALUE + '.').length, 'a nonce follows the prefix');
  assert.equal(o.line.indexOf(W.written[0]), -1, 'the nonce is not in the line');
  const W2 = world(src, { mode: 'TEST' }); W2.run();
  assert.notEqual(W2.written[0], W.written[0], 'each run writes its own value');
  assert.equal(o.f.outcome, 'PASS'); assert.equal(o.f.reason, 'NONE'); assert.equal(o.f.mode, 'TEST');
  ['lockAcquire', 'lockHeld', 'propWrite', 'propRead', 'propDelete', 'lockRelease', 'lockFreed'].forEach(function (k) { assert.equal(o.f[k], 'OK', k); });
  assert.equal(o.f.markerLeft, '0'); assert.equal(o.f.httpCalls, '0'); assert.equal(o.f.sheetReads, '0');
  assert.equal(W.store.has(MARKER_KEY), false, 'the marker is gone');
  assert.equal(W.held, false, 'the lock is free');
  noProtectedTouched(W);
};

S['a marker that already exists is never overwritten or deleted'] = function (src) {
  // A leftover marker from an earlier run (or anybody else's). R13 pin move: the old pin said "no
  // tryLock at all", which only held because the marker was read OUTSIDE the lock. Now the marker is
  // read only while the lock is held, so the lock is taken, the marker is seen, the run refuses and
  // the lock is released. What does not move: the marker is neither overwritten nor deleted.
  const W = world(src, { mode: 'TEST', marker: 'somebody-else' });
  const o = W.run();
  assert.equal(o.f.outcome, 'REFUSED'); assert.equal(o.f.reason, 'MARKER_PRESENT');
  assert.equal(W.store.get(MARKER_KEY), 'somebody-else');
  assert.ok(W.calls.every(function (c) { return c.indexOf('set:') !== 0 && c.indexOf('del:') !== 0; }), 'no write, no delete');
  assert.deepEqual(W.calls, ['get:' + MODE_KEY, 'getScriptLock', 'tryLock', 'hasLock', 'get:' + MODE_KEY, 'get:' + MARKER_KEY, 'release', 'hasLock'], 'call order');
  assert.equal(o.f.propWrite, 'NOT_RUN'); assert.equal(o.f.propDelete, 'NOT_RUN'); assert.equal(o.f.markerLeft, '-');
  assert.equal(o.f.lockRelease, 'OK'); assert.equal(o.f.lockFreed, 'OK'); assert.equal(W.held, false);
  noProtectedTouched(W);
};

S['a marker that appears while the run waits for the lock is never overwritten or deleted'] = function (src) {
  // The R13 race: another writer puts a marker between the old out-of-lock pre-check and tryLock.
  const W = world(src, { mode: 'TEST', whileWaiting: function (store) { store.set(MARKER_KEY, 'somebody-else'); } });
  const o = W.run();
  assert.equal(o.f.outcome, 'REFUSED'); assert.equal(o.f.reason, 'MARKER_PRESENT');
  assert.equal(W.store.get(MARKER_KEY), 'somebody-else', 'the other marker is untouched');
  assert.ok(W.calls.every(function (c) { return c.indexOf('set:') !== 0 && c.indexOf('del:') !== 0; }), 'no write, no delete');
  assert.ok(W.calls.indexOf('get:' + MARKER_KEY) > W.calls.indexOf('tryLock'), 'the marker is read after the lock is taken');
  assert.equal(o.f.lockRelease, 'OK'); assert.equal(o.f.lockFreed, 'OK'); assert.equal(W.held, false);
  noProtectedTouched(W);
};

S['the mode changed while the run waits for the lock: refused in the lock, nothing written'] = function (src) {
  ['OFF', 'LIVE', null].forEach(function (m, i) {
    const W = world(src, { mode: 'TEST', whileWaiting: function (store) { if (m === null) store.delete(MODE_KEY); else store.set(MODE_KEY, m); } });
    const o = W.run();
    assert.equal(o.f.outcome, 'REFUSED', 'case ' + i); assert.equal(o.f.reason, 'MODE_CHANGED', 'case ' + i);
    assert.ok(W.calls.every(function (c) { return c.indexOf('set:') !== 0 && c.indexOf('del:') !== 0; }), 'case ' + i + ': no write, no delete');
    assert.equal(W.calls.indexOf('get:' + MARKER_KEY), -1, 'case ' + i + ': the marker is not even read');
    assert.equal(o.f.lockRelease, 'OK', 'case ' + i); assert.equal(W.held, false, 'case ' + i);
    assert.equal(o.line.indexOf('LIVE'), -1, 'case ' + i + ': the new mode value is not printed');
    noProtectedTouched(W);
  });
};

S['a busy lock stops before any write'] = function (src) {
  const W = world(src, { mode: 'TEST', busy: true });
  const o = W.run();
  assert.equal(o.f.outcome, 'FAIL'); assert.equal(o.f.reason, 'LOCK_BUSY'); assert.equal(o.f.lockAcquire, 'BUSY');
  assert.ok(W.calls.every(function (c) { return c.indexOf('set:') !== 0 && c.indexOf('del:') !== 0; }));
  assert.equal(o.f.propWrite, 'NOT_RUN');
  // lock not acquired: the marker is not read, and a lock this run does not hold is not released
  assert.equal(W.calls.indexOf('get:' + MARKER_KEY), -1, 'no marker read without the lock');
  assert.equal(W.calls.indexOf('release'), -1, 'nothing to release');
  assert.equal(o.f.lockRelease, 'NOT_RUN'); assert.equal(o.f.markerLeft, '-');
  noProtectedTouched(W);
};

S['a lock that is not held after tryLock true writes nothing and is released'] = function (src) {
  const W = world(src, { mode: 'TEST', notHeld: true });
  const o = W.run();
  assert.equal(o.f.outcome, 'FAIL'); assert.equal(o.f.reason, 'LOCK_NOT_HELD'); assert.equal(o.f.lockHeld, 'NO');
  assert.ok(W.calls.every(function (c) { return c.indexOf('set:') !== 0; }));
  assert.ok(W.calls.indexOf('release') !== -1, 'released anyway');
  assert.equal(W.held, false);
};

S['a throwing tryLock is LOCK_ERROR with no leak'] = function (src) {
  const W = world(src, { mode: 'TEST', tryLockThrows: true });
  const o = W.run();
  assert.equal(o.f.outcome, 'FAIL'); assert.equal(o.f.reason, 'LOCK_ERROR');
  assert.ok(W.calls.every(function (c) { return c.indexOf('set:') !== 0; }));
};

S['a failing write still releases the lock and cleans only its own marker'] = function (src) {
  const W = world(src, { mode: 'TEST', setThrows: true });
  const o = W.run();
  assert.equal(o.f.outcome, 'FAIL'); assert.equal(o.f.reason, 'WRITE_FAILED'); assert.equal(o.f.propWrite, 'FAILED');
  assert.equal(o.f.lockRelease, 'OK'); assert.equal(W.held, false);
  // the read-back proves nothing landed, so there is nothing of ours to delete (R13: no blind delete)
  assert.equal(o.f.markerLeft, '0');
  assert.equal(W.calls.filter(function (c) { return c.indexOf('del:') === 0; }).length, 0, 'no delete of a marker that is not there');
  noProtectedTouched(W);
};

S['an unknown write outcome: a thrown write whose value did land is proven ours by read-back and cleaned'] = function (src) {
  const W = world(src, { mode: 'TEST', setThrowsAfterStore: true });
  const o = W.run();
  assert.equal(o.f.outcome, 'FAIL'); assert.equal(o.f.reason, 'WRITE_FAILED'); assert.equal(o.f.propWrite, 'FAILED');
  assert.equal(o.f.propRead, 'OK', 'the read-back saw this run\'s own value');
  assert.equal(o.f.propDelete, 'OK'); assert.equal(o.f.markerLeft, '0'); assert.equal(W.store.has(MARKER_KEY), false);
  assert.equal(W.calls.filter(function (c) { return c.indexOf('del:') === 0; }).length, 1, 'one delete');
  assert.equal(o.f.lockRelease, 'OK'); assert.equal(W.held, false);
  noProtectedTouched(W);
};

S['an unknown write outcome with an unreadable marker: no delete, marker reported UNKNOWN, lock released'] = function (src) {
  [{ setThrowsAfterStore: true }, { setThrows: true }, {}].forEach(function (extra, i) {
    const W = world(src, Object.assign({ mode: 'TEST', readbackThrows: true }, extra));
    const o = W.run();
    assert.equal(o.f.outcome, 'FAIL', 'case ' + i);
    assert.equal(o.f.propRead, 'FAILED', 'case ' + i); assert.equal(o.f.propDelete, 'SKIPPED', 'case ' + i);
    assert.equal(o.f.markerLeft, 'UNKNOWN', 'case ' + i + ': never claims removed or absent');
    assert.equal(W.calls.filter(function (c) { return c.indexOf('del:') === 0; }).length, 0, 'case ' + i + ': ownership unproven, no delete');
    assert.equal(o.f.lockRelease, 'OK', 'case ' + i); assert.equal(W.held, false, 'case ' + i);
    noProtectedTouched(W);
  });
};

S['a readback that is not ours is reported, the marker is NOT deleted, the lock released'] = function (src) {
  // R13 pin move: the old pin expected propDelete=OK and the marker gone. That deleted a value this
  // run could not prove it wrote. Now: not ours -> no delete, the marker is reported left.
  const W = world(src, { mode: 'TEST', wrongReadback: true });
  const o = W.run();
  assert.equal(o.f.outcome, 'FAIL'); assert.equal(o.f.reason, 'READBACK_MISMATCH'); assert.equal(o.f.propRead, 'MISMATCH');
  assert.equal(o.f.propDelete, 'SKIPPED'); assert.equal(o.f.markerLeft, '1');
  assert.equal(W.store.get(MARKER_KEY), 'other', 'the value that is not ours is kept');
  assert.equal(W.calls.filter(function (c) { return c.indexOf('del:') === 0; }).length, 0, 'no delete');
  assert.equal(o.f.lockRelease, 'OK'); assert.equal(W.held, false);
  noProtectedTouched(W);
};

S['a failing delete reports the marker left, is not retried, the lock is released'] = function (src) {
  const W = world(src, { mode: 'TEST', deleteThrows: true });
  const o = W.run();
  assert.equal(o.f.outcome, 'FAIL'); assert.equal(o.f.reason, 'DELETE_FAILED'); assert.equal(o.f.propDelete, 'FAILED'); assert.equal(o.f.markerLeft, '1');
  assert.equal(W.calls.filter(function (c) { return c.indexOf('del:') === 0; }).length, 1, 'one delete only');
  assert.equal(W.held, false); assert.equal(o.f.lockRelease, 'OK');
  // R13 pin move: the marker now holds this run's nonce value, not the bare fixed text
  assert.equal(W.store.get(MARKER_KEY), W.written[0]); assert.equal(W.written[0].indexOf(MARKER_VALUE + '.'), 0);
};

S['a cleanup whose result cannot be read back is reported UNKNOWN, never removed'] = function (src) {
  const W = world(src, { mode: 'TEST', verifyThrows: true });
  const o = W.run();
  assert.equal(o.f.outcome, 'FAIL'); assert.equal(o.f.reason, 'DELETE_UNCONFIRMED');
  assert.equal(o.f.propDelete, 'UNKNOWN'); assert.equal(o.f.markerLeft, 'UNKNOWN');
  assert.equal(W.calls.filter(function (c) { return c.indexOf('del:') === 0; }).length, 1, 'one delete only');
  assert.equal(o.f.lockRelease, 'OK'); assert.equal(W.held, false);
  noProtectedTouched(W);
};

S['a throw inside the critical section still releases the lock and writes nothing'] = function (src) {
  const W = world(src, { mode: 'TEST', randomThrows: true });
  const o = W.run();
  assert.equal(o.f.outcome, 'FAIL'); assert.equal(o.f.reason, 'INTERNAL_ERROR');
  assert.ok(W.calls.every(function (c) { return c.indexOf('set:') !== 0 && c.indexOf('del:') !== 0; }), 'no write, no delete');
  assert.equal(o.f.propWrite, 'NOT_RUN'); assert.equal(o.f.markerLeft, '-');
  assert.equal(o.f.lockRelease, 'OK'); assert.equal(o.f.lockFreed, 'OK'); assert.equal(W.held, false);
  noProtectedTouched(W);
};

S['a refusal inside the lock with a failing release is FAIL, not REFUSED'] = function (src) {
  const W = world(src, { mode: 'TEST', marker: 'somebody-else', stuck: true });
  const o = W.run();
  assert.equal(o.f.outcome, 'FAIL'); assert.equal(o.f.reason, 'MARKER_PRESENT'); assert.equal(o.f.lockFreed, 'NO');
  assert.equal(W.store.get(MARKER_KEY), 'somebody-else');
};

S['a failing or ineffective release is reported'] = function (src) {
  const A = world(src, { mode: 'TEST', releaseThrows: true }); const a = A.run();
  assert.equal(a.f.outcome, 'FAIL'); assert.equal(a.f.reason, 'RELEASE_FAILED'); assert.equal(a.f.lockRelease, 'FAILED');
  const B = world(src, { mode: 'TEST', stuck: true }); const b = B.run();
  assert.equal(b.f.outcome, 'FAIL'); assert.equal(b.f.reason, 'LOCK_STILL_HELD'); assert.equal(b.f.lockFreed, 'NO');
};

S['arguments are ignored; no secret reaches the line'] = function (src) {
  const W = world(src, { mode: 'TEST' });
  const o = W.run([{ svc: {}, mode: 'LIVE', key: 'KM_CHAT_APPROVAL_ENABLED' }, TOKEN]);
  assert.equal(o.f.outcome, 'PASS');
  noProtectedTouched(W);
};

const MUTANTS = [
  ['D1 the mode check is dropped', "if (mode !== MODE_VALUE) return refuse(r, 'MODE_NOT_TEST');", '', 'refuses unless'],
  // R13: D2 and D6 anchors moved with the code (marker check now inside the lock; the write carries the nonce)
  ['D2 the in-lock marker check is dropped', "if (!absent(pre)) return refuseIn(r, 'MARKER_PRESENT');", '', 'a marker that already exists'],
  ['D3 the lock is never released', "lock.releaseLock();", "", 'a failing write'],
  ['D4 the held check is skipped', "held = lock.hasLock() === true;", "held = true;", 'a lock that is not held'],
  ['D5 the cleanup deletes twice', "store.deleteProperty(MARKER_KEY);", "store.deleteProperty(MARKER_KEY); store.deleteProperty(MARKER_KEY);", 'pass:'],
  ['D6 the write names the enable switch', "store.setProperty(MARKER_KEY, nonce);", "store.setProperty('KM_CHAT_APPROVAL_ENABLED', nonce);", 'pass:'],
  ['D7 the freed check is skipped', "freed = lock.hasLock() === false;", "freed = true;", 'a failing or ineffective'],
  ['D8 the in-lock mode re-check is dropped', "if (mode2 !== MODE_VALUE) return refuseIn(r, 'MODE_CHANGED');", '', 'the mode changed while'],
  ['D9 the ownership check is dropped', "if (seen === nonce) {", "if (true) {", 'a readback that is not ours'],
  ['D10 a throw in the critical section skips the release', "fail(r, 'INTERNAL_ERROR');" + LF + "    } finally {", "return r;" + LF + "    }" + LF + "    {", 'a throw inside'],
  ['D11 the cleanup is claimed without checking', "if (absent(verified)) {", "if (true) {", 'a failing delete'],
  ['D12 an unreadable cleanup is claimed removed', "r.propDelete = 'UNKNOWN'; r.markerLeft = 'UNKNOWN';", "r.propDelete = 'OK'; r.markerLeft = '0';", 'a cleanup whose result']
];

Object.keys(S).forEach(function (name) { test(name, function () { S[name](SRC); }); });

test('the diagnostic file is unmounted: own file, ES5, ASCII, one public entry, one log call, only its marker key, no other service', function () {
  assert.equal(SRC.indexOf(BACKSLASH), -1);
  for (let j = 0; j < SRC.length; j++) { const cc = SRC.charCodeAt(j); assert.ok(cc === 10 || (cc >= 32 && cc <= 126), 'ASCII source at ' + j); }
  ['http' + ':/' + '/', 'https' + ':/' + '/', 'googleapis', 'spaces/', '@', 'docs.google', 'script.google', 'openById', 'openByUrl', 'newTrigger', 'ScriptApp',
    'UrlFetchApp', 'SpreadsheetApp', 'Logger', 'deleteAllProperties', 'setProperties', 'getAllProperties', 'getKeys', 'getDocumentLock', 'getUserLock',
    'HtmlService', 'ContentService', 'doGet', 'doPost', 'google.script', 'arguments', 'eval', 'Function(',
    'KM_CHAT_APPROVAL_ENABLED', 'KM_CHATN_TEST_STATE', 'KM_CHATN_LIVE_STATE', 'WEBHOOK', 'MENTION', 'LIVE'].forEach(function (w) {
    assert.equal(SRC.indexOf(w), -1, 'the diagnostic source must not contain ' + w);
  });
  assert.equal(SRC.split('console.log(').length - 1, 1); assert.equal(SRC.split('console').length - 1, 1);
  assert.equal(SRC.split('setProperty(').length - 1, 1, 'one write call site'); assert.equal(SRC.split('deleteProperty(').length - 1, 1, 'one delete call site');
  assert.equal(SRC.split("'KM_CHATN_TEST_DIAG_MARKER'").length - 1, 1);
  const topFns = SRC.split(LF).filter(function (l) { return l.indexOf('function ') === 0; });
  assert.deepEqual(topFns, ['function kmChatApprovalTestServiceProbe() {']);
  assert.equal(SRC.split('function kmChatApprovalTestServiceProbe() {' + LF)[1].split(LF + '}')[0], '  return KMChatApprovalDiag.run();');
  const words = SRC.split(/[^A-Za-z0-9_$]+/);
  ['let', 'const', 'class', 'async', 'await', 'Map', 'Set', 'Promise', 'Symbol'].forEach(function (kw) { assert.equal(words.indexOf(kw), -1, 'ES5 only: ' + kw); });
  assert.equal(SRC.indexOf('=>'), -1); assert.equal(SRC.indexOf('`'), -1);
  const AS = path.join(__dirname, '..', 'specs', 'active', 'apps-script');
  ['01_router.gs', 'appsscript.json', '90_generated_supply_planning_bundle.gs', '44_gap_materialization_scheduler.gs', '45_api_v1_automation_schedule.gs',
    '46_api_v1_gap_materialization_job.gs', '49_api_v1_weekly_recommendation_job.gs', '74_api_v1_overseas_allocation_preview_job.gs'].forEach(function (f) {
    const p = path.join(AS, f);
    assert.ok(fs.existsSync(p), f + ' exists');
    const s = fs.readFileSync(p, 'utf8');
    ['KMChatApprovalDiag', 'kmChatApprovalTestServiceProbe', 'KM_CHATN_TEST_DIAG_MARKER', 'chat-approval-native-diagnostic'].forEach(function (w) { assert.equal(s.indexOf(w), -1, f + ' must not name ' + w); });
  });
  assert.equal(fs.existsSync(path.join(AS, 'chat-approval-native-diagnostic-candidate.js')), false);
});

test('mutants: each deliberate fault in the diagnostic is caught by the scenario written for it', function (t) {
  const names = Object.keys(S);
  MUTANTS.forEach(function (m) {
    assert.equal(SRC.split(m[1]).length, 2, m[0] + ': the anchor must occur exactly once');
    const mutant = SRC.split(m[1]).join(m[2]);
    const killers = [];
    names.forEach(function (n) {
      try { S[n](mutant); } catch (e) {
        assert.ok(e && e.name === 'AssertionError', m[0] + ': killed by an assertion, not by a crash (' + (e && e.message) + ')');
        killers.push(n);
      }
    });
    assert.ok(killers.some(function (n) { return n.indexOf(m[3]) === 0; }), m[0] + ': not caught by its own scenario "' + m[3] + '" (caught by: ' + killers.join(' | ') + ')');
  });
  assert.equal(MUTANTS.length, 12);
});
