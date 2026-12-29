/* C0-SKU-INTERACTIONS-1 — workspace controllers for SKU Details and SKU Handbook (no DOM). CANDIDATE.
 * KMSkuWorkspace.createWorkspace({ api, session, prefs, drafts, newKey, limit }) -> { details, handbook, bus }
 * Both page controllers share ONE session, ONE prefs object (units / UI language / per-page columns) and ONE bus: a committed
 * write invalidates BOTH pages' read models (list + selection + Handbook text are re-read at the new revision; DA15 / DE14 / HB14).
 *
 * Rules kept from the PACK / CONNECT controllers: every request records the session epoch and its own sequence; an answer of an
 * older epoch / sequence / account is dropped; a denial from any request clears both pages (session.deny); filter choices are
 * shown only at the revision of the list on screen (one bounded re-read, then STALE); revisions are never stitched (cursor STALE ->
 * page 1); Retry targets the failed resource only; nothing comes back after sign-out.
 * C0 additions:
 *  - multi-select: categories (OR), lifecycle groups (OR; EOL counted as Phasing Out by the server), series ids incl. "no series"
 *    (OR), AND across; Series choices narrow to the chosen categories and a chosen series no longer offered is dropped (DR05);
 *    Select All = every current choice of that filter, independent of any choice-search text (DR06).
 *  - natural sort is the server's (whole set + cursor); the client never re-sorts a page.
 *  - columns: visibility + widths by stable column key per page (DR09 / DR10); SKU is fixed; hiding is display only, never auth.
 *  - capabilities come ONLY from the server's viewer answer; Add / Edit / copy edit / rename exist only with them (AC04).
 *  - editor: Add (with account-scoped draft) and Edit (no draft; Edit never loads the Add draft — DE03); save -> COMMITTED /
 *    REJECTED / CONFLICT / NOT_COMMITTED / OUTCOME_UNKNOWN; OUTCOME_UNKNOWN keeps the input AND the idempotency key, so "Retry save"
 *    replays instead of creating twice (DA14); COMMITTED then re-reads; a failed re-read says "saved, refresh failed" and never asks
 *    to save again (DA15 / DE13). The Add draft is cleared only after COMMITTED.
 *  - Handbook: UI language (prefs.uiLang) never chooses the copy language; copy language has no default (PF02); content search
 *    covers Handbook text only with an explicit copy language (HB06 / PF09).
 * C0-SKU-INTERACTIONS-R1 additions:
 *  - MI1-04 one pending-intent mechanism for SKU save, Handbook copy save and series rename: a write is an immutable PENDING
 *    { slot, kind, method, target, body, key } built once. OUTCOME_UNKNOWN keeps it, LOCKS the dialog (edits refused with
 *    EDIT_LOCKED_OUTCOME_UNKNOWN) and "Retry" re-sends exactly that method / target / body / key (never a rebuilt body, never a new
 *    key). Cancel closes the dialog but the page keeps the unresolved write (s.unresolved): opening the same kind of dialog
 *    re-opens it locked, other writes and Clear Draft are refused (UNRESOLVED_WRITE) until a re-send settles it. A late answer to
 *    a closed dialog still settles it. Only a definite answer (COMMITTED / REJECTED / CONFLICT / NOT_COMMITTED) releases the key.
 *    Sign-out / account change wipes the screen including the unresolved write (account isolation); nothing is re-sent after it.
 *  - MI1-02 openCopyNew(language): PM / admin add the FIRST or another missing copy language from the Handbook detail (canonical
 *    language, expected version null); an existing language is edited through its own button (version required); a missing
 *    language never falls back to another language.
 *  - MI1-03 rename sends the preview_token of the preview it showed; PREVIEW_STALE asks for a new preview (never auto re-sent).
 *  - EX05 exportTemplate(): the whole authorised set (blank query, every page, ONE revision; a revision change or a failed page
 *    refuses: no partial file), CSV via KMSkuCsv (formula / quote / newline safe), general columns only (no price).
 *  - EX06 previewImport(text): admin only ('sku.import.preview'); the universe is read FIRST (unknown universe = refusal before the
 *    text is parsed); rows are validated with the SAME form model + buildPayload as Add / Edit; nothing is ever sent to a writer.
 */
