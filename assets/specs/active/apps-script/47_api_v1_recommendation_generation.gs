// ============================================================
// Kitchen Mama Operation System — Apps Script (modularized source mirror)
// 47_api_v1_recommendation_generation.gs — F1-4B-FM6 Recommendation Generation (automatic entry points)
// NOTE: All .gs files in this folder share ONE global scope in the Apps Script project. Copy them together and
//       REDEPLOY. No imports. Structure-only split. Requires the bundle (KMREC) + 43 (gap read owners) loaded.
// ============================================================
//
// AUTOMATIC recommendation generation entry points. They READ the already-materialized gap tables and run the
// SAME canonical Phase-1 generator (KMREC, bundled) that the manual "AI Plan" buttons use — one owner, manual +
// automatic. This layer is DECISION OUTPUT only: it recalculates NO gap, owns NO formula, invokes NO
// KMHP/KMTPP/KMCALC/KMALLOC/KMMSA, and writes NO PO / shipment / execution / inventory / forecast / gap row.
// Phase-1 is UNSCHEDULED and NON-PERSISTENT — these callables produce a compact deterministic summary (counts +
// lineage), the future scheduler/persistence hook. The gap tables remain the single calculation authority.
//
// HARD LIMITS (F1-4B-FM6): NO gap recalculation, NO second formula engine, NO DB/schema change, NO downstream
// write, NO scheduler wiring this round. READY rows only yield actionable recommendations; BLOCKED/ERROR never
// fabricate a quantity (enforced inside KMREC).
//
// F1-4B-FM6-R1V (readiness gate): runRecommendationGeneration now FAILS CLOSED unless the product's durable gap
// materialization job is DONE (or absent) — it never consumes a partially-refreshed gap table from an in-flight /
// failed job. This is a READ-ONLY precondition over the 46.gs job state; still NO persistence, NO scheduler.

// Read the STORED gap rows for a product (READ ONLY; header-mapped objects; [] when the table is absent/empty).
// ORDER_PLANNING: additively stamp units_per_carton onto each row from sku_details — the single UPC authority the
// manual page also uses (F1-4B-FM5-R1) — so KMREC can cartonize the actionable total ONCE. READ ONLY: no gap
// recalculation, no schema change (units_per_carton is NOT persisted to order_planning_gap), parity with manual.
function recGenReadGapRows_(product) {
  var io = gapMaterializationDefaultIo_();
  var ss = io.openTarget();
  var table = (product === 'ORDER_PLANNING') ? OP_GAP_TABLE_ : INV_GAP_TABLE_;
  var rows = gapReadObjects_(ss, table);   // reuses the 43 read helper — no calculation, no whole-DB load
  if (product === 'ORDER_PLANNING' && rows && rows.length) {
    var upcBySku = recGenUpcBySku_(ss);
    for (var i = 0; i < rows.length; i++) {
      var u = upcBySku[String(rows[i] && rows[i].sku)];
      if (u != null && rows[i].units_per_carton == null) rows[i].units_per_carton = u;   // additive; never overwrite
    }
  }
  return rows;
}
// sku → units_per_carton map from sku_details (READ ONLY). Only finite, positive values are kept.
function recGenUpcBySku_(ss) {
  var map = {};
  var rows = gapReadObjects_(ss, 'sku_details');
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i]; if (!r || r.sku == null) continue;
    var n = Number(r.units_per_carton);
    if (isFinite(n) && n > 0) map[String(r.sku)] = n;
  }
  return map;
}

// F1-4B-FM6-R1V §11 — GAP-DONE readiness gate (PURE decision over the durable gap-job state). Recommendation
// generation must NEVER consume a partially-refreshed gap table: it is READY only when the product's gap
// materialization job is terminal-complete (DONE) or absent (NONE = no in-flight job → a complete cycle). Any
// in-flight / failed state (PENDING / RUNNING / FAILED / BLOCKED / ERROR — STALLED is a client-only concept, never
// durable) DEFERS generation. This is the precondition the FUTURE automation round (GAP_DONE → recommendation) relies
// on; NO scheduler is wired here. Manual AI Plan is unaffected (it renders already-loaded rows client-side).
function recGenGapReadyFromState_(state) {
  var r = { contract: 'GAP_READINESS_V1', product: null, state: 'UNREADABLE', ready: false, code: 'GAP_JOB_STATE_UNREADABLE', run_id: null, cycle_key: null,
    job_status: null, finished_at: null, lineage: null, status: 'UNREADABLE', window: null };
  function S(v) { return String(v === undefined || v === null ? '' : v).trim(); }
  function set(st, code) {
    r.state = st; r.code = code; r.ready = (st === 'PROVEN_ABSENT' || st === 'DONE');
    r.status = st === 'PROVEN_ABSENT' ? 'NONE' : (st === 'DONE' ? 'DONE' : ((st === 'IN_FLIGHT' || st === 'FAILED' || st === 'CANCELLED_PARTIAL') ? r.job_status : st));
    return r;
  }
  if (state === null || state === undefined || typeof state !== 'object') return r;   // the old "read failed" null is never NONE
  var s = state, product = null;
  if (state.contract === 'GAP_JOB_STATE_READ_V1') {
    product = S(state.product).toUpperCase() || null; r.product = product;
    if (state.read === 'ABSENT') return set('PROVEN_ABSENT', 'GAP_JOB_PROVEN_ABSENT');
    if (state.read === 'CORRUPT') return set('CORRUPT', S(state.code) || 'GAP_JOB_STATE_CORRUPT');
    if (state.read !== 'OK' || !state.state || typeof state.state !== 'object') return set('UNREADABLE', S(state.code) || 'GAP_JOB_STATE_UNREADABLE');
    s = state.state;
  }
  var status = S(s.status).toUpperCase();
  r.job_status = status || null; r.run_id = S(s.runId) || null;
  var cm = S(s.calculationMonth); if (!cm) { var pcm = /^RECO-(\d{4}-\d{2})$/.exec(S(s.planningCycle)); cm = pcm ? pcm[1] : ''; }
  r.cycle_key = cm || null; r.finished_at = S(s.finishedAt) || null;
  var num = function (v) { return (typeof v === 'number' && isFinite(v)) ? v : null; };
  r.window = { started_at: S(s.startedAt) || null, finished_at: S(s.finishedAt) || null, started_at_ms: num(s.startedAtMs),
    finished_at_ms: status === 'DONE' ? num(s.updatedAtMs) : null, tz: 'Asia/Taipei' };   // 46_ stamps startedAt/finishedAt in GAP_JOB_TZ_
  if (s.stateVersion !== undefined && s.stateVersion !== null && Number(s.stateVersion) !== 1) return set('VERSION_UNSUPPORTED', 'GAP_JOB_STATE_VERSION_UNSUPPORTED');
  if (product && S(s.product) && S(s.product).toUpperCase() !== product) return set('CORRUPT', 'GAP_JOB_STATE_PRODUCT_MISMATCH');
  if (!status) return set('CORRUPT', 'GAP_JOB_STATE_FIELDS_MISSING');
  if (status === 'PENDING' || status === 'RUNNING') return set('IN_FLIGHT', 'GAP_JOB_' + status);
  if (status === 'FAILED' || status === 'ERROR' || status === 'BLOCKED' || status === 'STALLED') return set('FAILED', 'GAP_JOB_' + status);
  if (status === 'CANCELLED') return set('CANCELLED_PARTIAL', 'GAP_JOB_CANCELLED');
  if (status === 'DONE') {
    if (!r.run_id || !/^\d{4}-\d{2}$/.test(cm)) return set('CORRUPT', 'GAP_JOB_STATE_FIELDS_MISSING');   // a DONE that cannot name its run/cycle vouches for nothing
    return set('DONE', 'GAP_JOB_DONE');
  }
  return set('UNKNOWN_STATUS', 'GAP_JOB_STATUS_UNKNOWN');
}
// Read the durable gap-job state via the canonical 46.gs owner (Script Properties); null when unavailable/absent.
function recGenReadGapJobState_(product) {
  var p = String(product == null ? '' : product).trim().toUpperCase();
  var fail = function (code) { return { contract: 'GAP_JOB_STATE_READ_V1', read: 'UNREADABLE', code: code, state: null, product: p || null }; };
  if (typeof gapJobReadStateChecked_ !== 'function' || typeof gapJobDefaultEnv_ !== 'function') return fail('GAP_JOB_STATE_MODULE_UNAVAILABLE');
  var env;
  try { env = gapJobDefaultEnv_(p); } catch (e) { return fail('GAP_JOB_STATE_ENV_UNAVAILABLE'); }
  var res;
  try { res = gapJobReadStateChecked_(env, p); } catch (e2) { return fail('GAP_JOB_STATE_READ_FAILED'); }
  if (!res || res.contract !== 'GAP_JOB_STATE_READ_V1') return fail('GAP_JOB_STATE_UNREADABLE');
  res.product = p;
  return res;
}

// Shared canonical owner (§8): manual AI Plan (client-side KMREC over the loaded gap rows) and this automatic path
// BOTH call KMREC — one generator. Returns a compact summary envelope; NO per-SKU payload is written anywhere.
function runRecommendationGeneration(product) {
  var p = String(product == null ? '' : product).trim().toUpperCase();
  if (p === 'INV' || p === 'INVENTORY_REPLENISHMENT') p = 'INVENTORY';
  if (p === 'OP' || p === 'ORDERPLANNING') p = 'ORDER_PLANNING';
  if (p !== 'INVENTORY' && p !== 'ORDER_PLANNING') return { ok: false, code: 'INVALID_PRODUCT', message: 'product required (INVENTORY|ORDER_PLANNING)' };
  if (typeof KMREC === 'undefined' || !KMREC || typeof KMREC.generateBatch !== 'function') return { ok: false, code: 'KMREC_NOT_BUNDLED', message: 'recommendation generator not bundled' };
  // §11 fail-closed: never generate a recommendation from an incomplete/failed/unreadable gap cycle (partial rows).
  var ready = recGenReadGapReadiness_(p);
  if (!ready.ready) return { ok: false, code: 'GAP_JOB_NOT_DONE', message: 'gap materialization job is ' + ready.state + ' (' + ready.code + '); recommendation deferred until DONE', product: p, jobStatus: ready.status, gap_readiness: recGenGapReadinessPublic_(ready) };
  try {
    var rows = recGenReadGapRows_(p);
    var tz = recGenProjectTz_();
    var rr = recGenGapReadinessForRows_(ready, rows, tz);
    if (rr.lineage && rr.lineage.mismatched) {
      rows = rows.map(function (r) {
        if (!r || r4e2Str_(r.calculation_status).toUpperCase() !== 'READY' || recGenGapRowLineage_(ready, r, tz).ok) return r;
        var c = {}; for (var k in r) if (Object.prototype.hasOwnProperty.call(r, k)) c[k] = r[k];
        c.calculation_status = 'BLOCKED'; return c;   // in memory only - nothing is written back
      });
    }
    var res = KMREC.generateBatch(p, rows, {});   // SAME owner + rules as the manual button (earliest-window / per-tier / no-total)
    var summary = res.summary || {};
    try { Logger.log('[recGen] ' + JSON.stringify(summary)); } catch (_l) {}
    return { ok: true, product: p, sourceType: (p === 'ORDER_PLANNING' ? KMREC.SOURCE_TYPE.ORDER_PLANNING : KMREC.SOURCE_TYPE.INVENTORY), summary: summary, gap_readiness: recGenGapReadinessPublic_(rr) };
  } catch (e) {
    return { ok: false, code: 'RECOMMENDATION_GENERATION_ERROR', message: (e && e.message ? String(e.message) : String(e)) };
  }
}
// Named entry points (attach to a FUTURE time trigger; NOT scheduled this round). Both delegate to the one owner.
function runInventoryRecommendationGeneration() { return runRecommendationGeneration('INVENTORY'); }
function runOrderPlanningRecommendationGeneration() { return runRecommendationGeneration('ORDER_PLANNING'); }

