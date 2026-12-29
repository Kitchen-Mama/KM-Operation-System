/* SKU-DEV-CONNECT-3 (from CONNECT-2, UAT-PREP-1, PACK-2) — page controllers for SKU Details and SKU Handbook over km-sku-api-adapter.js, CANDIDATE.
 * Pure state machines (no DOM): each event returns a Promise of the next view state, and that Promise always settles.
 *
 * createDetailsController(api, { session, limit })   createHandbookController(api, { session, limit })
 * session: KMSkuSession (shared by both pages). Without one, a standalone session is made (tests / harness).
 *
 * IP1-01 — identity boundary: every request records the session epoch; an answer from an older epoch is dropped.
 *   A denial (401 / NOT_PROVISIONED / FORBIDDEN / ACCESS_CHANGED) from ANY request goes to session.deny(), which clears
 *   BOTH pages: list, cursor, selection, detail, languages, chosen language and Handbook text. A CANCELLED answer
 *   (aborted by a clear) is dropped.
 * IP1-02 — retry targets the resource that failed: 'list' (first page), 'more' (next page), 'detail' (the same SKU),
 *   'open' (Handbook open of the same SKU), 'languages' (same series), 'feature' (same SKU + same language). Retry never
 *   picks another SKU or language and does nothing after sign-out. When a reload returns a new revision while a detail of
 *   an older revision is shown, the SAME selection is re-read; if it is gone the detail says NOT_FOUND with notice
 *   SELECTION_GONE — an old detail is never shown beside a newer list.
 * CONNECT-2 (C1-04) — lifecycle / category filters: the choices come from api.filterOptions() (whole authorised index,
 *   same revision as the list), loaded with the first page on load / reload / sign-in, re-read when a list answer carries a
 *   newer revision, retried on their own (retry('options')), cleared with everything else on sign-out / account change
 *   (the chosen filter values too), and never derived from the rows of the current page. clearFilters() resets search +
 *   condition + category + lifecycle and reads page 1. A chosen value missing from newer choices stays chosen and visible
 *   (the list then answers for it); nothing is silently dropped.
 * CONNECT-3 (C2-03, Codex) — choices and list never mix revisions. An options answer becomes usable (status READY, choices
 *   shown) ONLY when its revision equals the revision of the list on screen. Until the list has answered, an options answer is
 *   HELD (status PENDING_LIST, no choices in the view) and is checked when the list answers, whichever finishes first. A
 *   mismatch re-reads the options at most OPTIONS_REREAD_MAX times (no chasing for ever); if they still disagree the status is
 *   STALE (code OPTIONS_REVISION_MISMATCH): no choices are offered, the list stays usable, the options keep their own Retry
 *   (a fresh bounded attempt) and a chosen value stays chosen and visible (never silently switched). A newer list revision
 *   (reload / filter change / paging) re-checks the choices; an answer of an older request, an older session epoch or a
 *   previous account is dropped (oseq / epoch / wipe).
 * Other rules (unchanged from PACK-1): server paging only; STALE cursor restarts from page 1 (LIST_CHANGED), revisions
 *   never stitched; Add / Edit / Import / status change disabled; Handbook language has no default.
 */
