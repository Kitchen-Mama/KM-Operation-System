/* Manual installation only. Loading this file creates no trigger or message. */
var KM_CHAT_LIVE_SCHEDULE_BUILD_ = 'CHAT-LIVE-SCHEDULE-20261208-10-15-D1';

function kmChatLiveScheduleGuard_() {
  if (typeof RTR_PRODUCTION_PROFILE_ === 'undefined' || RTR_PRODUCTION_PROFILE_.db_fp !== '8fa2c42600619bf8')
    throw new Error('PRODUCTION_REQUIRED');
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var digest = ss && Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, ss.getId(), Utilities.Charset.UTF_8);
  var fp = digest && digest.map(function (b) { return ('0' + ((b + 256) % 256).toString(16)).slice(-2); }).join('').slice(0, 16);
  if (fp !== '8fa2c42600619bf8') throw new Error('PRODUCTION_REQUIRED');
  if (typeof KMChatApprovalCooldown === 'undefined' || typeof KMChatApprovalWrapper === 'undefined' ||
      typeof kmChatApprovalReminderRun !== 'function' ||
      KM_CHAT_APPROVAL_NOTIFIER_BUILD_VERSION_ !== 'CHAT-APPROVAL-NOTIFIER-20261208-RO6')
    throw new Error('TWICE_DAILY_MODULE_REQUIRED');
}

function kmChatLiveScheduleInspect_(store) {
  var out = { checks: {}, issues: [] };
  try {
    var hook = store.getProperty('KM_CHAT_APPROVAL_LIVE_WEBHOOK_URL');
    var other = store.getProperty('KM_CHAT_APPROVAL_TEST_WEBHOOK_URL');
    var space = KMChatApprovalWrapper.webhookSpace(hook);
    var otherSpace = KMChatApprovalWrapper.webhookSpace(other);
    out.checks.live_webhook_present = typeof hook === 'string' && hook !== '';
    out.checks.live_webhook_valid = space !== '';
    out.checks.live_webhook_outer_whitespace = typeof hook === 'string' && /^\s|\s$/.test(hook);
    out.checks.test_webhook_present = typeof other === 'string' && other !== '';
    out.checks.test_webhook_valid = out.checks.test_webhook_present ? otherSpace !== '' : null;
    out.checks.distinct_spaces = space && otherSpace ? space.toLowerCase() !== otherSpace.toLowerCase() : null;
    if (!out.checks.live_webhook_present) out.issues.push('LIVE_WEBHOOK_MISSING');
    else if (!out.checks.live_webhook_valid) out.issues.push('LIVE_WEBHOOK_MALFORMED');
    if (out.checks.test_webhook_present && !out.checks.test_webhook_valid) out.issues.push('TEST_WEBHOOK_MALFORMED');
    if (out.checks.distinct_spaces === false) out.issues.push('LIVE_TEST_SPACE_SHARED');
    out.checks.mention_valid = /^[0-9]{5,30}$/.test(store.getProperty('KM_CHAT_APPROVAL_LIVE_MENTION_USER_ID') || '');
    if (!out.checks.mention_valid) out.issues.push('LIVE_MENTION_REQUIRED');
    out.checks.site_url_valid = /^https:\/\/[^\s]+$/.test(store.getProperty('KM_CHAT_APPROVAL_SITE_URL') || '');
    if (!out.checks.site_url_valid) out.issues.push('LIVE_SITE_URL_REQUIRED');
    out.checks.state_readable = KMChatApprovalCooldown.parseState(store.getProperty('KM_CHATN_LIVE_STATE'), 'LIVE').status !== 'UNREADABLE';
    if (!out.checks.state_readable) out.issues.push('STATE_UNREADABLE_DO_NOT_RESET');
  } catch (e) { out.issues.push('CONFIG_UNREADABLE'); }
  return out;
}

function kmChatLiveScheduleConfig_(store) {
  var inspection = kmChatLiveScheduleInspect_(store);
  if (inspection.issues.length) throw new Error(inspection.issues[0]);
}

