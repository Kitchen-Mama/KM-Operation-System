/* Manual import only. Secrets remain in an owner-only Drive file and Script Properties. */
function kmChatLiveImportPrivateSettings() {
  kmChatLiveSetupUser_();
  var user = String(Session.getActiveUser().getEmail() || '').toLowerCase();
  var store = PropertiesService.getScriptProperties();
  if (store.getProperty('KM_CHAT_APPROVAL_ENABLED') === 'ENABLED') throw new Error('DISABLE_NOTIFICATIONS_BEFORE_IMPORT');
  var files = DriveApp.getFilesByName('KM_LIVE_CHAT_SETTINGS.private.json'), file = null;
  while (files.hasNext()) {
    var candidate = files.next();
    if (candidate.isTrashed()) continue;
    if (file) throw new Error('MULTIPLE_PRIVATE_SETTINGS_FILES');
    file = candidate;
  }
  if (!file) throw new Error('PRIVATE_SETTINGS_FILE_REQUIRED');
  if (!file.getOwner() || String(file.getOwner().getEmail() || '').toLowerCase() !== user)
    throw new Error('PRIVATE_FILE_OWNER_MISMATCH');
  if (file.getSize() <= 0 || file.getSize() > 8192) throw new Error('PRIVATE_SETTINGS_FILE_SIZE_INVALID');
  if (typeof Drive === 'undefined' || !Drive.Permissions || typeof Drive.Permissions.list !== 'function')
    throw new Error('PRIVATE_FILE_PERMISSIONS_UNVERIFIABLE');
  var acl = Drive.Permissions.list(file.getId(), { fields: 'permissions(type,role,emailAddress),nextPageToken', pageSize: 100 });
  if (!acl || acl.nextPageToken || !Array.isArray(acl.permissions) || acl.permissions.length !== 1 ||
      acl.permissions[0].type !== 'user' || acl.permissions[0].role !== 'owner' ||
      String(acl.permissions[0].emailAddress || '').toLowerCase() !== user) throw new Error('OWNER_ONLY_PRIVATE_FILE_REQUIRED');
  var input;
  try { input = JSON.parse(file.getBlob().getDataAsString('UTF-8')); }
  catch (eJson) { throw new Error('PRIVATE_SETTINGS_JSON_INVALID'); }
  var keys = ['KM_CHAT_APPROVAL_LIVE_WEBHOOK_URL', 'KM_CHAT_APPROVAL_LIVE_MENTION_USER_ID', 'KM_CHAT_APPROVAL_SITE_URL'];
  if (!input || Array.isArray(input) || Object.keys(input).sort().join('|') !== keys.slice().sort().join('|') ||
      keys.some(function (key) { return typeof input[key] !== 'string'; })) throw new Error('PRIVATE_SETTINGS_FIELDS_INVALID');
  var proposed = {}; keys.forEach(function (key) { proposed[key] = input[key].trim(); });
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('LOCK_BUSY');
  try {
    if (store.getProperty('KM_CHAT_APPROVAL_ENABLED') === 'ENABLED') throw new Error('DISABLE_NOTIFICATIONS_BEFORE_IMPORT');
    kmChatLiveScheduleConfig_({ getProperty: function (key) {
      return Object.prototype.hasOwnProperty.call(proposed, key) ? proposed[key] : store.getProperty(key);
    } });
    var before = {}; keys.forEach(function (key) { before[key] = store.getProperty(key); });
    try {
      store.setProperties(proposed, false);
      if (keys.some(function (key) { return store.getProperty(key) !== proposed[key]; })) throw new Error('IMPORT_READBACK_FAILED');
    } catch (eWrite) {
      try { keys.forEach(function (key) { if (before[key] === null) store.deleteProperty(key); else store.setProperty(key, before[key]); }); }
      catch (eRollback) { throw new Error('IMPORT_INDETERMINATE_RUN_READ_ONLY_CHECK'); }
      throw new Error('IMPORT_FAILED_RUN_READ_ONLY_CHECK');
    }
    var report = { saved: true, keys_updated: 3, notifications_enabled: false, input_file_changed: false, triggers_changed: false };
    console.log('CHAT_LIVE_PRIVATE_IMPORT ' + JSON.stringify(report)); return report;
  } finally { lock.releaseLock(); }
}