(function (root) {
  'use strict';
  var req = (typeof module === 'object' && module.exports && typeof require === 'function') ? require : null;
  var F = req ? req('./km-sku-form.js') : root.KMSkuForm;
  var CSV = req ? req('./km-sku-csv.js') : root.KMSkuCsv;
  var DENIALS = { SIGNED_OUT: 1, NOT_PROVISIONED: 1, FORBIDDEN: 1, ACCESS_CHANGED: 1 };
  var COLUMNS = Object.freeze([
    { key: 'sku', fixed: true }, { key: 'productName' }, { key: 'productNameCn' }, { key: 'category' }, { key: 'lifecycle' }, { key: 'condition' },
    { key: 'series' }, { key: 'pm' }, { key: 'itemSize' }, { key: 'itemWeight' }, { key: 'image' }, { key: 'updatedAt' }]);
  var WIDTH_MIN = 60, WIDTH_MAX = 600;
  function failure(r) { return { state: r.state, code: r.code || null }; }
  function safe(call, fallback) { var p; try { p = call(); } catch (e) { return Promise.resolve(fallback()); } return Promise.resolve(p).then(null, function () { return fallback(); }); }
  function bad() { return { state: 'BAD_RESPONSE', code: 'ADAPTER_INTERNAL' }; }
  function blankQuery(lim) { return { q: null, categories: [], lifecycleGroups: [], seriesIds: [], inventory_condition: null, sort: 'sku', limit: lim, contentLanguage: null }; }
  function blankOpts() { return { status: 'IDLE', category: [], lifecycleGroups: [], series: [], noSeries: 0, total: 0, revision: null, error: null }; }
  function newKeyDefault() {
    var c = root.crypto; if (c && typeof c.randomUUID === 'function') return 'c0-' + c.randomUUID().replace(/-/g, '');
    throw new Error('IDEMPOTENCY_KEY_SOURCE_MISSING');
  }

  /** client mirror of server/src/language.ts canonicalLanguage (the server decides; this only refuses early) */
  function canonicalLanguage(input) {
    if (typeof input !== 'string') return null;
    var t = input.trim(); if (t === '') return null;
    var parts = t.split(/[-_]/); if (parts.length > 3) return null;
    if (!/^[A-Za-z]{2,3}$/.test(parts[0])) return null;
    var out = [parts[0].toLowerCase()], sawScript = false, sawRegion = false;
    for (var i = 1; i < parts.length; i++) {
      var p = parts[i];
      if (!sawScript && !sawRegion && /^[A-Za-z]{4}$/.test(p)) { out.push(p.charAt(0).toUpperCase() + p.slice(1).toLowerCase()); sawScript = true; }
      else if (!sawRegion && (/^[A-Za-z]{2}$/.test(p) || /^[0-9]{3}$/.test(p))) { out.push(p.toUpperCase()); sawRegion = true; }
      else return null;
    }
    return out.join('-');
  }
  function deepFreeze(o) { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); Object.keys(o).forEach(function (k) { deepFreeze(o[k]); }); } return o; }
  var EXPORT_COLUMNS = ['sku', 'product_name', 'product_name_cn', 'category', 'series', 'lifecycle', 'inventory_condition', 'product_manager', 'image_url', 'gs1_code', 'gs1_type', 'units_per_carton', 'created_at', 'updated_at'];
  var IMPORT_SERVER_MANAGED = ['created_at', 'updated_at'];
  var IMPORT_MAX_BYTES = 2 * 1024 * 1024, EXPORT_PAGE = 100, EXPORT_MAX_PAGES = 1000;

  function createBus() { var subs = []; return { on: function (f) { subs.push(f); }, emit: function (e) { subs.slice().forEach(function (f) { try { f(e); } catch (x) { /* isolated */ } }); } }; }

  function createPage(page, d) {
    var api = d.api, sess = d.session, prefs = d.prefs, drafts = d.drafts, bus = d.bus, newKey = d.newKey || newKeyDefault;
    var lim = Number.isInteger(d.limit) && d.limit >= 1 && d.limit <= 100 ? d.limit : 50;
    var s = { phase: 'IDLE', query: blankQuery(lim), list: { items: [], nextCursor: null, revision: null, totalMatching: null, quarantined: null }, viewer: { capabilities: [] },
      opts: blankOpts(), held: null, rereads: 0, selected: null, detail: null, error: null, notice: null, failed: null, seq: 0, dseq: 0, oseq: 0,
      editor: null, copy: null, rename: null, unresolved: null, flight: {}, importPreview: null, hb: { languages: null, language: null, content: null, failed: null, seq: 0 } };
    function caps() { return s.viewer.capabilities; }
    function can(c) { return caps().indexOf(c) >= 0; }
    function live(ep) { return ep === sess.epoch(); }
    function gate() { return sess.canRequest() && s.phase !== 'SIGNED_OUT'; }
    function seriesChoices() {          // DR05: series narrowed to the chosen categories
      var cats = s.query.categories.map(function (c) { return c.toLowerCase(); });
      return s.opts.series.filter(function (x) { return !cats.length || x.categories.some(function (c) { return cats.indexOf(c.toLowerCase()) >= 0; }); });
    }
    function columns() {
      var p = prefs.get(), c = (p.columns && p.columns[page]) || {}, hidden = Array.isArray(c.hidden) ? c.hidden : [], widths = c.widths && typeof c.widths === 'object' ? c.widths : {};
      return COLUMNS.map(function (col) { var w = widths[col.key]; return { key: col.key, fixed: !!col.fixed, visible: col.fixed || hidden.indexOf(col.key) < 0, width: Number.isInteger(w) ? w : null }; });
    }
    function view() {
      var ss = sess.view(), p = prefs.get();
      var phase = ss.status !== 'ACTIVE' && (s.phase === 'IDLE' || s.phase === 'SIGNED_OUT') ? ss.status : s.phase;
      return { page: page, phase: phase, query: JSON.parse(JSON.stringify(s.query)), items: s.list.items.slice(), hasMore: !!s.list.nextCursor, revision: s.list.revision,
        totalMatching: s.list.totalMatching, quarantined: s.list.quarantined, selected: s.selected, detail: s.detail, error: s.error, notice: s.notice, failed: s.failed,
        session: ss, prefs: p, columns: columns(), view: ((p.columns && p.columns[page]) || {}).view === 'cards' || (page === 'handbook' && !((p.columns && p.columns[page]) || {}).view) ? 'cards' : 'table',
        capabilities: { canAdd: can('sku.general.write'), canEdit: can('sku.general.write'), canEditCopy: can('sku.feature.write'), canRenameSeries: can('sku.general.write'), canImport: false, canImportPreview: can('sku.import.preview'), canExport: can('sku.general.read'), canDelete: false, list: caps().slice() },
        filterOptions: { status: s.opts.status, category: s.opts.status === 'READY' ? s.opts.category.slice() : [], lifecycleGroups: s.opts.status === 'READY' ? s.opts.lifecycleGroups.slice() : [],
          series: s.opts.status === 'READY' ? seriesChoices() : [], noSeries: s.opts.status === 'READY' ? s.opts.noSeries : 0, total: s.opts.status === 'READY' ? s.opts.total : null, error: s.opts.error },
        editor: s.editor ? { mode: s.editor.form.mode, form: s.editor.form, saving: s.editor.saving, outcome: s.editor.outcome, problems: s.editor.problems.slice(), draft: s.editor.draft, keyHeld: !!s.editor.key, locked: !!s.editor.locked } : null,
        copy: s.copy, rename: s.rename, handbook: { languages: s.hb.languages, language: s.hb.language, content: s.hb.content, failed: s.hb.failed },
        unresolved: s.unresolved ? { slot: s.unresolved.slot, kind: s.unresolved.pending.kind, target: s.unresolved.pending.target, onScreen: s[s.unresolved.slot] === s.unresolved.holder } : null,
        importPreview: s.importPreview };
    }
    function wipe(reason) {
      s.seq++; s.dseq++; s.oseq++; s.hb.seq++;
      s.list = { items: [], nextCursor: null, revision: null, totalMatching: null, quarantined: null }; s.viewer = { capabilities: [] }; s.opts = blankOpts(); s.held = null; s.rereads = 0;
      s.selected = null; s.detail = null; s.failed = null; s.notice = null; s.editor = null; s.copy = null; s.rename = null; s.unresolved = null; s.flight = {}; s.importPreview = null; s.hb = { languages: null, language: null, content: null, failed: null, seq: s.hb.seq };
      if (reason === 'SIGNED_OUT' || reason === 'ACCOUNT_CHANGED') s.query = blankQuery(lim);
      if (reason === 'SIGNED_OUT') { s.phase = 'SIGNED_OUT'; s.error = null; } else if (reason === 'ACCOUNT_CHANGED') { s.phase = 'IDLE'; s.error = null; s.notice = 'ACCOUNT_CHANGED'; } else { s.phase = 'ERROR'; s.error = { state: reason, code: null }; }
    }
    sess.register(wipe);
    function deny(r) { sess.deny(r.state); return view(); }

    // ------------------------------------------------------------------ reads
    function fetchOptions(why) {
      if (!gate()) return Promise.resolve(view());
      if (why === 'MISMATCH') s.rereads++; else s.rereads = 0;
      var my = ++s.oseq, ep = sess.epoch(); s.held = null; s.opts = Object.assign(blankOpts(), { status: 'LOADING' });
      return safe(function () { return api.filterOptions(); }, bad).then(function (r) {
        if (!live(ep) || my !== s.oseq || r.state === 'CANCELLED') return view();
        if (DENIALS[r.state]) return deny(r);
        if (r.state !== 'READY') { s.opts = Object.assign(blankOpts(), { status: 'ERROR', error: failure(r) }); return view(); }
        s.held = { category: r.category, lifecycleGroups: r.lifecycleGroups || [], series: r.series || [], noSeries: r.noSeries || 0, total: r.body && Number.isInteger(r.body.total) ? r.body.total : 0, revision: r.revision };
        s.opts = Object.assign(blankOpts(), { status: 'PENDING_LIST' });
        return listReady() ? settleOptions(s.list.revision) : view();
      });
    }
    function listReady() { return (s.phase === 'READY' || s.phase === 'EMPTY') && typeof s.list.revision === 'string'; }
    function settleOptions(rev) {
      var cand = s.opts.status === 'READY' ? s.opts : s.opts.status === 'PENDING_LIST' ? s.held : null;
      if (!cand) return Promise.resolve(view());
      if (cand.revision === rev) {
        s.held = null; s.opts = { status: 'READY', category: cand.category, lifecycleGroups: cand.lifecycleGroups, series: cand.series, noSeries: cand.noSeries, total: cand.total, revision: cand.revision, error: null };
        // DR05: a chosen series that the current categories no longer offer is dropped (the list is re-read for the valid set)
        var valid = seriesChoices().map(function (x) { return x.seriesId; });
        var keep = s.query.seriesIds.filter(function (id) { return id === null || valid.indexOf(id) >= 0; });
        if (keep.length !== s.query.seriesIds.length) { s.query.seriesIds = keep; s.notice = 'SERIES_SELECTION_NARROWED'; return firstPage(); }
        return Promise.resolve(view());
      }
      if (s.rereads >= 1) { s.held = null; s.opts = Object.assign(blankOpts(), { status: 'STALE', error: { state: 'STALE', code: 'OPTIONS_REVISION_MISMATCH' } }); return Promise.resolve(view()); }
      return fetchOptions('MISMATCH');
    }
    function listQuery(cursor) {
      var q = s.query;
      return { q: q.q, inventory_condition: q.inventory_condition, sort: q.sort, limit: q.limit, cursor: cursor, categories: q.categories, lifecycleGroups: q.lifecycleGroups, seriesIds: q.seriesIds,
        contentLanguage: page === 'handbook' && q.q ? q.contentLanguage : null };
    }
    function firstPage() {
      if (!gate()) return Promise.resolve(view());
      var my = ++s.seq, ep = sess.epoch(); s.phase = 'LOADING'; s.error = null;
      return safe(function () { return api.listSkus(listQuery(null)); }, bad).then(function (r) {
        if (!live(ep) || my !== s.seq || r.state === 'CANCELLED') return view();
        if (DENIALS[r.state]) return deny(r);
        if (r.state === 'READY' || r.state === 'EMPTY') {
          s.list = { items: r.items, nextCursor: r.nextCursor, revision: r.revision, totalMatching: r.totalMatching, quarantined: r.quarantined };
          s.viewer = r.viewer || { capabilities: [] };
          if (s.editor && !can('sku.general.write')) { s.editor = null; s.notice = 'WRITE_ACCESS_REMOVED'; }   // role lost: the form closes (input not kept on screen)
          if (s.copy && !can('sku.feature.write')) { s.copy = null; s.notice = 'WRITE_ACCESS_REMOVED'; }
          s.phase = r.state; if (s.failed === 'list' || s.failed === 'more') s.failed = null;
          var after = [settleOptions(r.revision)];
          if (s.selected && s.detail && s.detail.revision && s.detail.revision !== r.revision) after.push(fetchDetail(s.selected, 'REVISION'));
          if (s.selected && s.hb.language && s.hb.content && s.hb.content.revision && s.hb.content.revision !== r.revision) after.push(choose(s.hb.language));
          return Promise.all(after).then(view);
        }
        s.list = { items: [], nextCursor: null, revision: null, totalMatching: null, quarantined: null }; s.phase = 'ERROR'; s.error = failure(r); s.failed = 'list';
        return view();
      });
    }
    function loadMore() {
      if (!gate() || !s.list.nextCursor || s.phase !== 'READY') return Promise.resolve(view());
      var my = ++s.seq, ep = sess.epoch();
      return safe(function () { return api.listSkus(listQuery(s.list.nextCursor)); }, bad).then(function (r) {
        if (!live(ep) || my !== s.seq || r.state === 'CANCELLED') return view();
        if (DENIALS[r.state]) return deny(r);
        if (r.state === 'STALE' || ((r.state === 'READY' || r.state === 'EMPTY') && r.revision !== s.list.revision)) { s.notice = 'LIST_CHANGED'; return firstPage(); }
        if (r.state === 'READY' || r.state === 'EMPTY') { s.list.items = s.list.items.concat(r.items); s.list.nextCursor = r.nextCursor; s.error = null; if (s.failed === 'more') s.failed = null; return view(); }
        s.error = failure(r); s.failed = 'more'; return view();
      });
    }
    function fetchDetail(id, why) {
      var my = ++s.dseq, ep = sess.epoch(); s.selected = id; s.detail = { state: 'LOADING' };
      return safe(function () { return api.skuDetail(id); }, bad).then(function (r) {
        if (!live(ep) || my !== s.dseq || r.state === 'CANCELLED') return view();
        if (DENIALS[r.state]) return deny(r);
        if (r.state === 'READY') s.detail = { state: 'READY', item: r.item, revision: r.revision, seriesConflict: r.seriesConflict };
        else if (r.state === 'NOT_FOUND') { s.detail = { state: 'NOT_FOUND', revision: r.revision }; if (why === 'REVISION') { s.notice = 'SELECTION_GONE'; s.selected = null; } }
        else if (r.state === 'QUARANTINED') s.detail = { state: 'QUARANTINED', reasons: r.reasons, revision: r.revision };
        else { s.detail = failure(r); s.failed = 'detail'; return view(); }
        if (s.failed === 'detail') s.failed = null;
        return view();
      });
    }
    function languages(id) {
      var my = ++s.hb.seq, ep = sess.epoch(); s.hb.content = { state: 'LOADING' };
      return fetchDetail(id, 'SELECT').then(function () {
        if (!live(ep) || my !== s.hb.seq) return view();
        var dd = s.detail;
        if (!dd || dd.state !== 'READY') { s.hb.content = { state: dd ? dd.state : 'NOT_FOUND', code: dd && dd.code || null }; s.hb.failed = dd && ['QUARANTINED', 'NOT_FOUND'].indexOf(dd.state) < 0 ? 'open' : null; return view(); }
        if (!dd.item.series || dd.item.series.seriesId === null) { s.hb.languages = []; s.hb.content = { state: 'SERIES_NOT_ASSIGNED' }; return view(); }
        return safe(function () { return api.featureLanguages(dd.item.series.seriesId); }, bad).then(function (r) {
          if (!live(ep) || my !== s.hb.seq || r.state === 'CANCELLED') return view();
          if (DENIALS[r.state]) return deny(r);
          if (r.state !== 'READY') { s.hb.languages = null; s.hb.content = failure(r); s.hb.failed = 'languages'; return view(); }
          s.hb.languages = r.body.languages.map(function (l) { return { language: l.language, status: l.status }; });
          s.hb.content = { state: s.hb.languages.length ? 'CHOOSE_LANGUAGE' : 'NO_LANGUAGE' }; s.hb.failed = null;
          if (s.hb.language && s.hb.languages.some(function (l) { return l.language === s.hb.language; })) return choose(s.hb.language);
          s.hb.language = null;
          return view();
        });
      });
    }
    function choose(lang) {
      if (!s.selected || !sess.canRequest()) return Promise.resolve(view());
      s.hb.language = lang; var my = ++s.hb.seq, ep = sess.epoch(); s.hb.content = { state: 'LOADING' };
      return safe(function () { return api.handbookFor(s.selected, lang); }, bad).then(function (r) {
        if (!live(ep) || my !== s.hb.seq || r.state === 'CANCELLED') return view();
        if (DENIALS[r.state]) return deny(r);
        if (r.state !== 'READY') { s.hb.content = failure(r); s.hb.failed = 'feature'; return view(); }
        var f = r.feature; s.hb.failed = null;
        s.hb.content = f.state === 'READY' ? { state: 'READY', item: f.body.item, revision: r.revision, seriesConflict: r.seriesConflict } : { state: f.state, code: f.code || null, revision: r.revision, seriesId: f.body && f.body.series_id || null };
        return view();
      });
    }
    function loadAll() { return Promise.all([firstPage(), fetchOptions()]).then(view); }
    bus.on(function (e) { if (e && e.type === 'COMMITTED' && sess.canRequest() && s.phase !== 'SIGNED_OUT' && s.phase !== 'IDLE') { s.notice = e.source === page ? s.notice : 'UPDATED_ELSEWHERE'; firstPage(); fetchOptions(); } });

    // ------------------------------------------------------------------ writes
    // R1 (MI1-04): ONE pending-intent mechanism for the three writers. A pending is immutable; a re-send uses its stored bytes.
    function makePending(slot, kind, target, body, key) {
      var text = JSON.stringify(body);
      return deepFreeze({ slot: slot, kind: kind, method: kind === 'create' ? 'POST' : kind === 'feature' ? 'PUT' : 'PATCH', target: target, body: JSON.parse(text), bodyText: text, key: key });
    }
    function sendPending(p) {
      var b = JSON.parse(p.bodyText);     // a fresh copy of the SAME bytes for every send; the stored pending is never handed out
      return p.kind === 'create' ? api.createSku(b, p.key) : p.kind === 'patch' ? api.patchSku(p.target, b, p.key) : p.kind === 'feature' ? api.putFeature(b, p.key) : api.renameSeries(p.target, b, p.key);
    }
    /** a dialog closed while its request is still in flight comes back as it is (no second, independent request in that slot) */
    function reopenFlight(slot) { var h = s.flight[slot]; if (!h || s[slot] === h) return false; s[slot] = h; s.notice = 'SAVE_IN_PROGRESS_REOPENED'; return true; }
    // R2 (MI2-02): the page tracks ONE outstanding write intent (in flight, or sent with an unknown outcome). A second intent in
    // another slot is refused before anything is sent — the same rule for SKU / copy / rename — so a late reply can never land on
    // top of another unresolved result. The same slot gets its own holder back (reopenFlight / s.unresolved), never a new one.
    function blockedByUnresolved(slot) {
      if (s.unresolved && s.unresolved.slot !== slot) return { refused: true, reason: 'UNRESOLVED_WRITE', slot: s.unresolved.slot };
      var busy = Object.keys(s.flight).filter(function (k) { return k !== slot; })[0];
      if (busy) { s.notice = 'ANOTHER_WRITE_IN_PROGRESS'; return { refused: true, reason: 'WRITE_IN_PROGRESS', slot: busy }; }
      return null;
    }
    /** any other outstanding intent than this holder's own (checked again at send time: no entry point can bypass it) */
    function otherIntent(h) {
      if (s.unresolved && s.unresolved.holder !== h) return s.unresolved.slot;
      return Object.keys(s.flight).filter(function (k) { return s.flight[k] !== h; })[0] || null;
    }
    function runPending(p, h, onCommit) {
      if (otherIntent(h)) { s.notice = 'ANOTHER_WRITE_IN_PROGRESS'; return Promise.resolve(view()); }   // nothing sent, nothing replaced
      h.saving = true; h.pending = p; h.key = p.key; var ep = sess.epoch(); s.flight[p.slot] = h;
      return safe(function () { return sendPending(p); }, function () { return { state: 'OUTCOME_UNKNOWN', code: 'ADAPTER_INTERNAL' }; }).then(function (r) {
        if (!live(ep) || h.pending !== p) return view();        // signed out / account changed (wiped), or superseded
        if (s.flight[p.slot] === h) delete s.flight[p.slot];
        h.saving = false;
        if (DENIALS[r.state]) return deny(r);
        var onScreen = s[p.slot] === h;
        if (r.state === 'OUTCOME_UNKNOWN') {
          h.locked = true; h.outcome = { state: 'OUTCOME_UNKNOWN', code: r.code || null };
          // R2 (MI2-02): never overwrite ANOTHER unresolved result (unreachable under the one-intent rule; kept as a hard stop).
          // This holder stays locked with its own pending, so its dialog can still re-send the same bytes.
          if (s.unresolved && s.unresolved.pending !== p) { s.notice = 'WRITE_OUTCOME_STILL_UNKNOWN'; return view(); }
          s.unresolved = { slot: p.slot, holder: h, pending: p };
          if (!onScreen) s.notice = 'WRITE_OUTCOME_STILL_UNKNOWN';
          return view();
        }
        if (s.unresolved && s.unresolved.pending === p) s.unresolved = null;
        h.locked = false; h.pending = null; h.key = null;       // definite outcome: the next attempt is a new request with a new key
        if (r.state === 'COMMITTED') return onCommit(r, h);
        h.outcome = { state: r.state, code: r.code || null, currentUpdatedAt: r.currentUpdatedAt, replayed: !!r.replayed };
        if (h.problems) h.problems = r.problems || [];
        if (!onScreen) s.notice = 'UNRESOLVED_WRITE_SETTLED_' + r.state;
        return view();
      });
    }
    function openEditor(mode) {
      if (!can('sku.general.write')) return { refused: true, reason: 'CAPABILITY_MISSING' };
      var blk = blockedByUnresolved('editor'); if (blk) return blk;
      if (s.unresolved) { s.editor = s.unresolved.holder; s.notice = 'UNRESOLVED_WRITE_REOPENED'; return view(); }   // same slot: the locked dialog comes back
      if (reopenFlight('editor')) return view();
      if (mode === 'edit') {
        if (!s.detail || s.detail.state !== 'READY') return { refused: true, reason: 'NO_LOADED_SKU' };   // DE01: never a blank savable form
        s.editor = { form: F.createForm(s.detail.item), saving: false, outcome: null, problems: [], key: null, draft: null, pending: null, locked: false };
      } else {
        var r = drafts ? drafts.load() : { state: 'NONE' };
        s.editor = { form: r.state === 'RESTORED' ? r.form : F.createForm(null), saving: false, outcome: null, problems: [], key: null, draft: { state: r.state, savedAt: r.savedAt || null }, pending: null, locked: false };
      }
      return view();
    }
    function cancelEditor() {
      if (s.editor && s.editor.form.mode === 'create' && drafts) { var d = drafts.save(s.editor.form); s.notice = d.saved ? 'DRAFT_KEPT' : d.reason === 'NO_ACCOUNT' ? null : 'DRAFT_NOT_SAVED'; }
      if (s.editor && s.editor.locked) s.notice = 'WRITE_OUTCOME_STILL_UNKNOWN';     // closed, NOT resolved: s.unresolved stays
      s.editor = null; return view();
    }
    function clearDraft() {
      if (!s.editor || s.editor.form.mode !== 'create' || !drafts) return view();
      if (s.unresolved) { s.notice = 'UNRESOLVED_WRITE_BLOCKS_CLEAR'; return view(); }   // the uncertain create may exist: no fresh form, no new key
      // R2 (MI2-02): a save still being sent keeps its form, body, key and holder — Clear Draft may not replace it (button state alone is not enough)
      if (s.editor.saving || s.flight.editor) { s.notice = 'SAVE_IN_PROGRESS_BLOCKS_CLEAR'; return view(); }
      drafts.clear(); s.editor = { form: F.createForm(null), saving: false, outcome: null, problems: [], key: null, draft: { state: 'NONE' }, pending: null, locked: false }; return view();
    }
    function edit(fn) {
      if (!s.editor || s.editor.saving) return view();
      if (s.editor.locked) { s.notice = 'EDIT_LOCKED_OUTCOME_UNKNOWN'; return view(); }
      fn(s.editor.form); if (s.editor.outcome) { s.editor.outcome = null; s.editor.key = null; }
      return view();
    }
    function afterCommit(kind, r, id) {
      bus.emit({ type: 'COMMITTED', source: page, revision: r.revision });
      var ep = sess.epoch();
      return Promise.all([firstPage(), id ? fetchDetail(id, 'SELECT') : null]).then(function () {
        if (!live(ep)) return view();
        var okList = s.phase === 'READY' || s.phase === 'EMPTY', okDetail = !id || (s.detail && s.detail.state === 'READY' && s.detail.revision === s.list.revision);
        s.notice = okList && okDetail ? kind + '_SAVED' : kind + '_SAVED_REFRESH_FAILED';   // saved either way: never "please save again"
        return view();
      });
    }
    function editorCommitted(r, h) {
      var mode = h.form.mode, newId = mode === 'create' ? r.result.sku_id : h.form.skuId;
      if (mode === 'create' && drafts) drafts.clear();                    // DA15: cleared only after a confirmed commit
      if (s.editor === h) s.editor = null;
      return afterCommit(mode === 'create' ? 'SKU_CREATED' : 'SKU', r, newId);
    }
    function save() {
      if (!s.editor || s.editor.saving || !gate()) return Promise.resolve(view());
      if (!can('sku.general.write')) { s.editor = null; s.notice = 'WRITE_ACCESS_REMOVED'; return Promise.resolve(view()); }
      var ed = s.editor;
      if (ed.locked && ed.pending) { ed.problems = []; return runPending(ed.pending, ed, editorCommitted); }   // re-send the SAME request
      var b = F.buildPayload(ed.form);
      if (b.nothing) { ed.outcome = { state: 'REJECTED', code: 'NOTHING_TO_CHANGE' }; return Promise.resolve(view()); }
      if (b.problems.length) { ed.problems = b.problems; ed.outcome = { state: 'REJECTED', code: 'VALIDATION_FAILED' }; return Promise.resolve(view()); }
      ed.problems = [];
      var create = ed.form.mode === 'create';
      return runPending(makePending('editor', create ? 'create' : 'patch', create ? null : ed.form.skuId, b.body, newKey()), ed, editorCommitted);
    }
    // Handbook copy editor (D06): series + language, full copy, the affected SKUs are listed before saving
    function copyHolder(dd, lang, c) {
      var item = c && c.state === 'READY' ? c.item : null, bullets = [null, null, null, null, null, null, null];
      if (item) item.bulletPoints.forEach(function (b) { bullets[b.position - 1] = b.text; });
      var sid = dd.item.series.seriesId;
      return { seriesId: sid, seriesName: dd.item.series.name, language: lang, expected: item ? item.updatedAt : null, isNew: !item,
        fields: { product_title: item && item.productTitle || '', product_description: item && item.productDescription || '', generic_keyword: item && item.genericKeyword || '', bullets: bullets.map(function (x) { return x || ''; }) },
        affected: s.list.items.filter(function (i) { return i.series && i.series.seriesId === sid; }).map(function (i) { return i.sku; }), affectedComplete: !s.list.nextCursor && !s.query.q && !s.query.categories.length && !s.query.lifecycleGroups.length && !s.query.seriesIds.length && !s.query.inventory_condition,
        saving: false, outcome: null, key: null, pending: null, locked: false };
    }
    function openCopy() {
      if (!can('sku.feature.write')) return { refused: true, reason: 'CAPABILITY_MISSING' };
      var blk = blockedByUnresolved('copy'); if (blk) return blk;
      if (s.unresolved) { s.copy = s.unresolved.holder; s.notice = 'UNRESOLVED_WRITE_REOPENED'; return view(); }
      if (reopenFlight('copy')) return view();
      var dd = s.detail, c = s.hb.content;
      if (!dd || dd.state !== 'READY' || !dd.item.series || dd.item.series.seriesId === null || !s.hb.language || !c || (c.state !== 'READY' && c.state !== 'NOT_SET')) return { refused: true, reason: 'NO_SERIES_LANGUAGE' };
      s.copy = copyHolder(dd, s.hb.language, c);
      return view();
    }
    // R1 (MI1-02): the FIRST language of a series, or another language it does not have yet
    function openCopyNew(lang) {
      if (!can('sku.feature.write')) return Promise.resolve({ refused: true, reason: 'CAPABILITY_MISSING' });
      var blk = blockedByUnresolved('copy'); if (blk) return Promise.resolve(blk);
      if (s.unresolved) { s.copy = s.unresolved.holder; s.notice = 'UNRESOLVED_WRITE_REOPENED'; return Promise.resolve(view()); }
      if (reopenFlight('copy')) return Promise.resolve(view());
      var dd = s.detail;
      if (!dd || dd.state !== 'READY' || !dd.item.series || dd.item.series.seriesId === null) return Promise.resolve({ refused: true, reason: 'SERIES_NOT_ASSIGNED' });
      if (!Array.isArray(s.hb.languages)) return Promise.resolve({ refused: true, reason: 'LANGUAGES_NOT_LOADED' });
      var canon = canonicalLanguage(lang);
      if (!canon) return Promise.resolve({ refused: true, reason: 'LANGUAGE_INVALID' });
      if (s.hb.languages.some(function (l) { return l.language === canon; })) return Promise.resolve({ refused: true, reason: 'LANGUAGE_EXISTS_EDIT_IT', language: canon });
      if (!gate()) return Promise.resolve(view());
      return choose(canon).then(function () {
        var c = s.hb.content;
        if (s.hb.language !== canon || !c || c.state !== 'NOT_SET' && c.state !== 'READY') return view();   // read failed: no editor
        s.copy = copyHolder(s.detail, canon, c);      // NOT_SET -> expected null (create); READY (created meanwhile) -> its version
        return view();
      });
    }
    function editCopy(fn) {
      if (!s.copy || s.copy.saving) return view();
      if (s.copy.locked) { s.notice = 'EDIT_LOCKED_OUTCOME_UNKNOWN'; return view(); }
      fn(s.copy.fields); if (s.copy.outcome) { s.copy.outcome = null; s.copy.key = null; }
      return view();
    }
    function cancelCopy() { if (s.copy && s.copy.locked) s.notice = 'WRITE_OUTCOME_STILL_UNKNOWN'; s.copy = null; return view(); }
    function copyCommitted(r, h) {
      if (s.copy === h) s.copy = null;
      bus.emit({ type: 'COMMITTED', source: page, revision: r.revision });
      var lang = h.language;
      if (!s.selected) { s.notice = 'COPY_SAVED'; return view(); }
      s.hb.language = lang;
      return languages(s.selected).then(function () { s.notice = s.hb.language === lang && s.hb.content && s.hb.content.state === 'READY' ? 'COPY_SAVED' : 'COPY_SAVED_REFRESH_FAILED'; return view(); });
    }
    function saveCopy() {
      var c = s.copy; if (!c || c.saving || !gate()) return Promise.resolve(view());
      if (!can('sku.feature.write')) { s.copy = null; s.notice = 'WRITE_ACCESS_REMOVED'; return Promise.resolve(view()); }
      if (c.locked && c.pending) return runPending(c.pending, c, copyCommitted);
      var nul = function (v) { return v === '' ? null : v; };
      var body = { series_id: c.seriesId, language: c.language, expected_updated_at: c.expected, product_title: nul(c.fields.product_title), product_description: nul(c.fields.product_description),
        generic_keyword: nul(c.fields.generic_keyword), bullets: c.fields.bullets.map(nul) };
      return runPending(makePending('copy', 'feature', c.seriesId, body, newKey()), c, copyCommitted);
    }
    // whole-series rename (DE06): preview first, then one transaction bound to that preview (R1: preview_token)
    function previewRename(sid) {
      if (!can('sku.general.write') || !gate()) return Promise.resolve(view());
      var blk = blockedByUnresolved('rename'); if (blk) return Promise.resolve(blk);
      if (s.unresolved) { s.rename = s.unresolved.holder; s.notice = 'UNRESOLVED_WRITE_REOPENED'; return Promise.resolve(view()); }
      if (reopenFlight('rename')) return Promise.resolve(view());
      var ep = sess.epoch(), holder = { seriesId: sid, state: 'LOADING', name: '', key: null, pending: null, locked: false }; s.rename = holder;
      return safe(function () { return api.renamePreview(sid); }, bad).then(function (r) {
        if (!live(ep) || s.rename !== holder) return view();
        if (DENIALS[r.state]) return deny(r);
        s.rename = r.state === 'READY' ? { seriesId: sid, state: 'READY', preview: r.preview, name: r.preview.registry_name || '', key: null, outcome: null, pending: null, locked: false } : { seriesId: sid, state: r.state, code: r.code, name: '', key: null, pending: null, locked: false };
        return view();
      });
    }
    function setRenameName(n) {
      var r = s.rename; if (!r || r.state !== 'READY' || r.saving) return view();
      if (r.locked) { s.notice = 'EDIT_LOCKED_OUTCOME_UNKNOWN'; return view(); }
      r.name = String(n); if (r.outcome) { r.outcome = null; r.key = null; }
      return view();
    }
    function cancelRename() { if (s.rename && s.rename.locked) s.notice = 'WRITE_OUTCOME_STILL_UNKNOWN'; s.rename = null; return view(); }
    function renameCommitted(r, h) { if (s.rename === h) s.rename = null; return afterCommit('SERIES_RENAMED', r, s.selected); }
    function saveRename() {
      var rn = s.rename; if (!rn || rn.state !== 'READY' || rn.saving || !gate()) return Promise.resolve(view());
      if (rn.locked && rn.pending) return runPending(rn.pending, rn, renameCommitted);
      if (rn.outcome && rn.outcome.code === 'PREVIEW_STALE') return Promise.resolve(view());          // a new preview is required first
      return runPending(makePending('rename', 'rename', rn.seriesId, { name: rn.name, expected_name: rn.preview.registry_name, preview_token: rn.preview.preview_token }, newKey()), rn, renameCommitted);
    }

    // ------------------------------------------------------------------ EX05 export / EX06 import preview (no writer)
    /** every authorised SKU at ONE revision (blank query, all pages). A page failure or a revision change refuses. */
    function readUniverse() {
      var ep = sess.epoch(), items = [], rev = null, pages = 0;
      var q = { q: null, inventory_condition: null, sort: 'sku', limit: EXPORT_PAGE, categories: [], lifecycleGroups: [], seriesIds: [], contentLanguage: null };
      function step(cursor) {
        if (!live(ep) || !sess.canRequest()) return Promise.resolve({ ok: false, reason: 'SIGNED_OUT' });
        if (++pages > EXPORT_MAX_PAGES) return Promise.resolve({ ok: false, reason: 'TOO_MANY_PAGES' });
        return safe(function () { return api.listSkus(Object.assign({}, q, { cursor: cursor })); }, bad).then(function (r) {
          if (!live(ep)) return { ok: false, reason: 'SIGNED_OUT' };
          if (DENIALS[r.state]) { deny(r); return { ok: false, reason: r.state }; }
          if (r.state !== 'READY' && r.state !== 'EMPTY') return { ok: false, reason: r.state === 'STALE' ? 'SOURCE_CHANGED' : 'SOURCE_UNREADABLE', code: r.code || r.state };
          if (rev !== null && r.revision !== rev) return { ok: false, reason: 'SOURCE_CHANGED' };
          rev = r.revision; items = items.concat(r.items);
          if (Array.isArray(r.quarantined) && r.quarantined.length) return { ok: false, reason: 'QUARANTINED_ROWS', count: r.quarantined.length };   // never a silently partial universe
          return r.nextCursor ? step(r.nextCursor) : { ok: true, items: items, revision: rev };
        });
      }
      return step(null);
    }
    function exportRow(i) {
      return { sku: i.sku, product_name: i.productName, product_name_cn: i.productNameCn, category: i.category, series: i.series ? i.series.name : null, lifecycle: i.lifecycle,
        inventory_condition: i.inventoryCondition, product_manager: i.productManager, image_url: i.image ? i.image.ref : null, gs1_code: i.gs1 ? i.gs1.code : null, gs1_type: i.gs1 ? i.gs1.type : null,
        units_per_carton: i.unitsPerCarton, created_at: i.createdAt, updated_at: i.updatedAt };
    }
    function exportTemplate() {
      if (!can('sku.general.read')) return Promise.resolve({ state: 'REFUSED', reason: 'CAPABILITY_MISSING' });
      if (!gate()) return Promise.resolve({ state: 'REFUSED', reason: 'SIGNED_OUT' });
      return readUniverse().then(function (u) {
        if (!u.ok) { s.notice = 'EXPORT_REFUSED'; return { state: 'REFUSED', reason: u.reason, code: u.code || null }; }
        var rows = u.items.map(function (i) { var o = exportRow(i); return EXPORT_COLUMNS.map(function (k) { return o[k] == null ? '' : String(o[k]); }); });
        var text = CSV.stringify([EXPORT_COLUMNS].concat(rows)); s.notice = 'EXPORT_READY';
        return { state: 'READY', filename: 'sku_status_template_rev' + u.revision + '.csv', text: text, rows: rows.length, revision: u.revision, columns: EXPORT_COLUMNS.slice(), scope: 'ALL_AUTHORISED' };
      });
    }
    function previewImport(text, size) {
      if (!can('sku.import.preview')) return Promise.resolve({ state: 'REFUSED', reason: 'CAPABILITY_MISSING' });
      if (!gate()) return Promise.resolve({ state: 'REFUSED', reason: 'SIGNED_OUT' });
      if (typeof size === 'number' && size > IMPORT_MAX_BYTES) return Promise.resolve({ state: 'REFUSED', reason: 'FILE_TOO_LARGE' });
      return readUniverse().then(function (u) {      // the universe FIRST: unknown universe = no validation at all
        if (!u.ok) { s.importPreview = { state: 'REFUSED', reason: u.reason === 'SOURCE_CHANGED' || u.reason === 'SOURCE_UNREADABLE' ? 'UNIVERSE_UNAVAILABLE' : u.reason }; return s.importPreview; }
        if (typeof text !== 'string') { s.importPreview = { state: 'REFUSED', reason: 'FILE_NOT_TEXT' }; return s.importPreview; }
        s.importPreview = validateImport(text, u);
        return s.importPreview;
      });
    }
    function validateImport(text, u) {
      var parsed = CSV.parse(text);
      if (!parsed.ok) return { state: 'REFUSED', reason: 'CSV_INVALID', code: parsed.code, line: parsed.line, written: 0 };
      var rows = parsed.rows.filter(function (r) { return !(r.length === 1 && r[0] === ''); });
      if (!rows.length) return { state: 'REFUSED', reason: 'CSV_EMPTY', written: 0 };
      var header = rows[0].map(function (h) { return h.trim().toLowerCase(); }), fileProblems = [];
      header.forEach(function (h, n) {
        if (header.indexOf(h) !== n) fileProblems.push({ field: h, code: 'HEADER_DUPLICATE' });
        else if (EXPORT_COLUMNS.indexOf(h) < 0) fileProblems.push({ field: h, code: F.SENSITIVE.test(h) ? 'PRICE_GROUP_DEFAULT_DENY' : 'HEADER_UNKNOWN' });
      });
      ['sku', 'lifecycle'].forEach(function (h) { if (header.indexOf(h) < 0) fileProblems.push({ field: h, code: 'HEADER_REQUIRED' }); });
      if (fileProblems.length) return { state: 'REFUSED', reason: 'HEADER_INVALID', problems: fileProblems, written: 0 };
      var bySku = {}, seriesByName = {};
      u.items.forEach(function (i) { if (i && typeof i.sku === 'string') bySku[i.sku.trim().toLowerCase()] = i; if (i && i.series && i.series.seriesId && typeof i.series.name === 'string') seriesByName[i.series.name.trim().toLowerCase()] = i.series.seriesId; });
      var seen = {}, out = [], counts = { new: 0, update: 0, unchanged: 0, error: 0 };
      rows.slice(1).forEach(function (cells, n) {
        var line = n + 2, rec = {}; header.forEach(function (h, k) { rec[h] = k < cells.length ? cells[k] : ''; });
        var probs = [], sku = (rec.sku || '').trim(), fold = sku.toLowerCase(), action = 'error', changes = [];
        if (cells.length !== header.length) probs.push({ field: 'row', code: 'COLUMN_COUNT_MISMATCH' });
        if (sku === '') probs.push({ field: 'sku', code: 'SKU_CODE_INVALID' });
        else if (seen[fold]) probs.push({ field: 'sku', code: 'SKU_DUPLICATE_IN_FILE', firstLine: seen[fold] });
        if (sku !== '' && !seen[fold]) seen[fold] = line;
        if (!probs.length) {
          var existing = bySku[fold] || null, f = F.createForm(existing);
          if (!existing) { F.setField(f, 'sku', sku); F.setField(f, 'inventory_condition', (rec.inventory_condition || '').trim()); }
          else if ('inventory_condition' in rec && rec.inventory_condition.trim() !== '' && rec.inventory_condition.trim() !== existing.inventoryCondition) probs.push({ field: 'inventory_condition', code: 'CONDITION_IMMUTABLE_USE_NEW_SKU' });
          ['product_name', 'product_name_cn', 'category', 'product_manager', 'image_url', 'gs1_code', 'gs1_type', 'units_per_carton'].forEach(function (k) {
            if (!(k in rec)) return; var v = rec[k].trim();
            if (existing ? v !== f.original[k] : v !== '') { F.setField(f, k, v); changes.push(k); }
          });
          var lc = (rec.lifecycle || '').trim();
          if (lc !== '' && !(existing && (lc === f.lifecycle.original || lc === f.lifecycle.canonical))) {
            if (F.LIFECYCLES.indexOf(lc) < 0) probs.push({ field: 'lifecycle', code: 'LIFECYCLE_NOT_CANONICAL' }); else { F.setLifecycle(f, lc); changes.push('lifecycle'); }
          }
          if ('series' in rec) {
            var sn = rec.series.trim(), cur = f.seriesOriginal ? (f.seriesOriginal.name || '') : '';
            if (sn !== cur) {
              var known = seriesByName[sn.toLowerCase()];      // an existing series name maps to that series (never a duplicate "new")
              if (sn === '') { if (existing) F.setSeries(f, { mode: 'none' }); } else if (known) F.setSeries(f, { mode: 'existing', seriesId: known }); else F.setSeries(f, { mode: 'new', name: sn });
              changes.push('series');
            }
          }
          if (!probs.length) {
            var b = F.buildPayload(f);
            if (b.problems.length) probs = probs.concat(b.problems);
            else if (existing && b.nothing) action = 'unchanged';
            else action = existing ? 'update' : 'new';
          }
        }
        if (probs.length) action = 'error';
        counts[action]++;
        out.push({ line: line, sku: sku, action: action, problems: probs, changes: action === 'error' ? [] : changes });
      });
      return { state: 'READY', revision: u.revision, total: out.length, counts: counts, rows: out, ignoredColumns: header.filter(function (h) { return IMPORT_SERVER_MANAGED.indexOf(h) >= 0; }), written: 0, note: 'PREVIEW_ONLY_NOTHING_WRITTEN' };
    }

    // ------------------------------------------------------------------ query / prefs
    function setArray(k, values) {
      if (['categories', 'lifecycleGroups', 'seriesIds'].indexOf(k) < 0) return Promise.resolve(view());
      var seen = {}, out = [];
      (values || []).forEach(function (v) { var key = v === null ? '\u0000' : String(v); if (!seen[key] && (v === null ? k === 'seriesIds' : String(v).trim() !== '')) { seen[key] = 1; out.push(v); } });
      s.query[k] = out; s.notice = null;
      if (k === 'categories') { var valid = seriesChoices().map(function (x) { return x.seriesId; }); s.query.seriesIds = s.query.seriesIds.filter(function (id) { return id === null || s.opts.status !== 'READY' || valid.indexOf(id) >= 0; }); }
      return firstPage();
    }
    function selectAll(k) {              // DR06: every current choice of that filter (independent of choice-search text)
      var fo = view().filterOptions;
      var all = k === 'categories' ? fo.category.filter(function (o) { return o.usable; }).map(function (o) { return o.value; }) : k === 'lifecycleGroups' ? fo.lifecycleGroups.map(function (g) { return g.group; })
        : k === 'seriesIds' ? fo.series.map(function (x) { return x.seriesId; }).concat(fo.noSeries > 0 ? [null] : []) : [];
      return setArray(k, all);
    }
    function pagePrefs() { var p = prefs.get(); return Object.assign({}, (p.columns && p.columns[page]) || {}); }
    function savePage(pp) { var p = prefs.get(), cols = Object.assign({}, p.columns || {}); cols[page] = pp; prefs.set({ columns: cols }); return view(); }
    var c = {
      view: view, session: sess,
      load: function () { s.notice = null; if (s.phase === 'SIGNED_OUT' && sess.canRequest()) s.phase = 'IDLE'; return loadAll(); },
      reload: function () { s.notice = null; if (s.phase === 'SIGNED_OUT' && sess.canRequest()) s.phase = 'IDLE'; return loadAll(); },
      retry: function (kind) {
        if (!gate()) return Promise.resolve(view());
        var k = kind || s.hb.failed || s.failed || 'list';
        if (k === 'detail') return s.selected ? fetchDetail(s.selected, 'RETRY') : Promise.resolve(view());
        if (k === 'more') return loadMore();
        if (k === 'options') return fetchOptions('RETRY');
        if (k === 'open' || k === 'languages') return s.selected ? languages(s.selected) : Promise.resolve(view());
        if (k === 'feature') return s.hb.language ? choose(s.hb.language) : Promise.resolve(view());
        return firstPage();
      },
      setSearch: function (q) { s.query.q = q && String(q).trim() !== '' ? String(q) : null; s.notice = null; return firstPage(); },
      setCondition: function (v) { s.query.inventory_condition = v === 'NEW' || v === 'LIKE_NEW' ? v : null; return firstPage(); },
      setArray: setArray, selectAll: selectAll,
      clearFilters: function () { var cl = s.query.contentLanguage; s.query = blankQuery(lim); s.query.contentLanguage = cl; s.notice = null; return firstPage(); },   // HB07: copy language + units kept
      setSort: function (v) { if (v !== 'sku' && v !== 'product_name') return Promise.resolve(view()); s.query.sort = v; return firstPage(); },
      setContentLanguage: function (lang) { s.query.contentLanguage = typeof lang === 'string' && lang !== '' ? lang : null; return s.query.q ? firstPage() : Promise.resolve(view()); },
      loadMore: loadMore,
      select: function (id) { if (!gate()) return Promise.resolve(view()); return page === 'handbook' ? languages(id) : fetchDetail(id, 'SELECT'); },
      closeDetail: function () { s.dseq++; s.hb.seq++; s.selected = null; s.detail = null; s.hb = { languages: null, language: null, content: null, failed: null, seq: s.hb.seq }; return view(); },
      chooseLanguage: choose,
      setColumnVisible: function (key, on) { var col = COLUMNS.filter(function (x) { return x.key === key; })[0]; if (!col || col.fixed) return view(); var pp = pagePrefs(), h = Array.isArray(pp.hidden) ? pp.hidden.slice() : []; h = h.filter(function (x) { return x !== key; }); if (!on) h.push(key); pp.hidden = h; return savePage(pp); },
      showAllColumns: function () { var pp = pagePrefs(); pp.hidden = []; return savePage(pp); },
      setColumnWidth: function (key, px) { var n = Number(px); if (!COLUMNS.some(function (x) { return x.key === key; }) || !Number.isInteger(n) || n < WIDTH_MIN || n > WIDTH_MAX) return view(); var pp = pagePrefs(), w = Object.assign({}, pp.widths || {}); w[key] = n; pp.widths = w; return savePage(pp); },
      resetWidths: function () { prefs.resetWidths(page); return view(); },
      setView: function (v) { var pp = pagePrefs(); pp.view = v === 'cards' ? 'cards' : 'table'; return savePage(pp); },
      setUnits: function (p) { prefs.set({ dim: p.dim, weight: p.weight }); return view(); },        // display only: no request is sent (UN11)
      setUiLanguage: function (l) { prefs.set({ uiLang: l }); return view(); },                       // never touches the copy language (HB02)
      openAdd: function () { return openEditor('create'); }, openEdit: function () { return openEditor('edit'); }, cancelEdit: cancelEditor, clearDraft: clearDraft, save: save,
      edit: edit, openCopy: openCopy, openCopyNew: openCopyNew, editCopy: editCopy, cancelCopy: cancelCopy, saveCopy: saveCopy,
      previewRename: previewRename, setRenameName: setRenameName, cancelRename: cancelRename, saveRename: saveRename,
      exportTemplate: exportTemplate, previewImport: previewImport, closeImportPreview: function () { s.importPreview = null; return view(); },
      importFile: function () { return { refused: true, reason: 'IMPORT_WRITE_NOT_IN_THIS_SLICE' }; },     // EX07 stays excluded: preview only
      deleteSku: function () { return { refused: true, reason: 'DELETE_NOT_IN_THIS_SLICE' }; },
    };
    return c;
  }

  function createWorkspace(d) {
    if (!d || !d.api || !d.session || !d.prefs) throw new Error('WORKSPACE_NEEDS_API_SESSION_PREFS');
    var bus = createBus();
    // account scoping for prefs + drafts: the session's bound account, else the API's own user id (assumeActive harnesses)
    function bindAccount() {
      var uid = d.session.view().userId;
      if (uid) { d.prefs.setAccount(uid); if (d.drafts) d.drafts.setAccount(uid); return Promise.resolve(uid); }
      if (!d.session.canRequest() || typeof d.api.me !== 'function') { d.prefs.setAccount(null); if (d.drafts) d.drafts.setAccount(null); return Promise.resolve(null); }
      return Promise.resolve(d.api.me()).then(function (r) { var id = r && r.state === 'READY' && r.body && typeof r.body.user_id === 'string' ? r.body.user_id : null; d.prefs.setAccount(id); if (d.drafts) d.drafts.setAccount(id); return id; }, function () { return null; });
    }
    d.session.register(function () { d.prefs.setAccount(null); if (d.drafts) d.drafts.setAccount(null); });
    var common = { api: d.api, session: d.session, prefs: d.prefs, drafts: d.drafts || null, bus: bus, newKey: d.newKey, limit: d.limit };
    return { details: createPage('details', common), handbook: createPage('handbook', common), bus: bus, bindAccount: bindAccount, COLUMNS: COLUMNS };
  }
  var api = { createWorkspace: createWorkspace, COLUMNS: COLUMNS, WIDTH_MIN: WIDTH_MIN, WIDTH_MAX: WIDTH_MAX, EXPORT_COLUMNS: EXPORT_COLUMNS, canonicalLanguage: canonicalLanguage };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.KMSkuWorkspace = api;
})(typeof window !== 'undefined' ? window : this);
