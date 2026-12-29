// GENERATED: canonical site-allocation-snapshot.js + snapshot-runtime.gs.
var SIAS_BUILD_VERSION_ = "SI-ALLOC-V410-CODEX7-1";
var KMSAS = (function () {
var module = { exports: {} };
// Kitchen Mama Operation System - SITE ALLOCATION DISPLAY SNAPSHOT contract (SI-ALLOC-SNAPSHOT candidate, KMSAS).
// -----------------------------------------------------------------------------------------------------------------
// CANDIDATE ONLY. Not published, not bundled, not deployed.
//
// What this module is: the PURE contract shared by the Apps Script snapshot job / reader and the Site Inventory
// page. It decides (1) which rows a snapshot generation holds and what every value / reason means, (2) whether a
// finished run may be published, and (3) whether a published generation is READY, STALE or NOT_READY for a reader.
//
// What it is NOT:
//   - not an allocation formula. Overseas values are copied from the existing SITE_INVENTORY_DISPLAY read (42_,
//     WAREHOUSE_STOCK_18D_FC_V1 through KMDWA); factory CN / TW values come from the existing KMFSA projection with
//     the same state rules as IR.factorySiteAllocation. Nothing here re-computes or re-weights a quantity.
//   - not a reservation and not shipping authority. Submit / Confirm keep re-validating live inventory, reservations,
//     version, quantity, source and status in their own owners. A READY snapshot authorises nothing.
//   - not a source of a fake zero. An unknown value is null with a reason; only an allocator answer becomes a number.
//
// PURE / deterministic: no clock (times are injected), no I/O, no randomness, inputs are never mutated.
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; }
  if (typeof window !== 'undefined') { window.KM = window.KM || {}; window.KM.siteAllocationSnapshot = api; }
  if (typeof root !== 'undefined' && root) { root.KMSAS = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var VERSION = 'SI_ALLOC_SNAPSHOT_V1';
  // The two existing read contracts this snapshot stores. A change to either makes every published unit STALE.
  var DISPLAY_VERSION = 'site-inventory-display-batches-20261214-v1';
  var OVERSEAS_FORMULA = 'WAREHOUSE_STOCK_18D_FC_V1';
  var CONDITION_NEW = 'NEW';
  // Sheets refuses a cell above 50,000 characters; a display line that does not fit fails the unit closed.
  var MAX_CELL_CHARS = 49000;

  // The display-read meta keys the page needs to accept the answer (it refuses one without horizonFormula SITE_DAILY_V2).
  var DISPLAY_META_KEYS = ['horizonFormula', 'siteTimeZone', 'calculationMonth', 'planningCycle', 'calculationDate',
    'warehouseAllocationVersion', 'inventoryDisplayRevisionVersion', 'handlerVersion', 'missingForecastPolicy', 'warehouseConditionPolicy'];
  function displayMetaOf(meta) {
    var out = {};
    DISPLAY_META_KEYS.forEach(function (k) { if (meta && meta[k] !== undefined && meta[k] !== null) out[k] = meta[k]; });
    return out;
  }
  // Every page of one unit must have been answered under the same display contract.
  function sameDisplayMeta(a, b) { return JSON.stringify(displayMetaOf(a)) === JSON.stringify(displayMetaOf(b)); }

  var HEADERS = ['unit_key', 'generation', 'run_id', 'row_kind', 'site_key', 'company', 'country', 'marketplace', 'sku',
    'inventory_condition', 'calculation_date', 'calculated_at', 'source_revision', 'formula_version',
    'overseas_state', 'overseas_reason', 'overseas_opening_qty', 'overseas_base18_qty', 'overseas_warehouse_qty_json',
    'overseas_receiver_count', 'factory_state', 'factory_reason', 'factory_cn_qty', 'factory_tw_qty',
    'factory_pools_json', 'display_line_json'];

  function str(v) { return String(v === undefined || v === null ? '' : v).trim(); }
  function low(v) { return str(v).toLowerCase(); }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function isWholeQty(n) { return typeof n === 'number' && isFinite(n) && Math.floor(n) === n && n >= 0; }
  function err(code, detail) { var e = new Error(code + (detail ? ': ' + detail : '')); e.snapshotCode = code; return e; }
  function digits(s) { for (var i = 0; i < s.length; i++) { var c = s.charCodeAt(i); if (c < 48 || c > 57) return false; } return s.length > 0; }
  function validYmd(v) {
    var s = str(v);
    if (s.length !== 10 || s.charAt(4) !== '-' || s.charAt(7) !== '-') return false;
    var y = s.slice(0, 4), m = s.slice(5, 7), d = s.slice(8, 10);
    if (!digits(y) || !digits(m) || !digits(d)) return false;
    var mm = Number(m), dd = Number(d);
    if (mm < 1 || mm > 12 || dd < 1) return false;
    var dim = [31, (Number(y) % 4 === 0 && Number(y) % 100 !== 0) || Number(y) % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mm - 1];
    return dd <= dim;
  }

  // Same canonical site key as 42_ recoWsSiteKey_ and the page: company||country||marketplace, lower case.
  function siteKey(company, country, marketplace) { return [str(company), str(country), str(marketplace)].join('||').toLowerCase(); }

  // ---- refresh units -------------------------------------------------------------------------------------------
  // A unit is the smallest COMPLETE contended pool family that can be recomputed and published on its own.
  //   OVERSEAS|company|country : 42_ solves the connected receiver component of one company + country (its 3PL
  //                              warehouses must carry that company and country), so every marketplace of that
  //                              company / country is recomputed together - never only the current site.
  //   FACTORY|ALL              : KMFSA's CN source is shared ACROSS companies, so the factory projection of a SKU
  //                              involves every site. The whole factory unit is recomputed together.
  function overseasUnitKey(company, country) { return 'OVERSEAS|' + str(company) + '|' + str(country); }
  var FACTORY_UNIT = 'FACTORY|ALL';
  // ---- FULL-DISPLAY-CACHE-2: two more unit kinds, each with its own contract version ---------------------------
  // The 26 sheet columns are unchanged. A row says what it is in row_kind; the typed payload of the two new kinds lives
  // in display_line_json under its own "kind" version, and their overseas_* / factory_* columns stay EMPTY (no existing
  // column is given a second meaning). For FACTORY_POOL rows site_key holds the pool identity "pool||<warehouse_id>".
  var OP_STOCK_VERSION = 'ORDER_PLANNING_STOCK_SNAPSHOT_V1';
  var OP_STOCK_FORMULAS = ['DAILY_3PL_V1', 'WAREHOUSE_STOCK_18D_FC_V1'];   // the versions the Order Planning page accepts
  var FACTORY_POOL_UNIT = 'FACTORY_POOL|ALL';
  var FACTORY_POOL_VERSION = 'FACTORY_POOL_DISPLAY14_V1';
  function opStockUnitKey(company, country) { return 'OP_STOCK|' + str(company) + '|' + str(country); }
  function opUnitKeysForScope(scope) {
    scope = scope || {};
    if (!str(scope.company) || !str(scope.country) || !str(scope.marketplace)) throw err('SCOPE_INCOMPLETE');
    return [opStockUnitKey(scope.company, scope.country)];
  }
  function unitKind(unitKey) {
    var u = str(unitKey);
    if (u === FACTORY_UNIT) return 'FACTORY';
    if (u === FACTORY_POOL_UNIT) return 'FACTORY_POOL';
    var p = u.split('|')[0];
    return p === 'OVERSEAS' || p === 'OP_STOCK' ? p : 'UNKNOWN';
  }
  // The contract a published unit must carry to be current. OVERSEAS / FACTORY: unchanged from r4.
  function expectedVersions(unitKey) {
    var k = unitKind(unitKey);
    if (k === 'OP_STOCK') return { formula: OP_STOCK_VERSION, display: OP_STOCK_VERSION };
    if (k === 'FACTORY_POOL') return { formula: FACTORY_POOL_VERSION, display: FACTORY_POOL_VERSION };
    return { formula: OVERSEAS_FORMULA, display: DISPLAY_VERSION };
  }
  // A site refresh recomputes the site's overseas unit, the factory share, the site's Order Planning stock unit and the
  // whole factory pool view (one explicit request; no automatic recompute is added anywhere).
  function refreshUnitsForScope(scope) { return unitKeysForScope(scope).concat(opUnitKeysForScope(scope), [FACTORY_POOL_UNIT]); }
  function unitKeysForScope(scope) {
    scope = scope || {};
    if (!str(scope.company) || !str(scope.country) || !str(scope.marketplace)) throw err('SCOPE_INCOMPLETE');
    return [overseasUnitKey(scope.company, scope.country), FACTORY_UNIT];
  }
  function unitKeysForAll(scopes) {
    var seen = {}, out = [];
    (scopes || []).forEach(function (s) {
      if (!str(s.company) || !str(s.country) || !str(s.marketplace)) return;
      var k = overseasUnitKey(s.company, s.country);
      if (!seen[k]) { seen[k] = 1; out.push(k); }
    });
    out.sort();
    // FULL-DISPLAY-CACHE-2: a full (DAILY) run also publishes the Order Planning stock units and the whole pool view.
    var op = out.map(function (k) { var p = k.split('|'); return opStockUnitKey(p[1], p[2]); });
    out = out.concat(op);
    out.push(FACTORY_UNIT);
    out.push(FACTORY_POOL_UNIT);
    return out;
  }
  function scopesForUnit(unitKey, allScopes) {
    if (unitKey === FACTORY_UNIT || unitKey === FACTORY_POOL_UNIT) return [];
    var parts = str(unitKey).split('|');
    if (parts.length !== 3 || (parts[0] !== 'OVERSEAS' && parts[0] !== 'OP_STOCK')) throw err('UNIT_KEY_INVALID', unitKey);
    return (allScopes || []).filter(function (s) { return str(s.company) === parts[1] && str(s.country) === parts[2]; })
      .map(function (s) { return { company: str(s.company), country: str(s.country), marketplace: str(s.marketplace) }; })
      .sort(function (a, b) { var x = siteKey(a.company, a.country, a.marketplace), y = siteKey(b.company, b.country, b.marketplace); return x < y ? -1 : x > y ? 1 : 0; });
  }

  // ---- overseas rows: a copy of what the existing display read answered ------------------------------------------
  function overseasFields(line, mySiteKey) {
    var a = line && line.overseasAllocation;
    if (line && line.skipped) return { state: 'SKIPPED', reason: str(line.blockedReason) || 'SKIPPED', opening: null, base18: null, wh: null, receivers: null };
    if (line && line.blocked) return { state: 'BLOCKED', reason: str(line.blockedReason) || 'BLOCKED_WITHOUT_REASON', opening: null, base18: null, wh: null, receivers: null };
    if (isObj(a) && Array.isArray(a.siteAllocations)) {
      var mine = null;
      a.siteAllocations.forEach(function (s) { if (low(s && s.siteKey) === mySiteKey) mine = s; });
      if (!mine) return { state: 'UNAVAILABLE', reason: 'SITE_NOT_IN_RECEIVER_SET', opening: null, base18: null, wh: null, receivers: null };
      // Only an allocator integer becomes a number. Anything else is unknown, never 0.
      var opening = isWholeQty(mine.openingQty) ? mine.openingQty : null;
      var base18 = isWholeQty(mine.base18Qty) ? mine.base18Qty : null;
      return { state: opening === null ? 'UNAVAILABLE' : 'OK', reason: opening === null ? 'OPENING_QTY_NOT_WHOLE' : '',
        opening: opening, base18: base18, wh: isObj(mine.warehouseQty) ? mine.warehouseQty : null,
        receivers: isWholeQty(a.receiverCount) ? a.receiverCount : null, version: str(a.version) };
    }
    var ps = line && line.platformOverseasStatus;
    if (isObj(ps)) {
      // EMPTY = no eligible 3PL pool (an ineligible receiver), UNAVAILABLE = the allocation was not confirmed.
      return { state: str(ps.state) === 'EMPTY' ? 'NOT_ELIGIBLE' : 'UNAVAILABLE', reason: str(ps.reason) || str(ps.state) || 'PLATFORM_STATUS_WITHOUT_REASON',
        opening: null, base18: null, wh: null, receivers: null };
    }
    return { state: 'UNAVAILABLE', reason: 'ALLOCATION_NOT_IN_LINE', opening: null, base18: null, wh: null, receivers: null };
  }

  // env = one successful SITE_INVENTORY_DISPLAY page envelope from 42_. Returns snapshot rows (objects keyed by HEADERS).
  function overseasRowsFromEnvelope(env, ctx) {
    ctx = ctx || {};
    if (!env || env.success !== true || !isObj(env.data) || !Array.isArray(env.data.lines)) throw err('DISPLAY_ENVELOPE_INVALID');
    var meta = env.meta || {};
    if (meta.readPurpose !== 'SITE_INVENTORY_DISPLAY' || meta.siteInventoryDisplayVersion !== DISPLAY_VERSION) throw err('DISPLAY_VERSION_UNSUPPORTED', str(meta.siteInventoryDisplayVersion));
    var scope = env.data.scope || {};
    if (str(scope.company) !== str(ctx.scope && ctx.scope.company) || str(scope.country) !== str(ctx.scope && ctx.scope.country) ||
        str(scope.marketplace) !== str(ctx.scope && ctx.scope.marketplace)) throw err('DISPLAY_SCOPE_MISMATCH');
    var sk = siteKey(scope.company, scope.country, scope.marketplace);
    return env.data.lines.map(function (line) {
      var sku = str(line && line.sku);
      if (!sku) throw err('DISPLAY_LINE_WITHOUT_SKU');
      var f = overseasFields(line, sk);
      var json = JSON.stringify(line);
      if (json.length > MAX_CELL_CHARS) throw err('DISPLAY_LINE_TOO_LARGE', sku + ' ' + json.length);
      // FULL-DISPLAY-CACHE-5: the condition the line was READ under (a NEW read also answers LIKE_NEW-only listings with an
      // excluded line); the line's own condition is only a fallback for callers that do not say what they read.
      var cond = str(ctx.inventoryCondition) || str(line.inventoryCondition) || str(line.overseasAllocation && line.overseasAllocation.inventoryCondition) || CONDITION_NEW;
      // FULL-DISPLAY-CACHE-6: only the excluded LIKE_NEW placeholder of a NEW read may carry a different own condition.
      var ownCond = (str(line.inventoryCondition) || str(line.overseasAllocation && line.overseasAllocation.inventoryCondition)).toUpperCase();
      if (str(ctx.inventoryCondition) && ownCond && ownCond !== str(ctx.inventoryCondition).toUpperCase() &&
        !(ownCond === 'LIKE_NEW' && str(ctx.inventoryCondition).toUpperCase() === CONDITION_NEW && line.skipped === true && line.blocked === true &&
          str(line.recommendationMode) === 'EXCLUDED' && str(line.blockedReason) === 'LIKE_NEW_NOT_PLANNED')) throw err('DISPLAY_LINE_CONDITION_MISMATCH', sku + ' ' + ownCond);
      return rowOf({ unit_key: ctx.unitKey, generation: ctx.generation, run_id: ctx.runId, row_kind: 'OVERSEAS',
        site_key: sk, company: scope.company, country: scope.country, marketplace: scope.marketplace, sku: sku,
        inventory_condition: cond.toUpperCase(), calculation_date: ctx.calculationDate, calculated_at: ctx.calculatedAt,
        source_revision: ctx.sourceRevision, formula_version: f.version || OVERSEAS_FORMULA,
        overseas_state: f.state, overseas_reason: f.reason, overseas_opening_qty: f.opening, overseas_base18_qty: f.base18,
        overseas_warehouse_qty_json: f.wh ? JSON.stringify(f.wh) : '', overseas_receiver_count: f.receivers,
        factory_state: '', factory_reason: '', factory_cn_qty: null, factory_tw_qty: null, factory_pools_json: '',
        display_line_json: json });
    });
  }

  // ---- FULL-DISPLAY-CACHE-2: Order Planning stock rows (OP_STOCK) ------------------------------------------------
  // The SAME adoption the Order Planning page applies to a live STOCK_DISPLAY answer: allocation calculated for this
  // date, product ORDER_PLANNING, an accepted version, the row's own company / country / marketplace / SKU, a known
  // fulfilment model, opening and incoming non-negative numbers (later adoption wins, as on the page). No line adopted:
  // EMPTY platform status on every line and no blocked line -> a real 0 (as the page shows it); anything else is
  // UNALLOCATED with the page's reason, never 0.
  function isQty(n) { return typeof n === 'number' && isFinite(n) && n >= 0; }
  function opStockFields(lines, site, calcDate) {
    var adopted = null;
    lines.forEach(function (line) {
      var a = line && line.overseasAllocation;
      if (!a || a.calculationDate !== calcDate || a.planningProduct !== 'ORDER_PLANNING' || OP_STOCK_FORMULAS.indexOf(a.version) === -1 || !Array.isArray(a.siteAllocations)) return;
      a.siteAllocations.forEach(function (r) {
        if (!r || r.company !== site.company || r.country !== site.country || r.sku !== site.sku || r.marketplace !== site.marketplace ||
            ['self_fulfilled', 'platform_fulfilled'].indexOf(r.fulfillmentModel) < 0 || !isQty(r.openingQty) || !isQty(r.incomingQty)) return;
        var sk = str(r.siteKey) || siteKey(site.company, site.country, site.marketplace);
        // Only this site's share of each STOCK lot is kept (the page's detail table reads exactly that); size stays bounded.
        var lots = (Array.isArray(a.reconciliation) ? a.reconciliation : []).filter(function (lot) { return lot && str(lot.lotId).indexOf('STOCK:') === 0; }).map(function (lot) {
          return { lotId: str(lot.lotId), warehouseId: str(lot.warehouseId), poolQty: lot.poolQty, unallocatedQty: lot.unallocatedQty,
            perSite: (Array.isArray(lot.perSite) ? lot.perSite : []).filter(function (p) { return p && p.siteKey === sk; }).map(function (p) { return { siteKey: p.siteKey, qty: p.qty }; }) };
        });
        adopted = { state: 'OK', reason: '', opening: r.openingQty, incoming: r.incomingQty, siteKey: sk, reconciliation: lots, version: a.version };
      });
    });
    if (adopted) return adopted;
    var reasons = lines.filter(function (l) { return l && l.blocked; }).map(function (l) { return str(l.blockedReason); }).filter(Boolean);
    if (lines.length && !reasons.length && lines.every(function (l) { return l && l.recommendationMode === 'STOCK_DISPLAY' && l.platformOverseasStatus && l.platformOverseasStatus.state === 'EMPTY'; })) {
      return { state: 'OK', reason: 'PLATFORM_STOCK_EMPTY', opening: 0, incoming: 0, siteKey: siteKey(site.company, site.country, site.marketplace), reconciliation: [], version: '' };
    }
    var why = reasons.join('; ') || lines.map(function (l) { return l && l.platformOverseasStatus && str(l.platformOverseasStatus.reason); }).filter(Boolean).join('; ') || 'ALLOCATION_SITE_NOT_CONFIRMED';
    return { state: 'UNALLOCATED', reason: why, opening: null, incoming: null, siteKey: siteKey(site.company, site.country, site.marketplace), reconciliation: [], version: '' };
  }
  // env = ONE complete (all pages joined, same dataVersion / date) STOCK_DISPLAY answer for one site.
  function opStockRowsFromEnvelope(env, ctx) {
    ctx = ctx || {};
    if (!env || env.success !== true || !isObj(env.data) || !Array.isArray(env.data.lines) || !isObj(env.meta)) throw err('OP_STOCK_ENVELOPE_INVALID');
    var meta = env.meta, scope = env.data.scope || {}, want = ctx.scope || {};
    if (meta.readPurpose !== 'STOCK_DISPLAY') throw err('OP_STOCK_READ_PURPOSE_UNSUPPORTED', str(meta.readPurpose));
    if (OP_STOCK_FORMULAS.indexOf(str(meta.warehouseAllocationVersion)) === -1) throw err('OP_STOCK_FORMULA_UNSUPPORTED', str(meta.warehouseAllocationVersion));
    if (str(scope.company) !== str(want.company) || str(scope.country) !== str(want.country) || str(scope.marketplace) !== str(want.marketplace)) throw err('OP_STOCK_SCOPE_MISMATCH');
    if (!validYmd(meta.calculationDate) || (ctx.calculationDate && meta.calculationDate !== ctx.calculationDate)) throw err('OP_STOCK_DATE_MISMATCH', str(meta.calculationDate));
    var site = { company: str(scope.company), country: str(scope.country), marketplace: str(scope.marketplace) };
    var sk = siteKey(site.company, site.country, site.marketplace), bySku = {}, skus = [];
    env.data.lines.forEach(function (line) {
      var sku = str(line && line.sku);
      if (!sku) throw err('OP_STOCK_LINE_WITHOUT_SKU');
      if (!bySku[sku]) { bySku[sku] = []; skus.push(sku); }
      bySku[sku].push(line);
    });
    return skus.sort().map(function (sku) {
      var f = opStockFields(bySku[sku], { company: site.company, country: site.country, marketplace: site.marketplace, sku: sku }, meta.calculationDate);
      var payload = { kind: OP_STOCK_VERSION, state: f.state, reason: f.reason, openingQty: f.opening, incomingQty: f.incoming, siteKey: f.siteKey,
        reconciliation: f.reconciliation, allocationVersion: f.version || str(meta.warehouseAllocationVersion), calculationDate: meta.calculationDate,
        calculationMonth: str(meta.calculationMonth) || null };
      var json = JSON.stringify(payload);
      if (json.length > MAX_CELL_CHARS) throw err('OP_STOCK_LINE_TOO_LARGE', sku + ' ' + json.length);
      return rowOf({ unit_key: ctx.unitKey, generation: ctx.generation, run_id: ctx.runId, row_kind: 'OP_STOCK',
        site_key: sk, company: site.company, country: site.country, marketplace: site.marketplace, sku: sku,
        inventory_condition: '', calculation_date: meta.calculationDate, calculated_at: ctx.calculatedAt,
        source_revision: ctx.sourceRevision, formula_version: OP_STOCK_VERSION,
        overseas_state: '', overseas_reason: '', overseas_opening_qty: null, overseas_base18_qty: null, overseas_warehouse_qty_json: '', overseas_receiver_count: null,
        factory_state: '', factory_reason: '', factory_cn_qty: null, factory_tw_qty: null, factory_pools_json: '', display_line_json: json });
    });
  }

  // ---- FULL-DISPLAY-CACHE-2: whole factory pool rows (FACTORY_POOL) ------------------------------------------------
  // A copy of factory-availability-feedback.js validate() (same checks, same refusals), applied on the server to the
  // factoryStockGuard.get display14 answer. A refusal fails the unit (nothing published, last success kept).
  var POOL_FIELDS = ['factory_current_stock', 'factory_reserved_stock', 'factory_available_stock', 'active_allocation_draft_qty', 'active_shipping_plan_qty', 'already_allocated_qty', 'available_to_allocate'];
  function poolNumeric(v, blankZero) {
    if (v == null || (typeof v === 'string' && v.trim() === '')) return blankZero ? 0 : null;
    var n = Number(v); return isFinite(n) && Math.floor(n) === n ? n : null;
  }
  function validateFactoryDisplay(res) {
    if (!res || res.success !== true) throw err('FACTORY_POOL_SERVER_REFUSED', str(res && (res.code || (res.error && res.error.code) || res.error)).slice(0, 80));
    var projection = res.data && res.data.display14;
    if (!projection || projection.display_only !== true || !projection.revision) throw err('FACTORY_POOL_DISPLAY_BUILD_UNAVAILABLE');
    var stockEnvelope = projection.stock, d = stockEnvelope && stockEnvelope.data, meta = stockEnvelope && stockEnvelope.meta;
    if (!stockEnvelope || stockEnvelope.success !== true || !d || !Array.isArray(d.factory_stock) || !Array.isArray(d.warehouses)) throw err('FACTORY_POOL_STOCK_UNAVAILABLE');
    if (!meta || !Array.isArray(meta.onlyRequested) || meta.onlyRequested.slice().sort().join(',') !== 'factory_stock,warehouses' || meta.siteScopeRequested || meta.siteScopeApplied) throw err('FACTORY_POOL_READ_SCOPE_UNVERIFIED');
    if (!d.capped || d.capped.factory_stock !== false || d.capped.warehouses !== false || !d.counts || d.counts.factory_stock !== d.factory_stock.length || d.counts.warehouses !== d.warehouses.length) throw err('FACTORY_POOL_ROWS_INCOMPLETE');
    var warehouseById = {};
    d.warehouses.forEach(function (w) { var id = str(w.warehouse_id); if (!id || warehouseById[id]) throw err('FACTORY_POOL_WAREHOUSE_AMBIGUOUS'); warehouseById[id] = w; });
    function factory(id) { var w = warehouseById[id]; if (!w) throw err('FACTORY_POOL_SOURCE_UNKNOWN'); return /^(true|yes|1|y)$/i.test(str(w.is_factory_warehouse)); }
    var g = res.data;
    if (!g || !Array.isArray(g.pool_keys) || !g.byPool || !g.inventory_snapshot_fingerprint) throw err('FACTORY_POOL_COMMITMENTS_UNAVAILABLE');
    var required = ['warehouses', 'factory_stock', 'shipping_allocation_drafts', 'shipping_allocation_draft_lines', 'shipping_plans', 'shipping_plan_lines'];
    if (!Array.isArray(g.tables_read) || required.some(function (t) { return g.tables_read.indexOf(t) === -1; })) throw err('FACTORY_POOL_COMMITMENTS_INCOMPLETE');
    var grouped = {};
    d.factory_stock.filter(function (r) { return factory(str(r.warehouse_id)); }).forEach(function (r) {
      var wh = str(r.warehouse_id), sku = str(r.sku);
      if (!wh || !sku) throw err('FACTORY_POOL_ROW_IDENTITY_MISSING');
      var current = poolNumeric(r.fac_current_stock != null ? r.fac_current_stock : r.current_stock, false);
      var reserved = poolNumeric(r.fac_reserved_stock != null ? r.fac_reserved_stock : r.reserved_stock, true);
      if (current === null || reserved === null || current < 0 || reserved < 0 || reserved > current) throw err('FACTORY_POOL_BALANCE_NEEDS_REVIEW');
      var key = 'WH:' + wh + '||' + sku, sum = grouped[key] || (grouped[key] = { current: 0, reserved: 0 });
      sum.current += current; sum.reserved += reserved;
    });
    var pools = [];
    g.pool_keys.forEach(function (key) {
      var p = g.byPool[key];
      var inferred = p && p.warehouse_id;
      if (!inferred && key.indexOf('WH:') === 0) inferred = key.slice(3).split('||')[0];
      if (inferred && !factory(inferred)) return;
      if (!p) throw err('FACTORY_POOL_NEEDS_REVIEW');
      var raw, q = {};
      for (var pk in p) if (Object.prototype.hasOwnProperty.call(p, pk)) q[pk] = p[pk];
      if (!p.pool_row_found) {
        var kp = key.indexOf('WH:') === 0 ? key.slice(3).split('||') : null;
        if (!kp || kp.length !== 2 || !kp[0] || !kp[1] || grouped[key] || p.factory_current_stock !== 0 || p.factory_reserved_stock !== 0) throw err('FACTORY_POOL_NEEDS_REVIEW');
        q.warehouse_id = kp[0]; q.sku = kp[1]; q.factory_stock_row = false;
        raw = { current: 0, reserved: 0 };
      } else {
        if (!p.warehouse_id || !p.sku) throw err('FACTORY_POOL_NEEDS_REVIEW');
        raw = grouped['WH:' + p.warehouse_id + '||' + p.sku];
        q.factory_stock_row = true;
      }
      if (!raw || POOL_FIELDS.some(function (n) { return poolNumeric(p[n], false) === null; })) throw err('FACTORY_POOL_QUANTITY_UNKNOWN');
      if (raw.current !== p.factory_current_stock || raw.reserved !== p.factory_reserved_stock || p.factory_available_stock !== raw.current - raw.reserved ||
          p.already_allocated_qty !== p.active_allocation_draft_qty + p.active_shipping_plan_qty || p.available_to_allocate !== p.factory_available_stock - p.already_allocated_qty) throw err('FACTORY_POOL_CHANGED_DURING_READ');
      var out = { warehouse_id: str(q.warehouse_id), sku: str(q.sku), factory_stock_row: q.factory_stock_row };
      POOL_FIELDS.forEach(function (n) { out[n] = p[n]; });
      pools.push(out);
    });
    Object.keys(grouped).forEach(function (key) { if (!g.byPool[key]) throw err('FACTORY_POOL_MISSING_FROM_COMMITMENTS'); });
    return { pools: pools, revision: str(projection.revision), fingerprint: str(g.inventory_snapshot_fingerprint) };
  }
  function factoryPoolRowsFrom(res, ctx) {
    ctx = ctx || {};
    var checked = validateFactoryDisplay(res), seen = {};
    var rows = checked.pools.slice().sort(function (a, b) { var x = a.sku + '|' + a.warehouse_id, y = b.sku + '|' + b.warehouse_id; return x < y ? -1 : x > y ? 1 : 0; }).map(function (p) {
      var id = 'pool||' + p.warehouse_id.toLowerCase(), k = id + '#' + p.sku.toUpperCase();
      if (seen[k]) throw err('FACTORY_POOL_DUPLICATE', k);
      seen[k] = 1;
      var json = JSON.stringify({ kind: FACTORY_POOL_VERSION, pool: p, revision: checked.revision, fingerprint: checked.fingerprint });
      if (json.length > MAX_CELL_CHARS) throw err('FACTORY_POOL_ROW_TOO_LARGE', k);
      return rowOf({ unit_key: ctx.unitKey, generation: ctx.generation, run_id: ctx.runId, row_kind: 'FACTORY_POOL',
        site_key: id, company: '', country: '', marketplace: '', sku: p.sku, inventory_condition: '',
        calculation_date: ctx.calculationDate, calculated_at: ctx.calculatedAt, source_revision: ctx.sourceRevision, formula_version: FACTORY_POOL_VERSION,
        overseas_state: '', overseas_reason: '', overseas_opening_qty: null, overseas_base18_qty: null, overseas_warehouse_qty_json: '', overseas_receiver_count: null,
        factory_state: '', factory_reason: '', factory_cn_qty: null, factory_tw_qty: null, factory_pools_json: '', display_line_json: json });
    });
    return { rows: rows, revision: checked.revision, fingerprint: checked.fingerprint };
  }
  function poolRowCountBySku(rows) {
    var out = {};
    (rows || []).forEach(function (r) { var k = str(r.sku).toUpperCase(); out[k] = (out[k] || 0) + 1; });
    return out;
  }

  // ---- factory rows: KMFSA with the page's own state rules -------------------------------------------------------
  // Same derivation as IR.factorySiteAllocation (inventory-replenishment.js): NO_FACTORY_STOCK / NOT_ELIGIBLE /
  // NO_FORECAST_DENOMINATOR / OK, UNAVAILABLE when the projection cannot run, NOT_APPLICABLE for LIKE_NEW.
  function factoryFields(K, projection, site) {
    if (str(site && site.inventoryCondition).toUpperCase() === 'LIKE_NEW') return { state: 'NOT_APPLICABLE', reason: 'LIKE_NEW_NOT_PLANNED', cn: null, tw: null, pools: null };
    if (!K || !projection) return { state: 'UNAVAILABLE', reason: 'FACTORY_PROJECTION_UNAVAILABLE', cn: null, tw: null, pools: null };
    var mine = K.siteFactoryAvailability(projection, site);
    var state = 'OK';
    if (!projection.pools.length) state = 'NO_FACTORY_STOCK';
    else if (mine.total === 0) {
      var eligibleAnywhere = false, zeroDenom = false;
      projection.pools.forEach(function (p) {
        if (p.eligibleSiteKeys.indexOf(mine.siteKey) !== -1) {
          eligibleAnywhere = true;
          if (p.unallocatedReason === 'ZERO_FORECAST_DENOMINATOR') zeroDenom = true;
        }
      });
      state = !eligibleAnywhere ? 'NOT_ELIGIBLE' : (zeroDenom ? 'NO_FORECAST_DENOMINATOR' : 'OK');
    }
    var pools = projection.pools.map(function (p) {
      return { warehouseId: p.warehouseId, sourceCountry: p.sourceCountry, availableQty: p.availableQty,
        allocatedToSite: p.allocations[mine.siteKey] === undefined ? null : p.allocations[mine.siteKey], unallocatedReason: p.unallocatedReason };
    });
    return { state: state, reason: state === 'OK' ? '' : state, cn: mine.cn, tw: mine.tw, pools: pools };
  }

  // input = { K (KMFSA), factoryRows (factory warehouses only), warehouses, sites (marketplace_skus rows), forecastRows,
  //           calculationMonth, ctx { unitKey, generation, runId, calculationDate, calculatedAt, sourceRevision } }
  function factoryRowsFor(input) {
    var K = input.K, ctx = input.ctx || {}, bySku = {}, out = [], seen = {};
    (input.sites || []).forEach(function (s) {
      var sku = str(s.sku);
      if (!sku || !str(s.company) || !str(s.country) || !str(s.marketplace)) return;
      (bySku[sku.toUpperCase()] = bySku[sku.toUpperCase()] || { sku: sku, sites: [] }).sites.push(s);
    });
    Object.keys(bySku).sort().forEach(function (k) {
      var group = bySku[k], projection = null;
      try {
        projection = K ? K.project({ sku: group.sku, factoryRows: input.factoryRows, warehouses: input.warehouses,
          sites: input.sites, forecastRows: input.forecastRows, calculationMonth: input.calculationMonth }) : null;
      } catch (e) { projection = null; }
      group.sites.forEach(function (s) {
        var cond = (str(s.inventory_condition !== undefined ? s.inventory_condition : s.inventoryCondition) || CONDITION_NEW).toUpperCase();
        // marketplaceId is part of KMFSA's site identity (MKT:id); the page passes it too (IR row scope.marketplaceId).
        var site = { company: str(s.company), country: str(s.country), marketplace: str(s.marketplace), sku: group.sku, inventoryCondition: cond,
          marketplaceId: str(s.marketplace_id !== undefined ? s.marketplace_id : s.marketplaceId) };
        var sk = siteKey(site.company, site.country, site.marketplace);
        var dedupe = sk + '#' + group.sku.toUpperCase() + '#' + cond;
        if (seen[dedupe]) return;
        seen[dedupe] = 1;
        var f = factoryFields(K, projection, site);
        out.push(rowOf({ unit_key: ctx.unitKey, generation: ctx.generation, run_id: ctx.runId, row_kind: 'FACTORY',
          site_key: sk, company: site.company, country: site.country, marketplace: site.marketplace, sku: group.sku,
          inventory_condition: cond, calculation_date: ctx.calculationDate, calculated_at: ctx.calculatedAt,
          source_revision: ctx.sourceRevision, formula_version: projection ? str(projection.version) : 'KMFSA_UNAVAILABLE',
          overseas_state: '', overseas_reason: '', overseas_opening_qty: null, overseas_base18_qty: null,
          overseas_warehouse_qty_json: '', overseas_receiver_count: null,
          factory_state: f.state, factory_reason: f.reason, factory_cn_qty: f.cn === undefined ? null : f.cn, factory_tw_qty: f.tw === undefined ? null : f.tw,
          factory_pools_json: f.pools ? JSON.stringify(f.pools) : '', display_line_json: '' }));
      });
    });
    return out;
  }

  function rowOf(o) { var r = {}; HEADERS.forEach(function (h) { r[h] = o[h] === undefined ? null : o[h]; }); return r; }
  function rowKey(r) { return [r.unit_key, r.generation, r.row_kind, r.site_key, str(r.sku).toUpperCase(), r.inventory_condition].join('#'); }
  // Uniqueness follows the existing identity: unit, generation, kind, site (company+country+marketplace), SKU, condition.
  function assertUniqueRows(rows) {
    var seen = {};
    (rows || []).forEach(function (r) { var k = rowKey(r); if (seen[k]) throw err('DUPLICATE_ROW_KEY', k); seen[k] = 1; });
    return true;
  }
  function rowToValues(r) { return HEADERS.map(function (h) { var v = r[h]; return v === null || v === undefined ? '' : v; }); }
  function valuesToRow(values) {
    var r = {};
    HEADERS.forEach(function (h, i) {
      var v = values[i];
      if (h === 'overseas_opening_qty' || h === 'overseas_base18_qty' || h === 'overseas_receiver_count' || h === 'factory_cn_qty' || h === 'factory_tw_qty') {
        r[h] = (v === '' || v === null || v === undefined) ? null : Number(v);
        if (r[h] !== null && !isWholeQty(r[h])) r[h] = null;
      } else r[h] = v === null || v === undefined ? '' : (h === 'calculated_at' && Object.prototype.toString.call(v) === '[object Date]' ? v.toISOString() : String(v));
    });
    return r;
  }

  // ---- publishing ------------------------------------------------------------------------------------------------
  // run = { runId, startedAtMs, startRevision, calculationDate, units:[unitKey], doneUnits:{unitKey:true},
  //         failedUnits:{unitKey:reason}, rowsWritten:{unitKey:n} }
  // currentRevision = kmSrcInventoryRevision_() now (string | false = write in flight | null = unreadable).
  // meta = the published pointer object ({ schema, units:{ unitKey:{ generation, startedAtMs, ... } } }).
  function publishDecision(run, unitKey, currentRevision, meta, readbackCount) {
    if (!run || !str(run.runId)) return { ok: false, reason: 'RUN_INVALID' };
    // r3 (Owner policy 2): nothing is published while the formal sheets are under controlled maintenance.
    if (maintenanceOf(meta)) return { ok: false, reason: 'MAINTENANCE_IN_PROGRESS' };
    if (currentRevision === false) return { ok: false, reason: 'SOURCE_REVISION_PENDING' };
    if (typeof currentRevision !== 'string' || !currentRevision) return { ok: false, reason: 'SOURCE_REVISION_UNAVAILABLE' };
    if (currentRevision !== run.startRevision) return { ok: false, reason: 'SOURCE_CHANGED_DURING_RUN' };
    if (run.failedUnits && run.failedUnits[unitKey]) return { ok: false, reason: 'UNIT_FAILED: ' + run.failedUnits[unitKey] };
    if (!run.doneUnits || run.doneUnits[unitKey] !== true) return { ok: false, reason: 'UNIT_INCOMPLETE' };
    var written = run.rowsWritten ? run.rowsWritten[unitKey] : undefined;
    if (!isWholeQty(written) || readbackCount !== written) return { ok: false, reason: 'READBACK_MISMATCH' };
    var current = meta && meta.units ? meta.units[unitKey] : null;
    // An older run never overwrites a newer generation, even when it finishes later.
    if (current && isFinite(current.startedAtMs) && current.startedAtMs >= run.startedAtMs) return { ok: false, reason: 'SUPERSEDED_BY_NEWER_GENERATION' };
    // r4 (SI-R3-01): only a run whose FULL source-site list was proven unambiguous may publish (checked last, so every
    // earlier refusal keeps its own reason).
    if (!validSiteCheck(run.siteCheck)) return { ok: false, reason: 'SITE_VALIDATION_MISSING' };
    return { ok: true, reason: '' };
  }
  // rowCountBySite (OVERSEAS units only) lets a reader prove it received every row of its site.
  function applyPublish(meta, unitKey, run, rowCount, nowIso, rowCountBySite) {
    var next = cloneMeta(meta), prev = next.units[unitKey] || null;
    // FULL-DISPLAY-CACHE-2: a unit kind computed under another business context (OP_STOCK: ORDER_PLANNING) records that
    // context's date / month; each kind records its own contract version (OVERSEAS / FACTORY unchanged).
    var ud = run.unitDates && isObj(run.unitDates[unitKey]) ? run.unitDates[unitKey] : null, ev = expectedVersions(unitKey), kind = unitKind(unitKey);
    next.units[unitKey] = { generation: run.runId, runId: run.runId, startedAtMs: run.startedAtMs, sourceRevision: run.startRevision,
      calculationDate: ud ? ud.calculationDate : run.calculationDate, calculationMonth: str(ud ? ud.calculationMonth : run.calculationMonth) || null, calculatedAt: nowIso, formulaVersion: ev.formula, displayVersion: ev.display,
      upstream: isObj(run.upstream) ? run.upstream : null, poolMeta: kind === 'FACTORY_POOL' && isObj(run.poolMeta) ? run.poolMeta : null,
      rowCountBySku: kind === 'FACTORY_POOL' && run.rowCountBySku && isObj(run.rowCountBySku[unitKey]) ? run.rowCountBySku[unitKey] : null,
      snapshotVersion: VERSION, rowCount: rowCount, rowCountBySite: isObj(rowCountBySite) ? rowCountBySite : null,
      displayMeta: run.displayMeta && isObj(run.displayMeta[unitKey]) ? displayMetaOf(run.displayMeta[unitKey]) : null,
      previousGeneration: prev ? prev.generation : null, siteCheck: validSiteCheck(run.siteCheck) ? run.siteCheck : null, lastError: null };
    delete next.pendingErrors[unitKey];
    return next;
  }
  // A failed run keeps the last success. Only the error is recorded next to it.
  function applyFailure(meta, unitKey, run, reason, nowIso) {
    var next = cloneMeta(meta), cur = next.units[unitKey];
    var e = { runId: run && run.runId || null, reason: str(reason) || 'UNKNOWN', at: nowIso };
    if (cur) cur.lastError = e; else next.pendingErrors[unitKey] = e;
    return next;
  }
  // r3 (Owner policy 2) controlled maintenance of the formal sheets. A direct edit is not a tracked writer, so it is
  // bracketed: begin -> every published unit reads STALE (MAINTENANCE_IN_PROGRESS) and nothing publishes; end -> the
  // source revision is advanced (98_), the record is closed and a full DAILY recompute is started.
  function maintenanceOf(meta) { return isObj(meta) && isObj(meta.maintenance) && meta.maintenance.active === true ? meta.maintenance : null; }
  function beginMaintenance(meta, nowIso, note) {
    var next = cloneMeta(meta);
    next.maintenance = { active: true, startedAt: nowIso, note: str(note).slice(0, 120) || null };
    return next;
  }
  function endMaintenance(meta, nowIso, revisionAfter) {
    var next = cloneMeta(meta), prev = isObj(next.maintenance) ? next.maintenance : {};
    next.maintenance = { active: false, startedAt: prev.startedAt || null, endedAt: nowIso, revisionAfter: str(revisionAfter) || null };
    return next;
  }
  function cloneMeta(meta) {
    var m = isObj(meta) ? JSON.parse(JSON.stringify(meta)) : {};
    if (!isObj(m.units)) m.units = {};
    if (!isObj(m.pendingErrors)) m.pendingErrors = {};
    m.schema = VERSION;
    return m;
  }

  // ---- reading ---------------------------------------------------------------------------------------------------
  // READY     : every needed unit is published, made from the CURRENT inventory source revision, today's Taipei date,
  //             and the same formula / display contract.
  // STALE     : a published value exists but one of those no longer holds. The value is still shown, with its time
  //             and its reason - never as current, never as plannable or shippable.
  // NOT_READY : a needed unit has never been published. There is no value to show and NO fallback recompute.
  function verdict(input) {
    input = input || {};
    var meta = input.meta, units = input.unitKeys || [], reasons = [], perUnit = {}, missing = [], mt = maintenanceOf(meta), unproven = false;
    units.forEach(function (u) {
      var m = meta && meta.units ? meta.units[u] : null;
      if (!m) { missing.push(u); perUnit[u] = { state: 'NOT_READY', reasons: ['NEVER_PUBLISHED'], lastError: meta && meta.pendingErrors ? meta.pendingErrors[u] || null : null }; return; }
      // r4 (SI-R3-01): a generation published without full-site evidence (r1-r3, or any unproven run) is not trusted: it
      // is answered as NOT_READY (no value shown, refresh asked), never READY or STALE-with-value.
      if (!validSiteCheck(m.siteCheck)) { missing.push(u); unproven = true; perUnit[u] = { state: 'NOT_READY', reasons: ['SITE_VALIDATION_MISSING'], generation: m.generation, lastError: m.lastError || null }; return; }
      var r = [];
      if (input.currentRevision === false) r.push('SOURCE_REVISION_PENDING');
      else if (typeof input.currentRevision !== 'string' || !input.currentRevision) r.push('SOURCE_REVISION_UNAVAILABLE');
      else if (input.currentRevision !== m.sourceRevision) r.push('SOURCE_REVISION_CHANGED');
      // FULL-DISPLAY-CACHE-2: a unit is compared with the business date of ITS OWN context (todayByKind), when given.
      var today = input.todayByKind && input.todayByKind[unitKind(u)] !== undefined ? input.todayByKind[unitKind(u)] : input.todayYmd, ev = expectedVersions(u);
      if (!validYmd(today)) r.push('BUSINESS_DATE_UNKNOWN');
      else if (m.calculationDate !== today) r.push('CALCULATION_DATE_OLD');
      if (m.formulaVersion !== ev.formula || m.displayVersion !== ev.display || m.snapshotVersion !== VERSION) r.push('CONTRACT_VERSION_CHANGED');
      if (m.lastError) r.push('LAST_REFRESH_FAILED');
      if (mt) r.push('MAINTENANCE_IN_PROGRESS');
      perUnit[u] = { state: r.length ? 'STALE' : 'READY', reasons: r, generation: m.generation, startedAtMs: isFinite(m.startedAtMs) ? m.startedAtMs : null, calculatedAt: m.calculatedAt,
        calculationDate: m.calculationDate, calculationMonth: m.calculationMonth || null, sourceRevision: m.sourceRevision, lastError: m.lastError || null };
      r.forEach(function (x) { if (reasons.indexOf(x) === -1) reasons.push(x); });
    });
    var state = missing.length ? 'NOT_READY' : (reasons.length ? 'STALE' : 'READY');
    if (unproven) reasons.unshift('SITE_VALIDATION_MISSING');
    if (missing.some(function (u) { return perUnit[u].reasons[0] === 'NEVER_PUBLISHED'; })) reasons.unshift('NEVER_PUBLISHED');
    return { state: state, reasons: reasons, units: perUnit, missingUnits: missing, maintenance: mt ? { startedAt: mt.startedAt || null } : null };
  }

  // Rows of the current generations for one site scope AND one inventory condition, checked again after the read (a
  // concurrent cleanup that shifted rows is refused instead of mixing two generations). SI-R1-01: the condition is part
  // of the identity all the way through - a LIKE_NEW row never answers a NEW question, and two rows for the same
  // (site, sku, condition) are refused, never resolved by row order.
  function pickScopeRows(rows, meta, scope) {
    var keys = unitKeysForScope(scope), sk = siteKey(scope.company, scope.country, scope.marketplace), out = { overseas: [], factory: [] };
    var cond = (str(scope.inventoryCondition) || CONDITION_NEW).toUpperCase();
    var gen = {}, seen = { OVERSEAS: {}, FACTORY: {} };
    keys.forEach(function (u) { var m = meta && meta.units ? meta.units[u] : null; gen[u] = m ? m.generation : null; });
    (rows || []).forEach(function (r) {
      if (r.site_key !== sk || str(r.inventory_condition).toUpperCase() !== cond) return;
      var kind = r.row_kind === 'OVERSEAS' && r.unit_key === keys[0] && gen[keys[0]] && r.generation === gen[keys[0]] ? 'OVERSEAS'
        : (r.row_kind === 'FACTORY' && r.unit_key === keys[1] && gen[keys[1]] && r.generation === gen[keys[1]] ? 'FACTORY' : null);
      if (!kind) return;
      var skuKey = str(r.sku).toUpperCase();
      if (seen[kind][skuKey]) throw err('SNAPSHOT_ROWS_DUPLICATE', kind + ' ' + sk + ' ' + skuKey + ' ' + cond);
      seen[kind][skuKey] = true;
      (kind === 'OVERSEAS' ? out.overseas : out.factory).push(r);
    });
    // r4 (SI-R3-01): rows of two source spellings under one site key are two sites merged; refused, never answered.
    var spell = {};
    out.overseas.concat(out.factory).forEach(function (r) { spell[[str(r.company), str(r.country), str(r.marketplace)].join('||')] = 1; });
    if (Object.keys(spell).length > 1) throw err('SNAPSHOT_SITE_AMBIGUOUS', sk);
    var m0 = meta && meta.units ? meta.units[keys[0]] : null, m1 = meta && meta.units ? meta.units[keys[1]] : null;
    var expected = m0 && isObj(m0.rowCountBySite) ? m0.rowCountBySite[sk] : undefined;
    if (cond === CONDITION_NEW && expected !== undefined && expected !== out.overseas.length) throw err('SNAPSHOT_ROWS_INCOMPLETE', sk);
    var expectedF = m1 && isObj(m1.rowCountBySite) ? m1.rowCountBySite[sk + '|' + cond] : undefined;
    if (expectedF !== undefined && expectedF !== out.factory.length) throw err('SNAPSHOT_ROWS_INCOMPLETE', 'FACTORY ' + sk + ' ' + cond);
    return out;
  }
  // Factory rows per site AND condition, the count a reader checks (SI-R1-01).
  function factoryRowCountBySite(rows) {
    var out = {};
    (rows || []).forEach(function (r) { var k = r.site_key + '|' + str(r.inventory_condition).toUpperCase(); out[k] = (out[k] || 0) + 1; });
    return out;
  }

  // The answer the page applies: the SAME envelope shape as the live SITE_INVENTORY_DISPLAY read, rebuilt from the
  // stored display lines, plus a siteAllocationSnapshot block that says how current it is.
  function toDisplayEnvelope(scope, picked, v, meta) {
    var lines = picked.overseas.slice().sort(function (a, b) { return a.sku < b.sku ? -1 : a.sku > b.sku ? 1 : 0; }).map(function (r) {
      var line = JSON.parse(r.display_line_json);
      return line;
    });
    var factoryBySku = {};
    picked.factory.forEach(function (r) {
      var fk = str(r.sku).toUpperCase();
      if (factoryBySku[fk]) throw err('SNAPSHOT_ROWS_DUPLICATE', 'FACTORY ' + fk);
      // FULL-DISPLAY-CACHE-1: the stored per-pool site detail (factory_pools_json) travels with the row. Unreadable ->
      // pools null with a reason, never a guessed list; the CN / TW answer above is unchanged.
      var pools = null, poolsReason = '';
      if (str(r.factory_pools_json)) {
        try { pools = JSON.parse(r.factory_pools_json); if (!Array.isArray(pools)) { pools = null; poolsReason = 'POOLS_NOT_A_LIST'; } }
        catch (e) { pools = null; poolsReason = 'POOLS_UNREADABLE'; }
      } else poolsReason = str(r.factory_state) === 'OK' || str(r.factory_state) === 'NO_FORECAST_DENOMINATOR' || str(r.factory_state) === 'NOT_ELIGIBLE' ? 'POOLS_NOT_STORED' : str(r.factory_state) || 'POOLS_NOT_STORED';
      factoryBySku[fk] = { state: r.factory_state, reason: r.factory_reason, cn: r.factory_cn_qty, tw: r.factory_tw_qty,
        generation: r.generation, calculatedAt: r.calculated_at, pools: pools, poolsReason: pools ? '' : poolsReason };
    });
    var keys = unitKeysForScope(scope), m0 = meta && meta.units ? meta.units[keys[0]] : null;
    return {
      success: true,
      data: { scope: { company: str(scope.company), country: str(scope.country), marketplace: str(scope.marketplace) }, lines: lines,
        pagination: { page: 1, size: lines.length, total: lines.length, totalPages: lines.length ? 1 : 0, unit: 'SKU' } },
      errors: [],
      meta: Object.assign({}, m0 && m0.displayMeta ? m0.displayMeta : {}, { readPurpose: 'SITE_INVENTORY_DISPLAY', siteInventoryDisplayVersion: DISPLAY_VERSION, source: 'site-allocation-snapshot',
        sourceRevision: m0 ? m0.sourceRevision : null, calculationDate: m0 ? m0.calculationDate : null,
        warehouseAllocationVersion: OVERSEAS_FORMULA,
        siteAllocationSnapshot: { version: VERSION, state: v.state, reasons: v.reasons, units: v.units, maintenance: v.maintenance || null, factoryBySku: factoryBySku,
          authority: 'DISPLAY_ONLY_NOT_RESERVATION_NOT_SHIPPING_AUTHORITY' } })
    };
  }

  // ---- FULL-DISPLAY-CACHE-2: Order Planning stock read and whole-pool read ----------------------------------------
  function pickOpRows(rows, meta, scope) {
    var u = opUnitKeysForScope(scope)[0], m = meta && meta.units ? meta.units[u] : null, sk = siteKey(scope.company, scope.country, scope.marketplace), out = [], seen = {};
    (rows || []).forEach(function (r) {
      if (!m || r.row_kind !== 'OP_STOCK' || r.unit_key !== u || r.generation !== m.generation || r.site_key !== sk) return;
      var k = str(r.sku).toUpperCase();
      if (seen[k]) throw err('SNAPSHOT_ROWS_DUPLICATE', 'OP_STOCK ' + sk + ' ' + k);
      seen[k] = 1; out.push(r);
    });
    var spell = {};
    out.forEach(function (r) { spell[[str(r.company), str(r.country), str(r.marketplace)].join('||')] = 1; });
    if (Object.keys(spell).length > 1) throw err('SNAPSHOT_SITE_AMBIGUOUS', sk);
    var expected = m && isObj(m.rowCountBySite) ? m.rowCountBySite[sk] : undefined;
    if (m && expected === undefined) throw err('SNAPSHOT_SITE_NOT_IN_UNIT', 'OP_STOCK ' + sk);
    if (expected !== undefined && expected !== out.length) throw err('SNAPSHOT_ROWS_INCOMPLETE', 'OP_STOCK ' + sk);
    return out;
  }
  function toOpStockEnvelope(scope, picked, v, meta) {
    var u = opUnitKeysForScope(scope)[0], m = meta && meta.units ? meta.units[u] : null;
    var rows = picked.slice().sort(function (a, b) { return a.sku < b.sku ? -1 : a.sku > b.sku ? 1 : 0; }).map(function (r) {
      var p;
      try { p = JSON.parse(r.display_line_json); } catch (e) { throw err('OP_STOCK_PAYLOAD_UNREADABLE', r.sku); }
      if (!isObj(p) || p.kind !== OP_STOCK_VERSION) throw err('OP_STOCK_PAYLOAD_KIND', r.sku);
      return { sku: str(r.sku), company: str(r.company), country: str(r.country), marketplace: str(r.marketplace), state: p.state, reason: p.reason,
        openingQty: isQty(p.openingQty) ? p.openingQty : null, incomingQty: isQty(p.incomingQty) ? p.incomingQty : null, siteKey: p.siteKey,
        reconciliation: Array.isArray(p.reconciliation) ? p.reconciliation : [], allocationVersion: p.allocationVersion,
        calculationDate: p.calculationDate, calculationMonth: p.calculationMonth || null, generation: r.generation, calculatedAt: r.calculated_at };
    });
    return { success: true, errors: [],
      data: { scope: { company: str(scope.company), country: str(scope.country), marketplace: str(scope.marketplace) }, rows: rows },
      meta: { view: 'ORDER_PLANNING_STOCK', source: 'site-allocation-snapshot', calculationDate: m ? m.calculationDate : null, calculationMonth: m ? m.calculationMonth || null : null,
        sourceRevision: m ? m.sourceRevision : null,
        siteAllocationSnapshot: { version: VERSION, view: 'ORDER_PLANNING_STOCK', contract: OP_STOCK_VERSION, state: v.state, reasons: v.reasons, units: v.units,
          maintenance: v.maintenance || null, authority: 'DISPLAY_ONLY_NOT_RESERVATION_NOT_SHIPPING_AUTHORITY' } } };
  }
  // Whole factory pools of the given SKUs from the published FACTORY_POOL generation, with that unit's own verdict.
  // Incomplete (row count per SKU differs) -> refused, never a partial table.
  function factoryPoolBlock(rows, meta, skus, pv) {
    var m = meta && meta.units ? meta.units[FACTORY_POOL_UNIT] : null, want = {}, bySku = {};
    (skus || []).forEach(function (s) { var k = str(s).toUpperCase(); if (k) want[k] = 1; });
    var block = { contract: FACTORY_POOL_VERSION, state: pv ? pv.state : 'NOT_READY', reasons: pv ? pv.reasons : ['NEVER_PUBLISHED'],
      generation: m ? m.generation : null, calculatedAt: m ? m.calculatedAt : null, revision: m && m.poolMeta ? m.poolMeta.revision || null : null, bySku: null };
    if (!m || !pv || pv.state === 'NOT_READY') return block;
    (rows || []).forEach(function (r) {
      if (r.row_kind !== 'FACTORY_POOL' || r.unit_key !== FACTORY_POOL_UNIT || r.generation !== m.generation) return;
      var k = str(r.sku).toUpperCase();
      if (!want[k]) return;
      var p;
      try { p = JSON.parse(r.display_line_json); } catch (e) { throw err('FACTORY_POOL_PAYLOAD_UNREADABLE', k); }
      if (!isObj(p) || p.kind !== FACTORY_POOL_VERSION || !isObj(p.pool)) throw err('FACTORY_POOL_PAYLOAD_KIND', k);
      (bySku[k] = bySku[k] || []).push(p.pool);
    });
    var counts = isObj(m.rowCountBySku) ? m.rowCountBySku : null;
    if (!counts) throw err('SNAPSHOT_ROWS_INCOMPLETE', 'FACTORY_POOL count missing');
    Object.keys(want).forEach(function (k) {
      var n = bySku[k] ? bySku[k].length : 0, exp = counts[k] === undefined ? 0 : counts[k];
      if (n !== exp) throw err('SNAPSHOT_ROWS_INCOMPLETE', 'FACTORY_POOL ' + k);
      if (!bySku[k]) bySku[k] = [];
    });
    block.bySku = bySku;
    return block;
  }

  // ---- r3 (SI-R2-03): one canonical site for validation, refresh, read and dedupe ---------------------------------
  // A requested site matches source sites by the case- and space-insensitive site key. Exactly one DISTINCT source
  // spelling -> that spelling (trimmed) is the site everywhere downstream; none -> SCOPE_UNKNOWN; two different
  // source spellings that collapse to one key (e.g. 'KM' and 'km' as two companies) -> SCOPE_AMBIGUOUS, refused,
  // never merged. The source value is used as is: no company is rewritten to lower case.
  function canonicalSite(sourceScopes, scope) {
    scope = scope || {};
    if (!str(scope.company) || !str(scope.country) || !str(scope.marketplace)) return { ok: false, code: 'SCOPE_INCOMPLETE' };
    var want = siteKey(scope.company, scope.country, scope.marketplace), found = {}, list = [];
    (sourceScopes || []).forEach(function (s) {
      if (siteKey(s.company, s.country, s.marketplace) !== want) return;
      var c = { company: str(s.company), country: str(s.country), marketplace: str(s.marketplace) }, k = [c.company, c.country, c.marketplace].join('||');
      if (!found[k]) { found[k] = 1; list.push(c); }
    });
    if (!list.length) return { ok: false, code: 'SCOPE_UNKNOWN' };
    if (list.length > 1) return { ok: false, code: 'SCOPE_AMBIGUOUS', candidates: list.length };
    return { ok: true, scope: list[0] };
  }
  // The read side has no source enumeration (READY must stay one property read + one row block). It resolves the
  // requested overseas unit against the PUBLISHED unit keys: exact key first, else the single published key that
  // matches case-insensitively; two such keys -> SCOPE_AMBIGUOUS; none -> the requested key (NOT_READY as before).
  function resolvePublishedUnit(meta, unitKey) {
    // Ambiguity is checked FIRST: an exact spelling of one of two colliding keys is still ambiguous.
    var units = (meta && meta.units) || {}, pend = (meta && meta.pendingErrors) || {};
    var low = str(unitKey).toLowerCase(), hits = {};
    Object.keys(units).concat(Object.keys(pend)).forEach(function (k) { if (k.toLowerCase() === low) hits[k] = 1; });
    var keys = Object.keys(hits);
    if (keys.length > 1) return { ok: false, code: 'SCOPE_AMBIGUOUS', candidates: keys.length };
    return { ok: true, unitKey: keys.length ? keys[0] : unitKey };
  }

  // ---- r4 (SI-R3-01): FULL source-site identity for a whole batch -----------------------------------------------
  // One rule for every writer path (DAILY, ON_DEMAND, queued follow-up, post-maintenance recompute) and the evidence a
  // reader requires. A source list is ambiguous when
  //   - two DIFFERENT exact spellings collapse onto one site key (KM/US/Amazon and KM/US/AMAZON), or
  //   - two DIFFERENT exact company / country spellings collapse onto one overseas unit (KM/US and km/US).
  // Either way the rows of two source sites would land in one published site / unit. The batch is refused as a whole
  // (the shared factory unit has every site as a receiver, so no partial batch is safe); nothing is merged, picked
  // first, re-cased or dropped. Exact duplicates of one spelling are not ambiguous.
  var SITE_CHECK_VERSION = 'FULL_SITE_IDENTITY_V1';
  function siteAmbiguities(scopes) {
    var bySite = {}, byUnit = {};
    (scopes || []).forEach(function (s) {
      if (!s || !str(s.company) || !str(s.country) || !str(s.marketplace)) return;
      var exact = [str(s.company), str(s.country), str(s.marketplace)].join('||');
      var sk = siteKey(s.company, s.country, s.marketplace), uk = overseasUnitKey(s.company, s.country), ul = uk.toLowerCase();
      (bySite[sk] = bySite[sk] || {})[exact] = 1;
      (byUnit[ul] = byUnit[ul] || {})[uk] = 1;
    });
    var sites = [], units = [];
    Object.keys(bySite).sort().forEach(function (k) { var sp = Object.keys(bySite[k]).sort(); if (sp.length > 1) sites.push({ siteKey: k, spellings: sp }); });
    Object.keys(byUnit).sort().forEach(function (k) { var sp = Object.keys(byUnit[k]).sort(); if (sp.length > 1) units.push({ unit: k, spellings: sp }); });
    return { ok: !sites.length && !units.length, sites: sites, units: units };
  }
  // The factory unit's receivers come from the marketplace listings, not from the site list. A listing that names a
  // listed site (same site key) or a listed company / country (same unit, any case) must use the SAME exact spelling,
  // otherwise its factory rows would land under a site in another spelling. Listings of unlisted sites are not shown
  // by this snapshot and are not judged here.
  function receiverAmbiguities(allScopes, listings) {
    var sites = {}, units = {}, rel = [];
    (allScopes || []).forEach(function (s) { sites[siteKey(s.company, s.country, s.marketplace)] = 1; units[overseasUnitKey(s.company, s.country).toLowerCase()] = 1; });
    (listings || []).forEach(function (l) {
      if (!l || !str(l.company) || !str(l.country) || !str(l.marketplace)) return;
      if (sites[siteKey(l.company, l.country, l.marketplace)] || units[overseasUnitKey(l.company, l.country).toLowerCase()]) rel.push({ company: l.company, country: l.country, marketplace: l.marketplace });
    });
    return siteAmbiguities((allScopes || []).concat(rel));
  }
  // The evidence a run carries once its full source list passed siteAmbiguities (stored with every published unit).
  function siteCheckFor(scopes, digest) {
    var a = siteAmbiguities(scopes);
    return a.ok ? { version: SITE_CHECK_VERSION, sites: (scopes || []).length, ambiguous: 0, digest: str(digest) || null } : null;
  }
  function validSiteCheck(c) { return isObj(c) && c.version === SITE_CHECK_VERSION && c.ambiguous === 0 && typeof c.sites === 'number' && c.sites > 0; }

  return {
    canonicalSite: canonicalSite, resolvePublishedUnit: resolvePublishedUnit,
    SITE_CHECK_VERSION: SITE_CHECK_VERSION, siteAmbiguities: siteAmbiguities, receiverAmbiguities: receiverAmbiguities, siteCheckFor: siteCheckFor, validSiteCheck: validSiteCheck,
    VERSION: VERSION, DISPLAY_VERSION: DISPLAY_VERSION, OVERSEAS_FORMULA: OVERSEAS_FORMULA, HEADERS: HEADERS, FACTORY_UNIT: FACTORY_UNIT,
    MAX_CELL_CHARS: MAX_CELL_CHARS, DISPLAY_META_KEYS: DISPLAY_META_KEYS, displayMetaOf: displayMetaOf, sameDisplayMeta: sameDisplayMeta,
    siteKey: siteKey, validYmd: validYmd, overseasUnitKey: overseasUnitKey, unitKeysForScope: unitKeysForScope, unitKeysForAll: unitKeysForAll,
    scopesForUnit: scopesForUnit, overseasFields: overseasFields, overseasRowsFromEnvelope: overseasRowsFromEnvelope,
    factoryFields: factoryFields, factoryRowsFor: factoryRowsFor, assertUniqueRows: assertUniqueRows, rowKey: rowKey,
    rowToValues: rowToValues, valuesToRow: valuesToRow,
    publishDecision: publishDecision, applyPublish: applyPublish, applyFailure: applyFailure,
    maintenanceOf: maintenanceOf, beginMaintenance: beginMaintenance, endMaintenance: endMaintenance,
    verdict: verdict, pickScopeRows: pickScopeRows, factoryRowCountBySite: factoryRowCountBySite, toDisplayEnvelope: toDisplayEnvelope,
    // FULL-DISPLAY-CACHE-2
    OP_STOCK_VERSION: OP_STOCK_VERSION, OP_STOCK_FORMULAS: OP_STOCK_FORMULAS.slice(), FACTORY_POOL_UNIT: FACTORY_POOL_UNIT, FACTORY_POOL_VERSION: FACTORY_POOL_VERSION,
    opStockUnitKey: opStockUnitKey, opUnitKeysForScope: opUnitKeysForScope, unitKind: unitKind, expectedVersions: expectedVersions, refreshUnitsForScope: refreshUnitsForScope,
    opStockFields: opStockFields, opStockRowsFromEnvelope: opStockRowsFromEnvelope, pickOpRows: pickOpRows, toOpStockEnvelope: toOpStockEnvelope,
    validateFactoryDisplay: validateFactoryDisplay, factoryPoolRowsFrom: factoryPoolRowsFrom, poolRowCountBySku: poolRowCountBySku, factoryPoolBlock: factoryPoolBlock
  };
});

