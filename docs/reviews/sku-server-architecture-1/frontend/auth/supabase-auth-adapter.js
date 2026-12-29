/* SKU-DEV-CONNECT-5 (from CONNECT-1) — wraps an approved @supabase/supabase-js client into the KMSkuSession auth interface. CANDIDATE.
 * C4-02 (Codex, CONNECT-4 review): the token and the account it belongs to must come from ONE getSession() answer.
 *   CONNECT-4 returned the token from one answer and let the session read the account later from a shared cache that any
 *   other concurrent read / event could overwrite (two reads answering A then B: the A token was checked against B).
 *   currentSession() now returns { userId, accessToken } from the SAME answer, as an immutable pair; currentAccessToken()
 *   no longer writes the cache. Only documented session fields are read (session.user.id, session.access_token): no JWT is
 *   decoded or verified here. currentUserId() remains a best-effort cache for display / legacy callers only and must NOT be
 *   used to authorize a token.
 * The SDK is NOT installed in this pack (pinned @supabase/review-person-1@example.invalid, pending SDK-1). This file only calls
 * documented public client methods; it never implements OAuth / PKCE / JWT itself. The PKCE verifier is created, stored and
 * consumed by the SDK. Tests drive it with a stand-in client that returns the URL FIRST and only changes the session when
 * the callback leg runs — which proves the wiring only, not the real SDK, Google or a real session.
 *
 * KMSupabaseAuth.create(client, { redirectTo, supabaseUrl })
 *   -> { currentSession, currentAccessToken, currentUserId, initialUser, startSignIn, completeSignIn, signOut, onChange }
 *  - startSignIn(): signInWithOAuth({ provider:'google', options:{ redirectTo, skipBrowserRedirect:true } }) and returns
 *    { url } ONLY. UP1-01: it never reads getSession(); returning a URL is not a login. The URL must be the configured
 *    project's /auth/v1/authorize endpoint.
 *  - completeSignIn({ code }): exchangeCodeForSession(code) on the callback page; the user id comes from the exchange
 *    result, never from an older session.
 *  - signOut always passes { scope: 'local' }: only this device's session; never all devices.
 *  - errors are surfaced as a rejection carrying a CODE only. The code, tokens and the callback URL are never logged,
 *    stored or put in a URL by this file.
 */
(function (root) {
  'use strict';
  function err(code) { var e = new Error(code); e.code = code; return e; }
  function create(client, opts) {
    if (!client || !client.auth) throw new Error('SUPABASE_CLIENT_REQUIRED');
    var redirectTo = opts && typeof opts.redirectTo === 'string' ? opts.redirectTo : null;
    var base = opts && typeof opts.supabaseUrl === 'string' ? opts.supabaseUrl.replace(/\/+$/, '') : null;
    var authorizePrefix = base ? base + '/auth/v1/authorize?' : null;
    var userId = null;
    function uidOf(session) { return session && session.user && typeof session.user.id === 'string' ? session.user.id : null; }
    return {
      /** C4-02: one getSession() answer -> one frozen { userId, accessToken } pair (either may be null); no shared state */
      currentSession: function () {
        return client.auth.getSession().then(function (r) {
          var s = r && r.data ? r.data.session : null;
          return Object.freeze({ userId: uidOf(s), accessToken: s && typeof s.access_token === 'string' ? s.access_token : null });
        });
      },
      currentAccessToken: function () {                     // legacy: token only, and it no longer touches the cache (C4-02)
        return client.auth.getSession().then(function (r) {
          var s = r && r.data ? r.data.session : null;
          return s && typeof s.access_token === 'string' ? s.access_token : null;
        });
      },
      currentUserId: function () { return userId; },
      initialUser: function () {
        return client.auth.getSession().then(function (r) { userId = uidOf(r && r.data ? r.data.session : null); return userId; });
      },
      startSignIn: function () {
        if (!redirectTo || !authorizePrefix) return Promise.reject(err('SIGNIN_NOT_CONFIGURED'));
        return client.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: redirectTo, skipBrowserRedirect: true } }).then(function (r) {
          if (r && r.error) throw err('SIGNIN_PROVIDER_ERROR');
          var url = r && r.data && typeof r.data.url === 'string' ? r.data.url : null;
          if (!url || url.indexOf(authorizePrefix) !== 0) throw err('SIGNIN_BAD_AUTHORIZE_URL');
          return { url: url };                       // initiation only: no session read, no user id
        });
      },
      completeSignIn: function (p) {
        var code = p && typeof p.code === 'string' ? p.code : '';
        if (code === '' || code.length > 2048) return Promise.reject(err('CALLBACK_MISSING_CODE'));
        return client.auth.exchangeCodeForSession(code).then(function (r) {
          if (!r || r.error) throw err('SIGNIN_EXCHANGE_FAILED');
          var d = r.data || {};
          var uid = uidOf(d.session) || (d.user && typeof d.user.id === 'string' ? d.user.id : null);
          if (!uid || !d.session || typeof d.session.access_token !== 'string') throw err('SIGNIN_EXCHANGE_FAILED');
          userId = uid; return uid;
        });
      },
      signOut: function () {
        return client.auth.signOut({ scope: 'local' }).then(function (r) {
          if (r && r.error) throw err('SIGNOUT_PROVIDER_ERROR');
          userId = null; return true;
        });
      },
      onChange: function (cb) {
        var sub = client.auth.onAuthStateChange(function (event, session) { userId = uidOf(session); cb(userId, event); });
        return function () { try { sub.data.subscription.unsubscribe(); } catch (e) { /* ignore */ } };
      },
    };
  }
  /** createClient options for the approved SDK: PKCE, and the callback is handled explicitly (not auto-detected). */
  var CLIENT_OPTIONS = Object.freeze({ auth: Object.freeze({ flowType: 'pkce', detectSessionInUrl: false, persistSession: true, autoRefreshToken: true }) });
  var exp = { create: create, CLIENT_OPTIONS: CLIENT_OPTIONS };
  if (typeof module === 'object' && module.exports) module.exports = exp; else root.KMSupabaseAuth = exp;
})(typeof window !== 'undefined' ? window : this);