(function (root) {
  'use strict';
  var CAPABILITIES = Object.freeze({ canAdd: false, canEdit: false, canImport: false, canChangeStatus: false, reason: 'NO_WRITE_API_IN_THIS_SLICE' });
  var PRICE_COLUMNS_SHOWN = false;   // minimum_price / msrp / selling_price / base_currency are never delivered
  var DENIALS = { SIGNED_OUT: 1, NOT_PROVISIONED: 1, FORBIDDEN: 1, ACCESS_CHANGED: 1 };
  var OPTIONS_REREAD_MAX = 2;        // C2-03: automatic re-reads after a revision mismatch, then STALE

  function sessionFor(opts) {
    if (opts && opts.session) return opts.session;
    var S = (typeof module === 'object' && module.exports && typeof require === 'function') ? require('./km-sku-session.js') : root.KMSkuSession;
    return S.createSession({ assumeActive: true });
  }
  function blankList() { return { items: [], nextCursor: null, revision: null, conflictIds: [], quarantined: null }; }
  function blankOpts() { return { status: 'IDLE', category: [], lifecycle: [], revision: null, error: null }; }
  function failure(r) { return { state: r.state, code: r.code || null }; }
  // call is a thunk so a synchronous throw inside the api object is caught too (IP1-03 / AE07)
  function safe(call, fallback) { var p; try { p = call(); } catch (e) { return Promise.resolve(fallback()); } return Promise.resolve(p).then(null, function () { return fallback(); }); }

  function createDetailsController(api, opts) {
    var sess = sessionFor(opts);
    var lim = opts && Number.isInteger(opts.limit) && opts.limit >= 1 && opts.limit <= 100 ? opts.limit : 50;   // server max 100
    var s = { phase: 'IDLE', query: { q: null, category: null, lifecycle: null, inventory_condition: null, sort: 'sku', limit: lim }, list: blankList(),
      selected: null, detail: null, error: null, notice: null, failed: null, seq: 0, dseq: 0, opts: blankOpts(), oseq: 0, held: null, rereads: 0 };
    // IP2-02: a page that has nothing loaded shows the SESSION's state (INITIALIZING / SIGNED_OUT / SIGNING_IN), so a first
    // signed-out visit offers Sign in instead of an idle page with no way forward.
    function shownPhase(ss) { return ss.status !== 'ACTIVE' && (s.phase === 'IDLE' || s.phase === 'SIGNED_OUT') ? ss.status : s.phase; }
    function view() {
      var ss = sess.view();
      return { phase: shownPhase(ss), query: Object.assign({}, s.query), items: s.list.items.slice(), hasMore: !!s.list.nextCursor, revision: s.list.revision,
        conflictIds: s.list.conflictIds.slice(), quarantined: s.list.quarantined, selected: s.selected, detail: s.detail, error: s.error, notice: s.notice,
        failed: s.failed, session: ss, capabilities: CAPABILITIES, priceColumnsShown: PRICE_COLUMNS_SHOWN,
        filterOptions: { status: s.opts.status, category: s.opts.status === 'READY' ? s.opts.category.slice() : [], lifecycle: s.opts.status === 'READY' ? s.opts.lifecycle.slice() : [],
          revision: s.opts.status === 'READY' ? s.opts.revision : null, error: s.opts.error, rereads: s.rereads } };
    }
    function wipe(reason) {
      s.seq++; s.dseq++; s.oseq++; s.list = blankList(); s.selected = null; s.detail = null; s.failed = null; s.notice = null; s.opts = blankOpts(); s.held = null; s.rereads = 0;
      if (reason === 'SIGNED_OUT' || reason === 'ACCOUNT_CHANGED') { s.query.q = null; s.query.category = null; s.query.lifecycle = null; s.query.inventory_condition = null; }
      if (reason === 'SIGNED_OUT') { s.phase = 'SIGNED_OUT'; s.error = null; }
      else if (reason === 'ACCOUNT_CHANGED') { s.phase = 'IDLE'; s.error = null; s.notice = 'ACCOUNT_CHANGED'; }
      else { s.phase = 'ERROR'; s.error = { state: reason, code: null }; }
    }
    sess.register(wipe);
    function live(ep) { return ep === sess.epoch(); }
    function gate() { return sess.canRequest() && s.phase !== 'SIGNED_OUT'; }
    function reopen() { if (s.phase === 'SIGNED_OUT' && sess.canRequest()) s.phase = 'IDLE'; }

    function fetchDetail(id, why) {
      var my = ++s.dseq, ep = sess.epoch();
      s.selected = id; s.detail = { state: 'LOADING' };
      return safe(function () { return api.skuDetail(id); }, function () { return { state: 'BAD_RESPONSE', code: 'ADAPTER_INTERNAL' }; }).then(function (r) {
        if (!live(ep) || my !== s.dseq || r.state === 'CANCELLED') return view();
        if (DENIALS[r.state]) { sess.deny(r.state); return view(); }
        if (r.state === 'READY') { s.detail = { state: 'READY', item: r.item, seriesConflict: r.seriesConflict, revision: r.revision }; if (s.failed === 'detail') s.failed = null; }
        else if (r.state === 'QUARANTINED') { s.detail = { state: 'QUARANTINED', reasons: r.reasons, revision: r.revision }; if (s.failed === 'detail') s.failed = null; }
        else if (r.state === 'NOT_FOUND') { s.detail = { state: 'NOT_FOUND', revision: r.revision }; if (why === 'REVISION') s.notice = 'SELECTION_GONE'; if (s.failed === 'detail') s.failed = null; }
        else { s.detail = failure(r); s.failed = 'detail'; }
        return view();
      });
    }
    // C2-03: why = 'MISMATCH' spends one of the bounded automatic re-reads; any other call starts a fresh budget
    function fetchOptions(why) {
      if (!gate()) return Promise.resolve(view());
      if (why === 'MISMATCH') s.rereads++; else s.rereads = 0;
      var my = ++s.oseq, ep = sess.epoch(); s.held = null; s.opts = { status: 'LOADING', category: [], lifecycle: [], revision: null, error: null };
      return safe(function () { return api.filterOptions(); }, function () { return { state: 'BAD_RESPONSE', code: 'ADAPTER_INTERNAL' }; }).then(function (r) {
        if (!live(ep) || my !== s.oseq || r.state === 'CANCELLED') return view();
        if (DENIALS[r.state]) { sess.deny(r.state); return view(); }
        if (r.state !== 'READY') { s.opts = { status: 'ERROR', category: [], lifecycle: [], revision: null, error: failure(r) }; return view(); }
        s.held = { category: r.category, lifecycle: r.lifecycle, revision: r.revision };
        s.opts = { status: 'PENDING_LIST', category: [], lifecycle: [], revision: null, error: null };
        return listReady() ? settleOptions(s.list.revision) : view();     // list not answered yet: checked when it answers
      });
    }
    function listReady() { return (s.phase === 'READY' || s.phase === 'EMPTY') && typeof s.list.revision === 'string'; }
    /** C2-03: decide held / shown choices against the revision of the list on screen (called from BOTH completion sides) */
    function settleOptions(rev) {
      if (s.opts.status === 'READY' && s.opts.revision === rev) return Promise.resolve(view());
      var cand = s.opts.status === 'READY' ? { category: s.opts.category, lifecycle: s.opts.lifecycle, revision: s.opts.revision }
        : s.opts.status === 'PENDING_LIST' ? s.held : null;
      if (!cand) return Promise.resolve(view());                  // IDLE / LOADING (its answer checks itself) / ERROR / STALE (Retry)
      if (typeof rev === 'string' && cand.revision === rev) {
        s.held = null; s.opts = { status: 'READY', category: cand.category, lifecycle: cand.lifecycle, revision: cand.revision, error: null };
        return Promise.resolve(view());
      }
      if (s.rereads >= OPTIONS_REREAD_MAX) {                        // bounded: stop and say so; the list stays usable
        s.held = null; s.opts = { status: 'STALE', category: [], lifecycle: [], revision: null, error: { state: 'STALE', code: 'OPTIONS_REVISION_MISMATCH' } };
        return Promise.resolve(view());
      }
      return fetchOptions('MISMATCH');
    }
    function staleOptions(rev) {        // the list answered (new page 1 / newer revision): a new list starts a fresh budget
      if (s.opts.status === 'READY' && s.opts.revision !== rev) s.rereads = 0;
      return settleOptions(rev);
    }
    function loadAll() { return Promise.all([firstPage(), fetchOptions()]).then(function () { return view(); }); }
    function reconcile(rev) {
      // a detail read under an older revision is never shown beside a newer list: re-read the SAME selection
      if (s.selected && s.detail && s.detail.revision && s.detail.revision !== rev) return fetchDetail(s.selected, 'REVISION');
      return view();
    }
    function firstPage() {
      if (!gate()) return Promise.resolve(view());
      var my = ++s.seq, ep = sess.epoch(); s.phase = 'LOADING'; s.error = null;
      return safe(function () { return api.listSkus(Object.assign({}, s.query, { cursor: null })); }, function () { return { state: 'BAD_RESPONSE', code: 'ADAPTER_INTERNAL' }; }).then(function (r) {
        if (!live(ep) || my !== s.seq) return view();
        if (r.state === 'CANCELLED') return view();
        if (DENIALS[r.state]) { sess.deny(r.state); return view(); }
        if (r.state === 'READY' || r.state === 'EMPTY') {
          s.list = { items: r.items, nextCursor: r.nextCursor, revision: r.revision, conflictIds: r.conflictIds, quarantined: r.quarantined };
          s.phase = r.state; if (s.failed === 'list' || s.failed === 'more') s.failed = null;
          return Promise.all([reconcile(r.revision), staleOptions(r.revision)]).then(function () { return view(); });
        }
        s.list = blankList(); s.phase = 'ERROR'; s.error = failure(r); s.failed = 'list';
        return view();
      });
    }
    function loadMore() {
      if (!gate() || !s.list.nextCursor || s.phase !== 'READY') return Promise.resolve(view());
      var my = ++s.seq, ep = sess.epoch();
      return safe(function () { return api.listSkus(Object.assign({}, s.query, { cursor: s.list.nextCursor })); }, function () { return { state: 'BAD_RESPONSE', code: 'ADAPTER_INTERNAL' }; }).then(function (r) {
        if (!live(ep) || my !== s.seq || r.state === 'CANCELLED') return view();
        if (DENIALS[r.state]) { sess.deny(r.state); return view(); }
        if (r.state === 'STALE') { s.notice = 'LIST_CHANGED'; return firstPage(); }
        if (r.state === 'READY' || r.state === 'EMPTY') {
          if (r.revision !== s.list.revision) { s.notice = 'LIST_CHANGED'; return firstPage(); }   // never stitch revisions
          s.list.items = s.list.items.concat(r.items); s.list.nextCursor = r.nextCursor; s.list.conflictIds = s.list.conflictIds.concat(r.conflictIds);
          s.error = null; if (s.failed === 'more') s.failed = null;
          return view();
        }
        s.error = failure(r); s.failed = 'more'; return view();          // rows already shown stay; the failure is visible
      });
    }
    var c = {
      view: view,
      session: sess,
      // an EXPLICIT load after a new sign-in reopens a page that a sign-out had closed (the session gate still decides);
      // retry() does not do this, so nothing comes back after sign-out without a new sign-in (UAT-PREP-1 G05 finding)
      load: function () { s.notice = null; reopen(); return loadAll(); },
      signIn: function () { s.notice = null; reopen(); return loadAll(); },            // kept for PACK-1 callers
      reload: function () { s.notice = null; reopen(); return loadAll(); },
      retry: function (kind) {
        if (!gate()) return Promise.resolve(view());                             // nothing comes back after sign-out
        var k = kind || s.failed || 'list';
        if (k === 'detail') return s.selected ? fetchDetail(s.selected, 'RETRY') : Promise.resolve(view());
        if (k === 'more') return loadMore();
        if (k === 'options') return fetchOptions('RETRY');
        return firstPage();
      },
      setSearch: function (q) { s.query.q = q && String(q).trim() !== '' ? String(q) : null; s.notice = null; return firstPage(); },
      setFilter: function (k, v) {
        if (['category', 'lifecycle', 'inventory_condition'].indexOf(k) < 0) return Promise.resolve(view());
        s.query[k] = v === '' || v === undefined ? null : v; s.notice = null; return firstPage();
      },
      clearFilters: function () { s.query.q = null; s.query.category = null; s.query.lifecycle = null; s.query.inventory_condition = null; s.notice = null; return firstPage(); },
      setSort: function (sort) { if (sort !== 'sku' && sort !== 'product_name') { s.error = { state: 'BAD_REQUEST', code: 'SORT_NOT_SUPPORTED' }; return Promise.resolve(view()); } s.query.sort = sort; return firstPage(); },
      loadMore: loadMore,
      select: function (id) { if (!gate()) return Promise.resolve(view()); return fetchDetail(id, 'SELECT'); },
      add: function () { return { refused: true, reason: CAPABILITIES.reason }; },
      edit: function () { return { refused: true, reason: CAPABILITIES.reason }; },
      importFile: function () { return { refused: true, reason: CAPABILITIES.reason }; },
    };
    return c;
  }

  function createHandbookController(api, opts) {
    var sess = sessionFor(opts);
    var details = createDetailsController(api, Object.assign({}, opts || {}, { session: sess }));
    var h = { sku: null, languages: null, language: null, handbook: null, failed: null, seq: 0 };
    function view() {
      var v = details.view();
      return Object.assign(v, { failed: h.failed || v.failed, handbook: { sku: h.sku, languages: h.languages, language: h.language, content: h.handbook, failed: h.failed } });
    }
    function clearHandbook() { h.sku = null; h.languages = null; h.language = null; h.handbook = null; h.failed = null; h.seq++; }
    sess.register(clearHandbook);
    function live(ep) { return ep === sess.epoch(); }
    function languages(my, ep, seriesId) {
      return safe(function () { return api.featureLanguages(seriesId); }, function () { return { state: 'BAD_RESPONSE', code: 'ADAPTER_INTERNAL' }; }).then(function (r) {
        if (!live(ep) || my !== h.seq || r.state === 'CANCELLED') return view();
        if (DENIALS[r.state]) { sess.deny(r.state); return view(); }
        if (r.state !== 'READY') { h.languages = null; h.handbook = failure(r); h.failed = 'languages'; return view(); }
        h.languages = r.body.languages.map(function (l) { return { language: l.language, status: l.status }; });
        h.handbook = { state: h.languages.length ? 'CHOOSE_LANGUAGE' : 'NO_LANGUAGE' }; h.failed = null;
        return view();
      });
    }
    function open(id) {
      if (!sess.canRequest()) return Promise.resolve(view());
      clearHandbook(); h.sku = id; var my = h.seq, ep = sess.epoch(); h.handbook = { state: 'LOADING' };
      return details.select(id).then(function (v) {
        if (!live(ep) || my !== h.seq) return view();
        var d = v.detail;
        if (!d || d.state !== 'READY') {
          h.handbook = { state: d ? d.state : 'NOT_FOUND', code: d && d.code || null };
          h.failed = d && ['QUARANTINED', 'NOT_FOUND', 'LOADING'].indexOf(d.state) < 0 ? 'open' : null;
          return view();
        }
        if (!d.item.series || d.item.series.seriesId === null) { h.languages = []; h.handbook = { state: 'SERIES_NOT_ASSIGNED' }; return view(); }
        return languages(my, ep, d.item.series.seriesId);
      });
    }
    function choose(language) {
      if (!h.sku || !sess.canRequest()) return Promise.resolve(view());
      h.language = language; var my = ++h.seq, ep = sess.epoch(); h.handbook = { state: 'LOADING' };
      return safe(function () { return api.handbookFor(h.sku, language); }, function () { return { state: 'BAD_RESPONSE', code: 'ADAPTER_INTERNAL' }; }).then(function (r) {
        if (!live(ep) || my !== h.seq || r.state === 'CANCELLED') return view();
        if (DENIALS[r.state]) { sess.deny(r.state); return view(); }
        if (r.state !== 'READY') { h.handbook = failure(r); h.failed = 'feature'; return view(); }
        var f = r.feature; h.failed = null;
        h.handbook = f.state === 'READY' ? { state: 'READY', item: f.body.item, revision: r.revision, seriesConflict: r.seriesConflict }
          : { state: f.state, code: f.code || null, revision: r.revision };
        return view();
      });
    }
    var c = {
      view: view,
      session: sess,
      load: function () { return details.load().then(view); },
      signIn: function () { return details.signIn().then(view); },
      reload: function () { return details.reload().then(view); },
      retry: function (kind) {
        if (!sess.canRequest()) return Promise.resolve(view());
        var k = kind || h.failed || details.view().failed || 'list';
        if (k === 'open') return h.sku ? open(h.sku) : Promise.resolve(view());
        if (k === 'languages') {
          if (!h.sku) return Promise.resolve(view());
          var d = details.view().detail;
          if (!d || d.state !== 'READY' || !d.item.series || d.item.series.seriesId === null) return open(h.sku);
          var my = ++h.seq, ep = sess.epoch(); h.handbook = { state: 'LOADING' };
          return languages(my, ep, d.item.series.seriesId);
        }
        if (k === 'feature') return h.language ? choose(h.language) : Promise.resolve(view());
        return details.retry(k).then(view);
      },
      setSearch: function (q) { return details.setSearch(q).then(view); },
      setFilter: function (k, v) { return details.setFilter(k, v).then(view); }, clearFilters: function () { return details.clearFilters().then(view); }, setSort: function (x) { return details.setSort(x).then(view); },
      loadMore: function () { return details.loadMore().then(view); },
      /** open a SKU's Handbook: detail first; the languages come from its series; no language is pre-selected. */
      openHandbook: open,
      chooseLanguage: choose,
      add: details.add, edit: details.edit, importFile: details.importFile,
    };
    return c;
  }
  var api = { createDetailsController: createDetailsController, createHandbookController: createHandbookController, CAPABILITIES: CAPABILITIES };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.KMSkuPages = api;
})(typeof window !== 'undefined' ? window : this);
