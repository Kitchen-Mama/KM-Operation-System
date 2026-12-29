/* SKU-DEV-CONNECT-2 (from CONNECT-1, UAT-PREP-1) — API-mode renderer + mount for SKU Details and SKU Handbook, CANDIDATE.
 * Renders the KMSkuPages controller views into the published page containers (#skuDetailsSection inside #sku-section,
 * #skuh-content inside #sku-handbook-section) using the published page classes plus sku-api-mode.css.
 *
 * API mode is entered ONLY by the isolated entry calling KMSkuApiModeInstall({ api, session, pages, ... }) once. Nothing
 * reads the query string, storage or cookies. window.KMSkuApiMode is then frozen; the patched published pages test
 * `window.KMSkuApiMode.active === true` and route mount / retry here, never to the legacy reads.
 *
 * PACK-2: one session for both pages (Sign out on either page clears both and asks the provider, scope 'local');
 *   Retry buttons name the failed resource (list / more / detail / open / languages / feature); every handler chain ends
 *   in a settled paint (a controller fault paints BAD_STATE, never an unhandled rejection or a stuck LOADING).
 * Every value is HTML-escaped. No price column. Each state has its own text.
 */
(function (root) {
  'use strict';
  function esc(v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function dash(v) { return v == null || String(v).trim() === '' ? '--' : esc(v); }

  var STATE_TEXT = Object.freeze({
    LOADING: 'Loading\u2026', EMPTY: 'No SKU matches these conditions.', IDLE: 'Press Reload to read SKU data.', SIGNED_OUT: 'Please sign in to view SKU data.',
    INITIALIZING: 'Checking sign-in\u2026', SIGNING_IN: 'Signing in\u2026', REDIRECTING: 'Opening Google sign-in\u2026', COMPLETING_SIGNIN: 'Finishing sign-in\u2026',
    NOT_PROVISIONED: 'Your account is not set up yet. If you were invited, accept the invitation; otherwise ask an administrator.', FORBIDDEN: 'Your role does not include SKU data.',
    ACCESS_CHANGED: 'Your access changed. Please sign in again.', NOT_FOUND: 'This SKU was not found.',
    QUARANTINED: 'This SKU has a data problem and is held for review.', AMBIGUOUS: 'More than one Handbook text exists for this language; held for review.',
    NOT_SET: 'No Handbook text in this language.', SERIES_NOT_ASSIGNED: 'This SKU has no series, so it has no Handbook text.',
    CHANGING: 'SKU data is being updated right now. Try again in a moment.', SOURCE_FAILURE: 'The SKU data source is unavailable. Retry.',
    AUTH_SERVICE_DOWN: 'The sign-in service is unavailable. Retry.', AUTH_CLIENT_ERROR: 'The sign-in client did not answer. Retry or sign in again.',
    BAD_REQUEST: 'The request was not accepted.', NETWORK: 'Network problem. Retry.', BAD_RESPONSE: 'Unexpected answer from the server; nothing is shown.',
    CHOOSE_LANGUAGE: 'Choose a language to read the Handbook text.', NO_LANGUAGE: 'This series has no Handbook text yet.',
    STALE: 'The list changed and was reloaded from the first page.', BAD_STATE: 'This view could not be updated. Reload the page.',
    CONFIG_MISSING: 'Dev configuration is missing or invalid; nothing is requested.',
  });
  var NOTICE_TEXT = Object.freeze({
    SIGNING_OUT: 'Signing out\u2026', SIGNED_OUT: 'Signed out.',
    SIGNOUT_PROVIDER_FAILED: 'Signed out on this page. The sign-in service did not confirm, so the session on the server may stay valid until it expires.',
    SIGNOUT_PROVIDER_TIMEOUT: 'Signed out on this page. The sign-in service did not answer in time, so the session on the server may stay valid until it expires.',
    SIGNOUT_PROVIDER_UNAVAILABLE: 'Signed out on this page only: no sign-in service is connected in this build.',
    SIGNIN_UNAVAILABLE: 'Sign-in is not available in this build (sign-in SDK pending approval).', SIGNIN_FAILED: 'Sign-in did not complete.',
    SIGNIN_TIMEOUT: 'Sign-in did not complete in time.', SIGNIN_CANCELLED: 'Sign-in was cancelled. Nothing is shown until you sign in.',
    SIGNIN_START_FAILED: 'Sign-in could not be started.', SIGNIN_START_TIMEOUT: 'Starting sign-in took too long.', SIGNIN_REDIRECT_TIMEOUT: 'The sign-in page did not open in time.',
    SIGNIN_EXCHANGE_FAILED: 'Sign-in could not be completed. Please sign in again.', SIGNIN_EXCHANGE_TIMEOUT: 'Completing sign-in took too long. Please sign in again.',
    CALLBACK_MISSING_CODE: 'The sign-in return had no result. Please sign in again.', CALLBACK_INVALID: 'The sign-in return was not valid. Please sign in again.',
    CALLBACK_NO_INTENT: 'This sign-in return was not started from this tab, so it was not used. Please sign in again.',
    CALLBACK_STALE_INTENT: 'You signed out after this sign-in was started, so it was not used. Please sign in again.',
    CALLBACK_INTENT_EXPIRED: 'This sign-in return is too old and was not used. Please sign in again.',
    CALLBACK_INTENT_UNAVAILABLE: 'The sign-in state on this device could not be read, so the return was not used. Please sign in again.',
    SIGNIN_SUPERSEDED_BY_SIGNOUT: 'You signed out while sign-in was finishing; nothing was kept. Please sign in again.',
    SESSION_CONFLICT: 'A different account appeared in this browser\'s sign-in storage, so nothing is used and all SKU data was cleared. Please sign in again.',
    SESSION_CONFLICT_KEPT: 'A sign-in conflict was found in this browser; nothing is used until you sign in again.',
    SIGNIN_RECORD_CHANGED: 'A sign-in finished in another tab. Reload or sign in again to continue here.',
    SIGNIN_PRIOR_CLEANUP_PENDING: 'An earlier sign-in in this browser is still being cleaned up, so this one was not used. Close other KM tabs and sign in again.',
    SIGNIN_INTENT_UNAVAILABLE: 'Sign-in could not be started because this browser does not keep the sign-in state. Check that site storage is allowed.',
    SIGNED_OUT_KEPT: 'You signed out on this device. Sign in to continue.', SIGNED_OUT_OTHER_TAB: 'You signed out in another tab; SKU data was cleared here too.',
    SIGNIN_CHECK_FAILED: 'Could not check whether you are signed in. Please sign in.', SIGNIN_CHECK_TIMEOUT: 'Checking sign-in took too long. Please sign in.', ACCOUNT_CHANGED: 'The signed-in account changed; all SKU data was cleared.',
    REDEEMED: 'Invitation accepted. An administrator still has to give you a role before SKU data is shown.',
    REDEEM_NOT_INVITED: 'No open invitation was found for this Google account.', REDEEM_INVITATION_EXPIRED: 'The invitation has expired. Ask an administrator for a new one.',
    REDEEM_INVITATION_REVOKED: 'The invitation was withdrawn.', REDEEM_INVITATION_ALREADY_CLAIMED: 'This invitation was already used.',
    REDEEM_EMAIL_NOT_VERIFIED: 'The Google account email is not verified.', REDEEM_ALREADY_PROVISIONED: 'This account is already set up.', REDEEM_FAILED: 'The invitation could not be accepted right now. Retry.',
    SELECTION_GONE: 'The selected SKU is no longer available in the current data.', LIST_CHANGED: 'The list changed and was reloaded from the first page.',
  });
  var NO_DATA_PHASES = { SIGNED_OUT: 1, INITIALIZING: 1, SIGNING_IN: 1, REDIRECTING: 1, COMPLETING_SIGNIN: 1 };   // UP1-01: no data until a completed callback   // IP2-02: no rows, a state line, Sign in only when signed out
  var RETRYABLE = { SOURCE_FAILURE: 1, AUTH_SERVICE_DOWN: 1, AUTH_CLIENT_ERROR: 1, NETWORK: 1, CHANGING: 1, BAD_RESPONSE: 1 };
  function stateLine(st, code, retryKind) {
    return '<div class="km-sku-api-state" role="status" data-km-state="' + esc(st) + '">' + esc(STATE_TEXT[st] || st) +
      (code ? ' <span class="km-sku-api-code">(' + esc(code) + ')</span>' : '') +
      (RETRYABLE[st] && retryKind ? ' <button type="button" class="km-sku-api-btn" data-km-act="retry" data-km-retry="' + esc(retryKind) + '">Retry</button>' : '') +
      (st === 'SIGNED_OUT' || st === 'ACCESS_CHANGED' ? ' <button type="button" class="km-sku-api-btn" data-km-act="signin">Sign in</button>' : '') +
      (st === 'NOT_PROVISIONED' ? ' <button type="button" class="km-sku-api-btn" data-km-act="redeem">Accept invitation</button>' : '') + '</div>';
  }
  function noticeLine(n) { return n && NOTICE_TEXT[n] ? '<div class="km-sku-api-notice" role="status" data-km-notice="' + esc(n) + '">' + esc(NOTICE_TEXT[n]) + '</div>' : ''; }
  /** CONNECT-2 C1-04: lifecycle / category selects. Choices = v.filterOptions (whole authorised index, same revision as the list);
   *  value sent = the recorded value (never a display label); a chosen value that newer choices no longer carry stays chosen and
   *  is marked "(not in current data)"; unusable values are listed but disabled. While choices load / failed, the select shows it. */
  function filterSelect(v, key, allLabel, aria) {
    var fo = v.filterOptions || { status: 'IDLE', category: [], lifecycle: [] }, cur = v.query[key], list = fo[key] || [];
    var seen = false, opts = list.map(function (o) {
      var sel = cur !== null && cur !== undefined && String(cur).toLowerCase() === o.value.toLowerCase();
      if (sel) seen = true;
      return '<option value="' + esc(o.value) + '"' + (sel ? ' selected' : '') + (o.usable ? '' : ' disabled') + '>' + esc(o.value) + ' (' + esc(o.count) + ')</option>';
    }).join('');
    if (cur !== null && cur !== undefined && !seen) opts = '<option value="' + esc(cur) + '" selected data-km-missing="1">' + esc(cur) + ' (not in current data)</option>' + opts;
    var head = fo.status === 'LOADING' || fo.status === 'PENDING_LIST' ? 'Loading ' + allLabel.toLowerCase() + '\u2026' : fo.status === 'ERROR' ? allLabel + ' (choices unavailable)'
      : fo.status === 'STALE' ? allLabel + ' (choices out of date)' : allLabel;   // C2-03: PENDING_LIST / STALE offer no choices
    return '<select class="km-sku-api-select" data-km-input="' + key + '" data-km-options="' + esc(fo.status) + '" aria-label="' + aria + '"' +
      (fo.status === 'READY' || (cur !== null && cur !== undefined) ? '' : ' disabled') + '><option value="">' + esc(head) + '</option>' + opts + '</select>';
  }
  function optionsLine(v) {
    var fo = v.filterOptions;
    return fo && (fo.status === 'ERROR' || fo.status === 'STALE') && fo.error ? '<div class="km-sku-api-state km-sku-api-state--inline" role="status" data-km-options-error="' + esc(fo.error.state) + '">' +
      (fo.status === 'STALE' ? 'Filter choices do not match the list shown (data changed); Retry, or Reload the list' : 'Filter choices could not be loaded') +
      (fo.error.code ? ' <span class="km-sku-api-code">(' + esc(fo.error.code) + ')</span>' : '') + ' <button type="button" class="km-sku-api-btn" data-km-act="retry" data-km-retry="options">Retry</button></div>' : '';
  }
  function toolbar(v) {
    var reason = esc(v.capabilities.reason);
    return '<div class="sku-toolbar km-sku-api-toolbar"><div class="sku-toolbar__filters">' +
      '<input type="search" class="sku-search" data-km-input="q" value="' + esc(v.query.q || '') + '" placeholder="Search SKU / name" aria-label="Search SKU or name">' +
      '<select class="km-sku-api-select" data-km-input="inventory_condition" aria-label="Condition"><option value="">All conditions</option>' +
      ['NEW', 'LIKE_NEW'].map(function (c) { return '<option value="' + c + '"' + (v.query.inventory_condition === c ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select>' +
      filterSelect(v, 'category', 'All categories', 'Category') + filterSelect(v, 'lifecycle', 'All lifecycles', 'Lifecycle') +
      '<select class="km-sku-api-select" data-km-input="sort" aria-label="Sort">' + [['sku', 'SKU'], ['product_name', 'Product name']].map(function (s) { return '<option value="' + s[0] + '"' + (v.query.sort === s[0] ? ' selected' : '') + '>' + s[1] + '</option>'; }).join('') + '</select>' +
      '<button type="button" class="km-sku-api-btn" data-km-act="clear"' + (v.query.q || v.query.category || v.query.lifecycle || v.query.inventory_condition ? '' : ' disabled') + '>Clear filters</button>' +
      '</div><div class="sku-toolbar__actions">' +
      '<button type="button" class="km-sku-api-btn" data-km-act="reload">Reload</button>' +
      ['Add SKU', 'Edit', 'Import', 'Export'].map(function (l) { return '<button type="button" class="btn-add-sku" disabled aria-disabled="true" title="' + reason + '">' + l + '</button>'; }).join('') +
      '<button type="button" class="km-sku-api-btn" data-km-act="signout">Sign out</button></div></div>';
  }
  function seriesCell(s) {
    if (!s || s.seriesId == null) return '--';
    return dash(s.name) + (s.mapping === 'CONFLICT' ? ' <span class="km-sku-api-conflict" data-km-flag="CONFLICT" title="The series name on this SKU differs from the series registry; shown as recorded on the SKU, not resolved.">CONFLICT</span>' : '');
  }
  function table(v, act) {
    if (!v.items.length) return '';
    return '<div class="km-sku-api-scroll" data-km-scroll="list"><table class="km-sku-api-table"><thead><tr><th>SKU</th><th>Product name</th><th>Category</th><th>Lifecycle</th><th>Condition</th><th>Series</th><th>PM</th><th></th></tr></thead><tbody>' +
      v.items.map(function (i) {
        return '<tr data-km-sku="' + esc(i.skuId) + '"' + (v.selected === i.skuId ? ' class="is-selected"' : '') + '><td>' + dash(i.sku) + '</td><td>' + dash(i.productName) + '</td><td>' + dash(i.category) +
          '</td><td>' + dash(i.lifecycle) + '</td><td>' + dash(i.inventoryCondition) + '</td><td>' + seriesCell(i.series) + '</td><td>' + dash(i.productManager) +
          '</td><td><button type="button" class="km-sku-api-btn" data-km-act="' + act + '" data-km-id="' + esc(i.skuId) + '">' + (act === 'open' ? 'Handbook' : 'View') + '</button></td></tr>';
      }).join('') + '</tbody></table></div>';
  }
  function listPart(v, act) {
    var h = toolbar(v) + optionsLine(v) + noticeLine(v.session && v.session.notice !== v.notice ? v.session.notice : null) + noticeLine(v.notice);
    if (v.phase === 'ERROR') h += stateLine(v.error.state, v.error.code, 'list');
    else if (v.phase !== 'READY') h += stateLine(v.phase);
    else if (v.error) h += stateLine(v.error.state, v.error.code, v.failed === 'more' ? 'more' : null);   // failed "load more": rows kept, failure visible
    h += table(v, act);
    var qn = Array.isArray(v.quarantined) ? v.quarantined.length : 0;
    if (qn) h += '<div class="km-sku-api-quarantine" data-km-quarantined="' + qn + '">' + qn + ' record(s) held for data review are not listed.</div>';
    if (v.hasMore) h += '<button type="button" class="km-sku-api-btn" data-km-act="more">Load more</button>';
    return h;
  }
  function dims(d) { return d && (d.length || d.width || d.height) ? dash(d.length) + ' \u00d7 ' + dash(d.width) + ' \u00d7 ' + dash(d.height) + ' ' + dash(d.unit) : '--'; }
  function detailPart(d) {
    if (!d) return '';
    if (d.state === 'LOADING') return '<div class="km-sku-api-detail-wrap" data-km-detail="LOADING">' + stateLine('LOADING') + '</div>';
    if (d.state !== 'READY') return '<div class="km-sku-api-detail-wrap" data-km-detail="' + esc(d.state) + '">' + stateLine(d.state, d.code, 'detail') +
      (d.reasons ? '<ul>' + d.reasons.map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('') + '</ul>' : '') + '</div>';
    var i = d.item;
    var rows = [['SKU', dash(i.sku)], ['Product name', dash(i.productName)], ['Chinese name', dash(i.productNameCn)], ['Category', dash(i.category)],
      ['Lifecycle', dash(i.lifecycle)], ['Condition', dash(i.inventoryCondition)], ['Series', seriesCell(i.series)], ['Product manager', dash(i.productManager)],
      ['Item size', dims(i.item)], ['Item size (2nd set)', dims(i.item2)], ['Item weight', i.itemWeight && i.itemWeight.value ? dash(i.itemWeight.value) + ' ' + dash(i.itemWeight.unit) : '--'],
      ['Units per carton', dash(i.unitsPerCarton)], ['Material', dash(i.material)], ['Battery', dash(i.batteryType)], ['Magnet', dash(i.magnetType)]];
    return '<div class="km-sku-api-detail-wrap" data-km-detail="READY"><dl class="km-sku-api-detail" data-km-revision="' + esc(d.revision) + '">' +
      rows.map(function (r) { return '<dt>' + r[0] + '</dt><dd>' + r[1] + '</dd>'; }).join('') + '</dl></div>';
  }
  function renderDetails(v) {
    return '<div class="km-sku-api" data-km-page="sku-details"><h2>SKU Details</h2>' +
      (NO_DATA_PHASES[v.phase] ? noticeLine(v.session && v.session.notice) + stateLine(v.phase) : listPart(v, 'select') + detailPart(v.detail)) + '</div>';
  }
  function handbookPart(hb) {
    if (!hb.sku) return '';
    var c = hb.content || { state: 'LOADING' };
    var h = '<div class="km-sku-api-handbook" data-km-hb-sku="' + esc(hb.sku) + '">';
    if (hb.languages && hb.languages.length) {
      h += '<div class="km-sku-api-langs" role="group" aria-label="Handbook language">' + hb.languages.map(function (l) {
        return '<button type="button" class="km-sku-api-btn" data-km-act="lang" data-km-lang="' + esc(l.language) + '" aria-pressed="' + (hb.language === l.language ? 'true' : 'false') + '"' +
          (l.status && l.status !== 'OK' && l.status !== 'AVAILABLE' ? ' data-km-lang-status="' + esc(l.status) + '"' : '') + '>' + esc(l.language) + '</button>';
      }).join('') + '</div>';
    }
    if (c.state !== 'READY') return h + stateLine(c.state, c.code, hb.failed) + '</div>';
    var f = c.item;
    h += (c.seriesConflict ? '<div class="km-sku-api-conflict km-sku-api-conflict--block" data-km-flag="CONFLICT">Series name CONFLICT: the SKU keeps its own recorded series name.</div>' : '') +
      '<article data-km-revision="' + esc(c.revision) + '" lang="' + esc(f.language) + '"><h3>' + dash(f.productTitle) + '</h3><p>' + dash(f.productDescription) + '</p>' +
      (f.bulletPoints.length ? '<ul>' + f.bulletPoints.map(function (b) { return '<li data-km-pos="' + esc(b.position) + '">' + esc(b.text) + '</li>'; }).join('') + '</ul>' : '') +
      '<p class="km-sku-api-kw">Keywords: ' + dash(f.genericKeyword) + '</p></article>';
    return h + '</div>';
  }
  function renderHandbook(v) {
    return '<div class="km-sku-api" data-km-page="sku-handbook">' +
      (NO_DATA_PHASES[v.phase] ? noticeLine(v.session && v.session.notice) + stateLine(v.phase) : listPart(v, 'open') + handbookPart(v.handbook)) + '</div>';
  }
  function renderConfigMissing(page) { return '<div class="km-sku-api" data-km-page="' + esc(page) + '">' + stateLine('CONFIG_MISSING') + '</div>'; }

  /** CONNECT-1: published outer frames that have no job in API mode. Pure selection (works on any DOM-like doc):
   *  - SKU Details: every element child of #sku-section that neither IS nor CONTAINS #skuDetailsSection (the published
   *    Closure block with its empty header row, toggleSection('closure')).
   *  - SKU Handbook: the legacy filter row .skuh-filters, the legacy UI-language toggle .skuh-lang-toggle (setSkuhLang would
   *    re-render the legacy list over the API view) and the empty legacy stats #skuh-stats.
   *  Kept: the Handbook title / subtitle / how-to card (static text) and the hidden legacy modal. Nothing is deleted. */
  function legacyChromeTargets(doc, detailsRootId) {
    var out = [];
    var sec = doc.getElementById('sku-section'), det = doc.getElementById(detailsRootId || 'skuDetailsSection');
    if (sec && det && sec !== det) Array.prototype.forEach.call(sec.children || [], function (c) { if (c !== det && !(c.contains && c.contains(det))) out.push({ el: c, why: 'details-outer' }); });
    var hb = doc.getElementById('sku-handbook-section');
    if (hb && typeof hb.querySelector === 'function') ['.skuh-filters', '.skuh-lang-toggle', '#skuh-stats'].forEach(function (q) { var e = hb.querySelector(q); if (e) out.push({ el: e, why: q === '.skuh-filters' ? 'handbook-filters' : q === '#skuh-stats' ? 'handbook-stats' : 'handbook-lang-toggle' }); });
    return out;
  }
  /** hidden + inert + data-km-legacy-hidden (CSS display:none, scoped to that attribute); inner controls disabled. */
  function hideLegacyChrome(doc, detailsRootId) {
    var t = legacyChromeTargets(doc, detailsRootId);
    t.forEach(function (x) {
      x.el.setAttribute('hidden', ''); x.el.setAttribute('inert', ''); x.el.setAttribute('aria-hidden', 'true'); x.el.setAttribute('data-km-legacy-hidden', x.why);
      if (x.el.querySelectorAll) Array.prototype.forEach.call(x.el.querySelectorAll('button, input, select, textarea, [onclick]'), function (c) { if ('disabled' in c) c.disabled = true; c.setAttribute('tabindex', '-1'); });
    });
    return t.map(function (x) { return x.why; });
  }

  /** Called ONCE by the isolated entry. opts: { api, session, pages, doc, detailsRootId, handbookRootId, limit } */
  function install(opts) {
    if (root.KMSkuApiMode) throw new Error('SKU_API_MODE_ALREADY_INSTALLED');
    if (!opts || !opts.api || !opts.pages || !opts.session) throw new Error('SKU_API_MODE_NEEDS_API_SESSION_AND_CONTROLLERS');
    var doc = opts.doc || root.document, sess = opts.session;
    if (typeof sess.attachApi === 'function') sess.attachApi(opts.api);
    var all = [], redeemNotice = null, redeeming = false;
    // CONNECT-1: invitation acceptance — the server's single named write. It activates the app user only; roles / sites stay an
    // administrator's job, so after REDEEMED both pages reload and (correctly) show FORBIDDEN until a role is granted.
    function redeem() {
      if (redeeming || !sess.canRequest() || typeof opts.api.redeem !== 'function') return Promise.resolve(null);
      redeeming = true;
      return opts.api.redeem().then(function (r) {
        redeeming = false;
        redeemNotice = r.state === 'REDEEMED' ? 'REDEEMED' : r.state === 'REDEEM_REFUSED' ? 'REDEEM_' + r.code : r.state === 'ALREADY_PROVISIONED' ? 'REDEEM_ALREADY_PROVISIONED' : r.state === 'CANCELLED' ? null : 'REDEEM_FAILED';
        if (r.state === 'SIGNED_OUT' || r.state === 'ACCESS_CHANGED') { sess.deny(r.state); return null; }
        if (r.state === 'REDEEMED' || r.state === 'ALREADY_PROVISIONED') return Promise.all(all.filter(function (p) { return p.isMounted(); }).map(function (p) { return p.load(); }));
        all.forEach(function (p) { p.paint(); }); return null;
      }, function () { redeeming = false; redeemNotice = 'REDEEM_FAILED'; all.forEach(function (p) { p.paint(); }); return null; });
    }
    var hiddenChrome = hideLegacyChrome(doc, opts.detailsRootId);
    function page(ctl, render, rootId) {
      var mounted = false;
      function el() { return doc.getElementById(rootId); }
      function paint() { var e = el(); if (e) e.innerHTML = render(ctl.view()) + noticeLine(redeemNotice); }
      function crash() { var e = el(); if (e) e.innerHTML = '<div class="km-sku-api">' + stateLine('BAD_STATE') + '</div>'; }
      function run(p) { paint(); return Promise.resolve(p).then(function () { paint(); }, function () { crash(); }); }
      function onClick(ev) {
        var t = ev.target && ev.target.closest ? ev.target.closest('[data-km-act]') : null; if (!t || t.disabled) return;
        var a = t.getAttribute('data-km-act'), id = t.getAttribute('data-km-id');
        if (a === 'signout') { run(sess.signOut()); return; }
        if (a === 'signin') { run(sess.signIn()); return; }   // pages load when the session BECOMES active (subscribe below)
        if (a === 'redeem') { run(redeem()); return; }
        var p = a === 'retry' ? ctl.retry(t.getAttribute('data-km-retry')) : a === 'reload' ? ctl.reload() : a === 'clear' ? ctl.clearFilters() : a === 'more' ? ctl.loadMore()
          : a === 'select' ? ctl.select(id) : a === 'open' ? ctl.openHandbook(id) : a === 'lang' ? ctl.chooseLanguage(t.getAttribute('data-km-lang')) : null;
        if (p) run(p);
      }
      function onChange(ev) {
        var k = ev.target && ev.target.getAttribute ? ev.target.getAttribute('data-km-input') : null; if (!k) return;
        var val = ev.target.value;
        run(k === 'q' ? ctl.setSearch(val) : k === 'sort' ? ctl.setSort(val) : ctl.setFilter(k, val));
      }
      var api = {
        mount: function () {
          var e = el(); if (!e) return Promise.resolve(null);
          if (!mounted) { mounted = true; e.addEventListener('click', onClick); e.addEventListener('change', onChange); }
          return run(sess.canRequest() ? ctl.load() : null);
        },
        load: function () { return run(ctl.load()); },
        retry: function (kind) { return run(ctl.retry(kind)); },
        paint: paint,
        isMounted: function () { return mounted; },
        view: function () { return ctl.view(); },
      };
      all.push(api);
      return api;
    }
    var dc = opts.pages.createDetailsController(opts.api, { limit: opts.limit, session: sess });
    var hc = opts.pages.createHandbookController(opts.api, { limit: opts.limit, session: sess });
    var d = page(dc, renderDetails, opts.detailsRootId || 'skuDetailsSection');
    var hb = page(hc, renderHandbook, opts.handbookRootId || 'skuh-content');
    // sign-out / denial repaints BOTH pages; becoming ACTIVE (first check, explicit sign-in) loads BOTH pages once
    var lastStatus = typeof sess.view === 'function' ? sess.view().status : null;
    if (typeof sess.subscribe === 'function') sess.subscribe(function (sv) {
      var became = sv.status === 'ACTIVE' && lastStatus !== 'ACTIVE'; lastStatus = sv.status;
      if (sv.status !== 'ACTIVE') redeemNotice = null;
      if (became) all.forEach(function (p) { if (p.isMounted()) p.load(); }); else all.forEach(function (p) { p.paint(); });
    });
    var frozen = function (p) { return Object.freeze({ mount: p.mount, retry: p.retry, view: p.view }); };
    var mode = Object.freeze({ active: true, details: frozen(d), handbook: frozen(hb), session: Object.freeze({ view: sess.view, signOut: sess.signOut }),
      refused: Object.freeze({ reason: 'NO_WRITE_API_IN_THIS_SLICE' }), hiddenLegacyChrome: Object.freeze(hiddenChrome.slice()) });
    Object.defineProperty(root, 'KMSkuApiMode', { value: mode, writable: false, configurable: false, enumerable: true });
    return mode;
  }

  var exp = { install: install, renderDetails: renderDetails, renderHandbook: renderHandbook, renderConfigMissing: renderConfigMissing, legacyChromeTargets: legacyChromeTargets, hideLegacyChrome: hideLegacyChrome, esc: esc, STATE_TEXT: STATE_TEXT, NOTICE_TEXT: NOTICE_TEXT };
  if (typeof module === 'object' && module.exports) module.exports = exp; else { root.KMSkuApiModeInstall = install; root.KMSkuApiModeRender = exp; }
})(typeof window !== 'undefined' ? window : this);