return module.exports;
})();
// ============================================================
// Kitchen Mama Operation System - Apps Script
// 98_api_v1_site_allocation_snapshot.gs - SI-ALLOC-SNAPSHOT (CANDIDATE, not deployed)
// File name is a PROPOSAL: Codex confirms the prefix is free in the target project before any copy.
// ============================================================
//
// Site Inventory allocation DISPLAY snapshot: a versioned, derived copy of what the page already reads.
//
//   Overseas allocation : copied line-for-line from the existing SITE_INVENTORY_DISPLAY read
//                         (handleRecommendationWorkspaceGet_ through 43_'s shared-read io), never re-computed here.
//   Factory CN / TW     : KMFSA (bundle) over factory_stock / warehouses / marketplace_skus / fc_regular_forecast,
//                         with the page's own state rules (KMSAS.factoryFields).
//
// It is display only. It is not a reservation, not a plannable or shippable quantity, and Submit / Confirm keep
// re-validating their own sources. It never writes a source table: its only writes are the derived sheet
// site_allocation_snapshot, its own Script Properties (job state, published pointer) and its own continuation
// trigger.
//
// Reused, not re-built:
//   gapMaterializationDefaultIo_ / gapCalcResolveContext_ / gapEnumerateScopes_   (43_)  shared read + context
//   gapJobScriptLock_ / gapJobScriptProps_ / gapJobDeleteTriggersByHandler_     (46_)  execution lease, props, safe delete
//   (daily trigger: own Owner-run install / remove / verify below; 45_'s page cannot route it in Production)
//   kmSrcInventoryRevision_                                                      (01_)  the inventory source revision
//   KMSAS (candidate core, bundled) / KMFSA (bundle)
//
// Publishing is atomic per unit: rows of a new generation are appended first, read back and counted, and only then
// the published pointer (Script Property) is switched under the script lock. A reader only ever follows the pointer,
// so it never sees half a generation. An older run never overwrites a newer generation. A run whose inventory source
// revision moved publishes nothing; the last success stays visible as STALE with its time and reason.

