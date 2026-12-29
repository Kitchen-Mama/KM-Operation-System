/* SKU-DEV-CONNECT-4 (from CONNECT-3) — callback-URL handling, the sign-out marker / generation and the sign-in intent for the
 * isolated Dev boot. CANDIDATE.
 * Pure helpers (testable in Node with fake location / history / storage objects). Not part of sku-api-mode.js (PG06: the
 * renderer never touches location or storage).
 *
 * readCallback(loc, cfg): on the configured callback path ONLY, take `code` / `error` out of the query (and an `error`
 *   from the fragment, which is where a provider error can arrive). Returns null on any other path.
 * cleanUrl(loc, history, cfg): replaceState to the configured app path, with no query and no fragment, BEFORE the code is
 *   exchanged, so the code never stays in the address bar, the history entry or a later Referer. Returns whether the
 *   address is clean afterwards (observable as session.view().callback.urlCleaned).
 * The full callback URL, the code and any token are never logged or stored here.
 * createMarker(storage, key, genKey): "the user signed out here" as the literal '1' — no token, no user id, no timestamp —
 *   plus (C1-01) the SIGN-OUT GENERATION under genKey: a decimal counter that set() raises and nothing lowers. clear()
 *   (a completed sign-in) removes only the flag, never the generation. generation() is 0 when absent and null when the
 *   stored value is not a plain counter (unknown -> the session fails closed; the next set() restarts it at the clock).
 * createIntentStore(storage, key) (C1-01): the SIGN-IN INTENT { gen, at } of THIS tab, kept in TAB-SCOPED storage
 *   (sessionStorage in the boot, which survives the provider redirect in the same tab but is not shared with other tabs).
 *   take() reads and REMOVES it (single use); anything malformed reads as null. No code, token, verifier or user id.
 * C2-01 (CONNECT-3): the marker also keeps the EXCHANGE OPERATION record under EXCHANGE_KEY in the same shared storage:
 *   '<opId>|PENDING' | '<opId>|ABANDONED' | '<opId>|DONE'. opId is an opaque page-made label (no code, token or user id).
 *   exchangeBegin(id) writes PENDING (the newest exchange owns the record); exchangeEnd(id, state) rewrites it ONLY while the
 *   record still names id (an older operation can never overwrite a newer one) and returns whether it did; exchangeRead()
 *   returns { id, state } ({ id:null, state:'NONE' } when absent) or null when the stored value is malformed (unknown ->
 *   the session fails closed). Check-then-write in one tab is synchronous; across tabs it is not a lock, which is why the
 *   session ALSO re-checks the record and the identity before it uses anything.
 * C3-01 (CONNECT-4): the record also BINDS the honoured identity and can be marked CONFLICT:
 *   '<opId>|PENDING' | '<opId>|ABANDONED' | '<opId>|CONFLICT' | '<opId>|DONE|<userId>'. The user id is the provider's
 *   non-secret account id that the SDK already keeps in the same origin storage; no code, token or verifier is stored.
 *   A CONNECT-3 style '<opId>|DONE' (no user id) is malformed now -> read as null -> fail closed.
 *   exchangeEnd(id, state, uid) is a compare-and-set: only while the record names id AND is still PENDING (a CONFLICT can
 *   never be turned into DONE); DONE needs a well-formed uid. exchangeConflict(id) turns '<id>|PENDING' / '<id>|DONE|..'
 *   into '<id>|CONFLICT'.
 *   CLEANUP SET (CLEANING_KEY): the space-separated opaque ids of cleanups (local sign-outs) that have been announced and
 *   not finished. A page adds its id BEFORE it decides / calls signOut and removes it when the signOut call has settled;
 *   a new exchange waits for the set to empty, so an older cleanup cannot finish after (and wipe) a newer login.
 *   cleaningRead() -> [ids] ([] when absent) | null when malformed. Across tabs this read-modify-write is not atomic; the
 *   session covers that with the browser lock liveness check and a post-cleanup check (see km-sku-session.js).
 */