function kmChatLiveScheduleReadOnly() {
  kmChatLiveScheduleGuard_();
  var store = PropertiesService.getScriptProperties(), inspection = kmChatLiveScheduleInspect_(store);
  var report = { read_only: true, production: true, build: KM_CHAT_LIVE_SCHEDULE_BUILD_,
    config_ready: inspection.issues.length === 0, checks: inspection.checks, issues: inspection.issues,
    enabled: store.getProperty('KM_CHAT_APPROVAL_ENABLED') === 'ENABLED',
    live_mode: store.getProperty('KM_CHAT_APPROVAL_MODE') === 'LIVE',
    twice_daily: store.getProperty('KM_CHAT_APPROVAL_LIVE_SCHEDULE') === 'DAILY_10_15',
    ro_enabled: store.getProperty('KM_CHAT_APPROVAL_RO_ENABLED') === 'ENABLED',
    timezone: 'Asia/Taipei', hours: [10, 15], own_timers: 0, legacy_timers: 0 };
  ScriptApp.getProjectTriggers().forEach(function (t) {
    var h = t.getHandlerFunction();
    if (h === 'kmChatLiveScheduledReminder') report.own_timers++;
    if (h === 'kmChatApprovalReminderRun') report.legacy_timers++;
  });
  console.log('CHAT_LIVE_SCHEDULE_READ_ONLY ' + JSON.stringify(report));
  return report;
}

function kmChatLiveInstallTwiceDaily() {
  kmChatLiveScheduleGuard_();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('LOCK_BUSY');
  try {
    var store = PropertiesService.getScriptProperties();
    kmChatLiveScheduleConfig_(store);
    var old = ScriptApp.getProjectTriggers().filter(function (t) {
      return ['kmChatLiveScheduledReminder', 'kmChatApprovalReminderRun'].indexOf(t.getHandlerFunction()) !== -1;
    });
    var keys = ['KM_CHAT_APPROVAL_MODE', 'KM_CHAT_APPROVAL_LIVE_SCHEDULE', 'KM_CHAT_APPROVAL_RO_ENABLED', 'KM_CHAT_APPROVAL_ENABLED'];
    var before = keys.map(function (key) { return store.getProperty(key); }), created = [];
    try {
      [10, 15].forEach(function (hour) {
        // nearMinute(15) avoids the previous-hour edge of Apps Script's +/-15m jitter.
        created.push(ScriptApp.newTrigger('kmChatLiveScheduledReminder').timeBased()
          .inTimezone('Asia/Taipei').atHour(hour).nearMinute(15).everyDays(1).create());
      });
      var desired = ['LIVE', 'DAILY_10_15', 'ENABLED', 'ENABLED'];
      keys.forEach(function (key, i) { store.setProperty(key, desired[i]); });
      if (keys.some(function (key, i) { return store.getProperty(key) !== desired[i]; })) throw new Error('CONFIG_READBACK_FAILED');
    } catch (e) {
      created.forEach(function (t) { ScriptApp.deleteTrigger(t); });
      keys.forEach(function (key, i) { if (before[i] === null) store.deleteProperty(key); else store.setProperty(key, before[i]); });
      throw e;
    }
    // Only these notification handlers are replaced; Confirm and all other timers survive.
    old.forEach(function (t) { ScriptApp.deleteTrigger(t); });
    return kmChatLiveScheduleReadOnly();
  } finally { lock.releaseLock(); }
}

function kmChatLiveScheduledReminder() {
  kmChatLiveScheduleGuard_();
  var store = PropertiesService.getScriptProperties();
  if (store.getProperty('KM_CHAT_APPROVAL_ENABLED') !== 'ENABLED' ||
      store.getProperty('KM_CHAT_APPROVAL_MODE') !== 'LIVE' ||
      store.getProperty('KM_CHAT_APPROVAL_LIVE_SCHEDULE') !== 'DAILY_10_15') return;
  var hour = Number(Utilities.formatDate(new Date(), 'Asia/Taipei', 'H'));
  if (hour !== 10 && hour !== 15) return;
  return kmChatApprovalReminderRun();
}