// F1-6B-AUTOMATION-RECOMMENDATION-CLOSURE-R1 — the ambiguous single Weekly Recommendation (which ran BOTH products)
// is SPLIT into TWO canonical, product-isolated TRIGGER TARGETS wired via 45_'s registry. Each is a THIN
// execution/timing owner: it defensively checks its OWN enabled state, enforces its OWN prerequisite Gap (via the
// canonical gap-DONE gate inside the runtime — never a stale/partial fallback), invokes the ONE canonical runtime /
// persistence pipeline, and returns a truthful result. NO recommendation/gap/forecast math, NO copied KMREC, NO direct
// draft writes here.

// Defensive per-job enabled gate — reads the canonical 45_ config; never throws (belt-and-suspenders vs a stale/orphan
// trigger left by a schedule edit; the reconciler already guarantees the trigger only exists while enabled).
function recGenAutomationEnabled_(key) {
  try { var cfg = automationReadConfig_(automationDefaultIo_()); return !!(cfg && cfg[key] && cfg[key].enabled === true); }
  catch (e) { return true; }   // config unavailable → let the runtime's own gap gate decide (never a fake success)
}

// WEEKLY INVENTORY RECOMMENDATION (INVENTORY ONLY). Requires the Inventory Gap to be DONE/READY (enforced by
// runRecommendationGeneration's §11 gap-DONE gate → GAP_JOB_NOT_DONE when not ready = a truthful BLOCKED, never a
// success). INVENTORY has NO resumable, backend-drivable actionable-draft persister (48_ is ORDER_PLANNING-only; the
// inventory workspace/draft path is browser-driven per-SKU upserts), so persisting inventory drafts here would be a
// SECOND engine (forbidden) — the gap-gated canonical runtime IS the inventory scheduled behavior. Never invokes
// ORDER_PLANNING. Runs browserless.
function runWeeklyInventoryRecommendation() {
  if (!recGenAutomationEnabled_('weeklyInventoryRecommendation')) return { ok: true, skipped: true, product: 'INVENTORY', reason: 'WEEKLY_INVENTORY_RECOMMENDATION_DISABLED' };
  var cycle = '';
  try { var ctx = gapCalcResolveContext_('INVENTORY'); if (ctx && ctx.ok) cycle = ctx.planningCycle; } catch (e) {}
  // R14 release gate (R57 47_ contract, dc2-r2/r3): the scheduled writer marks the source revision before it runs and bumps it after (finally).
  var res, _m = kmSrcRevMark_(); try { res = runRecommendationGeneration('INVENTORY'); } finally { kmSrcRevBump_(_m); }   // ONE canonical owner (KMREC); gap-DONE gated; BLOCKED if not ready
  var blocked = !(res && res.ok);
  var out = { ok: !!(res && res.ok), product: 'INVENTORY', mode: 'SUMMARY', planningCycle: cycle,
    status: blocked ? 'BLOCKED' : 'OK', reason: blocked ? ((res && (res.code || res.jobStatus)) || 'INVENTORY_GAP_NOT_READY') : null, result: res };
  try { Logger.log('[runWeeklyInventoryRecommendation] ' + JSON.stringify(out)); } catch (_l) {}
  return out;
}

// MONTHLY ORDER RECOMMENDATION (ORDER_PLANNING ONLY; default day 10 Asia/Taipei via 45_). Requires the Order Planning
// Gap to be DONE/READY (enforced inside the 49_ persistence run: weeklyRecoStart_ gates on the OP gap-DONE state and
// each 48_ scope START re-gates → SKIPPED/BLOCKED when not ready, never a stale fallback). STARTS the backend-driven
// resumable persistence run (49_) that drives the EXISTING 48_ job browserlessly to persist ACTIONABLE
// request_order_allocation_drafts (mode SCHEDULED_REFRESH → the SAME canonical persistence authority the manual AI
// Plan uses). Never invokes INVENTORY. NO draft write here (49_/48_/24_ own it).
function runMonthlyOrderRecommendation() {
  if (!recGenAutomationEnabled_('monthlyOrderRecommendation')) return { ok: true, skipped: true, product: 'ORDER_PLANNING', reason: 'MONTHLY_ORDER_RECOMMENDATION_DISABLED' };
  var out = { ok: false, product: 'ORDER_PLANNING', mode: 'PERSISTENCE_RUN' };
  try {
    var started, _m = kmSrcRevMark_(); try { started = weeklyRecoStart_(weeklyRecoDefaultEnv_()); } finally { kmSrcRevBump_(_m); }   // 49_ OP scheduled-persistence run (arms the browserless chain); R57 contract: mark before, bump after
    out.result = started; out.ok = !!(started && started.success);
    var d = (started && started.data) || {};
    if (d.status === 'SKIPPED') { out.status = 'BLOCKED'; out.reason = d.reason || 'ORDER_PLANNING_GAP_NOT_READY'; }
    else { out.status = out.ok ? 'OK' : 'ERROR'; }
  } catch (e) { out.status = 'ERROR'; out.error = (e && e.message) ? String(e.message) : String(e); }
  try { Logger.log('[runMonthlyOrderRecommendation] ' + JSON.stringify(out)); } catch (_l) {}
  return out;
}

// F1-6B-AUTOMATION-LEGACY-WEEKLY-CLEANUP-R1 — the legacy ambiguous handler runWeeklyRecommendation is FULLY REMOVED
// (no longer defined here, so the Apps Script function selector no longer exposes it). It is not in the 45_ registry
// (never schedulable / never creatable). Cleanup of any pre-migration LIVE trigger for it is owned by the canonical
// reconciler: 45_ AUTOMATION_RETIRED_HANDLERS_ (['runWeeklyRecommendation']) + automationSweepRetiredTriggers_ delete
// that handler's trigger on every Save & Apply (string-based, independent of this function). Legacy stored-config
// migration (weeklyRecommendation → weeklyInventoryRecommendation) also lives in 45_ automationReadConfig_ and is
// unaffected. The two canonical targets are runWeeklyInventoryRecommendation (INVENTORY) + runMonthlyOrderRecommendation
// (ORDER_PLANNING) above.

// ============================================================
// F1-4B-FM6-R4E2 — Request Order Draft Snapshot Completeness (gap authority → canonical persisted draft).
// BACKEND CONTRACT ONLY: a gap-backed MONTHLY_ORDER draft generation path + an active-draft read-back. NO frontend
// wiring, NO Order Allocation reroute, NO Send Request change (§9/§10). Persistence remains owned by the existing
// locked writer (KMPW/KMPR via 24_handleGenerateRecommendationDraftLocked_) — this layer only supplies verbatim
// gap-backed facts through the existing body.facts seam (rpoResolveFacts_), so KMSF/calculateGap is NEVER entered
// for this path. NO gap recalculation, NO second formula, NO factory reallocation, NO cartonization beyond the
// existing canonical representation (recommended_qty / units_per_carton). Fails closed on a missing/BLOCKED/not-DONE
// gap. Schema is unchanged: every column written already exists on request_order_allocation_draft_lines.
// ============================================================

