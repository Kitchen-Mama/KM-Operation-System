/* SKU-DEV-CONNECT-6 (from CONNECT-5) — one identity boundary shared by SKU Details and SKU Handbook, CANDIDATE
 * (IP1-01, IP2-01, IP2-02, UP1-01, C1-01, C2-01, C3-01, C4-01, C4-02, C5-01; wording C5-02).
 *
 * C5-01 / C5-02 (Codex, CONNECT-5 review): an UNADOPTED asynchronous legacy token read (currentAccessToken() returning a
 *   promise / thenable, no paired account) is still refused, and its rejection is now consumed within that call (it was left
 *   unobserved and surfaced as an unhandled rejection). Admission vs token release are documented separately (C5-02):
 *   - initialization / an ordinary (non-latched) notification ADMITS the SDK account when the lifecycle holds and the record
 *     honours that account NOW — including a NEWER DONE operation for the SAME account (bound to that newer operation, N13);
 *     a record that moved to another account / CONFLICT / PENDING closes, and an answer for another account when the record
 *     moved signs nothing out (stale);
 *   - an ACTIVE page releasing a token requires its OWN binding (same operation) to hold; any binding change closes it, even
 *     for the same account (N18).
 *
 * C4-01 / C4-02 (Codex, CONNECT-4 review): every asynchronous SDK read can be overtaken by a sign-out or a record change in
 *   another tab whose storage / provider event is late or never arrives. CONNECT-4 checked the lifecycle BEFORE the await
 *   only, rebased a late initialization answer onto the generation current at activation (activeGen = "now"), and let the
 *   token supply authorize a token with an account read later from a shared cache (two reads answering A then B: A's token
 *   passed as B). Now:
 *   - a page's LIFECYCLE is the sign-out generation it started with (st.baseGen: read once at load; replaced only by this
 *     page's own completed callback, with that sign-in intent's generation). activate() always binds activeGen to it, never
 *     to the generation current when an answer happens to arrive. lifeHolds(base): the shared signed-out flag is not set
 *     (readable) AND the generation is readable AND still equals base. A missing generation store (no marker / a marker
 *     without generation()) has nothing to compare and checks the flag only.
 *   - the same check runs at EVERY place an identity is admitted or a token is released, AFTER the await and synchronously
 *     before the answer is used: initialization (settleInit), provider notifications (INITIAL_SESSION / SIGNED_IN /
 *     TOKEN_REFRESHED while INITIALIZING, ACTIVE or signed out-not-latched), recheckRecord, and tokenProvider (before AND after
 *     reading the SDK). Failure closes the page (both pages cleared, token supply closed) instead of using the answer.
 *   - the token and its account come from ONE SDK answer: auth.currentSession() -> { userId, accessToken }. A token is
 *     released only when THAT answer's userId is the bound account. A legacy auth whose currentAccessToken() answers
 *     SYNCHRONOUSLY is read together with currentUserId() in the same turn (one snapshot); an asynchronous token with no
 *     paired account is never released (fail closed). No JWT is decoded here; only the SDK's session fields are used.
 *   - an answer whose record changed while it was in flight signs nothing out. For an ACTIVE page's token read, any binding
 *     change closes the page (even for the same account). For an initialization / ordinary notification answer, the account
 *     is admitted when the moved record still honours it (a newer DONE for the SAME account — corrected wording, C5-02);
 *     otherwise the page closes (SIGNIN_RECORD_CHANGED). Only an answer read while the record stood still can declare a
 *     CONFLICT and sign the stray session out, so a stale answer can never sign out a newer legitimate login.
 *
 * C3-01 (Codex, CONNECT-3 review): the SDK keeps ONE session in shared storage and cannot cancel a code exchange, so an
 *   abandoned older exchange that answers late can overwrite a newer login there. CONNECT-3 then let an ordinary load trust
 *   any DONE record and let a provider notification adopt another account. Now nothing is adopted from storage or from a
 *   notification unless it is the account a completed operation honoured:
 *   - the record BINDS the honoured user: '<opId>|DONE|<userId>'. A load, a provider notification and every token request
 *     compare the SDK's current account with that binding. Another account -> the record becomes CONFLICT (persistent: all
 *     pages and later loads stay closed), the stray session is signed out, the page closes (SESSION_CONFLICT) and a new
 *     user-started sign-in is required. The other account is never activated and its token is never served.
 *   - an abandoned exchange that answers late decides from what the storage holds NOW (not from which page finished first):
 *     the newer login's account still there (or the same account) -> kept, nothing signed out; another account there ->
 *     CONFLICT + sign-out of the stray session; the record still its own -> sign-out (as in CONNECT-3).
 *   - a different account reported by the provider while ACTIVE is never adopted: CONFLICT when it contradicts the record,
 *     otherwise (a sign-in completed in another tab) the page closes with ACCOUNT_CHANGED and a reload / sign-in continues.
 *   - cleanups are SERIALIZED with sign-ins: every local sign-out this module starts is first announced in the shared cleanup
 *     set and runs under a browser lock named for it (opts.locks = navigator.locks in the boot); a new exchange waits
 *     (bounded) until no other announced cleanup is running, so an older cleanup cannot finish after a newer login and wipe
 *     it. With locks, an announced cleanup whose lock is neither held nor requested belongs to a page that is gone and is
 *     dropped (a closed page releases its locks). Still running at the bound -> the new sign-in is refused
 *     (SIGNIN_PRIOR_CLEANUP_PENDING). If a cleanup nevertheless ends after a newer operation became DONE (cross-tab storage is
 *     not atomic), that record is marked CONFLICT: a conservative close and a new sign-in, never a silent half-session.
 *   - SAME account, different session (an abandoned exchange of the same user wrote last): kept as the same principal. This
 *     is NOT a claim that the newer session was untouched: its tokens may now be the other session's (same account).
 *   - the transfer is still NOT cancelled; no fixed delay is used to guess when it ends; OAuth / PKCE / JWT stay in the SDK.
 *
 * C2-01 (Codex, CONNECT-2 review): a page timer cannot cancel the SDK's code exchange. When the page gave up (timeout) the
 *   exchange could still answer later and the SDK would store that session; a reload then read it through initialUser() and
 *   opened the gate. Now:
 *   - every callback exchange is an OPERATION with an opaque id written to the shared record (marker.exchangeBegin) BEFORE
 *     the SDK is called; it ends DONE only when this page honours the result, otherwise ABANDONED. A record still PENDING /
 *     ABANDONED (or unreadable) keeps every normal page load closed (SIGNIN_INCOMPLETE_KEPT) whatever the SDK holds, until a
 *     NEW user-started sign-in completes. This is persistent: it does not depend on this page's timer or events.
 *   - the exchange promise's settlement is always observed. A late SUCCESS of an abandoned exchange is discarded
 *     (signOut local) ONLY while the record still names this operation (or is unreadable); if a newer operation took the
 *     record, nothing is signed out (lateSkippedNewer) — the newer page's own identity check (token supply returns null
 *     when the SDK's user is not the activated user) keeps a mismatched session closed.
 *   - the transfer is NOT cancelled; the page only refuses to honour it and cleans up what it can. No fixed delay is used.
 *   - an exchange result is honoured only if this operation still owns the record (else SIGNIN_SUPERSEDED_BY_NEWER).
 *   - no record store (marker without exchange*) -> a callback is refused (SIGNIN_OPS_UNAVAILABLE).
 * KMSkuSession.createSession({ auth, api, navigate, callback, marker, intents, now, intentTtlMs, signOutTimeoutMs, initTimeoutMs,
 *                              startTimeoutMs, redirectTimeoutMs, exchangeTimeoutMs, assumeActive })
 *
 * C1-01 (Codex): a callback that comes back AFTER a sign-out (in this tab or another one) must not sign anyone in, even when
 *   this page load never saw the other tab's storage event. Two non-secret records kept by the boot decide it:
 *   - marker.generation(): the SIGN-OUT GENERATION, a counter in shared storage that every sign-out raises (marker.set()
 *     raises it; it never goes down; no token, no user id). An unreadable / corrupt generation reads as null = unknown.
 *   - intents: { put(rec), take() } — the SIGN-IN INTENT { gen, at } written by THIS tab just before it leaves for the
 *     provider (tab-scoped storage in the boot, so another tab's attempt can never be borrowed). take() reads AND removes it.
 *   A callback page consumes the intent FIRST (single use) and exchanges the code only if the intent exists, its generation
 *   equals the current sign-out generation and it is younger than intentTtlMs (default 10 min). Missing / different /
 *   expired / unreadable -> closed (CALLBACK_NO_INTENT / CALLBACK_STALE_INTENT / CALLBACK_INTENT_EXPIRED /
 *   CALLBACK_INTENT_UNAVAILABLE), no exchange. A sign-out that lands WHILE the exchange runs (event seen or not) is checked
 *   again when the exchange answers: the generation moved -> closed (SIGNIN_SUPERSEDED_BY_SIGNOUT) and the session the SDK
 *   just stored is discarded with signOut({ scope: 'local' }) (also after an exchange timeout), so no usable token is left
 *   behind. The legitimate path — sign out, then press Sign in again and finish — works: that new intent carries the new
 *   generation. An ACTIVE session also re-reads the generation on every token request: if it moved (a missed cross-tab
 *   sign-out) the gate closes before any request. The PKCE / OAuth protocol checks stay in the official SDK.
 *
 * auth (injected; the approved SDK wrapper later, a stand-in in tests) — all optional, all may throw / reject:
 *   currentAccessToken() -> string | null | Promise     currentUserId() -> string | null
 *   initialUser() -> Promise<string|null>               (the provider's first answer; without it currentUserId() is used)
 *   startSignIn() -> Promise<{ url }>                   (INITIATION ONLY: the provider's authorization URL; no session change)
 *   completeSignIn({ code }) -> Promise<userId>         (the callback leg: the SDK exchanges the code; PKCE stays in the SDK)
 *   signOut({ scope: 'local' }) -> Promise              (this device's session only)
 *   onChange(cb(userId|null, event)) -> unsubscribe
 * navigate(url): leaves the page for the provider (window.location.assign in the boot; a recorder in tests).
 * callback: { code, error, urlCleaned } parsed by the boot from the callback URL (the boot cleans the URL BEFORE the session
 *   sees it; the session never reads location). Present only on a callback page load.
 * marker: { get(), set(), clear() } — a non-secret "the user signed out here" flag kept by the boot (no token, no user id),
 *   so a sign-out whose provider call failed is still honoured after a reload and in other tabs.
 *
 * Status: INITIALIZING | SIGNED_OUT | REDIRECTING | COMPLETING_SIGNIN | ACTIVE. Only ACTIVE opens the token supply.
 *
 * UP1-01 (Codex): starting OAuth is NOT finishing it. signIn() only asks for the authorization URL and navigates; it never
 *   reads the provider's current session and never becomes ACTIVE. An old session the SDK still holds (e.g. after a failed
 *   provider sign-out), a late INITIAL_SESSION / TOKEN_REFRESHED / SIGNED_IN, or a returned URL cannot open the gate.
 *   ONLY completeSignIn() on a callback page load — the SDK's code exchange returning a user — makes the session ACTIVE.
 *   Cancel / provider error / missing code / exchange failure / timeout keep the gate closed (and latched).
 * IP2-01: an explicit user sign-out (or any explicit sign-in attempt) LATCHES the gate; while latched no provider
 *   notification and no late initialUser() answer can reopen it. Only a completed callback releases the latch. This is a
 *   local gate: it is not a claim that the provider/server session was revoked.
 * IP2-02: before the provider has answered the status is INITIALIZING; "nobody" -> SIGNED_OUT and pages offer Sign in.
 * deny(state): a 401 / NOT_PROVISIONED / FORBIDDEN / ACCESS_CHANGED seen by ANY page clears BOTH pages.
 * The token supply also checks that the SDK's current user is the user this session activated; otherwise it stays closed.
 */
