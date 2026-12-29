// Request Order Page (下單系統)

const requestOrderState = {
  series: 'All',            // legacy (unused since Category tabs replaced Series tabs — kept for back-compat)
  categoryTab: 'All',       // active Category tab (Part 2 — source: sku_details.category)
  showMode: 'all',
  filters: {
    country: [],
    marketplace: [],
    risk: [],               // placeholder filter (no risk engine yet — see Mapping v1 spec)
    category: [],           // legacy (Category is now a tab, not a filter)
    sku: '',
    dateRange: null
  },
  data: [],
  // F1-7M-UX explicit-Search gate: normal result rows render ONLY after the user presses Search. Flips true in
  // handleRequestOrderSearch; false on a Country/Marketplace/Clear scope change. Filters / Category counts / alert
  // hooks are NOT gated by this (they render independently).
  searched: false,
  expandedRowKey: null,   // composite row identity: sku|company|country|marketplace (NOT sku-only —
                          // so CO1100-R/US/Amazon and CO1100-R/CA/Amazon expand independently)
  // Pagination (Mapping v2 Part 1). Filtering + category tab apply BEFORE pagination; page resets
  // to 1 on Search / filter / tab / show-mode change. Never render all rows at once.
  page: 1,
  pageSize: 50,        // Part 5: max 50 rows per page
  confirmedSites: [],  // Site-confirmation records (frontend placeholder only — no DB write in v1)
  allocEdits: {}       // Order Allocation edits keyed by sku|country|marketplace → { T1, T2, T3, note }
};

// ---- Data source detection (Request Order Mapping v1) ----
// Live DB (google-sheet) is the authoritative source. Demo Data is the fallback for local preview.
// The page NEVER reads the Inventory Replenishment DOM.
function _roUseDb() {
  // F1-7M-B2-HOTFIX (Shape-2 cold-start): cloud eligibility INDEPENDENT of whether the broad _opDbCache has been primed
  // (F1-7L zero-prime). Order Planning's canonical first-layer is the scoped 56_ composer (getAiPlanFirstLayer) + the
  // bounded marketplace reference — neither needs _opDbCache. The former getDataSourceMode()==='google-sheet' test was
  // false on a cold session (cache not startup-primed), so initRequestOrderSection wrongly skipped the composer and
  // rendered "No Request Order data available…". Broad KM.DB.get*() getters stay null-safe ([] until their scoped loaders
  // run), so this only OPENS the canonical path — it does not read an unprimed cache. Explicit mock / unconfigured API →
  // isScopedReadEligible() false → Demo/empty branch preserved (no accidental production API call).
  return !!(window.KM && window.KM.DB && typeof window.KM.DB.isScopedReadEligible === 'function' &&
    window.KM.DB.isScopedReadEligible() && window.KM.DB.getMarketplaceSkus);
}

// F1-7L: the SECOND-LAYER expand panel + the Send path read these facts (FC regular/special/target, factory
// stock, warehouses, PO headers/lines) via the broad KM.DB.get*() getters. Instead of the retired whole-DB
// startup prime (or the old expand-time whole-DB self-load), load ONLY these tables via the bounded scoped
// getTable path (KM.DB.refreshCacheTables) — the SAME normalizer the broad getters use, so every second-layer
// fact stays BEFORE==AFTER. Once per page load (guard); force=true re-reads after a second-layer FC/Target write.
var _RO_L2_TABLES = ['fc_regular_forecast', 'fc_special_events', 'fc_target_rules', 'factory_stock', 'warehouses', 'purchase_orders', 'purchase_order_lines'];
var _roL2Ready = false;
// S4-R6 §14 - ONE SECOND-LAYER LOAD, HOWEVER MANY ROWS ARE EXPANDED WHILE IT IS IN FLIGHT.
//
// `_roL2Ready` is only set when the read RESOLVES, and there was nothing to consult in between. So
// every expand that happened inside the load window passed the guard and started the whole set
// again: measured at seven duplicate getTable requests for a second expand two seconds after the
// first, on a page whose second-layer tables were already on their way.
//
// The fix is the in-flight promise itself, which is the same shape the scoped transport uses for a
// shared open read and the same shape core/deferred-read.js uses for its LOADING state: the first
// caller starts the work and every caller that arrives before it settles gets the SAME promise.
// Cleared on settle, so a later expand after a FAILED load can still retry - which is the one thing
// a plain "already started" boolean would have taken away.
//
// This changes no read, no table, no order and no rendered state. It removes duplicates only.
//
// S4-R7 §4 — AND NOW IT HAS THE FOUR WORDS, BECAUSE THE EXPAND HAS TO ASK.
//
// The in-flight promise above stopped two expands from both starting the read. It could not answer
// the question this round needs answered: the expand handler no longer LOADS anything, so it has to
// be able to ask what the state of the second layer is and say so truthfully. NOT_LOADED, LOADING,
// READY and FAILED are exactly the four core/deferred-read.js was built to hold, and it already
// carries the single-flight, the sticky FAILED, the one-read retry() and the epoch that stops a
// superseded answer committing. Reusing it is the difference between one state machine in this
// codebase and two that will disagree.
//
// The READ IS UNCHANGED — refreshCacheTables over the same seven tables, handed in as the custom
// reader. Nothing about WHAT is read moved; only WHEN, and who is allowed to start it.
var RO_L2 = 'orderPlanning.l2';
function _roL2Registered_() {
  if (!(window.KM && window.KM.deferredRead)) return false;
  if (!_roL2Defined_) {
    window.KM.deferredRead.define(RO_L2, {
      tables: _RO_L2_TABLES,
      read: function (tables) { return window.KM.DB.refreshCacheTables(tables); }
    });
    _roL2Defined_ = true;
  }
  return true;
}
var _roL2Defined_ = false;
// The state, for a caller that must not start a read. NOT_LOADED when the helper is absent, which
// is honest: nothing has been read and this page cannot say it has.
function _roL2State_() {
  if (!_roL2Registered_()) return _roL2Ready ? 'READY' : 'NOT_LOADED';
  return window.KM.deferredRead.state(RO_L2);
}
// What the second layer may say about tables it has not got (order-planning-l1-l2-r1, F5). Only READY lets an empty
// block mean "no data"; NOT_LOADED / LOADING / FAILED are said as such and never drawn as "--" or "No ...". Demo
// data has no read, so it is READY.
function _roL2Gate_() {
  var s = _roUseDb() ? _roL2State_() : 'READY';
  return { state: s, ready: s === 'READY', word: s === 'READY' ? '' : s === 'LOADING' ? 'Loading…' : s === 'FAILED' ? 'Not loaded (read failed)' : 'Not loaded' };
}
function _roL2StateNote_(g) {
  if (g.ready) return '';
  return '<div class="ro-l2-state" role="status" data-l2-state="' + _roEsc(g.state) + '">Special FC, factory stock and incoming supply: ' + _roEsc(g.word) +
    (g.state === 'FAILED' ? ' <button type="button" class="btn btn-sm" onclick="roRetryL2Scopes()">Retry</button>' : '') + '</div>';
}
var _roL2Flight = null;
function _roEnsureL2Tables(force) {
  if (!_roUseDb() || !(window.KM && window.KM.DB && typeof window.KM.DB.refreshCacheTables === 'function')) return Promise.resolve();
  if (_roL2Registered_()) {
    var dr = window.KM.deferredRead;
    if (force) dr.invalidate(RO_L2);
    else if (dr.state(RO_L2) === 'FAILED') return Promise.resolve();   // sticky until the scoped Retry
    return dr.ensure(RO_L2).then(function (r) {
      // `_roL2Ready` stays the page-local truth because _roReloadAndRerender reads it to decide
      // whether a post-write refresh may narrow to the one changed table.
      _roL2Ready = !!(r && r.ok);
      return r;
    });
  }
  if (_roL2Ready && !force) return Promise.resolve();
  if (_roL2Flight && !force) return _roL2Flight;
  var flight = window.KM.DB.refreshCacheTables(_RO_L2_TABLES)
    .then(function () { _roL2Ready = true; })
    .catch(function () {});
  _roL2Flight = flight;
  flight.then(function () { if (_roL2Flight === flight) _roL2Flight = null; });
  return flight;
}

// Small helpers.
function _roEsc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function _roDistinct(arr) {
  var seen = {}, out = [];
  (arr || []).forEach(function(v) { v = String(v == null ? '' : v).trim(); if (v && !seen[v]) { seen[v] = 1; out.push(v); } });
  return out.sort();
}
// Render helper: null / undefined → "--" placeholder; numbers → localized; strings verbatim.
function _roFmt(v) {
  if (v == null) return '--';
  return (typeof v === 'number') ? v.toLocaleString() : String(v);
}
// The first layer is the verified site quantity only. Review / unallocated / uncounted PO facts remain in Incoming.
function _roOngoingCellHtml(item) {
  if (item && item.ongoingPlanningState === 'RECALCULATING') return 'Recalculating...';
  if (item && item.ongoingPlanningState === 'LOADING') return 'Calculating...';
  if (item && item.ongoingPlanningState === 'ERROR') return item.ongoingPlanningError ? '<span title="'+_roEsc(item.ongoingPlanningError)+'">Unavailable</span>' : 'Unavailable';
  if (item && item.ongoingPlanningState === 'SKIPPED') return '--';
  var t = item && item.totalOngoingOrders;
  if (item && item.ongoingPlanningState === 'READY' && typeof t === 'number' && isFinite(t) && t >= 0) {
    var owned = (item.ongoingOwnershipDetail && item.ongoingOwnershipDetail.site || []).reduce(function (n,e) { return n + (typeof e.qty === 'number' && isFinite(e.qty) && e.qty >= 0 ? e.qty : 0); },0);
    return '<span title="Adopted T2-T3 supply; original site share: '+_roFmt(owned)+'">'+_roFmt(t)+'</span>';
  }
  return typeof t === 'number' && isFinite(t) && t >= 0 ? _roFmt(t) : '0';
}

// ---- Runtime month helper (Mapping v2) ----
var RO_MONTH_KEYS = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
// Current wall-clock date in Asia/Taipei (canonical timezone for month windows — spec Shared rule F.1).
// Falls back to browser-local time only if Intl/timeZone is unavailable.
function _roTpeNow() {
  try {
    var parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Taipei', year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(new Date());
    var y, m, d;
    parts.forEach(function(p) { if (p.type === 'year') y = parseInt(p.value, 10); else if (p.type === 'month') m = parseInt(p.value, 10); else if (p.type === 'day') d = parseInt(p.value, 10); });
    if (y && m) return { year: y, monthIdx: m - 1, day: d || 1 };
  } catch (e) { /* fall through */ }
  var dd = new Date();
  return { year: dd.getFullYear(), monthIdx: dd.getMonth(), day: dd.getDate() };
}
// `count` consecutive months starting `startOffset` months from the current Asia/Taipei month
// (0 = current month, 1 = next month, -1 = last month). Handles year wrap. → [{ key, year, idx, label }].
function _roMonthWindow(startOffset, count) {
  var now = _roTpeNow(), y = now.year, m = now.monthIdx, out = [];
  for (var i = 0; i < count; i++) {
    var mm = m + startOffset + i;
    var yy = y + Math.floor(mm / 12);
    var idx = ((mm % 12) + 12) % 12;
    out.push({ key: RO_MONTH_KEYS[idx], year: yy, idx: idx, label: (idx + 1) + '/' + yy });
  }
  return out;
}
// Next N calendar months AFTER the current month (N+1..N+N) → [{ key, year, idx, label }].
function _roNextMonths(n) { return _roMonthWindow(1, n); }
// Past N calendar months BEFORE the current month → [{ key, year, idx, label }].
function _roPastMonths(n) { return _roMonthWindow(-n, n); }
// R10 P1-A - THE ORDER PLANNING CYCLE, AS ITS CANONICAL OWNER DEFINES IT. 43_ gapCalcContextForJob_('ORDER_PLANNING') sets the
// calculation date D = the Asia/Taipei day BEFORE the run day, the cycle = D's month, and T1..T4 = the four months after it.
// The page used a second rule (_roNextMonths: the months after TODAY), which disagrees on the 1st of every month - on 12/01 the
// stored T1 2026-12 was drawn under 2027-01. The D-1 policy and the time zone are unchanged; the page now FOLLOWS them for every
// Order Planning tier month (Demand Summary fallback labels, Order Allocation, Request Bucket, manual draft, Send).
function _roMoFromYm_(ym) {
  var m = /^(\d{4})-(\d{2})$/.exec(String(ym == null ? '' : ym)); if (!m) return null;
  var y = parseInt(m[1], 10), idx = parseInt(m[2], 10) - 1; if (idx < 0 || idx > 11) return null;
  return { key: RO_MONTH_KEYS[idx], year: y, idx: idx, label: (idx + 1) + '/' + y };
}
function _roOpCycle_() {
  var n = _roTpeNow();
  var d = new Date(Date.UTC(n.year, n.monthIdx, n.day || 1) - 864e5);   // D = Taipei yesterday (pure calendar arithmetic)
  var y = d.getUTCFullYear(), m = d.getUTCMonth(), tiers = [];
  for (var i = 1; i <= 4; i++) { var mm = m + i, yy = y + Math.floor(mm / 12), idx = ((mm % 12) + 12) % 12; tiers.push({ key: RO_MONTH_KEYS[idx], year: yy, idx: idx, label: (idx + 1) + '/' + yy }); }
  return { calculationDate: d.toISOString().slice(0, 10), cycle: y + '-' + String(m + 1).padStart(2, '0'), tiers: tiers };
}
function _roOpTierMonths_(n) { return _roOpCycle_().tiers.slice(0, n); }
function _roUpper(v) { return String(v == null ? '' : v).trim().toUpperCase(); }
function _roLower(v) { return String(v == null ? '' : v).trim().toLowerCase(); }
// Composite row identity — sku + company + country + marketplace (company may be '' → still unique per
// site). Fixes the SKU-only expand bug where same-SKU rows on different sites expanded together.
function _roRowKey(item) {
  return [item.sku || '', item.company != null ? item.company : '', item.country || '', item.marketplace || ''].join('|');
}
// Stable DOM id for a row's second-layer panel (aria-controls target). Row keys carry '|' and free text,
// so sanitize to id-safe characters.
function _roPanelId(rowKey) { return 'ro-expand-' + String(rowKey == null ? '' : rowKey).replace(/[^A-Za-z0-9_-]/g, '-'); }
// Escape a value for embedding inside a single-quoted JS string in an inline onclick handler.
function _roJs(v) { return String(v == null ? '' : v).replace(/\\/g, '\\\\').replace(/'/g, "\\'"); }
function _roIsActiveFlag(v) { var s = _roLower(v); return s === 'active' || s === 'true' || s === 'yes' || s === '1'; }

// ===== Recommendation display helpers (2026-07-24) — DISPLAY ONLY. These do NOT compute any canonical
// forecast/T1–T3/FC-Share/Recommended value; they format carton breakdowns and READ the per-tier gap the
// canonical engine (KM.utils.forecastEngine) already produced. No new formula.
// NOTE (2026-07-24 cleanup): Aging / Day-of-Supply display was REMOVED from Request Order — that concern
// lives on the Inventory Replenishment / 貨物庫存表 page (its canonical helpers). Request Order no longer
// renders DOS/90+/180+ nor fetches amazon_inventory_health_snapshot for UI. =====

// Carton breakdown for a manual Order Qty. isPartial = not an exact carton multiple (non-blocking).
// isValid=false only for negative / non-numeric (blocking). box=0 ⇒ carton unknown (treat as valid, no split).
function _roCartonBreak(orderQty, box) {
  var q = (orderQty === '' || orderQty == null) ? NaN : Number(orderQty);
  var b = parseFloat(box) || 0;
  if (isNaN(q)) return { isNumeric: false, isValid: false, isPartial: false, full: 0, loose: 0 };
  if (q < 0) return { isNumeric: true, isValid: false, isPartial: false, full: 0, loose: 0, qty: q };
  if (b <= 0) return { isNumeric: true, isValid: true, isPartial: false, full: null, loose: null, qty: q, boxUnknown: true };
  var full = Math.floor(q / b), loose = q - full * b;
  return { isNumeric: true, isValid: true, isPartial: loose !== 0, full: full, loose: loose, qty: q, box: b };
}
// Per-tier canonical gap (Recommended Qty) — reads the engine's per-tier balance; NEVER sums tiers.
// idx 0/1/2 = T1/T2/T3. Returns null when the canonical calc is absent (live-DB placeholder rows) → "--".
function _roTierBalance(item, idx) {
  var arr = [item.shortageM1, item.shortageM2, item.shortageM3];
  var s = arr[idx];
  return (typeof s === 'number' && isFinite(s)) ? s : null;
}
function _roTierRecommended(item, idx) { var s = _roTierBalance(item, idx); if (s == null) return null; return s < 0 ? Math.abs(s) : 0; }
// Suggested Qty = Recommended Qty rounded UP to a full carton multiple (canonical rounding; unchanged).
function _roTierSuggested(item, idx) {
  var rec = _roTierRecommended(item, idx); if (rec == null) return null;
  var box = parseFloat(item.boxSize) || 0;
  return (box > 0 && rec > 0) ? Math.ceil(rec / box) * box : rec;
}
// Effective Order Qty = explicit user edit if present, else default to Suggested Qty (G/J.4).
function _roEffectiveOrderQty(item, idx, edit) {
  if (edit && edit.orderQty != null && edit.orderQty !== '') return Number(edit.orderQty);
  return 0;
}
// First Shortage Tier = the FIRST tier whose projected balance is negative (Risk driver). null = none.
function _roFirstShortageTier(item) {
  for (var i = 0; i < 3; i++) { var s = _roTierBalance(item, i); if (s != null && s < 0) return i; }
  return null;
}
var RO_TIER_LABELS = ['T1', 'T2', 'T3'];

// Open PO statuses that still contribute to Ongoing Orders (Part 5). Excludes draft / completed /
// closure / cancelled / (fully) shipped. `confirmed` / `ready_to_ship` are legacy-open.
var RO_OPEN_PO_STATUS = { issued: 1, in_production: 1, partial_completed: 1, partial_shipped: 1, ready_to_ship: 1, confirmed: 1 };

// ---- Shared second-layer data helpers (2026-07-23 data-connection) ----
// Internal YYYY-MM key from a month descriptor {year, idx(0-based)}.
function _roYmKey(mo) { return mo.year + '-' + String(mo.idx + 1).padStart(2, '0'); }
// Parse a date string to a UTC Date (handles YYYY-MM-DD / YYYY/MM/DD and any Date-parseable string). null if invalid.
function _roParseDate(s) {
  s = String(s == null ? '' : s).trim(); if (!s) return null;
  var m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (m) return new Date(Date.UTC(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10)));
  var t = Date.parse(s); return isNaN(t) ? null : new Date(t);
}
// Resolve the full Request Order row (incl. company/series/category) for a scope triple.
function _roFindItem(sku, country, marketplace) {
  var rows = (typeof requestOrderState !== 'undefined' && requestOrderState.data) || [];
  return rows.filter(function(it) {
    return _roUpper(it.sku) === _roUpper(sku) && _roUpper(it.country || '') === _roUpper(country || '') && _roLower(it.marketplace || '') === _roLower(marketplace || '');
  })[0] || { sku: sku, country: country || '', marketplace: marketplace || '', company: '', series: '', category: '' };
}

// Special-event scope + status filter (blank status → treated as ACTIVE, since the live fc_special_events
// header may not yet carry `status` — FC_SUMMARY_SPEC §pending). Canonical: SUPPLY_PLANNING_CALCULATION_RULES.
var _RO_EVT_DEAD_SET = { inactive: 1, deleted: 1, archived: 1, cancelled: 1, void: 1 };
function _roEventScopeMatch(e, scope) {
  var skuMatch = _roUpper(e.sku) === _roUpper(scope.sku) || (e.scopeType === 'sku' && _roUpper(e.scopeId) === _roUpper(scope.sku));
  if (!skuMatch) return false;
  if (e.company && scope.company && _roUpper(e.company) !== _roUpper(scope.company)) return false;
  if (e.country && scope.country && _roUpper(e.country) !== _roUpper(scope.country)) return false;
  if (e.marketplace && scope.marketplace && _roLower(e.marketplace) !== _roLower(scope.marketplace)) return false;
  var st = _roLower(e.status);
  if (st && _RO_EVT_DEAD_SET[st]) return false;
  return true;
}
function _roScopedActiveEvents(scope) {
  var DB = (window.KM && window.KM.DB) || {};
  return ((DB.getFcSpecialEvents && DB.getFcSpecialEvents()) || []).filter(function(e) { return _roEventScopeMatch(e, scope); });
}
// R10 P1-C - THE CANONICAL EVENT DATES COME FROM THE CANONICAL OWNER. KMPD (core/supply-planning-planning-demand.js, Owner
// OD-1 = B, 2026-11-13) sets prep = start - 45 and puts an event's monthly DEMAND in its START month (D5-V3 C-2). The page
// held the older start - 30 / prep-month rule and paired it with the stored Gap. Every detail-panel use now asks KMPD; no
// KMPD on the page -> null (the event is not placed), never a locally re-invented date.
function _roEventCanonDates_(e) {
  var pd = (typeof window !== 'undefined' && window.KM && window.KM.planningDemand) || null;
  if (!pd || typeof pd.eventDates !== 'function' || !e) return null;
  var d = pd.eventDates({ event_start_date: e.eventStartDate });
  return d ? { prepDate: d.prepDate, prepYm: d.prepDate.slice(0, 7), demandYm: d.planningMonth } : null;
}
// 53_ RAW-FACT MIRROR (R11 §3.6): an event's DEMAND month = the month of its Event Start Date - the attribution the canonical
// owner KMPD.specialEventFcForMonth uses and the one 53_ fcrEventDemandMonth_ now uses. Used ONLY by the first-layer Special
// Events total (_roSpecialEventsTotal). The former start - 30 prep month is gone; KMPD's prep date (start - 45) is a separate
// fact shown in the detail panel, never an attribution month.
function _roEventDemandMonth_(e) {
  var dt = _roParseDate(e.eventStartDate);
  if (!dt) return null;
  return { year: dt.getUTCFullYear(), idx: dt.getUTCMonth() };
}
function _roEventsForPrepMonth(events, mo) { return _roEventsInMonth_(events, mo, 'prepYm'); }
// Events whose canonical DEMAND month (KMPD: event start month) is `mo` - the month the special FC is demand in.
function _roEventsForDemandMonth(events, mo) { return _roEventsInMonth_(events, mo, 'demandYm'); }
function _roEventsInMonth_(events, mo, field) {
  var list = [], want = _roYmKey(mo);
  events.forEach(function(e) {
    var cd = _roEventCanonDates_(e); if (!cd || cd[field] !== want) return;
    list.push({ name: String(e.event || e.eventName || 'Event'), qty: (parseFloat(e.fcQty) || 0), start: e.eventStartDate || '', prep: cd.prepDate, status: e.status || '', source: (e.raw && e.raw.source) || '' });
  });
  list.sort(function(a, b) { return String(a.name).localeCompare(String(b.name)); });
  return list;
}
// First-layer 3-month total = Σ FC Qty of scoped active events whose DEMAND (start) month is in the cycle's T1..T3 (R11 §3.6).
// Special events are ALWAYS 100% (never multiplied by Target%), each event counted once. Returns null when
// the SKU has no scoped events at all, 0 when it has events but none fall in the window.
function _roSpecialEventsTotal(scope) {
  var events = _roScopedActiveEvents(scope);
  if (!events.length) return null;
  var keys = {}; _roOpTierMonths_(3).forEach(function(mo) { keys[_roYmKey(mo)] = 1; });   // R11 §3.6: canonical T1..T3 (was after today)
  var total = 0;
  events.forEach(function(e) {
    var pm = _roEventDemandMonth_(e); if (!pm) return;
    if (!keys[pm.year + '-' + String(pm.idx + 1).padStart(2, '0')]) return;
    total += (parseFloat(e.fcQty) || 0);
  });
  return total;
}

// Factory Orders / In-Production from PO header ⋈ line. Bucket by LINE expected_completion_date, else
// HEADER expected_completion_date (never created_at/order_date). Exclude cancelled/closure headers.
// Returns { 'YYYY-MM': { scheduled, completed } } where scheduled = MAX(ordered_qty − completed_qty, 0)
// (production still outstanding — NOT the stored remaining_qty which is available-to-ship). Each line once.
function _roFactoryOrdersBySku(sku) {
  var DB = (window.KM && window.KM.DB) || {};
  var lines = (DB.getPurchaseOrderLines && DB.getPurchaseOrderLines()) || [];
  var pos = (DB.getPurchaseOrders && DB.getPurchaseOrders()) || [];
  var poById = {}; pos.forEach(function(p) { poById[p.purchaseOrderId] = p; });
  var byKey = {};
  lines.forEach(function(l) {
    if (_roUpper(l.sku) !== _roUpper(sku)) return;
    var po = poById[l.purchaseOrderId];
    var st = po ? _roLower(po.status) : '';
    if (st === 'cancelled' || st === 'closure' || st === 'closed') return; // not valid future supply
    var dstr = l.expectedCompletionDate || (po ? po.expectedCompletionDate : '') || '';
    var dt = _roParseDate(dstr);
    if (!dt) return; // no completion date → cannot bucket to a month
    var key = dt.getUTCFullYear() + '-' + String(dt.getUTCMonth() + 1).padStart(2, '0');
    var ordered = parseFloat(l.orderedQty) || 0, completed = parseFloat(l.completedQty) || 0;
    if (!byKey[key]) byKey[key] = { scheduled: 0, completed: 0 };
    byKey[key].scheduled += Math.max(0, ordered - completed);
    byKey[key].completed += completed;
  });
  return byKey;
}

// ORDER PLANNING ONGOING v3 (post-night 2026-10-28) - the SAME rules and the same text as 56_ aplOgSku_ (its comment is the
// reference): a formal PO's unreceived quantity, admitted line by line and split to sites by KMOOP (A1 request-source shares,
// A2 the company's FC share, floor rounding, the residual unallocated); every line not admitted is named (review / uncounted);
// drafts apart. This copy serves the kill-switch path (_buildRequestOrderRowsFromDb); the live path is the 56_ composer.
// index.html loads the canonical KMOOP module before this page; missing runtime remains an explicit review.
// R17 O5 (Owner decision 2026-12-03): the PO status set is the one 42_ recoWsFormalPoLines_ owns (RECO_WS_PO_OG_*), no longer the
// 872576f1 / 56_ display list. OPEN counts ordered - completed; cancelled header / cancelled line = excluded; draft apart; DONE
// (completed / closed / shipped / partial_shipped, and a closure without closure_reason) = 0 when nothing is left, otherwise named
// PO_STATUS_QUANTITY_CONFLICT (uncounted); an audited closure (closure_reason) writes its remainder off with a note (writtenOff).
var _roOgOPEN_ = { issued: 1, confirmed: 1, in_production: 1, ready_to_ship: 1, partial_completed: 1 };
var _roOgSHUT_ = { cancelled: 1 };
var _roOgDONE_ = { completed: 1, closed: 1, shipped: 1, partial_shipped: 1, closure: 1 };
var _roOgCOLS_ = { KM: 'km_qty', RESUS: 'resus_qty', RESTW: 'restw_qty' };
function _roOgS_(v) { return String(v == null ? '' : v).trim(); }
function _roOgU_(v) { return _roOgS_(v).toUpperCase(); }
function _roOgQ_(v) { var t = _roOgS_(v); return /^-?\d+(\.\d+)?$/.test(t) ? +t : null; }
function _roOgSite_(c, k, m) { return _roOgU_(c) + '|' + _roOgU_(k) + '|' + _roOgU_(m); }
function _roOgDead_(l) { return _roOgS_(l.line_status).toLowerCase() === 'cancelled'; }
function _roOgSku_(lines, c) {
  var o = { bySite: {}, unallocated: [], review: [], uncounted: [], writtenOff: [], draft: { qty: 0, lines: 0 }, total: 0 }, ok = [], ids = {};
  if (c.kmoop && typeof c.kmoop.splitCompanyPoLines === 'function') {
    var split = c.kmoop.splitCompanyPoLines(lines.map(function (l) { return _roOgDead_(l) || _roOgOPEN_[c.statusOf(l)] !== 1 ? Object.assign({}, l, {__companySplitNormalized:true}) : l; })); lines = split.rows;
    split.issues.forEach(function (x) { o.uncounted.push({ line: x.poLineId, reason: x.code }); });
    split.residuals.forEach(function (x) { o.unallocated.push({ line: x.poLineId, qty: x.qty, reason: x.code }); });
  }
  lines.forEach(function (l) { var id = _roOgS_(l.purchase_order_line_id); ids[id] = (ids[id] || 0) + 1; });
  lines.forEach(function (l, i) {
    var id = _roOgS_(l.purchase_order_line_id), name = id || '#' + (i + 1), st = c.statusOf(l), co = _roOgU_(l.company);
    var q = _roOgQ_(l.ordered_qty), r = _roOgQ_(l.completed_qty), u = q === null || q < 0 || r === null || r < 0 || r > q ? null : q - r;
    var day = _roOgS_(l.expected_completion_date) || c.poDay(l);
    if (_roOgDead_(l)) return;
    if (st === '#dup' || st === '#none') { o.uncounted.push({ line: name, reason: st === '#dup' ? 'DUPLICATE_PO_HEADER ' + _roOgS_(l.purchase_order_id) : 'PO_HEADER_MISSING' }); return; }
    if (st === 'draft') { if (u === null) o.uncounted.push({ line: name, reason: 'DRAFT_QTY_UNREADABLE' }); else if (u) { o.draft.qty += u; o.draft.lines++; } return; }
    if (_roOgOPEN_[st] !== 1) {
      var rest = q === null || r === null ? null : Math.max(0, q - r), why = c.closureReasonOf ? _roOgS_(c.closureReasonOf(l)) : '';
      if (_roOgSHUT_[st] === 1) return;
      if (st === 'closure' && why && rest === null) { o.uncounted.push({ line: name, reason: 'PO_CLOSURE_QTY_UNREADABLE closure' }); return; }   // unknown is never 0
      if (st === 'closure' && why) { if (rest !== 0) o.writtenOff.push({ line: name, qty: rest, reason: why }); return; }
      if (_roOgDONE_[st] === 1) { if (rest !== 0) o.uncounted.push({ line: name, reason: 'PO_STATUS_QUANTITY_CONFLICT ' + st + ' ' + (rest === null ? 'quantity unreadable' : rest) }); return; }
      o.uncounted.push({ line: name, reason: 'UNKNOWN_PO_STATUS ' + (st || '(blank)') }); return;
    }
    if (u === null) { o.uncounted.push({ line: name, reason: q === null || q < 0 ? 'ORDERED_QTY_UNREADABLE' : r === null || r < 0 ? 'COMPLETED_QTY_UNREADABLE' : 'OVER_RECEIVED ' + (r - q) }); return; }
    if (!u) return;
    o.total += u;
    function review(why) { o.review.push({ line: name, company: _roOgS_(l.company), qty: u, date: day, reason: why }); }
    if (!id || ids[id] > 1) return review(id ? 'DUPLICATE_PO_LINE_ID' : 'NO_PO_LINE_ID');
    if (!co) return review('NO_COMPANY');
    var reg = c.registered[co];
    if (reg === undefined) return review('UNKNOWN_COMPANY ' + _roOgS_(l.company));
    if (reg === '') return review('COMPANY_SPELLING_CONFLICT ' + co);
    var rol = _roOgS_(l.request_order_line_id), src = rol ? c.sourcesOf(rol) : [], sid = {}, facts = [], bad = '', pa = _roOgQ_(l.approved_qty), ref = pa === null ? q : pa;
    if (rol && c.rolUse[rol] > 1) return review('SOURCE_SHARED_BY_PO_LINES ' + rol);
    src.filter(function (s) { return !l.__companySplitNormalized || _roOgU_(s.company) === co; }).forEach(function (s) {
      var k = _roOgSite_(s.company, s.country, s.marketplace), sq = _roOgQ_(s.requested_qty), si = _roOgS_(s.request_order_line_source_id || s.line_source_id), sa = _roOgS_(s.approved_qty);
      bad = bad || (_roOgU_(s.sku) !== _roOgU_(c.sku) ? 'SOURCE_SKU_CONFLICT' : _roOgU_(s.company) !== co ? 'SOURCE_COMPANY_CONFLICT' : !c.sites[k] ? 'SOURCE_SITE_NOT_LISTED'
        : sq === null || sq < 0 ? 'SOURCE_QTY_UNREADABLE' : sa !== '' && _roOgQ_(sa) !== ref ? 'SOURCE_APPROVED_NOT_LINE_DECISION ' + sa + ' != ' + ref : si && sid[si] ? 'DUPLICATE_SOURCE_ID ' + si : '');
      sid[si] = 1;
      if (!bad) facts.push({ requestOrderLineId: rol, company: reg, country: c.sites[k].country, marketplace: c.sites[k].marketplace, siteSku: '', requestedQty: sq });
    });
    if (bad) return review(bad);
    var rq = _roOgQ_(l.requested_qty), sh = _roOgQ_(l.shipped_qty);
    ok.push({ id: id, u: u, day: day, company: reg, review: review, facts: facts, line: { purchaseOrderLineId: id, purchaseOrderId: _roOgS_(l.purchase_order_id),
      sku: c.sku, company: reg, orderedQty: q, requestedQty: rq === null ? NaN : rq, completedQty: r, shippedQty: sh === null ? (_roOgS_(l.shipped_qty) ? NaN : 0) : sh, requestOrderLineId: rol } });
  });
  if (!ok.length) return o;
  var fc = [], seen = {}, res = null, byId = {};
  ok.forEach(function (e) {
    if (seen[e.company]) return; seen[e.company] = 1;
    Object.keys(c.sites).sort().forEach(function (k) { var s = c.sites[k], w = _roOgU_(s.company) === _roOgU_(e.company) ? c.fcBasis(s) : null; if (w !== null) fc.push({ company: e.company, country: s.country, marketplace: s.marketplace, siteSku: '', siteFcBasis: w }); });
  });
  try { res = c.kmoop ? c.kmoop.projectOngoingOrderSupply({ purchaseOrderLines: ok.map(function (e) { return e.line; }), requestSourceFacts: [].concat.apply([], ok.map(function (e) { return e.facts; })), monthlySiteFcFacts: fc }) : null; } catch (err) { res = null; }
  ((res && res.lines) || []).forEach(function (pl) { byId[pl.purchaseOrderLineId] = pl; });
  ok.forEach(function (e) {
    var pl = byId[e.id], got = 0;
    if (!pl) return e.review(c.kmoop ? 'KMOOP_ERROR' : 'KMOOP_UNAVAILABLE');
    if (pl.allocationMode === 'BLOCKED') return e.review('KMOOP ' + ((pl.issues[0] || {}).code || 'BLOCKED'));
    pl.siteAllocations.forEach(function (a) { got += a.allocatedQty; });
    if (got + pl.unallocatedResidualQty !== e.u) return e.review('KMOOP_QTY_MISMATCH ' + (got + pl.unallocatedResidualQty) + ' != ' + e.u);
    pl.siteAllocations.forEach(function (a) { if (a.allocatedQty > 0) { var k = _roOgSite_(a.company, a.country, a.marketplace); (o.bySite[k] = o.bySite[k] || []).push({ line: e.id, qty: a.allocatedQty, date: e.day, basis: a.sourceReason }); } });
    if (pl.unallocatedResidualQty > 0) o.unallocated.push({ line: e.id, company: e.company, qty: pl.unallocatedResidualQty, date: e.day, reason: (pl.issues[0] || {}).code || 'ROUNDING_RESIDUAL' });
  });
  return o;
}
function _roOgRow_(sk, site) {
  var mine = sk.bySite[site] || [], t = 0; mine.forEach(function (x) { t += x.qty; });
  return { total: t > 0 ? t : null, detail: { site: mine, unallocated: sk.unallocated, review: sk.review, uncounted: sk.uncounted, writtenOff: sk.writtenOff || [], draft: sk.draft, skuTotal: sk.total } };
}

// Incoming v3 (Owner 2026-10-27): the SAME Ongoing quantity in time - never a second supply. Three parts, each split by
// expected completion into mutually exclusive buckets - OVERDUE (before this month), THIS MONTH, N+1..N+3, LATER, UNDATED (no
// strict yyyy-mm-dd: never guessed): THIS SITE = the row's own KMOOP share, so it adds up to the row's Ongoing cell exactly;
// UNALLOCATED and REVIEW = the SKU's parts that belong to no site (the same on every row of the SKU, added to no row). Drafts
// (not confirmed supply) and uncounted lines are listed apart. Reads only item.ongoingDetail - no second PO read.
function _roIncomingProjection_(item) {
  var d = (item && item.ongoingDetail) || null, now = _roMonthWindow(0, 1)[0], next = _roMonthWindow(1, 3), thisKey = _roYmKey(now), lastKey = _roYmKey(next[2]);
  function blank() { return { overdue: 0, thisMonth: 0, next: [0, 0, 0], later: 0, undated: 0, total: 0 }; }
  var out = { ready: !!d, site: blank(), unallocated: blank(), review: blank(), labels: next.map(function (mo) { return mo.label; }), thisLabel: now.label, lastLabel: next[2].label,
    draft: d ? d.draft : { qty: 0, lines: 0 }, uncounted: d ? d.uncounted.map(function (x) { return x.line + ' ' + x.reason; }) : [], notes: d ? (d.writtenOff || []).map(function (x) { return x.line + ' CLOSURE_WRITE_OFF ' + x.qty + ' (' + x.reason + ')'; }) : [], skuTotal: d ? d.skuTotal : 0 };
  if (!d) return out;
  function put(b, x) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(x.date || '')), k = m ? m[1] + '-' + m[2] : '';
    b.total += x.qty;
    if (!m) { b.undated += x.qty; if (x.date) out.notes.push(x.line + ' DATE_NOT_YYYY_MM_DD (undated)'); }
    else if (k < thisKey) b.overdue += x.qty;
    else if (k === thisKey) b.thisMonth += x.qty;
    else if (k > lastKey) b.later += x.qty;
    else next.forEach(function (mo, i) { if (_roYmKey(mo) === k) b.next[i] += x.qty; });
  }
  d.site.forEach(function (x) { put(out.site, x); });
  d.unallocated.forEach(function (x) { put(out.unallocated, x); out.notes.push(x.line + ' ' + x.company + ' unallocated ' + x.qty + ': ' + x.reason); });
  d.review.forEach(function (x) { put(out.review, x); out.notes.push(x.line + ' needs review ' + x.qty + ': ' + x.reason); });
  return out;
}
// Build Request Order rows from NORMALIZED DB data (Mapping v2). Row identity = SKU + Country +
// Marketplace (marketplace_skus). Category / Series ← sku_details. REAL source mapping for:
//   Basic(T3)      = Σ fc_regular_forecast next-3-months (by sku+country+marketplace, per year)
//   Site Stock     = latest amazon_inventory_snapshot (available + fc_transfer + fc_processing)
//   3rd Party      = Σ overseas_inventory_snapshot.available_stock (same-country non-factory WH)
//   Factory Stock  = Σ factory_stock.current_stock per SKU (across factory warehouses)
//   Ongoing Orders = THIS SITE's KMOOP share of the formal POs' unreceived quantity (Ongoing v3, _roOgSku_ above)
//   Lead Time      = supplier_price_list.lead_time_days (active row, latest effective_from)
// Risk / Remaining / Suggested Order stay placeholders (null → "--"; no formula). Missing source → null.
function _buildRequestOrderRowsFromDb() {
  if (!_roUseDb()) return [];
  var mskus = (window.KM.DB.getMarketplaceSkus() || []).filter(_roNewListingFc_);
  if (!mskus.length) return [];
  var DB = window.KM.DB;

  var details = (DB.getSkuDetails && DB.getSkuDetails()) || [];
  var detailBySku = {};
  details.forEach(function(d) { detailBySku[d.sku] = d; });

  // fc_regular_forecast indexed by sku|country|marketplace → rows (one per year).
  var fc = ((DB.getFcRegularForecast && DB.getFcRegularForecast()) || []).filter(_roNewListingFc_);
  var fcByKey = {};
  fc.forEach(function(r) {
    var k = _roUpper(r.sku) + '|' + _roUpper(r.country) + '|' + _roLower(r.marketplace);
    (fcByKey[k] = fcByKey[k] || []).push(r);
  });

  // amazon_inventory_snapshot indexed by sku (site/platform stock).
  var amz = (DB.getAmazonInventorySnapshot && DB.getAmazonInventorySnapshot()) || [];
  var amzBySku = {};
  amz.forEach(function(r) { (amzBySku[_roUpper(r.sku)] = amzBySku[_roUpper(r.sku)] || []).push(r); });

  // overseas_inventory_snapshot + warehouses (3rd Party / overseas stock).
  var overseas = (DB.getOverseasInventorySnapshot && DB.getOverseasInventorySnapshot()) || [];
  var warehouses = (DB.getWarehouses && DB.getWarehouses()) || [];
  var whById = {};
  warehouses.forEach(function(w) { if (w.warehouseId) whById[w.warehouseId] = w; });

  // Factory Stock. F1-7N-FB-4E-R4B-R1 §1 - this used to be Σ current_stock across ALL factory warehouses per
  // SKU, i.e. the COMPLETE physical pool, shown identically under every marketplace scope. It is now THIS SITE's
  // allocated share, from the canonical KMFSA projection - the same one the live server path (56_) and Site
  // Inventory read, so the three surfaces can no longer disagree. null ("--") when the module is absent: a
  // missing projection must never fall back to the whole pool.
  var factory = (DB.getFactoryStock && DB.getFactoryStock()) || [];
  var _roFactoryProjBySku = {};
  var _roFactoryCalcMonth = (function () { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2); })();
  function _roFactoryAllocFor_(sku, siteScope) {
    var K = (window.KM && window.KM.factorySiteAllocation) || null;
    if (!K) return null;
    var k = _roUpper(sku);
    if (!Object.prototype.hasOwnProperty.call(_roFactoryProjBySku, k)) {
      try {
        _roFactoryProjBySku[k] = K.project({ sku: sku, factoryRows: factory, warehouses: warehouses,
          sites: mskus, forecastRows: fc, calculationMonth: _roFactoryCalcMonth });
      } catch (e) { _roFactoryProjBySku[k] = null; }
    }
    var proj = _roFactoryProjBySku[k];
    return proj ? K.siteFactoryAvailability(proj, siteScope) : null;
  }

  // purchase_order_lines ⋈ purchase_orders (Ongoing Orders — open PO remaining qty).
  var poLines = (DB.getPurchaseOrderLines && DB.getPurchaseOrderLines()) || [];
  var pos = (DB.getPurchaseOrders && DB.getPurchaseOrders()) || [];
  var poById = {}, poN = {};
  pos.forEach(function(p) { poById[p.purchaseOrderId] = p; poN[_roOgS_(p.purchaseOrderId)] = (poN[_roOgS_(p.purchaseOrderId)] || 0) + 1; });
  var poLinesBySku = {};
  poLines.forEach(function(l) { (poLinesBySku[_roUpper(l.sku)] = poLinesBySku[_roUpper(l.sku)] || []).push(l); });

  // supplier_price_list (Lead Time).
  var spl = (DB.getSupplierPriceList && DB.getSupplierPriceList()) || [];
  var splBySku = {};
  spl.forEach(function(r) { (splBySku[_roUpper(r.sku)] = splBySku[_roUpper(r.sku)] || []).push(r); });

  var next3 = _roOpTierMonths_(3);   // R11 §3.6: canonical T1..T3, the composer's window (was N+1..N+3 after today)

  function basicT3(sku, country, marketplace) {
    var rows = fcByKey[_roUpper(sku) + '|' + _roUpper(country) + '|' + _roLower(marketplace)];
    if (!rows || !rows.length) return null;
    var total = 0, any = false;
    next3.forEach(function(mo) {
      var row = rows.filter(function(r) { return String(r.year) === String(mo.year); })[0] || rows[0];
      if (row) { total += (parseFloat(row[mo.key]) || 0); any = true; }
    });
    return any ? total : null;
  }
  function siteStock(sku, country, marketplace) {
    var rows = amzBySku[_roUpper(sku)];
    if (!rows || !rows.length) return null;
    var best = null;
    rows.forEach(function(r) {
      // Strict site scoping (E): when a country/marketplace is requested, a snapshot row must actually
      // match it. A blank snapshot country/marketplace must NOT wildcard-match — that was the mechanism
      // by which a US (or blank) snapshot bled into a CA/Amazon row. Missing → no match → "--", never a
      // wrong-site number.
      var cid = window.KM && window.KM.countryIdentity;
      if (country && !(cid && cid.countryMatches ? cid.countryMatches(r.country,country) : _roUpper(r.country || '') === _roUpper(country))) return;
      if (marketplace && _roLower(r.marketplace || '') !== _roLower(marketplace)) return;
      if (!best || String(r.snapshotDate) > String(best.snapshotDate)) best = r;
    });
    if (!best) return null;
    return (best.availableQty || 0) + (best.fcTransferQty || 0) + (best.fcProcessingQty || 0);
  }
  function thirdParty(sku, country) {
    if (!overseas.length) return null;
    var total = 0, matched = false;
    overseas.forEach(function(r) {
      if (_roUpper(r.sku) !== _roUpper(sku)) return;
      var wh = whById[r.warehouseId];
      if (wh) {
        // Strict country scoping (E): a requested country requires a real warehouse-country match; a
        // blank warehouse country must not wildcard into another site.
        if (country && _roUpper(wh.country || '') !== _roUpper(country)) return;
        var isFactory = _roLower((wh.raw && wh.raw.is_factory_warehouse) || '');
        if (isFactory === 'true' || isFactory === '1' || isFactory === 'yes') return;
      } else if (country) {
        return; // no warehouse record → cannot confirm the country → do not leak into this site
      }
      total += (r.availableStock || 0); matched = true;
    });
    return matched ? total : null;
  }
  // Ongoing v3 (_roOgSku_): the inputs 56_ reads - raw PO lines and request_order_line_sources, the registered companies and
  // listed sites, the A2 weight from a KMFSA projection at the PLANNING-CYCLE month (as 56_; not the clock month above).
  var ogSrc = {}, ogUse = {}, ogReg = {}, ogSites = {}, ogBySku = {}, ogProj = {}, ogK = (window.KM && window.KM.factorySiteAllocation) || null;
  var ogKm = window.KMOOP || (window.KM && window.KM.core && window.KM.core.supplyPlanningOngoingOrderProjection) || null;
  var ogMonth = _roOpCycle_().cycle;   // R11 §3.6: the planning-cycle month the composer is given (_opFirstLayerCycle), not today's
  // two headers with one id: no status is read, whatever their order or values ('#dup'); no header at all: '#none' (F2)
  function ogStatus(x) { var id = _roOgS_(x.purchase_order_id), po = poById[id]; return poN[id] > 1 ? '#dup' : !po ? '#none' : _roLower(po.status); }
  ((DB.getRequestOrderLineSources && DB.getRequestOrderLineSources()) || []).forEach(function(s) { var x = s.raw || s, k = _roOgS_(x.request_order_line_id); if (k) (ogSrc[k] = ogSrc[k] || []).push(x); });
  poLines.forEach(function(l) { var x = l.raw || {}, k = _roOgS_(x.request_order_line_id); if (k && !_roOgDead_(x) && _roOgOPEN_[ogStatus(x)] === 1) ogUse[k] = (ogUse[k] || 0) + 1; });
  mskus.forEach(function(m) {
    var c = _roOgU_(m.company), k = _roUpper(m.sku);
    if (c) ogReg[c] = ogReg[c] === undefined || ogReg[c] === m.company ? m.company : '';
    (ogSites[k] = ogSites[k] || {})[_roOgSite_(m.company, m.country, m.marketplace)] = { marketplaceId: m.marketplaceId, company: m.company, country: m.country, marketplace: m.marketplace };
  });
  function ongoingFor(m) {
    var k = _roUpper(m.sku);
    if (!ogBySku[k]) ogBySku[k] = _roOgSku_((poLinesBySku[k] || []).map(function(l) { return l.raw || {}; }), { sku: m.sku, kmoop: ogKm, statusOf: ogStatus, rolUse: ogUse, registered: ogReg, sites: ogSites[k] || {},
      sourcesOf: function(rol) { return ogSrc[rol] || []; },
      poDay: function(x) { var po = poById[_roOgS_(x.purchase_order_id)]; return po ? _roOgS_((po.raw || {}).expected_completion_date) : ''; },
      closureReasonOf: function(x) { var po = poById[_roOgS_(x.purchase_order_id)]; return po ? _roOgS_((po.raw || {}).closure_reason) : ''; },
      fcBasis: function(s) {
        if (!ogK) return null;
        if (!Object.prototype.hasOwnProperty.call(ogProj, k)) { try { ogProj[k] = ogK.project({ sku: m.sku, factoryRows: factory, warehouses: warehouses, sites: mskus, forecastRows: fc, calculationMonth: ogMonth }); } catch (e) { ogProj[k] = null; } }
        var e = ogProj[k] && ogProj[k].bySite[ogK.siteKey(s)]; return e ? e.forecastWeight : null;
      } });
    return _roOgRow_(ogBySku[k], _roOgSite_(m.company, m.country, m.marketplace));
  }
  function leadTime(sku) {
    var rows = splBySku[_roUpper(sku)];
    if (!rows || !rows.length) return null;
    var active = rows.filter(function(r) { return _roIsActiveFlag(r.isActive); });
    if (!active.length) return null;
    active.sort(function(a, b) { return String(b.effectiveFrom).localeCompare(String(a.effectiveFrom)); });
    var lt = active[0].leadTimeDays;
    return (lt === '' || lt == null) ? null : lt;
  }

  return mskus.map(function(m) {
    var d = detailBySku[m.sku] || {}, og = ongoingFor(m);
    return {
      // --- Identity + master (REAL) ---
      sku: m.sku,
      country: m.country || '',
      marketplace: m.marketplace || '',
      // Canonical site identity — marketplace_id (C). Filtering/scoping keys on this, never the display
      // string "Amazon" (which collides across US/CA). Falls back to '' only for demo rows (no master).
      marketplaceId: m.marketplaceId || '',
      category: d.category || '',
      series: d.series || '',
      company: m.company || '',
      // --- Mapped from real DB sources (null → "--" when the source is missing) ---
      basicFcT3: basicT3(m.sku, m.country, m.marketplace),          // fc_regular_forecast next 3 months
      specialEventsFc: _roSpecialEventsTotal({ sku: m.sku, company: m.company || '', country: m.country || '', marketplace: m.marketplace || '' }), // fc_special_events prep-month Σ (N+1..N+3)
      siteStock: siteStock(m.sku, m.country, m.marketplace),        // amazon_inventory_snapshot
      thirdPartyStock: thirdParty(m.sku, m.country),                // overseas_inventory_snapshot
      // FULL-DISPLAY-CACHE-1: Snapshot mode reads the published per-site factory share instead (_roFactoryStockText_).
      factoryStock: _roSnapOn_() ? null : (function () { var a = _roFactoryAllocFor_(m.sku, { marketplaceId: m.marketplaceId, company: m.company, country: m.country, marketplace: m.marketplace, sku: m.sku }); return a ? a.total : null; })(),   // KMFSA site allocation
      factorySource: _roSnapOn_() ? 'SNAPSHOT' : 'LIVE_KMFSA',
      totalOngoingOrders: og.total, ongoingDetail: og.detail,       // Ongoing v3: this site's KMOOP share; the SKU's other parts
      leadTime: leadTime(m.sku),                                    // supplier_price_list.lead_time_days
      // --- Placeholders (no formula — guardrail) ---
      risk: null,
      remaining: null,
      suggestedOrder: null,
      boxSize: parseFloat(d.unitsPerCarton) || 0,
      _dbPlaceholder: true
    };
  });
}

// ===== F1-7E-PREREQ-5 · AI-Plan first-layer scoped COMPOSER cutover =====
// The canonical primary read for the first-layer table is the scoped 56_ composer (KM.DB.getAiPlanFirstLayer), which
// REUSES the 52_/53_/54_/55_ Layer-1 owners + identity to return rows byte-identical to _buildRequestOrderRowsFromDb.
// NO broad Operation DB is used for first-layer factual assembly. Layer-2 Gap/Recommendation stay on their existing
// scoped paths; Layer-3 human decision stays on the draft flow. Kill switch (mirrors USE_MATERIALIZED_GAP_READ):
// window.KM_FLAGS.USE_AI_PLAN_FIRST_LAYER_COMPOSER = false → legacy broad-cache path. Canonical default ON.
function _opUseFirstLayerComposer() {
  if (typeof window !== 'undefined' && window.KM_FLAGS && typeof window.KM_FLAGS.USE_AI_PLAN_FIRST_LAYER_COMPOSER === 'boolean') return window.KM_FLAGS.USE_AI_PLAN_FIRST_LAYER_COMPOSER;
  return true;
}
function _opFirstLayerReady() { return !!(window.KM && window.KM.DB && typeof window.KM.DB.getAiPlanFirstLayer === 'function'); }
// planning_cycle authority (PDR-2): resolve the current Asia/Taipei cycle from the SAME _roTpeNow() the browser window
// uses (deterministic per request; the server NEVER uses its clock; matches the legacy current-month window → BEFORE==AFTER).
// R11 §3.6: the cycle is the CANONICAL Order Planning cycle (_roOpCycle_: D-1 Asia/Taipei), not today's month - on the 1st of a
// month today's month named the NEXT cycle and the composer windowed Basic/Special FC one month ahead of T1..T3. 56_ reads no clock.
function _opFirstLayerCycle() { return 'RECO-' + _roOpCycle_().cycle; }

var _opFirstLayerSeq = 0;
var _opFirstLayerRegion = null;
function _opFirstLayerRegion_() {
  if (_opFirstLayerRegion) return _opFirstLayerRegion;
  if (typeof document === 'undefined' || !(window.KM && window.KM.loadState)) return null;
  var el = document.getElementById('ro-scroll-body'); if (!el) return null;
  _opFirstLayerRegion = window.KM.loadState.bindElement(el, 'Loading AI Plan…');
  return _opFirstLayerRegion;
}
// Scoped first-layer read (canonical) + scoped refresh entry. Fail-closed: bounded region ERROR — NO silent legacy
// broad fallback. The broad-DB load lives ONLY in the Legacy branch of initRequestOrderSection.
// F1-7M-A1 · optional refGate: a Promise for a scoped read (the marketplace reference) fired in the SAME wave as the
// composer read at first-open. When supplied, the SUCCESS render is deferred until BOTH resolve, so the marketplace
// dropdown is populated on the first _roRenderAll — identical render ordering to the prior serial chain, but the two
// independent reads are now in flight together instead of one-after-the-other. refGate ALWAYS resolves (its loader
// swallows failure → []), so it never blocks the render indefinitely. Reload/refresh callers pass no gate → the render
// stays synchronous inside this .then (byte-identical to the prior behavior; the ref is already loaded at mount).
function _opLoadFirstLayerComposer_(refGate) {
  var my = ++_opFirstLayerSeq;
  var rg = _opFirstLayerRegion_();
  var el = (typeof document !== 'undefined') ? document.getElementById('ro-scroll-body') : null;
  var hasContent = !!(el && el.querySelector && el.querySelector('.ro-row-wrapper'));
  if (rg) rg.beginLoad(hasContent);
  var cycle = _opFirstLayerCycle();
  _roReadRetryOnce5_(function () { return window.KM.DB.getAiPlanFirstLayer({ planning_cycle: cycle }); }, function () { return my === _opFirstLayerSeq; }).then(function (res) {
    if (my !== _opFirstLayerSeq) return;
    if (res && res.success) {
      requestOrderState.data = (res.data && res.data.rows) || [];
      var _render = function () {
        if (my !== _opFirstLayerSeq) return;   // a newer composer load superseded this one → drop the stale render
        _roBaseDataStatus = requestOrderState.data.length ? 'LOADED' : 'EMPTY';   // R6B1 — real state (not a disconnect)
        if (rg) rg.set(requestOrderState.data.length ? window.KM.loadState.STATES.READY : window.KM.loadState.STATES.EMPTY);
        _roRenderAll();
        // R6B1 — base rows are in; hydrate the persisted Draft(s) for the loaded scope(s) in the shortest safe order.
        if (typeof _roHydratePersistedDraftsForLoadedScopes_ === 'function') { try { _roHydratePersistedDraftsForLoadedScopes_(); } catch (e) {} }
      };
      if (refGate) { Promise.resolve(refGate).then(_render); } else { _render(); }
    } else {
      _opFirstLayerError_((res && res.errors && res.errors[0]) || (res && res.error) || { code: 'READ_FAILED', message: 'AI Plan first-layer read failed' });
    }
  }).catch(function (e) { if (my !== _opFirstLayerSeq) return; _opFirstLayerError_({ code: 'AI_PLAN_READ_FAILED', message: String(e && e.message || e) }); });
}
function _roReadRetryOnce5_(read, current) {
  var retried = false;
  function transient(error) {
    var code = String(error && (error.apiCode || error.code) || '');
    return /^(REQUEST_TIMEOUT|READ_TIMEOUT|TIMEOUT|HTTP_502|HTTP_503|HTTP_504|HTTP_TRANSPORT_ERROR|REQUEST_TIMEOUT_READ)$/.test(code);
  }
  function retry(value, rejected) {
    var error = rejected ? value : value && (value.error || value.errors && value.errors[0]);
    if (!retried && current() && transient(error)) {
      retried = true;
      return new Promise(function (resolve) { setTimeout(resolve, 1200); }).then(function () {
        if (!current()) return value;
        return run();
      });
    }
    if (rejected) throw value;
    return value;
  }
  function run() { return Promise.resolve().then(read).then(function (r) { return retry(r, false); }, function (e) { return retry(e, true); }); }
  return run();
}
// F1-7N-FB-4E §F — the safe error field set, from the ONE shared formatter (KM.transport.errorLine). The
// banner previously showed "<message> [<code>]", which named neither the action, nor the request id, nor
// whether retrying could possibly help. It degrades to the old two-field form if the transport module is
// absent, so a load failure costs detail rather than the banner itself.
function _roErrDetail_(err) {
    try {
        if (window.KM && window.KM.transport && typeof window.KM.transport.errorLine === 'function') {
            return window.KM.transport.errorLine(err);
        }
    } catch (e) {}
    return String((err && err.message) || 'failed') + ' [' + String((err && err.code) || 'READ_FAILED') + ']';
}
function _opFirstLayerError_(err) {
  requestOrderState.data = [];
  _roBaseDataStatus = 'ERROR';   // R6B1 — a real API/read error (distinct from a legitimate empty result)
  var rg = _opFirstLayerRegion_(); if (rg) rg.set(window.KM.loadState.STATES.ERROR);
  var fixedBody = (typeof document !== 'undefined') ? document.getElementById('ro-fixed-body') : null;
  var scrollBody = (typeof document !== 'undefined') ? document.getElementById('ro-scroll-body') : null;
  // S4-R7 §8 — the message said "Press Retry" and there was nothing to press. The legacy empty-state
  // branch of renderRequestOrderTable has had a Retry since R6B1; the COMPOSER error path never got
  // one, so the canonical read had no operator recovery at all.
  // R15 §2: this late (async) clear of the same table is held too - a focused Order Qty is never committed / saved by it.
  _roClearTableBodies_(fixedBody, scrollBody, '<div class="ro-empty-state" role="alert" style="color:#B91C1C;text-align:left;overflow-wrap:break-word;word-break:break-word;">AI Plan read error: ' + _roEsc(_roErrDetail_(err)) +
    ' <button type="button" class="btn btn-secondary ro-alloc-retry" onclick="roRetryFirstLayer()" style="margin-left:8px;padding:2px 10px;font-size:12px;cursor:pointer;">Retry</button></div>');
}

// ONE new composer read per press, through the SAME owner the mount uses. The refusal is replaced
// before dispatch, so the button cannot be pressed twice and the operator sees that it took.
function roRetryFirstLayer() {
  var scrollBody = (typeof document !== 'undefined') ? document.getElementById('ro-scroll-body') : null;
  if (scrollBody) scrollBody.innerHTML = '<div class="ro-empty-state ro-loading-state">Retrying\u2026</div>';
  _roBaseDataStatus = 'LOADING';
  _opLoadFirstLayerComposer_();
}
if (typeof window !== 'undefined') { window.roRetryFirstLayer = roRetryFirstLayer; }

// F1-7N-FA-3C-R6B1 — SPA remount lifecycle. Each mount bumps _roMountEpoch and REBINDS the composer region to the
// CURRENT DOM (the cached _opFirstLayerRegion pointed at the prior mount's detached node → remount showed zero rows +
// a false "Connect the Operation DB"). _roBaseDataStatus distinguishes LOADING / LOADED / EMPTY / ERROR so the empty
// message never claims a disconnect during a transient remount race.
var _roMountEpoch = 0;
var _roBaseDataStatus = 'IDLE';   // IDLE | LOADING | LOADED | EMPTY | ERROR
function initRequestOrderSection() {
  _roMountEpoch++;
  _opFirstLayerRegion = null;   // rebind the loadState region to the CURRENT (remounted) DOM element
  // F1-7N-FB-3 §D — bind the Send guard to the EXISTING mount-epoch authority (no parallel counter), and clear
  // any stale Send status from a previous mount. A Send that resolves after a remount is discarded, not painted.
  // Placed AFTER the region rebind so the epoch-bump/rebind pair stays adjacent (the frozen mount contract).
  try { _roSendState.mountSeq = _roMountEpoch; if (!_roSendState.busy) _roSetSendState_('IDLE', ''); } catch (e) {}
  // Data source priority: live DB (google-sheet) → Demo Data → empty. NEVER the Inventory DOM.
  if (_roUseDb()) {
    _roBaseDataStatus = 'LOADING';
    // F1-7E-PREREQ-5: canonical first-layer = scoped composer (no broad Operation DB for first-layer assembly).
    // F1-7J-A2 + F1-7M-A1: the bounded marketplace reference and the first-layer composer are INDEPENDENT scoped reads.
    // Fire BOTH in the SAME synchronous wave (both HTTP requests in flight together, no longer marketplace-then-composer
    // serial) and hand the ref promise to the composer as its render gate, so the composer still waits for the ref before
    // the first _roRenderAll (marketplace dropdown populated) — identical render ordering, one fewer serial hop. NO broad
    // Operation DB in the canonical path.
    if (_opUseFirstLayerComposer() && _opFirstLayerReady()) { var _mktRefPromise = _roLoadMarketplaceRef_(); _opLoadFirstLayerComposer_(_mktRefPromise); return; }
    // Legacy broad-cache path (kill-switch only) — the ONLY place a broad Operation DB load happens.
    if (!window._opDbCache && window.KM.DB.loadOperationDb) {
      window.KM.DB.loadOperationDb({ force: true }).then(_roInitWithData).catch(_roInitWithData);
      return;
    }
    requestOrderState.data = _buildRequestOrderRowsFromDb();
  } else if (window.KM && window.KM.DemoData && window.KM.DemoData.isEnabled && window.KM.DemoData.isEnabled()) {
    requestOrderState.data = _getDemoRequestOrderData();
  } else {
    requestOrderState.data = [];
  }
  _roBaseDataStatus = (requestOrderState.data && requestOrderState.data.length) ? 'LOADED' : 'EMPTY';
  _roRenderAll();
  if (typeof _roHydratePersistedDraftsForLoadedScopes_ === 'function') { try { _roHydratePersistedDraftsForLoadedScopes_(); } catch (e) {} }
}

function _roInitWithData() {
  requestOrderState.data = _buildRequestOrderRowsFromDb();
  _roBaseDataStatus = (requestOrderState.data && requestOrderState.data.length) ? 'LOADED' : 'EMPTY';
  _roRenderAll();
  if (typeof _roHydratePersistedDraftsForLoadedScopes_ === 'function') { try { _roHydratePersistedDraftsForLoadedScopes_(); } catch (e) {} }
}

function _roRenderAll() {
  if (_roUseDb()) _roLoadConfirmationsFromDb();   // rehydrate confirmed state from DB so it persists across reloads
  _populateRequestOrderFilterOptions();
  _populateRequestOrderCategoryTabs();
  renderRequestOrderTable();
  _roBindRowExpandDelegation();   // whole-row expand — bound once per body container (survives re-render)
  syncRequestOrderScroll();
  initRequestOrderDropdowns();
  _roUpdateConfirmStatus();
  if (typeof _roRenderAiPlanResult_ === 'function') _roRenderAiPlanResult_();   // F1-7N-FA-3C-PRE3-R2 — keep the AI Plan result visible across re-renders + hide it on a scope change
  // S4-R7 §3/§4 — prepare the second level for the sites now on screen. Fired AFTER the first layer
  // has rendered and never awaited, so the rows are usable while it runs; idempotent, so the filter
  // and tab re-renders that also land here cannot start a second wave.
  if (typeof _opPrefetchL2ForCurrentScopes_ === 'function') { try { _opPrefetchL2ForCurrentScopes_(); } catch (e) {} }
}

// Canonical marketplace key for a row: marketplace_id when present (live), else the display string (demo).
function _roMarketplaceKey(item) {
  return (item && item.marketplaceId != null && item.marketplaceId !== '') ? String(item.marketplaceId) : String(item.marketplace || '');
}
// F1-7J-A2 · bounded marketplace REFERENCE for scope resolution. Canonical (composer) mode sources the FULL active
// marketplace master from KM.DB.getMarketplaceReference() (reuses the existing getTable('marketplaces') bounded read —
// no new API) cached in _roMarketplaceRef; Legacy (kill-switch) mode reads the broad getMarketplaces() unchanged. The
// universe is identical either way (same normalizer + filter). Fail-closed: canonical mode NEVER falls back to the broad
// cache (empty universe on ref failure — a bounded degradation, never a silent broad read).
var _roMarketplaceRef = null;   // canonical scoped marketplace master (loaded at mount), or null before load
function _roCanonicalMarketplaceRef_() {
  return _roUseDb() && typeof _opUseFirstLayerComposer === 'function' && _opUseFirstLayerComposer();
}
function _roMarketplaceUniverse() {
  if (_roCanonicalMarketplaceRef_()) return _roMarketplaceRef || [];   // scoped ref only — no broad fallback
  return (window.KM && window.KM.DB && window.KM.DB.getMarketplaces) ? (window.KM.DB.getMarketplaces() || []) : [];
}
// Load the scoped marketplace reference once per mount (always resolves — a failure yields [] so the caller proceeds
// fail-closed without a broad read). Returns a Promise.
function _roLoadMarketplaceRef_() {
  if (!(window.KM && window.KM.DB && typeof window.KM.DB.getMarketplaceReference === 'function')) { _roMarketplaceRef = []; return Promise.resolve([]); }
  return Promise.resolve(window.KM.DB.getMarketplaceReference())
    .then(function (list) { _roMarketplaceRef = list || []; return _roMarketplaceRef; })
    .catch(function () { _roMarketplaceRef = []; return _roMarketplaceRef; });
}

// Active marketplaces from the master (`marketplaces`). Blank/active/enabled statuses count as active.
function _roActiveMarketplaces() {
  return _roMarketplaceUniverse().filter(function(m) {
    if (!m.marketplaceId) return false;
    var st = _roLower(m.status);
    return st === '' || st === 'active' || st === 'true' || st === 'enabled' || st === '1' || st === 'yes';
  });
}

// Rebuild Country / Marketplace dropdown options from the live data. When there is no data the existing
// (demo) options are left untouched. Risk options stay static (placeholder).
function _populateRequestOrderFilterOptions() {
  if (!(requestOrderState.data && requestOrderState.data.length)) return;
  _roRebuildDropdown('country', _roDistinct(requestOrderState.data.map(function(i) { return i.country; })));
  _roRebuildMarketplaceDropdown();
}

// Marketplace dropdown (B3 / Canonical Decision 2): the visible option is the CHANNEL display name only
// (`marketplace_display_name`, e.g. "Amazon" / "KM Walmart") — NO country suffix. Country already scopes
// geography, so one visible "Amazon" option may stand for ONE OR MORE `marketplace_id`s in the active
// Country scope (e.g. US Amazon under KM and ResUS). The option VALUE is the display-group key; selection
// resolves back to the underlying marketplace_id SET (`requestOrderState.marketplaceGroups`). Identity /
// filter / payload always use marketplace_id — the display string is never a relational key. Falls back
// to the legacy distinct-string dropdown for demo rows that carry no marketplace_id / no master.
function _roRebuildMarketplaceDropdown() {
  var root = document.querySelector('.page-request-order');
  if (!root) return;
  var panel = root.querySelector('.ro-dropdown-panel[data-filter="marketplace"]');
  if (!panel) return;

  var idsInData = {};
  (requestOrderState.data || []).forEach(function(i) { if (i.marketplaceId) idsInData[String(i.marketplaceId)] = 1; });
  var masters = _roActiveMarketplaces().filter(function(m) { return idsInData[String(m.marketplaceId)]; });

  // Demo / no-master fallback → legacy distinct display-string dropdown (still filters by string key).
  if (!masters.length) {
    requestOrderState.marketplaceGroups = {};
    _roRebuildDropdown('marketplace', _roDistinct(requestOrderState.data.map(function(i) { return i.marketplace; })));
    return;
  }

  var cf = requestOrderState.filters.country || [];
  var scoped = masters.filter(function(m) { return !cf.length || cf.indexOf(m.country) !== -1; });

  // Group the scoped marketplaces by display name → the set of underlying marketplace_ids (across
  // country/company). Company stays derivable from each master record; we keep ALL ids per group (never
  // collapse to the first match, never drop a same-named site under a different Company).
  var groups = {};   // displayName → [marketplace_id, ...]
  scoped.forEach(function(m) {
    var name = String(m.marketplaceDisplayName || m.marketplace || '').trim();
    if (!name) return;
    (groups[name] = groups[name] || []).push(String(m.marketplaceId));
  });
  requestOrderState.marketplaceGroups = groups;

  var names = Object.keys(groups).sort(function(a, b) { return a.localeCompare(b); });
  panel.innerHTML = '<label class="ro-checkbox-item"><input type="checkbox" value="" checked onchange="toggleRequestOrderAll(this, \'marketplace\')"> <strong>All</strong></label>' +
    names.map(function(name) {
      return '<label class="ro-checkbox-item"><input type="checkbox" value="' + _roEsc(name) + '" checked onchange="updateRequestOrderFilter(\'marketplace\')"> ' + _roEsc(name) + '</label>';
    }).join('');

  // Prune any previously-selected display group that no longer exists under the current Country scope.
  requestOrderState.filters.marketplace = (requestOrderState.filters.marketplace || []).filter(function(name) { return groups[name]; });
  var text = root.querySelector('.ro-dropdown-trigger[data-filter="marketplace"] .ro-dropdown-text');
  if (text) text.textContent = requestOrderState.filters.marketplace.length ? (requestOrderState.filters.marketplace.length + ' selected') : 'All';
}

// Resolve the selected marketplace display groups → a Set of underlying marketplace_ids (live path).
// Returns null when there are no groups (demo path — caller falls back to display-string matching).
function _roSelectedMarketplaceIdSet() {
  var groups = requestOrderState.marketplaceGroups;
  if (!groups || !Object.keys(groups).length) return null;
  var sel = requestOrderState.filters.marketplace || [];
  var set = {};
  sel.forEach(function(name) { (groups[name] || []).forEach(function(id) { set[String(id)] = 1; }); });
  return set;
}
function _roRebuildDropdown(filterType, vals) {
  var root = document.querySelector('.page-request-order');
  if (!root || !vals.length) return;
  var panel = root.querySelector('.ro-dropdown-panel[data-filter="' + filterType + '"]');
  if (!panel) return;
  panel.innerHTML = '<label class="ro-checkbox-item"><input type="checkbox" value="" checked onchange="toggleRequestOrderAll(this, \'' + filterType + '\')"> <strong>All</strong></label>' +
    vals.map(function(v) {
      return '<label class="ro-checkbox-item"><input type="checkbox" value="' + _roEsc(v) + '" checked onchange="updateRequestOrderFilter(\'' + filterType + '\')"> ' + _roEsc(v) + '</label>';
    }).join('');
  requestOrderState.filters[filterType] = [];
  var text = root.querySelector('.ro-dropdown-trigger[data-filter="' + filterType + '"] .ro-dropdown-text');
  if (text) text.textContent = 'All';
}

// F1-7M-B2-HOTFIX: rows scoped to the CURRENT Country + Marketplace selection ONLY (never Category / SKU / showMode).
// This is the source for the Category chip universe + counts, so the counts represent the records applicable to the
// selected scope and recompute when Country/Marketplace changes. Mirrors the country + marketplace clauses of
// _applyRequestOrderFilters EXACTLY (no new authority; marketplace identity via the marketplace_id set, never the
// display string). No formula/authority change — a pure view-scoping of the existing rows.
function _roCountryMarketplaceScopedRows() {
  var out = requestOrderState.data || [];
  var f = requestOrderState.filters || {};
  var cf = f.country || [];
  if (cf.length) out = out.filter(function (item) { return cf.indexOf(item.country) !== -1; });
  var mf = f.marketplace || [];
  if (mf.length) {
    var idset = (typeof _roSelectedMarketplaceIdSet === 'function') ? _roSelectedMarketplaceIdSet() : null;
    if (idset) out = out.filter(function (item) { return idset[_roMarketplaceKey(item)]; });
    else out = out.filter(function (item) { return mf.indexOf(item.marketplace) !== -1; });
  }
  return out;
}
// Category tabs (Part 2) — built from distinct sku_details.category present in the CURRENT Country+Marketplace scope.
// "All" first. Uses the SHARED Category Tab Rail (.km-tab-rail / .km-tab-rail__tab + count badge) so the Order System
// matches Inventory Replenishment / Promotion Risk. Each tab shows Name + Count; counts reflect the current
// Country+Marketplace-scoped set — selecting a Category never zeroes the other Category counts (they are computed from
// the scoped rows, NOT the post-category-filtered rows). F1-7M-B2-HOTFIX: the scope source is
// _roCountryMarketplaceScopedRows() (was the unscoped requestOrderState.data), so Country/Marketplace changes recompute
// the universe + counts. Single-row horizontal scroll + active-into-view are handled by KM.ui.tabRail.
function _populateRequestOrderCategoryTabs() {
  var container = document.getElementById('ro-category-tabs');
  if (!container) return;
  var data = _roCountryMarketplaceScopedRows();
  var cats = _roDistinct(data.map(function(i) { return i.category; }));
  var active = requestOrderState.categoryTab || 'All';
  if (active !== 'All' && cats.indexOf(active) === -1) { active = 'All'; requestOrderState.categoryTab = 'All'; }
  function countFor(c) { return c === 'All' ? data.length : data.filter(function(i){ return i.category === c; }).length; }
  var tabs = ['All'].concat(cats);
  container.innerHTML = tabs.map(function(c) {
    var cls = 'km-tab-rail__tab' + (c === active ? ' is-active' : '');
    return '<button type="button" class="' + cls + '" data-category="' + _roEsc(c) + '" onclick="setRequestOrderCategory(this.getAttribute(\'data-category\'), this)">' +
      '<span class="km-tab-rail__label">' + _roEsc(c) + '</span>' +
      '<span class="km-tab-rail__count">' + countFor(c) + '</span></button>';
  }).join('');
  if (window.KM && window.KM.ui && window.KM.ui.tabRail) {
    window.KM.ui.tabRail.enhance(container);
    window.KM.ui.tabRail.scrollActiveIntoView(container);
  }
}

function initRequestOrderDropdowns() {
  const root = document.querySelector('.page-request-order');
  if (!root) return;
  
  // Remove existing listeners to prevent duplicates
  const existingTriggers = root.querySelectorAll('.ro-dropdown-trigger');
  existingTriggers.forEach(trigger => {
    const clone = trigger.cloneNode(true);
    trigger.parentNode.replaceChild(clone, trigger);
  });
  
  const triggers = root.querySelectorAll('.ro-dropdown-trigger');
  
  triggers.forEach(trigger => {
    trigger.addEventListener('click', function(e) {
      e.preventDefault();
      e.stopPropagation();
      const filterType = this.getAttribute('data-filter');
      const panel = root.querySelector(`.ro-dropdown-panel[data-filter="${filterType}"]`);
      
      root.querySelectorAll('.ro-dropdown-panel').forEach(p => {
        if (p !== panel) p.classList.remove('is-open');
      });
      
      if (panel) {
        panel.classList.toggle('is-open');
      }
    });
  });
  
  // Prevent panel from closing when clicking inside.
  //
  // S4-R6 §7 - BOUND ONCE PER PANEL. The triggers above are cloned-and-replaced, which drops their
  // old listeners with the old nodes; the PANELS are not, so every call to this function added one
  // more click handler to each of the three surviving panel elements. `_roRenderAll` calls it on
  // every mount AND on every filter change, so the count grew with use rather than with navigation:
  // measured at +3 live listeners per re-entry against a page that should add none.
  //
  // The flag lives on the element, so it is dropped with the element if the markup is ever replaced
  // - the same idiom `_roBindRowExpandDelegation` already uses for the two body containers.
  root.querySelectorAll('.ro-dropdown-panel').forEach(panel => {
    if (panel._roPanelClickBound) return;
    panel._roPanelClickBound = true;
    panel.addEventListener('click', (e) => {
      e.stopPropagation();
    });
  });
  
  // Close dropdowns when clicking outside
  const handleOutsideClick = (e) => {
    const isInsideRoot = root.contains(e.target);
    if (!isInsideRoot) return;
    
    const isClickOnTrigger = e.target.closest('.ro-dropdown-trigger');
    const isClickInPanel = e.target.closest('.ro-dropdown-panel');
    
    if (!isClickOnTrigger && !isClickInPanel) {
      root.querySelectorAll('.ro-dropdown-panel').forEach(p => {
        p.classList.remove('is-open');
      });
    }
  };
  
  // Store handler reference for cleanup
  if (root._requestOrderDropdownHandler) {
    document.removeEventListener('click', root._requestOrderDropdownHandler, true);
  }
  root._requestOrderDropdownHandler = handleOutsideClick;
  document.addEventListener('click', handleOutsideClick, true);
  
  const roDateTrigger = document.getElementById('roDateTrigger');
  if (roDateTrigger) {
    // Remove existing listener
    const clone = roDateTrigger.cloneNode(true);
    roDateTrigger.parentNode.replaceChild(clone, roDateTrigger);
    
    // Add new listener
    document.getElementById('roDateTrigger').addEventListener('click', function() {
      openRequestOrderDateModal();
    });
  }
}

function openRequestOrderDateModal() {
  const modal = document.createElement('div');
  modal.className = 'ro-date-modal';
  modal.innerHTML = `
    <div class="ro-date-modal-content">
      <h3>Select Date Range</h3>
      <div class="ro-date-presets">
        <button onclick="selectRequestOrderPreset('last-month')">Last Month</button>
        <button onclick="selectRequestOrderPreset('last-2-months')">Last 2 Months</button>
        <button onclick="selectRequestOrderPreset('last-3-months')">Last 3 Months</button>
        <button onclick="selectRequestOrderPreset('last-year')">Last Year</button>
      </div>
      <div class="ro-date-custom">
        <div class="ro-date-field">
          <label>Start Month</label>
          <input type="month" id="ro-start-month">
        </div>
        <div class="ro-date-field">
          <label>End Month</label>
          <input type="month" id="ro-end-month">
        </div>
      </div>
      <div class="ro-date-actions">
        <button onclick="closeRequestOrderDateModal()">Cancel</button>
        <button onclick="applyRequestOrderDate()">Apply</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  
  const overlay = document.createElement('div');
  overlay.className = 'ro-date-overlay';
  overlay.onclick = closeRequestOrderDateModal;
  document.body.appendChild(overlay);
}

function closeRequestOrderDateModal() {
  document.querySelector('.ro-date-modal')?.remove();
  document.querySelector('.ro-date-overlay')?.remove();
}

function selectRequestOrderPreset(preset) {
  const today = new Date();
  const currentYear = today.getFullYear();
  const currentMonth = today.getMonth(); // 0-11
  
  let startYear, startMonth, endYear, endMonth;
  
  switch(preset) {
    case 'last-month':
      // 上個月
      if (currentMonth === 0) {
        // 如果當前是1月，上個月是去年12月
        startYear = endYear = currentYear - 1;
        startMonth = endMonth = 11;
      } else {
        startYear = endYear = currentYear;
        startMonth = endMonth = currentMonth - 1;
      }
      break;
    case 'last-2-months':
      // 最近兩個月
      if (currentMonth === 0) {
        startYear = currentYear - 1;
        startMonth = 10; // 去年11月
        endYear = currentYear - 1;
        endMonth = 11; // 去年12月
      } else if (currentMonth === 1) {
        startYear = currentYear - 1;
        startMonth = 11; // 去年12月
        endYear = currentYear;
        endMonth = 0; // 今年1月
      } else {
        startYear = endYear = currentYear;
        startMonth = currentMonth - 2;
        endMonth = currentMonth - 1;
      }
      break;
    case 'last-3-months':
      // 最近三個月
      if (currentMonth === 0) {
        startYear = currentYear - 1;
        startMonth = 9; // 去年10月
        endYear = currentYear - 1;
        endMonth = 11; // 去年12月
      } else if (currentMonth === 1) {
        startYear = currentYear - 1;
        startMonth = 10; // 去年11月
        endYear = currentYear;
        endMonth = 0; // 今年1月
      } else if (currentMonth === 2) {
        startYear = currentYear - 1;
        startMonth = 11; // 去年12月
        endYear = currentYear;
        endMonth = 1; // 今年2月
      } else {
        startYear = endYear = currentYear;
        startMonth = currentMonth - 3;
        endMonth = currentMonth - 1;
      }
      break;
    case 'last-year':
      startYear = endYear = currentYear - 1;
      startMonth = 0;
      endMonth = 11;
      break;
  }
  
  // 格式化為 YYYY-MM
  const formatMonth = (year, month) => {
    return `${year}-${String(month + 1).padStart(2, '0')}`;
  };
  
  document.getElementById('ro-start-month').value = formatMonth(startYear, startMonth);
  document.getElementById('ro-end-month').value = formatMonth(endYear, endMonth);
}

function applyRequestOrderDate() {
  const startMonth = document.getElementById('ro-start-month').value;
  const endMonth = document.getElementById('ro-end-month').value;
  
  if (startMonth && endMonth) {
    const trigger = document.getElementById('roDateTrigger');
    const text = trigger.querySelector('.ro-date-trigger-text');
    
    // 如果開始月份和結束月份相同，只顯示一個月份
    if (startMonth === endMonth) {
      text.textContent = startMonth;
    } else {
      text.textContent = `${startMonth} ~ ${endMonth}`;
    }
    
    requestOrderState.filters.dateRange = { startMonth, endMonth };
    
    // 第一次選擇日期時生成數據
    if (requestOrderState.data.length === 0) {
      if (window.KM && window.KM.DemoData && window.KM.DemoData.isEnabled && window.KM.DemoData.isEnabled()) {
        requestOrderState.data = _getDemoRequestOrderData();
      } else {
        requestOrderState.data = []; // Demo OFF: no data source
      }
    }
    
    renderRequestOrderTable();
  }
  
  closeRequestOrderDateModal();
}

window.selectRequestOrderPreset = selectRequestOrderPreset;
window.applyRequestOrderDate = applyRequestOrderDate;
window.closeRequestOrderDateModal = closeRequestOrderDateModal;

function toggleRequestOrderAll(checkbox, filterType) {
  const root = document.querySelector('.page-request-order');
  const panel = root.querySelector(`.ro-dropdown-panel[data-filter="${filterType}"]`);
  const checkboxes = panel.querySelectorAll('input[type="checkbox"]:not([value=""])');
  checkboxes.forEach(cb => cb.checked = checkbox.checked);
  updateRequestOrderFilter(filterType);
}

function updateRequestOrderFilter(filterType) {
  const root = document.querySelector('.page-request-order');
  const panel = root.querySelector(`.ro-dropdown-panel[data-filter="${filterType}"]`);
  const trigger = root.querySelector(`.ro-dropdown-trigger[data-filter="${filterType}"]`);
  
  if (filterType === 'sku') {
    requestOrderState.filters.sku = document.querySelector('.ro-filter-sku').value;
  } else {
    const checkboxes = panel.querySelectorAll('input[type="checkbox"]:not([value=""]):checked');
    const allCheckbox = panel.querySelector('input[value=""]');
    const totalCheckboxes = panel.querySelectorAll('input[type="checkbox"]:not([value=""])');
    
    // 如果全選或沒有任何選擇，設為空陣列（表示不篩選）
    if (checkboxes.length === totalCheckboxes.length || checkboxes.length === 0) {
      requestOrderState.filters[filterType] = [];
    } else {
      requestOrderState.filters[filterType] = Array.from(checkboxes).map(cb => cb.value);
    }
    
    allCheckbox.checked = checkboxes.length === totalCheckboxes.length;

    const text = trigger.querySelector('.ro-dropdown-text');
    text.textContent = checkboxes.length === totalCheckboxes.length ? 'All' : `${checkboxes.length} selected`;
  }

  // Country → Marketplace dependency (E/E16): when the Country selection changes, rebuild the
  // marketplace options scoped to the new country and drop any now-incompatible marketplace_id
  // selection (no US/first-match fallback). _roRebuildMarketplaceDropdown prunes invalid selections.
  if (filterType === 'country') {
    _roRebuildMarketplaceDropdown();
  }
  // F1-7M-B2-HOTFIX: Country/Marketplace scope drives the Category chip universe + counts — recompute them immediately
  // when either changes (BEFORE the row render) so the counts always reflect the current Country+Marketplace scope.
  // _populateRequestOrderCategoryTabs resets an out-of-scope active Category to "All" (existing behavior).
  if (filterType === 'country' || filterType === 'marketplace') {
    requestOrderState.searched = false;   // F1-7M-UX: scope change → back to PRE_SEARCH (no stale rows from the prior query)
    _populateRequestOrderCategoryTabs();
  }

  requestOrderState.page = 1;   // filter change → back to page 1 (Part 1)
  renderRequestOrderTable();
}

// Clear All filters: reset filter state + Category/Series dependency + dropdowns + Show mode + SKU
// input, then re-render the FULL dataset. Does NOT re-fetch DB tabs (pure client re-filter).
function clearRequestOrderFilters() {
  const root = document.querySelector('.page-request-order') || document;
  requestOrderState.filters = { country: [], marketplace: [], risk: [], sku: '' };
  requestOrderState.categoryTab = 'All';
  requestOrderState.showMode = 'all';
  requestOrderState.page = 1;
  ['country', 'marketplace', 'risk'].forEach(function (ft) {
    const panel = root.querySelector(`.ro-dropdown-panel[data-filter="${ft}"]`);
    if (panel) panel.querySelectorAll('input[type="checkbox"]').forEach(function (cb) { cb.checked = true; });
    const text = root.querySelector(`.ro-dropdown-trigger[data-filter="${ft}"] .ro-dropdown-text`);
    if (text) text.textContent = 'All';
  });
  const skuInput = root.querySelector('.ro-filter-sku'); if (skuInput) skuInput.value = '';
  const showSel = document.getElementById('ro-show-mode'); if (showSel) showSel.value = 'all';
  const tabs = document.getElementById('ro-category-tabs');
  if (tabs) tabs.querySelectorAll('.ro-tab').forEach(function (t) {
    t.classList.toggle('ro-tab--active', t.getAttribute('data-category') === 'All');
  });
  requestOrderState.searched = false;   // F1-7M-UX: Clear resets the query → PRE_SEARCH
  _populateRequestOrderCategoryTabs();  // scope reset to full universe → recompute Category counts
  renderRequestOrderTable();
}
window.clearRequestOrderFilters = clearRequestOrderFilters;

// 靜態種子數據生成器
function seededRandom(seed) {
  const x = Math.sin(seed++) * 10000;
  return x - Math.floor(x);
}

function generateMockRequestOrderData() {
  const data = [];
  
  // 從 FC Summary 獲取 SKU 列表（去重）
  const fcRegularData = window.fcRegularData || [];
  const uniqueSkus = new Map();
  
  // 收集唯一的 SKU（同一個 SKU 只出現一次）
  fcRegularData.forEach(item => {
    if (!uniqueSkus.has(item.sku)) {
      uniqueSkus.set(item.sku, {
        sku: item.sku,
        series: item.series,
        country: item.country,
        marketplace: item.marketplace,
        category: item.category,
        company: item.company,
        year: item.year,
        months: item.months
      });
    }
  });
  
  // 如果沒有 FC 數據，使用預設 SKU
  if (uniqueSkus.size === 0) {
    const series = ['CO1100', 'CO1150'];
    const countries = ['US', 'UK', 'DE', 'CA', 'JP', 'AU'];
    const marketplaces = ['amazon', 'shopify', 'target'];
    const categories = ['Can Opener', 'Silicone Product', 'Appliances'];
    
    for (let i = 1; i <= 10; i++) {
      uniqueSkus.set(`SKU-${String(i).padStart(3, '0')}`, {
        sku: `SKU-${String(i).padStart(3, '0')}`,
        series: series[i % 2],
        country: countries[i % countries.length],
        marketplace: marketplaces[i % marketplaces.length],
        category: categories[i % categories.length],
        company: 'Kitchen Mama',
        year: new Date().getFullYear(),
        months: Array(12).fill(0).map(() => Math.floor(Math.random() * 1000) + 500)
      });
    }
  }
  
  // 為每個 SKU 生成靜態數據
  let index = 0;
  uniqueSkus.forEach((fcItem) => {
    const seed = fcItem.sku.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0);
    
    // 使用種子生成靜態隨機數
    const rand = (min, max, offset = 0) => {
      const r = seededRandom(seed + offset);
      return Math.floor(r * (max - min + 1)) + min;
    };
    
    // 生成 Risk 等級（基於 SKU 種子）
    const riskSeed = seededRandom(seed + 100);
    let riskLevel;
    if (riskSeed < 0.2) {
      riskLevel = 'High';
    } else if (riskSeed < 0.5) {
      riskLevel = 'Medium';
    } else if (riskSeed < 0.8) {
      riskLevel = 'Low';
    } else {
      riskLevel = 'N/A';
    }
    
    // 靜態庫存數據（前10個SKU的Amazon庫存設為10，前5個SKU的CN和TW也設為10，方便驗證計算）
    const siteStock = index < 10 ? 10 : rand(1000, 3000, 1);
    const siteOnTheWay = rand(0, 500, 2);
    const overseasStock = index === 0 ? 100 : rand(200, 800, 3); // CO1100-R 固定為 100
    const overseasOnTheWay = 0;
    const thisMonthOngoingOrder = index === 0 ? 200 : rand(200, 800, 6); // CO1100-R 固定為 200
    const nextMonthOngoingOrder = index === 0 ? 300 : rand(300, 1000, 7); // CO1100-R 固定為 300
    const fcAllocationRatio = 0.3; // TODO: Stage 3 需實作真實計算
    
    // 從 Factory Stock 頁面獲取該 SKU 該子公司的工廠總庫存
    const factoryStockRecords = window.factoryStockData || [];
    const skuFactoryRecords = factoryStockRecords.filter(f => f.sku === fcItem.sku && f.company === fcItem.company);
    const factoryStockTotal = skuFactoryRecords.reduce((sum, f) => sum + f.stock, 0);
    
    // 計算 Factory Stock 顯示值 = factoryStockTotal × fcAllocationRatio
    const displayFactoryStock = Math.round(factoryStockTotal * fcAllocationRatio);
    
    // 計算顯示用的數值
    const displaySiteStock = siteStock + siteOnTheWay; // Site Stock = siteStock + siteOnTheWay
    const displayThirdPartyStock = overseasStock + overseasOnTheWay; // 3rd Party Stock = overseasStock + overseasOnTheWay
    
    // 從 FC Summary Regular Forecast 抓取 FC 數據
    const currentMonth = new Date().getMonth();
    const currentDate = new Date().getDate();
    const daysInCurrentMonth = new Date(new Date().getFullYear(), currentMonth + 1, 0).getDate();
    const remainingDaysThisMonth = daysInCurrentMonth - currentDate;
    
    const fcThisMonth = fcItem.months[currentMonth] || rand(400, 1400, 7);
    const fcNextMonth = fcItem.months[(currentMonth + 1) % 12] || rand(500, 1500, 8);
    const fcMonth2 = fcItem.months[(currentMonth + 2) % 12] || rand(600, 1600, 9);
    const fcMonth3 = fcItem.months[(currentMonth + 3) % 12] || rand(700, 1700, 10);
    const fcMonth4 = fcItem.months[(currentMonth + 4) % 12] || rand(700, 1700, 19); // Month +4 (T4 demand projection only)
    
    // 計算本月日均 FC
    const fcThisMonthDaily = fcThisMonth / daysInCurrentMonth;
    
    // Campaign FC（未來可從 Event FC 抓取）
    const campaignNextMonth = seededRandom(seed + 11) > 0.6 ? rand(100, 300, 11) : 0;
    const campaignMonth2 = seededRandom(seed + 12) > 0.7 ? rand(150, 400, 12) : 0;
    const campaignMonth3 = seededRandom(seed + 13) > 0.8 ? rand(200, 500, 13) : 0;
    const campaignMonth4 = seededRandom(seed + 20) > 0.8 ? rand(200, 500, 20) : 0;
    
    // 從 SKU Details 獲取單箱數量
    const allSkuDetails = [...window.upcomingSkuData || [], ...window.runningSkuData || [], ...window.phasingOutSkuData || []];
    const skuDetail = allSkuDetails.find(s => s.sku === fcItem.sku);
    const boxSize = skuDetail?.unitsPerCarton || 12; // 如果找不到就使用預設值 12
    
    // 使用計算引擎計算缺口
    const shortageResult = window.KM && window.KM.utils && window.KM.utils.forecastEngine 
      ? window.KM.utils.forecastEngine.calculateShortage({
          siteStock,
          siteOnTheWay,
          overseasStock,
          overseasOnTheWay,
          factoryStockCN: factoryStockTotal * 0.6,
          factoryStockTW: factoryStockTotal * 0.4,
          thisMonthOngoingOrder,
          nextMonthOngoingOrder,
          fcAllocationRatio,
          fcThisMonthDaily,
          remainingDaysThisMonth,
          fcNextMonth,
          fcMonth2,
          fcMonth3,
          fcMonth4,
          campaignNextMonth,
          campaignMonth2,
          campaignMonth3,
          campaignMonth4,
          tfThisMonth: 1.0,
          tfNextMonth: 1.0,
          tfMonth2: 1.0,
          tfMonth3: 1.0,
          campaignTfNextMonth: 1.0,
          campaignTfMonth2: 1.0,
          campaignTfMonth3: 1.0
        })
      : { shortageMonth1: 0, shortageMonth2: 0, shortageMonth3: 0 };
    
    data.push({
      sku: fcItem.sku,
      series: fcItem.series,
      country: fcItem.country,
      marketplace: fcItem.marketplace,
      category: fcItem.category,
      risk: riskLevel, // 新增 Risk 欄位
      achievementRate: rand(80, 120, 14),
      forecast: rand(3000, 8000, 15),
      actual: rand(2500, 7500, 16),
      sessions: rand(5000, 15000, 17),
      usp: (seededRandom(seed + 18) * 5 + 10).toFixed(2) + '%',
      basicFcT3: fcNextMonth + fcMonth2 + fcMonth3,
      specialEventsFc: campaignNextMonth + campaignMonth2 + campaignMonth3,
      siteStock: displaySiteStock,
      thirdPartyStock: displayThirdPartyStock,
      factoryStock: displayFactoryStock,
      totalOngoingOrders: thisMonthOngoingOrder + nextMonthOngoingOrder,
      mockAiRecommendedUnits: rand(0, 800, 21),
      boxSize: boxSize,
      lastMonth: {
        achievementRate: rand(85, 115, 22),
        forecastUnits: rand(800, 2300, 23),
        actualUnits: rand(700, 2200, 24),
        sessions: rand(1500, 4500, 25),
        usp: (seededRandom(seed + 26) * 3 + 2).toFixed(2)
      },
      last2Month: {
        achievementRate: rand(80, 110, 27),
        forecastUnits: rand(700, 2200, 28),
        actualUnits: rand(650, 2150, 29),
        sessions: rand(1400, 4400, 30),
        usp: (seededRandom(seed + 31) * 3 + 2).toFixed(2)
      },
      last3Month: {
        achievementRate: rand(75, 105, 32),
        forecastUnits: rand(600, 2100, 33),
        actualUnits: rand(600, 2100, 34),
        sessions: rand(1300, 4300, 35),
        usp: (seededRandom(seed + 36) * 3 + 2).toFixed(2)
      },
      campaignLastMonth: {
        name: ['Prime', 'Fall Prime', 'BFCM'][index % 3],
        achievementRate: rand(70, 110, 37),
        forecastUnits: rand(300, 1100, 38),
        actualUnits: rand(250, 1050, 39),
        sessions: rand(800, 2800, 40),
        usp: (seededRandom(seed + 41) * 4 + 1.5).toFixed(2)
      },
      campaignLast2Month: {
        name: ['Prime', 'Fall Prime', 'BFCM'][(index + 1) % 3],
        achievementRate: rand(65, 105, 42),
        forecastUnits: rand(250, 1050, 43),
        actualUnits: rand(200, 1000, 44),
        sessions: rand(700, 2700, 45),
        usp: (seededRandom(seed + 46) * 4 + 1.5).toFixed(2)
      },
      campaignLast3Month: {
        name: ['Prime', 'Fall Prime', 'BFCM'][(index + 2) % 3],
        achievementRate: rand(60, 100, 47),
        forecastUnits: rand(200, 1000, 48),
        actualUnits: rand(180, 980, 49),
        sessions: rand(600, 2600, 50),
        usp: (seededRandom(seed + 51) * 4 + 1.5).toFixed(2)
      },
      nextMonth: {
        baseFc: fcNextMonth,
        campaignFc: campaignNextMonth
      },
      next2Month: {
        baseFc: fcMonth2,
        campaignFc: campaignMonth2
      },
      next3Month: {
        baseFc: fcMonth3,
        campaignFc: campaignMonth3
      },
      factoryOngoingThisMonth: thisMonthOngoingOrder,
      factoryOngoingNextMonth: nextMonthOngoingOrder,
      shortageM1: shortageResult.shortageMonth1,
      shortageM2: shortageResult.shortageMonth2,
      shortageM3: shortageResult.shortageMonth3,
      // Full canonical engine result stashed for the second-level Tier Projection evidence (DISPLAY only —
      // this is the engine's OWN output, not a new formula). Live-DB rows have no _engine → evidence "--".
      _engine: {
        totalSiteStock: shortageResult.totalSiteStock, factoryStockTotal: shortageResult.factoryStockTotal,
        fcThisMonth: shortageResult.fcThisMonth, t1Fc: shortageResult.t1Fc, t2Fc: shortageResult.t2Fc,
        t3Fc: shortageResult.t3Fc, t4Fc: shortageResult.t4Fc, supplyBase: shortageResult.supplyBase
      },
      // 保留 FC Summary 來源資訊（Stage 3 使用）
      _fcSource: {
        year: fcItem.year,
        company: fcItem.company,
        allMonths: fcItem.months
      }
    });
    
    index++;
  });
  
  return data;
}

function setRequestOrderSeries(series) {
  requestOrderState.series = series;
  
  document.querySelectorAll('.ro-tab').forEach(tab => {
    tab.classList.remove('ro-tab--active');
  });
  event.target.classList.add('ro-tab--active');

  renderRequestOrderTable();
}

// Category tab click (Part 2) — sets the active Category tab and re-renders (page → 1). Active styling +
// scroll-into-view use the shared Tab Rail classes (.km-tab-rail__tab / .is-active).
function setRequestOrderCategory(cat, btn) {
  requestOrderState.categoryTab = cat || 'All';
  requestOrderState.page = 1;
  const container = document.getElementById('ro-category-tabs');
  if (container) container.querySelectorAll('.km-tab-rail__tab').forEach(t => t.classList.remove('is-active'));
  if (btn && btn.classList) btn.classList.add('is-active');
  if (container && window.KM && window.KM.ui && window.KM.ui.tabRail) window.KM.ui.tabRail.scrollActiveIntoView(container);
  renderRequestOrderTable();
}

// Search button (Part 1) — reads the SKU keyword input and re-renders (keyword contains-match; page → 1).
function handleRequestOrderSearch() {
  // An externally scheduled run can finish after the cached scope was read.
  // Explicit Search refreshes evidence, not the calculation or the operator's draft.
  _opMatCache = { key: null, bySku: {} };
  _opInvalidateL2Scopes_();
  _roSiteOnWayReader_ = null;
  _roOverseasAllocationEpoch_++; _roOverseasReads_ = {}; _roOverseasScopes_ = {};
  if (typeof _roSnapOpLoads_ !== 'undefined') _roSnapOpLoads_ = {};   // FULL-DISPLAY-CACHE-2: Search re-reads the snapshot
  if (window.KMSAC && typeof window.KMSAC.invalidate === 'function') window.KMSAC.invalidate('MANUAL_REFRESH');   // FULL-DISPLAY-CACHE-1
  _roSnapFactoryReset_();
  const input = document.querySelector('.ro-filter-sku');
  requestOrderState.filters.sku = input ? String(input.value || '').trim() : '';
  requestOrderState.page = 1;
  requestOrderState.searched = true;   // F1-7M-UX: explicit Search → reveal the current scoped result rows
  // F1-7N-FA-3C-R6B1 — Search recovers a remount-empty page WITHOUT a hard refresh: if the DB is available but base
  // data is missing (and not already loading), deterministically re-run the base load; else render + hydrate.
  if (_roUseDb() && (!requestOrderState.data || !requestOrderState.data.length) && _roBaseDataStatus !== 'LOADING') {
    initRequestOrderSection();
    return;
  }
  renderRequestOrderTable();
  // F1-7N-FA-3C-R6B — hydrate the persisted flat Draft for the searched scope(s) so Order Allocation shows the saved
  // order_qty/carton/note WITHOUT running AI Plan (read-only; silent; never opens the AI Plan Result popup).
  if (typeof _roHydratePersistedDraftsForLoadedScopes_ === 'function') { try { _roHydratePersistedDraftsForLoadedScopes_(); } catch (e) {} }
  // S4-R7 §3 — AND PREPARE THE SECOND LEVEL FOR THE SITES THE SEARCH JUST REVEALED.
  //
  // The hook in _roRenderAll is not enough on its own and the reason is the Search gate: Search sets
  // `searched` and then calls renderRequestOrderTable DIRECTLY, so the one render that first puts rows
  // on the screen never passes through _roRenderAll. Measured: the prefetch ran zero times after a
  // Search and the first expand still paid for its own scope. Both hooks are kept because they cover
  // different arrivals — this one the explicit Search, the other a composer answer or a filter
  // re-render — and the function is idempotent, so being called twice costs nothing.
  if (typeof _opPrefetchL2ForCurrentScopes_ === 'function') { try { _opPrefetchL2ForCurrentScopes_(); } catch (e) {} }
}

// ---- F1-4B-FM5-R4J · "Recalculate All Sites" (Order Planning Gap) — BACKEND-OWNED RESUMABLE JOB -------------
// Identical lifecycle contract as Inventory (window.KM.gapRecalc.runJob): one click STARTS one backend job (quick
// write; NO calculation in the request, NO write retry) then the page POLLS a READ-ONLY status endpoint to terminal
// (Starting… / Calculating N/M / Refreshing… / Completed). The backend owns the ~13.5-min job to completion even if
// this tab closes/refreshes (recovered on mount by _roResumeGapJobOnMount_). Manual Order Qty / Carton / Note are
// user decision data and are NEVER touched. Shared-pool conservation is preserved server-side (per-company chunking).
var _roRecalcAllBusy = false;
var _roActiveRunId = null;         // LIVE4 — active backend runId (for a targeted Cancel)
var _roCancelRequested = false;    // LIVE4 — set once by the Cancel button so the poller stops cooperatively
function _roRecalcBtn_() { return (typeof document !== 'undefined' && document.getElementById) ? document.getElementById('ro-recalc-all-btn') : null; }
function _roCancelBtn_() { return (typeof document !== 'undefined' && document.getElementById) ? document.getElementById('ro-cancel-recalc-btn') : null; }
function _roShowCancel_(show) { var c = _roCancelBtn_(); if (c) { c.style.display = show ? '' : 'none'; if (show) c.disabled = false; } }
// LIVE10 §13/§14 — ONE handler, optional bounded scope. For Order Planning a sub-company scope is EXPANDED to the
// whole company server-side (shared-pool conservation); omitted ⇒ ALL_SITES (existing button, unchanged).
function handleRecalcAllOrderPlanningGap(scopeSpec) {
  if (_roRecalcAllBusy) return;
  if (!(window.KM && window.KM.DB && typeof window.KM.DB.startOrderPlanningGapJob === 'function')) {
    _roAiSupportNotice_('bad', 'Recalculation unavailable', 'The Operation DB API is not configured, so no recalculation was started and nothing was changed.');
    alert('Recalculation service is unavailable (Operation DB API not configured).');
    return;
  }
  var _scopeMode = (scopeSpec && scopeSpec.mode) ? String(scopeSpec.mode) : 'ALL_SITES';
  var _scopeText = (_scopeMode === 'CURRENT_SCOPE' || _scopeMode === 'CURRENT_COUNTRY') ? 'the SELECTED company (shared-pool conservation expands the selection to the whole company)' : 'ALL sites';
  if (typeof window.confirm === 'function' && !window.confirm('Start a recalculation of the materialized order-planning gap for ' + _scopeText + '?\n\nThis runs as a backend job that keeps going even if you close or refresh this page. The latest T1–T4 result per site/SKU is overwritten. Manual Order Qty is never changed.')) {
    _roAiSupportNotice_('info', (_scopeMode === 'ALL_SITES') ? 'Recalculate All Sites' : 'Recalculate Current Scope', 'Cancelled at the confirmation prompt. Nothing was run and nothing was changed.');
    return;
  }
  var btn = _roRecalcBtn_();
  var label = (btn && btn.dataset && btn.dataset.idleLabel) ? btn.dataset.idleLabel : (btn ? btn.textContent : '');
  if (btn && btn.dataset) btn.dataset.idleLabel = label || 'Recalculate All Sites';
  _roRecalcAllBusy = true; _roActiveRunId = null; _roCancelRequested = false;
  // R4B-R1 §3 - `btn` is ro-recalc-all-btn, which lives inside the AI Support panel that this very click
  // closed, so setBtn alone is invisible. Mirror every state onto the always-visible trigger. For "Recalculate
  // Current Scope" the in-panel element does not even exist (that menu item has no id) - the trigger is then the
  // ONLY progress surface, which is exactly why it must not be optional.
  function setBtn(txt, disabled) {
    if (btn) { btn.disabled = !!disabled; btn.textContent = txt; }
    if (disabled) _roAiSupportTriggerBusy_('recalc', txt); else _roAiSupportTriggerIdle_('recalc');
  }
  // §8 the ONE deterministic reset — always hides Cancel and returns the button to idle.
  function restore() { _roRecalcAllBusy = false; _roActiveRunId = null; _roShowCancel_(false); setBtn(label || 'Recalculate All Sites', false); _roAiSupportTriggerIdle_('recalc'); }
  var _recalcTitle = (_scopeMode === 'ALL_SITES') ? 'Recalculate All Sites' : 'Recalculate Current Scope';
  var gr = (window.KM && window.KM.gapRecalc) ? window.KM.gapRecalc : null;
  var startFn = function () { return window.KM.DB.startOrderPlanningGapJob(scopeSpec ? { payload: { scope: scopeSpec } } : {}); };   // the WRITE POST — exactly ONCE (optional bounded scope §13)
  var statusFn = function () { return window.KM.DB.getGapJobStatus('ORDER_PLANNING'); };
  var refreshFn = function () { if (typeof refreshOrderPlanningGapAfterRecalc_ === 'function') return refreshOrderPlanningGapAfterRecalc_(); };
  if (!gr || typeof gr.runJob !== 'function') {
    setBtn('Starting…', true);
    return Promise.resolve(startFn())
      .then(function () { refreshFn(); _roAiSupportNotice_('ok', _recalcTitle, 'Recalculation started and the order-planning gap was refreshed.'); restore(); })
      .catch(function (e) { _roAiSupportNotice_('bad', _recalcTitle, 'Could not start the recalculation: ' + String((e && e.message) || e) + '. Nothing was changed.'); restore(); });
  }
  // R13 §4: from here until a terminal DONE is re-read, the affected sites' quantities are provisional. OP expands a sub-company
  // request to the whole company; a START the backend refused restores the previous phase (nothing ran).
  var _runPrev = _opGapRunSnapshot_();
  _opGapRunSet_('RUNNING', 'IN_FLIGHT', { runId: null, appliedScope: (_scopeMode === 'ALL_SITES' || !(scopeSpec && scopeSpec.company)) ? { mode: 'ALL_SITES' } : { mode: 'CURRENT_COMPANY', company: scopeSpec.company } });
  _opGapRun_.runId = null;
  return gr.runJob(startFn, statusFn, {
    product: 'ORDER_PLANNING',   // LIVE7 §3 — names the product in the [GapJob] START_ERROR DevTools diagnostic
    refresh: function () { _opGapRunOnTerminalRefresh_(); return refreshFn(); },
    onRunId: function (rid) { _roActiveRunId = rid; _opGapRunSet_('RUNNING', 'IN_FLIGHT', { runId: rid }); },
    isCancelled: function () { return _roCancelRequested; },
    ui: {
      starting: function () { setBtn('Starting…', true); },
      progress: function (st) { if (!(st && st.status)) return; _opGapRunOnProgress_(st); var n = (st && st.scopesProcessed != null) ? st.scopesProcessed : 0, m = (st && st.scopesTotal != null) ? st.scopesTotal : 0; setBtn((st && st.recovering ? 'Recovering… ' : 'Calculating… ') + n + ' / ' + m, true); _roShowCancel_(true); },   // LIVE10 §11 guard non-status polls; §7 Recovering
      refreshing: function () { _roShowCancel_(false); setBtn('Refreshing…', true); },
      // F1-SMALL-GAP-JOB-DONE-NOTICE-R1: MANUAL runJob done() — fires only on terminal DONE AFTER refresh(); one notice
      // per manual run (keyed to _roActiveRunId). The resume-on-mount done() below does NOT announce (scheduled/resumed
      // jobs stay silent).
      done: function (finalState) { _roShowCancel_(false); setBtn('Completed', true); var _oc = (gr && typeof gr.doneOutcome === 'function') ? gr.doneOutcome('Order Planning', scopeSpec, finalState) : { tone: 'ok' }; _roAiSupportNotice_(_oc.tone, _recalcTitle, (_oc.tone === 'ok' ? 'Recalculation completed. The materialized order-planning gap was refreshed' : _oc.text + ' The gap was refreshed') + '; manual Order Qty was not changed.'); /* R66 AI notice: the actual outcome */ try { if (gr && typeof gr.announceManualDone === 'function') gr.announceManualDone(_roActiveRunId, gr.formatDoneMessage('Order Planning', scopeSpec, finalState)); } catch (e) {} if (typeof setTimeout === 'function') setTimeout(restore, 1500); else restore(); },
      cancelled: function () { _roShowCancel_(false); setBtn('Cancelled — results preserved', true); _roAiSupportNotice_('warn', _recalcTitle, 'Cancelled. The sites already completed keep their results; nothing was rolled back.'); try { console.info('[GapJob] Calculation cancelled. Latest completed results are preserved.'); } catch (e) {} if (typeof setTimeout === 'function') setTimeout(restore, 1500); else restore(); },
      failed: function (st) {
        // R13 §4: a refused START (named code, no run id, not a transport loss) ran nothing; anything else leaves the rows unconfirmed.
        if (!_roActiveRunId && st && st.code && !st.transportLost && st.status === 'ERROR') _opGapRunRestore_(_runPrev);
        else _opGapRunSet_('FAILED', _opGapRunFailCode_(st), st);
        _roAiSupportNotice_('bad', _recalcTitle, _roGapJobFailMsg_('Order Planning', st)); alert(_roGapJobFailMsg_('Order Planning', st)); restore(); }
    }
  });
}
window.handleRecalcAllOrderPlanningGap = handleRecalcAllOrderPlanningGap;
// LIVE10 §14 — STABLE AI-Assist callable contracts (no toolbar redesign in this round). Placed by a later UI round
// under an "AI Assist" menu with the existing Generate AI Plan (handleRequestOrderAiPlan). They REUSE the one recalc
// handler (no duplicated lifecycle). OP sub-company scopes expand to the whole company server-side (conservation).
function _roCurrentScopeSpec_(mode) {
  var st = (typeof requestOrderState !== 'undefined' && requestOrderState) ? requestOrderState : null;
  var sc = st ? (st.scope || (st.filters ? st.filters.scope : null)) : null;
  if (!sc || !sc.company) return { mode: 'ALL_SITES' };
  return { mode: mode, company: sc.company, country: sc.country, marketplace: sc.marketplace };
}
function recalcOrderPlanningGapAllSites() { return handleRecalcAllOrderPlanningGap({ mode: 'ALL_SITES' }); }
function recalcOrderPlanningGapCurrentCountry() { return handleRecalcAllOrderPlanningGap(_roCurrentScopeSpec_('CURRENT_COUNTRY')); }
function recalcOrderPlanningGapCurrentScope() { return handleRecalcAllOrderPlanningGap(_roCurrentScopeSpec_('CURRENT_SCOPE')); }
window.recalcOrderPlanningGapAllSites = recalcOrderPlanningGapAllSites;
window.recalcOrderPlanningGapCurrentCountry = recalcOrderPlanningGapCurrentCountry;
window.recalcOrderPlanningGapCurrentScope = recalcOrderPlanningGapCurrentScope;

// ============================================================================
// F1-UI-RUNTIME-CLOSURE-R1 — Order Planning "AI Support" dropdown (AI Plan + Recalculate Current Scope + All Sites).
// UI-only relocation out of the main toolbar; each item REUSES the existing handler verbatim (no second gap engine,
// no duplicate recommendation engine). Same accessible pattern as Inventory; shared .km-action-menu visual primitive.
// ============================================================================
var _roAiSupportBound = false;
// =============================================================================================================
// F1-7N-FB-4E-R4B-R1 §3 - THE ROOT CAUSE OF "NOTHING HAPPENS", AND IT IS NOT THAT NOTHING RAN.
//
// F1-UI-RUNTIME-CLOSURE-R1 moved AI Plan and Recalculate into a dropdown PANEL and preserved their element ids
// "so existing loading/progress state renders". The ids survived; the visibility did not. runRoAiSupport() closes
// the menu as its FIRST action, .km-action-menu__panel[hidden] is display:none, and every signal these two flows
// produce is written to elements INSIDE that panel:
//
//   ro-ai-plan-btn      <- is-loading / is-success / is-error   (handleRequestOrderAiPlan)
//   ro-recalc-all-btn   <- "Starting..." / "Calculating... n/m" / "Completed" / "Cancelled"
//
// So the work ran, the classes were set, the text was written - onto a display:none element. From the operator's
// side the click did nothing at all. "Recalculate Current Scope" was worse still: its menu item carries no id, so
// it had no feedback element of its own in the first place.
//
// The fix is not to keep the menu open (that would fight the dropdown's own semantics). It is that the OUTCOME
// CHANNEL MUST LIVE OUTSIDE THE PANEL. Two surfaces already do, and both are reused rather than reinvented:
//
//   · roAiSupportTrigger  - the always-visible trigger, already used by the AI Plan job progress
//   · a body-mounted notice element - position:fixed, independent of the table and of the menu
//
// The rule this enforces, and what the regression tests assert: EVERY click on an AI Support item produces at
// least one visible artifact, in the same turn as the click, whatever happens afterwards.
// =============================================================================================================
var _roAiSupportTriggerOwner = null;         // 'aiplan' | 'recalc' | null - one owner at a time, no tug-of-war
function _roAiSupportTriggerEl_() { return (typeof document !== 'undefined' && document.getElementById) ? document.getElementById('roAiSupportTrigger') : null; }
function _roAiSupportTriggerBusy_(owner, text) {
    var t = _roAiSupportTriggerEl_(); if (!t) return false;
    if (_roAiSupportTriggerOwner && _roAiSupportTriggerOwner !== owner) return false;   // the other flow owns it
    _roAiSupportTriggerOwner = owner;
    if (t.dataset && t.dataset.idleLabel == null) t.dataset.idleLabel = t.textContent;
    t.textContent = '\u2726 ' + String(text == null ? '' : text);
    t.setAttribute('aria-busy', 'true');
    return true;
}
function _roAiSupportTriggerIdle_(owner) {
    var t = _roAiSupportTriggerEl_();
    if (_roAiSupportTriggerOwner && owner && _roAiSupportTriggerOwner !== owner) return;
    _roAiSupportTriggerOwner = null;
    if (!t) return;
    var idle = (t.dataset && t.dataset.idleLabel) ? t.dataset.idleLabel : '\u2726 AI Support';
    t.textContent = idle; t.removeAttribute('aria-busy');
    if (t.dataset) delete t.dataset.idleLabel;
}
// A body-mounted notice with its OWN id, so it never races the AI Plan result panel for one element. Fixed
// position -> no page reflow. role/aria-live follow the tone, so a failure is announced assertively.
function _roAiSupportNoticeEl_() {
    if (typeof document === 'undefined' || !document.getElementById) return null;
    var el = document.getElementById('ro-ai-support-notice');
    if (!el && document.body) {
        el = document.createElement('div');
        el.id = 'ro-ai-support-notice'; el.className = 'ro-ai-plan-result'; el.hidden = true;
        el.setAttribute('aria-live', 'polite');
        document.body.appendChild(el);
    }
    return el || null;
}
function _roClearAiSupportNotice_() { var el = _roAiSupportNoticeEl_(); if (el) { el.hidden = true; el.innerHTML = ''; } }
// tone: 'ok' | 'info' | 'warn' | 'bad'. Returns TRUE when something visible was actually painted - the callers
// use that return value, so a missing DOM degrades to alert()/console rather than to silence.
function _roAiSupportNotice_(tone, title, message) {
    var el = _roAiSupportNoticeEl_();
    var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (ch) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]; }); };
    if (el) {
        el.className = 'ro-ai-plan-result ro-ai-plan-result--' + (tone || 'info');
        el.setAttribute('role', tone === 'bad' ? 'alert' : 'status');
        el.setAttribute('aria-live', tone === 'bad' ? 'assertive' : 'polite');
        el.innerHTML = '<div class="ro-ai-plan-result__head"><span>' + esc(title) + '</span>' +
            '<button type="button" class="ro-ai-plan-result__x" onclick="_roClearAiSupportNotice_()" aria-label="Close">\u00d7</button></div>' +
            '<div class="ro-ai-plan-result__msg">' + esc(message) + '</div>';
        el.hidden = false;
        return true;
    }
    try { if (typeof window.alert === 'function') { window.alert(title + ' - ' + message); return true; } } catch (e) {}
    try { if (typeof console !== 'undefined' && console.error) console.error('[RO][AI_SUPPORT] ' + title + ' - ' + message); } catch (e) {}
    return false;
}
function _roAiEls() {
    return { menu: document.getElementById('roAiSupportMenu'), trigger: document.getElementById('roAiSupportTrigger'), list: document.getElementById('roAiSupportList') };
}
function _roAiItems() {
    var e = _roAiEls();
    if (!e.list) return [];
    return Array.prototype.slice.call(e.list.querySelectorAll('.km-action-menu__item')).filter(function (b) { return !b.disabled; });
}
function _roAiOpen() {
    var e = _roAiEls();
    if (!e.list || !e.trigger || !e.list.hidden) return;
    e.list.hidden = false; e.trigger.setAttribute('aria-expanded', 'true'); if (e.menu) e.menu.classList.add('is-open');
    _roBindAiSupportGlobal();
    var first = _roAiItems()[0]; if (first) first.focus();
}
function _roAiClose(returnFocus) {
    var e = _roAiEls();
    if (!e.list || e.list.hidden) return;
    e.list.hidden = true; if (e.trigger) e.trigger.setAttribute('aria-expanded', 'false'); if (e.menu) e.menu.classList.remove('is-open');
    if (returnFocus && e.trigger) e.trigger.focus();
}
function toggleRoAiSupportMenu(ev) {
    if (ev) { try { ev.stopPropagation(); } catch (_e) {} }
    var e = _roAiEls(); if (!e.list) return;
    if (e.list.hidden) _roAiOpen(); else _roAiClose(false);
}
// F1-AI-SUPPORT-SCOPE-R1: "AI Plan" and "Recalculate Current Scope" open the shared scope-selection modal so the
// user picks a CONCRETE Country / Marketplace first; on Confirm they delegate to the SAME existing handlers (no new
// route/engine). "Recalculate All Sites" is unchanged. (OP semantics: a sub-company scope is expanded to the whole
// company server-side for shared-pool conservation — the modal still passes the concrete {company,country,marketplace}.)
function runRoAiSupport(kind) {
    _roAiClose(false);
    // The menu (and with it every in-panel feedback element) is now hidden. Anything this click has to say from
    // here on must be said OUTSIDE the panel.
    _roClearAiSupportNotice_();
    if (kind === 'aiplan') return _openRoScopeModal('aiplan');
    if (kind === 'recalcScope') return _openRoScopeModal('recalc');
    if (kind === 'recalcAll') {
        if (typeof handleRecalcAllOrderPlanningGap === 'function') return handleRecalcAllOrderPlanningGap();
        return _roAiSupportNotice_('bad', 'Recalculate All Sites', 'The recalculation handler is not available on this page. Nothing was run and nothing was changed.');
    }
    // An unrecognised item used to return undefined and leave the operator with a closed menu and no explanation.
    return _roAiSupportNotice_('bad', 'AI Support', 'Unrecognised action "' + String(kind) + '". Nothing was run and nothing was changed.');
}
// Prefill from the current OP toolbar scope (requestOrderState.filters — multi-select arrays). Only prefill a
// concrete value: a single selected country, and a marketplace ONLY when it resolves unambiguously to one active
// marketplace_id under that country. All/ambiguous → left unselected (never silently treated as current scope — §6).
function _roScopeModalPrefill_() {
    var out = { country: '', marketplaceId: '' };
    try {
        var st = (typeof requestOrderState !== 'undefined' && requestOrderState) ? requestOrderState : null;
        var f = st ? st.filters : null;
        if (f && Array.isArray(f.country) && f.country.length === 1) out.country = String(f.country[0]);
        if (out.country && f && Array.isArray(f.marketplace) && f.marketplace.length === 1 && window.KM && window.KM.scopeModal) {
            var groups = (st && st.marketplaceGroups) || {};
            var ids = groups[f.marketplace[0]] || [];
            if (ids && typeof ids.length === 'number') {
                var all = _roMarketplaceUniverse();   // F1-7J-A2: canonical = scoped ref; Legacy = broad getter
                var inCountry = window.KM.scopeModal.marketplacesForCountry(all, out.country);
                var match = inCountry.filter(function (m) { return Array.prototype.indexOf.call(ids, String(m.marketplaceId)) !== -1; });
                if (match.length === 1) out.marketplaceId = String(match[0].marketplaceId);
            }
        }
    } catch (e) {}
    return out;
}
// F1-7N-FB-4E-R4B §D -- A CLICK MUST NEVER END IN SILENCE, AND THIS ONE DID.
//
// When window.KM.scopeModal is absent this fell through to the handlers WITHOUT a scope and, failing that,
// to a bare `return`. A person clicking "AI Plan" then got nothing at all: no modal, no pending state, no
// error -- which is exactly the live report, for both controls, from one missing script tag (§D, index.html).
//
// The tag is now there, so this branch should never run again. It is kept, and made LOUD, because "should
// never run" is precisely the assumption that produced the silence: if the module ever fails to load, the
// page now SAYS so instead of swallowing the click.
function _roScopeModalUnavailable_(action) {
    var msg = 'The scope selector could not be opened, so "' + (action === 'aiplan' ? 'AI Plan' : 'Recalculate Current Scope')
        + '" was not started. Nothing was run and nothing was changed. Reload the page; if it repeats, the page '
        + 'is missing assets/js/utils/scope-select-modal.js.';
    try {
        if (window.KM && window.KM.toast && typeof window.KM.toast.error === 'function') { window.KM.toast.error(msg); return true; }
    } catch (e) {}
    try { if (typeof window.alert === 'function') { window.alert(msg); return true; } } catch (e) {}
    try { if (typeof console !== 'undefined' && console.error) console.error('[RO][SCOPE_MODAL_UNAVAILABLE] ' + msg); } catch (e) {}
    return false;
}
function _openRoScopeModal(action) {
    if (!(window.KM && window.KM.scopeModal && typeof window.KM.scopeModal.open === 'function')) {
        // A concrete scope on the toolbar is still enough to run without the picker. Only when there is NOT one
        // does this become a refusal -- and then it is a stated refusal, never a dropped click.
        var pre = (typeof _roScopeModalPrefill_ === 'function') ? _roScopeModalPrefill_() : null;
        var concrete = !!(pre && pre.country && pre.marketplaceId);
        if (concrete && action === 'aiplan' && typeof handleRequestOrderAiPlan === 'function') return handleRequestOrderAiPlan();
        if (concrete && action === 'recalc' && typeof recalcOrderPlanningGapCurrentScope === 'function') return recalcOrderPlanningGapCurrentScope();
        return _roScopeModalUnavailable_(action);
    }
    // F1-7N-FB-4E-R4B-R3 §4 - the guard above asks whether open() EXISTS. It did, and it threw on its first
    // statement for five days (scope-select-modal.js lost its own state declarations in F1-7N-FB-4C). A throw
    // inside an inline onclick is swallowed by the browser, so "the module is loaded" was silently standing in
    // for "the click did something". They are separate facts now, and a throw is a stated refusal.
    try {
    window.KM.scopeModal.open({
        title: action === 'aiplan' ? 'AI Plan — Order Planning' : 'Recalculate Current Scope — Order Planning',
        subtitle: action === 'aiplan' ? 'Select the scope for AI Plan' : 'Select the scope to recalculate',
        confirmLabel: action === 'aiplan' ? 'Generate AI Plan' : 'Recalculate Scope',
        allowAll: action === 'aiplan',
        prefill: _roScopeModalPrefill_(),
        onCancel: function () {
            _roAiSupportNotice_('info', action === 'aiplan' ? 'AI Plan' : 'Recalculate Current Scope', 'Scope selection was cancelled. Nothing was run and nothing was changed.');
        },
        onConfirm: function (scope) {
            if (action === 'aiplan') {
                if (typeof handleRequestOrderAiPlan === 'function') handleRequestOrderAiPlan(scope);
            } else {
                // EXISTING CURRENT_SCOPE gap job (LIVE10 contract). No new route; server expands sub-company scope.
                if (typeof handleRecalcAllOrderPlanningGap === 'function') {
                    handleRecalcAllOrderPlanningGap({ mode: 'CURRENT_SCOPE', company: scope.company, country: scope.country, marketplace: scope.marketplace });
                }
            }
        }
    });
    } catch (e) {
        return _roAiSupportNotice_('bad', action === 'aiplan' ? 'AI Plan' : 'Recalculate Current Scope',
            'The scope selector could not be opened, so nothing was started. Nothing was run and nothing was changed. ('
            + String((e && e.message) || e) + ') Reload the page; if it repeats, assets/js/utils/scope-select-modal.js '
            + 'is missing or failed to load.');
    }
    return true;
}
function _roBindAiSupportGlobal() {
    if (_roAiSupportBound) return;
    document.addEventListener('click', function (ev) {
        var e = _roAiEls();
        if (!e.list || e.list.hidden) return;
        if (ev.target && ev.target.closest && ev.target.closest('#roAiSupportMenu')) return;
        _roAiClose(false);
    });
    document.addEventListener('keydown', function (ev) {
        var e = _roAiEls();
        if (!e.list || e.list.hidden) return;
        var items = _roAiItems(); if (!items.length) return;
        var idx = items.indexOf(document.activeElement);
        if (ev.key === 'Escape') { ev.preventDefault(); _roAiClose(true); }
        else if (ev.key === 'ArrowDown') { ev.preventDefault(); (items[(idx + 1) % items.length] || items[0]).focus(); }
        else if (ev.key === 'ArrowUp') { ev.preventDefault(); (items[(idx - 1 + items.length) % items.length] || items[items.length - 1]).focus(); }
        else if (ev.key === 'Home') { ev.preventDefault(); items[0].focus(); }
        else if (ev.key === 'End') { ev.preventDefault(); items[items.length - 1].focus(); }
        else if (ev.key === 'Tab') { _roAiClose(false); }
    });
    _roAiSupportBound = true;
}
window.toggleRoAiSupportMenu = toggleRoAiSupportMenu;
window.runRoAiSupport = runRoAiSupport;
window._roAiSupportNotice_ = _roAiSupportNotice_;               // R4B-R1 §3 visible-outcome channel
window._roClearAiSupportNotice_ = _roClearAiSupportNotice_;
window._roAiSupportTriggerBusy_ = _roAiSupportTriggerBusy_;
window._roAiSupportTriggerIdle_ = _roAiSupportTriggerIdle_;

// LIVE4 §6 — manual Cancel (Order Planning): ONE backend cancel write for the active runId; stop the poller; the
// shared runJob poller then refreshes the materialized READ and resets the button (never browser-only, no reload).
function handleCancelOrderPlanningGapJob() {
  if (!_roRecalcAllBusy || _roCancelRequested) return;
  var c = _roCancelBtn_(); if (c) c.disabled = true;
  _roCancelRequested = true;
  try { console.info('[GapJob] CANCEL_REQUEST ORDER_PLANNING run=' + _roActiveRunId); } catch (e) {}
  if (window.KM && window.KM.DB && typeof window.KM.DB.cancelOrderPlanningGapJob === 'function') {
    try { window.KM.DB.cancelOrderPlanningGapJob(_roActiveRunId); } catch (e) {}   // exactly ONE cancel write
  }
}
window.handleCancelOrderPlanningGapJob = handleCancelOrderPlanningGapJob;

// §5/§12 — truthful terminal message (shared contract with Inventory). STALLED / POLL_TIMEOUT = "could not be
// confirmed" (recoverable, NO auto retry); any other non-DONE state = a genuine failure. Button returns to idle.
function _roGapJobFailMsg_(product, st) {
  var gr = (window.KM && window.KM.gapRecalc), status = (st && st.status) || 'unknown';
  if (gr && typeof gr.isUnconfirmedJob === 'function' && gr.isUnconfirmedJob(status)) {
    return product + ' calculation status could not be confirmed. Check the latest data before retrying (no automatic retry was issued).';
  }
  var why = (st && st.lastError) ? (' — ' + st.lastError) : '';
  return product + ' recalculation failed (status: ' + status + ')' + why + '.\nNo automatic retry was issued; check the latest data.';
}
window._roGapJobFailMsg_ = _roGapJobFailMsg_;

// §13 mount/reload recovery — resume READ-ONLY polling if a backend Order Planning job is already PENDING/RUNNING.
function _roResumeGapJobOnMount_() {
  var gr = (window.KM && window.KM.gapRecalc), db = (window.KM && window.KM.DB);
  if (!gr || typeof gr.resumeIfRunning !== 'function' || !db || typeof db.getGapJobStatus !== 'function') return;
  var btn = _roRecalcBtn_();
  var label = (btn && btn.dataset && btn.dataset.idleLabel) ? btn.dataset.idleLabel : (btn ? btn.textContent : 'Recalculate All Sites');
  if (btn && btn.dataset) btn.dataset.idleLabel = label;
  function setBtn(txt, disabled) {
    if (btn) { btn.disabled = !!disabled; btn.textContent = txt; }
    // R4B-R1 §3 - same reason as the manual path: ro-recalc-all-btn is inside the AI Support panel.
    if (disabled) _roAiSupportTriggerBusy_('recalc', txt); else _roAiSupportTriggerIdle_('recalc');
  }
  function resReset() { _roRecalcAllBusy = false; _roActiveRunId = null; _roShowCancel_(false); setBtn(label, false); _roAiSupportTriggerIdle_('recalc'); }
  _roCancelRequested = false;
  // R13 §4: a job MAY be running (the transport's start-owned liveness marker) -> not ready until the status read says otherwise.
  var _chkPrev = _opGapRunSnapshot_(), _checking = false;
  if (typeof gr.mayHaveActiveJob === 'function' && gr.mayHaveActiveJob('ORDER_PLANNING') && _opGapRun_.phase !== 'RUNNING') { _checking = true; _opGapRunSet_('CHECKING', 'CHECKING'); }
  return gr.resumeIfRunning(function () { return db.getGapJobStatus('ORDER_PLANNING'); }, {
    product: 'ORDER_PLANNING',   // S4-R3 §7 — no known active job, no status read
    refresh: function () { _opGapRunOnTerminalRefresh_(); if (typeof refreshOrderPlanningGapAfterRecalc_ === 'function') return refreshOrderPlanningGapAfterRecalc_(); },
    isCancelled: function () { return _roCancelRequested; },
    ui: {
      resume: function (st) { _roRecalcAllBusy = true; if (st && st.runId) _roActiveRunId = st.runId; _opGapRunSet_('RUNNING', 'IN_FLIGHT', st); },
      progress: function (st) { if (!(st && st.status)) return; _opGapRunOnProgress_(st); if (st && st.runId) _roActiveRunId = st.runId; var n = (st && st.scopesProcessed != null) ? st.scopesProcessed : 0, m = (st && st.scopesTotal != null) ? st.scopesTotal : 0; setBtn((st && st.recovering ? 'Recovering… ' : 'Calculating… ') + n + ' / ' + m, true); _roShowCancel_(true); },
      refreshing: function () { _roShowCancel_(false); setBtn('Refreshing…', true); },
      done: function () { _roShowCancel_(false); setBtn('Completed', true); if (typeof setTimeout === 'function') setTimeout(resReset, 1500); else resReset(); },
      cancelled: function () { _roShowCancel_(false); setBtn('Cancelled — results preserved', true); if (typeof setTimeout === 'function') setTimeout(resReset, 1500); else resReset(); },
      // §5 a resumed job that ends non-DONE (stalled/failed) must NOT leave the button stuck at Calculating.
      failed: function (st) { _opGapRunSet_('FAILED', _opGapRunFailCode_(st), st); resReset(); if (st && st.status && st.status !== 'DONE') { try { console.warn(_roGapJobFailMsg_('Order Planning', st)); } catch (e) {} } }
    }
  }).then(function (res) {
    // R13 §4: the mount check answered without any callback (NONE / a terminal state / a lifecycle-less leftover).
    if (_checking && _opGapRun_.phase === 'CHECKING') {
      var s = res && res.status;
      if (s === 'NONE') _opGapRunRestore_(_chkPrev);   // no job: the page is where it was (a recorded failed run stays recorded)
      else if (s === 'CANCELLED') _opGapRunSet_('CANCELLED', 'CANCELLED_PARTIAL', res);
      else if (s === 'FAILED' || s === 'ERROR' || s === 'BLOCKED' || s === 'STALLED') _opGapRunSet_('FAILED', 'FAILED', res);
      else _opGapRunSet_('FAILED', 'UNKNOWN_STATUS', res);
    }
    return res;
  });
}
window._roResumeGapJobOnMount_ = _roResumeGapJobOnMount_;
// Newest calculated_at among the loaded materialized OP rows (server 'YYYY-MM-DD HH:MM:SS' → lexical compare).
function _roMaxCalculatedAt_() {
  var by = (typeof _opMatCache !== 'undefined' && _opMatCache && _opMatCache.bySku) || {}; var mx = '';
  for (var k in by) { if (Object.prototype.hasOwnProperty.call(by, k)) { var c = by[k] && by[k].calculated_at ? String(by[k].calculated_at) : ''; if (c > mx) mx = c; } }
  return mx;
}

function setRequestOrderShowMode(mode) {
  requestOrderState.showMode = mode;
  requestOrderState.page = 1;
  renderRequestOrderTable();
}

// ---- Pagination controls (Part 1) ----
function _roRenderPagination(totalRows, totalPages, startIdx, pageCount) {
  const el = document.getElementById('ro-pagination');
  if (!el) return;
  if (!totalRows) { el.innerHTML = ''; return; }
  const page = requestOrderState.page;
  const from = totalRows ? startIdx + 1 : 0;
  const to = startIdx + pageCount;
  // Shared .km-table-footer layout (matches FC Summary): Showing left, controls right.
  el.innerHTML =
    '<div class="km-table-footer__left">Showing ' + from + '-' + to + ' of ' + totalRows + ' rows</div>' +
    '<div class="km-table-footer__right">' +
      '<button type="button" class="km-page-btn" ' + (page <= 1 ? 'disabled' : '') + ' onclick="roPrevPage()">‹ Previous</button>' +
      '<span class="km-page-info">Page ' + page + ' / ' + totalPages + '</span>' +
      '<button type="button" class="km-page-btn" ' + (page >= totalPages ? 'disabled' : '') + ' onclick="roNextPage()">Next ›</button>' +
    '</div>';
}
function roPrevPage() {
  if (requestOrderState.page > 1) { requestOrderState.page--; renderRequestOrderTable(); }
}
function roNextPage() {
  requestOrderState.page++;   // clamped inside renderRequestOrderTable
  renderRequestOrderTable();
}

// Shared filter pipeline (Request Order Mapping v1). Applied identically by the table render and
// Send Request so the filtered set is always consistent.
//   • Category tab   — sku_details.category (Part 2)
//   • Country / Marketplace — OR semantics (Part 1): neither → all; one → that one; both → country OR marketplace
//   • Risk           — placeholder filter (no-op until the risk engine exists)
//   • SKU            — keyword contains-match
function _applyRequestOrderFilters(data) {
  let out = data || [];
  const f = requestOrderState.filters;

  if (requestOrderState.categoryTab && requestOrderState.categoryTab !== 'All') {
    out = out.filter(item => item.category === requestOrderState.categoryTab);
  }

  // AND across dimensions (2026-07-22 fix — was OR): a row must satisfy EVERY active filter.
  // An empty selection ("All" / blank) means that dimension is unconstrained.
  const cf = f.country || [];
  if (cf.length) out = out.filter(item => cf.includes(item.country));

  // Marketplace filter (B3): the selection holds display-group keys; resolve them to the underlying
  // marketplace_id SET and keep rows whose marketplace_id is in that set (canonical identity — the
  // "Amazon" display string is never the relational key). Demo rows (no id / no groups) fall back to
  // matching the display string.
  const mf = f.marketplace || [];
  if (mf.length) {
    const idset = _roSelectedMarketplaceIdSet();
    if (idset) out = out.filter(item => idset[_roMarketplaceKey(item)]);
    else out = out.filter(item => mf.includes(item.marketplace));
  }

  const rf = f.risk || [];
  if (rf.length) out = out.filter(item => rf.includes(item.risk));

  if (f.sku) {
    const kw = String(f.sku).toLowerCase();
    out = out.filter(item => String(item.sku || '').toLowerCase().includes(kw));
  }
  return out;
}

// Mock/demo rows only (never a live-DB placeholder row): the legacy shortage-derived Suggest Order text, unchanged from the
// inline code it replaces (R11 §2.1 moved it here so the first render and the repaint share one owner, _opSuggestDisplay_).
function _roLegacyDemoSuggestText_(item) {
  const t1Order = item.shortageM1 < 0 ? Math.ceil(Math.abs(item.shortageM1) / item.boxSize) * item.boxSize : 0;
  const t2Order = item.shortageM2 < 0 ? Math.ceil(Math.abs(item.shortageM2) / item.boxSize) * item.boxSize : 0;
  const t3Order = item.shortageM3 < 0 ? Math.ceil(Math.abs(item.shortageM3) / item.boxSize) * item.boxSize : 0;
  const totalSuggestedOrder = t1Order + t2Order + t3Order;
  return totalSuggestedOrder > 0 ? totalSuggestedOrder.toLocaleString() : '0';
}

function renderRequestOrderTable() {
  // F1-7M-UX explicit-Search gate (SINGLE centralized gate): normal Order Planning result rows are shown ONLY after
  // the user presses Search. Before that — initial mount, or after a Country/Marketplace/Clear scope change — render a
  // NEUTRAL pre-search state. This is PRE_SEARCH, deliberately distinct from EMPTY / "No Data" / Demo / disconnected /
  // error. Because the gate lives here, async arrivals (first-layer composer, gap/recommendation callbacks, post-write
  // refresh) can NEVER expose rows before Search. Filters, Category chips/counts and alert/notification hooks are
  // populated by _roRenderAll (not here), so they stay visible regardless of searched.
  if (!requestOrderState.searched) {
    var psFixed = document.getElementById('ro-fixed-body');
    var psScroll = document.getElementById('ro-scroll-body');
    _roClearTableBodies_(psFixed, psScroll, '<div class="ro-empty-state ro-presearch-state">Select filters and press Search to view results.</div>');   // R15 §2: held clear
    if (typeof _roRenderPagination === 'function') _roRenderPagination(0, 1, 0, 0);
    return;
  }
  // 如果沒有數據，顯示提示訊息 — F1-7N-FA-3C-R6B1: state-aware. Only claim a DB disconnect when the DB is genuinely
  // unavailable (!_roUseDb) — NEVER for a transient remount race, an in-flight load, or a legitimate empty result.
  if (!requestOrderState.data || requestOrderState.data.length === 0) {
    const fixedBody = document.getElementById('ro-fixed-body');
    const scrollBody = document.getElementById('ro-scroll-body');
    var _emptyMsg;
    // F1-7N-FA-3C-R6B2 — IDLE is a TRANSIENT pre-load state (mount has not yet flipped the status); treat it like LOADING
    // so a render that lands in the remount gap NEVER shows a settled "connect DB" / "no results" message. The disconnect
    // message is reserved for a GENUINE unavailability (!_roUseDb — audited stable across remount, never a transient flip).
    if (_roBaseDataStatus === 'LOADING' || _roBaseDataStatus === 'IDLE') { _emptyMsg = '<div class="ro-empty-state ro-loading-state">Loading Request Order data…</div>'; _roLastEmptyReason = 'LOADING'; }
    else if (!_roUseDb()) {
      // F1-7N-FA-3C-R6C — only claim a DB disconnect on a GENUINE provider failure (KM.dbProvider state ERROR:
      // unconfigured / explicit mock). If the shared provider is READY but _roUseDb() is momentarily false (a transient),
      // show loading, never a false "Connect the Operation DB". The R6C root cause (scoped-cache poisoning that coerced
      // the source to 'mock') is fixed at the provider, so a READY provider now keeps _roUseDb() true across navigation.
      var _prov = (typeof window !== 'undefined' && window.KM && window.KM.dbProvider && typeof window.KM.dbProvider.state === 'function') ? window.KM.dbProvider.state() : 'ERROR';
      if (_prov === 'ERROR') { _emptyMsg = '<div class="ro-empty-state">No Request Order data available. Connect the Operation DB or enable Demo Data to view rows.</div>'; _roLastEmptyReason = 'DB_UNAVAILABLE'; }
      else { _emptyMsg = '<div class="ro-empty-state ro-loading-state">Loading Request Order data…</div>'; _roLastEmptyReason = 'PROVIDER_TRANSIENT'; }
    }
    else if (_roBaseDataStatus === 'ERROR') { _emptyMsg = '<div class="ro-empty-state ro-error-state">Could not load Request Order data. <button type="button" class="ro-alloc-retry" onclick="initRequestOrderSection()">Retry</button></div>'; _roLastEmptyReason = 'ERROR'; }
    else { _emptyMsg = '<div class="ro-empty-state">No results for the current scope. Adjust filters and press Search.</div>'; _roLastEmptyReason = 'EMPTY_SCOPE'; }
    if (fixedBody && scrollBody) _roClearTableBodies_(fixedBody, scrollBody, _emptyMsg);   // R15 §2: held clear (data-empty / loading / DB / error)
    return;
  }

  let filteredData = _applyRequestOrderFilters(requestOrderState.data);

  // Show filter (Part 1): Confirmed / Pending filter rows by their site-confirmation state;
  // All / All Request show everything. No calculation — purely a view filter over confirmedSites.
  if (requestOrderState.showMode === 'confirmed') {
    filteredData = filteredData.filter(_roIsRowConfirmed);
  } else if (requestOrderState.showMode === 'pending') {
    filteredData = filteredData.filter(item => !_roIsRowConfirmed(item));
  }

  // Sort a display copy before pagination; source rows and Send Request ordering stay untouched.
  filteredData = filteredData.slice().sort(function (a, b) {
    return String(a.sku == null ? '' : a.sku).localeCompare(String(b.sku == null ? '' : b.sku), 'en', { numeric: true, sensitivity: 'base' });
  });
  
  const fixedBody = document.getElementById('ro-fixed-body');
  const scrollBody = document.getElementById('ro-scroll-body');

  if (!fixedBody || !scrollBody) return;

  // Expanded-row reconciliation (2026-07-22): if the expanded SKU is no longer in the filtered
  // result, close it so a stale detail card from a previous SKU can never linger.
  if (requestOrderState.expandedRowKey &&
      !filteredData.some(function (it) { return _roRowKey(it) === requestOrderState.expandedRowKey; })) {
    requestOrderState.expandedRowKey = null;
  }

  // Filtered-empty state: source data exists but the active filters exclude every row.
  if (!filteredData.length) {
    _roClearTableBodies_(fixedBody, scrollBody, '<div class="ro-empty-state">No matching SKUs</div>');   // R15 §2: held clear
    _roRenderPagination(0, 1, 0, 0);
    return;
  }

  // ---- Pagination (Part 1): slice AFTER all filtering. Never render every row at once. ----
  const totalRows = filteredData.length;
  const pageSize = requestOrderState.pageSize || 25;
  const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
  if (requestOrderState.page > totalPages) requestOrderState.page = totalPages;
  if (requestOrderState.page < 1) requestOrderState.page = 1;
  const startIdx = (requestOrderState.page - 1) * pageSize;
  const pageData = filteredData.slice(startIdx, startIdx + pageSize);
  _roRenderPagination(totalRows, totalPages, startIdx, pageData.length);

  var _roTyped = _roHoldTypedAllocInput_();   // R14 §4: hold the focused Order Allocation input BEFORE its DOM is replaced
  try {   // R15 §2: the hold is always released, even if a row fails to render
  fixedBody.innerHTML = pageData.map(item => {
    const rowKey = _roRowKey(item);
    const isExpanded = requestOrderState.expandedRowKey === rowKey;
    const toggleCall = `toggleRequestOrderSkuExpand('${_roJs(item.sku)}','${_roJs(item.country)}','${_roJs(item.marketplace)}','${_roJs(item.company)}')`;
    const panelId = _roPanelId(rowKey);
    return `
    <div class="ro-fixed-wrapper" data-rowkey="${_roEsc(rowKey)}">
      <div class="fixed-row ${isExpanded ? 'is-expanded' : ''}" data-rowkey="${_roEsc(rowKey)}" role="row">
        <span class="ro-sku-expand-toggle ${isExpanded ? 'is-expanded' : ''}"
              role="button" tabindex="0"
              aria-expanded="${isExpanded ? 'true' : 'false'}" aria-controls="${panelId}"
              aria-label="Toggle detail for ${_roAttr(item.sku)}"
              onclick="${toggleCall}"
              onkeydown="if(event.key==='Enter'||event.key===' '||event.key==='Spacebar'){event.preventDefault();${toggleCall};}">
          ${isExpanded ? '▼' : '▸'}
        </span>
        ${item.sku}
      </div>
      ${isExpanded ? `
        <div class="ro-fixed-expand-spacer">
          <div class="ro-fixed-expand-actions">
            <button class="btn btn-secondary ro-btn-edit-target" onclick="handleEditTargetPct('${_roJs(item.sku)}','${_roJs(item.country)}','${_roJs(item.marketplace)}')">Edit Target %</button>
            <button class="btn btn-primary ro-btn-update-fc" onclick="handleFcUpdate('${_roJs(item.sku)}','${_roJs(item.country)}','${_roJs(item.marketplace)}')">FC Update</button>
          </div>
        </div>
      ` : ''}
    </div>
  `;
  }).join('');
  
  scrollBody.innerHTML = pageData.map(item => {
    const isPh = item._dbPlaceholder;

    // Suggested Order = calc placeholder. Only mock/demo rows carry a shortage-derived number;
    // live-DB (placeholder) rows show "--" until the calculation engine exists (Mapping v1).
    // F1-4B-FM5-R4UI-R5 §6A — the top Suggest Order is the MATERIALIZED actionable total from order_planning_gap:
    // t1 + t2 + t3 suggested (T1–T3 are the writable/actionable tiers; T4 is visibility-only, excluded from this
    // total). Read from the materialized cache when it exists (valid 0 → "0"); otherwise the legacy shortage-derived
    // placeholder. No blind T1–T4 sum, no client gap formula.
    // R11 §2.1: ONE owner (_opSuggestDisplay_) for the first render AND the in-place repaint, so both say the same thing.
    var _sd = _opSuggestDisplay_(item), suggestDisplay = _sd.text;

    const riskVal = item.risk == null ? '' : item.risk;
    const rowKey = _roRowKey(item);
    const isExpanded = requestOrderState.expandedRowKey === rowKey;

    return `
      <div class="ro-row-wrapper" data-rowkey="${_roEsc(rowKey)}" data-ro-sku="${_roEsc(item.sku)}">
        <div class="scroll-row" role="row">
          <!-- Risk 欄位 (placeholder until risk engine) -->
          <div class="scroll-cell scroll-cell--risk" data-risk="${riskVal}">${_roFmt(item.risk)}</div>
          <!-- Country 欄位 -->
          <div class="scroll-cell scroll-cell--country">${_roFmt(item.country)}</div>
          <!-- Marketplace 欄位 -->
          <div class="scroll-cell scroll-cell--marketplace">${_roFmt(item.marketplace)}</div>
          <!-- Upcoming FC 欄位 (2個) — Basic(T3) 起始群組邊界 -->
          <div class="scroll-cell ro-group-start">${_roFmt(item.basicFcT3)}</div>
          <div class="scroll-cell">${item.specialEventsFc == null ? '--' : (item.specialEventsFc > 0 ? item.specialEventsFc.toLocaleString() : '-')}</div>
          <!-- Inventory & Ongoing 欄位 (4個) — Site Stock 起始群組邊界；Site Stock 與 3rd Party 永遠分開顯示.
               (2026-07-24 cleanup) Site Stock shows the canonical quantity ONLY — Aging/DOS removed from
               Request Order; that concern lives on the Inventory Replenishment / 貨物庫存表 page. -->
          <div class="scroll-cell ro-group-start" data-ro-site-stock="${_roEsc(_roOverseasKey_(item))}">${_roSiteInventoryCell_(item)}</div>
          <div class="scroll-cell" data-overseas-allocation>${_roOverseasCell_(item)}</div>
          <div class="scroll-cell" data-ro-factory-stock title="Factory stock allocated to this site (reference stock, not this calculation's applied credit)">${_roFactoryStockText_(item)}</div>
          <div class="scroll-cell" data-ongoing-allocation>${_roOngoingCellHtml(item)}</div>
          <!-- Coverage & Time 欄位 (2個): Remaining 起始群組邊界 (placeholder) / Lead Time (supplier_price_list) -->
          <div class="scroll-cell ro-group-start">${_roFmt(item.remaining)}</div>
          <div class="scroll-cell">${_roFmt(item.leadTime)}</div>
          <!-- Shortage 欄位 (3個) - 隱藏但保有篩選功能 -->
          <div class="scroll-cell" style="display:none;">${item.shortageM1 < 0 ? Math.abs(item.shortageM1).toFixed(0) : '0'}</div>
          <div class="scroll-cell" style="display:none;">${item.shortageM2 < 0 ? Math.abs(item.shortageM2).toFixed(0) : '0'}</div>
          <div class="scroll-cell" style="display:none;">${item.shortageM3 < 0 ? Math.abs(item.shortageM3).toFixed(0) : '0'}</div>
          <!-- Decision 欄位 (1個): Suggest Order 起始群組邊界 (Lead Time | Suggest Order); calc placeholder -->
          <div class="scroll-cell ro-request-order-cell ro-group-start">
            <span class="ro-request-order-value" data-ro-suggest="${_sd.state}"${_sd.provisional ? ' data-ro-provisional="' + _roEsc(_sd.provisional.code) + '" title="' + _roEsc(_sd.provisional.note) + '"' : ''}>${suggestDisplay}</span>
            <span class="ro-request-order-icon" title="Toggle detail" aria-hidden="true">⚙</span>
          </div>
          <div class="scroll-cell ro-ai-plan-cell ro-group-start" data-ro-ai-plan>${_roAiPlanCell_(item)}</div>
        </div>
        ${isExpanded ? renderExpandPanel(item) : ''}
      </div>
    `;
  }).join('');
  } finally {
  _roRestoreTypedAllocInput_(_roTyped);   // R14 §4: the operator's in-progress Order Qty / Note text and focus survive the redraw
  try { syncExpandPanelHeights(); } catch (e) {}   // REV22 B: the new panel element is watched (or the watcher released)
  }
  _roAutoOverseasAllocation_(pageData);
}
// R15 §2 (R14 release gate) - EVERY programmatic clear of the table is held, not only the with-rows replacement. The pre-search,
// filtered-empty, data-empty / loading / DB-unavailable and load-error branches of renderRequestOrderTable used to set innerHTML
// directly: removing the focused Order Qty input fired its change event, which committed and SAVED a value the operator never
// committed. Now the focused allocation input is held before the bodies are cleared (its change / blur during the clear is the
// redraw, not the operator), and released afterwards. With no row left on screen the typed quantity stays only in that row's own
// edit state (company / country / marketplace / SKU / tier / month); it is shown again when the row comes back and is saved only
// when the operator leaves that field. In-memory only: nothing survives a reload or a new tab.
function _roClearTableBodies_(fixedBody, scrollBody, scrollHtml) {
  var h = _roHoldTypedAllocInput_();
  try {
    if (fixedBody) fixedBody.innerHTML = '';
    if (scrollBody) scrollBody.innerHTML = scrollHtml;
  } finally { _roRestoreTypedAllocInput_(h); }
  if (typeof _roWatchOpenPanel_ === 'function') _roWatchOpenPanel_(null);   // REV22 B: no panel on screen - release the watcher
}

// Second-layer expand panel — Request Order Mapping v2 (Part 9). Clean v1 structure that works for
// ALL rows (DB or demo): four right-side detail panels. Real data is pulled where a source exists
// (Basic FC ← fc_regular_forecast; Upcoming Events ← fc_special_events); everything not yet sourced
// shows "--". NO formula (Recommendation Summary is structure only). Site Stock / 3rd Party are
// intentionally NOT duplicated here (they live in the main table).
function renderExpandPanel(item) {
  var sku = item.sku, country = item.country || '', marketplace = item.marketplace || '';
  var DB = (window.KM && window.KM.DB) || {};

  // fc_regular_forecast rows for this SKU + country + marketplace (one per year).
  var fcRows = ((DB.getFcRegularForecast && DB.getFcRegularForecast()) || []).filter(_roNewListingFc_).filter(function(r) {
    return _roUpper(r.sku) === _roUpper(sku) &&
      (!r.country || !country || _roUpper(r.country) === _roUpper(country)) &&
      (!r.marketplace || !marketplace || _roLower(r.marketplace) === _roLower(marketplace));
  });
  function fcForMonth(mo) {
    var row = fcRows.filter(function(r) { return String(r.year) === String(mo.year); })[0] || fcRows[0];
    if (!row) return null;
    var v = parseFloat(row[mo.key]);
    return isNaN(v) ? null : v;
  }

  // Upcoming Events ← fc_special_events (canonical Special FC). Scope = COMPANY + country + marketplace
  // + sku (company added 2026-07-22 so KM never reads ResUS events for a shared SKU). Only valid,
  // non-deleted events. NO campaigns duplicate table, no regular-FC substitute, no fabricated 0.
  var company = item.company || '';
  // Scoped, active special events for this row. Bucketing is by PREPARATION-DATE month (Event Start − 30
  // days), the canonical monthly rule (SUPPLY_PLANNING_CALCULATION_RULES) — NOT the stored event_month.
  var scopedEvents = _roScopedActiveEvents({ sku: sku, company: company, country: country, marketplace: marketplace });
  var l2 = _roL2Gate_();

  var past3 = _roPastMonths(3);
  // R10 P1-A: every Order Planning tier month in this panel comes from the canonical cycle (D-1, Asia/Taipei), not "after today".
  var opTiers = _roOpTierMonths_(4);
  var next3 = opTiers.slice(0, 3);

  // This month's preparation (order-planning R3, Owner 2026-10-27): the events whose PREPARATION month is the current month,
  // which the N+1..N+3 window below never shows. DISPLAY ONLY - not added to Basic FC (T3), the forward totals, the gap or
  // Send Request; no quantity here is summed into anything.
  var thisMo = _roMonthWindow(0, 1)[0], thisEvs = _roEventsForPrepMonth(scopedEvents, thisMo);
  var tmRows = thisEvs.length ? thisEvs.map(function (ev) {
    return '<tr><td>' + _roEsc(ev.name) + '</td><td>' + _roEsc(ev.start || '—') + '</td><td>' + _roEsc(ev.prep || '—') + '</td><td>' + (ev.qty > 0 ? ev.qty.toLocaleString() : '—') + '</td></tr>';
  }).join('') : '<tr><td colspan="4" class="ro-expand-empty ro-this-month-empty">' + (l2.ready ? 'No event prepares this month.' : _roEsc(l2.word)) + '</td></tr>';

  // Block 1 — Past Achievement (FC Qty real when available; Actual/Sessions/USP/Rate not sourced → "--").
  var p1Rows = past3.map(function(mo) {
    return '<tr><td>' + mo.label + '</td><td>--</td><td>' + _roFmt(fcForMonth(mo)) + '</td><td>--</td><td>--</td><td>--</td></tr>';
  }).join('');

  // Block 2 — Forward Forecast MATRIX (B2, 2026-07-24): ONE table with grouped headers (Base FC vs
  // Special FC). Same month shown once (Month + Base cells span the month's event rows via rowspan, so
  // demand is never duplicated). Base FC = FC Qty + Target %; Special FC = Event / Event Date / Prep Date
  // / FC Qty and is ALWAYS 100% (never × Target%, never summed into Base). No special event that month →
  // the Special region shows "--". Multiple events in a month → one row each (name never lost). Underlying
  // Regular-FC / Special-FC mapping is unchanged; this is display grouping only.
  // R10 P1-C: the months are the cycle's T1-T4 (the same months as the Demand Summary), and a special event sits in its
  // canonical DEMAND month (KMPD: event start month) with KMPD's prep date (start - 45) - never the old start - 30 prep month.
  var ffRows = opTiers.map(function (mo) {
    var fcQty = fcForMonth(mo);
    var baseDisp = (fcQty == null) ? '--' : _roFmt(fcQty);
    var _tp = (fcQty == null) ? null : _roTargetPct(item, mo);
    var tgtDisp = (_tp === null) ? '--' : (_tp + '%');      // null = refused, never rendered as a number
    var evs = _roEventsForDemandMonth(scopedEvents, mo);
    var span = Math.max(1, evs.length);
    var lead = '<td class="ff-month" rowspan="' + span + '">' + _roEsc(mo.label) + '</td>' +
               '<td class="ff-base" rowspan="' + span + '">' + baseDisp + '</td>' +
               '<td class="ff-base ff-base-end" rowspan="' + span + '">' + tgtDisp + '</td>';
    if (!evs.length) {
      return '<tr>' + lead +
        '<td class="ff-special ff-special-start">' + (l2.ready ? '--' : _roEsc(l2.word)) + '</td><td class="ff-special">--</td>' +
        '<td class="ff-special">--</td><td class="ff-special">--</td></tr>';
    }
    return evs.map(function (ev, i) {
      var qtyDisp = (ev.qty > 0) ? ev.qty.toLocaleString() : '—';
      return '<tr>' + (i === 0 ? lead : '') +
        '<td class="ff-special ff-special-start">' + _roEsc(ev.name) + '</td>' +
        '<td class="ff-special">' + _roEsc(ev.start || '—') + '</td>' +
        '<td class="ff-special">' + _roEsc(ev.prep || '—') + '</td>' +
        '<td class="ff-special">' + qtyDisp + '</td></tr>';
    }).join('');
  }).join('');

  // Block 3a — Factory Stock (Factory / Current / Reserved / Available). No Warehouse column (Fix 4):
  // Factory display = warehouses.warehouse_name (join by warehouse_id); fallback warehouse_id, then "--".
  // No country on factory_stock → match by SKU. Available = current − reserved only when reserved present.
  var fsRows = ((DB.getFactoryStock && DB.getFactoryStock()) || []).filter(function(r) { return _roUpper(r.sku) === _roUpper(sku); });
  var whNameById = {};
  ((DB.getWarehouses && DB.getWarehouses()) || []).forEach(function(w) { if (w.warehouseId) whNameById[_roUpper(w.warehouseId)] = w.warehouseName || ''; });
  function _roFactoryName(r) {
    var nm = whNameById[_roUpper(r.warehouseId)];
    return nm || r.warehouseId || '--';
  }
  var factoryStockRows = fsRows.length ? fsRows.map(function(r) {
    var raw = r.raw || {};
    var hasReserved = raw.reserved_stock != null && raw.reserved_stock !== '';
    var reserved = hasReserved ? parseFloat(raw.reserved_stock) : null;
    var available = (hasReserved && !isNaN(reserved)) ? (r.currentStock - reserved) : null;
    return '<tr><td>' + _roFactoryName(r) + '</td><td>' +
      _roFmt(r.currentStock) + '</td><td>' + _roFmt(reserved) + '</td><td>' + _roFmt(available) + '</td></tr>';
  }).join('') : '<tr><td colspan="4" class="ro-expand-empty">' + (l2.ready ? 'No factory stock' : _roEsc(l2.word)) + '</td></tr>';

  // Block 3b — Factory Orders / In Production (Future 3 Months) — REAL purchase_orders ⋈ purchase_order_lines,
  // bucketed by line expected_completion_date (header fallback), cancelled/closure excluded. Current / Next /
  // Month-After-Next completion months. Scheduled = MAX(ordered − completed, 0); Completed = completed_qty.
  var foBySku = _roFactoryOrdersBySku(sku);
  var foMonths = _roMonthWindow(0, 3);
  var factoryOrderRows = foMonths.map(function(mo) {
    var rec = foBySku[_roYmKey(mo)];
    return '<tr><td>' + mo.label + '</td><td>' + (rec ? rec.scheduled.toLocaleString() : '--') + '</td><td>' + (rec ? rec.completed.toLocaleString() : '--') + '</td></tr>';
  }).join('');

  // ===== Block 3 — Recommendation Summary: Demand Summary (T1–T4) + Order Allocation (T1–T3) =====
  function _roYm(mo) { return mo.year + '-' + String(mo.idx + 1).padStart(2, '0'); }
  var edits = requestOrderState.allocEdits[_roAllocKey(item)] || {};
  var box = parseFloat(item.boxSize) || 0;
  var ev = item._engine || null;                 // canonical engine result (demo) — used only for the CMR line
  var firstShort = _roFirstShortageTier(item);
  var next4b = opTiers;   // R10 P1-A: the canonical cycle's T1-T4 (was _roNextMonths(4), "after today")

  // F1-4B-FM3d: when the recommendation workspace is ON, the canonical server monthlyProjection (KMTPP) OWNS the
  // per-tier Gap + Suggested (and the recommendation-aware Demand). These cells render a "…"/existing-authority
  // placeholder synchronously and are patched by _opRecoPatchCanonicalCells when the async READ settles — NO
  // page-side gap/carton/suggested math. When OFF, the legacy demand-only + page-Suggested behavior is verbatim.
  var recoOn = (typeof _opRecoEnabled === 'function') && _opRecoEnabled();
  var recoProj = (recoOn && typeof _opRecoPrimaryProjectionFor === 'function') ? _opRecoPrimaryProjectionFor(item) : null;
  var recoLoading = (recoOn && typeof _opRecoIsLoadingFor === 'function') ? _opRecoIsLoadingFor(item) : false;
  function _roCanonTier(t) { if (!recoProj) return null; for (var ci = 0; ci < recoProj.length; ci++) { if (recoProj[ci].tier === t) return recoProj[ci]; } return null; }

  // A — Demand Summary (T1–T4). Legacy (workspace OFF): Demand = Adjusted Basic FC(month) + Special Event demand
  // (page authority). Canonical (workspace ON): Demand ← monthlyProjection.demandQty and Gap ← remainingGapQty
  // (the ONLY owner of monthly T1–T4 shortage; FM3d §2/§8). Missing month source → "--"/"—" (never a copied T3
  // value, never a fake 0). T1=Month+1 … T4=Month+4 (T4 = planning visibility only, never a Request Bucket).
  function _roDemandForMonth(mo) {
    var fc = fcForMonth(mo);
    var _bp = (fc == null) ? null : _roTargetPct(item, mo);
    var basic = (fc == null || _bp === null) ? null : Math.round(fc * (_bp / 100));
    var evs = _roEventsForDemandMonth(scopedEvents, mo);   // R10 P1-C: KMPD demand month (event start month)
    var special = evs.reduce(function (s, e) { return s + (e.qty > 0 ? e.qty : 0); }, 0);
    if (basic == null && !special) return null;
    return (basic || 0) + special;
  }
  // R10 P1-A: the Demand Summary is a read-only view of ONE calculation, so each tier row carries THAT calculation's own month
  // (label + data-ro-month); only with no projection does it fall back to the current cycle's month. Numbers and month always
  // come from the same stored tier - a T1 number is never drawn under another month.
  // R10 P1-C: Demand is the SAME calculation's demandQty or nothing. The stored order_planning_gap row has no same-run demand,
  // so it reads "—" (unavailable) - the current page FC is never paired with a stored Gap as if they reconciled.
  // F1-4B-FM5-R4UI-R5 §6B — Suggested column from the SAME materialized order_planning_gap tier
  // (t{1..4}_suggested_qty → canonical tier.suggestedOrderQty). All four tiers visible; T4 stays visibility-only
  // (never writable — this is a read-only display column, no input). No client calculation.
  var _dsYm = [0, 1, 2, 3].map(function (i) { var ct0 = _roCanonTier('T' + (i + 1)), pm = ct0 ? _opYmOf_(ct0.month) : null; return pm || _roYm(next4b[i]); });
  function _dsQty(ct, f) { return _opRecoFmtQty(ct ? ct[f] : null, recoLoading); }   // a valid 0 stays 0; missing -> "—"/"…"
  // R12 (merged production): the batch cell keeps data-ro-suggested-tier (ct.suggestedOrderQty IS the period's production batch) and
  // is rendered by ONE owner, _roBatchCellText_ (number / 'covered by T1 batch, carry N' / 'batch model unavailable ...'), as are
  // the use and carry cells. No page-side batch math: every value is the stored / projected ledger.
  var demandRows = ['T1', 'T2', 'T3', 'T4'].map(function (t, i) {
    var mo = recoOn ? (_roMoFromYm_(_dsYm[i]) || next4b[i]) : next4b[i], ct = _roCanonTier(t), dm = ' data-ro-month="' + _roYm(mo) + '"';
    if (recoOn) return '<tr><td data-ro-dsum-label="' + t + '">' + t + ' · ' + mo.label + '</td><td data-ro-demand-tier="' + t + '"' + dm + '>' + _dsQty(ct, 'demandQty') + '</td>' +
      '<td data-ro-gap-tier="' + t + '"' + dm + '>' + _roGapLink_(t, ct ? ct.remainingGapQty : null, recoLoading) + '</td>' +
      '<td data-ro-suggested-tier="' + t + '" data-ro-batch-tier="' + t + '"' + dm + '>' + _roEsc(_roBatchCellText_(recoProj, t, recoLoading)) + '</td>' +
      '<td data-ro-use-tier="' + t + '"' + dm + '>' + _roEsc(_roLedgerCellText_(recoProj, t, 'periodUseQty', recoLoading)) + '</td>' +
      '<td data-ro-carry-tier="' + t + '"' + dm + '>' + _roEsc(_roLedgerCellText_(recoProj, t, 'carryOutQty', recoLoading)) + '</td>' +
      '<td data-ro-timing-tier="' + t + '"' + dm + '>' + _roEsc(_roTimingCellText_(recoProj, t, recoLoading)) + '</td></tr>';
    var d = _roDemandForMonth(mo);
    var legacyStr = (d == null ? '--' : d.toLocaleString());
    if (!recoOn) return '<tr><td>' + t + ' · ' + mo.label + '</td><td>' + legacyStr + '</td></tr>';
  }).join('');
  // R12: "Production batch" (whole cartons made in that period) is not "used this period" (what the period consumes); a 0 batch
  // covered by an earlier batch says so. Help text + the basis note (legacy / not recalculated) sit under the table.
  var demandHead = recoOn ? '<th>Tier · Month</th><th>Demand</th><th>Gap</th><th>Production batch</th><th>Used this period</th><th>Carry →</th><th>Timing</th>' : '<th>Tier · Month</th><th>Demand</th>';
  if (recoOn) demandRows += '<tr><th colspan="3">Total (T1-T3)</th><td data-ro-batch-total>' + _roFmt(_opMatSuggestedTotal_(item)) + '</td><td colspan="3"></td></tr>';
  // REV22 C: the Production-batch help paragraph is removed (the column headers say it; it was also the 2089px width defect).
  var cycleNote = recoOn ? (_opRecoCycleNoteHtml_(item) + _roBasisNoteHtml_(item)) : '';

  // B — Order Allocation (T1–T3 ONLY). Columns exactly: Tier/Month · Suggested · Order Qty · Carton · Note.
  // No visible Recommended column (the engine gap remains in runtime/audit). Order Qty defaults to Suggested;
  // manual partial carton is non-blocking; editing Order Qty never rewrites Suggested.
  var anySuggested = false;
  // A confirmed absent draft supports the existing manual create-on-quantity-edit writer.
  // Loading, unresolved scopes, conflicts and read errors remain locked; suggestions are never saved implicitly.
  var _allocState = (typeof _roDraftUiState_ === 'function') ? _roDraftUiState_(item) : 'MANUAL';
  var _editable = (_allocState === 'DRAFT_LOADED' || _allocState === 'MANUAL' || _allocState === 'NO_SAVED_DRAFT');
  var _dis = _editable ? '' : ' disabled';
  var _stCls = (_allocState === 'DRAFT_LOADING') ? ' is-loading' : ((_allocState === 'DRAFT_CONFLICT' || _allocState === 'DRAFT_LOAD_ERROR') ? ' is-invalid' : '');
  var allocRows = ['T1', 'T2', 'T3'].map(function (t, i) {
    // R10 P1-A: the row's month is the month this tier is WRITTEN and SENT with (_roAllocTierYm_: a persisted draft line's own
    // request_month, else the current cycle) - so the label, data-month, manual create and the Send intent are one month.
    var mo = _roMoFromYm_(_roAllocTierYm_(item, t)) || next3[i];
    var sug = _roTierSuggested(item, i);
    if (sug != null) anySuggested = true;
    var e = edits[t] || {};
    var savedTier = _roCanonicalRowFor_(item, t);
    var tierTerminal = !!(savedTier && /^(submitted|cancelled)$/.test(savedTier.line.line_status));
    var qtyDis = tierTerminal ? ' disabled' : _dis;
    var noteDis = qtyDis || (!(savedTier && savedTier.line.request_month) ? ' disabled' : '');
    // DISPLAY value: a PERSISTED canonical-draft row shows its DB order_qty (reload authority, R4E3-PRE §10);
    // otherwise the frozen effective value. _roEffectiveOrderQty (the Send Request payload owner) is UNCHANGED.
    var eff = _roRowOrderQtyDisplay_(item, i, t, e);
    var qtyVal = ((!_editable && _allocState !== 'HISTORICAL_DRAFT') || _allocState === 'NO_SAVED_DRAFT' && (e.orderQty == null || e.orderQty === '')) ? '' : ((eff == null) ? '' : eff);
    var cb = _roCartonBreak(qtyVal, box);
    // F1-7N-FA-3C-R6B — Note DISPLAY: a touched local edit wins (so typing/clearing is never clobbered by a re-render);
    // otherwise the PERSISTED canonical-draft note (reload authority). Blank local edit ('') deliberately shows blank.
    var noteRaw = (e.note !== undefined) ? String(e.note) : _roRowNoteDisplay_(item, t);
    var note = noteRaw.replace(/"/g, '&quot;');
    // Until a manual quantity is saved, a note alone cannot create a draft.
    var noteVal = (!_editable) ? '' : note;
    var cartonHtml = (_editable) ? _roCartonCellHtml(cb, box) : (_allocState === 'DRAFT_LOADING' ? '<span class="ro-muted">…</span>' : '<span class="ro-muted">--</span>');
    // FM3d: Suggested column ← canonical monthlyProjection.suggestedOrderQty when the workspace is ON (server
    // KMCALC carton owner; NO page-side carton math). Legacy page-Suggested only on the workspace-OFF fallback.
    // R10 P1-A: a stored Suggested is shown here ONLY when the stored tier's month IS this row's month; an older cycle's T1 is
    // never pasted under this cycle's T1 ("—", and the cycle note above says why).
    var _ct = _roCanonTier(t), _ctYm = _ct ? _opYmOf_(_ct.month) : null;
    var sugCell = recoOn
      ? '<td data-ro-suggested-tier="' + t + '" data-ro-month="' + _roYm(mo) + '">' + _roEsc((_ct && (!_ctYm || _ctYm === _roYm(mo))) ? _roBatchCellText_(recoProj, t, recoLoading) : _opRecoFmtQty(null, recoLoading && !_ct)) + '</td>'
      : '<td>' + (sug == null ? '--' : sug.toLocaleString()) + '</td>';
    // R12: the persisted suggestion vs the operator's own quantity, only when they differ ("suggested 40 · yours 50").
    var _vs = _roAllocVsHtml_(savedTier, t);
    return '<tr><td>' + t + ' · ' + mo.label + '</td>' +
      sugCell +
      '<td><input type="number" min="0" step="1" class="ro-alloc-qty' + _stCls + '" value="' + qtyVal + '"' + qtyDis + ' ' +
        'data-sku="' + _roAttr(sku) + '" data-company="' + _roAttr(item.company || '') + '" data-country="' + _roAttr(country) + '" data-marketplace="' + _roAttr(marketplace) + '" ' +
        'data-bucket="' + t + '" data-idx="' + i + '" data-box="' + box + '" data-field="qty" data-month="' + _roYm(mo) + '" onblur="_roAllocCommitUncommitted_(this)" onchange="_roAllocEdit(this)" oninput="_roAllocationInput_(this)">' + _vs + '</td>' +
      '<td class="ro-carton-cell" data-cell="carton">' + cartonHtml + '</td>' +
      '<td><input type="text" class="ro-alloc-note' + _stCls + '" value="' + noteVal + '"' + noteDis + ' ' +
        'data-sku="' + _roAttr(sku) + '" data-company="' + _roAttr(item.company || '') + '" data-country="' + _roAttr(country) + '" ' +
        'data-marketplace="' + _roAttr(marketplace) + '" data-bucket="' + t + '" data-field="note" data-month="' + _roYm(mo) + '" ' +
        'oninput="_roAllocEditNote(this)" onblur="_roAllocNoteFlush(this)" onkeydown="if(event.key===\'Enter\'){event.preventDefault();this.blur();}"></td></tr>';
  }).join('');
  // R6B1 — a compact, non-layout-shifting state banner ROW above the allocation rows for the non-editable states
  // (valid table markup: a colspan row, never a bare <div> between <tr>s).
  var _bannerTxt = (_allocState === 'SUBMITTED') ? ['ro-alloc-state--loading', 'Submitted - this planning request has already been sent.']
    : (_allocState === 'DRAFT_LOADING') ? ['ro-alloc-state--loading', 'Loading saved allocation…']
    : (_allocState === 'HISTORICAL_DRAFT') ? ['ro-alloc-state--loading', 'Previous planning period - read only. Other sites can save in the current period.']
    : (_allocState === 'DRAFT_CONFLICT') ? ['ro-alloc-state--conflict', 'Duplicate active draft — review required.']
    : (_allocState === 'DRAFT_SCOPE_UNRESOLVED') ? ['ro-alloc-state--error', 'Saved allocation was not read: these rows carry no company, so no draft scope could be resolved. Nothing was changed. <button type="button" class="ro-alloc-retry" onclick="_roHydratePersistedDraftsForLoadedScopes_()">Retry</button>']
    : (_allocState === 'DRAFT_LOAD_ERROR') ? ['ro-alloc-state--error', (_roMultiScopeRefusal_ && _roMultiScopeRefusal_.code === 'TOO_MANY_SCOPES')
        ? ('Too many scopes on screen to read saved allocations in one request (' + _roMultiScopeRefusal_.scopeCount + ' of at most ' + _roMultiScopeRefusal_.max + '). Narrow the filter, then retry. <button type="button" class="ro-alloc-retry" onclick="_roHydratePersistedDraftsForLoadedScopes_()">Retry</button>')
        : 'Could not load saved allocation. <button type="button" class="ro-alloc-retry" onclick="_roHydratePersistedDraftsForLoadedScopes_()">Retry</button>']
    : null;
  if (_bannerTxt) allocRows = '<tr class="ro-alloc-state-row ' + _bannerTxt[0] + '"><td colspan="5">' + _bannerTxt[1] + '</td></tr>' + allocRows;
  var firstShortBadge = (firstShort != null)
    ? '<span class="ro-first-shortage-badge">First Shortage: ' + RO_TIER_LABELS[firstShort] + ' · ' + next3[firstShort].label + '</span>'
    : '';
  // F1-4B-FM2B: when the canonical Recommendation Runtime is the active READ path, the "Recommendation —
  // Order Need" subsection below OWNS the recommendation surface — so the generic legacy "No recommendation
  // available." message is suppressed (it must never show alongside canonical lines). When the workspace is
  // OFF (kill switch), the legacy tier Suggested behavior is preserved verbatim.
  var allocEmpty = (anySuggested || _opRecoEnabled()) ? '' : '<div class="ro-rec-empty">No recommendation available.</div>';
  var foHasData = foMonths.some(function (mo) { var rec = foBySku[_roYmKey(mo)]; return rec && (rec.scheduled > 0 || rec.completed > 0); });

  // Second-layer v6 — THREE decision blocks (D): (1) Achievement & Forecast · (2) Factory Supply ·
  // (3) Recommendation Summary. Each block is ONE card with clear internal subsections. Desktop widths
  // 34% / 30% / 36%; tablet: blocks 1–2 side-by-side, block 3 full row; mobile: single column.
  return `
    <div class="ro-sku-expand-panel is-open" id="${_roPanelId(_roRowKey(item))}" role="region" aria-label="Detail for ${_roAttr(item.sku)}" data-rowkey="${_roEsc(_roRowKey(item))}">
      <!-- POST-NIGHT 2026-10-28 phone detail mode (CSS max-width 480px only; hidden on every wider screen): the open panel becomes a
           full-screen detail view with this bar - the row's own two actions (the SAME handlers as the fixed column's buttons, which
           the full-screen view covers) and Close (the SAME toggle the row uses). Desktop and tablet are unchanged. -->
      <div class="ro-expand-mobile-bar" role="toolbar" aria-label="Detail actions">
        <span class="ro-expand-mobile-title">${_roEsc(item.sku)} · ${_roEsc(item.company)} · ${_roEsc(item.country)} ${_roEsc(item.marketplace)}</span>
        <button type="button" class="btn btn-secondary ro-mbar-edit-target" onclick="handleEditTargetPct('${_roJs(item.sku)}','${_roJs(item.country)}','${_roJs(item.marketplace)}')">Edit Target %</button>
        <button type="button" class="btn btn-primary ro-mbar-update-fc" onclick="handleFcUpdate('${_roJs(item.sku)}','${_roJs(item.country)}','${_roJs(item.marketplace)}')">FC Update</button>
        <button type="button" class="btn btn-secondary ro-mbar-close" aria-label="Close detail" onclick="toggleRequestOrderSkuExpand('${_roJs(item.sku)}','${_roJs(item.country)}','${_roJs(item.marketplace)}','${_roJs(item.company)}')">Close</button>
      </div>
      ${_roL2StateNote_(l2)}
      <div class="ro-sku-expand-grid ro-sku-expand-grid--v6">

        <!-- Block 1 · Achievement & Forecast — Historical, then Current-Month Remaining Demand, then Basic FC
             and Special FC STACKED (full card width; no side-by-side subgrid). -->
        <div class="ro-sku-expand-card ro-block ro-block--forecast">
          <div class="ro-expand-card-title">Achievement &amp; Forecast</div>
          <div class="ro-block-sub">
            <div class="ro-subtitle">Historical Performance (Past 3 Months)</div>
            <table class="ro-expand-table"><thead><tr><th>Month</th><th>Achv %</th><th>FC Qty</th><th>Actual</th><th>Sessions</th><th>USP</th></tr></thead><tbody>${p1Rows}</tbody></table>
          </div>
          <div class="ro-block-sub">
            <div class="ro-fc-metric">Current Month Remaining Demand: <strong>${_roEsc(_roCurrentMonthRemainingText_(item, ev))}</strong></div>
            <div class="ro-subtitle">Forward Forecast · Base FC &amp; Special FC (T1–T4)</div>
            <table class="ro-expand-table ro-forward-fc-table">
              <thead>
                <tr>
                  <th rowspan="2" class="ff-month">Month</th>
                  <th colspan="2" class="ff-group ff-group-base">Base FC</th>
                  <th colspan="4" class="ff-group ff-group-special">Special FC</th>
                </tr>
                <tr>
                  <th>FC Qty</th><th class="ff-base-end">Target %</th>
                  <th class="ff-special-start">Event</th><th>Event Date</th><th>Prep Date</th><th>FC Qty</th>
                </tr>
              </thead>
              <tbody>${ffRows}</tbody>
            </table>
          </div>
          <div class="ro-block-sub ro-this-month" data-this-month="${_roEsc(thisMo.label)}">
            <div class="ro-subtitle">This Month · Event Preparation (${_roEsc(thisMo.label)}) <span class="ro-this-month-note">shown only · not in Basic FC, totals or Send Request</span></div>
            <table class="ro-expand-table ro-this-month-table"><thead><tr><th>Event</th><th>Event Date</th><th>Prep Date</th><th>FC Qty</th></tr></thead><tbody>${tmRows}</tbody></table>
          </div>
        </div>

        <!-- Block 2 · Factory Supply -->
        <div class="ro-sku-expand-card ro-block ro-block--supply">
          <div class="ro-expand-card-title">Factory Supply</div>
          <div class="ro-block-sub" data-overseas-allocation-detail>${_roOverseasDetailHtml_(item)}</div>
          <div class="ro-block-sub">
            <div class="ro-subtitle">Factory Inventory</div>
            <table class="ro-expand-table"><thead><tr><th>Factory</th><th>Current Stock</th><th>Reserved</th><th>Available</th></tr></thead><tbody>${factoryStockRows}</tbody></table>
          </div>
          <div class="ro-block-sub" data-ongoing-detail>${_roOngoingDetailHtml_(item)}</div>
        </div>

        <!-- Block 3 · Recommendation Summary — Demand Summary (T1–T4) + Order Allocation (T1–T3) -->
        <div class="ro-sku-expand-card ro-block ro-block--recommend">
          <div class="ro-expand-card-title">Recommendation Summary ${firstShortBadge}</div>
          <div class="ro-block-sub">
            <div class="ro-subtitle">Demand Summary</div>
            <table class="ro-expand-table ro-demand-table" data-ro-dsum="1"><thead><tr>${demandHead}</tr></thead><tbody>${demandRows}</tbody></table>
            ${cycleNote}
          </div>
          <div class="ro-block-sub">
            <div class="ro-subtitle">Order Allocation</div>
            ${allocEmpty}
            ${_roRecoSnapshotHtml_(item)}
            <table class="ro-expand-table ro-rec-table"><thead><tr><th>Tier · Month</th><th>Production batch (suggested)</th><th>Order Qty</th><th>Carton</th><th>Note</th></tr></thead><tbody>${allocRows}</tbody></table>
          </div>
          ${typeof _roOverseasSummaryHtml_ === 'function' ? _roOverseasSummaryHtml_(item) : ''}
          ${_opRecoSubsectionHtml(item)}
          ${typeof _roRecoActionHtml === 'function' ? _roRecoActionHtml(item) : ''}
        </div>
      </div>
    </div>
  `;
}

// Target % for a Basic-FC month: best-available fc_target_rules match → its % (month-specific if the
// rule carries jan_pct..dec_pct), else the rule's target_percentage, else 100 (placeholder). No complex
// priority logic (guardrail). mo = { idx, year }.
// R2B-A2-R5-F2 §3 — Request Order no longer resolves Target Rules itself. What used to be here ignored
// `scope_type` and OR'd scope_id across sku/series/category, so a SERIES rule whose scope_id equalled a SKU
// string matched a SKU request; it honoured `All` for country and marketplace; it treated a blank company as
// a wildcard; and it took the FIRST matching row, so a Category rule could outrank a SKU rule by sitting
// higher in the sheet. The contract is FC_SUMMARY_SPEC §4.1 and the implementation is the canonical
// authority — the same code the Apps Script bundle runs.
//
// Returns a percentage, or NULL when resolution refuses (duplicate business identity, unusable site
// identity, authority not loaded). Callers render '--' for null rather than inventing 100.
function _roTargetRules_() {
  var DB = (window.KM && window.KM.DB) || {};
  var rules = (DB.getFcTargetRules && DB.getFcTargetRules()) || [];
  // the one adapter: this page holds NORMALISED records, the resolver reads raw snake_case rows
  return rules.map(function (r) { return (r && r.raw) ? r.raw : r; });
}
function _roTargetAuthority_() {
  var A = (window.KM && window.KM.core) ? window.KM.core.planningDemand : null;
  return (A && typeof A.resolveTargetRule === 'function') ? A : null;
}
function _roTargetPct(item, mo) {
  var A = _roTargetAuthority_();
  if (!A) return null;
  var res = A.resolveTargetRule(_roTargetRules_(), {
    year: mo.year, company: item.company, country: item.country, marketplace: item.marketplace,
    category: item.category, series: item.series, sku: item.sku, month: (mo.idx + 1)
  });
  return res.targetPct;
}

// Order Allocation local-state helpers (persisted on Send Request; see Part 3).
// R4B-R2 §4 - the local edit key was sku|country|marketplace and collided across companies for exactly the
// same reason the canonical draft map did. It is now the SAME site identity, from the same owner, so an
// in-memory edit and its persisted draft can never disagree about which row they belong to.
// R14 §4 - A REDRAW NEVER TAKES THE OPERATOR'S TYPING AWAY, AND NEVER SAVES IT. A late read-back / gap re-read / repaint rebuilds
// the whole table (renderRequestOrderTable), which replaced the Order Qty input the operator was still typing in (no change event
// yet): the screen then showed the persisted value while the edit state got the typed one, and the browser's change event fired
// by removing the focused input committed - and saved - a value the operator never committed. Now the focused allocation input is
// HELD before the rebuild: while it is held, a change event from it is NOT a commit (nothing written, edit state unchanged); after
// the rebuild the SAME row (company + country + marketplace + sku + tier + field + month) gets the typed text back, the focus and the
// caret. Only text the operator changed is carried (value !== the rendered value); a row that is no longer on screen gets nothing
// (another scope / SKU never receives it). The commit stays the operator's own change / blur / Enter, through the unchanged
// _roAllocEdit save path. Notes already live in the edit state on every keystroke; they get their focus back the same way.
var _roTypedHold_ = null;
function _roHoldTypedAllocInput_() {
  if (typeof document === 'undefined') return null;
  var el = document.activeElement;
  if (!el || !el.classList || !(el.classList.contains('ro-alloc-qty') || el.classList.contains('ro-alloc-note'))) return null;
  var d = el.dataset || {}, sel = null;
  try { if (typeof el.selectionStart === 'number') sel = [el.selectionStart, el.selectionEnd]; } catch (e) {}
  var h = { el: el, field: d.field || (el.classList.contains('ro-alloc-qty') ? 'qty' : 'note'), company: d.company || '', country: d.country || '', marketplace: d.marketplace || '',
    sku: d.sku || '', bucket: d.bucket || '', month: d.month || '', value: String(el.value), typed: String(el.value) !== String(el.defaultValue), sel: sel };
  _roTypedHold_ = h;
  return h;
}
function _roRestoreTypedAllocInput_(h) {
  if (!h) return;
  try {
    var cls = h.field === 'note' ? 'ro-alloc-note' : 'ro-alloc-qty', found = null;
    Array.prototype.forEach.call(document.querySelectorAll('#request-order-section input.' + cls), function (x) {
      var d = x.dataset || {};
      if (!found && d.company === h.company && d.country === h.country && d.marketplace === h.marketplace && d.sku === h.sku && d.bucket === h.bucket && (d.month || '') === h.month) found = x;
    });
    if (found && !found.disabled) {
      if (h.typed) {
        found.value = h.value; if (h.field === 'qty') _roRecomputeAllocRow(found);
        // the browser no longer sees this text as typed (it was set by the page), so leaving the field commits it explicitly - once
        if (h.field === 'qty') found.addEventListener('blur', function onLeave() { found.removeEventListener('blur', onLeave);
          var e = (requestOrderState.allocEdits[_roAllocKey(found.dataset)] || {})[found.dataset.bucket];
          if (found.isConnected && String(found.value) !== '' && (!e || e.uncommitted || String(e.orderQty) !== String(found.value))) _roAllocEdit(found); });
      }
      found.focus();
      if (h.sel) { try { found.setSelectionRange(h.sel[0], h.sel[1]); } catch (e) {} }
    } else if (!found && h.typed && h.field === 'qty') {
      // R15 §2: the row left the screen (pre-search / empty / error / another scope). A valid typed quantity stays ONLY in this row's
      // own edit state, uncommitted - never written, never moved to another row. An empty or illegal entry is not carried (it was
      // never a committed value either; the row shows its persisted value when it comes back).
      var hv = String(h.value), hq = Number(hv);
      if (hv !== '' && isFinite(hq) && hq >= 0) {
        var hr = _roAllocEnsure(_roAllocKey(h)); if (!hr[h.bucket]) hr[h.bucket] = {};
        hr[h.bucket].orderQty = hq; hr[h.bucket].invalidQty = false; hr[h.bucket].uncommitted = true; hr[h.bucket].month = h.month || hr[h.bucket].month || '';
      }
    }
  } finally { if (_roTypedHold_ === h) _roTypedHold_ = null; }
}
// R15 §2: an Order Qty input redrawn from an UNCOMMITTED edit (typed, then the row left the screen and came back) shows the typed
// value as its own value, so the browser fires no change when the operator leaves it. The operator's own leave (blur) commits it
// through the unchanged _roAllocEdit path - once. A blur caused by a redraw (the input is held) is never a commit.
function _roAllocCommitUncommitted_(input) {
  if (!input || _roIsHeldAcrossRedraw_(input) || !input.isConnected) return;
  var e = (requestOrderState.allocEdits[_roAllocKey(input.dataset)] || {})[input.dataset.bucket];
  if (e && e.uncommitted) _roAllocEdit(input);
}
// true while the given input is the one being carried across a redraw (its change / blur is the rebuild, not the operator).
function _roIsHeldAcrossRedraw_(input) { return !!(_roTypedHold_ && _roTypedHold_.el === input); }
function _roAllocKey(item) { return _roDraftKey_(item); }
function _roAttr(v) { return String(v == null ? '' : v).replace(/"/g, '&quot;'); }
function _roAllocEnsure(key) { if (!requestOrderState.allocEdits[key]) requestOrderState.allocEdits[key] = {}; return requestOrderState.allocEdits[key]; }
function _roAllocEdit(input) {
  var savedTier = _roCanonicalRowFor_(input.dataset, input.dataset.bucket);
  if (savedTier && /^(submitted|cancelled)$/.test(savedTier.line.line_status)) {
    _roSetFieldState_(input, 'is-invalid', 'Already submitted. This request cannot be overwritten.');
    return;
  }
  // R14 §4: the input is being redrawn, not committed. The typed quantity is kept in the edit state (so the redraw shows it) and
  // marked uncommitted; nothing is saved. The operator's own leave (blur) / change of the redrawn input commits it as usual.
  if (_roIsHeldAcrossRedraw_(input)) {
    var hv = String(input.value), hq = Number(hv);
    if (hv !== '' && isFinite(hq) && hq >= 0) { var hr = _roAllocEnsure(_roAllocKey(input.dataset)); if (!hr[input.dataset.bucket]) hr[input.dataset.bucket] = {};
      hr[input.dataset.bucket].orderQty = hq; hr[input.dataset.bucket].invalidQty = false; hr[input.dataset.bucket].uncommitted = true;
      hr[input.dataset.bucket].month = input.dataset.month || hr[input.dataset.bucket].month || ''; }
    return;
  }
  var _rc0 = _roAllocEnsure(_roAllocKey(input.dataset)); if (_rc0[input.dataset.bucket]) delete _rc0[input.dataset.bucket].uncommitted;
  var key = _roAllocKey(input.dataset);
  var bucket = input.dataset.bucket;
  var rec = _roAllocEnsure(key);
  if (!rec[bucket]) rec[bucket] = {};
  var v = String(input.value);
  if (v === '') {
    rec[bucket].invalidQty = false;
    rec[bucket].orderQty = 0;
    input.classList.remove('is-invalid'); input.title = '';
  } else {
    var q = Number(v);
    if (!isFinite(q) || q < 0) {                          // BLOCKING validation: negative / non-numeric
      rec[bucket].invalidQty = true;
      input.classList.add('is-invalid');
      input.title = 'Order Qty must be a number ≥ 0.';
      _roRecomputeAllocRow(input);
      return;
    } else if (Math.floor(q) !== q) {                     // REV22d: whole units only - refused here, before anything is sent; never retried
      rec[bucket].invalidQty = true;
      input.classList.add('is-invalid');
      input.title = 'Whole units only';
      return;
    } else {
      rec[bucket].invalidQty = false;
      input.classList.remove('is-invalid'); input.title = '';
      rec[bucket].orderQty = q;                        // partial-carton (non-multiple) is allowed here
    }
  }
  rec[bucket].month = input.dataset.month || rec[bucket].month || '';
  _roPaintAiPlanCells_();
  _roRecomputeAllocRow(input);
  // R4E3-PRE: for a row backed by a PERSISTED canonical draft, persist this committed order_qty incrementally to
  // request_order_allocation_draft_lines via the EXISTING locked decision writer (onchange → one write per committed
  // value; no keystroke storm). NO_DRAFT / conflict rows keep the in-memory planning behavior above (never auto-create).
  // R71-FE-3 (first-launch D1; FB-3C §3 rows 2 / 3 / 6): a row with NO draft (NO_SAVED_DRAFT, or the ordinary MANUAL row) and a positive committed
  // qty also goes to the canonical writer, whose !ref0 branch CREATES the draft at save time (_roCreateCanonicalDraftFromEdit_ ->
  // requestOrder.allocationDraft.ensureAndEdit: the canonical RD::MONTHLY_ORDER identity, every existing guard kept - ambiguous row / no cycle /
  // non-canonical identity refused). A conflict row, a row still loading / unresolved / in error, a 0 qty and a note-only edit never create.
  var _roUi_ = (typeof _roDraftUiState_ === 'function') ? _roDraftUiState_(input.dataset) : '';
  var _roCanCreate_ = (_roUi_ === 'NO_SAVED_DRAFT' || _roUi_ === 'MANUAL') && Number(rec[bucket].orderQty) > 0;
  if (rec[bucket].orderQty !== '' && rec[bucket].orderQty != null && (_roIsCanonicalDraftSku_(input.dataset) || _roCanCreate_)) {
    return _roSaveOrderQtyToCanonicalDraft_(input.dataset, bucket, rec[bucket].orderQty, input);
  }
}
// Live in-place refresh of the carton breakdown + partial warning for one Order-Qty row (no full
// re-render → never clears other unsaved edits; J.7). NON-blocking for partial cartons.
function _roRecomputeAllocRow(input) {
  var box = parseFloat(input.dataset.box) || 0;
  var cb = _roCartonBreak(input.value === '' ? '' : input.value, box);
  input.classList.toggle('is-invalid', input.value !== '' && !cb.isValid);
  var tr = (input.closest && input.closest('tr')) || null;
  if (!tr) return;
  var cartonCell = tr.querySelector('[data-cell="carton"]');
  if (cartonCell) cartonCell.innerHTML = _roCartonCellHtml(cb, box);   // partial warning now lives INSIDE the cell
}
function _roAllocationInput_(input) {
  _roRecomputeAllocRow(input);
  var rec = _roAllocEnsure(_roAllocKey(input.dataset));
  var tier = rec[input.dataset.bucket] || (rec[input.dataset.bucket] = {});
  tier.orderQty = input.value === '' ? 0 : Number(input.value);
  tier.invalidQty = !isFinite(tier.orderQty) || tier.orderQty < 0 || Math.floor(tier.orderQty) !== tier.orderQty;
  tier.uncommitted = true;
  _roPaintAiPlanCells_();
}

function _roAiPlanStatus_(item) {
  var key = _roDraftKey_(item), draft = _roCanonicalDraftBySku[key];
  if (draft && /^(submitted|cancelled)$/.test(draft.status)) draft = null;
  if (_roDraftIsHistorical_(draft)) return '';
  var edits = requestOrderState.allocEdits[key] || {};
  return ['T1', 'T2', 'T3'].some(function (t) {
    var line = draft && draft.lines && draft.lines[t], e = edits[t];
    if (line && /^(submitted|cancelled)$/.test(line.line_status)) return false;
    return !!(e && (e.uncommitted || e.invalidQty || e.noteDirty || Number(e.orderQty) > 0) ||
      line && (Number(line.order_qty) > 0 || Number(line.recommended_qty) > 0 || line.user_edited));
  }) ? 'Pending' : '';
}
function _roAiPlanCell_(item) {
  var status = _roAiPlanStatus_(item);
  return status ? '<span class="ro-plan-status ro-plan-status--' + status.toLowerCase() + '">' + status + '</span>' : '';
}
function _roPaintAiPlanCells_() {
  document.querySelectorAll('#ro-scroll-body [data-rowkey]').forEach(function (row) {
    var item = (requestOrderState.data || []).find(function (r) { return _roRowKey(r) === row.getAttribute('data-rowkey'); });
    var cell = row.querySelector('[data-ro-ai-plan]');
    if (item && cell) cell.innerHTML = _roAiPlanCell_(item);
  });
}
// Carton-cell HTML for a computed breakdown (shared by render + live update). Shows Full Cartons + Loose
// Units + a Partial badge and the non-blocking warning INLINE (no separate per-row technical prose row).
function _roCartonCellHtml(cb, box) {
  if (!cb.isNumeric) return '<span class="ro-muted">--</span>';
  if (!cb.isValid) return '<span class="ro-invalid-tag">Invalid</span>';
  if (cb.boxUnknown || cb.full == null) return '<span class="ro-muted">carton size --</span>';
  var s = cb.full.toLocaleString() + ' ctn';
  if (cb.loose) s += ' + ' + cb.loose.toLocaleString() + ' loose';
  if (cb.isPartial) s += ' <span class="ro-partial-badge">Partial</span><span class="ro-partial-warn">⚠ Not a full-carton multiple</span>';
  return s;
}
// (2026-07-24) The per-row Reason prose was removed from the UI — the panel now shows only labels, values,
// carton breakdown, a compact partial warning, and a single First-Shortage badge. No _roBuildReason.
// F1-7N-FA-3C-R6B — Note edit → local state + DEBOUNCED autosave to the canonical Draft (no Save button). A blank note
// is a DELIBERATE empty-string replace (rec.note stays '' → the edit command sends note:''). oninput debounces; blur/
// Enter flush. For a NO_DRAFT/conflict SKU the note stays in-memory only (never a canonical write, never a new Draft).
function _roAllocEditNote(input) {
  var key = _roAllocKey(input.dataset);
  var bucket = input.dataset.bucket;
  var rec = _roAllocEnsure(key);
  if (!rec[bucket]) rec[bucket] = {};
  rec[bucket].note = String(input.value == null ? '' : input.value);   // '' is a real value, not "omitted"
  rec[bucket].noteDirty = true;
  if (typeof _roIsCanonicalDraftSku_ === 'function' && _roIsCanonicalDraftSku_(input.dataset)) {
    _roAutosaveDebounce_(input, function () { return _roSaveChangedNote_(input, rec[bucket]); });
  }
}
function _roAllocNoteFlush(input) {
  if (_roIsHeldAcrossRedraw_(input)) return;   // R14 §4: a redraw blur is not the operator leaving the note (the debounced autosave is unchanged)
  var key = _roAllocKey(input.dataset);
  var bucket = input.dataset.bucket;
  var rec = _roAllocEnsure(key); if (!rec[bucket]) rec[bucket] = {};
  if (!rec[bucket].noteDirty) return;
  rec[bucket].note = String(input.value == null ? '' : input.value);
  if (typeof _roIsCanonicalDraftSku_ === 'function' && _roIsCanonicalDraftSku_(input.dataset)) {
    _roAutosaveFlush_(input, function () { return _roSaveChangedNote_(input, rec[bucket]); });
  }
}
function _roSaveChangedNote_(input, edit) {
  var value = String(input.value == null ? '' : input.value);
  if (!edit.noteDirty || edit.noteDispatched === value) return Promise.resolve(null);
  edit.noteDispatched = value;
  return Promise.resolve(_roSaveTierEditToCanonicalDraft_(input.dataset, input.dataset.bucket, { note: value }, input)).then(function (result) {
    if (result && result.ok === true && String(edit.note) === value) edit.noteDirty = false;
    return result;
  });
}
// PERSISTED note projection for the Order Allocation Note field (reload authority): the canonical-draft tier note, else ''.
function _roRowNoteDisplay_(item, bucket) {
  var ref = _roCanonicalRowFor_(item, bucket);
  return (ref && ref.line && ref.line.note != null) ? String(ref.line.note) : '';
}

function toggleRequestOrderSkuExpand(sku, country, marketplace, company) {
  _roToggleRowByKey(_roRowKey({ sku: sku, country: country, marketplace: marketplace, company: company }));
}

// Toggle a row's second layer by its composite row key, then re-sync the expand-panel heights.
function _roToggleRowByKey(rowKey) {
  if (rowKey == null) return;
  var _expanding = (requestOrderState.expandedRowKey !== rowKey);
  requestOrderState.expandedRowKey = (requestOrderState.expandedRowKey === rowKey) ? null : rowKey;
  // F1-7E-PREREQ-5: the first-layer is composer-sourced (no broad cache). The SECOND-layer expand surfaces
  // (forecast breakdown / Edit Target % / FC Update) read FC/factory/warehouse/PO facts. F1-7L: lazy-load ONLY
  // those bounded tables on the FIRST expand (KM.DB.refreshCacheTables — NOT the whole Operation DB), so the
  // panels keep working WITHOUT the retired startup prime and WITHOUT ever loading the whole DB.
  // S4-R7 §4 — THE EXPAND NO LONGER LOADS. `_opPrefetchL2ForCurrentScopes_` starts the seven-table
  // read when the searched rows reach the screen, so by the time a row can be clicked the read is
  // READY or LOADING. Attaching to a LOADING read costs no request; NOT_LOADED and FAILED are
  // reported by the panel with the scoped Retry rather than quietly fixed by sending another read,
  // which is what made the first expand wait.
  if (_expanding && _opUseFirstLayerComposer()) {
    if (_roL2State_() === 'LOADING') {
      _roEnsureL2Tables(false).then(function () { if (requestOrderState.expandedRowKey === rowKey) renderRequestOrderTable(); });
    }
  }
  renderRequestOrderTable();
  // F1-4B-FM2: fire (or invalidate) the flag-gated, READ-ONLY Order-Planning recommendation read for the
  // newly-expanded row. One request per expanded scope; closing the row (or the feature OFF) invalidates +
  // aborts. Dedupe inside _opLoadRecommendation prevents a duplicate request on a subsequent table re-render.
  if (typeof _opLoadRecommendation === 'function') {
    var _opItem = (typeof _opRecoExpandedItem === 'function') ? _opRecoExpandedItem() : null;
    if (requestOrderState.expandedRowKey && _opItem) { _opLoadRecommendation(_opItem); _roReadOverseasAllocation_(_opItem); _roReadOverseasAllocation_(_opItem, true); }
    else _opRecoInvalidate('DISABLED');
  }
  // Sync heights after render with multiple attempts
  requestAnimationFrame(function () {
    syncExpandPanelHeights();
    setTimeout(syncExpandPanelHeights, 100);
  });
}

// ---- Whole-row expand (B1, 2026-07-24) ------------------------------------------------------------
// A single DELEGATED click/keydown listener per body container (they persist across re-render, so this
// is bound once — never per row). Clicking any NON-interactive part of a primary row toggles its second
// layer; native + ARIA controls, inputs and the row toolbar act on their own and never toggle. The
// disclosure arrow (role="button") keeps its own click + Enter/Space handler, so it is excluded here to
// avoid a double toggle. Clicks inside the expanded panel never collapse the row (the panel is a sibling
// of the primary row, so closest('.scroll-row'/'.fixed-row') is null there). Unsaved Order Qty / Note are
// kept in requestOrderState.allocEdits, so re-render restores them.
var RO_INTERACTIVE_TAGS = { BUTTON: 1, A: 1, INPUT: 1, SELECT: 1, TEXTAREA: 1, LABEL: 1, OPTION: 1 };
function _roIsInteractiveTarget(el, stopAt) {
  while (el && el !== stopAt && el.nodeType === 1) {
    if (RO_INTERACTIVE_TAGS[el.tagName]) return true;
    if (el.isContentEditable) return true;
    var role = el.getAttribute && el.getAttribute('role');
    if (role === 'button' || role === 'link' || role === 'checkbox' || role === 'radio' || role === 'textbox' || role === 'switch') return true;
    if (el.hasAttribute && el.hasAttribute('data-no-row-toggle')) return true;
    el = el.parentNode;
  }
  return false;
}
function _roBindRowExpandDelegation() {
  [['ro-fixed-body', '.fixed-row'], ['ro-scroll-body', '.scroll-row']].forEach(function (pair) {
    var container = document.getElementById(pair[0]);
    if (!container || container._roExpandBound) return;
    container._roExpandBound = true;
    var rowSel = pair[1];
    container.addEventListener('click', function (e) {
      if (_roIsInteractiveTarget(e.target, container)) return;          // controls/toolbar handle themselves
      var row = e.target.closest && e.target.closest(rowSel);           // only the PRIMARY row, never the panel
      if (!row || !container.contains(row)) return;
      var host = e.target.closest('[data-rowkey]');
      if (host) _roToggleRowByKey(host.getAttribute('data-rowkey'));
    });
    container.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
      var row = e.target.closest && e.target.closest(rowSel);
      if (!row || e.target !== row) return;                             // only when the row itself holds focus
      e.preventDefault();
      var host = row.closest('[data-rowkey]');
      if (host) _roToggleRowByKey(host.getAttribute('data-rowkey'));
    });
  });
}

function syncExpandPanelHeights() {
  if (!requestOrderState.expandedRowKey) { _roWatchOpenPanel_(null); return; }

  // Only one row is expanded at a time, so the open panel + its fixed spacer are unique in the DOM.
  const scrollPanel = document.querySelector('.ro-sku-expand-panel.is-open');
  const fixedSpacer = document.querySelector('.ro-fixed-expand-spacer');
  _roWatchOpenPanel_(scrollPanel && fixedSpacer ? scrollPanel : null);

  if (scrollPanel && fixedSpacer) {
    const panelHeight = scrollPanel.offsetHeight;
    if (panelHeight > 0) {
      fixedSpacer.style.height = panelHeight + 'px';
    }
  }
}

// REV22 B (2026-12-06) - THE FIXED SKU SPACER FOLLOWS THE OPEN PANEL CONTINUOUSLY. The spacer used to be set only when a row
// was toggled (plus one retry), so a panel that grew later (hydration, a note, the warnings box) left the next SKU rows
// beside expanded content. ONE ResizeObserver watches the open panel and calls syncExpandPanelHeights; it is re-pointed on
// every render (a re-render replaces the panel element) and disconnected on collapse / clear. Never more than one.
var _roPanelResizeObs_ = null, _roPanelResizeTarget_ = null;
function _roWatchOpenPanel_(panel) {
  if (panel && panel === _roPanelResizeTarget_) return;
  if (_roPanelResizeObs_) { try { _roPanelResizeObs_.disconnect(); } catch (e) {} }
  _roPanelResizeTarget_ = null;
  if (!panel || typeof ResizeObserver !== 'function') return;
  if (!_roPanelResizeObs_) _roPanelResizeObs_ = new ResizeObserver(function () { try { syncExpandPanelHeights(); } catch (e) {} });
  _roPanelResizeObs_.observe(panel);
  _roPanelResizeTarget_ = panel;
}

// ============================================================================
// F1-4B-FM2 — Order Planning Recommendation READ cutover (recommendation.workspace.get; READ-ONLY).
// ----------------------------------------------------------------------------
// When the recommendation Workspace is EFFECTIVE (Foundation workspaceApiActive('recommendation')) AND the
// page-local Order-Planning opt-in is ON (BOTH default false), expanding a SKU row issues EXACTLY ONE
// scope-only recommendation.workspace.get for that row's company/country/marketplace/sku/siteSku, and
// renders the canonical destination lines in a NEW read-only "Recommendation — Order Need" subsection
// inside Block 3. It authors NO formula, recomputes nothing, imports no runtime module, performs NO write,
// triggers NO Send Request / Confirm Site / Submit, NEVER overwrites a manual Order Qty, and issues NO
// per-SKU HTTP loop and NO whole-DB reload. The Demand Summary stays demand-only and byte-unchanged. When
// either flag is OFF the subsection is omitted entirely and the legacy panel is preserved verbatim.
// Feature-gate rationale (F1-4B-FM2 §6): Order Planning shares the SINGLE 'recommendation' workspace flag
// with Inventory Replenishment (identical read endpoint + scope semantics → no redundant Foundation flag),
// but layers a page-local default-false opt-in so Order Planning can be enabled/verified INDEPENDENTLY of
// Inventory (turning Inventory's workspace flag on does NOT turn Order Planning on).
// F1-4B-FM2B PRODUCTION CUTOVER: Order Planning recommendation READ is now CANONICAL BY DEFAULT — it is
// active whenever the Foundation reports the recommendation workspace active (workspaceApiActive), which is
// itself default-on and master-flag-independent (single kill switch = KM.api.setWorkspaceEnabled). The old
// page-local opt-in NO LONGER GATES the feature (it could permanently block the canonical Runtime, which
// this round forbids). _opRecoOptIn is retained ONLY as an inert legacy field; _opSetRecommendationOptIn is
// a deprecated no-op shim kept for API stability, and _opGetRecommendationOptIn now reports the EFFECTIVE
// enabled state for the safe console diagnostic.
// __OPRECO_START__ (test extraction marker — do not remove)
var _opRecoOptIn = true;    // FM2B: inert legacy field (retained for API stability; no longer gates the feature)
var _opRecoSeq = 0;         // monotonic request sequence (stale-response guard)
var _opRecoAbort = null;    // AbortController for the in-flight request (browser response invalidation)
function _opRecoBlank(status) {
  return { status: status || 'DISABLED', scopeKey: null, sku: null, lines: [], requestId: null,
    errors: [], calcMonth: null, planningCycle: null, conflicts: 0, seq: _opRecoSeq, loadedOk: false };
}
var _opRecoState = _opRecoBlank('DISABLED');   // page-local read state (single slot — one row expands at a time)

// Effective predicate — SOLELY the Foundation recommendation Workspace active state (canonical default-on;
// FM2B removed the page-local opt-in gate so normal usage reaches the Runtime with no console command).
function _opRecoEnabled() {
  return !!(window.KM && window.KM.api && typeof window.KM.api.workspaceApiActive === 'function' &&
    window.KM.api.workspaceApiActive('recommendation'));
}
// DEPRECATED (FM2B): the opt-in no longer gates the feature. Retained as an inert no-op for API stability;
// the emergency kill switch is KM.api.setWorkspaceEnabled('recommendation', false) (shared with Inventory).
function _opSetRecommendationOptIn(on) { _opRecoOptIn = (on === true); return _opRecoEnabled(); }
// FM2B: canonical config codes that mean the server calculation-month is not configured/valid (distinct
// from a transport/API failure) — surfaced as CONFIG_NOT_READY with truthful wording, never a legacy state.
function _opRecoIsConfigCode(code) {
  return code === 'RECOMMENDATION_CALCULATION_MONTH_NOT_CONFIGURED' || code === 'RECOMMENDATION_CALCULATION_MONTH_INVALID';
}

// explicit null/undefined/'' → null (preserve a legitimate 0; NEVER value || 0).
function _opNumOrNull(v) { if (v === null || v === undefined || v === '') return null; var n = Number(v); return isFinite(n) ? n : null; }

// The scope-only request identity for one expanded row. Requires the full business scope + SKU; null
// otherwise (surfaced honestly as CONTEXT_NOT_READY — never a guessed/partial scope). NO destination /
// month / cycle (the server owns those).
function _opRecoScopeFor(item) {
  if (!item) return null;
  var company = String(item.company == null ? '' : item.company).trim();
  var country = String(item.country == null ? '' : item.country).trim();
  var marketplace = String(item.marketplace == null ? '' : item.marketplace).trim();
  var sku = String(item.sku == null ? '' : item.sku).trim();
  if (!company || !country || !marketplace || !sku) return null;
  return { company: company, country: country, marketplace: marketplace, sku: sku,
    siteSku: (item.siteSku != null && item.siteSku !== '') ? String(item.siteSku) : null };
}
function _opRecoKey(scope) { return scope ? JSON.stringify(scope) : null; }

var _roOverseasReads_ = {}, _roOverseasAllocationEpoch_ = 0, _roOverseasScopes_ = {};
var _roOverseasQueue_ = [], _roOverseasActive_ = 0, _roOverseasActiveOngoing_ = 0;
var _roAllocationVisibleItems_ = [];
var _roSiteOnWayReader_ = null;
function _roFulfillment_(item) {
  var model = String(item.fulfillmentModel || '').toLowerCase();
  if (model === 'self_fulfilled' || model === 'platform_fulfilled') return model;
  var sites = _roMarketplaceUniverse().filter(function (s) { return _opMatScopeKey_(s) === _opMatScopeKey_(item); });
  return sites.length === 1 ? String(sites[0].fulfillmentModel || '').toLowerCase() : '';
}
function _roSiteReader_() {
  var km = window.KM || {}, db = km.DB || {};
  if (!_roSiteOnWayReader_ && km.shipmentOnWay && km.api && typeof db.adaptInventoryReplenishmentWorkspace === 'function') {
    _roSiteOnWayReader_ = km.shipmentOnWay.createReader({ api: km.api, adapt: db.adaptInventoryReplenishmentWorkspace, dispatchedOnly: true, platformOnly: true, ttlMs: 300000, keepLastReady: true });
  }
  return _roSiteOnWayReader_;
}
function _roSiteInventoryCell_(item) {
  var fulfillment = _roFulfillment_(item);
  if (fulfillment === 'self_fulfilled') return '0';
  if (!_opGapIsLiveData_(item)) return _roFmt(item.siteStock);
  if (fulfillment !== 'platform_fulfilled') return '<span title="Fulfillment model unavailable">Unavailable</span>';
  var reader = _roSiteReader_(), result = reader && reader.peek(item), stock = _opNumOrNull(item.siteStock);
  if (stock === null || stock < 0) return '<span title="Site stock unavailable">Unavailable</span>';
  if (!result || result.state === 'NOT_LOADED' || result.state === 'LOADING') return 'Calculating...';
  if (result.state !== 'READY') return '<span title="' + _roEsc(result.code || 'SHIPMENT_READ_FAILED') + '">Unavailable</span>';
  var incoming = result.totals[String(item.sku || '').trim().toLowerCase()] || 0;
  if (result.stale && !result.refreshing && !result.refreshError) _roRefreshSiteInventory_([item]);
  var note = result.stale ? (result.refreshError ? 'Not refreshed' : 'Updating...') : '';
  var detail = 'Site stock ' + stock + ' + shipment on the way ' + incoming;
  if (result.stale) detail += '; last confirmed shipment snapshot; ' + (result.refreshError || 'background refresh');
  return '<span' + (result.stale ? ' data-ro-stock-stale="true"' : '') + ' title="' + _roEsc(detail) + '">' + _roFmt(stock + incoming) +
    (note ? ' <small>' + note + '</small>' : '') + '</span>';
}
function _roRefreshSiteInventory_(items) {
  var reader = _roSiteReader_(), seen = {};
  if (!reader) return;
  (items || []).filter(function (item) { return _opGapIsLiveData_(item) && _roFulfillment_(item) === 'platform_fulfilled'; }).forEach(function (item) {
    var key = _opMatScopeKey_(item); if (seen[key]) return; seen[key] = true;
    reader.read(item).then(function () {
      if (reader !== _roSiteReader_()) return;
      document.querySelectorAll('[data-ro-site-stock]').forEach(function (cell) {
        var match = (requestOrderState.data || []).filter(function (r) { return _roOverseasKey_(r) === cell.getAttribute('data-ro-site-stock'); })[0];
        if (match) cell.innerHTML = _roSiteInventoryCell_(match);
      });
    });
  });
}
// Owned by this page, not a lazily loaded Inventory page. Reject partial or mixed-version answers.
function _roAllocationPages_(first, fetchPage, scope, valid) {
  var lines = [], seen = {}, version, total, pages;
  function accept(env, page) {
    if (!valid()) throw Error('ALLOCATION_SUPERSEDED');
    if (env && env.success === false) throw Error((env.errors || []).map(function (e) { return String(e.code || 'ALLOCATION_READ_FAILED') + (e.message ? ': ' + e.message : ''); }).join('; ') || 'ALLOCATION_READ_FAILED');
    var d = env && env.data, p = d && d.pagination, s = d && d.scope;
    if (!env || env.success !== true || !env.meta || ['DAILY_3PL_V1','WAREHOUSE_STOCK_18D_FC_V1'].indexOf(env.meta.warehouseAllocationVersion) === -1 || !d || !Array.isArray(d.lines) || !p || !s) throw Error('ALLOCATION_RESPONSE_INCOMPLETE');
    if (['company','country','marketplace'].some(function (k) { return s[k] !== scope[k]; })) throw Error('ALLOCATION_SCOPE_MISMATCH');
    var v = JSON.stringify([d.dataVersion, env.meta.calculationDate]);
    if (page === 1) { version = v; total = p.total; pages = p.totalPages; }
    if (p.page !== page || !Number.isSafeInteger(total) || total < 0 || !Number.isSafeInteger(pages) || pages < 0 || pages > 100 || p.total !== total || p.totalPages !== pages || version !== v) throw Error('ALLOCATION_PAGINATION_CHANGED');
    d.lines.forEach(function (line) {
      if (scope.sku && line.sku !== scope.sku) throw Error('ALLOCATION_SKU_MISMATCH');
      var id = line.recommendationLineId;
      if (!id || seen[id]) throw Error('ALLOCATION_LINE_ID_INVALID');
      seen[id] = true; lines.push(line);
    });
  }
  accept(first, 1);
  var chain = Promise.resolve();
  for (var page = 2; page <= pages; page++) (function (n) { chain = chain.then(function () { return fetchPage(n); }).then(function (env) { accept(env, n); }); })(page);
  return chain.then(function () {
    if (lines.length !== total) throw Error('ALLOCATION_ROWS_INCOMPLETE');
    return Object.assign({}, first, { data: Object.assign({}, first.data, { lines: lines }) });
  });
}
// ---- FULL-DISPLAY-CACHE-2: Order Planning Overseas Inventory from the published ORDER_PLANNING stock snapshot ----
var _roSnapOpSupported_ = null, _roSnapOpLoads_ = {};   // loads: siteKey -> { pageEpoch, promise }
function _roSnapTaipeiMonth_(ms) { var d = new Date((typeof ms === 'number' ? ms : Date.now()) + 8 * 3600000); return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2); }
function _roSnapOpReset_() { _roSnapOpLoads_ = {}; Object.keys(_roOverseasReads_).forEach(function (k) { var r = _roOverseasReads_[k]; if (r && r.snapshot) r.at = 0; }); }
function _roSnapOpDropped_() { Object.keys(_roOverseasReads_).forEach(function (k) { var r = _roOverseasReads_[k]; if (r && r.snapshot) r.at = 0; }); _roSnapRepaintOverseas_(); }
function _roSnapRepaintOverseas_() {
  if (typeof document === 'undefined' || !document.querySelectorAll) return;
  var byKey = {};
  ((typeof requestOrderState !== 'undefined' && requestOrderState.data) || []).forEach(function (it) { var k = _roRowKey(it); if (!(k in byKey)) byKey[k] = it; });
  Array.prototype.forEach.call(document.querySelectorAll('[data-rowkey]'), function (w) {
    var it = byKey[w.getAttribute('data-rowkey')]; if (!it) return;
    var cell = w.querySelector('[data-overseas-allocation]'); if (cell) cell.innerHTML = _roOverseasCell_(it);
    var detail = w.querySelector('[data-overseas-allocation-detail]'); if (detail) detail.innerHTML = _roOverseasDetailHtml_(it);
  });
}
// Fills the page's per-row stock state of one site from an applied snapshot answer (the same fields the live read fills).
function _roSnapApplyOpStock_(s, res) {
  var items = ((typeof requestOrderState !== 'undefined' && requestOrderState.data) || []).filter(function (r) { return r.company === s.company && r.country === s.country && r.marketplace === s.marketplace; });
  var month = _roSnapTaipeiMonth_(), at = res.transient ? 0 : (typeof res.storedAt === 'number' ? res.storedAt : Date.now());   // a not-kept answer is due at once
  items.forEach(function (r) {
    var k = _roOverseasKey_(r), f = window.KMSAR.opStockFor(res.env, r.sku);
    var meta = { stale: !!(f && f.stale), reasons: f ? f.reasons : [], calculatedAt: f ? f.calculatedAt : null, generation: f ? f.generation : null, calculationDate: f ? f.calculationDate : null };
    if (!f) { _roOverseasReads_[k] = { state: 'ERROR', error: 'SNAPSHOT_NOT_READY', snapshotState: 'ERROR', snapshot: meta }; return; }
    if (f.state === 'NOT_LISTED') { _roOverseasReads_[k] = { state: 'ERROR', error: f.reason, snapshotState: 'NOT_LISTED', snapshot: meta }; return; }
    if (!f.calculationDate || String(f.calculationDate).slice(0, 7) !== month) { _roOverseasReads_[k] = { state: 'ERROR', error: 'SNAPSHOT_MONTH_MISMATCH: calculated ' + (f.calculationDate || 'unknown') + ', today ' + month, snapshotState: 'MONTH_MISMATCH', snapshot: meta }; return; }
    if (f.state !== 'OK') { _roOverseasReads_[k] = { state: 'ERROR', error: f.reason, snapshot: meta }; return; }   // the page's own "Unallocated" reason
    _roOverseasReads_[k] = { state: 'READY', qty: f.qty, incoming: f.incoming, siteKey: f.siteKey, reconciliation: f.reconciliation, at: at, calculationDate: f.calculationDate, snapshot: meta };
  });
}
function _roSnapReadOpStock_(item, s, reissued) {
  var C = window.KMSAC, scope = { company: s.company, country: s.country, marketplace: s.marketplace, inventoryCondition: 'NEW' }, key = C.siteKey(scope);
  var hit = C.peek(scope, Date.now(), { view: 'ORDER_PLANNING_STOCK' });
  if (hit) { _roSnapApplyOpStock_(s, hit); _roSnapRepaintOverseas_(); return Promise.resolve(); }
  var pageEpoch = _roOverseasAllocationEpoch_, held = _roSnapOpLoads_[key];
  if (held && held.pageEpoch === pageEpoch) return held.promise;   // one read per site per page epoch
  ((typeof requestOrderState !== 'undefined' && requestOrderState.data) || []).forEach(function (r) {
    if (r.company !== s.company || r.country !== s.country || r.marketplace !== s.marketplace) return;
    var k = _roOverseasKey_(r), old = _roOverseasReads_[k];
    _roOverseasReads_[k] = old && old.state === 'READY' ? Object.assign({}, old, { refreshing: true, refreshError: null }) : { state: 'LOADING', snapshotRead: true };
  });
  _roSnapRepaintOverseas_();
  var p = Promise.resolve().then(function () {
    return C.load({ reader: window.KMSAR, db: window.KM && window.KM.DB, view: 'ORDER_PLANNING_STOCK', scope: scope });
  }).then(function (r) {
    if (_roSnapOpLoads_[key] && _roSnapOpLoads_[key].promise === p) delete _roSnapOpLoads_[key];
    if (pageEpoch !== _roOverseasAllocationEpoch_) return;   // Search / recalculation: the read issued in the new epoch applies
    if (r && r.outcome === 'UNSUPPORTED') {   // this backend does not serve the view: the original read (compatibility mode)
      _roSnapOpSupported_ = false;
      return _roReadOverseasAllocation_(item);
    }
    _roSnapOpSupported_ = true;
    if (r && r.superseded) { if (!reissued) return _roSnapReadOpStock_(item, s, true); r = { state: 'ERROR', code: 'SNAPSHOT_GENERATION_NOT_ORDERED' }; }
    if (r && (r.state === 'READY' || r.state === 'STALE')) _roSnapApplyOpStock_(s, r);
    else ((typeof requestOrderState !== 'undefined' && requestOrderState.data) || []).forEach(function (row) {
      if (row.company !== s.company || row.country !== s.country || row.marketplace !== s.marketplace) return;
      var st = (r && r.state) || 'ERROR';
      _roOverseasReads_[_roOverseasKey_(row)] = { state: 'ERROR', error: 'SNAPSHOT_' + st + ((r && r.code) ? ': ' + r.code : ''), snapshotState: st === 'NOT_READY' ? 'NOT_READY' : 'ERROR', snapshot: { stale: false } };
    });
    _roSnapRepaintOverseas_();
  });
  _roSnapOpLoads_[key] = { pageEpoch: pageEpoch, promise: p };
  return p;
}
function _roOverseasKey_(item) {
  return [item.company, item.country, item.marketplace, item.sku].map(function (v) { return String(v || '').trim().toUpperCase(); }).join('|');
}
function _roOverseasCell_(item) {
  if (!_opGapIsLiveData_(item)) return _roFmt(item.thirdPartyStock);
  var r = _roOverseasReads_[_roOverseasKey_(item)];
  if (r && r.state === 'READY') {
    var stale = r.refreshing || r.refreshError || !(typeof r.at === 'number' && Date.now() - r.at < 300000);
    if (stale && !r.refreshing && !r.refreshError) {
      r.refreshing = true;
      var epoch = _roOverseasAllocationEpoch_;
      // Refresh after this render; Ongoing callbacks also repaint these cells.
      Promise.resolve().then(function () { if (epoch === _roOverseasAllocationEpoch_) return _roReadOverseasAllocation_(item); });
    }
    var detail = 'Allocated overseas stock ' + r.qty + ' + allocated on the way ' + (r.incoming || 0);
    if (stale) detail += '; last confirmed allocation; ' + (r.refreshError || 'background refresh');
    // FULL-DISPLAY-CACHE-2: provenance of a snapshot value (display only; never plannable / shippable authority).
    if (r.snapshot) detail += '; published Order Planning snapshot' + (r.snapshot.calculatedAt && window.KMSAR && window.KMSAR.taipeiStamp ? ' calculated ' + window.KMSAR.taipeiStamp(r.snapshot.calculatedAt) + ' (Taipei)' : '') +
      (r.snapshot.stale ? '; STALE (' + (r.snapshot.reasons || []).join(', ') + '), not current' : '') + '. Display only.';
    return '<span' + (stale ? ' data-ro-stock-stale="true"' : '') + (r.snapshot ? ' data-ro-stock-snapshot="' + (r.snapshot.stale ? 'STALE' : 'READY') + '"' : '') + ' title="' + _roEsc(detail) + '">' + _roFmt(r.qty + (r.incoming || 0)) +
      (r.snapshot && r.snapshot.stale ? ' <small>(stale)</small>' : '') +
      (stale ? ' <small>' + (r.refreshError ? 'Not refreshed' : 'Updating...') + '</small>' : '') + '</span>';
  }
  if (r && r.state === 'LOADING' && r.snapshotRead) return 'Loading...';
  if (r && r.snapshotState) return '<span data-ro-stock-snapshot="' + _roEsc(r.snapshotState) + '" title="' + _roEsc('Snapshot ' + r.snapshotState + ': ' + (r.error || '') + '. No live recalculation in Snapshot mode; use Search to read again.') + '">' + (r.snapshotState === 'NOT_READY' ? 'Not ready' : 'Unavailable') + '</span>';
  if (!r || r.state === 'LOADING') return 'Calculating...';
  return '<span title="' + _roEsc(_roOverseasReason_(r.error)) + '">Unallocated</span>';
}
function _roOverseasReason_(error) {
  var code = String(error || 'ALLOCATION_NOT_CONFIRMED');
  if (/DAILY_ALLOCATION_DEMAND_UNKNOWN/.test(code)) return 'Missing Forecast / sales demand basis. Shared stock remains unallocated. ' + code;
  if (/ETA_MISSING|INCOMING_INVALID/.test(code)) return 'Missing or invalid incoming ETA. ' + code;
  if (/STOCK_UNKNOWN|CURRENT_STOCK|STOCK.*MISSING/.test(code)) return 'Missing or invalid warehouse stock. ' + code;
  return 'Allocation not confirmed. ' + code;
}
function _roOverseasDetailHtml_(item) {
  var title = '<div class="ro-subtitle">Overseas Allocation</div>', r = _roOverseasReads_[_roOverseasKey_(item)];
  if (!r || r.state === 'LOADING') return title + '<div class="ro-expand-empty">Calculating...</div>';
  if (r.state !== 'READY') return title + '<div class="ro-ongoing-issues">' + _roEsc(_roOverseasReason_(r.error)) + '</div>';
  var note = r.refreshing || r.refreshError || Date.now() - r.at >= 300000
    ? '<div class="ro-ongoing-issues">Last confirmed allocation. ' + _roEsc(r.refreshError ? 'Not refreshed: ' + r.refreshError : 'Updating...') + '</div>' : '';
  var key = r.siteKey || [item.company,item.country,item.marketplace].map(function (v) { return String(v || '').trim().toLowerCase(); }).join('||');
  var stock = (r.reconciliation || []).filter(function (lot) { return lot && String(lot.lotId || '').indexOf('STOCK:') === 0; });
  return title + note + '<div>Allocated on the way: ' + _roFmt(r.incoming || 0) + '</div>' +
    '<div class="ro-incoming-scroll"><table class="ro-expand-table"><thead><tr><th>Warehouse</th><th>Pool stock</th><th>This site</th><th>Unallocated</th></tr></thead><tbody>' +
    stock.map(function (lot) {
      var mine = (lot.perSite || []).filter(function (site) { return site.siteKey === key; }).reduce(function (n, site) { return n + site.qty; }, 0);
      return '<tr><td>' + _roEsc(lot.warehouseId) + '</td><td>' + _roFmt(lot.poolQty) + '</td><td>' + _roFmt(mine) + '</td><td>' + _roFmt(lot.unallocatedQty) + '</td></tr>';
    }).join('') + '</tbody></table></div>';
}
function roCheckOverseasAllocation(button) {
  var wrapper = button.closest('[data-rowkey]'), rowKey = wrapper && wrapper.getAttribute('data-rowkey');
  var item = (requestOrderState.data || []).filter(function (r) { return _roRowKey(r) === rowKey; })[0];
  if (item) return Promise.all([_roReadOverseasAllocation_(item), _roReadOverseasAllocation_(item, true)]);
}
if (typeof window !== 'undefined') window.roCheckOverseasAllocation = roCheckOverseasAllocation;
function _roApplyOngoingPlan_(item, lines) {
  var mine = (lines || []).filter(function (l) { return l.sku === item.sku; });
  item.ongoingPlanningError = null;
  if (mine.length && mine.every(function (l) { return l.skipped === true; })) { item.ongoingPlanningState = 'SKIPPED'; return; }
  if (!mine.length || mine.some(function (l) { return l.blocked || l.ongoingAllocationVersion !== 'ONGOING_COMPANY_T2_V1' ||
      !Array.isArray(l.ongoingTimingSources) || l.ongoingAdmission && !l.ongoingAdmission.complete; })) {
    item.ongoingPlanningState = 'ERROR';
    item.ongoingPlanningError = mine.map(function (l) { return l.blockedReason || (l.ongoingAdmission && l.ongoingAdmission.reason); }).filter(Boolean).join('; ') || 'ONGOING_RESULT_NOT_CONFIRMED';
    return;
  }
  var events = [], ids = {}, invalid = false;
  mine.forEach(function (l) { l.ongoingTimingSources.forEach(function (e) {
    if (!e.incomingId || !Number.isSafeInteger(e.qty) || e.qty < 0 || !/^\d{4}-\d{2}-\d{2}$/.test(e.effectiveDate || '')) { invalid = true; return; }
    if (ids[e.incomingId]) { if (ids[e.incomingId].qty !== e.qty || ids[e.incomingId].effectiveDate !== e.effectiveDate) invalid = true; return; }
    ids[e.incomingId] = e; events.push(e);
  }); });
  if (invalid) { item.ongoingPlanningState = 'ERROR'; item.ongoingPlanningError = 'ONGOING_EVENT_INVALID'; return; }
  var old = item.ongoingOwnershipDetail || item.ongoingDetail || {};
  item.ongoingOwnershipDetail = old;
  item.totalOngoingOrders = events.reduce(function (n,e) { return n + e.qty; },0);
  item.ongoingDetail = { site: events.map(function (e) { return { line:e.physicalLineId || e.incomingId,qty:e.qty,date:e.effectiveDate,basis:e.allocationMode }; }),
    unallocated:[],review:[],uncounted:old.uncounted || [],writtenOff:old.writtenOff || [],draft:old.draft || {qty:0,lines:0},skuTotal:old.skuTotal || 0 };
  item.ongoingPlanningState = 'READY';
}

function _roOngoingDetailHtml_(item) {
  if (item.ongoingPlanningState === 'ERROR') return '<div class="ro-subtitle">Incoming Supply</div><div class="ro-ongoing-issues">'+_roEsc(item.ongoingPlanningError || 'ONGOING_RESULT_NOT_CONFIRMED')+'</div>';
  if (item.ongoingPlanningState === 'LOADING' || item.ongoingPlanningState === 'RECALCULATING') return '<div class="ro-expand-empty">' + _roOngoingCellHtml(item) + '</div>';
  var inc = _roIncomingProjection_(item);
  if (!inc.ready) return '<div class="ro-expand-empty">--</div>';
  var bands = [['Overdue',function (b) { return b.overdue; }],['This month ('+inc.thisLabel+')',function (b) { return b.thisMonth; }]];
  inc.labels.forEach(function (label,i) { bands.push([label,function (b) { return b.next[i]; }]); });
  bands.push(['Later',function (b) { return b.later; }],['Undated',function (b) { return b.undated; }],['Total',function (b) { return b.total; }]);
  var rows = bands.map(function (band) { return '<tr><td>'+_roEsc(band[0])+'</td>'+[inc.site,inc.unallocated,inc.review].map(function (b) { return '<td>'+_roFmt(band[1](b))+'</td>'; }).join('')+'</tr>'; }).join('');
  if (item.ongoingPlanningState === 'READY') {
    var owned = (item.ongoingOwnershipDetail && item.ongoingOwnershipDetail.site || []).reduce(function (n,e) { return n + (typeof e.qty === 'number' && isFinite(e.qty) && e.qty >= 0 ? e.qty : 0); },0);
    rows += '<tr><td>Original site share</td><td>'+_roFmt(owned)+'</td><td colspan="2"></td></tr>';
  }
  var label = item.ongoingPlanningState === 'READY' ? 'Planning Availability' : 'Expected Completion';
  return '<div class="ro-subtitle">Incoming Supply</div><div class="ro-incoming-scroll"><table class="ro-expand-table ro-incoming-table"><thead><tr><th>'+label+'</th><th>This site</th><th>SKU unallocated</th><th>SKU needs review</th></tr></thead><tbody>'+rows+
    '<tr><td>Draft POs</td><td colspan="3">'+_roFmt(inc.draft.qty)+'</td></tr></tbody></table></div>'+
    (inc.notes.length ? '<div class="ro-ongoing-issues">'+_roEsc(inc.notes.join('; '))+'</div>' : '')+
    (inc.uncounted.length ? '<div class="ro-ongoing-issues">Not counted: '+_roEsc(inc.uncounted.join('; '))+'</div>' : '');
}

// Stock and Ongoing use separate requests, cache entries and failure states.
function _roReadOverseasAllocation_(item, ongoingOnly) {
  function recalculating() { return typeof _opGapRun_ !== 'undefined' && _opGapRun_.phase === 'RUNNING' && (typeof _opGapRunAffects_ !== 'function' || _opGapRunAffects_(item)); }
  function stockFailure(row, error) {
    var k = _roOverseasKey_(row), old = _roOverseasReads_[k];
    _roOverseasReads_[k] = old && old.state === 'READY' ? Object.assign({}, old, {refreshing:false,refreshError:error}) : {state:'ERROR',error:error};
  }
  var s = _opRecoScopeFor(item);
  if (!s) {
    if (ongoingOnly) { item.ongoingPlanningState = 'ERROR'; item.ongoingPlanningError = 'ALLOCATION_SCOPE_NOT_READY'; }
    else stockFailure(item, 'ALLOCATION_SCOPE_NOT_READY');
    return Promise.resolve();
  }
  // FULL-DISPLAY-CACHE-2: Snapshot mode reads the published ORDER_PLANNING stock unit (STOCK only; Ongoing unchanged).
  if (!ongoingOnly && _roSnapOn_() && _roSnapOpSupported_ !== false) return _roSnapReadOpStock_(item, s, false);
  var scope = {company:s.company,country:s.country,marketplace:s.marketplace}, key = (ongoingOnly ? 'ONGOING:' : 'STOCK:') + JSON.stringify(scope);
  function currentItems() { return (requestOrderState.data || []).filter(function (r) { return r.company === s.company && r.country === s.country && r.marketplace === s.marketplace; }); }
  if (ongoingOnly && recalculating()) {
    currentItems().forEach(function (r) { r.ongoingPlanningState = 'RECALCULATING'; r.ongoingPlanningError = null; });
    return Promise.resolve();
  }
  if (!(window.KM && window.KM.api && window.KM.api.getWorkspace)) {
    currentItems().forEach(function (r) {
      if (ongoingOnly) { r.ongoingPlanningState = 'ERROR'; r.ongoingPlanningError = 'ALLOCATION_API_UNAVAILABLE'; }
      else stockFailure(r, 'ALLOCATION_API_UNAVAILABLE');
    });
    return Promise.resolve();
  }
  var scopeItems = currentItems();
  if (!ongoingOnly && scopeItems.length && scopeItems.every(function (r) {
    var stock = _roOverseasReads_[_roOverseasKey_(r)];
    return stock && stock.state === 'READY' && !stock.refreshError && Date.now() - stock.at < 300000;
  })) { repaint(); return Promise.resolve(); }
  if (_roOverseasScopes_[key] && _roOverseasScopes_[key].state !== 'DEFERRED' && (ongoingOnly || _roOverseasScopes_[key].state !== 'READY') &&
      _roOverseasScopes_[key].epoch === _roOverseasAllocationEpoch_ && (_roOverseasScopes_[key].state === 'LOADING' || Date.now() - _roOverseasScopes_[key].at < 300000)) {
    var cached = _roOverseasScopes_[key];
    if (ongoingOnly) currentItems().forEach(function (r) {
      if (cached.lines) _roApplyOngoingPlan_(r,cached.lines); else { r.ongoingPlanningState = cached.state === 'ERROR' ? 'ERROR' : 'LOADING'; r.ongoingPlanningError = cached.error || null; }
    });
    else if (cached.state === 'ERROR') currentItems().forEach(function (r) {
      var stock = _roOverseasReads_[_roOverseasKey_(r)];
      if (!stock || stock.state === 'LOADING') stockFailure(r, cached.error || 'ALLOCATION_READ_FAILED');
    });
    repaint(); return cached.promise;
  }
  var epoch = _roOverseasAllocationEpoch_, record = {state:'LOADING',epoch:_roOverseasAllocationEpoch_,at:Date.now()};
  var items = currentItems();
  // AZR-C: a stock read for rows that already show a confirmed value is a REFRESH (the value stays on screen,
  // labelled Updating...). Refreshes queue behind first loads so they can never starve Ongoing.
  var refresh = !ongoingOnly && items.length > 0 && items.every(function (r) { var o = _roOverseasReads_[_roOverseasKey_(r)]; return !!(o && o.state === 'READY'); });
  _roOverseasScopes_[key] = record;
  items.forEach(function (r) {
    if (ongoingOnly) { r.ongoingPlanningState = 'LOADING'; return; }
    var k = _roOverseasKey_(r), old = _roOverseasReads_[k];
    _roOverseasReads_[k] = old && old.state === 'READY' ? Object.assign({}, old, {refreshing:true,refreshError:null}) : {state:'LOADING'};
  });
  function repaint() {
    // AZR-C: one row-key map per repaint (was a full data scan per visible row); first match wins as before.
    var wrappers = document.querySelectorAll('[data-rowkey]'), byKey = null;
    if (wrappers.length) {
      byKey = Object.create(null);
      (requestOrderState.data || []).forEach(function (r) { var k = _roRowKey(r); if (!(k in byKey)) byKey[k] = r; });
    }
    Array.prototype.forEach.call(wrappers, function (wrapper) {
      var found = byKey[wrapper.getAttribute('data-rowkey')];
      var cell = wrapper.querySelector('[data-overseas-allocation]');
      if (cell && found) cell.innerHTML = _roOverseasCell_(found);
      var siteCell = wrapper.querySelector('[data-ro-site-stock]');
      if (siteCell && found) siteCell.innerHTML = _roSiteInventoryCell_(found);
      var ongoingCell = wrapper.querySelector('[data-ongoing-allocation]');
      if (ongoingCell && found) ongoingCell.innerHTML = _roOngoingCellHtml(found);
      var ongoingDetail = wrapper.querySelector('[data-ongoing-detail]');
      if (ongoingDetail && found) ongoingDetail.innerHTML = _roOngoingDetailHtml_(found);
      var detail = wrapper.querySelector('[data-overseas-allocation-detail]');
      if (detail && found) detail.innerHTML = _roOverseasDetailHtml_(found);
    });
  }
  repaint();
  function fetchPage(page) { return window.KM.api.getWorkspace('recommendation', {
    scope:scope, planningProduct:'ORDER_PLANNING', readPurpose:ongoingOnly ? 'ONGOING_DISPLAY' : 'STOCK_DISPLAY', filters:{}, pagination:{page:page,size:100}, include:{diagnostics:true}
  }); }
  record.promise = new Promise(function (resolve) { _roOverseasQueue_.push({epoch:epoch,stockOnly:!ongoingOnly,refresh:refresh,resolve:resolve,run:function () {
  if (ongoingOnly && recalculating()) { record.state = 'DEFERRED'; currentItems().forEach(function (r) { r.ongoingPlanningState = 'RECALCULATING'; }); repaint(); return Promise.resolve(); }
  return Promise.resolve().then(function () { return fetchPage(1); }).then(function (env) {
    return _roAllocationPages_(env, fetchPage, scope, function () { return epoch === _roOverseasAllocationEpoch_; });
  }).then(function (env) {
    if (epoch !== _roOverseasAllocationEpoch_) return;
    items = currentItems();
    if (!env || env.success !== true || !env.meta || ['DAILY_3PL_V1','WAREHOUSE_STOCK_18D_FC_V1'].indexOf(env.meta.warehouseAllocationVersion) === -1) throw Error(env && env.errors && env.errors.map(function (e) { return e.message || e.code; }).join('; ') || 'ALLOCATION_NOT_CONFIRMED');
    var lines = env.data && env.data.lines || [];
    if (ongoingOnly) {
      if (env.meta.readPurpose !== 'ONGOING_DISPLAY') throw Error('ONGOING_DISPLAY_ENDPOINT_NOT_READY');
      record.lines = lines; items.forEach(function (r) { _roApplyOngoingPlan_(r, lines); }); record.state = 'READY'; return;
    }
    if (env.meta.readPurpose !== 'STOCK_DISPLAY') throw Error('STOCK_DISPLAY_ENDPOINT_NOT_READY');
    record.lines = lines;
    var adopted = {};
    lines.forEach(function (line) {
      var a = line && line.overseasAllocation;
      if (!a || a.calculationDate !== env.meta.calculationDate || a.planningProduct !== 'ORDER_PLANNING' || ['DAILY_3PL_V1','WAREHOUSE_STOCK_18D_FC_V1'].indexOf(a.version) === -1 || !Array.isArray(a.siteAllocations)) return;
      a.siteAllocations.forEach(function (r) {
        if (r.company !== scope.company || r.country !== scope.country || r.sku !== line.sku ||
            r.marketplace !== scope.marketplace || ['self_fulfilled','platform_fulfilled'].indexOf(r.fulfillmentModel) < 0 ||
            typeof r.openingQty !== 'number' || !isFinite(r.openingQty) || r.openingQty < 0 ||
            typeof r.incomingQty !== 'number' || !isFinite(r.incomingQty) || r.incomingQty < 0) return;
        _roOverseasReads_[_roOverseasKey_(r)] = { state: 'READY', qty: r.openingQty, incoming: r.incomingQty, siteKey: r.siteKey,
          reconciliation: a.reconciliation || [], at: Date.now(), calculationDate: a.calculationDate };
        adopted[_roOverseasKey_(r)] = true;
      });
    });
    items.forEach(function (r) {
      var k = _roOverseasKey_(r); if (adopted[k]) return;
      var mine = lines.filter(function (l) { return l.sku === r.sku; });
      var reasons = mine.filter(function (l) { return l.blocked; }).map(function (l) { return l.blockedReason; });
      if (mine.length && !reasons.length && mine.every(function (l) { return l.recommendationMode === 'STOCK_DISPLAY' && l.platformOverseasStatus && l.platformOverseasStatus.state === 'EMPTY'; })) _roOverseasReads_[k] = {state:'READY',qty:0,incoming:0,at:Date.now()};
      else {
        record.error = reasons.join('; ') || mine.map(function (l) { return l.platformOverseasStatus && l.platformOverseasStatus.reason; }).filter(Boolean).join('; ') || 'ALLOCATION_SITE_NOT_CONFIRMED';
        stockFailure(r, record.error); record.state = 'ERROR';
      }
    });
    if (record.state !== 'ERROR') record.state = 'READY';
  }).catch(function (error) {
    if (epoch !== _roOverseasAllocationEpoch_) return;
    if (ongoingOnly && recalculating()) { record.state = 'DEFERRED'; currentItems().forEach(function (r) { r.ongoingPlanningState = 'RECALCULATING'; }); return; }
    record.error = String(error && error.message || error);
    items = currentItems();
    if (epoch === _roOverseasAllocationEpoch_) items.forEach(function (r) {
      if (ongoingOnly) { r.ongoingPlanningState = 'ERROR'; r.ongoingPlanningError = record.error; }
      else stockFailure(r, record.error);
    });
    record.state = 'ERROR';
  }).then(function () { record.at = Date.now(); if (epoch === _roOverseasAllocationEpoch_) repaint(); });
  }}); });
  _roDrainOverseasAllocation_();
  return record.promise;
}
// AZR-C queue policy (two slots, unchanged):
//  1. first-load stock is picked first, but never takes the second slot while an Ongoing read waits and none runs,
//     so one Ongoing read always progresses (previously Ongoing ran only after every stock read, one at a time,
//     and a five-minute stock refresh cycle could keep it waiting indefinitely);
//  2. with no first-load stock waiting, Ongoing may use both slots;
//  3. refreshes of already-confirmed stock values run last.
// Jobs of an old epoch are settled without running; every job's promise settles and its slot is released.
function _roDrainOverseasAllocation_() {
  function activeOngoing() { return typeof _roOverseasActiveOngoing_ === 'number' ? _roOverseasActiveOngoing_ : 0; }
  function nextJob() {
    var q = _roOverseasQueue_, stock = -1, ongoing = -1, refresh = -1, i;
    for (i = 0; i < q.length; i++) {
      if (q[i].stockOnly && q[i].refresh) { if (refresh < 0) refresh = i; }
      else if (q[i].stockOnly) { if (stock < 0) stock = i; }
      else if (ongoing < 0) ongoing = i;
    }
    var stockActive = _roOverseasActive_ - activeOngoing();
    if (stock >= 0 && (ongoing < 0 || stockActive === 0 || activeOngoing() > 0)) return stock;
    if (ongoing >= 0) return ongoing;
    return refresh;
  }
  while (_roOverseasActive_ < 2 && _roOverseasQueue_.length) {
    var job = _roOverseasQueue_.splice(nextJob(), 1)[0];
    if (job.epoch !== _roOverseasAllocationEpoch_) { job.resolve(); continue; }
    var isOngoing = !job.stockOnly;
    _roOverseasActive_++; if (isOngoing) _roOverseasActiveOngoing_ = activeOngoing() + 1;
    (function (j, ongoingJob) { Promise.resolve().then(j.run).catch(function () {}).then(function () {
      _roOverseasActive_--; if (ongoingJob) _roOverseasActiveOngoing_ = activeOngoing() - 1; j.resolve(); _roDrainOverseasAllocation_();
    }); })(job, isOngoing);
  }
}
function _roAutoOverseasAllocation_(items) {
  _roAllocationVisibleItems_ = items || [];
  if (!requestOrderState.searched || !_roUseDb()) return;
  _roRefreshSiteInventory_(items);
  var seen = {}, scopes = [];
  (items || []).forEach(function (item) { var key = _opMatScopeKey_(item); if (!seen[key]) { seen[key] = true; scopes.push(item); } });
  scopes.forEach(function (item) { _roReadOverseasAllocation_(item); });
  scopes.forEach(function (item) { _roReadOverseasAllocation_(item, true); });
}

// Map ONE canonical destination-node API line → the fields the subsection renders (direct passthrough; no ||0).
function _opRecoMapLine(L) {
  L = L || {};
  return {
    recommendationLineId: L.recommendationLineId, recommendationMode: L.recommendationMode,
    sku: L.sku, siteSku: L.siteSku, destinationType: L.destinationType, destinationKey: L.destinationKey,
    destinationLabel: L.destinationLabel || L.destinationRefId || L.warehouseId || L.marketplaceId || null,
    warehouseId: L.warehouseId || null, marketplaceId: L.marketplaceId || null,
    allocatedForecastQty: _opNumOrNull(L.allocatedForecastQty),
    currentStockQty: _opNumOrNull(L.currentStockQty), qualifiedIncomingQty: _opNumOrNull(L.qualifiedIncomingQty),
    incomingCompleteness: (L.incomingCompleteness == null ? null : String(L.incomingCompleteness)),
    calculatedGap: _opNumOrNull(L.calculatedGap), allocatedSupplyQty: _opNumOrNull(L.allocatedSupplyQty),
    recommendedQty: _opNumOrNull(L.recommendedQty), provisionalOrderNeed: _opNumOrNull(L.provisionalOrderNeed),
    residualShortageQty: _opNumOrNull(L.residualShortageQty),
    blocked: L.blocked === true, blockedReason: (L.blockedReason == null ? null : String(L.blockedReason)),
    formulaVersion: (L.formulaVersion == null ? null : String(L.formulaVersion)),
    sourceDataAsOf: (L.sourceDataAsOf == null ? null : String(L.sourceDataAsOf)),
    // F1-4B-FM3d: additive per-tier monthly projection (server/KMTPP-owned). Direct passthrough (no || 0 — a
    // legitimate 0 is preserved; a missing tier field stays null so the UI renders "—", never a fabricated 0).
    monthlyProjection: Array.isArray(L.monthlyProjection) ? L.monthlyProjection.map(function (t) {
      t = t || {};
      return { tier: (t.tier == null ? null : String(t.tier)), month: (t.month == null ? null : String(t.month)),
        openingSupplyQty: _opNumOrNull(t.openingSupplyQty), incomingAddedQty: _opNumOrNull(t.incomingAddedQty),
        demandQty: _opNumOrNull(t.demandQty), coveredQty: _opNumOrNull(t.coveredQty),
        remainingSupplyQty: _opNumOrNull(t.remainingSupplyQty), remainingGapQty: _opNumOrNull(t.remainingGapQty),
        suggestedOrderQty: _opNumOrNull(t.suggestedOrderQty),
        // R12: the live 42_ projection's merged-production ledger, carried verbatim (KMCALC.planMergedProduction owns it; no page math)
        productionBasis: (t.productionBasis == null || t.productionBasis === '') ? null : String(t.productionBasis), productionBatchQty: _opNumOrNull(t.productionBatchQty),
        newProductionNeedQty: _opNumOrNull(t.newProductionNeedQty), periodUseQty: _opNumOrNull(t.periodUseQty), carryInQty: _opNumOrNull(t.carryInQty), carryOutQty: _opNumOrNull(t.carryOutQty),
        productionTimingStatus: (t.productionTimingStatus == null ? null : String(t.productionTimingStatus)), productionTimingReason: (t.productionTimingReason == null ? null : String(t.productionTimingReason)),
        productionLatestOrderDate: (t.productionLatestOrderDate == null ? null : String(t.productionLatestOrderDate)) };
    }) : null,
    // D5-V3-R5F FE-WARNINGS - THE EIGHT WARNING FIELDS 42_ PUTS ON EVERY CALCULATED LINE (docs/WARNING_CONTRACT.md).
    // Carried exactly as received, never computed or repaired; an absent field becomes an empty array, which the
    // contract defines as "nothing to warn". Written inline because repo suites evaluate this region with stubs.
    incomingDateSources: Array.isArray(L.incomingDateSources) ? L.incomingDateSources.slice() : [],
    arrivalUndetermined: Array.isArray(L.arrivalUndetermined) ? L.arrivalUndetermined.slice() : [],
    shippedEtaMissing: Array.isArray(L.shippedEtaMissing) ? L.shippedEtaMissing.slice() : [],
    inventoryShares: Array.isArray(L.inventoryShares) ? L.inventoryShares.slice() : [],
    inventoryShareUnknown: Array.isArray(L.inventoryShareUnknown) ? L.inventoryShareUnknown.slice() : [],
    inventoryShareReconciliation: Array.isArray(L.inventoryShareReconciliation) ? L.inventoryShareReconciliation.slice() : [],
    incomingAttribution: Array.isArray(L.incomingAttribution) ? L.incomingAttribution.slice() : [],
    shipmentDuplicates: {
      conflicts: (L.shipmentDuplicates && Array.isArray(L.shipmentDuplicates.conflicts)) ? L.shipmentDuplicates.conflicts.slice() : [],
      identical: (L.shipmentDuplicates && Array.isArray(L.shipmentDuplicates.identical)) ? L.shipmentDuplicates.identical.slice() : []
    },
    diagnostics: (L.diagnostics && Array.isArray(L.diagnostics.issues)) ? L.diagnostics.issues.slice() : []
  };
}
// Apply a canonical envelope → state. Failure stays visible (never masked). Lines are filtered to the
// expanded SKU and kept DISTINCT per destination (MARKETPLACE and/or one per WAREHOUSE — never merged).
function _opRecoApplyEnvelope(env, scopeKey, scope) {
  if (!env || env.success !== true) {
    var errs = (env && Array.isArray(env.errors) && env.errors.length) ? env.errors
      : [{ code: 'WORKSPACE_ERROR', message: 'Recommendation workspace request failed.', details: null }];
    var isConfig = _opRecoIsConfigCode(errs[0] && errs[0].code);   // FM2B: distinct CONFIG_NOT_READY state
    _opRecoState = _opRecoBlank(isConfig ? 'CONFIG_NOT_READY' : 'API_ERROR');
    _opRecoState.scopeKey = scopeKey; _opRecoState.sku = scope && scope.sku;
    _opRecoState.errors = errs;
    _opRecoState.requestId = (env && env.meta && env.meta.requestId) || null;
    return;
  }
  var data = env.data || {};
  var raw = Array.isArray(data.lines) ? data.lines : [];
  var mapped = raw.map(_opRecoMapLine).filter(function (m) { return String(m.sku) === String(scope.sku); });
  _opRecoState = _opRecoBlank(raw.length ? (mapped.length ? 'READY' : 'NO_LINE') : 'EMPTY');
  _opRecoState.scopeKey = scopeKey; _opRecoState.sku = scope.sku; _opRecoState.lines = mapped;
  _opRecoState.requestId = (env.meta && env.meta.requestId) || null;
  _opRecoState.calcMonth = (env.meta && env.meta.calculationMonth) || null;
  _opRecoState.planningCycle = (env.meta && env.meta.planningCycle) || null;
  _opRecoState.conflicts = (env.meta && env.meta.conflicts) || 0;
  _opRecoState.calculationDate = (env.meta && env.meta.calculationDate) || null;   // FE-WARNINGS: the "as of" of a live answer
  _opRecoState.loadedOk = true;
}
// Invalidate any in-flight request (bump seq + abort the browser response) and reset to a clean status.
function _opRecoInvalidate(status) {
  _opRecoSeq++;
  if (_opRecoAbort && _opRecoAbort.abort) { try { _opRecoAbort.abort(); } catch (e) {} }
  _opRecoAbort = null;
  _opRecoState = _opRecoBlank(status || 'DISABLED');
}
// ---- F1-4B-FM5-R1 · MATERIALIZED READ (order_planning_gap) — primary source; live is diagnostic/fallback ----
// Flag USE_MATERIALIZED_GAP_READ (default true) changes the READ SOURCE only. In materialized mode the expanded
// row READS the stored T1–T4 gap/suggested (NO recommendation.workspace.get, NO browser T-formula). Gated ALSO on
// the reader being present so the live-path tests (which stub only KM.api) keep exercising the fallback path.
function _opUseMaterializedGapRead() {
  if (typeof window !== 'undefined' && window.KM_FLAGS && typeof window.KM_FLAGS.USE_MATERIALIZED_GAP_READ === 'boolean') return window.KM_FLAGS.USE_MATERIALIZED_GAP_READ;
  return true;
}
function _opMaterializedReaderReady() { return !!(window.KM && window.KM.DB && typeof window.KM.DB.getOrderPlanningGap === 'function'); }
var _opMatCache = { key: null, bySku: {} };   // one scope (company/country/marketplace) cached; re-expand = no refetch

// =================================================================================================
// S4-R7 §3 — THE SECOND LEVEL IS PREPARED FOR THE SEARCHED SCOPE, NOT FOR THE ROW THAT WAS CLICKED.
// =================================================================================================
//
// What this replaces: expanding a row started the seven-table second-layer read AND a materialized
// gap read for that row's site. The first was once per page and the second once per site, so neither
// was N+1 per SKU — but both made the FIRST expand wait on the network, which is the thing the
// operator rule forbids.
//
// THE SCOPE VOCABULARY IS THE PAGE'S OWN. `_roScopesFromLoadedData_` already enumerates the concrete
// company|country|marketplace sites present in the searched rows and `_roScopeKey3_` already spells
// their key; the persisted-draft hydrator has used both since R6B1. Inventing a second notion of
// "scope" here would give this page two answers to the question of what it is looking at.
//
// ONE REQUEST PER DISTINCT SITE, dispatched when the rows are on screen and never from an expand.
// That is not per-SKU and it is not speculative: these are the sites the operator explicitly
// searched for, and the data is the operational detail of the rows already rendered.
//
// BOUNDED, because an All-level search can name a dozen sites and an unbounded fan-out is exactly
// the peak-pressure problem KM_SCOPED_READ_CONCURRENCY_ exists to hold down. The same width, read
// from its owner rather than copied.
var _opMatByScope_ = Object.create(null);   // scopeKey -> bySku   (no clock; see §6)
var _opMatInFlight_ = Object.create(null);  // scopeKey -> promise (dedupe; never two for one site)
var _opL2Epoch_ = 0;                        // bumped by every invalidation owner
var _opL2ScopeError_ = null;                // the last scope prefetch refusal, for the scoped Retry
function _opMatWidth_() {
  try {
    var w = window.KM.DB.getScopedReadConcurrency();
    return (typeof w === 'number' && w > 0) ? w : 2;
  } catch (e) { return 2; }
}

// A superseded answer must not land. The epoch is checked at COMMIT time, not at dispatch, because
// that is the only moment at which "is this still the world I was asked about" has an answer.
function _opMatReadScope_(scope) {
  var mkey = _roScopeKey3_(scope);
  if (_opMatByScope_[mkey]) return Promise.resolve(_opMatByScope_[mkey]);
  if (_opMatInFlight_[mkey]) return _opMatInFlight_[mkey];
  var myEpoch = _opL2Epoch_, myGen = _opGapRun_.gen, mySeq = ++_opGapReadSeq_;   // R13 §4: the run generation the read was DISPATCHED in (R14: + its read ticket)
  var mscope = { company: scope.company, country: scope.country, marketplace: scope.marketplace };
  var flight = Promise.resolve(window.KM.DB.getOrderPlanningGap(mscope)).then(function (res) {
    if (myEpoch !== _opL2Epoch_) return null;                       // STALE_L2_SCOPE_COMMIT refused
    if (!res || !res.success) { _opL2ScopeError_ = (res && res.error) || { code: 'READ_FAILED' }; return null; }
    var rows = (res.data && res.data.rows) || [];
    var bySku = {};
    rows.forEach(function (r) { if (r && r.sku != null) bySku[String(r.sku)] = r; });
    // R14 §3: a reply older than the site's recorded read never lands (neither its readiness nor its rows)
    if (!_opGapReadinessRecord_(mscope, res, myGen, mySeq, myEpoch, bySku)) return _opMatByScope_[mkey] || null;
    _opMatByScope_[mkey] = bySku;
    return bySku;
  }).catch(function (err) {
    if (myEpoch !== _opL2Epoch_) return null;
    _opL2ScopeError_ = { code: 'READ_FAILED', message: String((err && err.message) || err) };
    return null;
  });
  _opMatInFlight_[mkey] = flight;
  flight.then(function () { if (_opMatInFlight_[mkey] === flight) delete _opMatInFlight_[mkey]; });
  return flight;
}

// Prepare every site on screen. Idempotent: a site already stored or already in flight is skipped,
// so the filter re-renders that call _roRenderAll cannot turn into a second wave of reads.
function _opPrefetchL2ForCurrentScopes_() {
  if (!requestOrderState.searched) return Promise.resolve(null);
  if (!_roUseDb()) return Promise.resolve(null);
  if (!(window.KM && window.KM.DB && typeof window.KM.DB.getOrderPlanningGap === 'function')) return Promise.resolve(null);
  // The seven tables travel in the same wave, and neither waits for the other.
  try { _roEnsureL2Tables(false).then(function () { _opRepaintExpandedPanel_(); }); } catch (e) {}
  var scopes = _roScopesFromLoadedData_().filter(function (sc) {
    var k = _roScopeKey3_(sc);
    return !_opMatByScope_[k] && !_opMatInFlight_[k];
  });
  if (!scopes.length) return Promise.resolve(null);
  // THE LOOP IS EPOCH-GUARDED TOO, not only the commit.
  //
  // Checking the epoch when an answer lands stops a superseded ANSWER from committing. It does not
  // stop this loop from going on to DISPATCH the rest of a scope list that has since been
  // invalidated — and with a bounded width most of the list is still undispatched when an
  // invalidation arrives. Measured: an invalidation fired with three reads open left ten further
  // sites to be read and committed by the run that had already been superseded.
  //
  // So a worker asks before each dispatch whether the world it was started for is still the current
  // one, and stops if it is not. Whatever replaced it will prepare the sites that are now on screen.
  var next = 0, width = Math.max(1, Math.min(_opMatWidth_(), scopes.length));
  var runEpoch = _opL2Epoch_;
  function worker() {
    if (runEpoch !== _opL2Epoch_) return Promise.resolve();   // superseded: dispatch nothing more
    if (next >= scopes.length) return Promise.resolve();
    var sc = scopes[next++];
    return _opMatReadScope_(sc).then(function () { return worker(); });
  }
  var lanes = [];
  for (var i = 0; i < width; i++) lanes.push(worker());
  // R11 §2.1: the sites that just landed repaint their own Suggest Order cells - the open panel's reload is deduped when the
  // open row is another site, so it cannot be relied on to repaint them.
  return Promise.all(lanes).then(function () { _opRepaintSuggestOrderCells_(); _opRepaintExpandedPanel_(); return null; });
}

// A panel that was opened before its scope landed repaints itself when it does. It does NOT read.
function _opRepaintExpandedPanel_() {
  if (!requestOrderState.expandedRowKey) return;
  var item = (typeof _opRecoExpandedItem === 'function') ? _opRecoExpandedItem() : null;
  if (item) _opLoadMaterializedGap(item);
  else if (typeof renderRequestOrderTable === 'function') { try { renderRequestOrderTable(); } catch (e) {} }
}

// §6 — THE INVALIDATION OWNERS, and there is no clock among them. A scope model is valid until an
// authority that could have changed those rows says otherwise: the gap recalculation job finishing,
// and a second-layer FC / Target write. Both already existed and both now reach this store.
function _opInvalidateL2Scopes_() {
  _opL2Epoch_++;
  _opMatByScope_ = Object.create(null);
  _opMatInFlight_ = Object.create(null);
  _opL2ScopeError_ = null;
  _opGapReadiness_ = Object.create(null);   // R13 §4: the readiness of rows that are gone goes with them
}

// §5 — ONE scope-level read per press, never one per SKU. Clearing the recorded refusal first is
// what makes a second press after a second failure still reach the network.
function roRetryL2Scopes() {
  _opL2ScopeError_ = null;
  if (_roL2State_() === 'FAILED' && window.KM && window.KM.deferredRead) {
    // night integration 2026-10-27: the Retry must REPAINT the open panel, as the expand path does after its own load -
    // _opRepaintExpandedPanel_ only reloads the materialized gap, so a READY second layer stayed drawn as FAILED (found in
    // the whole-app browser run: the tables re-read and READY, the panel unchanged until it was collapsed and reopened)
    window.KM.deferredRead.retry(RO_L2).then(function () { if (requestOrderState.expandedRowKey) renderRequestOrderTable(); _opRepaintExpandedPanel_(); });
  }
  return _opPrefetchL2ForCurrentScopes_();
}
if (typeof window !== 'undefined') { window.roRetryL2Scopes = roRetryL2Scopes; }
// Synthesize the frozen monthlyProjection line shape from ONE stored order_planning_gap row (verbatim; no math).
function _opMatToLine(row, scope) {
  var tiers = [['T1', 't1'], ['T2', 't2'], ['T3', 't3'], ['T4', 't4']];
  // R10 P1-A: each tier keeps ITS OWN stored month, normalised to Asia/Taipei 'YYYY-MM' (Sheets hands Date cells back as UTC
  // ISO). demandQty stays null: order_planning_gap stores no same-run demand, so the page must say "unavailable" (P1-C).
  var ymOf = function (v) { return (typeof _opYmOf_ === 'function') ? _opYmOf_(v) : ((v != null && v !== '') ? String(v) : null); };
  // R12: the merged-production ledger is read ONCE through KMREC.readProductionLedger (the reader the AI Plan summary and the 47_
  // draft writer use). A legacy / fenced / broken row has productionBasis null -> every batch cell says "batch model unavailable".
  var led = _roLedgerOf_(row);
  var mp = tiers.map(function (p, ix) {
    var L = led.ok ? led.tiers[ix] : null;
    return { tier: p[0], month: ymOf(row[p[1] + '_month']),
      openingSupplyQty: null, incomingAddedQty: null, demandQty: _opNumOrNull(row[p[1] + '_demand_qty']), coveredQty: null, remainingSupplyQty: null,
      remainingGapQty: _opNumOrNull(row[p[1] + '_gap_qty']), suggestedOrderQty: _opNumOrNull(row[p[1] + '_suggested_qty']),
      productionBasis: led.ok ? led.basis : null, productionBatchQty: L ? L.batchQty : null, newProductionNeedQty: L ? L.needQty : null,
      periodUseQty: L ? L.useQty : null, carryInQty: L ? L.carryInQty : null, carryOutQty: L ? L.carryOutQty : null };
  });
  // DC2-R2 D4: a BLOCKED row (e.g. a refused allocation, RECEIVER_PRIORITY_UNRESOLVED) is shown blocked with its
  // own code; its tiers are blank, never 0.
  var blocked = String(row.calculation_status) === 'BLOCKED';
  return { recommendationMode: 'MARKETPLACE_ORDER_NEED', sku: scope.sku, siteSku: scope.siteSku || null,
    destinationType: 'MARKETPLACE', destinationLabel: 'Order Planning', blocked: blocked,
    // R10 #4: the operator form shows only the blocked reason CODE (the note's head, before any ':' list or ' | ' segment) - the
    // stored note's shipment ids and CALC identity stay in gapNote / the database, never in the rendered diagnostics.
    blockedReason: blocked ? ((String(row.note || '').split(' | ')[0].split(':')[0].trim()) || 'BLOCKED') : null, monthlyProjection: mp,
    // FE-WARNINGS: the stored note (43_ writes the warning flags into it) and the row's own calculation identity, carried
    // verbatim so the warnings box can say WHICH calculation they belong to. Display only; nothing reads them for a number.
    gapNote: (row.note == null ? '' : String(row.note)), calculationStatus: String(row.calculation_status == null ? '' : row.calculation_status),
    calculationMonth: (row.calculation_month == null || row.calculation_month === '') ? null : String(row.calculation_month),
    calculatedAt: (row.calculated_at == null || row.calculated_at === '') ? null : String(row.calculated_at) };
}
// Decode only evidence attached to this exact stored result. A legacy or mismatched note
// is not a license to reconstruct a historical calculation from today's data.
function _roGapEvidence_(row) {
  if (!row || row.calculation_status !== 'READY') return null;
  var segments = String(row.note || '').split(' | ').filter(function (s) { return s.indexOf('GAP_TRACE_V1:') === 0; });
  if (segments.length !== 1 || segments[0].length > 40000) return null;
  try {
    var p = JSON.parse(decodeURIComponent(segments[0].slice(13)));
    if (p.version !== 1 || !Array.isArray(p.parts) || !p.parts.length || p.parts.length > 40) return null;
    if (!['company', 'country', 'marketplace', 'sku'].every(function (k) { return p[k] === row[k]; }) || p.calculationMonth !== _opYmOf_(row.calculation_month)) return null;
    function qty(v) { return typeof v === 'number' && isFinite(v) && v >= 0; }
    var fields = ['openingSupplyQty', 'incomingAddedQty', 'demandQty', 'coveredQty', 'remainingSupplyQty', 'destinationGapQty', 'overseasCoveredQty', 'factoryCoveredQty', 'remainingGapQty', 'newProductionNeedQty', 'productionBatchQty', 'periodUseQty', 'carryInQty', 'carryOutQty'];
    if (!p.parts.every(function (part) {
      return /^\d{4}-\d{2}-\d{2}$/.test(part.calculationDate || '') && qty(part.openingQty) &&
        (!part.currentMonth || (part.currentMonth.month === p.calculationMonth && qty(part.currentMonth.demandQty) && Number.isInteger(part.currentMonth.remainingDays) && part.currentMonth.remainingDays >= 0 && part.currentMonth.remainingDays <= 31 &&
          (!part.currentMonth.forecast || (part.currentMonth.forecast.policy === 'READY_MISSING_ZERO_V1' && ['ACTUAL','EXPLICIT_ZERO','DEFAULT_ZERO_BLANK_MONTH','DEFAULT_ZERO_MISSING_YEAR'].indexOf(part.currentMonth.forecast.provenance) !== -1 &&
            ['regularBase','targetPct','adjustedRegular','special'].every(function (k) { return qty(part.currentMonth.forecast[k]); }) &&
            (!/^DEFAULT_ZERO_/.test(part.currentMonth.forecast.provenance) || (part.currentMonth.forecast.regularBase === 0 && part.currentMonth.forecast.adjustedRegular === 0)))))) &&
        Array.isArray(part.incoming) && part.incoming.length <= 60 &&
        Number.isInteger(part.omittedIncomingCount) && part.omittedIncomingCount >= 0 && Array.isArray(part.tiers) && part.tiers.length === 4 &&
        part.incoming.every(function (e) { return qty(e.qty) && /^\d{4}-\d{2}-\d{2}$/.test(e.date || ''); }) && part.tiers.every(function (t, i) {
          return t.tier === 'T' + (i + 1) && t.month === _opYmOf_(row['t' + (i + 1) + '_month']) && fields.every(function (f) { return qty(t[f]); }) &&
            t.remainingGapQty === Math.max(0, t.demandQty - t.coveredQty) && t.destinationGapQty === t.remainingGapQty &&
            t.newProductionNeedQty === Math.max(0, t.destinationGapQty - t.overseasCoveredQty - t.factoryCoveredQty) &&
            t.periodUseQty === t.newProductionNeedQty && Math.round((t.carryInQty + t.productionBatchQty - t.periodUseQty) * 1e9) / 1e9 === t.carryOutQty &&
            (t.productionBatchQty === 0 || (Number.isInteger(t.productionUnitsPerCarton) && t.productionUnitsPerCarton > 0));
        });
    })) return null;
    if (!['T1', 'T2', 'T3', 'T4'].every(function (tier, i) {
      return [['demandQty', 'demand_qty'], ['remainingGapQty', 'gap_qty'], ['productionBatchQty', 'suggested_qty'], ['newProductionNeedQty', 'new_production_need_qty'], ['periodUseQty', 'period_use_qty'], ['carryOutQty', 'carry_out_qty']].every(function (f) {
        return p.parts.reduce(function (n, part) { return n + part.tiers[i][f[0]]; }, 0) === _opNumOrNull(row[tier.toLowerCase() + '_' + f[1]]);
      });
    })) return null;
    var identity = _opNoteParse_(row.note);
    if (!identity.identity || identity.calcSegments !== 1 || p.parts.some(function (part) { return part.calculationDate !== identity.identity.d; })) return null;
    return p;
  } catch (e) { return null; }
}
// AZR-§6: the Current Month Remaining Demand summary reads the SAME validated same-run evidence as the Gap window
// (exact company/site/SKU, calculation month, calculation date and run identity, via _roGapEvidence_). A policy 0
// (READY_MISSING_ZERO_V1, FC not filled) is labelled apart from a source 0. No matching trace -> 待確認, never 0.
// Display only: nothing here feeds Calculate, AI Plan or Send.
function _roCurrentMonthRemainingText_(item, ev) {
  var row = (typeof _opMatRowFor_ === 'function') ? _opMatRowFor_(item) : null;
  var p = (row && !_opGapProvisionalFor_(item) && _opMatRowIsCurrent_(row)) ? _roGapEvidence_(row) : null;
  if (!p) return (ev && typeof ev.fcThisMonth === 'number' && isFinite(ev.fcThisMonth)) ? Math.round(ev.fcThisMonth).toLocaleString() : (row ? '待確認' : '--');
  if (!p.parts.every(function (part) { return !!part.currentMonth; })) return '待確認';
  var total = p.parts.reduce(function (n, part) { return n + part.currentMonth.demandQty; }, 0);
  var prov = p.parts.map(function (part) { return part.currentMonth.forecast ? part.currentMonth.forecast.provenance : 'NONE'; });
  var label = prov.every(function (x) { return /^DEFAULT_ZERO_/.test(x); }) ? '（本月 FC 未填，依規則以 0 計）'
    : prov.every(function (x) { return x === 'EXPLICIT_ZERO'; }) ? '（來源明確填 0）' : '';
  return total.toLocaleString() + label;
}
// ---- FULL-DISPLAY-CACHE-1: Factory Stock from the published snapshot (display only) ----
function _roSnapOn_() {
  return !!(typeof window !== 'undefined' && window.KMSAR && window.KMSAC && typeof window.KMSAR.enabled === 'function' && window.KMSAR.enabled(window.KM_FLAGS));
}
function _roSnapClockMonth_() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2); }
function _roSnapScope_(item) { return { company: item.company || '', country: item.country || '', marketplace: item.marketplace || '', inventoryCondition: 'NEW' }; }
var _roSnapFactoryLoads_ = {}, _roSnapFactoryResults_ = {}, _roSnapFactoryEpoch_ = 0, _roSnapFactorySuperseded_ = {};
function _roSnapFactoryLoad_(item) {
  var C = window.KMSAC, scope = _roSnapScope_(item), key = C.siteKey(scope);
  if (_roSnapFactoryLoads_[key]) return;
  var epoch = _roSnapFactoryEpoch_;
  _roSnapFactoryLoads_[key] = true;
  Promise.resolve().then(function () {
    return C.load({ reader: window.KMSAR, db: window.KM && window.KM.DB, scope: scope });
  }).then(function (r) {
    if (epoch !== _roSnapFactoryEpoch_) return;   // a reset (Search / invalidation) already cleared every flag
    delete _roSnapFactoryLoads_[key];             // FULL-DISPLAY-CACHE-2 (FDC-R2): cleared on EVERY settlement
    if (r && r.superseded) {   // overtaken (generation / source write): the next paint reads ONCE more (FDC-4: bounded)
      if (_roSnapFactorySuperseded_[key]) { delete _roSnapFactorySuperseded_[key]; _roSnapFactoryResults_[key] = { state: 'ERROR', code: 'SNAPSHOT_READ_SUPERSEDED' }; }
      else _roSnapFactorySuperseded_[key] = 1;
      _roSnapRepaintFactoryCells_(); return;
    }
    delete _roSnapFactorySuperseded_[key];
    // FDC-4: an answer shown but not kept by the cache (transient) is held here for display until Search / an invalidation.
    _roSnapFactoryResults_[key] = r && (r.state === 'READY' || r.state === 'STALE') ? (r.transient && r.env ? { state: r.state, res: r } : null) : { state: (r && r.state) || 'ERROR', code: (r && r.code) || null };
    _roSnapRepaintFactoryCells_();
  }, function () {
    if (epoch !== _roSnapFactoryEpoch_) return;
    delete _roSnapFactoryLoads_[key];
    _roSnapFactoryResults_[key] = { state: 'ERROR', code: 'SNAPSHOT_LOAD_FAILED' };
    _roSnapRepaintFactoryCells_();
  });
}
// { text, title } for one row in Snapshot mode. Real zero stays 0; unknown is never shown as 0.
function _roSnapFactoryDisplay_(item) {
  var C = window.KMSAC, scope = _roSnapScope_(item), key = C.siteKey(scope);
  var hit = C.peek(scope), held = _roSnapFactoryResults_[key];
  if (!hit && held && held.res) hit = held.res;   // FDC-4: the not-kept answer of this page epoch
  if (!hit) {
    var failed = held;
    if (failed) {   // FDC-R2: shown until Search / an invalidation; never a silent retry loop
      return { text: failed.state === 'NOT_READY' ? 'Not ready' : 'Unavailable', title: 'Snapshot ' + failed.state + (failed.code ? ' (' + failed.code + ')' : '') + '. No live recalculation in Snapshot mode; use Search to try again.' };
    }
    _roSnapFactoryLoad_(item);
    return { text: 'Loading...', title: 'Reading the published snapshot' };
  }
  var snap = hit.env && hit.env.meta && hit.env.meta.siteAllocationSnapshot;
  var unit = snap && snap.units && snap.units['FACTORY|ALL'];
  var month = unit && unit.calculationMonth ? String(unit.calculationMonth) : '';
  if (!month) return { text: 'Unavailable', title: 'Snapshot factory month unknown (SNAPSHOT_FACTORY_MONTH_UNKNOWN)' };
  if (month !== _roSnapClockMonth_()) return { text: 'Unavailable', title: 'Snapshot factory share is for ' + month + ', this page plans ' + _roSnapClockMonth_() + ' (SNAPSHOT_MONTH_MISMATCH)' };
  var f = window.KMSAR.factoryFor(hit.env, item.sku);
  if (!f) return { text: 'Unavailable', title: 'Snapshot not ready' };
  // Same states the live KMFSA display shows as a number (its total, 0 included); UNAVAILABLE / NOT_APPLICABLE / other -> unknown.
  var numeric = { OK: 1, NO_FACTORY_STOCK: 1, NOT_ELIGIBLE: 1, NO_FORECAST_DENOMINATOR: 1 };
  if (numeric[f.state] !== 1) return { text: 'Unavailable', title: 'Snapshot factory share ' + (f.state || 'UNAVAILABLE') };
  function whole(v) { return typeof v === 'number' && isFinite(v) && Math.floor(v) === v && v >= 0; }
  if (!whole(f.cn) || !whole(f.tw)) return { text: 'Unavailable', title: 'Snapshot factory share incomplete (CN ' + (f.cn == null ? '--' : f.cn) + ' / TW ' + (f.tw == null ? '--' : f.tw) + ')' };
  var stamp = window.KMSAR.taipeiStamp ? window.KMSAR.taipeiStamp(f.calculatedAt) : String(f.calculatedAt || '');
  return { text: (f.cn + f.tw).toLocaleString() + (f.stale ? ' (stale)' : ''),
    title: 'Snapshot factory share for this site: CN ' + f.cn + ' + TW ' + f.tw + (f.state !== 'OK' ? ' (' + f.state + ')' : '') + (stamp ? '; calculated ' + stamp : '') + (f.stale ? '; source changed since, recalculation pending' : '') + '. Display only.' };
}
function _roSnapRepaintFactoryCells_() {
  if (typeof document === 'undefined' || !document.querySelectorAll) return;
  var byKey = {};
  ((typeof requestOrderState !== 'undefined' && requestOrderState.data) || []).forEach(function (it) { var k = _roRowKey(it); if (!(k in byKey)) byKey[k] = it; });
  Array.prototype.forEach.call(document.querySelectorAll('[data-rowkey]'), function (w) {
    var cell = w.querySelector('[data-ro-factory-stock]'), it = byKey[w.getAttribute('data-rowkey')];
    if (!cell || !it || it.factorySource !== 'SNAPSHOT') return;
    var d = _roSnapFactoryDisplay_(it);
    cell.textContent = d.text;
    if (cell.setAttribute) cell.setAttribute('title', d.title);
  });
}
function _roSnapFactoryReset_() { _roSnapFactoryEpoch_++; _roSnapFactoryLoads_ = {}; _roSnapFactoryResults_ = {}; _roSnapFactorySuperseded_ = {}; }
// Coherence with the shared cache: an invalidation (source write, session change, manual refresh) lets the next paint
// read again, and Order Planning's own confirmed overseas values become due for their existing refresh.
if (typeof window !== 'undefined' && window.KMSAC && typeof window.KMSAC.subscribe === 'function') {
  window.KMSAC.subscribe(function (evt) {
    // FULL-DISPLAY-CACHE-2: a newer generation replaced a cached answer -> repaint (the next paint reads it).
    if (evt && evt.type === 'DROPPED') { _roSnapRepaintFactoryCells_(); if (evt.view === 'ORDER_PLANNING_STOCK') _roSnapOpDropped_(); return; }
    if (!evt || evt.type !== 'INVALIDATED') return;
    _roSnapFactoryReset_();
    _roSnapOpReset_();
    if (evt.reason === 'SOURCE_WRITE' || evt.reason === 'SESSION_CHANGED') {
      Object.keys(_roOverseasReads_).forEach(function (k) { var r = _roOverseasReads_[k]; if (r && r.state === 'READY') r.at = 0; });
    }
  });
}
function _roFactoryStockText_(item) {
  if (item && item.factorySource === 'SNAPSHOT' && _roSnapOn_()) return _roSnapFactoryDisplay_(item).text;
  var value = item && item.factoryStock;
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return 'Unavailable';
  var qty = _opNumOrNull(value);
  return qty === null || qty < 0 ? 'Unavailable' : qty.toLocaleString();
}
function _roFactoryAppliedText_(item) {
  var row = _opMatRowFor_(item);
  var provisional = _opGapProvisionalFor_(item);
  if (provisional) return provisional.text || 'Not confirmed';
  if (!_opMatRowIsCurrent_(row)) return '--';
  var p = _roGapEvidence_(row);
  if (!p) return 'Recalc needed';
  return p.parts.reduce(function (sum, part) { return sum + part.tiers.reduce(function (n, t) { return n + t.factoryCoveredQty; }, 0); }, 0).toLocaleString();
}
function _roGapLink_(tier, value, loading) {
  if (typeof value !== 'number' || !isFinite(value)) return _opRecoFmtQty(null, loading);
  return '<button type="button" class="ro-gap-link" data-gap-proof="' + tier + '" onclick="roOpenGapProof(this)" aria-label="查看 ' + tier + ' 缺口 ' + value + ' 的計算說明">' + _roEsc(value.toLocaleString()) + '</button>';
}
function roOpenGapProof(button) {
  var item = _opRecoExpandedItem(), tier = button && button.getAttribute('data-gap-proof');
  if (!item || !/^T[1-4]$/.test(tier || '')) return;
  var row = _opMatRowFor_(item), p = !_opGapProvisionalFor_(item) && _opMatRowIsCurrent_(row) ? _roGapEvidence_(row) : null;
  var html = '<p>這筆結果沒有可核對的原始計算明細，暫時無法說明。請確認後端已更新，再執行 Calculate。這裡不會用目前庫存推算過去的結果，也不會把缺失資料當成 0。</p>';
  if (p) {
    var ix = Number(tier.slice(1)) - 1, num = function (n) { return _roEsc(n.toLocaleString()); };
    html = '<p class="ro-gap-context">' + _roEsc([row.company, row.country, row.marketplace, row.sku].join(' / ')) + '<br>' + _roEsc(tier + ' · ' + _opYmOf_(row[tier.toLowerCase() + '_month']) + ' · 計算基準日 ' + p.parts[0].calculationDate) + '</p>';
    var totalGap = p.parts.reduce(function (n, part) { return n + part.tiers[ix].destinationGapQty; }, 0);
    var totalBatch = p.parts.reduce(function (n, part) { return n + part.tiers[ix].productionBatchQty; }, 0);
    html += '<dl class="ro-gap-totals"><div><dt>本期缺口</dt><dd>' + num(totalGap) + '<small> 件</small></dd></div><div><dt>本期建議新下單</dt><dd>' + num(totalBatch) + '<small> 件</small></dd></div></dl>' +
      '<p class="ro-gap-note">缺口還沒扣除分配給本站的海外倉與工廠供給，因此不等於新下單量。新下單量還會扣除前期整箱餘量，再向上湊整箱。</p>';
    p.parts.forEach(function (part, index) {
      var t = part.tiers[ix], f = t.forecast;
      html += '<section class="ro-gap-proof-part">' + (p.parts.length > 1 ? '<h4>供給明細 ' + (index + 1) + '（各筆加總為上方總數）</h4>' : '') + '<ol class="ro-gap-steps">';
      html += '<li><h4>先算本期需要多少貨</h4>';
      if (f && [f.regularBase, f.targetPct, f.adjustedRegular, f.special].every(function (n) { return typeof n === 'number' && isFinite(n); })) html += '<p>一般銷售預測 ' + num(f.regularBase) + ' × 目標 ' + num(f.targetPct) + '%，四捨五入後為 ' + num(f.adjustedRegular) + '；再加活動需求 ' + num(f.special) + '。</p><p class="ro-gap-equation">' + num(f.adjustedRegular) + ' + ' + num(f.special) + ' = <strong>' + num(t.demandQty) + ' 件需求</strong></p>';
      else html += '<p class="ro-gap-equation">本輪確認的需求為 <strong>' + num(t.demandQty) + ' 件</strong>。</p>';
      html += '</li><li><h4>扣掉需求日期前能用到的貨</h4>';
      if (part.currentMonth) {
        var cm = part.currentMonth, beforeIncoming = part.incoming.filter(function (e) { return e.date <= cm.requiredByDate; }).reduce(function (n, e) { return n + e.qty; }, 0);
        if (cm.forecast) html += /^DEFAULT_ZERO_/.test(cm.forecast.provenance)
          ? '<p class="ro-gap-note">本月一般 FC 沒有填值，依已核准規則以 0 計算，不是來源明確填了 0。已確認的活動需求 ' + num(cm.forecast.special) + ' 件仍保留。</p>'
          : '<p class="ro-gap-note">本月一般 FC 來源已填 ' + num(cm.forecast.regularBase) + ' 件' + (cm.forecast.provenance === 'EXPLICIT_ZERO' ? '（明確填 0）' : '') + '，活動需求另計。</p>';
        var beforeCovered = Math.min(part.openingQty + beforeIncoming, cm.demandQty);
        html += '<p>先處理 ' + _roEsc(cm.month) + ' 剩餘 ' + num(cm.remainingDays) + ' 天的需求 ' + num(cm.demandQty) + ' 件。期初可用 ' + num(part.openingQty) + '，加本月底前到貨 ' + num(beforeIncoming) + '，先抵用 ' + num(beforeCovered) + ' 件。</p>';
        html += '<p class="ro-gap-equation">' + num(part.openingQty) + ' + ' + num(beforeIncoming) + ' − ' + num(beforeCovered) + ' = <strong>' + num(part.openingQty + beforeIncoming - beforeCovered) + ' 件留到 T1</strong></p>';
        if (beforeCovered < cm.demandQty) html += '<p class="ro-gap-note">本月另有 ' + num(cm.demandQty - beforeCovered) + ' 件未被現有供給滿足；這不是本期 ' + _roEsc(tier) + ' 的需求，不會再加一次。</p>';
      } else html += '<p class="ro-gap-warning"><strong>本月需求待確認：</strong>這筆結果沒有本月剩餘需求明細，不能判定為已確認的 0。本輪未扣這一項，請先確認本月 FC 再下單。</p><p>期初可用 ' + num(part.openingQty) + ' 件；較早到貨仍會結轉到 T1。</p>';
      html += '<p>本期需求日是 <strong>' + _roEsc(t.month + '-01') + '</strong>。依到貨日期與前期消耗，本期可抵用 <strong>' + num(t.coveredQty) + ' 件</strong>。</p>';
      html += '<div class="ro-gap-table-wrap"><table><caption>現有庫存與已確認到貨的逐期流向</caption><thead><tr><th>期間</th><th>期初</th><th>期內到貨</th><th>抵用需求</th><th>期末</th></tr></thead><tbody>' + part.tiers.slice(0, ix + 1).map(function (r) { return '<tr><th>' + _roEsc(r.tier) + '</th><td>' + num(r.openingSupplyQty) + '</td><td>' + num(r.incomingAddedQty) + '</td><td>' + num(r.coveredQty) + '</td><td>' + num(r.remainingSupplyQty) + '</td></tr>'; }).join('') + '</tbody></table></div>';
      html += '<p class="ro-gap-note">期內到貨不一定趕得上當月 1 日；較晚到貨留到後期使用，不會拿來抵較早的需求。</p><p class="ro-gap-equation">需求 ' + num(t.demandQty) + ' − 可抵用 ' + num(t.coveredQty) + ' = <strong>缺口 ' + num(t.destinationGapQty) + ' 件</strong></p>' + (t.destinationGapQty === 0 ? '<p>現有供給已足夠，本期沒有缺口。</p>' : '') + '</li>';
      html += '<li><h4>再扣分配給本站的海外倉與工廠供給</h4><p>海外倉抵用 ' + num(t.overseasCoveredQty) + ' 件，工廠現貨抵用 ' + num(t.factoryCoveredQty) + ' 件。兩者都是本輪實際分配給本站、本期可抵扣的數量，不是整個倉庫的總量，也不會再次扣掉前一步已計入的貨。</p><p class="ro-gap-equation">' + num(t.destinationGapQty) + ' − ' + num(t.overseasCoveredQty) + ' − ' + num(t.factoryCoveredQty) + ' = <strong>新生產需求 ' + num(t.newProductionNeedQty) + ' 件</strong></p></li>';
      html += '<li><h4>扣前期餘量，再湊整箱</h4><p>前期新生產批量還剩 ' + num(t.carryInQty) + ' 件可用；本期還需補 ' + num(Math.max(0, t.newProductionNeedQty - t.carryInQty)) + ' 件。</p>';
      if (Number.isInteger(t.productionUnitsPerCarton) && t.productionUnitsPerCarton > 0) html += '<p class="ro-gap-equation">' + num(Math.max(0, t.newProductionNeedQty - t.carryInQty)) + ' ÷ 每箱 ' + num(t.productionUnitsPerCarton) + ' 件，向上取整箱 = <strong>建議新下單 ' + num(t.productionBatchQty) + ' 件</strong></p>';
      else html += '<p>本輪沒有可用的整箱規格，無法解釋整箱換算；已儲存的建議數量為 ' + num(t.productionBatchQty) + ' 件。</p>';
      html += '<p>本期新下單 ' + num(t.productionBatchQty) + ' + 前期餘量 ' + num(t.carryInQty) + ' − 本期使用 ' + num(t.periodUseQty) + ' = <strong>留到下期 ' + num(t.carryOutQty) + ' 件</strong>。餘量會接著抵後期，不會每期重買一次。</p></li></ol>';
      html += '<details class="ro-gap-technical"><summary>來源追溯與技術明細</summary><p>期初來源：' + _roEsc(part.openingSource) + '</p>';
      if (part.incoming.length) html += '<div class="ro-gap-table-wrap"><table><thead><tr><th>來源／識別碼</th><th>可用日期</th><th>已分配件數</th></tr></thead><tbody>' + part.incoming.map(function (e) { return '<tr><td>' + _roEsc((e.source || '到貨') + ' / ' + e.id) + '</td><td>' + _roEsc(e.date) + '</td><td>' + num(e.qty) + '</td></tr>'; }).join('') + '</tbody></table></div>';
      if (part.omittedIncomingCount) html += '<p>另有 ' + num(part.omittedIncomingCount) + ' 筆來源未列出；逐期總數已包含這些到貨。</p>';
      html += '<p>計算批次：' + _roEsc(_opNoteParse_(row.note).identity.run) + '</p><p>需求來源：fc_regular_forecast、fc_target_rules、fc_special_events。供給來源：本輪庫存與已確認的出貨／採購分配。</p></details></section>';
    });
    html += '<p class="ro-gap-context">以上只說明這次已儲存的計算，不會重新計算、不會修改計畫，也不會送出訂單。建議新下單量不代表已確認能準時到貨；交期仍須另行確認。</p>';
  }
  _roOpenModal('缺口怎麼算？', '<div class="ro-gap-proof" lang="zh-Hant">' + html + '</div>', { gapProof: true });
}
if (typeof window !== 'undefined') window.roOpenGapProof = roOpenGapProof;
function _opLoadMaterializedGap(item) {
  var scope = _opRecoScopeFor(item);
  if (!scope) { _opRecoInvalidate('CONTEXT_NOT_READY'); _opRecoRerender(); return null; }
  var scopeKey = _opRecoKey(scope);
  if (_opRecoState.scopeKey === scopeKey && _opRecoState.loadedOk) return null;   // dedupe (re-render / re-expand)
  var mscope = { company: scope.company, country: scope.country, marketplace: scope.marketplace };
  var mkey = JSON.stringify(mscope);
  // S4-R7 — THE SITE HAS ONE KEY, AND FOR A WHILE IT HAD TWO. `_opMatCache.key` has always been the
  // JSON spelling; the prefetch store below is keyed by `_roScopeKey3_`, which is the page's own
  // canonical scope key and is what §3 says to reuse. Two spellings of one site meant the lookup
  // never hit and every first expand still paid for a scope that was already in memory - measured
  // as one orderPlanningGap.get per expand with twenty-three requests already spent preparing it.
  var skey = _roScopeKey3_(mscope);
  function applyFromCache() {
    var row = _opMatCache.bySku[String(scope.sku)] || null;
    if (!row) { _opRecoState = _opRecoBlank('NOT_CALCULATED'); }
    else { _opRecoState = _opRecoBlank('READY'); _opRecoState.lines = [_opMatToLine(row, scope)]; _opRecoState.calcMonth = row.calculation_month || null; }
    _opRecoState.scopeKey = scopeKey; _opRecoState.sku = scope.sku; _opRecoState.loadedOk = true; _opRecoRerender();
    _opRepaintSuggestOrderCells_();   // FM5-R4UI-R5 §6A: refresh the main-table top Suggest Order cells from the cache
  }
  if (_opMatCache.key === mkey) { applyFromCache(); return null; }
  // S4-R7 §3 — THE SCOPE WAS PREPARED WHEN THE ROWS WERE. Pointing _opMatCache at the stored rows
  // costs nothing and leaves its meaning exactly as it was: the site of the row that is open. Every
  // existing consumer of _opMatCache.bySku — the Suggest Order repaint, the recommendation DTO
  // builder — therefore sees what it has always seen.
  if (_opMatByScope_[skey]) {
    _opMatCache = { key: mkey, bySku: _opMatByScope_[skey] };
    applyFromCache();
    return null;
  }
  // NOT PREPARED YET. This is where a per-SKU read would go and deliberately does not: the prefetch
  // for this site is either in flight or has been refused, and in both cases starting another read
  // here is the N+1 the operator rule forbids. Attach if one is running; otherwise say so.
  if (_opMatInFlight_[skey]) {
    _opRecoState = _opRecoBlank('LOADING'); _opRecoState.scopeKey = scopeKey; _opRecoState.sku = scope.sku;
    _opRecoRerender();
    // R10 P1-B: a LATE answer for this site re-applies only if THIS row is still the open one - otherwise it would take the
    // single read state away from the row the operator switched to (late response / fast scope switch).
    _opMatInFlight_[skey].then(function () { if (requestOrderState.expandedRowKey && requestOrderState.expandedRowKey === _roRowKey(item)) _opLoadMaterializedGap(item); });
    return null;
  }
  if (_opL2ScopeError_) {
    _opRecoState = _opRecoBlank('API_ERROR'); _opRecoState.scopeKey = scopeKey; _opRecoState.sku = scope.sku;
    _opRecoState.errors = [_opL2ScopeError_];
    _opRecoRerender();
    return null;
  }
  var my = ++_opRecoSeq, myGen = _opGapRun_.gen, mySeq = ++_opGapReadSeq_, myEpoch = _opL2Epoch_;
  _opRecoState = _opRecoBlank('LOADING'); _opRecoState.scopeKey = scopeKey; _opRecoState.sku = scope.sku; _opRecoState.seq = my;
  _opRecoRerender();
  return Promise.resolve(window.KM.DB.getOrderPlanningGap(mscope)).then(function (res) {
    if (my !== _opRecoSeq) return;
    if (!res || !res.success) { _opRecoState = _opRecoBlank('API_ERROR'); _opRecoState.scopeKey = scopeKey; _opRecoState.sku = scope.sku; _opRecoState.errors = [(res && res.error) || { code: 'READ_FAILED', message: 'materialized gap read failed' }]; _opRecoRerender(); return; }
    var rows = (res.data && res.data.rows) || [];
    var bySku = {}; rows.forEach(function (r) { if (r && r.sku != null) bySku[String(r.sku)] = r; });
    // R14 §3: a reply older than the site's recorded read (or from before an invalidation) does not record; the newer store is used if
    // there is one, otherwise these rows stay unvouched (Not confirmed) until a read that does record.
    if (!_opGapReadinessRecord_(mscope, res, myGen, mySeq, myEpoch, bySku) && _opMatByScope_[skey]) bySku = _opMatByScope_[skey];
    _opMatCache = { key: mkey, bySku: bySku };
    applyFromCache();
  }).catch(function (err) {
    if (my !== _opRecoSeq) return;
    _opRecoState = _opRecoBlank('API_ERROR'); _opRecoState.scopeKey = scopeKey; _opRecoState.sku = scope.sku;
    _opRecoState.errors = [{ code: 'READ_FAILED', message: String(err && err.message || err) }]; _opRecoRerender();
  });
}
// FM5-R4UI-R5 §6A — the top Suggest Order actionable total = materialized t1+t2+t3 suggested (READY only). T4 is
// visibility-only and excluded. Returns null when the SKU's row is absent / not READY / all three actionable
// values missing (→ the caller keeps its legacy placeholder). A valid 0+0+0 returns 0 (not null). No client math.
// R10 P1-B: the total is bound to the SITE (company + country + marketplace + sku) and to the CURRENT cycle. It used to read
// the one cached scope by SKU alone, so the open site's 35,840 was painted on every same-SKU site - BLOCKED ones included.
function _opMatSuggestedTotal_(item) {
  var row = _opMatRowFor_(item);
  if (!row || String(row.calculation_status) !== 'READY') return null;
  if (!_opMatRowIsCurrent_(row)) return null;   // an older cycle's total is not this cycle's suggestion
  // R12: Σ T1-T3 PRODUCTION BATCH of a validated MERGED_BATCH_V1 ledger (KMREC.readProductionLedger - the same reader as the AI Plan
  // card, the 47_ draft writer and 61_). A legacy / fenced / broken row has no total (null) unless all three stored values are 0 (a
  // real 0 under either basis, like KMREC's NO_ACTION). Never the per-tier sum of a legacy row (40/40/40 is not 120 to order).
  var led = _roLedgerOf_(row);
  if (led.ok) return led.totalBatchT1T3;
  var any = false, total = 0;
  ['t1_suggested_qty', 't2_suggested_qty', 't3_suggested_qty'].forEach(function (k) { var v = _opNumOrNull(row[k]); if (v !== null) { total += v; any = true; } });
  return (any && total === 0) ? 0 : null;
}
// R12: is this site's CURRENT READY stored row missing its batch plan (legacy row / columns not added / not recalculated)?
function _opMatBasisUnavailable_(item) {
  var row = _opMatRowFor_(item);
  if (!row || String(row.calculation_status) !== 'READY' || !_opMatRowIsCurrent_(row)) return false;
  if (_roLedgerOf_(row).ok) return false;
  return _opMatSuggestedTotal_(item) === null;
}
// The ONE resolver from a page row to its stored order_planning_gap row: the per-site store first, else the single cached
// scope ONLY when that cache is this row's site. A row whose own company/country/marketplace disagree is never returned.
function _opMatScopeKey_(s) { return [s && s.company, s && s.country, s && s.marketplace].map(function (v) { return String(v == null ? '' : v).trim().toUpperCase(); }).join('|'); }
// R14 §3: the row STORE a site's rows are read from (the per-site store first, else the single cached scope when it is this site).
function _opMatStoreFor_(item) {
  if (!item || typeof item !== 'object') return null;
  var k = _opMatScopeKey_(item), by = (typeof _opMatByScope_ !== 'undefined' && _opMatByScope_) ? (_opMatByScope_[k] || null) : null;
  if (!by && _opMatCache && _opMatCache.key) { try { if (_opMatScopeKey_(JSON.parse(_opMatCache.key)) === k) by = _opMatCache.bySku; } catch (e) {} }
  return by || null;
}
function _opMatRowFor_(item) {
  if (!item || typeof item !== 'object' || item.sku == null) return null;
  var k = _opMatScopeKey_(item), by = _opMatStoreFor_(item);
  var row = by ? (by[String(item.sku)] || null) : null;
  if (row && (row.company != null || row.country != null || row.marketplace != null) && _opMatScopeKey_(row) !== k) return null;
  return row;
}
// The row's calculation cycle (Taipei 'YYYY-MM') and whether it is the page's current Order Planning cycle (_roOpCycle_).
function _opMatRowCycle_(row) { return row ? _opYmOf_(row.calculation_month) : null; }
function _opMatRowIsCurrent_(row) {
  if (typeof _roOpCycle_ !== 'function') return true;
  var c = _opMatRowCycle_(row); return !!c && c === _roOpCycle_().cycle;
}
// Patch the main-table top Suggest Order cells in place from the materialized store (no full re-render, no calc). Each
// wrapper is resolved to ITS page row by its full row key, never by SKU.
// R11 §2.1 - THE CELL HAS ONE OWNER. The repaint used to write only when the resolver answered a number, so a row that went
// READY -> BLOCKED / older cycle / absent / read-failed kept its old READY total (35,840) as if it were current. A null answer
// now paints the unavailable marker "--" (data-ro-suggest="unavailable") - never 0, never the previous number. A READY total
// is "ready" (a real 0 stays "0"). Demo (non-placeholder) rows keep their legacy shortage-derived number ("legacy").
// =================================================================================================================================
// R13 §4 - A RUN THAT IS NOT PROVABLY COMPLETE IS NOT READY. A recalculation rewrites order_planning_gap slice by slice, so while it
// runs (or after it FAILED / was cancelled / could not be confirmed) a stored READY row may be the previous run's, a half-written
// slice, or a slice the run later turns BLOCKED. Such a site's quantities are PROVISIONAL: the main table, the panel and the AI
// Plan card say "Calculating... / Not confirmed" and show no quantity, and AI Plan does not start a draft job for it. Ready again
// only after a terminal DONE whose rows were read after it (and from the run's cycle).
// Two inputs:
//   1. the server field gap_readiness (GAP_READINESS_V1 on orderPlanningGap.get: { contract, product, state, ready, code, run_id,
//      cycle_key, job_status, finished_at, lineage }) recorded per site with the read that brought the rows. ready:true counts only
//      with state PROVEN_ABSENT / DONE, a DONE of the rows' cycle, lineage over those rows with nothing mismatched, and no client
//      transition since the read. ready:false is never ready.
//   2. the page's own run signals: the recalc start / progress / resume / refresh / failed callbacks of the real gapRecalc transport.
// R14 §3 - LIVE DATA NEEDS THE CONTRACT. On the live DB / materialized path a quantity is shown ONLY when (1) proves it. A response
// with no field (an older server), a malformed field, another contract / version / product, an unknown state, a ready DONE without
// run_id + 'YYYY-MM' cycle_key, or a ready state whose lineage is missing or does not account for exactly the READY rows of the same
// response is "Not confirmed" (code READINESS_*): no quantity, and AI Plan starts no draft for that scope. There is no "no run known
// and no field = as before" fallback any more. Nothing else can lift the fence: a status poll's NONE / no-job only restores the
// client phase it found, a reply dispatched before a newer recorded read never replaces it (per-site read sequence), a reply from
// before an invalidation never lands, and draft read-back / AI Plan summaries carry no readiness the page reads. A client-observed
// FAILED / CANCELLED run is lifted only by a later read whose DONE names another run (PROVEN_ABSENT - the server's "no job" - and the
// failed run's own id never lift it). Demo rows (no live-DB flag while the DB is not in use) keep the legacy client-only path.
// The server guard stays the final line (47_/48_ refuse on the same contract); this only stops the page presenting the numbers.
// Manual Order Qty / Note are never touched: a phase change only repaints the Suggest cells, the panel's read-only cells and the card.
var RO_GAP_READY_STATES_ = { PROVEN_ABSENT: 1, DONE: 1 };
var RO_GAP_RUN_MARK_KEY_ = 'km.op.gaprun.unconfirmed';   // a reload must not turn a failed run's partial rows ready (code + run id + scope; no data)
var _opGapRun_ = { phase: 'IDLE', code: null, runId: null, status: null, scope: null, calcMonth: null, gen: 0 };
var _opGapReadiness_ = Object.create(null);              // site key -> { g: normalized gap_readiness, gen: run generation at dispatch, seq, rows }
var _opGapReadSeq_ = 0;                                   // R14 §3: every gap read takes a ticket at DISPATCH; an older ticket never replaces a newer record
var RO_GAP_READINESS_CONTRACT_ = 'GAP_READINESS_V1';
var RO_GAP_KNOWN_STATES_ = { PROVEN_ABSENT: 1, DONE: 1, IN_FLIGHT: 1, FAILED: 1, CANCELLED_PARTIAL: 1, UNREADABLE: 1, CORRUPT: 1, UNKNOWN_STATUS: 1, VERSION_UNSUPPORTED: 1, STALE_RUN: 1 };
function _opGapRunMark_(o) {
  try {
    if (o === undefined) { var v = window.localStorage.getItem(RO_GAP_RUN_MARK_KEY_); return v ? JSON.parse(v) : null; }
    if (o) window.localStorage.setItem(RO_GAP_RUN_MARK_KEY_, JSON.stringify(o)); else window.localStorage.removeItem(RO_GAP_RUN_MARK_KEY_);
  } catch (e) {}
  return null;
}
(function () { var m = (typeof window !== 'undefined') ? _opGapRunMark_() : null;
  if (m && m.code) { _opGapRun_.phase = (m.phase === 'CANCELLED') ? 'CANCELLED' : 'FAILED'; _opGapRun_.code = String(m.code); _opGapRun_.runId = m.runId || null; _opGapRun_.scope = m.scope || null; } })();
function _opGapYm_(v) { var m = /(\d{4})-(\d{2})/.exec(String(v == null ? '' : v)); return m ? (m[1] + '-' + m[2]) : null; }
// R14 §3 - the ONE parser of the server field, from the orderPlanningGap.get response that brought the rows (data.gap_readiness only;
// never a summary / read-back copy). Always returns an object: { valid, state, ready, code, runId, cycle, jobStatus, mismatched }.
// valid:false = not a proven GAP_READINESS_V1 for ORDER_PLANNING (code READINESS_*) -> never ready.
function _opGapReadinessOf_(res) {
  var d = res && res.data, g = d ? d.gap_readiness : undefined;
  var bad = function (code) { return { valid: false, state: 'NOT_CONFIRMED', ready: false, code: code, runId: null, cycle: null, jobStatus: null, mismatched: 0 }; };
  // whole, non-negative count (written without Math.floor: this block must carry no page-side rounding - F1-4B-FM2 F6 scan)
  var isCount = function (v) { return typeof v === 'number' && isFinite(v) && v >= 0 && v % 1 === 0; };
  if (g === undefined || g === null) return bad('READINESS_MISSING');
  if (typeof g !== 'object' || Array.isArray(g)) return bad('READINESS_MALFORMED');
  if (g.contract !== RO_GAP_READINESS_CONTRACT_) return bad('READINESS_CONTRACT_UNSUPPORTED');
  if (g.product !== 'ORDER_PLANNING') return bad('READINESS_PRODUCT_MISMATCH');
  if (typeof g.state !== 'string' || typeof g.ready !== 'boolean') return bad('READINESS_MALFORMED');
  var st = g.state.trim().toUpperCase();
  if (!RO_GAP_KNOWN_STATES_[st]) return bad('READINESS_STATE_UNKNOWN');
  var ck = (typeof g.cycle_key === 'string' && /^[0-9]{4}-(0[1-9]|1[0-2])$/.test(g.cycle_key)) ? g.cycle_key : null;
  var out = { valid: true, state: st, ready: false, code: (typeof g.code === 'string' && g.code) ? g.code : null,
    runId: (typeof g.run_id === 'string' && g.run_id.trim()) ? g.run_id.trim() : null, cycle: ck,
    jobStatus: (typeof g.job_status === 'string' && g.job_status) ? g.job_status : null, mismatched: 0 };
  if (g.ready !== true || !RO_GAP_READY_STATES_[st]) return out;   // a known not-ready state names itself (ready:true on IN_FLIGHT is not ready)
  // ready:true from here - the identity must be complete and must account for exactly the rows of THIS response
  if (st === 'DONE' && (!out.runId || !ck)) return bad('READINESS_IDENTITY_MISSING');
  if (g.cycle_key != null && g.cycle_key !== '' && !ck) return bad('READINESS_IDENTITY_MISSING');
  var lin = g.lineage;
  if (!lin || typeof lin !== 'object' || Array.isArray(lin) || !isCount(lin.checked) || !isCount(lin.matching) || !isCount(lin.mismatched)) return bad('READINESS_LINEAGE_MISSING');
  if (lin.mismatched > 0) { out.state = 'STALE_RUN'; out.mismatched = lin.mismatched; return out; }
  var rows = (d && Array.isArray(d.rows)) ? d.rows : [];
  var readyRows = rows.filter(function (r) { return r && String(r.calculation_status == null ? '' : r.calculation_status).trim().toUpperCase() === 'READY'; });
  // R14 integration §3.1 - PROVEN_ABSENT = no run record exists. It can vouch for NO quantity-bearing (READY) row, whatever lineage it
  // claims (47_ R14 §2 sends STALE_RUN / GAP_ROW_NO_RUN_RECORD for exactly this; an older 47_ sent ready 1/1). Only the empty /
  // blocked-only scope (no READY row) stays a proven, number-free state.
  if (st === 'PROVEN_ABSENT' && readyRows.length > 0) { out.state = 'STALE_RUN'; out.code = 'GAP_ROW_NO_RUN_RECORD'; return out; }
  if (lin.matching !== lin.checked || lin.checked !== readyRows.length) return bad('READINESS_LINEAGE_MISMATCH');
  out.readyRows = readyRows.length;
  // a DONE vouches only for rows of its own cycle (checked over the whole response, so a scope-level question - AI Plan - is answered too)
  if (st === 'DONE' && readyRows.some(function (r) { return _opGapYm_(_opMatRowCycle_(r)) !== ck; })) { out.state = 'STALE_RUN'; return out; }
  out.ready = true;
  return out;
}
// Record the readiness of a site's read together with the row store it vouches for. Refused (returns false) when a newer read of the
// site is already recorded (seq) or the read was dispatched before an invalidation (epoch): a late reply never replaces newer evidence.
function _opGapReadinessRecord_(scope, res, gen, seq, epoch, rows) {
  var k = _opMatScopeKey_(scope), cur = _opGapReadiness_[k];
  if (typeof epoch === 'number' && typeof _opL2Epoch_ !== 'undefined' && epoch !== _opL2Epoch_) return false;
  if (cur && typeof seq === 'number' && typeof cur.seq === 'number' && cur.seq > seq) return false;
  _opGapReadiness_[k] = { g: _opGapReadinessOf_(res), gen: gen, seq: (typeof seq === 'number') ? seq : null, rows: rows || null };
  return true;
}
// Is this a LIVE-data row? A row built from the DB (the _dbPlaceholder flag the first-layer composer / DB builder set), or any row
// while the page reads the live DB. Only a row that is neither (demo mode, no DB) keeps the legacy client-only path.
function _opGapIsLiveData_(item) {
  if (item && item._dbPlaceholder) return true;
  try { return typeof _roUseDb === 'function' && !!_roUseDb(); } catch (e) { return true; }   // cannot tell -> treat as live (fail closed)
}
// Does the known run touch this site? No scope / ALL_SITES -> every site. OP expands a sub-company request to the whole company.
function _opGapRunAffects_(item) {
  var sc = _opGapRun_.scope, U = function (v) { return String(v == null ? '' : v).trim().toUpperCase(); };
  if (!sc || !sc.company || sc.mode === 'ALL_SITES') return true;
  if (U(sc.company) !== U(item && item.company)) return false;
  if (sc.mode === 'CURRENT_COMPANY' || sc.expandedForConservation) return true;
  if (sc.country && U(sc.country) !== U(item.country)) return false;
  if (sc.marketplace && U(sc.marketplace) !== U(item.marketplace)) return false;
  return true;
}
// REV22 C: SHORT business states (data not ready / failed / not confirmed). The code stays in data-ro-provisional-note and the
// debug log; it is never written on screen. Real states stay visible - nothing here pretends a figure is valid.
var RO_GAP_NOTE_NOT_CONFIRMED_ = 'Figures not confirmed — recalculate before using them.';
var RO_GAP_PROV_NOTE_ = {
  IN_FLIGHT: 'Calculating — figures not confirmed yet.',
  CHECKING: 'Checking — figures not confirmed yet.',
  FAILED: 'Last recalculation failed — figures not confirmed. Recalculate before using them.',
  CANCELLED_PARTIAL: 'Last recalculation was cancelled — figures not confirmed. Recalculate before using them.',
  UNREADABLE: RO_GAP_NOTE_NOT_CONFIRMED_,
  CORRUPT: RO_GAP_NOTE_NOT_CONFIRMED_,
  STALE_RUN: RO_GAP_NOTE_NOT_CONFIRMED_,
  RESULT_UNCONFIRMED: RO_GAP_NOTE_NOT_CONFIRMED_,
  READINESS_MISSING: RO_GAP_NOTE_NOT_CONFIRMED_,
  READINESS_MALFORMED: RO_GAP_NOTE_NOT_CONFIRMED_,
  READINESS_CONTRACT_UNSUPPORTED: 'Figures not confirmed — reload the page.',
  READINESS_PRODUCT_MISMATCH: RO_GAP_NOTE_NOT_CONFIRMED_,
  READINESS_STATE_UNKNOWN: 'Figures not confirmed — reload the page.',
  READINESS_IDENTITY_MISSING: RO_GAP_NOTE_NOT_CONFIRMED_,
  READINESS_LINEAGE_MISSING: RO_GAP_NOTE_NOT_CONFIRMED_,
  READINESS_LINEAGE_MISMATCH: RO_GAP_NOTE_NOT_CONFIRMED_,
  READINESS_NOT_LOADED: 'Data not ready yet — figures not confirmed.'
};
function _opGapProv_(code, running) {
  code = String(code || 'UNKNOWN_STATUS');
  if (!RO_GAP_PROV_NOTE_[code]) _roDiagLog_('calculation state', code);
  return { code: code, running: !!running, text: running ? 'Calculating…' : 'Not confirmed',
    note: RO_GAP_PROV_NOTE_[code] || 'Figures not confirmed.' };
}
// REV22 C - the SAFE diagnostics log: console.debug only. REV22 review F4: an ALLOW-LIST, not a redaction deny-list. Only
// short codes are ever written: a status / code is UPPER_SNAKE (A-Z 0-9 _), a request id is [A-Za-z0-9_-], an HTTP status is
// a 3-digit number. Anything else - an e.message, free text, a URL, a key=value pair, HTML - is replaced by '[omitted]' and
// never reaches the console. `detail` is either one code (string) or an object of allowed fields { status, code, codes[],
// request_id, http_status }; every other field is ignored. The tag must be plain lower-case words. Self-contained on purpose.
function _roDiagLog_(tag, detail) {
  try {
    if (typeof console === 'undefined' || typeof console.debug !== 'function') return;
    var CODE_RE = /^[A-Z][A-Z0-9_]{1,63}$/, RID_RE = /^[A-Za-z0-9_-]{4,80}$/;
    var T = String(tag || ''); if (!/^[a-z][a-z ]{0,39}$/.test(T)) T = 'event';
    var code = function (v) { v = String(v == null ? '' : v); return CODE_RE.test(v) ? v : '[omitted]'; };
    var parts = [];
    if (detail == null || typeof detail !== 'object') parts.push(code(detail));
    else {
      if (detail.status != null) parts.push('status=' + code(detail.status));
      if (detail.code != null) parts.push('code=' + code(detail.code));
      if (Array.isArray(detail.codes) && detail.codes.length) parts.push('codes=' + detail.codes.slice(0, 10).map(code).join(','));
      if (detail.request_id != null) parts.push('request_id=' + (RID_RE.test(String(detail.request_id)) ? String(detail.request_id) : '[omitted]'));
      if (detail.http_status != null) parts.push('http_status=' + (/^[1-5][0-9]{2}$/.test(String(detail.http_status)) ? String(detail.http_status) : '[omitted]'));
    }
    console.debug('[ro-diag] ' + T + ': ' + parts.join(' '));
  } catch (e) {}
}
// REV22 review F4: the recommendation read is logged as SHORT CODES only (status, error code, request id, the lines' blocked
// reason codes) and only when that summary CHANGES - never the rendered recommendation text, never on every render.
var _roRecoDiagLast_ = '';
function _roRecoDiagNote_(item) {
  try {
    var st = _opRecoState || {}, e = (st.errors && st.errors[0]) || null, codes = [];
    (st.lines || []).forEach(function (l) {
      String((l && l.blockedReason) || '').split(/[^A-Z0-9_]+/).forEach(function (c) { if (/^[A-Z][A-Z0-9_]{1,63}$/.test(c) && codes.indexOf(c) < 0) codes.push(c); });
    });
    if (st.status === 'DISABLED' || st.status === 'LOADING') return;   // nothing settled yet - no log line
    var f = { status: st.status || 'UNKNOWN' };
    if (e && e.code) f.code = e.code;
    if (codes.length) f.codes = codes;
    if (st.requestId) f.request_id = st.requestId;
    var sig = JSON.stringify([item ? _roRowKey(item) : '', f]);
    if (sig === _roRecoDiagLast_) return;
    _roRecoDiagLast_ = sig;
    _roDiagLog_('recommendation', f);
  } catch (x) {}
}
// null = presentable as ready (subject to the existing READY / cycle / ledger rules); else { code, running, text, note }.
function _opGapProvisionalFor_(item) {
  if (!item) return null;
  var run = _opGapRun_, aff = _opGapRunAffects_(item), phase = run.phase;
  if (phase === 'IDLE' && typeof _roRecalcAllBusy !== 'undefined' && _roRecalcAllBusy) phase = 'RUNNING';   // a run the callbacks have not named yet
  if (aff && (phase === 'RUNNING' || phase === 'CHECKING')) return _opGapProv_(phase === 'CHECKING' ? 'CHECKING' : 'IN_FLIGHT', true);
  var rec = _opGapReadiness_[_opMatScopeKey_(item)], g = rec ? rec.g : null;
  var row = (item.sku != null && typeof _opMatRowFor_ === 'function') ? _opMatRowFor_(item) : null, rc = row ? _opGapYm_(_opMatRowCycle_(row)) : null;
  if (_opGapIsLiveData_(item)) {
    // R14 §3 - live data: the contract is required. No record = nothing proven (a row with no stored row has no figure to qualify).
    if (!g) return (item.sku != null && !row) ? null : _opGapProv_('READINESS_NOT_LOADED');
    var store = (typeof _opMatStoreFor_ === 'function') ? _opMatStoreFor_(item) : null;
    if (store && rec.rows && store !== rec.rows) return _opGapProv_('RESULT_UNCONFIRMED');   // these rows are not the ones the readiness vouched for
    if (!g.valid) return _opGapProv_(g.code);
    if (!(g.ready && RO_GAP_READY_STATES_[g.state])) return _opGapProv_(g.state, g.state === 'IN_FLIGHT');
    if (g.mismatched > 0) return _opGapProv_('STALE_RUN');
    if (g.state === 'DONE' && rc && g.cycle !== rc) return _opGapProv_('STALE_RUN');
    if (g.state === 'DONE' && aff && phase === 'DONE' && run.runId && g.runId !== run.runId) return _opGapProv_('STALE_RUN');
    if (aff && phase === 'DONE' && run.calcMonth && rc && rc !== run.calcMonth) return _opGapProv_('STALE_RUN');   // the run this page saw finish is of another month
    if (aff && (phase === 'FAILED' || phase === 'CANCELLED')) {
      // a run this page saw fail stays the fence until a read dispatched after it names ANOTHER completed run
      var lifts = g.state === 'DONE' && rec.gen === run.gen && !(run.runId && g.runId === run.runId);
      return lifts ? null : _opGapProv_(run.code || 'FAILED');
    }
    if (rec.gen === run.gen) return null;   // the server proved this read ready, and nothing happened on the page since
    if (aff && phase === 'DONE') return _opGapProv_('RESULT_UNCONFIRMED');   // rows read before the run completed
    return null;                            // only a phase change that ran nothing (back to IDLE) separates the read from now
  }
  // demo rows (no live DB): the client run signals only
  if (!aff) return null;
  if (phase === 'FAILED' || phase === 'CANCELLED') return _opGapProv_(run.code || 'FAILED');
  if (phase === 'DONE') {
    if (rec && rec.gen !== run.gen) return _opGapProv_('RESULT_UNCONFIRMED');   // rows read before the run completed
    if (run.calcMonth && rc && rc !== run.calcMonth) return _opGapProv_('STALE_RUN');
  }
  return null;
}
// The one writer of the client run phase. Every change bumps the generation (so reads dispatched before it are known as older),
// persists / clears the failed-run marker, and repaints the read-only surfaces (never the Order Qty / Note inputs).
function _opGapRunSet_(phase, code, st) {
  var rid = (st && st.runId) ? String(st.runId) : _opGapRun_.runId;
  if (phase !== _opGapRun_.phase || (code || null) !== _opGapRun_.code || rid !== _opGapRun_.runId) _opGapRun_.gen++;
  _opGapRun_.phase = phase; _opGapRun_.code = code || null; _opGapRun_.runId = rid || null;
  if (st && st.status) _opGapRun_.status = String(st.status);
  if (st && st.appliedScope) _opGapRun_.scope = st.appliedScope;
  if (st && st.calculationMonth) _opGapRun_.calcMonth = _opGapYm_(st.calculationMonth);
  if (phase === 'FAILED' || phase === 'CANCELLED') {
    var sc = _opGapRun_.scope;
    _opGapRunMark_({ phase: phase, code: _opGapRun_.code, runId: _opGapRun_.runId, scope: sc ? { mode: sc.mode || null, company: sc.company || null, country: sc.country || null, marketplace: sc.marketplace || null, expandedForConservation: !!sc.expandedForConservation } : null });
  } else if (phase === 'DONE') _opGapRunMark_(null);
  try { _opRepaintSuggestOrderCells_(); if (typeof _opRecoRerender === 'function') _opRecoRerender(); } catch (e) {}
}
function _opGapRunSnapshot_() { return { phase: _opGapRun_.phase, code: _opGapRun_.code, runId: _opGapRun_.runId, scope: _opGapRun_.scope }; }
function _opGapRunRestore_(s) { _opGapRun_.scope = s.scope; _opGapRunSet_(s.phase, s.code, { runId: s.runId }); }
// Transport callback adapters shared by the manual run and the mount resume.
function _opGapRunOnProgress_(st) {
  var s = st && st.status;
  if (s === 'PENDING' || s === 'RUNNING') _opGapRunSet_('RUNNING', 'IN_FLIGHT', st);
  else if (s) _opGapRun_.status = String(s);   // a terminal status is decided by refresh / failed / cancelled
}
// Called by the transport only on DONE / CANCELLED, before the re-read: rows read from now on belong to the finished run.
function _opGapRunOnTerminalRefresh_() {
  if (_opGapRun_.status === 'CANCELLED' || (typeof _roCancelRequested !== 'undefined' && _roCancelRequested)) _opGapRunSet_('CANCELLED', 'CANCELLED_PARTIAL');
  else _opGapRunSet_('DONE', null);
}
function _opGapRunFailCode_(st) {
  var s = st && st.status;
  if (s === 'CANCELLED') return 'CANCELLED_PARTIAL';
  if (st && (st.transportLost || s === 'POLL_TIMEOUT' || s === 'READBACK_FAILED')) return 'UNREADABLE';
  return 'FAILED';   // FAILED / ERROR / BLOCKED / STALLED (the server reports a persisted STALLED as FAILED too)
}
if (typeof window !== 'undefined') { window._opGapProvisionalFor_ = _opGapProvisionalFor_; }
function _opSuggestDisplay_(item) {
  var live = _opGapIsLiveData_(item);   // R14 §3: what selects the demo path - a live-DB row (or any row while the DB is in use) never takes it
  var prov = (item && live) ? _opGapProvisionalFor_(item) : null;
  if (prov) return { text: prov.text, state: 'provisional', provisional: prov };
  var t = _opMatSuggestedTotal_(item);
  if (t !== null) return { text: t > 0 ? t.toLocaleString() : '0', state: 'ready' };
  // R12: a READY current row without a batch plan says so (visible fail-closed), never "--" as if nothing was calculated.
  if (_opMatBasisUnavailable_(item)) return { text: 'Recalc needed', state: 'basis-unavailable' };
  if (item && !live && typeof _roLegacyDemoSuggestText_ === 'function') return { text: _roLegacyDemoSuggestText_(item), state: 'legacy' };
  return { text: '--', state: 'unavailable' };
}
function _opRepaintSuggestOrderCells_() {
  if (typeof document === 'undefined' || !document.querySelectorAll) return;
  var byKey = {};
  ((typeof requestOrderState !== 'undefined' && requestOrderState.data) || []).forEach(function (it) { byKey[_roRowKey(it)] = it; });
  var wraps = document.querySelectorAll('.ro-row-wrapper[data-rowkey]');
  Array.prototype.forEach.call(wraps, function (w) {
    var cell = w.querySelector('.ro-request-order-value'); if (!cell) return;
    var it = byKey[w.getAttribute('data-rowkey')]; if (!it) return;
    var factory = w.querySelector('[data-ro-factory-stock]'); if (factory) factory.textContent = _roFactoryStockText_(it);
    var d = _opSuggestDisplay_(it);
    if (cell.textContent !== d.text) cell.textContent = d.text;
    if (cell.setAttribute) cell.setAttribute('data-ro-suggest', d.state);
    if (d.provisional && cell.setAttribute) { cell.setAttribute('data-ro-provisional', d.provisional.code); cell.setAttribute('title', d.provisional.note); }
    else if (cell.removeAttribute && cell.hasAttribute && cell.hasAttribute('data-ro-provisional')) { cell.removeAttribute('data-ro-provisional'); cell.removeAttribute('title'); }
  });
  // R11 §2.1 - the open panel's AI Plan card is actionable state built from the row it was generated from. It is re-drawn
  // from the CURRENT stored row with the same owner the full render uses, so a READY card (35,840) cannot outlive its row.
  var open = (typeof requestOrderState !== 'undefined') ? byKey[requestOrderState.expandedRowKey] : null;
  if (open && typeof _roRecoActionHtml === 'function') {
    var panel = document.getElementById ? document.getElementById(_roPanelId(_roRowKey(open))) : null;
    var card = panel && panel.querySelector ? panel.querySelector('.ro-reco-action') : null;
    if (card && card.parentNode) {
      var html = _roRecoActionHtml(open);
      if (html && typeof card.insertAdjacentHTML === 'function') card.insertAdjacentHTML('afterend', html);
      card.parentNode.removeChild(card);
    }
  }
}
// S4-R7 §6 — the recalculation job is one of the two invalidation owners, so it clears the per-scope
// store as well as the current one. Leaving the store behind would answer the next expand from rows
// the recalculation has just replaced.
// Procurement cells are repainted at invalidation; physical stock has its own read TTL.
function refreshOrderPlanningGapAfterRecalc_() {
  // Finishing a read-side PO job does not change physical stock. Keep its independently
  // confirmed five-minute snapshot; only the procurement results must be invalidated.
  _roOverseasAllocationEpoch_++; _opMatCache = { key: null, bySku: {} };
  _opInvalidateL2Scopes_(); _opRecoInvalidate('LOADING'); _opRepaintSuggestOrderCells_();
  var item = _opRecoExpandedItem(); if (item) { _opLoadMaterializedGap(item); _roReadOverseasAllocation_(item); _roReadOverseasAllocation_(item, true); }
  if (typeof _roAllocationVisibleItems_ !== 'undefined' && typeof _roAutoOverseasAllocation_ === 'function') _roAutoOverseasAllocation_(_roAllocationVisibleItems_);
  if (typeof _opPrefetchL2ForCurrentScopes_ === 'function') { try { _opPrefetchL2ForCurrentScopes_(); } catch (e) {} }
}
if (typeof window !== 'undefined') { window.refreshOrderPlanningGapAfterRecalc_ = refreshOrderPlanningGapAfterRecalc_; }

// The read: at most ONE scope-only recommendation.workspace.get per expanded row. Deduped, stale-guarded.
function _opLoadRecommendation(item) {
  // FM5-R1: materialized read is primary (when the reader exists) — expand is READ-ONLY, no live calculation.
  if (_opUseMaterializedGapRead() && _opMaterializedReaderReady()) return _opLoadMaterializedGap(item);
  if (!_opRecoEnabled()) { _opRecoInvalidate('DISABLED'); _opRecoRerender(); return null; }
  var scope = _opRecoScopeFor(item);
  if (!scope) { _opRecoInvalidate('CONTEXT_NOT_READY'); _opRecoRerender(); return null; }
  var scopeKey = _opRecoKey(scope);
  // dedupe: identical scope already loading or loaded → no duplicate request from a table re-render.
  if (_opRecoState.scopeKey === scopeKey && (_opRecoState.status === 'LOADING' || _opRecoState.loadedOk)) return null;
  if (!(window.KM && window.KM.api && typeof window.KM.api.getWorkspace === 'function')) {
    _opRecoInvalidate('API_ERROR'); _opRecoState.scopeKey = scopeKey; _opRecoState.sku = scope.sku;
    _opRecoState.errors = [{ code: 'WORKSPACE_UNAVAILABLE', message: 'Recommendation Workspace is enabled but the API client is unavailable.', details: null }];
    _opRecoRerender(); return null;
  }
  var my = ++_opRecoSeq;
  if (_opRecoAbort && _opRecoAbort.abort) { try { _opRecoAbort.abort(); } catch (e) {} }
  _opRecoAbort = (typeof AbortController !== 'undefined') ? new AbortController() : null;
  var signal = _opRecoAbort ? _opRecoAbort.signal : undefined;
  _opRecoState = _opRecoBlank('LOADING'); _opRecoState.scopeKey = scopeKey; _opRecoState.sku = scope.sku; _opRecoState.seq = my;
  _opRecoRerender();
  var _t0 = (typeof Date !== 'undefined' && Date.now) ? Date.now() : null;   // client-latency stamp (diagnostic only)
  // ONE scope-only request for the expanded row (server expands destinations internally — no per-destination HTTP).
  var params = { scope: { company: scope.company, country: scope.country, marketplace: scope.marketplace, sku: scope.sku, siteSku: scope.siteSku },
    filters: { sku: scope.sku, siteSku: scope.siteSku }, pagination: { page: 1, size: 100 }, include: { diagnostics: true } };
  return Promise.resolve(window.KM.api.getWorkspace('recommendation', params, { signal: signal })).then(function (env) {
    if (my !== _opRecoSeq) return;   // STALE_IGNORED — a newer expand superseded this response
    _opRecoRecordDiag(_t0);
    _opRecoApplyEnvelope(env, scopeKey, scope); _opRecoRerender();
  }).catch(function (err) {
    if (my !== _opRecoSeq) return;
    _opRecoRecordDiag(_t0);
    _opRecoState = _opRecoBlank('API_ERROR'); _opRecoState.scopeKey = scopeKey; _opRecoState.sku = scope.sku; _opRecoState.seq = my;
    _opRecoState.errors = [{ code: (err && err.apiCode) || 'PAGE_READ_FAILED', message: String(err && err.message || err), details: null }];
    _opRecoRerender();
  });
}
// F1-4B-FM2A: push the client-side latency for the Order-Planning consumer into the safe Foundation diagnostic
// (guarded — a no-op when the diagnostic recorder is absent, e.g. in unit tests with a stubbed api).
function _opRecoRecordDiag(t0) {
  if (t0 == null || !(window.KM && window.KM.api && typeof window.KM.api.recordRecommendationDiagnostic === 'function')) return;
  try { window.KM.api.recordRecommendationDiagnostic({ lastClientDurationMs: Date.now() - t0 }); } catch (e) {}
}
// ---- Presentation (READ-ONLY; distinguishes every state; no Send Request / Order-Qty write) ----------
function _opRecoModeLabel(mode) {
  if (mode === 'MARKETPLACE_ORDER_NEED') return 'Marketplace Order Need';
  if (mode === 'WAREHOUSE_REPLENISHMENT') return 'Warehouse Replenishment';
  return mode || '—';
}
function _opRecoDestRowHtml(line) {
  function esc(v) { return _roEsc(v == null ? '' : v); }
  function num(v) { return (v === null || v === undefined) ? '—' : esc(String(v)); }
  var status, statusCls, recCell;
  var reason = line.blockedReason ? ('<code>' + esc(line.blockedReason) + '</code>') : '';
  if (line.blocked) {
    if (line.incomingCompleteness === 'PARTIAL' || line.incomingCompleteness === 'UNAVAILABLE') {
      status = 'Partial incoming — provisional'; statusCls = 'is-partial';
      recCell = '<span class="op-reco__provisional">prov. ' + num(line.provisionalOrderNeed) + '</span>';
    } else { status = 'Blocked'; statusCls = 'is-blocked'; recCell = '—'; }
  } else if (line.recommendedQty === 0) {
    status = 'No order needed'; statusCls = 'is-zero'; recCell = '0';
  } else if (line.recommendedQty === null) {
    status = 'Unavailable'; statusCls = 'is-unavail'; recCell = '—';   // missing runtime output — surfaced, never recomputed
  } else {
    var short = (typeof line.residualShortageQty === 'number' && line.residualShortageQty > 0);
    status = short ? ('Source short by ' + num(line.residualShortageQty)) : 'OK';
    statusCls = short ? 'is-short' : 'is-ok'; recCell = num(line.recommendedQty);
  }
  var demand = (line.recommendationMode === 'MARKETPLACE_ORDER_NEED') ? line.calculatedGap : line.allocatedForecastQty;
  return '<tr class="' + statusCls + '">' +
    '<td>' + esc(line.destinationLabel) + '</td>' +
    '<td>' + esc(_opRecoModeLabel(line.recommendationMode)) + '</td>' +
    '<td class="ro-num">' + num(demand) + ' / ' + num(line.calculatedGap) + '</td>' +
    '<td class="ro-num">' + num(line.currentStockQty) + '</td>' +
    '<td class="ro-num">' + num(line.qualifiedIncomingQty) + (line.incomingCompleteness && line.incomingCompleteness !== 'COMPLETE' ? (' <em>(' + esc(line.incomingCompleteness) + ')</em>') : '') + '</td>' +
    '<td class="ro-num">' + recCell + '</td>' +
    '<td>' + esc(status) + '</td>' +
    '<td>' + reason + '</td>' +
    '</tr>';
}
function _opRecoDiagnosticsHtml(line) {
  if (!line) return '';
  var items = [];
  (line.diagnostics || []).forEach(function (d) {
    var code = (d && d.code) ? '<code>' + _roEsc(d.code) + '</code> ' : '';
    var msg = _roEsc((d && d.message) ? d.message : (typeof d === 'string' ? d : ''));
    items.push('<li>' + code + msg + '</li>');
  });
  if (!items.length) return '';
  return '<details class="op-reco__diag"><summary>Diagnostics</summary><ul>' + items.join('') + '</ul></details>';
}
// Inner body for one expanded row — rendered PURELY from _opRecoState (guarded so a stale other-SKU state
// never leaks into a freshly-expanded row).
function _opRecoInner(item) {
  function wrap(cls, inner) { return '<div class="op-reco ' + cls + '" role="status" aria-live="polite">' + inner + '</div>'; }
  var scope = _opRecoScopeFor(item);
  if (!scope) return wrap('op-reco--info', 'Recommendation unavailable — scope incomplete (need Company / Country / Marketplace / SKU). <code>CONTEXT_NOT_READY</code>');
  var st = _opRecoState;
  if (st.scopeKey !== _opRecoKey(scope)) return wrap('op-reco--loading', 'Calculating recommendation…');
  if (st.status === 'LOADING') return wrap('op-reco--loading', 'Calculating recommendation…');
  var _prov = _opGapProvisionalFor_(item);   // R13 §4
  if (_prov && st.status === 'READY') return wrap('op-reco--info', _roEsc(_prov.note) + ' <code>' + _roEsc(_prov.code) + '</code>');
  if (st.status === 'CONFIG_NOT_READY') {
    var ce = (st.errors && st.errors[0]) || { code: 'RECOMMENDATION_CALCULATION_MONTH_NOT_CONFIGURED' };
    var crid = st.requestId ? (' <span class="op-reco__reqid">[' + _roEsc(st.requestId) + ']</span>') : '';
    return wrap('op-reco--config', 'Recommendation configuration is incomplete: <code>' + _roEsc(ce.code || 'RECOMMENDATION_CALCULATION_MONTH_NOT_CONFIGURED') + '</code>. Ask an administrator to set RECOMMENDATION_CALCULATION_MONTH.' + crid);
  }
  if (st.status === 'API_ERROR') {
    var e = (st.errors && st.errors[0]) || { code: 'API_ERROR', message: 'Recommendation request failed.' };
    var rid = st.requestId ? (' <span class="op-reco__reqid">[' + _roEsc(st.requestId) + ']</span>') : '';
    return wrap('op-reco--error', 'Recommendation request failed: ' + _roEsc(e.message || '') + ' <code>' + _roEsc(e.code || 'API_ERROR') + '</code>' + rid);
  }
  if (st.status === 'EMPTY') return wrap('op-reco--info', 'No SKU matched the recommendation scope. <code>EMPTY</code>');
  if (st.status === 'NO_LINE') return wrap('op-reco--info', 'No recommendation line for this SKU in the current scope. <code>RECOMMENDATION_LINE_NOT_FOUND</code>');
  if (st.status === 'NOT_CALCULATED') return wrap('op-reco--info', 'Not calculated yet — run <strong>Recalculate All Sites</strong>. <code>NOT_CALCULATED</code>');
  if (st.status !== 'READY') return wrap('op-reco--info', 'Recommendation not loaded.');
  var rows = st.lines.map(_opRecoDestRowHtml).join('');
  var meta = [];
  if (st.calcMonth) meta.push('month: ' + _roEsc(st.calcMonth));
  if (st.planningCycle) meta.push('cycle: ' + _roEsc(st.planningCycle));
  if (st.requestId) meta.push('requestId: ' + _roEsc(st.requestId));
  var conflictNote = (st.conflicts > 0) ? '<div class="op-reco__conflict">Identity conflict: ' + _roEsc(String(st.conflicts)) + ' duplicate line(s) suppressed server-side. <code>RECOMMENDATION_LINE_IDENTITY_CONFLICT</code></div>' : '';
  var table = '<table class="ro-expand-table op-reco__table"><thead><tr>' +
    '<th>Destination</th><th>Mode</th><th class="ro-num">Demand / Gap</th>' +
    '<th class="ro-num">Stock</th><th class="ro-num">Incoming</th><th class="ro-num">Recommended</th><th>Status</th><th>Reason</th></tr></thead><tbody>' +
    rows + '</tbody></table>';
  return wrap('op-reco--ready', table + conflictNote + (meta.length ? ('<div class="op-reco__meta">' + meta.join(' · ') + '</div>') : '')) + _opRecoDiagnosticsHtml(st.lines[0]);
}
// F1-4B-FM3d — canonical monthlyProjection CONSUMERS for the business decision surface (Demand Summary Gap +
// Order Allocation Suggested). PRESENTATION ONLY: no gap/carry-forward/carton/suggested math (all server-owned).
// The primary per-tier projection = the monthlyProjection of the SINGLE loaded destination line that carries one
// (the MARKETPLACE case). Multiple lines (warehouse fanout) or none → null → truthful unavailable (never a
// page-side merge/pool, never a fabricated value).
function _opRecoPrimaryProjection() {
  var st = _opRecoState;
  if (!st || st.status !== 'READY' || !Array.isArray(st.lines)) return null;
  var withP = st.lines.filter(function (l) { return Array.isArray(l.monthlyProjection) && l.monthlyProjection.length; });
  return withP.length === 1 ? withP[0].monthlyProjection : null;
}
function _opRecoScopeMatches(item) { var s = _opRecoScopeFor(item); return !!(s && _opRecoState.scopeKey === _opRecoKey(s)); }
// b4 + b5 (Owner three-layer rule; Q1 approved; Q4 = rows, no schema): under Order Allocation, the layers of the platform need - overseas transfer,
// factory ship, of which from factory stock, remaining new purchase / production - with the reasons. PRESENTATION ONLY: the numbers are the
// server's (the materialized order_planning_gap note written by 43_, or - on the live fallback - the canonical monthlyProjection fields
// overseasCoveredQty / factoryShipQty / factoryShipFromStockQty / newPurchaseQty). No page-side math beyond listing the tiers.
function _roOverseasSummaryHtml_(item) {
  if (typeof _opRecoScopeMatches !== 'function' || !_opRecoScopeMatches(item) || _opGapProvisionalFor_(item)) return '';
  var st = _opRecoState; if (!st || st.status !== 'READY' || !Array.isArray(st.lines)) return '';
  var ls = st.lines.filter(function (l) { return l && Array.isArray(l.monthlyProjection) && l.monthlyProjection.length; }); if (ls.length !== 1) return '';
  var L = ls[0], note = String(L.gapNote == null ? '' : L.gapNote);
  var seg = function (code) { var i = note.indexOf(' | ' + code); if (i < 0 && note.indexOf(code) === 0) i = -3; if (i === -1) return ''; var rest = note.slice(i + 3 + code.length), c = rest.indexOf(': '); if (c < 0) return ''; var v = rest.slice(c + 2), e = v.indexOf(' | '); return (e < 0 ? v : v.slice(0, e)).trim(); };
  var tr = seg('OVERSEAS_TRANSFER_SUGGESTED'), fs = seg('FACTORY_SHIP'), fk = seg('FROM_FACTORY_STOCK'), np = seg('NEW_PURCHASE'), hd = seg('OVERSEAS_POOL_HELD');
  if (L.gapNote === undefined) {   // live workspace fallback (no stored note): the canonical projection fields
    var col = function (k, pos) { return L.monthlyProjection.filter(function (r) { return typeof r[k] === 'number' && (!pos || r[k] > 0); }).map(function (r) { return r.tier + '=' + r[k]; }).join(','); };
    tr = col('overseasCoveredQty', true); fk = col('factoryShipFromStockQty', true);
    if (tr || fk) { fs = col('factoryShipQty'); np = col('newPurchaseQty'); }
  }
  if (!tr && !fs && !hd) return '';
  var row = function (label, value, why) { return '<tr><td>' + _roEsc(label) + '</td><td>' + _roEsc(value) + '</td><td class="ro-muted">' + _roEsc(why) + '</td></tr>'; };
  var rows = row('海外可調撥（建議）', tr || '0', 'FBA 後段日期未定（B-Q1）：不計入平台可售量、不提高 DoS；平台缺口照常顯示')
    + row('工廠出貨量', fs || '—', '= 平台補貨需求 − 海外可調撥')
    + row('其中由工廠現貨', fk || '0', '工廠成品庫存（扣除已保留）；到貨前不計入平台可售量、不重複採購')
    + row('新採購／生產', np || '—', '= 工廠出貨量 − 工廠現貨（未含箱規；上方 Suggested 為含箱規的下單建議，RO/PO 依此）')
    + (hd ? row('未列入調撥的海外庫存', hd, '保留原因：與自履約站點共用、資料重複或不明（不計入、不猜測）') : '');
  return '<div class="ro-block-sub ro-overseas-sub"><div class="ro-subtitle">補貨來源分層（Order Planning）</div>'
    + '<table class="ro-expand-table ro-overseas-table"><thead><tr><th>項目</th><th>數量（依 Tier）</th><th>說明</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
}
// R13 §4: a provisional site has no projection to show (its cells say "…" while a run is in flight, "—" once it is unconfirmed).
function _opRecoPrimaryProjectionFor(item) { return (_opRecoScopeMatches(item) && !_opGapProvisionalFor_(item)) ? _opRecoPrimaryProjection() : null; }
function _opRecoIsLoadingFor(item) { var p = _opGapProvisionalFor_(item); return !_opRecoScopeMatches(item) || _opRecoState.status === 'LOADING' || !!(p && p.running); }
function _opRecoTierIn(proj, tier) { if (!proj) return null; for (var i = 0; i < proj.length; i++) { if (proj[i].tier === tier) return proj[i]; } return null; }
// Canonical qty formatter: a finite number (INCLUDING 0) renders as-is; null/undefined → "…" while still loading,
// "—" once settled/unavailable. NEVER fabricates a 0, NEVER turns a 0 into a dash (FM3d §10 valid-zero contract).
function _opRecoFmtQty(v, loading) {
  if (v === null || v === undefined) return loading ? '…' : '—';
  var n = Number(v); return isFinite(n) ? n.toLocaleString() : '—';
}
// DOM patch (READ-ONLY presentation): rewrite ONLY the canonical Demand / Gap / Suggested cells in the expanded
// panel from the current read state. NEVER touches the Order Qty / Carton / Note inputs (user-owned; no reset,
// no focus loss). Keyed by tier identity (data-ro-*-tier), never row index.
// R10 P1-A/P1-C: tier AND month. The Demand Summary row takes the calculation's own month (label + data-ro-month); every other
// tier cell (the Order Allocation Suggested) is filled only when the stored tier's month equals the cell's data-ro-month, else
// "—" - a value is never pasted under a different month. Demand is the calculation's own demandQty or "—"/"…" (never page FC).
// Cells without a data-ro-month (older markup) keep the tier-only behaviour.
function _opRecoPatchCanonicalCells(item) {
  if (typeof document === 'undefined' || !document.getElementById || !_opRecoEnabled()) return;
  var panel = document.getElementById(_roPanelId(_roRowKey(item)));
  if (!panel || typeof panel.querySelector !== 'function') return;
  var loading = _opRecoIsLoadingFor(item);
  var proj = _opRecoPrimaryProjectionFor(item);
  function all(sel) { return (typeof panel.querySelectorAll === 'function') ? Array.prototype.slice.call(panel.querySelectorAll(sel)) : [panel.querySelector(sel)].filter(Boolean); }
  function monthOf(el) { return (el && typeof el.getAttribute === 'function') ? el.getAttribute('data-ro-month') : null; }
  ['T1', 'T2', 'T3', 'T4'].forEach(function (tier) {
    var pt = _opRecoTierIn(proj, tier), pm = pt ? _opYmOf_(pt.month) : null;
    var lab = panel.querySelector('[data-ro-dsum-label="' + tier + '"]');
    if (lab && pm) {
      lab.textContent = tier + ' · ' + parseInt(pm.slice(5, 7), 10) + '/' + pm.slice(0, 4);
      var tr = lab.parentNode;
      if (tr && typeof tr.querySelectorAll === 'function') Array.prototype.forEach.call(tr.querySelectorAll('[data-ro-month]'), function (c) { c.setAttribute('data-ro-month', pm); });
    }
    function put(sel, field) {
      all(sel).forEach(function (el) {
        var cm = monthOf(el), same = !!pt && (!cm || !pm || cm === pm);
        el.innerHTML = field === 'remainingGapQty' ? _roGapLink_(tier, same ? pt[field] : null, loading && !pt) : _opRecoFmtQty(same ? pt[field] : null, loading && !pt);
      });
    }
    put('[data-ro-gap-tier="' + tier + '"]', 'remainingGapQty');
    // R12: the batch (data-ro-suggested-tier) / use / carry cells are rendered by their one owner, month-checked like the others.
    function putText(sel, fn) {
      all(sel).forEach(function (el) {
        var cm = monthOf(el), same = !!pt && (!cm || !pm || cm === pm);
        el.innerHTML = _roEsc(same ? fn() : _opRecoFmtQty(null, loading && !pt));
      });
    }
    putText('[data-ro-suggested-tier="' + tier + '"]', function () { return _roBatchCellText_(proj, tier, loading); });
    putText('[data-ro-use-tier="' + tier + '"]', function () { return _roLedgerCellText_(proj, tier, 'periodUseQty', loading); });
    putText('[data-ro-carry-tier="' + tier + '"]', function () { return _roLedgerCellText_(proj, tier, 'carryOutQty', loading); });
    putText('[data-ro-timing-tier="' + tier + '"]', function () { return _roTimingCellText_(proj, tier, loading); });
    put('[data-ro-demand-tier="' + tier + '"]', 'demandQty');
  });
  var bnote = panel.querySelector('[data-ro-basis-note]');
  var totalCell = panel.querySelector('[data-ro-batch-total]');
  if (totalCell) totalCell.innerHTML = _roFmt(_opMatSuggestedTotal_(item));
  if (bnote) { var bt = _roBasisNoteText_(item); bnote.textContent = bt; if (bt) bnote.removeAttribute('hidden'); else bnote.setAttribute('hidden', ''); }
  var note = panel.querySelector('[data-ro-cycle-note]');
  if (note) { var nt = _opRecoCycleNoteText_(item); note.textContent = nt; if (nt) note.removeAttribute('hidden'); else note.setAttribute('hidden', ''); }
  var pnote = panel.querySelector('[data-ro-provisional-note]');
  if (pnote) { var pv = _opGapProvisionalFor_(item); pnote.textContent = pv ? pv.note : ''; pnote.setAttribute('data-ro-provisional-note', pv ? pv.code : ''); if (pv) pnote.removeAttribute('hidden'); else pnote.setAttribute('hidden', ''); }
}
// R10 P1-A: say it when the loaded calculation is not the current Order Planning cycle (stored T1 month vs the cycle's T1).
function _opRecoCycleNoteText_(item) {
  var proj = _opRecoPrimaryProjectionFor(item), t1 = _opRecoTierIn(proj, 'T1'), pm = t1 ? _opYmOf_(t1.month) : null;
  if (!pm || typeof _roOpCycle_ !== 'function') return '';
  var c = _roOpCycle_().tiers[0], cm = c.year + '-' + String(c.idx + 1).padStart(2, '0');
  if (pm === cm) return '';
  // REV22 C: a short business line (the month is kept; no calculation internals).
  return (pm < cm ? 'Suggestion is from an earlier planning cycle' : 'Suggestion is for a different planning cycle')
    + ' (' + pm + '; current ' + cm + ') — not updated. Recalculate before using it.';
}
// ---- R12 (integration): MERGED PRODUCTION presentation. PRESENTATION ONLY - no batch / carry arithmetic on the page. -------
// The one reader of a stored row's ledger is KMREC.readProductionLedger (same as the AI Plan card, 47_ writer, 61_ summary);
// the live 42_ projection carries the same fields per tier (productionBasis / productionBatchQty / periodUseQty / carry*).
var RO_PRODUCTION_BASIS_V1_ = 'MERGED_BATCH_V1';
// REV22 C: short business text in the cell (was 'batch model unavailable — recalculation needed'); the help paragraph is gone.
var RO_BATCH_UNAVAILABLE_TEXT_ = 'not ready — recalculate';
function _roLedgerOf_(row) {
  try {
    var K = (typeof window !== 'undefined' && window.KMREC) ? window.KMREC : null;
    if (!row || !K || typeof K.readProductionLedger !== 'function') return { ok: false, reason: 'RECOMMENDATION_OWNER_UNAVAILABLE' };
    return K.readProductionLedger(row);
  } catch (e) { return { ok: false, reason: 'PRODUCTION_LEDGER_UNREADABLE' }; }
}
function _roTierHasBatchPlan_(pt) { return !!pt && pt.productionBasis === RO_PRODUCTION_BASIS_V1_ && typeof pt.productionBatchQty === 'number' && isFinite(pt.productionBatchQty); }
// The batch cell: a number when the period produces; "covered by Tk batch, carry N" when an earlier batch covers a real need;
// "0" only when the period has no need; "batch model unavailable - recalculation needed" for a calculated tier with no batch plan.
function _roBatchCellText_(proj, tier, loading) {
  var pt = _opRecoTierIn(proj, tier);
  if (!pt) return _opRecoFmtQty(null, loading);
  if (!_roTierHasBatchPlan_(pt)) return (pt.suggestedOrderQty == null && pt.remainingGapQty == null) ? _opRecoFmtQty(null, false) : RO_BATCH_UNAVAILABLE_TEXT_;
  var b = pt.productionBatchQty, need = pt.newProductionNeedQty;
  if (b > 0) return b.toLocaleString();
  if (typeof need === 'number' && need > 0) {
    var src = null;
    for (var i = 0; i < (proj || []).length; i++) { var q = proj[i]; if (q && q.tier === tier) break; if (_roTierHasBatchPlan_(q) && q.productionBatchQty > 0) src = q.tier; }
    var cin = (typeof pt.carryInQty === 'number' && isFinite(pt.carryInQty)) ? pt.carryInQty.toLocaleString() : '—';
    return 'covered by ' + (src || 'an earlier') + ' batch, carry ' + cin;
  }
  return '0';
}
function _roLedgerCellText_(proj, tier, field, loading) {
  var pt = _opRecoTierIn(proj, tier);
  if (!pt) return _opRecoFmtQty(null, loading);
  return _roTierHasBatchPlan_(pt) ? _opRecoFmtQty(pt[field], false) : '—';
}
// R12 §5 (ai-qty c110ac4c): production TIMING is separate from quantity. Live 42_ tiers carry productionTimingStatus; a stored row has
// no timing columns (proposal only), so a period that uses new production reads "timing unverified" - never "on time" by default.
var RO_TIMING_TEXT_ = { ON_TIME: 'on time', TIMING_LATE: 'LATE — not available by this period', TIMING_UNVERIFIED: 'timing unverified', NO_NEW_PRODUCTION: '—' };
function _roTimingCellText_(proj, tier, loading) {
  var pt = _opRecoTierIn(proj, tier);
  if (!pt) return _opRecoFmtQty(null, loading);
  if (!_roTierHasBatchPlan_(pt)) return '—';
  var st = pt.productionTimingStatus ? String(pt.productionTimingStatus) : ((typeof pt.periodUseQty === 'number' && pt.periodUseQty > 0) ? 'TIMING_UNVERIFIED' : 'NO_NEW_PRODUCTION');
  var txt = RO_TIMING_TEXT_[st] || ('timing ' + st);
  if (st === 'TIMING_LATE' && pt.productionLatestOrderDate) txt += ' (latest order date ' + pt.productionLatestOrderDate + ')';
  return txt;
}
// A calculated (non-blocked) projection whose tiers carry no batch plan: legacy row, columns not added, not recalculated.
function _roBasisNoteText_(item) {
  var proj = _opRecoPrimaryProjectionFor(item);
  if (!proj || !proj.length) return '';
  var calculated = proj.some(function (q) { return q && (q.suggestedOrderQty != null || q.remainingGapQty != null); });
  if (!calculated || proj.some(_roTierHasBatchPlan_)) return '';
  // REV22 C: short business text (was the internal batch-model explanation).
  return 'Production plan not ready — recalculate. AI Plan will not create new-production drafts from it, and no batch number is shown.';
}
function _roBasisNoteHtml_(item) {
  var t = _roBasisNoteText_(item);
  return '<div class="ro-op-cycle-note ro-op-basis-note" role="status" data-ro-basis-note="1"' + (t ? '' : ' hidden') + '>' + _roEsc(t) + '</div>';
}
// "suggested X · yours Y" from the persisted draft tier (recommended_qty vs order_qty), only when both are numbers and differ.
function _roAllocVsHtml_(savedTier, tier) {
  var l = savedTier && savedTier.line; if (!l) return '';
  var rec = _opNumOrNull(l.recommended_qty), mine = _opNumOrNull(l.order_qty);
  if (rec === null || mine === null || rec === mine) return '';
  return '<div class="ro-muted ro-alloc-vs" data-ro-alloc-vs="' + _roEsc(tier) + '">suggested ' + rec.toLocaleString() + ' · yours ' + mine.toLocaleString() + '</div>';
}
// The draft's recommendedSnapshot (47_ readback, never auto-refreshed): visible for every status; an unknown status is shown by its code.
// RECOMMENDED_SNAPSHOT_V2 (47_ P1-C): "matches the latest calculation" ONLY when the readback says isCurrent === true.
// REV22 C: short business states only (the status code stays in data-ro-reco-snapshot and goes to the debug log, never on screen).
var RO_SNAPSHOT_TEXT_ = {
  CURRENT: 'Suggestion is up to date.',
  NEWER_CALCULATION_AVAILABLE: 'Suggestion changed since this draft was made',
  CALCULATION_MISMATCH: 'Suggestion changed since this draft was made',
  RECOMMENDATION_CONFLICT: 'Suggestion not confirmed — review before sending.',
  LATEST_CALCULATION_CONFLICT: 'Suggestion not confirmed — recalculate or run AI Plan before relying on it.',
  LATEST_CALCULATION_UNAVAILABLE: 'Suggestion not confirmed — recalculate or run AI Plan before relying on it.',
  PRODUCTION_BASIS_UNAVAILABLE: 'Production plan not ready — recalculate.',
  PLANNING_CYCLE_MISMATCH: 'Suggestion is for another planning cycle — not confirmed. Recalculate before relying on it.',
  UNITS_PER_CARTON_CHANGED: 'Units per carton changed — recalculate before relying on the suggestion.',
  SOURCE_NOT_COMPARABLE: 'Suggestion not confirmed — recalculate or run AI Plan before relying on it.'
};
function _roRecoSnapshotHtml_(item) {
  var d = (typeof _roCanonicalDraftBySku !== 'undefined') ? _roCanonicalDraftBySku[_roDraftKey_(item)] : null;
  var s = d && !d.conflict ? d.recommendedSnapshot : null;
  if (!s || typeof s !== 'object') return '';
  var st = String(s.status || 'UNKNOWN'), txt = RO_SNAPSHOT_TEXT_[st];
  if (st === 'CURRENT' && s.isCurrent === false) txt = null;   // never claim "matches" unless the readback says isCurrent
  var fmt = function (a) { return Array.isArray(a) ? a.map(function (v) { return (v == null || !isFinite(Number(v))) ? '—' : Number(v).toLocaleString(); }).join('/') : '—'; };
  if ((st === 'NEWER_CALCULATION_AVAILABLE' || st === 'CALCULATION_MISMATCH') && txt) txt += ': ' + fmt(s.draftRecommendedByTier) + ' → ' + fmt(s.latestRecommendedByTier) + '. Your quantities and notes are kept; run AI Plan to refresh the suggestion.';
  if (!txt) { txt = 'Suggestion not confirmed.'; _roDiagLog_('suggestion status', st); }   // REV22 C: the code is not shown
  return '<div class="ro-op-cycle-note ro-reco-snapshot" role="status" data-ro-reco-snapshot="' + _roEsc(st) + '">' + _roEsc(txt) + '</div>';
}
function _opRecoCycleNoteHtml_(item) {
  var t = _opRecoCycleNoteText_(item), p = _opGapProvisionalFor_(item);
  // R13 §4: the run-readiness note sits with the cycle note and is patched by the same owner (_opRecoPatchCanonicalCells).
  return '<div class="ro-op-cycle-note ro-op-provisional-note" role="status" data-ro-provisional-note="' + (p ? _roEsc(p.code) : '') + '"' + (p ? '' : ' hidden') + '>' + (p ? _roEsc(p.note) : '') + '</div>'
    + '<div class="ro-op-cycle-note" role="status" data-ro-cycle-note="1"' + (t ? '' : ' hidden') + '>' + _roEsc(t) + '</div>';
}
// The Block-3 subsection markup. Returns '' when the feature is OFF → the legacy panel is byte-unchanged.
// D5-V3-R5F FE-WARNINGS - THE PLANNING WARNINGS A NORMAL USER MUST SEE ON ORDER PLANNING (docs/WARNING_CONTRACT.md).
// The detail above lives in a COLLAPSED diagnostics area, so a shipment not counted, a plan-date estimate or a duplicated
// shipment was invisible. This box sits OPEN in the Recommendation Summary card, right after Order Allocation, in the
// page's existing amber notice style (.ro-l2-state). It is rendered from the SAME read state as the rest of the card:
//   materialized (default) -> the flags 43_ writes into order_planning_gap.note (+ the row's calculation identity);
//   live 42_ answer        -> the line warning fields, judged with countedOrderPlanning (contract delta 1).
// PRESENTATION ONLY: no request, no write, no quantity. No warnings -> '' and the card is exactly what it was before.
// The user text per code lives in these tables, so a contract revision is a table edit.
var _OP_WARN_REASON_TEXT_ = {
  SHARE_MISSING: 'share not set', SHARE_NOT_A_NUMBER: 'invalid share', SHARE_NEGATIVE: 'invalid share', SHARE_OVER_100: 'invalid share',
  WAREHOUSE_SHARE_PRECISION: 'share has more than 4 decimals', SHARE_SUM_OVER_100: 'shares exceed 100%',
  SHARE_SUM_UNVERIFIABLE: 'shares cannot be verified', SHARE_CONFIG_UNAVAILABLE: 'share settings unavailable',
  WAREHOUSE_POOL_NOT_WHOLE: 'stock is not a whole number', WAREHOUSE_POOL_TOO_LARGE: 'stock is too large to split exactly',
  LINEAGE_SITE_NOT_IN_POOL: 'belongs to another site', CROSS_COMPANY_LINEAGE: 'belongs to another company',
  CROSS_COMPANY_HEADER: 'shipment header belongs to another company', RATIO_UNKNOWN: 'no share for unassigned goods',
  INCOMING_QTY_NOT_WHOLE: 'quantity is not a whole number', INCOMING_QTY_TOO_LARGE: 'quantity is too large to split exactly'
};
var _OP_WARN_SHARE_TEXT_ = {
  SHARE_MISSING: 'Warehouse share not set — stock in {w} not counted',
  SHARE_NOT_A_NUMBER: 'Invalid warehouse share for {w} — not counted', SHARE_NEGATIVE: 'Invalid warehouse share for {w} — not counted',
  SHARE_OVER_100: 'Invalid warehouse share for {w} — not counted',
  WAREHOUSE_SHARE_PRECISION: 'Warehouse share has more than 4 decimals — not counted ({w})',
  SHARE_SUM_OVER_100: 'Warehouse shares exceed 100% — {w} not counted',
  SHARE_SUM_UNVERIFIABLE: "Warehouse shares cannot be verified (another site's share is invalid) — {w} not counted",
  WAREHOUSE_POOL_TOO_LARGE: 'Warehouse stock too large to split — {w} not counted',
  DEFAULT: 'Warehouse share could not be applied — {w} not counted'
};
var _OP_WARN_ATTR_TEXT_ = {
  RATIO: 'Split by warehouse share (no shipment lineage)',
  LINEAGE_SITE_NOT_IN_POOL: 'Not counted: belongs to another site / company', CROSS_COMPANY_LINEAGE: 'Not counted: belongs to another site / company',
  CROSS_COMPANY_HEADER: 'Not counted: shipment header belongs to another company',
  RATIO_UNKNOWN: 'Not counted: no share for unassigned goods',
  INCOMING_QTY_NOT_WHOLE: 'Not counted: quantity is not a whole number, so it cannot be split by share',
  INCOMING_QTY_TOO_LARGE: 'Not counted: quantity too large to split'
};
var _OP_WARN_ATTR_SILENT_ = { LINEAGE: 1, LINEAGE_OTHER_SITE: 1, SOLE_SITE: 1 };
// ONE live 42_ line -> [{ code, text, kind }] for the ORDER PLANNING calculation (kind 'info' = reconciliation, no sign).
function _opWarnLineItems_(line) {
  var out = [], seen = {};
  function arr(v) { return Array.isArray(v) ? v : []; }
  function s(v) { return (v === null || v === undefined) ? '' : String(v); }
  function add(code, text, kind) { out.push({ code: code, text: text, kind: kind || 'warn' }); }
  function once(k) { if (seen[k]) return false; seen[k] = 1; return true; }
  function sid(d) { return s(d && (d.shipmentId || d.lineageKey)) || '?'; }
  function why(code) { return _OP_WARN_REASON_TEXT_[code] || s(code); }
  if (!line) return out;
  var dates = arr(line.incomingDateSources), dup = (line.shipmentDuplicates && typeof line.shipmentDuplicates === 'object') ? line.shipmentDuplicates : {};
  arr(line.arrivalUndetermined).concat(dates.filter(function (d) { return d && d.dateSource === 'UNDETERMINED'; })).forEach(function (d) {
    if (once('U|' + sid(d))) add('UNDETERMINED', 'Shipment ' + sid(d) + ': Arrival date unknown — add an ETA to include this shipment');
  });
  arr(dup.conflicts).forEach(function (c) {
    add('SHIPMENT_DUPLICATE_CONFLICT', 'Conflicting shipment rows (' + arr(c && c.fields).map(s).join(', ') + ') — fix the shipment to calculate (' + s(c && c.table) + ' ' + s(c && c.id) + ')');
  });
  arr(line.shippedEtaMissing).concat(dates.filter(function (d) { return d && d.dateSource === 'ETA_MISSING'; })).forEach(function (d) {
    if (once('M|' + sid(d))) add('ETA_MISSING', 'Shipment ' + sid(d) + ': Shipped without ETA — not counted');
  });
  // date source / not counted, judged for THIS calculation: countedOrderPlanning (r5f). An answer without it (r5e) says
  // nothing about Order Planning - its `counted` is the Inventory D90 flag - so no "not counted" is claimed from it.
  dates.forEach(function (d) {
    if (!d || (d.dateSource !== 'ETA' && d.dateSource !== 'PLAN_DATE')) return;
    var plan = d.dateSource === 'PLAN_DATE', c = d.countedOrderPlanning;
    if (c === false) {
      // review r2 m2: supply-set membership BEFORE the horizon, as 43_ writes NOT_IN_SET - an entry outside this line's supply is
      // never shown as "after <horizon end>" (it would not be counted before that date either)
      var r = (d.inOrderPlanningSet === false) ? "not part of this line's supply"
        : ((d.withinOrderPlanningHorizon === false) ? ('after ' + (s(d.orderPlanningHorizonEnd) || 'the planning horizon')) : 'not used');
      add('NOT_COUNTED', 'Shipment ' + sid(d) + ': Not counted in this calculation (' + r + ')' + (plan ? ' — date estimated from plan date (no ETA)' : ''));
    } else if (plan) {
      add('PLAN_DATE', 'Shipment ' + sid(d) + ': Estimated from plan date (no ETA)' + (d.date ? (' — ' + s(d.date)) : ''));
    }
  });
  arr(dup.identical).forEach(function (x) {
    add('SHIPMENT_DUPLICATE_ROWS', 'Duplicate shipment rows — counted once (' + s(x && x.table) + ' ' + s(x && x.id) + ((x && x.rows != null) ? (', ' + s(x.rows) + ' rows') : '') + ')');
  });
  arr(line.inventoryShareUnknown).forEach(function (u) {
    var w = s(u && u.warehouseId) || '?', c = s(u && u.reason);
    add(c || 'WAREHOUSE_SHARE_UNKNOWN', (_OP_WARN_SHARE_TEXT_[c] || _OP_WARN_SHARE_TEXT_.DEFAULT).replace('{w}', function () { return w; }));   // review F1: literal insert ('$&' in an id stays '$&')
  });
  arr(line.incomingAttribution).forEach(function (a) {
    var m = s(a && a.mode), head = 'Incoming ' + (s(a && a.incomingId) || '?') + ' to ' + (s(a && a.warehouseId) || '?') + ': ';
    if (!m || _OP_WARN_ATTR_SILENT_[m]) return;
    if (_OP_WARN_ATTR_TEXT_[m]) add(m, head + _OP_WARN_ATTR_TEXT_[m]);
    else if (!(Number(a && a.countedForThisSite) > 0)) add(m, head + 'Not counted (' + why(m) + ')');
  });
  arr(line.inventoryShareReconciliation).forEach(function (x) {
    if (!x || typeof x !== 'object') return;
    var shared = Number(x.linkedSites) > 1, showStock = shared || x.shareSource === 'INVENTORY_SHARE' || !!x.unknownReason;
    ['stock', 'incoming'].forEach(function (part) {
      var r = x[part]; if (!r || typeof r !== 'object') return;
      if (part === 'stock' && !showStock) return;
      if (part === 'incoming' && (!(Array.isArray(r.events) && r.events.length) || (!shared && !r.notCountedQty))) return;
      var nc = r.notCountedReason ? [why(r.notCountedReason)]
        : Object.keys((r.notCountedByReason && typeof r.notCountedByReason === 'object') ? r.notCountedByReason : {}).map(function (k) { return why(k) + ' ' + s(r.notCountedByReason[k]); });
      add('WAREHOUSE_SHARE_RECONCILIATION', (s(x.warehouseId) || '?') + ' ' + part + ' — Pool ' + s(r.poolQty) + ': counted ' + s(r.countedQty)
        + ', rounding ' + s(r.roundingRemainderQty) + ', unassigned ' + s(r.unassignedQty) + ', not counted ' + s(r.notCountedQty)
        + (nc.length ? (' (' + nc.join(', ') + ')') : '') + ((r.reconciled === false) ? ' — does not reconcile' : ''), 'info');
    });
  });
  return out;
}
// D5-V3-R5G FE-WARNINGS-R2 - THE MATERIALIZED (default) ORDER PLANNING ROW READS THE GAP-NOTE GRAMMAR OF CONTRACT DELTA 9:
//   note = base { " | " segment } " | " identity;  identity = "CALC D=<date> AT=<ts> TZ=<zone> [RUN=<id>]", ALWAYS last.
// order_planning_gap notes are written with countedOrderPlanning (delta 1 / delta 8), so #4 here is THIS calculation's.
// Parsed defensively: ONLY the last segment can be the identity; an unreadable segment is shown as "Other warning: <CODE>"
// (review F4); a note without a readable CALC is never presented as the current calculation (review F2). Nothing computed.
var _OP_NOTE_CALC_RX_ = /^CALC D=([0-9-]+|-) AT=([0-9T:-]+|-) TZ=(\S+)( RUN=(\S+))?$/;
var _OP_NOTE_LIST_CODES_ = { WAREHOUSE_SHARE_UNKNOWN: 1, ARRIVAL_FROM_PLAN_DATE: 1, SHIPPED_ETA_MISSING: 1, SHIPMENT_DUPLICATE_ROWS: 1,
  NOT_COUNTED_THIS_CALC: 1, INCOMING_RATIO_SPLIT: 1, INCOMING_NOT_COUNTED: 1 };
// NOTE INJECTION (r5g review): a raw id could forge a "CALC ..." or "RECON ..." segment inside a note. The identity is read ONLY
// from the LAST segment (never searched for elsewhere); a note with more than one segment that STARTS with "CALC " cannot confirm
// its calculation (`calcSegments`; the "as of" rule marks it STALE). RECON and list segments are shown as untrusted note text.
function _opNoteParse_(note) {
  var segs = String(note == null ? '' : note).split(' | '), id = null, calls = 0;
  segs.forEach(function (sg, i) { if (i > 0 && sg.indexOf('CALC ') === 0) calls++; });
  if (segs.length > 1) { var m = _OP_NOTE_CALC_RX_.exec(segs[segs.length - 1]); if (m) { id = { d: m[1], at: m[2], tz: m[3], run: m[5] || '' }; segs.pop(); } }
  return { head: segs[0], segs: segs.slice(1), identity: id, calcSegments: calls };
}
// ONE materialized line (an order_planning_gap row) -> items, with the SAME texts as the live 42_ path for the same fact.
function _opWarnNoteItems_(line) {
  var out = [], st = line ? String(line.calculationStatus || '') : '';
  function add(code, text, kind) { out.push({ code: code, text: text, kind: kind || 'warn' }); }
  function list(t) { return String(t || '').split(',').map(function (x) { return x.trim(); }).filter(function (x) { return !!x; }); }
  function more(code, x) { var mm = /^\+(\d+)$/.exec(x); if (mm) add(code, '… and ' + mm[1] + ' more not listed (' + code + ')'); return !!mm; }
  function why(code) { return _OP_WARN_REASON_TEXT_[code] || code; }
  function site(k) { var a = k.lastIndexOf('@'); return a > 0 ? (k.slice(0, a) + ' to ' + k.slice(a + 1)) : k; }
  if (!line || line.gapNote == null || String(line.gapNote) === '' || (st !== 'READY' && st !== 'BLOCKED')) return out;
  var p = _opNoteParse_(line.gapNote);
  if (st === 'BLOCKED') {
    var b = /^(PLANNED_SHIPMENT_ETA_MISSING|SHIPMENT_DUPLICATE_CONFLICT): (.*)$/.exec(String(p.head).trim());
    if (b && b[1] === 'PLANNED_SHIPMENT_ETA_MISSING') list(b[2]).forEach(function (x) { if (!more(b[1], x)) add('UNDETERMINED', 'Shipment ' + x + ': Arrival date unknown — add an ETA to include this shipment'); });
    if (b && b[1] === 'SHIPMENT_DUPLICATE_CONFLICT') list(b[2]).forEach(function (x) { if (!more(b[1], x)) add('SHIPMENT_DUPLICATE_CONFLICT', 'Conflicting shipment rows — fix the shipment to calculate (' + x + ')'); });
  }
  p.segs.forEach(function (seg) {
    if (seg.indexOf('GAP_TRACE_V1:') === 0) return;
    var r = /^RECON (\S+) (STOCK|INCOMING) (.*)$/.exec(seg);
    if (r) {   // #15 - the remainder, so stock never looks like it vanished
      var f = {}; r[3].split(' ').forEach(function (kv) { var e = kv.indexOf('='); if (e > 0) f[kv.slice(0, e)] = kv.slice(e + 1); });
      if (f.pool === undefined || f.cnt === undefined || f.ok === undefined) { add('RECON', 'Other warning: RECON'); return; }
      var ncr = f.ncr ? list(f.ncr).map(function (x) { var c = x.lastIndexOf(':'); return c > 0 ? (why(x.slice(0, c)) + ' ' + x.slice(c + 1)) : x; }) : [];
      add('WAREHOUSE_SHARE_RECONCILIATION', r[1] + ' ' + r[2].toLowerCase() + ' — Pool ' + f.pool + ': counted ' + f.cnt.split('+').join(' + ') + ', rounding ' + (f.rnd || '-')
        + ', unassigned ' + (f.una || '-') + ', not counted ' + (f.nc || '-') + (ncr.length ? (' (' + ncr.join(', ') + ')') : '') + (f.ok === '1' ? '' : ' — does not reconcile')
        + ' · from the calculation note (not verified)', 'info');   // UNTRUSTED NOTE TEXT (injection review): never an authoritative figure
      return;
    }
    var m = /^([A-Z][A-Z0-9_]*)(?: \([^)]*\))?: (.*)$/.exec(seg), code = m ? m[1] : ((/^([A-Z][A-Z0-9_]{2,})/.exec(seg) || [])[1] || '');
    if (!m) { add('OTHER', 'Other warning: ' + (code || 'UNREADABLE')); return; }
    if (code === 'NOTE_TRUNCATED') { add(code, 'Note truncated — ' + m[2] + ' more warning group(s) not shown here'); return; }
    if (code === 'RECON_MORE') { add(code, m[2] + ' more warehouse reconciliation line(s) not shown', 'info'); return; }
    var xs = list(m[2]);
    if (!_OP_NOTE_LIST_CODES_[code]) { add(code, 'Other warning: ' + code + (xs.length ? (' (' + xs.join(', ') + ')') : '')); return; }   // review F4
    xs.forEach(function (x) {
      if (more(code, x)) return;
      var eq = x.indexOf('='), k = eq > 0 ? x.slice(0, eq) : x, v = eq > 0 ? x.slice(eq + 1) : '';
      if (code === 'WAREHOUSE_SHARE_UNKNOWN') add(v || code, v ? (_OP_WARN_SHARE_TEXT_[v] || _OP_WARN_SHARE_TEXT_.DEFAULT).replace('{w}', function () { return k; })
        : ('Warehouse share missing or invalid — stock in ' + k + ' not counted'));   // r5f notes carry no reason
      else if (code === 'ARRIVAL_FROM_PLAN_DATE') add('PLAN_DATE', 'Shipment ' + x + ': Estimated from plan date (no ETA)');
      else if (code === 'SHIPPED_ETA_MISSING') add('ETA_MISSING', 'Shipment ' + x + ': Shipped without ETA — not counted');
      else if (code === 'SHIPMENT_DUPLICATE_ROWS') add(code, 'Duplicate shipment rows — counted once (' + x + ')');
      else if (code === 'NOT_COUNTED_THIS_CALC') add('NOT_COUNTED', 'Shipment ' + k + ': Not counted in this calculation ('
        + (v === 'NOT_IN_SET' ? "not part of this line's supply" : (v === 'AFTER_HORIZON' ? 'after the planning horizon' : (v.indexOf('AFTER_') === 0 ? ('after ' + v.slice(6)) : 'not used'))) + ')');
      else if (code === 'INCOMING_RATIO_SPLIT') add('RATIO', 'Incoming ' + site(k) + ': ' + _OP_WARN_ATTR_TEXT_.RATIO + (v ? (' — counted ' + v.split('/').join(' of ')) : ''));
      else if (code === 'INCOMING_NOT_COUNTED') { var c2 = v.lastIndexOf(':'), mode = c2 > 0 ? v.slice(0, c2) : v;
        add(mode || code, 'Incoming ' + site(k) + ': ' + (_OP_WARN_ATTR_TEXT_[mode] || ('Not counted (' + why(mode) + ')')) + (c2 > 0 ? (' (qty ' + v.slice(c2 + 1) + ')') : '')); }
    });
  });
  return out;
}
// review r2 M1 - A GAP-ROW TIME VALUE IN EVERY FORM IT CAN ARRIVE IN, as Asia/Taipei wall time (Sheets turns the written strings
// into Dates; getValues + JSON deliver UTC ISO). Accepted: ISO with Z / offset, Date-like (getTime), and plain local strings
// 'yyyy-MM-dd HH:mm:ss' / 'yyyy-MM-ddTHH:mm:ss' / 'yyyy-MM-dd' / 'yyyy-MM' (taken as already Taipei). Asia/Taipei is a fixed
// UTC+8 with no DST. Returns { day, ts, month } (ts T-separated) or null when present but unreadable. Comparison/display only.
// NOT VERIFIED IN PRODUCTION: the form order_planning_gap.calculation_month arrives in (no Production OP body was available); a
// 'yyyy-MM' string and a Date-ISO of the month's first day are both read to the same 'yyyy-MM'.
function _opTpeTs_(v) {
  var ms = null, s = '';
  if (v && typeof v === 'object' && typeof v.getTime === 'function') ms = v.getTime();
  else if (typeof v === 'string') {
    s = v.trim();
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2})$/.test(s)) ms = Date.parse(s);
    else if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}$/.test(s)) return { day: s.slice(0, 10), ts: s.slice(0, 10) + 'T' + s.slice(11), month: s.slice(0, 7) };
    else if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return { day: s, ts: null, month: s.slice(0, 7) };
    else if (/^\d{4}-\d{2}$/.test(s)) return { day: null, ts: null, month: s };
    else return null;
  } else return null;
  if (typeof ms !== 'number' || !isFinite(ms)) return null;
  var t = new Date(ms + 480 * 60000).toISOString();
  return { day: t.slice(0, 10), ts: t.slice(0, 19), month: t.slice(0, 7) };
}
// R10 P1-A - a stored month / calculation_month in any form it arrives in -> Asia/Taipei 'YYYY-MM', or null (unreadable).
function _opYmOf_(v) {
  if (v === null || v === undefined || v === '') return null;
  var t = _opTpeTs_(typeof v === 'string' ? v.trim() : v);
  return (t && /^\d{4}-\d{2}$/.test(String(t.month))) ? String(t.month) : null;
}
// WHICH calculation the warnings belong to, shown next to them, never "current" without proof (review F2). The identity is the
// note's own CALC segment (contract delta 9, LAST segment only); the row's values are NORMALISED to Asia/Taipei first (review r2
// M1). order_planning_gap rows carry calculation_month and calculated_at (no calculation_date). A stored row is STALE when:
//   NO_IDENTITY                 the note's LAST segment is not a readable CALC, or its D / AT is '-';
//   MULTIPLE_CALC               more than one segment starts with "CALC " (a forged identity cannot be told from the real one);
//   CALC_TZ_UNSUPPORTED         CALC TZ is not Asia/Taipei;
//   IDENTITY_MISMATCH           the row's calculated_at (Taipei) is missing / unreadable / not CALC AT, or CALC D is neither ONE
//                               nor TWO days before AT's date. The contract defines Order Planning's D as the run day minus one
//                               (review r2 m3); TWO is allowed because 46_ freezes D when a job STARTS (gapJobStart_ resolves the
//                               context once) while each company slice stamps AT when it RUNS (43_ ts per slice), so a manual
//                               Recalculate started before Taipei midnight writes slices after it with D = AT - 2 (review r3 m1).
//                               A job is not resumed across a second midnight by design; D = AT - 3 or more is never current;
//   OLDER_THAN_SITE_LATEST_RUN  AT is older than the newest calculated_at (Taipei) among the loaded rows of the same site
//                               (_opMatCache; 43_ stamps ONE run time per job);
//   PREVIOUS_PLANNING_MONTH     D falls in a month before the month of Asia/Taipei YESTERDAY - the calculation date a current run
//                               writes (_roTpeNow, the page clock). Judged on the VALIDATED D, not on calculation_month, whose
//                               Production form is unverified: a run on the 1st writes D = the last day of the previous month and
//                               calculation_month = the previous month (43_ gapCalcContextForJob_), and is current (review r3 M1).
// A live 42_ answer is the current calculation by definition and names its calculation date when the server sent one.
function _opWarnAsOf_(st, line) {
  function s(v) { return (v === null || v === undefined) ? '' : String(v); }
  if (!line || line.gapNote === undefined) {
    var d = s(st && st.calculationDate);
    return { stale: false, reason: null, text: 'Planning warnings — live calculation' + (d ? (' as of ' + d) : '') };
  }
  var pp = _opNoteParse_(line.gapNote), id = pp.identity;
  if (!id || id.d === '-' || id.at === '-') return { stale: true, reason: 'NO_IDENTITY', text: 'Planning warnings — calculation identity missing — STALE: may not be the latest calculation' };
  if (pp.calcSegments > 1) return { stale: true, reason: 'MULTIPLE_CALC', text: 'Planning warnings — calculation identity cannot be confirmed (more than one CALC segment) — STALE: may not be the latest calculation' };
  if (id.tz !== 'Asia/Taipei') return { stale: true, reason: 'CALC_TZ_UNSUPPORTED', text: 'Planning warnings — calculation time zone ' + id.tz + ' cannot be confirmed — STALE: may not be the latest calculation' };
  var an = _opTpeTs_(line.calculatedAt), at = an ? s(an.ts) : '', mn = _opTpeTs_(line.calculationMonth), mon = mn ? s(mn.month) : '', newest = '';
  var by = (typeof _opMatCache !== 'undefined' && _opMatCache && _opMatCache.bySku) || {};
  for (var k in by) { if (Object.prototype.hasOwnProperty.call(by, k)) { var c = _opTpeTs_(by[k] && by[k].calculated_at); if (c && c.ts && c.ts > newest) newest = c.ts; } }
  var atDay = /^\d{4}-\d{2}-\d{2}T/.test(id.at) ? id.at.slice(0, 10) : '';
  var day1 = atDay ? new Date(Date.parse(atDay + 'T00:00:00Z') - 864e5).toISOString().slice(0, 10) : '';
  var day2 = atDay ? new Date(Date.parse(atDay + 'T00:00:00Z') - 2 * 864e5).toISOString().slice(0, 10) : '';
  var now = (typeof _roTpeNow === 'function') ? _roTpeNow() : null;
  var yMonth = now ? new Date(Date.UTC(now.year, now.monthIdx, now.day) - 864e5).toISOString().slice(0, 7) : '';   // Taipei yesterday's month
  var reason = (!at || id.at !== at || !day1 || (id.d !== day1 && id.d !== day2)) ? 'IDENTITY_MISMATCH'
    : (newest && id.at < newest) ? 'OLDER_THAN_SITE_LATEST_RUN'
    : (yMonth && id.d.slice(0, 7) < yMonth) ? 'PREVIOUS_PLANNING_MONTH' : null;
  return { stale: !!reason, reason: reason, text: 'Planning warnings — as of ' + id.d + (mon ? (' (plan month ' + mon + ', run ' + id.at + ' ' + id.tz + ')') : (' (run ' + id.at + ' ' + id.tz + ')'))
    + (reason ? ' — STALE: older than the latest calculation (run Recalculate All Sites)' : '') };
}
// The open box for the expanded row: '' unless the current read state belongs to THIS row and carries a warning.
function _opWarnBoxHtml_(item) {
  var st = _opRecoState;
  if (!item || !st || st.status !== 'READY' || !Array.isArray(st.lines) || !st.lines.length) return '';
  var scope = (typeof _opRecoScopeFor === 'function') ? _opRecoScopeFor(item) : null;
  if (!scope || st.scopeKey !== _opRecoKey(scope)) return '';
  var many = st.lines.length > 1, rows = [], first = null;
  st.lines.forEach(function (L) {
    var its = (L && L.gapNote !== undefined) ? _opWarnNoteItems_(L) : _opWarnLineItems_(L);
    if (its.length && !first) first = L;
    its.forEach(function (w) { rows.push({ code: w.code, kind: w.kind, text: (many ? ((L.destinationLabel || L.warehouseId || '?') + ': ') : '') + w.text }); });
  });
  // R10 #4 (Owner, R9 §5.2) - THE EXPANDED TECHNICAL BLOCK IS GONE FROM THE OPERATOR FORM. Shipment / warehouse / incoming ids,
  // pool reason codes and the CALC identity are no longer written into the page at all (not hidden by CSS). The backend
  // evidence (order_planning_gap.note, the 42_ line fields) is untouched, and so are the guards: the same items and the same
  // _opWarnAsOf_ verdict decide what is said. What remains is one short business line - "Data to confirm (n)" plus the
  // calculation date, and "Suggestion not updated" when the calculation is STALE (a STALE / UNKNOWN identity is never shown as
  // current). Reconciliation-only ('info') items are not a problem to confirm and do not raise the line.
  var warnN = rows.filter(function (w) { return w.kind !== 'info'; }).length;
  var asof = _opWarnAsOf_(st, first);
  if (!warnN && !asof.stale) return '';
  var calcDate = '';
  if (first && first.gapNote !== undefined) { var idp = _opNoteParse_(first.gapNote).identity; calcDate = (idp && idp.d && idp.d !== '-') ? idp.d : ''; }
  else calcDate = (st.calculationDate == null) ? '' : String(st.calculationDate);
  var text = (asof.stale ? 'Suggestion not updated — data to confirm' : 'Data to confirm') + (warnN ? (' (' + warnN + ')') : '')
    + (calcDate ? (' · calculated ' + calcDate) : ' · calculation date unknown');
  return '<div class="ro-op-status" role="status" data-op-status="' + (asof.stale ? 'stale' : 'review') + '"'
    + (asof.reason ? (' data-op-status-reason="' + _roEsc(asof.reason) + '"') : '') + '>' + (asof.stale ? '⚠ ' : '') + _roEsc(text) + '</div>';
}
function _opRecoHostId(item) { return 'op-reco-' + _roPanelId(_roRowKey(item)); }
function _opRecoSubsectionHtml(item) {
  // FE-WARNINGS: the open warnings box leads the subsection ('' when there is nothing to warn, so the panel is unchanged)
  if (!_opRecoEnabled()) return _opWarnBoxHtml_(item);   // legacy panel preserved verbatim when the workspace kill switch is OFF
  // FM3d: the standalone "Recommendation — Order Need" DECISION table is retired. Its per-destination runtime
  // detail (status / recommended / blockedReason / requestId / cycle) is preserved ONLY as a COLLAPSED
  // diagnostics area — it is no longer the business-facing surface (that is now Demand Summary Gap + Order
  // Allocation Suggested, driven by monthlyProjection). Host id retained so the async re-render still patches it.
  // REV22 C: the 'Recommendation diagnostics' disclosure is removed from the main UI; the per-destination technical detail
  // (_opRecoInner) is no longer rendered. REV22 review F1: a real non-READY read state is never hidden - the host shows ONE
  // short business line for it (_opRecoStateLineHtml_); the host is hidden and empty only when there is nothing to say
  // (READY / loading). Short codes go to the safe debug log (_roRecoDiagNote_), never on screen.
  _roRecoDiagNote_(item);
  var line = _opRecoStateLineHtml_(item);
  return _opWarnBoxHtml_(item) + '<div class="op-reco-host" id="' + _roEsc(_opRecoHostId(item)) + '"' + (line ? '' : ' hidden') + '>' + line + '</div>';
}
// REV22 review F1 - the short business line for a recommendation read that is NOT ready. One line per state, no codes.
var RO_RECO_STATE_TEXT_ = {
  API_ERROR: 'Recommendation could not be loaded — reopen the row or search again to retry.',
  NOT_CALCULATED: 'Not calculated yet — run Recalculate All Sites.',
  CONFIG_NOT_READY: 'Recommendation settings are incomplete — ask an administrator.',
  NO_LINE: 'No recommendation for this SKU on this site.',
  EMPTY: 'No recommendation for this site yet.'
};
function _opRecoStateLineHtml_(item) {
  var st = _opRecoState, scope = _opRecoScopeFor(item), txt = '', kind = 'info';
  if (!scope) txt = 'Recommendation not available — company, country, marketplace or SKU is missing.';
  else if (st.scopeKey !== _opRecoKey(scope) || st.status === 'LOADING' || st.status === 'READY') return '';
  else if (RO_RECO_STATE_TEXT_[st.status]) { txt = RO_RECO_STATE_TEXT_[st.status]; kind = (st.status === 'API_ERROR' || st.status === 'CONFIG_NOT_READY') ? 'error' : 'info'; }
  else txt = 'Recommendation not loaded — reopen the row or search again to retry.';
  return '<div class="op-reco-state op-reco-state--' + kind + '" role="status" aria-live="polite" data-op-reco-state="' + _roEsc(scope ? st.status : 'CONTEXT_NOT_READY') + '">' + _roEsc(txt) + '</div>';
}
// The currently-expanded row item (only one row expands at a time), resolved from state.
function _opRecoExpandedItem() {
  var key = requestOrderState.expandedRowKey; if (!key) return null;
  var data = requestOrderState.data || [];
  for (var i = 0; i < data.length; i++) { if (_roRowKey(data[i]) === key) return data[i]; }
  return null;
}
// Re-render ONLY the open subsection host from the current read state (no table re-render → no focus loss,
// no Order-Qty input reset). No-op when the feature is OFF (no host in the DOM).
function _opRecoRerender() {
  if (typeof document === 'undefined' || !document.getElementById) return;
  var item = _opRecoExpandedItem(); if (!item) return;
  var host = document.getElementById(_opRecoHostId(item));
  if (host) {   // REV22 review F1: the short business line for a non-READY read (hidden + empty otherwise); codes -> debug log only
    var stLine = _opRecoStateLineHtml_(item);
    host.innerHTML = stLine; host.hidden = !stLine;
    _roRecoDiagNote_(item);
  }
  _opRecoPatchCanonicalCells(item);   // FM3d: patch Demand Summary Gap + Order Allocation Suggested from monthlyProjection
  // FE-WARNINGS: the open warnings box follows the read state - replaced, added where the full render puts it (right after
  // the Order Allocation block) or removed. No box before and none now -> the DOM is not touched.
  var panel = document.getElementById(_roPanelId(_roRowKey(item)));
  if (panel && typeof panel.querySelector === 'function') {
    var wOld = panel.querySelector('[data-op-status]'), wHtml = _opWarnBoxHtml_(item);   // R10 #4: the short status line
    if (wOld && wOld.parentNode) wOld.parentNode.removeChild(wOld);
    var alloc = wHtml ? panel.querySelector('.ro-rec-table') : null, sub = alloc && alloc.parentNode;
    if (sub && typeof sub.insertAdjacentHTML === 'function') sub.insertAdjacentHTML('afterend', wHtml);
  }
}
if (typeof window !== 'undefined') {
  window._opSetRecommendationOptIn = _opSetRecommendationOptIn;   // DEPRECATED (FM2B): inert, no longer gates
  window._opGetRecommendationOptIn = function () { return _opRecoEnabled(); };   // FM2B: reports EFFECTIVE enabled state (diagnostic)
  window._opRecoEnabled = _opRecoEnabled;
  window._opLoadRecommendation = _opLoadRecommendation;
}
// __OPRECO_END__ (test extraction marker — do not remove)

// ---- Second-layer modals (Part 9). Editable (2026-07-23): Edit Target % → canonical upsertFcTargetRule;
// FC Update → canonical importFcRegularForecastBatch. Both reuse the SAME write path as FC Summary
// (no Request-Order-only table, no localStorage). N+1..N+3 only; loading/empty/error/success states. ----
function _roOpenModal(title, bodyHtml, opts) {
  _roCloseModal();
  var overlay = document.createElement('div');
  overlay.className = 'ro-date-overlay ro-modal-overlay';
  overlay.onclick = _roCloseModal;
  document.body.appendChild(overlay);
  var modal = document.createElement('div');
  modal.className = 'ro-date-modal ro-modal';
  // opts.hideDefaultActions: the body supplies its own action buttons (e.g. Confirm Site = Save/Cancel),
  // so the default Close bar is suppressed.
  var defaultActions = (opts && opts.hideDefaultActions)
    ? ''
    : '<div class="ro-date-actions"><button onclick="_roCloseModal()">' + (opts && opts.gapProof ? '關閉' : 'Close') + '</button></div>';
  modal.innerHTML =
    '<div class="ro-date-modal-content">' +
      '<h3>' + _roEsc(title) + '</h3>' +
      bodyHtml +
      defaultActions +
    '</div>';
  document.body.appendChild(modal);
  if (opts && opts.gapProof) {
    modal.classList.add('ro-gap-modal');
    modal.setAttribute('role', 'dialog'); modal.setAttribute('aria-modal', 'true'); modal.setAttribute('aria-label', title);
    var previous = document.activeElement;
    var keyHandler = function (event) {
      if (event.key === 'Escape') { event.preventDefault(); _roCloseModal(); }
      if (event.key === 'Tab') {
        var focusable = Array.prototype.slice.call(modal.querySelectorAll('button, summary, [tabindex="0"]'));
        var first = focusable[0], last = focusable[focusable.length - 1];
        if (event.shiftKey && (document.activeElement === first || document.activeElement === modal.querySelector('h3'))) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', keyHandler);
    modal._roCleanup = function () { document.removeEventListener('keydown', keyHandler); if (previous && previous.isConnected) previous.focus(); };
    var heading = modal.querySelector('h3'); heading.setAttribute('tabindex', '-1'); heading.focus(); modal.scrollTop = 0;
  }
}
function _roCloseModal() {
  var m = document.querySelector('.ro-modal'); if (m) { if (m._roCleanup) m._roCleanup(); m.remove(); }
  var o = document.querySelector('.ro-modal-overlay'); if (o) o.remove();
}

// Re-render after a second-layer FC/Target write, keeping the currently expanded row open.
// F1-7L: canonical (composer) mode re-reads the bounded second-layer FC tables (KM.DB.refreshCacheTables,
// force) and then re-fetches the SCOPED first-layer composer (_opLoadFirstLayerComposer_ → _roRenderAll),
// which re-renders the table + the still-open expand from fresh data — NO whole Operation DB, and the first
// layer is refreshed by its canonical owner (the composer), NOT the legacy broad _buildRequestOrderRowsFromDb
// (which needs first-layer-only tables absent from the bounded set). Legacy path is unchanged.
// F1-7M-B2 · changedTables = the canonical table(s) the just-committed write ACTUALLY modified (Target% → fc_target_rules;
// FC → fc_regular_forecast). When the full L2 set is already primed (_roL2Ready) and the caller names the changed table,
// re-read ONLY that table instead of the whole 7-table _RO_L2_TABLES set — the other 6 are server-unchanged by the edit
// and stay validly cached, and the first-layer fact is re-read authoritatively by the composer. The bounded refresh is
// fired in the SAME wave as the composer (independent reads) and handed to the composer as its render gate, so the
// still-open expand panel renders only after the changed table's fresh value is in cache. Fallback (no named table / cache
// not yet primed) = the prior full-set force refresh, unchanged. Server stays authoritative — this narrows WHICH bounded
// reads run, never replaces a readback with a local guess.
function _roReloadAndRerender(changedTables) {
  if (_opUseFirstLayerComposer() && _opFirstLayerReady()) {
    var refreshP;
    if (changedTables && changedTables.length && _roL2Ready && window.KM && window.KM.DB && typeof window.KM.DB.refreshCacheTables === 'function') {
      refreshP = Promise.resolve(window.KM.DB.refreshCacheTables(changedTables)).catch(function () {});
    } else {
      refreshP = _roEnsureL2Tables(true);   // full L2 refresh (unchanged behavior) — same .catch-swallow error semantics
    }
    _opLoadFirstLayerComposer_(refreshP);   // composer fires in the same wave; its success render waits for refreshP
    return;
  }
  try { if (_roUseDb()) requestOrderState.data = _buildRequestOrderRowsFromDb(); } catch (e) { /* keep prior data */ }
  if (typeof renderRequestOrderTable === 'function') renderRequestOrderTable();
  requestAnimationFrame(function() { try { syncExpandPanelHeights(); } catch (e) {} });
}

// Collect N+1..N+3 editor inputs (id prefix + one input per month). blank = no change (null); otherwise a
// number ≥ 0 (throws on invalid). Throws if nothing changed. → [{ mo, val }].
function _roCollectEditInputs(prefix, months) {
  var edits = [], anyVal = false;
  months.forEach(function(mo, i) {
    var inp = document.getElementById(prefix + i);
    var raw = inp ? String(inp.value).trim() : '';
    if (raw === '') { edits.push({ mo: mo, val: null }); return; }
    var num = Number(raw);
    if (!isFinite(num) || num < 0) throw new Error('Invalid value for ' + mo.label + ' — enter a number ≥ 0 or leave blank.');
    edits.push({ mo: mo, val: num }); anyVal = true;
  });
  if (!anyVal) throw new Error('No changes entered.');
  return edits;
}

// Bind Cancel + Save on an editor modal. saveFn() must return a Promise (or throw on validation). Handles
// disabled-while-saving + loading / success / error status (no alert; no optimistic fake success).
// changedTables (F1-7M-B2): the canonical table(s) this modal's write mutates, forwarded to _roReloadAndRerender so the
// post-write readback re-reads only the changed table (bounded) instead of the full 7-table L2 set. Omitted → full refresh.
function _roBindEditModal(saveFn, changedTables) {
  var save = document.getElementById('ro-modal-save');
  var cancel = document.getElementById('ro-modal-cancel');
  if (cancel) cancel.addEventListener('click', _roCloseModal);
  if (!save) return;
  save.addEventListener('click', function() {
    var status = document.getElementById('ro-modal-status');
    if (status) { status.className = 'ro-modal-status'; status.textContent = ''; }
    var p;
    try { p = saveFn(); } catch (e) { if (status) { status.className = 'ro-modal-status is-error'; status.textContent = (e && e.message) || String(e); } return; }
    save.disabled = true; save.textContent = 'Saving…';
    if (status) { status.className = 'ro-modal-status is-info'; status.textContent = 'Saving…'; }
    p.then(function(res) {
      if (res && res.success === false) { save.disabled = false; save.textContent = 'Save'; if (status) { status.className = 'ro-modal-status is-error'; status.textContent = 'Save failed: ' + (res.error || 'unknown error'); } return; }
      if (status) { status.className = 'ro-modal-status is-success'; status.textContent = 'Saved.'; }
      _roReloadAndRerender(changedTables);
      setTimeout(_roCloseModal, 600);
    }).catch(function(err) {
      save.disabled = false; save.textContent = 'Save';
      if (status) { status.className = 'ro-modal-status is-error'; status.textContent = 'Save failed: ' + ((err && err.message) || err); }
    });
  });
}

// Canonical Target % write (per year in the N+1..N+3 window). Reuses upsertFcTargetRule. Round-trips the
// existing SKU-scope rule's target_rule_id (dedupe), seeds the other 11 months from the current effective
// target (no regression), overrides only the edited months. Scope = SKU + row marketplace + year.
// The common monthly value when all twelve agree, else '' (blank). Shared shape with FC Summary's writer.
function _roCommonMonthlyPct_(payload) {
  var first = null;
  for (var i = 0; i < RO_MONTH_KEYS.length; i++) {
    var v = payload[RO_MONTH_KEYS[i] + '_pct'];
    if (v === undefined || v === null || v === '') return '';
    var n = Number(v);
    if (!isFinite(n)) return '';
    if (first === null) first = n; else if (n !== first) return '';
  }
  return first === null ? '' : first;
}

function _roSaveTargetPct(item, edits) {
  var DB = (window.KM && window.KM.DB) || {};
  if (!DB.upsertFcTargetRule) throw new Error('Target rule write API not available.');
  var byYear = {};
  edits.forEach(function(e) { if (e.val == null) return; (byYear[e.mo.year] = byYear[e.mo.year] || []).push(e); });
  var years = Object.keys(byYear);
  if (!years.length) throw new Error('No changes entered.');
  var rules = (DB.getFcTargetRules && DB.getFcTargetRules()) || [];
  var payloads = years.map(function(yr) {
    var existing = rules.filter(function(r) {
      var raw = r.raw || {};
      var isSku = (r.scopeType === 'sku') || _roUpper(raw.scope_type) === 'SKU';
      if (!isSku) return false;
      var scopeVal = r.scopeId || raw.sku || '';
      if (_roUpper(scopeVal) !== _roUpper(item.sku) && _roUpper(raw.sku) !== _roUpper(item.sku)) return false;
      if (String(raw.year || '') !== String(yr)) return false;
      // FULL site identity. Matching on marketplace alone could find — and then UPDATE — a rule that
      // belongs to another company or country, silently repointing it.
      if (_roUpper(raw.company || r.company) !== _roUpper(item.company)) return false;
      if (_roUpper(raw.country || r.country) !== _roUpper(item.country)) return false;
      if (_roUpper(raw.marketplace || r.marketplace) !== _roUpper(item.marketplace)) return false;
      return true;
    })[0];
    // Canonical business key: year | company | country | marketplace | scope_type | scope_id. company and
    // country were simply absent before, and a blank company is a WILDCARD to the resolver.
    var payload = { scope_type: 'SKU', scope_id: item.sku, year: parseInt(yr, 10),
      company: item.company || '', country: item.country || '', marketplace: item.marketplace || '',
      category: item.category || '', series: item.series || '', sku: item.sku, actor: 'request-order' };
    if (existing && existing.ruleId) payload.target_rule_id = existing.ruleId;
    // Seeding the untouched months from the CURRENT effective target. A refusal seeds nothing rather than
    // writing a fabricated 100 into eleven months.
    RO_MONTH_KEYS.forEach(function(mk, idx) {
      var seed = _roTargetPct(item, { idx: idx, year: parseInt(yr, 10) });
      if (seed !== null) payload[mk + '_pct'] = seed;
    });
    byYear[yr].forEach(function(e) { payload[RO_MONTH_KEYS[e.mo.idx] + '_pct'] = e.val; });
    // R2B-A2-R5-F2 — target_percentage is an authoring SUMMARY, never runtime authority: the common value
    // when all twelve months agree, blank when they differ. It used to be the January alias, and two
    // consumers read it in place of a month, so a rule with Jan 91 / Mar 93 applied 91% to March.
    payload.target_percentage = _roCommonMonthlyPct_(payload);
    return payload;
  });
  return payloads.reduce(function(chain, pl) { return chain.then(function() { return DB.upsertFcTargetRule(pl); }); }, Promise.resolve());
}

// Canonical Base FC write (per year). Reuses importFcRegularForecastBatch (business key year+company+
// country+marketplace+sku). Preserves the other 11 months from the existing row; sets only edited months.
function _roNewListingFc_(r) {
  return String(r.inventoryCondition || (r.raw || r).inventory_condition || 'NEW').toUpperCase() === 'NEW' && (r.forecastBindingStatus || (r.raw || r).forecast_binding_status) !== 'REVIEW_REQUIRED';
}
function _roSaveFc(item, edits) {
  var DB = (window.KM && window.KM.DB) || {};
  if (!DB.importFcRegularForecastBatch) throw new Error('Regular forecast write API not available.');
  var fcRows = ((DB.getFcRegularForecast && DB.getFcRegularForecast()) || []).filter(_roNewListingFc_).filter(function(r) {
    return _roUpper(r.sku) === _roUpper(item.sku) &&
      (!r.country || !item.country || _roUpper(r.country) === _roUpper(item.country)) &&
      (!r.marketplace || !item.marketplace || _roLower(r.marketplace) === _roLower(item.marketplace)) &&
      (!r.company || !item.company || _roUpper(r.company) === _roUpper(item.company));
  });
  var byYear = {};
  edits.forEach(function(e) { if (e.val == null) return; (byYear[e.mo.year] = byYear[e.mo.year] || []).push(e); });
  var years = Object.keys(byYear);
  if (!years.length) throw new Error('No changes entered.');
  var toWrite = years.map(function(yr) {
    var matches = fcRows.filter(function(r) { return String(r.year) === String(yr); });
    if (matches.length > 1) throw new Error('Select the distinct Site SKU in FC Summary.');
    var existing = matches[0];
    var row = { sku: item.sku, year: parseInt(yr, 10), company: item.company || '', country: item.country || '', marketplace: item.marketplace || '' };
    if (existing && existing.marketplaceSkuId) row.marketplace_sku_id = existing.marketplaceSkuId;
    else {
      var listings = ((DB.getMarketplaceSkus && DB.getMarketplaceSkus()) || []).filter(_roNewListingFc_).filter(function(l){return l.sku === item.sku && l.company === item.company && l.country === item.country && l.marketplace === item.marketplace;});
      if (listings.length !== 1 || !listings[0].marketplaceSkuId) throw new Error('Select the distinct Site SKU in FC Summary.');
      row.marketplace_sku_id = listings[0].marketplaceSkuId;
    }
    RO_MONTH_KEYS.forEach(function(mk) { var v = existing ? existing[mk] : ''; row[mk] = (v === '' || v == null) ? '' : v; });
    byYear[yr].forEach(function(e) { row[RO_MONTH_KEYS[e.mo.idx]] = Math.round(e.val); });
    return row;
  });
  return DB.importFcRegularForecastBatch(toWrite, { forecastStatusDefault: 'active', sourceDefault: 'request_order' });
}

// Edit Target % — editable N+1..N+3 (Month / Current / New). Writes to canonical fc_target_rules.
function handleEditTargetPct(sku, country, marketplace) {
  if (!_roUseDb()) { _roOpenModal('Edit Target %', '<p class="ro-modal-note">Target % editing requires the live Operation DB (Demo mode is read-only here).</p>'); return; }
  var item = _roFindItem(sku, country, marketplace);
  var next3 = _roOpTierMonths_(3);   // R11 §3.6: the canonical cycle's T1..T3 (was the 3 months after today)
  var rowsHtml = next3.map(function(mo, i) {
    var cur = _roTargetPct(item, mo);   // null when the resolver refuses
    return '<tr><td>' + mo.label + '</td><td>' + cur + '%</td><td><input type="number" min="0" step="1" class="ro-edit-input" id="ro-tgt-new-' + i + '" value="' + cur + '" aria-label="New Target % for ' + _roEsc(mo.label) + '"></td></tr>';
  }).join('');
  var body =
    '<div class="ro-modal-row"><span>SKU</span><strong>' + _roEsc(sku) + '</strong></div>' +
    '<div class="ro-modal-row"><span>Country / Marketplace</span><strong>' + _roEsc(country || '--') + ' / ' + _roEsc(marketplace || '--') + '</strong></div>' +
    '<table class="ro-expand-table ro-edit-table"><thead><tr><th>Month</th><th>Current Target %</th><th>New Target %</th></tr></thead><tbody>' + rowsHtml + '</tbody></table>' +
    '<p class="ro-modal-note">Writes to canonical <code>fc_target_rules</code> (same path as FC Summary). Applies to Base FC only — Special Event FC is never × Target%. Default 100% when no rule; leave blank for no change.</p>' +
    '<div class="ro-modal-status" id="ro-modal-status" role="status" aria-live="polite"></div>' +
    '<div class="ro-date-actions"><button type="button" class="btn" id="ro-modal-cancel">Cancel</button><button type="button" class="btn btn-primary" id="ro-modal-save">Save Target %</button></div>';
  _roOpenModal('Edit Target % (N+1 ~ N+3)', body, { hideDefaultActions: true });
  // F1-7M-B2: a Target% write mutates ONLY fc_target_rules → bounded post-write refresh of just that table.
  _roBindEditModal(function() { return _roSaveTargetPct(item, _roCollectEditInputs('ro-tgt-new-', next3)); }, ['fc_target_rules']);
}

// FC Update — editable N+1..N+3 Base FC (Month / Current / New). Writes to canonical fc_regular_forecast.
function handleFcUpdate(sku, country, marketplace) {
  if (!_roUseDb()) { _roOpenModal('FC Update', '<p class="ro-modal-note">Base FC editing requires the live Operation DB (Demo mode is read-only here).</p>'); return; }
  var DB = (window.KM && window.KM.DB) || {};
  var item = _roFindItem(sku, country, marketplace);
  var fcRows = ((DB.getFcRegularForecast && DB.getFcRegularForecast()) || []).filter(_roNewListingFc_).filter(function(r) {
    return _roUpper(r.sku) === _roUpper(sku) &&
      (!r.country || !country || _roUpper(r.country) === _roUpper(country)) &&
      (!r.marketplace || !marketplace || _roLower(r.marketplace) === _roLower(marketplace));
  });
  var next3 = _roOpTierMonths_(3);   // R11 §3.6: the canonical cycle's T1..T3 (was the 3 months after today)
  var rowsHtml = next3.map(function(mo, i) {
    var row = fcRows.filter(function(r) { return String(r.year) === String(mo.year); })[0];
    var v = row ? parseFloat(row[mo.key]) : NaN;
    var curDisp = isNaN(v) ? '--' : v.toLocaleString();
    var curVal = isNaN(v) ? '' : v;
    return '<tr><td>' + mo.label + '</td><td>' + curDisp + '</td><td><input type="number" min="0" step="1" class="ro-edit-input" id="ro-fc-new-' + i + '" value="' + curVal + '" placeholder="' + curDisp + '" aria-label="New Base FC for ' + _roEsc(mo.label) + '"></td></tr>';
  }).join('');
  var body =
    '<div class="ro-modal-row"><span>SKU</span><strong>' + _roEsc(sku) + '</strong></div>' +
    '<div class="ro-modal-row"><span>Country / Marketplace</span><strong>' + _roEsc(country || '--') + ' / ' + _roEsc(marketplace || '--') + '</strong></div>' +
    '<table class="ro-expand-table ro-edit-table"><thead><tr><th>Month</th><th>Current Base FC</th><th>New Base FC</th></tr></thead><tbody>' + rowsHtml + '</tbody></table>' +
    '<p class="ro-modal-note">Writes to canonical <code>fc_regular_forecast</code> (same batch path + business key as FC Summary). Base FC only; Special Event FC is separate. Integer ≥ 0; leave blank for no change.</p>' +
    '<div class="ro-modal-status" id="ro-modal-status" role="status" aria-live="polite"></div>' +
    '<div class="ro-date-actions"><button type="button" class="btn" id="ro-modal-cancel">Cancel</button><button type="button" class="btn btn-primary" id="ro-modal-save">Save Base FC</button></div>';
  _roOpenModal('FC Update (N+1 ~ N+3)', body, { hideDefaultActions: true });
  // F1-7M-B2: an FC write mutates ONLY fc_regular_forecast → bounded post-write refresh of just that table (the first-layer
  // Base FC fact is re-read authoritatively by the composer; this refresh serves the still-open second-layer expand panel).
  _roBindEditModal(function() { return _roSaveFc(item, _roCollectEditInputs('ro-fc-new-', next3)); }, ['fc_regular_forecast']);
}

// Site confirmation (Fix 1) — now DB-backed via request_order_site_confirmations. `confirmedSites` is
// rehydrated from the DB on each render (see _roLoadConfirmationsFromDb); demo mode stays in-memory.
// A confirmation covers a row when company/country/marketplace/series match ('All' or '' matches any).
function _roConfirmationCovers(c, item) {
  return (!c.company || c.company === 'All' || c.company === item.company)
    && (!c.country || c.country === 'All' || c.country === item.country)
    && (!c.marketplace || c.marketplace === 'All' || c.marketplace === item.marketplace)
    && (!c.series || c.series === 'All' || c.series === item.series);
}
// Bucket-agnostic (Show = Confirmed / Pending): row is confirmed if ANY confirmed record covers it.
function _roIsRowConfirmed(item) {
  return (requestOrderState.confirmedSites || []).some(function(c) {
    return c.status === 'confirmed' && _roConfirmationCovers(c, item);
  });
}
// Bucket-aware: is this row confirmed for a specific bucket (T1/T2/T3)? A record with no bucket covers
// every bucket (back-compat for legacy scope-only confirmations).
function _roIsRowConfirmedForBucket(item, bucket) {
  return (requestOrderState.confirmedSites || []).some(function(c) {
    return c.status === 'confirmed' && (!c.bucket || c.bucket === bucket) && _roConfirmationCovers(c, item);
  });
}
// Rehydrate confirmedSites from the DB (google-sheet mode). Maps normalized records → the frontend
// shape used by the gate / Show filter. No-op result is an empty array when the tab is absent.
function _roLoadConfirmationsFromDb() {
  var DB = (window.KM && window.KM.DB) || {};
  var recs = (DB.getRequestOrderSiteConfirmations && DB.getRequestOrderSiteConfirmations()) || [];
  requestOrderState.confirmedSites = recs.map(function(c) {
    return {
      company: c.company, country: c.country, marketplace: c.marketplace, series: c.series,
      bucket: c.bucket, status: c.status, planningCycle: c.planningCycle, note: c.note
    };
  });
}

// Next N months as YYYY-MM (planning months). Handles year wrap. e.g. Jul 2026 → 2026-08/09/10.
function _roFutureMonthValues(n) {
  var d = new Date(), y = d.getFullYear(), m = d.getMonth(), out = [];
  for (var i = 1; i <= n; i++) {
    var mm = m + i, yy = y + Math.floor(mm / 12), idx = ((mm % 12) + 12) % 12;
    out.push(yy + '-' + String(idx + 1).padStart(2, '0'));
  }
  return out;
}

// Confirm Site (Fix 1) — modal for site-level confirmation, now DB-backed. Company / Country are LOCKED
// (readonly, prefilled from the current data/filter scope). Marketplace + Series are selectable.
// Planning is by BUCKET (T1/T2/T3, each shown with its month) — Save writes ONE confirmation record per
// selected bucket per scope. "Confirm All" writes for every visible/eligible site scope. Status fixed
// `confirmed` (hidden). Persists to request_order_site_confirmations (demo = in-memory).
function openConfirmSiteModal() {
  var data = requestOrderState.data || [];
  var cf = requestOrderState.filters.country || [];
  var mf = requestOrderState.filters.marketplace || [];
  function opts(values, selected) {
    return '<option value="All"' + (selected === 'All' ? ' selected' : '') + '>All</option>' +
      _roDistinct(values).map(function(v) {
        return '<option value="' + _roEsc(v) + '"' + (v === selected ? ' selected' : '') + '>' + _roEsc(v) + '</option>';
      }).join('');
  }
  // Locked Company / Country: single distinct value when unambiguous, else "All".
  var companies = _roDistinct(data.map(function(i) { return i.company; }));
  var lockedCompany = companies.length === 1 ? companies[0] : 'All';
  var lockedCountry = cf.length === 1 ? cf[0]
    : (function() { var cs = _roDistinct(data.map(function(i) { return i.country; })); return cs.length === 1 ? cs[0] : 'All'; })();
  var defMarketplace = mf.length === 1 ? mf[0] : 'All';

  // Buckets T1/T2/T3 = next 1/2/3 months. value = bucket; data-month carries the YYYY-MM it maps to.
  // R10 P1-A: the current Order Planning cycle's T1-T3 (was _roFutureMonthValues - the BROWSER-local clock).
  var fm = _roOpTierMonths_(3).map(_roYmKey);
  var bucketDefs = [{ b: 'T1', m: fm[0] }, { b: 'T2', m: fm[1] }, { b: 'T3', m: fm[2] }];
  var bucketChecks = bucketDefs.map(function(x) {
    return '<label class="ro-cs-month-item"><input type="checkbox" class="ro-cs-bucket" value="' + x.b +
      '" data-month="' + x.m + '" checked> ' + x.b + ' · ' + x.m + '</label>';
  }).join('');

  var body =
    '<div class="ro-modal-row"><label>Planning Bucket(s)</label>' +
      '<div class="ro-cs-months" id="ro-cs-buckets">' + bucketChecks + '</div></div>' +
    '<div class="ro-modal-row"><label>Company</label>' +
      '<input type="text" id="ro-cs-company" class="ro-modal-input" value="' + _roEsc(lockedCompany) + '" readonly></div>' +
    '<div class="ro-modal-row"><label>Country</label>' +
      '<input type="text" id="ro-cs-country" class="ro-modal-input" value="' + _roEsc(lockedCountry) + '" readonly></div>' +
    '<div class="ro-modal-row"><label>Marketplace</label>' +
      '<select id="ro-cs-marketplace" class="ro-modal-input">' + opts(data.map(function(i){return i.marketplace;}), defMarketplace) + '</select></div>' +
    '<div class="ro-modal-row"><label>Series</label>' +
      '<select id="ro-cs-series" class="ro-modal-input">' + opts(data.map(function(i){return i.series;}), 'All') + '</select></div>' +
    '<div class="ro-modal-row"><label class="ro-cs-all-label"><input type="checkbox" id="ro-cs-all"> ' +
      'Confirm All — apply to every visible site scope (ignores the Marketplace/Series above)</label></div>' +
    '<input type="hidden" id="ro-cs-status" value="confirmed">' +
    '<div class="ro-modal-row"><label>Note</label>' +
      '<input type="text" id="ro-cs-note" class="ro-modal-input" placeholder="Optional note"></div>' +
    '<div class="ro-modal-actions">' +
      '<button class="ro-btn ro-btn--secondary" onclick="_roCloseModal()">Cancel</button>' +
      '<button class="ro-btn ro-btn--primary" onclick="saveConfirmSite()">Save</button>' +
    '</div>';
  _roOpenModal('Confirm Site', body, { hideDefaultActions: true });
}

// Save Confirm Site → one record per (scope × bucket). Persists to request_order_site_confirmations
// (upsert by planning_cycle+company+country+marketplace+series+bucket). Demo mode = in-memory only.
// Does NOT create request_orders (Confirm Site ≠ Send Request).
async function saveConfirmSite() {
  function val(id) { var el = document.getElementById(id); return el ? String(el.value || '').trim() : ''; }
  var bucketEls = document.querySelectorAll('#ro-cs-buckets .ro-cs-bucket:checked');
  var buckets = Array.prototype.map.call(bucketEls, function(el) {
    return { bucket: el.value, month: el.getAttribute('data-month') || '' };
  });
  if (!buckets.length) { alert('Please select at least one Planning Bucket (T1 / T2 / T3).'); return; }

  var status = val('ro-cs-status') || 'confirmed';
  var note = val('ro-cs-note');
  var series = val('ro-cs-series') || 'All';
  var confirmAll = !!(document.getElementById('ro-cs-all') && document.getElementById('ro-cs-all').checked);

  // Resolve the site scope(s) to confirm.
  var scopes = [];
  if (confirmAll) {
    var seen = {};
    _applyRequestOrderFilters(requestOrderState.data).forEach(function(item) {
      var sc = { company: item.company || 'All', country: item.country || 'All', marketplace: item.marketplace || 'All',
                 series: series === 'All' ? 'All' : (item.series || 'All') };
      var k = sc.company + '|' + sc.country + '|' + sc.marketplace + '|' + sc.series;
      if (seen[k]) return; seen[k] = 1;
      scopes.push(sc);
    });
    if (!scopes.length) { alert('No visible site scopes to confirm. Adjust filters and try again.'); return; }
  } else {
    scopes.push({ company: val('ro-cs-company') || 'All', country: val('ro-cs-country') || 'All',
                  marketplace: val('ro-cs-marketplace') || 'All', series: series });
  }

  // One confirmation record per (scope × bucket).
  var records = [];
  scopes.forEach(function(sc) {
    buckets.forEach(function(bk) {
      records.push({
        planning_cycle: (bk.month && bk.month.slice(0, 4)) || String(new Date().getFullYear()),
        company: sc.company, country: sc.country, marketplace: sc.marketplace, series: sc.series,
        bucket: bk.bucket, status: status, note: note
      });
    });
  });

  // Demo mode: in-memory only (no DB write). Mirror the DB shape so gates behave the same.
  if (!_roUseDb()) {
    records.forEach(function(r) {
      requestOrderState.confirmedSites.push({
        company: r.company, country: r.country, marketplace: r.marketplace, series: r.series,
        bucket: r.bucket, status: r.status, planningCycle: r.planning_cycle, note: r.note
      });
    });
    _roCloseModal();
    _roUpdateConfirmStatus();
    renderRequestOrderTable();
    alert('DEMO (in-memory only, NOT written to DB)\n\nSite confirmations: ' + records.length +
      ' record(s)\nBuckets: ' + buckets.map(function(b){return b.bucket;}).join(', ') +
      '\n\nLive mode writes to request_order_site_confirmations.');
    return;
  }

  // Live: persist to request_order_site_confirmations, then rehydrate from DB.
  try {
    var res = await window.KM.DB.upsertRequestOrderSiteConfirmations({ confirmations: records, confirmed_by: 'request-order' });
    _roLoadConfirmationsFromDb();
    _roCloseModal();
    _roUpdateConfirmStatus();
    renderRequestOrderTable();   // so Show = Confirmed / Pending reflects it
    alert('✅ Site Confirmed — ' + ((res && res.upserted) != null ? res.upserted : records.length) +
      ' record(s) saved to request_order_site_confirmations.\n\nBuckets: ' +
      buckets.map(function(b){return b.bucket;}).join(', ') +
      '\n\nConfirm Site ≠ Send Request — no Request Order created (spec §12.10).');
  } catch (err) {
    alert('Confirm Site 失敗：' + (err && err.message ? err.message : err) + '\n\n（未寫入 DB；請重試。）');
  }
}

// F1-7N-FA-3C-R6E-P0 — Site Confirm requirement, mirrored from the backend-owned flag via the KM.api Foundation
// (KM.api.requestOrderSiteConfirmRequired). FAIL-SAFE default TRUE: if the capability is unavailable, keep the ORIGINAL
// strict Site Confirm gate. When FALSE (the R6E controlled test), Send must NOT reject solely because Site Confirm is
// absent — every OTHER Send gate stays mandatory. Reversible: flip the flag back to true to restore the gate exactly.
function _roSiteConfirmRequired() {
  try { if (typeof window !== 'undefined' && window.KM && window.KM.api && typeof window.KM.api.requestOrderSiteConfirmRequired === 'function') return window.KM.api.requestOrderSiteConfirmRequired() === true; } catch (e) {}
  return true;
}
function _roUpdateConfirmStatus() {
  var el = document.getElementById('ro-confirm-status');
  if (!el) return;
  if (typeof _roSiteConfirmRequired === 'function' && !_roSiteConfirmRequired()) {
    // R6E — Site Confirm not required → remove the "No site confirmed yet" message + hide the status control entirely.
    el.textContent = ''; el.style.display = 'none'; el.className = 'ro-confirm-status';
    return;
  }
  el.style.display = '';
  var n = (requestOrderState.confirmedSites || []).filter(function(c) { return c.status === 'confirmed'; }).length;
  el.textContent = n ? (n + ' site scope(s) confirmed') : 'No site confirmed yet';
  el.className = 'ro-confirm-status' + (n ? ' is-confirmed' : '');
}

function syncRequestOrderScroll() {
  const scrollCol = document.getElementById('ro-scroll-col');
  const scrollHeader = document.getElementById('ro-scroll-header');
  
  if (!scrollCol || !scrollHeader) return;

  // Sync horizontal scroll between header and body.
  //
  // S4-R6 §7 - BOUND ONCE. `#ro-scroll-col` outlives every re-render, and this is called from
  // `_roRenderAll`, so each render added another scroll handler to the same element - all of them
  // live, all of them doing the identical transform on every scroll event.
  if (scrollCol._roScrollSyncBound) return;
  scrollCol._roScrollSyncBound = true;
  scrollCol.addEventListener('scroll', function() {
    scrollHeader.style.transform = `translateX(-${this.scrollLeft}px)`;
  });
}

// Send Request gate (Fix 1): every distinct site scope (country / marketplace / series) in the current
// filtered scope must be confirmed FOR EVERY requested bucket. Send T1 requires all scopes confirmed
// for T1; Send T2/T3 likewise; All Request requires T1 AND T2 AND T3. Returns still-pending scope labels.
// Reads DB-backed confirmedSites (rehydrated per render). buckets = ['T1'] | ['T2'] | ['T3'] | ['T1','T2','T3'].
function _roUnconfirmedSites(buckets) {
  const need = (buckets && buckets.length) ? buckets : ['T1', 'T2', 'T3'];
  const rows = _applyRequestOrderFilters(requestOrderState.data);
  const seen = {}, missing = [];
  rows.forEach(item => {
    const key = (item.country || '') + '|' + (item.marketplace || '') + '|' + (item.series || '');
    if (seen[key]) return;
    seen[key] = 1;
    const allBuckets = need.every(function(b) { return _roIsRowConfirmedForBucket(item, b); });
    if (!allBuckets) {
      const label = (item.country || '--') + ' / ' + (item.marketplace || '--') +
        (item.series ? (' / ' + item.series) : '');
      missing.push(label);
    }
  });
  return missing;
}

// Buckets to include for the selected Request Type (all / t1 / t2 / t3).
function _roBucketsForType(t) {
  if (t === 't1') return ['T1'];
  if (t === 't2') return ['T2'];
  if (t === 't3') return ['T3'];
  return ['T1', 'T2', 'T3'];
}

// Bucket → its planning month object in the CURRENT Order Planning cycle (R10 P1-A: _roOpTierMonths_, D-1 Asia/Taipei - the
// same months as the second-layer Order Allocation, so month/bucket stay consistent between the table and the drafts).
function _roBucketMonthObj(bucket) {
  var n3 = _roOpTierMonths_(3);
  return { T1: n3[0], T2: n3[1], T3: n3[2] }[bucket] || null;
}
// R10 P1-A - THE ONE MONTH A TIER IS SHOWN, WRITTEN AND SENT WITH. A persisted draft line answers with its own request_month
// (that is what the server will prove the Send against); otherwise the current cycle's month for the bucket. 'YYYY-MM' or ''.
function _roAllocTierYm_(item, bucket) {
  var ref = (typeof _roCanonicalRowFor_ === 'function') ? _roCanonicalRowFor_(item, bucket) : null;
  var m = (ref && ref.line && ref.line.request_month != null) ? String(ref.line.request_month).trim() : '';
  if (/^\d{4}-\d{2}$/.test(m)) return m;
  var mo = _roBucketMonthObj(bucket);
  return mo ? _roYmKey(mo) : '';
}
// fc_regular_forecast for item + a given month (same source/priority as the second-layer Basic FC).
function _roFcForItemMonth(item, mo) {
  if (!mo) return null;
  var DB = (window.KM && window.KM.DB) || {};
  var rows = ((DB.getFcRegularForecast && DB.getFcRegularForecast()) || []).filter(_roNewListingFc_).filter(function(r) {
    return _roUpper(r.sku) === _roUpper(item.sku) &&
      (!r.country || !item.country || _roUpper(r.country) === _roUpper(item.country)) &&
      (!r.marketplace || !item.marketplace || _roLower(r.marketplace) === _roLower(item.marketplace));
  });
  var row = rows.filter(function(r) { return String(r.year) === String(mo.year); })[0] || rows[0];
  if (!row) return null;
  var v = parseFloat(row[mo.key]);
  return isNaN(v) ? null : v;
}

// Send Request (Part 4): source = the Order Allocation edits (second-layer drafts). Only site-confirmed
// rows with a positive order_qty in the selected buckets are sent. Full-carton validation runs first.
// Live → persist allocation drafts + lines (with snapshots), create request_orders / request_order_lines
// (grouped by series; bucket PRESERVED per line — never merged), then mark drafts submitted.
// Demo → in-memory simulation only. NO shortage formula.
// F1-7N-FA-3C-R6A1 (G) — structured Send error message. Extracts a clean business message + the technical code/affected
// table from a canonical "PRODUCTION_SAFETY:<CODE> [table]" / leading-token error; NEVER renders "[object Object]".
// It makes NO "DB Draft retained" claim: a pre-write schema/gate/token failure wrote nothing (page inputs intact, safe
// to retry); a committed-unverified result explicitly says DO NOT retry + reload. Used by the Send catch below.
function _roSendErrorMessage_(err) {
  var raw = (err && err.message != null) ? String(err.message) : (typeof err === 'string' ? err : '');
  if (raw === '' || raw === '[object Object]') { try { raw = JSON.stringify(err); } catch (e) { raw = String(err); } }
  var m = raw.match(/PRODUCTION_SAFETY:([A-Z_]+)(?:\s*\[([^\]]+)\])?/);
  var code = m ? m[1] : (/^([A-Z_]{3,})/.test(raw) ? RegExp.$1 : 'SEND_FAILED');
  var table = (m && m[2]) ? m[2] : '';
  var business;
  if (/HEADER_MISSING|HEADER_ORDER_MISMATCH|SCHEMA|MISSING_REQUIRED_HEADER/.test(code)) {
    business = 'Send 無法完成：資料表結構不符（schema）。未寫入任何 Request Order，頁面輸入已保留，請聯繫維運確認後再試。';
  } else if (/DUPLICATE_CONFLICT/.test(code)) {
    business = 'Send 偵測到相同執行金鑰但內容不同（重複保護）。未重複建立，請重新載入後確認。';
  } else if (/COMMITTED_UNVERIFIED|RECONCILIATION/.test(code)) {
    business = 'Send 已送出但尚未確認完成 — 請勿重試。請重新載入頁面確認結果。';
  } else if (/TOKEN_MISMATCH|VERSION_CONFLICT|CONCURRENCY|IMMUTABLE_TERMINAL_STATUS|BLOCKED_CONFLICT/.test(code)) {
    business = 'Send 已停止：方案在您檢視後有變動。最新方案已重新載入，請確認後再送出。（未寫入任何 Request Order。）';
  } else {
    business = 'Send Request 失敗。頁面輸入已保留；請重新載入頁面確認是否已建立，再決定是否重試。';
  }
  var tech = 'Technical: ' + code + (table ? (' [' + table + ']') : '') + ((raw && raw !== code) ? (' — ' + raw) : '');
  return business + '\n\n▸ ' + tech;
}
window._roSendErrorMessage_ = _roSendErrorMessage_;



// ============================================================================================================
// F1-7N-FB-3A §E + ADDENDUM §4 — THE FROZEN WORKSET AND ITS HONEST DENOMINATORS.
// ------------------------------------------------------------------------------------------------------------
// WHERE "0/234" CAME FROM, exactly. The progress line read `allocation drafts 0/234`. That denominator was
// `drafts.length`, and `drafts` is built by iterating the FILTERED page rows and pushing ONE entry per SKU row
// that has at least one tier with orderQty > 0. So 234 was the number of SKU ROWS WITH A POSITIVE TIER
// QUANTITY, out of 495 AI-Plan rows on screen. It was NEVER a count of persisted
// `request_order_allocation_drafts`, and the user is right that the live table never held that many. The label
// was mine, introduced in FB-3, and it was simply wrong: I printed a SKU-row count under the word "drafts".
//
// An AI Plan row is NOT a persisted allocation draft. A row becomes a persisted draft only when this Send
// writes one (manual path) or when a canonical AI/job draft already exists for it (canonical path).
//
// The rules now enforced here:
//   • every count is computed ONCE, labelled with the unit it actually measures, and FROZEN;
//   • a phase denominator can never be a different unit from its phase's work item;
//   • the confirmation summary shows every count and every EXCLUSION with its reason before anything is written;
//   • counts are never mixed, summed across units, or relabelled.
var RO_SEND_UNITS_ = ['page_rows_in_scope', 'sku_rows_with_positive_tier', 'tier_cells_with_positive_qty',
    'distinct_skus', 'distinct_series', 'canonical_persisted_drafts', 'manual_drafts_to_create',
    'expected_request_order_headers', 'expected_request_order_lines'];
// Build the immutable count set for a Send. `drafts` is the per-SKU-row structure the caller already built.
function _roBuildWorkset_(drafts, bySeriesKeys, excluded, tierScope) {
    var tierCells = 0, skuSet = {}, seriesSet = {}, canonical = 0, manual = 0, lines = 0;
    for (var i = 0; i < drafts.length; i++) {
        var d = drafts[i];
        tierCells += d.lines.length;
        lines += d.lines.length;
        skuSet[String(d.item.sku)] = 1;
        seriesSet[String(d.item.series || '(no series)')] = 1;
        if (d.isCanonical) canonical++; else manual++;
    }
    var counts = {
        tier_scope: tierScope,
        page_rows_in_scope: excluded.rows_in_scope,
        sku_rows_with_positive_tier: drafts.length,
        tier_cells_with_positive_qty: tierCells,
        distinct_skus: Object.keys(skuSet).length,
        distinct_series: Object.keys(seriesSet).length,
        canonical_persisted_drafts: canonical,
        manual_drafts_to_create: manual,
        expected_request_order_headers: bySeriesKeys.length,
        expected_request_order_lines: lines,
        excluded: excluded
    };
    // Freeze so a later phase cannot mutate a denominator mid-run.
    try { Object.freeze(counts); Object.freeze(counts.excluded); } catch (e) {}
    return counts;
}
// Phase progress with an IMMUTABLE denominator and a unit-accurate label. The unit must be one of
// RO_SEND_UNITS_ so a phase can never advertise a count of something it is not iterating.
function _roSendPhase_(phase, done, total, unitLabel) {
    var pct = total ? Math.round((done / total) * 100) : 0;
    _roSetSendState_('LOADING', phase + ' ' + done + '/' + total + ' ' + unitLabel + ' (' + pct + '%) — do not close this page.');
}
window._roBuildWorkset_ = _roBuildWorkset_;
window._roSendUnits_ = function () { return RO_SEND_UNITS_.slice(); };

// ============================================================================================================
// F1-7N-FB-3 §D/§F — SEND REQUEST: bounded, latched, always terminal.
// ------------------------------------------------------------------------------------------------------------
// THE LIVE DEFECT. Send Request "waited a long time, produced no visible result, and the DB was unchanged".
// Source-proven, that is four separate faults compounding — none of them a business rule:
//   1. NO LATCH AND NO LOADING STATE. handleSendRequest disabled nothing, set no busy state, and had no
//      `finally`. The button element did not even carry an id. For the entire duration the page was
//      indistinguishable from frozen, and a second click started a SECOND full run.
//   2. A SERIAL MULTI-WRITE LOOP with no progress. Send performs 2-3 sequential HTTP writes PER SKU
//      (allocation-draft header, a concurrency-token read, allocation lines), then one per series, then one
//      lifecycle advance. Twenty SKUs is well over forty sequential Apps Script round trips.
//   3. A WHOLE-DB RELOAD PER WRITE. Every direct writer awaits _kmWriterPostWrite_, which falls back to
//      loadOperationDb({force:true}) whenever the scoped posture cannot be confirmed — so on such a session the
//      loop performed one whole-DB read AFTER EVERY ONE of those writes. This is the dominant cost when it
//      happens, and it is invisible from the outside.
//   4. NO CLIENT TIMEOUT. An unanswered request never settled, so the await never returned and (with no latch
//      to release) the page stayed in that state indefinitely.
// Fixes 1 and 2's feedback live here; 3 is collapsed to ONE reconcile via the declared write batch; 4 is fixed
// at the transport choke points in operation-system-db-api.js.
//
// WHAT IS DELIBERATELY NOT DONE: the serial per-SKU writes are NOT auto-retried and NOT collapsed into a new
// batch endpoint. A batch write endpoint would be a second writer for these tables, and retrying a business
// write automatically is only safe with an explicit server-side idempotency contract. Both are reported, not
// improvised.
var _roSendState = { busy: false, mountSeq: 0, requestId: '', startedAt: 0 };
var _roSendStateSeq_ = 0;
function _roSendBtn_() {
  return (typeof document !== 'undefined' && document.getElementById) ? document.getElementById('ro-send-request-btn') : null;
}
// The one visible progress/terminal surface for Send. Created next to the button; never on <body>.
function _roSendStatusHost_() {
  if (typeof document === 'undefined' || !document.getElementById) return null;
  var el = document.getElementById('ro-send-request-status');
  if (el) return el;
  var btn = _roSendBtn_();
  if (!btn || !btn.parentNode) return null;
  el = document.createElement('div');
  el.id = 'ro-send-request-status';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  el.style.fontSize = '12px';
  el.style.marginTop = '4px';
  el.style.display = 'none';
  btn.parentNode.appendChild(el);
  return el;
}
function _roEsc2_(v) {
  return (typeof _roEsc === 'function') ? _roEsc(v)
    : String(v == null ? '' : v).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; });
}
// state: IDLE | LOADING | SUCCESS | ERROR. Every path ends in one of the last three — never in LOADING.
function _roSetSendState_(state, text) {
  _roSendStateSeq_++;   // REV19: lets the single-flight wrapper tell whether the flow set its own end state
  var btn = _roSendBtn_();
  if (btn) {
    btn.disabled = (state === 'LOADING');
    btn.textContent = state === 'LOADING' ? 'Sending...' : 'Send Request';
    btn.classList.remove('is-loading', 'is-success', 'is-error');
    if (state === 'LOADING') btn.classList.add('is-loading');
    else if (state === 'SUCCESS') btn.classList.add('is-success');
    else if (state === 'ERROR') btn.classList.add('is-error');
    btn.setAttribute('aria-busy', state === 'LOADING' ? 'true' : 'false');
  }
  var el = _roSendStatusHost_();
  if (!el) return;
  if (state === 'IDLE' || state === 'LOADING') { el.style.display = 'none'; el.innerHTML = ''; return; }
  var color = state === 'ERROR' ? '#B91C1C' : (state === 'SUCCESS' ? '#166534' : '#64748B');
  el.innerHTML = '<span style="color:' + color + ';">' + _roEsc2_(_roSendStatusText_(state, text)) + '</span>';
  el.style.display = '';
}
// REV22 D (2026-12-06) - THE STATUS BESIDE THE BUTTON IS SHORT: Saving… / Sending… / Done / Not completed — <actionable reason>.
// Progress counts, drafts, checksums, journal phases and verified-header tallies stay in the trace (console), never here. An
// ERROR is never hidden and never reads as success. The Production timeout line (the REV20 A5 Sandbox split) is kept byte for
// byte. Pure presentation: callers still pass their own text, which the trace and the single-flight wrapper see unchanged.
function _roSendStatusText_(state, text) {
  var t = String(text == null ? '' : text);
  if (state === 'LOADING') {   // REV22 review F6: a running Send says so; an unsafe-to-close phase says to keep the page open
    if (t.indexOf('A Send is already running') === 0) return 'A Send is already running — please wait.';
    if (t.slice(0, 6).toLowerCase() === 'saving') return 'Saving…';
    return /do not close this page/i.test(t) ? 'Sending… — keep this page open' : 'Sending…';
  }
  if (state === 'SUCCESS') return t.indexOf('Done') === 0 ? t : 'Done';
  if (state === 'ERROR') {
    if (t.indexOf('No answer arrived in time.') === 0) return t;   // Production timeout text (Sandbox split exists): unchanged
    return (t.indexOf('Not completed') === 0 || t.indexOf('Not confirmed') === 0 || t.indexOf('A Send is already running') === 0) ? t : ('Not completed — ' + t);
  }
  return t;
}
// F1-7N-FB-3A §E — the FB-3 _roSendProgress_ helper is REMOVED. Its caller passed a SKU-row count under the
// label 'allocation drafts', which is exactly how '0/234 allocation drafts' was printed for a table that never
// held 234 drafts. Progress now goes through _roSendPhase_, whose denominators come from the FROZEN workset and
// whose labels name the unit actually being iterated.
// Compact instrumentation. Never logs a business row or any configuration value.
function _roSendTrace_(fields) {
  try {
    var line = { request_id: _roSendState.requestId, action: 'sendRequest' };
    for (var k in fields) { if (Object.prototype.hasOwnProperty.call(fields, k)) line[k] = fields[k]; }
    console.info('[ro-send]', JSON.stringify(line));
  } catch (e) {}
}
function _roSendRequestId_() {
  var r = 'ROSEND-';
  for (var i = 0; i < 8; i++) r += '0123456789ABCDEF'[Math.floor(Math.random() * 16)];
  return r;
}
window._roSendState_ = function () { return _roSendState; };
window._roSetSendState_ = _roSetSendState_;

// ============================================================================================================
// F1-7N-FB-3B §B/§C/§D/§E — SEND REQUEST: ONE CLICK, ONE SERVER ORCHESTRATION.
// ------------------------------------------------------------------------------------------------------------
// WHAT CHANGED, AND WHY THE CLIENT SAGA HAD TO GO. FB-3 latched the button, phased the progress and bounded the
// transport; FB-3A froze the counts and named the labels. Both were true improvements to a fundamentally wrong
// shape, and FB-3A said so: §G was left unimplemented and the browser still owned the business transaction.
// Three structural defects survived every client-side fix:
//
//   1. THE WORKSET WAS A VIEW, SO DISPLAY CONTROLS TRUNCATED A BUSINESS COMMAND. Send built its rows from
//      _applyRequestOrderFilters, which filters by Category tab, Risk and SKU search — and the Country and
//      Marketplace selections besides. A user who typed three characters into SKU search and pressed "All
//      Request" sent three SKUs and was told the Send had succeeded. FB-3A surfaced the truncation as a count
//      and asked for a decision; FB-3B has that decision (§B, user-frozen) and DELETES the filtering.
//   2. PROGRESS WAS OWNED BY A BROWSER TAB. Navigating, closing the tab or hitting the transport bound
//      mid-loop left the lifecycle half-advanced with no server record of what was intended.
//   3. QUANTITY AUTHORITY WAS ASSERTED, NOT PROVEN. The loop trusted its own in-memory map.
//
// THE USER-FROZEN SCOPE RULE (§B). The ONLY BUSINESS_SEND_SCOPE control is the request type:
//     ALL = the complete current eligible allocation population across ALL applicable countries, marketplaces
//           and tiers · T1 / T2 / T3 = the complete current eligible population of that tier, across all
//           countries and marketplaces.
//   Country, Marketplace, Category, Risk, Show mode, SKU search, pagination, the current visible page and
//   expanded/collapsed state are DISPLAY_ONLY and MUST NOT truncate the Send. This is intentional: Send
//   Request is a comprehensive one-time task, not a per-row selection.
//
// HOW THAT IS NOW STRUCTURAL RATHER THAN A PROMISE. The server builds the workset from the PERSISTED allocation
// drafts (66_ rosBuildWorkset_, which accepts no country / marketplace / category / risk / sku parameter at
// all). This page no longer supplies the population — it supplies the TIER SCOPE and its asserted quantities.
// A display filter cannot narrow a set it does not participate in producing, and re-adding one here could not
// narrow the Send even if someone tried.
//
// THE §C LIFECYCLE. AI Plan quantities are DEFAULTS. The authority is the latest SUCCESSFULLY PERSISTED
// user-edited quantity, and a Send never creates a draft from a raw AI Plan row and immediately sends it:
//     AI Plan / materialization -> persisted canonical draft -> user edits persisted through the canonical
//     writer -> scoped read-after-write verification -> frozen checksum + workset -> Send orchestration
// Before anything is written this handler flushes every pending edit AND WAITS for it, and the server then
// re-reads every affected draft and refuses the WHOLE Send if any asserted quantity is unsaved, missing or
// drifted. A prior DB quantity is never silently substituted for a newer edit that failed to save.
//
// THE §C CANONICAL CONFLICT — REPORTED, NOT HIDDEN. R4E5B used to create a DETERMINISTIC MANUAL draft
// ('RAD-M-…') for a never-materialized SKU inside the Send transition. That contradicted the standing rule
// "AI Plan remains the draft-creation boundary" AND the live flat-V2 deterministic identity
// ('RD::MONTHLY_ORDER::<YYYY-MM>::…'), under which a 'RAD-M-…' row is not the canonical draft for its scope at
// all. §C settles it: the workset is PERSISTED CANONICAL DRAFTS ONLY, so that create-inside-Send step is
// RETIRED. The consequence is real and is stated in the confirmation dialog rather than buried: a SKU that has
// never been materialized is no longer sendable in one click.
//
// PROGRESS AND NAVIGATION. There is no per-SKU write loop left to report, so progress is PHASE-based over the
// server's own phases. Navigating away can no longer cancel or own business progress: the orchestration is
// already running on the server, keyed by an execution key, and a late response is discarded for RENDERING
// only — never treated as "nothing happened".
// ============================================================================================================

// §B — the tier scope, and the ONLY mapping from a page control to a business scope value.
function _roSendTierScope_(requestType) {
  var t = String(requestType == null ? '' : requestType).trim().toLowerCase();
  return (t === 't1' || t === 't2' || t === 't3') ? t.toUpperCase() : 'ALL';
}

// §B — THE SEND SCOPE ROW UNIVERSE. Deliberately `requestOrderState.data` UNFILTERED.
// It does NOT consult, and must never consult: requestOrderState.filters.country, .marketplace, .risk, .sku,
// requestOrderState.categoryTab, requestOrderState.showMode, the pagination state or any expanded-row state.
// _applyRequestOrderFilters is the DISPLAY authority and is intentionally not called here. These page rows are
// used ONLY to compute the user's asserted quantities and the page-side candidate counts — the population that
// is actually sent is the server's, built from persisted drafts.
function _roSendScopeRows_() {
  var all = requestOrderState.data || [];
  // Site Confirm, when REQUIRED, is a business gate rather than a display filter, so it still applies.
  return _roSiteConfirmRequired() ? all.filter(_roIsRowConfirmed) : all;
}

// §C step 1 — FLUSH EVERY PENDING EDIT AND WAIT FOR IT. _roFlushPendingAutosaveOnUnmount_ is deliberately
// fire-and-forget (navigation must never block); a Send is the opposite case: it must not proceed over a write
// that is still in flight or that failed. Each pending callback goes through the SAME canonical locked writer
// and the SAME optimistic token, so this adds no second write path.
async function _roFlushDirtyEditsForSend_() {
  var out = { flushed: 0, failed: 0, errors: [] };
  var keys = Object.keys(_roAutosaveTimers_ || {});
  var pending = [];
  keys.forEach(function (k) {
    var t = _roAutosaveTimers_[k];
    if (t) { try { clearTimeout(t); } catch (e) {} }
    delete _roAutosaveTimers_[k];
    var fn = _roAutosavePending_[k];
    delete _roAutosavePending_[k];
    if (typeof fn !== 'function') return;
    try { pending.push(Promise.resolve(fn())); } catch (e2) { pending.push(Promise.reject(e2)); }
  });
  if (!pending.length) return out;
  out.flushed = pending.length;
  var settled = await Promise.all(pending.map(function (p) { return p.then(function () { return null; }, function (e) { return e; }); }));
  settled.forEach(function (e) { if (e) { out.failed++; out.errors.push(String((e && e.message) || e)); } });
  return out;
}

// §C — the ASSERTED quantities. One entry per SKU row identity carrying the quantities the USER believes are
// current, so the server can prove each one against the persisted draft. The quantity itself comes from the
// unchanged authority _roSendOrderQty_ (canonical persisted order_qty for a draft-backed SKU, else the manual
// effective value) — this is not a new quantity rule.
function _roBuildSendIntents_(rows, buckets) {
  var intents = [];
  (rows || []).forEach(function (entry) {
    var item = entry.item, lines = entry.lines;
    if (!lines.length) return;
    var tiers = {};
    lines.forEach(function (l) { tiers[l.bucket] = { order_qty: l.orderQty, month: l.month }; });
    intents.push({ company: item.company || '', country: item.country || '', marketplace: item.marketplace || '',
      sku: item.sku, series: item.series || '', tiers: tiers });
  });
  return intents;
}
function _roBuildSendDraftIds_(drafts) {
  var ids = {};
  (drafts || []).forEach(function (entry) {
    if (!(entry.lines || []).length) return;
    var draft = _roCanonicalDraftBySku[_roDraftKey_(entry.item)];
    if (!draft || !draft.draftId || /^(submitted|cancelled)$/.test(draft.status)) throw new Error('SEND_DRAFT_IDENTITY_NOT_SAVED');
    ids[String(draft.draftId)] = true;
  });
  return Object.keys(ids).sort();
}

// §D/§J — THE PROGRESS LINE. FB-3A's "allocation drafts 0/234" was a label defect (a SKU-row count printed as a
// draft count) and it must never come back, so this renderer names every unit explicitly and takes every number
// from the SERVER's frozen plan or its verified output — never from a page-side prediction.
//
// It also always answers the two questions a slow business write actually raises: WHERE IS IT (the journal
// phase), and MAY I WALK AWAY (safe-to-close / resumable). Both come from the server response.
var RO_SEND_PROGRESS_FIELDS_ = ['persisted_drafts', 'positive_tier_allocations', 'distinct_skus',
  'distinct_series', 'expected_headers', 'expected_lines', 'verified_headers', 'verified_lines',
  'journal_phase', 'safe_to_close'];
function _roSendProgressLine_(st) {
  st = st || {};
  var c = st.counts || {};
  return 'Send Request — ' + (st.journal_phase || 'working') +
    '  ·  persisted drafts ' + (c.active_persisted_drafts == null ? '?' : c.active_persisted_drafts) +
    '  ·  positive tier allocations ' + (c.positive_selected_tier_allocations == null ? '?' : c.positive_selected_tier_allocations) +
    '  ·  SKUs ' + (c.distinct_skus == null ? '?' : c.distinct_skus) +
    '  ·  Series ' + (c.distinct_series == null ? '?' : c.distinct_series) +
    '  ·  Request Orders verified ' + (st.verified_headers || 0) + '/' + (c.expected_request_order_headers == null ? '?' : c.expected_request_order_headers) + ' headers' +
    '  ·  lines verified ' + (st.verified_lines || 0) + '/' + (c.expected_request_order_lines == null ? '?' : c.expected_request_order_lines) +
    (st.continuation ? ('  ·  continuation ' + st.continuation) : '') +
    (st.safe_to_close ? '  ·  safe to close this page — the server owns the progress' : '  ·  do not close this page');
}
window._roSendProgressLine_ = _roSendProgressLine_;
window._roSendProgressFields_ = function () { return RO_SEND_PROGRESS_FIELDS_.slice(); };

// §D/§F — the confirmation summary. TWO clearly separated blocks, because conflating them is exactly the "234"
// defect: page rows are CANDIDATES, not persisted work units, and the dialog says so in those words.
//   ON THIS PAGE — 495 AI Plan rows / 234 SKU rows with a positive tier / 468 tier cells are CANDIDATE counts.
//   WILL BE SENT — the SERVER's counts over PERSISTED allocation drafts. This is the authority, and it is the
//                  FROZEN plan: the checksum shown here is the one the execute call must present back.
// POST-NIGHT 2026-10-28 (branch A) — the server's ongoing_supply block, as text for the dialogs: the suggested tiers it WITHHELD
// because their Ongoing supply is incomplete now (and why), and the operator-typed quantities it sends anyway. '' when none.
function _roSendOngoingText_(plan) {
  var o = plan && plan.ongoing_supply;
  if (!o || (!(o.withheld || []).length && !(o.operator_qty || []).length && o.ok !== false)) return '';
  function who(x) { var k = String(x.natural_key || '').split('|'); return k[0] + ' / ' + k[1] + ' / ' + k[2] + ' ' + k[3] + ' ' + x.request_bucket + ' ' + x.order_qty; }
  function why(x) { return x.code + ((x.unaccounted || []).length ? ': ' + x.unaccounted.map(function (u) { return u.code + ' ' + u.line + ' ' + (u.qty == null ? 'qty unknown' : u.qty); }).join('; ') : ''); }
  var t = '\n\nWITHHELD — ONGOING SUPPLY INCOMPLETE (server; the suggestion is not adopted until the data is repaired and recalculated)';
  if (o.ok === false) t += '\n  The Ongoing check could not run (' + o.code + '): every suggested tier is withheld.';
  (o.withheld || []).forEach(function (x) { t += '\n  ' + who(x) + '  <- ' + why(x)
    + (x.operator_edit === 'SAME_AS_SUGGESTION' ? '\n      your saved quantity is the suggested one, so it counts as the suggestion - type a different quantity to send your own' : ''); });
  if ((o.operator_qty || []).length) {
    t += '\n  Sent anyway - a quantity you typed is your decision, not the suggestion:';
    o.operator_qty.forEach(function (x) { t += '\n  ' + who(x) + '  (' + why(x) + ')'; });
  }
  return t;
}
window._roSendOngoingText_ = _roSendOngoingText_;
function _roSendConfirmSummary_(pageCounts, plan, typeLabel) {
  var c = (plan && plan.counts) || {};
  var x = (plan && plan.excluded) || {};
  var q = (plan && plan.quantity_verification) || {};
  var noDraft = Math.max(0, Number(pageCounts.sku_rows_with_positive_tier || 0) - Number(c.drafts_with_positive_selected_tier || 0));
  return 'Send Request — ' + typeLabel + '\n' +
    '\nSCOPE (user-frozen): tier scope ' + (plan && plan.tier_scope) + ' — the COMPLETE eligible population across' +
    '\nALL countries and marketplaces. Country, Marketplace, Category, Risk, Show mode, SKU search and' +
    '\npagination are DISPLAY ONLY and do NOT reduce this Send.' +
    '\n\nON THIS PAGE (candidate counts — NOT persisted allocation drafts)' +
    '\n  AI Plan rows loaded                 : ' + pageCounts.all_page_rows_loaded +
    '\n  SKU rows with a positive tier qty   : ' + pageCounts.sku_rows_with_positive_tier +
    '\n  Tier cells with a positive qty      : ' + pageCounts.tier_cells_with_positive_qty +
    '\n\nWILL BE SENT (server authority — PERSISTED allocation drafts, frozen)' +
    '\n  Active persisted drafts in the cycle: ' + c.active_persisted_drafts +
    '\n  Drafts with a positive tier in scope: ' + c.drafts_with_positive_selected_tier +
    '\n  Selected-tier allocations           : ' + c.selected_tier_allocations +
    '\n  POSITIVE selected-tier allocations  : ' + c.positive_selected_tier_allocations +
    '\n  Distinct SKUs                       : ' + c.distinct_skus +
    '\n  Distinct Series                     : ' + c.distinct_series +
    '\n  Request Orders to create (headers)  : ' + c.expected_request_order_headers +
    '\n  Request Order LINES to create       : ' + c.expected_request_order_lines +
    '\n  Total units                         : ' + c.total_units +
    '\n\nQUANTITY VERIFICATION' +
    '\n  Quantities asserted by this page    : ' + q.asserted +
    '\n  Verified against the database       : ' + q.verified +
    '\n  Saved zeros verified                : ' + (q.zero_verified || 0) +
    '\n  Persisted with no assertion         : ' + q.persisted_without_assertion +
    '\n\nEXCLUDED (server, typed)' +
    '\n  Page rows with NO persisted draft   : ' + noDraft + '  <- enter a quantity (which now saves a draft) first' +
    '\n  Already submitted (header terminal) : ' + (x.status_submitted || 0) +
    '\n  Cancelled                           : ' + (x.status_cancelled || 0) +
    '\n  Tier already sent (tier terminal)   : ' + (x.tier_terminal_already_sent || 0) +
    '\n  Tier saved as 0 (no line is created): ' + (x.tier_zero_or_blank_qty || 0) +
    '\n  Tier out of the selected scope      : ' + (x.tier_out_of_scope || 0) +
    (typeof _roSendOngoingText_ === 'function' ? _roSendOngoingText_(plan) : '') +   // the summary stays self-contained
    '\n\nPlanning cycle: ' + (plan && plan.planning_cycle) +
    '\nFrozen source  : ' + (plan && plan.workset_checksum) +
    '\n\nEXACTLY this frozen set will be executed. If the persisted allocation changes before you confirm,' +
    '\nthe Send is refused (SEND_WORKSET_DRIFT) and you will be asked to preview again — it is never' +
    '\nsilently replaced by a different or larger Send.' +
    '\n\nProceed?';
}
window._roSendConfirmSummary_ = _roSendConfirmSummary_;
window._roSendTierScope_ = _roSendTierScope_;
window._roBuildSendIntents_ = _roBuildSendIntents_;

// ------------------------------------------------------------------------------------------------------------
// §D — THE AUTOMATIC CONTINUATION LOOP.
//
// A user click may cause several TECHNICAL calls, and that is not a return to the old per-SKU browser saga. The
// difference is total and it is worth stating precisely:
//   · every call carries the SAME immutable execution key and the SAME confirmed checksum;
//   · the browser sends no work list, no grouping, no ordering and no selection — it asks "continue";
//   · the SERVER reads its journal and decides the next work item;
//   · a reload can call requestOrder.send.status and continue from the same journal;
//   · the workset is NEVER rebuilt by the client, and a changed source is refused server-side as drift.
// The loop is bounded, reports each continuation, and stops on the first non-continuable answer.
// ------------------------------------------------------------------------------------------------------------
async function _roPrepareSendPlan_(DB, basePayload) {
  var pv = await DB.sendRequestOrderOrchestration(Object.assign({ mode: 'preview' }, basePayload));
  if (!pv || pv.success === true || String((pv.error && pv.error.code) || pv.code || '') !== 'SEND_EXECUTION_RECONCILIATION_REQUIRED') return pv;
  function stop(code, message) {
    return { success: false, recoveryPending: true, error: { code: code, message: message,
      details: { prior_result_possible: true } } };
  }
  if (typeof DB.getRequestOrderSendStatus !== 'function') return stop('SEND_RECOVERY_STATUS_UNAVAILABLE', 'The saved Send cannot be checked on this page version. Reload; do not start another Send.');
  var checked;
  try { checked = await DB.getRequestOrderSendStatus(Object.assign({}, basePayload)); }
  catch (e) { return stop('SEND_RECOVERY_STATUS_UNAVAILABLE', 'The saved Send status could not be read. Do not start another Send.'); }
  var s = checked && checked.success === true && checked.data;
  if (!s || !s.orchestration_key || !s.workset_checksum || s.planning_cycle !== basePayload.planning_cycle || s.tier_scope !== basePayload.tier_scope ||
      !s.counts || !Number.isFinite(Number(s.counts.positive_selected_tier_allocations)) || Number(s.counts.positive_selected_tier_allocations) <= 0)
    return stop('SEND_RECOVERY_STATUS_UNVERIFIED', 'The saved Send identity or frozen source could not be verified. Do not start another Send.');
  if (s.status === 'COMPLETED') {
    if (!s.result || !/^(COMPLETED|ALREADY_COMPLETED)$/.test(s.result.status)) return stop('SEND_RECOVERY_RESULT_UNVERIFIED', 'The completed Send result is incomplete. Check Request Orders before retrying.');
    return { success: true, data: Object.assign({}, s, { recovery: true, completedResult: s.result, confirm_with_checksum: s.workset_checksum }) };
  }
  if (s.lease_held !== false || (s.cycle_owner && s.cycle_owner !== s.orchestration_key))
    return stop('SEND_RECOVERY_BUSY', 'A Send execution is still active. Wait for it to finish; do not start another Send.');
  if (s.resumable !== true || !/^(PREVIEW|FAILED|PARTIAL|RUNNING|OUTPUT_VERIFICATION_FAILED|TRANSITION_FAILED)$/.test(s.status))
    return stop('SEND_RECOVERY_STATUS_UNVERIFIED', 'The saved Send is not proven resumable. Check its status before retrying.');
  return { success: true, data: Object.assign({}, s, { recovery: true, confirm_with_checksum: s.workset_checksum }) };
}
function _roSendResumeConfirmSummary_(plan, typeLabel) {
  var c = plan.counts || {};
  return (plan.completedResult ? 'Read completed Send' : 'Continue saved Send') + ' - ' + typeLabel +
    '\n\nPlanning cycle: ' + plan.planning_cycle + '\nTier scope: ' + plan.tier_scope +
    '\nSaved status: ' + plan.status + '\nSeries already recorded: ' + plan.series_done + ' / ' + plan.series_total +
    '\nFrozen Request Orders: ' + c.expected_request_order_headers + '\nFrozen lines: ' + c.expected_request_order_lines +
    '\nFrozen units: ' + c.total_units + '\n\nExecution key: ' + plan.orchestration_key +
    '\nFrozen source: ' + plan.workset_checksum +
    (plan.completedResult ? '\n\nThis Send already completed. Only its saved result will be read; no order will be sent again.' :
      '\n\nContinue the SAME execution and frozen source. Existing orders are reused, not recreated. Changed source data will be refused by the server.') +
    '\n\nProceed?';
}
async function _roSendRunToCompletion_(basePayload, checksum, plan, sendMount) {
  if (plan && plan.completedResult && /^(COMPLETED|ALREADY_COMPLETED)$/.test(plan.completedResult.status))
    return { done: true, data: plan.completedResult, continuation: 0, confirmedByReadback: true };
  var DB = window.KM.DB;
  var maxLoops = 40;                 // matches the server's ROS_MAX_CONTINUATIONS_; the server refuses beyond it
  var continuation = 0;
  var lastPartial = null;
  // REV22 review (Send text): the ROs already reported by EARLIER continuations travel with every not-done return, so a later
  // refusal / unknown answer can never be reported as "nothing written" (see _roSendWrittenSoFar_).
  var written = { created: [], reused: [] };
  if (plan && plan.recovery && (plan.request_orders || []).length)
    written = _roSendWrittenSoFar_(written, { request_orders_reused: plan.request_orders });
  for (var i = 0; i < maxLoops; i++) {
    var payload = Object.assign({}, basePayload, { mode: 'execute', confirmed_checksum: checksum, continuation: continuation });
    var res = await DB.sendRequestOrderOrchestration(payload);
    if (!res || res.success !== true) {
      // An expired socket does not cancel Apps Script. Check the journal, never repeat the write.
      var timeout = res && res.error && /REQUEST_TIMEOUT|HTTP_TRANSPORT_ERROR/.test(String(res.error.code || ''));
      if (timeout && typeof DB.getRequestOrderSendStatus === 'function') {
        _roSetSendState_('LOADING', 'Checking Send result...');
        var checked;
        try { checked = await DB.getRequestOrderSendStatus(Object.assign({}, basePayload, { orchestration_key: plan.orchestration_key })); } catch (eCheck) {}
        var status = checked && checked.success === true && checked.data;
        if (status && status.status === 'COMPLETED' && status.result && /^(COMPLETED|ALREADY_COMPLETED)$/.test(status.result.status))
          return { done: true, res: checked, data: status.result, continuation: continuation, confirmedByReadback: true };
        if (status) {
          written = _roSendWrittenSoFar_(written, { request_orders_reused: status.request_orders || [] });
          res.error.details = Object.assign({}, res.error.details || {}, { read_only_status: status.status, lease_held: status.lease_held });
        }
      }
      return { done: false, res: res, continuation: continuation, lastPartial: lastPartial, written: written };
    }
    var d = res.data || {};
    // REV22: only a COMPLETED / ALREADY_COMPLETED answer is success; any other final status (a mixed Send that wrote
    // some ROs and refused one, an unknown status) is NOT completed and must never reach the success summary.
    if (d.status !== 'PARTIAL_RESUMABLE') return (d.status === 'COMPLETED' || d.status === 'ALREADY_COMPLETED')
      ? { done: true, res: res, data: d, continuation: continuation }
      : { done: false, incomplete: true, res: res, data: d, continuation: continuation, lastPartial: lastPartial, written: written };

    // A voluntary slice boundary. Report it, then continue automatically — the operator is not asked to press
    // anything, and the label says a continuation is running rather than pretending it is one long request.
    lastPartial = d;
    written = _roSendWrittenSoFar_(written, d);
    continuation = Number(d.continuation || continuation) + 1;
    _roSendTrace_({ phase: 'continuation', continuation: continuation, series_done: d.series_done,
      series_remaining: d.series_remaining, verified_headers: d.verified_headers, verified_lines: d.verified_lines,
      slice_budget_ms: d.slice_budget_ms, elapsed_ms: d.elapsed_ms });
    if (sendMount === _roSendState.mountSeq) {
      _roSetSendState_('LOADING', _roSendProgressLine_({ counts: d.counts, verified_headers: d.verified_headers,
        verified_lines: d.verified_lines, journal_phase: 'continuing (' + d.series_done + '/' + d.series_total + ' Series)',
        continuation: continuation, safe_to_close: d.safe_to_close === true }));
    }
  }
  return { done: false, exhausted: true, res: null, lastPartial: lastPartial, continuation: continuation, written: written };
}
// REV22 review (Send text): the union (by RO id / number) of the created / reused Request Orders reported so far plus those in
// one more answer payload (res.data, or res.error.details - db-api _kmCmdErr_ puts a refusal's payload there with data:null).
// REV22 re-review B1 / N3 - the ONLY proof that a refused execute call wrote nothing further: db-api's own
// error.details.zero_write === true (_kmZeroWriteProven_), or a refusal code that is decided BEFORE any write (the gate /
// credential / transport-config refusals, the deploy-contract refusal and the server's pre-write Send checks). A success answer,
// an unknown code, no code or no answer proves nothing. _roSendOrchestrationErrorMessage_ keeps an identical inline copy (suites
// extract it alone); rev22-op-ui-review-fixes checks both surfaces agree.
var RO_SEND_PREWRITE_REFUSALS_ = ['SANDBOX_WRITE_NOT_ALLOWED', 'SANDBOX_ACTION_NOT_ALLOWED', 'CALLER_CREDENTIAL_REQUIRED', 'CALLER_CREDENTIAL_NOT_CONFIGURED',
  'TRANSPORT_NOT_CONFIGURED', 'AUTH_REQUIRED', 'DEPLOYMENT_CONTRACT_MISMATCH', 'QUANTITY_VERIFICATION_FAILED', 'MISSING_UNITS_PER_CARTON', 'SEND_WORKSET_DRIFT'];
function _roSendRefusalProvesNoWrite_(res) {
  if (!res || res.success === true || !res.error) return false;
  var e = res.error;
  return !!(e.details && e.details.zero_write === true) || RO_SEND_PREWRITE_REFUSALS_.indexOf(String(e.code || '')) >= 0;
}
// REV22 final nit F-2: an answer that reports only COUNTS (verified_headers / series_done, no RO list) is evidence of an earlier
// write too - headers / series keep the largest count seen, so a later refusal never says "Nothing was written".
function _roSendWrittenSoFar_(acc, payload) {
  acc = acc || { created: [], reused: [] };
  var out = { created: (acc.created || []).slice(), reused: (acc.reused || []).slice(), headers: Number(acc.headers) || 0, series: Number(acc.series) || 0 };
  if (payload && typeof payload === 'object') {
    var vh = Number(payload.verified_headers), sd = Number(payload.series_done);
    if (isFinite(vh) && vh > out.headers) out.headers = vh;
    if (isFinite(sd) && sd > out.series) out.series = sd;
  }
  var aliases = function (x) { return typeof x === 'string' ? [x] : x && [x.request_order_id, x.request_order_no].filter(Boolean).map(String) || []; };
  var same = function (a,b) { return aliases(a).some(function (k) { return aliases(b).indexOf(k) >= 0; }); };
  var add = function (list, items) { (Array.isArray(items) ? items : []).forEach(function (x) {
    var index = list.findIndex(function (y) { return same(x,y); });
    if (index >= 0 && x && typeof x === 'object') list[index] = Object.assign({},typeof list[index] === 'object' ? list[index] : {},x);
    else if (index < 0 && aliases(x).length) list.push(x);
  }); };
  if (payload && typeof payload === 'object') { add(out.created, payload.request_orders_created); add(out.reused, payload.request_orders_reused); }
  out.reused = out.reused.filter(function (x) {
    var index = out.created.findIndex(function (y) { return same(x,y); });
    if (index >= 0 && x && typeof x === 'object') out.created[index] = Object.assign({},typeof out.created[index] === 'object' ? out.created[index] : {},x);
    return index < 0;
  });
  return out;
}

function _roAllocationEditsBlockSend_() {
  var pending = document.querySelector('#request-order-section .ro-alloc-qty:is(.is-saving,.is-invalid,.is-conflict), #request-order-section .ro-alloc-note:is(.is-saving,.is-invalid,.is-conflict)');
  // Closing a detail panel must not hide an unsaved decision from Send.
  Object.keys(requestOrderState.allocEdits || {}).forEach(function (key) {
    var draft = _roCanonicalDraftBySku[key], edits = requestOrderState.allocEdits[key];
    ['T1', 'T2', 'T3'].forEach(function (tier) {
      var e = edits[tier], saved = draft && draft.lines && draft.lines[tier];
      if (!e) return;
      if (e.invalidQty || e.orderQty != null && e.orderQty !== '' &&
          (saved ? Number(e.orderQty) !== Number(saved.order_qty) : Number(e.orderQty) > 0)) pending = true;
      if (e.note != null && String(e.note) !== String(saved && saved.note || '')) pending = true;
    });
  });
  if (!pending) return false;
  _roSetSendState_('ERROR', 'Allocation edits are unsaved or still saving. Nothing was sent.');
  return true;
}
var _roActiveAllocationSaves_ = [], _roSendDraining_ = false;
function _roTrackAllocationSave_(promise) {
  var tracked = Promise.resolve(promise);
  _roActiveAllocationSaves_.push(tracked);
  function done() { var i = _roActiveAllocationSaves_.indexOf(tracked); if (i >= 0) _roActiveAllocationSaves_.splice(i, 1); }
  tracked.then(done, done); return tracked;
}
async function _roDrainAllocationSaves_() {
  // Commit the focused value even when the browser has not emitted change/blur yet.
  document.querySelectorAll('#request-order-section .ro-alloc-qty').forEach(function (input) {
    if (input.disabled) return;
    var edit = (requestOrderState.allocEdits[_roAllocKey(input.dataset)] || {})[input.dataset.bucket];
    var intended = input.value === '' ? 0 : Number(input.value);
    if (edit && edit.uncommitted || String(input.value) !== String(input.defaultValue) && (!edit || Number(edit.orderQty) !== intended)) _roAllocEdit(input);
  });
  // Send is an explicit save boundary for typed values whose expanded row left the DOM.
  Object.keys(requestOrderState.allocEdits || {}).forEach(function (key) {
    var item = (requestOrderState.data || []).find(function (r) { return _roDraftKey_(r) === key; });
    if (!item) return;
    ['T1', 'T2', 'T3'].forEach(function (bucket) {
      var edit = requestOrderState.allocEdits[key][bucket];
      if (!edit || !edit.uncommitted || edit.invalidQty) return;
      var input = { value: String(edit.orderQty == null ? '' : edit.orderQty), dataset: Object.assign({}, item, { bucket: bucket, month: edit.month || _roAllocTierYm_(item, bucket) }),
        classList: { add: function () {}, remove: function () {}, toggle: function () {} } };
      _roAllocEdit(input);
    });
  });
  _roFlushPendingAutosaveOnUnmount_();
  var timer;
  try {
    return await Promise.race([
      (async function () {
        while (_roActiveAllocationSaves_.length) await Promise.all(_roActiveAllocationSaves_.slice().map(function (p) { return p.catch(function () {}); }));
        return true;
      })(),
      new Promise(function (resolve) { timer = setTimeout(function () { resolve(false); }, 90000); })
    ]);
  } finally { clearTimeout(timer); }
}
async function handleSendRequest() {
  // SINGLE-FLIGHT. A second click while an orchestration is running is refused outright.
  if (_roSendState.busy) { _roSetSendState_('LOADING', 'A Send is already running — please wait for it to finish.'); return; }
  if (_roSendDraining_) return;
  if (_roHydrationFlight_) await _roHydrationFlight_;
  if (_roHydrationStatus === 'ERROR') { _roSetSendState_('ERROR', 'Saved allocations could not be read. Nothing was sent; retry loading the saved drafts.'); return; }
  _roSendDraining_ = true;
  try {
    var waitingForEdits = _roActiveAllocationSaves_.length || Object.keys(_roAutosavePending_).length;
    if (waitingForEdits) _roSetSendState_('LOADING', 'Saving allocation edits...');
    if (!await _roDrainAllocationSaves_()) { _roSetSendState_('ERROR', 'Allocation save is still pending. Nothing was sent.'); return; }
    if (waitingForEdits) _roSetSendState_('IDLE', '');
  } finally { _roSendDraining_ = false; }
  if (_roAllocationEditsBlockSend_()) return;
  const _sendMount = _roSendState.mountSeq;   // page-transition guard: a late result must not repaint a newer page
  const requestType = document.getElementById('ro-request-type').value;
  const buckets = _roBucketsForType(requestType);
  const typeLabel = { all: 'All Request (T1+T2+T3)', t1: 'T1 Request', t2: 'T2 Request', t3: 'T3 Request' }[requestType];
  const tierScope = _roSendTierScope_(requestType);   // §B — the ONLY business scope control

  // Gate 1 (Site Confirm) — F1-7N-FA-3C-R6E-P0: enforced ONLY when Site Confirm is REQUIRED (backend-owned flag).
  if (_roSiteConfirmRequired()) {
    if (!(requestOrderState.confirmedSites || []).some(function(c) { return c.status === 'confirmed'; })) {
      alert('Please confirm all site scopes before sending this request.');
      return;
    }
    const pendingSites = _roUnconfirmedSites(buckets);
    if (pendingSites.length) {
      alert('Please confirm all site scopes before sending this request.\n\nPending (' + buckets.join('+') + '): ' + pendingSites.join(', '));
      return;
    }
  }

  // F1-7L: the per-line FC snapshot reads the broad-cache FC slice; ensure the bounded second-layer tables are
  // loaded before reading quantities (no whole Operation DB, no startup prime).
  try { await _roEnsureL2Tables(false); } catch (e) {}

  // §B — the UNFILTERED row universe. _applyRequestOrderFilters is NOT called: it is the DISPLAY authority.
  const rows = _roSendScopeRows_();
  const drafts = [];        // { item, lines:[...], isCanonical } — page-side CANDIDATES only, never written from here
  let partialCount = 0;
  const _roExcluded = {
    rows_in_scope: rows.length,
    all_page_rows: (requestOrderState.data || []).length,
    // §B — 0 BY CONSTRUCTION. The Send universe is the unfiltered page data, so no display control can remove a
    // row from it. The field is kept (and asserted) so the guarantee is visible in the dialog and in the trace.
    removed_by_display_filters: 0,
    already_submitted_sku: 0,
    no_positive_tier_qty: 0
  };
  rows.forEach(function(item) {
    if (_roDraftIsHistorical_((_roCanonicalDraftBySku || {})[_roDraftKey_(item)])) return;
    // R4E5B §14/§18 — an already-executed (terminal submitted) SKU is never re-executed. The SERVER re-checks
    // this against the persisted status; this count exists so the dialog can explain the page-vs-server delta.
    // Old submitted orders are immutable history, not a ban on the next request.
    const edits = requestOrderState.allocEdits[_roAllocKey(item)] || {};
    const upc = parseFloat(item.boxSize) || 0;
    const lines = [];
    buckets.forEach(function(b) {
      const idx = RO_TIER_LABELS.indexOf(b);
      const e = edits[b] || {};
      // R4E4 §10 — canonical persisted order_qty for a draft-backed SKU; else the manual effective value.
      // UNCHANGED authority: this is the number ASSERTED to the server, which then proves it against the DB.
      const eff = _roSendOrderQty_(item, idx, b, e);
      const q = (eff == null) ? 0 : Number(eff);
      if (isNaN(q) || q <= 0) return;
      const cb = _roCartonBreak(q, upc);
      if (cb.isValid && cb.isPartial) partialCount++;    // NON-blocking manual partial carton
      const mo = _roBucketMonthObj(b);
      // R10 P1-A: the intent month is the SAME month the row shows and the draft carries (_roAllocTierYm_).
      const moYm = (typeof _roAllocTierYm_ === 'function') ? _roAllocTierYm_(item, b) : (mo ? (mo.year + '-' + String(mo.idx + 1).padStart(2, '0')) : '');
      lines.push({ bucket: b, month: moYm || e.month || '', orderQty: q });
    });
    var isCanon = (typeof _roIsCanonicalDraftSku_ === 'function') && _roIsCanonicalDraftSku_(item);
    if (lines.length) drafts.push({ item: item, lines: lines, isCanonical: isCanon });
    else _roExcluded.no_positive_tier_qty++;
  });

  // Page-side CANDIDATE counts, frozen and unit-labelled. NOT the send authority — the dialog labels them
  // "candidate counts — NOT persisted allocation drafts".
  const bySeries = {};
  drafts.forEach(function(d) { bySeries[d.item.series || '(no series)'] = 1; });
  const _roWorkset = _roBuildWorkset_(drafts, Object.keys(bySeries), _roExcluded, typeLabel);

  // §C step 1 — FLUSH pending edits and WAIT. A failed flush blocks the ENTIRE Send: a Send over an edit that
  // did not persist would silently use the older DB quantity, which is exactly what must not happen.
  _roSetSendState_('LOADING', 'Saving pending quantity edits…');
  const flush = await _roFlushDirtyEditsForSend_();
  if (flush.failed) {
    _roSetSendState_('ERROR', flush.failed + ' quantity edit(s) could not be saved. Nothing was sent.');
    alert('Send Request 已停止 — ' + flush.failed + ' 筆數量編輯未能寫入資料庫。\n\n' +
      'Nothing was sent and nothing was written. The unsaved value is still on screen: correct it, let it save, then Send again.\n\n' +
      '▸ ' + flush.errors.slice(0, 5).join('\n▸ '));
    return;
  }

  const DB = window.KM.DB;
  if (_roAllocationEditsBlockSend_()) return;
  const planningCycle = _roSendPlanningCycle_();
  if (!planningCycle) {
    _roSetSendState_('ERROR', 'The planning month could not be determined. Nothing was sent; run Search or AI Plan first.');
    alert('Send Request 已停止：無法判斷目前的 planning cycle（YYYY-MM）。\n\nNothing was sent. Run AI Plan / Search first so the current cycle is established.');
    return;
  }
  const intents = _roBuildSendIntents_(drafts, buckets);
  // R4E5B kept its execution planning-cycle input as the YEAR. It is passed through UNCHANGED so a Send that was
  // interrupted under the previous client converges on the SAME Request Order rather than creating a second one.
  const executionCycle = String(new Date().getFullYear());
  const basePayload = { tier_scope: tierScope, planning_cycle: planningCycle,
    execution_planning_cycle: executionCycle, intents: intents, actor: 'request-order',
    allocation_draft_ids: _roBuildSendDraftIds_(drafts) };

  // Demo mode: no DB — never reaches the orchestration.
  if (!_roUseDb()) {
    console.log('=== Send Request (DEMO, in-memory only) ===', { typeLabel: typeLabel, tierScope: tierScope, intents: intents.length });
    alert('DEMO (in-memory only, NOT written to DB)\n\n' + typeLabel +
      '\nSKU rows with a positive tier: ' + _roWorkset.sku_rows_with_positive_tier +
      '\nTier cells: ' + _roWorkset.tier_cells_with_positive_qty +
      '\n\nLive mode would run ONE server orchestration over the PERSISTED allocation drafts.');
    _roSetSendState_('IDLE', '');
    return;
  }
  if (typeof DB.sendRequestOrderOrchestration !== 'function') {
    _roSetSendState_('ERROR', 'Send is not available on this page version. Nothing was sent; reload the page.');
    alert('Send Request 無法執行：前端未載入 Send orchestration 傳輸層。\n\nNothing was sent. Reload the page; if it persists, the frontend deploy is incomplete.');
    return;
  }

  // ---- §F PREVIEW FIRST. Zero business writes; it FREEZES the plan in the server journal and returns the
  // checksum the execute call must present back. The counts the user approves are therefore the ones that will
  // execute, not a page-side prediction of them.
  _roSetSendState_('LOADING', 'Freezing the persisted allocation…');
  const pv = await _roPrepareSendPlan_(DB, basePayload);
  if (!pv || pv.success !== true) {
    var recoveryPending = !!(pv && pv.recoveryPending);
    _roSetSendState_('ERROR', recoveryPending ? 'Saved Send is not confirmed. Do not start a new Send.' : 'Send could not be prepared. Nothing was written.');
    alert(_roSendOrchestrationErrorMessage_(pv, recoveryPending, recoveryPending ? 'recovery' : 'preview'));
    return;
  }
  const plan = pv.data || {};
  if (plan.status === 'NO_ELIGIBLE_PERSISTED_ALLOCATION' || !Number(((plan.counts) || {}).positive_selected_tier_allocations)) {
    _roSetSendState_('IDLE', '');
    // branch A: when the server withheld the persisted suggestions, say THAT - the drafts exist, their supply is incomplete
    if (((plan.ongoing_supply || {}).withheld || []).length) {
      alert('Nothing can be sent — ' + typeLabel + '. Every persisted suggestion in scope was WITHHELD by the server because its Ongoing ' +
        'supply is incomplete now. Repair the named PO data and recalculate; the suggestion becomes sendable again only then. ' +
        'Nothing was written.' + _roSendOngoingText_(plan));
      return;
    }
    _roSetSendState_('IDLE', '');
    alert('No draft orders to send.');
    return;
  }
  const frozenChecksum = String(plan.confirm_with_checksum || plan.workset_checksum || '');
  if (!frozenChecksum) {
    _roSetSendState_('ERROR', 'The server did not confirm what to send. Nothing was written; reload and try again.');
    alert('Send Request 已停止：伺服器未回傳凍結後的來源檢查碼（workset checksum）。\n\nNothing was written. Reload and try again; if it persists, the Apps Script deploy is incomplete.');
    return;
  }
  if (!confirm(plan.recovery ? _roSendResumeConfirmSummary_(plan, typeLabel) : _roSendConfirmSummary_({ all_page_rows_loaded: _roExcluded.all_page_rows,
      sku_rows_with_positive_tier: _roWorkset.sku_rows_with_positive_tier,
      tier_cells_with_positive_qty: _roWorkset.tier_cells_with_positive_qty }, plan, typeLabel) +
      (partialCount ? ('\n\n(Partial-carton lines on this page: ' + partialCount + ' — allowed, recorded with loose units.)') : ''))) {
    _roSetSendState_('IDLE', '');
    return;
  }

  // ---- COMMIT. ONE user click; one immutable execution key; the server decides each next work item. ---------
  _roSendState.busy = true;
  _roSendState.requestId = _roSendRequestId_();
  _roSendState.startedAt = Date.now();
  _roSetSendState_('LOADING', _roSendProgressLine_({ counts: plan.counts, verified_headers: 0, verified_lines: 0,
    journal_phase: 'starting', safe_to_close: true }));
  _roSendTrace_({ phase: 'start', tier_scope: tierScope, planning_cycle: planningCycle,
    orchestration_key: plan.orchestration_key, workset_checksum: frozenChecksum,
    page_candidates: _roWorkset, server_plan: plan.counts });
  try {
    const run = await _roSendRunToCompletion_(basePayload, frozenChecksum, plan, _sendMount);
    if (run.exhausted) {
      _roSendTrace_({ phase: 'continuation_exhausted', continuation: run.continuation, verdict: 'PARTIAL' });
      if (_sendMount === _roSendState.mountSeq) {
        // REV22 D: a Send that stopped part-way is NOT a pure timeout - on a guard-verified Sandbox page it is STOP + a read-only
        // readback (REV21 U1; reconcile is denied there). Production keeps its resumable text (alert byte-identical).
        var _roSbxX = false;
        try { _roSbxX = /^sandbox:[0-9a-f]{12}$/.test(String(window.KM.DB.envId() || '')); } catch (_e) { _roSbxX = false; }
        _roSetSendState_('ERROR', 'Send stopped part-way and is not finished. ' + (_roSbxX ? 'Stop; ask for a read-only request_orders / allocation readback; do not resend and do not run reconcile.' : 'Press Send again to continue the same Send.'));
        alert(_roSbxX ? ('Send Request 尚未完成（已達本頁的自動續行上限）\n\nStop; ask for a read-only request_orders / allocation readback; do not resend and do not run reconcile.\n\nExecution key: ' + (plan.orchestration_key || '(unknown)')) : ('Send Request 尚未完成（已達本頁的自動續行上限）\n\n' +
          'The Send is RESUMABLE and nothing is lost: the server journal owns the progress. Press Send again to ' +
          'continue the SAME execution — completed Series are skipped by execution key, so nothing is duplicated.\n\n' +
          'Execution key: ' + (plan.orchestration_key || '(unknown)')));
        // REV22 review F6: the short Sandbox alert above keeps the execution key too (the read-only readback is by key).
      }
      return;
    }
    if (!run.done) {
      const res = run.res, err = (res && res.error) || {};
      const indeterminate = /REQUEST_TIMEOUT/.test(String(err.code || ''));
      // REV22 review F5: no readable answer after dispatch (transport failure / unreadable answer / no code; db-api ACK_UNKNOWN)
      // is an UNKNOWN outcome - never "nothing written". REV22 (ORDER): a not-completed final status, or a refusal that still
      // reports written ROs, is NOT completed and names the written count.
      const unknownOutcome = !indeterminate && !run.incomplete && !(res && res.success === true) &&
        (!res || /^(HTTP_TRANSPORT_ERROR|NON_JSON_RESPONSE|TRANSPORT_NON_JSON_RESPONSE|HTTP_NOT_FOUND_HTML|NO_RESULT|)$/.test(String(err.code || '')));
      const _roRd = (res && res.data) || (res && res.error && res.error.details) || {};
      const _roW = _roSendWrittenSoFar_(run.written, _roRd);
      // REV22 final nit F-2: the count shown is the RO list or the verified header count, whichever is larger; evidence of an earlier
      // write (series_done > 0) without any count reads "some Request Orders".
      const _roWrote = Math.max(_roW.created.length + _roW.reused.length, _roW.headers || 0);
      const _roAny = _roWrote > 0 || (_roW.series || 0) > 0;
      const _roWhat = _roWrote > 0 ? (_roWrote + ' Request Order(s)') : 'some Request Orders';
      _roSendTrace_({ phase: 'error', code: String(err.code || ''), indeterminate: indeterminate, unknown_outcome: unknownOutcome,
        status: run.incomplete ? String(_roRd.status || '') : undefined, request_orders_written: _roWrote,
        continuation: run.continuation, elapsed_ms: Date.now() - _roSendState.startedAt,
        verdict: indeterminate ? 'RESUMABLE' : (unknownOutcome ? 'INDETERMINATE' : ((run.incomplete || _roAny) ? 'PARTIAL' : 'FAILED')) });
      if (_sendMount === _roSendState.mountSeq) {
        // REV20 A5 nit F: the same guard-verified Sandbox switch as the alert (_roSendUnexpectedMessage_); Production unchanged.
        var _roSbx = false;
        try { _roSbx = /^sandbox:[0-9a-f]{12}$/.test(String(window.KM.DB.envId() || '')); } catch (_e) { _roSbx = false; }
        // REV22 D: the Sandbox line is short (a pure timeout may still offer the same Send); Production stays byte-identical.
        var _roTimeoutState = 'Not confirmed - no answer in time. Do not resend. Check Request Orders and the saved Send status first.';
        // REV22 D: a refused Send names a short actionable reason; an OUTPUT-UNKNOWN refusal is never 'nothing written'.
        // REV22 re-review B1 / N3: "nothing (further) written" / "the rest were not" ONLY when the refusal PROVES no further write
        // (_roSendRefusalProvesNoWrite_: db-api details.zero_write === true, or a known pre-write refusal code). Every other
        // outcome - unproven, in progress, timed out, transport, no code, an unknown success status - is NOT CONFIRMED.
        var _roProven = _roSendRefusalProvesNoWrite_(res);
        var _roAct = _roSbx ? 'Ask for a read-only request_orders / allocation readback; do not resend and do not run reconcile.' : 'Run the interrupted-Send reconciliation before any retry.';
        var _roSoFar = 'Not confirmed — ' + _roWhat + ' written so far; the rest could not be confirmed. Stop; check Request Orders before sending again. ' + _roAct;
        if (_roAny && !_roProven) _roTimeoutState = _roSoFar;   // a timeout after reported writes: the same not-confirmed line
        var _roCode = String(err.code || ''), _roStop = 'Send was stopped; nothing further was written. Your inputs are kept — see the message for the reason.';
        if (_roAny && !_roProven) _roStop = _roSoFar;
        else if (run.incomplete) _roStop = 'Not confirmed — the server did not report this Send as completed. Stop; check Request Orders before sending again. ' + _roAct;
        else if (unknownOutcome) _roStop = 'Not confirmed — stop; check Request Orders before sending again. ' + _roAct;
        else if (_roAny) _roStop = 'Not completed — ' + _roWhat + ' written; the rest were not. ' + (_roSbx ? 'Stop; ask for a read-only request_orders / allocation readback; do not resend and do not run reconcile.' : 'Run the interrupted-Send reconciliation before any retry.');
        else if (_roCode === 'REQUEST_ORDER_OUTPUT_UNPROVEN' || _roCode === 'ALLOCATION_TRANSITION_FAILED') _roStop = 'Not confirmed — the result could not be confirmed. ' + (_roSbx ? 'Stop; ask for a read-only request_orders / allocation readback; do not resend and do not run reconcile.' : 'Run the interrupted-Send reconciliation before any retry.');
        else if (_roCode === 'SOURCE_CHANGED_SINCE_INTERRUPTION') _roStop = 'The saved allocation changed since the interruption. Nothing was written. ' + (_roSbx ? 'Stop; ask for a read-only request_orders / allocation readback; do not run reconcile.' : 'Run the interrupted-Send reconciliation first.');
        else if (_roCode === 'QUANTITY_VERIFICATION_FAILED') _roStop = 'Quantities do not match the saved allocation. Nothing was written; re-enter them, then Send again.';
        else if (_roCode === 'MISSING_UNITS_PER_CARTON') _roStop = 'A SKU has no units per carton. Nothing was written; set it in SKU Details, then Send again.';
        else if (_roCode === 'SEND_IN_PROGRESS_SAME_KEY') _roStop = 'A Send is already running — please wait. Do not retry.';
        else if (!_roProven) _roStop = 'Not confirmed — the server refused this Send without proving that no Request Order was written. Stop; check Request Orders before sending again. ' + _roAct;
        _roSetSendState_('ERROR', indeterminate
          ? _roTimeoutState
          : _roStop);
        alert(_roSendOrchestrationErrorMessage_(res, indeterminate, 'execute', _roW));
      }
      return;
    }
    const d = run.data || {};
    if (_sendMount !== _roSendState.mountSeq) {
      // Navigation cannot own or cancel business progress: the orchestration already completed on the SERVER.
      // The result is traced and NOT discarded as "nothing happened" — only the repaint is skipped.
      _roSendTrace_({ phase: 'success_discarded_stale_mount', request_orders: d.request_order_count,
        elapsed_ms: Date.now() - _roSendState.startedAt, verdict: 'SUCCESS' });
      return;
    }
    if (!(d.unverified_transitions || []).length) _roClearSentAllocationEdits_(intents);
    if (typeof _roHydratePersistedDraftsForLoadedScopes_ === 'function') { await _roHydratePersistedDraftsForLoadedScopes_(); }
    _roSendTrace_({ phase: 'success', status: d.status, request_orders: d.request_order_count,
      verified_headers: d.verified_headers, verified_lines: d.verified_lines,
      drafts_advanced: d.allocation_drafts_advanced, continuations: run.continuation,
      elapsed_ms: Date.now() - _roSendState.startedAt, verdict: 'SUCCESS' });
    const reusedCount = (d.request_orders_reused || []).length;
    // REV20 A5: on a guard-verified Sandbox page the reconcile action is DENIED - stop and ask for a read-only readback.
    var _roSbxOk = false;
    try { _roSbxOk = /^sandbox:[0-9a-f]{12}$/.test(String(window.KM.DB.envId() || '')); } catch (_e) { _roSbxOk = false; }
    var _roUnverifiedNote = (d.unverified_transitions || []).length ? ('\n\n⚠ ' + d.unverified_transitions.length + ' lifecycle row(s) could not be re-read — ' + (_roSbxOk ? 'stop; ask for a read-only request_orders / allocation readback; do not run reconcile.' : 'run the interrupted-Send reconciliation.')) : '';
    // REV22 D: 'Done' only when every status update was re-read; otherwise the line says it is NOT confirmed (never success).
    // REV22 review F6: the count is the VERIFIED header count (read back); request_order_count only when no verified count came.
    var _roDoneN = (d.verified_headers != null && isFinite(Number(d.verified_headers))) ? Number(d.verified_headers) : Number(d.request_order_count || 0);
    if ((d.unverified_transitions || []).length) _roSetSendState_('ERROR', 'Not confirmed — ' + _roDoneN + ' Request Order(s) created, but some status updates could not be re-read. ' + (_roSbxOk ? 'Stop; ask for a read-only request_orders / allocation readback; do not run reconcile.' : 'Run the interrupted-Send reconciliation.'));
    else _roSetSendState_('SUCCESS', 'Done — ' + _roDoneN + ' Request Order(s).');
    alert('✅ Send Request 完成\n\n' + typeLabel +
      '\nRequest Order headers  : ' + d.request_order_count + (reusedCount ? ('（其中 ' + reusedCount + ' 筆為既有訂單，未重複建立）') : '') +
      '\nVERIFIED headers       : ' + (d.verified_headers || 0) +
      '\nVERIFIED lines         : ' + (d.verified_lines || 0) +
      '\nVERIFIED units         : ' + (d.verified_units || 0) +
      '\nAllocation drafts advanced : ' + d.allocation_drafts_advanced +
      (run.continuation ? ('\nServer continuations   : ' + run.continuation) : '') +
      ((d.request_orders_created || []).length ? ('\n\n' + (d.request_orders_created || []).map(function (x) { return x.request_order_no; }).join(', ')) : '') +
      _roUnverifiedNote +
      '\n\nEvery line above was read back and matched field by field (quantity, tier, month, SKU, Series and source draft) before any allocation was marked sent.' +
      '\n\n' + d.next_action);
    renderRequestOrderTable();
  } catch (err) {
    // The transport runner does not throw, so reaching here is an unexpected client fault. It is NEVER reported
    // as a zero-write: the orchestration may have committed.
    var _msg = String((err && err.message) || err || '');
    _roSendTrace_({ phase: 'error', unexpected: true, elapsed_ms: Date.now() - _roSendState.startedAt, verdict: 'INDETERMINATE' });
    if (_sendMount === _roSendState.mountSeq) {
      var _roSbxU = false;   // REV22 D: status unknown - Sandbox STOP + read-only readback (REV21 U1); Production: verify first
      try { _roSbxU = /^sandbox:[0-9a-f]{12}$/.test(String(window.KM.DB.envId() || '')); } catch (_e) { _roSbxU = false; }
      _roSetSendState_('ERROR', 'Not completed — result unknown. ' + (_roSbxU ? 'Stop; ask for a read-only request_orders / allocation readback; do not resend and do not run reconcile.' : 'Verify before retrying.'));
      alert(_roSendUnexpectedMessage_(_msg));
    }
  } finally {
    // ALWAYS terminal: the latch is released whatever happened. There is no write batch to close — the whole
    // Send is one server-owned execution, so the single post-write reconcile is the transport runner's own.
    _roSendState.busy = false;
    var _btn = _roSendBtn_();
    if (_btn) { _btn.disabled = false; _btn.setAttribute('aria-busy', 'false'); }
    _roSendTrace_({ phase: 'released', elapsed_ms: Date.now() - _roSendState.startedAt });
  }
}

// The current-run authority, as a value: the planning cycle the persisted drafts are keyed by (YYYY-MM). It is
// resolved from the SAME authority the rest of the page uses (the canonical draft cycle when one is hydrated,
// else the Asia/Taipei current cycle the AI-Plan read already resolves) — never from the server's clock and
// never invented here. A blank result BLOCKS the Send rather than guessing a cycle.
function _roSendPlanningCycle_() {
  // The current page owns the run. A historical draft on another site cannot select the Send month.
  try {
    var current = typeof _roOpCycle_ === 'function' ? String(_roOpCycle_().cycle || '') : '';
    if (/^\d{4}-\d{2}$/.test(current)) return current;
  } catch (eCurrent) {}
  // 1. Prefer the cycle the PERSISTED drafts are actually keyed by (from the hydrated flat read-back), so the
  //    Send targets the same run the page is displaying rather than a computed guess.
  try {
    var keys = Object.keys(_roCanonicalDraftBySku || {});
    for (var i = 0; i < keys.length; i++) {
      var pc = String((_roCanonicalDraftBySku[keys[i]] || {}).planningCycle || '').trim().replace(/^RECO-/, '');
      if (/^\d{4}-\d{2}$/.test(pc)) return pc;
    }
  } catch (e) {}
  // 2. Else the Order Planning cycle by its canonical owner's rule (R10 P1-A: _roOpCycle_ mirrors 43_ gapCalcContextForJob_
  //    ('ORDER_PLANNING'), D-1 Asia/Taipei) - the cycle AI Plan drafts are keyed by (48_ threads the gap row's calculation_month).
  //    The first-layer read's cycle (_opFirstLayerCycle, today's month) differs on the 1st of a month and is not used here.
  //    No server clock, no invented cycle.
  try {
    if (typeof _roOpCycle_ === 'function') {
      var c = String(_roOpCycle_().cycle || '');
      if (/^\d{4}-\d{2}$/.test(c)) return c;
    }
  } catch (e2) {}
  return '';   // blank BLOCKS the Send — a guessed cycle would send the wrong run
}
window._roSendPlanningCycle_ = _roSendPlanningCycle_;

// The orchestration's error surface. Every branch names the stage, states the write posture truthfully, and
// gives the ONE correct next action. A timeout is never presented as a zero-write and never invites a retry.
// S8-R49-E — one DB-sourced value, made safe for the sink it is about to enter.
//
// WHICH INJECTION ACTUALLY MATTERS HERE. These values come from the database and are rendered into alert(),
// which is a TEXT sink: a tag is harmless there, but a newline or a control character is NOT — it forges extra
// lines and can make an attacker-chosen string look like part of the system's own message. So the control
// characters go, and the value is length-capped so one long cell cannot push the guidance off the dialog.
// The HTML sink on this path is _roSetSendState_, which is the only innerHTML writer and already escapes
// through _roEsc2_; both boundaries are covered, each by the defence its own sink needs.
function _roConflictText_(v, max) {
  // Built with a character scan rather than a regex literal ON PURPOSE. The class this needs to strip includes
  // U+2028 / U+2029, and those are LINE TERMINATORS in JavaScript source: writing them literally inside a
  // /[...]/ ends the literal and the file stops parsing. A scan states the same rule and cannot be broken by
  // the characters it is about.
  var raw = String(v == null ? '' : v);
  var out = '', pendingSpace = false;
  for (var i = 0; i < raw.length; i++) {
    var c = raw.charCodeAt(i);
    if (c <= 31 || (c >= 127 && c <= 159) || c === 8232 || c === 8233) { pendingSpace = (out !== ''); continue; }
    if (pendingSpace) { out += ' '; pendingSpace = false; }
    out += raw.charAt(i);
  }
  out = out.trim();
  if (!out) return '';
  max = max || 60;
  return out.length > max ? (out.slice(0, max - 1) + String.fromCharCode(8230)) : out;
}

// REV20 A5 · the unknown-outcome recovery text. On a guard-verified SANDBOX page (KM.DB.envId() = 'sandbox:<12 hex>', the
// same binding db-api and the shipment gate use; never a new flag) system.requestOrderSendReconcile is DENIED by the
// Sandbox gate (its write behaviour is unverified), so the page must not send the operator there. REV21 U1: this is a
// STATUS-UNKNOWN outcome (not a pure timeout with unchanged input), so the Sandbox text is STOP + a read-only readback:
// no resend, no reconcile, no requestOrder.send.status (it may self-heal and write). Only the pure-timeout text in
// _roSendOrchestrationErrorMessage_ may offer reload + the same Send.
// Production (and any unverified / refused Sandbox) keeps the existing text byte for byte. Self-contained on purpose:
// suites extract these functions alone. No retry is started here - the operator decides (REV19 no-auto-retry).
function _roSendUnexpectedMessage_(msg) {
  var sbx = false;
  try { sbx = /^sandbox:[0-9a-f]{12}$/.test(String(window.KM.DB.envId() || '')); } catch (_e) { sbx = false; }
  if (sbx) {
    return 'Send Request 發生非預期錯誤，且無法確認伺服器是否已寫入。\n\n' +
      'Stop; ask for a read-only request_orders / allocation readback; do not resend and do not run reconcile.\n\n▸ Technical: ' + msg;
  }
  return 'Send Request 發生非預期錯誤，且無法確認伺服器是否已寫入。\n\n' +
    '請勿直接重試：先執行 interrupted-Send reconciliation（system.requestOrderSendReconcile）確認狀態。\n\n▸ Technical: ' + msg;
}

function _roSendOrchestrationErrorMessage_(res, indeterminate, phase, prior) {
  var e = (res && res.error) || {};
  var det = e.details || {};
  var code = String(e.code || 'SEND_ORCHESTRATION_FAILED');
  // REV22 review F5: an execute call that got NO readable answer once sent (a transport failure, an unreadable / non-JSON
  // answer, no answer object, no code) is an UNKNOWN outcome - db-api records it as ACK_UNKNOWN. It is never "nothing written"
  // and never invites a blind resend. A preview (zero business writes) keeps its own text. Self-contained (suites extract it).
  var unknownOutcome = !indeterminate && phase !== 'preview' && !(res && res.success === true) &&
    (!res || /^(HTTP_TRANSPORT_ERROR|NON_JSON_RESPONSE|TRANSPORT_NON_JSON_RESPONSE|HTTP_NOT_FOUND_HTML|NO_RESULT|)$/.test(String(e.code || '')));
  // REV22 re-review B1 / N3: the ONLY proof that nothing further was written is db-api's details.zero_write === true or a
  // pre-write refusal code (same list as RO_SEND_PREWRITE_REFUSALS_; inline because suites extract this function alone). A
  // preview writes no business row, so its refusal is proven too.
  var PREWRITE = ['SANDBOX_WRITE_NOT_ALLOWED', 'SANDBOX_ACTION_NOT_ALLOWED', 'CALLER_CREDENTIAL_REQUIRED', 'CALLER_CREDENTIAL_NOT_CONFIGURED',
    'TRANSPORT_NOT_CONFIGURED', 'AUTH_REQUIRED', 'DEPLOYMENT_CONTRACT_MISMATCH', 'QUANTITY_VERIFICATION_FAILED', 'MISSING_UNITS_PER_CARTON', 'SEND_WORKSET_DRIFT'];
  var proven = phase === 'preview' || (!!res && res.success !== true && !!res.error &&
    ((det && det.zero_write === true) || PREWRITE.indexOf(String(e.code || '')) >= 0));
  // REV22 review (Send text): a refusal's payload is in res.error.details (db-api _kmCmdErr_ returns data:null); ROs written by
  // EARLIER continuations arrive in `prior` ({ created, reused }). Union by RO id / number.
  var dd = (res && res.data) || (res && res.error && res.error.details) || {};
  var _wk = function (x) { return typeof x === 'string' ? [x] : x && [x.request_order_id,x.request_order_no].filter(Boolean).map(String) || []; };
  var _ws = [];
  [(prior && prior.created) || [], (prior && prior.reused) || [], dd.request_orders_created || [], dd.request_orders_reused || []].forEach(function (l) {
    (Array.isArray(l) ? l : []).forEach(function (x) {
      var keys = _wk(x), matches = [];
      if (!keys.length) return;
      _ws.forEach(function (known,i) { if (keys.some(function (k) { return known.indexOf(k) >= 0; })) matches.push(i); });
      matches.reverse().forEach(function (i) { keys = keys.concat(_ws.splice(i,1)[0]); });
      _ws.push(keys);
    });
  });
  // REV22 final nit F-2: counts-only evidence (verified_headers / series_done of earlier continuations or of this answer) counts too.
  var _num = function (v) { v = Number(v); return isFinite(v) && v > 0 ? v : 0; };
  var wrote = Math.max(_ws.length, _num(prior && prior.headers), _num(dd.verified_headers));
  var any = wrote > 0 || _num(prior && prior.series) > 0 || _num(dd.series_done) > 0;
  var wroteTxt = wrote > 0 ? (wrote + ' Request Order(s)') : 'some Request Orders';
  var sbx = false;   // REV20 A5: see _roSendUnexpectedMessage_ (guard-verified Sandbox only; Production text unchanged)
  try { sbx = /^sandbox:[0-9a-f]{12}$/.test(String(window.KM.DB.envId() || '')); } catch (_e) { sbx = false; }
  var stopAct = sbx ? 'Stop; check Request Orders before sending again: ask for a read-only request_orders / allocation readback; do not resend and do not run reconcile.'
    : 'Stop; check Request Orders before sending again: run the interrupted-Send reconciliation before any retry; do not press Send again.';
  if (indeterminate) {
    var soFar = any ? ('\n\nNot confirmed — ' + wroteTxt + ' written so far; the rest could not be confirmed.') : '';
    if (sbx) {
      return 'Send Request 未取得伺服器回應（逾時）。\n\n' +
        'The orchestration may still be running or may already have committed. The same execution key returns the existing ' +
        'Request Order, so a repeated Send never creates a duplicate.\n\n' +
        'Stop; ask for a read-only request_orders / allocation readback. Do not resend and do not run reconcile.' + soFar + '\n\n' +
        '▸ Technical: ' + code;
    }
    return 'Send Request 未取得伺服器回應（逾時）。\n\n' +
      'The orchestration may still be running or may already have committed. It is RESUMABLE BY EXECUTION KEY, ' +
      'so do NOT press Send again — a blind retry is what creates duplicates.\n\n' +
      '1. Run the interrupted-Send reconciliation (system.requestOrderSendReconcile) for this planning cycle.\n' +
      '2. If it reports retry_safe, re-run the SAME Send: completed Series are skipped by execution key.' + soFar + '\n\n' +
      '▸ Technical: ' + code;
  }
  var what = (res && res.success === true) ? 'status ' + String(dd.status || '(none)') : code;
  if (any && !proven) {   // REV22 re-review B1: some ROs reported, the rest NOT proven -> not confirmed, never "the rest were not"
    return 'Send Request 結果未確認 — ' + what + '\n\n' +
      'Not confirmed — ' + wroteTxt + ' written so far; the rest could not be confirmed.' +
      (e.message ? '\n\n' + String(e.message) : '') + '\n\n' + stopAct + '\n\n▸ Technical: ' + what;
  }
  if (unknownOutcome) {   // REV22 review F5: not confirmed - STOP, check Request Orders read-only before any resend
    return 'Send Request 結果未確認 — 伺服器的回應遺失或無法讀取。\n\n' +
      'Not confirmed — the Send was sent but its answer did not arrive or could not be read. The server may already have written Request Orders.\n\n' +
      stopAct + '\n\n▸ Technical: ' + code;
  }
  if (res && res.success === true) {   // REV22: a success answer with a non-COMPLETED status is not completed - and not confirmed
    return 'Send Request 結果未確認 — ' + what + '\n\n' +
      'Not confirmed — the server did not report this Send as completed. It may already have written Request Orders.\n\n' + stopAct + '\n\n▸ Technical: ' + what;
  }
  // REV22: a PROVEN refusal that still reports written ROs: those were written, nothing further was (never "nothing written").
  if (any) {
    return 'Send Request 未完成 — ' + what + '\n\n' +
      wroteTxt + ' were reported written or reused; the rest were not.' +
      (e.message ? '\n\n' + String(e.message) : '') + '\n\n' +
      (sbx ? 'Stop; ask for a read-only request_orders readback by execution key before any rerun; do not run reconcile.' : 'Run the interrupted-Send reconciliation before any retry.') +
      '\n\n▸ Technical: ' + what;
  }
  if (code === 'QUANTITY_VERIFICATION_FAILED') {
    var f = (det.failures || []).slice(0, 8).map(function (x) {
      return '  · ' + x.sku + ' ' + x.request_bucket + ' — ' + x.code +
        ' (on screen ' + x.intended_qty + ', in database ' + (x.persisted_qty == null ? 'NOT PERSISTED' : x.persisted_qty) + ')';
    }).join('\n');
    return 'Send Request 已停止 — 數量驗證失敗（未寫入任何資料）。\n\n' +
      det.failure_count + ' asserted quantity/quantities do not match the persisted allocation. The ENTIRE Send was ' +
      'blocked on purpose: sending the rest would commit the OLD database quantity for these rows.\n\n' + f +
      '\n\nRe-enter the value so it saves (or run AI Plan to materialize the draft), then Send again.\n' +
      'Nothing was written and no lifecycle status changed.';
  }
  if (code === 'SEND_IN_PROGRESS_SAME_KEY') {
    return 'Send Request 已在執行中（同一個 execution key）。\n\nDo not retry — read back by execution key, or wait for it to finish.\n\n▸ ' + String(e.message || '');
  }
  if (code === 'SOURCE_CHANGED_SINCE_INTERRUPTION') {
    if (sbx) {   // REV20 A5: not a plain unknown outcome - no Send-again advice; reconcile is denied on Sandbox
      return 'Send Request 無法續行：自上次中斷後，已保存的配額內容已變更。\n\nStop; ask for a read-only request_orders / allocation readback; do not run reconcile. Nothing was written.\n\n▸ ' + String(e.message || '');
    }
    return 'Send Request 無法續行：自上次中斷後，已保存的配額內容已變更。\n\nRun the interrupted-Send reconciliation first, then start a fresh Send. Nothing was written.\n\n▸ ' + String(e.message || '');
  }
  if (code === 'REQUEST_ORDER_OUTPUT_UNPROVEN' || code === 'ALLOCATION_TRANSITION_FAILED') {
    if (sbx) {   // REV20 A5: not a plain unknown outcome - no Send-again advice; reconcile is denied on Sandbox
      return 'Send Request 未完成 — ' + code + '\n\n' + String(e.message || '') +
        '\n\nStop; ask for a read-only request_orders / allocation readback; do not run reconcile.\n\n▸ Technical: ' + code;
    }
    return 'Send Request 未完成 — ' + code + '\n\n' + String(e.message || '') +
      '\n\nRun the interrupted-Send reconciliation before any retry.\n\n▸ Technical: ' + code;
  }
  // S8-R49-E — §14 carton-configuration refusal. The server (R49-D) blocks the WHOLE Send when any line carries
  // a positive quantity and no usable units_per_carton, and it names every offending line in details.conflicts.
  // Without this branch the operator got the summary sentence and had to go and find the SKUs themselves.
  //
  // Only the fields an operator needs to FIX it are rendered. request_allocation_draft_id, natural_key and
  // units_per_carton_effective are deliberately left out: they identify internal rows, not the thing to correct.
  if (code === 'MISSING_UNITS_PER_CARTON') {
    var rawConflicts = Array.isArray(det.conflicts) ? det.conflicts : [];
    var usable = rawConflicts.filter(function (c) { return c && typeof c === 'object'; });
    var shown = usable.slice(0, 10);
    var listed = shown.map(function (c) {
      var sku = _roConflictText_(c.sku, 40) || '(unnamed SKU)';
      var scope = [c.company, c.country, c.marketplace]
        .map(function (x) { return _roConflictText_(x, 24); })
        .filter(function (x) { return x !== ''; }).join(' / ');
      var bucket = _roConflictText_(c.request_bucket, 8) || '—';
      var hasQty = !(c.order_qty === null || c.order_qty === undefined || c.order_qty === '');
      var qty = hasQty ? _roConflictText_(c.order_qty, 16) : '—';
      var raw = _roConflictText_(c.units_per_carton_raw, 24);
      return '  · ' + sku + (scope ? '  [' + scope + ']' : '') + ' — ' + bucket + ' qty ' + qty +
        ', units_per_carton ' + (raw === '' ? '(blank)' : '"' + raw + '"');
    }).join('\n');
    var omitted = usable.length - shown.length;
    var body = listed
      ? (listed + (omitted > 0 ? ('\n  … and ' + omitted + ' more line(s)') : ''))
      : '  (the server did not return the affected lines — open Request Order Draft to find the SKU with no carton size)';
    return 'Send Request 已停止 — 缺少每箱數量 units_per_carton（未寫入任何資料）。\n\n' +
      String(e.message || 'One or more lines have no usable units_per_carton.') + '\n\n' + body + '\n\n' +
      'Set a positive units_per_carton on each SKU in SKU Details, then Send again.\n' +
      'A PARTIAL-carton quantity is allowed and is NOT what blocked this Send — what blocks it is a missing, ' +
      'zero, negative or non-numeric carton SIZE (§14).\n' +
      'Nothing was written and no lifecycle status changed.';
  }
  if (code === 'DEPLOYMENT_CONTRACT_MISMATCH') {
    return String(e.message || 'The deployed Apps Script is out of date.') +
      '\n\nNothing was read and nothing was written. Retrying cannot help — a new deployment version must be published.';
  }
  if (!proven) {   // REV22 re-review N3: a refusal WITHOUT proof (no zero_write, no pre-write code) is not confirmed, never 'nothing written'
    return 'Send Request 結果未確認 — ' + code + '\n\n' +
      'Not confirmed — the server refused this Send but did not prove that no Request Order was written.' + (e.message ? '\n\n' + String(e.message) : '') + '\n\n' + stopAct + '\n\n▸ Technical: ' + code;
  }
  return 'Send Request 失敗（未寫入任何 Request Order）。\n\n' + String(e.message || code) + '\n\n▸ Technical: ' + code;
}
window._roSendOrchestrationErrorMessage_ = _roSendOrchestrationErrorMessage_;

// AI Plan (Order System) — refreshes order suggestions using the EXISTING Suggest Order / order-calculation
// path (renderRequestOrderTable recomputes suggestions from the current filter + request scope; the same
// entry used on initial load and filter refresh). It NEVER confirms a site and NEVER sends a request — it is
// a suggestion-refresh only. No new AI model / API / recommendation schema is introduced. Loading state
// guards against double-click and exposes success/error styling.
// F1-4B-FM6 — AI Plan is DETERMINISTIC Phase-1 recommendation generation (NOT an LLM): it reads the latest
// MATERIALIZED order_planning_gap rows already loaded for the scope (_opMatCache.bySku) and runs the canonical
// KMREC generator. It recalculates NO gap, runs NO allocation, writes NOTHING, and NEVER touches the manual
// Order Qty inputs. The stored T1–T4 suggested quantities are surfaced per tier; a single TOTAL is intentionally
// NOT auto-summed (ORDER_RECOMMENDATION_TOTAL_AUTHORITY_NOT_FROZEN — independent per-tier carton rounding).
var _roRecoByKey = {};   // COMPANY|COUNTRY|MARKETPLACE|sku → KMREC order-planning recommendation DTO (Phase-1 page state; regenerated by AI Plan)
// R10 P1-B: the DTO key is the full site + SKU (it was the SKU alone, so one site's card appeared on every same-SKU site).
function _roRecoKeyOf_(scope, sku) {
  return [scope && scope.company, scope && scope.country, scope && scope.marketplace].map(function (v) { return String(v == null ? '' : v).trim().toUpperCase(); }).join('|')
    + '|' + String(sku == null ? '' : sku).trim();
}

// S5-R5 — PRESENTATION ONLY. KMREC owns the verdict and the evidence; these two maps own the words. The
// canonical enum values are never renamed to match copy, and no display string is ever read back as
// authority (FREE_TEXT_IS_AUTHORITY = NO). A label that has no entry here renders nothing rather than
// inventing a name for a value this page does not understand.
var RO_RECO_ACTION_LABEL = {
  REALLOCATE: 'Reallocate Supply',
  NEW_ORDER: 'New Order',
  REALLOCATE_AND_NEW_ORDER: 'Reallocate + New Order',
  NO_ACTION: 'No Action',
  MANUAL_REVIEW: 'Manual Review'
};
// Each line says exactly what its token's evidence establishes and no more. In particular the reallocation
// line does NOT say 'cross-company': §41 groups receivers by company||sku, so the stored snapshot proves a
// transfer between SITES, and claiming more is the fault D-S5-7 exists to prevent.
var RO_RECO_TOKEN_TEXT = {
  FACTORY_SUPPLY_APPLIED: 'Factory supply is already counted toward this need',
  FACTORY_SURPLUS_REALLOCATION_APPLIED: 'Factory surplus was reallocated in from another site',
  RESIDUAL_SHORTAGE: 'A shortage remains after the supply already counted',
  NEW_ORDER_REQUIRED: 'That shortage rounds up to a whole-carton order',
  NO_ACTION_REQUIRED: 'Nothing actionable remained across T1–T3',
  MANUAL_REVIEW_REQUIRED: 'The action could not be derived from the stored values',
  FORWARD_VISIBILITY_ONLY: 'Order need appears only in T4 (forward visibility)'
};
// The one-line summary the operator reads first. Derived from the ACTION, never from free text, and never
// from a token the row did not emit.
var RO_RECO_ACTION_SUMMARY = {
  REALLOCATE: 'Move existing factory surplus to cover this need — no new order.',
  NEW_ORDER: 'Place a new order for the shortage that remains.',
  REALLOCATE_AND_NEW_ORDER: 'Move existing factory surplus AND order the shortage it does not cover.',
  NO_ACTION: 'Nothing to order or move for this SKU.',
  MANUAL_REVIEW: 'The stored values do not determine an action — review this SKU.'
};
function _roRecoFmtQty(n) { try { return (typeof n === 'number' && isFinite(n)) ? n.toLocaleString() : '—'; } catch (e) { return String(n); } }
// R12: KMREC's ledger refusal reasons, in words (the card never shows a number for them).
var RO_RECO_LEDGER_NOTE_ = {
  PRODUCTION_BATCH_BASIS_UNAVAILABLE: 'Batch model unavailable — recalculation needed (this calculation has no merged production plan). No order quantity is suggested.',
  PRODUCTION_LEDGER_VALUE_MISSING: 'Batch model unavailable — the stored production batch / use / carry values are incomplete; recalculation needed.',
  PRODUCTION_LEDGER_INCONSISTENT: 'Batch model unavailable — the stored production batch / use / carry values do not reconcile; recalculation needed.',
  UNITS_PER_CARTON_CHANGED_SINCE_CALCULATION: 'Batch model unavailable — units per carton changed since the calculation; recalculation needed.'
};
function _roRecoActionHtml(item) {
  // REV22 review F7: a stored row's calculation_status in short business words - never the raw code on screen.
  function _roCalcStatusWords_(status) {   // inner on purpose: suites lift _roRecoActionHtml alone
    var s = String(status == null ? '' : status).toUpperCase();
    if (s === 'BLOCKED') return 'blocked';
    if (s === 'FAILED' || s === 'ERROR') return 'failed';
    if (s === 'STALE' || s === 'OUTDATED') return 'out of date';
    if (s === 'IN_FLIGHT' || s === 'RUNNING' || s === 'CALCULATING' || s === 'PENDING' || s === 'QUEUED') return 'being recalculated';
    if (!s) return 'not available';
    if (typeof _roDiagLog_ === 'function') _roDiagLog_('calculation status', s);
    return 'not ready';
  }
  if (!item || typeof window === 'undefined' || !window.KMREC) return '';
  var dto = _roRecoByKey[_roRecoKeyOf_(item, item.sku)];   // R10 P1-B: this SITE's DTO, never a same-SKU DTO of another site
  if (!dto) return '';
  // R13 §4: a card built from a run that is not provably complete is not the latest suggestion - no quantity, no action.
  var _prov = (typeof _opGapProvisionalFor_ === 'function') ? _opGapProvisionalFor_(item) : null;
  if (_prov) return '<div class="ro-reco-action ro-reco-action--stale" data-ro-provisional="' + _roEsc(_prov.code) + '">⚠ Recommendation not confirmed — ' + _roEsc(_prov.note) + ' Run AI Plan again once the recalculation has completed.</div>';
  var row = (typeof _opMatRowFor_ === 'function') ? _opMatRowFor_(item) : null;
  // R11 §2.1: a card is only actionable against the stored row it was built from. No stored row for this site now (absent,
  // read failed, re-read in flight) or a row that is no longer READY under a non-BLOCKED card -> a non-actionable note.
  if (!row) return '<div class="ro-reco-action ro-reco-action--stale">⚠ Recommendation not ready — data not loaded yet. Run AI Plan again once it is.</div>';   // REV22 C
  if (String(row.calculation_status) !== 'READY' && String(dto.status) !== 'BLOCKED') return '<div class="ro-reco-action ro-reco-action--stale" data-ro-calc-status="' + _roEsc(String(row.calculation_status || '')) + '">⚠ Recommendation outdated — this site\'s calculation is now ' + _roEsc(_roCalcStatusWords_(row.calculation_status)) + '. Run AI Plan to refresh.</div>';   // REV22 review F7: business words, the code stays in the attribute
  if (row && typeof _opMatRowIsCurrent_ === 'function' && !_opMatRowIsCurrent_(row)) return '<div class="ro-reco-action ro-reco-action--stale">⚠ Recommendation is from an earlier planning cycle — recalculate, then run AI Plan.</div>';
  if (row && window.KMREC.isStale(dto, row)) return '<div class="ro-reco-action ro-reco-action--stale">⚠ Recommendation outdated — run AI Plan to refresh.</div>';
  // S5-R5 — THE ACTION IS THE HEADLINE, AND IT IS KMREC'S. The two branches that used to live here read
  // dto.status, which is a READINESS state (READY / NO_ACTION / BLOCKED) and not the decision. That was
  // already wrong in a way the operator would have believed: a row whose need was fully covered by a
  // reallocation has status NO_ACTION, so it rendered 'No order action required' while a transfer was in
  // fact required. The page now reads recommendationAction and derives NOTHING itself.
  var action = dto.recommendationAction;
  var label = RO_RECO_ACTION_LABEL[action];
  if (!action || !label) {
    // Truthful, and deliberately NOT NO_ACTION: an action this page cannot name is unavailable, not absent.
    return '<div class="ro-reco-action ro-reco-action--blocked"><div class="ro-reco-action__title">Recommended Action</div>'
      + '<div class="ro-reco-action__note">Recommendation unavailable for this SKU.</div></div>';
  }
  var summary = RO_RECO_ACTION_SUMMARY[action] || '';
  var tokens = Array.isArray(dto.reasonTokens) ? dto.reasonTokens : [];
  // Evidence lives in the page's own collapsed-diagnostics idiom, not as a raw array in the operator's face.
  var reasonItems = tokens.map(function (t) {
    var text = RO_RECO_TOKEN_TEXT[t];
    // REV22 C: the reason code is kept as data (data-ro-token) and is no longer printed beside the business text.
    return text ? ('<li data-ro-token="' + _roEsc(t) + '"><span class="ro-reco-reason__text">' + _roEsc(text) + '</span></li>') : '';
  }).join('');
  var reasonHtml = reasonItems
    ? ('<details class="ro-reco-reason"><summary class="ro-reco-reason__summary">Why this recommendation</summary>'
       + '<ul class="ro-reco-reason__list">' + reasonItems + '</ul></details>')
    : '';
  var actionHtml = '<div class="ro-reco-action__verdict">'
    + '<span class="ro-reco-action__label ro-reco-action__label--' + _roEsc(String(action).toLowerCase()) + '">'
    + _roEsc(label) + '</span>'
    + (summary ? '<span class="ro-reco-action__summary">' + _roEsc(summary) + '</span>' : '')
    + '</div>';

  // TWO QUANTITIES, NEVER ONE. The reallocation figure is the §41 snapshot on the gap row this page already
  // holds; the order figure is KMREC's cartonize-once total. They are shown side by side and NEVER added —
  // one is supply already assigned, the other supply that must be bought, and their sum means nothing.
  var reallocQty = (row && typeof row.reallocation_in_qty_snapshot === 'number' && isFinite(row.reallocation_in_qty_snapshot))
    ? row.reallocation_in_qty_snapshot : null;   // MISSING stays MISSING — never rendered as 0
  var qtyParts = '';
  if (reallocQty !== null && reallocQty > 0) {
    qtyParts += '<span class="ro-reco-qty"><span class="ro-reco-qty__label">Reallocation</span>'
      + '<span class="ro-reco-qty__val">' + _roRecoFmtQty(reallocQty) + '</span></span>';
  }
  if (action === 'NEW_ORDER' || action === 'REALLOCATE_AND_NEW_ORDER') {
    qtyParts += '<span class="ro-reco-qty"><span class="ro-reco-qty__label">New Order</span>'
      + '<span class="ro-reco-qty__val">' + _roRecoFmtQty(dto.totalRecommendedQty) + '</span></span>';
  }
  var qtyHtml = qtyParts ? ('<div class="ro-reco-qtys">' + qtyParts + '</div>') : '';

  if (action === 'NO_ACTION' || action === 'MANUAL_REVIEW') {
    var cls = (action === 'NO_ACTION') ? 'ro-reco-action--none' : 'ro-reco-action--blocked';
    // R12: a ledger refusal (legacy row / broken ledger / UPC changed) is named, never a silent blank.
    var ledNote = RO_RECO_LEDGER_NOTE_[dto.totalUnavailableReason] ? '<div class="ro-reco-action__note" data-ro-ledger-reason="' + _roEsc(dto.totalUnavailableReason) + '">' + _roEsc(RO_RECO_LEDGER_NOTE_[dto.totalUnavailableReason]) + '</div>' : '';
    return '<div class="ro-reco-action ' + cls + '"><div class="ro-reco-action__title">Recommended Action</div>'
      + actionHtml + qtyHtml + ledNote + reasonHtml + '</div>';
  }
  var tiers = (dto.tiers || []).map(function (t) {
    var vis = (t.tier === 'T4') ? ' ro-reco-tier--visibility' : '';
    var suffix = (t.tier === 'T4') ? ' <em>(visibility)</em>' : '';
    return '<span class="ro-reco-tier' + vis + '">' + _roEsc(t.tier) + ': <strong>' + _roRecoFmtQty(t.suggestedQty) + '</strong>' + suffix + '</span>';
  }).join('');
  // Actionable Total (§1/§7, FROZEN): raw T1–T3 gaps cartonized ONCE. null → units-per-carton not yet available.
  var totalHtml = (typeof dto.totalRecommendedQty === 'number' && isFinite(dto.totalRecommendedQty))
    ? '<span class="ro-reco-action__total-qty">' + _roRecoFmtQty(dto.totalRecommendedQty) + '</span>'
    : '<span class="ro-reco-action__total-qty ro-reco-action__total-qty--na">—</span>';
  // R10 (coordinator): the note names the authority KMREC actually used, read from the DTO's own totalAuthority - the
  // stored-Suggested sum (what the drafts write) once the R10 KMREC lands, the legacy raw-gap basis until then. Never guessed.
  var totalNote = (typeof dto.totalRecommendedQty === 'number' && isFinite(dto.totalRecommendedQty))
    ? (dto.totalAuthority === 'SUM_T1_T3_PRODUCTION_BATCH'
      ? 'Sum of the T1–T3 production batches the draft will carry (whole cartons; one batch can cover later periods — see Used this period / Carry). T4 is forward visibility only. Manual Order Qty is unchanged.'
      : dto.totalAuthority === 'SUM_T1_T3_STORED_SUGGESTED'
      ? 'Sum of the T1–T3 suggested orders the draft will carry (new production after overseas/factory supply). T4 is forward visibility only. Manual Order Qty is unchanged.'
      : 'Based on T1–T3 raw gaps, cartonized once. T4 is forward visibility only. Manual Order Qty is unchanged.')
    : (RO_RECO_LEDGER_NOTE_[dto.totalUnavailableReason] || 'Actionable total pending — units-per-carton unavailable for this SKU. Per-tier values above are display only; Manual Order Qty is unchanged.');
  return '<div class="ro-reco-action ro-reco-action--ready"><div class="ro-reco-action__title">Recommended Action</div>'
    + actionHtml + qtyHtml + reasonHtml
    + '<div class="ro-reco-action__title ro-reco-action__title--sub">' + (dto.totalAuthority === 'SUM_T1_T3_PRODUCTION_BATCH' ? 'Production batch (per tier)' : 'Recommended Order (per tier)') + '</div>'
    + '<div class="ro-reco-action__tiers">' + tiers + '</div>'
    + '<div class="ro-reco-action__total"><span class="ro-reco-action__total-label">Actionable Total (T1–T3)</span>' + totalHtml + '</div>'
    + '<div class="ro-reco-action__note">' + totalNote + '</div></div>';
}
function handleRequestOrderAiPlan(scope) {
  if (scope && scope.all === true) return _roRunAiPlanBatch_(scope);
  if (_roAiPlanBatch_) return _roAiSupportNotice_('warn', 'AI Plan', 'All AI Plan is still running. Stop it before starting another scope.');
  var btn = document.getElementById('ro-ai-plan-btn');
  if (btn && btn.disabled) return;
  // R13 §4: no draft job for a scope whose calculation is running / failed / not confirmed. The 47_ guard refuses too (final line);
  // this only spares the operator a job that cannot produce a current plan. Nothing is written, nothing re-rendered.
  var _provScope = (scope && scope.company && scope.country && scope.marketplace) ? scope : (typeof _roCanonicalScope_ === 'function' ? _roCanonicalScope_() : null);
  var _prov = (_provScope && typeof _opGapProvisionalFor_ === 'function') ? _opGapProvisionalFor_({ company: _provScope.company, country: _provScope.country, marketplace: _provScope.marketplace }) : null;
  if (_prov) { _roAiSupportNotice_('warn', 'AI Plan', 'AI Plan was not started. ' + _prov.note + ' Nothing was written.'); return; }
  // R14 integration §3.1: a live scope whose proven readiness covers NO ready row (nothing calculated / blocked only) has nothing to
  // plan - no draft job is started for it (the 47_ generator would find no READY row either).
  if (_provScope && typeof _opGapIsLiveData_ === 'function' && _opGapIsLiveData_({ company: _provScope.company, country: _provScope.country, marketplace: _provScope.marketplace })) {
    var _gRec = _opGapReadiness_[_opMatScopeKey_(_provScope)], _gr = _gRec ? _gRec.g : null;
    if (_gr && _gr.valid && _gr.ready && _gr.readyRows === 0) { _roAiSupportNotice_('warn', 'AI Plan', 'AI Plan was not started. This site has no calculated row ready to plan (nothing stored, or blocked only). Nothing was written.'); return; }
  }
  // F1-AI-SUPPORT-SCOPE-R1: capture the user-chosen { company, country, marketplace, marketplaceId } DTO when the
  // scope modal supplied one. HONEST BOUNDARY: the canonical page-level AI Plan generator (window.KMREC) is not yet
  // FM6-R4 scope-parameterized — it deterministically derives from the MATERIALIZED gap rows already loaded for the
  // on-screen scope. The DTO is threaded + retained (window._roAiPlanScope) for the future FM6-R4 canonical persister
  // path; this round does NOT invent a scope-filtered engine.
  if (scope && typeof scope === 'object') { window._roAiPlanScope = scope; }
  if (btn) { btn.disabled = true; btn.classList.remove('is-success', 'is-error'); btn.classList.add('is-loading'); }
  // R4B-R1 §3 - the button above is inside the (now closed) AI Support panel, so these classes are invisible.
  // They are kept (the menu may be reopened) but they are no longer the only signal.
  _roAiSupportTriggerBusy_('aiplan', 'AI Plan\u2026');
  var _aiPlanJobStarted = false;
  try {
    // Deterministic generation from the MATERIALIZED gap rows already loaded for the scope (no gap recalc, no API,
    // no allocation, no Order Qty write).
    if (window.KMREC && typeof _opMatCache !== 'undefined' && _opMatCache && _opMatCache.bySku) {
      var now = (function () { try { return (new Date()).toISOString(); } catch (e) { return null; } })();
      // sku → units-per-carton from the loaded rows (sku_details.unitsPerCarton = item.boxSize) — the SAME UPC
      // authority the automatic backend generator uses (F1-4B-FM5-R1), so the actionable total cartonizes ONCE.
      var upcBySku = {};
      try { (requestOrderState.data || []).forEach(function (it) { var u = parseFloat(it && it.boxSize); if (it && it.sku != null && isFinite(u) && u > 0) upcBySku[String(it.sku)] = u; }); } catch (e) {}
      _roRecoByKey = {};
      var _recoScope = null; try { _recoScope = _opMatCache.key ? JSON.parse(_opMatCache.key) : null; } catch (eK) { _recoScope = null; }
      // R10 P1-B: keyed by the cached scope + SKU; a cache with no readable scope produces no card at all.
      if (_recoScope) Object.keys(_opMatCache.bySku).forEach(function (sku) { var dto = window.KMREC.generateOrderPlanningRecommendation(_opMatCache.bySku[sku], { now: now, unitsPerCarton: upcBySku[String(sku)] }); if (dto) _roRecoByKey[_roRecoKeyOf_(_recoScope, sku)] = dto; });
    }
    renderRequestOrderTable();   // re-render surfaces the Recommended Action note — NOT Send Request / Confirm Site
    if (btn) { btn.classList.remove('is-loading'); btn.classList.add('is-success'); setTimeout(function () { if (btn) btn.classList.remove('is-success'); }, 1200); }
    // F1-4B-FM6-R4E3 §2/§6/§7/§14 — for a CONCRETE scope, AI Plan now ALSO executes the canonical production path:
    // requestOrderDraft.job.start → poll job.continue to terminal → ONE getActive → render Order Allocation from the
    // PERSISTED DB drafts (the execution authority). The KMREC render above is DISPLAY-ONLY (informational summary),
    // NOT the execution source. No browser per-SKU fan-out; one logical scope job. When no concrete scope is available
    // (scope modal unavailable / demo), the KMREC summary refresh is the only effect (honest boundary — the backend
    // job requires company+country+marketplace and never starts scopeless).
    try {
      var _cs = (scope && scope.company && scope.country && scope.marketplace)
        ? { company: scope.company, country: scope.country, marketplace: scope.marketplace }
        : (typeof _roCanonicalScope_ === 'function' ? _roCanonicalScope_() : null);
      if (_cs && typeof _roRunAiPlanJob_ === 'function') { _roRunAiPlanJob_(_cs); _aiPlanJobStarted = true; }
    } catch (e2) { /* job kickoff failure never breaks the local KMREC render */ }
    // R4B-R1 §3 - when NO backend job started, the whole visible effect of the click was a re-render that may
    // change nothing on screen. Name the honest outcome instead: the summary refreshed, no plan was generated.
    if (!_aiPlanJobStarted) {
      _roAiSupportTriggerIdle_('aiplan');
      _roAiSupportNotice_('info', 'AI Plan',
        'The on-screen recommendation summary was refreshed. No plan job was started, because AI Plan needs a concrete Company / Country / Marketplace scope. Nothing was written.');
    }
  } catch (err) {
    if (btn) { btn.classList.remove('is-loading'); btn.classList.add('is-error'); setTimeout(function () { if (btn) btn.classList.remove('is-error'); }, 1600); }
    _roAiSupportTriggerIdle_('aiplan');
    _roAiSupportNotice_('bad', 'AI Plan failed', String((err && err.message) || err) + ' \u2014 no partial result was applied.');
    console.error('[AI Plan] recommendation generation failed:', err);
  } finally {
    if (btn) btn.disabled = false;
  }
}

window.setRequestOrderSeries = setRequestOrderSeries;
window.setRequestOrderCategory = setRequestOrderCategory;
window.handleRequestOrderSearch = handleRequestOrderSearch;
window.setRequestOrderShowMode = setRequestOrderShowMode;
// REV19 4.2 · single-flight from the FIRST click. handleSendRequest latches only from its commit step (after the edit
// drain, the bounded table load, the flush, the preview and the confirmation), so a second click inside that window
// started a second preview / confirmation / commit. The page entry now holds ONE Send flight per page: the button is
// disabled with aria-busy at once ("Preparing…"); a click while a flight is running sends nothing; when the flight
// ends without naming its own end state (an alert return), the button is restored. The orchestration, its request
// id and the server's idempotency are unchanged.
var _roSendFlight_ = null;
var _roHandleSendRequestImpl_ = handleSendRequest;   // the global name is re-bound below: keep the real controller
window.handleSendRequest = function () {
  if (_roSendFlight_) return _roSendFlight_;
  _roSetSendState_('LOADING', 'Preparing…');
  var seq = _roSendStateSeq_;
  var flight;
  try { flight = Promise.resolve(_roHandleSendRequestImpl_()); } catch (e) { flight = Promise.reject(e); }
  _roSendFlight_ = flight.then(null, function (e) { try { console.warn('[ro-send] Send ended with an unexpected error', e); } catch (e2) {} })
    .then(function () { _roSendFlight_ = null; if (_roSendStateSeq_ === seq) _roSetSendState_('IDLE', ''); });
  return _roSendFlight_;
};
window.handleRequestOrderAiPlan = handleRequestOrderAiPlan;
window.roPrevPage = roPrevPage;
window.roNextPage = roNextPage;
window.openConfirmSiteModal = openConfirmSiteModal;
// REV19 4.2 · Confirm Site: ONE save in flight. The dialog's Save is disabled at once with "Saving…" / aria-busy and a
// stable width; a second press sends nothing; the button is restored when the save ends (the dialog closes on success).
// The dialog's Cancel only closes the dialog.
var _roConfirmSiteFlight_ = null;
var _roSaveConfirmSiteImpl_ = saveConfirmSite;   // the global name is re-bound below: keep the real save
window.saveConfirmSite = function () {
  if (_roConfirmSiteFlight_) return _roConfirmSiteFlight_;
  var btn = (typeof document !== 'undefined' && document.querySelector) ? document.querySelector('.ro-modal-actions .ro-btn--primary') : null;
  var prev = btn ? { label: btn.textContent, disabled: btn.disabled, width: btn.style.width } : null;
  if (btn) { if (btn.offsetWidth) btn.style.width = btn.offsetWidth + 'px'; btn.disabled = true; btn.setAttribute('aria-busy', 'true'); btn.textContent = 'Saving…'; }
  var flight;
  try { flight = Promise.resolve(_roSaveConfirmSiteImpl_()); } catch (e) { flight = Promise.reject(e); }
  _roConfirmSiteFlight_ = flight.then(null, function (e) { try { console.warn('[ro-confirm-site] Confirm Site ended with an unexpected error', e); } catch (e2) {} })
    .then(function () {
      _roConfirmSiteFlight_ = null;
      if (btn && prev) { try { btn.textContent = prev.label; btn.disabled = prev.disabled; btn.style.width = prev.width; btn.removeAttribute('aria-busy'); } catch (e3) {} }
    });
  return _roConfirmSiteFlight_;
};
window.initRequestOrderSection = initRequestOrderSection;
window.toggleRequestOrderSkuExpand = toggleRequestOrderSkuExpand;
window._roAllocEdit = _roAllocEdit;
window._roAllocEditNote = _roAllocEditNote;
window._roAllocNoteFlush = _roAllocNoteFlush;   // F1-7N-FA-3C-R6B — inline note blur/Enter flush
window._roAllocCommitUncommitted_ = _roAllocCommitUncommitted_;   // R15 §2 — operator's leave of a redrawn uncommitted Order Qty
window.handleEditTargetPct = handleEditTargetPct;
window.handleFcUpdate = handleFcUpdate;
window._roCloseModal = _roCloseModal;



// ========================================
// Demo Data Layer: Phase 3B - Request Order Mapping
// ========================================
function _getDemoRequestOrderData() {
    var rows = window.KM.DemoData.getRequestOrderRows({});
    return rows.map(function(r) {
        var shortageQty = r.shortage_qty || 0;
        var suggestOrder = r.suggest_order_qty || 0;
        return {
            sku: r.sku,
            series: r.series || '',
            country: r.country || 'US',
            marketplace: r.marketplace || 'Amazon',
            category: r.category || '',
            company: 'Kitchen Mama',
            risk: r.decision_status === 'order_needed' ? 'High' : 'Low',
            basicFcT3: r.forecast_qty || 0,
            specialEventsFc: 0,
            siteStock: r.current_stock || 0,
            thirdPartyStock: 0,
            factoryStock: 0,
            totalOngoingOrders: r.incoming_qty || 0,
            shortageM1: shortageQty > 0 ? -shortageQty : 0,
            shortageM2: 0,
            shortageM3: 0,
            achievementRate: 90,
            boxSize: 40,
            year: 2026,
            months: [r.forecast_qty || 0, r.forecast_qty || 0, r.forecast_qty || 0,
                     r.forecast_qty || 0, r.forecast_qty || 0, r.forecast_qty || 0,
                     r.forecast_qty || 0, r.forecast_qty || 0, r.forecast_qty || 0,
                     r.forecast_qty || 0, r.forecast_qty || 0, r.forecast_qty || 0],
            totalSuggestOrder: suggestOrder,
            decisionStatus: r.decision_status || 'sufficient',
            reason: r.reason || ''
        };
    });
}

function _showRequestOrderDemoBadge() {
    var header = document.querySelector('#request-order-section .page-header');
    if (!header) return;
    if (header.querySelector('.demo-badge')) return;
    var badge = document.createElement('span');
    badge.className = 'demo-badge';
    badge.style.cssText = 'background:#8b5cf6;color:white;padding:2px 8px;border-radius:4px;font-size:11px;margin-left:12px;vertical-align:middle;';
    badge.textContent = 'Demo Data Mode';
    var title = header.querySelector('.page-title');
    if (title) title.appendChild(badge);
}

function _removeRequestOrderDemoBadge() {
    var badge = document.querySelector('#request-order-section .demo-badge');
    if (badge) badge.remove();
}

// Patch initRequestOrderSection to show/hide badge
var _origInitRequestOrderSection = initRequestOrderSection;
initRequestOrderSection = function() {
    _origInitRequestOrderSection();
    if (window.KM && window.KM.DemoData && window.KM.DemoData.isEnabled && window.KM.DemoData.isEnabled()) {
        _showRequestOrderDemoBadge();
    } else {
        _removeRequestOrderDemoBadge();
    }
};
window.initRequestOrderSection = initRequestOrderSection;

// Debug helper
window.debugRequestOrderDemoData = function() {
    var enabled = window.KM && window.KM.DemoData && window.KM.DemoData.isEnabled && window.KM.DemoData.isEnabled();
    console.log('=== Request Order Demo Data Debug ===');
    console.log('Demo enabled:', enabled);
    if (!enabled) { console.log('Demo mode is OFF. Use setDemoDataMode(true) to enable.'); return; }
    var rows = window.KM.DemoData.getRequestOrderRows({});
    console.log('DemoData requestOrders rows:', rows.length);
    var mapped = _getDemoRequestOrderData();
    console.log('Mapped Request Order rows:', mapped.length);
    console.log('--- First 5 raw rows ---');
    console.table(rows.slice(0, 5));
    console.log('--- First 10 mapped rows ---');
    console.table(mapped.slice(0, 10));
};

// ========================================
// Lifecycle 註冊
// ========================================
// Ensure the Request Order markup is present before initRequestOrderSection runs.
// Idempotent: if #request-order-section already exists, resolves immediately (no re-fetch, no
// duplicate). Loads the partial via KM.partialLoader; on any failure it warns and resolves (never throws).
function _ensureRequestOrderMarkup() {
    if (document.getElementById('request-order-section')) {
        return Promise.resolve(true);
    }
    if (window.KM && window.KM.partialLoader && window.KM.partialLoader.loadPartial) {
        return window.KM.partialLoader
            .loadPartial('request-order', 'assets/html/pages/request-order.html?v=po-main-release-20261209-v1', '#request-order-mount')
            .then(function() {
                if (!document.getElementById('request-order-section')) {
                    console.warn('[RequestOrder] partial loaded but #request-order-section not found');
                }
                return true;
            })
            .catch(function(err) {
                console.warn('[RequestOrder] failed to load partial:', err);
                return false;
            });
    }
    console.warn('[RequestOrder] KM.partialLoader unavailable; markup not loaded.');
    return Promise.resolve(false);
}

if (window.KM && window.KM.lifecycle) {
    KM.lifecycle.register('request-order-section', {
        mount(navEpoch) {
            console.log('[RequestOrder] mount');
            // Markup is partial-loaded (Phase 3-5). Ensure it exists, then (re)apply the .active
            // class (showSection ran before the async injection on first open) and init.
            _ensureRequestOrderMarkup().then(function() {
                // F1-7N-FA-3C-R6C — LATEST-NAVIGATION-WINS: if a newer navigation superseded this one while the markup
                // was loading, DISCARD this stale mount — do NOT re-activate the (now background) section and do NOT
                // re-run init/hydration. This closes both the two-visible-pages race AND the wasteful re-hydration that
                // repeatedly hit the DB (the R6C incident: hydrationRequestCount climbing across superseded remounts).
                if (navEpoch != null && window.KM && window.KM.lifecycle && typeof window.KM.lifecycle.commitGuard === 'function'
                    && !window.KM.lifecycle.commitGuard(navEpoch, 'request-order-section')) return;
                var sec = document.getElementById('request-order-section');
                if (sec) sec.classList.add('active');
                if (window.initRequestOrderSection) {
                    window.initRequestOrderSection();
                }
                // F1-4B-FM5-R4J §13 — resume a still-running backend Order Planning gap job on mount/reload.
                if (typeof _roResumeGapJobOnMount_ === 'function') { try { _roResumeGapJobOnMount_(); } catch (e) {} }
                // F1-4B-FM6-R4E3-PRE §18/§21 — restore persisted canonical Request Order drafts for the current
                // concrete scope (one getActive read) so a reload shows saved order_qty as execution authority.
                if (typeof _roLoadCanonicalDraftsOnMount_ === 'function') { try { _roLoadCanonicalDraftsOnMount_(); } catch (e) {} }
                // F1-4B-FM6-R4E3 §16 — if a scope AI Plan draft job is still RUNNING for the current scope, resume
                // driving it (progress + contextual cancel) instead of starting a duplicate.
                if (typeof _roResumeAiPlanJobOnMount_ === 'function') { try { _roResumeAiPlanJobOnMount_(); } catch (e) {} }
            });
        },
        unmount() {
            console.log('[RequestOrder] unmount');
            // F1-7N-FA-3C-R6C (Objective E) — a route change must NOT silently drop a pending autosave. Flush any pending
            // debounced Note write immediately (fire-and-forget through the SAME serialized writer + optimistic token, so
            // a failed edit is never shown as Saved and a stale page response cannot overwrite the next page — the write
            // targets the Draft by id, not the DOM). Navigation is never frozen. Blur/Enter already flush on a real click;
            // this covers a programmatic nav with no blur.
            if (typeof _roFlushPendingAutosaveOnUnmount_ === 'function') { try { _roFlushPendingAutosaveOnUnmount_(); } catch (e) {} }
            // REV22 review F3: leaving the page releases the open-panel ResizeObserver (no observer outlives the page).
            if (typeof _roWatchOpenPanel_ === 'function') { try { _roWatchOpenPanel_(null); } catch (e) {} }
        }
    });
}

// ============================================================
// F1-4B-FM6-R4E3-PRE — Canonical incremental order_qty edit persistence.
// A Request Order row backed by a PERSISTED canonical draft (created by the R4E2-B2 job, discovered via
// requestOrderDraft.getActive) persists Order Qty edits incrementally to request_order_allocation_draft_lines
// through the EXISTING locked decision writer (updateRecommendationDecisionLocked) under the optimistic-lock token.
// recommended_qty / gap snapshot / UPC stay system-owned (never in the edit). NO second writer, NO Send Request
// change, NO PO/shipment/stock write, NO formula. NO_DRAFT / conflict / foreign rows keep the existing in-memory
// planning behavior and NEVER auto-create a draft (AI Plan remains the draft-creation boundary).
// ============================================================
var _roCanonicalDraftBySku = {};   // sku(UPPER) → { draftId, draftVersion, expectedToken, status, conflict, lines:{ 'T1':{request_month, order_qty, recommended_qty, ...} } }
var _roNoDraftSkus = {};           // §12 — sku(UPPER) → true for SKUs the last scope read-back reported as NO_DRAFT
// F1-7N-FA-3C-R6B1 — Order Allocation hydration state (fixes the misleading async gap: Suggested rendered while the
// editable allocation was blank). IDLE (nothing to hydrate) | LOADING (a scope read-back is in flight) | LOADED |
// ERROR. Per-scope confirmed-DTO cache (session) dedupes identical scopes and lets Search/expand render immediately.
var _roHydrationStatus = 'IDLE';
var _roDraftDtoCache = {};         // scopeKey → { drafts:{sku→dto}, noDraft:{sku→true}, submitted:{sku→true} } (confirmed, session)
var _roCreationBaseBySku_ = {};
function _roScopeKey3_(s) { return [String((s && s.company) || '').trim().toUpperCase(), String((s && s.country) || '').trim().toUpperCase(), String((s && s.marketplace) || '').trim().toUpperCase()].join('|'); }
// LOADED uses saved quantities. NO_SAVED_DRAFT permits an explicit manual quantity, initially blank.
// Conflicts, errors and unresolved/loading reads stay locked. No state change itself writes a draft.
function _roDraftUiState_(ref) {
  var k = _roDraftKey_(ref), d = _roCanonicalDraftBySku[k];
  if (d && d.conflict) return 'DRAFT_CONFLICT';
  if (_roIsSubmittedSku_(ref) && !d) return 'NO_SAVED_DRAFT';
  if (_roDraftIsHistorical_(d)) return 'HISTORICAL_DRAFT';
  if (d && d.draftId) return 'DRAFT_LOADED';
  if (_roNoDraftSkus[k]) return 'NO_SAVED_DRAFT';
  if (_roHydrationStatus === 'LOADING') return 'DRAFT_LOADING';
  if (_roHydrationStatus === 'NO_SCOPE') return 'DRAFT_SCOPE_UNRESOLVED';   // R4B-R2 §3
  if (_roHydrationStatus === 'ERROR') return 'DRAFT_LOAD_ERROR';
  return 'MANUAL';   // no AI read-back touched this SKU → the ordinary in-memory planning flow (unchanged)
}
function _roCanonKey_(sku) { return String(sku == null ? '' : sku).trim().toUpperCase(); }
// F1-7N-FB-4E-R4B-R2 §4 - A SKU IS NOT AN IDENTITY, AND AT ALL LEVEL THAT IS NOT A THEORETICAL POINT.
//
// _roCanonicalDraftBySku was keyed by SKU alone. The All-level view loads every visible scope and hydrates each
// one in turn into the SAME map, so when two companies sell the same master SKU on the same country+marketplace
// - KM/US/Amazon and ResUS/US/Amazon, which is the ordinary shape of this business - the second scope's draft
// SILENTLY OVERWROTE the first. Measured on a live-shaped fixture: 92 positive / 43 zero became 95 / 40, and a
// ResUS row displayed Kitchen Mama's quantity. Fail-closed rules elsewhere in this file could not help, because
// nothing looked wrong: there WAS a draft under that key.
//
// The canonical key is therefore the SITE plus the SKU. marketplace_id would be a shorter identity, but the
// draft rows are keyed by company/country/marketplace text and the readback returns exactly that, so the key is
// built from the fields BOTH sides actually carry - never from a display label alone.
var _RO_KEY_AMBIGUOUS_ = '\u0000AMBIGUOUS';
function _roKeyPart_(v) { return String(v == null ? '' : v).trim().toUpperCase(); }
// ref = a row/item, an input.dataset, a {company,country,marketplace,sku} scope, or a bare SKU string.
// A BARE SKU is resolved against the loaded rows: unique -> its scope; seen under two scopes -> AMBIGUOUS, a
// key that matches nothing, so a write or a read fails closed instead of picking one at random.
function _roDraftKey_(ref) {
  if (ref == null) return '';
  if (typeof ref === 'string' || typeof ref === 'number') return _roDraftKeyFromSku_(ref);
  var sku = _roKeyPart_(ref.sku);
  if (!sku) return '';
  var c = _roKeyPart_(ref.company), co = _roKeyPart_(ref.country), m = _roKeyPart_(ref.marketplace);
  if (!c || !co || !m) return _roDraftKeyFromSku_(sku);   // an incomplete ref still gets one honest attempt
  return c + '|' + co + '|' + m + '|' + sku;
}
function _roDraftKeyFromSku_(sku) {
  var s = _roKeyPart_(sku); if (!s) return '';
  var seen = {}, only = '';
  var rows = (typeof requestOrderState !== 'undefined' && requestOrderState.data) || [];
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i]; if (_roKeyPart_(r && r.sku) !== s) continue;
    var k = _roKeyPart_(r.company) + '|' + _roKeyPart_(r.country) + '|' + _roKeyPart_(r.marketplace) + '|' + s;
    if (!seen[k]) { seen[k] = 1; only = only ? _RO_KEY_AMBIGUOUS_ : k; }
  }
  return only;
}
function _roDraftSku_(ref) {
  if (ref == null) return '';
  if (typeof ref === 'string' || typeof ref === 'number') return String(ref);
  return String(ref.sku == null ? '' : ref.sku);
}
// F1-7N-FB-4E-R4B-R2 §4 - A SKU IS NOT AN IDENTITY, AND AT ALL LEVEL THAT IS NOT A THEORETICAL POINT.
//
// _roCanonicalDraftBySku was keyed by SKU alone. The All-level view loads every visible scope and hydrates each
// one in turn into the SAME map, so when two companies sell the same master SKU on the same country+marketplace
// - KM/US/Amazon and ResUS/US/Amazon, which is the ordinary shape of this business - the second scope's draft
// SILENTLY OVERWROTE the first. Measured on a live-shaped fixture: 92 positive / 43 zero became 95 / 40, and a
// ResUS row displayed Kitchen Mama's quantity. Fail-closed rules elsewhere in this file could not help, because
// nothing looked wrong: there WAS a draft under that key.
//
// The canonical key is therefore the SITE plus the SKU. marketplace_id would be a shorter identity, but the
// draft rows are keyed by company/country/marketplace text and the readback returns exactly that, so the key is
// built from the fields BOTH sides actually carry - never from a display label alone.
var _RO_KEY_AMBIGUOUS_ = '\u0000AMBIGUOUS';
function _roKeyPart_(v) { return String(v == null ? '' : v).trim().toUpperCase(); }
// ref = a row/item, an input.dataset, a {company,country,marketplace,sku} scope, or a bare SKU string.
// A BARE SKU is resolved against the loaded rows: unique -> its scope; seen under two scopes -> AMBIGUOUS, a
// key that matches nothing, so a write or a read fails closed instead of picking one at random.
function _roDraftKey_(ref) {
  if (ref == null) return '';
  if (typeof ref === 'string' || typeof ref === 'number') return _roDraftKeyFromSku_(ref);
  var sku = _roKeyPart_(ref.sku);
  if (!sku) return '';
  var c = _roKeyPart_(ref.company), co = _roKeyPart_(ref.country), m = _roKeyPart_(ref.marketplace);
  if (!c || !co || !m) return _roDraftKeyFromSku_(sku);   // an incomplete ref still gets one honest attempt
  return c + '|' + co + '|' + m + '|' + sku;
}
function _roDraftKeyFromSku_(sku) {
  var s = _roKeyPart_(sku); if (!s) return '';
  var seen = {}, only = '';
  var rows = (typeof requestOrderState !== 'undefined' && requestOrderState.data) || [];
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i]; if (_roKeyPart_(r && r.sku) !== s) continue;
    var k = _roKeyPart_(r.company) + '|' + _roKeyPart_(r.country) + '|' + _roKeyPart_(r.marketplace) + '|' + s;
    if (!seen[k]) { seen[k] = 1; only = only ? _RO_KEY_AMBIGUOUS_ : k; }
  }
  return only;
}
function _roDraftSku_(ref) {
  if (ref == null) return '';
  if (typeof ref === 'string' || typeof ref === 'number') return String(ref);
  return String(ref.sku == null ? '' : ref.sku);
}
// F1-7N-FB-4E-R4B-R2 §4 - A SKU IS NOT AN IDENTITY, AND AT ALL LEVEL THAT IS NOT A THEORETICAL POINT.
//
// _roCanonicalDraftBySku was keyed by SKU alone. The All-level view loads every visible scope and hydrates each
// one in turn into the SAME map, so when two companies sell the same master SKU on the same country+marketplace
// - KM/US/Amazon and ResUS/US/Amazon, which is the ordinary shape of this business - the second scope's draft
// SILENTLY OVERWROTE the first. Measured on a live-shaped fixture: 92 positive / 43 zero became 95 / 40, and a
// ResUS row displayed Kitchen Mama's quantity. Fail-closed rules elsewhere in this file could not help, because
// nothing looked wrong: there WAS a draft under that key.
//
// The canonical key is therefore the SITE plus the SKU. marketplace_id would be a shorter identity, but the
// draft rows are keyed by company/country/marketplace text and the readback returns exactly that, so the key is
// built from the fields BOTH sides actually carry - never from a display label alone.
var _RO_KEY_AMBIGUOUS_ = '\u0000AMBIGUOUS';
function _roKeyPart_(v) { return String(v == null ? '' : v).trim().toUpperCase(); }
// ref = a row/item, an input.dataset, a {company,country,marketplace,sku} scope, or a bare SKU string.
// A BARE SKU is resolved against the loaded rows: unique -> its scope; seen under two scopes -> AMBIGUOUS, a
// key that matches nothing, so a write or a read fails closed instead of picking one at random.
function _roDraftKey_(ref) {
  if (ref == null) return '';
  if (typeof ref === 'string' || typeof ref === 'number') return _roDraftKeyFromSku_(ref);
  var sku = _roKeyPart_(ref.sku);
  if (!sku) return '';
  var c = _roKeyPart_(ref.company), co = _roKeyPart_(ref.country), m = _roKeyPart_(ref.marketplace);
  if (!c || !co || !m) return _roDraftKeyFromSku_(sku);   // an incomplete ref still gets one honest attempt
  return c + '|' + co + '|' + m + '|' + sku;
}
function _roDraftKeyFromSku_(sku) {
  var s = _roKeyPart_(sku); if (!s) return '';
  var seen = {}, only = '';
  var rows = (typeof requestOrderState !== 'undefined' && requestOrderState.data) || [];
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i]; if (_roKeyPart_(r && r.sku) !== s) continue;
    var k = _roKeyPart_(r.company) + '|' + _roKeyPart_(r.country) + '|' + _roKeyPart_(r.marketplace) + '|' + s;
    if (!seen[k]) { seen[k] = 1; only = only ? _RO_KEY_AMBIGUOUS_ : k; }
  }
  return only;
}
function _roDraftSku_(ref) {
  if (ref == null) return '';
  if (typeof ref === 'string' || typeof ref === 'number') return String(ref);
  return String(ref.sku == null ? '' : ref.sku);
}
// §12 — this SKU was explicitly reported NO_DRAFT by the scope read-back (execution row unavailable; NEVER a silent
// frontend recompute fallback). Only true AFTER a getActive read-back — a SKU with no canonical draft and no read-back
// keeps the ordinary planning view (the whole page is not "no draft" before AI Plan is ever run).
function _roIsNoDraftSku_(ref) { return !!_roNoDraftSkus[_roDraftKey_(ref)]; }
// F1-7N-FA-3C-R6B — a concrete scope for the scope-level getActive read. The prior version returned a scope ONLY from
// window._roAiPlanScope (set only when AI Plan runs THIS session) → after a browser refresh it was null → the persisted
// Draft was never read back → Order Allocation blanked (root cause). Now it ALSO derives the concrete scope from the
// currently-loaded/searched rows, so a persisted flat Draft hydrates on refresh WITHOUT running AI Plan.
function _roScopeStr_(v) { return String(v == null ? '' : v).trim(); }
function _roScopesFromLoadedData_() {
  var seen = {}, out = [];
  (requestOrderState.data || []).forEach(function (r) {
    var c = _roScopeStr_(r && r.company), co = _roScopeStr_(r && r.country), m = _roScopeStr_(r && r.marketplace);
    if (!c || !co || !m || c === 'All' || co === 'All' || m === 'All') return;   // only fully-concrete scopes
    var k = c + '|' + co + '|' + m; if (seen[k]) return; seen[k] = 1; out.push({ company: c, country: co, marketplace: m });
  });
  return out;
}
function _roCanonicalScope_() {
  var s = window._roAiPlanScope;
  if (s && s.company && s.country && s.marketplace) return { company: s.company, country: s.country, marketplace: s.marketplace };
  var d = _roScopesFromLoadedData_();
  return d.length === 1 ? d[0] : null;   // exactly one concrete scope on screen → hydrate it (ambiguous → the multi-scope hydrator)
}
// Is this SKU an ACTIVE persisted-draft execution authority (edits go to the canonical writer, not in-memory only)?
function _roIsCanonicalDraftSku_(ref) {
  var d = _roCanonicalDraftBySku[_roDraftKey_(ref)];
  return !!(d && d.draftId && !d.conflict && !/^(submitted|cancelled)$/.test(d.status) && !_roDraftIsHistorical_(d));
}
function _roDraftIsHistorical_(draft) {
  if (!draft || !draft.planningCycle) return false;
  var current = '';
  try { current = typeof _roOpCycle_ === 'function' ? String(_roOpCycle_().cycle || '') : ''; } catch (e) {}
  return /^\d{4}-\d{2}$/.test(current) && String(draft.planningCycle).replace(/^RECO-/, '') !== current;
}
function _roCanonicalRowFor_(ref, bucket) {
  var d = _roCanonicalDraftBySku[_roDraftKey_(ref)];
  if (!d || d.conflict || !d.lines || /^(submitted|cancelled)$/.test(d.status)) return null;
  var l = d.lines[String(bucket)];
  return l ? { draft: d, line: l } : null;
}
// DISPLAY Order Qty for the grid (NOT the Send Request payload): an in-flight local edit wins; else a persisted
// canonical-draft row shows its DB order_qty; else the frozen effective value. _roEffectiveOrderQty is untouched.
// F1-7N-FB-4B §E — THE AUTHORITY LADDER, AND WHY THE LAST RUNG WAS THE DEFECT.
//
// LIVE EVIDENCE. CO1150-N showed Order Qty T1 = 400 in the UI while the database held 360, with NO user edit, and
// Send Request was correctly blocked with QUANTITY_DRIFT. Both halves come from one line: when the persisted tier
// row did not resolve, BOTH the display and the Send quantity fell through to _roEffectiveOrderQty — an EPHEMERAL
// recomputation derived from the live recommendation. The page then displayed a number it had never persisted and
// asserted it to the server, which compared it against the real 360 and refused. The barrier did its job; the
// number should never have been produced.
//
// THE RULE (§E.3), now enforced rather than described:
//   · recommendation / suggested is ADVISORY CALCULATION OUTPUT;
//   · order_qty is the PERSISTED SEND AUTHORITY;
//   · when a canonical draft EXISTS for this SKU, its persisted order_qty is the only display authority — a tier
//     whose persisted row is missing or blank shows UNAVAILABLE, never a recommendation wearing its clothes;
//   · the ephemeral value survives ONLY on the genuine manual path, where there is no canonical draft at all.
//
// This is also what makes §E.4 true by construction: display and Send now read the SAME authority, so a freshly
// rendered AI-Plan row cannot assert a quantity that differs from its own DB output.
function _roHasCanonicalDraft_(ref) {
  var d = _roCanonicalDraftBySku[_roDraftKey_(ref)];
  return !!(d && d.draftId);
}
function _roRowOrderQtyDisplay_(item, idx, bucket, edit) {
  if (edit && edit.orderQty != null && edit.orderQty !== '') return Number(edit.orderQty);
  var ref = _roCanonicalRowFor_(item, bucket);
  if (ref) {
    var v = ref.line.order_qty;
    // A persisted ZERO is a real decision (§E.6): 0 !== '' and 0 != null, so it returns 0 rather than falling through.
    if (v != null && v !== '') return Number(v);
    return null;   // the tier IS drafted but carries no persisted quantity — show nothing, never a recommendation
  }
  // FAIL CLOSED: a SKU that HAS a canonical draft never borrows an ephemeral number for a tier the draft does not
  // carry. null renders as an empty cell, which is honest; 400-when-the-DB-says-360 is not.
  if (_roHasCanonicalDraft_(item)) return null;
  return _roEffectiveOrderQty(item, idx, edit);
}
// F1-4B-FM6-R4E4 §10 — Send Request execution quantity authority. For a SKU backed by a PERSISTED canonical draft
// the confirmed quantity is the canonical persisted order_qty (NOT a live gap/KMREC/FC/suggested/display recompute);
// only the manual / no-canonical-draft path falls back to the in-memory effective value (the ordinary manual flow).
function _roSendOrderQty_(item, idx, bucket, edit) {
  var ref = _roCanonicalRowFor_(item, bucket);
  if (ref) {
    var v = ref.line.order_qty;
    if (v != null && v !== '') return Number(v);   // includes a persisted 0 (§E.6)
    return null;
  }
  // F1-7N-FB-4B §E — same fail-closed rule as the display. A SKU backed by a canonical draft may NEVER assert a
  // recomputed quantity: that is precisely how the page came to send 400 against a persisted 360. Returning null
  // contributes nothing to the Send intents, so the tier is simply not asserted rather than asserted wrongly.
  if (_roHasCanonicalDraft_(item)) return null;
  // A confirmed draft-less row is advisory only until its explicit manual quantity has been saved.
  if (_roIsNoDraftSku_(item)) return null;
  return _roEffectiveOrderQty(item, idx, edit);
}
// F1-4B-FM6-R4E5B — DETERMINISTIC manual allocation-draft id (grain + planning cycle). A manual (no-AI) Send must
// be idempotent across retries: reusing this stable id makes upsertRequestOrderAllocationDraft find-or-update the
// SAME row (never a new one), so the backend execution key stays stable → exactly one Request Order. Byte-stable.
//
// F1-7N-FB-3B §C — RETIRED FROM THE SEND TRANSITION, DELIBERATELY NOT DELETED.
// handleSendRequest no longer calls this. §C forbids creating a draft from a raw AI Plan row and sending it in
// the same transition, and under the live flat-V2 cutover a 'RAD-M-…' id is not the canonical identity for its
// scope at all (that is 'RD::MONTHLY_ORDER::<YYYY-MM>::company=…|country=…|draft_purpose=…|marketplace=…|sku=…'),
// so rows written under this id were invisible to the very read-back the page uses to prove a draft exists.
// The function is KEPT because the decision to retire the path is a BUSINESS decision that must stay reversible,
// and because it documents the exact identity of the retired path for the canonical-conflict report. It is
// referenced by the R4E5B determinism test and by nothing in the Send path — a regression test asserts both.
function _roManualDraftId_(company, country, marketplace, sku, cycle) {
  function s(v) { return String(v == null ? '' : v).trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_'); }
  return 'RAD-M-' + [s(company), s(country), s(marketplace), s(sku), s(cycle)].join('-');
}
// §14/§18/§20 — SKUs already executed (terminal submitted allocation) per the last scope read-back. Excluded from a
// new Send so a re-send never creates a second Request Order.
var _roSubmittedSkus = {};
function _roIsSubmittedSku_(ref) { return !!_roSubmittedSkus[_roDraftKey_(ref)]; }
// __RO_EDIT_PURE_START__
// PURE — the locked decision-edit command for ONE order_qty change. order_qty ONLY (recommended_qty / gap snapshot /
// UPC are system-owned and never included). naturalKey = the canonical MONTHLY line grain {request_month, request_bucket}.
function _roBuildOrderQtyEditCommand_(draftId, requestMonth, requestBucket, orderQty, expectedToken) {
  return {
    recommendationType: 'MONTHLY_ORDER', draftId: String(draftId),
    edits: [{ naturalKey: { request_month: String(requestMonth), request_bucket: String(requestBucket) }, fields: { order_qty: Number(orderQty) } }],
    expectedToken: expectedToken, actor: 'request-order'
  };
}
// F1-7N-FA-3C-R6B — general per-tier edit command carrying order_qty and/or note. `note` is included ONLY when the
// patch provides the key (a BLANK note is a deliberate empty-string overwrite, NEVER "field omitted"). carton_qty is
// NEVER authored by the frontend — the backend (KMRDV2.applyTierEdit) recomputes it from units_per_carton.
function _roBuildTierEditCommand_(draftId, requestMonth, requestBucket, patch, expectedToken) {
  var fields = {};
  if (patch && Object.prototype.hasOwnProperty.call(patch, 'order_qty') && patch.order_qty != null && patch.order_qty !== '') fields.order_qty = Number(patch.order_qty);
  if (patch && Object.prototype.hasOwnProperty.call(patch, 'note')) fields.note = String(patch.note == null ? '' : patch.note);   // blank → '' (deliberate replace)
  return {
    recommendationType: 'MONTHLY_ORDER', draftId: String(draftId),
    edits: [{ naturalKey: { request_month: String(requestMonth), request_bucket: String(requestBucket) }, fields: fields }],
    expectedToken: expectedToken, actor: 'request-order'
  };
}
// F1-7N-FA-3C-R2b-3 — the ONE MONTHLY flat-V2 DTO normalization seam. getActive returns EITHER the legacy
// {header, lines[]} shape (cutover OFF, live) OR the flat readback DTO with a `tiers` array (cutover ON). The
// frontend adapts to whatever shape the backend actually sent, so there is never a destructive read-model/
// write-model mismatch. A flat DTO is PROJECTED into the exact same {draftId, draftVersion, status, lines:{T1..}}
// UI model the legacy path produces — so ALL downstream render/edit/Send code stays unchanged and t1_/t2_/t3_
// access is confined to this one function. No child-line id is ever synthesized.
function _roV2IsFlatDraft_(d) { return !!(d && Array.isArray(d.tiers) && d.scope); }
function _roV2NormalizeFlatDraft_(d) {
  var lines = {};
  (d.tiers || []).forEach(function (t) {
    var b = String(t.tier);
    lines[b] = {
      request_bucket: b, request_month: (t.month == null ? '' : String(t.month)),
      order_qty: t.orderQty, recommended_qty: t.recommendedQty,
      carton_qty: (t.cartonQty == null ? '' : t.cartonQty), note: (t.note == null ? '' : String(t.note)),
      line_status: (t.status == null ? 'draft' : String(t.status)),
      user_edited: t.userEdited === true, submitted_by: t.submittedBy, submitted_at: t.submittedAt
      // NO request_allocation_line_id — the flat model has no child-line identity.
    };
  });
  return {
    sku: (d.scope && d.scope.sku) || '', draftId: d.draftId, draftVersion: d.draftVersion,
    // F1-7N-FB-3B §C — the PERSISTED planning cycle is carried through: it is the Send's current-run authority
    // (_roSendPlanningCycle_ prefers it over any computed cycle, so a Send targets the run the page is showing).
    planningCycle: (d.planningCycle == null ? '' : String(d.planningCycle)),
    expectedToken: null, status: d.status, conflict: false, model: 'flat_v2', lines: lines,
    recommendedSnapshot: (d.recommendedSnapshot && typeof d.recommendedSnapshot === 'object') ? d.recommendedSnapshot : null   // R12: 47_ readback status, display only
  };
}
// PURE Send-line builder from the flat DTO — delegates the eligible-tier authority to KMRDV2 (window.KM.requestDraftV2)
// when present, else an identical local projection (proven byte-equal by test). Zero/cancelled tiers skipped; no line id.
function _roV2BuildSendLinesFromFlat_(d) {
  try {
    var K = (typeof window !== 'undefined' && window.KM && window.KM.requestDraftV2) || (typeof KM !== 'undefined' && KM.requestDraftV2);
    if (K && typeof K.explodeSendRequestLinesFromDto === 'function') return K.explodeSendRequestLinesFromDto(d);
  } catch (e) {}
  var out = [];
  (d.tiers || []).forEach(function (t) {
    var q = Number(t.orderQty); if (!(q > 0)) return; if (t.status === 'cancelled') return;
    out.push({ sku: (d.scope && d.scope.sku) || '', company: (d.scope && d.scope.company) || '', country: (d.scope && d.scope.country) || '', marketplace: (d.scope && d.scope.marketplace) || '',
      request_bucket: t.tier, request_month: (t.month == null ? '' : String(t.month)), requested_qty: q,
      units_per_carton: (d.unitsPerCarton == null ? '' : d.unitsPerCarton), carton_qty: (t.cartonQty == null ? '' : t.cartonQty),
      request_allocation_draft_id: String(d.draftId) });
  });
  return out;
}
// __RO_EDIT_PURE_END__
// restrained toast (reuse the gap-recalc toast owner; alert fallback). No large new UI.
function _roNotify_(msg) {
  try { var gr = window.KM && window.KM.gapRecalc; if (gr && typeof gr.announceManualDone === 'function') { gr.announceManualDone(null, String(msg), null); return; } } catch (e) {}
  try { if (typeof window !== 'undefined' && typeof window.alert === 'function') window.alert(String(msg)); } catch (e2) {}
}
// F1-7N-FA-3C-R6B — monotonic hydration guard: a LATE read-back response must never clobber a NEWER hydration or a
// user's in-progress edit. Each hydration start bumps the seq; a response applies only if it is still the newest.
var _roHydrateSeq = 0, _roHydrateReqCount = 0, _roLastAutosaveOutcome = null, _roLastEmptyReason = null;
// F1-7N-FA-3C-R6B1 — read-only, non-persistent debug snapshot (no secrets, no raw token). Exposed via window.__roDebug().
// R6B2 — adds useDb / searched / firstLayerSeq / lastEmptyReason so a live SPA-remount empty page can be pinpointed to
// the EXACT branch (LOADING transient · DB_UNAVAILABLE genuine disconnect · ERROR API failure · EMPTY_SCOPE real empty).
function _roDebugSnapshot_() {
  return { mountEpoch: _roMountEpoch, baseDataStatus: _roBaseDataStatus, hydrationStatus: _roHydrationStatus,
    useDb: (typeof _roUseDb === 'function') ? !!_roUseDb() : null, searched: !!(requestOrderState && requestOrderState.searched),
    firstLayerSeq: (typeof _opFirstLayerSeq === 'number') ? _opFirstLayerSeq : null, lastEmptyReason: _roLastEmptyReason,
    uniqueScopeCount: (typeof _roScopesFromLoadedData_ === 'function' ? _roScopesFromLoadedData_().length : 0),
    hydrationRequestCount: _roHydrateReqCount, cachedScopeCount: Object.keys(_roDraftDtoCache).length,
    canonicalDraftCount: Object.keys(_roCanonicalDraftBySku).length, pendingAutosaveCount: Object.keys(_roAutosaveTimers_ || {}).length,
    lastAutosaveOutcome: _roLastAutosaveOutcome, baseRowCount: (requestOrderState.data || []).length,
    // F1-7N-FA-3C-R6C — release signature + shared DB-provider state (so "is the deployed fix the code actually running,
    // and is the provider healthy after navigation?" is answerable from __roDebug alone). No secrets / no raw token.
    release: (typeof window !== 'undefined' && window.KM && window.KM.RELEASE) || null,
    dbProviderState: (typeof window !== 'undefined' && window.KM && window.KM.dbProvider && typeof window.KM.dbProvider.state === 'function') ? window.KM.dbProvider.state() : null };
}
// Read ONE scope's active drafts and ACCUMULATE into the passed maps (never a Draft write; never creates/regenerates a
// Draft; never a Draft-Line read/write — getActive reads request_order_allocation_drafts ONLY). Projects the flat DTO
// into the exact UI model (id/version/status/tier month/recommended/order/carton/status/note/user_edited/submitted).
// R4B-R2 §4 - ONE projection of a scope readback into the page's canonical maps, used by BOTH the single-scope
// request and the bounded multi-scope request. Two normalizations would be two join rules, and the whole defect
// this round fixes is a join rule that was not applied uniformly.
function _roApplyScopeReadbackData_(scope, data, accDrafts, accNoDraft, accSubmitted, accDropped) {
  data = data || {};
    var reqKey = _roScopeKey3_(scope);
    (data.creationBases || []).forEach(function (base) {
      if (String(base.planning_cycle) !== _roSendPlanningCycle_()) return;
      var key = _roDraftKey_(Object.assign({}, scope, { sku: base.sku }));
      if (key && key !== _RO_KEY_AMBIGUOUS_) _roCreationBaseBySku_[key] = String(base.creation_base_id || '');
    });
    accDropped = accDropped || {};
    function keyFromDtoScope(sc, sku) {
      var k = _roDraftKey_({ company: sc && sc.company, country: sc && sc.country, marketplace: sc && sc.marketplace, sku: sku });
      if (!k || k === _RO_KEY_AMBIGUOUS_) return '';
      if (_roScopeKey3_(sc) !== reqKey) { accDropped.foreign_scope = (accDropped.foreign_scope || 0) + 1; return ''; }
      return k;
    }
    (data.drafts || []).forEach(function (d) {
      if (_roV2IsFlatDraft_(d)) {
        var fv = _roV2NormalizeFlatDraft_(d);
        var fk = keyFromDtoScope(d.scope, fv.sku);
        if (fk) {
          if (_roDraftIsHistorical_(fv)) { accNoDraft[fk] = true; return; }
          if (/^(submitted|cancelled)$/.test(fv.status)) { accNoDraft[fk] = true; return; }
          fv.company = d.scope.company; fv.country = d.scope.country; fv.marketplace = d.scope.marketplace; accDrafts[fk] = fv;
        }
        return;
      }
      var h = d.header || {};
      // the legacy shape carries no scope of its own — it is scoped by the request that fetched it
      var lk = _roDraftKey_({ company: scope.company, country: scope.country, marketplace: scope.marketplace, sku: h.sku });
      if (!lk || lk === _RO_KEY_AMBIGUOUS_) return;
      var lines = {}; (d.lines || []).forEach(function (l) { lines[String(l.request_bucket)] = l; });
      accDrafts[lk] = { draftId: h.request_allocation_draft_id, draftVersion: h.draft_version, expectedToken: null, status: h.status, conflict: false,
        company: scope.company, country: scope.country, marketplace: scope.marketplace, lines: lines };
    });
    // fail closed on duplicate active matches — the natural-scope conflict is surfaced, never silently coalesced.
    function scopedKey(sku) { return _roDraftKey_({ company: scope.company, country: scope.country, marketplace: scope.marketplace, sku: sku }); }
    (data.conflicts || []).forEach(function (c) { var k = scopedKey(c.sku); if (k && k !== _RO_KEY_AMBIGUOUS_) accDrafts[k] = { conflict: true, conflictIds: c.conflictIds || [] }; });
    (data.noDraftSkus || []).forEach(function (s) { var k = scopedKey(s); if (k && k !== _RO_KEY_AMBIGUOUS_) accNoDraft[k] = true; });
    (data.submittedSkus || []).forEach(function (s) { var k = scopedKey(s); if (k && k !== _RO_KEY_AMBIGUOUS_) accSubmitted[k] = true; });
}
function _roReadActiveDraftsForScope_(scope, accDrafts, accNoDraft, accSubmitted, accDropped) {
  var db = window.KM && window.KM.DB;
  if (!db || typeof db.getActiveRequestOrderDrafts !== 'function' || !scope || !scope.company) return Promise.resolve(null);
  _roHydrateReqCount++;   // one getActive per unique scope (scope-based, NEVER per SKU)
  var cycle = _roSendPlanningCycle_();
  if (!/^\d{4}-\d{2}$/.test(cycle)) return Promise.resolve(null);
  return _roReadRetryOnce5_(function () { return db.getActiveRequestOrderDrafts(Object.assign({}, scope, { planningCycle: cycle })); }, function () { return cycle === _roSendPlanningCycle_(); }).then(function (res) {
    if (!res || res.success !== true) return null;
    var data = (res && res.data) || {};
    _roApplyScopeReadbackData_(scope, data, accDrafts, accNoDraft, accSubmitted, accDropped);
    return data;
  }).catch(function () { return null; });
}
// Populate _roCanonicalDraftBySku from ONE scope-level getActive read (used by the AI Plan DONE path — REPLACES the
// entries OF THAT SCOPE). Best-effort; never creates a draft; re-renders so the persisted Draft shows immediately.
// R10 (G2): only the read scope's keys (COMPANY|COUNTRY|MARKETPLACE|…) are replaced; every other scope's drafts / no-draft /
// submitted entries are kept, so a late DONE for scope A cannot erase the drafts of scope B that is on screen.
// R10 (G1): a FAILED read-back resolves to { ok:false, reason:'READBACK_FAILED' } (not null), so the caller can tell
// "nothing read" from "superseded" and never announce a failed read-back as a usable success. The maps are left untouched.
function _roLoadCanonicalDraftsForScope_(scope) {
  if (!scope || !scope.company) return Promise.resolve(null);
  var mySeq = ++_roHydrateSeq, drafts = {}, noDraft = {}, submitted = {};
  return Promise.resolve(_roReadActiveDraftsForScope_(scope, drafts, noDraft, submitted)).then(function (data) {
    if (data == null) return { ok: false, reason: 'READBACK_FAILED' };
    if (mySeq !== _roHydrateSeq) return null;   // a newer hydration/edit started → drop this late response
    var prefix = _roScopeKey3_(scope) + '|';
    function merged(prev, fresh) {
      var out = {};
      Object.keys(prev || {}).forEach(function (k) { if (k.indexOf(prefix) !== 0) out[k] = prev[k]; });   // other scopes kept
      Object.keys(fresh || {}).forEach(function (k) { out[k] = fresh[k]; });
      return out;
    }
    _roCanonicalDraftBySku = merged(_roCanonicalDraftBySku, drafts); _roNoDraftSkus = merged(_roNoDraftSkus, noDraft); _roSubmittedSkus = merged(_roSubmittedSkus, submitted);
    if (typeof renderRequestOrderTable === 'function') { try { renderRequestOrderTable(); } catch (e) {} }
    return drafts;
  });
}
// F1-7N-FA-3C-R6B — hydrate the persisted flat Draft for EVERY concrete scope currently on screen (survives a refresh;
// requires NO AI Plan run). Read-only: zero Draft writes, zero version change, zero updated_at change, never opens the
// AI Plan Result popup. Accumulates across scopes, then applies under the seq guard.
var _roHydrationFlight_ = null, _roHydrationFlightKey_ = '';
var _roDraftWriteRevisions_ = {};
function _roRecordDraftSave_(key) { _roDraftWriteRevisions_[key] = (_roDraftWriteRevisions_[key] || 0) + 1; }
function _roClearSentAllocationEdits_(intents) {
  (intents || []).forEach(function (intent) {
    var key = _roDraftKey_(intent), edits = requestOrderState.allocEdits[key];
    if (!edits) return;
    Object.keys(intent.tiers || {}).forEach(function (tier) {
      var edit = edits[tier], sent = intent.tiers[tier];
      if (edit && !edit.uncommitted && Number(edit.orderQty) === Number(sent.order_qty)) delete edits[tier];
    });
    if (!Object.keys(edits).length) delete requestOrderState.allocEdits[key];
  });
}
function _roHydratePersistedDraftsForLoadedScopes_() {
  var key = _roSendPlanningCycle_() + ':' + _roScopesFromLoadedData_().map(_roScopeKey3_).sort().join(';');
  if (_roHydrationFlight_ && _roHydrationFlightKey_ === key) return _roHydrationFlight_;
  _roHydrationFlightKey_ = key;
  var run = _roHydratePersistedDraftsCore_();
  var flight = Promise.resolve(run).finally(function () { if (_roHydrationFlight_ === flight) { _roHydrationFlight_ = null; _roHydrationFlightKey_ = ''; } });
  _roHydrationFlight_ = flight;
  return flight;
}
function _roHydratePersistedDraftsCore_() {
  // F1-7N-FA-3C-R6B1 — dedupe identical scopes (scope-based, NEVER one request per SKU); run the reads in parallel (no
  // serial per-scope chain); a session cache lets a re-entry render the confirmed DTO immediately while a fresh read
  // refreshes in the background. Sets the LOADING/LOADED/ERROR status so the render shows a skeleton (never a blank
  // editable field) until the Draft resolves.
  var raw = _roScopesFromLoadedData_();
  if (!raw.length) { var s = _roCanonicalScope_(); if (s) raw = [s]; }
  var seenK = {}, scopes = [];
  raw.forEach(function (sc) { var k = _roScopeKey3_(sc); if (!seenK[k]) { seenK[k] = 1; scopes.push(sc); } });   // dedupe
  // R4B-R2 §3 - IDLE MEANT TWO DIFFERENT THINGS AND SAID NEITHER. "Nothing is loaded yet" and "rows ARE loaded
  // but not one of them names a company, so no draft can be read for any of them" both landed here, and the
  // second one printed blank Order Qty with no explanation anywhere on the page. They are now distinct, and the
  // second is a NAMED state the row banner reports.
  if (!scopes.length) {
    var _hasRows = !!((requestOrderState.data || []).length);
    _roHydrationStatus = _hasRows ? 'NO_SCOPE' : 'IDLE';
    _roMultiScopeRefusal_ = _hasRows ? { code: 'SCOPE_UNRESOLVED', rows: requestOrderState.data.length } : null;
    if (_hasRows && typeof renderRequestOrderTable === 'function') { try { renderRequestOrderTable(); } catch (e) {} }
    return Promise.resolve(null);
  }
  _roMultiScopeRefusal_ = null;
  var mySeq = ++_roHydrateSeq, anyError = false, revisions = Object.assign({}, _roDraftWriteRevisions_);
  // INSTANT DISPLAY seed from the session cache (so a re-entry shows confirmed DTOs immediately). This seeds only the
  // rendered view — the FINAL applied state is rebuilt from the FRESH reads below, so a re-read that returns FEWER
  // drafts (a draft consumed/removed) correctly drops the stale cached row (never a merge-only stale keep).
  var seedD = {}, seedN = {}, seedS = {};
  scopes.forEach(function (sc) { var c = _roDraftDtoCache[_roScopeKey3_(sc)]; if (c) { Object.keys(c.drafts || {}).forEach(function (k) { seedD[k] = c.drafts[k]; }); Object.keys(c.noDraft || {}).forEach(function (k) { seedN[k] = c.noDraft[k]; }); Object.keys(c.submitted || {}).forEach(function (k) { seedS[k] = c.submitted[k]; }); } });
  var hadCache = Object.keys(seedD).length > 0 || Object.keys(seedN).length > 0;
  if (hadCache) { _roCanonicalDraftBySku = seedD; _roNoDraftSkus = seedN; _roSubmittedSkus = seedS; }
  _roHydrationStatus = hadCache ? 'LOADED' : 'LOADING';
  if (typeof renderRequestOrderTable === 'function') { try { renderRequestOrderTable(); } catch (e) {} }   // show skeleton (fresh) or cached (instant)
  // F1-7N-FB-4E-R4B-R2 §3 - ONE bounded request for the All-level view. Every scope here is already explicit,
  // concrete and deduplicated (see _roScopesFromLoadedData_); what changed is that they now travel together
  // instead of as N cold Apps Script executions. A single scope keeps the EXACT request it has always sent.
  var _readAll = (scopes.length === 1)
    ? Promise.all(scopes.map(function (scope) {
        var d = {}, n = {}, sub = {}, dropped = {};
        return Promise.resolve(_roReadActiveDraftsForScope_(scope, d, n, sub, dropped)).then(function (data) {
          if (data == null) { anyError = true; return null; }
          _roDraftDtoCache[_roScopeKey3_(scope)] = { drafts: d, noDraft: n, submitted: sub };
          return { d: d, n: n, sub: sub };
        });
      }))
    : _roReadActiveDraftsForScopes_(scopes).then(function (out) {
        if (out == null) { anyError = true; return []; }
        if (out.error) { anyError = true; _roMultiScopeRefusal_ = out.error; return []; }
        return out.perScope;
      });
  return _readAll.then(function (results) {
    if (mySeq !== _roHydrateSeq) return null;   // a newer hydration/edit superseded this run → drop the late result
    // A failed read is not evidence that every persisted draft disappeared.
    if (anyError) { _roHydrationStatus = 'ERROR'; if (typeof renderRequestOrderTable === 'function') renderRequestOrderTable(); return null; }
    var drafts = {}, noDraft = {}, submitted = {};   // FINAL = the fresh reads ONLY (authoritative; drops removed drafts)
    results.forEach(function (r) { if (!r) return; Object.keys(r.d).forEach(function (k) { drafts[k] = r.d[k]; }); Object.keys(r.n).forEach(function (k) { noDraft[k] = r.n[k]; }); Object.keys(r.sub).forEach(function (k) { submitted[k] = r.sub[k]; }); });
    Object.keys(drafts).forEach(function (k) {
      var local = _roCanonicalDraftBySku[k], fresh = drafts[k];
      if (local && fresh && local.draftId === fresh.draftId && Number(local.draftVersion) > Number(fresh.draftVersion)) drafts[k] = local;
    });
    Object.keys(_roDraftWriteRevisions_).forEach(function (k) {
      if (_roDraftWriteRevisions_[k] !== revisions[k] && _roCanonicalDraftBySku[k]) { drafts[k] = _roCanonicalDraftBySku[k]; delete noDraft[k]; }
    });
    Object.keys(submitted).forEach(function (k) {
      if (drafts[k]) return;
      noDraft[k] = true;
    });
    _roCanonicalDraftBySku = drafts; _roNoDraftSkus = noDraft; _roSubmittedSkus = submitted;
    _roHydrationStatus = (anyError && !Object.keys(drafts).length && !Object.keys(noDraft).length) ? 'ERROR' : 'LOADED';
    if (typeof renderRequestOrderTable === 'function') { try { renderRequestOrderTable(); } catch (e) {} }
    return drafts;
  }).catch(function () { if (mySeq === _roHydrateSeq) { _roHydrationStatus = 'ERROR'; if (typeof renderRequestOrderTable === 'function') { try { renderRequestOrderTable(); } catch (e) {} } } return null; });
}
// R4B-R2 §3 - the multi-scope read, projected through the SAME per-scope accumulator the single-scope path
// uses, so there is exactly one normalization and one join rule. A typed refusal (TOO_MANY_SCOPES /
// INVALID_SCOPE) is reported rather than degraded into a silent empty hydration.
var _roMultiScopeRefusal_ = null;
var _RO_MAX_READBACK_SCOPES = 25;   // mirrors REQUEST_ORDER_DRAFT_READBACK_MAX_SCOPES_ (47_)
function _roReadActiveDraftsForScopes_(scopes) {
  var db = window.KM && window.KM.DB;
  if (!db || typeof db.getActiveRequestOrderDraftsForScopes !== 'function') return Promise.resolve(null);
  if (!scopes || !scopes.length) return Promise.resolve({ perScope: [] });
  if (scopes.length > _RO_MAX_READBACK_SCOPES) {
    // Refuse BEFORE dispatch: an oversized read is a real condition the operator has to see, not a request to
    // silently narrow. No cross-scope fallback, and no partial hydration presented as complete.
    return Promise.resolve({ error: { code: 'TOO_MANY_SCOPES', scopeCount: scopes.length, max: _RO_MAX_READBACK_SCOPES } });
  }
  _roHydrateReqCount++;   // ONE request for the whole All-level view
  var payload = scopes.map(function (s) { return { company: s.company, country: s.country, marketplace: s.marketplace }; });
  var cycle = _roSendPlanningCycle_();
  if (!/^\d{4}-\d{2}$/.test(cycle)) return Promise.resolve(null);
  return _roReadRetryOnce5_(function () { return db.getActiveRequestOrderDraftsForScopes(payload, cycle); }, function () { return cycle === _roSendPlanningCycle_(); }).then(function (res) {
    if (!res || res.success === false) {
      var e = (res && (res.error || (res.errors && res.errors[0]))) || { code: 'READ_FAILED' };
      return { error: { code: e.code || e || 'READ_FAILED' } };
    }
    var data = (res && res.data) || {};
    var out = [];
    var requested = scopes.map(_roScopeKey3_).sort(), received = (data.results || []).map(function (r) { return _roScopeKey3_(r.scope); }).sort();
    if (requested.join(';') !== received.join(';')) return { error: { code: 'INCOMPLETE_SCOPE_READBACK' } };
    (data.results || []).forEach(function (r) {
      var scope = r.scope || {};
      var d = {}, n = {}, sub = {}, dropped = {};
      _roApplyScopeReadbackData_(scope, r, d, n, sub, dropped);
      _roDraftDtoCache[_roScopeKey3_(scope)] = { drafts: d, noDraft: n, submitted: sub };
      out.push({ d: d, n: n, sub: sub });
    });
    return { perScope: out };
  }).catch(function () { return null; });
}
function _roLoadCanonicalDraftsOnMount_() { return _roHydratePersistedDraftsForLoadedScopes_(); }
// Fetch + cache the optimistic-lock token for a draft (§3). Returns {draft_version, userEditFingerprint} or null.
function _roEnsureDraftToken_(ref) {
  var d = _roCanonicalDraftBySku[_roDraftKey_(ref)];
  if (!d || !d.draftId) return Promise.resolve(null);
  if (d.expectedToken) return Promise.resolve(d.expectedToken);
  var db = window.KM && window.KM.DB;
  if (!db || typeof db.getRecommendationDraftToken !== 'function') return Promise.resolve(null);
  return Promise.resolve(db.getRecommendationDraftToken('MONTHLY_ORDER', d.draftId)).then(function (res) {
    var tok = (res && res.data && res.data.expectedToken) || null; if (tok) d.expectedToken = tok; return tok;
  }).catch(function () { return null; });
}
// Persist ONE committed order_qty to the canonical draft via the LOCKED decision writer. Optimistic-lock:
// CONCURRENCY/VERSION conflict → reload the latest draft + notify (never overwrite newer state); terminal/blocked →
// mark the row blocked. Success → update the local execution value + force a token refresh (version bumped).
function _roSaveOrderQtyToCanonicalDraft_(ref, bucket, orderQty, input) {
  return _roSaveTierEditToCanonicalDraft_(ref, bucket, { order_qty: orderQty }, input);
}
// F1-7N-FA-3C-R6B — subtle per-field autosave state without layout change (classes only; no modal, no reflow).
function _roSetFieldState_(input, state, title) {
  if (!input || !input.classList) return;
  ['is-saving', 'is-saved', 'is-conflict', 'is-invalid'].forEach(function (c) { input.classList.remove(c); });
  if (state) input.classList.add(state);
  if (title !== undefined) input.title = title;
}
// F1-7N-FA-3C-R6B — the ONE inline autosave writer for a canonical-draft tier. patch = {order_qty?, note?}. Uses the
// existing optimistic token/version contract via the LOCKED decision writer. Success → update the local DTO field +
// null the token so the NEXT edit re-fetches the advanced token (one successful edit ⇒ one token advance). Stale token
// → NO silent overwrite: inline Conflict/Retry state + re-read the latest Draft; the caller preserves the typed value.
// F1-7N-FA-3C-R6B1 — per-Draft edit SERIALIZATION: concurrent edits for the SAME draft (e.g. Order Qty then Note)
// run strictly one-after-another so an earlier cached token can never race a later one into a self-conflict. Each
// save chains onto the prior save for that draftId; the queue self-cleans when idle.
var _roDraftEditQueue_ = {};
// F1-7N-FA-3C-R6B2 — SHAPE-AGNOSTIC edit-result classifier. The live MONTHLY_ORDER cutover routes edits to the FLAT V2
// core (KMRDV2P.editMonthlyFlat) whose result is { success, wrote, outcome:'EDITED'|'CONFLICT'|'NOT_EXECUTED',
// results:[{tier,ok,reason}], result:{writeOutcome} } — it carries NO `status:'COMPLETED'` field. The pre-R6B2 core
// gated success SOLELY on `d.status === 'COMPLETED'`, so under the live cutover EVERY committed flat edit was misread as
// "Save failed": the note/version was never adopted AND the cached token was never nulled — so a following edit reused a
// stale token and the backend rejected it as a CONFLICT (root cause: notes never persisted, version stuck). This reads
// BOTH shapes truthfully: LEGACY { status:'COMPLETED'|'CONFLICT'|'BLOCKED_CONFLICT'|'FAILED', reason } and FLAT
// { wrote, outcome, results[], result.writeOutcome }. A committed-but-unverified flat write (WRITE_COMMITTED_READBACK_
// FAILED) is NEVER reported as a clean Saved (truthful write semantics, R5C) — it triggers a reconciling re-read.
function _roClassifyEditResult_(res) {
  var d = (res && res.data) || (res && res.error && res.error.details) || {};
  var out = (d && d.result) || {};
  var status = String(d.status || '');
  var outcome = String(d.outcome || '');
  var writeOutcome = String(out.writeOutcome || '');
  var tierReason = '';
  if (Array.isArray(d.results)) { for (var i = 0; i < d.results.length; i++) { var rr = d.results[i]; if (rr && rr.ok === false && rr.reason) { tierReason = String(rr.reason); break; } } }
  var reason = String(d.reason || tierReason || (res && res.error && res.error.code) || d.error || '');
  var wroteFlat = d.wrote === true && outcome === 'EDITED';
  var okLegacy = status === 'COMPLETED';
  var backendOk = !!(res && res.success) && (okLegacy || wroteFlat);
  var committedUnverified = backendOk && writeOutcome === 'WRITE_COMMITTED_READBACK_FAILED';
  var cleanSaved = backendOk && !committedUnverified && (writeOutcome === '' || writeOutcome === 'WRITE_COMMITTED_VERIFIED');
  var conflict = !backendOk && (outcome === 'CONFLICT' || status === 'CONFLICT' || /CONCURRENCY_TOKEN_MISMATCH|VERSION_CONFLICT|TOKEN_MISMATCH/.test(reason));
  var terminal = !backendOk && (status === 'BLOCKED_CONFLICT' || /IMMUTABLE_TERMINAL_STATUS|BLOCKED_CONFLICT|TIER_TERMINAL/.test(reason));
  // adopt-forward token: the confirmed response may carry the NEXT valid optimistic token (skips the pre-write fetch on
  // the next edit). Absent → the caller nulls the cached token so the next edit re-fetches the advanced token.
  var nextToken = d.expectedToken || (out && out.expectedToken) || null;
  return { cleanSaved: cleanSaved, committedUnverified: committedUnverified, conflict: conflict, terminal: terminal,
    reason: reason, draftVersion: d.draftVersion, nextToken: nextToken };
}
// F1-7N-FB-3C §B — THE USER-AUTHORIZED DRAFT-CREATION BOUNDARY, applied at the exact point where the old rule
// silently dropped the user's work. Until now this function returned null when no canonical draft existed, so a
// deliberate quantity typed onto a never-materialized SKU wrote NOTHING and that SKU stayed permanently
// unsendable (Send consumes persisted drafts only). The user has resolved the standing rule: AI Plan is the
// INITIAL/DEFAULT draft source but NOT the exclusive creation boundary, and a deliberate user quantity edit is
// ALSO an authorized canonical creation/update boundary.
//
// So an order_qty edit with no existing draft now routes to the canonical create-then-persist-then-read-back
// server action, which mints the canonical 'RD::MONTHLY_ORDER::<cycle>::…' identity through KMRDV2 (never a
// 'RAD-M-…'), and creation happens HERE rather than being deferred to Send.
//
// NOT WIDENED: only an ORDER QUANTITY creates a draft. A note-only edit on a SKU with no draft still does
// nothing, because a note is not an order decision and creating a draft from one would materialize rows
// nobody asked for.
function _roSaveTierEditToCanonicalDraft_(ref, bucket, patch, input) {
  // R4B-R2 §4 - an AMBIGUOUS reference (the same SKU visible under two companies, with no scope on the ref to
  // tell them apart) resolves to a key that matches nothing. That yields no canonical row, so the edit takes the
  // in-memory path rather than writing into whichever company's draft happened to be looked up first.
  var ref0 = _roCanonicalRowFor_(ref, bucket);
  if (ref0 && _roDraftIsHistorical_(ref0.draft)) {
    _roSetFieldState_(input, 'is-invalid', 'Historical draft is read-only on this page. Nothing was saved.');
    return Promise.resolve({ ok: false, reason: 'HISTORICAL_DRAFT' });
  }
  var sku = _roDraftSku_(ref);
  if (!ref0 || !ref0.line.request_month) {
    var hasQty = patch && Object.prototype.hasOwnProperty.call(patch, 'order_qty')
      && patch.order_qty != null && patch.order_qty !== '';
    if (!hasQty) return Promise.resolve(null);   // note-only on a draft-less SKU → unchanged in-memory behavior
    // REV22: one create per site at a time. Two quick commits on a draft-less row used to dispatch two creates in parallel, and the
    // one the server finished LAST won (40 then 80 could persist 40 while the screen said 80). A queued commit re-checks when it
    // runs: once the first create was adopted it takes the ordinary update path, so the last value typed is the last value written.
    var ck = 'SITE|' + _roDraftKey_(ref);
    // REV22 F5: each commit for this site gets a number; a failed create re-arms its retry only while it is still the newest one.
    // R2-1: numbered per site + TIER, so a T2 commit never makes a failed T1 'not the newest' (creates still run one at a time per site)
    var sk = ck + '|' + String(bucket);
    var seqs = window._roNewSeq_ || (window._roNewSeq_ = {}), mySeq = (seqs[sk] || 0) + 1;
    seqs[sk] = mySeq;
    var isLatest = function () { return (window._roNewSeq_ || {})[sk] === mySeq; };
    var goC = function () {
      var r1 = _roCanonicalRowFor_(ref, bucket);
      return (r1 && r1.line.request_month) ? _roSaveTierEditCore_(ref, bucket, patch, input)
        : _roCreateCanonicalDraftFromEdit_(ref, bucket, Number(patch.order_qty), patch, input, isLatest);
    };
    var runC = (_roDraftEditQueue_[ck] || Promise.resolve()).then(goC, goC);
    var tailC = runC.catch(function () {});
    _roDraftEditQueue_[ck] = tailC;
    tailC.then(function () { if (_roDraftEditQueue_[ck] === tailC) delete _roDraftEditQueue_[ck]; });   // nothing newer queued: drop the entry
    return _roTrackAllocationSave_(runC);
  }
  return _roTrackAllocationSave_(queueEdit(ref0));
  function queueEdit(r0) {   // kept inside this function: suites extract it alone
    var qk = 'SITE|' + _roDraftKey_(ref);
    var prior = _roDraftEditQueue_[qk] || Promise.resolve();
    var run = prior.then(function () { return _roSaveTierEditCore_(ref, bucket, patch, input); }, function () { return _roSaveTierEditCore_(ref, bucket, patch, input); });
    _roDraftEditQueue_[qk] = run.catch(function () {});   // the NEXT edit for this draft chains after this one settles (success or failure)
    return run;
  }
}
// REV22: a failed save says WHY on the field (the server's / the guard's code), keeps the typed value, and lets the operator retry
// by leaving the field again - re-entering the same number fires no change event, so without this the only retry was a different value.
// retry === true only where a retry IS armed (the operator's leave saves again); everywhere else the text promises no retry.
function _roSaveFailTitle_(code, msg, retry) {
  var m = ((typeof _roConflictText_ === 'function') ? _roConflictText_(msg || '', 260) : String(msg || '').slice(0, 260)).replace(/[.\s]+$/, '');
  return 'Not saved — ' + String(code || 'ALLOCATION_DRAFT_CREATE_FAILED') + (m ? ': ' + m : '') + '. Your value is kept; Send stays blocked' +
    (retry === true ? ' until it saves (leave the field to save again).' : '.');
}
// Only for a PROVEN zero-write (the guard refusal, or a server answer with zero_write === true): an unknown outcome is never re-armed.
function _roArmSaveRetryOnLeave_(input, qty, isLatest) {
  if (!input || typeof input.addEventListener !== 'function') return;
  // REV22 F2: armed in a NEW task, so the leave (change + blur) that sent this save has fully finished and can never fire the retry.
  setTimeout(function () {
    if (qty != null && String(input.value) !== String(qty)) return;      // F5: a newer value was typed; it has its own save
    if (typeof isLatest === 'function' && !isLatest()) return;           // F5: a newer commit for this site is queued
    // a redraw replaces this element: the R15 uncommitted mark makes the redrawn input commit on the operator's leave (never by itself)
    try { var _rr = _roAllocEnsure(_roAllocKey(input.dataset)), _rb = input.dataset.bucket; if (!_rr[_rb]) _rr[_rb] = {}; _rr[_rb].uncommitted = true; } catch (eU) {}
    if (input.__roRetryArmed) return;
    input.__roRetryArmed = true;
    input.addEventListener('blur', function once() {
      input.removeEventListener('blur', once); input.__roRetryArmed = false;
      _roAllocCommitUncommitted_(input);   // commits only while the value is still the unsaved one (a successful save clears the mark)
    });
  }, 0);
}
// §B.2 — create the canonical Flat-V2 draft DURING the edit/save, persist the user quantity, read it back and
// adopt the returned internal id into the page's canonical map so the row behaves like any other persisted
// draft from this point on (including being visible to Send). Failure leaves the field visibly UNSAVED, which
// is what blocks Send — never a silent local-only value.
function _roCreateCanonicalDraftFromEdit_(siteRef, bucket, orderQty, patch, input, isLatest) {
  var failTitle = (typeof _roSaveFailTitle_ === 'function') ? _roSaveFailTitle_ : function (c) { return 'Not saved — ' + c; };   // suites extract this function alone
  var armRetry = (typeof _roArmSaveRetryOnLeave_ === 'function') ? _roArmSaveRetryOnLeave_ : function () {};
  var db = window.KM && window.KM.DB;
  if (!db || typeof db.ensureAndEditAllocationDraft !== 'function') { _roSetFieldState_(input, 'is-invalid', failTitle('ALLOCATION_DRAFT_CREATE_UNAVAILABLE', 'this page build has no create writer', false)); _roLastAutosaveOutcome = 'FAILED'; return Promise.resolve({ ok: false, reason: 'ALLOCATION_DRAFT_CREATE_UNAVAILABLE' }); }
  if (!_roAllocationWriteReady_(input, 'requestOrder.allocationDraft.ensureAndEdit')) { if (!(window.KM_SANDBOX_GUARD_ && window.KM_SANDBOX_GUARD_.verdict)) armRetry(input, orderQty, isLatest); return Promise.resolve({ ok: false, reason: window._roWriteBlockReason_ || 'PRODUCTION_ALLOCATION_EDIT_BACKEND_UPDATE_REQUIRED' }); }
  var sku = _roDraftSku_(siteRef);
  var item = _roFindRowForRef_(siteRef);
  if (!item) { _roSetFieldState_(input, 'is-invalid', failTitle('ALLOCATION_SITE_UNRESOLVED', 'this row does not name exactly one company / country / marketplace', false)); _roLastAutosaveOutcome = 'FAILED'; return Promise.resolve({ ok: false, reason: 'ALLOCATION_SITE_UNRESOLVED' }); }
  // REV22 F4: a NEW draft is keyed by the current Order Planning cycle (_roOpCycle_), never by another site's loaded draft. If a
  // loaded draft carries a different cycle the page shows an older run: refuse on the field (nothing sent) instead of guessing.
  var cycle = '';
  try { cycle = (typeof _roOpCycle_ === 'function') ? String(_roOpCycle_().cycle || '') : ''; } catch (eC) { cycle = ''; }
  if (!/^\d{4}-\d{2}$/.test(cycle)) { _roSetFieldState_(input, 'is-invalid', 'Not saved — no Order Planning cycle could be computed, so nothing was sent; reload the page.'); _roLastAutosaveOutcome = 'FAILED'; return Promise.resolve(null); }
  // ensureAndEdit uses the explicit cycle in its canonical key; unrelated historical drafts stay untouched.
  // REV22 F2: an answer that does not PROVE zero writes (timeout, transport, unverified create/readback, a thrown error) is an UNKNOWN
  // outcome: stop, run ONE read-only check of this scope, show what the database holds, and never resend by itself.
  var checkUnknown = function (code, msg) {
    _roSetFieldState_(input, 'is-conflict', 'Outcome unknown — ' + code + ': checking the database (read-only). Nothing is resent.');
    _roLastAutosaveOutcome = 'UNKNOWN';
    var key = _roDraftKey_(item);
    var live = function () {   // a read-back re-renders the table and replaces this input
      if (input && input.isConnected) return input;
      var all = document.querySelectorAll('.ro-alloc-qty');
      for (var i = 0; i < all.length; i++) if (_roDraftKey_(all[i].dataset) === key && all[i].dataset.bucket === String(bucket)) return all[i];
      return input;
    };
    var chk = (typeof _roLoadCanonicalDraftsForScope_ === 'function')
      ? _roLoadCanonicalDraftsForScope_({ company: item.company || '', country: item.country || '', marketplace: item.marketplace || '' }) : null;
    return Promise.resolve(chk).then(function (r) {
      var el = live(), e = (_roCanonicalDraftBySku || {})[key], line = e && e.lines && e.lines[String(bucket)];
      if (!r || r.ok === false) {
        _roSetFieldState_(el, 'is-conflict', 'Outcome unknown — ' + code + '. The read-only check did not complete; do not re-enter the value — reload the page to see what was saved. Send stays blocked.');
        return { ok: false, reason: code, unknown: true };
      }
      if (e && e.conflict) {   // BLOCKED_CONFLICT: the scope has two active drafts - a business decision, never retried here
        _roSetFieldState_(el, 'is-conflict', 'Not saved — ' + code + '. Two drafts exist for this site — ask an administrator. Your value is kept; Send stays blocked.');
        return { ok: false, reason: code, conflict: true };
      }
      if (line && Number(line.order_qty) === Number(orderQty)) {
        try { var ee = (requestOrderState.allocEdits[key] || {})[String(bucket)]; if (ee) delete ee.uncommitted; } catch (eE) {}
        _roSetFieldState_(el, 'is-saved', 'Saved — confirmed by a read-only check after ' + code);
        _roLastAutosaveOutcome = 'SAVED';
        return { ok: true, reason: 'CONFIRMED_BY_READBACK', draftId: String(e.draftId || '') };
      }
      if (line) {
        // R3-1: another value is stored for this tier (someone else saved meanwhile). A leave must never overwrite it: nothing is armed;
        // only a CHANGED value (a deliberate edit) writes. Send stays blocked by the dirty gate until the value changes or the page reloads.
        _roSetFieldState_(el, 'is-conflict', 'Not saved — ' + code + '. The database holds ' + Number(line.order_qty) + ' (changed elsewhere). Change the value to overwrite it. Your value is kept; Send stays blocked.');
        return { ok: false, reason: code, checked: true, changedElsewhere: true };
      }
      _roSetFieldState_(el, 'is-conflict', 'Not saved — ' + code + (msg ? ': ' + ((typeof _roConflictText_ === 'function') ? _roConflictText_(msg, 160) : String(msg).slice(0, 160)).replace(/[.\s]+$/, '') : '') +
        '. A read-only check shows no draft line for this tier. Your value is kept and Send stays blocked; leave the field to save again.');
      armRetry(el, orderQty, isLatest);   // R2-2 / R3-1: the check completed and found NO line for this tier, so arming is not blind
      return { ok: false, reason: code, checked: true };
    });
  };
  var mo = (typeof _roBucketMonthObj === 'function') ? _roBucketMonthObj(bucket) : null;
  var month = mo ? (mo.year + '-' + String(mo.idx + 1).padStart(2, '0')) : cycle;
  _roSetFieldState_(input, 'is-saving', 'Saving…');
  return Promise.resolve(db.ensureAndEditAllocationDraft({ payload: {
    planning_cycle: cycle,
    creation_base_id: _roCreationBaseBySku_[_roDraftKey_(item)] || '',
    scope: { company: item.company || '', country: item.country || '', marketplace: item.marketplace || '',
      sku: sku, draft_purpose: 'regular' },
    tier: bucket, request_month: month, order_qty: Number(orderQty),
    units_per_carton: (item.boxSize == null ? '' : item.boxSize),
    note: (patch && patch.note != null) ? String(patch.note) : undefined,
    actor: 'request-order'
  } })).then(function (res) {
    var d = (res && res.data) || {};
    if (!res || res.success !== true || !d.request_allocation_draft_id || d.verified !== true) {
      var _fe = (res && res.error) || {}, _fc = String((typeof _fe === 'object' ? _fe.code : '') || (res && res.code) || (res && res.success === true ? 'ALLOCATION_DRAFT_CREATE_UNVERIFIED' : 'ALLOCATION_DRAFT_CREATE_FAILED'));
      var _fm = typeof _fe === 'object' ? (_fe.message || '') : String(_fe);
      // REV22d: the served Sandbox guard throws BEFORE dispatch (db-api then reports HTTP_TRANSPORT_ERROR "Network error: SANDBOX_..."):
      // nothing left the page, so that is a proven zero write, not an unknown outcome.
      var _guardCode = _fc === 'HTTP_TRANSPORT_ERROR' && /Network error:\s*(SANDBOX_DRAFT_EDIT_REFUSED|SANDBOX_WRITE_NOT_ALLOWED|PRODUCTION_PO_BACKEND_UPDATE_REQUIRED|PRODUCTION_ACTION_NOT_ENABLED)\b/.exec(String(_fm));
      var _guardRefused = !!_guardCode;
      if (_guardCode && /^PRODUCTION_/.test(_guardCode[1])) { _fc = _guardCode[1]; _fm = 'Production backend update required; nothing was sent or written'; }
      var _zero = _guardRefused || !!(res && res.success !== true && ((typeof _fe === 'object' && _fe.details && _fe.details.zero_write === true) || res.zero_write === true));
      if (!_zero) return checkUnknown(_fc, _fm);
      _roSetFieldState_(input, 'is-invalid', failTitle(_fc, _fm, true));
      _roLastAutosaveOutcome = 'FAILED';
      armRetry(input, orderQty, isLatest);
      return { ok: false, reason: _fc };
    }
    // §B.5 — the wire carries the proof; refuse to adopt a non-canonical identity even if one were returned.
    if (d.canonical_identity !== true) {
      _roSetFieldState_(input, 'is-invalid', 'Save rejected — non-canonical draft identity');
      _roLastAutosaveOutcome = 'FAILED';
      return { ok: false, reason: 'NON_CANONICAL_DRAFT_IDENTITY' };
    }
    // Adopt the persisted draft into the page's canonical map so the very next edit takes the ordinary
    // update path, and so the row is immediately eligible for Send.
    var k = _roDraftKey_(item);
    var entry = _roCanonicalDraftBySku[k] || { draftId: '', lines: {} };
    entry.draftId = String(d.request_allocation_draft_id);
    entry.draftVersion = d.draft_version;
    entry.planningCycle = String(d.planning_cycle || cycle);
    entry.status = String(d.status || 'draft');
    entry.conflict = false;
    entry.model = 'flat_v2';
    entry.expectedToken = null;                       // force a fresh token on the next edit
    entry.lines = entry.lines || {};
    entry.lines[String(bucket)] = { request_bucket: String(bucket), request_month: month,
      order_qty: Number(d.persisted_order_qty), recommended_qty: '', line_status: 'draft', user_edited: true };
    _roCanonicalDraftBySku[k] = entry;
    _roRecordDraftSave_(k);
    if (_roNoDraftSkus && _roNoDraftSkus[k]) delete _roNoDraftSkus[k];
    var allocationRow = input && input.closest ? input.closest('tr') : null;
    var noteInput = allocationRow && allocationRow.querySelector('.ro-alloc-note');
    if (noteInput) noteInput.disabled = false;
    // REV22 F5: this value is saved, so a retry mark left by an earlier failed commit of the same value must not write it again
    try { var _ue = (requestOrderState.allocEdits[k] || {})[String(bucket)]; if (_ue && _ue.uncommitted && Number(_ue.orderQty) === Number(d.persisted_order_qty)) delete _ue.uncommitted; } catch (eU2) {}
    _roSetFieldState_(input, 'is-saved', 'Saved');
    _roLastAutosaveOutcome = 'SAVED';
    return { ok: true, reason: d.created ? 'CREATED' : 'UPDATED', draftId: entry.draftId,
      sendable_tier: d.sendable_tier === true };
  }, function (err) {   // a thrown dispatch is an unknown outcome too (F2): check, never re-arm
    return checkUnknown('ALLOCATION_DRAFT_SAVE_ERROR', err && err.message ? String(err.message) : '');
  }).catch(function (err) {
    _roSetFieldState_(input, 'is-conflict', 'Outcome unknown — ALLOCATION_DRAFT_SAVE_ERROR' + (err && err.message ? ': ' + String(err.message).slice(0, 160) : '') + '. Do not re-enter the value — reload the page to see what was saved.');
    _roLastAutosaveOutcome = 'ERROR';
    return { ok: false, reason: 'ERROR', unknown: true };
  });
}
// Locate the loaded page row for a draft reference (the scope fields for the canonical draft identity come from
// it, never from the input element). Uses the UNFILTERED page data so a display filter cannot hide a row from
// its own save.
//
// R4B-R2 §4 - this used to match on SKU ALONE and return the FIRST row, which at All level is a coin flip
// between two companies selling the same master SKU. A create would then be minted against the wrong company's
// canonical scope. It now matches the full site identity, and a reference that cannot name one row returns null
// (the edit stays in memory) rather than picking one.
function _roFindRowForRef_(ref) {
  var want = _roDraftKey_(ref);
  if (!want || want === _RO_KEY_AMBIGUOUS_) return null;
  var all = (requestOrderState && requestOrderState.data) || [];
  for (var i = 0; i < all.length; i++) { if (_roDraftKey_(all[i]) === want) return all[i]; }
  return null;
}
function _roFindRowBySku_(sku) { return _roFindRowForRef_(sku); }   // kept for callers that only have a SKU
function _roAllocationWriteReady_(input) {
  var guard = window.KM_PRODUCTION_GUARD_;
  if (!guard || typeof guard.isActionAllowed !== 'function' || guard.isActionAllowed('updateRecommendationDecisionLocked')) return true;
  _roSetFieldState_(input, 'is-invalid', 'Production backend update required: 01_router.gs + 15_request_allocation_handlers.gs + 63_api_v1_system_health.gs');
  _roLastAutosaveOutcome = 'FAILED';
  return false;
}
function _roSaveTierEditCore_(siteRef, bucket, patch, input) {
  var ref = _roCanonicalRowFor_(siteRef, bucket);
  if (!ref) return Promise.resolve(null);
  var db = window.KM && window.KM.DB;
  if (!db || typeof db.updateRecommendationDecisionLocked !== 'function') return Promise.resolve(null);
  if (!_roAllocationWriteReady_(input)) return Promise.resolve({ ok: false, reason: 'PRODUCTION_ALLOCATION_EDIT_BACKEND_UPDATE_REQUIRED' });
  var month = ref.line.request_month;
  _roSetFieldState_(input, 'is-saving', 'Saving…');
  return _roEnsureDraftToken_(siteRef).then(function (tok) {
    if (!tok) { _roSetFieldState_(input, 'is-invalid', 'Save failed — retry'); return null; }
    var cmd = _roBuildTierEditCommand_(ref.draft.draftId, month, bucket, patch, tok);
    return Promise.resolve(db.updateRecommendationDecisionLocked(cmd)).then(function (res) {
      // F1-7N-FA-3C-R6B2 — interpret BOTH the legacy AND the live flat-V2 edit result shapes (see _roClassifyEditResult_).
      var cls = _roClassifyEditResult_(res);
      var reason = cls.reason;
      if (cls.cleanSaved) {
        if (Object.prototype.hasOwnProperty.call(patch, 'order_qty') && patch.order_qty != null && patch.order_qty !== '') ref.line.order_qty = Number(patch.order_qty);
        if (Object.prototype.hasOwnProperty.call(patch, 'note')) ref.line.note = String(patch.note == null ? '' : patch.note);   // blank persists as ''
        if (cls.draftVersion != null) ref.draft.draftVersion = cls.draftVersion;   // adopt the confirmed advanced version (when supplied)
        ref.draft.expectedToken = cls.nextToken || null;   // adopt the next token if returned; else null → next edit re-fetches
        _roRecordDraftSave_(_roDraftKey_(siteRef));
        _roSetFieldState_(input, 'is-saved', 'Saved'); _roLastAutosaveOutcome = 'SAVED';
      } else if (cls.committedUnverified) {
        // R5C truthful semantics — the row committed but its post-write readback failed. NEVER a clean "Saved". Adopt the
        // value locally (it IS committed; the deterministic id keeps a re-run idempotent) but reconcile via a fresh read.
        if (Object.prototype.hasOwnProperty.call(patch, 'note')) ref.line.note = String(patch.note == null ? '' : patch.note);
        if (Object.prototype.hasOwnProperty.call(patch, 'order_qty') && patch.order_qty != null && patch.order_qty !== '') ref.line.order_qty = Number(patch.order_qty);
        ref.draft.expectedToken = null; _roLastAutosaveOutcome = 'COMMITTED_UNVERIFIED';
        _roSetFieldState_(input, 'is-conflict', 'Saved — verifying…');
        _roLoadCanonicalDraftsForScope_(_roCanonicalScope_());
      } else if (cls.conflict) {
        _roSetFieldState_(input, 'is-conflict', 'Changed elsewhere — press Enter to retry'); _roLastAutosaveOutcome = 'CONFLICT';   // NO silent DB overwrite
        ref.draft.expectedToken = null;                                   // force a fresh token on retry
        _roLoadCanonicalDraftsForScope_(_roCanonicalScope_());            // re-read the current Draft (typed value preserved by the caller)
      } else if (cls.terminal) {
        _roSetFieldState_(input, 'is-invalid', 'Draft conflict — review required'); _roLastAutosaveOutcome = 'BLOCKED';
      } else {
        _roSetFieldState_(input, 'is-invalid', 'Save failed — retry'); _roLastAutosaveOutcome = 'FAILED';
      }
      return { ok: cls.cleanSaved, reason: reason };
    });
  }).catch(function () { _roSetFieldState_(input, 'is-invalid', 'Save failed — retry'); _roLastAutosaveOutcome = 'ERROR'; return null; });
}
// F1-7N-FA-3C-R6B — per-input debounce (avoid one write per keystroke) + immediate flush on blur/Enter. The debounced
// callback always sends the LATEST intended value (the closure reads the input live at fire time).
var _roAutosaveTimers_ = {};
function _roAutosaveKey_(input) { return [_roDraftKey_(input && input.dataset), input && input.dataset && input.dataset.bucket, input && input.dataset && input.dataset.field].join('|'); }
function _roAutosaveDebounce_(input, fn, ms) {
  var k = _roAutosaveKey_(input);
  if (_roAutosaveTimers_[k]) { clearTimeout(_roAutosaveTimers_[k]); }
  _roAutosavePending_[k] = fn;   // R6C — recorded so an unmount can flush a still-pending write (Objective E)
  _roAutosaveTimers_[k] = setTimeout(function () { delete _roAutosaveTimers_[k]; delete _roAutosavePending_[k]; fn(); }, (typeof ms === 'number' ? ms : 600));
}
function _roAutosaveFlush_(input, fn) {
  var k = _roAutosaveKey_(input);
  if (_roAutosaveTimers_[k]) { clearTimeout(_roAutosaveTimers_[k]); delete _roAutosaveTimers_[k]; }
  delete _roAutosavePending_[k];
  fn();
}
// F1-7N-FA-3C-R6C (Objective E) — on navigation/unmount, immediately fire every PENDING debounced autosave so a route
// change never silently drops a pending Note write. Each stored callback reads the input live + goes through the SAME
// serialized writer + optimistic token, so a failed edit is never shown as Saved and no duplicate write is created. This
// is fire-and-forget (navigation is never blocked). `_roAutosavePending_` maps the timer key → its callback.
var _roAutosavePending_ = {};
function _roFlushPendingAutosaveOnUnmount_() {
  var keys = Object.keys(_roAutosaveTimers_ || {});
  keys.forEach(function (k) {
    var t = _roAutosaveTimers_[k]; if (t) { try { clearTimeout(t); } catch (e) {} }
    delete _roAutosaveTimers_[k];
    var fn = _roAutosavePending_[k]; delete _roAutosavePending_[k];
    if (typeof fn === 'function') { try { fn(); } catch (e2) {} }
  });
}
if (typeof window !== 'undefined') {
  window._roBuildOrderQtyEditCommand_ = _roBuildOrderQtyEditCommand_;
  window._roV2IsFlatDraft_ = _roV2IsFlatDraft_;                     // F1-7N-FA-3C-R2b-3 — flat-DTO normalization seam
  window._roV2NormalizeFlatDraft_ = _roV2NormalizeFlatDraft_;
  window._roV2BuildSendLinesFromFlat_ = _roV2BuildSendLinesFromFlat_;
  window._roRowOrderQtyDisplay_ = _roRowOrderQtyDisplay_;
  window._roLoadCanonicalDraftsForScope_ = _roLoadCanonicalDraftsForScope_;
  window._roHydratePersistedDraftsForLoadedScopes_ = _roHydratePersistedDraftsForLoadedScopes_;   // F1-7N-FA-3C-R6B reload hydration
  window._roScopesFromLoadedData_ = _roScopesFromLoadedData_;
  window._roDraftUiState_ = _roDraftUiState_;   // F1-7N-FA-3C-R6B1 per-SKU allocation state
  window.__roDebug = _roDebugSnapshot_;          // F1-7N-FA-3C-R6B1 read-only observability (no secrets/token)
  window._roBuildTierEditCommand_ = _roBuildTierEditCommand_;
  window._roSaveTierEditToCanonicalDraft_ = _roSaveTierEditToCanonicalDraft_;
  window._roCreateCanonicalDraftFromEdit_ = _roCreateCanonicalDraftFromEdit_;   // F1-7N-FB-3C §B
  window._roFindRowBySku_ = _roFindRowBySku_;
  window._roClassifyEditResult_ = _roClassifyEditResult_;   // F1-7N-FA-3C-R6B2 — shape-agnostic edit-result classifier
  window._roSiteConfirmRequired = _roSiteConfirmRequired;   // F1-7N-FA-3C-R6E-P0 — Site Confirm requirement (flag mirror)
  window._roRowNoteDisplay_ = _roRowNoteDisplay_;
  window._roSaveOrderQtyToCanonicalDraft_ = _roSaveOrderQtyToCanonicalDraft_;
  window._roIsCanonicalDraftSku_ = _roIsCanonicalDraftSku_;
  window._roIsNoDraftSku_ = _roIsNoDraftSku_;
  window._roClearAiPlanResult_ = _roClearAiPlanResult_;   // F1-7N-FA-3C-PRE3-R2 — dismiss button + scope-change/new-run clear
}

// ============================================================
// F1-4B-FM6-R4E3 — AI Plan → canonical resumable draft job → DB read-back → editable Order Allocation.
// The AI Plan action drives ONE logical scope job through the EXISTING R4E2-B2 backend (start → poll continue to
// terminal → ONE getActive), then renders Order Allocation from the PERSISTED drafts (execution authority). There is
// NO browser per-SKU fan-out (the backend job slices SKUs; the browser issues 1 start + N bounded continues + 1
// getActive), NO second job/persister/edit-writer, NO gap/factory/shipment recompute. Order Qty edits still flow
// through the R4E3-PRE locked decision writer. KMREC stays display-only. Send Request is NOT touched (R4E4/R4E5).
// ============================================================
var _roAiPlanBusy = false;          // one logical AI Plan job driven at a time (§3 — no duplicate start / no fan-out)
var _roAiPlanRunId = null;          // active backend runId (echoed to continue/cancel; the job state is single + global)
var _roAiPlanTotal = 0;             // snapshot SKU total for restrained "N / M" progress
var _roAiPlanCancelRequested = false;
var _roAiPlanBatch_ = null;
var _roExistingAiPlan_ = null;

function _roShowExistingAiPlan_(d, appendOnly) {
  _roExistingAiPlan_ = d;
  if (!appendOnly) _roAiSupportNotice_('warn', '有尚未完成的 AI Plan', [d.scope.company,d.scope.country,d.scope.marketplace].join(' / ') + '：已處理 ' + d.cursor + ' / ' + d.total + '。既有草稿保留；請先續跑此工作，再執行 All。');
  var el = typeof document.getElementById === 'function' ? document.getElementById('ro-ai-support-notice') : null;
  if (el && typeof document.createElement === 'function') {
    var button = document.createElement('button'); button.type = 'button'; button.className = 'btn btn-secondary'; button.textContent = '續跑既有 AI Plan';
    if (typeof button.setAttribute === 'function') button.setAttribute('data-ai-plan-hint-run', String(d.runId || ''));
    button.addEventListener('click', function () { _roResumeExistingAiPlan_(); }); el.appendChild(button);
  }
}
function _roResumeExistingAiPlan_() {
  var d = _roExistingAiPlan_;
  if (!d || _roAiPlanBusy || _roAiPlanBatch_) return;
  if (!window.confirm('續跑 ' + [d.scope.company,d.scope.country,d.scope.marketplace].join(' / ') + ' 的既有工作，不建立新工作、不執行 Send。是否繼續？')) return;
  window._roAiPlanScope = d.scope;
  return _roRunAiPlanJob_(d.scope, { resumeRunId: d.runId });
}
async function _roInspectAiPlanJob_() {
  if (_roAiPlanBusy || _roAiPlanBatch_) return;
  var db = window.KM && window.KM.DB;
  if (!db || typeof db.getRequestOrderDraftJobStatus !== 'function') return;
  try {
    var res = await db.getRequestOrderDraftJobStatus(null), d = res && res.data;
    if (_roAiPlanBusy || _roAiPlanBatch_) return;
    if (!res || !res.success || !d || !d.scope || !d.scope.company || !d.scope.country || !d.scope.marketplace || !d.runId) throw new Error('JOB_STATUS_UNCONFIRMED');
    if (d.status === 'RUNNING' && Number.isInteger(d.cursor) && Number.isInteger(d.total)) { _roClearAiPlanResult_(); _roShowExistingAiPlan_(d); return; }
    var disp = _roAiPlanContinueDisposition_(res);
    window._roAiPlanScope = d.scope;
    if (disp.action === 'DONE') { disp.runId = d.runId; return _roAiPlanFinishDone_(d.scope, disp, { manual: true, token: ++_roAiPlanManualToken }); }
    _roSetAiPlanResult_(disp.action === 'CANCELLED' ? 'CANCELLED' : 'FAILED', disp, d.scope);
  } catch (e) { _roAiSupportNotice_('warn', '工作狀態待確認', '無法確認工作狀態，既有草稿保留；未建立或重跑任何工作。'); }
}

// All coordinates existing scope jobs; it owns no quantities and stops before advancing without confirmed readback.
function _roAiPlanBatchRead_(scope, state, binding, requireReady) {
  var db = window.KM && window.KM.DB;
  if (!db || typeof db.getOrderPlanningGap !== 'function') return Promise.reject(new Error('READINESS_API_UNAVAILABLE'));
  function unchanged() {
    if (state.cancelled) throw new Error('BATCH_CANCELLED');
    if (_opGapRun_.gen !== state.generation || (_opGapRunAffects_(scope) && /^(RUNNING|CHECKING|FAILED|CANCELLED)$/.test(_opGapRun_.phase))) throw new Error('GAP_GENERATION_CHANGED');
  }
  unchanged();
  return Promise.resolve(db.getOrderPlanningGap(scope)).then(function (res) {
    unchanged();
    if (!res || res.success !== true) throw new Error('READINESS_READ_FAILED');
    var g = _opGapReadinessOf_(res);
    if (!g.valid || !g.ready) throw new Error(g.code || g.state || 'ORDER_PLANNING_GAP_NOT_READY');
    if (!g.readyRows) { if (requireReady) throw new Error('GAP_GENERATION_CHANGED'); return null; }
    if (g.state !== 'DONE' || !g.runId || !g.cycle) throw new Error('READINESS_IDENTITY_MISSING');
    if (binding && (g.runId !== binding.runId || g.cycle !== binding.cycle)) throw new Error('GAP_GENERATION_CHANGED');
    return { scope: scope, runId: g.runId, cycle: g.cycle };
  });
}
async function _roAiPlanPreservedSubmitted_(outcome, entry) {
  var count = outcome.counts.blockedConflict, reasons = outcome.reasonCounts || {};
  var samples = outcome.reasonSamples && outcome.reasonSamples.EXPLICIT_NEW_REQUEST_REQUIRED;
  if (!count || reasons.EXPLICIT_NEW_REQUEST_REQUIRED !== count || !Array.isArray(samples) || samples.length !== count) return 0;
  var skus = samples.map(function (s) { return typeof s === 'string' ? s.trim().toUpperCase() : ''; });
  if (skus.some(function (s, i) { return !s || skus.indexOf(s) !== i; })) return 0;
  var db = window.KM && window.KM.DB;
  if (!db || typeof db.getActiveRequestOrderDrafts !== 'function') return 0;
  var res = await db.getActiveRequestOrderDrafts({ company: entry.scope.company, country: entry.scope.country,
    marketplace: entry.scope.marketplace, planningCycle: entry.cycle });
  var d = res && res.success === true && res.data, g = d && d.gap_readiness, lin = g && g.lineage;
  if (!d || d.status !== 'SCOPE_READBACK' || !_roAiPlanScopeMatches_(d.scope, entry.scope) ||
      !Array.isArray(d.conflicts) || d.conflicts.length || !Array.isArray(d.drafts) || d.total !== d.drafts.length ||
      !g || g.contract !== 'GAP_READINESS_V1' || g.product !== 'ORDER_PLANNING' || g.ready !== true ||
      g.state !== 'DONE' || g.job_status !== 'DONE' || g.run_id !== entry.runId || g.cycle_key !== entry.cycle ||
      !lin || !Number.isInteger(lin.checked) || lin.checked <= 0 || lin.matching !== lin.checked || lin.mismatched !== 0 ||
      !Array.isArray(d.submittedSkus) || !Array.isArray(d.historicalSubmittedSkus)) return 0;
  function normalized(a) { return a.map(function (s) { return String(s).trim().toUpperCase(); }); }
  var submitted = normalized(d.submittedSkus), history = normalized(d.historicalSubmittedSkus);
  if (d.drafts.some(function (draft) { return !draft || !draft.scope || !_roAiPlanScopeMatches_(draft.scope, entry.scope) || draft.planningCycle !== entry.cycle; })) return 0;
  return skus.every(function (sku) {
    return submitted.indexOf(sku) !== -1 && history.indexOf(sku) !== -1 && !d.drafts.some(function (draft) {
      return String(draft.scope.sku || '').trim().toUpperCase() === sku;
    });
  }) ? count : 0;
}
async function _roRunAiPlanBatch_(selection) {
  if (_roAiPlanBatch_ || _roAiPlanBusy) return _roAiSupportNotice_('warn', 'All AI Plan', 'Another AI Plan is still running. Nothing new was started.');
  var seen = {}, scopes = [], invalid = false;
  (selection.scopes || []).forEach(function (s) {
    if (!s || !s.company || !s.country || !s.marketplace) { invalid = true; return; }
    if (selection.country && s.country !== selection.country) { invalid = true; return; }
    var key = _roScopeKey3_(s);
    if (!seen[key]) { seen[key] = true; scopes.push({ company: s.company, country: s.country, marketplace: s.marketplace }); }
  });
  if (invalid || !scopes.length) return _roAiSupportNotice_('bad', 'All AI Plan', 'No unambiguous scopes were selected. Nothing was written.');
  if (!window.confirm('將依序更新 ' + scopes.length + ' 個站點的 AI Plan 草稿。需人工確認或結果未確認時會停止；重新整理後不會繼續後續站點。已儲存草稿保留，不會送出訂單。是否繼續？')) return;
  var state = { cancelled: false, generation: _opGapRun_.gen, index: 0, total: scopes.length, completed: 0, skipped: 0, preservedSubmitted: 0, counts: {}, reasonCounts: {} };
  _roAiPlanBatch_ = state;
  var active = null;
  try {
    var db = window.KM && window.KM.DB;
    if (!db || typeof db.getRequestOrderDraftJobStatus !== 'function') throw new Error('JOB_STATUS_UNAVAILABLE');
    var status = await db.getRequestOrderDraftJobStatus(null), existing = status && status.data;
    if (state.cancelled) throw new Error('BATCH_CANCELLED');
    if (!status || status.success !== true || !existing || !/^(NONE|DONE|FAILED|CANCELLED|RUNNING)$/.test(existing.status || '')) throw new Error('JOB_STATUS_UNCONFIRMED');
    if (existing.status === 'RUNNING') {
      if (!existing.runId || !existing.scope || !existing.scope.company || !existing.scope.country || !existing.scope.marketplace || !Number.isInteger(existing.cursor) || !Number.isInteger(existing.total)) throw new Error('JOB_STATUS_UNCONFIRMED');
      _roShowExistingAiPlan_(existing);
      return { action: 'STOPPED', completed: 0, code: 'ANOTHER_JOB_RUNNING' };
    }
    var eligible = [], binding = null;
    for (var i = 0; i < scopes.length; i++) {
      active = scopes[i]; state.index = i + 1;
      _roAiPlanSetProgress_('Checking calculated results', true);
      var entry = await _roAiPlanBatchRead_(active, state, binding);
      if (!entry) { state.skipped++; continue; }
      binding = binding || entry; eligible.push(entry);
    }
    for (var j = 0; j < eligible.length; j++) {
      active = eligible[j].scope; state.index = j + 1; state.total = eligible.length;
      await _roAiPlanBatchRead_(active, state, eligible[j], true);
      if (state.cancelled) throw new Error('BATCH_CANCELLED');
      window._roAiPlanScope = active;
      var outcome = await _roRunAiPlanJob_(active, { batch: true });
      if (state.cancelled) throw new Error('BATCH_CANCELLED');
      if (outcome && outcome.action === 'DONE' && !outcome.readback) throw new Error(outcome.readbackCode || 'DRAFT_READBACK_UNCONFIRMED');
      if (!outcome || outcome.action !== 'DONE' || !outcome.counts) throw new Error(outcome && (outcome.code || outcome.action) || 'RESULT_UNCONFIRMED');
      if (!['created', 'reused', 'regenerated', 'needsConfirmation', 'blockedConflict', 'notReady', 'committedUnverified', 'failed'].every(function (k) { return Number.isInteger(outcome.counts[k]) && outcome.counts[k] >= 0; })) throw new Error('RESULT_COUNTS_UNCONFIRMED');
      Object.keys(outcome.counts).forEach(function (k) { state.counts[k] = (state.counts[k] || 0) + (Number(outcome.counts[k]) || 0); });
      Object.keys(outcome.reasonCounts || {}).forEach(function (k) { var n = outcome.reasonCounts[k]; if (Number.isInteger(n) && n >= 0) state.reasonCounts[k] = (state.reasonCounts[k] || 0) + n; });
      state.completed++;
      var preserved = outcome.counts.blockedConflict > 0 ? await _roAiPlanPreservedSubmitted_(outcome, eligible[j]) : 0;
      if (state.cancelled) throw new Error('BATCH_CANCELLED');
      state.preservedSubmitted += preserved;
      var noAction = outcome.reasonCounts && outcome.reasonCounts.NO_ACTION;
      var reallocate = outcome.reasonCounts && outcome.reasonCounts.REALLOCATE;
      var nonOrderReasons = outcome.reasonCounts && typeof outcome.reasonCounts === 'object' && !Array.isArray(outcome.reasonCounts);
      var onlyNonOrder = nonOrderReasons && Object.keys(outcome.reasonCounts).every(function (k) {
        var n = outcome.reasonCounts[k];
        return Number.isInteger(n) && n >= 0 && (k === 'NO_ACTION' || k === 'REALLOCATE' ||
          (k === 'EXPLICIT_NEW_REQUEST_REQUIRED' && preserved === n) || n === 0);
      }) && (noAction === undefined || (Number.isInteger(noAction) && noAction >= 0)) &&
        (reallocate === undefined || (Number.isInteger(reallocate) && reallocate >= 0)) &&
        (noAction || 0) + (reallocate || 0) === outcome.counts.notReady;
      if (['failed', 'committedUnverified', 'needsConfirmation'].some(function (k) { return outcome.counts[k] > 0; }) || outcome.counts.blockedConflict !== preserved || !onlyNonOrder && (outcome.counts.notReady > 0 || preserved > 0)) throw new Error('REVIEW_REQUIRED');
    }
    _roAiSupportNotice_(state.preservedSubmitted ? 'warn' : 'ok', 'All AI Plan', '已完成 ' + state.completed + ' 個站點；略過 ' + state.skipped + ' 個沒有 READY 結果的站點。' + (state.completed ? _roAiPlanDoneMsg_(state.counts, state.reasonCounts) : '') + (state.preservedSubmitted ? ' ' + state.preservedSubmitted + ' 筆已提交項目保留、略過自動重建，仍需人工覆核；未建立後續 Request。' : '') + ' 未執行 Send。');
    return { action: 'DONE', completed: state.completed, skipped: state.skipped, counts: state.counts, preservedSubmitted: state.preservedSubmitted, requiresReview: state.preservedSubmitted > 0 };
  } catch (e) {
    var code = String(e && e.message || e), label = active ? [active.company, active.country, active.marketplace].join(' / ') : '';
    var detail = code === 'REVIEW_REQUIRED' && outcome ? ' ' + _roAiPlanDoneMsg_(outcome.counts, outcome.reasonCounts) : /^DRAFT_READBACK_/.test(code) ? ' ' + _roAiPlanFailMsg_(code) : '';
    _roAiSupportNotice_('warn', 'All AI Plan 已停止', '已完成 ' + state.completed + ' 個站點；' + label + '：' + code + '。' + detail + '後續站點未執行；已儲存的草稿保留，請先核對後再重試。未執行 Send。');
    if (code === 'AI_PLAN_CONTINUE_UNCONFIRMED' && _roExistingAiPlan_) _roShowExistingAiPlan_(_roExistingAiPlan_, true);
    return { action: 'STOPPED', completed: state.completed, code: code };
  } finally {
    _roAiPlanBatch_ = null; _roAiPlanResetUi_();
  }
}
var _RO_AI_PLAN_CONTINUE_DELAY_MS = 350;   // one continuation at a time (never a per-SKU burst)
var _RO_AI_PLAN_BUSY_RETRY_MS = 900;       // §3 respect a live lease held by another continuation → wait, retry
// F1-7N-FA-3C-R5D — MANUAL-ONLY result authority. The AI Plan Result popup belongs ONLY to an explicit current-session
// USER click (handleRequestOrderAiPlan → _roRunAiPlanJob_). A SYSTEM_RESUME/BACKGROUND drive (_roResumeAiPlanJobOnMount_)
// and any non-manual driver run silently — no popup, no toast, no restored result. `_roAiPlanManualToken` is a monotonic
// per-manual-run id so a late response from a superseded/older run can never overwrite a newer manual result.
var _roAiPlanManualToken = 0;              // ++ only on an explicit manual run; a run captures its own token
var _roAiPlanKeydownBound = false;         // Escape-to-close is bound once (repeated mount/unmount never duplicates it)
function _roAiPlanShouldShowResult_(ctx) { return !!(ctx && ctx.manual === true && ctx.token === _roAiPlanManualToken); }

// --- PURE dispositions (testable; consume the KM.DB adapter envelope) ---------------------------------------
// START disposition: RUN (fresh or resumed same-scope) | BUSY (another scope's single-slot job) | FAIL (truthful code).
function _roAiPlanStartDisposition_(res) {
  if (!res || !res.success) return { action: 'FAIL', code: (res && res.error && res.error.code) || 'AI_PLAN_START_FAILED' };
  var d = res.data || {};
  if (d.alreadyRunning && d.busy) return { action: 'BUSY', code: 'ANOTHER_JOB_RUNNING' };   // different scope owns the one slot
  if (d.status !== 'RUNNING' || typeof d.runId !== 'string' || !d.runId || !Number.isInteger(d.total) || d.total <= 0) return { action: 'FAIL', code: 'AI_PLAN_START_UNCONFIRMED' };
  // AZR-B: a resumed job starts its progress at the CONFIRMED cursor, never 0 / total.
  return { action: 'RUN', runId: d.runId || null, total: d.total || 0, resumed: !!d.alreadyRunning,
    done: (Number.isInteger(d.cursor) && d.cursor >= 0 && d.cursor <= d.total) ? d.cursor : 0 };
}
// CONTINUE disposition: DONE | FAILED (fail closed — never treated as success) | CANCELLED | BUSY | MORE | NONE.
function _roAiPlanContinueDisposition_(res) {
  if (!res || !res.success) return { action: 'FAIL', code: (res && res.error && res.error.code) || 'AI_PLAN_CONTINUE_FAILED' };
  var d = res.data || {};
  if (d.busy) return { action: 'BUSY' };
  if (d.status === 'DONE') {
    var keys = ['created','reused','regenerated','needsConfirmation','blockedConflict','notReady','committedUnverified','failed'];
    if (!Number.isInteger(d.cursor) || !Number.isInteger(d.total) || d.total < 0 || d.cursor !== d.total || d.hasMore === true ||
        !d.counts || !keys.every(function (k) { return Number.isInteger(d.counts[k]) && d.counts[k] >= 0; }) ||
        keys.reduce(function (n, k) { return n + d.counts[k]; }, 0) !== d.cursor) return { action: 'FAIL', code: 'AI_PLAN_RESULT_UNCONFIRMED' };
    return { action: 'DONE', done: d.cursor, total: d.total, counts: d.counts, reasonCounts: d.reasonCounts || null, reasonSamples: d.reasonSamples || null };
  }
  if (d.status === 'FAILED') return { action: 'FAILED', code: d.lastError || 'FAILED', done: d.cursor, total: d.total, counts: d.counts || null, reasonCounts: d.reasonCounts || null, reasonSamples: d.reasonSamples || null };   // GAP_GENERATION_CHANGED, etc.
  if (d.status === 'CANCELLED') return { action: 'CANCELLED', done: d.cursor, total: d.total, counts: d.counts || null, reasonCounts: d.reasonCounts || null, reasonSamples: d.reasonSamples || null };
  if (d.status === 'NONE') return { action: 'NONE' };
  if (d.status === 'RUNNING' && Number.isInteger(d.cursor) && Number.isInteger(d.total) && d.cursor >= 0 && d.cursor < d.total) return { action: 'MORE', done: d.cursor, total: d.total };
  return { action: 'FAIL', code: 'AI_PLAN_RESULT_UNCONFIRMED' };
}
// PURE truthful terminal-count message (§ observability, F1-7N-FA-3C-PRE3-R1). Consumes the job's canonical terminal
// `counts` bucket ({created,reused,regenerated,needsConfirmation,blockedConflict,notReady,failed}) and NEVER reports a
// blanket success: success is created+reused+regenerated. When that is 0 it states 0 drafts were created and that
// Order Allocation was not updated; a partial run surfaces both the successful and the unsuccessful buckets. A null
// counts (older backend that does not expose counts) falls back to the prior neutral completion message.
function _roAiPlanDoneMsg_(counts, reasons) {
  if (!counts) return 'AI Plan 的結果計數尚未確認，請讀取工作狀態與既有草稿；不是 0 筆，也不代表全部完成。';
  function n(v) { return (typeof v === 'number' && isFinite(v) && v > 0) ? v : 0; }
  var created = n(counts.created), reused = n(counts.reused), regenerated = n(counts.regenerated);
  var needsConfirmation = n(counts.needsConfirmation), blockedConflict = n(counts.blockedConflict);
  var notReady = n(counts.notReady), failed = n(counts.failed);
  var noAction = Math.min(notReady, n(reasons && reasons.NO_ACTION)), unverified = n(counts.committedUnverified);
  notReady -= noAction;
  var reallocate = Math.min(notReady, n(reasons && reasons.REALLOCATE));
  notReady -= reallocate;
  var success = created + reused + regenerated;
  var parts = [created + ' created'];
  if (reused) parts.push(reused + ' reused');
  if (regenerated) parts.push(regenerated + ' regenerated');
  if (needsConfirmation) parts.push(needsConfirmation + ' need confirmation');
  if (blockedConflict) parts.push(blockedConflict + ' blocked');
  if (notReady) parts.push(notReady + ' not ready');
  if (noAction) parts.push(noAction + ' 不需新增訂單');
  if (reallocate) parts.push(reallocate + ' 僅需庫存調撥（未建立調撥單）');
  if (unverified) parts.push(unverified + ' committed but unverified');
  if (failed) parts.push(failed + ' failed');
  if (n(reasons && reasons.WRITE_OUTCOME_UNKNOWN)) parts.push('寫入結果未確認，需核對草稿');
  var summary = parts.join(', ');
  if (success === 0 && noAction + reallocate > 0 && needsConfirmation + blockedConflict + notReady + failed + unverified === 0) return 'AI Plan completed: ' + summary + '. No new draft was needed.';
  if (success === 0) return 'AI Plan completed but created 0 drafts (' + summary + '). Review existing drafts before retrying.';
  if (needsConfirmation + blockedConflict + notReady + failed + unverified > 0) return 'AI Plan completed with issues: ' + summary + '. Review Order Allocation.';
  return 'AI Plan completed: ' + summary + '. Order Allocation has been updated.';
}
// PURE truthful terminal message (never converts a backend failure into a success — §4).
function _roAiPlanFailMsg_(code) {
  var c = String(code == null ? '' : code);
  if (c === 'WRITE_OUTCOME_UNKNOWN') return '寫入結果未確認。已存草稿保留，請先核對，不要直接重送或 Send。';
  if (c === 'DRAFT_READ_UNAVAILABLE') return '草稿來源讀取失敗，本筆尚未開始寫入。既有草稿保留。';
  if (/^DRAFT_READBACK_/.test(c)) return '工作已完成，但已儲存草稿的讀回尚未確認。草稿保留，未重送 AI Plan；請先唯讀核對草稿，不要直接重按 All。';
  if (/GAP_GENERATION_CHANGED/.test(c)) return 'Order Planning data changed during AI Plan. Recalculate the gap and review any drafts already saved before running AI Plan again.';
  if (/ORDER_PLANNING_GAP_NOT_READY/.test(c)) return 'The Order Planning gap is not ready yet. Recalculate it first, then run AI Plan.';
  if (/REQUEST_ORDER_DRAFT_EMPTY_SCOPE/.test(c)) return 'No eligible SKUs for AI Plan in this scope.';
  if (/REQUEST_ORDER_DRAFT_JOB_STATE_LIMIT/.test(c)) return 'This scope is too large for one AI Plan run. Narrow the scope, then try again.';
  if (/ANOTHER_JOB_RUNNING/.test(c)) return 'Another AI Plan is still running. Please wait for it to finish.';
  if (/LOCK_UNAVAILABLE/.test(c)) return 'AI Plan is briefly busy. Please try again in a moment.';
  return 'AI Plan could not be completed (' + (c || 'unknown') + '). Review any drafts already saved before retrying.';
}
// PURE scope equality (company/country/marketplace) — used to decide §16 resume ownership.
function _roAiPlanScopeMatches_(a, b) {
  if (!a || !b) return false;
  function n(v) { return String(v == null ? '' : v).trim().toUpperCase(); }
  return n(a.company) === n(b.company) && n(a.country) === n(b.country) && n(a.marketplace) === n(b.marketplace);
}

// --- restrained progress UI (§5) — the AI Support trigger shows the running state; a contextual Cancel appears only
// while active and is hidden on terminal. No permanent debug Cancel is added to the toolbar. -------------------
function _roAiPlanTrigger_() { return (typeof document !== 'undefined' && document.getElementById) ? document.getElementById('roAiSupportTrigger') : null; }
function _roAiPlanCancelBtn_() { return (typeof document !== 'undefined' && document.getElementById) ? document.getElementById('ro-ai-plan-cancel-btn') : null; }
function _roAiPlanSetProgress_(text, running) {
  if (typeof _roAiPlanBatch_ !== 'undefined' && _roAiPlanBatch_) text = 'All ' + _roAiPlanBatch_.index + '/' + _roAiPlanBatch_.total + ' · ' + text;
  var t = _roAiPlanTrigger_();
  if (t) { if (running) { if (t.dataset && t.dataset.idleLabel == null) t.dataset.idleLabel = t.textContent; t.textContent = '✦ ' + text; t.setAttribute('aria-busy', 'true'); } }
  var c = _roAiPlanCancelBtn_(); if (c) { c.style.display = running ? '' : 'none'; if (running) c.disabled = false; }
}
function _roAiPlanResetUi_() {
  _roAiPlanBusy = false; _roAiPlanRunId = null; _roAiPlanTotal = 0; _roAiPlanCancelRequested = false;
  var t = _roAiPlanTrigger_();
  if (t) { var idle = (t.dataset && t.dataset.idleLabel) ? t.dataset.idleLabel : '✦ AI Support'; t.textContent = idle; t.removeAttribute('aria-busy'); if (t.dataset) delete t.dataset.idleLabel; }
  var c = _roAiPlanCancelBtn_(); if (c) { c.style.display = 'none'; c.disabled = false; }
}

// --- PERSISTENT AI Plan result panel (F1-7N-FA-3C-PRE3-R2) — a transient toast was not reliably seen; keep a durable
// truthful terminal summary (counts + bounded reason distribution) near AI Support until the next run or scope change.
var _roAiPlanResult = null;   // { kind, processed, total, counts, reasonCounts, reasonSamples, code, scopeKey }
function _roAiPlanScopeKey_(scope) {
  function n(v) { return String(v == null ? '' : v).trim().toUpperCase(); }
  return scope ? (n(scope.company) + '||' + n(scope.country) + '||' + n(scope.marketplace)) : '';
}
function _roAiPlanNum_(v) { return (typeof v === 'number' && isFinite(v) && v > 0) ? v : 0; }
// PURE — a stored result is shown ONLY for the currently-displayed AI Plan scope (so a scope change hides a stale result).
function _roAiPlanResultVisibleFor_(result, scope) {
  return !!(result && result.scopeKey && result.scopeKey === _roAiPlanScopeKey_(scope));
}
function _roClearAiPlanResult_() { _roAiPlanResult = null; _roRenderAiPlanResult_(); }
function _roSetAiPlanResult_(kind, disp, scope) {
  var c = (disp && disp.counts) || {};
  _roAiPlanResult = {
    kind: kind,
    processed: (disp && typeof disp.done === 'number') ? disp.done : ((disp && disp.total) || 0),
    total: (disp && disp.total) || 0,
    counts: { created: _roAiPlanNum_(c.created), reused: _roAiPlanNum_(c.reused), regenerated: _roAiPlanNum_(c.regenerated),
      needsConfirmation: _roAiPlanNum_(c.needsConfirmation), blockedConflict: _roAiPlanNum_(c.blockedConflict),
      notReady: _roAiPlanNum_(c.notReady), committedUnverified: _roAiPlanNum_(c.committedUnverified), failed: _roAiPlanNum_(c.failed) },
    countsKnown: !!(disp && disp.counts && ['created','reused','regenerated','needsConfirmation','blockedConflict','notReady','committedUnverified','failed'].every(function (k) { return Number.isInteger(c[k]) && c[k] >= 0; })),
    reasonCounts: (disp && disp.reasonCounts && typeof disp.reasonCounts === 'object') ? disp.reasonCounts : {},
    reasonSamples: (disp && disp.reasonSamples && typeof disp.reasonSamples === 'object') ? disp.reasonSamples : {},
    code: (disp && disp.code) || null,
    runId: (disp && disp.runId) ? String(disp.runId) : null,   // AZR-R1: the verified run this result belongs to
    scopeKey: _roAiPlanScopeKey_(scope),
    // R11 §2.2 - the job's DONE is the BACKEND fact; whether the page could read the saved drafts back is a second fact.
    // PENDING until the getActive read-back answers, then OK / FAILED / SUPERSEDED. Only DONE carries a read-back.
    readback: (kind === 'DONE') ? 'PENDING' : null,
    scope: scope ? { company: scope.company, country: scope.country, marketplace: scope.marketplace } : null
  };
  _roRenderAiPlanResult_();
}
function _roAiPlanResultEl_() {
  if (typeof document === 'undefined' || !document.getElementById) return null;
  var el = document.getElementById('ro-ai-plan-result');
  if (!el) {   // F1-7N-FA-3C-R5D — create-if-missing as a FIXED bottom-right toast on <body> (position:fixed → NO page
    // reflow / layout shift; independent of the Order Planning table). Single id → repeated mount never duplicates it.
    var host = (document.body || (document.getElementById('roAiSupportMenu') && document.getElementById('roAiSupportMenu').parentNode));
    if (host) { el = document.createElement('div'); el.id = 'ro-ai-plan-result'; el.className = 'ro-ai-plan-result'; el.setAttribute('aria-live', 'polite'); el.hidden = true; host.appendChild(el); }
  }
  // Escape-to-close, bound ONCE on document (repeated mount/unmount never duplicates the listener).
  if (!_roAiPlanKeydownBound && typeof document.addEventListener === 'function') {
    _roAiPlanKeydownBound = true;
    document.addEventListener('keydown', function (e) {
      var key = e && (e.key || e.keyCode);
      if (key === 'Escape' || key === 'Esc' || key === 27) {
        var node = document.getElementById('ro-ai-plan-result');
        if (node && !node.hidden) { _roClearAiPlanResult_(); }
      }
    });
  }
  return el || null;
}
// F1-7N-FA-3C-R5D — user-facing reason mapping (never show a raw technical token as the PRIMARY message).
var _RO_AI_PLAN_REASON_LABELS_ = { NON_ACTIONABLE_ZERO_RECOMMENDATION: 'No order needed — all recommended quantities are 0.' };
function _roAiPlanReasonLabel_(code) { return _RO_AI_PLAN_REASON_LABELS_[String(code)] || null; }
// PURE severity (R5D). error: Failed>0 OR committedUnverified>0 (reconciliation). warn: needsConfirmation>0 OR blocked>0.
// ok: any successful draft. info (neutral): only "No order needed" (zero-recommendation is NOT an error). Never color the
// whole result an error merely because No order needed > 0.
function _roAiPlanSeverity_(c) {
  c = c || {};
  function n(v) { return (typeof v === 'number' && isFinite(v) && v > 0) ? v : 0; }
  var success = n(c.created) + n(c.reused) + n(c.regenerated);
  if (n(c.failed) > 0 || n(c.committedUnverified) > 0) return 'bad';
  if (n(c.needsConfirmation) > 0 || n(c.blockedConflict) > 0) return 'warn';
  if (success > 0) return 'ok';
  if (n(c.notReady) > 0) return 'info';
  return 'ok';
}
function _roRenderAiPlanResult_() {
  var el = _roAiPlanResultEl_(); if (!el) return;
  var r = _roAiPlanResult, scope = (typeof _roCanonicalScope_ === 'function') ? _roCanonicalScope_() : null;
  if (!_roAiPlanResultVisibleFor_(r, scope)) { el.hidden = true; el.innerHTML = ''; return; }
  var c = r.counts, success = c.created + c.reused + c.regenerated, total = r.total || r.processed || 0;
  var tone = _roAiPlanSeverity_(c);
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (ch) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]; }); };
  // NOT_READY also includes stale/missing inputs, not only a zero recommendation.
  // AZR-B: "no order needed" (explicit NO_ACTION) is counted apart from genuinely not-ready rows.
  var noAction = Math.min(c.notReady, _roAiPlanNum_(r.reasonCounts && r.reasonCounts.NO_ACTION)), notReadyOnly = c.notReady - noAction;
  var reallocate = Math.min(notReadyOnly, _roAiPlanNum_(r.reasonCounts && r.reasonCounts.REALLOCATE));
  notReadyOnly -= reallocate;
  var rows = [['Processed', r.processed], ['Created', c.created], ['Reused', c.reused], ['Regenerated', c.regenerated],
    ['Needs confirmation', c.needsConfirmation], ['Blocked', c.blockedConflict], ['Not ready', notReadyOnly], ['不需新增訂單', noAction], ['Failed', c.failed]];
  if (reallocate > 0) rows.splice(rows.length - 1, 0, ['僅需庫存調撥', reallocate]);
  var html = '<div class="ro-ai-plan-result__head"><span>AI Plan Result</span>' +
    '<button type="button" class="ro-ai-plan-result__x" onclick="_roClearAiPlanResult_()" aria-label="Close AI Plan result">×</button></div>';
  html += '<div class="ro-ai-plan-result__grid">';
  rows.forEach(function (kv) { html += '<span class="k">' + esc(kv[0]) + '</span><span class="v">' + esc(r.countsKnown === false ? '待確認' : kv[1]) + '</span>'; });
  html += '</div>';
  // primary human message (never a raw token). Error case names reconciliation explicitly.
  var primary = '';
  if (r.countsKnown === false) { tone = 'warn'; primary = '結果計數尚未確認，不代表 0 筆。已儲存的草稿保留，請先讀取工作狀態，不要重複建立工作。'; }
  else if (tone === 'bad') { primary = _roAiPlanNum_(r.reasonCounts && r.reasonCounts.WRITE_OUTCOME_UNKNOWN) > 0 ? '寫入結果未確認。已存草稿保留，核對前不可重送或 Send。' : (c.committedUnverified > 0) ? ('Reconciliation required — ' + c.committedUnverified + ' draft(s) committed but unverified.') : (c.failed + ' failed. Review drafts already saved before retrying.'); }
  else if (notReadyOnly > 0) { primary = notReadyOnly + ' SKU(s) were not ready. Review the result details.'; }
  else if (reallocate > 0) { primary = reallocate + ' 個 SKU 僅需庫存調撥，不需新增採購；本次未建立調撥單。' + (noAction > 0 ? ' 另有 ' + noAction + ' 個 SKU 不需新增訂單。' : ''); }
  else if (noAction > 0) { primary = noAction + ' 個 SKU 不需新增訂單（建議量為 0）。'; }
  // R11 §2.2 - THE OVERALL RESULT IS NOT THE JOB STATUS. A DONE job whose saved drafts could not be read back is shown as
  // "drafts not confirmed": the job's DONE and its reported counts stay visible as facts, the tone is an alert, and the only
  // action offered is a READ (getActive) the operator presses - never a job re-run or a resend.
  var overall = (typeof _roAiPlanOverall_ === 'function') ? _roAiPlanOverall_(r) : String(r.kind || ''), unconfirmed = (overall === 'DRAFTS_UNCONFIRMED');
  if (unconfirmed) {
    tone = 'bad';
    primary = 'Drafts not confirmed — read-back failed. The AI Plan job finished (DONE) and reported ' + success + ' draft(s) saved, but the page could not read them back'
      + (r.readback === 'SUPERSEDED' ? ' (a newer read replaced this one)' : '') + '. Order Allocation was NOT updated from them; check before sending.';
  }
  if (primary) html += '<div class="ro-ai-plan-result__msg">' + esc(primary) + '</div>';
  if (r.countsKnown === false) html += '<div class="ro-ai-plan-result__actions"><button type="button" class="btn btn-secondary" onclick="_roInspectAiPlanJob_()">讀取工作狀態</button></div>';
  if (unconfirmed) html += '<div class="ro-ai-plan-result__actions"><button type="button" class="btn btn-secondary ro-ai-plan-result__readback" onclick="_roAiPlanRetryReadback_()">Read drafts again</button></div>';
  // technical tokens stay in a COLLAPSED optional section (diagnostics only) — never the primary message.
  var reasons = (r.reasonCounts && typeof r.reasonCounts === 'object') ? Object.keys(r.reasonCounts) : [];
  if (reasons.length) {
    html += '<details class="ro-ai-plan-result__reasons"><summary class="rh">Technical details</summary>';
    html += reasons.map(function (code) {
      var friendly = _roAiPlanReasonLabel_(code), samp = (r.reasonSamples && r.reasonSamples[code]) || [];
      var s = samp.length ? ' (' + esc(samp.slice(0, 5).join(', ')) + (samp.length >= 5 ? '…' : '') + ')' : '';
      return '<div>' + esc(code) + ': ' + esc(r.reasonCounts[code]) + s + (friendly ? ' — ' + esc(friendly) : '') + '</div>';
    }).join('');
    html += '</details>';
  }
  el.className = 'ro-ai-plan-result ro-ai-plan-result--' + tone;
  el.setAttribute('role', tone === 'bad' ? 'alert' : 'status');            // error → assertive; success/info/warn → polite status
  el.setAttribute('aria-live', tone === 'bad' ? 'assertive' : 'polite');
  el.setAttribute('data-ai-plan-overall', overall);
  el.innerHTML = html; el.hidden = false;
}
// PURE (R11 §2.2): the page's overall AI Plan result. DONE -> READING (read-back pending) / CONFIRMED (read back) /
// DRAFTS_UNCONFIRMED (read-back failed or superseded). Any other terminal kind is its own overall result.
function _roAiPlanOverall_(r) {
  if (!r) return '';
  if (r.kind !== 'DONE') return String(r.kind || '');
  if (r.readback === 'OK') return 'CONFIRMED';
  if (r.readback === 'FAILED' || r.readback === 'SUPERSEDED') return 'DRAFTS_UNCONFIRMED';
  if (r.readback === 'PENDING') return 'READING';
  return 'CONFIRMED';   // a result recorded without a read-back state (older shape) keeps its prior meaning
}
// Record the read-back answer on the result it belongs to (the same object; a newer run's result is never touched).
// `res`: the _roLoadCanonicalDraftsForScope_ answer - { ok:false } failed, null superseded/no scope, a map = read back.
function _roAiPlanRecordReadback_(result, res, threw) {
  if (!result || result !== _roAiPlanResult || result.kind !== 'DONE') return;
  result.readback = threw ? 'FAILED' : (res && res.ok === false) ? 'FAILED' : (res == null) ? 'SUPERSEDED' : 'OK';
}
// The ONE recovery the unconfirmed result offers: ONE scope getActive read-back for the result's own scope. It never starts,
// continues or re-runs the job and never writes; a press while a read is pending is ignored.
function _roAiPlanRetryReadback_() {
  var r = _roAiPlanResult;
  if (!r || r.kind !== 'DONE' || _roAiPlanOverall_(r) !== 'DRAFTS_UNCONFIRMED' || !r.scope) return Promise.resolve(null);
  r.readback = 'PENDING'; _roRenderAiPlanResult_();
  return Promise.resolve(_roLoadCanonicalDraftsForScope_(r.scope)).then(function (res) {
    _roAiPlanRecordReadback_(r, res, false); _roRenderAiPlanResult_();
    // AZR-R1: a retried read-back that lands retires this run's unfinished hint exactly like the first read-back would.
    if (typeof _roAiPlanSettleHintAfterReadback_ === 'function') _roAiPlanSettleHintAfterReadback_(r);
    return res;
  }).catch(function () { _roAiPlanRecordReadback_(r, null, true); _roRenderAiPlanResult_(); return null; });
}
// AZR-R1: only the CURRENT result, read back OK, for its own run and scope, while that scope is still on screen, may
// clear the hint - and only the hint of that same run and scope. Failed / superseded / other run / other scope: untouched.
function _roAiPlanSettleHintAfterReadback_(r) {
  if (!r || r !== _roAiPlanResult || r.kind !== 'DONE' || r.readback !== 'OK' || !r.runId || !r.scope) return false;
  var current = (typeof _roCanonicalScope_ === 'function') ? _roCanonicalScope_() : null;
  if (!_roAiPlanResultVisibleFor_(r, current)) return false;
  return _roAiPlanClearExistingHint_(r.runId, r.scope);
}
if (typeof window !== 'undefined') { window._roAiPlanRetryReadback_ = _roAiPlanRetryReadback_; }

// AZR-B: retire the "unfinished AI Plan" hint for ONE run, and only when that hint is still the one on screen.
function _roAiPlanClearExistingHint_(runId, scope) {
  var d = _roExistingAiPlan_;
  if (!d || !runId || d.runId !== runId) return false;
  if (scope && !(d.scope && _roAiPlanScopeMatches_(d.scope, scope))) return false;   // AZR-R1: same run AND same scope
  _roExistingAiPlan_ = null;
  var el = typeof document !== 'undefined' && typeof document.getElementById === 'function' ? document.getElementById('ro-ai-support-notice') : null;
  var mine = !!(el && typeof el.getElementsByTagName === 'function' && Array.prototype.some.call(el.getElementsByTagName('button'), function (b) {
    return b && typeof b.getAttribute === 'function' && b.getAttribute('data-ai-plan-hint-run') === runId;
  }));
  if (mine && typeof _roClearAiSupportNotice_ === 'function') _roClearAiSupportNotice_();
  return true;
}
// AZR-B: a resume click that finds the run already terminal settles READ-ONLY (DONE still needs its strict counts + read-back).
function _roAiPlanSettleTerminal_(scope, ctx, res, runId) {
  var disp = _roAiPlanContinueDisposition_(res), show = _roAiPlanShouldShowResult_(ctx);
  if (disp.action === 'DONE') {
    disp.runId = runId;
    return Promise.resolve(_roAiPlanFinishDone_(scope, disp, ctx)).then(function (proof) { ctx.complete({ action: 'DONE', counts: disp.counts, reasonCounts: disp.reasonCounts, reasonSamples: disp.reasonSamples, readback: !!(proof && proof.readback), readbackCode: proof && proof.code }); });
  }
  if (disp.action === 'CANCELLED') { if (show) _roSetAiPlanResult_('CANCELLED', disp, scope); return Promise.resolve(_roAiPlanFinishCancelled_(scope, show)).then(function () { ctx.complete({ action: 'CANCELLED' }); }); }
  if (show) { _roSetAiPlanResult_('FAILED', disp, scope); _roNotify_(_roAiPlanFailMsg_(disp.code || 'RESUME_STATUS_UNCONFIRMED')); }
  _roAiPlanResetUi_(); ctx.complete({ action: 'FAIL', code: disp.code || 'RESUME_STATUS_UNCONFIRMED' });
}
// --- the driver: START (once) → CONTINUE loop (one at a time) → DONE → getActive (once) → render ---------------
function _roAiPlanDelay_(fn, ms) { if (typeof setTimeout === 'function') setTimeout(fn, ms); else fn(); }
function _roRunAiPlanJob_(scope, options) {
  if (_roAiPlanBusy) return Promise.resolve(null);                                   // §3 never start a duplicate job
  if (typeof _roAiPlanBatch_ !== 'undefined' && _roAiPlanBatch_ && !(options && options.batch)) return Promise.resolve(null);
  var db = window.KM && window.KM.DB;
  if (!db || typeof db.startRequestOrderDraftJob !== 'function' || typeof db.continueRequestOrderDraftJob !== 'function') return Promise.resolve(null);
  if (!scope || !scope.company || !scope.country || !scope.marketplace) return Promise.resolve(null);   // scopeless → KMREC-only
  _roAiPlanBusy = true; _roAiPlanCancelRequested = false; _roAiPlanRunId = null; _roAiPlanTotal = 0;
  // F1-7N-FA-3C-R5D — this is the ONE explicit-manual entry (the AI Support click → scope modal → handleRequestOrderAiPlan).
  // Stamp a fresh manual token so ONLY this run may own the result popup, and clear any prior/stale result first.
  var ctx = { manual: !(options && options.batch), token: (++_roAiPlanManualToken), settled: false, cancelled: false, scope: scope };
  ctx.batch = !!(options && options.batch);
  var resolveTerminal, terminal = new Promise(function (resolve) { resolveTerminal = resolve; });
  ctx.complete = function (outcome) {
    if (ctx.settled) return;
    ctx.settled = true;
    if (_roRunAiPlanJob_._context === ctx) _roRunAiPlanJob_._context = null;
    resolveTerminal(outcome);
  };
  _roRunAiPlanJob_._context = ctx;
  _roClearAiPlanResult_();   // F1-7N-FA-3C-PRE3-R2 — a new run replaces any prior terminal result
  _roAiPlanSetProgress_('AI Plan · Starting…', true);
  Promise.resolve().then(function () { return options && options.resumeRunId ? db.getRequestOrderDraftJobStatus(options.resumeRunId) : db.startRequestOrderDraftJob(scope); }).then(function (res) {
    if (options && options.resumeRunId) {
      if (!res || !res.success || !res.data || res.data.runId !== options.resumeRunId || !_roAiPlanScopeMatches_(res.data.scope, scope)) throw new Error('RESUME_STATUS_UNCONFIRMED');
      // AZR-B: the job may have finished before the click. Converge READ-ONLY on its own terminal state; never START.
      if (res.data.status !== 'RUNNING') {
        if (typeof _roAiPlanSettleTerminal_ !== 'function') throw new Error('RESUME_STATUS_UNCONFIRMED');
        return _roAiPlanSettleTerminal_(scope, ctx, res, options.resumeRunId);
      }
    }
    var disp = _roAiPlanStartDisposition_(res);
    if (disp.action === 'FAIL' || disp.action === 'BUSY' || (options && options.batch && disp.resumed)) { _roAiPlanResetUi_(); if (ctx.manual) _roNotify_(_roAiPlanFailMsg_(disp.code)); ctx.complete({ action: disp.action === 'RUN' ? 'BUSY' : disp.action, code: disp.code }); return; }
    _roAiPlanRunId = disp.runId; _roAiPlanTotal = disp.total || 0;
    if (ctx.cancelled) { handleCancelRequestOrderDraftJob(); return; }
    _roAiPlanSetProgress_('AI Plan · ' + (disp.total ? (disp.done || 0) + ' / ' + disp.total : 'Generating…'), true);
    return _roAiPlanDriveContinue_(scope, ctx);
  }).catch(function (error) { _roAiPlanResetUi_(); if (ctx.manual) _roNotify_(_roAiPlanFailMsg_(error && (error.productionCode || error.code) || 'AI_PLAN_START_ERROR')); ctx.complete({ action: 'FAIL', code: 'AI_PLAN_START_ERROR' }); });
  return terminal;
}
// ctx = { manual:boolean, token:number } — the RESULT AUTHORITY. Only a manual ctx whose token is still the newest
// manual token may open the popup/toast; a SYSTEM_RESUME/BACKGROUND ctx (manual:false) drives the job silently.
function _roAiPlanDriveContinue_(scope, ctx) {
  ctx = ctx || { manual: false, token: -1 };
  var db = window.KM && window.KM.DB;
  function finish(outcome) { if (typeof ctx.complete === 'function') ctx.complete(outcome); }
  function step() {
    if (_roAiPlanCancelRequested || ctx.cancelled || ctx.settled) return;
    var requestRunId = _roAiPlanRunId;
    Promise.resolve().then(function () { return db.continueRequestOrderDraftJob(requestRunId); }).then(function (res) {
      var answered = !!(res && res.success === true);
      if ((!answered || _roAiPlanContinueDisposition_(res).code === 'AI_PLAN_RESULT_UNCONFIRMED') && typeof db.getRequestOrderDraftJobStatus === 'function') {
        // AZR-B: an unanswered / indeterminate continuation (e.g. a write timeout) may still have committed. The
        // only follow-up is ONE read-only status read of the SAME run and scope - never a blind CONTINUE or START.
        return Promise.resolve(db.getRequestOrderDraftJobStatus(requestRunId)).then(function (status) {
          var own = status && status.success && status.data && status.data.runId === requestRunId && _roAiPlanScopeMatches_(status.data.scope, scope);
          if (!own) return res;
          if (!answered && status.data.status === 'RUNNING') return { __roContinueUnconfirmed: status.data };
          return status;
        }, function () { return res; });
      }
      return res;
    }).then(function (res) {
      if (_roAiPlanCancelRequested || ctx.cancelled || ctx.settled || requestRunId !== _roAiPlanRunId) return;
      if (res && res.__roContinueUnconfirmed) {
        // Still RUNNING after an unconfirmed slice: keep every draft, send nothing more, offer the explicit resume.
        var running = res.__roContinueUnconfirmed;
        _roAiPlanResetUi_();
        if (Number.isInteger(running.cursor) && Number.isInteger(running.total)) _roShowExistingAiPlan_(running);
        finish({ action: 'FAIL', code: 'AI_PLAN_CONTINUE_UNCONFIRMED' });
        return;
      }
      var disp = _roAiPlanContinueDisposition_(res);
      var show = _roAiPlanShouldShowResult_(ctx);   // manual-only + newest-token → owns the result surface
      if (disp.action === 'BUSY') { _roAiPlanDelay_(step, _RO_AI_PLAN_BUSY_RETRY_MS); return; }   // §3 respect a live lease
      if (disp.action === 'MORE') { _roAiPlanSetProgress_('AI Plan · ' + disp.done + ' / ' + (_roAiPlanTotal || disp.total || 0), true); _roAiPlanDelay_(step, _RO_AI_PLAN_CONTINUE_DELAY_MS); return; }
      if (disp.action === 'DONE') { disp.runId = requestRunId; return Promise.resolve(_roAiPlanFinishDone_(scope, disp, ctx)).then(function (proof) { finish({ action: 'DONE', counts: disp.counts, reasonCounts: disp.reasonCounts, reasonSamples: disp.reasonSamples, readback: !!(proof && proof.readback), readbackCode: proof && proof.code }); }); }
      if (disp.action === 'CANCELLED') { if (show) _roSetAiPlanResult_('CANCELLED', disp, scope); return Promise.resolve(_roAiPlanFinishCancelled_(scope, show)).then(function () { finish({ action: 'CANCELLED' }); }); }
      if (disp.action === 'FAILED' || disp.action === 'FAIL') { if (show) { _roSetAiPlanResult_('FAILED', disp, scope); _roNotify_(_roAiPlanFailMsg_(disp.code)); } _roAiPlanResetUi_(); finish(disp); return; }
      if (show) _roSetAiPlanResult_('INCOMPLETE', disp, scope); _roAiPlanResetUi_(); finish({ action: 'INCOMPLETE' });
    }).catch(function () { if (ctx.cancelled || ctx.settled) return; _roAiPlanResetUi_(); if (_roAiPlanShouldShowResult_(ctx)) _roNotify_(_roAiPlanFailMsg_('AI_PLAN_CONTINUE_ERROR')); finish({ action: 'FAIL', code: 'AI_PLAN_CONTINUE_ERROR' }); });
  }
  step();
}
// §6/§7/§17 — DONE: ONE scope getActive read-back → render Order Allocation from persisted drafts → ONE truthful toast
// that surfaces the real terminal counts (never a blanket success when 0 drafts were created — F1-7N-FA-3C-PRE3-R1).
function _roAiPlanFinishDone_(scope, disp, ctx) {
  _roAiPlanSetProgress_('AI Plan · Reading drafts…', true);
  var show = _roAiPlanShouldShowResult_(ctx);   // F1-7N-FA-3C-R5D — popup/toast ONLY for a manual, current-session run
  var msg = _roAiPlanDoneMsg_(disp && disp.counts, disp && disp.reasonCounts);
  if (show) _roSetAiPlanResult_('DONE', disp, scope);   // manual only — durable popup (set BEFORE read-back so it survives the re-render)
  var result = show ? _roAiPlanResult : null;            // R11 §2.2: the read-back answer is recorded on THIS run's result only
  var readTrace = [];
  function readSaved(attempt) {
    return Promise.resolve().then(function () { return _roLoadCanonicalDraftsForScope_(scope); }).catch(function () { return {ok:false,reason:'READBACK_FAILED'}; }).then(function (res) {
      var code = !res ? 'DRAFT_READBACK_SUPERSEDED' : res.ok === false ? 'DRAFT_READBACK_FAILED' : null;
      readTrace.push({attempt:attempt,code:code});
      // Retry only the read, never START/CONTINUE. Keep the canonical loader's scope/sequence/write fences intact.
      if ((!res || res.ok === false) && attempt === 1 && ctx && ctx.batch && !ctx.cancelled && !ctx.settled &&
          _roRunAiPlanJob_._context === ctx && _roAiPlanBatch_ && !_roAiPlanBatch_.cancelled && _opGapRun_.gen === _roAiPlanBatch_.generation) {
        _roAiPlanSetProgress_('AI Plan · Reading drafts again…', true);
        return readSaved(2);
      }
      _roAiPlanFinishDone_.lastReadback = {scope:{company:scope.company,country:scope.country,marketplace:scope.marketplace},runId:disp && disp.runId || null,attempts:attempt,code:code,reads:readTrace.slice(),at:new Date().toISOString()};
      return {res:res,code:code};
    });
  }
  return readSaved(1).then(function (check) {
    var res = check.res;
    // R10 (G1): job DONE is not "Order Allocation has been updated" unless the read-back actually landed. A failed (or thrown)
    // read-back says so: the job saved drafts, the page could not read them back, reload - never the success line.
    if (!res || res.ok === false) msg = 'AI Plan finished, but the saved drafts could not be read back — Order Allocation was NOT updated. Reload the page to see them.';
    if (typeof _roAiPlanRecordReadback_ === 'function') _roAiPlanRecordReadback_(result, res, false);   // R11 §2.2: the persistent result says it too (DRAFTS_UNCONFIRMED), not only the toast
    // AZR-R1: re-check AFTER the await - `show` was decided before it. A newer manual run, a newer result or a job started
    // meanwhile owns the surface; this late read-back neither toasts over it nor resets its progress UI.
    var still = show && _roAiPlanShouldShowResult_(ctx) && result === _roAiPlanResult;
    if (typeof _roAiPlanOwnsUi_ !== 'function' || _roAiPlanOwnsUi_(ctx)) _roAiPlanResetUi_();
    if (still) { _roRenderAiPlanResult_(); _roNotify_(msg); }   // SYSTEM_RESUME/AUTOMATION → read-back only, no popup, no toast
    if (res && res.ok !== false && typeof _roAiPlanClearExistingHint_ === 'function') _roAiPlanClearExistingHint_(disp && disp.runId, scope);   // AZR-B: only this run's hint, only after read-back
    return { readback: !!res && res.ok !== false, code: check.code };
  }).catch(function () {
    if (typeof _roAiPlanRecordReadback_ === 'function') _roAiPlanRecordReadback_(result, null, true);
    var still = show && _roAiPlanShouldShowResult_(ctx) && result === _roAiPlanResult;
    if (typeof _roAiPlanOwnsUi_ !== 'function' || _roAiPlanOwnsUi_(ctx)) _roAiPlanResetUi_();
    if (still) { _roRenderAiPlanResult_(); _roNotify_('AI Plan finished, but the saved drafts could not be read back — Order Allocation was NOT updated. Reload the page to see them.'); }
    return { readback: false, code: 'DRAFT_READBACK_FAILED' };
  });
}
// AZR-R1: the progress UI belongs to the job driver that holds it. A read-back that is not part of the running job
// (e.g. a status inspection) must not reset a job that started while it was waiting.
function _roAiPlanOwnsUi_(ctx) {
  if (!_roAiPlanBusy) return true;
  return !!(ctx && typeof _roRunAiPlanJob_ === 'function' && _roRunAiPlanJob_._context === ctx);
}
// §18 — CANCELLED is NOT a failure: stop polling, reload the canonical drafts already created (preserved), notify once.
function _roAiPlanFinishCancelled_(scope, announce) {
  return Promise.resolve(_roLoadCanonicalDraftsForScope_(scope)).then(function () {
    _roAiPlanResetUi_(); if (announce !== false) _roNotify_('AI Plan cancelled — drafts already created were kept.');
  }).catch(function () { _roAiPlanResetUi_(); });
}
// §18/§5 — contextual Cancel: ONE backend cancel write for the active run; stop the poller; reload preserved drafts.
function handleCancelRequestOrderDraftJob() {
  if (typeof _roAiPlanBatch_ !== 'undefined' && _roAiPlanBatch_) _roAiPlanBatch_.cancelled = true;
  if (!_roAiPlanBusy || _roAiPlanCancelRequested) return;
  var ctx = _roRunAiPlanJob_._context;
  if (ctx) ctx.cancelled = true;
  if (!_roAiPlanRunId) return; // start is pending; cancel that exact run once its ID arrives
  _roAiPlanCancelRequested = true;
  var c = _roAiPlanCancelBtn_(); if (c) c.disabled = true;
  var db = window.KM && window.KM.DB;
  if (db && typeof db.cancelRequestOrderDraftJob === 'function') {
    return Promise.resolve(db.cancelRequestOrderDraftJob(_roAiPlanRunId)).then(function () {
      return _roAiPlanFinishCancelled_((ctx && ctx.scope) || _roCanonicalScope_(), !(typeof _roAiPlanBatch_ !== 'undefined' && _roAiPlanBatch_));
    }).then(function () { if (ctx) ctx.complete({ action: 'CANCELLED' }); }).catch(function () { _roAiPlanResetUi_(); if (ctx) ctx.complete({ action: 'FAIL', code: 'CANCEL_UNCONFIRMED' }); });
  }
  _roAiPlanResetUi_();
  if (ctx) ctx.complete({ action: 'FAIL', code: 'CANCEL_API_UNAVAILABLE' });
}
// §16 — resume a still-RUNNING scope job on mount/reload rather than starting a duplicate. The single global job's
// status is read with a null runId; we adopt (drive + show progress) ONLY when it belongs to the current scope.
// If the backend cannot identify an owned running job for this scope, we do nothing (the getActive read-back already
// restores any existing drafts) — we never invent a job or add a second job table.
function _roResumeAiPlanJobOnMount_() {
  if (_roAiPlanBusy || (typeof _roAiPlanBatch_ !== 'undefined' && _roAiPlanBatch_)) return;
  var db = window.KM && window.KM.DB, scope = (typeof _roCanonicalScope_ === 'function') ? _roCanonicalScope_() : null;
  if (!db || typeof db.getRequestOrderDraftJobStatus !== 'function' || !scope) return;
  return Promise.resolve(db.getRequestOrderDraftJobStatus(null)).then(function (res) {
    if (!res || !res.success || _roAiPlanBusy || (typeof _roAiPlanBatch_ !== 'undefined' && _roAiPlanBatch_)) return;
    var d = res.data || {};
    if (d.status === 'RUNNING' && _roAiPlanScopeMatches_(d.scope, scope)) {
      _roAiPlanBusy = true; _roAiPlanCancelRequested = false; _roAiPlanRunId = d.runId || null; _roAiPlanTotal = d.total || 0;
      _roAiPlanSetProgress_('AI Plan · ' + ((d.cursor || 0) + ' / ' + (d.total || 0)), true);
      // F1-7N-FA-3C-R5D — a RESUMED job is NOT an explicit current-session user click: drive it silently (manual:false).
      // It never opens or restores the AI Plan Result popup/toast (a manual job re-adopted after reload also stays silent —
      // only a fresh in-session click owns the result). The getActive read-back still refreshes Order Allocation.
      _roAiPlanDriveContinue_(scope, { manual: false, token: -1 });
    }
  }).catch(function () {});
}
if (typeof window !== 'undefined') {
  window._roRunAiPlanJob_ = _roRunAiPlanJob_;
  window._roResumeExistingAiPlan_ = _roResumeExistingAiPlan_;
  window._roInspectAiPlanJob_ = _roInspectAiPlanJob_;
  window._roAiPlanStartDisposition_ = _roAiPlanStartDisposition_;
  window._roAiPlanContinueDisposition_ = _roAiPlanContinueDisposition_;
  window._roAiPlanFailMsg_ = _roAiPlanFailMsg_;
  window._roAiPlanScopeMatches_ = _roAiPlanScopeMatches_;
  window._roResumeAiPlanJobOnMount_ = _roResumeAiPlanJobOnMount_;
  window.handleCancelRequestOrderDraftJob = handleCancelRequestOrderDraftJob;
  window._roAiPlanShouldShowResult_ = _roAiPlanShouldShowResult_;   // F1-7N-FA-3C-R5D — manual-only result authority
  window._roAiPlanSeverity_ = _roAiPlanSeverity_;
  window._roAiPlanReasonLabel_ = _roAiPlanReasonLabel_;
  window._roSetAiPlanResult_ = _roSetAiPlanResult_;
  window._roRenderAiPlanResult_ = _roRenderAiPlanResult_;
}
