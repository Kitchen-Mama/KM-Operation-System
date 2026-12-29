/* C0-SKU-INTERACTIONS-1: the pages are now the C0 workspace (km-sku-workspace.js + km-sku-workspace-ui.js) with per-account prefs and
 *   Add drafts in this origin's localStorage (units / UI language / columns; never a token, never price). Writes exist only when the
 *   server answers viewer capabilities AND has writer routes (the real start has none: 405). Everything below is unchanged.
 * SKU-DEV-CONNECT-2 (from CONNECT-1) — isolated Dev boot, CANDIDATE. Never run against a real server in this pack (A6 not approved).
 * Config comes ONLY from window.KM_SKU_DEV_CONFIG. The Dev server (server/src/static.ts) serves /entry/dev-config.js built
 * from its own runtime config, so apiBaseUrl is the origin it actually bound — no hard-coded port, no scanning, no fallback.
 *   { apiBaseUrl: 'http://127.0.0.1:559xx', appPath: '/', callbackPath: '/auth/callback',
 *     redirectTo: '<apiBaseUrl>/auth/callback', supabase: { url: 'https://<ref>.supabase.co', publishableKey } | null }
 * Missing / invalid config -> both pages show CONFIG_MISSING and nothing is requested.
 *
 * Auth (UP1-01): Sign in = startSignIn() (URL only) + navigate. The callback page load (pathname === callbackPath) takes
 * code / error out of the URL, CLEANS the URL first (history.replaceState to appPath), then hands { code, error } to the
 * session, which asks the SDK to exchange the code. Only that completes a sign-in. Nothing here logs the URL or the code.
 * Without the approved SDK (window.supabase, pending SDK-1) Sign in shows "not available"; nothing falls back to the
 * legacy GS reads, a demo source or the shared password.
 * C1-01: the sign-out marker + generation live in localStorage (shared by tabs); this tab's sign-in intent lives in
 * sessionStorage (tab-scoped, survives the provider redirect in the same tab). A change of the generation key in another
 * tab (storage event) clears this tab at once; a missed event is caught by the session's own generation checks.
 * Test stand-ins (synthetic only): window.KM_DEV_AUTH_CLIENT (auth interface) and window.KM_DEV_NAVIGATE (navigation
 * recorder). KM_DEV_NAVIGATE is honoured ONLY together with the stand-in client, never with the real SDK.
 */
(function () {
  'use strict';
  var cfg = window.KM_SKU_DEV_CONFIG;
  var PATH_RE = /^\/[A-Za-z0-9._~%:\/-]*$/;   // a path only: no query, fragment, quote or space (":" allowed: file:///C:/ in offline checks)
  var ok = cfg && typeof cfg.apiBaseUrl === 'string' && /^http:\/\/127\.0\.0\.1:559(1[0-9])$/.test(cfg.apiBaseUrl) &&
    typeof cfg.appPath === 'string' && PATH_RE.test(cfg.appPath) && typeof cfg.callbackPath === 'string' && PATH_RE.test(cfg.callbackPath);
  if (!ok) {
    var d = document.getElementById('skuDetailsSection'), h = document.getElementById('skuh-content');
    if (d) d.innerHTML = window.KMSkuApiModeRender.renderConfigMissing('sku-details');
    if (h) h.innerHTML = window.KMSkuApiModeRender.renderConfigMissing('sku-handbook');
    return;
  }
  var CB = window.KMSkuAuthCallback;
  var callback = CB.readCallback(window.location, cfg);
  if (callback) callback.urlCleaned = CB.cleanUrl(window.location, window.history, cfg);   // clean BEFORE the exchange
  var marker = null, intents = null;
  try { marker = CB.createMarker(window.localStorage, CB.MARKER_KEY, CB.GEN_KEY); } catch (e) { marker = null; }
  try { intents = CB.createIntentStore(window.sessionStorage, CB.INTENT_KEY); } catch (e) { intents = null; }   // none -> callbacks refused

  var auth = null, navigate = null;
  if (window.KM_DEV_AUTH_CLIENT) {                                                          // test stand-in (synthetic)
    auth = window.KM_DEV_AUTH_CLIENT;
    navigate = typeof window.KM_DEV_NAVIGATE === 'function' ? window.KM_DEV_NAVIGATE : null;
  } else if (window.supabase && typeof window.supabase.createClient === 'function' && window.KMSupabaseAuth && cfg.supabase &&
      typeof cfg.supabase.url === 'string' && /^https:\/\/[a-z0-9]{8,40}\.supabase\.co$/.test(cfg.supabase.url) &&
      typeof cfg.supabase.publishableKey === 'string' && cfg.supabase.publishableKey !== '' &&
      cfg.redirectTo === cfg.apiBaseUrl + cfg.callbackPath) {                               // approved SDK (pending SDK-1, A1-A3)
    auth = window.KMSupabaseAuth.create(window.supabase.createClient(cfg.supabase.url, cfg.supabase.publishableKey, window.KMSupabaseAuth.CLIENT_OPTIONS),
      { redirectTo: cfg.redirectTo, supabaseUrl: cfg.supabase.url });
    navigate = function (url) { window.location.assign(url); };
  }
  // C3-01: browser locks give cleanup liveness (a closed tab releases its locks); without them a stale cleanup refuses sign-in
  var locks = null; try { locks = window.navigator && window.navigator.locks && typeof window.navigator.locks.request === 'function' ? window.navigator.locks : null; } catch (e) { locks = null; }
  var session = window.KMSkuSession.createSession({ auth: auth, navigate: navigate, callback: callback, marker: marker, intents: intents, locks: locks });
  window.addEventListener('pageshow', function (ev) { if (ev.persisted) session.abandonRedirect(); });
  window.addEventListener('storage', function (ev) {
    if ((ev.key === CB.MARKER_KEY && ev.newValue === '1') || (ev.key === CB.GEN_KEY && ev.newValue !== ev.oldValue) || ev.key === null) session.crossTabSignedOut();
    else if (ev.key === CB.EXCHANGE_KEY && typeof session.recheckRecord === 'function') session.recheckRecord();   // C3-01
  });
  var api = window.KMSkuApi.createSkuApi({ baseUrl: cfg.apiBaseUrl, fetch: function (u, i) { return window.fetch(u, i); }, getAccessToken: session.tokenProvider, timeoutMs: 8000 });
  var store = null; try { store = window.localStorage; } catch (e) { store = null; }                 // refusal -> memory prefs, no drafts
  var prefs = window.KMSkuUnits.createPrefs({ storage: store }), drafts = window.KMSkuForm.createDraftStore({ storage: store });
  var ws = window.KMSkuWorkspace.createWorkspace({ api: api, session: session, prefs: prefs, drafts: drafts, limit: 50 });
  var mode = window.KMSkuWorkspaceUI.install({ workspace: ws, session: session, units: window.KMSkuUnits, prefs: prefs, detailsRootId: 'skuDetailsSection', handbookRootId: 'skuh-content' }).mode;
  mode.details.mount();
  mode.handbook.mount();
})();
