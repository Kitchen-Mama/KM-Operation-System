/*
 * Chat approval notifier - TEST-only service diagnostic (R12 CANDIDATE, NOT MOUNTED).
 *
 * STATUS: candidate. Not in assets/specs/active/apps-script, named by no router, manifest, bundle,
 * page or trigger. Run ONLY in Node against stand-ins (assets/tests/chat-approval-native-diag-stub
 * .test.cjs). Never run on a real project: NOT RUN. Statements about Google services are from
 * their public documentation and are NOT VERIFIED here.
 *
 * Purpose: observe, once, on the TEST project, the two services the OFF run never touches: the
 * script lock (acquire, hold check, release, freed check) and a script property write, read back
 * and delete of one NON-SECRET marker. It sends nothing, reads no sheet, creates no trigger.
 *
 * Rules:
 *   - It reads ONE property to decide: KM_CHAT_APPROVAL_MODE must be exactly TEST. Anything else
 *     (absent, another word, other case, spaces) is REFUSED before any lock or write.
 *   - R13: the mode is read AGAIN and the marker is read ONLY after the script lock is acquired and
 *     hasLock() confirms it is held. A mode that changed while waiting is REFUSED (MODE_CHANGED);
 *     a marker present at that point is REFUSED (MARKER_PRESENT). Nothing is written or deleted.
 *   - It never reads or writes the master switch, the state keys, a webhook or a mention property.
 *     The ONLY key it writes or deletes is its own marker. Its value is a fixed non-secret prefix
 *     plus a per-run nonce (time and a random number), never printed.
 *   - An existing marker is never overwritten or deleted. Only a marker that reads back as this
 *     run's own nonce is deleted (once, then read back). A read-back that is not ours, or that
 *     cannot be read, is not deleted: markerLeft=1 or UNKNOWN. A failed delete is not retried and
 *     is never reported as removed.
 *   - A lock this run holds is released on every path: pass, refusal, failure, throw.
 *   - Its report is ONE log line of fixed keys and fixed code words; no id, address, key, text or
 *     exception text. It is a separate action from the scanner and does not bypass the scanner's
 *     switch: the scanner stays OFF during it.
 * Plain ES5.
 */