(function (root) {
  'use strict';
  var CODE_MAX = 2048, ERR_RE = /^[a-z_]{1,64}$/;
  function param(search, name) {
    if (typeof search !== 'string' || search.length < 2) return null;
    var parts = search.replace(/^[?#]/, '').split('&');
    for (var i = 0; i < parts.length; i++) {
      var kv = parts[i].split('='), k = kv[0];
      if (k !== name) continue;
      try { return decodeURIComponent((kv.slice(1).join('=') || '').replace(/\+/g, ' ')); } catch (e) { return ''; }
    }
    return null;
  }
  function readCallback(loc, cfg) {
    if (!loc || !cfg || typeof cfg.callbackPath !== 'string' || loc.pathname !== cfg.callbackPath) return null;
    var code = param(loc.search, 'code'), qe = param(loc.search, 'error'), he = param(loc.hash, 'error');
    var error = qe || he || null;
    if (error !== null && !ERR_RE.test(error)) error = 'invalid_error';
    if (code !== null && (code === '' || code.length > CODE_MAX)) code = null;
    return { code: code, error: error };
  }
  function cleanUrl(loc, history, cfg) {
    try { history.replaceState(null, '', cfg.appPath); } catch (e) { return false; }
    return loc.pathname === cfg.appPath && (loc.search === '' || loc.search === '?') && (loc.hash === '' || loc.hash === '#');
  }
  var GEN_RE = /^(0|[1-9][0-9]{0,14})$/;
  var OP_ID_RE = /^[a-z0-9.]{1,64}$/, OP_REC_RE = /^([a-z0-9.]{1,64})\|(PENDING|ABANDONED|CONFLICT)$/;
  var OP_DONE_RE = /^([a-z0-9.]{1,64})\|DONE\|([A-Za-z0-9_.:-]{1,128})$/, UID_RE = /^[A-Za-z0-9_.:-]{1,128}$/;
  var CLEANING_RE = /^[a-z0-9.]{1,64}( [a-z0-9.]{1,64}){0,31}$/, CLEANING_MAX = 32;
  function createMarker(storage, key, genKey) {
    var gk = genKey || GEN_KEY;
    function generation() { var v = storage.getItem(gk); return v === null ? 0 : GEN_RE.test(v) ? Number(v) : null; }
    function exchangeRead() {
      var v = storage.getItem(EXCHANGE_KEY); if (v === null) return { id: null, state: 'NONE' };
      if (typeof v !== 'string') return null;
      var d = OP_DONE_RE.exec(v); if (d) return { id: d[1], state: 'DONE', uid: d[2] };
      var m = OP_REC_RE.exec(v); return m ? { id: m[1], state: m[2] } : null;
    }
    function cleaningRead() {
      var v = storage.getItem(CLEANING_KEY); if (v === null || v === '') return [];
      return typeof v === 'string' && CLEANING_RE.test(v) ? v.split(' ') : null;
    }
    function cleaningWrite(ids) { if (ids.length) storage.setItem(CLEANING_KEY, ids.join(' ')); else storage.removeItem(CLEANING_KEY); }
    return {
      get: function () { return storage.getItem(key) === '1'; },
      set: function () {
        var g = generation();
        storage.setItem(gk, String(g === null ? Date.now() : g + 1));   // a corrupt counter restarts at the clock (ms): above any count reached by sign-outs, and intents expire in minutes
        storage.setItem(key, '1');
      },
      clear: function () { storage.removeItem(key); },
      generation: generation,
      exchangeRead: exchangeRead,
      exchangeBegin: function (id) { if (!OP_ID_RE.test(String(id))) throw new Error('BAD_OP_ID'); storage.setItem(EXCHANGE_KEY, id + '|PENDING'); },
      exchangeEnd: function (id, state, uid) {
        if (state !== 'ABANDONED' && state !== 'DONE') return false;
        if (state === 'DONE' && (typeof uid !== 'string' || !UID_RE.test(uid))) return false;
        var r = exchangeRead(); if (!r || r.id !== id || r.state !== 'PENDING') return false;
        storage.setItem(EXCHANGE_KEY, id + '|' + state + (state === 'DONE' ? '|' + uid : '')); return true;
      },
      exchangeConflict: function (id) {
        var r = exchangeRead(); if (!r || r.id !== id || (r.state !== 'PENDING' && r.state !== 'DONE')) return false;
        storage.setItem(EXCHANGE_KEY, id + '|CONFLICT'); return true;
      },
      cleaningRead: cleaningRead,
      /** announce a cleanup; a malformed set is replaced (its entries were unreadable anyway); full -> throws (caller goes untracked) */
      cleaningAdd: function (id) {
        if (!OP_ID_RE.test(String(id))) throw new Error('BAD_OP_ID');
        var r = cleaningRead() || []; if (r.indexOf(id) >= 0) return true;
        if (r.length >= CLEANING_MAX) throw new Error('CLEANING_FULL');
        r.push(id); cleaningWrite(r); return true;
      },
      cleaningRemove: function (id) { var r = cleaningRead(); if (r === null) return false; var i = r.indexOf(id); if (i < 0) return false; r.splice(i, 1); cleaningWrite(r); return true; },
      /** used only when the session has proven (browser locks) that no cleanup is alive: drop an unreadable set */
      cleaningReset: function () { storage.removeItem(CLEANING_KEY); },
    };
  }
  function createIntentStore(storage, key) {
    var k = key || INTENT_KEY;
    return {
      put: function (rec) { storage.setItem(k, JSON.stringify({ gen: rec.gen, at: rec.at })); },
      take: function () {
        var raw = storage.getItem(k); storage.removeItem(k);
        if (typeof raw !== 'string' || raw.length > 200) return null;
        var o; try { o = JSON.parse(raw); } catch (e) { return null; }
        if (!o || typeof o !== 'object' || Array.isArray(o) || Object.keys(o).sort().join(',') !== 'at,gen') return null;
        return Number.isInteger(o.gen) && o.gen >= 0 && typeof o.at === 'number' && isFinite(o.at) ? { gen: o.gen, at: o.at } : null;
      },
    };
  }
  var MARKER_KEY = 'km.sku.dev.signedOut', GEN_KEY = 'km.sku.dev.signOutGen', INTENT_KEY = 'km.sku.dev.signInIntent', EXCHANGE_KEY = 'km.sku.dev.exchangeOp',
    CLEANING_KEY = 'km.sku.dev.exchangeCleaning';
  var exp = { readCallback: readCallback, cleanUrl: cleanUrl, createMarker: createMarker, createIntentStore: createIntentStore,
    MARKER_KEY: MARKER_KEY, GEN_KEY: GEN_KEY, INTENT_KEY: INTENT_KEY, EXCHANGE_KEY: EXCHANGE_KEY, CLEANING_KEY: CLEANING_KEY };
  if (typeof module === 'object' && module.exports) module.exports = exp; else root.KMSkuAuthCallback = exp;
})(typeof window !== 'undefined' ? window : this);
