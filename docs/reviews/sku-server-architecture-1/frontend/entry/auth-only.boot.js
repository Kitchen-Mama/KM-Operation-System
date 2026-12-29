/* SKU-DEV-AUTH-ONLY-1 — Auth-only first sign-in boot, CANDIDATE. Never run against a real server in this pack (A6 / A6-NET not approved).
 * Loaded by frontend/entry/auth-only.entry.html after dev-config.js, the vendored SDK UMD, km-sku-session.js,
 * auth/supabase-auth-adapter.js and auth/callback-url.js (all unchanged ASSEMBLY-1 bytes). It creates NO data client: no
 * KMSkuApi, no pages controller, no API-mode renderer, never calls session.tokenProvider and never calls fetch itself. The only
 * network traffic this page can cause is the SDK's own Auth traffic (authorize navigation, token exchange / refresh, user, logout).
 *
 * Target (SC1-01): FIXED here, not taken from configuration. window.KM_SKU_DEV_CONFIG must name exactly this origin, paths,
 * redirect and Dev project, and the page must actually be on that origin; anything else -> CONFIG_INVALID and no SDK client.
 * Order (SC1-02), each step fail closed:
 *   1. on the callback path, take code / error out of the URL and CLEAN the URL first (before any other check or exchange);
 *   2. callback helpers present, config exact, page origin exact          -> else BOOT_UNAVAILABLE / CONFIG_INVALID
 *   3. SDK (window.supabase.createClient), the adapter and the session present -> else SDK_UNAVAILABLE
 *   4. sign-out marker + generation (localStorage) and the tab intent store (sessionStorage) usable -> else STORAGE_UNAVAILABLE
 *   5. SDK client created with the adapter's CLIENT_OPTIONS (PKCE, detectSessionInUrl false)  -> else CLIENT_UNAVAILABLE
 *   6. the session (km-sku-session.js) does every protocol / lifecycle decision: callback intent and generation, latch,
 *      exchange record, cross-tab sign-out, abandoned redirect. This file only wires events and paints its state.
 * SC1-05: a sign-out is reported in parts — this page's gate is closed first; the SDK's local removal and its logout call are known
 *   only through the SDK's one answer (ok / error / no answer in time), so an error or timeout says "unknown" for both; server-side
 *   revocation is NOT independently verified and the text says so. Nothing is retried and no coordination key is deleted by hand.
 * Nothing here shows the user id or e-mail (the screen is not an identity proof), logs the URL, the code or a token.
 */