(function (root) {
  'use strict';
  var DENIALS = { SIGNED_OUT: 1, NOT_PROVISIONED: 1, FORBIDDEN: 1, ACCESS_CHANGED: 1 };
  var CLOSED_FLOW = { REDIRECTING: 1, COMPLETING_SIGNIN: 1 };

  function bounded(fn, ms) {
    return new Promise(function (resolve) {
      var done = false;
      var t = setTimeout(function () { if (!done) { done = true; resolve({ timeout: true }); } }, ms);
      function fin(x) { if (!done) { done = true; clearTimeout(t); resolve(x); } }
      Promise.resolve().then(fn).then(function (v) { fin({ ok: true, v: v }); }, function (e) { fin({ ok: false, code: e && typeof e.code === 'string' ? e.code : null }); });
    });
  }
  function uidOk(u) { return typeof u === 'string' && u !== ''; }
  function intOr(v, d) { return Number.isInteger(v) ? v : d; }

  function createSession(opts) {
    opts = opts || {};
    var auth = opts.auth || null, api = opts.api || null, navigate = typeof opts.navigate === 'function' ? opts.navigate : null;
    var marker = opts.marker && typeof opts.marker.get === 'function' ? opts.marker : null;
    var signOutTimeoutMs = intOr(opts.signOutTimeoutMs, 5000), initTimeoutMs = intOr(opts.initTimeoutMs, 8000);
    var startTimeoutMs = intOr(opts.startTimeoutMs, 15000), redirectTimeoutMs = intOr(opts.redirectTimeoutMs, 15000);
    var exchangeTimeoutMs = intOr(opts.exchangeTimeoutMs, 15000);
    function markerGet() { try { return !!(marker && marker.get()); } catch (e) { return false; } }
    function markerSet() { try { if (marker) marker.set(); } catch (e) { /* storage unavailable: the in-page latch still holds */ } }
    function markerClear() { try { if (marker) marker.clear(); } catch (e) { /* ignore */ } }
    // C1-01: sign-out generation (null = unknown: no store, unreadable or corrupt -> every check that needs it fails closed)
    function markerGen() {
      try { var g = marker && typeof marker.generation === 'function' ? marker.generation() : null; return Number.isInteger(g) && g >= 0 ? g : null; } catch (e) { return null; }
    }
    // C4-01 / C4-02: the lifecycle check used wherever an identity is admitted or a token released
    var genTracked = !!marker && typeof marker.generation === 'function';
    function markerFlag() { if (!marker) return false; try { return !!marker.get(); } catch (e) { return null; } }   // null = unreadable
    function lifeHolds(base) {
      if (markerFlag() !== false) return false;            // signed out somewhere (or cannot tell)
      if (!genTracked) return true;
      var g = markerGen(); return g !== null && g === base;
    }
    var intents = opts.intents && typeof opts.intents.put === 'function' && typeof opts.intents.take === 'function' ? opts.intents : null;
    var now = typeof opts.now === 'function' ? opts.now : function () { return Date.now(); };
    var intentTtlMs = intOr(opts.intentTtlMs, 600000);
    function intentsTake() { try { return intents ? intents.take() : null; } catch (e) { return null; } }
    function intentsPut(rec) { try { if (!intents) return false; intents.put(rec); return true; } catch (e) { return false; } }

    // C2-01 / C3-01: the shared EXCHANGE OPERATION record and CLEANUP SET (kept by the marker's store). null = unknown -> fail closed.
    var hasOps = !!marker && ['exchangeRead', 'exchangeBegin', 'exchangeEnd', 'exchangeConflict', 'cleaningRead', 'cleaningAdd', 'cleaningRemove']
      .every(function (k) { return typeof marker[k] === 'function'; });
    function opsRead() {
      if (!hasOps) return null;
      try { var r = marker.exchangeRead(); return r && typeof r === 'object' && typeof r.state === 'string' ? r : null; } catch (e) { return null; }
    }
    function opsBegin(id) { if (!hasOps) return false; try { marker.exchangeBegin(id); } catch (e) { return false; } var r = opsRead(); return !!r && r.id === id && r.state === 'PENDING'; }
    function opsEnd(id, state, uid) { if (!hasOps) return false; try { return marker.exchangeEnd(id, state, uid) === true; } catch (e) { return false; } }
    function opsConflict(id) { if (!hasOps || !id) return false; try { return marker.exchangeConflict(id) === true; } catch (e) { return false; } }
    function opsKey(r) { return r ? r.id + '|' + r.state + '|' + (r.uid || '') : 'UNREADABLE'; }   // C4-01: did the record move?
    function cleaningRead() { if (!hasOps) return []; try { var r = marker.cleaningRead(); return Array.isArray(r) ? r : null; } catch (e) { return null; } }
    function track(id) { if (!hasOps) return false; try { return marker.cleaningAdd(id) === true; } catch (e) { return false; } }
    function untrack(id) { if (!hasOps) return; try { marker.cleaningRemove(id); } catch (e) { /* ignore */ } }
    var locks = opts.locks && typeof opts.locks.request === 'function' ? opts.locks : null;
    var CLEAN_LOCK = 'km.sku.dev.cleanup.';
    var cleanupPollMs = intOr(opts.cleanupPollMs, 50), cleanupWaitMs = intOr(opts.cleanupWaitMs, exchangeTimeoutMs);
    var opSeq = 0;
    function newOpId() {   // an opaque label, NOT a secret: it only tells operations apart (lower-case letters, digits, dots)
      var t = 0; try { t = Math.abs(Math.floor(Number(now()))) || 0; } catch (e) { t = 0; }
      return 'op.' + t.toString(36) + '.' + (++opSeq).toString(36) + '.' + Math.floor(Math.random() * 2176782336).toString(36);
    }
    var cb = opts.callback && typeof opts.callback === 'object' ? opts.callback : null;
    var intent = cb ? intentsTake() : null;                 // C1-01: consumed FIRST on a callback page (single use)
    // C2-01: an exchange that was started and never completed (PENDING: the page went away mid-exchange; ABANDONED: timed
    // out / superseded) keeps a normal page load closed whatever the SDK holds now, until a NEW sign-in completes.
    var opAtLoad = !cb && hasOps ? opsRead() : null;
    var recAtLoad = hasOps ? opsKey(opsRead()) : null;    // C4-01: an initialization answer is stale if the record moved since
    var incomplete = !cb && hasOps && (opAtLoad === null || opAtLoad.state === 'PENDING' || opAtLoad.state === 'ABANDONED' || opAtLoad.state === 'CONFLICT');
    var signedOutKept = !cb && markerGet();
    var kept = signedOutKept || incomplete;
    var st = { epoch: 1, userId: null, clearReason: null,
      notice: signedOutKept ? 'SIGNED_OUT_KEPT' : incomplete ? (opAtLoad && opAtLoad.state === 'CONFLICT' ? 'SESSION_CONFLICT_KEPT' : 'SIGNIN_INCOMPLETE_KEPT') : null,
      opId: null, lateCleanups: 0, lateSkippedNewer: 0, baseGen: markerGen(), staleAnswers: 0,
      bind: null, lateSameUser: 0, lateConflicts: 0, conflicts: 0, cleanupWaits: 0, staleCleanupsDropped: 0, cleanupAfterNewer: 0,
      status: opts.assumeActive ? 'ACTIVE' : cb ? 'COMPLETING_SIGNIN' : kept ? 'SIGNED_OUT' : (auth ? 'INITIALIZING' : 'SIGNED_OUT'),
      userSignedOut: kept || !!cb, ignoredProviderEvents: 0, oauthStarts: 0, navigations: 0, discards: 0, intentCheck: cb ? 'PENDING' : 'NONE',
      activeGen: opts.assumeActive ? markerGen() : null,
      callback: cb ? { phase: 'HANDLING', urlCleaned: cb.urlCleaned === true } : { phase: 'NONE', urlCleaned: null } };
    var pages = [], listeners = [], redirectTimer = null;

    function emit() { listeners.slice().forEach(function (f) { try { f(view()); } catch (e) { /* a listener cannot break the session */ } }); }
    function view() { return { epoch: st.epoch, status: st.status, userId: st.userId, notice: st.notice, clearReason: st.clearReason, providerWired: !!auth,
      signedOutByUser: st.userSignedOut, latched: st.userSignedOut, ignoredProviderEvents: st.ignoredProviderEvents, oauthStarts: st.oauthStarts,
      navigations: st.navigations, discards: st.discards, intentCheck: st.intentCheck,
      exchangeOp: st.opId, lateCleanups: st.lateCleanups, lateSkippedNewer: st.lateSkippedNewer,
      bound: !!st.bind, lateSameUser: st.lateSameUser, lateConflicts: st.lateConflicts, conflicts: st.conflicts,
      cleanupWaits: st.cleanupWaits, staleCleanupsDropped: st.staleCleanupsDropped, cleanupAfterNewer: st.cleanupAfterNewer,
      staleAnswers: st.staleAnswers, baseGen: st.baseGen,
      callback: { phase: st.callback.phase, urlCleaned: st.callback.urlCleaned } }; }
    /** the raw local sign-out; its settlement is OBSERVED (no timer can say it has finished). Never rejects. */
    function providerSignOut() {
      if (!auth || typeof auth.signOut !== 'function') return Promise.resolve({ attempted: false, ok: false });
      return Promise.resolve().then(function () { return auth.signOut({ scope: 'local' }); })
        .then(function () { return { attempted: true, ok: true }; }, function () { return { attempted: true, ok: false }; });
    }
    /** C3-01: run body() while holding the browser lock for cleanup id (liveness: a closed page releases it), then drop id
     *  from the cleanup set. The caller announced id (track) BEFORE it read the record. If a sign-out ran and a NEWER operation
     *  became DONE meanwhile, that sign-out may have removed the newer session: the record becomes CONFLICT (all pages close,
     *  a new sign-in is required) instead of leaving a page that looks signed in without a session. body never rejects. */
    function underLock(id, body) {
      var startRec = opsRead();
      var run = function () { return Promise.resolve().then(body).then(null, function () { return { attempted: false, ok: false }; }); };
      var p;
      if (locks) { try { p = Promise.resolve(locks.request(CLEAN_LOCK + id, run)).then(null, run); } catch (e) { p = run(); } }
      else p = run();
      return p.then(function (v) {
        untrack(id);
        var r = opsRead();
        if (v && v.attempted && r && r.state === 'DONE' && (!startRec || r.id !== startRec.id)) { if (opsConflict(r.id)) st.cleanupAfterNewer++; }
        return v;
      });
    }
    /** what the shared SDK storage holds NOW: a user id, null (no session) or undefined (could not tell) */
    function sdkUser() {
      if (!auth || typeof auth.initialUser !== 'function') return Promise.resolve(undefined);
      return bounded(function () { return auth.initialUser(); }, initTimeoutMs).then(function (r) {
        return r.ok ? (uidOk(r.v) ? r.v : r.v === null || r.v === undefined ? null : undefined) : undefined;
      });
    }
    /** C2-01 / C3-01: an exchange this page does NOT honour stored a session (uid). Decided under the cleanup lock from the
     *  record AND what the storage holds now:
     *   - record still this operation's (or unreadable): sign it out (lateCleanups);
     *   - a newer operation still PENDING: leave it; it binds the account it receives and every use re-checks the storage;
     *   - a newer operation DONE for U and the storage holds U (it survived, or it is the same account): keep it (lateSkippedNewer,
     *     same account also lateSameUser); nothing is signed out;
     *   - DONE for U but the storage holds ANOTHER account, NOTHING (the newer session is gone) or cannot be read: CONFLICT +
     *     local sign-out (lateConflicts) — an explicit close everywhere instead of a page that looks signed in without a session;
     *   - nothing honoured (ABANDONED / CONFLICT) and the storage holds an account: sign it out (lateCleanups). */
    function lateStored(opId, uid) {
      track(opId);
      underLock(opId, function () {
        var r = opsRead();
        if (r === null || r.id === opId) { st.lateCleanups++; st.discards++; emit(); return providerSignOut(); }
        if (r.state === 'PENDING') { st.lateSkippedNewer++; emit(); return { attempted: false }; }
        return sdkUser().then(function (u) {
          var r2 = opsRead();
          if (r2 && r2.state === 'PENDING') { st.lateSkippedNewer++; emit(); return { attempted: false }; }
          if (r2 && r2.state === 'DONE') {
            if (u === r2.uid) { st.lateSkippedNewer++; if (uid === r2.uid) st.lateSameUser++; emit(); return { attempted: false }; }
            opsConflict(r2.id); st.lateConflicts++; st.discards++; emit(); return providerSignOut();
          }
          if (u === null) { emit(); return { attempted: false }; }
          st.lateCleanups++; st.discards++; emit(); return providerSignOut();
        });
      });
    }
    /** C3-01: wait (bounded, by re-reading the persistent set) until no OTHER announced cleanup is running. With browser
     *  locks, an announced cleanup whose lock is neither held nor requested belongs to a page that is gone: it is dropped.
     *  -> 'CLEAR' | 'PENDING' (still running at the bound) | 'UNKNOWN' (set unreadable and not provably idle) */
    function cleanupsClear(selfId) {
      if (!hasOps) return Promise.resolve('CLEAR');
      var deadline = Date.now() + cleanupWaitMs;           // a bound on WAITING (real clock), not a guess of when a cleanup ends
      function others() { var ids = cleaningRead(); return ids === null ? null : ids.filter(function (x) { return x !== selfId; }); }
      function liveLocks() {
        if (!locks || typeof locks.query !== 'function') return Promise.resolve(null);
        return Promise.resolve().then(function () { return locks.query(); }).then(function (q) {
          var m = {}; [].concat(q && q.held || [], q && q.pending || []).forEach(function (l) { if (l && typeof l.name === 'string') m[l.name] = 1; }); return m;
        }, function () { return null; });
      }
      function step() {
        var ids = others();
        if (ids !== null && ids.length === 0) return Promise.resolve('CLEAR');
        return liveLocks().then(function (live) {
          if (live) {
            if (ids === null) {
              if (!Object.keys(live).some(function (n) { return n.indexOf(CLEAN_LOCK) === 0; })) { try { marker.cleaningReset(); st.staleCleanupsDropped++; } catch (e) { /* none */ } }
            } else ids.forEach(function (id) { if (!live[CLEAN_LOCK + id]) { untrack(id); st.staleCleanupsDropped++; } });
            ids = others();
            if (ids !== null && ids.length === 0) return 'CLEAR';
          } else if (ids === null) return 'UNKNOWN';
          if (Date.now() >= deadline) return ids === null ? 'UNKNOWN' : 'PENDING';
          st.cleanupWaits++;
          return new Promise(function (res) { setTimeout(res, cleanupPollMs); }).then(step);
        });
      }
      return step();
    }
    /** C3-01: may this page take the SDK's current account uid? Only the account a completed operation honoured (record
     *  DONE with that uid), or — no operation ever recorded — the legacy NONE record / no record store at all. */
    function admit(uid) {
      if (!hasOps) return { ok: true, bind: null };
      var r = opsRead();
      if (r && r.state === 'DONE') return r.uid === uid ? { ok: true, bind: { op: r.id, uid: uid } } : { ok: false, conflict: true, rec: r };
      if (r && r.state === 'NONE') return { ok: true, bind: { none: true } };
      return { ok: false, conflict: false, rec: r };
    }
    function bindHolds() {
      if (!st.bind) return true;
      var r = opsRead(); if (!r) return false;
      if (st.bind.none) return r.state === 'NONE';
      return r.state === 'DONE' && r.id === st.bind.op && r.uid === st.bind.uid;
    }
    // C4-01: the page's own lifecycle generation, never the generation current when an answer arrives
    function activate(uid, bind) { st.status = 'ACTIVE'; st.userId = uid; st.activeGen = st.baseGen; st.bind = bind; }
    /** C4-01 / C4-02: the ACTIVE page's lifecycle and binding still hold NOW; otherwise it is closed here and false returned */
    function gateHolds() {
      if (!lifeHolds(st.activeGen)) { s.crossTabSignedOut(); return false; }   // C1-01 / C4-01: a sign-out this page missed
      if (!bindHolds()) { recordMoved(); return false; }   // C3-01: the record no longer names the operation this page honoured
      return true;
    }
    /** C4-02: ONE snapshot { userId, accessToken } per call, or null when no paired read is possible */
    function readPair() {
      if (typeof auth.currentSession === 'function') {
        return Promise.resolve().then(function () { return auth.currentSession(); }).then(function (p) {
          return p && typeof p === 'object' ? { userId: p.userId, accessToken: p.accessToken } : null;
        }, function () { return null; });
      }
      if (typeof auth.currentAccessToken !== 'function') return Promise.resolve(null);
      var pair = null;
      try {
        var t = auth.currentAccessToken();
        if (!(t && typeof t.then === 'function')) {        // synchronous: token and account read in the same turn
          pair = { userId: typeof auth.currentUserId === 'function' ? auth.currentUserId() : null, accessToken: t };
        } else {                                            // asynchronous token without its account: never released
          st.staleAnswers++;
          // C5-01: it is not adopted, but its settlement is observed HERE (this call only): a rejection is consumed so it
          // cannot surface as an unhandled rejection. Not awaited (no wait on an unsupported token), no global handler,
          // nothing it yields is used. A thenable whose then() throws or never calls back is equally ignored.
          try { Promise.resolve(t).then(null, function () { /* consumed: an unadopted legacy token read */ }); } catch (e) { /* ignore */ }
        }
      } catch (e) { pair = null; }
      return Promise.resolve(pair);
    }
    function latchClosed(notice, reason) {
      stopRedirectTimer(); st.userSignedOut = true; st.status = 'SIGNED_OUT'; st.userId = null; st.bind = null; st.notice = notice;
      clear(reason || 'SIGNED_OUT'); emit(); return view();
    }
    /** C3-01: the SDK holds an account the record did not honour: mark a DONE record CONFLICT (every page and later load
     *  closes), sign the stray session out (announced + locked), close and latch this page. Never adopts it. */
    function conflictClose(rec) {
      if (rec && rec.state === 'DONE') opsConflict(rec.id);
      st.conflicts++;
      var id = 'cf.' + newOpId().slice(3); track(id); underLock(id, providerSignOut);
      return latchClosed('SESSION_CONFLICT');
    }
    function recordMoved() { var r = opsRead(); return latchClosed(r && r.state === 'CONFLICT' ? 'SESSION_CONFLICT' : 'SIGNIN_RECORD_CHANGED'); }
    function refuse(d) {
      if (d.conflict) { conflictClose(d.rec); return; }
      latchClosed(d.rec && d.rec.state === 'CONFLICT' ? 'SESSION_CONFLICT_KEPT' : 'SIGNIN_INCOMPLETE_KEPT');
    }
    function clear(reason) {
      st.epoch++; st.clearReason = reason;
      if (api && typeof api.abortAll === 'function') { try { api.abortAll(); } catch (e) { /* ignore */ } }
      pages.slice().forEach(function (p) { try { p(reason); } catch (e) { /* a page cannot block the clear */ } });
    }
    function stopRedirectTimer() { if (redirectTimer) { clearTimeout(redirectTimer); redirectTimer = null; } }
    function closed(notice) {                              // a failed / cancelled / timed-out sign-in: closed AND latched
      stopRedirectTimer(); st.userSignedOut = true; st.status = 'SIGNED_OUT'; st.userId = null; st.notice = notice; emit(); return view();
    }
    function settleInit(uid, failed) {                     // first provider answer; ignored once anything else has happened
      if (st.status !== 'INITIALIZING' || st.userSignedOut) return;
      if (!uidOk(uid)) { st.status = 'SIGNED_OUT'; st.userId = null; st.notice = failed || null; emit(); return; }
      if (!lifeHolds(st.baseGen)) { st.staleAnswers++; latchClosed('SIGNED_OUT_OTHER_TAB'); return; }   // C4-01: signed out meanwhile
      var d = admit(uid);                                   // C3-01: only the account the record honoured
      if (!d.ok) {
        // C4-01: refused for another account / CONFLICT / PENDING while the record moved since load -> stale: close, sign
        // nothing out. (A moved record that still honours THIS account — a newer DONE, same account — was admitted above; C5-02, N13.)
        if (d.conflict && hasOps && opsKey(opsRead()) !== recAtLoad) { st.staleAnswers++; latchClosed('SIGNIN_RECORD_CHANGED'); return; }
        refuse(d); return;
      }
      activate(uid, d.bind); st.notice = null; emit();
    }
    function finishCallback() {
      if (!cb) return;
      var code = typeof cb.code === 'string' && cb.code !== '' ? cb.code : null;
      var err = typeof cb.error === 'string' && cb.error !== '' ? cb.error : null;
      function fail(n) { st.callback.phase = 'ERROR'; closed(n); }
      if (code && err) { fail('CALLBACK_INVALID'); return; }
      if (err) { fail(err === 'access_denied' ? 'SIGNIN_CANCELLED' : 'SIGNIN_FAILED'); return; }
      if (!code) { fail('CALLBACK_MISSING_CODE'); return; }
      if (!auth || typeof auth.completeSignIn !== 'function') { fail('SIGNIN_UNAVAILABLE'); return; }
      // C1-01: this tab's own, current, fresh sign-in intent — or no exchange at all
      var gen = markerGen();
      var iv = !intent || typeof intent !== 'object' ? 'CALLBACK_NO_INTENT'
        : gen === null || !Number.isInteger(intent.gen) || typeof intent.at !== 'number' || !isFinite(intent.at) ? 'CALLBACK_INTENT_UNAVAILABLE'
        : intent.gen !== gen ? 'CALLBACK_STALE_INTENT'
        : now() - intent.at < 0 || now() - intent.at > intentTtlMs ? 'CALLBACK_INTENT_EXPIRED' : null;
      st.intentCheck = iv || 'OK';
      if (iv) { fail(iv); return; }
      // C2-01: this exchange becomes the newest OPERATION in the shared record before the SDK is asked anything
      var opId = newOpId();
      if (!opsBegin(opId)) { st.intentCheck = 'OPS_UNAVAILABLE'; fail('SIGNIN_OPS_UNAVAILABLE'); return; }
      st.opId = opId;
      var ep = st.epoch, want = intent.gen, settled = false, abandoned = false;
      function current() { return ep === st.epoch && st.status === 'COMPLETING_SIGNIN'; }
      // C3-01: the record already names this operation, so no older timeout can start a NEW cleanup now; wait (bounded) for
      // cleanups announced before it, so none of them can finish after this exchange stored its session and wipe it
      cleanupsClear(opId).then(function (w) {
        var rec0 = opsRead(), mine = !!rec0 && rec0.id === opId && rec0.state === 'PENDING';
        if (!current()) { if (mine) opsEnd(opId, 'ABANDONED'); return; }
        if (w !== 'CLEAR') { if (mine) opsEnd(opId, 'ABANDONED'); fail(w === 'PENDING' ? 'SIGNIN_PRIOR_CLEANUP_PENDING' : 'SIGNIN_OPS_UNAVAILABLE'); return; }
        if (markerGen() !== want) { if (mine) opsEnd(opId, 'ABANDONED'); fail('SIGNIN_SUPERSEDED_BY_SIGNOUT'); return; }
        if (!mine) { fail(rec0 && rec0.id === opId && rec0.state === 'CONFLICT' ? 'SESSION_CONFLICT' : 'SIGNIN_SUPERSEDED_BY_NEWER'); return; }
        runExchange();
      });
      function runExchange() {
      // the SDK call itself; its settlement is ALWAYS observed, also after the page gave up on it (the timer cannot cancel it)
      var exchange = Promise.resolve().then(function () { return auth.completeSignIn({ code: code }); })
        .then(function (v) { return { ok: true, v: v }; }, function (e) { return { ok: false, code: e && typeof e.code === 'string' ? e.code : null }; });
      var timer = setTimeout(function () {
        if (settled) return;
        abandoned = true;
        track(opId);                                        // C3-01: announced BEFORE the ownership check (see underLock)
        var r = opsRead();
        if (r === null || r.id === opId) {
          if (r) opsEnd(opId, 'ABANDONED');                 // persistent FIRST: a reload / other tab sees ABANDONED, not this timer
          st.discards++; underLock(opId, providerSignOut);
        } else untrack(opId);                               // a newer operation's session is never signed out from here
        if (current()) fail('SIGNIN_EXCHANGE_TIMEOUT');
      }, exchangeTimeoutMs);
      exchange.then(function (r) {
        settled = true; clearTimeout(timer);
        var stored = r.ok && uidOk(r.v);                    // the SDK may now hold a session for this code
        if (stored) track(opId);                            // C3-01: announced before any decision about it
        if (abandoned) { if (stored) lateStored(opId, r.v); return; }   // late answer of an exchange we already gave up on
        var superseded = markerGen() !== want;            // a sign-out landed during the exchange (event seen or not)
        var rec = opsRead(), owner = !!rec && rec.id === opId;
        if (stored && current() && !superseded && owner && rec.state === 'PENDING' && opsEnd(opId, 'DONE', r.v)) {
          untrack(opId);
          st.baseGen = want;                                // C4-01: this page's lifecycle is now the completed sign-in's generation
          activate(r.v, { op: opId, uid: r.v });            // C3-01: the record now binds exactly this account
          st.notice = null; st.userSignedOut = false; st.callback.phase = 'DONE'; markerClear(); emit();
          return;
        }
        var conflict = owner && rec.state === 'CONFLICT';
        if (owner && rec.state === 'PENDING') opsEnd(opId, 'ABANDONED');   // a CONFLICT record stays CONFLICT
        if (stored) {
          if (owner || rec === null) { st.discards++; underLock(opId, providerSignOut); }   // never leave a session we did not honour usable
          else lateStored(opId, r.v);                       // a newer operation owns the record: decide from what the storage holds
        }
        if (!current()) return;
        fail(superseded ? 'SIGNIN_SUPERSEDED_BY_SIGNOUT' : conflict ? 'SESSION_CONFLICT' : !owner ? 'SIGNIN_SUPERSEDED_BY_NEWER' : 'SIGNIN_EXCHANGE_FAILED');
      });
      }
    }
    var s = {
      view: view,
      epoch: function () { return st.epoch; },
      canRequest: function () { return st.status === 'ACTIVE'; },
      attachApi: function (a) { api = a; },
      /** given to the adapter as getAccessToken: closed (null) unless ACTIVE AND the SDK's user is the activated user */
      tokenProvider: function () {
        if (st.status !== 'ACTIVE' || !auth || (typeof auth.currentSession !== 'function' && typeof auth.currentAccessToken !== 'function')) return null;
        if (!gateHolds()) return null;                      // before the read
        var want = st.userId, ep = st.epoch;
        return readPair().then(function (snap) {
          if (ep !== st.epoch || st.status !== 'ACTIVE') return null;
          if (!gateHolds()) { st.staleAnswers++; return null; }   // C4-02: AFTER the read, just before the token is released
          if (!snap) return null;
          if (snap.userId === want) return typeof snap.accessToken === 'string' && snap.accessToken !== '' ? snap.accessToken : null;
          if (uidOk(snap.userId) && hasOps) conflictClose(opsRead());   // C3-01: another account in THIS answer: never served, never adopted
          return null;
        });
      },
      /** C3-01: the boot calls this when the shared record changes in another tab (storage event) */
      recheckRecord: function () { if (st.status === 'ACTIVE') gateHolds(); return view(); },   // C4-01: lifecycle too
      register: function (onClear) { pages.push(onClear); return function () { var i = pages.indexOf(onClear); if (i >= 0) pages.splice(i, 1); }; },
      subscribe: function (f) { listeners.push(f); return function () { var i = listeners.indexOf(f); if (i >= 0) listeners.splice(i, 1); }; },
      /** explicit Sign in: INITIATION ONLY. Gets the authorization URL and leaves the page; never becomes ACTIVE here. */
      signIn: function () {
        if (!auth) { if (opts.assumeActive) { st.status = 'ACTIVE'; st.notice = null; emit(); return Promise.resolve(view()); } st.notice = 'SIGNIN_UNAVAILABLE'; emit(); return Promise.resolve(view()); }
        if (typeof auth.startSignIn !== 'function' || !navigate) { st.notice = 'SIGNIN_UNAVAILABLE'; emit(); return Promise.resolve(view()); }
        if (CLOSED_FLOW[st.status] || st.status === 'ACTIVE') return Promise.resolve(view());
        st.userSignedOut = true;                            // latched for the whole attempt: provider news cannot open the gate
        st.status = 'REDIRECTING'; st.userId = null; st.notice = null; st.oauthStarts++; emit();
        var ep = st.epoch;
        return bounded(function () { return auth.startSignIn(); }, startTimeoutMs).then(function (r) {
          if (ep !== st.epoch || st.status !== 'REDIRECTING') return view();
          var url = r.ok && r.v && typeof r.v.url === 'string' ? r.v.url : null;
          if (!url || url.indexOf('https://') !== 0) return closed(r.timeout ? 'SIGNIN_START_TIMEOUT' : 'SIGNIN_START_FAILED');
          // C1-01: record this tab's intent with the CURRENT sign-out generation; without it the callback would be refused,
          // so do not leave for the provider at all
          var g = markerGen();
          if (g === null || !intentsPut({ gen: g, at: now() })) return closed('SIGNIN_INTENT_UNAVAILABLE');
          try { st.navigations++; navigate(url); } catch (e) { return closed('SIGNIN_START_FAILED'); }
          stopRedirectTimer();
          redirectTimer = setTimeout(function () { redirectTimer = null; if (ep === st.epoch && st.status === 'REDIRECTING') closed('SIGNIN_REDIRECT_TIMEOUT'); }, redirectTimeoutMs);
          emit(); return view();
        });
      },
      /** the page came back (e.g. browser Back restored it) without a callback: the attempt is over, gate stays closed */
      abandonRedirect: function () { if (st.status === 'REDIRECTING') closed('SIGNIN_CANCELLED'); return view(); },
      /** another tab signed out (marker set there): latch and clear here too; the provider is not asked again */
      crossTabSignedOut: function () {
        if (st.status === 'SIGNED_OUT' && st.userSignedOut) return view();
        stopRedirectTimer(); st.userSignedOut = true; st.status = 'SIGNED_OUT'; st.userId = null; st.bind = null; st.notice = 'SIGNED_OUT_OTHER_TAB';
        clear('SIGNED_OUT'); emit(); return view();
      },
      signOut: function () {
        st.userSignedOut = true;               // IP2-01 latch FIRST: nothing the provider says can reopen the gate from here on
        markerSet();                           // survives a reload / other tabs even if the provider call below fails
        intentsTake();                         // C1-01: a pending intent of this tab is void (its generation is old anyway)
        stopRedirectTimer();
        st.status = 'SIGNED_OUT'; st.userId = null; st.bind = null; st.notice = 'SIGNING_OUT';
        clear('SIGNED_OUT');                 // local first: pages empty, in-flight cancelled, token supply closed
        emit();
        if (!auth || typeof auth.signOut !== 'function') { st.notice = 'SIGNOUT_PROVIDER_UNAVAILABLE'; emit(); return Promise.resolve(view()); }
        var ep = st.epoch, id = 'so.' + newOpId().slice(3);
        track(id);                             // C3-01: announced, so a sign-in elsewhere waits until this sign-out has finished
        var raw = underLock(id, providerSignOut);
        return bounded(function () { return raw; }, signOutTimeoutMs).then(function (r) {
          var ok = r.ok && r.v && r.v.ok === true;
          if (ep === st.epoch && st.status === 'SIGNED_OUT') { st.notice = ok ? 'SIGNED_OUT' : r.timeout ? 'SIGNOUT_PROVIDER_TIMEOUT' : 'SIGNOUT_PROVIDER_FAILED'; emit(); }
          return view();
        });
      },
      deny: function (state) {
        if (!DENIALS[state]) return;
        if (state === 'SIGNED_OUT' || state === 'ACCESS_CHANGED') { st.status = 'SIGNED_OUT'; st.userId = null; st.bind = null; }
        st.notice = state;
        clear(state); emit();
      },
      /** provider reports the current user (initial session, token refresh, sign-in elsewhere, sign-out in another tab) */
      providerUser: function (uid, event) {
        var next = uidOk(uid) ? uid : null;
        if (st.userSignedOut || CLOSED_FLOW[st.status]) {   // latched or mid-flow: provider news never opens the gate
          if (next !== null) { st.ignoredProviderEvents++; }
          return;
        }
        if (st.status === 'INITIALIZING') { settleInit(next, null); return; }
        if (st.status === 'ACTIVE') {
          if (next === st.userId) { gateHolds(); return; }   // same account (token refresh etc.): lifecycle + binding (C4-01)
          if (next === null) { st.userId = null; st.status = 'SIGNED_OUT'; st.bind = null; st.notice = 'SIGNED_OUT'; clear('SIGNED_OUT'); emit(); return; }
          // C3-01: ANOTHER account is never adopted from a notification
          if (!gateHolds()) return;                         // C4-01: a missed sign-out / moved record closes without a CONFLICT
          var r = hasOps ? opsRead() : null;
          if (r && r.state === 'DONE' && r.uid !== next) { conflictClose(r); return; }
          latchClosed('ACCOUNT_CHANGED', 'ACCOUNT_CHANGED'); return;   // a sign-in finished elsewhere: reload / sign in to continue
        }
        if (next === null) return;                          // SIGNED_OUT and not latched: a sign-in completed elsewhere?
        if (!lifeHolds(st.baseGen)) { st.staleAnswers++; latchClosed('SIGNED_OUT_OTHER_TAB'); return; }   // C4-01
        var d = admit(next);
        if (d.ok) { activate(next, d.bind); st.notice = null; emit(); return; }
        if (d.conflict) { conflictClose(d.rec); return; }
        st.ignoredProviderEvents++;
      },
    };
    if (auth && typeof auth.onChange === 'function') { try { auth.onChange(function (uid, event) { s.providerUser(uid, event); }); } catch (e) { /* no change feed */ } }
    if (cb) Promise.resolve().then(finishCallback);
    else if (auth && st.status === 'INITIALIZING') {
      if (typeof auth.initialUser === 'function') {
        bounded(function () { return auth.initialUser(); }, initTimeoutMs).then(function (r) {
          settleInit(r.ok ? r.v : null, r.ok ? null : r.timeout ? 'SIGNIN_CHECK_TIMEOUT' : 'SIGNIN_CHECK_FAILED');
        });
      } else {
        var u0 = null; try { u0 = typeof auth.currentUserId === 'function' ? auth.currentUserId() : null; } catch (e) { u0 = null; }
        settleInit(u0, null);
      }
    }
    return s;
  }
  var exp = { createSession: createSession, DENIALS: DENIALS };
  if (typeof module === 'object' && module.exports) module.exports = exp; else root.KMSkuSession = exp;
})(typeof window !== 'undefined' ? window : this);
