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
    out.push(FACTORY_UNIT);
    return out;
  }
  function scopesForUnit(unitKey, allScopes) {
    if (unitKey === FACTORY_UNIT) return [];
    var parts = str(unitKey).split('|');
    if (parts.length !== 3 || parts[0] !== 'OVERSEAS') throw err('UNIT_KEY_INVALID', unitKey);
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
      var cond = str(line.inventoryCondition) || str(line.overseasAllocation && line.overseasAllocation.inventoryCondition) || CONDITION_NEW;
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
    next.units[unitKey] = { generation: run.runId, runId: run.runId, startedAtMs: run.startedAtMs, sourceRevision: run.startRevision,
      calculationDate: run.calculationDate, calculationMonth: str(run.calculationMonth) || null, calculatedAt: nowIso, formulaVersion: OVERSEAS_FORMULA, displayVersion: DISPLAY_VERSION,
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
      if (!validYmd(input.todayYmd)) r.push('BUSINESS_DATE_UNKNOWN');
      else if (m.calculationDate !== input.todayYmd) r.push('CALCULATION_DATE_OLD');
      if (m.formulaVersion !== OVERSEAS_FORMULA || m.displayVersion !== DISPLAY_VERSION || m.snapshotVersion !== VERSION) r.push('CONTRACT_VERSION_CHANGED');
      if (m.lastError) r.push('LAST_REFRESH_FAILED');
      if (mt) r.push('MAINTENANCE_IN_PROGRESS');
      perUnit[u] = { state: r.length ? 'STALE' : 'READY', reasons: r, generation: m.generation, calculatedAt: m.calculatedAt,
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
      factoryBySku[fk] = { state: r.factory_state, reason: r.factory_reason, cn: r.factory_cn_qty, tw: r.factory_tw_qty,
        generation: r.generation, calculatedAt: r.calculated_at };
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
    verdict: verdict, pickScopeRows: pickScopeRows, factoryRowCountBySite: factoryRowCountBySite, toDisplayEnvelope: toDisplayEnvelope
  };
});