var SIAS_SHEET_ = 'site_allocation_snapshot';
var SIAS_META_KEY_ = 'KM_SI_ALLOC_SNAP_META_V1';
var SIAS_JOB_KEY_ = 'KM_SI_ALLOC_SNAP_JOB_V1';
var SIAS_DAILY_HANDLER_ = 'runDailySiteAllocationSnapshot';
var SIAS_DISPLAY_PREVIEW_BUILD_ = 'SIAS-DISPLAY-PREVIEW-1';
var SIAS_CONTINUE_HANDLER_ = 'continueSiteAllocationSnapshotJob';
var SIAS_BUDGET_MS_ = 240000;            // same worker budget as the gap job (46_ GAP_JOB_WORKER_BUDGET_MS_)
var SIAS_CONTINUE_DELAY_MS_ = 1000;
var SIAS_BUSY_DELAY_MS_ = 60000;         // the shared gap lease is held: try again after a minute
var SIAS_SOURCE_RETRY_DELAY_MS_ = 120000; // a write was in flight: let it settle, then recompute from the start
var SIAS_MAX_SOURCE_RETRIES_ = 2;
var SIAS_MAX_PAGE_ATTEMPTS_ = 3;
var SIAS_STALE_JOB_MS_ = 900000;         // a non-terminal job not touched for 15 min is taken over (recovery)
var SIAS_LOCK_MS_ = 10000;
var SIAS_PAGE_SIZE_ = 8;                 // 42_ caps a SITE_INVENTORY_DISPLAY page at 8 SKUs

function siasStr_(v) { return String(v === undefined || v === null ? '' : v).trim(); }
function siasTerminal_(s) { return s === 'DONE' || s === 'PARTIAL' || s === 'FAILED' || s === 'CANCELLED'; }

// ---- default environment (production wiring). Tests inject their own. -------------------------------------------
function siasDefaultEnv_() {
  var props = gapJobScriptProps_();
  return {
    props: props,
    lease: function () { return gapJobScriptLock_(); },
    withScriptLock: function (ms, fn) {
      var l = LockService.getScriptLock(), held = false;
      try { held = l.tryLock(ms); return held ? fn() : { ok: false, reason: 'SCRIPT_LOCK_BUSY' }; } finally { if (held) l.releaseLock(); }
    },
    nowMs: function () { return new Date().getTime(); },
    nowIso: function () { return new Date().toISOString(); },
    inventoryRevision: function () { return typeof kmSrcInventoryRevision_ === 'function' ? kmSrcInventoryRevision_() : null; },
    // r3 (Owner policy 2): used ONLY by siasEndMaintenance_. The direct sheet edit is recorded as an inventory write through
    // the router's own writer hook (mark -> bump), so every inventory-revision consumer sees it, not only this snapshot.
    advanceRevision: function () {
      if (typeof kmSrcRevMark_ !== 'function' || typeof kmSrcRevBump_ !== 'function') throw new Error('SOURCE_REVISION_FUNCTIONS_MISSING');
      kmSrcRevBump_(kmSrcRevMark_('siteAllocationSnapshot.maintenance.end', {}));
    },
    context: function (startedAtMs) { return gapCalcResolveContext_('INVENTORY', startedAtMs); },
    // FULL-DISPLAY-CACHE-2: the Order Planning stock unit is read under the ORDER_PLANNING business context (the same
    // context the Order Planning page's STOCK_DISPLAY read is answered under), never under INVENTORY.
    opContext: function (startedAtMs) { return gapCalcResolveContext_('ORDER_PLANNING', startedAtMs); },
    // Whole factory pool view: the same server handler and the same body the page's factory-availability read sends
    // (KM.DB.factoryStockGuardGet({ display_snapshot: true })). The handler's source is not in this package (GS-DELTA U-2).
    factoryDisplay: function (ss) {
      return siasFactoryDisplayForTarget_(ss);
    },
    // Lineage of the gap runs this snapshot run comes after: both products DONE today for all sites, else null.
    upstreamNow: function (ms) { return siasUpstreamLineageNow_(ms); },
    io: function (ctx) { return gapMaterializationDefaultIo_(ctx); },
    enumerateScopes: function (ss) { return gapEnumerateScopes_(ss); },
    readFactoryInputs: function (ss) {
      var read = KMPS.readCanonicalSnapshots(ss, { only: ['factoryStock', 'warehouses', 'marketplaceSkus', 'fcRegularForecast', 'marketplaces', 'skuDetails'] });
      var s = (read && read.snapshots) || {};
      ['factoryStock','warehouses','marketplaceSkus','fcRegularForecast','marketplaces','skuDetails'].forEach(function (key) { if (!s[key] || !Array.isArray(s[key].headers) || !s[key].headers.length || !Array.isArray(s[key].rows)) throw siasStoreErr_('FACTORY_SOURCE_UNREADABLE:' + key); });
      return siasBindFactoryInputs_(ss, { factoryStock: recoWsToRowObjects_(s.factoryStock), warehouses: recoWsToRowObjects_(s.warehouses),
        marketplaceSkus: recoWsToRowObjects_(s.marketplaceSkus), fcRegularForecast: recoWsToRowObjects_(s.fcRegularForecast) }, recoWsToRowObjects_(s.marketplaces), recoWsToRowObjects_(s.skuDetails));
    },
    sheet: function (ss) { return siasRequireSheet_(ss); },
    workSheet: function (ss, state) { return siasWorkSheet_(ss, state); },
    flush: function () { SpreadsheetApp.flush(); },
    scheduleContinuation: function (ms) { ScriptApp.newTrigger(SIAS_CONTINUE_HANDLER_).timeBased().after(Math.max(1, ms || SIAS_CONTINUE_DELAY_MS_)).create(); },
    clearContinuations: function () { return gapJobDeleteTriggersByHandler_(SIAS_CONTINUE_HANDLER_); },
    kmsas: function () { return typeof KMSAS !== 'undefined' ? KMSAS : null; },
    kmfsa: function () { return typeof KMFSA !== 'undefined' ? KMFSA : null; },
    log: function (tag, o) { try { Logger.log('[SIAS] ' + tag + ' ' + JSON.stringify(o)); } catch (e) {} }
  };
}

// The sheet is created and its header row is set by the Owner (MANUAL-GS-UPDATE.md). The job never creates it.
function siasRequireSheet_(ss) {
  var raw = ss.getSheetByName(SIAS_SHEET_); if (!raw) throw siasStoreErr_('SNAPSHOT_SHEET_MISSING');
  var env = { props: gapJobScriptProps_() }; return siasSummaryView_(raw, KMSAS, function () { return siasSummaryAux_(ss, env, KMSAS); });
}

// ---- control state store (SI-R1-02) --------------------------------------------------------------------------------
// Script Properties allow about 9 KB per value and about 500 KB per store (developers.google.com/apps-script/guides/
// services/quotas; the limits can change). Job state and the published pointer grow with the number of sites, so they
// are kept through a small header value that is the ONLY atomic switch:
//   small value : header = { __siasStore: 2, inline: <json> }                       (one property write)
//   large value : chunks KEY:C:<gen>:<0000..> first, each <= 46_ GAP_JOB_PARTITION_SAFE_BYTES_, then the header
//                 { __siasStore: 2, gen, chunks, bytes, sum } - the switch - then chunks of older generations are
//                 removed, keeping the previous one so a reader that read the old header can still finish.
// A reader fails closed on a missing chunk or a byte / checksum mismatch; it never returns a partial mix. The chunking,
// UTF-8 length, checksum and padding helpers are 46_'s (gapJobChunkString_ / gapJobUtf8Len_ / gapJobFnv1a_ /
// gapJobPad4_), not a second copy. A value this feature cannot store safely is refused with
// SNAPSHOT_CONTROL_STATE_TOO_LARGE before anything is written; the previous header stays in force.
var SIAS_STORE_VERSION_ = 2;
var SIAS_KEY_MAX_BYTES_ = 120000;          // one logical value of this feature (job state or pointer)
var SIAS_STORE_TOTAL_SAFE_BYTES_ = 460800; // the whole project's store must stay below 450 KB after this write
function siasChunkBytes_() { return typeof GAP_JOB_PARTITION_SAFE_BYTES_ === 'number' ? GAP_JOB_PARTITION_SAFE_BYTES_ : 6912; }
function siasStoreErr_(code, detail) { var e = new Error(code + (detail ? ': ' + detail : '')); e.siasCode = code; return e; }
function siasChunkPrefix_(key) { return key + ':C:'; }
function siasReadHeader_(env, key) {
  var raw = env.props.get(key); if (!raw) return null;
  try { return JSON.parse(raw); } catch (e) { return { __corrupt: true, code: 'SNAPSHOT_CONTROL_STATE_CORRUPT' }; }
}
function siasReadJson_(env, key) {
  var h = siasReadHeader_(env, key);
  if (!h || h.__corrupt) return h;
  if (h.__siasStore !== SIAS_STORE_VERSION_) return h;            // r1 inline value: still readable
  if (typeof h.inline === 'string') { try { return JSON.parse(h.inline); } catch (e) { return { __corrupt: true, code: 'SNAPSHOT_CONTROL_STATE_CORRUPT' }; } }
  var parts = [], pre = siasChunkPrefix_(key) + h.gen + ':';
  for (var i = 0; i < h.chunks; i++) {
    var v = env.props.get(pre + gapJobPad4_(i));
    if (v === null || v === undefined) return { __corrupt: true, code: 'SNAPSHOT_CONTROL_STATE_CHUNK_MISSING' };
    parts.push(v);
  }
  var json = parts.join('');
  if (gapJobUtf8Len_(json) !== h.bytes || gapJobFnv1a_(json) !== h.sum) return { __corrupt: true, code: 'SNAPSHOT_CONTROL_STATE_CHECKSUM_MISMATCH' };
  try { return JSON.parse(json); } catch (e2) { return { __corrupt: true, code: 'SNAPSHOT_CONTROL_STATE_CORRUPT' }; }
}
function siasStoreBytes_(env) {
  if (!env.props.all) return null;
  var all = env.props.all() || {}, n = 0;
  Object.keys(all).forEach(function (k) { n += gapJobUtf8Len_(k) + gapJobUtf8Len_(String(all[k])); });
  return n;
}
function siasWriteJson_(env, key, o) {
  var json = JSON.stringify(o), bytes = gapJobUtf8Len_(json), max = siasChunkBytes_();
  if (bytes > SIAS_KEY_MAX_BYTES_) throw siasStoreErr_('SNAPSHOT_CONTROL_STATE_TOO_LARGE', key + ' ' + bytes + ' bytes');
  var inlineHeader = JSON.stringify({ __siasStore: SIAS_STORE_VERSION_, inline: json });
  var prev = siasReadHeader_(env, key), prevGen = prev && prev.__siasStore === SIAS_STORE_VERSION_ && typeof prev.gen === 'number' ? prev.gen : 0;
  if (gapJobUtf8Len_(inlineHeader) <= max) { env.props.set(key, inlineHeader); if (prevGen) siasPruneChunks_(env, key, null); return; }
  var used = siasStoreBytes_(env);
  if (used !== null && used + bytes + 512 > SIAS_STORE_TOTAL_SAFE_BYTES_) throw siasStoreErr_('SNAPSHOT_CONTROL_STATE_TOO_LARGE', 'store ' + used + ' + ' + bytes + ' bytes');
  var gen = prevGen + 1;
  var chunks = gapJobChunkString_(json, max), pre = siasChunkPrefix_(key) + gen + ':';
  for (var i = 0; i < chunks.length; i++) env.props.set(pre + gapJobPad4_(i), chunks[i]);
  env.props.set(key, JSON.stringify({ __siasStore: SIAS_STORE_VERSION_, gen: gen, chunks: chunks.length, bytes: bytes, sum: gapJobFnv1a_(json) }));
  siasPruneChunks_(env, key, { gen: gen, chunks: chunks.length });
}
// Removes this key's chunks except the current generation and the one before it (bounded to the exact key prefix).
// An inline write (current = null) keeps nothing: the header no longer points at any chunk.
function siasPruneChunks_(env, key, current) {
  if (!env.props.keys) return 0;
  var pre = siasChunkPrefix_(key), removed = 0;
  (env.props.keys() || []).forEach(function (k) {
    if (k.indexOf(pre) !== 0) return;
    var rest = k.slice(pre.length).split(':'), g = Number(rest[0]), idx = Number(rest[1]);
    var keep = !!current && (g === current.gen - 1 || (g === current.gen && idx < current.chunks));
    if (!keep) { try { env.props.del(k); removed++; } catch (e) {} }
  });
  return removed;
}
// The failure record must be writable when the full state is not (that is often WHY it failed). It is tiny and
// carries no site list; the published pointer is not touched by it.
function siasWriteFailureRecord_(env, state, reason) {
  try { siasWriteJson_(env, SIAS_JOB_KEY_, state); return null; } catch (e) {
    var compact = { runId: state.runId, mode: state.mode, status: 'FAILED', startedAtMs: state.startedAtMs, finishedAtMs: state.finishedAtMs,
      error: reason, controlStateError: (e && e.siasCode) || String(e && e.message || e).slice(0, 120), compact: true,
      units: state.units && state.units.length <= 40 ? state.units : null, pendingUnits: [], pendingAll: false };
    try { siasWriteJson_(env, SIAS_JOB_KEY_, compact); return compact.controlStateError; } catch (e2) {
      env.log('CONTROL_STATE_UNWRITABLE', { runId: state.runId, reason: reason });
      return 'SNAPSHOT_CONTROL_STATE_UNWRITABLE';
    }
  }
}

// ---- start (daily trigger, on-demand refresh) ---------------------------------------------------------------------
// mode DAILY     : every unit. Re-entry the same day is a no-op once every unit is published for today at the current
//                  revision (a duplicate trigger firing publishes nothing new).
// mode ON_DEMAND : the complete pool family of one site: OVERSEAS|company|country + FACTORY|ALL.
// An active job is never started twice; units it does not cover are queued and run when it ends.
function siasStart_(env, request) {
  request = request || {};
  var K = env.kmsas();
  if (!K) return { success: false, code: 'SNAPSHOT_RUNTIME_MISSING' };
  var mode = request.mode === 'DAILY' ? 'DAILY' : 'ON_DEMAND';
  var units, canonicalScope = null;
  // request.units is internal only (a queued follow-up run); a client names a site scope, never units.
  if (Array.isArray(request.internalUnits) && request.internalUnits.length) units = request.internalUnits.slice();
  else if (mode === 'ON_DEMAND') {
    // The snapshot covers NEW only; a LIKE_NEW (or other) view has nothing to refresh.
    var cond = String((request.scope && request.scope.inventoryCondition) || '').trim().toUpperCase();
    if (cond && cond !== 'NEW') return { success: true, status: 'NOT_APPLICABLE', inventoryCondition: cond };
    try { K.unitKeysForScope(request.scope || {}); } catch (e) { return { success: false, code: 'SCOPE_INCOMPLETE' }; }
    // r2: a client-named site must be one the source lists. An unknown site is refused before any job exists, so an
    // arbitrary scope can never start (or re-run) the shared factory unit. Read-only: one scope enumeration.
    // r3 (SI-R2-03): the SOURCE spelling of that site is used from here on (units, queue, dedupe, receipt); a spelling
    // that collapses onto two different source sites is refused as ambiguous, never merged.
    var sourceScopes;
    try { var ssv = env.io(env.context(env.nowMs())).openTarget(); sourceScopes = env.enumerateScopes(ssv) || []; }
    catch (e) { return { success: false, code: 'SCOPE_SOURCE_UNREADABLE' }; }
    var canon = K.canonicalSite(sourceScopes, request.scope);
    if (!canon.ok) return { success: false, code: canon.code };
    // r4 (SI-R3-01): the same full-list rule the worker applies; an ambiguous source never starts a run.
    if (!K.siteAmbiguities(sourceScopes).ok) return { success: false, code: 'SOURCE_SITE_AMBIGUOUS' };
    canonicalScope = canon.scope;
    units = K.refreshUnitsForScope(canonicalScope);   // FULL-DISPLAY-CACHE-2: + OP_STOCK|site + FACTORY_POOL|ALL
  }
  return env.withScriptLock(SIAS_LOCK_MS_, function () {
    if (siasReadJson_(env, SIAS_COMMIT_KEY_)) return { success: false, code: 'SNAPSHOT_PUBLICATION_IN_PROGRESS' };
    var now = env.nowMs(), state = siasReadJson_(env, SIAS_JOB_KEY_);
    if (state && state.__corrupt) return { success: false, code: 'SNAPSHOT_JOB_STATE_CORRUPT', detail: state.code || null };
    // r3 (Owner policy 2): while the formal sheets are under controlled maintenance nothing is started or queued; the
    // end of maintenance starts the full recompute itself.
    var metaM = siasReadJson_(env, SIAS_META_KEY_);
    if (metaM && !metaM.__corrupt && K.maintenanceOf(metaM)) return { success: false, code: 'MAINTENANCE_IN_PROGRESS' };
    if (siasJobLive_(state, now)) {
      // SI-R1-03: the running job is asked only about the units it does NOT already cover; those are queued and run
      // when it ends. Units it covers are reported as covered, never silently dropped.
      var queuedNow = [], coveredBefore = units ? units.every(function (u) { return siasJobCoversUnit_(state, u); }) : true;
      if (units) {
        var q = state.pendingUnits || [];
        units.forEach(function (u) { if (!siasJobCoversUnit_(state, u) && q.indexOf(u) === -1) { q.push(u); queuedNow.push(u); } });
        state.pendingUnits = q;
      } else if (!state.pendingAll && !(state.mode === 'DAILY' && !state.units)) { state.pendingAll = true; queuedNow.push('ALL'); }
      // A formal daily request arriving during a display preview keeps its real gap lineage for the follow-up.
      if (state.upstream && state.upstream.manualDisplayOnly && request.upstream && !request.upstream.manualDisplayOnly) {
        state.pendingAll = true; state.pendingUpstream = request.upstream;
        if (queuedNow.indexOf('ALL') < 0) queuedNow.push('ALL');
      }
      if (queuedNow.length) siasWriteJson_(env, SIAS_JOB_KEY_, state);
      return { success: true, status: 'ALREADY_RUNNING', runId: state.runId, queued: queuedNow.length > 0, queuedUnits: queuedNow,
        covered: coveredBefore };   // covered BEFORE this request; queuedUnits says what this request added
    }
    var revision = env.inventoryRevision();
    if (typeof revision === 'string' && revision) {
      // r2 quota: an ON_DEMAND request whose units are all already current (same business day, same source revision)
      // starts nothing, exactly like a duplicate daily firing. A client clicking on a READY site cannot buy a recompute.
      var ctx = env.context(now), meta = siasReadJson_(env, SIAS_META_KEY_) || {};
      if (meta.__corrupt) meta = {};
      var unitsAll = mode === 'DAILY' ? (meta.lastKnownUnits || null) : units;
      // r3 (SI-R2-01): skip only when the READER would answer READY for every needed unit - the same K.verdict, same
      // business date, same revision. A unit that is STALE for any reason (old contract, unresolved lastError, ...)
      // is recomputed; lastError is cleared only by a successful publish (K.applyPublish), never here.
      var fresh = unitsAll && unitsAll.length ? K.verdict({ meta: meta, unitKeys: unitsAll, currentRevision: revision, todayYmd: ctx && ctx.calculationDate, todayByKind: siasTodayByKind_(env, now) }) : null;
      // FULL-DISPLAY-CACHE-2: a gated DAILY start is skipped only when every unit was also made after the SAME gap runs.
      if (meta.storageVersion === 2 && fresh && meta.summarySchemaVersion === 4 && fresh.state === 'READY' && siasLineageCovers_(meta, unitsAll, request.upstream)) {
        return { success: true, status: 'SKIPPED_ALREADY_CURRENT', calculationDate: ctx.calculationDate };
      }
    }
    var runId = 'SIAS-' + now.toString(36) + '-' + Math.floor(now % 9973).toString(36);
    var next = { storageVersion: 2, runId: runId, mode: mode, status: 'QUEUED', startedAtMs: now, touchedAtMs: now, startRevision: null,
      calculationDate: null, calculationMonth: null, units: units || null, scopesDigest: null, cursor: { u: 0, s: 0, page: 1 },
      doneUnits: {}, failedUnits: {}, rowsWritten: {}, rowCountBySite: {}, pageAttempts: 0, sourceRetries: 0,
      pendingUnits: [], pendingAll: false, error: null, published: [], previousRunId: state ? state.runId : null,
      opContext: null, unitDates: {}, rowCountBySku: {}, poolMeta: null,
      upstream: request.upstream || siasUpstreamOf_(env, now) };
    siasWriteJson_(env, SIAS_JOB_KEY_, next);
    env.scheduleContinuation(SIAS_CONTINUE_DELAY_MS_);
    return { success: true, status: 'QUEUED', runId: runId, units: units || 'ALL', scope: canonicalScope };
  });
}

// A non-terminal job covers a unit when it will (re)publish it: it is in this run, queued after it, or the run is a
// DAILY run that has not listed its units yet / a full run is queued after it.
function siasJobCoversUnit_(job, unitKey) {
  if (!job || job.__corrupt || siasTerminal_(job.status)) return false;
  if (job.pendingAll) return true;
  if (job.mode === 'DAILY' && !job.units) return true;
  return (job.units || []).indexOf(unitKey) !== -1 || (job.pendingUnits || []).indexOf(unitKey) !== -1;
}
// r3 (SI-R2-02): ONE liveness rule, on the SERVER clock, for both start (take-over) and the job view (coverage).
// A non-terminal job not touched for SIAS_STALE_JOB_MS_ is dead: it covers nothing and the next start replaces it.
function siasJobLive_(job, nowMs) {
  return !!job && !job.__corrupt && !siasTerminal_(job.status) && typeof nowMs === 'number' && nowMs - (job.touchedAtMs || 0) < SIAS_STALE_JOB_MS_;
}
function siasJobView_(job, requiredUnits, nowMs) {
  if (!job) return null;
  if (job.__corrupt) return { status: 'CORRUPT', code: job.code || null, coversRequired: false, expired: false };
  var live = siasJobLive_(job, nowMs);
  var view = { runId: job.runId, status: job.status, mode: job.mode, units: job.units || null, pendingUnits: job.pendingUnits || [],
    pendingAll: !!job.pendingAll, error: job.error || null, controlStateError: job.controlStateError || null, finishedAtMs: job.finishedAtMs || null,
    expired: !siasTerminal_(job.status) && !live };
  if (requiredUnits) view.coversRequired = live && requiredUnits.every(function (u) { return siasJobCoversUnit_(job, u); });
  return view;
}

// FULL-DISPLAY-CACHE-6: 71_ reads the ACTIVE spreadsheet; the job's target is opened by id. Same book or refused (GS-DELTA E21).
// CODEX7: internal server-side read only. The public 71_ handler is unchanged.
// Use the same explicit target and canonical guard as the bound 42_ default I/O.
function siasFactoryDisplayForTarget_(ss) {
  if (typeof fsgDisplay14_ !== 'function') throw siasStoreErr_('FACTORY_POOL_HANDLER_MISSING');
  if (typeof prodExpectedDbId_ !== 'function' || typeof prodAssertDbTarget_ !== 'function') throw siasStoreErr_('FACTORY_POOL_TARGET_GUARD_MISSING');
  var expected, result;
  try {
    expected = prodExpectedDbId_();
    if (typeof expected !== 'string' || !expected.trim()) throw Error('TARGET_UNAVAILABLE');
    siasFactoryTargetCheck_(ss, { getId: function () { return expected; } });
    result = prodAssertDbTarget_(ss, expected);
    if (result === false || (result && (result.ok === false || result.success === false))) throw Error('TARGET_REFUSED');
  } catch (e) { throw siasStoreErr_('FACTORY_POOL_TARGET_MISMATCH'); }
  return siasFactoryDisplayUnwrap_(fsgDisplay14_(ss));
}
function siasFactoryTargetCheck_(active, target) {
  var a = null, t = null;
  try { a = active ? String(active.getId()) : null; t = target ? String(target.getId()) : null; } catch (e) { a = null; }
  if (!a || !t || a !== t) throw siasStoreErr_('FACTORY_POOL_TARGET_MISMATCH');
}
// FULL-DISPLAY-CACHE-5: the 71_ display answer at the boundary (see GS-DELTA E20). TextOutput-like -> parsed JSON; plain
// object -> as is; anything else, unreadable or non-JSON content -> a named refusal. Never a fabricated success.
function siasFactoryDisplayUnwrap_(r) {
  if (r && typeof r.getContent === 'function') {
    var t;
    try { t = r.getContent(); } catch (e) { throw siasStoreErr_('FACTORY_POOL_RESPONSE_UNREADABLE'); }
    var o;
    try { o = JSON.parse(String(t)); } catch (e2) { throw siasStoreErr_('FACTORY_POOL_RESPONSE_NOT_JSON'); }
    if (!o || typeof o !== 'object' || Array.isArray(o)) throw siasStoreErr_('FACTORY_POOL_RESPONSE_UNSUPPORTED');
    return o;
  }
  if (r && typeof r === 'object' && !Array.isArray(r)) return r;
  throw siasStoreErr_('FACTORY_POOL_RESPONSE_UNSUPPORTED');
}