// __GAPDRAFT_PURE_START__
// PURE mapping: one stored order_planning_gap ROW (+ canonical UPC) → the verbatim MONTHLY_ORDER draft facts the
// existing persister consumes (projectLine shape: snake_case natural-key columns + numeric recommendedQty +
// snapshotRow of extra persisted columns). recommended_qty = tN_suggested_qty VERBATIM (already the canonical
// carton-rounded recommendation — NO calculateSuggestedOrderQty, NO second ceiling). calculated_gap_qty_snapshot =
// tN_gap_qty. T1/T2/T3 only — T4 is forward-visibility and NEVER becomes an actionable line. Returns
// { ready:true, lines, sku } or { ready:false, reason } (fail closed). No DB, no clock, no formula.
var R4E2_ACTIONABLE_TIERS_ = ['T1', 'T2', 'T3'];   // T4 is forward-visibility only — never an actionable draft line
function r4e2Num_(v) { if (v === null || v === undefined || v === '') return null; var n = Number(v); return isFinite(n) ? n : null; }
function r4e2Str_(v) { return String(v === undefined || v === null ? '' : v).trim(); }
function recGenMapGapRowToFacts_(gapRow, upc) {
  if (!gapRow) return { ready: false, reason: 'ORDER_PLANNING_GAP_NOT_READY' };
  if (gapRow.__gapIdentityAmbiguous === true) return { ready: false, reason: 'ORDER_PLANNING_GAP_IDENTITY_AMBIGUOUS' };   // R12 P1-C: >1 row for one identity, never pick one
  if (r4e2Str_(gapRow.calculation_status).toUpperCase() !== 'READY') return { ready: false, reason: 'ORDER_PLANNING_GAP_NOT_READY' };
  if (!r4e2Str_(gapRow.calculated_at)) return { ready: false, reason: 'ORDER_PLANNING_GAP_NOT_READY' };   // §6: a valid row carries its calc timestamp
  var u = Number(upc);
  if (!(isFinite(u) && u > 0 && Math.floor(u) === u)) return { ready: false, reason: 'UNITS_PER_CARTON_UNAVAILABLE' };   // canonical sku_details UPC required
  var sku = r4e2Str_(gapRow.sku);
  var lines = [];
  for (var i = 0; i < R4E2_ACTIONABLE_TIERS_.length; i++) {
    var t = R4E2_ACTIONABLE_TIERS_[i], lc = t.toLowerCase();   // 'T1' → 't1'
    var month = r4e2Str_(gapRow[lc + '_month']);
    if (!month) return { ready: false, reason: 'ORDER_PLANNING_GAP_NOT_READY' };                          // required actionable tier month
    var suggested = r4e2Num_(gapRow[lc + '_suggested_qty']);
    if (suggested === null || suggested < 0) return { ready: false, reason: 'ORDER_PLANNING_GAP_NOT_READY' };  // 0 is valid (no order needed); blank/negative is not
    var gap = r4e2Num_(gapRow[lc + '_gap_qty']);
    var snap = {                                              // extra persisted columns (all pass the live-analysis boundary; none are forbidden keys)
      calculated_gap_qty_snapshot: (gap === null ? '' : gap),
      units_per_carton: u,
      carton_qty: suggested / u,                              // existing canonical representation (recommended_qty / UPC); whole cartons for a carton-multiple
      allocation_method: 'ORDER_PLANNING_GAP'                 // lineage marker — this draft's quantity authority is the materialized gap
    };
    // F1-7N-FA-3B4-R1: transport the receiver-level §41 diagnostic snapshots VERBATIM (no recompute). They are a per-
    // receiver (gap-row) fact, so they attach to the PRIMARY actionable tier (T1) line ONLY — never replicated across
    // tiers (which would inflate a naive Σ). Numeric incl 0 preserved; blank/missing stays blank (missing ≠ 0).
    if (i === 0) {
      var fav = r4e2Num_(gapRow.factory_available_qty_snapshot), rin = r4e2Num_(gapRow.reallocation_in_qty_snapshot), rout = r4e2Num_(gapRow.reallocation_out_qty_snapshot);
      snap.factory_available_qty_snapshot = (fav === null ? '' : fav);
      snap.reallocation_in_qty_snapshot = (rin === null ? '' : rin);
      snap.reallocation_out_qty_snapshot = (rout === null ? '' : rout);
    }
    lines.push({
      request_month: month, request_bucket: t,                 // snake_case natural key (projectLine reads f[lineKey])
      recommendedQty: suggested,                               // VERBATIM tN_suggested_qty — no re-cartonization
      demandKey: sku + '|' + month + '|' + t,
      snapshotRow: snap
    });
  }
  if (typeof KMREC === 'undefined' || !KMREC || typeof KMREC.readProductionLedger !== 'function') return { ready: false, reason: 'RECOMMENDATION_OWNER_UNAVAILABLE' };
  var ledger = KMREC.readProductionLedger(gapRow);
  if (!ledger.ok) return { ready: false, reason: ledger.reason || 'PRODUCTION_BATCH_BASIS_UNAVAILABLE' };
  if (ledger.unitsPerCarton !== u) return { ready: false, reason: 'UNITS_PER_CARTON_CHANGED_SINCE_CALCULATION' };
  return { ready: true, lines: lines, sku: sku };
}

// F1-7N-FA-3C-DRAFT-MODEL-R4C — the authorized runtime cycle-transport seam. PURE/testable, no business calc.
// order_planning_gap.calculation_month is read from the sheet as an Apps Script DATE object (2026-08-01 00:00
// Asia/Taipei == 2026-07-31T16:00:00Z). This normalizes it to the PROJECT-calendar bare YYYY-MM (Aug 1 Taipei →
// 2026-08, NEVER the UTC-July slice). Fails CLOSED — no clock, no default, no UTC slicing, no locale guessing. The
// strict downstream KMRDV2.normalizePlanningCycleMonthly is unchanged; this only produces a value it will accept.
function recGenProjectTz_() { try { var ss = SpreadsheetApp.getActiveSpreadsheet(); return ss ? r4e2Str_(ss.getSpreadsheetTimeZone()) : ''; } catch (e) { return ''; } }
function recGenIsDate_(v) { return Object.prototype.toString.call(v) === '[object Date]' || (v && typeof v === 'object' && typeof v.getTime === 'function' && typeof v.getFullYear === 'function'); }
function recGenProjectCalendarMonth_(value, tz) {
  var CANON = /^\d{4}-(0[1-9]|1[0-2])$/;
  if (value === null || value === undefined || r4e2Str_(value) === '') return { ok: false, error: 'PLANNING_CYCLE_REQUIRED' };
  if (recGenIsDate_(value)) {
    if (!tz) return { ok: false, error: 'PLANNING_CYCLE_TIMEZONE_REQUIRED' };
    try { var m = Utilities.formatDate(value, tz, 'yyyy-MM'); return CANON.test(m) ? { ok: true, cycle: m } : { ok: false, error: 'PLANNING_CYCLE_PROJECT_TZ_NORMALIZATION_FAILED' }; }
    catch (e) { return { ok: false, error: 'PLANNING_CYCLE_PROJECT_TZ_NORMALIZATION_FAILED' }; }
  }
  var s = r4e2Str_(value);
  if (CANON.test(s)) return { ok: true, cycle: s };
  var ym = /^(\d{4})-(\d{1,2})$/.exec(s);   // single-digit month → zero-pad (still bare, deterministic)
  if (ym) { var mo = Number(ym[2]); return (mo >= 1 && mo <= 12) ? { ok: true, cycle: ym[1] + '-' + (mo < 10 ? '0' + mo : '' + mo) } : { ok: false, error: 'PLANNING_CYCLE_INVALID' }; }
  // explicit-timezone ISO/datetime string (carries Z or ±HH:MM) → deterministic reparse into the project tz
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})$/.test(s)) {
    if (!tz) return { ok: false, error: 'PLANNING_CYCLE_TIMEZONE_REQUIRED' };
    try { var d = new Date(s); if (isNaN(d.getTime())) return { ok: false, error: 'PLANNING_CYCLE_INVALID' }; var mm = Utilities.formatDate(d, tz, 'yyyy-MM'); return CANON.test(mm) ? { ok: true, cycle: mm } : { ok: false, error: 'PLANNING_CYCLE_PROJECT_TZ_NORMALIZATION_FAILED' }; }
    catch (e2) { return { ok: false, error: 'PLANNING_CYCLE_INVALID' }; }
  }
  return { ok: false, error: 'PLANNING_CYCLE_INVALID' };   // year-only, slash date, tz-less datetime, ambiguous locale
}

// PURE: build the exact body the locked generate core consumes for one gap-backed SKU. Returns { ok:true, body } or
// { ok:false, reason }. recommendation quantity + snapshot come VERBATIM from the gap row (recGenMapGapRowToFacts_);
// this only shapes the persister command (scope + mode + facts). No DB, no formula. R4C: planning_cycle is normalized
// to the canonical project-calendar YYYY-MM (fail-closed) so a Date-typed calculation_month can never leak downstream.
function recGenBuildGapDraftBody_(scope1, gapRow, upc, opts) {
  var built = recGenMapGapRowToFacts_(gapRow, upc);
  if (!built.ready) return { ok: false, reason: built.reason || 'ORDER_PLANNING_GAP_NOT_READY' };
  var sourceCalculatedAt = r4e2Str_(gapRow.calculated_at) || r4e2Str_(gapRow.updated_at);
  var tz = (opts && r4e2Str_(opts.timezone)) || recGenProjectTz_();
  var cycleInput = (opts && (opts.planningCycle !== undefined && opts.planningCycle !== null && r4e2Str_(opts.planningCycle) !== '')) ? opts.planningCycle : gapRow.calculation_month;
  var pc = recGenProjectCalendarMonth_(cycleInput, tz);
  if (!pc.ok) return { ok: false, reason: pc.error };
  // S5-R7A — LAST, NOT FIRST. Inserted above the readiness gates, this answered before them and replaced
  // ORDER_PLANNING_GAP_NOT_READY / INVALID_PLANNING_CYCLE with its own reason — a caller asking why a SKU was
  // skipped would have been told the bundle was missing when the real answer was a stringified cycle. Every
  // pre-existing refusal keeps its own, more specific reason; this one only decides whether a body that is
  // otherwise ready may be built without a verdict. It may not.
  // FAIL CLOSED when the recommendation owner is absent. KMREC lives in the generated bundle and travels with
  // this file in the same release; a project holding one and not the other would otherwise persist drafts with
  // no eligibility verdict at all, which is the silent half-sync the release identity exists to prevent.
  if (typeof KMREC === 'undefined' || !KMREC || typeof KMREC.generateOrderPlanningRecommendation !== 'function') {
    return { ok: false, reason: 'RECOMMENDATION_OWNER_UNAVAILABLE' };
  }
  var recDto = KMREC.generateOrderPlanningRecommendation(gapRow, { unitsPerCarton: upc });
  var rec = { action: (recDto && recDto.recommendationAction) || null,
    sourceFingerprint: (recDto && recDto.sourceFingerprint) || null, stale: false };
  return { ok: true, body: {
    recommendationType: 'MONTHLY_ORDER',
    mode: (opts && opts.mode) || 'MANUAL_REGENERATE',
    planningCycle: pc.cycle,
    businessScope: { company: scope1.company, country: scope1.country, marketplace: scope1.marketplace, sku: scope1.sku,
      draft_purpose: (opts && opts.draft_purpose) || 'regular' },
    confirmRegenerateOverUserEdits: !!(opts && opts.confirmRegenerateOverUserEdits === true),
    actor: (opts && opts.actor) || 'system',
    facts: { lines: built.lines, ready: true, formulaVersion: 'ORDER_PLANNING_GAP', sourceDataAsOf: sourceCalculatedAt },
    // S5-R7A §6 — the canonical KMREC verdict for THIS gap row, attached ONCE, here, because this is the only
    // place a stored gap row becomes a draft body: the manual AI Plan job and the scheduled driver both arrive
    // through it. KMREC is the recommendation owner and is asked rather than imitated — no action is derived,
    // no quantity is recomputed, and the fingerprint is the one KMREC itself publishes on the DTO.
    recommendation: rec
  } };
}

