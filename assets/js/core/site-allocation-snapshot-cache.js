// Kitchen Mama Operation System - Site Allocation SNAPSHOT DISPLAY CACHE (SI-ALLOC FULL-DISPLAY-CACHE-5 candidate, KMSAC).
// -----------------------------------------------------------------------------------------------------------------
// CANDIDATE ONLY. One in-memory cache of published snapshot answers (siteAllocationSnapshot.get through KMSAR), shared by
// Site Inventory, its factory popup and Order Planning so one loaded generation is reused across views.
//
// Views (each its own key and contract; never substituted for one another):
//   SITE                  default Site Inventory answer (OVERSEAS + FACTORY units of one site)       KMSAR.load
//   ORDER_PLANNING_STOCK  Order Planning stock unit of one site (OP_STOCK, ORDER_PLANNING context)   KMSAR.loadView
//   FACTORY_POOLS         whole factory pools of named SKUs (FACTORY_POOL unit)                        KMSAR.loadView
//
// Rules:
//   - Key = session key + view + site (case- and space-insensitive) [+ SKU list for FACTORY_POOLS] + NEW. LIKE_NEW is never
//     read or cached here: it stays on its original path.
//   - Single flight: concurrent loads of one key join ONE request. FDC-R5: every caller (the first one included) receives
//     its OWN deep copy of the result; nobody can change what another caller or the cache holds.
//   - Only READY / STALE answers are kept, for at most TTL_MS. NOT_READY / ERROR / UNSUPPORTED are returned and never kept.
//   - FDC-R3 session: the key starts with a session generation read from the existing password-access module's public
//     surface (KM.passwordAccess.isSignedIn). Signed out / unreadable -> nothing is served from or stored in the cache and
//     everything is dropped; every new sign-in starts a new generation (old answers can never be reused after a logout /
//     re-login / expiry the module reports). A server answer with an authentication / session code drops everything.
//     A token rotation the module does not report as a sign-out cannot be seen here; TTL_MS only stops re-serving it from the cache.
//   - CODEX7: the shipped auth module emits a generation on restore, sign-out and every successful sign-in.
//     Cache reads compare it before and after I/O; no token is read. Equal-expiry sign-ins remain distinguishable.
//   - Source writes: an answer is kept or returned only while this tab's source-write epoch (KM.DB.sourceWriteEpoch, which
//     every canonical source writer of the db-api bumps at dispatch and settle) is unchanged since the read was SENT; if it
//     changed, the answer is returned as SUPERSEDED (reason SOURCE_WRITE_DURING_READ, no envelope) and the caller re-reads
//     once or shows unavailable (FDC-4). A db without sourceWriteEpoch cannot be observed this way. Writes by
//     other tabs / users / schedules are bounded by TTL_MS and by the server's own STALE verdict on the next read.
//   - FDC-R4 generations: per unit the cache keeps the newest ACCEPTED generation (the floor). An incoming answer whose unit
//     generation differs from the floor is NEWER only when (a) its request was sent after the floor was accepted (the server
//     publishes a unit's generations in order and a reader follows the current pointer), or (b) both carry the server's
//     publish start time (units[u].startedAtMs) and the incoming one is later. NEWER -> every other answer holding the old
//     generation is dropped (DROPPED event, consumers re-read) and the floor moves. OLDER or not provably ordered -> the
//     answer is NOT stored and is returned as SUPERSEDED (the caller re-reads). Contradictory evidence -> both dropped.
//     Generation ids are never compared as text.
//   - A result of an older epoch is never stored (a late response cannot repopulate the cache after an invalidation).
//   - No timers, no background refresh, no recompute request. Display only: nothing here feeds Submit / Confirm,
//     allocation, reservation or shipping. Those owners re-validate current authoritative data themselves.
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; }
  if (typeof window !== 'undefined') {
    window.KM = window.KM || {}; window.KM.siteAllocationSnapshotCache = api; window.KMSAC = api;
    // FDC-R3: the production session lifecycle (no token is read, stored or exposed; only the signed-in boolean).
    api.setSessionKeyProvider(api.defaultSessionKey);
    // Loaded after operation-system-db-api.js: observe its source-changing writers now (no request is sent).
    if (window.KM.DB) { try { api.observeWriters(window.KM.DB); } catch (e) {} }
  }
  if (typeof root !== 'undefined' && root) { root.KMSAC = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var TTL_MS = 300000;
  var MAX_ENTRIES = 64;
  var VIEWS = { SITE: 1, ORDER_PLANNING_STOCK: 1, FACTORY_POOLS: 1 };
  // Writers wrapped only to EMIT an invalidation event at once (pages repaint). The authority is the epoch check below,
  // which covers every canonical writer of the db-api, wrapped here or not.
  var SOURCE_WRITERS = ['updateShippingPlanStatus', 'createShipmentFromPlan', 'confirmShipmentAndDispatch', 'cancelShipmentDraft', 'updateShipment',
    'upsertShippingAllocationDraftAtomic', 'cancelShippingAllocationDraft', 'submitAllocationDraftsToShippingPlans', 'submitShippingAllocationDrafts',
    'updateShippingPlanLineQty', 'adjustFactoryInventory', 'adjustOverseasInventory', 'factoryInventoryImportCommit', 'receivePurchaseOrderLines', 'importCommit'];
  var AUTH_CODE = /(AUTH|SESSION|SIGN_?IN|LOGIN|ACCESS_DENIED)/;

  var entries = {};       // key -> { epoch, view, state, env, snapshot, generationKey, units, at, src, flight, seq }
  var floors = {};        // unitKey -> { gen, startedAtMs, acceptSeq }   (this epoch only)
  var epoch = 0, seq = 0;
  var listeners = [];
  var sessionProvider = null, lastSession = null;
  var authState = { wasSignedIn: false, generation: 0, lastExpiry: null };
  var dbRef = null;
  var counters = { hits: 0, misses: 0, joined: 0, superseded: 0, invalidations: 0, dropped: 0, bypassed: 0 };

  function str(v) { return String(v === undefined || v === null ? '' : v).trim(); }
  function siteKey(scope) { scope = scope || {}; return [str(scope.company), str(scope.country), str(scope.marketplace)].join('||').toLowerCase(); }
  function copy(v) { return v === null || v === undefined ? v : JSON.parse(JSON.stringify(v)); }
  function emit(evt) { listeners.slice().forEach(function (fn) { try { fn(evt); } catch (e) {} }); }

  // CODEX7: real password-access.js now publishes a per-login generation and change event.
  // Expiry uniqueness is not assumed. The old boolean/expiry path remains only for legacy adapters.
  // No session token is read or included in cache keys, events or evidence.
  function bindAuthModule(pa) {
    if (authState.moduleRef === pa) return;
    if (typeof authState.unsubscribe === 'function') { try { authState.unsubscribe(); } catch (e) {} }
    if (authState.moduleRef) invalidate('AUTH_MODULE_CHANGED');
    authState.moduleRef = pa; authState.wasSignedIn = false; authState.lastModuleGeneration = null; authState.lastExpiry = null;
    authState.unsubscribe = null;
    if (typeof pa.onSessionChange === 'function') {
      authState.unsubscribe = pa.onSessionChange(function () {
        authState.wasSignedIn = false; authState.lastModuleGeneration = null; authState.lastExpiry = null;
        lastSession = null; invalidate('SESSION_CHANGED');
      });
    }
  }
  // ---- session (FDC-R3) --------------------------------------------------------------------------------------------
  // Reads only the public boolean of the existing password-access module. 'SIGNED_IN#n' changes with every new sign-in.
  function defaultSessionKey() {
    var pa = typeof window !== 'undefined' && window.KM ? window.KM.passwordAccess : null;
    if (!pa || typeof pa.isSignedIn !== 'function') return 'NO_AUTH_MODULE';
    try { bindAuthModule(pa); } catch (bindError) { return 'SESSION_UNREADABLE'; }
    var signed;
    try { signed = pa.isSignedIn() === true; } catch (e) { return 'SESSION_UNREADABLE'; }
    if (!signed) { authState.wasSignedIn = false; authState.lastExpiry = null; authState.lastModuleGeneration = null; return 'SIGNED_OUT'; }
    if (typeof pa.sessionGeneration === 'function') {
      var moduleGeneration;
      try { moduleGeneration = pa.sessionGeneration(); } catch (generationError) { return 'SESSION_UNREADABLE'; }
      if (!Number.isSafeInteger(moduleGeneration) || moduleGeneration < 0) return 'SESSION_UNREADABLE';
      if (!authState.wasSignedIn || authState.lastModuleGeneration !== moduleGeneration) authState.generation++;
      authState.wasSignedIn = true; authState.lastModuleGeneration = moduleGeneration;
      return 'SIGNED_IN#' + authState.generation;
    }
    // Compatibility only: legacy adapters expose expiry but cannot prove every login boundary.
    // The shipped auth module uses sessionGeneration/onSessionChange above, including equal-expiry logins.
    var exp = null;
    if (typeof pa.diagnostics === 'function') {
      try { var dg = pa.diagnostics(); exp = dg && typeof dg.expiresAt === 'string' && dg.expiresAt ? dg.expiresAt : null; }
      catch (e2) { return 'SESSION_UNREADABLE'; }
    }
    if (!authState.wasSignedIn) { authState.wasSignedIn = true; authState.generation++; }
    else if (exp !== null && authState.lastExpiry !== null && exp !== authState.lastExpiry) authState.generation++;
    if (exp !== null) authState.lastExpiry = exp;
    return 'SIGNED_IN#' + authState.generation;
  }
  function sessionKey() {
    var s;
    try { s = sessionProvider ? str(sessionProvider()) : ''; } catch (e) { s = 'SESSION_UNREADABLE'; }
    if (lastSession !== null && s !== lastSession) invalidate('SESSION_CHANGED');
    lastSession = s;
    return s;
  }
  var NOT_CACHEABLE = { '': 1, SIGNED_OUT: 1, SESSION_UNREADABLE: 1, NO_AUTH_MODULE: 1 };
  function cacheable(session) { return !Object.prototype.hasOwnProperty.call(NOT_CACHEABLE, String(session)); }

  // ---- source-write epoch --------------------------------------------------------------------------------------------
  function srcToken() {
    var db = dbRef || (typeof window !== 'undefined' && window.KM ? window.KM.DB : null);
    if (!db || typeof db.sourceWriteEpoch !== 'function') return 'NO_EPOCH';
    try { var e = db.sourceWriteEpoch() || {}; return 'P' + str(e.planning) + 'E' + str(e.exposure); } catch (x) { return 'EPOCH_UNREADABLE'; }
  }

  // ---- keys / units ------------------------------------------------------------------------------------------------
  function viewOf(opts) { var v = str(opts && opts.view) || 'SITE'; return VIEWS[v] ? v : null; }
  function skuList(skus) {
    var seen = {}, out = [];
    (Array.isArray(skus) ? skus : []).forEach(function (s) { var k = str(s).toUpperCase(); if (k && !seen[k]) { seen[k] = 1; out.push(k); } });
    return out.sort();
  }
  function keyOf(view, scope, skus, session) {
    return session + '#' + view + '#' + (view === 'FACTORY_POOLS' ? 'SKUS:' + skuList(skus).join(',') : siteKey(scope)) + '#NEW';
  }
  // Unit generations of an answer: { unitKey: { gen, startedAtMs } }.
  function unitsOf(env) {
    var snap = env && env.meta && env.meta.siteAllocationSnapshot, out = {};
    var units = snap && snap.units;
    if (units && typeof units === 'object') Object.keys(units).sort().forEach(function (u) {
      var s = units[u] && units[u].startedAtMs;
      out[u] = { gen: str(units[u] && units[u].generation), startedAtMs: typeof s === 'number' && isFinite(s) ? s : null };
    });
    return out;
  }
  function generationKey(env) {
    var u = unitsOf(env), m = (env && env.meta) || {};
    return Object.keys(u).map(function (k) { return k + '=' + u[k].gen; }).join(',') + '#' + str(m.sourceRevision) + '#' + str(m.calculationDate);
  }

  function valid(e, now) { return !!e && e.epoch === epoch && (e.state === 'READY' || e.state === 'STALE') && !!e.env && now - e.at < TTL_MS && e.src === srcToken(); }
  function resultOf(e, fromCache) {
    var env = copy(e.env);
    return { outcome: e.state === 'READY' ? 'APPLIED_READY' : 'APPLIED_STALE', state: e.state, view: e.view, env: env,
      snapshot: env && env.meta ? env.meta.siteAllocationSnapshot : copy(e.snapshot),
      generationKey: e.generationKey, fromCache: !!fromCache, superseded: false, storedAt: e.at,
      stateInfo: { state: e.state, snapshot: copy(e.snapshot), refresh: copy(e.refresh) || null, refreshRequested: false } };
  }

  // ---- FDC-R4: order an incoming answer against the accepted floors ---------------------------------------------------
  function order(units, sentSeq) {
    var verdict = 'SAME', newer = [];
    Object.keys(units).forEach(function (u) {
      var f = floors[u], x = units[u];
      if (!f || !x.gen || f.gen === x.gen) return;
      var byTime = f.startedAtMs !== null && x.startedAtMs !== null ? (x.startedAtMs > f.startedAtMs ? 1 : (x.startedAtMs < f.startedAtMs ? -1 : 0)) : null;
      var afterAccept = sentSeq > f.acceptSeq;
      var v;
      if (afterAccept && (byTime === -1 || byTime === 0)) v = 'CONFLICT';
      else if (afterAccept || byTime === 1) v = 'NEWER';
      else if (byTime === -1) v = 'OLDER';
      else v = 'UNORDERED';   // concurrent requests without (or with equal) publish times
      if (v === 'NEWER') newer.push(u);
      var rank = { SAME: 0, NEWER: 1, UNORDERED: 2, OLDER: 3, CONFLICT: 4 };
      if (rank[v] > rank[verdict]) verdict = v;
    });
    return { verdict: verdict, newer: newer };
  }
  function dropHolding(unitList, keepKey, reason) {
    Object.keys(entries).forEach(function (k) {
      if (k === keepKey) return;
      var e = entries[k];
      if (!e || !e.units || e.flight) return;
      if (unitList.some(function (u) { return Object.prototype.hasOwnProperty.call(e.units, u); })) {
        delete entries[k]; counters.dropped++; emit({ type: 'DROPPED', reason: reason, key: k, view: e.view });
      }
    });
  }
  function trim() {
    var keys = Object.keys(entries).filter(function (k) { return !entries[k].flight; });
    if (keys.length <= MAX_ENTRIES) return;
    keys.sort(function (a, b) { return entries[a].at - entries[b].at; });
    keys.slice(0, keys.length - MAX_ENTRIES).forEach(function (k) { delete entries[k]; });
  }

  // opts = { reader (KMSAR), db, view ('SITE' | 'ORDER_PLANNING_STOCK' | 'FACTORY_POOLS'), scope, skus, force, now() }
  // Resolves { outcome, state, view, env, snapshot, generationKey, code, fromCache, superseded }. Never throws.
  function load(opts) {
    opts = opts || {};
    var scope = opts.scope || {}, now = typeof opts.now === 'function' ? opts.now : function () { return Date.now(); };
    var view = viewOf(opts);
    if (!view) return Promise.resolve({ outcome: 'UNSUPPORTED', state: 'VIEW_UNKNOWN', superseded: false });
    if (str(scope.inventoryCondition).toUpperCase() === 'LIKE_NEW') return Promise.resolve({ outcome: 'UNSUPPORTED', state: 'NOT_APPLICABLE', view: view, superseded: false });
    if (opts.db) { dbRef = opts.db; observeWriters(opts.db); }   // idempotent: each writer is wrapped once (__siasCache)
    var reader = opts.reader, readFn = view === 'SITE' ? 'load' : 'loadView';
    if (!reader || typeof reader[readFn] !== 'function') return Promise.resolve({ outcome: 'UNSUPPORTED', state: 'READER_UNAVAILABLE', view: view, superseded: false });
    var session = sessionKey(), store = cacheable(session);
    if (!store) { dropAllIfAny('SESSION_NOT_SIGNED_IN'); counters.bypassed++; }
    var key = keyOf(view, scope, opts.skus, session), e = entries[key], t = now();
    if (store && e && e.flight && e.epoch === epoch) { counters.joined++; return e.flight.then(copy); }
    if (store && !opts.force && valid(e, t)) { counters.hits++; return Promise.resolve(resultOf(e, true)); }
    counters.misses++;
    var myEpoch = epoch, applied = null, lastState = null, sentSeq = ++seq, sentSrc = srcToken();
    var rec = { epoch: myEpoch, view: view, state: 'LOADING', env: null, snapshot: null, generationKey: '', units: null, at: t, src: sentSrc, flight: null };
    if (store) entries[key] = rec;
    var req = { db: opts.db, scope: { company: scope.company, country: scope.country, marketplace: scope.marketplace, inventoryCondition: 'NEW' },
      onApply: function (env, info) { applied = { env: env, stale: !!(info && info.stale), snapshot: info && info.snapshot }; },
      onState: function (st) { if (st && st.state !== 'LOADING') lastState = st; } };
    if (view !== 'SITE') { req.view = view; req.skus = skuList(opts.skus); }
    rec.flight = Promise.resolve().then(function () { return reader[readFn](req); }).then(function (r) {
      r = r || { outcome: 'ERROR', state: 'ERROR', code: 'SNAPSHOT_READER_NO_RESULT' };
      rec.flight = null;
      // FDC-3: re-read the actual session BEFORE accepting, storing or returning anything (no other read is needed).
      var settledSession = sessionKey();
      if (settledSession !== session) {
        if (entries[key] === rec) delete entries[key];
        dropAllIfAny('SESSION_CHANGED');
        counters.superseded++;
        return { outcome: 'ERROR', state: 'ERROR', view: view, code: 'SNAPSHOT_SESSION_CHANGED', superseded: false, fromCache: false, sessionChanged: true };
      }
      // Signed out (or unreadable) at both ends: nothing is returned for application either.
      if (settledSession === 'SIGNED_OUT' || settledSession === 'SESSION_UNREADABLE') {
        if (entries[key] === rec) delete entries[key];
        return { outcome: 'ERROR', state: 'ERROR', view: view, code: 'SNAPSHOT_NOT_SIGNED_IN', superseded: false, fromCache: false };
      }
      if (r.outcome === 'ERROR' && AUTH_CODE.test(str(r.code))) { invalidate('SESSION_DENIED_BY_SERVER'); return { outcome: 'ERROR', state: 'ERROR', view: view, code: r.code, superseded: false, stateInfo: copy(lastState) }; }
      if (myEpoch !== epoch || (store && entries[key] !== rec)) {
        if (entries[key] === rec) delete entries[key];
        counters.superseded++;
        return { outcome: 'SUPERSEDED', state: 'SUPERSEDED', view: view, superseded: true, reason: 'EPOCH_ADVANCED' };
      }
      if ((r.outcome === 'APPLIED_READY' || r.outcome === 'APPLIED_STALE') && applied && applied.env) {
        // FDC-4 (FDC3-CX-02): a source write between sending and receiving makes this answer non-applicable. It is NOT
        // returned for display (no envelope), not stored and does not move the generation floors; the caller re-reads once
        // (bounded) or shows unavailable. Applies whether or not the session is cacheable.
        if (srcToken() !== sentSrc) {
          if (entries[key] === rec) delete entries[key];
          counters.superseded++;
          return { outcome: 'SUPERSEDED', state: 'SUPERSEDED', view: view, superseded: true, reason: 'SOURCE_WRITE_DURING_READ', fromCache: false };
        }
        var units = unitsOf(applied.env), ord = order(units, sentSeq);
        if (ord.verdict === 'CONFLICT') {
          dropHolding(Object.keys(units), null, 'GENERATION_CONFLICT');
          Object.keys(units).forEach(function (u) { delete floors[u]; });
          if (entries[key] === rec) delete entries[key];
          counters.superseded++;
          return { outcome: 'SUPERSEDED', state: 'SUPERSEDED', view: view, superseded: true, reason: 'GENERATION_CONFLICT' };
        }
        if (ord.verdict === 'OLDER' || ord.verdict === 'UNORDERED') {
          if (entries[key] === rec) delete entries[key];
          counters.superseded++;
          return { outcome: 'SUPERSEDED', state: 'SUPERSEDED', view: view, superseded: true, reason: ord.verdict === 'OLDER' ? 'OLDER_GENERATION' : 'GENERATION_NOT_ORDERED' };
        }
        rec.state = r.outcome === 'APPLIED_READY' ? 'READY' : 'STALE';
        rec.env = copy(applied.env); rec.snapshot = copy(applied.snapshot || (applied.env.meta && applied.env.meta.siteAllocationSnapshot) || null);
        rec.units = units; rec.generationKey = generationKey(applied.env); rec.at = now();
        rec.refresh = lastState && lastState.refresh ? copy(lastState.refresh) : null;
        // FDC-4 reviewed policy: no cacheable identity (no auth module / no provider; signed-out and unreadable sessions were
        // refused above). The answer of THIS read, with no source write during it, is shown once and never kept: the page
        // still needs a value and the server enforces its own session check. Every later read goes to the server. It does
        // not move the generation floors or drop other answers either: a not-kept answer leaves the cache state untouched
        // (FDC-3 moved the floors here, so the next peek's drop fired an invalidation and a consumer repaint re-read in a loop).
        if (!store) {
          if (entries[key] === rec) delete entries[key];
          var t = resultOf(rec, false); t.transient = true; t.transientReason = 'NO_SESSION_IDENTITY';
          return t;
        }
        var acceptSeq = ++seq;
        if (ord.newer.length) dropHolding(ord.newer, key, 'GENERATION_ADVANCED');
        Object.keys(units).forEach(function (u) { if (units[u].gen) floors[u] = { gen: units[u].gen, startedAtMs: units[u].startedAtMs, acceptSeq: acceptSeq }; });
        trim();
        emit({ type: 'STORED', key: key, view: view, state: rec.state, generationKey: rec.generationKey });
        return resultOf(rec, false);
      }
      if (entries[key] === rec) delete entries[key];   // NOT_READY / ERROR / UNSUPPORTED are never retained
      return { outcome: r.outcome, state: r.state, view: view, code: r.code || null, refresh: copy(r.refresh) || null, superseded: false, stateInfo: copy(lastState) };
    }, function () {
      rec.flight = null;
      if (entries[key] === rec) delete entries[key];
      return { outcome: 'ERROR', state: 'ERROR', view: view, code: 'SNAPSHOT_CACHE_LOAD_THREW', superseded: false };
    });
    return rec.flight.then(copy);
  }

  // Synchronous read of a valid cached answer (no request). null when absent, expired, of an older epoch, after a source
  // write, or when no one is signed in. opts.view / opts.skus select the view (default SITE).
  function peek(scope, now, opts) {
    opts = opts || {};
    var view = viewOf(opts), session = sessionKey();
    if (!view || !cacheable(session)) { if (!cacheable(session)) dropAllIfAny('SESSION_NOT_SIGNED_IN'); return null; }
    var e = entries[keyOf(view, scope, opts.skus, session)];
    return valid(e, typeof now === 'number' ? now : Date.now()) ? resultOf(e, true) : null;
  }

  // Drops everything only when something is held: a signed-out page repainting on every event cannot loop.
  function dropAllIfAny(reason) { if (Object.keys(entries).length || Object.keys(floors).length) invalidate(reason); }
  function invalidate(reason, scope, opts) {
    counters.invalidations++;
    if (scope) {
      var view = viewOf(opts || {}) || 'SITE', k = keyOf(view, scope, opts && opts.skus, lastSession === null ? '' : lastSession);
      if (entries[k]) delete entries[k];   // an answer on its way for this key is then returned as SUPERSEDED (never stored)
      emit({ type: 'INVALIDATED', reason: str(reason) || 'UNSPECIFIED', key: k, view: view });
      return;
    }
    epoch++;
    entries = {}; floors = {};
    emit({ type: 'INVALIDATED', reason: str(reason) || 'UNSPECIFIED', key: null });
  }

  // Wrap source-changing writers to emit an invalidation when one starts and again when it settles (success or failure).
  function observeWriters(db) {
    if (!db) return 0;
    var n = 0;
    SOURCE_WRITERS.forEach(function (name) {
      var original = db[name];
      if (typeof original !== 'function' || original.__siasCache) return;
      var wrapped = function () {
        invalidate('SOURCE_WRITE');
        var result;
        function settled() { invalidate('SOURCE_WRITE'); }
        try { result = original.apply(this, arguments); } catch (e) { settled(); throw e; }
        return Promise.resolve(result).then(function (r) { settled(); return r; }, function (e) { settled(); throw e; });
      };
      wrapped.__siasCache = true;
      for (var p in original) { if (Object.prototype.hasOwnProperty.call(original, p) && !(p in wrapped)) wrapped[p] = original[p]; }
      db[name] = wrapped; n++;
    });
    return n;
  }

  function setSessionKeyProvider(fn) { sessionProvider = typeof fn === 'function' ? fn : null; lastSession = null; }
  function subscribe(fn) { if (typeof fn === 'function' && listeners.indexOf(fn) < 0) listeners.push(fn); return function () { var i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); }; }
  function stats() { var c = {}; for (var k in counters) c[k] = counters[k]; c.entries = Object.keys(entries).length; c.epoch = epoch; c.floors = Object.keys(floors).length; return c; }
  function _resetForTest() { if (typeof authState.unsubscribe === 'function') authState.unsubscribe(); entries = {}; floors = {}; epoch = 0; seq = 0; listeners = []; sessionProvider = null; lastSession = null; dbRef = null; authState = { wasSignedIn: false, generation: 0, lastExpiry: null }; for (var k in counters) counters[k] = 0; }

  return { TTL_MS: TTL_MS, MAX_ENTRIES: MAX_ENTRIES, SOURCE_WRITERS: SOURCE_WRITERS.slice(), VIEWS: Object.keys(VIEWS), siteKey: siteKey, generationKey: generationKey,
    load: load, peek: peek, invalidate: invalidate, observeWriters: observeWriters, setSessionKeyProvider: setSessionKeyProvider,
    defaultSessionKey: defaultSessionKey, subscribe: subscribe, stats: stats, _resetForTest: _resetForTest };
});