// ---- worker --------------------------------------------------------------------------------------------------
function siasContinue_(env) {
  var K = env.kmsas();
  if (!K) return { success: false, code: 'SNAPSHOT_RUNTIME_MISSING' };
  var lease = env.lease();
  if (!lease.acquire(SIAS_LOCK_MS_)) { env.scheduleContinuation(SIAS_BUSY_DELAY_MS_); return { success: true, status: 'BUSY_RESCHEDULED' }; }
  var t0 = env.nowMs(), state = null;
  try {
    env.clearContinuations();
    state = siasReadJson_(env, SIAS_JOB_KEY_);
    if ((!state || state.__corrupt || siasTerminal_(state.status)) && !siasReadJson_(env, SIAS_COMMIT_KEY_)) return { success: true, status: state ? state.status || 'CORRUPT' : 'NO_JOB' };
    var commit = siasReadJson_(env, SIAS_COMMIT_KEY_);
    if (commit) {
      if (!state || state.__corrupt || state.storageVersion !== 2 || commit.__corrupt || commit.runId !== state.runId) return { success: false, code: 'SNAPSHOT_COMMIT_RECOVERY_REQUIRED' };
      var recoverSS = env.io(env.context(state.startedAtMs)).openTarget();
      return siasCommitPublication_(env, state, env.workSheet(recoverSS, state), env.sheet(recoverSS), commit);
    }
    if (state.storageVersion !== 2) return siasFail_(env, state, 'SNAPSHOT_STORAGE_UPGRADE_REQUIRED');
    var metaC = siasReadJson_(env, SIAS_META_KEY_);
    if (metaC && !metaC.__corrupt && K.maintenanceOf(metaC)) return siasFail_(env, state, 'MAINTENANCE_IN_PROGRESS');
    // A source change is decided against the revision the run STARTED with. The first worker execution fixes it.
    var rev = env.inventoryRevision();
    if (state.status === 'QUEUED') {
      if (typeof rev !== 'string' || !rev) return siasSourceNotReady_(env, state, rev === false ? 'SOURCE_REVISION_PENDING' : 'SOURCE_REVISION_UNAVAILABLE');
      var ctx0 = env.context(state.startedAtMs);
      if (!ctx0 || !ctx0.ok) return siasFail_(env, state, 'CALCULATION_CONTEXT_UNAVAILABLE');
      state.startRevision = rev; state.calculationDate = ctx0.calculationDate; state.calculationMonth = ctx0.calculationMonth;
      // FULL-DISPLAY-CACHE-2: the ORDER_PLANNING date / month is fixed here once, like the INVENTORY one above. Unavailable
      // -> only the OP_STOCK units fail (CALCULATION_CONTEXT_UNAVAILABLE); the other units are unaffected.
      var oc0 = null; try { oc0 = env.opContext ? env.opContext(state.startedAtMs) : null; } catch (eOc) { oc0 = null; }
      state.opContext = oc0 && oc0.ok !== false && oc0.calculationDate ? { calculationDate: oc0.calculationDate, calculationMonth: oc0.calculationMonth || null } : null;
      state.status = 'RUNNING';
    } else if (rev !== state.startRevision) {
      return siasSourceChanged_(env, state, rev);
    }
    var ctx = env.context(state.startedAtMs), io = env.io(ctx), ss = io.openTarget(), sheet = env.workSheet(ss, state);
    // SI-R1-02: the site list is NOT kept in job state (it grows with the number of sites). Every execution rebuilds it
    // from the source and checks it against the fingerprint the run started with; a different list is a source change.
    var allScopes = env.enumerateScopes(ss).map(function (s) { return { company: s.company, country: s.country, marketplace: s.marketplace }; });
    // r4: an exact repeat of one spelling is the same site, listed once (only DIFFERENT spellings are ambiguous).
    allScopes = allScopes.filter(function (s, i, a) { var k = [siasStr_(s.company), siasStr_(s.country), siasStr_(s.marketplace)].join('||');
      for (var j = 0; j < i; j++) if ([siasStr_(a[j].company), siasStr_(a[j].country), siasStr_(a[j].marketplace)].join('||') === k) return false; return true; });
    var digest = siasScopesDigest_(K, allScopes);
    if (!state.scopesDigest) state.scopesDigest = digest;
    else if (state.scopesDigest !== digest) return siasSourceChanged_(env, state, env.inventoryRevision());
    // r4 (SI-R3-01): the FULL source-site identity is checked before any unit is computed or published. An ambiguous
    // list fails the whole batch (the factory unit has every site as a receiver): last success kept, reason recorded.
    var amb = K.siteAmbiguities(allScopes);
    if (!amb.ok) {
      state.ambiguity = { sites: amb.sites.slice(0, 10), units: amb.units.slice(0, 10) };
      if (!state.units) {
        var known = (siasReadJson_(env, SIAS_META_KEY_) || {}).lastKnownUnits || [];
        state.units = K.unitKeysForAll(allScopes).concat(Array.isArray(known) ? known : []).filter(function (u, i, a) { return a.indexOf(u) === i; });
      }
      return siasFail_(env, state, 'SOURCE_SITE_AMBIGUOUS');
    }
    state.siteCheck = K.siteCheckFor(allScopes, digest);
    if (!state.units) state.units = K.unitKeysForAll(allScopes);
    var unitScopes = {};
    while (env.nowMs() - t0 < SIAS_BUDGET_MS_) {
      var unitKey = state.units[state.cursor.u];
      if (!unitKey) return siasFinish_(env, state, sheet, env.sheet(ss));
      if (unitKey === K.FACTORY_POOL_UNIT) {   // FULL-DISPLAY-CACHE-2
        siasRunFactoryPoolUnit_(env, K, state, sheet, unitKey, ss);
        siasAdvanceUnit_(state); siasTouch_(env, state); continue;
      }
      if (unitKey === K.FACTORY_UNIT) {
        siasRunFactoryUnit_(env, K, state, ss, sheet, unitKey, allScopes);
        siasAdvanceUnit_(state); siasTouch_(env, state); continue;
      }
      var scopes = unitScopes[unitKey] || (unitScopes[unitKey] = K.scopesForUnit(unitKey, allScopes));
      // A site the source does not know (no listed marketplace for this company/country) is dropped, never published as an empty unit.
      if (!scopes.length) { state.units.splice(state.cursor.u, 1); (state.droppedUnits = state.droppedUnits || []).push({ unit: unitKey, reason: 'UNIT_HAS_NO_SCOPES' }); siasTouch_(env, state); continue; }
      var scope = scopes[state.cursor.s];
      if (!scope) { state.doneUnits[unitKey] = true; state.rowsWritten[unitKey] = state.rowsWritten[unitKey] || 0; siasAdvanceUnit_(state); siasTouch_(env, state); continue; }
      var step = K.unitKind(unitKey) === 'OP_STOCK' ? siasRunOpSite_(env, K, state, ss, sheet, unitKey, scope) : siasRunPage_(env, K, state, io, ss, sheet, unitKey, scope);
      if (step === 'SOURCE_CHANGED') return siasSourceChanged_(env, state, env.inventoryRevision());
      siasTouch_(env, state);
    }
    siasWriteJson_(env, SIAS_JOB_KEY_, state);
    env.scheduleContinuation(SIAS_CONTINUE_DELAY_MS_);
    return { success: true, status: 'CONTINUING', runId: state.runId, cursor: state.cursor };
  } catch (e) {
    if (!state) return { success: false, code: 'SNAPSHOT_WORKER_ERROR', message: String(e && e.message || e) };
    return siasFail_(env, state, (e && e.siasCode) || ('WORKER_ERROR: ' + String(e && e.message || e).slice(0, 160)));
  } finally { lease.release(); }
}

// Order-independent fingerprint of the site list (46_'s FNV-1a over the sorted site keys).
function siasScopesDigest_(K, scopes) {
  // r4: exact (trimmed) spellings, so Amazon -> AMAZON between two executions is a source change, not the same list.
  var keys = scopes.map(function (s) { return [siasStr_(s.company), siasStr_(s.country), siasStr_(s.marketplace)].join('||'); }).sort();
  return keys.length + ':' + gapJobFnv1a_(keys.join('|'));
}
function siasTouch_(env, state) { state.touchedAtMs = env.nowMs(); siasWriteJson_(env, SIAS_JOB_KEY_, state); }
function siasAdvanceUnit_(state) { state.cursor = { u: state.cursor.u + 1, s: 0, page: 1 }; state.pageAttempts = 0; }

// FULL-DISPLAY-CACHE-5: one display page checked against the SAME join rules as the page's live reader
// (inventory-replenishment.js _irReadDisplayPages_) plus 42_'s ascending SKU order. Returns { ok, code } or
// { ok: true, last, next } where next is the small per-site record kept for the following page.
var SIAS_DISPLAY_MAX_PAGES_ = 1000;
function siasDisplayPageJoin_(state, unitKey, scope, env2) {
  var d = env2 && env2.data, p = d && d.pagination, m = (env2 && env2.meta) || {}, page = state.cursor.page;
  var sk = [siasStr_(scope.company), siasStr_(scope.country), siasStr_(scope.marketplace)].join('||');
  state.displayPages = state.displayPages || {};
  var prev = page === 1 ? null : state.displayPages[unitKey];
  if (page !== 1 && (!prev || prev.site !== sk || prev.page !== page - 1)) return { ok: false, code: 'DISPLAY_PAGE_SEQUENCE_LOST' };
  if (!p || !Array.isArray(d.lines) || p.unit !== 'SKU' || p.page !== page || p.size !== SIAS_PAGE_SIZE_ || !Number.isSafeInteger(p.total) || p.total < 0 ||
      p.totalPages !== Math.ceil(p.total / SIAS_PAGE_SIZE_) || p.totalPages > SIAS_DISPLAY_MAX_PAGES_) return { ok: false, code: 'DISPLAY_PAGINATION_INCOMPLETE' };
  var rev = typeof m.sourceRevision === 'string' ? m.sourceRevision.trim() : '';
  if (!rev) return { ok: false, code: 'DISPLAY_SOURCE_REVISION_MISSING' };
  if (prev && (p.total !== prev.total || p.totalPages !== prev.totalPages)) return { ok: false, code: 'DISPLAY_LISTINGS_CHANGED' };
  if (prev && rev !== prev.rev) return { ok: false, code: 'DISPLAY_SOURCE_CHANGED' };
  var skus = [], seen = {}, ids = {};
  for (var i = 0; i < d.lines.length; i++) {
    var ln = d.lines[i], s = siasStr_(ln && ln.sku), id = ln && ln.recommendationLineId;
    if (!s || !id || ids[id]) return { ok: false, code: 'DISPLAY_LINE_INCOMPLETE' };
    ids[id] = 1;
    if (!seen[s]) { seen[s] = 1; skus.push(s); }
  }
  skus.sort(function (a, b) { return a < b ? -1 : a > b ? 1 : 0; });
  if (skus.length !== Math.min(SIAS_PAGE_SIZE_, p.total - (page - 1) * SIAS_PAGE_SIZE_)) return { ok: false, code: 'DISPLAY_PAGE_SKUS_MISSING' };
  if (prev && skus.length && !(skus[0] > prev.lastSku)) return { ok: false, code: 'DISPLAY_SKU_ORDER_BROKEN' };
  var count = (prev ? prev.count : 0) + skus.length, last = page >= p.totalPages;
  if (last && count !== p.total) return { ok: false, code: 'DISPLAY_ROWS_INCOMPLETE' };
  return { ok: true, last: last, next: { site: sk, page: page, total: p.total, totalPages: p.totalPages, rev: rev, count: count, lastSku: skus.length ? skus[skus.length - 1] : (prev ? prev.lastSku : '') } };
}

// One SITE_INVENTORY_DISPLAY page of one site, exactly as the page asks for it.
function siasRunPage_(env, K, state, io, ss, sheet, unitKey, scope) {
  var env2;
  try {
    env2 = io.workspaceGet({ payload: { scope: { company: scope.company, country: scope.country, marketplace: scope.marketplace, inventoryCondition: 'NEW' },
      readPurpose: 'SITE_INVENTORY_DISPLAY', pagination: { page: state.cursor.page, size: SIAS_PAGE_SIZE_ } } }, ss);
  } catch (e) { env2 = { success: false, errors: [{ code: String(e && e.message || e).slice(0, 80) }] }; }
  var code = env2 && env2.success !== true ? siasStr_(env2 && env2.errors && env2.errors[0] && env2.errors[0].code) : '';
  if (code === 'INVENTORY_DISPLAY_SOURCE_UNCONFIRMED' || code === 'ONGOING_INPUT_DRIFT') return 'SOURCE_CHANGED';
  if (code === 'MISSING_SKU_MAPPING') { state.cursor.s++; state.cursor.page = 1; state.pageAttempts = 0; return 'SCOPE_EMPTY'; }
  if (code) {
    state.pageAttempts = (state.pageAttempts || 0) + 1;
    if (state.pageAttempts >= SIAS_MAX_PAGE_ATTEMPTS_) {
      state.failedUnits[unitKey] = 'PAGE_FAILED: ' + scope.company + '/' + scope.country + '/' + scope.marketplace + ' p' + state.cursor.page + ' ' + code;
      siasAdvanceUnit_(state);
    }
    return 'PAGE_RETRY';
  }
  // FULL-DISPLAY-CACHE-5: the live reader's own page-join rules, checked before anything is appended.
  var pj = siasDisplayPageJoin_(state, unitKey, scope, env2);
  if (!pj.ok) {
    state.failedUnits[unitKey] = 'PAGE_FAILED: ' + scope.company + '/' + scope.country + '/' + scope.marketplace + ' p' + state.cursor.page + ' ' + pj.code;
    siasAdvanceUnit_(state); return 'PAGE_RETRY';
  }
  var rows = K.overseasRowsFromEnvelope(env2, { scope: scope, unitKey: unitKey, generation: state.runId, runId: state.runId,
    calculationDate: state.calculationDate, calculatedAt: env.nowIso(), sourceRevision: state.startRevision, inventoryCondition: 'NEW' });
  K.assertUniqueRows(rows);
  state.displayMeta = state.displayMeta || {};
  if (!state.displayMeta[unitKey]) state.displayMeta[unitKey] = K.displayMetaOf(env2.meta);
  else if (!K.sameDisplayMeta(state.displayMeta[unitKey], env2.meta)) { state.failedUnits[unitKey] = 'DISPLAY_META_INCONSISTENT'; siasAdvanceUnit_(state); return 'PAGE_RETRY'; }
  siasAppend_(sheet, K, rows);
  var sk = K.siteKey(scope.company, scope.country, scope.marketplace);
  state.rowsWritten[unitKey] = (state.rowsWritten[unitKey] || 0) + rows.length;
  state.rowCountBySite[unitKey] = state.rowCountBySite[unitKey] || {};
  state.rowCountBySite[unitKey][sk] = (state.rowCountBySite[unitKey][sk] || 0) + rows.length;
  var p = env2.data.pagination || {};
  if (pj.last) { delete state.displayPages[unitKey]; state.cursor.s++; state.cursor.page = 1; } else { state.displayPages[unitKey] = pj.next; state.cursor.page++; }
  state.pageAttempts = 0;
  return 'PAGE_DONE';
}

function siasRunFactoryUnit_(env, K, state, ss, sheet, unitKey, allScopes) {
  var F = env.kmfsa();
  if (!F) { state.failedUnits[unitKey] = 'KMFSA_RUNTIME_MISSING'; return; }
  var inp = env.readFactoryInputs(ss);
  // r4 (SI-R3-01): the factory receivers (listings) of listed sites must use the listed spelling; otherwise the whole
  // batch fails like an ambiguous site list (thrown to siasContinue_, which records it via siasFail_).
  var ra = K.receiverAmbiguities(allScopes || [], inp.marketplaceSkus || []);
  if (!ra.ok) { state.ambiguity = { sites: ra.sites.slice(0, 10), units: ra.units.slice(0, 10), source: 'FACTORY_RECEIVERS' }; throw siasStoreErr_('SOURCE_SITE_AMBIGUOUS'); }
  var factoryIds = {};
  (inp.warehouses || []).forEach(function (w) {
    var flag = siasStr_(w.is_factory_warehouse).toLowerCase();
    if (flag === 'true' || flag === 'yes' || flag === '1' || flag === 'y') factoryIds[siasStr_(w.warehouse_id)] = true;
  });
  // The page feeds KMFSA only factory-warehouse rows (factory-availability-feedback validate()); the same here.
  var factoryRows = (inp.factoryStock || []).filter(function (r) { return factoryIds[siasStr_(r.warehouse_id)] === true; });
  var rows = K.factoryRowsFor({ K: F, factoryRows: factoryRows, warehouses: inp.warehouses, sites: inp.marketplaceSkus,
    forecastRows: inp.fcRegularForecast, calculationMonth: state.calculationMonth,
    ctx: { unitKey: unitKey, generation: state.runId, runId: state.runId, calculationDate: state.calculationDate, calculatedAt: env.nowIso(), sourceRevision: state.startRevision } });
  var diag = { rows: rows.length, states: {}, conditions: {}, likeNewNotApplicableRows: 0, unconfirmedQtyRows: 0, positiveTwRows: 0 };
  rows.forEach(function (r) { var condition = siasStr_(r.inventory_condition), status = siasStr_(r.factory_state), na = condition === 'LIKE_NEW' && status === 'NOT_APPLICABLE' && r.factory_reason === 'LIKE_NEW_NOT_PLANNED' && r.factory_cn_qty === null && r.factory_tw_qty === null; diag.states[status] = (diag.states[status] || 0) + 1; diag.conditions[condition] = (diag.conditions[condition] || 0) + 1; if (na) diag.likeNewNotApplicableRows++; else if (!Number.isSafeInteger(r.factory_cn_qty) || r.factory_cn_qty < 0 || !Number.isSafeInteger(r.factory_tw_qty)) diag.unconfirmedQtyRows++; if (r.factory_tw_qty > 0) diag.positiveTwRows++; });
  state.factoryDiagnostics = diag;
  try { siasSummaryEncode_(rows); } catch (e) { state.failedUnits[unitKey] = e && e.siasCode || 'FACTORY_STORAGE_PROJECTION_INVALID'; return; }
  K.assertUniqueRows(rows);
  siasAppend_(sheet, K, rows);
  state.rowsWritten[unitKey] = rows.length;
  state.rowCountBySite[unitKey] = K.factoryRowCountBySite(rows);   // per site AND condition (SI-R1-01)
  state.doneUnits[unitKey] = true;
}

// ---- FULL-DISPLAY-CACHE-2: Order Planning stock unit (OP_STOCK|company|country) --------------------------------
// One site per step: every STOCK_DISPLAY page of the site is read under the ORDER_PLANNING context and joined with the
// page's OWN checks (request-order.js _roAllocationPages_: same dataVersion / date on every page, page numbers and totals
// stable, at most 100 pages, unique line ids, line count = total), then adopted with the page's OWN rules
// (KMSAS.opStockRowsFromEnvelope). A site with no SKU mapping publishes 0 rows for that site (the page shows an error).
var SIAS_OP_PAGE_SIZE_ = 100, SIAS_OP_MAX_PAGES_ = 100;
var SIAS_OP_SOURCE_DRIFT_ = { INVENTORY_DISPLAY_SOURCE_UNCONFIRMED: 1, ONGOING_INPUT_DRIFT: 1 };
function siasOpJoinPages_(env, K, scope, state) {
  var ctx;
  try { ctx = env.opContext(state.startedAtMs); } catch (e) { return { ok: false, code: 'CALCULATION_CONTEXT_UNAVAILABLE' }; }
  if (!ctx || ctx.ok === false || ctx.calculationDate !== state.opContext.calculationDate) return { ok: false, code: 'CALCULATION_CONTEXT_CHANGED' };
  var io = env.io(ctx), ss = io.openTarget(), want = { company: scope.company, country: scope.country, marketplace: scope.marketplace };
  var lines = [], seen = {}, first = null, ver = null, total = null, pages = null;
  for (var page = 1; page <= SIAS_OP_MAX_PAGES_ && (pages === null || page <= pages); page++) {
    var r;
    try { r = io.workspaceGet({ payload: { scope: want, planningProduct: 'ORDER_PLANNING', readPurpose: 'STOCK_DISPLAY', filters: {}, pagination: { page: page, size: SIAS_OP_PAGE_SIZE_ }, include: { diagnostics: true } } }, ss); }
    catch (e2) { return { ok: false, code: 'OP_STOCK_READ_FAILED' }; }
    if (!r || r.success !== true) return { ok: false, code: siasStr_(r && r.errors && r.errors[0] && r.errors[0].code) || 'OP_STOCK_READ_FAILED' };
    var d = r.data, p = d && d.pagination, s = d && d.scope, m = r.meta;
    if (!m || K.OP_STOCK_FORMULAS.indexOf(m.warehouseAllocationVersion) === -1 || m.readPurpose !== 'STOCK_DISPLAY' || m.calculationDate !== ctx.calculationDate ||
        !d || !Array.isArray(d.lines) || d.dataVersion === undefined || d.dataVersion === null || !p || !s) return { ok: false, code: 'OP_STOCK_RESPONSE_INCOMPLETE' };
    if (s.company !== want.company || s.country !== want.country || s.marketplace !== want.marketplace) return { ok: false, code: 'OP_STOCK_SCOPE_MISMATCH' };
    var v = JSON.stringify([d.dataVersion, m.warehouseAllocationVersion, m.calculationDate, m.calculationMonth, m.planningCycle, m.readPurpose]);
    if (page === 1) { first = r; ver = v; total = p.total; pages = p.totalPages; }
    if (p.page !== page || p.size !== SIAS_OP_PAGE_SIZE_ || !Number.isSafeInteger(total) || total < 0 || !Number.isSafeInteger(pages) ||
        pages !== Math.ceil(total / SIAS_OP_PAGE_SIZE_) || pages > SIAS_OP_MAX_PAGES_ || p.total !== total || p.totalPages !== pages || ver !== v)
      return { ok: false, code: 'OP_STOCK_PAGINATION_CHANGED' };
    var expectedRows = Math.min(SIAS_OP_PAGE_SIZE_, Math.max(0, total - (page - 1) * SIAS_OP_PAGE_SIZE_));
    if (d.lines.length !== expectedRows) return { ok: false, code: 'OP_STOCK_ROWS_INCOMPLETE' };
    for (var i = 0; i < d.lines.length; i++) {
      var id = d.lines[i] && d.lines[i].recommendationLineId;
      if (typeof id !== 'string' || !id.trim() || Object.prototype.hasOwnProperty.call(seen, id)) return { ok: false, code: 'OP_STOCK_LINE_ID_INVALID' };
      seen[id] = true; lines.push(d.lines[i]);
    }
  }
  if (lines.length !== total) return { ok: false, code: 'OP_STOCK_ROWS_INCOMPLETE' };
  return { ok: true, env: { success: true, data: { scope: first.data.scope, lines: lines, dataVersion: first.data.dataVersion }, meta: first.meta } };
}
function siasRunOpSite_(env, K, state, ss, sheet, unitKey, scope) {
  var oc = state.opContext;
  if (!oc || !oc.calculationDate) { state.failedUnits[unitKey] = 'CALCULATION_CONTEXT_UNAVAILABLE'; siasAdvanceUnit_(state); return 'UNIT_FAILED'; }
  (state.unitDates = state.unitDates || {})[unitKey] = { calculationDate: oc.calculationDate, calculationMonth: oc.calculationMonth || null };
  var sk = K.siteKey(scope.company, scope.country, scope.marketplace);
  state.rowCountBySite[unitKey] = state.rowCountBySite[unitKey] || {};
  var got = siasOpJoinPages_(env, K, scope, state);
  if (!got.ok && SIAS_OP_SOURCE_DRIFT_[got.code] === 1) return 'SOURCE_CHANGED';
  if (!got.ok && got.code === 'MISSING_SKU_MAPPING') {
    state.rowCountBySite[unitKey][sk] = state.rowCountBySite[unitKey][sk] || 0;
    state.rowsWritten[unitKey] = state.rowsWritten[unitKey] || 0;
    state.cursor.s++; state.cursor.page = 1; state.pageAttempts = 0; return 'SCOPE_EMPTY';
  }
  var rows = null, code = got.ok ? '' : got.code;
  if (got.ok) {
    try {
      rows = K.opStockRowsFromEnvelope(got.env, { scope: scope, unitKey: unitKey, generation: state.runId, runId: state.runId,
        calculationDate: oc.calculationDate, calculatedAt: env.nowIso(), sourceRevision: state.startRevision });
      K.assertUniqueRows(rows);
    } catch (e) { code = (e && e.snapshotCode) || 'OP_STOCK_INVALID'; }
  }
  if (code) {
    state.pageAttempts = (state.pageAttempts || 0) + 1;
    if (state.pageAttempts >= SIAS_MAX_PAGE_ATTEMPTS_) { state.failedUnits[unitKey] = 'PAGE_FAILED: OP_STOCK ' + code; siasAdvanceUnit_(state); }
    return 'PAGE_RETRY';
  }
  siasAppend_(sheet, K, rows);
  state.rowsWritten[unitKey] = (state.rowsWritten[unitKey] || 0) + rows.length;
  state.rowCountBySite[unitKey][sk] = (state.rowCountBySite[unitKey][sk] || 0) + rows.length;
  state.cursor.s++; state.cursor.page = 1; state.pageAttempts = 0;
  return 'PAGE_DONE';
}
// ---- FULL-DISPLAY-CACHE-2: whole factory pool view (FACTORY_POOL|ALL) ----------------------------------------------
// One read of the display14 projection, validated with the page's OWN factory-availability rules; every factory pool
// becomes one row with its on-hand / reserved / available / draft / plan / allocated / plannable numbers. A refusal fails
// the unit (last success stays, reason recorded). It is display only: Submit / allocation keep their own live check.
function siasRunFactoryPoolUnit_(env, K, state, sheet, unitKey, ss) {
  var res;
  try { res = env.factoryDisplay(ss); } catch (e) { state.failedUnits[unitKey] = (e && e.siasCode) || 'FACTORY_POOL_READ_FAILED'; return; }
  var built;
  try { built = K.factoryPoolRowsFrom(res, { unitKey: unitKey, generation: state.runId, runId: state.runId, calculationDate: state.calculationDate, calculatedAt: env.nowIso(), sourceRevision: state.startRevision }); }
  catch (e2) { state.failedUnits[unitKey] = (e2 && e2.snapshotCode) || 'FACTORY_POOL_INVALID'; return; }
  K.assertUniqueRows(built.rows);
  siasAppend_(sheet, K, built.rows);
  state.rowsWritten[unitKey] = built.rows.length;
  state.rowCountBySku = state.rowCountBySku || {};
  state.rowCountBySku[unitKey] = K.poolRowCountBySku(built.rows);
  state.poolMeta = { revision: built.revision, fingerprint: built.fingerprint };
  state.doneUnits[unitKey] = true;
}

function siasAppend_(sheet, K, rows) {
  if (!rows.length) return;
  var values = rows.map(function (r) { return K.rowToValues(r); }), start = sheet.getLastRow() + 1;
  var needed = start + values.length - 1, max = sheet.getMaxRows();
  if (needed > max) sheet.insertRowsAfter(max, needed - max);
  sheet.getRange(start, 1, values.length, K.HEADERS.length).setValues(values);
}

// Count this generation's rows per unit from the sheet itself (not from the worker's own counter).
function siasReadbackCounts_(sheet, generation) {
  var last = sheet.getLastRow(), out = {};
  if (last < 2) return out;
  var v = sheet.getRange(2, 1, last - 1, 2).getValues();
  for (var i = 0; i < v.length; i++) { if (siasStr_(v[i][1]) === generation) { var u = siasStr_(v[i][0]); out[u] = (out[u] || 0) + 1; } }
  return out;
}

function siasFinish_(env, state, work, formal) {
  var K = env.kmsas(), counts = siasReadbackCounts_(work, state.runId), refused = {}, plan = null;
  var result = env.withScriptLock(SIAS_LOCK_MS_, function () {
    var meta = siasReadJson_(env, SIAS_META_KEY_) || {}, rev = env.inventoryRevision();
    if (meta.__corrupt) throw siasStoreErr_('SNAPSHOT_META_CORRUPT', meta.code);
    state.units.forEach(function (u) {
      var d = K.publishDecision(state, u, rev, meta, counts[u] || 0);
      if (!d.ok) refused[u] = d.reason;
    });
    if (Object.keys(refused).length) {
      Object.keys(refused).forEach(function (u) { meta = K.applyFailure(meta, u, state, refused[u], env.nowIso()); });
      siasWriteJson_(env, SIAS_META_KEY_, meta);
      return { ok: true, refused: true };
    }
    state.units.forEach(function (u) { meta = K.applyPublish(meta, u, state, counts[u] || 0, env.nowIso(), state.rowCountBySite[u] || null); });
    if (state.mode === 'DAILY') {
      Object.keys(meta.units).forEach(function (u) { if (state.units.indexOf(u) < 0) delete meta.units[u]; });
      Object.keys(meta.pendingErrors || {}).forEach(function (u) { if (state.units.indexOf(u) < 0) delete meta.pendingErrors[u]; });
      meta.lastKnownUnits = state.units.slice();
    }
    meta.storageVersion = 2; meta.summarySchemaVersion = 4;
    siasSummaryEncode_(siasPublicationRows_(formal, work, K, state, meta));
    plan = { storageVersion: 2, runId: state.runId, units: state.units.slice(), meta: meta, createdAtMs: env.nowMs(), attemptCount: 0 };
    // Persist the recovery plan before a public-sheet write. Readers refuse while it exists.
    siasWriteJson_(env, SIAS_COMMIT_KEY_, plan);
    return { ok: true };
  });
  if (!result || result.ok !== true) { env.scheduleContinuation(SIAS_CONTINUE_DELAY_MS_); return { success: true, status: 'FINISH_RESCHEDULED' }; }
  if (result.refused) {
    var sourceRefused = Object.keys(refused).some(function (u) { return refused[u] === 'SOURCE_CHANGED_DURING_RUN' || refused[u] === 'SOURCE_REVISION_PENDING'; });
    if (sourceRefused) return siasSourceChanged_(env, state, env.inventoryRevision());
    state.status = 'FAILED'; state.published = []; state.refused = refused; state.finishedAtMs = env.nowMs();
    siasWriteJson_(env, SIAS_JOB_KEY_, state);
    env.log('FINISH', { runId: state.runId, status: 'FAILED', published: [], refused: refused, formalSheetUnchanged: true });
    return { success: false, status: 'FAILED', published: [], refused: refused, formalSheetUnchanged: true };
  }
  return siasCommitPublication_(env, state, work, formal, plan);
}