// PURE: map the locked-writer PLAIN result (from rpoGenerateRecommendationDraftLockedResult_) → a COMPACT per-SKU
// batch outcome { sku, status, draftId?, code? }. Reuses the exact R4E2 semantics surfaced by KMORCH/KMPW:
// COMPLETED→CREATED/REUSED/REGENERATED (by coreAction); BLOCKED_CONFLICT with reason DUPLICATE/FOREIGN/CONFIRMATION.
function recGenSummarizeDraftResult_(sku, res) {
  var d = (res && res.data) || {};
  // F1-7N-FA-3C-R5C-P0 — FLAT V2 result shape (marked resultShape='FLAT_V2' by rpoGenerateMonthlyFlatResult_). It has
  // NO data.status/coreAction (the legacy line shape); it carries { wrote, persisted, outcome, action, draftId, result }
  // and, on a post-write roundtrip failure, result.writeOutcome. The pre-R5C code fell through to the line branch below
  // and misclassified EVERY committed flat write as GENERATION_FAILED (the live Failed 99 with 41 rows committed).
  // Classify the flat shape truthfully here — a committed write is CREATED/REUSED/REGENERATED; a committed-but-unverified
  // write surfaces the committed id + requiresReconciliation (never a clean success, never a silent GENERATION_FAILED).
  if (d.resultShape === 'FLAT_V2') {
    var wo = d.result && d.result.writeOutcome;
    if (wo === 'WRITE_OUTCOME_UNKNOWN' || (wo === 'WRITE_NOT_STARTED' && d.result.reason === 'DRAFT_READ_UNAVAILABLE')) {
      return {sku: sku, status: 'FAILED', code: d.result.reason || wo,
        draftId: d.draftId || d.result.candidateDraftId || null, stage: d.result.stage || null,
        writeOutcome: wo, requiresReconciliation: wo === 'WRITE_OUTCOME_UNKNOWN'};
    }
    if (wo === 'WRITE_COMMITTED_READBACK_FAILED') {
      return { sku: sku, status: 'WRITE_COMMITTED_READBACK_FAILED', code: 'WRITE_COMMITTED_READBACK_FAILED',
        draftId: d.draftId || (d.result && d.result.committedDraftId) || null, requiresReconciliation: true };
    }
    if (d.wrote === true) {
      var fst = (d.outcome === 'CREATE') ? 'CREATED' : (d.outcome === 'REFRESH') ? 'REUSED' : (d.outcome === 'REGENERATE') ? 'REGENERATED' : 'GENERATED';
      return { sku: sku, status: fst, draftId: d.draftId || null };
    }
    if (d.conflict === true || d.outcome === 'CONFLICT' || d.error === 'BLOCKED_CONFLICT' || d.reason === 'DUPLICATE_ACTIVE_DRAFT') {
      // The flat adapter keeps the locked refusal under result, not at the top level.
      var rejection = d.result && d.result.conflict === true && d.result.wrote === false &&
        d.result.writeOutcome === 'WRITE_REJECTED' ? d.result.reason : null;
      return { sku: sku, status: 'BLOCKED_CONFLICT', code: String(d.reason || d.error || rejection || 'BLOCKED_CONFLICT') };
    }
    // S5-R7A — THE TWO NEW REFUSALS ARE NOT FAILURES, AND WITHOUT THIS THEY WOULD BE REPORTED AS ONE.
    //
    // NOT_ELIGIBLE and STALE_RECOMMENDATION are truthful zero-write outcomes from the eligibility guard. They
    // carry a reason this function does not recognise, so they would have fallen to the FAILED default below —
    // the same class of mistake as the R5C incident, where every committed flat write was reported as
    // GENERATION_FAILED because its shape was unrecognised.
    //
    // They map onto the EXISTING NOT_READY status deliberately. A new status would have to be taught to 48_'s
    // per-SKU code map, which answers anything it does not know with F for FAILED, so inventing one here would
    // reintroduce the very misreport two layers down. The reason is not lost: it travels in `code`.
    if (d.outcome === 'NOT_ELIGIBLE') {
      return { sku: sku, status: 'NOT_READY', code: String(d.detail || d.reason || 'NOT_ELIGIBLE'),
        draftId: d.draftId || null, recommendationAction: d.recommendationAction || null };
    }
    if (d.outcome === 'STALE_RECOMMENDATION') {
      return { sku: sku, status: 'NOT_READY', code: 'RECOMMENDATION_STALE',
        draftId: d.draftId || null, recommendationAction: d.recommendationAction || null };
    }
    if (d.outcome === 'NON_ACTIONABLE') return { sku: sku, status: 'NOT_READY', code: String(d.reason || 'NON_ACTIONABLE_ZERO_RECOMMENDATION'), draftId: d.draftId || null };
    var freason = d.reason || d.error || 'GENERATION_FAILED';
    if (String(freason).indexOf('SOURCE_NOT_READY') === 0 || freason === 'FACTS_NOT_READY' || /NOT_READY$/.test(String(freason))) return { sku: sku, status: 'NOT_READY', code: String(freason), draftId: d.draftId || null };
    return { sku: sku, status: 'FAILED', code: String(freason), draftId: d.draftId || null };
  }
  if (res && res.success === true && d.status === 'COMPLETED') {
    var st = (d.coreAction === 'CREATE') ? 'CREATED' : (d.coreAction === 'REFRESH') ? 'REUSED' : (d.coreAction === 'REGENERATE') ? 'REGENERATED' : 'GENERATED';
    return { sku: sku, status: st, draftId: d.draftId || null };
  }
  var reason = d.reason || (res && res.error) || 'GENERATION_FAILED';
  if (reason === 'REGENERATE_NEEDS_CONFIRMATION') return { sku: sku, status: 'REGENERATE_NEEDS_CONFIRMATION', code: reason, draftId: d.draftId || null };
  if (d.status === 'BLOCKED_CONFLICT' || reason === 'DUPLICATE_ACTIVE_DRAFT' || reason === 'FOREIGN_DRAFT_ADOPT_REQUIRED') return { sku: sku, status: 'BLOCKED_CONFLICT', code: String(reason) };
  if (String(reason).indexOf('SOURCE_NOT_READY') === 0) return { sku: sku, status: 'NOT_READY', code: String(reason) };
  return { sku: sku, status: 'FAILED', code: String(reason) };
}

// PURE: eligible-SKU enumeration for a scope = the STORED order_planning_gap rows for {company,country,marketplace}
// with calculation_status READY, sorted SKU ASC (deterministic). This is the scope job's SKU-snapshot authority
// (§5/§15) — a materialized READY gap row is the eligibility signal, never a frontend cache. Returns [{sku,row}].
function recGenEnumerateEligibleGapRows_(allGapRows, scope) {
  var lc = function (v) { return r4e2Str_(v).toLowerCase(); };
  var company = lc(scope.company), country = lc(scope.country), marketplace = lc(scope.marketplace);
  var out = [], countByKey = {}, readyByKey = {}, i, r, sku;
  for (i = 0; i < (allGapRows || []).length; i++) {
    r = allGapRows[i];
    if (!r || lc(r.company) !== company || lc(r.country) !== country || lc(r.marketplace) !== marketplace) continue;
    sku = r4e2Str_(r.sku); if (!sku) continue;
    countByKey[sku.toLowerCase()] = (countByKey[sku.toLowerCase()] || 0) + 1;
    if (r4e2Str_(r.calculation_status).toUpperCase() === 'READY' && !readyByKey[sku.toLowerCase()]) readyByKey[sku.toLowerCase()] = { sku: sku, row: r };
  }
  for (var k in readyByKey) {
    if (!Object.prototype.hasOwnProperty.call(readyByKey, k)) continue;
    if (countByKey[k] > 1) out.push({ sku: readyByKey[k].sku, row: { __gapIdentityAmbiguous: true, matchCount: countByKey[k], sku: readyByKey[k].sku }, ambiguous: true });
    else out.push(readyByKey[k]);
  }
  out.sort(function (a, b) { return a.sku < b.sku ? -1 : (a.sku > b.sku ? 1 : 0); });
  return out;
}

// PURE read-back assembly helpers (over already-read draft header/line rows). T1/T2/T3 only; T4 never appears.
function recGenReadbackLineDto_(l) {
  return { request_month: r4e2Str_(l.request_month), request_bucket: r4e2Str_(l.request_bucket),
    calculated_gap_qty_snapshot: r4e2Num_(l.calculated_gap_qty_snapshot),
    recommended_qty: r4e2Num_(l.recommended_qty), order_qty: r4e2Num_(l.order_qty),
    units_per_carton: r4e2Num_(l.units_per_carton), carton_qty: r4e2Num_(l.carton_qty),
    allocation_method: r4e2Str_(l.allocation_method), line_status: r4e2Str_(l.line_status),
    user_edited: (r4e2Str_(l.user_edited).toLowerCase() === 'true') };
}
function recGenActiveHeadersForSku_(headerRows, scope, sku, planningCycle) {
  var lc = function (v) { return r4e2Str_(v).toLowerCase(); };
  var out = [];
  for (var i = 0; i < (headerRows || []).length; i++) {
    var h = headerRows[i];
    if (lc(h.company) !== lc(scope.company) || lc(h.country) !== lc(scope.country) || lc(h.marketplace) !== lc(scope.marketplace) || lc(h.sku) !== lc(sku)) continue;
    if (planningCycle && r4e2Str_(h.planning_cycle) !== planningCycle) continue;
    var st = lc(h.status);
    if (st !== 'draft' && st !== 'site_confirmed') continue;   // active only
    out.push(h);
  }
  return out;
}
function recGenLinesForDraft_(lineRows, draftId) {
  var order = { T1: 1, T2: 2, T3: 3 }, lines = [];
  for (var j = 0; j < (lineRows || []).length; j++) {
    var l = lineRows[j];
    if (r4e2Str_(l.request_allocation_draft_id) !== draftId) continue;
    var bucket = r4e2Str_(l.request_bucket);
    if (!order[bucket]) continue;   // T1/T2/T3 only (T4 never persisted)
    lines.push(recGenReadbackLineDto_(l));
  }
  lines.sort(function (a, b) { return order[a.request_bucket] - order[b.request_bucket]; });
  return lines;
}
function recGenHeaderDto_(h, scope, sku) {
  return { request_allocation_draft_id: r4e2Str_(h.request_allocation_draft_id), planning_cycle: r4e2Str_(h.planning_cycle),
    company: scope.company, country: scope.country, marketplace: scope.marketplace, sku: sku, status: r4e2Str_(h.status),
    calculation_run_id: r4e2Str_(h.calculation_run_id), formula_version: r4e2Str_(h.formula_version),
    source_data_as_of: r4e2Str_(h.source_data_as_of), draft_version: r4e2Num_(h.draft_version) };
}
// F1-4B-FM6-R4E5B §14/§18/§20 — SKUs whose allocation for this scope(+cycle) is TERMINAL `submitted` (already
// executed into a Request Order). Reported so the client can EXCLUDE them from a new Send (re-send safety) and show
// them as executed — WITHOUT keeping a submitted draft artificially active (getActive active set is unchanged).
function recGenSubmittedSkusForScope_(headerRows, scope, planningCycle) {
  var lc = function (v) { return r4e2Str_(v).toLowerCase(); }, seen = {}, out = [];
  for (var i = 0; i < (headerRows || []).length; i++) {
    var h = headerRows[i];
    if (lc(h.company) !== lc(scope.company) || lc(h.country) !== lc(scope.country) || lc(h.marketplace) !== lc(scope.marketplace)) continue;
    if (planningCycle && r4e2Str_(h.planning_cycle) !== planningCycle) continue;
    if (lc(h.status) !== 'submitted') continue;
    var sku = r4e2Str_(h.sku); if (sku && !seen[sku]) { seen[sku] = 1; out.push(sku); }
  }
  out.sort();
  return out;
}
// PURE: scope-level read-back over eligible SKUs → { drafts:[{header,lines}], conflicts:[{sku,conflictIds}],
// noDraftSkus:[], submittedSkus:[] }. Distinguishes PERSISTED (1 active) / NO_DRAFT (0) / BLOCKED_CONFLICT (>1) per
// SKU. Sorted SKU ASC (§18). submittedSkus is additive (existing consumers ignore it).
function recGenBuildScopeReadback_(headerRows, lineRows, eligibleSkus, scope, planningCycle) {
  var drafts = [], conflicts = [], noDraftSkus = [];
  var submittedSkus = recGenSubmittedSkusForScope_(headerRows, scope, planningCycle);
  var submittedSet = {}; submittedSkus.forEach(function (s) { submittedSet[String(s).toLowerCase()] = 1; });
  for (var i = 0; i < (eligibleSkus || []).length; i++) {
    var sku = eligibleSkus[i];
    var hs = recGenActiveHeadersForSku_(headerRows, scope, sku, planningCycle);
    if (hs.length === 0) { if (!submittedSet[String(sku).toLowerCase()]) noDraftSkus.push(sku); continue; }   // already-executed ≠ never-planned
    if (hs.length > 1) { conflicts.push({ sku: sku, conflictIds: hs.map(function (h) { return r4e2Str_(h.request_allocation_draft_id); }) }); continue; }
    var h = hs[0];
    drafts.push({ header: recGenHeaderDto_(h, scope, sku), lines: recGenLinesForDraft_(lineRows, r4e2Str_(h.request_allocation_draft_id)) });
  }
  drafts.sort(function (a, b) { return a.header.sku < b.header.sku ? -1 : (a.header.sku > b.header.sku ? 1 : 0); });
  return { scope: scope, drafts: drafts, conflicts: conflicts, noDraftSkus: noDraftSkus, submittedSkus: submittedSkus };
}
// __GAPDRAFT_PURE_END__

