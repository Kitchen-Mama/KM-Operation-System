// Sidecar only. No load-time writes, timers, network calls, or business mutations.
var LCM_BUILD_ = 'LIVE-CONFIRM-MAIN-20261208-V1';
var LCM_SCHEDULE_PATCH_ = 'LIVE-SCHEDULE-SAFETY-20261208-V2';
var LCM_ENABLED_ = 'KM_LIVE_CONFIRM_ENABLED';
var LCM_BINDING_ = 'KM_LIVE_CONFIRM_BINDING_V1';
var LCM_CONFIG_ = 'KM_LIVE_CONFIRM_SCHEDULE_V1';
var LCM_ACK_ = 'KM_LIVE_CONFIRM_INSTALL_ACK';
var LCM_JOBS_ = [
  { key: 'shipmentConfirmScan', label: 'Confirm Shipment', handler: 'runDailyShipmentConfirmScan', hour: 18, minute: 0 },
  { key: 'shipmentDocumentGeneration', label: 'Shipment Documents', handler: 'runDailyShipmentDocumentGeneration', hour: 18, minute: 30 }
];

function lcmTarget_() {
  if (typeof RTR_PRODUCTION_PROFILE_ === 'undefined' || typeof rtrProductionTargetCheck_ !== 'function') return 'PRODUCTION_TARGET_REQUIRED';
  var denied = rtrProductionTargetCheck_();
  return denied ? denied.code : '';
}
function lcmBindingValue_() {
  return JSON.stringify({ version: 1, db_fp: scjSha_(SpreadsheetApp.getActiveSpreadsheet().getId()).slice(0, 16),
    script_fp: scjSha_(ScriptApp.getScriptId()).slice(0, 16) });
}
function lcmGate_() {
  try {
    var target = lcmTarget_(); if (target) return target;
    var p = PropertiesService.getScriptProperties();
    if (p.getProperty(LCM_ENABLED_) !== 'ENABLED') return 'LIVE_CONFIRM_DISABLED';
    if (p.getProperty(LCM_BINDING_) !== lcmBindingValue_()) return 'LIVE_CONFIRM_BINDING_MISMATCH';
    return '';
  } catch (e) { return 'LIVE_CONFIRM_UNAVAILABLE'; }
}
function lcmJob_(key) { return LCM_JOBS_.filter(function (j) { return j.key === key; })[0] || null; }
function lcmReadConfig_() {
  var raw = PropertiesService.getScriptProperties().getProperty(LCM_CONFIG_), saved = {}, out = {};
  if (raw) {
    var parsed = JSON.parse(raw);
    if (!parsed || parsed.version !== 1 || !parsed.jobs || typeof parsed.jobs !== 'object' || Array.isArray(parsed.jobs)) throw new Error('LIVE_SCHEDULE_CONFIG_INVALID');
    saved = parsed.jobs;
  }
  LCM_JOBS_.forEach(function (j) {
    var c = Object.prototype.hasOwnProperty.call(saved, j.key) ? saved[j.key] : { enabled: false, frequency: 'DAILY', hour: j.hour, minute: j.minute };
    if (!lcmValidConfig_(c)) throw new Error('LIVE_SCHEDULE_CONFIG_INVALID');
    out[j.key] = { enabled: c.enabled, frequency: 'DAILY', hour: c.hour, minute: c.minute, updatedAt: c.updatedAt || null };
  });
  return out;
}
function lcmValidConfig_(c) {
  return !!c && typeof c.enabled === 'boolean' && c.frequency === 'DAILY' &&
    typeof c.hour === 'number' && isFinite(c.hour) && Math.floor(c.hour) === c.hour && c.hour >= 0 && c.hour <= 23 &&
    typeof c.minute === 'number' && isFinite(c.minute) && Math.floor(c.minute) === c.minute && c.minute >= 0 && c.minute <= 59;
}
function lcmConfig_(key) { try { return lcmGate_() ? null : lcmReadConfig_()[key] || null; } catch (e) { return null; } }
function lcmScheduleError_(code) { var e = new Error(code); e.code = code; return e; }
function lcmConfigErrorCode_(e) {
  return e && (e.name === 'SyntaxError' || e.message === 'LIVE_SCHEDULE_CONFIG_INVALID') ? 'LIVE_SCHEDULE_CONFIG_INVALID' : 'LIVE_SCHEDULE_CONFIG_UNREADABLE';
}
function lcmTriggerCounts_() {
  try {
    var triggers = ScriptApp.getProjectTriggers(), counts = {};
    if (!Array.isArray(triggers)) throw new Error('INVALID_TRIGGER_LIST');
    LCM_JOBS_.forEach(function (j) { counts[j.key] = triggers.filter(function (t) { return t.getHandlerFunction() === j.handler; }).length; });
    return counts;
  } catch (e) { throw lcmScheduleError_('LIVE_SCHEDULE_TRIGGER_READ_FAILED'); }
}
function lcmUnknownView_(reason) {
  return LCM_JOBS_.map(function (j) {
    return { key: j.key, label: j.label, implemented: true, weeklyCapable: false, monthlyCapable: false,
      enabled: null, status: 'UNKNOWN', frequency: null, hour: null, minute: null, timezone: 'Asia/Taipei',
      triggerActive: null, triggerCount: null, lastUpdatedAt: null, available: false, unavailableReason: reason,
      details: { handler: j.handler } };
  });
}
function lcmView_() {
  var cfg; try { cfg = lcmReadConfig_(); } catch (e) { throw lcmScheduleError_(lcmConfigErrorCode_(e)); }
  var gate = lcmGate_(), counts = lcmTriggerCounts_();
  return LCM_JOBS_.map(function (j) {
    var c = cfg[j.key], count = counts[j.key];
    return { key: j.key, label: j.label, implemented: true, weeklyCapable: false, monthlyCapable: false,
      enabled: c.enabled, status: c.enabled ? 'ENABLED' : 'DISABLED', frequency: 'DAILY', hour: c.hour, minute: c.minute,
      timezone: 'Asia/Taipei', triggerActive: count > 0, triggerCount: count, lastUpdatedAt: c.updatedAt,
      available: !gate, unavailableReason: gate, details: { handler: j.handler } };
  });
}
function lcmAugmentView_(result) {
  if (result && result.success && result.data) {
    var jobs, reason = '';
    try { jobs = lcmView_(); } catch (e) {
      reason = e && e.code || 'LIVE_SCHEDULE_VIEW_UNAVAILABLE'; jobs = lcmUnknownView_(reason);
      result.data.warnings = (result.data.warnings || []).concat([{ code: reason, severity: 'warning',
        message: 'Shipment schedule state is unknown. This read changed no configuration or timer.' }]);
    }
    result.data.jobs = (result.data.jobs || []).filter(function (j) { return !lcmJob_(j.key); }).concat(jobs);
    result.data.liveSchedule = { patch: LCM_SCHEDULE_PATCH_, status: reason ? 'UNKNOWN' : 'KNOWN', reason: reason };
  }
  return result;
}
function lcmScheduleFailure_(saved, reason, cleanup, reconcile) {
  var code = saved === true ? 'LIVE_SCHEDULE_RECONCILIATION_REQUIRED' : saved === null ? 'LIVE_SCHEDULE_OUTCOME_UNKNOWN' :
    reconcile ? 'LIVE_SCHEDULE_TRIGGER_RECONCILIATION_REQUIRED' : 'LIVE_SCHEDULE_UPDATE_FAILED';
  var details = { configuration_saved: saved, reconciliation_required: code !== 'LIVE_SCHEDULE_UPDATE_FAILED', reason: reason,
    trigger_cleanup: cleanup, retryable: false, automatic_retry: false, business_writes: 0, schedule_patch: LCM_SCHEDULE_PATCH_ };
  var out = automationEnvelope_(false, null, [{ code: code, reason: reason, details: details,
    message: saved === true ? 'Configuration was saved. Timer or view reconciliation requires review; do not retry automatically.' :
      saved === null ? 'Configuration outcome is unknown. Retained timers require review; do not retry automatically.' :
      'Configuration was not confirmed saved. Review the reported timer cleanup before retrying.' }]);
  out.configuration_saved = saved; out.reconciliation_required = details.reconciliation_required;
  out.reason = reason; out.trigger_cleanup = cleanup; out.retryable = false; out.automatic_retry = false;
  out.business_writes = 0; out.schedule_patch = LCM_SCHEDULE_PATCH_;
  return out;
}
function handleLiveConfirmScheduleUpdate_(body) {
  var p = body && body.payload || body || {}, job = lcmJob_(p.key), c = p.config;
  if (!job) return automationEnvelope_(false, null, [{ code: 'LIVE_SCHEDULE_SCOPE_REFUSED' }]);
  if (!lcmValidConfig_(c)) return automationEnvelope_(false, null, [{ code: 'INVALID_TIME', message: 'Daily schedule and integer hour/minute required.' }]);
  var gate = lcmGate_(); if (gate) return automationEnvelope_(false, null, [{ code: gate }]);
  var authority = automationScheduleAuthority_(body);
  if (!authority || !authority.ok) return automationEnvelope_(false, null, [{ code: 'NOT_AUTHORIZED' }]);
  var lock = null, held = false, made = null, saved = false, cleanup = 'NONE', reason = 'LIVE_SCHEDULE_UPDATE_FAILED';
  var props, oldRaw, raw, attempted = false;
  try {
    reason = 'SCHEDULE_LOCK_UNAVAILABLE'; lock = LockService.getScriptLock(); held = lock.tryLock(3000);
    if (!held) return automationEnvelope_(false, null, [{ code: 'SCHEDULE_BUSY' }]);
    reason = 'LIVE_SCHEDULE_CONFIG_UNREADABLE';
    props = PropertiesService.getScriptProperties(); oldRaw = props.getProperty(LCM_CONFIG_);
    // Create before retiring ONLY this job's timers; failure never removes a working timer.
    reason = 'LIVE_SCHEDULE_CONFIG_UNREADABLE';
    var cfg = lcmReadConfig_(); reason = 'LIVE_SCHEDULE_TRIGGER_READ_FAILED';
    var old = ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === job.handler; });
    if (c.enabled) {
      reason = 'CONFIRM_JOB_LEDGER_UNAVAILABLE';
      if (!scjLedger_(SpreadsheetApp.getActiveSpreadsheet())) throw new Error('CONFIRM_JOB_LEDGER_UNAVAILABLE');
      reason = 'SCHEDULE_TRIGGER_CREATE_UNPROVEN';
      made = ScriptApp.newTrigger(job.handler).timeBased().inTimezone('Asia/Taipei').everyDays(1).atHour(c.hour).nearMinute(c.minute).create();
      if (!made || made.getHandlerFunction() !== job.handler) throw new Error('TRIGGER_OWNERSHIP_UNPROVEN');
    }
    cfg[job.key] = { enabled: c.enabled, frequency: 'DAILY', hour: c.hour, minute: c.minute, updatedAt: scjIso_(Date.now()) };
    raw = JSON.stringify({ version: 1, jobs: cfg });
    attempted = true; saved = null; var writeError = false, back;
    try { props.setProperty(LCM_CONFIG_, raw); } catch (eWrite) { writeError = true; }
    reason = 'SCHEDULE_CONFIG_READBACK_UNAVAILABLE'; back = props.getProperty(LCM_CONFIG_);
    if (back === raw) saved = true;
    else if (back === oldRaw) {
      saved = false; reason = 'SCHEDULE_CONFIG_NOT_SAVED';
      // Only a proven unchanged property permits removing this call's returned trigger.
      if (made) {
        cleanup = 'NEW_TRIGGER_RETAINED';
        reason = 'SCHEDULE_NEW_TRIGGER_CLEANUP_FAILED';
        if (made.getHandlerFunction() !== job.handler) throw new Error('TRIGGER_OWNERSHIP_UNPROVEN');
        ScriptApp.deleteTrigger(made); cleanup = 'NEW_TRIGGER_REMOVED';
      }
      return lcmScheduleFailure_(false, 'SCHEDULE_CONFIG_NOT_SAVED', cleanup, false);
    } else { reason = 'SCHEDULE_CONFIG_OUTCOME_UNKNOWN'; throw new Error(reason); }
    if (writeError) { reason = 'SCHEDULE_CONFIG_WRITE_REPORTED_ERROR'; throw new Error(reason); }
    reason = 'SCHEDULE_TRIGGER_CLEANUP_FAILED';
    old.forEach(function (t) { ScriptApp.deleteTrigger(t); });
    // A time change is not a Run Now. Subsequent worker ticks consult this canonical config.
    reason = 'SCHEDULE_VIEW_READBACK_FAILED';
    var result = lcmAugmentView_(handleAutomationScheduleGet_({}));
    if (!result || result.success !== true || !result.data || result.data.liveSchedule.status === 'UNKNOWN') throw new Error(reason);
    result.configuration_saved = true; result.reconciliation_required = false; result.schedule_patch = LCM_SCHEDULE_PATCH_;
    return result;
  } catch (e) {
    if (made && cleanup === 'NONE') cleanup = 'NEW_TRIGGER_RETAINED';
    return lcmScheduleFailure_(attempted ? saved : false, reason, cleanup,
      cleanup === 'NEW_TRIGGER_RETAINED' || reason === 'SCHEDULE_TRIGGER_CREATE_UNPROVEN');
  } finally { if (held) try { lock.releaseLock(); } catch (eRelease) {} }
}

