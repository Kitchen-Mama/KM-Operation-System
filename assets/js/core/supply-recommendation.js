// Kitchen Mama Operation System — Canonical Supply Recommendation generator (KMREC) — F1-4B-FM6.
// =============================================================================================
// ONE pure, deterministic Phase-1 Recommendation owner. It READS an already-MATERIALIZED gap row
// (inventory_replenishment_gap / order_planning_gap — the single calculation authority) and produces a
// SUPPLY_RECOMMENDATION DTO. It does NOT recalculate a gap, owns NO formula, invokes NO KMHP/KMTPP/KMCALC/
// KMALLOC/KMMSA, and NEVER writes a PO/shipment/execution/inventory/forecast row. It only SELECTS + FORMATS
// the stored values into an actionable decision output. No Date.now / no RNG / no input mutation / JSON-safe.
//
// HARD RULES (F1-4B-FM6):
//   • READY rows only produce an actionable recommendation; BLOCKED/ERROR never fabricate a quantity.
//   • Inventory: primary = the EARLIEST non-zero materialized shortage window (D18→D30→D45→D90) — never the
//     largest. All four windows are retained in `windows[]` for trace. All-zero → NO_ACTION.
//   • Order Planning: per-tier stored T1..T4 suggested quantities are surfaced VERBATIM in `tiers[]` (display/trace,
//     unchanged). R10 P0#2 — the ACTIONABLE TOTAL is the EXECUTABLE PHASED PLAN: Σ stored t1..t3_suggested_qty,
//     VERBATIM, never re-rounded. That is exactly what the draft writer persists (47_ recGenMapGapRowToFacts_ →
//     recommended_qty = tN_suggested_qty), so the AI Plan summary, the persisted recommended_qty and the default
//     order_qty are ONE authority. tN_suggested_qty is already the canonical per-tier cartonization of the
//     remaining NEW production (42_: platform gap − eligible overseas − factory stock, then KMCALC per tier).
//     The RAW platform gap (actionableGapQty = max(0, Σ gap T1..T3)) is kept as a LAYERED DISPLAY value only: it
//     still contains demand that overseas transfer / factory stock already cover, so it is NEVER the order total
//     (the retired F1-4B-FM5-R1 rule cartonized it once and summarised e.g. raw 70 → 80 while the drafts wrote 40).
//     T4 is visibility-only, excluded. A blank/negative T1..T3 suggested on a READY row → total null
//     (TIER_SUGGESTED_NOT_AVAILABLE; the writer refuses the same row). Units-per-carton unavailable → total null
//     (UNITS_PER_CARTON_NOT_AVAILABLE; the writer refuses without the canonical UPC too).
//   • R11 (Owner 2026-12-01) MERGED PRODUCTION: under production_basis MERGED_BATCH_V1 the stored tN_suggested_qty is the
//     PRODUCTION BATCH placed in period N (10/10/10 @40 → 40/0/0, use 10/10/10, carry 30/20/10 — KMCALC.planMergedProduction in
//     42_). The total is Σ T1–T3 batch, read through readProductionLedger — the SAME reader the draft writer (47_) uses. A row
//     without that basis (legacy per-tier rounding, or the contract columns not on the sheet) or with a broken ledger is NOT
//     read as a batch plan: total null + MANUAL_REVIEW (legacy all-zero stays NO_ACTION — zero is the same under both bases).
//     need / use / carry are never reverse-engineered from the gap or a rounded suggested.
//   • Source lineage (sourceType + business key + source_calculated_at + calc date/month) is mandatory; a
//     recommendation cannot exist without it. Staleness is a fingerprint mismatch on source_calculated_at.
//   • Valid ZERO (a stored 0) is a real value; MISSING ('' / null) stays null (renders "—", never a fabricated 0).
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') { window.KM = window.KM || {}; window.KM.core = window.KM.core || {}; window.KM.core.recommendation = api; window.KMREC = api; }
  return api;
})(this, function () {
  'use strict';

  var SOURCE_TYPE = { INVENTORY: 'INVENTORY_GAP', ORDER_PLANNING: 'ORDER_PLANNING_GAP' };
  var STATUS = { READY: 'READY', NO_ACTION: 'NO_ACTION', BLOCKED: 'BLOCKED' };
  var INV_WINDOWS = ['D18', 'D30', 'D45', 'D90'];
  var OP_TIERS = ['T1', 'T2', 'T3', 'T4'];
  var OP_ACTIONABLE_TIERS = ['T1', 'T2', 'T3'];   // F1-4B-FM5-R1: T4 is visibility-only, NEVER in the actionable total
  // R10 P0#2: the Order Planning actionable total is the executable plan the drafts write — Σ stored T1–T3
  // Suggested, verbatim. (Replaces F1-4B-FM5-R1 'SUM_T1_T3_RAW_GAP_CARTONIZE_ONCE', which summed the RAW platform
  // gap — including already-covered demand — and disagreed with the draft writer.)
  // R11: Σ T1–T3 PRODUCTION BATCH (stored tN_suggested_qty of a MERGED_BATCH_V1 row whose ledger validates). Was
  // 'SUM_T1_T3_STORED_SUGGESTED' (R10, per-tier rounding read verbatim, no basis check).
  var ORDER_TOTAL_AUTHORITY = 'SUM_T1_T3_PRODUCTION_BATCH';
  var ORDER_TOTAL_UPC_UNAVAILABLE = 'UNITS_PER_CARTON_NOT_AVAILABLE';
  var ORDER_TOTAL_TIER_UNAVAILABLE = 'TIER_SUGGESTED_NOT_AVAILABLE';
  // R11 merged-production ledger (data contract output/ai-qty-r11-20261201/MERGED_PRODUCTION_DATA_CONTRACT.md)
  var PRODUCTION_BASIS_V1 = 'MERGED_BATCH_V1';
  var LEDGER_REASON = { BASIS_UNAVAILABLE: 'PRODUCTION_BATCH_BASIS_UNAVAILABLE', VALUE_MISSING: 'PRODUCTION_LEDGER_VALUE_MISSING',
    INCONSISTENT: 'PRODUCTION_LEDGER_INCONSISTENT', UPC_CHANGED: 'UNITS_PER_CARTON_CHANGED_SINCE_CALCULATION' };
  var LEDGER_TOL = 1e-6;
  var PRODUCTION_TIMING_UNVERIFIED = 'TIMING_UNVERIFIED', PRODUCTION_TIMING_NONE = 'NO_NEW_PRODUCTION';   // R12 §5 (KMCALC.PRODUCTION_TIMING values)

  // ---- S5-R4 (Slice A): DERIVED recommendation ACTION + evidence-backed REASON TOKENS ---------------------
  // Both are DESCRIPTIVE. They read values this module already produced and values already stored on the gap
  // row; they compute no quantity, touch no total, and are never persisted (D-S5-2 / D-S5-4).
  var ACTION = { REALLOCATE: 'REALLOCATE', NEW_ORDER: 'NEW_ORDER',
    REALLOCATE_AND_NEW_ORDER: 'REALLOCATE_AND_NEW_ORDER',   // D-S5-9
    NO_ACTION: 'NO_ACTION', MANUAL_REVIEW: 'MANUAL_REVIEW' };

  // D-S5-9, RESOLVED. The live §41 allocator has a first-class outcome SURPLUS_REALLOCATION_PARTIAL — a
  // receiver that took surplus IN and is STILL short (measured: in 30, remaining 70). S5-R4 withheld the
  // action rather than silently pick a primary; the operator's ruling is that BOTH are true and both are
  // named, so the enum gains REALLOCATE_AND_NEW_ORDER.
  //
  // IT NAMES TWO ACTIONS, IT DOES NOT MERGE THEIR QUANTITIES. There is deliberately no combined qty field:
  // the reallocation quantity stays the §41 snapshot and the order quantity stays KMREC's executable-plan
  // total. Adding them would invent a number no owner produces — and they are not even the same kind of
  // thing, one being supply already assigned and the other supply that must be bought.
  var ACTION_UNAVAILABLE_MULTIPLICITY = null;   // retired with D-S5-9; kept as a name so nothing reads a stale string

  // FROZEN CLOSED SET, in FROZEN DECLARATION ORDER (S5-R3 §46). Emitted order is this array's order — never
  // object-key insertion accident, which is not a guarantee JS makes for a caller to rely on.
  var REASON_TOKENS = ['FACTORY_SUPPLY_APPLIED', 'FACTORY_SURPLUS_REALLOCATION_APPLIED', 'RESIDUAL_SHORTAGE',
    'NEW_ORDER_REQUIRED', 'NO_ACTION_REQUIRED', 'MANUAL_REVIEW_REQUIRED', 'FORWARD_VISIBILITY_ONLY'];

  function str(v) { return String(v === undefined || v === null ? '' : v).trim(); }
  // MISSING vs ZERO: '' / null / undefined → null (never coerced to 0); a finite value (incl. 0) → that value.
  function num(v) { if (v === '' || v === null || v === undefined) return null; var n = Number(v); return isFinite(n) ? n : null; }
  function isActionableQty(v) { return typeof v === 'number' && isFinite(v) && v > 0; }
  // valid(gap): a finite stored gap contributes its value; MISSING/non-finite contributes 0 to the raw sum (never NaN).
  function validGap(v) { return (typeof v === 'number' && isFinite(v)) ? v : 0; }

  // R10 P0#2: KMREC does NO carton math. Cartonization has ONE owner (KMCALC.calculateSuggestedOrderQty), applied
  // per tier upstream (42_) to the remaining NEW production; the stored tN_suggested_qty is that result. Summing
  // the stored per-tier values is not a second rounding — nothing is rounded here at all.
  // Units-per-carton for the row: explicit opts.unitsPerCarton → opts.unitsPerCartonBySku[sku] → row.units_per_carton.
  // sku_details is the single UPC authority; both the manual page and the automatic generator supply the SAME value.
  function upcFor_(row, opts) {
    var cands = [opts && opts.unitsPerCarton,
      (opts && opts.unitsPerCartonBySku) ? opts.unitsPerCartonBySku[str(row && row.sku)] : undefined,
      row && row.units_per_carton];
    for (var i = 0; i < cands.length; i++) { var n = num(cands[i]); if (n !== null && n > 0) return n; }
    return null;
  }
  // R11 — the ONE reader of the merged-production ledger on a stored order_planning_gap row (KMREC summary AND the 47_ draft
  // writer call it). It validates, it does not calculate: basis marker, every T1..T4 need/batch/use/carry present and >= 0,
  // use = need, carry_out = carry_in + batch − use (carry_in of T1 = 0), batch a whole number of production cartons.
  // Returns { ok, reason, basis, unitsPerCarton, tiers:[{tier, needQty, batchQty, useQty, carryInQty, carryOutQty}], totalBatchT1T3 }.
  function readProductionLedger(row) {
    var out = { ok: false, reason: null, basis: str(row && row.production_basis) || null, unitsPerCarton: null, tiers: null, totalBatchT1T3: null };
    if (!row || out.basis !== PRODUCTION_BASIS_V1) { out.reason = LEDGER_REASON.BASIS_UNAVAILABLE; return out; }
    var u = num(row.production_units_per_carton);
    if (u === null || u < 1 || Math.floor(u) !== u) { out.reason = LEDGER_REASON.VALUE_MISSING; return out; }
    var carry = 0, total = 0, tiers = [];
    for (var i = 0; i < OP_TIERS.length; i++) {
      var lc = OP_TIERS[i].toLowerCase();
      var need = num(row[lc + '_new_production_need_qty']), batch = num(row[lc + '_suggested_qty']);
      var use = num(row[lc + '_period_use_qty']), cout = num(row[lc + '_carry_out_qty']);
      if (need === null || batch === null || use === null || cout === null || need < 0 || batch < 0 || use < 0 || cout < 0) { out.reason = LEDGER_REASON.VALUE_MISSING; return out; }
      if (Math.abs(use - need) > LEDGER_TOL || Math.abs(cout - (carry + batch - use)) > LEDGER_TOL) { out.reason = LEDGER_REASON.INCONSISTENT; return out; }
      if (Math.abs(batch / u - Math.round(batch / u)) > LEDGER_TOL) { out.reason = LEDGER_REASON.INCONSISTENT; return out; }   // a batch is whole cartons
      tiers.push({ tier: OP_TIERS[i], needQty: need, batchQty: batch, useQty: use, carryInQty: carry, carryOutQty: cout });
      if (i < OP_ACTIONABLE_TIERS.length) total += batch;
      carry = cout;
    }
    out.ok = true; out.unitsPerCarton = u; out.tiers = tiers; out.totalBatchT1T3 = total;
    return out;
  }

  function businessKey(row) { return [str(row.company), str(row.country), str(row.marketplace), str(row.sku)].join('||'); }
  // Source fingerprint (§6): a recommendation is valid ONLY against the exact gap calculation it was generated
  // from. When the stored calculated_at advances, the fingerprint changes → the old recommendation is stale.
  function fingerprint(product, row) { return [str(product), businessKey(row), str(row && row.calculated_at)].join('#'); }

  function baseDto(sourceType, row, opts) {
    opts = opts || {};
    return {
      recommendationId: sourceType + ':' + businessKey(row),
      product: sourceType,
      company: str(row.company), country: str(row.country), marketplace: str(row.marketplace), sku: str(row.sku),
      sourceType: sourceType,
      sourceCalculatedAt: str(row.calculated_at) || null,
      sourceCalculationDate: (sourceType === SOURCE_TYPE.INVENTORY) ? (str(row.calculation_date) || null) : null,
      sourceCalculationMonth: (sourceType === SOURCE_TYPE.ORDER_PLANNING) ? (str(row.calculation_month) || null) : null,
      sourceFingerprint: fingerprint(sourceType, row),
      status: STATUS.BLOCKED,
      primaryWindow: null, primaryMonth: null,
      gapQty: null, suggestedQty: null,
      tiers: null, windows: null,
      totalRecommendedQty: null, totalAuthority: null,
      reason: '', generatedAt: (opts.now != null ? String(opts.now) : null)
    };
  }
  function blocked(dto, row) {
    dto.status = STATUS.BLOCKED;
    // user-safe reason (raw internal codes stay in the stored note / diagnostics, not the decision surface)
    dto.reason = 'Recommendation unavailable — the latest calculation for this SKU is ' + (str(row.calculation_status) || 'not READY') + '.';
    return dto;
  }

  // INVENTORY (§3): choose the EARLIEST window with a non-zero stored suggested qty (D18→D90). Never the largest.
  function generateInventoryRecommendation(row, opts) {
    if (!row) return null;
    var dto = baseDto(SOURCE_TYPE.INVENTORY, row, opts);
    dto.windows = INV_WINDOWS.map(function (w) {
      var lc = w.toLowerCase();
      return { window: w, gapQty: num(row[lc + '_gap_qty']), suggestedQty: num(row[lc + '_suggested_qty']) };
    });
    if (str(row.calculation_status) !== 'READY') return blocked(dto, row);
    var chosen = null;
    for (var i = 0; i < dto.windows.length; i++) { if (isActionableQty(dto.windows[i].suggestedQty)) { chosen = dto.windows[i]; break; } }
    if (!chosen) { dto.status = STATUS.NO_ACTION; dto.reason = 'No action required — no materialized replenishment shortage.'; return dto; }
    dto.status = STATUS.READY;
    dto.primaryWindow = chosen.window;
    dto.gapQty = chosen.gapQty;
    dto.suggestedQty = chosen.suggestedQty;
    dto.reason = 'Earliest replenishment shortage requiring action (' + chosen.window + ').';
    return dto;
  }

  // ORDER PLANNING (§4): surface stored T1..T4 verbatim (display/trace) + the executable-plan total (R10 P0#2).
  // The public entry point wraps it and attaches the derived action/tokens afterwards, so the decoration
  // provably cannot alter a number it only ever reads.
  function buildOrderPlanningDto(row, opts) {
    if (!row) return null;
    var dto = baseDto(SOURCE_TYPE.ORDER_PLANNING, row, opts);
    var ledger = readProductionLedger(row);
    dto.tiers = OP_TIERS.map(function (t, ix) {
      var lc = t.toLowerCase(), L = ledger.ok ? ledger.tiers[ix] : null;   // R11: ledger fields only from a validated V1 row, never guessed
      return { tier: t, month: str(row[lc + '_month']) || null, gapQty: num(row[lc + '_gap_qty']), suggestedQty: num(row[lc + '_suggested_qty']),
        productionBatchQty: L ? L.batchQty : null, newProductionNeedQty: L ? L.needQty : null, periodUseQty: L ? L.useQty : null,
        carryInQty: L ? L.carryInQty : null, carryOutQty: L ? L.carryOutQty : null };
    });
    dto.productionBasis = ledger.basis;
    dto.productionLedgerAvailable = ledger.ok;
    dto.productionLedgerReason = ledger.ok ? null : ledger.reason;
    // R12 §5: the stored row carries no production-timing fact (lead time / timing columns are a proposal, not on the sheet), so
    // the AI Plan cannot say a batch arrives in time. Quantity is shown; timing is explicitly UNVERIFIED for every period whose
    // new-production use is > 0 (NO_NEW_PRODUCTION for none). Never inferred, never ON_TIME from a stored row today.
    dto.productionTiming = ledger.ok ? (function () {
      var tiers = ledger.tiers.map(function (t) { return t.useQty > 0 ? PRODUCTION_TIMING_UNVERIFIED : PRODUCTION_TIMING_NONE; });
      return { status: tiers.indexOf(PRODUCTION_TIMING_UNVERIFIED) >= 0 ? PRODUCTION_TIMING_UNVERIFIED : PRODUCTION_TIMING_NONE,
        reason: 'PRODUCTION_TIMING_NOT_PERSISTED', tiers: tiers };
    })() : { status: PRODUCTION_TIMING_UNVERIFIED, reason: ledger.reason || LEDGER_REASON.BASIS_UNAVAILABLE, tiers: null };
    dto.primaryMonth = dto.tiers[0].month;
    // Actionable-total authority (R10 P0#2). T4 is visibility-only → forwardVisibility, never in the total.
    dto.actionableTierCount = OP_ACTIONABLE_TIERS.length;   // 3 (T1–T3)
    dto.totalAuthority = ORDER_TOTAL_AUTHORITY;              // 'SUM_T1_T3_PRODUCTION_BATCH'
    dto.actionableGapQty = null;
    dto.executablePlanQty = null;   // Σ stored T1–T3 suggested (null = not READY / a tier unknown)
    dto.forwardVisibility = { t4Month: dto.tiers[3].month, t4GapQty: dto.tiers[3].gapQty, t4SuggestedQty: dto.tiers[3].suggestedQty };
    if (str(row.calculation_status) !== 'READY') return blocked(dto, row);   // actionableGapQty / totalRecommendedQty stay null
    // RAW platform gap over T1+T2+T3 — a LAYERED DISPLAY value (destination gap before overseas/factory offsets).
    // It is reported, never ordered. Missing gap contributes 0.
    dto.actionableGapQty = Math.max(0, validGap(dto.tiers[0].gapQty) + validGap(dto.tiers[1].gapQty) + validGap(dto.tiers[2].gapQty));
    // The EXECUTABLE plan: Σ stored T1..T3 suggested, verbatim — the same numbers 47_ writes as recommended_qty.
    // A blank / non-finite / negative tier is UNKNOWN (the writer refuses that row), never a partial sum.
    var executable = 0, tierMissing = false;
    for (var i = 0; i < OP_ACTIONABLE_TIERS.length; i++) {
      var s = dto.tiers[i].suggestedQty;
      if (typeof s !== 'number' || !isFinite(s) || s < 0) { tierMissing = true; break; }
      executable += s;
    }
    if (tierMissing) {
      dto.status = STATUS.READY;   // READY source, unknown order side → the action layer says MANUAL_REVIEW
      dto.totalRecommendedQty = null;
      dto.totalUnavailableReason = ORDER_TOTAL_TIER_UNAVAILABLE;
      dto.reason = 'Order quantity unavailable — a T1–T3 suggested value is missing on the latest calculation.';
      return dto;
    }
    // R11: the stored values are an executable plan ONLY as a validated merged-production ledger. A legacy row (no basis) with
    // nothing to order is NO_ACTION either way; anything else that does not validate is MANUAL_REVIEW with no quantity.
    if (!ledger.ok && !(ledger.reason === LEDGER_REASON.BASIS_UNAVAILABLE && executable <= 0)) {
      dto.status = STATUS.READY;
      dto.totalRecommendedQty = null;
      dto.totalUnavailableReason = ledger.reason;
      dto.reason = (ledger.reason === LEDGER_REASON.BASIS_UNAVAILABLE)
        ? 'Order quantity unavailable — this calculation has no merged production batch plan; recalculate Order Planning.'
        : 'Order quantity unavailable — the stored production batch / use / carry values are incomplete or inconsistent.';
      return dto;
    }
    dto.executablePlanQty = executable;
    if (executable <= 0) {
      dto.status = STATUS.NO_ACTION;
      dto.totalRecommendedQty = 0;   // nothing to produce in T1–T3 (incl. a platform gap fully covered by overseas/factory supply)
      dto.reason = (dto.actionableGapQty > 0)
        ? 'No new order — the T1–T3 platform gap is covered by existing overseas / factory supply.'
        : isActionableQty(dto.tiers[3].gapQty)
          ? 'No action now — order need appears only in T4 (forward visibility, not automatically actionable).'
          : 'No action required — no materialized order need across the actionable tiers (T1–T3).';
      return dto;
    }
    dto.status = STATUS.READY;
    // UPC missing → total null: the draft writer cannot persist without the canonical UPC, so the summary must not
    // promise a quantity the writer will refuse.
    var upcNow = upcFor_(row, opts);
    if (upcNow !== null && upcNow !== ledger.unitsPerCarton) {   // R11: batches were rounded to another carton size → refuse, like the writer
      dto.executablePlanQty = null;
      dto.totalRecommendedQty = null;
      dto.totalUnavailableReason = LEDGER_REASON.UPC_CHANGED;
      dto.reason = 'Order quantity unavailable — units per carton changed since the calculation; recalculate Order Planning.';
      return dto;
    }
    if (upcNow !== null) {
      dto.totalRecommendedQty = executable;
    } else {
      dto.totalRecommendedQty = null;
      dto.totalUnavailableReason = ORDER_TOTAL_UPC_UNAVAILABLE;
    }
    dto.reason = 'New production across T1–T3 — the total is the sum of the merged production batches the draft will carry (T4 is forward visibility).';
    return dto;
  }

  // factory_supply_used — the 43_ identity MAX(0, initial - out + in) over three STORED columns. Every operand
  // must be present: a MISSING snapshot is not a zero, so an incomplete row yields null and its token is absent.
  function factorySupplyUsed(row) {
    var init = num(row && row.factory_available_qty_snapshot);
    var outQ = num(row && row.reallocation_out_qty_snapshot);
    var inQ = num(row && row.reallocation_in_qty_snapshot);
    if (init === null || outQ === null || inQ === null) return null;
    return Math.max(0, init - outQ + inQ);
  }
  // Reallocated-IN is the §41 intra-company surplus transferred to this receiver. It does NOT prove a
  // cross-company movement (43_ groups §41 by company||sku), which is why the token took the live transfer's
  // own word, FACTORY_SURPLUS_REALLOCATION, rather than the name an earlier spec assumed.
  function reallocatedInQty(row) { return num(row && row.reallocation_in_qty_snapshot); }

  // PURE. (row, dto) in, a small plain object out. No clock, no RNG, no I/O, no mutation of either argument,
  // and no arithmetic that could feed a quantity.
  function deriveRecommendationAction(row, dto) {
    if (!row || !dto) return null;
    if (dto.status === STATUS.BLOCKED) return { action: ACTION.MANUAL_REVIEW, unavailableReason: null };

    // HAS_REALLOCATION is a statement about EVIDENCE, not about the world. A MISSING snapshot is not a zero
    // and is never read as one: it means §41 recorded nothing for this receiver, so the action simply does
    // not claim a reallocation. Absence removes a claim; it does not create an ambiguity, because the order
    // side is decided by fields that are present.
    var inQ = reallocatedInQty(row);
    var hasReallocation = (inQ !== null && inQ > 0);

    // HAS_NEW_ORDER must be KNOWN, not merely not-positive. totalRecommendedQty is null when units-per-carton
    // could not be resolved — that is UNKNOWN, and 'REALLOCATE' would be asserting no order is needed. A row
    // whose order side cannot be read is MANUAL_REVIEW whatever its reallocation says.
    var total = dto.totalRecommendedQty;
    if (total === null || typeof total !== 'number' || !isFinite(total)) {
      return { action: ACTION.MANUAL_REVIEW, unavailableReason: null };
    }
    var hasNewOrder = total > 0;

    if (hasReallocation && hasNewOrder) return { action: ACTION.REALLOCATE_AND_NEW_ORDER, unavailableReason: null };
    if (hasReallocation) return { action: ACTION.REALLOCATE, unavailableReason: null };
    if (hasNewOrder) return { action: ACTION.NEW_ORDER, unavailableReason: null };

    // Neither: only NO_ACTION if the row is canonically non-actionable. KMREC decides that, not this
    // function — a READY row with nothing to order that KMREC did NOT call NO_ACTION is contradictory, and
    // fails CLOSED rather than reporting 'nothing to do' for a row nobody can explain.
    if (dto.status === STATUS.NO_ACTION) return { action: ACTION.NO_ACTION, unavailableReason: null };
    return { action: ACTION.MANUAL_REVIEW, unavailableReason: null };
  }

  // Evidence, not verdict. Tokens are emitted from the numbers that support them and are therefore safe even
  // where the single-label action is withheld — a contended row still explains itself completely.
  function deriveReasonTokens(row, dto) {
    if (!row || !dto) return [];
    var on = {};
    var fsu = factorySupplyUsed(row);
    if (fsu !== null && fsu > 0) on.FACTORY_SUPPLY_APPLIED = 1;
    var inQ = reallocatedInQty(row);
    if (inQ !== null && inQ > 0) on.FACTORY_SURPLUS_REALLOCATION_APPLIED = 1;
    if (dto.status === STATUS.BLOCKED) {
      on.MANUAL_REVIEW_REQUIRED = 1;                         // no gap-derived token: the numbers are not READY
    } else {
      // R10 P0#2: RESIDUAL_SHORTAGE is "a residual remained AFTER all coverage" (S5 §22) — the executable plan,
      // not the raw platform gap (which still includes demand overseas/factory supply already covers).
      var exec = dto.executablePlanQty;
      if (typeof exec === 'number' && isFinite(exec) && exec > 0) on.RESIDUAL_SHORTAGE = 1;
      if (typeof dto.totalRecommendedQty === 'number' && dto.totalRecommendedQty > 0) on.NEW_ORDER_REQUIRED = 1;
      if (dto.totalRecommendedQty === null) on.MANUAL_REVIEW_REQUIRED = 1;
      if (dto.status === STATUS.NO_ACTION) {
        // NO_ACTION_REQUIRED means NOTHING is required, so it may not sit beside a reallocation. Before
        // D-S5-9 a reallocating row carried no action at all and the clash was invisible; now that such a
        // row is REALLOCATE, emitting 'no action required' next to it would assert more than the evidence
        // supports — the exact fault D-S5-7 exists to prevent. The order side alone is RESIDUAL_SHORTAGE's
        // and NEW_ORDER_REQUIRED's to describe.
        if (!(inQ !== null && inQ > 0)) on.NO_ACTION_REQUIRED = 1;
        var t4 = dto.forwardVisibility ? num(dto.forwardVisibility.t4GapQty) : null;
        if (t4 !== null && t4 > 0) on.FORWARD_VISIBILITY_ONLY = 1;   // need exists, just not in an actionable tier
      }
    }
    return REASON_TOKENS.filter(function (t) { return on[t] === 1; });   // frozen declaration order
  }

  // ADDITIVE decoration. Every existing field is left exactly as the generator produced it; this only ATTACHES.
  // Applied inside the owner so that every caller — manual button and scheduled job alike — receives the same
  // derivation, and no caller is ever tempted to derive its own.
  function decorateDecision(row, dto) {
    if (!dto) return dto;
    var d = deriveRecommendationAction(row, dto);
    dto.recommendationAction = d ? d.action : null;
    dto.recommendationActionUnavailableReason = d ? d.unavailableReason : null;
    dto.reasonTokens = deriveReasonTokens(row, dto);
    return dto;
  }

  function generateOrderPlanningRecommendation(row, opts) {
    return decorateDecision(row, buildOrderPlanningDto(row, opts));
  }

  // Shared dispatch used by BOTH the manual AI Plan button and the automatic backend generator (one owner).
  function generateForRow(product, row, opts) {
    var p = str(product).toUpperCase();
    if (p === SOURCE_TYPE.INVENTORY || p === 'INVENTORY') return generateInventoryRecommendation(row, opts);
    if (p === SOURCE_TYPE.ORDER_PLANNING || p === 'ORDER_PLANNING') return generateOrderPlanningRecommendation(row, opts);
    return null;
  }
  // Generate over a set of materialized gap rows → { recommendations:[...], summary:{counts} }. Deterministic.
  function generateBatch(product, rows, opts) {
    var out = [], ready = 0, noAction = 0, blockedN = 0;
    (rows || []).forEach(function (r) {
      var dto = generateForRow(product, r, opts);
      if (!dto) return;
      out.push(dto);
      if (dto.status === STATUS.READY) ready++;
      else if (dto.status === STATUS.NO_ACTION) noAction++;
      else blockedN++;
    });
    return { recommendations: out, summary: { product: str(product), total: out.length, ready: ready, noAction: noAction, blocked: blockedN } };
  }

  // Staleness (§6): a DTO is stale against the LATEST gap row when the source_calculated_at fingerprint differs.
  function isStale(dto, latestRow) {
    if (!dto || !latestRow) return false;
    return String(dto.sourceFingerprint) !== fingerprint(dto.sourceType, latestRow);
  }

  return {
    SOURCE_TYPE: SOURCE_TYPE, STATUS: STATUS, INV_WINDOWS: INV_WINDOWS.slice(), OP_TIERS: OP_TIERS.slice(),
    OP_ACTIONABLE_TIERS: OP_ACTIONABLE_TIERS.slice(),
    ORDER_TOTAL_AUTHORITY: ORDER_TOTAL_AUTHORITY, ORDER_TOTAL_UPC_UNAVAILABLE: ORDER_TOTAL_UPC_UNAVAILABLE, ORDER_TOTAL_TIER_UNAVAILABLE: ORDER_TOTAL_TIER_UNAVAILABLE,
    fingerprint: fingerprint,
    PRODUCTION_BASIS_V1: PRODUCTION_BASIS_V1, LEDGER_REASON: LEDGER_REASON, readProductionLedger: readProductionLedger,
    generateInventoryRecommendation: generateInventoryRecommendation,
    generateOrderPlanningRecommendation: generateOrderPlanningRecommendation,
    generateForRow: generateForRow, generateBatch: generateBatch, isStale: isStale,
    ACTION: ACTION, REASON_TOKENS: REASON_TOKENS.slice(),
    ACTION_UNAVAILABLE_MULTIPLICITY: ACTION_UNAVAILABLE_MULTIPLICITY,   // null since D-S5-9
    factorySupplyUsed: factorySupplyUsed,
    deriveRecommendationAction: deriveRecommendationAction, deriveReasonTokens: deriveReasonTokens,
    VERSION: 'kmrec-r12-production-timing-1'
  };
});