// BACKEND-ONLY per-SKU compact generator (used by the resumable scope job, R4E2-B2). Builds the gap-backed body and
// persists via the locked plain-result core, returning a COMPACT outcome. opts.skipSchemaValidation lets the job
// validate the authorized schemas ONCE per continuation. NO KMSF, NO gap recompute, NO factory reallocation.
function recGenGenerateOneSkuCompact_(scope1, gapRow, upc, opts) {
  // R13 §3 - FINAL pre-write guard, on the same evidence the caller read (48_ passes the readiness its CONTINUE claim read;
  // without it the state is read here). Not ready, or a row the DONE run did not write -> NOT_READY, nothing persisted.
  // R17 ORDER-E2E: the enumerator's duplicate-identity marker carries no row fields; name the duplicate (R12 P1-C) before the
  // lineage guard would misreport it as GAP_ROW_CYCLE_UNREADABLE (recalculation cannot fix a duplicate row). Nothing persisted.
  if (gapRow && gapRow.__gapIdentityAmbiguous === true) return { sku: scope1.sku, status: 'NOT_READY', code: 'ORDER_PLANNING_GAP_IDENTITY_AMBIGUOUS' };
  var rd = (opts && opts.gapReadiness && opts.gapReadiness.contract === 'GAP_READINESS_V1') ? opts.gapReadiness : recGenReadGapReadiness_('ORDER_PLANNING');
  if (gapRow) { var lin = recGenGapRowLineage_(rd, gapRow, recGenProjectTz_()); if (!lin.ok) return { sku: scope1.sku, status: 'NOT_READY', code: lin.code }; }
  else if (rd.ready !== true) return { sku: scope1.sku, status: 'NOT_READY', code: rd.code };
  var b = recGenBuildGapDraftBody_(scope1, gapRow, upc, opts);
  if (!b.ok) return { sku: scope1.sku, status: 'NOT_READY', code: b.reason };
  var res = rpoGenerateRecommendationDraftLockedResult_(b.body, { skipSchemaValidation: !!(opts && opts.skipSchemaValidation === true) });
  return recGenSummarizeDraftResult_(scope1.sku, res);
}

// BACKEND-ONLY gap-backed MONTHLY_ORDER draft generation. Reads the STORED order_planning_gap row for the exact
// scope (READ ONLY, verbatim), enforces the §6 readiness gates (durable gap-job DONE/absent + row READY + valid
// tier months + calc timestamp), reads the canonical sku_details UPC, and PERSISTS via the existing locked writer
// by injecting body.facts. NO KMSF, NO gap recalculation, NO factory reallocation, NO frontend wiring. Fails closed.
// mode defaults to MANUAL_REGENERATE so a re-run refreshes recommended_qty from the latest gap (SCHEDULED_REFRESH
// holds recommended_qty immutable within a draft_version) — a manually edited order_qty is still preserved by the
// existing user-edit protection (preserveUserQty), and a regenerate over user edits requires explicit confirmation.
function handleGenerateRequestOrderDraftFromGap_(body) {
  var body0 = (body && body.payload) || body || {};   // accept {payload:{...}} (adapter convention) or flat
  var scope = body0.scope || body0;
  var company = r4e2Str_(scope.company), country = r4e2Str_(scope.country),
      marketplace = r4e2Str_(scope.marketplace), sku = r4e2Str_(scope.sku);
  if (!company || !country || !marketplace || !sku) {
    return jsonResponse_({ success: false, error: 'INVALID_SCOPE', message: 'company + country + marketplace + sku required' });
  }
  // §6 gate #1 — the durable gap-materialization job must be terminal-DONE (or absent = a complete cycle); never
  // consume a partially-refreshed gap table from an in-flight / failed job (parity with runRecommendationGeneration).
  // R13 §3: GAP_READINESS_V1 - an unreadable / corrupt / unknown / in-flight state never proves the rows current.
  var jobReady = recGenReadGapReadiness_('ORDER_PLANNING');
  if (!jobReady.ready) {
    return jsonResponse_({ success: false, error: 'ORDER_PLANNING_GAP_NOT_READY', reason: jobReady.code, gap_readiness: recGenGapReadinessPublic_(jobReady) });
  }
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var read = gapReadScopeRows_({ scope: { company: company, country: country, marketplace: marketplace, sku: sku } },
    null, { product: 'ORDER_PLANNING', table: OP_GAP_TABLE_, headers: OP_GAP_HEADERS_, optionalHeaders: OP_GAP_MERGED_PRODUCTION_COLS_ });   // stored row, verbatim (+ R11 optional ledger columns when present)
  if (!read || read.success !== true) {
    return jsonResponse_({ success: false, error: 'ORDER_PLANNING_GAP_NOT_READY', reason: (read && read.errors && read.errors[0] && read.errors[0].code) || 'GAP_READ_FAILED' });
  }
  var rows = (read.data && read.data.rows) || [];
  if (rows.length > 1) return jsonResponse_({ success: false, error: 'ORDER_PLANNING_GAP_IDENTITY_AMBIGUOUS', matchCount: rows.length });   // R12 P1-C: never rows[0]
  var gapRow = rows.length ? rows[0] : null;
  if (gapRow) {   // R13 §3: the DONE run must have written THIS row (run id + cycle; R14: no time-window path); an old DONE vouches for nothing else
    var lin = recGenGapRowLineage_(jobReady, gapRow, recGenProjectTz_());
    if (!lin.ok) return jsonResponse_({ success: false, error: 'ORDER_PLANNING_GAP_NOT_CURRENT', reason: lin.code, gap_readiness: recGenGapReadinessPublic_(recGenGapReadinessForRows_(jobReady, [gapRow], recGenProjectTz_())) });
  }
  var upc = recGenUpcBySku_(ss)[sku];                                                        // single canonical UPC authority (sku_details)
  // §6 durable binding (strongest available): bind the draft to the gap generation via the row's calculated_at —
  // no per-row gap runId exists (documented limitation; not solved with a schema change this round). formula_version
  // ('ORDER_PLANNING_GAP') marks the gap-backed authority path so the draft is distinguishable from a KMSF-computed one.
  var b = recGenBuildGapDraftBody_({ company: company, country: country, marketplace: marketplace, sku: sku }, gapRow, upc, {
    mode: body0.mode, planningCycle: body0.planningCycle, draft_purpose: body0.draft_purpose,
    confirmRegenerateOverUserEdits: body0.confirmRegenerateOverUserEdits === true, actor: body0.actor || body0.updated_by });
  if (!b.ok) { return jsonResponse_({ success: false, error: b.reason || 'ORDER_PLANNING_GAP_NOT_READY' }); }
  return jsonResponse_(rpoGenerateRecommendationDraftLockedResult_(b.body));   // existing locked persister (KMPW/KMPR); body.facts short-circuits KMSF
}

// §10/§17 BACKEND-ONLY read-back over request_order_allocation_drafts / _lines VERBATIM (header-mapped). Read-only;
// never creates a sheet. SKU PRESENT → the single active draft (R4E2 one-SKU DTO, unchanged, backward compatible).
// SKU OMITTED → SCOPE-LEVEL: enumerate eligible READY-gap SKUs and classify each as PERSISTED / NO_DRAFT /
// BLOCKED_CONFLICT — one request returns the whole Order Allocation grid for the future R4E3 UI. ACTIVE = draft|site_confirmed.
// F1-7N-FB-4E-R4B-R2 §3 - the hard maximum for a bounded multi-scope readback. It is a REFUSAL bound, not a
// truncation: an oversized request is rejected before any row is read, so a caller can never believe it received
// a complete answer that was quietly cut short.
var REQUEST_ORDER_DRAFT_READBACK_MAX_SCOPES_ = 25;

