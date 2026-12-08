// Sidecar only. No load-time writes, timers, network calls, or business mutations.
var LCM_BUILD_ = 'LIVE-CONFIRM-MAIN-20261208-V1';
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
    if (!parsed || parsed.version !== 1 || !parsed.jobs || Array.isArray(parsed.jobs)) throw new Error('LIVE_SCHEDULE_CONFIG_INVALID');
    saved = parsed.jobs;
  }
  LCM_JOBS_.forEach(function (j) {
    var c = saved[j.key] || { enabled: false, frequency: 'DAILY', hour: j.hour, minute: j.minute };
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
function lcmView_() {
  var cfg = lcmReadConfig_(), gate = lcmGate_(), triggers = ScriptApp.getProjectTriggers();
  return LCM_JOBS_.map(function (j) {
    var c = cfg[j.key], count = triggers.filter(function (t) { return t.getHandlerFunction() === j.handler; }).length;
    return { key: j.key, label: j.label, implemented: true, weeklyCapable: false, monthlyCapable: false,
      enabled: c.enabled, status: c.enabled ? 'ENABLED' : 'DISABLED', frequency: 'DAILY', hour: c.hour, minute: c.minute,
      timezone: 'Asia/Taipei', triggerActive: count > 0, triggerCount: count, lastUpdatedAt: c.updatedAt,
      available: !gate, unavailableReason: gate, details: { handler: j.handler } };
  });
}
function lcmAugmentView_(result) {
  if (result && result.success && result.data) result.data.jobs = result.data.jobs.concat(lcmView_());
  return result;
}
function handleLiveConfirmScheduleUpdate_(body) {
  var p = body && body.payload || body || {}, job = lcmJob_(p.key), c = p.config;
  if (!job) return automationEnvelope_(false, null, [{ code: 'LIVE_SCHEDULE_SCOPE_REFUSED' }]);
  if (!lcmValidConfig_(c)) return automationEnvelope_(false, null, [{ code: 'INVALID_TIME', message: 'Daily schedule and integer hour/minute required.' }]);
  var gate = lcmGate_(); if (gate) return automationEnvelope_(false, null, [{ code: gate }]);
  var authority = automationScheduleAuthority_(body);
  if (!authority || !authority.ok) return automationEnvelope_(false, null, [{ code: 'NOT_AUTHORIZED' }]);
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(3000)) return automationEnvelope_(false, null, [{ code: 'SCHEDULE_BUSY' }]);
  var made = null, props = PropertiesService.getScriptProperties();
  try {
    // Create before retiring ONLY this job's timers; failure never removes a working timer.
    var cfg = lcmReadConfig_(), old = ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === job.handler; });
    if (c.enabled) {
      if (!scjLedger_(SpreadsheetApp.getActiveSpreadsheet())) throw new Error('CONFIRM_JOB_LEDGER_UNAVAILABLE');
      made = ScriptApp.newTrigger(job.handler).timeBased().inTimezone('Asia/Taipei').everyDays(1).atHour(c.hour).nearMinute(c.minute).create();
    }
    cfg[job.key] = { enabled: c.enabled, frequency: 'DAILY', hour: c.hour, minute: c.minute, updatedAt: scjIso_(Date.now()) };
    var raw = JSON.stringify({ version: 1, jobs: cfg });
    props.setProperty(LCM_CONFIG_, raw);
    if (props.getProperty(LCM_CONFIG_) !== raw) throw new Error('SCHEDULE_READBACK_FAILED');
    old.forEach(function (t) { ScriptApp.deleteTrigger(t); });
    // A time change is not a Run Now. Subsequent worker ticks consult this canonical config.
    return lcmAugmentView_(handleAutomationScheduleGet_({}));
  } catch (e) {
    // A newly-created stale timer is harmless: runtime re-reads config. Report the failure; do not claim applied.
    return automationEnvelope_(false, null, [{ code: 'LIVE_SCHEDULE_UPDATE_FAILED', message: String(e.message || e) }]);
  } finally { lock.releaseLock(); }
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
  var gate = lcmGate_(), jobs = null, error = '';
  try { jobs = lcmView_(); } catch (e) { error = 'LIVE_SCHEDULE_CONFIG_UNREADABLE'; }
  return { read_only: true, build: LCM_BUILD_, ready: !gate && !error,
    reason: gate || error, ledger_available: !!scjLedger_(SpreadsheetApp.getActiveSpreadsheet()), jobs: jobs,
    timers_created: 0, business_writes: 0 };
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
  if (gate || !c || !c.enabled) return { ran: false, reason: gate || 'DISABLED' };
  // Early nearMinute fires still arm a later worker check; never render before target.
  return scjRunWorker_();
}
function lcmInvalidateDocuments_() {
  // Invalidate AFTER registry/snapshot changes. Never hold a source-write lease over slow Drive work.
  PropertiesService.getScriptProperties().setProperty(KM_SRC_REV_KEY_, Date.now().toString(36) + '-docs-' + Utilities.getUuid().slice(0, 8));
}
