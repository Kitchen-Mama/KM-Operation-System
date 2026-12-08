/* Manual editor-only provisioning. No dialog, trigger, message or write on load. */
function kmChatLiveSetupUser_() {
  kmChatLiveScheduleGuard_();
  var active = String(Session.getActiveUser().getEmail() || '').toLowerCase();
  var effective = String(Session.getEffectiveUser().getEmail() || '').toLowerCase();
  if (!active || active !== effective) throw new Error('SIGNED_IN_EDITOR_REQUIRED');
}

function kmChatLivePreparePrivateSettings() {
  kmChatLiveSetupUser_();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('LOCK_BUSY');
  try {
    var store = PropertiesService.getScriptProperties();
    if (store.getProperty('KM_CHAT_APPROVAL_ENABLED') === 'ENABLED') throw new Error('DISABLE_NOTIFICATIONS_BEFORE_SETUP');
    var defaults = {
      KM_CHAT_APPROVAL_LIVE_WEBHOOK_URL: '',
      KM_CHAT_APPROVAL_LIVE_MENTION_USER_ID: '',
      KM_CHAT_APPROVAL_SITE_URL: 'https://kitchen-mama.github.io/KM-Operation-System/'
    };
    var keys = Object.keys(defaults), added = {};
    keys.forEach(function (key) { if (store.getProperty(key) === null) added[key] = defaults[key]; });
    var created = Object.keys(added);
    try {
      if (created.length) store.setProperties(added, false);
      if (created.some(function (key) { return store.getProperty(key) !== added[key]; })) throw new Error('PREPARE_READBACK_FAILED');
    } catch (e) {
      created.forEach(function (key) { if (store.getProperty(key) === added[key]) store.deleteProperty(key); });
      throw new Error('PREPARE_FAILED_RUN_READ_ONLY_CHECK');
    }
    var report = { prepared: true, created_count: created.length, already_present_count: keys.length - created.length,
      property_names: keys, total_properties: store.getKeys().length, notifications_enabled: false,
      existing_values_preserved: true, triggers_changed: false };
    console.log('CHAT_LIVE_SETTINGS_PREPARED ' + JSON.stringify(report));
    return report;
  } finally { lock.releaseLock(); }
}