// Replace each published unit's old rows after readback/pointer commit. Generations are NOT a global keep key:
// a failed unit may still point to an older generation without retaining old copies of every successful unit.
// Staging remains readable only through publication pointers; never clear the last success before a new one is ready.
function siasCleanup_(sheet, env, units) {
  try {
    var meta = siasReadJson_(env, SIAS_META_KEY_) || {}, live = Object.create(null), active = siasReadJson_(env, SIAS_JOB_KEY_);
    if (meta.__corrupt || (active && active.__corrupt)) { env.log('CLEANUP_SKIPPED', { reason: 'CONTROL_STATE_UNREADABLE' }); return; }
    Object.keys(meta.units || {}).forEach(function (u) {
      var m = meta.units[u];
      if (!m || !siasStr_(m.generation)) throw new Error('PUBLISHED_GENERATION_UNAVAILABLE');
      live[JSON.stringify([u, m.generation])] = true;
    });
    var staging = active && !siasTerminal_(active.status) ? siasStr_(active.runId) : '';
    var last = sheet.getLastRow(); if (last < 2) return;
    var keys = sheet.getRange(2, 1, last - 1, 2).getValues(), i = keys.length - 1, removed = 0;
    function keep(row) { return (staging && siasStr_(row[1]) === staging) || live[JSON.stringify([siasStr_(row[0]), siasStr_(row[1])])] === true; }
    while (i >= 0) {
      if (keep(keys[i])) { i--; continue; }
      var end = i; while (i >= 0 && !keep(keys[i])) i--;
      sheet.deleteRows(i + 3, end - i);
      removed += end - i;
    }
    env.log('SNAPSHOT_ROWS_REPLACED', { removedRows: removed, retainedRows: keys.length - removed });
  } catch (e) { env.log('CLEANUP_SKIPPED', { message: String(e && e.message || e) }); }
}

function siasStartQueued_(env, state) {
  var q = state.pendingUnits || [];
  if (state.pendingAll) {
    if (state.upstream && state.upstream.manualDisplayOnly && !state.pendingUpstream) return;
    siasStart_(env, { mode: 'DAILY', upstream: state.pendingUpstream }); return;
  }
  if (!q.length) return;
  siasStart_(env, { mode: 'ON_DEMAND', internalUnits: q });
}

function siasSourceNotReady_(env, state, reason) {
  state.touchedAtMs = env.nowMs(); state.waitReason = reason;
  siasWriteJson_(env, SIAS_JOB_KEY_, state);
  env.scheduleContinuation(SIAS_SOURCE_RETRY_DELAY_MS_);
  return { success: true, status: 'WAITING_FOR_SOURCE', reason: reason };
}

// The inventory source moved under the run: nothing of this run is published. Bounded restart from scratch.
function siasSourceChanged_(env, state, rev) {
  var K = env.kmsas();
  if ((state.sourceRetries || 0) < SIAS_MAX_SOURCE_RETRIES_) {
    var restarted = { storageVersion: 2, runId: state.runId + 'R' + ((state.sourceRetries || 0) + 1), mode: state.mode, status: 'QUEUED', startedAtMs: env.nowMs(),
      touchedAtMs: env.nowMs(), startRevision: null, calculationDate: null, calculationMonth: null, units: state.mode === 'DAILY' ? null : state.units,
      scopesDigest: null, cursor: { u: 0, s: 0, page: 1 }, doneUnits: {}, failedUnits: {}, rowsWritten: {}, rowCountBySite: {}, pageAttempts: 0,
      sourceRetries: (state.sourceRetries || 0) + 1, pendingUnits: state.pendingUnits || [], pendingAll: !!state.pendingAll, pendingUpstream: state.pendingUpstream || null, error: null, published: [],
      previousRunId: state.runId, opContext: null, unitDates: {}, rowCountBySku: {}, poolMeta: null, upstream: state.upstream || null };
    siasWriteJson_(env, SIAS_JOB_KEY_, restarted);
    env.scheduleContinuation(SIAS_SOURCE_RETRY_DELAY_MS_);
    return { success: true, status: 'SOURCE_CHANGED_RESTARTING', runId: restarted.runId };
  }
  return siasFail_(env, state, 'SOURCE_CHANGED_DURING_RUN');
}

function siasFail_(env, state, reason) {
  var K = env.kmsas();
  state.status = 'FAILED'; state.error = reason; state.finishedAtMs = env.nowMs();
  // SI-R1-02: never throws. The job record falls back to a compact one; the published pointer keeps the last success.
  var controlError = siasWriteFailureRecord_(env, state, reason), metaError = null;
  if (K && state.units) {
    try {
      env.withScriptLock(SIAS_LOCK_MS_, function () {
        var meta = siasReadJson_(env, SIAS_META_KEY_) || {};
        if (meta.__corrupt) { metaError = meta.code || 'SNAPSHOT_CONTROL_STATE_CORRUPT'; return { ok: false }; }
        state.units.forEach(function (u) { meta = K.applyFailure(meta, u, state, reason, env.nowIso()); });
        siasWriteJson_(env, SIAS_META_KEY_, meta);
        return { ok: true };
      });
    } catch (e) { metaError = (e && e.siasCode) || String(e && e.message || e).slice(0, 120); }
  }
  env.log('FAILED', { runId: state.runId, reason: reason, controlError: controlError, metaError: metaError });
  if (!controlError) { try { siasStartQueued_(env, state); } catch (e3) { env.log('QUEUED_START_FAILED', { message: String(e3 && e3.message || e3) }); } }
  return { success: true, status: 'FAILED', runId: state.runId, reason: reason, controlStateError: controlError, metaError: metaError };
}

// ---- reader ------------------------------------------------------------------------------------------------------
// Never computes. Reads the pointer, the current inventory revision and the rows of the current generations of the
// site's two units. NOT_READY has no rows and no fallback. STALE keeps the rows with their time and reason.
function siasGet_(env, body) {
  var K = env.kmsas();
  if (!K) return { success: false, errors: [{ code: 'SNAPSHOT_RUNTIME_MISSING' }] };
  if (siasReadJson_(env, SIAS_COMMIT_KEY_)) return { success: false, errors: [{ code: 'SNAPSHOT_PUBLICATION_IN_PROGRESS', message: 'Snapshot publication is completing. Retry shortly.' }] };
  var p = (body && body.payload) || {}, scope = p.scope || {};
  // FULL-DISPLAY-CACHE-2: two more read views. Without "view" the answer is exactly the Site Inventory one.
  var view = siasStr_(p.view);
  if (view === 'ORDER_PLANNING_STOCK') return siasGetOpStock_(env, K, scope);
  if (view === 'FACTORY_POOLS') return siasGetFactoryPools_(env, K, p.skus);
  if (view) return { success: false, errors: [{ code: 'SNAPSHOT_VIEW_UNSUPPORTED' }] };
  var cond = siasStr_(scope.inventoryCondition).toUpperCase() || 'NEW';
  if (cond !== 'NEW') return { success: true, data: null, meta: { siteAllocationSnapshot: { version: K.VERSION, state: 'NOT_APPLICABLE', reasons: ['CONDITION_NOT_SNAPSHOTTED'] } } };
  var units;
  try { units = K.unitKeysForScope(scope); } catch (e) { return { success: false, errors: [{ code: 'SCOPE_INCOMPLETE' }] }; }
  var meta = siasReadJson_(env, SIAS_META_KEY_);
  if (meta && meta.__corrupt) return { success: false, errors: [{ code: 'SNAPSHOT_META_CORRUPT', message: meta.code || '' }] };
  // r3 (SI-R2-03): the requested spelling is resolved to the PUBLISHED unit key (no source read on the fast path), and
  // the site is answered under that canonical company / country. Two published keys that differ only by case are
  // ambiguous and refused, never merged.
  var res = K.resolvePublishedUnit(meta, units[0]);
  if (!res.ok) return { success: false, errors: [{ code: res.code, message: 'More than one source site matches this spelling.' }] };
  if (res.unitKey !== units[0]) {
    var parts = res.unitKey.split('|');
    scope = { company: parts[1], country: parts[2], marketplace: siasStr_(scope.marketplace), inventoryCondition: scope.inventoryCondition };
    units = K.unitKeysForScope(scope);
  }
  var ctx = env.context(env.nowMs()), currentRevision = env.inventoryRevision();
  var v = K.verdict({ meta: meta, unitKeys: units, currentRevision: currentRevision, todayYmd: ctx && ctx.calculationDate });
  var jobView = siasJobView_(siasReadJson_(env, SIAS_JOB_KEY_), units, env.nowMs());
  var revisionToken = typeof currentRevision === 'string' ? currentRevision : (currentRevision === false ? 'PENDING' : 'UNAVAILABLE');
  if (v.state === 'NOT_READY') {
    return { success: true, data: null, meta: { siteAllocationSnapshot: { version: K.VERSION, state: 'NOT_READY', reasons: v.reasons, units: v.units,
      requiredUnits: units, currentSourceRevision: revisionToken, job: jobView, maintenance: v.maintenance || null } } };
  }
  // r2 (found by the page harness): a missing / unreadable snapshot sheet is answered as an error envelope with its
  // code, never thrown to the router (the page then shows ERROR; it never falls back to a recompute).
  var rows;
  try { var io = env.io(ctx), ss = io.openTarget(), sheet = env.sheet(ss); rows = siasReadScopeRows_(sheet, K, units, meta); }
  catch (e) { return { success: false, errors: [{ code: (e && e.siasCode) || 'SNAPSHOT_SHEET_UNREADABLE', message: 'Snapshot rows could not be read. Retry.' }] }; }
  var out;
  try {
    var picked = K.pickScopeRows(rows, meta, scope), first = picked.overseas[0] || picked.factory[0];
    // r3: answer under the source spelling of the marketplace too (the rows carry it); the site key is case-insensitive.
    // r4 (SI-R3-01): the last refresh found the source ambiguous; a spelling that differs from the stored rows cannot be
    // proven to mean this site any more, so it is refused (the exact stored spelling still reads, STALE with the reason).
    var le = meta.units && meta.units[units[0]] && meta.units[units[0]].lastError;
    if (first && le && le.reason === 'SOURCE_SITE_AMBIGUOUS' && [siasStr_(first.company), siasStr_(first.country), siasStr_(first.marketplace)].join('||') !== [siasStr_(scope.company), siasStr_(scope.country), siasStr_(scope.marketplace)].join('||'))
      return { success: false, errors: [{ code: 'SCOPE_AMBIGUOUS', message: 'The source lists more than one site for this spelling.' }] };
    if (first && siasStr_(first.marketplace)) scope = { company: scope.company, country: scope.country, marketplace: siasStr_(first.marketplace), inventoryCondition: scope.inventoryCondition };
    out = K.toDisplayEnvelope(scope, picked, v, meta);
  }
  catch (e) { return { success: false, errors: [{ code: (e && e.snapshotCode) || 'SNAPSHOT_ROWS_INCOMPLETE', message: 'Snapshot rows are not consistent. Retry.' }] }; }
  out.meta.siteAllocationSnapshot.job = jobView;
  out.meta.siteAllocationSnapshot.requiredUnits = units;
  out.meta.siteAllocationSnapshot.currentSourceRevision = revisionToken;
  out.meta.siteAllocationSnapshot.manualDisplayOnly = units.some(function (u) { var m = meta.units && meta.units[u]; return !!(m && m.upstream && m.upstream.manualDisplayOnly); });
  return out;
}

// Reads the key columns once, then only the row blocks of this site's current generations.
function siasReadScopeRows_(sheet, K, units, meta) {
  var last = sheet.getLastRow(); if (last < 2) return [];
  var keys = sheet.getRange(2, 1, last - 1, 5).getValues(), want = {}, idx = [];
  units.forEach(function (u) { var m = meta.units && meta.units[u]; if (m) want[u + '#' + m.generation] = true; });
  for (var i = 0; i < keys.length; i++) if (want[siasStr_(keys[i][0]) + '#' + siasStr_(keys[i][1])]) idx.push(i);
  var out = [], j = 0;
  while (j < idx.length) {
    var start = idx[j], end = start;
    while (j + 1 < idx.length && idx[j + 1] === end + 1) { j++; end++; }
    j++;
    var block = sheet.getRange(start + 2, 1, end - start + 1, K.HEADERS.length).getValues();
    block.forEach(function (vals) { out.push(K.valuesToRow(vals)); });
  }
  return out;
}

// FULL-DISPLAY-CACHE-2: Order Planning stock view of one site. The verdict compares the unit with the ORDER_PLANNING
// business date (todayByKind), the current source revision and its own contract version.
function siasTodayByKind_(env, ms) {
  var c = null;
  try { c = env.opContext ? env.opContext(ms) : null; } catch (e) { c = null; }
  return { OP_STOCK: c && c.ok !== false && c.calculationDate ? c.calculationDate : null };
}
function siasGetOpStock_(env, K, scope) {
  var units;
  try { units = K.opUnitKeysForScope(scope); } catch (e) { return { success: false, errors: [{ code: 'SCOPE_INCOMPLETE' }] }; }
  var meta = siasReadJson_(env, SIAS_META_KEY_);
  if (meta && meta.__corrupt) return { success: false, errors: [{ code: 'SNAPSHOT_META_CORRUPT' }] };
  var res = K.resolvePublishedUnit(meta, units[0]);
  if (!res.ok) return { success: false, errors: [{ code: res.code }] };
  if (res.unitKey !== units[0]) { var parts = res.unitKey.split('|'); scope = { company: parts[1], country: parts[2], marketplace: siasStr_(scope.marketplace) }; units = [res.unitKey]; }
  var now = env.nowMs(), currentRevision = env.inventoryRevision();
  var v = K.verdict({ meta: meta, unitKeys: units, currentRevision: currentRevision, todayYmd: null, todayByKind: siasTodayByKind_(env, now) });
  var jobView = siasJobView_(siasReadJson_(env, SIAS_JOB_KEY_), units, now);
  var revisionToken = typeof currentRevision === 'string' ? currentRevision : (currentRevision === false ? 'PENDING' : 'UNAVAILABLE');
  if (v.state === 'NOT_READY') {
    return { success: true, data: null, meta: { view: 'ORDER_PLANNING_STOCK', siteAllocationSnapshot: { version: K.VERSION, view: 'ORDER_PLANNING_STOCK', contract: K.OP_STOCK_VERSION,
      state: 'NOT_READY', reasons: v.reasons, units: v.units, requiredUnits: units, currentSourceRevision: revisionToken, job: jobView } } };
  }
  var rows;
  try { var io = env.io(env.context(now)), ss = io.openTarget(), sheet = env.sheet(ss); rows = siasReadScopeRows_(sheet, K, units, meta); }
  catch (e2) { return { success: false, errors: [{ code: (e2 && e2.siasCode) || 'SNAPSHOT_SHEET_UNREADABLE' }] }; }
  var out;
  try {
    var picked = K.pickOpRows(rows, meta, scope);
    if (picked[0] && siasStr_(picked[0].marketplace)) scope = { company: scope.company, country: scope.country, marketplace: siasStr_(picked[0].marketplace) };
    out = K.toOpStockEnvelope(scope, picked, v, meta);
  } catch (e3) { return { success: false, errors: [{ code: (e3 && e3.snapshotCode) || 'SNAPSHOT_ROWS_INCOMPLETE' }] }; }
  out.meta.siteAllocationSnapshot.job = jobView;
  out.meta.siteAllocationSnapshot.requiredUnits = units;
  out.meta.siteAllocationSnapshot.currentSourceRevision = revisionToken;
  out.meta.siteAllocationSnapshot.manualDisplayOnly = units.some(function (u) { var m = meta.units && meta.units[u]; return !!(m && m.upstream && m.upstream.manualDisplayOnly); });
  return out;
}
// FULL-DISPLAY-CACHE-2: whole factory pools of 1..50 named SKUs. Only the key columns are scanned; only the matching
// rows of the published FACTORY_POOL generation are read. A SKU whose published row count differs is refused.
var SIAS_POOL_MAX_SKUS_ = 50;
function siasGetFactoryPools_(env, K, skus) {
  if (!Array.isArray(skus) || !skus.length || skus.length > SIAS_POOL_MAX_SKUS_) return { success: false, errors: [{ code: 'SNAPSHOT_SKUS_INVALID' }] };
  var want = {}, list = [];
  for (var i = 0; i < skus.length; i++) {
    var s = siasStr_(skus[i]);
    if (!s || s.length > 80 || typeof skus[i] !== 'string') return { success: false, errors: [{ code: 'SNAPSHOT_SKUS_INVALID' }] };
    var k = s.toUpperCase(); if (!want[k]) { want[k] = true; list.push(s); }
  }
  var meta = siasReadJson_(env, SIAS_META_KEY_);
  if (meta && meta.__corrupt) return { success: false, errors: [{ code: 'SNAPSHOT_META_CORRUPT' }] };
  var now = env.nowMs(), ctx = env.context(now), currentRevision = env.inventoryRevision(), units = [K.FACTORY_POOL_UNIT];
  var v = K.verdict({ meta: meta, unitKeys: units, currentRevision: currentRevision, todayYmd: ctx && ctx.calculationDate });
  var jobView = siasJobView_(siasReadJson_(env, SIAS_JOB_KEY_), units, now);
  var revisionToken = typeof currentRevision === 'string' ? currentRevision : (currentRevision === false ? 'PENDING' : 'UNAVAILABLE');
  var block;
  try {
    var rows = [];
    if (v.state !== 'NOT_READY') { var io = env.io(ctx), ss = io.openTarget(), sheet = env.sheet(ss); rows = siasReadPoolRows_(sheet, K, meta, want); }
    block = K.factoryPoolBlock(rows, meta, list, v);
  } catch (e) { return { success: false, errors: [{ code: (e && (e.snapshotCode || e.siasCode)) || 'SNAPSHOT_ROWS_INCOMPLETE' }] }; }
  return { success: true, data: { pools: block }, meta: { view: 'FACTORY_POOLS', siteAllocationSnapshot: { version: K.VERSION, view: 'FACTORY_POOLS', contract: K.FACTORY_POOL_VERSION,
    state: v.state, reasons: v.reasons, units: v.units, requiredUnits: units, currentSourceRevision: revisionToken, job: jobView,
    authority: 'DISPLAY_ONLY_NOT_RESERVATION_NOT_SHIPPING_AUTHORITY' } } };
}
function siasReadPoolRows_(sheet, K, meta, want) {
  var m = meta && meta.units ? meta.units[K.FACTORY_POOL_UNIT] : null, last = sheet.getLastRow();
  if (!m || last < 2) return [];
  var keys = sheet.getRange(2, 1, last - 1, 9).getValues(), idx = [];
  for (var i = 0; i < keys.length; i++) if (siasStr_(keys[i][0]) === K.FACTORY_POOL_UNIT && siasStr_(keys[i][1]) === m.generation && want[siasStr_(keys[i][8]).toUpperCase()]) idx.push(i);
  var out = [], j = 0;
  while (j < idx.length) {
    var start = idx[j], end = start;
    while (j + 1 < idx.length && idx[j + 1] === end + 1) { j++; end++; }
    j++;
    sheet.getRange(start + 2, 1, end - start + 1, K.HEADERS.length).getValues().forEach(function (vals) { out.push(K.valuesToRow(vals)); });
  }
  return out;
}

function siasStatus_(env) {
  var job = siasReadJson_(env, SIAS_JOB_KEY_), meta = siasReadJson_(env, SIAS_META_KEY_) || {};
  if (meta.__corrupt) return { success: false, errors: [{ code: 'SNAPSHOT_META_CORRUPT', message: meta.code || '' }] };
  return { success: true, data: { job: siasJobView_(job, null, env.nowMs()), units: meta.units || {}, pendingErrors: meta.pendingErrors || {} } };
}

// ---- public entry points (router + triggers) ---------------------------------------------------------------------
// NATIVE-LIVE-2 (ND-1 / ND-2): the three ROUTED answers leave through a public filter. Live has one shared login, so a
// signed-in browser cannot be scoped per person; the filter therefore keeps only what the requesting site's page
// needs (its own display rows / units, which the shared login could already read) and reduces everything else to fixed
// codes: no other site's unit keys, no queued-unit lists, no per-unit table of all sites, no raw error text. This is NOT
// per-person isolation. The internal functions (siasGet_ / siasStatus_ / siasStart_) and the Owner editor entry points
// are unchanged.
var SIAS_REFRESH_PAUSE_KEY_ = 'KM_SI_ALLOC_SNAP_REFRESH_PAUSED';   // 'TRUE' -> on-demand refresh refused (measurement)
var SIAS_PUBLIC_MESSAGES_ = {
  SCOPE_AMBIGUOUS: 'The source lists more than one site for this spelling.',
  SNAPSHOT_SHEET_UNREADABLE: 'Snapshot rows could not be read. Retry.',
  SNAPSHOT_ROWS_INCOMPLETE: 'Snapshot rows are not consistent. Retry.'
};
// A stored reason such as 'PAGE_FAILED: KM/US/Walmart p1' or 'WORKER_ERROR: <exception text>' keeps only its code.
// NATIVE-LIVE-3 (NL2-01): a code leaves only if it is NAMED below. Shape alone is not enough: an unknown upper-case
// text (e.g. a site-like token), an unknown prefix or a nested exception message becomes the generic SNAPSHOT_ERROR.
// Error / reason codes and job statuses are separate sets. Every name is one this file or the KMSAS kernel emits.
function siasNameSet_(names) { var o = Object.create(null); names.forEach(function (n) { o[n] = true; }); return o; }
var SIAS_PUBLIC_CODES_ = siasNameSet_([
  'BUSINESS_DATE_UNKNOWN', 'CALCULATION_CONTEXT_UNAVAILABLE', 'CALCULATION_DATE_OLD', 'CONDITION_NOT_SNAPSHOTTED',
  'CONTRACT_VERSION_CHANGED', 'CONTROL_STATE_UNREADABLE', 'DISPLAY_ENVELOPE_INVALID', 'DISPLAY_LINE_TOO_LARGE',
  'DISPLAY_LINE_WITHOUT_SKU', 'DISPLAY_META_INCONSISTENT', 'DISPLAY_SCOPE_MISMATCH', 'DISPLAY_VERSION_UNSUPPORTED',
  'DUPLICATE_ROW_KEY', 'KMFSA_RUNTIME_MISSING', 'LAST_REFRESH_FAILED', 'MAINTENANCE_IN_PROGRESS', 'NEVER_PUBLISHED',
  'PAGE_FAILED', 'READBACK_MISMATCH', 'RUN_INVALID', 'SCOPE_AMBIGUOUS', 'SCOPE_INCOMPLETE', 'SCOPE_SOURCE_UNREADABLE',
  'SCOPE_UNKNOWN', 'SCRIPT_LOCK_BUSY', 'SITE_ALLOCATION_SNAPSHOT_REFRESH_PAUSED', 'SITE_VALIDATION_MISSING',
  'SNAPSHOT_CONTROL_STATE_CHECKSUM_MISMATCH', 'SNAPSHOT_CONTROL_STATE_CHUNK_MISSING', 'SNAPSHOT_CONTROL_STATE_CORRUPT',
  'SNAPSHOT_CONTROL_STATE_TOO_LARGE', 'SNAPSHOT_CONTROL_STATE_UNWRITABLE', 'SNAPSHOT_ERROR', 'SNAPSHOT_JOB_STATE_CORRUPT',
  'SNAPSHOT_META_CORRUPT', 'SNAPSHOT_ROWS_DUPLICATE', 'SNAPSHOT_ROWS_INCOMPLETE', 'SNAPSHOT_RUNTIME_MISSING',
  'SNAPSHOT_SHEET_HEADER_MISMATCH', 'SNAPSHOT_SHEET_MISSING', 'SNAPSHOT_SHEET_UNREADABLE', 'SNAPSHOT_SITE_AMBIGUOUS',
  'SNAPSHOT_WORKER_ERROR', 'SOURCE_CHANGED_DURING_RUN', 'SOURCE_REVISION_CHANGED', 'SOURCE_REVISION_PENDING',
  'SOURCE_REVISION_UNAVAILABLE', 'SOURCE_SITE_AMBIGUOUS', 'SUPERSEDED_BY_NEWER_GENERATION', 'UNIT_FAILED',
  'UNIT_INCOMPLETE', 'UNIT_KEY_INVALID', 'UNKNOWN', 'WORKER_ERROR',
  // FULL-DISPLAY-CACHE-2
  'CALCULATION_CONTEXT_CHANGED', 'SNAPSHOT_VIEW_UNSUPPORTED', 'SNAPSHOT_SKUS_INVALID', 'SNAPSHOT_SITE_NOT_IN_UNIT',
  'OP_STOCK_ENVELOPE_INVALID', 'OP_STOCK_READ_PURPOSE_UNSUPPORTED', 'OP_STOCK_FORMULA_UNSUPPORTED', 'OP_STOCK_SCOPE_MISMATCH',
  'OP_STOCK_DATE_MISMATCH', 'OP_STOCK_LINE_WITHOUT_SKU', 'OP_STOCK_LINE_TOO_LARGE', 'OP_STOCK_PAYLOAD_UNREADABLE', 'OP_STOCK_PAYLOAD_KIND',
  'OP_STOCK_READ_FAILED', 'OP_STOCK_RESPONSE_INCOMPLETE', 'OP_STOCK_PAGINATION_CHANGED', 'OP_STOCK_LINE_ID_INVALID', 'OP_STOCK_ROWS_INCOMPLETE',
  'OP_STOCK_INVALID', 'MISSING_SKU_MAPPING',
  'FACTORY_POOL_HANDLER_MISSING', 'FACTORY_POOL_READ_FAILED', 'FACTORY_POOL_INVALID', 'FACTORY_POOL_SERVER_REFUSED',
  'FACTORY_POOL_RESPONSE_UNREADABLE', 'FACTORY_POOL_RESPONSE_NOT_JSON', 'FACTORY_POOL_RESPONSE_UNSUPPORTED', 'FACTORY_POOL_TARGET_MISMATCH', 'FACTORY_POOL_TARGET_GUARD_MISSING',
  'FACTORY_POOL_DISPLAY_BUILD_UNAVAILABLE', 'FACTORY_POOL_STOCK_UNAVAILABLE', 'FACTORY_POOL_READ_SCOPE_UNVERIFIED', 'FACTORY_POOL_ROWS_INCOMPLETE',
  'FACTORY_POOL_WAREHOUSE_AMBIGUOUS', 'FACTORY_POOL_SOURCE_UNKNOWN', 'FACTORY_POOL_COMMITMENTS_UNAVAILABLE', 'FACTORY_POOL_COMMITMENTS_INCOMPLETE',
  'FACTORY_POOL_ROW_IDENTITY_MISSING', 'FACTORY_POOL_BALANCE_NEEDS_REVIEW', 'FACTORY_POOL_NEEDS_REVIEW', 'FACTORY_POOL_QUANTITY_UNKNOWN',
  'FACTORY_POOL_CHANGED_DURING_READ', 'FACTORY_POOL_MISSING_FROM_COMMITMENTS', 'FACTORY_POOL_DUPLICATE', 'FACTORY_POOL_ROW_TOO_LARGE',
  'FACTORY_POOL_PAYLOAD_UNREADABLE', 'FACTORY_POOL_PAYLOAD_KIND', 'SCHEDULE_WRITE_NOT_ENABLED'
]);
var SIAS_PUBLIC_STATUSES_ = siasNameSet_(['QUEUED', 'RUNNING', 'DONE', 'PARTIAL', 'FAILED', 'CANCELLED', 'CORRUPT']);
function siasSafeCode_(v) {
  var s = siasStr_(v); if (!s) return null;
  var head = s.split(':')[0].trim();
  return SIAS_PUBLIC_CODES_[head] === true ? head : 'SNAPSHOT_ERROR';
}
function siasSafeStatus_(v) {
  var s = siasStr_(v); if (!s) return null;
  return SIAS_PUBLIC_STATUSES_[s] === true ? s : 'SNAPSHOT_ERROR';
}
function siasPublicErrors_(errors) {
  return (Array.isArray(errors) ? errors : []).map(function (e) {
    var code = siasSafeCode_(e && e.code) || 'SNAPSHOT_ERROR', o = { code: code };
    if (SIAS_PUBLIC_MESSAGES_[code]) o.message = SIAS_PUBLIC_MESSAGES_[code];
    return o;
  });
}
function siasPublicJob_(view) {
  if (!view) return null;
  var o = { runId: view.runId || null, status: siasSafeStatus_(view.status), expired: view.expired === true,
    error: view.error ? siasSafeCode_(view.error) : null };
  if (view.status === 'CORRUPT') o.runId = null;
  if (Object.prototype.hasOwnProperty.call(view, 'coversRequired')) o.coversRequired = view.coversRequired === true;
  return o;
}
function siasPublicUnits_(units) {
  var out = {};
  Object.keys(units || {}).forEach(function (k) {
    var u = units[k] || {}, c = {};
    Object.keys(u).forEach(function (f) { if (f !== 'lastError' && f !== 'reasons') c[f] = u[f]; });
    if (Array.isArray(u.reasons)) c.reasons = u.reasons.map(siasSafeCode_);
    c.lastError = u.lastError ? { reason: siasSafeCode_(u.lastError.reason), at: u.lastError.at || null } : null;
    out[k] = c;
  });
  return out;
}
function siasPublicGet_(r) {
  if (!r || r.success !== true) return { success: false, errors: siasPublicErrors_(r && r.errors) };
  var m = r.meta && r.meta.siteAllocationSnapshot;
  if (m) {
    if (m.job !== undefined) m.job = siasPublicJob_(m.job);
    if (m.units) m.units = siasPublicUnits_(m.units);
    if (Array.isArray(m.reasons)) m.reasons = m.reasons.map(siasSafeCode_);
  }
  return r;
}
function siasPublicStatus_(r) {
  if (!r || r.success !== true) return { success: false, errors: siasPublicErrors_(r && r.errors) };
  var d = r.data || {}, j = siasPublicJob_(d.job);
  if (j) delete j.runId;
  return { success: true, data: { job: j, published: Object.keys(d.units || {}).length > 0 } };
}
function siasPublicStart_(r) {
  if (!r) return { success: false, code: 'SNAPSHOT_ERROR' };
  if (r.success !== true) return { success: false, code: siasSafeCode_(r.code) || 'SNAPSHOT_ERROR' };
  return r;   // QUEUED / ALREADY_RUNNING / SKIPPED / NOT_APPLICABLE carry only the requesting site's own scope / units
}
function siasRefreshPaused_(env) {
  var v; try { v = env.props.get(SIAS_REFRESH_PAUSE_KEY_); } catch (e) { return true; }   // unreadable -> refuse (no write)
  return siasStr_(v).toUpperCase() === 'TRUE';
}
function handleSiteAllocationSnapshotGet_(body) { return siasPublicGet_(siasGet_(siasDefaultEnv_(), body)); }
function handleSiteAllocationSnapshotStatus_(body) { return siasPublicStatus_(siasStatus_(siasDefaultEnv_())); }
// (kept on ONE line: I1 t10 R4 reads this handler's single-line body to prove the client names only payload.scope)
function handleSiteAllocationSnapshotRefreshStart_(body) { var env = siasDefaultEnv_(); if (siasRefreshPaused_(env)) return { success: false, code: 'SITE_ALLOCATION_SNAPSHOT_REFRESH_PAUSED', zero_write: true }; var p = (body && body.payload) || {}; return siasPublicStart_(siasStart_(env, { mode: 'ON_DEMAND', scope: p.scope || {} })); }
// Daily trigger target. Installed only by the Owner with siteAllocationSnapshotInstallDaily().
// FULL-DISPLAY-CACHE-1 (PROPOSED): the daily firing passes the upstream gate first (siasDailyGate_).
function runDailySiteAllocationSnapshot(e) { return siasDailyGate_(siasUpstreamEnv_(), false); }   // FULL-DISPLAY-CACHE-2: both gap products
function continueSiteAllocationSnapshotJob(e) { return siasContinue_(siasDefaultEnv_()); }