// Canonicalize + dedupe + sort an explicit scope list. Returns { ok, scopes } or { ok:false, error, message }.
// A blank field anywhere is a malformed scope, never an "all" wildcard - see the matcher note in KMRDV2P.
// F1-7N-FB-4E-R4B-R3 §1 - OWNER BUILD STAMP. Registered in SYS_MODULE_BUILD_STAMPS_ (63_). The value names the
// round this file last changed behaviourally (R4B-R2 added the bounded multi-scope readback); the constant itself
// was introduced in R3, so a pre-R3 copy is reported ABSENT by the health manifest.
// S5-R7A — moved because THIS FILE changed: recGenBuildGapDraftBody_ now asks KMREC for the canonical
// verdict and attaches it to the draft body, and recGenSummarizeDraftResult_ classifies the two refusals
// the eligibility guard can now return. Both are on the live generate path, so a project holding the older
// copy would persist drafts with no verdict at all and report a truthful refusal as a failure.
var RECGEN_BUILD_VERSION_ = 'AI-PLAN-READ-RECOVERY-20261215-47-V1';
var RECGEN_SNAPSHOT_CONTRACT_ = 'RECOMMENDED_SNAPSHOT_V2';
var RECGEN_GAP_FORMULA_VERSION_ = 'ORDER_PLANNING_GAP';

function recGenNormalizeScopeList_(list) {
  if (!list || Object.prototype.toString.call(list) !== '[object Array]') {
    return { ok: false, error: 'INVALID_SCOPE', message: 'scopes must be an array of {company,country,marketplace}' };
  }
  if (list.length === 0) {
    return { ok: false, error: 'INVALID_SCOPE', message: 'scopes must name at least one concrete scope' };
  }
  if (list.length > REQUEST_ORDER_DRAFT_READBACK_MAX_SCOPES_) {
    return { ok: false, error: 'TOO_MANY_SCOPES', message: 'at most ' + REQUEST_ORDER_DRAFT_READBACK_MAX_SCOPES_ + ' scopes per readback; got ' + list.length };
  }
  var seen = {}, out = [];
  for (var i = 0; i < list.length; i++) {
    var s = list[i] || {};
    var c = r4e2Str_(s.company), co = r4e2Str_(s.country), m = r4e2Str_(s.marketplace);
    if (!c || !co || !m) {
      return { ok: false, error: 'INVALID_SCOPE', message: 'scopes[' + i + '] needs company + country + marketplace (a blank field is not "all")' };
    }
    var k = c.toUpperCase() + '|' + co.toUpperCase() + '|' + m.toUpperCase();
    if (seen[k]) continue;
    seen[k] = 1; out.push({ company: c, country: co, marketplace: m, __k: k });
  }
  out.sort(function (a, b) { return a.__k < b.__k ? -1 : (a.__k > b.__k ? 1 : 0); });
  for (var j = 0; j < out.length; j++) delete out[j].__k;
  return { ok: true, scopes: out };
}

function handleGetActiveRequestOrderDraftReadback_(body) {
  try {
    var b0 = (body && body.payload) || body || {};   // accept {payload:{scope}} (adapter convention) or flat {scope}
    // R4B-R2 §3 - the BOUNDED MULTI-SCOPE form. The single-scope path below is untouched and byte-identical for
    // every existing caller; `scopes` is an additive, explicitly-named alternative for the All-level view, which
    // was otherwise issuing one cold Apps Script execution per visible scope.
    if (b0.scopes !== undefined) {
      var norm = recGenNormalizeScopeList_(b0.scopes);
      if (!norm.ok) return jsonResponse_({ success: false, error: norm.error, message: norm.message });
      var ssM = SpreadsheetApp.getActiveSpreadsheet();
      var cycleM = r4e2Str_(b0.planningCycle);
      if (cycleM) {
        try { KMRDV2.normalizePlanningCycleMonthly(cycleM); }
        catch (eC) { return jsonResponse_({ success: false, error: 'INVALID_PLANNING_CYCLE' }); }
      }
      var readContext = ra10ReadbackContext_(ssM, { scopes: norm.scopes, planningCycle: cycleM });
      var results = [];
      for (var si = 0; si < norm.scopes.length; si++) {
        var one = recGenFlatReadback_(ssM, norm.scopes[si], '', cycleM, readContext);
        if (!one.success) return jsonResponse_(one);       // fail the WHOLE request; never a partial answer
        results.push(one.data);
      }
      return jsonResponse_({ success: true, data: { status: 'MULTI_SCOPE_READBACK',
        scopeCount: norm.scopes.length, maxScopes: REQUEST_ORDER_DRAFT_READBACK_MAX_SCOPES_,
        scopes: norm.scopes, results: results } });
    }
    var scope = b0.scope || b0;
    var company = r4e2Str_(scope.company), country = r4e2Str_(scope.country),
        marketplace = r4e2Str_(scope.marketplace), sku = r4e2Str_(scope.sku),
        planningCycle = r4e2Str_(scope.planningCycle || b0.planningCycle);
    if (!company || !country || !marketplace) {
      return jsonResponse_({ success: false, error: 'INVALID_SCOPE', message: 'company + country + marketplace required' });
    }
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var scope3 = { company: company, country: country, marketplace: marketplace };
    // F1-7N-FA-3C-R2b-2 — flat V2 readback (cutover-gated, DEFAULT OFF). When enabled (R4), read the flat 53-col
    // request_order_allocation_drafts ONLY (NO join to the retired child-line table) and return the canonical flat
    // MONTHLY draft DTO via KMRDV2P. When off (the only live state), the existing line-join readback below is used
    // verbatim. Not yet consumed by production frontend (R2b-3 owns the flat DTO consumer).
    if (typeof requestOrderDraftV2FlatCutoverEnabled_ === 'function' && requestOrderDraftV2FlatCutoverEnabled_() && typeof KMRDV2P !== 'undefined') {
      return jsonResponse_(recGenFlatReadback_(ss, scope3, sku, planningCycle));
    }
    var headerRows = gapReadObjects_(ss, 'request_order_allocation_drafts');   // [] when absent
    var lineRows = gapReadObjects_(ss, 'request_order_allocation_draft_lines');
    if (sku) {   // one-SKU (backward compatible with R4E2)
      var hs = recGenActiveHeadersForSku_(headerRows, scope3, sku, planningCycle);
      if (hs.length === 0) return jsonResponse_({ success: true, data: { status: 'NO_ACTIVE_DRAFT', header: null, lines: [] } });
      if (hs.length > 1) return jsonResponse_({ success: true, data: { status: 'BLOCKED_CONFLICT', header: null, lines: [], conflictIds: hs.map(function (h) { return r4e2Str_(h.request_allocation_draft_id); }) } });
      var h0 = hs[0];
      return jsonResponse_({ success: true, data: { status: 'ACTIVE_DRAFT_FOUND',
        header: recGenHeaderDto_(h0, scope3, sku), lines: recGenLinesForDraft_(lineRows, r4e2Str_(h0.request_allocation_draft_id)) } });
    }
    // scope-level read-back — eligibility = READY order_planning_gap rows for the scope (deterministic SKU ASC).
    var eligible = recGenEnumerateEligibleGapRows_(gapReadObjects_(ss, OP_GAP_TABLE_), scope3).map(function (e) { return e.sku; });
    var rb = recGenBuildScopeReadback_(headerRows, lineRows, eligible, scope3, planningCycle);
    return jsonResponse_({ success: true, data: { status: 'SCOPE_READBACK', scope: scope3, total: eligible.length,
      drafts: rb.drafts, conflicts: rb.conflicts, noDraftSkus: rb.noDraftSkus } });
  } catch (e) {
    return jsonResponse_({ success: false, error: 'READBACK_ERROR', message: String(e && e.message ? e.message : e) });
  }
}

