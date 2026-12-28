// Kitchen Mama Operation System - Site Inventory SNAPSHOT READER (SI-ALLOC-SNAPSHOT candidate r3, KMSAR).
// -----------------------------------------------------------------------------------------------------------------
// CANDIDATE ONLY. Decides, for one site scope, what the page does when the flag USE_SITE_ALLOCATION_SNAPSHOT is on:
//
//   READY       -> apply the stored display answer. No recompute request is sent.
//   STALE       -> apply it, marked stale with its time and reasons. FINAL-VERIFY-1: no refresh request is sent
//                  (the daily scheduled batch republishes); the page READS ONLY.
//   NOT_READY   -> apply nothing, show "not ready". No refresh request, NO fallback to the live recompute.
//   ERROR       -> show the error. NO fallback either.
//   UNSUPPORTED -> the backend does not have the snapshot (old GS, action not enabled, LIKE_NEW view). FINAL-VERIFY-1:
//                  the page shows it as an error (SNAPSHOT_BACKEND_UNSUPPORTED) and does NOT fall back to the live read.
// askRefresh / retryRefresh below are kept for an explicit caller only; load() never calls them (FINAL-VERIFY-1).
//
// Refresh requests (r2, SI-R1-03 / SI-R1-04). One record per (site, published generations, source revision):
//   COVERED    the server says a running job already covers every unit this site needs -> nothing is sent.
//   IN_FLIGHT  a request is on its way -> nothing more is sent.
//   ACCEPTED   the server accepted / queued it -> nothing more is sent while that job runs. If the job ends and the
//              snapshot is still the same stale one, it counts as a failed attempt and may be retried.
//   FAILED     transport error or refusal -> retried only when the page LOADS this site again (search / site switch /
//              reload) and the backoff has passed: 30 s after the 1st failed attempt, 2 min after the 2nd. There is no
//              background timer: waiting alone never retries.
//   EXHAUSTED  MAX_ATTEMPTS (3, the first request included) failed -> the 3rd failure goes straight here; no automatic
//              request; the page offers an explicit retry (retryRefresh). (r3: the unused 5 min entry was removed.)
//   MAINTENANCE the formal sheets are under controlled maintenance (Owner policy 2) -> nothing is sent; the end of
//              maintenance starts the full recompute on the server.
// "Requested" is only shown after the server accepted. A new generation or a new source revision is a new record,
// so nothing stays deduplicated forever.
//
// Flag off (default) -> the page never calls this module (rollback = turn the flag off).
// Display only: the values feed cells and banners, never Submit / Confirm, never factoryAvailability.rows().
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; }
  if (typeof window !== 'undefined') { window.KM = window.KM || {}; window.KM.siteAllocationSnapshotReader = api; window.KMSAR = api; }
  if (typeof root !== 'undefined' && root) { root.KMSAR = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var FLAG = 'USE_SITE_ALLOCATION_SNAPSHOT';
  var UNSUPPORTED_CODES = { UNKNOWN_ACTION: 1, PRODUCTION_ACTION_NOT_ENABLED: 1, ACTION_NOT_SUPPORTED: 1, SNAPSHOT_RUNTIME_MISSING: 1 };
  var ACCEPTED_STATUSES = { QUEUED: 1, ALREADY_RUNNING: 1, SKIPPED_ALREADY_CURRENT: 1, NOT_APPLICABLE: 1 };
  var TERMINAL = { DONE: 1, PARTIAL: 1, FAILED: 1, CANCELLED: 1, CORRUPT: 1 };
  var MAX_ATTEMPTS = 3;
  var BACKOFF_MS = [30000, 120000];   // r3: after the 1st and the 2nd failure; the 3rd is EXHAUSTED
  var refreshState = {};   // key -> { status, attempts, nextAt, code, acceptedRunId, acceptedAt }

  function str(v) { return String(v === undefined || v === null ? '' : v).trim(); }
  // INTEGRATION-1: the ALL-USER switch is the SERVER capability (getClientCapabilities data.siteAllocationSnapshotEnabled,
  // default off, mirrored by the db-api capability bootstrap). KM_FLAGS.USE_SITE_ALLOCATION_SNAPSHOT === false is a
  // per-browser KILL switch only: a console value can never turn the feature on, for anyone.
  function serverEnabled() {
    try { return typeof window !== 'undefined' && !!window.KM && typeof window.KM.siteAllocationSnapshotCapability === 'function' && window.KM.siteAllocationSnapshotCapability() === true; } catch (e) { return false; }
  }
  function enabled(flags, server) {
    var on = arguments.length > 1 ? server === true : serverEnabled();
    if (!on) return false;
    return !(flags && flags[FLAG] === false);
  }
  function codeOf(res) {
    if (!res) return 'NO_RESPONSE';
    var e = Array.isArray(res.errors) && res.errors[0] ? res.errors[0] : res.error;
    return str((e && e.code) || res.code || (typeof e === 'string' ? e : ''));
  }
  function messageOf(res) { var e = res && (Array.isArray(res.errors) ? res.errors[0] : res.error); return str((e && e.message) || (typeof e === 'string' ? e : '') || (res && res.message)); }
  // The router answers an action it does not know with a message, not a code (01_: 'Invalid POST action ...').
  function unsupported(res) {
    var c = codeOf(res);
    if (UNSUPPORTED_CODES[c]) return true;
    var m = messageOf(res);
    return m.indexOf('Invalid POST action') === 0 || m.indexOf('Invalid GET action') === 0 || m.indexOf('Unknown action') === 0;
  }
  function scopeKey(scope) { return [str(scope.company), str(scope.country), str(scope.marketplace)].join('||').toLowerCase(); }
  function refreshKey(scope, snap) {
    var gens = [];
    var units = snap && snap.units ? snap.units : {};
    Object.keys(units).sort().forEach(function (u) { gens.push(u + '=' + str(units[u] && units[u].generation)); });
    return scopeKey(scope) + '#' + gens.join(',') + '#' + str(snap && snap.currentSourceRevision);
  }
  function backoff(attempts) { return BACKOFF_MS[Math.min(Math.max(attempts, 1), BACKOFF_MS.length) - 1]; }
  function view(rec, extra) {
    var v = { status: rec.status, attempts: rec.attempts || 0, code: rec.code || null };
    for (var k in (extra || {})) v[k] = extra[k];
    return v;
  }

  // Resolves { status, attempts, code, retryInMs? }. Never throws, never sends a second request for the same record
  // while one is in flight or accepted and covered.
  function askRefresh(db, scope, snap, now, force) {
    var job = snap && snap.job;
    if (job && job.coversRequired === true) return Promise.resolve({ status: 'COVERED', attempts: 0, code: null });
    if (!db || typeof db.startSiteAllocationSnapshotRefresh !== 'function') return Promise.resolve({ status: 'UNAVAILABLE', attempts: 0, code: 'REFRESH_METHOD_MISSING' });
    var k = refreshKey(scope, snap), rec = refreshState[k] || { status: 'NEW', attempts: 0 };
    if (rec.status === 'IN_FLIGHT') return Promise.resolve(view(rec));
    if (rec.status === 'ACCEPTED') {
      // The accepted job no longer covers this site and the snapshot is still the same stale one: that attempt ended
      // without a publish. It becomes a failed attempt (retry allowed now, still bounded by MAX_ATTEMPTS).
      // r3 (SI-R2-02): a job the SERVER reports as expired (not touched within its take-over window) has ended too; the
      // browser never decides expiry from its own clock, it only reads job.expired.
      var ended = !job || TERMINAL[str(job.status)] || job.expired === true || (rec.acceptedRunId && job.runId && job.runId !== rec.acceptedRunId && !job.coversRequired);
      if (!ended) return Promise.resolve(view(rec));
      rec = { status: 'FAILED', attempts: rec.attempts, nextAt: now, code: (job && job.expired === true) ? 'REFRESH_JOB_EXPIRED' : (str(job && job.error) || 'REFRESH_ENDED_WITHOUT_PUBLISH') };
      refreshState[k] = rec;
    }
    if (rec.status === 'FAILED' || rec.status === 'EXHAUSTED') {
      if (!force && rec.attempts >= MAX_ATTEMPTS) { rec.status = 'EXHAUSTED'; refreshState[k] = rec; return Promise.resolve(view(rec, { manualRetry: true })); }
      if (!force && now < (rec.nextAt || 0)) return Promise.resolve(view(rec, { retryInMs: rec.nextAt - now }));
    }
    var attempts = (force ? 0 : rec.attempts || 0) + 1;
    var inflight = { status: 'IN_FLIGHT', attempts: attempts };
    refreshState[k] = inflight;
    function failed(code) {
      var r = { status: attempts >= MAX_ATTEMPTS ? 'EXHAUSTED' : 'FAILED', attempts: attempts, nextAt: now + backoff(attempts), code: code };
      refreshState[k] = r;
      return r.status === 'EXHAUSTED' ? view(r, { manualRetry: true }) : view(r, { retryInMs: backoff(attempts) });
    }
    var p;
    try { p = Promise.resolve(db.startSiteAllocationSnapshotRefresh({ company: scope.company, country: scope.country, marketplace: scope.marketplace, inventoryCondition: 'NEW' })); }
    catch (e) { return Promise.resolve(failed('REFRESH_REQUEST_THREW')); }
    return p.then(function (res) {
      if (res && res.success === true && ACCEPTED_STATUSES[str(res.data && res.data.status || res.status)]) {
        var acc = { status: 'ACCEPTED', attempts: attempts, acceptedRunId: str(res.data && res.data.runId || res.runId) || null, acceptedAt: now,
          serverStatus: str(res.data && res.data.status || res.status) };
        refreshState[k] = acc;
        return view(acc, { serverStatus: acc.serverStatus });
      }
      return failed(codeOf(res) || 'REFRESH_REFUSED');
    }, function (e) { return failed('REFRESH_REQUEST_FAILED' + (e && e.message ? ': ' + str(e.message).slice(0, 80) : '')); });
  }

  // opts = { db, scope{company,country,marketplace,inventoryCondition}, onApply(env, info), onState(state), now() }
  // Resolves { outcome, state, refresh, refreshRequested } and never throws.
  function load(opts) {
    opts = opts || {};
    var db = opts.db, scope = opts.scope || {}, onApply = opts.onApply || function () {}, onState = opts.onState || function () {};
    var now = typeof opts.now === 'function' ? opts.now : function () { return Date.now(); };
    if (str(scope.inventoryCondition).toUpperCase() === 'LIKE_NEW') return Promise.resolve({ outcome: 'UNSUPPORTED', state: 'NOT_APPLICABLE' });
    if (!db || typeof db.getSiteAllocationSnapshot !== 'function') return Promise.resolve({ outcome: 'UNSUPPORTED', state: 'READER_UNAVAILABLE' });
    onState({ state: 'LOADING' });
    return Promise.resolve().then(function () {
      return db.getSiteAllocationSnapshot({ company: scope.company, country: scope.country, marketplace: scope.marketplace, inventoryCondition: 'NEW' });
    }).then(function (res) {
      if (!res || res.success !== true) {
        if (unsupported(res)) return { outcome: 'UNSUPPORTED', state: 'BACKEND_WITHOUT_SNAPSHOT', code: codeOf(res) };
        onState({ state: 'ERROR', code: codeOf(res) || 'SNAPSHOT_READ_FAILED', message: messageOf(res) });
        return { outcome: 'ERROR', state: 'ERROR', code: codeOf(res) };
      }
      var snap = res.meta && res.meta.siteAllocationSnapshot;
      if (!snap || !snap.state) { onState({ state: 'ERROR', code: 'SNAPSHOT_META_MISSING' }); return { outcome: 'ERROR', state: 'ERROR', code: 'SNAPSHOT_META_MISSING' }; }
      if (snap.state === 'NOT_APPLICABLE') return { outcome: 'UNSUPPORTED', state: 'NOT_APPLICABLE' };
      if (snap.state === 'READY') { onApply(res, { stale: false, snapshot: snap }); onState({ state: 'READY', snapshot: snap }); return { outcome: 'APPLIED_READY', state: 'READY', refreshRequested: false }; }
      if (snap.state === 'STALE') onApply(res, { stale: true, snapshot: snap });
      // FINAL-VERIFY-1: with the flag on the page READS ONLY. It never asks the server for a recompute: the daily
      // scheduled batch (and its same-batch continuation) republishes. STALE / NOT_READY are shown, nothing is sent.
      // r3 (Owner policy 2): under controlled maintenance the end of maintenance recomputes on the server.
      var inMaintenance = (snap.reasons || []).indexOf('MAINTENANCE_IN_PROGRESS') !== -1;
      var refresh = { status: inMaintenance ? 'MAINTENANCE' : 'NOT_REQUESTED', attempts: 0, code: null };
      onState({ state: snap.state, snapshot: snap, refresh: refresh, refreshRequested: false });
      return { outcome: snap.state === 'STALE' ? 'APPLIED_STALE' : 'NOT_READY', state: snap.state, refresh: refresh, refreshRequested: false };
    }).catch(function (e) {
      onState({ state: 'ERROR', code: 'SNAPSHOT_READ_THREW', message: str(e && e.message) });
      return { outcome: 'ERROR', state: 'ERROR', code: 'SNAPSHOT_READ_THREW' };
    });
  }

  // Explicit retry from the page (button). Resets the attempt budget of this record only, then asks once.
  function retryRefresh(opts) {
    opts = opts || {};
    var now = typeof opts.now === 'function' ? opts.now() : Date.now();
    return askRefresh(opts.db, opts.scope || {}, opts.snapshot || {}, now, true);
  }

  // Factory CN / TW for one SKU from an applied snapshot answer. Display only.
  function factoryFor(env, sku) {
    var snap = env && env.meta && env.meta.siteAllocationSnapshot;
    if (!snap || (snap.state !== 'READY' && snap.state !== 'STALE')) return null;
    var f = snap.factoryBySku && snap.factoryBySku[str(sku).toUpperCase()];
    if (!f) return { cn: null, tw: null, state: 'UNAVAILABLE', stale: snap.state === 'STALE', source: 'snapshot' };
    return { cn: f.cn, tw: f.tw, state: f.state, stale: snap.state === 'STALE', calculatedAt: f.calculatedAt, source: 'snapshot' };
  }

  function refreshText(r) {
    if (!r || !r.status) return '';
    switch (r.status) {
      case 'NOT_REQUESTED': return '每日排程更新後恢復；此頁不自動要求重新計算。';
      case 'CHECKING': return '確認重新計算狀態中…';
      case 'COVERED': return '重新計算進行中（已涵蓋此站點的庫存池）。';
      case 'IN_FLIGHT': return '正在送出重新計算要求…';
      case 'ACCEPTED': return '已要求重新計算（伺服器已受理）。';
      case 'FAILED': return '重新計算要求未成功（' + str(r.code) + '），約 ' + Math.ceil((r.retryInMs || 0) / 1000) + ' 秒後重新查詢時再試。';
      case 'EXHAUSTED': return '重新計算要求多次未成功（' + str(r.code) + '），請按「重試」。';
      case 'UNAVAILABLE': return '此版本無法要求重新計算。';
      case 'MAINTENANCE': return '正式表受控維護中；維護結束時系統會推進來源版本並重算完整庫存池，期間不送重新計算要求。';
      default: return '';
    }
  }
  // r3 (Owner policy 3): every date / time on the banner is the Taipei business calendar, whatever the viewer's clock.
  // Asia/Taipei has no daylight saving time, so a fixed +08:00 is exact. An unparsable time is shown as unknown.
  function taipeiStamp(iso) {
    var t = Date.parse(str(iso));
    if (!isFinite(t)) return '';
    var d = new Date(t + 8 * 3600000), p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate()) + ' ' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes());
  }
  // The oldest unit decides the time shown; the calculation date and the factory FC month are the stored Taipei ones.
  function stampInfo(units) {
    var at = '', date = '', month = '';
    Object.keys(units || {}).sort().forEach(function (u) {
      var x = units[u] || {};
      if (x.calculatedAt && (!at || Date.parse(x.calculatedAt) < Date.parse(at))) at = x.calculatedAt;
      if (x.calculationDate && (!date || x.calculationDate < date)) date = x.calculationDate;
      if (/^FACTORY\|/.test(u) && x.calculationMonth) month = str(x.calculationMonth);
    });
    if (!month) Object.keys(units || {}).sort().forEach(function (u) { if (!month && units[u] && units[u].calculationMonth) month = str(units[u].calculationMonth); });
    return '計算日（台北）' + (date || '未知') + '；工廠 FC 月份 ' + (month || '未知') + '；計算於 ' + (taipeiStamp(at) || '時間未知') + '（台北）';
  }
  // Banner text for the page (Traditional Chinese UI copy). Never claims the value is current or plannable.
  function bannerText(st) {
    if (!st) return '';
    var s = st.snapshot || {}, units = s.units || {}, at = stampInfo(units);
    // r2: READY only means no TRACKED writer changed the source since the calculation. A direct edit in the sheet is not
    // tracked (see START-HERE §6), so READY says so instead of claiming the value is current.
    // r3 (Owner policy 2): a direct edit of a formal sheet goes through controlled maintenance, which makes this stale first.
    if (st.state === 'READY') return '配給顯示快照（' + at + '）。僅供顯示；系統寫入會使其過期，正式表直接修改須走受控維護（先使快照過期、維護後重算）。出貨送出／確認時另行即時驗證。';
    if (st.state === 'STALE') return '配給顯示快照已過期（' + at + '；原因：' + (s.reasons || []).join('、') + '）。' + refreshText(st.refresh) + '此數字不可作為目前可規劃／可出貨量。';
    if (st.state === 'NOT_READY') return '配給顯示快照尚未產生。' + refreshText(st.refresh) + '此頁不會改用全站即時重算。';
    if (st.state === 'ERROR') return '配給顯示快照讀取失敗（' + str(st.code) + '）。';
    if (st.state === 'LOADING') return '讀取配給顯示快照中…';
    return '';
  }

  function _resetForTest() { refreshState = {}; }
  function _stateForTest() { return JSON.parse(JSON.stringify(refreshState)); }

  return { taipeiStamp: taipeiStamp, FLAG: FLAG, MAX_ATTEMPTS: MAX_ATTEMPTS, BACKOFF_MS: BACKOFF_MS.slice(), enabled: enabled, load: load, retryRefresh: retryRefresh,
    factoryFor: factoryFor, bannerText: bannerText, refreshText: refreshText, unsupported: unsupported,
    _resetForTest: _resetForTest, _stateForTest: _stateForTest };
});
