/* Editor-only private input. No onOpen, router, trigger, message or property write on load. */
function kmChatLiveSetupUser_() {
  kmChatLiveScheduleGuard_();
  var active = String(Session.getActiveUser().getEmail() || '').toLowerCase();
  var effective = String(Session.getEffectiveUser().getEmail() || '').toLowerCase();
  if (!active || active !== effective) throw new Error('SIGNED_IN_EDITOR_REQUIRED');
  return active;
}

function kmChatLiveOpenPrivateSetup() {
  var user = kmChatLiveSetupUser_(), store = PropertiesService.getScriptProperties();
  if (store.getProperty('KM_CHAT_APPROVAL_ENABLED') === 'ENABLED') throw new Error('DISABLE_NOTIFICATIONS_BEFORE_SETUP');
  var token = Utilities.getUuid().replace(/-/g, '').toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(token)) throw new Error('SETUP_UNAVAILABLE');
  CacheService.getUserCache().put('CHAT_LIVE_SETUP_' + token, JSON.stringify({ user: user, expires: Date.now() + 600000 }), 600);
  var html = [
    '<!doctype html><html><head><base target="_top"><meta name="viewport" content="width=device-width,initial-scale=1">',
    '<style>body{font:14px Arial,sans-serif;color:#18212b;margin:0;padding:20px;letter-spacing:0}form{display:grid;gap:16px}label{display:grid;gap:7px;font-weight:600}input{box-sizing:border-box;width:100%;min-width:0;height:38px;border:1px solid #aab5bf;border-radius:4px;padding:8px;font:14px Arial,sans-serif}footer{display:flex;justify-content:flex-end;gap:10px}button{min-height:36px;padding:8px 14px;border:1px solid #8b969f;border-radius:4px;background:#fff;color:#18212b;cursor:pointer}button[type=submit]{background:#17684c;color:white;border-color:#17684c}button:disabled{opacity:.55;cursor:default}#status{min-height:20px;margin:0;color:#9b2727}</style></head><body>',
    '<form id="setup" autocomplete="off"><label>Live Chat Webhook URL<input id="hook" name="hook" type="password" autocomplete="off" spellcheck="false" required></label>',
    '<label>Iris User ID<input id="mention" name="mention" type="text" inputmode="numeric" pattern="[0-9]{5,30}" autocomplete="off" required></label>',
    '<label>Live Site URL<input id="site" name="site" type="url" value="https://kitchen-mama.github.io/KM-Operation-System/" required></label>',
    '<p id="status" role="status" aria-live="polite"></p><footer><button type="button" id="cancel">Cancel</button><button type="submit" id="save">Save configuration</button></footer></form>',
    '<script>var token="__TOKEN__";var form=document.getElementById("setup"),save=document.getElementById("save"),statusNode=document.getElementById("status");document.getElementById("cancel").onclick=function(){google.script.host.close();};form.onsubmit=function(e){e.preventDefault();save.disabled=true;statusNode.textContent="Saving...";var data={webhook:document.getElementById("hook").value,mention:document.getElementById("mention").value,siteUrl:document.getElementById("site").value};google.script.run.withSuccessHandler(function(r){document.getElementById("hook").value="";if(r&&r.saved){form.reset();statusNode.style.color="#17684c";statusNode.textContent="Configuration saved. Notifications remain disabled.";}else{statusNode.textContent="Not saved. Reopen setup and check the three values.";}token="";}).withFailureHandler(function(){document.getElementById("hook").value="";statusNode.textContent="Not saved. Reopen setup to try again.";token="";}).kmChatLiveSavePrivateSetup(token,data);data=null;};</script></body></html>'
  ].join('').replace('__TOKEN__', token);
  SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutput(html).setWidth(520).setHeight(390), 'Live Chat Configuration');
}

function kmChatLiveSavePrivateSetup(token, input) {
  var user = kmChatLiveSetupUser_();
  if (typeof token !== 'string' || !/^[0-9a-f]{32}$/.test(token)) return { saved: false };
  var cache = CacheService.getUserCache(), cacheKey = 'CHAT_LIVE_SETUP_' + token;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return { saved: false };
  try {
    var ticket;
    try { ticket = JSON.parse(cache.get(cacheKey) || 'null'); } catch (eTicket) { return { saved: false }; }
    if (!ticket || ticket.user !== user || typeof ticket.expires !== 'number' || ticket.expires <= Date.now()) return { saved: false };
    cache.remove(cacheKey);
    var store = PropertiesService.getScriptProperties();
    if (store.getProperty('KM_CHAT_APPROVAL_ENABLED') === 'ENABLED') return { saved: false };
    if (!input || typeof input.webhook !== 'string' || typeof input.mention !== 'string' || typeof input.siteUrl !== 'string') return { saved: false };
    var proposed = {
      KM_CHAT_APPROVAL_LIVE_WEBHOOK_URL: input.webhook.trim(),
      KM_CHAT_APPROVAL_LIVE_MENTION_USER_ID: input.mention.trim(),
      KM_CHAT_APPROVAL_SITE_URL: input.siteUrl.trim()
    };
    var keys = Object.keys(proposed), before = {};
    try {
      kmChatLiveScheduleConfig_({ getProperty: function (key) {
        return Object.prototype.hasOwnProperty.call(proposed, key) ? proposed[key] : store.getProperty(key);
      } });
    } catch (eConfig) { return { saved: false }; }
    keys.forEach(function (key) { before[key] = store.getProperty(key); });
    try {
      store.setProperties(proposed, false);
      if (keys.some(function (key) { return store.getProperty(key) !== proposed[key]; })) throw new Error('READBACK_FAILED');
    } catch (eWrite) {
      try { keys.forEach(function (key) { if (before[key] === null) store.deleteProperty(key); else store.setProperty(key, before[key]); }); }
      catch (eRollback) { return { saved: false, needs_read_only_check: true }; }
      return { saved: false };
    }
    return { saved: true, keys_saved: 3, notifications_enabled: false };
  } finally { lock.releaseLock(); }
}