// Provisioner is private, fixed-key and append-only. No secret material is imported, returned or logged.
function lcmProvision_() {
  var target = lcmTarget_(); if (target) throw new Error(target);
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty(LCM_ACK_) !== 'INSTALL_LIVE_CONFIRM_20261208') throw new Error('EXPLICIT_INSTALL_ACK_REQUIRED');
  var binding = lcmBindingValue_(), prior = props.getProperty(LCM_BINDING_);
  if (prior && prior !== binding) throw new Error('EXISTING_BINDING_MISMATCH');
  var ss = SpreadsheetApp.getActiveSpreadsheet(), sheet = ss.getSheetByName(SCJ_SHEET_);
  if (sheet && !scjLedger_(ss)) throw new Error('EXISTING_LEDGER_SCHEMA_MISMATCH');
  if (!sheet) {
    sheet = ss.insertSheet(SCJ_SHEET_);
    if (sheet.getMaxColumns() < SCJ_HEADERS_.length) sheet.insertColumnsAfter(sheet.getMaxColumns(), SCJ_HEADERS_.length - sheet.getMaxColumns());
    sheet.getRange(1, 1, 1, SCJ_HEADERS_.length).setValues([SCJ_HEADERS_]);
    SpreadsheetApp.flush();
  }
  if (!scjLedger_(ss)) throw new Error('LEDGER_READBACK_FAILED');
  var schema = lcmSchemaCheck_(); if (schema) throw new Error(schema);
  // Never overwrite existing schedule config or job rows. Validate it before activating async acceptance.
  lcmReadConfig_();
  props.setProperty(LCM_BINDING_, binding);
  if (props.getProperty(LCM_BINDING_) !== binding) throw new Error('BINDING_READBACK_FAILED');
  props.setProperty(LCM_ENABLED_, 'ENABLED');
  if (props.getProperty(LCM_ENABLED_) !== 'ENABLED') throw new Error('ENABLE_READBACK_FAILED');
}
function lcmSchemaCheck_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var tables = { shipments: ['shipment_id', 'status', 'updated_at'], shipment_lines: ['shipment_id', 'shipment_line_id', 'sku'],
    generated_documents: GENERATED_DOCUMENTS_HEADERS_ };
  for (var name in tables) {
    var sh = ss.getSheetByName(name); if (!sh || sh.getLastColumn() < 1) return 'DEPENDENCY_SCHEMA_MISSING_' + name;
    var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(scjStr_);
    if (tables[name].some(function (h) { return head.indexOf(h) < 0; })) return 'DEPENDENCY_SCHEMA_MISMATCH_' + name;
  }
  return '';
}
function kmLiveConfirmPrepare20261208() {
  var target = lcmTarget_(); if (target) throw new Error(target);
  // Fixed key/value only. Does not activate async, provision a sheet, or create a timer.
  var props = PropertiesService.getScriptProperties();
  props.setProperty(LCM_ACK_, 'INSTALL_LIVE_CONFIRM_20261208');
  if (props.getProperty(LCM_ACK_) !== 'INSTALL_LIVE_CONFIRM_20261208') throw new Error('PREPARE_READBACK_FAILED');
  return { prepared: true, activated: false, timers_created: 0, business_writes: 0 };
}
function kmLiveConfirmInstall20261208() {
  var lock = LockService.getScriptLock(); if (!lock.tryLock(3000)) throw new Error('INSTALL_BUSY');
  try { lcmProvision_(); } finally { lock.releaseLock(); }
  return kmLiveConfirmReadOnly20261208();
}
function kmLiveConfirmReadOnly20261208() {
  var gate = lcmGate_(), jobs, error = '', counts = null, countReason = '', ledger = null;
  try {
    jobs = lcmView_(); counts = {}; jobs.forEach(function (j) { counts[j.key] = j.triggerCount; });
  } catch (e) {
    error = e && e.code || 'LIVE_SCHEDULE_VIEW_UNAVAILABLE'; jobs = lcmUnknownView_(error);
    if (error !== 'LIVE_SCHEDULE_TRIGGER_READ_FAILED') {
      try { counts = lcmTriggerCounts_(); } catch (eCount) { countReason = 'LIVE_SCHEDULE_TRIGGER_READ_FAILED'; }
    } else countReason = error;
  }
  try { ledger = !!scjLedger_(SpreadsheetApp.getActiveSpreadsheet()); }
  catch (eLedger) { if (!error) error = 'CONFIRM_JOB_LEDGER_UNREADABLE'; }
  var total = counts ? LCM_JOBS_.reduce(function (n, j) { return n + counts[j.key]; }, 0) : null;
  var consistent = !error && counts ? jobs.every(function (j) { return j.enabled ? j.triggerCount === 1 : j.triggerCount === 0; }) : null;
  var report = { read_only: true, build: LCM_BUILD_, schedule_patch: LCM_SCHEDULE_PATCH_, ready: !gate && !error && ledger === true,
    reason: gate || error || (ledger === false ? 'CONFIRM_JOB_LEDGER_UNAVAILABLE' : ''), ledger_available: ledger, jobs: jobs,
    timer_counts: counts, actual_timer_count: total, timer_count_reason: countReason, schedule_consistent: consistent, timers_created: 0, business_writes: 0 };
  // Log only public status fields, never raw properties, service exception messages, timestamps or IDs.
  var summary = { read_only: true, build: report.build, schedule_patch: report.schedule_patch, ready: report.ready,
    reason: report.reason, ledger_available: ledger, actual_timer_count: total, timer_counts: counts, timer_count_reason: countReason,
    schedule_consistent: consistent,
    jobs: jobs.map(function (j) { return { key: j.key, status: j.status, enabled: j.enabled, hour: j.hour, minute: j.minute,
      triggerCount: counts ? counts[j.key] : null, available: j.available, reason: j.unavailableReason }; }), business_writes: 0 };
  try { console.log(JSON.stringify(summary)); } catch (eLog) {}
  return report;
}
function lcmDocumentDueInMs_(job) {
  if (scjStr_(job.source) !== 'SCHEDULER') return 0;
  var c = lcmConfig_('shipmentDocumentGeneration'); if (!c || !c.enabled) return null;
  var clock = scjIso_(Date.now()), day = clock.slice(0, 10);
  // An unfinished prior-day job is eligible once the document schedule is enabled.
  if (scjStr_(job.accepted_at).slice(0, 10) < day) return 0;
  var sec = Number(clock.slice(11, 13)) * 3600 + Number(clock.slice(14, 16)) * 60 + Number(clock.slice(17, 19));
  return Math.max(0, (c.hour * 3600 + c.minute * 60 - sec) * 1000);
}
function runDailyShipmentDocumentGeneration() {
  var gate = lcmGate_(), c = lcmConfig_('shipmentDocumentGeneration');
  var start = Date.now(), report;
  scjAudit_('document', { phase: 'START', started_at: scjIso_(start) });
  if (gate || !c || !c.enabled) { report = { ran: false, reason: gate || 'DISABLED' }; scjAudit_('document', { phase: 'SKIPPED', business_outcome: 'SKIPPED', reason: report.reason, finished_at: scjIso_(Date.now()) }); return report; }
  // Early nearMinute fires still arm a later worker check; never render before target.
  try { report = scjRunWorker_({ allowScan: false }); return report; }
  catch (e) { report = { stopped_reason: 'WORKER_EXCEPTION' }; throw e; }
  finally { scjAudit_('document', { phase: 'END', started_at: scjIso_(start), finished_at: scjIso_(Date.now()), duration_ms: Date.now() - start,
    business_outcome: scjWorkerOutcome_(report), processed: report && report.processed ? report.processed.length : 0,
    pending: report && report.pending, scan: scjScanSummary_(report && report.scan), unresolved_documents: report && report.unresolved_documents || null, stopped_reason: report && report.stopped_reason || '' }); }
}
function lcmInvalidateDocuments_() {
  // Invalidate AFTER registry/snapshot changes. Never hold a source-write lease over slow Drive work.
  PropertiesService.getScriptProperties().setProperty(KM_SRC_REV_KEY_, Date.now().toString(36) + '-docs-' + Utilities.getUuid().slice(0, 8));
}
