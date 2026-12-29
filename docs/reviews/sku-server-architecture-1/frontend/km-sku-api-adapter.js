/* SKU-DEV-CONNECT-2 (from CONNECT-1, PACK-2) — browser adapter for the PACK-1 Dev SKU read API, CANDIDATE. Not wired into Main / Live.
 * KMSkuApi.createSkuApi({ baseUrl, fetch, getAccessToken, timeoutMs, tokenTimeoutMs })
 *
 * Every call SETTLES with a structured result { state, code, status, revision, body } and never rejects (IP1-03):
 *  - token provider throws / rejects / hangs          -> AUTH_CLIENT_ERROR (TOKEN_PROVIDER_FAILED / TOKEN_TIMEOUT); no request sent
 *  - fetch throws synchronously / rejects / hangs      -> NETWORK (NETWORK / TIMEOUT)
 *  - body read rejects / hangs                         -> NETWORK (BODY_READ_FAILED / BODY_TIMEOUT)
 *  - not JSON / not an object / not a Response         -> BAD_RESPONSE (NOT_JSON / NOT_OBJECT / NOT_A_RESPONSE)
 *  - 200 with an unknown code                          -> BAD_RESPONSE (UNKNOWN_SUCCESS_CODE)   (never READY by default)
 *  - 200 missing item / items / page / revision        -> BAD_RESPONSE (MISSING_FIELD)
 *  - 503 DATA_UNAVAILABLE reason SOURCE_CHANGING        -> CHANGING (SOURCE_CHANGING)
 *  - 503 DATA_UNAVAILABLE reason REVISION_MISSING       -> SOURCE_FAILURE (REVISION_MISSING)
 *  - abortAll() (sign-out / revocation)                -> CANCELLED (callers drop it)
 * Results carry codes only: never an exception message, never the upstream body text, never the token.
 * Every timer is cleared when its step settles. Token only in the Authorization header; credentials omitted; GET only —
 * with ONE named exception (CONNECT-1): redeem() = POST /api/redeem with no body, the self-service invitation acceptance that
 * the server already exposes as its only write. It grants nothing by itself (no role, no site).
 * CONNECT-2 (C1-04): filterOptions() = GET /api/sku-filter-options, the lifecycle / category choices for the list filters
 * from the same shared index + revision as the list (never derived from one page on the client).
 * C0-SKU-INTERACTIONS-1 (additive; every pre-C0 call keeps its exact request and classification):
 *  - listSkus accepts categories / lifecycle_groups / series_ids (arrays, sent as one JSON array param each; null in series_ids =
 *    "no series") and content_language; the answer exposes totalMatching and viewer.capabilities (server-computed).
 *  - filterOptions also exposes lifecycleGroups, series (with their categories), noSeries and viewer.
 *  - writes: createSku / patchSku / putFeature / renameSeries send JSON with an Idempotency-Key the CALLER supplies (a retry of an
 *    unknown outcome reuses it, so the server replays instead of creating twice). Their result state is one of
 *      COMMITTED        2xx with a result + revision (replayed: true when the server replayed an earlier commit)
 *      REJECTED         a definite refusal (400 / 404 / 409 other than version / 413 / 415 / field 403): nothing was written
 *      CONFLICT         409 VERSION_CONFLICT (current version returned): nothing was written
 *      NOT_COMMITTED    503 WRITE_NOT_COMMITTED / AUTH_UNAVAILABLE, or no token: nothing was written
 *      OUTCOME_UNKNOWN  network error, timeout, unreadable / malformed answer, 500 / 502 / 504: it MAY have been written
 *      SIGNED_OUT / FORBIDDEN / NOT_PROVISIONED / ACCESS_CHANGED (denials; the caller clears the session)
 *    A write never reports success without the server's own COMMITTED answer.
 */