// F1-7N-FA-3C-R2b-2 — flat V2 readback body (cutover only). Reads request_order_allocation_drafts ONLY via the
// KMRDV2P shape adapter; NEVER joins request_order_allocation_draft_lines. draft_purpose defaults to 'regular'.
function recGenFlatReadback_(ss, scope3, sku, planningCycle, readContext) {
  // R5A-P0: the frontend readback (getActive) sends scope only — NO planning cycle (the legacy line-join readback
  // filtered by cycle only when present). So a BLANK cycle here means scope-level readback (no cycle filter), NOT an
  // error; only a NON-BLANK malformed cycle is rejected. This never loosens persistence (loadActiveFlat stays strict).
  var raw = r4e2Str_(planningCycle), cycle = '';
  if (raw !== '') {
    try { cycle = KMRDV2.normalizePlanningCycleMonthly(raw); }
    catch (e) { return { success: false, error: 'INVALID_PLANNING_CYCLE', message: 'flat V2 readback requires planningCycle=YYYY-MM' }; }
  }
  var context = readContext || ra10ReadbackContext_(ss, { planningCycle: cycle,
    businessScope: { company: scope3.company, country: scope3.country, marketplace: scope3.marketplace, sku: sku, draft_purpose: 'regular' } }), built = context.built;
  var bases = ra10CreationBases_(built.set, scope3, sku, cycle);
  var submittedHistory = KMRDV2P.readSubmittedFlatForScope(built.set, { planningCycle: cycle,
    businessScope: { company: scope3.company, country: scope3.country, marketplace: scope3.marketplace, sku: sku, draft_purpose: 'regular' } });
  if (sku) {
    var one = KMRDV2P.readActiveFlatForScope(built.set, { planningCycle: cycle,
      businessScope: { company: scope3.company, country: scope3.country, marketplace: scope3.marketplace, sku: sku, draft_purpose: 'regular' } });
    if (one.length === 0) return { success: true, data: { status: 'NO_ACTIVE_DRAFT', draft: null,
      historicalSubmitted: submittedHistory.length > 0, creationBases: bases,
      creation_base_id: bases.length === 1 ? bases[0].creation_base_id : '', editable: true } };
    if (one.length > 1) return { success: true, data: { status: 'BLOCKED_CONFLICT', draft: null, conflictIds: one.map(function (d) { return d.draftId; }) } };
    var gapOne = null; try { gapOne = recGenFindGapRowForScope_(context.gapAll || [], scope3, sku); } catch (eG) { gapOne = null; }
    var so1 = context.snapshotOpts;
    one[0].recommendedSnapshot = recGenRecommendedSnapshotStatus_(one[0], gapOne, { timezone: so1.timezone, gapJobStatus: so1.gapJobStatus, gapReadiness: so1.gapReadiness,
      currentUnitsPerCarton: (so1.upcBySku && so1.upcBySku[String(one[0].scope.sku)] !== undefined) ? so1.upcBySku[String(one[0].scope.sku)] : null });   // R11/R12: visible, never auto-refreshed
    return { success: true, data: { status: 'ACTIVE_DRAFT_FOUND', draft: one[0],
      historicalSubmitted: submittedHistory.length > 0, creationBases: bases,
      gap_readiness: recGenGapReadinessPublic_(recGenGapReadinessForRows_(so1.gapReadiness, (gapOne && gapOne.row) ? [gapOne.row] : [], so1.timezone)) } };   // R13 §3
  }
  var bScope = { company: scope3.company, country: scope3.country, marketplace: scope3.marketplace, draft_purpose: 'regular' };
  var all = KMRDV2P.readActiveFlatForScope(built.set, { planningCycle: cycle, businessScope: bScope });
  // F1-7N-FB-4E-R4B-R1 §2 - submittedSkus WAS DEAD BY CONSTRUCTION. It filtered `all` for status 'submitted',
  // but readActiveFlatForScope excludes 'submitted' by definition (ACTIVE_FLAT_STATUSES), so the list was empty
  // for every scope under the flat cutover. The frontend's §14/§18/§20 rule - a SKU with a terminal submitted
  // allocation is excluded from a new Send, so a re-send cannot create a second Request Order - therefore never
  // fired. It now reads the submitted rows from their own query.
  var submittedDtos = (typeof KMRDV2P.readSubmittedFlatForScope === 'function')
    ? KMRDV2P.readSubmittedFlatForScope(built.set, { planningCycle: cycle, businessScope: bScope })
    : [];
  var submitted = submittedDtos.map(function (d) { return d.scope.sku; }).filter(function (s, i, a) { return a.indexOf(s) === i; });
  // noDraftSkus WAS HARDCODED []. The legacy readback derived it from the READY order_planning_gap rows for the
  // scope, which is what §12 means by "this SKU was explicitly reported NO_DRAFT" - and the frontend's honest
  // "execution row unavailable" state was unreachable under the cutover because the list was always empty. It is
  // now derived from the SAME eligibility source the legacy path used; no second notion of eligibility is
  // introduced. A SKU is NO_DRAFT when it is eligible and carries neither an active nor a submitted flat row.
  var haveDraft = {};
  all.forEach(function (d) { haveDraft[String(d.scope.sku).trim().toUpperCase()] = 1; });
  var noDraftSkus = [], gapAll = null;
  try {
    gapAll = context.gapAll;
    if (gapAll === null) throw new Error('GAP_READBACK_UNAVAILABLE');
    recGenEnumerateEligibleGapRows_(gapAll, scope3).forEach(function (e) {
      var k = String(e.sku).trim().toUpperCase();
      if (k && !haveDraft[k]) noDraftSkus.push(e.sku);
    });
  } catch (e) { noDraftSkus = []; }   // gap table absent -> report nothing rather than a wrong NO_DRAFT
  var snapOpts = all.length ? context.snapshotOpts : null;
  all.forEach(function (d) {   // R11/R12 P1-C: unique identity + cycle + basis + today's UPC + gap job state; read only
    var o = { timezone: snapOpts.timezone, gapJobStatus: snapOpts.gapJobStatus, gapReadiness: snapOpts.gapReadiness, currentUnitsPerCarton: snapOpts.upcBySku ? (snapOpts.upcBySku[String(d.scope.sku)] === undefined ? null : snapOpts.upcBySku[String(d.scope.sku)]) : null };
    d.recommendedSnapshot = recGenRecommendedSnapshotStatus_(d, gapAll ? recGenFindGapRowForScope_(gapAll, scope3, d.scope.sku) : null, o);
  });
  // R13 §3 - gap_readiness for the page: job state + lineage of this scope's READY rows (read only; the same readiness object)
  var rdS = context.snapshotOpts.gapReadiness;
  var lcS = function (v) { return r4e2Str_(v).toLowerCase(); }, scopeRows = [];
  (gapAll || []).forEach(function (r) { if (r && lcS(r.company) === lcS(scope3.company) && lcS(r.country) === lcS(scope3.country) && lcS(r.marketplace) === lcS(scope3.marketplace)) scopeRows.push(r); });
  var gapReadiness = recGenGapReadinessPublic_(gapAll ? recGenGapReadinessForRows_(rdS, scopeRows, context.snapshotOpts.timezone)
    : { contract: 'GAP_READINESS_V1', product: 'ORDER_PLANNING', state: 'UNREADABLE', ready: false, code: 'ORDER_PLANNING_GAP_ROWS_UNREADABLE' });
  submitted.forEach(function (s) { if (!haveDraft[s.toUpperCase()] && noDraftSkus.indexOf(s) === -1) noDraftSkus.push(s); });
  var byNatural = {}, conflicts = [];
  all.forEach(function (d) { var k = d.planningCycle + '|' + d.scope.sku.toUpperCase(); (byNatural[k] = byNatural[k] || []).push(d); });
  Object.keys(byNatural).forEach(function (k) {
    if (byNatural[k].length > 1) conflicts.push({ sku: byNatural[k][0].scope.sku,
      planning_cycle: byNatural[k][0].planningCycle, conflictIds: byNatural[k].map(function (d) { return d.draftId; }) });
  });
  all = all.filter(function (d) { return byNatural[d.planningCycle + '|' + d.scope.sku.toUpperCase()].length === 1; });
  return { success: true, data: { status: 'SCOPE_READBACK', scope: scope3, total: all.length, drafts: all, conflicts: conflicts, noDraftSkus: noDraftSkus, submittedSkus: submitted,
    historicalSubmittedSkus: submitted, creationBases: bases, gap_readiness: gapReadiness } };
}
function recGenReadGapReadiness_(product) { return recGenGapReadyFromState_(recGenReadGapJobState_(product)); }

function recGenInstantMs_(v) {
  if (v && typeof v.getTime === 'function') { var g = v.getTime(); return isFinite(g) ? g : null; }
  var s = r4e2Str_(v); if (!s) return null;
  var t = Date.parse(s); return isFinite(t) ? t : null;
}

function recGenSameInstant_(a, b) {
  var sa = r4e2Str_(a), sb = r4e2Str_(b);
  if (sa === sb) return true;
  var ta = recGenInstantMs_(a), tb = recGenInstantMs_(b);
  return ta !== null && tb !== null && ta === tb;
}

function recGenRecommendedSnapshotStatus_(draftDto, gapLookup, opts) {
  opts = opts || {};
  var lookup = (gapLookup && gapLookup.lookup === 'ORDER_PLANNING_GAP_ROW') ? gapLookup
    : (gapLookup ? { state: 'FOUND', row: gapLookup, matchCount: 1 } : { state: 'UNREADABLE', row: null, matchCount: null });
  var drafted = (draftDto && Array.isArray(draftDto.tiers)) ? draftDto.tiers.map(function (t) { return r4e2Num_(t.recommendedQty); }) : null;
  var prov = (draftDto && draftDto.provenance) || {};
  var asOf = prov.sourceDataAsOf;
  var hasCurUpc = Object.prototype.hasOwnProperty.call(opts, 'currentUnitsPerCarton');
  var curUpc = hasCurUpc ? r4e2Num_(opts.currentUnitsPerCarton) : null;
  var out = { contract: RECGEN_SNAPSHOT_CONTRACT_, status: 'LATEST_CALCULATION_UNAVAILABLE', isCurrent: false, reason: null,
    gapRowMatchCount: lookup.matchCount,
    draftPlanningCycle: r4e2Str_(draftDto && draftDto.planningCycle) || null, latestPlanningCycle: null,
    draftSourceDataAsOf: r4e2Str_(asOf) || null, latestCalculatedAt: null,
    draftUnitsPerCarton: draftDto ? r4e2Num_(draftDto.unitsPerCarton) : null, latestUnitsPerCarton: null, currentUnitsPerCarton: curUpc,
    draftFormulaVersion: r4e2Str_(prov.formulaVersion) || null, latestProductionBasis: null,
    draftRecommendedByTier: drafted, latestRecommendedByTier: null, recommendedDiffers: null,
    checks: { identity: 'NOT_REACHED', readiness: 'NOT_REACHED', gapJob: 'NOT_REACHED', planningCycle: 'NOT_REACHED', productionBasis: 'NOT_REACHED',
      unitsPerCarton: 'NOT_REACHED', source: 'NOT_REACHED', calculatedAt: 'NOT_REACHED', recommended: 'NOT_REACHED' } };
  function stop(status, reason, check, checkValue) { out.status = status; out.reason = reason || null; if (check) out.checks[check] = checkValue || 'FAIL'; return out; }
  // 1. identity: exactly one row for company+country+marketplace+sku (GAP_KEY_COLS_ is the upsert key: >1 row is a conflict)
  if (lookup.state === 'AMBIGUOUS') return stop('LATEST_CALCULATION_CONFLICT', 'ORDER_PLANNING_GAP_IDENTITY_AMBIGUOUS', 'identity');
  if (lookup.state === 'MISSING') return stop('LATEST_CALCULATION_UNAVAILABLE', 'ORDER_PLANNING_GAP_ROW_MISSING', 'identity');
  if (lookup.state !== 'FOUND' || !lookup.row) return stop('LATEST_CALCULATION_UNAVAILABLE', 'ORDER_PLANNING_GAP_UNREADABLE', 'identity', 'UNAVAILABLE');
  out.checks.identity = 'PASS';
  var gapRow = lookup.row;
  // 2. readiness of the row and of the table (a gap job in flight may have refreshed only part of it)
  if (r4e2Str_(gapRow.calculation_status).toUpperCase() !== 'READY') return stop('LATEST_CALCULATION_UNAVAILABLE', 'ORDER_PLANNING_GAP_NOT_READY', 'readiness');
  out.checks.readiness = 'PASS';
  out.latestCalculatedAt = r4e2Str_(gapRow.calculated_at) || null;
  // R13 §3: opts.gapReadiness (GAP_READINESS_V1, what recGenSnapshotOpts_ supplies) is authoritative: not ready -> its code;
  // a DONE job must also have written THIS row (recGenGapRowLineage_). opts.gapJobStatus is the pre-R13 string form, kept for
  // pure callers that already resolved the state (an unreadable state never reaches it as 'NONE' any more; R14 §2: 'NONE' = no run record, never CURRENT).
  var rdy = opts.gapReadiness;
  if (rdy && rdy.contract === 'GAP_READINESS_V1') {
    if (rdy.ready !== true) return stop('LATEST_CALCULATION_UNAVAILABLE', rdy.code || 'GAP_JOB_STATE_UNREADABLE', 'gapJob', rdy.state || 'UNAVAILABLE');
    var lin = recGenGapRowLineage_(rdy, gapRow, r4e2Str_(opts.timezone));
    if (!lin.ok) return stop('LATEST_CALCULATION_UNAVAILABLE', lin.code, 'gapJob', 'STALE_RUN');
  } else {
    var job = r4e2Str_(opts.gapJobStatus).toUpperCase();
    if (!job) return stop('LATEST_CALCULATION_UNAVAILABLE', 'GAP_JOB_STATE_UNAVAILABLE', 'gapJob', 'UNAVAILABLE');
    if (job === 'NONE') return stop('LATEST_CALCULATION_UNAVAILABLE', 'GAP_ROW_NO_RUN_RECORD', 'gapJob', 'STALE_RUN');   // R14 §2: no job = no run record
    if (job !== 'DONE') return stop('LATEST_CALCULATION_UNAVAILABLE', 'GAP_JOB_' + job, 'gapJob');
  }
  out.checks.gapJob = 'PASS';
  // 3. planning cycle (calculation_month may be a sheet Date: normalized in the project time zone, never UTC-sliced)
  var pc = recGenProjectCalendarMonth_(gapRow.calculation_month, r4e2Str_(opts.timezone));
  out.latestPlanningCycle = pc.ok ? pc.cycle : null;
  if (!pc.ok) return stop('PLANNING_CYCLE_MISMATCH', pc.error, 'planningCycle', 'UNAVAILABLE');
  if (!out.draftPlanningCycle || out.draftPlanningCycle !== pc.cycle) return stop('PLANNING_CYCLE_MISMATCH', 'PLANNING_CYCLE_DIFFERS', 'planningCycle');
  out.checks.planningCycle = 'PASS';
  // 4. production basis: the same single ledger reader the AI Plan summary and the draft writer use
  var ledger = (typeof KMREC !== 'undefined' && KMREC && typeof KMREC.readProductionLedger === 'function') ? KMREC.readProductionLedger(gapRow) : { ok: false, reason: 'RECOMMENDATION_OWNER_UNAVAILABLE' };
  out.latestProductionBasis = ledger.basis || null;
  if (!ledger.ok) return stop('PRODUCTION_BASIS_UNAVAILABLE', ledger.reason || 'PRODUCTION_BATCH_BASIS_UNAVAILABLE', 'productionBasis');
  out.checks.productionBasis = 'PASS';
  out.latestUnitsPerCarton = ledger.unitsPerCarton;
  out.latestRecommendedByTier = ledger.tiers.slice(0, R4E2_ACTIONABLE_TIERS_.length).map(function (t) { return t.batchQty; });
  // 5. units per carton: draft = calculation = today's sku_details (today's value must be supplied and readable)
  if (!hasCurUpc || curUpc === null || !(curUpc > 0)) return stop('LATEST_CALCULATION_UNAVAILABLE', 'CURRENT_UNITS_PER_CARTON_UNAVAILABLE', 'unitsPerCarton', 'UNAVAILABLE');
  if (out.draftUnitsPerCarton !== ledger.unitsPerCarton || curUpc !== ledger.unitsPerCarton) return stop('UNITS_PER_CARTON_CHANGED', 'UNITS_PER_CARTON_CHANGED_SINCE_CALCULATION', 'unitsPerCarton');
  out.checks.unitsPerCarton = 'PASS';
  // 6. source: only a gap-backed draft is comparable with a gap row
  if (out.draftFormulaVersion !== RECGEN_GAP_FORMULA_VERSION_) return stop('SOURCE_NOT_COMPARABLE', 'DRAFT_NOT_FROM_ORDER_PLANNING_GAP', 'source');
  out.checks.source = 'PASS';
  // 7. comparable from here on: values and lineage time
  out.recommendedDiffers = !drafted || JSON.stringify(drafted) !== JSON.stringify(out.latestRecommendedByTier);
  if (recGenSameInstant_(asOf, gapRow.calculated_at)) {
    out.checks.calculatedAt = 'PASS';
    if (out.recommendedDiffers) return stop('RECOMMENDATION_CONFLICT', 'SAME_CALCULATION_DIFFERENT_RECOMMENDATION', 'recommended');
    out.checks.recommended = 'PASS';
    out.status = 'CURRENT'; out.isCurrent = true; return out;
  }
  out.checks.recommended = out.recommendedDiffers ? 'FAIL' : 'PASS';
  var tDraft = recGenInstantMs_(asOf), tGap = recGenInstantMs_(gapRow.calculated_at);
  if (tDraft !== null && tGap !== null && tGap > tDraft) return stop('NEWER_CALCULATION_AVAILABLE', 'GAP_CALCULATED_AFTER_DRAFT', 'calculatedAt');
  return stop('CALCULATION_MISMATCH', (tDraft === null || tGap === null) ? 'CALCULATED_AT_UNREADABLE' : 'GAP_CALCULATED_BEFORE_DRAFT', 'calculatedAt');
}