// ---- controlled maintenance (r3, Owner policy 2): Owner-run, editor only, argument-free -----------------------------
// A direct edit of a formal sheet is not a tracked writer. It is done inside this bracket:
//   1 siteAllocationSnapshotBeginMaintenance()  every published unit reads STALE (MAINTENANCE_IN_PROGRESS); no run starts,
//                                               queues or publishes (a running job stops at its next step).
//   2 the controlled edit of the formal sheet.
//   3 siteAllocationSnapshotEndMaintenance()    advances the inventory source revision through the router's writer hook,
//                                               closes the bracket and starts a full DAILY recompute of every pool.
//   4 siteAllocationSnapshotMaintenanceStatus() restored only when the bracket is closed, no job is running and every
//                                               known unit is READY again (restored = a verified republish, never a flag).
// No periodic full-table scan is added.
function siasBeginMaintenance_(env, note) {
  var K = env.kmsas();
  if (!K) return { success: false, code: 'SNAPSHOT_RUNTIME_MISSING' };
  var r = env.withScriptLock(SIAS_LOCK_MS_, function () {
    var meta = siasReadJson_(env, SIAS_META_KEY_) || {};
    if (meta.__corrupt) return { success: false, code: 'SNAPSHOT_META_CORRUPT', detail: meta.code || null };
    if (K.maintenanceOf(meta)) return { success: true, status: 'ALREADY_IN_MAINTENANCE', startedAt: meta.maintenance.startedAt || null };
    siasWriteJson_(env, SIAS_META_KEY_, K.beginMaintenance(meta, env.nowIso(), note));
    return { success: true, status: 'MAINTENANCE_STARTED', units: Object.keys(meta.units || {}).length };
  });
  return r && r.ok === false ? { success: false, code: r.reason || 'SCRIPT_LOCK_BUSY' } : r;
}
function siasEndMaintenance_(env) {
  var K = env.kmsas();
  if (!K) return { success: false, code: 'SNAPSHOT_RUNTIME_MISSING' };
  var meta0 = siasReadJson_(env, SIAS_META_KEY_) || {};
  if (meta0.__corrupt) return { success: false, code: 'SNAPSHOT_META_CORRUPT', detail: meta0.code || null };
  if (!K.maintenanceOf(meta0)) return { success: false, code: 'NOT_IN_MAINTENANCE' };
  // The revision is advanced FIRST. If it cannot be proven to have moved, the bracket stays open (still STALE, nothing
  // publishes) and the Owner runs this again - never "restored" on an unchanged revision.
  var before = env.inventoryRevision(), after;
  try { env.advanceRevision(); } catch (e) { return { success: false, code: 'SOURCE_REVISION_NOT_ADVANCED', detail: String(e && e.message || e).slice(0, 120), stillInMaintenance: true }; }
  after = env.inventoryRevision();
  if (typeof after !== 'string' || !after || after === before) return { success: false, code: 'SOURCE_REVISION_NOT_ADVANCED', stillInMaintenance: true };
  var r = env.withScriptLock(SIAS_LOCK_MS_, function () {
    var meta = siasReadJson_(env, SIAS_META_KEY_) || {};
    if (meta.__corrupt) return { success: false, code: 'SNAPSHOT_META_CORRUPT', detail: meta.code || null };
    siasWriteJson_(env, SIAS_META_KEY_, K.endMaintenance(meta, env.nowIso(), after));
    return { success: true };
  });
  if (!r || r.success !== true) return { success: false, code: (r && (r.code || r.reason)) || 'SCRIPT_LOCK_BUSY', stillInMaintenance: true, revisionAdvanced: true };
  var refresh = siasStart_(env, { mode: 'DAILY' });
  return { success: true, status: 'MAINTENANCE_ENDED', sourceRevision: after, refresh: refresh };
}
function siasMaintenanceStatus_(env) {
  var K = env.kmsas();
  if (!K) return { success: false, code: 'SNAPSHOT_RUNTIME_MISSING' };
  var meta = siasReadJson_(env, SIAS_META_KEY_) || {}, job = siasReadJson_(env, SIAS_JOB_KEY_), now = env.nowMs();
  if (meta.__corrupt) return { success: false, code: 'SNAPSHOT_META_CORRUPT', detail: meta.code || null };
  var known = meta.lastKnownUnits || Object.keys(meta.units || {}), ctx = env.context(now);
  var v = known.length ? K.verdict({ meta: meta, unitKeys: known, currentRevision: env.inventoryRevision(), todayYmd: ctx && ctx.calculationDate }) : null;
  var jv = siasJobView_(job, null, now), running = !!(jv && !siasTerminal_(jv.status) && !jv.expired);
  return { success: true, maintenance: meta.maintenance || null, inMaintenance: !!K.maintenanceOf(meta), job: jv, state: v ? v.state : 'NOT_READY',
    reasons: v ? v.reasons : ['NO_KNOWN_UNITS'], knownUnits: known.length,
    restored: !K.maintenanceOf(meta) && !running && !!v && v.state === 'READY' };
}
function siteAllocationSnapshotBeginMaintenance() { return siasBeginMaintenance_(siasDefaultEnv_(), 'editor'); }
function siteAllocationSnapshotEndMaintenance() { return siasEndMaintenance_(siasDefaultEnv_()); }
function siteAllocationSnapshotMaintenanceStatus() { return siasMaintenanceStatus_(siasDefaultEnv_()); }

// ---- daily schedule: Owner-run, this feature only ----------------------------------------------------------------
// Production's automationSchedule.update accepts only the Live-confirm jobs (01_ rtrActionGate_ -> 94_ lcmJob_), so
// this feature does not ride the Admin schedule page. The Owner runs these three functions from the Apps Script
// editor. They touch ONLY triggers whose handler is runDailySiteAllocationSnapshot / continueSiteAllocationSnapshotJob.
// Apps Script clock triggers fire NEAR the hour/minute, not at it (nearMinute is a window, not a promise).
var SIAS_SCHEDULE_KEY_ = 'KM_SI_ALLOC_SNAP_SCHEDULE_V1';
var SIAS_DEFAULT_HOUR_ = 14, SIAS_DEFAULT_MINUTE_ = 0, SIAS_TZ_ = 'Asia/Taipei';

function siasScheduleEnv_() {
  return { props: gapJobScriptProps_(), triggers: function () { return ScriptApp.getProjectTriggers() || []; },
    create: function (h, m) { return ScriptApp.newTrigger(SIAS_DAILY_HANDLER_).timeBased().inTimezone(SIAS_TZ_).everyDays(1).atHour(h).nearMinute(m).create(); },
    remove: function (t) { ScriptApp.deleteTrigger(t); }, nowIso: function () { return new Date().toISOString(); } };
}
function siasValidTime_(h, m) { return typeof h === 'number' && Math.floor(h) === h && h >= 0 && h <= 23 && typeof m === 'number' && Math.floor(m) === m && m >= 0 && m <= 59; }

// Idempotent. Same stored time and exactly one daily trigger -> NO_CHANGE. Otherwise the new trigger is created
// first and only then are this handler's other triggers removed (a failure never leaves the feature without one).
function siasInstallDaily_(senv, hour, minute) {
  var h = hour === undefined || hour === null ? SIAS_DEFAULT_HOUR_ : hour, m = minute === undefined || minute === null ? SIAS_DEFAULT_MINUTE_ : minute;
  if (!siasValidTime_(h, m)) return { success: false, code: 'INVALID_TIME' };
  var stored = null; try { stored = JSON.parse(senv.props.get(SIAS_SCHEDULE_KEY_) || 'null'); } catch (e) { stored = null; }
  var mine = senv.triggers().filter(function (t) { return t.getHandlerFunction() === SIAS_DAILY_HANDLER_; });
  if (mine.length === 1 && stored && stored.hour === h && stored.minute === m && stored.timezone === SIAS_TZ_) return { success: true, status: 'NO_CHANGE', hour: h, minute: m, timezone: SIAS_TZ_ };
  var made = senv.create(h, m);
  if (!made || made.getHandlerFunction() !== SIAS_DAILY_HANDLER_) return { success: false, code: 'TRIGGER_CREATE_UNPROVEN' };
  var keep = made.getUniqueId(), removed = 0;
  senv.triggers().forEach(function (t) { if (t.getHandlerFunction() === SIAS_DAILY_HANDLER_ && t.getUniqueId() !== keep) { senv.remove(t); removed++; } });
  senv.props.set(SIAS_SCHEDULE_KEY_, JSON.stringify({ hour: h, minute: m, timezone: SIAS_TZ_, installedAt: senv.nowIso() }));
  return { success: true, status: 'INSTALLED', hour: h, minute: m, timezone: SIAS_TZ_, replaced: removed };
}
function siasRemoveDaily_(senv) {
  var removed = 0;
  senv.triggers().forEach(function (t) { var hf = t.getHandlerFunction(); if (hf === SIAS_DAILY_HANDLER_ || hf === SIAS_CONTINUE_HANDLER_) { senv.remove(t); removed++; } });
  if (senv.props.del) senv.props.del(SIAS_SCHEDULE_KEY_);
  return { success: true, status: 'REMOVED', removed: removed };
}
function siasVerifySchedule_(senv) {
  var all = senv.triggers(), stored = null;
  try { stored = JSON.parse(senv.props.get(SIAS_SCHEDULE_KEY_) || 'null'); } catch (e) { stored = 'UNREADABLE'; }
  var daily = all.filter(function (t) { return t.getHandlerFunction() === SIAS_DAILY_HANDLER_; }).length;
  var cont = all.filter(function (t) { return t.getHandlerFunction() === SIAS_CONTINUE_HANDLER_; }).length;
  return { success: true, dailyTriggers: daily, continuationTriggers: cont, otherTriggers: all.length - daily - cont, stored: stored,
    healthy: daily === 1 && !!stored && stored !== 'UNREADABLE' };
}
// Editor entry points (Owner runs them by hand; no doPost route, no automatic install).
// r2: the Apps Script editor Run button passes NO arguments, so every entry point is argument-free.
//   siteAllocationSnapshotInstallDaily()             -> the Owner default, 14:00 Asia/Taipei (near, not exact).
//   siteAllocationSnapshotInstallDailyFromSetting()  -> the time in Script Property KM_SI_ALLOC_SNAP_DAILY_TIME ("HH:MM",
//                                                      Asia/Taipei). Missing or malformed -> refused, no trigger change.
var SIAS_TIME_SETTING_KEY_ = 'KM_SI_ALLOC_SNAP_DAILY_TIME';
function siasInstallFromSetting_(senv) {
  var raw = senv.props.get(SIAS_TIME_SETTING_KEY_);
  if (raw === null || raw === undefined || String(raw).trim() === '') return { success: false, code: 'DAILY_TIME_SETTING_MISSING', setting: SIAS_TIME_SETTING_KEY_ };
  var m = /^([0-9]{1,2}):([0-9]{2})$/.exec(String(raw).trim());
  if (!m) return { success: false, code: 'INVALID_TIME', setting: SIAS_TIME_SETTING_KEY_, value: String(raw).slice(0, 20) };
  return siasInstallDaily_(senv, Number(m[1]), Number(m[2]));
}
function siteAllocationSnapshotInstallDaily() { return siasInstallDaily_(siasScheduleEnv_(), SIAS_DEFAULT_HOUR_, SIAS_DEFAULT_MINUTE_); }
function siteAllocationSnapshotInstallDailyFromSetting() { return siasInstallFromSetting_(siasScheduleEnv_()); }
function siteAllocationSnapshotRemoveDaily() { return siasRemoveDaily_(siasScheduleEnv_()); }
function siteAllocationSnapshotVerifySchedule() { return siasVerifySchedule_(siasScheduleEnv_()); }

// NATIVE-LIVE-3 (NL2-02): read-only measurement precheck (Owner runs it from the editor, no doPost route).
// continuationTriggers === 0 does NOT prove that no worker runs: the worker clears its continuation before it works,
// and siasVerifySchedule_ never reads the job. This reads the JOB itself. It writes nothing and takes no lock, so it is a
// point-in-time check: run it right before AND right after a measurement and compare job.runId / touchedAtMs. Any doubt
// -> ready:false. It cannot see the daily / import window, other operators or the Executions page (listed in notChecked).
function siasMeasurementPrecheck_(env, senv) {
  var blocks = [], job = null, meta = null, sched = null, K = null, now = env.nowMs();
  try { if (siasStr_(env.props.get(SIAS_REFRESH_PAUSE_KEY_)).toUpperCase() !== 'TRUE') blocks.push('REFRESH_PAUSE_NOT_SET'); }
  catch (e) { blocks.push('REFRESH_PAUSE_UNREADABLE'); }
  try { job = siasReadJson_(env, SIAS_JOB_KEY_); } catch (e) { job = { __corrupt: true }; }
  try { meta = siasReadJson_(env, SIAS_META_KEY_); } catch (e) { meta = { __corrupt: true }; }
  if (job && job.__corrupt) blocks.push('JOB_STATE_UNREADABLE');
  else if (job && !siasTerminal_(job.status)) blocks.push(siasJobLive_(job, now) ? 'JOB_RUNNING' : 'JOB_NOT_TERMINAL_EXPIRED');
  if (job && !job.__corrupt && (job.pendingAll || (job.pendingUnits || []).length)) blocks.push('JOB_QUEUED_UNITS');
  try { K = env.kmsas(); } catch (e) { K = null; }
  if (meta && meta.__corrupt) blocks.push('META_UNREADABLE');
  else if (!K) blocks.push('SNAPSHOT_RUNTIME_MISSING');
  else if (meta && K.maintenanceOf(meta)) blocks.push('MAINTENANCE_IN_PROGRESS');
  try { sched = siasVerifySchedule_(senv); } catch (e) { sched = null; blocks.push('TRIGGERS_UNREADABLE'); }
  if (sched && sched.continuationTriggers > 0) blocks.push('CONTINUATION_TRIGGER_PRESENT');
  if (sched && sched.stored === 'UNREADABLE') blocks.push('SCHEDULE_UNREADABLE');
  var st = sched && sched.stored && typeof sched.stored === 'object' ? sched.stored : null;
  return { success: true, ready: blocks.length === 0, blocks: blocks, checkedAtMs: now,
    job: job && !job.__corrupt ? { runId: job.runId || null, status: job.status || null, touchedAtMs: job.touchedAtMs || null, finishedAtMs: job.finishedAtMs || null } : null,
    dailyTriggers: sched ? sched.dailyTriggers : null, dailyAt: st ? { hour: st.hour, minute: st.minute, timezone: st.timezone } : null,
    notChecked: ['DAILY_AND_IMPORT_WINDOW', 'OTHER_OPERATORS_MANUAL_RUNS', 'APPS_SCRIPT_EXECUTIONS_PAGE'] };
}
function siteAllocationSnapshotMeasurementPrecheck() { return siasMeasurementPrecheck_(siasDefaultEnv_(), siasScheduleEnv_()); }
// ---- FULL-DISPLAY-CACHE-1 (PROPOSED): daily run after the day's Order Planning Gap ------------------------------
// Same-time triggers and the shared gap lease give mutual exclusion, not order. The DAILY firing therefore checks the
// gap job's own validated state (46_ gapJobReadStateChecked_): today's FULL (ALL_SITES) run must be DONE. While it is
// not, the start is deferred by a one-shot trigger of its OWN handler, at most SIAS_UPSTREAM_MAX_DEFERRALS_ times
// SIAS_UPSTREAM_DEFER_MS_ apart. After the bound, or when the gap ended FAILED / BLOCKED / ERROR / CANCELLED / STALLED,
// nothing is started or published: the last snapshot stays visible as STALE and the reason is recorded. Manual refresh
// and the end-of-maintenance recompute do not pass through this gate. Other jobs are never moved.
// FULL-DISPLAY-CACHE-2 (FDC-R1): BOTH gap products. The OVERSEAS / FACTORY / FACTORY_POOL units are computed under the
// INVENTORY context and the OP_STOCK units under ORDER_PLANNING; each product must be DONE for ITS OWN business date.
var SIAS_UPSTREAM_GAPS_ = ['INVENTORY', 'ORDER_PLANNING'];
var SIAS_BUSY_KEY_ = 'KM_SI_ALLOC_SNAP_GATE_BUSY_V1';
var SIAS_BUSY_MAX_ = 5, SIAS_BUSY_DEFER_MS_ = 60000;
var SIAS_UPSTREAM_MAX_DEFERRALS_ = 6;
var SIAS_UPSTREAM_DEFER_MS_ = 600000;
var SIAS_DEFER_HANDLER_ = 'deferredDailySiteAllocationSnapshot';
var SIAS_UPSTREAM_KEY_ = 'KM_SI_ALLOC_SNAP_UPSTREAM_V1';
var SIAS_GAP_TERMINAL_ = { DONE: 1, FAILED: 1, BLOCKED: 1, ERROR: 1, CANCELLED: 1, STALLED: 1 };   // = 46_ gapJobIsTerminal_

// Pure. reads[p] = gapJobReadStateChecked_ result; today[p] = that product's business date. -> { action, code, wait }
function siasUpstreamDecision_(reads, today, attempts, maxDeferrals) {
  var wait = null;
  for (var i = 0; i < SIAS_UPSTREAM_GAPS_.length; i++) {
    var p = SIAS_UPSTREAM_GAPS_[i], r = reads ? reads[p] : null;
    if (!r || r.read !== 'OK' || !r.state) { wait = wait || ('UPSTREAM_GAP_STATE_' + siasStr_(r && r.read || 'UNREADABLE')); continue; }
    var s = r.state, d = today ? siasStr_(today[p]) : '';
    if (!d || siasStr_(s.calculationDate) !== d) { wait = wait || 'UPSTREAM_GAP_NOT_TODAY'; continue; }
    if (!s.requestedScope || s.requestedScope.mode !== 'ALL_SITES') { wait = wait || 'UPSTREAM_GAP_PARTIAL_SCOPE'; continue; }
    if (s.status === 'DONE') {
      if (typeof s.runId !== 'string' || !s.runId.trim()) wait = wait || 'UPSTREAM_GAP_RUN_ID_MISSING';
      continue;
    }
    if (SIAS_GAP_TERMINAL_[s.status] === 1) return { action: 'GIVE_UP', code: 'UPSTREAM_GAP_' + siasStr_(s.status) };
    wait = wait || 'UPSTREAM_GAP_RUNNING';
  }
  if (!wait) return { action: 'START', code: null };
  if ((attempts || 0) >= maxDeferrals) return { action: 'GIVE_UP', code: 'UPSTREAM_GAP_NOT_COMPLETE', wait: wait };
  return { action: 'DEFER', code: wait };
}
// FULL-DISPLAY-CACHE-2: lineage = which gap runs a snapshot generation comes after. Present only when every product is
// DONE today for all sites; otherwise null (a generation made then can never pass the downstream gate).
function siasLineageOf_(reads) {
  var o = {};
  SIAS_UPSTREAM_GAPS_.forEach(function (p) { var s = reads[p].state; o[p] = { runId: siasStr_(s.runId), calculationDate: siasStr_(s.calculationDate) }; });
  return o;
}
function siasLineageIfDone_(reads, today) {
  var d = siasUpstreamDecision_(reads, today, 0, 1);
  return d.action === 'START' ? siasLineageOf_(reads) : null;
}
function siasSameLineage_(a, b) {
  if (!a || !b) return false;
  return SIAS_UPSTREAM_GAPS_.every(function (p) { return a[p] && b[p] && siasStr_(a[p].runId) !== '' && a[p].runId === b[p].runId && a[p].calculationDate === b[p].calculationDate; });
}
// A gated DAILY start may skip only when every unit's published lineage is the requested one. Ungated callers (no lineage)
// keep the r4 rule unchanged.
function siasLineageCovers_(meta, units, lineage) {
  if (!lineage) return true;
  return (units || []).every(function (u) { var m = meta && meta.units ? meta.units[u] : null; return !!m && siasSameLineage_(m.upstream, lineage); });
}
function siasUpstreamOf_(env, ms) { try { return env.upstreamNow ? env.upstreamNow(ms) || null : null; } catch (e) { return null; } }
function siasUpstreamLineageNow_(ms) {
  var props = gapJobScriptProps_(), reads = {}, today = {};
  SIAS_UPSTREAM_GAPS_.forEach(function (p) {
    try { var c = gapCalcResolveContext_(p, ms); today[p] = c ? c.calculationDate : null; } catch (e) { today[p] = null; }
    try { reads[p] = gapJobReadStateChecked_({ props: props }, p); } catch (e2) { reads[p] = { read: 'UNREADABLE' }; }
  });
  return siasLineageIfDone_(reads, today);
}
// Lock busy: no state change is possible without the lock, so the gate re-fires itself after SIAS_BUSY_DEFER_MS_, at most
// SIAS_BUSY_MAX_ times per gate and business day (own small counter key, written without the lock; only these gates write
// it). The next locked run clears every deferral of that handler first, so at most one chain survives.
function siasBusyDefer_(env, gate, day, handler) {
  var rec = null;
  try { rec = JSON.parse(env.props.get(SIAS_BUSY_KEY_ + ':' + gate) || 'null'); } catch (e) { rec = null; }
  var n = rec && rec.date === day && typeof rec.n === 'number' ? rec.n : 0;
  if (n >= SIAS_BUSY_MAX_) { try { env.props.set(SIAS_BUSY_KEY_ + ':' + gate, JSON.stringify({ date: day, n: n, gaveUp: true, at: env.nowIso() })); } catch (e2) {} return { success: false, code: 'SCRIPT_LOCK_BUSY', deferred: false, gaveUp: true }; }
  try { env.props.set(SIAS_BUSY_KEY_ + ':' + gate, JSON.stringify({ date: day, n: n + 1, at: env.nowIso() })); env.scheduleDeferFor(handler, SIAS_BUSY_DEFER_MS_); }
  catch (e3) { return { success: false, code: 'SCRIPT_LOCK_BUSY', deferred: false }; }
  return { success: false, code: 'SCRIPT_LOCK_BUSY', deferred: true, busyDeferrals: n + 1 };
}
function siasUpstreamEnv_() {
  var props = gapJobScriptProps_(), base = siasDefaultEnv_();
  return { props: props, nowMs: base.nowMs, nowIso: base.nowIso, withScriptLock: base.withScriptLock,
    todayYmd: function (p, ms) { var c = gapCalcResolveContext_(p, ms); return c ? c.calculationDate : null; },
    readGap: function (p) { return gapJobReadStateChecked_({ props: props }, p); },
    scheduleDefer: function (ms) { ScriptApp.newTrigger(SIAS_DEFER_HANDLER_).timeBased().after(ms).create(); },
    scheduleDeferFor: function (h, ms) { ScriptApp.newTrigger(h).timeBased().after(ms).create(); },
    clearDefers: function () { return gapJobDeleteTriggersByHandler_(SIAS_DEFER_HANDLER_); },
    scheduleEnabled: function () { var st = siasReadStoredSchedule_({ props: props }); return st.readable === true && st.stored === true; },
    start: function (lineage) { return siasStart_(siasDefaultEnv_(), { mode: 'DAILY', upstream: lineage || null }); } };
}
// isDeferred: fired by this gate's own one-shot trigger (attempts continue) or by the daily trigger (attempts restart).
function siasDailyGate_(uenv, isDeferred) {
  var now = uenv.nowMs();
  var g = uenv.withScriptLock(SIAS_LOCK_MS_, function () {
    try { uenv.clearDefers(); } catch (e) {}   // at most one deferral chain, whoever fired
    if (isDeferred && !uenv.scheduleEnabled()) return { action: 'STOP', record: { decision: 'STOP', code: 'SCHEDULE_DISABLED_BEFORE_DEFERRED_RUN', at: uenv.nowIso() } };
    var today = {}, reads = {};
    SIAS_UPSTREAM_GAPS_.forEach(function (p) {
      try { today[p] = uenv.todayYmd(p, now); } catch (e) { today[p] = null; }
      try { reads[p] = uenv.readGap(p); } catch (e2) { reads[p] = { read: 'UNREADABLE' }; }
    });
    var day = siasStr_(today[SIAS_UPSTREAM_GAPS_[0]]), prev = null;
    try { prev = JSON.parse(uenv.props.get(SIAS_UPSTREAM_KEY_) || 'null'); } catch (e3) { prev = null; }
    var attempts = isDeferred && prev && prev.date === day && typeof prev.attempts === 'number' ? prev.attempts : 0;
    var d = siasUpstreamDecision_(reads, today, attempts, SIAS_UPSTREAM_MAX_DEFERRALS_);
    var lineage = d.action === 'START' ? siasLineageOf_(reads) : null;
    var rec = { date: day, attempts: d.action === 'DEFER' ? attempts + 1 : attempts, decision: d.action, code: d.code || null, wait: d.wait || null, lineage: lineage, at: uenv.nowIso() };
    uenv.props.set(SIAS_UPSTREAM_KEY_, JSON.stringify(rec));
    if (d.action === 'DEFER') uenv.scheduleDefer(SIAS_UPSTREAM_DEFER_MS_);
    return { action: d.action, record: rec, lineage: lineage };
  });
  if (!g || g.ok === false) {
    // FULL-DISPLAY-CACHE-2: lock busy is a bounded deferral, not a silent loss of today's run.
    var bday = null; try { bday = uenv.todayYmd(SIAS_UPSTREAM_GAPS_[0], now); } catch (eB) { bday = null; }
    return siasBusyDefer_(uenv, 'UPSTREAM', siasStr_(bday), SIAS_DEFER_HANDLER_);
  }
  if (g.action === 'START') return { success: true, status: 'UPSTREAM_READY', record: g.record, start: uenv.start(g.lineage) };   // outside the lock: siasStart_ takes it
  return { success: true, status: g.action === 'DEFER' ? 'DEFERRED' : (g.action === 'STOP' ? 'STOPPED' : 'UPSTREAM_NOT_COMPLETE'), record: g.record };
}
function deferredDailySiteAllocationSnapshot(e) { return siasDailyGate_(siasUpstreamEnv_(), true); }