var KMChatApprovalDiag = (function () {
  'use strict';

  var MODE_KEY = 'KM_CHAT_APPROVAL_MODE';
  var MODE_VALUE = 'TEST';
  var MARKER_KEY = 'KM_CHATN_TEST_DIAG_MARKER';
  var MARKER_VALUE = 'KM_DIAG_MARKER_V1';
  var LOCK_WAIT_MS = 5000;
  var LINE_PREFIX = 'KM_CHAT_DIAG_REPORT';
  var STEP_KEYS = ['lockAcquire', 'lockHeld', 'propWrite', 'propRead', 'propDelete', 'lockRelease', 'lockFreed'];

  function fresh() {
    return {
      mode: '-', outcome: 'FAIL', reason: 'NONE', lockAcquire: 'NOT_RUN', lockHeld: 'NOT_RUN', propWrite: 'NOT_RUN',
      propRead: 'NOT_RUN', propDelete: 'NOT_RUN', markerLeft: '-', lockRelease: 'NOT_RUN', lockFreed: 'NOT_RUN'
    };
  }

  function refuse(r, reason) {
    r.outcome = 'REFUSED';
    r.reason = reason;
    return r;
  }

  function fail(r, reason) {
    if (r.reason === 'NONE') r.reason = reason;
  }

  function stamp() {
    try {
      var d = new Date();
      if (!isFinite(d.getTime())) return '-';
      return d.toISOString().slice(0, 19) + 'Z';
    } catch (eTime) { return '-'; }
  }

  function line(r) {
    var parts = [LINE_PREFIX, 'v=1', 'at=' + stamp(), 'layer=DIAG', 'mode=' + r.mode, 'outcome=' + r.outcome, 'reason=' + r.reason], i;
    for (i = 0; i < STEP_KEYS.length; i++) {
      parts.push(STEP_KEYS[i] + '=' + r[STEP_KEYS[i]]);
      if (STEP_KEYS[i] === 'propDelete') parts.push('markerLeft=' + r.markerLeft);
    }
    parts.push('httpCalls=0', 'sheetReads=0');
    return parts.join(' ');
  }

  function refuseIn(r, reason) {
    r.refused = true;
    fail(r, reason);
  }

  function absent(v) {
    return v === null || v === undefined;
  }

  function makeNonce() {
    return MARKER_VALUE + '.' + new Date().getTime() + '.' + Math.floor(Math.random() * 1000000000);
  }

  // Everything that reads or touches the marker. Called ONLY while this run holds the lock.
  function critical(store, r) {
    var mode2, pre, nonce, seen, verified, readOk;
    try { mode2 = store.getProperty(MODE_KEY); } catch (eMode2) { return refuseIn(r, 'MODE_UNREADABLE'); }
    if (mode2 !== MODE_VALUE) return refuseIn(r, 'MODE_CHANGED');
    try { pre = store.getProperty(MARKER_KEY); } catch (ePre) { return refuseIn(r, 'MARKER_UNREADABLE'); }
    if (!absent(pre)) return refuseIn(r, 'MARKER_PRESENT');

    nonce = makeNonce();
    r.markerLeft = 'UNKNOWN';
    try {
      store.setProperty(MARKER_KEY, nonce);
      r.propWrite = 'OK';
    } catch (eSet) {
      r.propWrite = 'FAILED';
      fail(r, 'WRITE_FAILED');
    }

    // Ownership: whatever the write said, only a read-back of this run's own value proves the
    // marker is ours. Anything else is left alone.
    readOk = true;
    try { seen = store.getProperty(MARKER_KEY); } catch (eGet) { readOk = false; }
    if (!readOk) {
      r.propRead = 'FAILED';
      fail(r, 'READBACK_FAILED');
      r.propDelete = 'SKIPPED';
      return;
    }
    if (seen === nonce) {
      r.propRead = 'OK';
    } else if (absent(seen)) {
      r.propRead = 'ABSENT';
      if (r.propWrite === 'OK') fail(r, 'READBACK_MISMATCH');
      r.markerLeft = '0';
      return;
    } else {
      r.propRead = 'MISMATCH';
      fail(r, 'READBACK_MISMATCH');
      r.propDelete = 'SKIPPED';
      r.markerLeft = '1';
      return;
    }

    // One cleanup of our own marker, then one read-back. Not retried.
    try { store.deleteProperty(MARKER_KEY); } catch (eDel) { r.propDelete = 'FAILED'; }
    readOk = true;
    try { verified = store.getProperty(MARKER_KEY); } catch (eAfter) { readOk = false; }
    if (!readOk) {
      r.propDelete = 'UNKNOWN'; r.markerLeft = 'UNKNOWN';
      fail(r, 'DELETE_UNCONFIRMED');
      return;
    }
    if (absent(verified)) {
      r.propDelete = 'OK';
      r.markerLeft = '0';
    } else {
      r.propDelete = 'FAILED';
      r.markerLeft = '1';
      fail(r, 'DELETE_FAILED');
    }
  }

  function releaseOwn(lock, r) {
    var freed;
    try {
      lock.releaseLock();
      r.lockRelease = 'OK';
    } catch (eRel) {
      r.lockRelease = 'FAILED';
      fail(r, 'RELEASE_FAILED');
    }
    try { freed = lock.hasLock() === false; } catch (eFreed) { freed = false; }
    r.lockFreed = freed ? 'OK' : 'NO';
    if (!freed) fail(r, 'LOCK_STILL_HELD');
  }

  function probeWith(svc) {
    var r = fresh(), store, mode, lock = null, acquired = false, held = false, mustRelease = false;
    try { store = svc.PropertiesService.getScriptProperties(); } catch (eStore) { return refuse(r, 'STORE_UNAVAILABLE'); }
    try { mode = store.getProperty(MODE_KEY); } catch (eMode) { return refuse(r, 'MODE_UNREADABLE'); }
    if (mode !== MODE_VALUE) return refuse(r, 'MODE_NOT_TEST');
    r.mode = 'TEST';

    try {
      lock = svc.LockService.getScriptLock();
      acquired = lock.tryLock(LOCK_WAIT_MS) === true;
      r.lockAcquire = acquired ? 'OK' : 'BUSY';
      if (!acquired) fail(r, 'LOCK_BUSY');
    } catch (eLock) {
      r.lockAcquire = 'FAILED';
      fail(r, 'LOCK_ERROR');
      // tryLock threw: release only if the lock turns out to be held by this run after all
      try { mustRelease = lock !== null && lock.hasLock() === true; } catch (eHeld0) { mustRelease = false; }
    }
    if (acquired) mustRelease = true;
    if (!mustRelease) {
      r.outcome = 'FAIL';
      return r;
    }

    try {
      if (acquired) {
        try { held = lock.hasLock() === true; } catch (eHeld) { held = false; }
        r.lockHeld = held ? 'OK' : 'NO';
        if (!held) fail(r, 'LOCK_NOT_HELD');
        if (held) critical(store, r);
      }
    } catch (eIn) {
      fail(r, 'INTERNAL_ERROR');
    } finally {
      releaseOwn(lock, r);
    }

    if (r.refused) {
      r.outcome = (r.lockRelease === 'OK' && r.lockFreed === 'OK') ? 'REFUSED' : 'FAIL';
    } else {
      r.outcome = (r.reason === 'NONE') ? 'PASS' : 'FAIL';
    }
    return r;
  }

  function globalServices() {
    return {
      PropertiesService: typeof PropertiesService !== 'undefined' ? PropertiesService : null,
      LockService: typeof LockService !== 'undefined' ? LockService : null
    };
  }

  function emit(text) {
    try { console.log(text); } catch (eLog) { return; }
  }

  function run() {
    var r;
    try { r = probeWith(globalServices()); } catch (eRun) { r = refuse(fresh(), 'INTERNAL_ERROR'); }
    emit(line(r));
    return { outcome: r.outcome, reason: r.reason };
  }

  return { MARKER_KEY: MARKER_KEY, probeWith: probeWith, run: run };
})();

// The ONE public entry, for a manual run from the editor on the TEST project. No parameter; any
// argument is ignored. Not a trigger target and no trigger is created by anything here.
function kmChatApprovalTestServiceProbe() {
  return KMChatApprovalDiag.run();
}

if (typeof module !== 'undefined' && module.exports) { module.exports = KMChatApprovalDiag; }