(function (root) {
  'use strict';
  var STATES = ['READY', 'EMPTY', 'SIGNED_OUT', 'NOT_PROVISIONED', 'FORBIDDEN', 'ACCESS_CHANGED', 'NOT_FOUND', 'QUARANTINED', 'AMBIGUOUS',
    'NOT_SET', 'SERIES_NOT_ASSIGNED', 'STALE', 'CHANGING', 'SOURCE_FAILURE', 'AUTH_SERVICE_DOWN', 'AUTH_CLIENT_ERROR', 'BAD_REQUEST', 'NETWORK',
    'BAD_RESPONSE', 'CANCELLED', 'REDEEMED', 'REDEEM_REFUSED', 'ALREADY_PROVISIONED'];
  var ORIGIN_RE = /^http:\/\/127\.0\.0\.1:559(1[0-9])$/;
  var LIST_KEYS = ['q', 'category', 'lifecycle', 'inventory_condition', 'sort', 'limit', 'cursor'];
  var LIST_ARRAY_KEYS = { categories: 'categories', lifecycleGroups: 'lifecycle_groups', seriesIds: 'series_ids' };   // C0
  var SENSITIVE_KEY = /(^|_)(price|msrp|currency|fx|referral|fee|cost)|Price$|^msrp$|Currency$|^fx|Fee/i;
  var REV_RE = /^[0-9]{1,19}$/;

  function hasSensitive(v) {
    if (Array.isArray(v)) return v.some(hasSensitive);
    if (v && typeof v === 'object') return Object.keys(v).some(function (k) { return SENSITIVE_KEY.test(k) || hasSensitive(v[k]); });
    return false;
  }
  function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }

  /** runs fn() (sync throws included) with a deadline; resolves { ok, v } | { ok:false } | { timeout:true }; the timer is always cleared. */
  function bounded(fn, ms) {
    return new Promise(function (resolve) {
      var done = false;
      var t = setTimeout(function () { if (!done) { done = true; resolve({ timeout: true }); } }, ms);
      function fin(x) { if (!done) { done = true; clearTimeout(t); resolve(x); } }
      Promise.resolve().then(fn).then(function (v) { fin({ ok: true, v: v }); }, function () { fin({ ok: false }); });
    });
  }

  // allowed 200 codes per endpoint kind, and the shape a READY answer must have
  var SUCCESS = {
    me: { OK: 'READY', NOT_PROVISIONED: 'NOT_PROVISIONED' },
    list: { LIST: 'LIST' },
    detail: { FOUND: 'READY' },
    feature: { FOUND: 'READY', FEATURE_NOT_SET: 'NOT_SET', SERIES_NOT_ASSIGNED: 'SERIES_NOT_ASSIGNED' },
    languages: { OK: 'READY' },
    redeem: { REDEEMED: 'REDEEMED' },
    options: { OPTIONS: 'READY' },
    preview: { RENAME_PREVIEW: 'READY' },
  };
  function optList(a) { return Array.isArray(a) && a.every(function (o) { return isObj(o) && typeof o.value === 'string' && o.value !== '' && Number.isInteger(o.count) && o.count >= 0 && typeof o.usable === 'boolean'; }); }
  var REDEEM_REFUSALS = { NOT_INVITED: 1, INVITATION_EXPIRED: 1, INVITATION_REVOKED: 1, INVITATION_ALREADY_CLAIMED: 1, EMAIL_NOT_VERIFIED: 1 };
  function shapeOk(kind, code, b) {
    if (kind === 'me' || kind === 'redeem') return true;
    if (typeof b.source_revision !== 'string' || !REV_RE.test(b.source_revision)) return false;
    if (kind === 'list') return Array.isArray(b.items) && b.items.every(function (i) { return isObj(i) && typeof i.skuId === 'string'; }) &&
      isObj(b.page) && (b.page.nextCursor === null || typeof b.page.nextCursor === 'string') && (b.quarantined === undefined || b.quarantined === null || Array.isArray(b.quarantined));
    if (kind === 'detail') return isObj(b.item) && typeof b.item.skuId === 'string';
    if (kind === 'feature') {
      if (code === 'FOUND') return isObj(b.item) && typeof b.item.seriesId === 'string' && Array.isArray(b.item.bulletPoints);
      if (code === 'FEATURE_NOT_SET') return b.item === null || b.item === undefined;
      return true;
    }
    if (kind === 'options') return optList(b.category) && optList(b.lifecycle);
    if (kind === 'preview') return isObj(b.preview) && Array.isArray(b.preview.affected);
    if (kind === 'languages') return Array.isArray(b.languages) && b.languages.every(function (l) { return isObj(l) && typeof l.language === 'string'; });
    return false;
  }
  function classify(kind, status, body) {
    var code = typeof body.code === 'string' ? body.code : '';
    var reason = typeof body.reason === 'string' ? body.reason : null;
    if (status === 200) {
      var m = SUCCESS[kind] && Object.prototype.hasOwnProperty.call(SUCCESS[kind], code) ? SUCCESS[kind][code] : null;
      if (!m) return { state: 'BAD_RESPONSE', code: 'UNKNOWN_SUCCESS_CODE' };
      if (!shapeOk(kind, code, body)) return { state: 'BAD_RESPONSE', code: 'MISSING_FIELD' };
      if (m === 'LIST') return { state: body.items.length ? 'READY' : 'EMPTY', code: code };
      return { state: m, code: code };
    }
    if (kind === 'redeem' && status === 403 && REDEEM_REFUSALS[code]) return { state: 'REDEEM_REFUSED', code: code };
    if (kind === 'redeem' && status === 409 && code === 'ALREADY_PROVISIONED') return { state: 'ALREADY_PROVISIONED', code: code };
    if (status === 401) return { state: 'SIGNED_OUT', code: code || 'UNAUTHENTICATED' };
    if (status === 403) return { state: code === 'NOT_PROVISIONED' ? 'NOT_PROVISIONED' : code === 'ACCESS_CHANGED' ? 'ACCESS_CHANGED' : 'FORBIDDEN', code: code || 'FORBIDDEN' };
    if (status === 404) return { state: 'NOT_FOUND', code: code || 'NOT_FOUND' };
    if (status === 409) return { state: code === 'CURSOR_STALE' ? 'STALE' : code === 'FEATURE_AMBIGUOUS' ? 'AMBIGUOUS' : 'QUARANTINED', code: code || 'CONFLICT' };
    if (status === 400) return { state: 'BAD_REQUEST', code: code || 'BAD_REQUEST' };
    if (status === 503 && code === 'AUTH_UNAVAILABLE') return { state: 'AUTH_SERVICE_DOWN', code: code };
    if (status === 503 && reason === 'SOURCE_CHANGING') return { state: 'CHANGING', code: 'SOURCE_CHANGING' };
    if (status === 503 && reason === 'REVISION_MISSING') return { state: 'SOURCE_FAILURE', code: 'REVISION_MISSING' };
    return { state: 'SOURCE_FAILURE', code: reason || code || 'HTTP_' + status };
  }

  function createSkuApi(opts) {
    if (!opts || typeof opts.baseUrl !== 'string' || !ORIGIN_RE.test(opts.baseUrl)) throw new Error('SKU_API_BASE_URL_NOT_LOOPBACK');
    if (typeof opts.fetch !== 'function') throw new Error('SKU_API_FETCH_REQUIRED');
    if (typeof opts.getAccessToken !== 'function') throw new Error('SKU_API_TOKEN_PROVIDER_REQUIRED');
    var base = opts.baseUrl, doFetch = opts.fetch;
    var timeoutMs = Number.isInteger(opts.timeoutMs) && opts.timeoutMs > 0 ? opts.timeoutMs : 8000;
    var tokenTimeoutMs = Number.isInteger(opts.tokenTimeoutMs) && opts.tokenTimeoutMs > 0 ? opts.tokenTimeoutMs : 3000;
    var inflight = [];

    function call(path, kind, method) {
      var job = { cancelled: false, stop: null, ctl: typeof AbortController === 'function' ? new AbortController() : null };
      // abortAll() settles the call AT ONCE as CANCELLED, even if the upstream ignores the abort signal (PACK-2 FM26 finding)
      var stopped = new Promise(function (res) { job.stop = res; });
      inflight.push(job);
      function out(r) { var i = inflight.indexOf(job); if (i >= 0) inflight.splice(i, 1); return job.cancelled ? { state: 'CANCELLED', code: 'CANCELLED' } : r; }
      return Promise.race([stopped, bounded(function () { return opts.getAccessToken(); }, tokenTimeoutMs).then(function (t) {
        if (job.cancelled) return null;
        if (t.timeout) return { state: 'AUTH_CLIENT_ERROR', code: 'TOKEN_TIMEOUT' };
        if (!t.ok) return { state: 'AUTH_CLIENT_ERROR', code: 'TOKEN_PROVIDER_FAILED' };
        if (typeof t.v !== 'string' || t.v === '') return { state: 'SIGNED_OUT', code: 'NO_SESSION' };
        var init = { method: method === 'POST' ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + t.v, Accept: 'application/json' }, credentials: 'omit', cache: 'no-store', redirect: 'error' };
        if (job.ctl) init.signal = job.ctl.signal;
        return bounded(function () { return doFetch(base + path, init); }, timeoutMs).then(function (f) {
          if (job.cancelled) return null;
          if (f.timeout) { if (job.ctl) job.ctl.abort(); return { state: 'NETWORK', code: 'TIMEOUT' }; }
          if (!f.ok) return { state: 'NETWORK', code: 'NETWORK' };
          var res = f.v;
          if (!res || typeof res.status !== 'number' || typeof res.text !== 'function') return { state: 'BAD_RESPONSE', code: 'NOT_A_RESPONSE' };
          return bounded(function () { return res.text(); }, timeoutMs).then(function (b) {
            if (job.cancelled) return null;
            if (b.timeout) { if (job.ctl) job.ctl.abort(); return { state: 'NETWORK', code: 'BODY_TIMEOUT', status: res.status }; }
            if (!b.ok || typeof b.v !== 'string') return { state: 'NETWORK', code: 'BODY_READ_FAILED', status: res.status };
            var body;
            try { body = JSON.parse(b.v); } catch (e) { return { state: 'BAD_RESPONSE', code: 'NOT_JSON', status: res.status }; }
            if (!isObj(body)) return { state: 'BAD_RESPONSE', code: 'NOT_OBJECT', status: res.status };
            if (hasSensitive(body.item) || hasSensitive(body.items) || hasSensitive(body.languages)) return { state: 'BAD_RESPONSE', code: 'SENSITIVE_FIELD_PRESENT', status: res.status };
            var c = classify(kind, res.status, body);
            var r = { state: c.state, code: c.code, status: res.status, revision: typeof body.source_revision === 'string' && REV_RE.test(body.source_revision) ? body.source_revision : null };
            if (c.state !== 'BAD_RESPONSE') r.body = body;
            return r;
          });
        });
      })]).then(out, function () { return out({ state: 'BAD_RESPONSE', code: 'ADAPTER_INTERNAL' }); });
    }
    function seg(v) { return encodeURIComponent(String(v)); }      // path ids encoded exactly once
    var WRITE_DENIALS = { NOT_PROVISIONED: 'NOT_PROVISIONED', ACCESS_CHANGED: 'ACCESS_CHANGED' };
    function classifyWrite(status, body) {
      var code = typeof body.code === 'string' ? body.code : '';
      if (status >= 200 && status < 300) {
        if (body.ok === true && isObj(body.result) && typeof body.source_revision === 'string' && REV_RE.test(body.source_revision)) return { state: 'COMMITTED', code: code };
        return { state: 'OUTCOME_UNKNOWN', code: 'MALFORMED_SUCCESS' };
      }
      if (status === 401) return { state: 'SIGNED_OUT', code: code || 'UNAUTHENTICATED' };
      if (status === 403) return code === 'FIELD_NOT_AUTHORIZED' ? { state: 'REJECTED', code: code } : WRITE_DENIALS[code] ? { state: WRITE_DENIALS[code], code: code } : { state: 'FORBIDDEN', code: code || 'FORBIDDEN' };
      if (status === 409) return code === 'VERSION_CONFLICT' ? { state: 'CONFLICT', code: code } : { state: 'REJECTED', code: code || 'CONFLICT' };
      if (status === 400 || status === 404 || status === 405 || status === 413 || status === 415) return { state: 'REJECTED', code: code || 'HTTP_' + status };
      if (status === 503 && (code === 'WRITE_NOT_COMMITTED' || code === 'AUTH_UNAVAILABLE')) return { state: 'NOT_COMMITTED', code: code };
      return { state: 'OUTCOME_UNKNOWN', code: code || 'HTTP_' + status };
    }
    /** C0 writes. key = the caller's Idempotency-Key (16-128 of [A-Za-z0-9_-]); a retry after OUTCOME_UNKNOWN MUST reuse it. */
    function send(method, path, payload, key) {
      if (typeof key !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(key)) return Promise.resolve({ state: 'NOT_COMMITTED', code: 'IDEMPOTENCY_KEY_REQUIRED' });
      var job = { cancelled: false, stop: null, ctl: typeof AbortController === 'function' ? new AbortController() : null };
      var stopped = new Promise(function (res) { job.stop = res; });
      inflight.push(job);
      // a write cancelled by sign-out AFTER dispatch may still have been committed: it settles OUTCOME_UNKNOWN, never CANCELLED-as-nothing
      var dispatched = false;
      function out(r) { var i = inflight.indexOf(job); if (i >= 0) inflight.splice(i, 1); return job.cancelled ? (dispatched ? { state: 'OUTCOME_UNKNOWN', code: 'CANCELLED_AFTER_SEND' } : { state: 'NOT_COMMITTED', code: 'CANCELLED' }) : r; }
      return Promise.race([stopped, bounded(function () { return opts.getAccessToken(); }, tokenTimeoutMs).then(function (t) {
        if (job.cancelled) return null;
        if (t.timeout || !t.ok) return { state: 'NOT_COMMITTED', code: t.timeout ? 'TOKEN_TIMEOUT' : 'TOKEN_PROVIDER_FAILED' };
        if (typeof t.v !== 'string' || t.v === '') return { state: 'SIGNED_OUT', code: 'NO_SESSION' };
        var init = { method: method, headers: { Authorization: 'Bearer ' + t.v, Accept: 'application/json', 'Content-Type': 'application/json', 'Idempotency-Key': key },
          body: JSON.stringify(payload), credentials: 'omit', cache: 'no-store', redirect: 'error' };
        if (job.ctl) init.signal = job.ctl.signal;
        dispatched = true;
        return bounded(function () { return doFetch(base + path, init); }, timeoutMs).then(function (f) {
          if (job.cancelled) return null;
          if (f.timeout) { if (job.ctl) job.ctl.abort(); return { state: 'OUTCOME_UNKNOWN', code: 'TIMEOUT' }; }
          if (!f.ok) return { state: 'OUTCOME_UNKNOWN', code: 'NETWORK' };
          var res = f.v;
          if (!res || typeof res.status !== 'number' || typeof res.text !== 'function') return { state: 'OUTCOME_UNKNOWN', code: 'NOT_A_RESPONSE' };
          return bounded(function () { return res.text(); }, timeoutMs).then(function (b) {
            if (job.cancelled) return null;
            if (b.timeout || !b.ok || typeof b.v !== 'string') return { state: 'OUTCOME_UNKNOWN', code: 'BODY_READ_FAILED', status: res.status };
            var body; try { body = JSON.parse(b.v); } catch (e) { return { state: 'OUTCOME_UNKNOWN', code: 'NOT_JSON', status: res.status }; }
            if (!isObj(body)) return { state: 'OUTCOME_UNKNOWN', code: 'NOT_OBJECT', status: res.status };
            if (hasSensitive(body.result)) return { state: 'OUTCOME_UNKNOWN', code: 'SENSITIVE_FIELD_PRESENT', status: res.status };
            var c = classifyWrite(res.status, body);
            var r = { state: c.state, code: c.code, status: res.status, revision: typeof body.source_revision === 'string' && REV_RE.test(body.source_revision) ? body.source_revision : null };
            if (c.state === 'COMMITTED') { r.result = body.result; r.replayed = body.replayed === true; }
            if (Array.isArray(body.problems)) r.problems = body.problems.filter(function (p) { return isObj(p) && typeof p.field === 'string' && typeof p.code === 'string'; }).map(function (p) { return { field: p.field, code: p.code }; });
            if (typeof body.current_updated_at === 'string' || body.current_updated_at === null) r.currentUpdatedAt = body.current_updated_at;
            if (typeof body.current_name === 'string') r.currentName = body.current_name;
            return r;
          });
        });
      })]).then(out, function () { return out({ state: 'OUTCOME_UNKNOWN', code: 'ADAPTER_INTERNAL' }); });
    }

    return {
      /** sign-out / revocation: every pending call settles as CANCELLED (and its request is aborted). */
      abortAll: function () { inflight.slice().forEach(function (j) { j.cancelled = true; if (j.ctl) { try { j.ctl.abort(); } catch (e) { /* ignore */ } } if (j.stop) j.stop(null); }); },
      pending: function () { return inflight.length; },
      me: function () { return call('/api/me', 'me'); },
      /** the ONLY non-GET: accept an open invitation for the signed-in Google identity (no body; server decides everything) */
      redeem: function () { return call('/api/redeem', 'redeem', 'POST'); },
      listSkus: function (q) {
        var p = [];
        LIST_KEYS.forEach(function (k) { if (q && q[k] !== undefined && q[k] !== null && q[k] !== '') p.push(k + '=' + encodeURIComponent(String(q[k]))); });
        Object.keys(LIST_ARRAY_KEYS).forEach(function (k) { if (q && Array.isArray(q[k]) && q[k].length) p.push(LIST_ARRAY_KEYS[k] + '=' + encodeURIComponent(JSON.stringify(q[k]))); });
        if (q && typeof q.contentLanguage === 'string' && q.contentLanguage !== '') p.push('content_language=' + encodeURIComponent(q.contentLanguage));
        return call('/api/sku-details' + (p.length ? '?' + p.join('&') : ''), 'list').then(function (r) {
          if (r.state === 'READY' || r.state === 'EMPTY') {
            r.items = r.body.items; r.nextCursor = r.body.page.nextCursor; r.quarantined = r.body.quarantined || null;
            r.totalMatching = Number.isInteger(r.body.page.totalMatching) ? r.body.page.totalMatching : null;
            r.viewer = isObj(r.body.viewer) && Array.isArray(r.body.viewer.capabilities) ? { capabilities: r.body.viewer.capabilities.filter(function (c) { return typeof c === 'string'; }) } : { capabilities: [] };
            r.conflictIds = r.items.filter(function (i) { return i.series && i.series.mapping === 'CONFLICT'; }).map(function (i) { return i.skuId; });
          }
          return r;
        });
      },
      skuDetail: function (id) {
        return call('/api/sku-details/' + seg(id), 'detail').then(function (r) {
          if (r.state === 'READY') { r.item = r.body.item; r.seriesConflict = !!(r.item.series && r.item.series.mapping === 'CONFLICT'); }
          if (r.state === 'QUARANTINED') r.reasons = Array.isArray(r.body.reasons) ? r.body.reasons.filter(function (x) { return typeof x === 'string'; }) : [];
          return r;
        });
      },
      /** CONNECT-2: lifecycle / category filter choices (whole authorised index, same revision as the list) */
      filterOptions: function () {
        return call('/api/sku-filter-options', 'options').then(function (r) {
          if (r.state === 'READY') {
            var pick = function (a) { return a.map(function (o) { return { value: o.value, count: o.count, usable: o.usable }; }); };
            r.category = pick(r.body.category); r.lifecycle = pick(r.body.lifecycle);
            r.lifecycleGroups = Array.isArray(r.body.lifecycle_groups) ? r.body.lifecycle_groups.filter(function (g) { return isObj(g) && typeof g.group === 'string' && Number.isInteger(g.count); })
              .map(function (g) { return { group: g.group, canonical: typeof g.canonical === 'string' ? g.canonical : null, count: g.count, raws: Array.isArray(g.raws) ? g.raws.filter(isObj).map(function (x) { return { value: String(x.value), count: x.count }; }) : [] }; }) : [];
            r.series = Array.isArray(r.body.series) ? r.body.series.filter(function (s) { return isObj(s) && typeof s.seriesId === 'string'; })
              .map(function (s) { return { seriesId: s.seriesId, name: typeof s.name === 'string' ? s.name : null, mapping: s.mapping, count: s.count, categories: Array.isArray(s.categories) ? s.categories.filter(function (c) { return typeof c === 'string'; }) : [] }; }) : [];
            r.noSeries = Number.isInteger(r.body.no_series) ? r.body.no_series : 0;
            r.viewer = isObj(r.body.viewer) && Array.isArray(r.body.viewer.capabilities) ? { capabilities: r.body.viewer.capabilities.filter(function (c) { return typeof c === 'string'; }) } : { capabilities: [] };
          }
          return r;
        });
      },
      createSku: function (body, key) { return send('POST', '/api/sku-details', body, key); },
      patchSku: function (id, body, key) { return send('PATCH', '/api/sku-details/' + seg(id), body, key); },
      putFeature: function (body, key) { return send('PUT', '/api/product-features', body, key); },
      renameSeries: function (id, body, key) { return send('PATCH', '/api/product-series/' + seg(id), body, key); },
      renamePreview: function (id) { return call('/api/product-series/' + seg(id) + '/rename-preview', 'preview').then(function (r) { if (r.state === 'READY') r.preview = r.body.preview; return r; }); },
      featureLanguages: function (seriesId) { return call('/api/product-features/languages?series_id=' + encodeURIComponent(String(seriesId)), 'languages'); },
      skuFeature: function (id, language) { return call('/api/sku-details/' + seg(id) + '/product-feature?language=' + encodeURIComponent(String(language)), 'feature'); },
      /** SKU detail + its Handbook text in ONE revision. language is REQUIRED (no default, no fallback language). */
      handbookFor: function (id, language) {
        var self = this;
        if (typeof language !== 'string' || language.trim() === '') return Promise.resolve({ state: 'BAD_REQUEST', code: 'LANGUAGE_REQUIRED' });
        function pair() { return Promise.all([self.skuDetail(id), self.skuFeature(id, language)]); }
        function judge(p) {
          var d = p[0], f = p[1];
          if (d.state === 'CANCELLED' || f.state === 'CANCELLED') return { state: 'CANCELLED', code: 'CANCELLED' };
          if (d.state !== 'READY') return { state: d.state, code: d.code, detail: d, feature: null };
          if (['READY', 'NOT_SET', 'SERIES_NOT_ASSIGNED', 'AMBIGUOUS', 'QUARANTINED', 'NOT_FOUND'].indexOf(f.state) < 0) return { state: f.state, code: f.code, detail: d, feature: f };
          if (d.revision === null || f.revision === null || d.revision !== f.revision) return null;
          return { state: 'READY', detail: d, feature: f, revision: d.revision, featureState: f.state, seriesConflict: d.seriesConflict };
        }
        return pair().then(function (p) {
          var j = judge(p); if (j) return j;
          return pair().then(function (p2) { return judge(p2) || { state: 'CHANGING', code: 'REVISION_DIFFERS', detail: null, feature: null }; });
        });
      },
    };
  }
  var WRITE_STATES = ['COMMITTED', 'REJECTED', 'CONFLICT', 'NOT_COMMITTED', 'OUTCOME_UNKNOWN', 'SIGNED_OUT', 'FORBIDDEN', 'NOT_PROVISIONED', 'ACCESS_CHANGED'];
  var api = { createSkuApi: createSkuApi, STATES: STATES, WRITE_STATES: WRITE_STATES, _classify: classify, _hasSensitive: hasSensitive, _bounded: bounded };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.KMSkuApi = api;
})(typeof window !== 'undefined' ? window : this);