// ---- FULL-DISPLAY-CACHE-2 (FDC-R1): second edge - published Snapshot -> recommendation ------------------------------
// The recommendation entry points (47_, not in this package) call siasRecommendationGate_(product, e) first and continue
// only on proceed === true (exact two-line prologue: GS-DELTA section 6). The gate allows a start only when
//   1 both gap products are DONE today for all sites (the same rule as the upstream gate), giving the lineage L;
//   2 every unit the product reads is published, READY (today in its own context, current source revision, current
//     contract, no unresolved refresh failure) AND was made after exactly the gap runs L;
//   3 no live snapshot job covers one of those units (a run in progress is waited for, never overtaken).
// Otherwise it defers itself (own one-shot trigger, at most SIAS_DOWNSTREAM_MAX_DEFERRALS_ times, SIAS_DOWNSTREAM_DEFER_MS_
// apart). When the units are STALE / NOT_READY / of another lineage and nothing is running, it asks for one gated DAILY
// snapshot run for L (at most SIAS_DOWNSTREAM_MAX_REFRESHES_ per product and day). A gap that ended FAILED / BLOCKED /
// ERROR / CANCELLED / STALLED gives up at once. One START per product, business day and lineage (idempotency record):
// a duplicate firing returns ALREADY_STARTED and does not run. Every decision is recorded. Existing times never move.
// FULL-DISPLAY-CACHE-3: a START is a CLAIM (claimId, claimedAtMs, phase CLAIMED). The entry point reports
// siasRecommendationMark_(product, claimId, 'ACCEPTED') before its first business write, then 'COMPLETED' or
// 'FAILED_AFTER_ACCEPT'; or 'FAILED_BEFORE_ACCEPT' when it stopped before writing. ACCEPTED / COMPLETED / FAILED_AFTER_ACCEPT
// are never started again by this gate (the job's own recovery owns an uncertain outcome). FAILED_BEFORE_ACCEPT, or a claim
// with no ACCEPTED mark after SIAS_DOWNSTREAM_CLAIM_LEASE_MS_, allows a new claim, at most SIAS_DOWNSTREAM_MAX_CLAIMS_ a day.
var SIAS_DOWNSTREAM_KEY_ = 'KM_SI_ALLOC_SNAP_DOWNSTREAM_V1';
var SIAS_DOWNSTREAM_MAX_DEFERRALS_ = 9, SIAS_DOWNSTREAM_DEFER_MS_ = 600000, SIAS_DOWNSTREAM_MAX_REFRESHES_ = 2;
var SIAS_DOWNSTREAM_CLAIM_LEASE_MS_ = 1800000, SIAS_DOWNSTREAM_MAX_CLAIMS_ = 3;
var SIAS_DOWNSTREAM_PHASES_ = { CLAIMED: ['ACCEPTED', 'FAILED_BEFORE_ACCEPT'], ACCEPTED: ['COMPLETED', 'FAILED_AFTER_ACCEPT'] };
var SIAS_DOWNSTREAM_HANDLERS_ = { INVENTORY: 'deferredWeeklyInventoryRecommendationAfterSnapshot', ORDER_PLANNING: 'deferredMonthlyOrderRecommendationAfterSnapshot' };
var SIAS_DOWNSTREAM_KINDS_ = { INVENTORY: ['OVERSEAS', 'FACTORY', 'FACTORY_POOL'], ORDER_PLANNING: ['OP_STOCK', 'FACTORY'] };
// The units a product reads, from the last full run's unit list. A kind missing from that list -> unknown (empty).
function siasDownstreamUnits_(K, product, meta) {
  var known = meta && Array.isArray(meta.lastKnownUnits) ? meta.lastKnownUnits : [], kinds = SIAS_DOWNSTREAM_KINDS_[product] || [];
  var out = known.filter(function (u) { return kinds.indexOf(K.unitKind(u)) !== -1; });
  return kinds.every(function (k) { return out.some(function (u) { return K.unitKind(u) === k; }); }) ? out : [];
}
// Pure. x = { product, day, up, lineage, meta, job, nowMs, todayInv, todayByKind, currentRevision, attempts, prev }
function siasDownstreamDecision_(K, x) {
  if (x.prev && x.prev.decision === 'START' && x.prev.phase === 'ACCEPTED') return { action: 'ALREADY_STARTED', code: 'RECOMMENDATION_ACCEPTED_OUTCOME_OWNED_BY_JOB' };
  if (x.prev && x.prev.date === x.day && x.prev.decision === 'START' && siasSameLineage_(x.prev.lineage, x.lineage)) {
    var ph = x.prev.phase || 'CLAIMED';
    if (ph === 'COMPLETED') return { action: 'ALREADY_STARTED', code: 'RECOMMENDATION_ALREADY_COMPLETED' };
    if (ph === 'ACCEPTED' || ph === 'FAILED_AFTER_ACCEPT') return { action: 'ALREADY_STARTED', code: 'RECOMMENDATION_ACCEPTED_OUTCOME_OWNED_BY_JOB' };
    var lapsed = ph === 'FAILED_BEFORE_ACCEPT' || (ph === 'CLAIMED' && typeof x.prev.claimedAtMs === 'number' && x.nowMs - x.prev.claimedAtMs >= SIAS_DOWNSTREAM_CLAIM_LEASE_MS_);
    if (!lapsed) return { action: 'ALREADY_STARTED', code: 'RECOMMENDATION_ALREADY_STARTED' };
    if ((typeof x.prev.claims === 'number' ? x.prev.claims : 1) >= SIAS_DOWNSTREAM_MAX_CLAIMS_) return { action: 'GIVE_UP', code: 'RECOMMENDATION_CLAIMS_EXHAUSTED' };
    // never accepted: fall through, a new claim may be made for the same lineage
  }
  if (x.up.action === 'GIVE_UP' && x.up.code !== 'UPSTREAM_GAP_NOT_COMPLETE') return { action: 'GIVE_UP', code: x.up.code };
  var wait = null, refresh = false;
  if (x.up.action !== 'START' || !x.lineage) wait = x.up.code || 'UPSTREAM_GAP_NOT_COMPLETE';
  else if (!x.meta || x.meta.__corrupt) wait = 'SNAPSHOT_META_UNREADABLE';
  else {
    var units = siasDownstreamUnits_(K, x.product, x.meta);
    if (!units.length) { wait = 'SNAPSHOT_UNITS_UNKNOWN'; refresh = true; }
    else if (x.job && !x.job.__corrupt && siasJobLive_(x.job, x.nowMs) && units.some(function (u) { return siasJobCoversUnit_(x.job, u); })) wait = 'SNAPSHOT_RUNNING';
    else {
      var v = K.verdict({ meta: x.meta, unitKeys: units, currentRevision: x.currentRevision, todayYmd: x.todayInv, todayByKind: x.todayByKind });
      if (v.state !== 'READY') { wait = 'SNAPSHOT_' + v.state; refresh = true; }
      else if (!siasLineageCovers_(x.meta, units, x.lineage)) { wait = 'SNAPSHOT_LINEAGE_MISMATCH'; refresh = true; }
      else {
        var gens = {}; units.forEach(function (u) { gens[u] = x.meta.units[u].generation; });
        return { action: 'START', code: null, generations: gens };
      }
    }
  }
  if ((x.attempts || 0) >= SIAS_DOWNSTREAM_MAX_DEFERRALS_) return { action: 'GIVE_UP', code: 'SNAPSHOT_NOT_READY_FOR_RECOMMENDATION', wait: wait };
  return { action: 'DEFER', code: wait, refresh: refresh };
}
function siasDownstreamEnv_() {
  var base = siasDefaultEnv_(), props = base.props;
  return { props: props, nowMs: base.nowMs, nowIso: base.nowIso, withScriptLock: base.withScriptLock, kmsas: base.kmsas,
    inventoryRevision: base.inventoryRevision, opContext: base.opContext,
    todayYmd: function (p, ms) { var c = gapCalcResolveContext_(p, ms); return c ? c.calculationDate : null; },
    readGap: function (p) { return gapJobReadStateChecked_({ props: props }, p); },
    scheduleDeferFor: function (h, ms) { ScriptApp.newTrigger(h).timeBased().after(ms).create(); },
    clearDefersFor: function (h) { return gapJobDeleteTriggersByHandler_(h); },
    startSnapshot: function (lineage) { return siasStart_(siasDefaultEnv_(), { mode: 'DAILY', upstream: lineage }); } };
}
function siasDownstreamGate_(denv, product, isDeferred) {
  var handler = SIAS_DOWNSTREAM_HANDLERS_[product];
  if (!handler) return { proceed: false, code: 'RECOMMENDATION_PRODUCT_INVALID' };
  var K = denv.kmsas();
  if (!K) return { proceed: false, code: 'SNAPSHOT_RUNTIME_MISSING' };
  var now = denv.nowMs(), key = SIAS_DOWNSTREAM_KEY_ + ':' + product;
  var g = denv.withScriptLock(SIAS_LOCK_MS_, function () {
    try { denv.clearDefersFor(handler); } catch (e) {}
    var today = {}, reads = {};
    SIAS_UPSTREAM_GAPS_.forEach(function (p) {
      try { today[p] = denv.todayYmd(p, now); } catch (e1) { today[p] = null; }
      try { reads[p] = denv.readGap(p); } catch (e2) { reads[p] = { read: 'UNREADABLE' }; }
    });
    var day = siasStr_(today[product]), prev = null;
    try { prev = JSON.parse(denv.props.get(key) || 'null'); } catch (e3) { prev = null; }
    var sameDay = !!prev && prev.date === day;
    var attempts = isDeferred && sameDay && typeof prev.attempts === 'number' ? prev.attempts : 0;
    var refreshes = sameDay && typeof prev.refreshes === 'number' ? prev.refreshes : 0;
    var up = siasUpstreamDecision_(reads, today, 0, 1);
    var lineage = up.action === 'START' ? siasLineageOf_(reads) : null;
    var meta = null, job = null;
    try { meta = siasReadJson_(denv, SIAS_META_KEY_); } catch (e4) { meta = { __corrupt: true }; }
    try { job = siasReadJson_(denv, SIAS_JOB_KEY_); } catch (e5) { job = { __corrupt: true }; }
    var d = siasDownstreamDecision_(K, { product: product, day: day, up: up, lineage: lineage, meta: meta, job: job, nowMs: now,
      todayInv: today.INVENTORY, todayByKind: { OP_STOCK: today.ORDER_PLANNING }, currentRevision: denv.inventoryRevision(), attempts: attempts, prev: prev });
    if (d.action === 'ALREADY_STARTED') return { action: d.action, record: prev };   // the START record is kept as it is
    var doRefresh = d.action === 'DEFER' && d.refresh === true && refreshes < SIAS_DOWNSTREAM_MAX_REFRESHES_;
    var claims = sameDay && typeof prev.claims === 'number' ? prev.claims : (sameDay && prev.decision === 'START' ? 1 : 0);
    var rec = { date: day, product: product, decision: d.action, code: d.code || null, wait: d.wait || null,
      attempts: d.action === 'DEFER' ? attempts + 1 : attempts, refreshes: doRefresh ? refreshes + 1 : refreshes,
      lineage: lineage, generations: d.generations || null, at: denv.nowIso(), claims: claims };
    if (d.action === 'START') { rec.claims = claims + 1; rec.claimId = String(now) + ':' + rec.claims; rec.claimedAtMs = now; rec.phase = 'CLAIMED'; }
    denv.props.set(key, JSON.stringify(rec));
    if (d.action === 'DEFER') denv.scheduleDeferFor(handler, SIAS_DOWNSTREAM_DEFER_MS_);
    return { action: d.action, record: rec, doRefresh: doRefresh, lineage: lineage };
  });
  if (!g || g.ok === false) {
    var bday = null; try { bday = denv.todayYmd(product, now); } catch (eB) { bday = null; }
    var b = siasBusyDefer_(denv, 'DOWNSTREAM_' + product, siasStr_(bday), handler);
    b.proceed = false; return b;
  }
  var refresh = null;
  if (g.doRefresh) { try { refresh = denv.startSnapshot(g.lineage); } catch (eR) { refresh = { success: false, code: 'SNAPSHOT_START_FAILED' }; } }
  return { proceed: g.action === 'START', status: g.action, record: g.record, refresh: refresh,
    claim: g.action === 'START' && g.record ? { product: product, claimId: g.record.claimId } : null };
}
// FULL-DISPLAY-CACHE-3: phase report from the recommendation entry point. Only the current claim, only forward transitions.
// { ok: false } (refused, stale claim or lock busy) means NOT recorded: an entry point that cannot record ACCEPTED must not write.
function siasDownstreamMark_(denv, product, claimId, phase) {
  if (!SIAS_DOWNSTREAM_HANDLERS_[product] || ['ACCEPTED', 'COMPLETED', 'FAILED_BEFORE_ACCEPT', 'FAILED_AFTER_ACCEPT'].indexOf(phase) < 0 || !claimId) return { ok: false, code: 'RECOMMENDATION_MARK_INVALID' };
  var key = SIAS_DOWNSTREAM_KEY_ + ':' + product;
  var r = denv.withScriptLock(SIAS_LOCK_MS_, function () {
    var prev = null;
    try { prev = JSON.parse(denv.props.get(key) || 'null'); } catch (e) { prev = null; }
    if (!prev || prev.decision !== 'START' || prev.claimId !== claimId) return { ok: false, code: 'RECOMMENDATION_CLAIM_NOT_CURRENT' };
    var from = prev.phase || 'CLAIMED', next = SIAS_DOWNSTREAM_PHASES_[from] || [];
    if (next.indexOf(phase) < 0) return { ok: false, code: 'RECOMMENDATION_MARK_TRANSITION_REFUSED', phase: from };
    prev.phase = phase; prev.phaseAt = denv.nowIso();
    denv.props.set(key, JSON.stringify(prev));
    return { ok: true, phase: phase };
  });
  return r && r.ok === true ? r : (r && r.code ? r : { ok: false, code: 'RECOMMENDATION_MARK_LOCK_BUSY' });
}
function siasRecommendationMark_(product, claimId, phase) { return siasDownstreamMark_(siasDownstreamEnv_(), product, claimId, phase); }
// e is the trigger event (or the deferred handler's marker object). Only this gate's own deferral sets siasDeferred.
function siasRecommendationGate_(product, e) { return siasDownstreamGate_(siasDownstreamEnv_(), product, !!(e && e.siasDeferred === true)); }
// Deferral targets. They re-enter the recommendation entry point, whose prologue runs the gate once more.
function deferredWeeklyInventoryRecommendationAfterSnapshot(e) { return runWeeklyInventoryRecommendation({ siasDeferred: true }); }
function deferredMonthlyOrderRecommendationAfterSnapshot(e) { return runMonthlyOrderRecommendation({ siasDeferred: true }); }

// ---- FULL-DISPLAY-CACHE-1 (PROPOSED): Snapshot-only schedule read / update for the Automation Schedule page ----------
// Two dedicated actions. Read changes nothing. Update takes ONLY { enabled, hour, minute }, reconciles ONLY triggers of
// runDailySiteAllocationSnapshot and the one setting key; continuation and deferral triggers are never removed here, so
// a running job keeps going. Readback decides the outcome: APPLIED / PARTIAL / FAILED / UNKNOWN. No retry.
function siasTriggerCensus_(senv) {
  var all;
  try { all = senv.triggers(); } catch (e) { return { readable: false }; }
  var c = { readable: true, daily: 0, continuation: 0, deferred: 0 };
  for (var i = 0; i < all.length; i++) {
    var h; try { h = all[i].getHandlerFunction(); } catch (e2) { return { readable: false }; }
    if (h === SIAS_DAILY_HANDLER_) c.daily++; else if (h === SIAS_CONTINUE_HANDLER_) c.continuation++; else if (h === SIAS_DEFER_HANDLER_) c.deferred++;
  }
  return c;
}
function siasReadStoredSchedule_(senv) {
  var raw;
  try { raw = senv.props.get(SIAS_SCHEDULE_KEY_); } catch (e) { return { readable: false, code: 'SCHEDULE_SETTING_UNREADABLE' }; }
  if (raw === null || raw === undefined || raw === '') return { readable: true, stored: false };
  var o; try { o = JSON.parse(raw); } catch (e2) { return { readable: false, code: 'SCHEDULE_SETTING_MALFORMED' }; }
  if (!o || typeof o !== 'object' || !siasValidTime_(o.hour, o.minute) || o.timezone !== SIAS_TZ_) return { readable: false, code: 'SCHEDULE_SETTING_INVALID' };
  return { readable: true, stored: true, hour: o.hour, minute: o.minute, installedAt: o.installedAt || null };
}
function siasIsoOrNull_(ms) { return typeof ms === 'number' && isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : null; }
function siasScheduleView_(senv, env, canUpdate) {
  var st = siasReadStoredSchedule_(senv), tc = siasTriggerCensus_(senv), job = null, up = null;
  try { job = siasReadJson_(env, SIAS_JOB_KEY_); } catch (e) { job = { __corrupt: true }; }
  try { up = JSON.parse(senv.props.get(SIAS_UPSTREAM_KEY_) || 'null'); } catch (e2) { up = { code: 'UPSTREAM_RECORD_UNREADABLE' }; }
  function upCode(v) { v = siasStr_(v); return /^[A-Z][A-Z0-9_]{2,79}$/.test(v) ? v : (v ? 'SNAPSHOT_ERROR' : null); }
  return {
    schedule: { readable: st.readable === true, code: st.code || null, stored: st.stored === true, enabled: st.stored === true,
      hour: st.stored ? st.hour : null, minute: st.stored ? st.minute : null, timeZone: SIAS_TZ_, installedAt: st.installedAt || null },
    triggers: tc.readable ? { readable: true, daily: tc.daily, continuation: tc.continuation, deferred: tc.deferred } : { readable: false },
    lastRun: !job ? null : (job.__corrupt ? { state: 'UNREADABLE' } : { state: siasSafeStatus_(job.status), mode: job.mode === 'DAILY' ? 'DAILY' : 'ON_DEMAND',
      startedAt: siasIsoOrNull_(job.startedAtMs), finishedAt: siasIsoOrNull_(job.finishedAtMs), code: job.error ? siasSafeCode_(job.error) : null }),
    upstreamLast: up ? { date: siasStr_(up.date) || null, decision: upCode(up.decision), code: upCode(up.code), attempts: typeof up.attempts === 'number' ? up.attempts : null, at: up.at || null } : null,
    upstream: { after: 'Inventory Gap + Order Planning Gap', products: SIAS_UPSTREAM_GAPS_.slice(), maxDeferrals: SIAS_UPSTREAM_MAX_DEFERRALS_, deferMinutes: SIAS_UPSTREAM_DEFER_MS_ / 60000 },
    downstream: siasDownstreamView_(senv, upCode),
    writePolicy: SIAS_SCHEDULE_WRITE_POLICY_,
    canUpdate: canUpdate === true && siasScheduleWriteAllowed_()
  };
}
// FULL-DISPLAY-CACHE-3: Owner decision settled - every valid shared-password signed-in user may change ONLY the Snapshot
// schedule. The update below touches only the Snapshot daily handler; no other schedule, job or business write follows.
// (FDC-2 text kept for history:) shared READ access is not schedule WRITE access. The update shipped
// DENIED. Enabling it is a separate, approved release: set SIAS_SCHEDULE_WRITE_POLICY_ to 'DEPLOYMENT_ACCESS' (the
// existing deployment-level authority automationScheduleAuthority_), add the action to the production profile and
// regenerate the paired policy (RELEASE-PLAN.md). No new identity or role system is created here.
var SIAS_SCHEDULE_WRITE_POLICY_ = 'DEPLOYMENT_ACCESS';
function siasScheduleWriteAllowed_() {
  if (SIAS_SCHEDULE_WRITE_POLICY_ !== 'DEPLOYMENT_ACCESS') return false;
  try { return typeof automationScheduleAuthority_ === 'function' && (automationScheduleAuthority_() || {}).ok === true; } catch (e) { return false; }
}
function siasDownstreamView_(senv, upCode) {
  var out = {};
  Object.keys(SIAS_DOWNSTREAM_HANDLERS_).forEach(function (p) {
    var r = null;
    try { r = JSON.parse(senv.props.get(SIAS_DOWNSTREAM_KEY_ + ':' + p) || 'null'); } catch (e) { r = { code: 'DOWNSTREAM_RECORD_UNREADABLE' }; }
    out[p] = r ? { date: siasStr_(r.date) || null, decision: upCode(r.decision), code: upCode(r.code), attempts: typeof r.attempts === 'number' ? r.attempts : null,
      phase: upCode(r.phase), jobRunId: siasStr_(r.jobRunId) || null, jobOutcome: upCode(r.jobOutcome), refreshes: typeof r.refreshes === 'number' ? r.refreshes : null, at: r.at || null } : null;
  });
  return { gate: 'recommendation waits for a fully published snapshot of the same gap runs', maxDeferrals: SIAS_DOWNSTREAM_MAX_DEFERRALS_,
    deferMinutes: SIAS_DOWNSTREAM_DEFER_MS_ / 60000, entryPointsWired: typeof SIAS_RECO_ENTRY_BUILD_ !== 'undefined' && SIAS_RECO_ENTRY_BUILD_ === 'SI-ALLOC-CODEX7-ENTRY-1' && typeof SIAS_RECO_JOB_BUILD_ !== 'undefined' && SIAS_RECO_JOB_BUILD_ === 'SI-ALLOC-CODEX7-JOB-1', last: out };
}
function siasScheduleUpdate_(senv, env, payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return { success: false, code: 'SCHEDULE_PAYLOAD_INVALID', zero_write: true };
  var keys = Object.keys(payload);
  for (var i = 0; i < keys.length; i++) if (keys[i] !== 'enabled' && keys[i] !== 'hour' && keys[i] !== 'minute') return { success: false, code: 'SCHEDULE_PAYLOAD_INVALID', zero_write: true };
  if (typeof payload.enabled !== 'boolean') return { success: false, code: 'SCHEDULE_PAYLOAD_INVALID', zero_write: true };
  var h = payload.hour, m = payload.minute;
  if (!(typeof h === 'number' && Math.floor(h) === h && h >= 0 && h <= 23)) return { success: false, code: 'INVALID_HOUR', zero_write: true };
  if (!(typeof m === 'number' && Math.floor(m) === m && m >= 0 && m <= 59)) return { success: false, code: 'INVALID_MINUTE', zero_write: true };
  var r = env.withScriptLock(SIAS_LOCK_MS_, function () {
    var before = siasTriggerCensus_(senv);
    if (!before.readable) return { refused: 'TRIGGERS_UNREADABLE' };
    var st = siasReadStoredSchedule_(senv), steps = [], failed = null;
    try {
      if (payload.enabled) {
        if (before.daily === 1 && st.readable && st.stored && st.hour === h && st.minute === m) steps.push('NO_CHANGE');
        else {
          var made = senv.create(h, m); steps.push('CREATED');
          if (!made || made.getHandlerFunction() !== SIAS_DAILY_HANDLER_) throw { siasCode: 'TRIGGER_CREATE_UNPROVEN' };
          var keep = made.getUniqueId(), removed = 0;
          senv.triggers().forEach(function (t) { if (t.getHandlerFunction() === SIAS_DAILY_HANDLER_ && t.getUniqueId() !== keep) { senv.remove(t); removed++; } });
          steps.push('REMOVED_OTHER_DAILY:' + removed);
          senv.props.set(SIAS_SCHEDULE_KEY_, JSON.stringify({ hour: h, minute: m, timezone: SIAS_TZ_, installedAt: senv.nowIso() })); steps.push('STORED');
        }
      } else {
        var off = 0;
        senv.triggers().forEach(function (t) { if (t.getHandlerFunction() === SIAS_DAILY_HANDLER_) { senv.remove(t); off++; } });
        steps.push('REMOVED_DAILY:' + off);
        if (st.stored || !st.readable) { senv.props.del(SIAS_SCHEDULE_KEY_); steps.push('SETTING_CLEARED'); }
      }
    } catch (e) { failed = (e && e.siasCode) || 'SCHEDULE_STEP_FAILED'; }
    var view = siasScheduleView_(senv, env, true), s2 = view.schedule, t2 = view.triggers;
    var proven = s2.readable && t2.readable && (payload.enabled
      ? (s2.stored && s2.hour === h && s2.minute === m && t2.daily === 1)
      : (!s2.stored && t2.daily === 0));
    var changed = steps.length && steps[0] !== 'NO_CHANGE';
    var outcome = failed ? (changed ? 'PARTIAL' : 'FAILED') : (proven ? 'APPLIED' : 'UNKNOWN');
    return { outcome: outcome, code: failed || (proven ? null : 'READBACK_UNCONFIRMED'), steps: steps, view: view };
  });
  if (!r || r.ok === false) return { success: false, code: (r && r.reason) || 'SCRIPT_LOCK_BUSY', zero_write: true };
  if (r.refused) return { success: false, code: r.refused, zero_write: true };
  return { success: true, data: r };
}
function handleSiteAllocationSnapshotScheduleGet_(body, canUpdate) { return { success: true, data: siasScheduleView_(siasScheduleEnv_(), siasDefaultEnv_(), canUpdate === true) }; }
function handleSiteAllocationSnapshotScheduleUpdate_(body) {
  if (!siasScheduleWriteAllowed_()) return { success: false, code: 'SCHEDULE_WRITE_NOT_ENABLED', zero_write: true };   // FULL-DISPLAY-CACHE-2: denied by default
  return siasScheduleUpdate_(siasScheduleEnv_(), siasDefaultEnv_(), (body && body.payload) || null);
}


// CODEX7: called inside the existing 49_ short script lock; never acquires another lock.
function siasRecommendationBinding_(gate, product) {
  if (!gate || gate.proceed !== true || !gate.claim || !gate.record || gate.claim.product !== product) return null;
  return { product: product, claimId: gate.claim.claimId, date: gate.record.date,
    lineage: gate.record.lineage, generations: gate.record.generations };
}
function siasSameGenerations_(a, b) {
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) || Array.isArray(b)) return false;
  var keys = Object.keys(a).sort(), other = Object.keys(b).sort();
  return keys.length > 0 && keys.join('\n') === other.join('\n') && keys.every(function (k) { return typeof a[k] === 'string' && a[k] !== '' && a[k] === b[k]; });
}
function siasRecommendationJobMarkLocked_(env, binding, jobRunId, phase, outcome) {
  if (!env || env.snapshotLockHeld !== true) return { ok: false, code: 'RECOMMENDATION_MARK_LOCK_REQUIRED' };
  if (!binding || binding.product !== 'ORDER_PLANNING' || !binding.claimId || typeof binding.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(binding.date) || typeof jobRunId !== 'string' || !jobRunId.trim() ||
      ['CHECK', 'ACCEPTED', 'COMPLETED', 'FAILED_AFTER_ACCEPT'].indexOf(phase) < 0) return { ok: false, code: 'RECOMMENDATION_MARK_INVALID' };
  var key = SIAS_DOWNSTREAM_KEY_ + ':ORDER_PLANNING', prev;
  try { prev = JSON.parse(env.props.get(key) || 'null'); } catch (e) { return { ok: false, code: 'RECOMMENDATION_MARK_STORE_UNAVAILABLE' }; }
  if (!prev || prev.decision !== 'START' || prev.product !== binding.product || prev.claimId !== binding.claimId || prev.date !== binding.date ||
      !siasSameLineage_(prev.lineage, binding.lineage) || !siasSameGenerations_(prev.generations, binding.generations) ||
      (prev.jobRunId && prev.jobRunId !== jobRunId)) return { ok: false, code: 'RECOMMENDATION_CLAIM_NOT_CURRENT' };
  var from = prev.phase || 'CLAIMED';
  if (phase === 'CHECK') { var accepted = from === 'ACCEPTED' && prev.jobRunId === jobRunId; return { ok: accepted, code: accepted ? null : 'RECOMMENDATION_CLAIM_NOT_ACCEPTED' }; }
  if (from === phase && prev.jobRunId === jobRunId) return { ok: true, phase: phase, idempotent: true };
  if ((SIAS_DOWNSTREAM_PHASES_[from] || []).indexOf(phase) < 0) return { ok: false, code: 'RECOMMENDATION_MARK_TRANSITION_REFUSED' };
  prev.phase = phase; prev.jobRunId = jobRunId; prev.phaseAt = env.timestamp();
  if (outcome) prev.jobOutcome = outcome;
  try { env.props.set(key, JSON.stringify(prev)); } catch (e2) { return { ok: false, code: 'RECOMMENDATION_MARK_STORE_UNAVAILABLE' }; }
  return { ok: true, phase: phase };
}

// OVERWRITE2: durable work rows are never appended to the public Snapshot tab.
var SIAS_WORK_SHEET_ = '__site_allocation_snapshot_work';
var SIAS_COMMIT_KEY_ = 'KM_SIAS_PUBLICATION_COMMIT_V2';

function siasWorkSheet_(ss, state) {
  if (!state || state.storageVersion !== 2 || !state.runId) throw siasStoreErr_('SNAPSHOT_STORAGE_UPGRADE_REQUIRED');
  var work = ss.getSheetByName(SIAS_WORK_SHEET_), fresh = false; if (!work) { work = ss.insertSheet(SIAS_WORK_SHEET_); fresh = true; }
  var cell = work.getRange(1, 1), note = String(cell.getNote() || ''), owned = /^KM_SIAS_WORK_V[23]:(.*)$/.exec(note);
  if (!fresh && !owned) throw siasStoreErr_('SNAPSHOT_WORKSPACE_NOT_OWNED');
  if (fresh) work.getRange(1, 1, 1, KMSAS.HEADERS.length).setValues([KMSAS.HEADERS.slice()]);
  var head = work.getRange(1, 1, 1, KMSAS.HEADERS.length).getValues()[0]; if (!head || head.some(function (v, i) { return siasStr_(v) !== KMSAS.HEADERS[i]; })) throw siasStoreErr_('SNAPSHOT_WORKSPACE_HEADER_MISMATCH');
  if (!owned || owned[1] !== state.runId) {
    if (Object.keys(state.rowsWritten || {}).length) throw siasStoreErr_('SNAPSHOT_WORKSPACE_LOST');
    var meta = siasReadJson_({ props: gapJobScriptProps_() }, SIAS_META_KEY_); if (meta && meta.__corrupt) throw siasStoreErr_('SNAPSHOT_META_CORRUPT'); siasSummaryTrimWork_(work, meta || {}, state.runId);
  }
  cell.setNote('KM_SIAS_WORK_V3:' + state.runId); work.hideSheet(); return work;
}
function siasTableRows_(sheet, K) {
  var n = sheet.getLastRow();
  if (n < 2) return [];
  return sheet.getRange(2, 1, n - 1, K.HEADERS.length).getValues().filter(function (r) {
    return r.some(function (v) { return v !== '' && v !== null; });
  }).map(function (r) { return K.valuesToRow(r); });
}
function siasPublicationRows_(formal, work, K, state, meta) {
  var changed = Object.create(null), rows = [], counts = Object.create(null);
  state.units.forEach(function (u) { changed[u] = true; });
  siasTableRows_(work, K).forEach(function (r) {
    if (r.generation === state.runId && changed[r.unit_key]) rows.push(r);
  });
  if (state.mode !== 'DAILY') siasTableRows_(formal, K).forEach(function (r) {
    var m = meta.units && meta.units[r.unit_key];
    if (!changed[r.unit_key] && m && r.generation === m.generation) rows.push(r);
  });
  K.assertUniqueRows(rows);
  rows.forEach(function (r) { counts[r.unit_key] = (counts[r.unit_key] || 0) + 1; });
  Object.keys(meta.units || {}).forEach(function (u) {
    if (!Number.isSafeInteger(meta.units[u].rowCount) || meta.units[u].rowCount < 0 || (counts[u] || 0) !== meta.units[u].rowCount)
      throw siasStoreErr_('SNAPSHOT_REPLACEMENT_ROWS_INCOMPLETE');
  });
  return rows;
}
function siasOverwriteRows_(sheet, K, rows) {
  if (!sheet.siasPhysicalSheet_) {
    var old = rows.map(function (r) { return K.rowToValues(r); }), height = Math.max(old.length, sheet.getLastRow() - 1); if (!height) return;
    while (old.length < height) old.push(K.HEADERS.map(function () { return ''; })); if (sheet.getMaxRows() < height + 1) sheet.insertRowsAfter(sheet.getMaxRows(), height + 1 - sheet.getMaxRows()); sheet.getRange(2, 1, height, K.HEADERS.length).setValues(old); return;
  }
  var raw = sheet.siasPhysicalSheet_, records = siasSummaryEncode_(rows), H = SIAS_SUMMARY_HEADERS_, width = Math.max(raw.getLastColumn(), H.length), values = [H.slice()];
  records.forEach(function (r) { values.push(H.map(function (h) { return r[h] === null || r[h] === undefined ? '' : r[h]; })); });
  var height = Math.max(values.length, raw.getLastRow()); while (values.length < height) values.push([]); values.forEach(function (r) { while (r.length < width) r.push(''); });
  if (raw.getMaxRows() < height) raw.insertRowsAfter(raw.getMaxRows(), height - raw.getMaxRows()); raw.getRange(1, 1, height, width).setValues(values); sheet.siasInvalidate_();
}
function siasCommitPublication_(env, state, work, formal, plan) {
  var K = env.kmsas(), result;
  if (plan && ((plan.attemptCount || 0) >= 3 || env.nowMs() - plan.createdAtMs > SIAS_STALE_JOB_MS_))
    return { success: false, status: 'PUBLICATION_BLOCKED', code: 'SNAPSHOT_COMMIT_RECOVERY_REQUIRED' };
  try {
    result = env.withScriptLock(SIAS_LOCK_MS_, function () {
      if (!plan || plan.runId !== state.runId || plan.storageVersion !== 2 || !plan.meta || !Array.isArray(plan.units))
        throw siasStoreErr_('SNAPSHOT_COMMIT_INVALID');
      var current = siasReadJson_(env, SIAS_META_KEY_) || {}, rev = env.inventoryRevision();
      if (current.__corrupt) throw siasStoreErr_('SNAPSHOT_META_CORRUPT');
      if (!plan.writeStarted && (K.maintenanceOf(current) || rev !== state.startRevision)) {
        var reason = K.maintenanceOf(current) ? 'MAINTENANCE_IN_PROGRESS' : 'SOURCE_CHANGED_DURING_RUN';
        state.status = 'FAILED'; state.published = []; state.refused = {};
        state.units.forEach(function (u) { state.refused[u] = reason; });
        siasWriteJson_(env, SIAS_JOB_KEY_, state);
        siasWriteJson_(env, SIAS_COMMIT_KEY_, null);
        return { ok: false, aborted: reason };
      }
      if (current.maintenance) plan.meta.maintenance = current.maintenance;
      plan.meta.summarySchemaVersion = 4;
      var rows = siasPublicationRows_(formal, work, K, state, plan.meta);
      plan.attemptCount = (plan.attemptCount || 0) + 1;
      plan.writeStarted = true;
      siasWriteJson_(env, SIAS_COMMIT_KEY_, plan);
      siasOverwriteRows_(formal, K, rows);
      if (env.flush) env.flush();
      var actual = siasTableRows_(formal, K), counts = Object.create(null);
      K.assertUniqueRows(actual);
      actual.forEach(function (r) {
        var m = plan.meta.units[r.unit_key];
        if (!m || r.generation !== m.generation) throw siasStoreErr_('SNAPSHOT_REPLACEMENT_READBACK_FAILED');
        counts[r.unit_key] = (counts[r.unit_key] || 0) + 1;
      });
      Object.keys(plan.meta.units).forEach(function (u) {
        if ((counts[u] || 0) !== plan.meta.units[u].rowCount) throw siasStoreErr_('SNAPSHOT_REPLACEMENT_READBACK_FAILED');
      });
      siasWriteJson_(env, SIAS_META_KEY_, plan.meta);
      state.status = 'DONE'; state.published = plan.units.slice(); state.refused = {}; state.finishedAtMs = env.nowMs();
      siasWriteJson_(env, SIAS_JOB_KEY_, state);
      siasWriteJson_(env, SIAS_COMMIT_KEY_, null);
      return { ok: true, rows: actual.length };
    });
  } catch (e) {
    env.log('PUBLICATION_PENDING', { runId: state.runId, code: e && e.siasCode || 'SNAPSHOT_COMMIT_FAILED' });
    if ((plan && plan.attemptCount || 0) < 3) env.scheduleContinuation(SIAS_BUSY_DELAY_MS_);
    return { success: false, status: 'PUBLICATION_PENDING', code: e && e.siasCode || 'SNAPSHOT_COMMIT_FAILED' };
  }
  if (result && result.aborted) return { success: false, status: 'FAILED', code: result.aborted, formalSheetUnchanged: true };
  if (!result || result.ok !== true) {
    env.scheduleContinuation(SIAS_CONTINUE_DELAY_MS_);
    return { success: true, status: 'FINISH_RESCHEDULED' };
  }
  siasSummaryAfterCommit_(env, work);
  siasStartQueued_(env, state);
  env.log('FINISH', { runId: state.runId, status: 'DONE', published: state.published, refused: {}, replacementRows: result.rows });
  return { success: true, status: 'DONE', runId: state.runId, published: state.published, refused: {}, replacementRows: result.rows };
}

