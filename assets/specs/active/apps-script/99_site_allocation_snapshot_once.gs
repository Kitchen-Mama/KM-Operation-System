// Owner-run one-shot materialization. Loading this file creates no settings or triggers.
// Writes gap materializations and Snapshot through their existing owners; never changes daily schedules.
var SIAS_ONCE_BUILD_ = 'SI-ALLOC-ONCE-HF1';
var SIAS_ONCE_KEY_ = 'KM_SIAS_ONCE_V1';
var SIAS_ONCE_HANDLER_ = 'continueSiteAllocationSnapshotOnce';
var SIAS_ONCE_WAIT_MS_ = 60000;
var SIAS_ONCE_LEASE_MS_ = 120000;
var SIAS_ONCE_LIMIT_MS_ = 60 * 60000;

function siasOnceTerminal_(s) { return s === 'DONE' || s === 'BLOCKED' || s === 'TIMED_OUT'; }
function siasOnceCode_(s) {
  var allowed = ['PENDING','RUNNING','DONE','FAILED','BLOCKED','ERROR','CANCELLED','STALLED','PARTIAL','CORRUPT','QUEUED','ALREADY_RUNNING','SKIPPED_ALREADY_CURRENT',
    'GAP_JOB_LOCK_UNAVAILABLE','GAP_JOB_EMPTY_SCOPE_SELECTION','CONTINUATION_SCHEDULE_FAILED','CALCULATION_CONTEXT_INVALID'];
  return allowed.indexOf(s) >= 0 ? s : 'ONCE_OPERATION_FAILED';
}
function siasOnceView_(s) {
  if (!s) return { success: true, state: 'NOT_STARTED' };
  return { success: s.state !== 'BLOCKED' && s.state !== 'TIMED_OUT', state: s.state, code: s.code || null,
    product: s.product || null, gapStatus: s.gapStatus || null, snapshotStatus: s.snapshotStatus || null,
    dates: s.dates, startedAt: s.startedAt, updatedAt: s.updatedAt,
    writes: 'Gap materializations, Snapshot rows/control state, owned one-shot triggers only; existing deferred recommendations may resume after full publication.' };
}
function siasOnceEmit_(result) {
  if (typeof Logger !== 'undefined' && typeof Logger.log === 'function') Logger.log(JSON.stringify(result));
  return result;
}
function siasOnceDateMap_(io) {
  var dates = {};
  ['INVENTORY', 'ORDER_PLANNING'].forEach(function (p) {
    var c = io.context(p);
    if (!c || c.ok !== true || !/^\d{4}-\d{2}-\d{2}$/.test(c.calculationDate || '')) throw Error('ONCE_CONTEXT_INVALID');
    dates[p] = c.calculationDate;
  });
  return dates;
}
function siasOnceRead_(io) {
  var raw = io.props.get(SIAS_ONCE_KEY_);
  if (!raw) return null;
  var s = JSON.parse(raw);
  if (!s || s.version !== 1 || typeof s.id !== 'string' || !s.dates || !s.attempted || typeof s.startedMs !== 'number') throw Error('ONCE_STATE_INVALID');
  return s;
}
function siasOnceCheckpoint_(io, s) {
  var ok = io.locked(function () {
    var current = siasOnceRead_(io);
    if (!current || current.id !== s.id || current.lease !== s.lease) return false;
    io.props.set(SIAS_ONCE_KEY_, JSON.stringify(s)); return true;
  });
  if (ok !== true) throw Error('ONCE_CLAIM_LOST');
}
function siasOnceStep_(io, s) {
  var now = io.now(), dates = siasOnceDateMap_(io);
  if (now - s.startedMs >= SIAS_ONCE_LIMIT_MS_) { s.state = 'TIMED_OUT'; s.code = 'ONCE_WAIT_LIMIT'; return; }
  if (JSON.stringify(dates) !== JSON.stringify(s.dates)) { s.state = 'BLOCKED'; s.code = 'ONCE_BUSINESS_DATE_CHANGED'; return; }
  var products = ['INVENTORY', 'ORDER_PLANNING'];
  for (var i = 0; i < products.length; i++) {
    var p = products[i], r = io.readGap(p), g = r && r.state;
    s.product = p; s.gapStatus = g && siasOnceCode_(g.status) || null;
    if (!r || ['OK', 'ABSENT', 'INCOMPATIBLE'].indexOf(r.read) < 0) { s.state = 'BLOCKED'; s.code = 'ONCE_GAP_STATE_UNREADABLE'; return; }
    var same = g && g.calculationDate === s.dates[p] && g.requestedScope && g.requestedScope.mode === 'ALL_SITES' && typeof g.runId === 'string' && !!g.runId.trim();
    if (r.read === 'OK' && same && g.status === 'DONE') continue;
    if (g && ['PENDING', 'RUNNING'].indexOf(g.status) >= 0) { s.state = 'WAITING_GAP'; s.code = same ? 'ONCE_GAP_RUNNING' : 'ONCE_OTHER_GAP_RUNNING'; return; }
    if (s.attempted[p]) { s.state = 'BLOCKED'; s.code = g && same ? 'ONCE_GAP_DID_NOT_COMPLETE' : 'ONCE_GAP_START_OUTCOME_UNKNOWN'; return; }
    s.attempted[p] = true; s.state = 'STARTING_GAP'; s.code = null;
    siasOnceCheckpoint_(io, s); // Persist intent before invoking the existing materialization owner.
    var started = io.startGap(p), data = started && started.data;
    if (!started || started.success !== true || !data || typeof data.runId !== 'string' || !data.runId.trim()) {
      var code = started && ((started.errors && started.errors[0] && started.errors[0].code) || (started.error && started.error.code) || started.code);
      if (code === 'GAP_JOB_LOCK_UNAVAILABLE') { delete s.attempted[p]; s.state = 'WAITING_GAP'; s.code = code; return; }
      s.state = 'BLOCKED'; s.code = siasOnceCode_(code); return;
    }
    s.state = 'WAITING_GAP'; s.gapStatus = siasOnceCode_(data.status); s.code = 'ONCE_GAP_STARTED'; return;
  }
  s.product = null; s.gapStatus = null;
  var snap = io.snapshot();
  if (s.snapshotAttempted) {
    if (s.snapshotRunId && snap.runId !== s.snapshotRunId) { s.state = 'BLOCKED'; s.code = 'ONCE_SNAPSHOT_RUN_CHANGED'; return; }
    if (snap.ready === true) { s.state = 'DONE'; s.code = null; s.snapshotStatus = 'READY'; return; }
    s.snapshotStatus = snap.status || null;
    if (['FAILED', 'PARTIAL', 'CANCELLED', 'CORRUPT'].indexOf(snap.status) >= 0) { s.state = 'BLOCKED'; s.code = 'ONCE_SNAPSHOT_FAILED'; return; }
    if (snap.status === 'DONE') { s.state = 'BLOCKED'; s.code = 'ONCE_SNAPSHOT_NOT_FULLY_READY'; return; }
    if (!snap.status) { s.state = 'BLOCKED'; s.code = 'ONCE_SNAPSHOT_START_OUTCOME_UNKNOWN'; return; }
    s.state = 'WAITING_SNAPSHOT'; s.code = 'ONCE_SNAPSHOT_RUNNING'; return;
  }
  s.snapshotAttempted = true; s.state = 'STARTING_SNAPSHOT'; siasOnceCheckpoint_(io, s);
  var response = io.startSnapshot(), inner = response && response.start;
  if (!response || response.success !== true || !inner || inner.success !== true || ['QUEUED', 'ALREADY_RUNNING', 'SKIPPED_ALREADY_CURRENT'].indexOf(inner.status) < 0) {
    s.state = 'BLOCKED'; s.code = 'ONCE_SNAPSHOT_NOT_ACCEPTED'; return;
  }
  s.snapshotRunId = typeof inner.runId === 'string' ? inner.runId : null;
  s.state = 'WAITING_SNAPSHOT'; s.snapshotStatus = inner.status; s.code = 'ONCE_SNAPSHOT_STARTED';
}
function siasOnceRun_(io, manual) {
  var claim;
  try {
    claim = io.locked(function () {
      var s = siasOnceRead_(io), now = io.now();
      if (!s || (manual && siasOnceTerminal_(s.state))) {
        if (!manual) return { result: siasOnceView_(s) };
        s = { version: 1, id: io.id(), state: 'STARTED', dates: siasOnceDateMap_(io), attempted: {}, startedMs: now, startedAt: io.iso(), updatedAt: io.iso(), leaseUntil: 0 };
      }
      if (siasOnceTerminal_(s.state)) return { result: siasOnceView_(s) };
      if (s.leaseUntil > now) return { result: { success: true, state: 'ALREADY_RUNNING' } };
      s.lease = io.id(); s.leaseUntil = now + SIAS_ONCE_LEASE_MS_;
      io.props.set(SIAS_ONCE_KEY_, JSON.stringify(s));
      try { io.arm(SIAS_ONCE_LEASE_MS_); }
      catch (triggerError) { s.state = 'BLOCKED'; s.code = 'ONCE_TRIGGER_UNAVAILABLE'; s.leaseUntil = 0; s.lease = null; io.props.set(SIAS_ONCE_KEY_, JSON.stringify(s)); return { result: siasOnceView_(s) }; }
      return { state: s };
    });
  } catch (e) { return { success: false, state: 'BLOCKED', code: 'ONCE_STATE_OR_TRIGGER_UNAVAILABLE' }; }
  if (!claim) return { success: false, state: 'BLOCKED', code: 'ONCE_SCRIPT_LOCK_BUSY' };
  if (claim.result) return claim.result;
  var s = claim.state;
  try { siasOnceStep_(io, s); } catch (e2) { s.state = 'BLOCKED'; s.code = 'ONCE_STEP_OUTCOME_UNKNOWN'; }
  s.updatedAt = io.iso();
  try {
    var saved = io.locked(function () {
      var current = siasOnceRead_(io);
      if (!current || current.id !== s.id || current.lease !== s.lease) return false;
      s.leaseUntil = 0; s.lease = null;
      io.props.set(SIAS_ONCE_KEY_, JSON.stringify(s));
      try { if (siasOnceTerminal_(s.state)) io.clear(); else io.arm(SIAS_ONCE_WAIT_MS_); }
      catch (armError) { s.state = 'BLOCKED'; s.code = 'ONCE_TRIGGER_UNAVAILABLE'; io.props.set(SIAS_ONCE_KEY_, JSON.stringify(s)); }
      return true;
    });
    if (saved !== true) return { success: false, state: 'BLOCKED', code: 'ONCE_CHECKPOINT_UNKNOWN' };
  } catch (e3) { return { success: false, state: 'BLOCKED', code: 'ONCE_CHECKPOINT_UNKNOWN' }; }
  return siasOnceView_(s);
}
function siasOnceDefaultEnv_() {
  var props = gapJobScriptProps_();
  return { props: props, now: function () { return Date.now(); }, iso: function () { return new Date().toISOString(); }, id: function () { return Utilities.getUuid(); },
    context: function (p) { return gapCalcResolveContext_(p); },
    locked: function (fn) { var lock = LockService.getScriptLock(), held = false; try { held = lock.tryLock(3000); return held ? fn() : null; } finally { if (held) lock.releaseLock(); } },
    readGap: function (p) { return gapJobReadStateChecked_({ props: props }, p); },
    startGap: function (p) { return gapJobStart_(p, gapJobDefaultEnv_(p), { mode: 'ALL_SITES' }); },
    snapshot: function () {
      var env = siasDefaultEnv_(), job = siasReadJson_(env, SIAS_JOB_KEY_), v = siasMaintenanceStatus_(env), meta = siasReadJson_(env, SIAS_META_KEY_) || {};
      var lineage = siasUpstreamLineageNow_(Date.now()), units = meta.lastKnownUnits || Object.keys(meta.units || {});
      return { ready: v.restored === true && !!lineage && units.length > 0 && siasLineageCovers_(meta, units, lineage), status: job && job.status || null, runId: job && job.runId || null };
    },
    startSnapshot: function () { return runDailySiteAllocationSnapshot(); },
    clear: function () { gapJobDeleteTriggersByHandler_(SIAS_ONCE_HANDLER_); },
    arm: function (ms) {
      var created = ScriptApp.newTrigger(SIAS_ONCE_HANDLER_).timeBased().after(ms).create(), id = created.getUniqueId();
      ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === SIAS_ONCE_HANDLER_ && t.getUniqueId() !== id) ScriptApp.deleteTrigger(t); });
    }
  };
}
function runSiteAllocationSnapshotOnce() { return siasOnceEmit_(siasOnceRun_(siasOnceDefaultEnv_(), true)); }
function continueSiteAllocationSnapshotOnce(e) { return siasOnceEmit_(siasOnceRun_(siasOnceDefaultEnv_(), false)); }
function siteAllocationSnapshotOnceStatus() {
  try { return siasOnceEmit_(siasOnceView_(siasOnceRead_(siasOnceDefaultEnv_()))); }
  catch (e) { return siasOnceEmit_({ success: false, state: 'UNREADABLE', code: 'ONCE_STATE_UNREADABLE' }); }
}