(function (root) {
  'use strict';
  var ORIGIN = 'http://127.0.0.1:55910', APP_PATH = '/', CALLBACK_PATH = '/auth/callback';
  var SUPABASE_URL = 'https://reviewonlyprojectabc.supabase.co', REDIRECT_TO = ORIGIN + CALLBACK_PATH;
  var ROOT_ID = 'km-auth-only-status';
  var FIXED = Object.freeze({ apiBaseUrl: ORIGIN, appPath: APP_PATH, callbackPath: CALLBACK_PATH });

  function esc(v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }

  var BOOT_TEXT = Object.freeze({
    BOOT_UNAVAILABLE: 'Sign-in is not available: a required page script is missing.',
    CONFIG_INVALID: 'Sign-in is not available: this page is not configured for the approved Dev project, address and callback.',
    SDK_UNAVAILABLE: 'Sign-in is not available: the approved sign-in library is not loaded.',
    STORAGE_UNAVAILABLE: 'Sign-in is not available: this browser does not allow the page storage that sign-in needs.',
    CLIENT_UNAVAILABLE: 'Sign-in is not available: the sign-in library could not be started.',
  });
  var STATUS_TEXT = Object.freeze({
    INITIALIZING: 'Checking sign-in\u2026', SIGNED_OUT: 'Not signed in.', REDIRECTING: 'Opening Google sign-in\u2026',
    COMPLETING_SIGNIN: 'Finishing sign-in\u2026', ACTIVE: 'Signed in.',
  });
  var SIGNOUT_TEXT = Object.freeze({
    // SC1-05: four separate facts. (1) page gate: closed before the library is asked. (2) local cleanup and (3) the Auth logout call
    // are known only through the library's single answer. (4) server-side revocation is never verified by this page.
    SIGNING_OUT: 'Signing out\u2026 This page is already closed. Waiting for the sign-in library.',
    SIGNED_OUT: 'This page is closed. The sign-in library reported a local sign-out without error (it removes this browser\u2019s stored session; a logout answer of 401/403/404 also counts as no error there). Server-side revocation is not independently verified.',
    SIGNOUT_PROVIDER_FAILED: 'This page is closed. The sign-in library reported an error, so this page does not know whether this browser\u2019s stored session was removed or whether the logout call was answered. The server-side session may still exist. Not retried.',
    SIGNOUT_PROVIDER_TIMEOUT: 'This page is closed. The sign-in library did not answer in time; local removal and the logout call are unknown. The server-side session may still exist. Not retried.',
    SIGNOUT_PROVIDER_UNAVAILABLE: 'This page is closed. No library sign-out was available: nothing was removed from this browser\u2019s stored session and no logout call was sent.',
  });

  /** pure: the screen for a boot failure or a session view. Never shows a user id / e-mail. */
  function render(bootState, view, lastAction) {
    if (bootState) return '<div class="km-sku-api-state" data-km-state="' + esc(bootState) + '"><p>' + esc(BOOT_TEXT[bootState] || bootState) + '</p></div>';
    var st = view && STATUS_TEXT[view.status] ? view.status : 'UNKNOWN';
    var notice = view && typeof view.notice === 'string' ? view.notice : null;
    var lines = ['<p>' + esc(STATUS_TEXT[st] || 'Sign-in state is unknown.') + '</p>'];
    if (notice && lastAction === 'signout' && SIGNOUT_TEXT[notice]) lines.push('<p data-km-notice="' + esc(notice) + '">' + esc(SIGNOUT_TEXT[notice]) + '</p>');
    else if (notice) lines.push('<p data-km-notice="' + esc(notice) + '">Status code: ' + esc(notice) + '</p>');
    if (st === 'SIGNED_OUT') lines.push('<button type="button" class="km-sku-api-btn" data-km-act="signin">Sign in with Google</button>');
    if (st === 'ACTIVE') lines.push('<button type="button" class="km-sku-api-btn" data-km-act="signout">Sign out (this browser)</button>');
    return '<div class="km-sku-api-state" data-km-state="' + esc(st) + '">' + lines.join('') + '</div>';
  }

  function configExact(cfg, loc) {
    return !!cfg && cfg.apiBaseUrl === ORIGIN && cfg.appPath === APP_PATH && cfg.callbackPath === CALLBACK_PATH && cfg.redirectTo === REDIRECT_TO &&
      !!cfg.supabase && cfg.supabase.url === SUPABASE_URL && typeof cfg.supabase.publishableKey === 'string' && cfg.supabase.publishableKey !== '' &&
      !/^sb_secret_/.test(cfg.supabase.publishableKey) && !/service_role/.test(cfg.supabase.publishableKey) &&
      !!loc && loc.origin === ORIGIN;
  }

  function boot(w) {
    var doc = w.document, el = doc && typeof doc.getElementById === 'function' ? doc.getElementById(ROOT_ID) : null;
    function paintBoot(s) { if (el) el.innerHTML = render(s, null, null); return { bootState: s }; }
    var CB = w.KMSkuAuthCallback;
    if (!CB || typeof CB.readCallback !== 'function' || typeof CB.cleanUrl !== 'function') return paintBoot('BOOT_UNAVAILABLE');
    // 1. clean the callback URL FIRST (fixed paths), whatever happens next: the code never stays in the address bar
    var callback = null;
    try { callback = CB.readCallback(w.location, FIXED); } catch (e) { callback = null; }
    if (callback) { try { callback.urlCleaned = CB.cleanUrl(w.location, w.history, FIXED); } catch (e) { callback.urlCleaned = false; } }
    // 2. exact target
    if (!configExact(w.KM_SKU_DEV_CONFIG, w.location)) return paintBoot('CONFIG_INVALID');
    // 3. SDK + adapter + session
    if (!w.supabase || typeof w.supabase.createClient !== 'function' || !w.KMSupabaseAuth || typeof w.KMSupabaseAuth.create !== 'function' ||
        !w.KMSkuSession || typeof w.KMSkuSession.createSession !== 'function') return paintBoot('SDK_UNAVAILABLE');
    // 4. storage (marker + generation shared by tabs, intent per tab)
    // the helpers touch storage only later, so probe it now with READS only (a blocked store throws on access or on getItem)
    var marker = null, intents = null;
    try { var ls = w.localStorage; ls.getItem(CB.MARKER_KEY); ls.getItem(CB.GEN_KEY); marker = CB.createMarker(ls, CB.MARKER_KEY, CB.GEN_KEY); } catch (e) { marker = null; }
    try { var ts = w.sessionStorage; ts.getItem(CB.INTENT_KEY); intents = CB.createIntentStore(ts, CB.INTENT_KEY); } catch (e) { intents = null; }
    if (!marker || !intents) return paintBoot('STORAGE_UNAVAILABLE');
    // 5. the SDK client, fixed project + fixed redirect
    var auth = null;
    try {
      auth = w.KMSupabaseAuth.create(w.supabase.createClient(SUPABASE_URL, w.KM_SKU_DEV_CONFIG.supabase.publishableKey, w.KMSupabaseAuth.CLIENT_OPTIONS),
        { redirectTo: REDIRECT_TO, supabaseUrl: SUPABASE_URL });
    } catch (e) { auth = null; }
    if (!auth) return paintBoot('CLIENT_UNAVAILABLE');
    var locks = null; try { locks = w.navigator && w.navigator.locks && typeof w.navigator.locks.request === 'function' ? w.navigator.locks : null; } catch (e) { locks = null; }
    // 6. the session decides; this file wires and paints
    var session = w.KMSkuSession.createSession({ auth: auth, navigate: function (url) { w.location.assign(url); }, callback: callback, marker: marker, intents: intents, locks: locks });
    var lastAction = null, busy = false;
    function paint() { if (el) el.innerHTML = render(null, session.view(), lastAction); }
    session.subscribe(paint);
    w.addEventListener('pageshow', function (ev) { if (ev && ev.persisted) session.abandonRedirect(); });
    w.addEventListener('storage', function (ev) {
      if ((ev.key === CB.MARKER_KEY && ev.newValue === '1') || (ev.key === CB.GEN_KEY && ev.newValue !== ev.oldValue) || ev.key === null) session.crossTabSignedOut();
      else if (ev.key === CB.EXCHANGE_KEY && typeof session.recheckRecord === 'function') session.recheckRecord();
    });
    function act(name, fn) {
      if (busy) return null;                  // a second click while one action is pending does nothing
      busy = true; lastAction = name;
      var p; try { p = Promise.resolve(fn()); } catch (e) { p = Promise.resolve(null); }
      return p.then(function () { busy = false; paint(); }, function () { busy = false; paint(); });
    }
    if (el) el.addEventListener('click', function (ev) {
      var t = ev && ev.target && typeof ev.target.closest === 'function' ? ev.target.closest('[data-km-act]') : null;
      var a = t ? t.getAttribute('data-km-act') : null;
      if (a === 'signin') act('signin', function () { return session.signIn(); });
      else if (a === 'signout') act('signout', function () { return session.signOut(); });
    });
    paint();
    return { bootState: null, session: session };
  }

  var exp = { render: render, boot: boot, ORIGIN: ORIGIN, SUPABASE_URL: SUPABASE_URL, CALLBACK_PATH: CALLBACK_PATH, REDIRECT_TO: REDIRECT_TO };
  if (typeof module === 'object' && module.exports) module.exports = exp;
  else { root.KMAuthOnly = Object.freeze(exp); root.KMAuthOnlyBoot = boot(root); }
})(typeof window !== 'undefined' ? window : this);