function siasCompanyIdentity_(ss, id) {
  var sh = ss.getSheetByName('company_legal_entities');
  if (!sh || sh.getLastRow() < 2) throw siasStoreErr_('FACTORY_COMPANY_IDENTITY_MISSING');
  var h = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0], a = h.indexOf('company_legal_entity_id'), b = h.indexOf('company');
  if (a < 0 || b < 0) throw siasStoreErr_('FACTORY_COMPANY_IDENTITY_HEADERS');
  var n = sh.getLastRow() - 1, ids = sh.getRange(2, a + 1, n, 1).getValues(), names = sh.getRange(2, b + 1, n, 1).getValues(), out = [];
  ids.forEach(function (r, i) { if (siasStr_(r[0]) === id) out.push(siasStr_(names[i][0])); });
  if (out.length !== 1 || !out[0]) throw siasStoreErr_('FACTORY_COMPANY_IDENTITY_AMBIGUOUS');
  return out[0];
}
function siasBindFactoryInputs_(ss, inp, markets, skus) {
  var mi = Object.create(null), si = Object.create(null), companies = Object.create(null);
  function index(rows, key, target) { rows.forEach(function (r) { var id = siasStr_(r[key]); if (!id) return; if (target[id]) throw siasStoreErr_('FACTORY_IDENTITY_DUPLICATE'); target[id] = r; }); }
  index(markets, 'marketplace_id', mi); index(skus, 'sku_id', si);
  function company(r) { var c = siasStr_(r.company), id = siasStr_(r.company_legal_entity_id); if (id) { var name = companies[id] || (companies[id] = siasCompanyIdentity_(ss, id)); if (c && c !== name) throw siasStoreErr_('FACTORY_COMPANY_IDENTITY_CONFLICT'); c = name; } return c; }
  function bind(r, scoped) {
    var x = Object.assign({}, r), sid = siasStr_(r.sku_id), mid = siasStr_(r.marketplace_id), s = sid ? si[sid] : null, m = mid ? mi[mid] : null;
    if (sid && (!s || !siasStr_(s.sku))) throw siasStoreErr_('FACTORY_SKU_IDENTITY_MISSING');
    if (sid && siasStr_(r.sku) && siasStr_(r.sku) !== siasStr_(s.sku)) throw siasStoreErr_('FACTORY_SKU_IDENTITY_CONFLICT');
    x.sku = siasStr_(r.sku) || siasStr_(s && s.sku);
    if (mid && !m) throw siasStoreErr_('FACTORY_MARKETPLACE_IDENTITY_MISSING');
    var mc = m ? company(m) : '', rc = company(r);
    ['company','country','marketplace'].forEach(function (k) {
      var existing = k === 'company' ? rc : siasStr_(r[k]), expected = m ? (k === 'company' ? mc : siasStr_(m[k])) : '';
      if (existing && expected && existing !== expected) throw siasStoreErr_('FACTORY_LISTING_IDENTITY_CONFLICT');
      x[k] = existing || expected;
    });
    if (scoped && (!x.sku || !x.company || !x.country || !x.marketplace)) throw siasStoreErr_('FACTORY_RECEIVER_IDENTITY_INCOMPLETE');
    if (!siasStr_(x.inventory_condition) && s && siasStr_(s.inventory_condition)) x.inventory_condition = s.inventory_condition;
    return x;
  }
  inp.marketplaceSkus = (inp.marketplaceSkus || []).filter(function (r) { return Object.keys(r).some(function (k) { return siasStr_(r[k]); }); }).map(function (r) { return bind(r, true); });
  inp.fcRegularForecast = (inp.fcRegularForecast || []).map(function (r) { return bind(r, false); });
  inp.factoryStock = (inp.factoryStock || []).map(function (r) { return bind(r, false); });
  inp.warehouses = (inp.warehouses || []).map(function (r) { var x = Object.assign({}, r); x.company = company(r); return x; });
  return siasSummaryExcludeTw_(inp);
}
function siteAllocationSnapshotPublicationStatus() {
  var env = siasDefaultEnv_(), K = env.kmsas(), meta = siasReadJson_(env, SIAS_META_KEY_) || {}, job = siasReadJson_(env, SIAS_JOB_KEY_) || {};
  var result = { success: true, runtimeStorageContract: 'SITE_STOCK_SUMMARY_V4', runtimePatch: 'SUMMARY-READ-1', targetPhysicalColumns: 22, storageVersion: meta.storageVersion || 1, summarySchemaVersion: meta.summarySchemaVersion || 1, jobStatus: job.status || 'NO_JOB', jobError: job.error || null, refused: job.refused || {}, factoryDiagnostics: job.factoryDiagnostics || null, publicationPending: !!siasReadJson_(env, SIAS_COMMIT_KEY_), rowsByKind: {}, physicalRowsByKind: {}, physicalRowCount: 0, physicalRowKindColumn: false, factoryStates: {}, units: {} };
  try {
    var ss = env.io(env.context(env.nowMs())).openTarget(), raw = ss.getSheetByName(SIAS_SHEET_); if (!raw) siasSummaryError_('SNAPSHOT_SHEET_MISSING');
    var headers = raw.getRange(1, 1, 1, raw.getLastColumn()).getValues()[0]; result.physicalColumns = headers.filter(function (h) { return siasStr_(h); }).length;
    var kindColumn = headers.indexOf('row_kind'); result.physicalRowKindColumn = kindColumn >= 0;
    if (raw.getLastRow() > 1) raw.getRange(2, 1, raw.getLastRow() - 1, raw.getLastColumn()).getValues().forEach(function (r) { if (r.some(function (v) { return v !== '' && v !== null; })) { result.physicalRowCount++; if (kindColumn >= 0) { var kind = siasStr_(r[kindColumn]); if (kind) result.physicalRowsByKind[kind] = (result.physicalRowsByKind[kind] || 0) + 1; } } });
    var view = env.sheet(ss), rows = siasTableRows_(view, K);
    rows.forEach(function (r) { var kind = siasStr_(r.row_kind) || 'MISSING_KIND'; result.rowsByKind[kind] = (result.rowsByKind[kind] || 0) + 1; if (kind === 'FACTORY') { var state = siasStr_(r.factory_state) || 'BLANK_STATE'; result.factoryStates[state] = (result.factoryStates[state] || 0) + 1; } });
    ['FACTORY|ALL','FACTORY_POOL|ALL'].forEach(function (u) { var m = meta.units && meta.units[u]; result.units[u] = m ? { rowCount: m.rowCount, presentRows: rows.filter(function (r) { return r.unit_key === u && r.generation === m.generation; }).length, lastError: m.lastError ? m.lastError.reason : null } : { rowCount: null, presentRows: 0, lastError: 'NEVER_PUBLISHED' }; });
  } catch (e) { result.success = false; result.code = e && e.siasCode || 'SNAPSHOT_STATUS_UNAVAILABLE'; }
  env.log('PUBLICATION_STATUS', result); return result;
}


// One visible row per site / SKU / condition. Technical OP/pool records stay in the owned hidden workspace.
var SIAS_SUMMARY_HEADERS_ = ['unit_key','generation','run_id','site_key','company','country','marketplace','sku','inventory_condition',
  'calculation_date','calculated_at','source_revision','formula_version','overseas_state','overseas_opening_qty','overseas_base18_qty',
  'overseas_warehouse_qty_json','overseas_receiver_count','factory_state','factory_qty','factory_pools_json','display_line_json'];
function siasSummaryError_(code) { throw siasStoreErr_(code); }
function siasSummaryKey_(r) { return JSON.stringify([r.site_key, siasStr_(r.sku).toUpperCase(), r.inventory_condition]); }
function siasSummaryOverseasCheck_(row, line, K) {
  var facts = K.overseasFields(line, row.site_key), quantity = facts.opening;
  if ((facts.state === 'NOT_ELIGIBLE' || facts.state === 'SKIPPED') && quantity === null) quantity = 0;
  if (row.overseas_state !== facts.state || row.overseas_opening_qty !== quantity) siasSummaryError_('SUMMARY_OVERSEAS_TOTAL_MISMATCH');
}
function siasSummaryFactoryComponent_(r) {
  if (!r || siasStr_(r.inventory_condition).toUpperCase() !== 'LIKE_NEW') return r;
  if (r.factory_state !== 'NOT_APPLICABLE' || r.factory_reason !== 'LIKE_NEW_NOT_PLANNED' || r.factory_cn_qty !== null || r.factory_tw_qty !== null || (r.factory_pools_json !== '' && r.factory_pools_json !== '[]')) siasSummaryError_('FACTORY_QTY_UNCONFIRMED_OR_TW_ALLOCATED');
  var copy = Object.assign({}, r); copy.factory_cn_qty = 0; copy.factory_tw_qty = 0; copy.factory_pools_json = '[]'; copy.summaryNotApplicable = true; return copy;
}
function siasSummaryEncode_(rows) {
  var groups = Object.create(null), order = [], out = [];
  (rows || []).forEach(function (r) {
    if (r.row_kind !== 'OVERSEAS' && r.row_kind !== 'FACTORY') return;
    var key = siasSummaryKey_(r), g = groups[key];
    if (!g) { g = groups[key] = {}; order.push(key); }
    var name = r.row_kind === 'OVERSEAS' ? 'o' : 'f'; if (g[name]) siasSummaryError_('SUMMARY_DUPLICATE_COMPONENT'); g[name] = r;
  });
  order.forEach(function (key) {
    var g = groups[key], o = g.o, f = siasSummaryFactoryComponent_(g.f), base = o || f;
    if (o && f) ['generation','run_id','site_key','company','country','marketplace','inventory_condition','calculation_date','source_revision'].forEach(function (h) { if (siasStr_(o[h]) !== siasStr_(f[h])) siasSummaryError_('SUMMARY_MIXED_CONTEXT_REQUIRES_DAILY'); });
    if (f && (!Number.isSafeInteger(f.factory_cn_qty) || f.factory_cn_qty < 0 || f.factory_tw_qty !== 0)) siasSummaryError_('FACTORY_QTY_UNCONFIRMED_OR_TW_ALLOCATED');
    var pools = f ? JSON.parse(f.factory_pools_json) : [];
    if (!Array.isArray(pools)) siasSummaryError_('FACTORY_DETAIL_INVALID');
    var sum = 0, seen = Object.create(null);
    pools = pools.filter(function (p) {
      if (!p || !siasStr_(p.warehouseId)) siasSummaryError_('FACTORY_WAREHOUSE_REQUIRED');
      if (siasStr_(p.sourceCountry).toUpperCase() === 'TW') { if (p.allocatedToSite > 0) siasSummaryError_('TW_FACTORY_ALLOCATION_FORBIDDEN'); return false; }
      if (seen[p.warehouseId]) siasSummaryError_('FACTORY_WAREHOUSE_DUPLICATE'); seen[p.warehouseId] = true;
      if (p.allocatedToSite !== null) { if (!Number.isSafeInteger(p.allocatedToSite) || p.allocatedToSite < 0) siasSummaryError_('FACTORY_WAREHOUSE_QTY_INVALID'); sum += p.allocatedToSite; }
      return true;
    });
    if (f && sum !== f.factory_cn_qty) siasSummaryError_('FACTORY_WAREHOUSE_TOTAL_MISMATCH');
    var record = {}; SIAS_SUMMARY_HEADERS_.forEach(function (h) { record[h] = base[h] === undefined ? null : base[h]; });
    record.unit_key = 'SITE_STOCK|' + base.company + '|' + base.country;
    record.formula_version = 'SITE_STOCK_SUMMARY_V4';
    record.calculated_at = o && f ? (siasStr_(o.calculated_at) > siasStr_(f.calculated_at) ? o.calculated_at : f.calculated_at) : base.calculated_at;
    record.overseas_state = o ? o.overseas_state : 'NOT_APPLICABLE';
    record.overseas_opening_qty = o ? o.overseas_opening_qty : 0;
    if (o && (o.overseas_state === 'NOT_ELIGIBLE' || o.overseas_state === 'SKIPPED') && record.overseas_opening_qty === null) record.overseas_opening_qty = 0;
    record.overseas_base18_qty = o ? o.overseas_base18_qty : 0; record.overseas_warehouse_qty_json = o ? o.overseas_warehouse_qty_json : '{}'; record.overseas_receiver_count = o ? o.overseas_receiver_count : 0;
    record.factory_state = f ? f.factory_state : 'NOT_ELIGIBLE'; record.factory_qty = f ? f.factory_cn_qty : 0; record.factory_pools_json = JSON.stringify(pools);
    var payload = { kind: 'SITE_STOCK_SUMMARY_V4', line: o ? JSON.parse(o.display_line_json) : null,
      o: o ? { formula: o.formula_version, at: o.calculated_at } : null, f: f ? { formula: f.formula_version, at: f.calculated_at } : null };
    if (f && f.summaryNotApplicable) payload.f.notApplicable = true;
    record.display_line_json = JSON.stringify(payload);
    if (o) siasSummaryOverseasCheck_(record, payload.line, KMSAS);
    if (record.display_line_json.length > 49000) siasSummaryError_('SUMMARY_LINE_TOO_LARGE');
    out.push(record);
  });
  return out;
}
function siasSummaryDecode_(rows, K) {
  var out = [], seen = Object.create(null);
  (rows || []).forEach(function (r) {
    var prior = r.formula_version === 'SITE_STOCK_SUMMARY_V3' && r.row_kind === 'SITE_STOCK';
    var current = r.formula_version === 'SITE_STOCK_SUMMARY_V4' && !Object.prototype.hasOwnProperty.call(r, 'row_kind');
    if (!prior && !current) siasSummaryError_('SUMMARY_ROW_FORMAT_INVALID');
    var key = siasSummaryKey_(r); if (seen[key]) siasSummaryError_('SUMMARY_ROW_DUPLICATE'); seen[key] = true;
    var p = JSON.parse(r.display_line_json);
    if (!p || p.kind !== r.formula_version || (!p.o && !p.f)) siasSummaryError_('SUMMARY_PAYLOAD_INVALID');
    if (!Number.isSafeInteger(r.factory_qty) || r.factory_qty < 0) siasSummaryError_('SUMMARY_FACTORY_QTY_INVALID');
    function common() { var x = {}; K.HEADERS.forEach(function (h) { x[h] = r[h] === undefined ? null : r[h]; }); return x; }
    if (p.o) {
      siasSummaryOverseasCheck_(r, p.line, K);
      var o = common(); o.unit_key = 'OVERSEAS|' + r.company + '|' + r.country; o.row_kind = 'OVERSEAS'; o.formula_version = p.o.formula; o.calculated_at = p.o.at;
      o.overseas_reason = o.overseas_state === 'OK' ? '' : siasStr_(o.overseas_state); o.factory_state = ''; o.factory_reason = ''; o.factory_cn_qty = null; o.factory_tw_qty = null; o.factory_pools_json = '';
      o.display_line_json = JSON.stringify(p.line); out.push(o);
    }
    if (p.f) {
      var f = common(), pools = JSON.parse(r.factory_pools_json); if (!Array.isArray(pools)) siasSummaryError_('SUMMARY_POOLS_INVALID');
      var qty = 0, ids = Object.create(null); pools.forEach(function (pool) { if (!pool || !siasStr_(pool.warehouseId) || ids[pool.warehouseId] || siasStr_(pool.sourceCountry).toUpperCase() === 'TW') siasSummaryError_('SUMMARY_POOL_IDENTITY_INVALID'); ids[pool.warehouseId] = true; if (pool.allocatedToSite !== null) { if (!Number.isSafeInteger(pool.allocatedToSite) || pool.allocatedToSite < 0) siasSummaryError_('SUMMARY_POOL_QTY_INVALID'); qty += pool.allocatedToSite; } });
      if (qty !== r.factory_qty) siasSummaryError_('SUMMARY_FACTORY_TOTAL_MISMATCH');
      f.unit_key = K.FACTORY_UNIT; f.row_kind = 'FACTORY'; f.formula_version = p.f.formula; f.calculated_at = p.f.at; f.factory_cn_qty = r.factory_qty; f.factory_tw_qty = 0;
      f.factory_reason = f.factory_state === 'OK' ? '' : siasStr_(f.factory_state); f.overseas_state = ''; f.overseas_reason = ''; f.overseas_opening_qty = null; f.overseas_base18_qty = null; f.overseas_warehouse_qty_json = ''; f.overseas_receiver_count = null; f.display_line_json = ''; out.push(f);
      if (p.f.notApplicable === true) {
        if (siasStr_(r.inventory_condition).toUpperCase() !== 'LIKE_NEW' || r.factory_state !== 'NOT_APPLICABLE' || r.factory_qty !== 0 || pools.length !== 0) siasSummaryError_('SUMMARY_NOT_APPLICABLE_INVALID');
        f.factory_cn_qty = null; f.factory_tw_qty = null; f.factory_reason = 'LIKE_NEW_NOT_PLANNED'; f.factory_pools_json = '';
      }
    }
  });
  return out;
}
function siasSummaryAux_(ss, env, K) {
  var journal = siasReadJson_(env, SIAS_COMMIT_KEY_), meta = journal ? journal.meta : siasReadJson_(env, SIAS_META_KEY_);
  if (!meta || meta.__corrupt || journal && journal.__corrupt) siasSummaryError_('SUMMARY_CONTROL_UNREADABLE');
  var work = ss.getSheetByName(SIAS_WORK_SHEET_); if (!work) siasSummaryError_('SUMMARY_AUX_WORKSPACE_MISSING');
  if (!/^KM_SIAS_WORK_V[23]:/.test(String(work.getRange(1, 1).getNote() || ''))) siasSummaryError_('SUMMARY_AUX_WORKSPACE_NOT_OWNED');
  var rows = siasTableRows_(work, K).filter(function (r) { var m = meta.units && meta.units[r.unit_key]; return (r.row_kind === 'OP_STOCK' || r.row_kind === 'FACTORY_POOL') && m && r.generation === m.generation; });
  K.assertUniqueRows(rows); var counts = {}; rows.forEach(function (r) { counts[r.unit_key] = (counts[r.unit_key] || 0) + 1; });
  Object.keys(meta.units || {}).forEach(function (u) { var kind = K.unitKind(u); if ((kind === 'OP_STOCK' || kind === 'FACTORY_POOL') && (counts[u] || 0) !== meta.units[u].rowCount) siasSummaryError_('SUMMARY_AUX_ROWS_INCOMPLETE'); });
  return rows;
}
function siasSummaryHeader_(raw, K) {
    var h = raw.getRange(1, 1, 1, raw.getLastColumn()).getValues()[0]; while (h.length && !siasStr_(h[h.length - 1])) h.pop();
    var legacy = h.length === K.HEADERS.length && h.every(function (v, i) { return siasStr_(v) === K.HEADERS[i]; });
    var summary = h.length === SIAS_SUMMARY_HEADERS_.length && h.every(function (v, i) { return siasStr_(v) === SIAS_SUMMARY_HEADERS_[i]; });
    var priorHeaders = SIAS_SUMMARY_HEADERS_.slice(); priorHeaders.splice(3, 0, 'row_kind');
    var priorSummary = h.length === priorHeaders.length && h.every(function (v, i) { return siasStr_(v) === priorHeaders[i]; });
    if (!legacy && !summary && !priorSummary) siasSummaryError_('SNAPSHOT_SHEET_HEADER_MISMATCH');
    return { headers: h, legacy: legacy };
}
function siasSummaryView_(raw, K, auxiliary) {
  var cache = null; siasSummaryHeader_(raw, K);
  function load() {
    if (cache) return cache;
    var contract = siasSummaryHeader_(raw, K), h = contract.headers, legacy = contract.legacy;
    var n = raw.getLastRow(), values = n < 2 ? [] : raw.getRange(2, 1, n - 1, h.length).getValues();
    values = values.filter(function (r) { return r.some(function (v) { return v !== '' && v !== null; }); });
    if (legacy) cache = [K.HEADERS.slice()].concat(values);
    else { var objects = values.map(function (v) { var x = {}; h.forEach(function (key, i) {
      // Sheets returns stored null quantities as blank cells; preserve unknown, not zero.
      var quantity = key === 'factory_qty' || key === 'overseas_opening_qty' || key === 'overseas_base18_qty' || key === 'overseas_receiver_count';
      x[key] = v[i] === '' && quantity ? null : v[i];
    }); return x; }); cache = [K.HEADERS.slice()].concat(siasSummaryDecode_(objects, K).concat(auxiliary()).map(function (r) { return K.rowToValues(r); })); }
    return cache;
  }
  return { siasPhysicalSheet_: raw, siasInvalidate_: function () { cache = null; }, getLastRow: function () { return load().length; }, getLastColumn: function () { return K.HEADERS.length; }, getMaxRows: function () { return raw.getMaxRows(); },
    getRange: function (r, c, n, w) { n = n === undefined ? 1 : n; w = w === undefined ? 1 : w; return { getValues: function () { var data = load(), out = []; for (var i = 0; i < n; i++) { var line = []; for (var j = 0; j < w; j++) line.push(data[r - 1 + i] && data[r - 1 + i][c - 1 + j] !== undefined ? data[r - 1 + i][c - 1 + j] : ''); out.push(line); } return out; } }; } };
}


function siasSummaryTrimWork_(work, meta, activeRun) {
  var n = work.getLastRow(); if (n < 2) return;
  var keys = work.getRange(2, 1, n - 1, 4).getValues(), i = keys.length - 1;
  function keep(r) { var m = meta && meta.units && meta.units[siasStr_(r[0])]; return activeRun && siasStr_(r[1]) === activeRun || (r[3] === 'OP_STOCK' || r[3] === 'FACTORY_POOL') && m && siasStr_(r[1]) === m.generation; }
  while (i >= 0) { if (keep(keys[i])) { i--; continue; } var end = i; while (i >= 0 && !keep(keys[i])) i--; work.deleteRows(i + 3, end - i); }
}

function siasSummaryExcludeTw_(inp) {
  var eligible = Object.create(null); inp.warehouses = (inp.warehouses || []).filter(function (w) { var keep = siasStr_(w.country).toUpperCase() !== 'TW'; if (keep) eligible[siasStr_(w.warehouse_id || w.warehouseId)] = true; return keep; });
  inp.factoryStock = (inp.factoryStock || []).filter(function (r) { return eligible[siasStr_(r.warehouse_id || r.warehouseId)] === true; }); return inp;
}
function siasSummaryAfterCommit_(env, work) {
  try { var meta = siasReadJson_(env, SIAS_META_KEY_); if (!meta || meta.__corrupt) return; siasSummaryTrimWork_(work, meta, null); }
  catch (e) { env.log('AUX_CLEANUP_DEFERRED', { code: e && e.siasCode || 'WORKSPACE_CLEANUP_FAILED' }); }
}
function siasFinalizeWrittenPublication_(env) {
  var lease = env.lease();
  if (!lease.acquire(SIAS_LOCK_MS_)) return { success: false, code: 'SCRIPT_LOCK_BUSY' };
  var completed = null, work = null, result;
  try {
    result = env.withScriptLock(SIAS_LOCK_MS_, function () {
      var K = env.kmsas(), plan = siasReadJson_(env, SIAS_COMMIT_KEY_), state = siasReadJson_(env, SIAS_JOB_KEY_);
      if (!plan) return { success: true, status: 'NO_PENDING_PUBLICATION', writes: 0 };
      if (!K || plan.__corrupt || !state || state.__corrupt || plan.storageVersion !== 2 || plan.writeStarted !== true || state.mode !== 'DAILY' || plan.runId !== state.runId || !plan.meta || !Array.isArray(plan.units)) throw siasStoreErr_('SNAPSHOT_COMMIT_INVALID');
      var current = siasReadJson_(env, SIAS_META_KEY_) || {};
      if (current.__corrupt) throw siasStoreErr_('SNAPSHOT_META_CORRUPT');
      Object.keys(current.units || {}).forEach(function (u) {
        var next = plan.meta.units && plan.meta.units[u], old = current.units[u];
        if (!next || old.startedAtMs > next.startedAtMs || old.startedAtMs === next.startedAtMs && old.generation !== next.generation) throw siasStoreErr_('SUPERSEDED_BY_NEWER_GENERATION');
      });
      var ss = env.io(env.context(state.startedAtMs)).openTarget(), formal = env.sheet(ss);
      work = ss.getSheetByName(SIAS_WORK_SHEET_);
      var owned = work && /^KM_SIAS_WORK_V[23]:(.+)$/.exec(String(work.getRange(1, 1).getNote() || ''));
      if (!owned || owned[1] !== state.runId) throw siasStoreErr_('SNAPSHOT_WORKSPACE_LOST');
      var expected = siasSummaryEncode_(siasPublicationRows_(formal, work, K, state, plan.meta));
      var actual = siasTableRows_(formal, K), encoded = siasSummaryEncode_(actual), counts = Object.create(null);
      K.assertUniqueRows(actual);
      actual.forEach(function (r) {
        var m = plan.meta.units && plan.meta.units[r.unit_key];
        if (!m || r.generation !== m.generation) throw siasStoreErr_('SNAPSHOT_REPLACEMENT_READBACK_FAILED');
        counts[r.unit_key] = (counts[r.unit_key] || 0) + 1;
      });
      Object.keys(plan.meta.units || {}).forEach(function (u) {
        if ((counts[u] || 0) !== plan.meta.units[u].rowCount) throw siasStoreErr_('SNAPSHOT_REPLACEMENT_READBACK_FAILED');
      });
      function ordered(rows) { return rows.slice().sort(function (a, b) { var x = siasSummaryKey_(a), y = siasSummaryKey_(b); return x < y ? -1 : x > y ? 1 : 0; }).map(function (r) { return SIAS_SUMMARY_HEADERS_.map(function (h) { var v = r[h]; return v === null || v === undefined ? '' : v; }); }); }
      if (JSON.stringify(ordered(expected)) !== JSON.stringify(ordered(encoded))) throw siasStoreErr_('SNAPSHOT_REPLACEMENT_READBACK_FAILED');
      if (current.maintenance) plan.meta.maintenance = current.maintenance;
      plan.meta.summarySchemaVersion = 4;
      siasWriteJson_(env, SIAS_META_KEY_, plan.meta);
      state.status = 'DONE'; state.error = null; state.published = plan.units.slice(); state.refused = {}; state.finishedAtMs = env.nowMs();
      siasWriteJson_(env, SIAS_JOB_KEY_, state);
      siasWriteJson_(env, SIAS_COMMIT_KEY_, null);
      completed = state;
      return { success: true, status: 'DONE', physicalRows: encoded.length, stockRowsRewritten: false, scheduleChanged: false };
    });
    if (!result || result.ok === false && result.reason === 'SCRIPT_LOCK_BUSY') return { success: false, code: 'SCRIPT_LOCK_BUSY' };
    if (completed) {
      if (env.clearContinuations) env.clearContinuations();
      siasSummaryAfterCommit_(env, work);
      siasStartQueued_(env, completed);
    }
    return result;
  } catch (e) { return { success: false, code: e && e.siasCode || 'SNAPSHOT_COMMIT_RECOVERY_REQUIRED', stockRowsRewritten: false }; }
  finally { lease.release(); }
}
function recoverSiteAllocationSnapshotPublication() {
  var env = siasDefaultEnv_(), result = siasFinalizeWrittenPublication_(env);
  env.log('PUBLICATION_RECOVERY', result); return result;
}