function recGenFindGapRowForScope_(allGapRows, scope3, sku) {
  if (!Array.isArray(allGapRows)) return { lookup: 'ORDER_PLANNING_GAP_ROW', state: 'UNREADABLE', row: null, matchCount: null };
  var lc = function (v) { return r4e2Str_(v).toLowerCase(); };
  var hits = [];
  for (var i = 0; i < allGapRows.length; i++) { var r = allGapRows[i];
    if (r && lc(r.company) === lc(scope3.company) && lc(r.country) === lc(scope3.country) && lc(r.marketplace) === lc(scope3.marketplace) && lc(r.sku) === lc(sku)) hits.push(r); }
  return { lookup: 'ORDER_PLANNING_GAP_ROW', state: hits.length === 1 ? 'FOUND' : (hits.length === 0 ? 'MISSING' : 'AMBIGUOUS'),
    row: hits.length === 1 ? hits[0] : null, matchCount: hits.length };
}

function recGenGapReadinessPublic_(r) {
  r = r || {};
  return { contract: r.contract || 'GAP_READINESS_V1', product: r.product || null, state: r.state || 'UNREADABLE', ready: r.ready === true,
    code: r.code || null, run_id: r.run_id || null, cycle_key: r.cycle_key || null, job_status: r.job_status || null,
    finished_at: r.finished_at || null, lineage: r.lineage || null };
}

function recGenGapRowRunToken_(row) {
  var segs = r4e2Str_(row && row.note).split('|'), id = '';
  for (var i = segs.length - 1; i >= 0; i--) { var sg = segs[i].trim(); if (sg.indexOf('CALC D=') === 0) { id = sg; break; } }
  var m = /(?:^|\s)RUN=([A-Za-z0-9_.#-]+)/.exec(id);
  return m ? m[1] : '';
}

function recGenGapRowTimeWindow_(w, row) {
  w = w || {}; var ca = row ? row.calculated_at : null;
  if (recGenIsDate_(ca)) {
    var t = ca.getTime();
    if (!isFinite(t) || typeof w.started_at_ms !== 'number' || typeof w.finished_at_ms !== 'number') return 'UNKNOWN';
    return (t >= Math.floor(w.started_at_ms / 1000) * 1000 && t <= w.finished_at_ms + 999) ? 'INSIDE' : 'OUTSIDE';
  }
  var s = r4e2Str_(ca).replace('T', ' '), noteTz = (/(?:^|\s)TZ=([^\s|]+)/.exec(r4e2Str_(row && row.note)) || [])[1] || '';
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s) || !w.started_at || !w.finished_at || noteTz !== w.tz) return 'UNKNOWN';
  return (s >= w.started_at && s <= w.finished_at) ? 'INSIDE' : 'OUTSIDE';
}

function recGenGapRowLineage_(readiness, row, tz) {
  if (!readiness || readiness.ready !== true) return { ok: false, code: (readiness && readiness.code) || 'GAP_JOB_STATE_UNREADABLE' };
  if (readiness.state === 'PROVEN_ABSENT') return { ok: false, code: 'GAP_ROW_NO_RUN_RECORD', basis: null, recalculation_required: true };
  if (readiness.state !== 'DONE') return { ok: false, code: readiness.code || 'GAP_JOB_STATE_UNREADABLE' };
  var cv = row ? row.calculation_month : null;
  if (cv === undefined || cv === null || r4e2Str_(cv) === '') cv = row ? row.calculation_date : null;
  if (!recGenIsDate_(cv) && /^\d{4}-\d{2}-\d{2}$/.test(r4e2Str_(cv))) cv = r4e2Str_(cv).slice(0, 7);
  var pc = recGenProjectCalendarMonth_(cv, tz);
  if (!pc.ok) return { ok: false, code: 'GAP_ROW_CYCLE_UNREADABLE', basis: null, recalculation_required: true };
  if (pc.cycle !== readiness.cycle_key) return { ok: false, code: 'GAP_ROW_CYCLE_MISMATCH', basis: null, recalculation_required: true };
  var tok = recGenGapRowRunToken_(row);
  if (tok) return tok === r4e2Str_(readiness.run_id).replace(/[^A-Za-z0-9_.#-]/g, '_') ? { ok: true, code: null, basis: 'RUN_ID' }
    : { ok: false, code: 'GAP_ROW_RUN_MISMATCH', basis: null, recalculation_required: true };
  return { ok: false, code: 'GAP_ROW_LINEAGE_UNPROVABLE', basis: null, recalculation_required: true, time_window: recGenGapRowTimeWindow_(readiness.window, row) };
}

function recGenGapReadinessForRows_(readiness, rows, tz) {
  var out = {}; readiness = readiness || { contract: 'GAP_READINESS_V1', state: 'UNREADABLE', ready: false, code: 'GAP_JOB_STATE_UNREADABLE' };
  for (var k in readiness) if (Object.prototype.hasOwnProperty.call(readiness, k)) out[k] = readiness[k];
  if (readiness.ready !== true) { out.lineage = null; return out; }
  var lin = { checked: 0, matching: 0, mismatched: 0, codes: {}, sample_skus: [] }, first = null;
  for (var i = 0; i < (rows || []).length; i++) {
    var r = rows[i];
    if (!r || r4e2Str_(r.calculation_status).toUpperCase() !== 'READY') continue;
    lin.checked++;
    var l = recGenGapRowLineage_(readiness, r, tz);
    if (l.ok) { lin.matching++; continue; }
    lin.mismatched++; lin.codes[l.code] = (lin.codes[l.code] || 0) + 1; if (!first) first = l.code;
    if (lin.sample_skus.length < 20) lin.sample_skus.push(r4e2Str_(r.sku));
  }
  out.lineage = lin;
  if (lin.mismatched) { out.state = 'STALE_RUN'; out.ready = false; out.code = first; out.status = 'STALE_RUN'; }
  return out;
}

function recGenSnapshotOpts_(ss) {
  var upcBySku = null; try { upcBySku = recGenUpcBySku_(ss); } catch (eU) { upcBySku = null; }
  var rd = recGenReadGapReadiness_('ORDER_PLANNING');   // R13 §3: the structured readiness (pure Properties read; never the status poll)
  return { timezone: recGenProjectTz_(), upcBySku: upcBySku, gapJobStatus: rd.status, gapReadiness: rd };
}
