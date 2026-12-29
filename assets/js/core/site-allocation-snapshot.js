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
