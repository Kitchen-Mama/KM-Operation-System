// Kitchen Mama Operation System — Request Order Allocation Draft V2 (FLATTEN) — MONTHLY_ORDER persistence SHAPE ADAPTER (F1-7N-FA-3C-DRAFT-MODEL-R2b-2).
// -----------------------------------------------------------------------------
// PURE / DETERMINISTIC MONTHLY_ORDER flat-persistence SHAPE ADAPTER. It realizes the frozen coexistence contract
// (docs/planning/REQUEST_ORDER_ALLOCATION_DRAFT_V2_FLATTEN_DESIGN_FREEZE.md §17–18): MONTHLY_ORDER persists ONE flat
// 53-column request_order_allocation_drafts row (NO child lines) while WEEKLY_SHIPPING keeps the existing line engine.
//
// This module is a SHAPE ADAPTER, NOT a parallel governance engine. It REUSES the shared governance primitives from
// the canonical repository (KMPR): the optimistic-concurrency token {draft_version,userEditFingerprint} and its
// FNV-1a fingerprint, and the exact 16-column recommendation_calculation_runs journal row shape. It DELEGATES every
// business/shape/lifecycle decision to KMRDV2 (the frozen flat-draft authority: YYYY-MM normalization, deterministic
// RD identity, natural scope key, non-actionable gate, flat row projection, header-status derivation, REUSE/REFRESH/
// REGENERATE, terminal + user-edit protection, Send-Request explosion). It owns NO carton/recommendation/§41 formula,
// NO Sheets/LockService/Date.now/Math.random/locale (the caller injects now/actor + a locked apply); input never
// mutated. It NEVER reads or writes request_order_allocation_draft_lines and NEVER touches any WEEKLY table.
//
// The flat fingerprint is taken over the three per-tier decision tuples (tN_order_qty, tN_user_edited) — the flat
// analogue of the line engine's (lineKey,userQty,userEdited) tuples — so concurrency protection is preserved without
// weakening it and WEEKLY's fingerprint semantics are entirely unchanged (WEEKLY never calls this module).

(function (root, factory) {
  'use strict';
  var req = (typeof require !== 'undefined') ? require : null;
  var api = factory(
    req ? req('./supply-planning-request-draft-v2.js') : (root.KMRDV2 || (root.KM && root.KM.requestDraftV2)),
    req ? req('./supply-planning-persistence-repository.js') : (root.KMPR || (root.KM && root.KM.persistenceRepository))
  );
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; }
  if (typeof window !== 'undefined') { window.KM = window.KM || {}; window.KM.requestDraftV2Persistence = api; }
})(this, function (KMRDV2, KMPR) {
  'use strict';

  function isObj(x) { return x && typeof x === 'object' && !Array.isArray(x); }
  function aType(c, m) { if (!c) throw new TypeError(m); }
  function str(v) { return String(v === undefined || v === null ? '' : v).trim(); }
  function num(v) { var n = Number(v); return (typeof n === 'number' && isFinite(n)) ? n : null; }
  function nn(v) { var n = num(v); return (n !== null && n > 0) ? n : 0; }

  var RECOMMENDATION_TYPE = 'MONTHLY_ORDER';
  var HEADER_TABLE = 'request_order_allocation_drafts';
  var TIERS = ['T1', 'T2', 'T3'];
  var SCOPE_FIELDS = ['company', 'country', 'marketplace', 'sku', 'draft_purpose'];
  // A flat header is the ACTIVE workspace while it can still change (never once fully submitted/cancelled).
  var ACTIVE_FLAT_STATUSES = { draft: 1, partially_submitted: 1, site_confirmed: 1 };
  var SUBMITTED_FLAT_STATUS = 'submitted';

  // F1-7N-FB-4E-R4B-R1 §2 - THE READER AND ITS OWN DTO DISAGREED ABOUT WHAT A BLANK CELL MEANS.
  //
  // flatReadbackDto has always defaulted a blank `status` to 'draft' and a blank `draft_purpose' to 'regular'.
  // The FILTER did not: ACTIVE_FLAT_STATUSES[''] is undefined, and scopeMatches_ compared a literal '' against
  // the query's 'regular'. So a row the DTO would happily describe as an active regular draft was invisible to
  // the very function whose job is to find it - the row exists in the table and never reaches the page.
  //
  // The writer settles which side is wrong. projectFlatDraftRow writes `draft_purpose = str(...) || 'regular'`
  // and the R4C migration normalizes a blank purpose to 'regular' before staging. Blank IS regular, everywhere
  // in this module except the one place that filtered on it. Same for status: 'draft' is the DTO's own default.
  //
  // So the defaults are hoisted into ONE function used by the filter, the DTO and the persistence loader. This
  // is not a loosened filter: 'submitted' and 'cancelled' are still excluded, exactly as before. It removes an
  // incoherence, and normalizedCount makes the rescued rows countable rather than a silent behaviour change.
  function withFlatDefaults_(o) {
    if (!isObj(o)) return o;
    var st = str(o.status), dp = str(o.draft_purpose);
    if (st !== '' && dp !== '') return o;                     // the overwhelmingly common case - untouched
    var c = {}; for (var k in o) { if (Object.prototype.hasOwnProperty.call(o, k)) c[k] = o[k]; }
    if (st === '') c.status = 'draft';
    if (dp === '') c.draft_purpose = 'regular';
    return c;
  }
  function neededFlatDefaults_(o) { return isObj(o) && (str(o.status) === '' || str(o.draft_purpose) === ''); }

  // ---- schema authority: derived from KMRDV2.V2_HEADERS (no hand-maintained 53-col copy → cannot drift) ---------
  // The MONTHLY_ORDER V2 authorized-table set is EXACTLY the flat drafts table + the shared run journal. It
  // explicitly EXCLUDES request_order_allocation_draft_lines and BOTH shipping tables (a stale/missing legacy line
  // schema or a stale shipping schema must never gate MONTHLY V2). A drift test pins expectedHeaders===V2_HEADERS.
  function v2TableSpecs() {
    return [
      { sheetName: HEADER_TABLE, expectedHeaders: KMRDV2.V2_HEADERS.slice(), required: true, extraColumnsPolicy: 'ALLOW' },
      { sheetName: KMPR.RUN_JOURNAL_TABLE, expectedHeaders: KMPR.RUN_JOURNAL_HEADERS.slice(), required: true, extraColumnsPolicy: 'ALLOW' }
    ];
  }
  function v2ExpectedHeaderCount() { return KMRDV2.V2_HEADERS.length; }

  // ---- shared-token reuse: flat fingerprint over the per-tier decision tuples (tN_order_qty, tN_user_edited) -----
  function tierTuples(row) {
    row = row || {};
    return TIERS.map(function (t) {
      var p = t.toLowerCase() + '_';
      return { lineKey: t, userQty: row[p + 'order_qty'], userEdited: row[p + 'user_edited'] };
    });
  }
  // expected token guards against the CURRENTLY persisted state: existing row's version + its tier fingerprint
  // (empty tuple set when the draft does not yet exist — mirrors the line engine's INSERT case).
  function expectedTokenForExisting(existingRow, newVersionIfInsert) {
    if (existingRow) return KMPR.computeExpectedToken(existingRow.draft_version, tierTuples(existingRow));
    return KMPR.computeExpectedToken(newVersionIfInsert, []);
  }

  // ---- MONTHLY fact-line → KMRDV2 tiers input (the gap facts carry request_bucket T1/T2/T3 rows) ----------------
  function tiersFromFactLines(lines) {
    var tiers = {}, upc = null;
    (lines || []).forEach(function (l) {
      var b = str(l.request_bucket || l.requestBucket).toUpperCase();
      if (TIERS.indexOf(b) === -1) return;   // T4 / unknown buckets are never persisted in the flat model
      var rec = (l.recommendedQty !== undefined) ? l.recommendedQty : l.recommended_qty;
      tiers[b] = { month: str(l.request_month || l.requestMonth), recommendedQty: nn(rec) };
      var u = num((l.snapshotRow && l.snapshotRow.units_per_carton) !== undefined ? l.snapshotRow.units_per_carton : (l.units_per_carton !== undefined ? l.units_per_carton : l.unitsPerCarton));
      if (u !== null && upc === null) upc = u;
    });
    return { tiers: tiers, unitsPerCarton: upc };
  }

  // ---- active-draft resolution over the FLAT header table (CREATE / REUSE / BLOCKED_CONFLICT) ------------------
  // A scope field is compared ONLY when the query supplies a non-blank value (so a scope-level readback that omits
  // sku/draft_purpose matches every active row for the company/country/marketplace). R5A-P0: cycle is likewise
  // compared ONLY when a non-blank cycle is supplied — a scope-level READBACK with no cycle returns all active rows
  // for the scope (parity with the legacy line-join readback, which filtered by cycle only when present). The WRITE
  // path (loadActiveFlat / generation) always supplies a normalized non-blank cycle, so its exact-match is unchanged.
  // F1-7N-FB-4E-R4B-R2 §3 - A BLANK BUSINESS SCOPE IS NOT A WILDCARD, AND IT IS NOT AN EMPTY IDENTITY EITHER.
  //
  // Every field here was optional: a blank query value meant "do not filter on it". For `sku` and `draft_purpose`
  // that is the intended and used semantic (a scope-level readback asks for all SKUs). For the three SITE fields
  // it silently turned a scope-less query into a whole-table one - a blank {company,country,marketplace} matched
  // all 46 rows of a two-company fixture. Nothing in this module prevented that; only the handler's own guard
  // did, one layer up, which means the rule lived somewhere other than where the matching happens.
  //
  // The site is now REQUIRED. A blank company / country / marketplace matches NOTHING, so the failure mode of a
  // scope-less read is an empty result a caller must handle, never a whole-table response it might not notice.
  var REQUIRED_SITE_FIELDS = ['company', 'country', 'marketplace'];
  function scopeMatches_(row, scope, cycle) {
    var c = str(cycle);
    if (c !== '' && str(row.planning_cycle) !== c) return false;
    for (var s = 0; s < REQUIRED_SITE_FIELDS.length; s++) {
      var sf = REQUIRED_SITE_FIELDS[s], sq = str(scope[sf]);
      if (sq === '') return false;                       // blank site field -> matches nothing (never everything)
      if (str(row[sf]) !== sq) return false;
    }
    for (var i = 0; i < SCOPE_FIELDS.length; i++) {
      var f = SCOPE_FIELDS[i], q = str(scope[f]);
      if (REQUIRED_SITE_FIELDS.indexOf(f) !== -1) continue;   // already decided, and decided strictly
      if (q !== '' && str(row[f]) !== q) return false;        // sku / draft_purpose keep the optional semantic
    }
    return true;
  }
  // Is this a usable business scope at all? Exported so a caller can refuse BEFORE reading rather than discover
  // it from an empty result.
  function isConcreteScope(scope) {
    for (var i = 0; i < REQUIRED_SITE_FIELDS.length; i++) { if (str((scope || {})[REQUIRED_SITE_FIELDS[i]]) === '') return false; }
    return true;
  }
  function loadActiveFlat(sheetSet, query) {
    aType(isObj(query) && isObj(query.businessScope), 'loadActiveFlat: query.businessScope required');
    var cycle = KMRDV2.normalizePlanningCycleMonthly(query.planningCycle);
    var t = sheetSet[HEADER_TABLE]; aType(t && Array.isArray(t.headers) && Array.isArray(t.rows), 'loadActiveFlat: missing ' + HEADER_TABLE);
    var scope = query.businessScope;
    var scopeKey = KMPR.buildBusinessScopeKey(RECOMMENDATION_TYPE, {
      planning_cycle: cycle, company: str(scope.company), country: str(scope.country),
      marketplace: str(scope.marketplace), draft_purpose: str(scope.draft_purpose), sku: str(scope.sku)
    });
    var matches = t.rows.map(function (r) { return withFlatDefaults_(rowObj_(t.headers, r)); }).filter(function (o) {
      return ACTIVE_FLAT_STATUSES[str(o.status)] === 1 && scopeMatches_(o, scope, cycle);
    });
    if (matches.length === 0) return { status: 'CREATE', activeKey: RECOMMENDATION_TYPE + '::' + scopeKey, draftId: null, businessScopeKey: scopeKey };
    if (matches.length === 1) return { status: 'REUSE', activeKey: RECOMMENDATION_TYPE + '::' + scopeKey, draftId: str(matches[0].request_allocation_draft_id), draft: matches[0], businessScopeKey: scopeKey };
    return { status: 'BLOCKED_CONFLICT', activeKey: RECOMMENDATION_TYPE + '::' + scopeKey, matchCount: matches.length, businessScopeKey: scopeKey };
  }

  // ---- plan: decide op + project the next flat row (delegating shape/lifecycle entirely to KMRDV2) -------------
  // input = { existingRow|null, scope, planningCycle, tiers|factLines, unitsPerCarton, provenance,
  //           generationType, mode, action?, confirmRegenerateOverUserEdits, actor, now, businessScopeKey }
  // mode: 'ai_plan' (AI; non-actionable CREATE is gated) | 'manual' (all-zero CREATE allowed)
  // action (existing draft): 'reuse' | 'refresh' | 'regenerate' (default 'refresh')
  function planFlat(input) {
    aType(isObj(input) && isObj(input.scope), 'planFlat: scope required');
    var cycle = KMRDV2.normalizePlanningCycleMonthly(input.planningCycle);
    var manual = input.mode === 'manual';
    var factTiers = input.tiers ? { tiers: input.tiers, unitsPerCarton: input.unitsPerCarton } : tiersFromFactLines(input.factLines);
    var tiers = factTiers.tiers;
    var upc = (input.unitsPerCarton !== undefined && input.unitsPerCarton !== null) ? input.unitsPerCarton : factTiers.unitsPerCarton;
    var existing = input.existingRow || null;

    var row, op, action;
    if (!existing) {
      action = 'create'; op = 'INSERT';
      row = KMRDV2.projectFlatDraftRow({
        scope: input.scope, planningCycle: cycle, tiers: tiers, unitsPerCarton: upc,
        provenance: input.provenance || {}, generationType: input.generationType || (manual ? 'manual' : 'ai_plan'),
        draftVersion: 1, actor: input.actor, now: input.now
      });
      // Non-actionable gate: AI never creates an all-zero draft; manual may.
      var gate = KMRDV2.nonActionableGate(row, { manual: manual });
      if (!gate.persist) return { persist: false, reason: gate.reason, action: action, op: op, draftId: row.request_allocation_draft_id };
    } else {
      action = str(input.action).toLowerCase() || 'refresh';
      op = 'UPDATE';
      if (action === 'reuse') { row = KMRDV2.reuse(existing); }
      else if (action === 'regenerate') { row = KMRDV2.regenerate(existing, tiers, { confirmRegenerateOverUserEdits: input.confirmRegenerateOverUserEdits === true }, input.now); }
      else { action = 'refresh'; row = KMRDV2.refresh(existing, tiers, input.now); }
      // provenance refresh on the flat row (never re-mints identity; created_at preserved by KMRDV2)
      if (isObj(input.provenance)) {
        if (str(input.provenance.calculationRunId)) row.calculation_run_id = str(input.provenance.calculationRunId);
        if (str(input.provenance.formulaVersion)) row.formula_version = str(input.provenance.formulaVersion);
        if (str(input.provenance.calculatedAt)) row.calculated_at = str(input.provenance.calculatedAt);
        if (str(input.provenance.sourceDataAsOf)) row.source_data_as_of = str(input.provenance.sourceDataAsOf);
      }
      row.updated_by = str(input.actor) || row.updated_by;
    }

    var draftVersion = (num(row.draft_version) !== null) ? num(row.draft_version) : 1;
    var expectedToken = expectedTokenForExisting(existing, draftVersion);
    var calcRunId = str((input.provenance && input.provenance.calculationRunId) || row.calculation_run_id) || ('RUN::' + row.request_allocation_draft_id + '::v' + draftVersion);
    row.calculation_run_id = calcRunId;
    return {
      persist: true, recommendationType: RECOMMENDATION_TYPE, action: action, op: op,
      draftId: row.request_allocation_draft_id, draftVersion: draftVersion,
      calculationRunId: calcRunId, expectedToken: expectedToken, row: row,
      runMeta: {
        planning_cycle: cycle, business_scope_key: input.businessScopeKey || '',
        formulaVersion: str(row.formula_version), sourceDataAsOf: str(row.source_data_as_of)
      }
    };
  }

  // ---- S5-R6 §15 — the PURE operator-decision → write-plan gate --------------------------------------------
  // Recommendation DTO + operator decision + current draft state -> a persistence plan, produced WITHOUT
  // executing anything. It answers exactly one question — may this operator decision become a write, and with
  // which input — and then hands that input to `planFlat`, which remains the ONE planner. It performs no DB
  // access, no allocation, no cartonization and no recommendation derivation: `recommendationAction` arrives
  // as a VALUE the caller read from KMREC, and `recommendationStale` as a boolean the caller obtained from
  // KMREC.isStale, so neither authority is duplicated here.
  //
  // WHAT IT DELIBERATELY DOES NOT DO (S5-R6 §4/§8/§11):
  //   · the action is never written into the plan — it describes a recommendation, it is not draft lifecycle;
  //   · no reallocation quantity is read, carried or merged — the flat draft has no column for one, and the
  //     §41 reallocation is already persisted by its own owner in order_planning_gap;
  //   · quantities come only from the caller-supplied gap facts, exactly as the live generation path supplies
  //     them. KMREC.totalRecommendedQty (cartonize the raw T1–T3 sum ONCE) is a DISPLAY total and is NOT a
  //     write source — it does not equal Σ tN_suggested_qty, and writing it would create a second authority;
  //   · `confirmRegenerateOverUserEdits` is never synthesized, so an operator edit survives by default.
  var DECISION_REFUSAL = {
    RECOMMENDATION_UNAVAILABLE: 'RECOMMENDATION_UNAVAILABLE',   // absent/unknown action — missing is not NO_ACTION
    RECOMMENDATION_STALE: 'RECOMMENDATION_STALE',               // §10 — refuse; never silently upgrade to newer values
    ACTION_AUTHORIZES_NO_ORDER: 'ACTION_AUTHORIZES_NO_ORDER',   // §7 — REALLOCATE / NO_ACTION / MANUAL_REVIEW
    OPERATOR_AUTHORIZATION_REQUIRED: 'OPERATOR_AUTHORIZATION_REQUIRED'   // §2 — visible is not authorized
  };
  // The closed action set, partitioned by what it authorizes the ORDER write path to do. Every member of the
  // KMREC enum appears in exactly one half; an action in neither is unknown, and unknown refuses.
  var ORDER_AUTHORIZING_ACTIONS = { NEW_ORDER: 1, REALLOCATE_AND_NEW_ORDER: 1 };
  var NON_ORDER_AUTHORIZING_ACTIONS = { REALLOCATE: 1, NO_ACTION: 1, MANUAL_REVIEW: 1 };

  // S5-R7A §3 — THE ONE WRITE-ELIGIBILITY OWNER. Two callers ask this question: planOperatorDecision (the
  // operator-decision path) and generateMonthlyFlat (the live gap-backed generate path, reached by BOTH the
  // manual AI Plan job and the scheduled driver). They ask it HERE rather than each carrying its own switch,
  // because an eligibility rule spelled twice is a rule that can disagree with itself — and the two halves
  // would sit in different files, one of them a .gs the other cannot see.
  //
  // It is a property of the ACTION ALONE. It says nothing about who authorized the write or whether the
  // recommendation is current; those are separate questions with separate answers, asked by the caller that
  // knows them. Collapsing all three into one predicate is how a refusal ends up naming the wrong reason.
  function actionAuthorizesOrderWrite(action) {
    var a = str(action);
    if (a === '') return { eligible: false, reason: DECISION_REFUSAL.RECOMMENDATION_UNAVAILABLE, detail: 'ACTION_ABSENT' };
    if (ORDER_AUTHORIZING_ACTIONS[a] === 1) return { eligible: true, reason: null, detail: a };
    if (NON_ORDER_AUTHORIZING_ACTIONS[a] === 1) return { eligible: false, reason: DECISION_REFUSAL.ACTION_AUTHORIZES_NO_ORDER, detail: a };
    return { eligible: false, reason: DECISION_REFUSAL.RECOMMENDATION_UNAVAILABLE, detail: 'ACTION_NOT_IN_CLOSED_SET' };
  }

  // Refusal precedence is FROZEN and is not the order the gates happen to be written in: the refusal names the
  // substantive obstacle first (unknown → stale → the action authorizes nothing), and only then the missing
  // operator authorization. An operator who confirms a stale row is told the row is stale, not that they
  // failed to confirm. Every branch refuses, so the order changes the MESSAGE, never whether a write happens.
  function planOperatorDecision(input) {
    aType(isObj(input), 'planOperatorDecision: input object required');
    var action = str(input.recommendationAction);
    function refuse(reason, detail) {
      return { authorized: false, refusal: reason, detail: str(detail), recommendationAction: action || null,
        planInput: null, plan: null, reallocationQtyWritten: false, actionPersisted: false };
    }
    // S5-R7A: the unknown/unclassified half of the precedence is now the shared owner's answer, so this path
    // and the generate path cannot drift. Staleness is asked BETWEEN the two eligibility outcomes, which is
    // what keeps a stale row reported as stale rather than as an ineligible action.
    var elig = actionAuthorizesOrderWrite(action);
    if (!elig.eligible && elig.reason === DECISION_REFUSAL.RECOMMENDATION_UNAVAILABLE) return refuse(elig.reason, elig.detail);
    if (input.recommendationStale === true) return refuse(DECISION_REFUSAL.RECOMMENDATION_STALE, 'REFRESH_REQUIRED');
    if (!elig.eligible) return refuse(elig.reason, elig.detail);
    if (input.operatorConfirmed !== true) return refuse(DECISION_REFUSAL.OPERATOR_AUTHORIZATION_REQUIRED, '');

    // Authorized. The plan input is assembled field by field — never spread from `input` — so a caller cannot
    // smuggle an extra column (an action, a token, a reallocation qty) into the written row by adding a key.
    var planInput = {
      existingRow: input.existingRow || null,
      scope: input.scope, planningCycle: input.planningCycle,
      tiers: input.tiers, factLines: input.factLines,
      unitsPerCarton: input.unitsPerCarton,
      provenance: input.provenance || {},
      generationType: input.generationType,
      mode: input.mode, action: input.draftAction,
      confirmRegenerateOverUserEdits: input.confirmRegenerateOverUserEdits === true,
      actor: input.actor, now: input.now, businessScopeKey: input.businessScopeKey
    };
    return {
      authorized: true, refusal: null, detail: '', recommendationAction: action,
      planInput: planInput, plan: planFlat(planInput),
      reallocationQtyWritten: false, actionPersisted: false
    };
  }

  // ---- pure flat apply: token-guard → single-row upsert (NO child lines) → shared run-journal COMPLETED row -----
  function rowObj_(headers, row) { var o = {}; for (var i = 0; i < headers.length; i++) o[headers[i]] = row[i]; return o; }
  function objRow_(headers, obj) { return headers.map(function (h) { return obj[h] !== undefined ? obj[h] : ''; }); }
  function findByDraftId_(t, draftId) {
    var target = -1, dup = 0;
    for (var i = 0; i < t.rows.length; i++) { var o = rowObj_(t.headers, t.rows[i]); if (str(o.request_allocation_draft_id) === str(draftId)) { dup++; if (target === -1) target = i; } }
    return { target: target, dup: dup };
  }
  function applyFlat(sheetSet, plan, expectedToken, opts) {
    aType(isObj(plan) && plan.recommendationType === RECOMMENDATION_TYPE, 'applyFlat: MONTHLY_ORDER plan required');
    aType(isObj(plan.row) && str(plan.row.request_allocation_draft_id) !== '', 'applyFlat: plan.row with draft id required');
    opts = opts || {};
    var now = opts.now !== undefined ? opts.now : '', actor = opts.actor !== undefined ? opts.actor : '';
    var hT = sheetSet[HEADER_TABLE]; aType(hT && Array.isArray(hT.headers) && Array.isArray(hT.rows), 'applyFlat: missing ' + HEADER_TABLE);
    var rT = sheetSet[KMPR.RUN_JOURNAL_TABLE]; aType(rT && Array.isArray(rT.headers) && Array.isArray(rT.rows), 'applyFlat: missing ' + KMPR.RUN_JOURNAL_TABLE);

    // ---- token revalidation against the currently persisted flat row (no write on mismatch) ----
    var found = findByDraftId_(hT, plan.draftId);
    if (found.dup > 1) return { runStatus: 'FAILED', wrote: false, reason: 'DUPLICATE_HEADER' };
    var existing = found.target === -1 ? null : rowObj_(hT.headers, hT.rows[found.target]);
    var liveVersion = existing ? existing.draft_version : expectedToken.draft_version;
    var liveToken = { draft_version: liveVersion, userEditFingerprint: KMPR.buildUserEditFingerprint(existing ? tierTuples(existing) : []) };
    if (!KMPR.tokensMatch(liveToken, expectedToken)) {
      return { runStatus: 'CONFLICT', conflict: true, wrote: false, reason: 'TOKEN_MISMATCH', expected: expectedToken, live: liveToken };
    }

    // ---- single-row upsert (never a child-line write) ----
    var writeRow = objRow_(hT.headers, plan.row);
    var action;
    if (found.target === -1) { hT.rows.push(writeRow); action = 'INSERT'; }
    else { hT.rows[found.target] = writeRow; action = 'UPDATE'; }

    // ---- shared run journal: same 16-col recommendation_calculation_runs row shape as the line engine ----
    var prev = null, ri;
    for (ri = 0; ri < rT.rows.length; ri++) { var ro = rowObj_(rT.headers, rT.rows[ri]); if (str(ro.calculation_run_id) === str(plan.calculationRunId)) { prev = ro; break; } }
    var attempt = prev ? ((parseInt(prev.attempt_count, 10) || 1) + 1) : 1;
    var runRow = {
      calculation_run_id: plan.calculationRunId, recommendation_type: RECOMMENDATION_TYPE, draft_id: plan.draftId,
      planning_cycle: (plan.runMeta && plan.runMeta.planning_cycle) || '', business_scope_key: (plan.runMeta && plan.runMeta.business_scope_key) || '',
      draft_version: plan.draftVersion, run_status: 'COMPLETED', current_stage: 'COMPLETED',
      formula_version: (plan.runMeta && plan.runMeta.formulaVersion) || '', source_data_as_of: (plan.runMeta && plan.runMeta.sourceDataAsOf) || '',
      started_by: prev ? prev.started_by : actor, started_at: prev ? prev.started_at : now,
      completed_by: actor, completed_at: now, error_summary: '', attempt_count: attempt
    };
    if (ri < rT.rows.length && prev) rT.rows[ri] = objRow_(rT.headers, runRow); else rT.rows.push(objRow_(rT.headers, runRow));

    return { runStatus: 'COMPLETED', wrote: true, action: action, draftId: plan.draftId, draftVersion: plan.draftVersion, writtenTables: [HEADER_TABLE, KMPR.RUN_JOURNAL_TABLE] };
  }

  // ---- end-to-end driver mirroring KMPW.persistProductionRecommendation(command, deps) — governance stays shared -
  // deps = { loadActiveContext(query)->{status,draft|null}, computeFacts()->{ready,reason,tiers|lines,unitsPerCarton,provenance},
  //          lockedApply(plan, expectedToken, opts)->applyResult }   (the .gs injects LockService + keyed-delta write)
  // AZR-A: canonical calendar month of a tier month, or null (unknown never equals anything).
  var CANON_MONTH_ = /^\d{4}-(0[1-9]|1[0-2])$/;
  function calendarMonth_(deps, value) {
    var m;
    if (deps && typeof deps.normalizeMonth === 'function') {
      try { m = deps.normalizeMonth(value); } catch (e) { return null; }
    } else {
      m = str(value);
    }
    return (typeof m === 'string' && CANON_MONTH_.test(m)) ? m : null;
  }
  function generateMonthlyFlat(command, deps) {
    aType(isObj(command), 'generateMonthlyFlat: command required');
    aType(isObj(deps) && typeof deps.computeFacts === 'function' && typeof deps.lockedApply === 'function', 'generateMonthlyFlat: deps.computeFacts/lockedApply required');
    if (command.recommendationType !== RECOMMENDATION_TYPE) return { success: false, error: 'generateMonthlyFlat handles MONTHLY_ORDER only', stage: 'input' };
    var cycle;
    try { cycle = KMRDV2.normalizePlanningCycleMonthly(command.planningCycle); }
    catch (e) { return { success: false, error: (e && e.message) || 'INVALID_PLANNING_CYCLE', stage: 'input' }; }

    var rawScope = command.businessScope || {};
    var scope = { company: str(rawScope.company), country: str(rawScope.country), marketplace: str(rawScope.marketplace), sku: str(rawScope.sku), draft_purpose: str(rawScope.draft_purpose) || 'regular' };
    var query = { recommendationType: RECOMMENDATION_TYPE, planningCycle: cycle, businessScope: scope };
    var active = (typeof deps.loadActiveContext === 'function') ? deps.loadActiveContext(query) : { status: 'CREATE' };
    if (active && active.status === 'BLOCKED_CONFLICT') return { success: false, error: 'BLOCKED_CONFLICT', stage: 'active', matchCount: active.matchCount };

    var facts = deps.computeFacts();
    if (facts && facts.ready === false) return { success: false, error: facts.reason || 'FACTS_NOT_READY', stage: 'facts' };

    // S5-R7A §6 — THE ELIGIBILITY GUARD, ON THE LIVE PATH, BEFORE ANYTHING IS PLANNED.
    //
    // command.recommendation is the canonical KMREC verdict for THIS gap row, attached once by 47_
    // recGenBuildGapDraftBody_ — the single place that turns a stored gap row into this body, and the one
    // both the manual AI Plan job and the scheduled driver go through. The verdict is carried as a VALUE:
    // nothing here derives an action, a quantity or a fingerprint.
    //
    // A refusal returns the SAME non-writing shape the pre-existing NON_ACTIONABLE outcome already returns,
    // so 47_'s summarizer classifies it truthfully instead of reading it as a generation failure.
    //
    // WHY OPERATOR CONFIRMATION IS NOT REQUIRED HERE, and it is not an oversight: this path also serves the
    // SCHEDULED refresh (49_ -> 48_ -> here), which has no operator by design and predates S5. What it may
    // write is already confined - `refresh` skips any tier a user edited, and nothing on this path creates a
    // Request Order. Operator authorization is planOperatorDecision's question, on the decision path.
    var zeroRefresh = false;
    if (isObj(command.recommendation)) {
      var rec = command.recommendation;
      var e = actionAuthorizesOrderWrite(rec.action);
      if (!e.eligible && e.reason === DECISION_REFUSAL.RECOMMENDATION_UNAVAILABLE) {
        return { success: true, wrote: false, persisted: false, outcome: 'NOT_ELIGIBLE',
          reason: e.reason, detail: e.detail, recommendationAction: str(rec.action) || null };
      }
      if (rec.stale === true) {
        return { success: true, wrote: false, persisted: false, outcome: 'STALE_RECOMMENDATION',
          reason: DECISION_REFUSAL.RECOMMENDATION_STALE, detail: 'REFRESH_REQUIRED', recommendationAction: str(rec.action) };
      }
      // NO_ACTION may retire an existing suggestion, never create an order or erase a manual decision.
      if (!e.eligible && str(rec.action) === 'NO_ACTION' && active && active.status === 'REUSE' && active.draft) {
        var zeroTiers = facts && facts.tiers;
        if (!zeroTiers && facts && Array.isArray(facts.lines)) {
          var zs = facts.lines.filter(function (l) { return TIERS.indexOf(str(l.request_bucket || l.requestBucket).toUpperCase()) !== -1; });
          if (zs.length === 3 && zs.every(function (l) { return (l.recommendedQty !== undefined ? l.recommendedQty : l.recommended_qty) === 0; })) zeroTiers = tiersFromFactLines(zs).tiers;
        }
        // AZR-A: the fact month and the stored draft month reach here in DIFFERENT transports (the gap row's sheet
        // Date / explicit-GMT string vs the read-normalized YYYY-MM). Compare CALENDAR months through the caller's ONE
        // project-time-zone month contract (deps.normalizeMonth; 24_ injects 68_ ra10Month_). No parser lives here:
        // without that dependency only canonical YYYY-MM compares, and any month that cannot be normalized fails closed.
        zeroRefresh = !!facts && facts.ready === true && !!zeroTiers && TIERS.every(function (t) {
          var z = zeroTiers[t], expectedMonth = active.draft[t.toLowerCase() + '_month'];
          if (!z || z.recommendedQty !== 0) return false;
          var zm = calendarMonth_(deps, z.month), em = calendarMonth_(deps, expectedMonth);
          return zm !== null && em !== null && zm === em;
        }) && scopeMatches_(active.draft, scope, cycle) && str(scope.sku) !== '';
      }
      if (!e.eligible && !zeroRefresh) {
        return { success: true, wrote: false, persisted: false, outcome: 'NOT_ELIGIBLE',
          reason: e.reason, detail: e.detail, recommendationAction: str(rec.action) };
      }
    }
    var manual = command.mode === 'manual' || command.mode === 'MANUAL';
    var action = zeroRefresh ? 'regenerate' : (command.action || (/REGENERATE/i.test(str(command.mode)) ? 'regenerate' : 'refresh'));
    var plan = planFlat({
      existingRow: (active && active.draft) ? active.draft : null,
      scope: { company: str(scope.company), country: str(scope.country), marketplace: str(scope.marketplace), sku: str(scope.sku), draft_purpose: str(scope.draft_purpose) || 'regular' },
      planningCycle: cycle, factLines: facts && facts.lines, tiers: facts && facts.tiers,
      unitsPerCarton: facts && facts.unitsPerCarton,
      provenance: (facts && facts.provenance) || { formulaVersion: facts && facts.formulaVersion, sourceDataAsOf: facts && facts.sourceDataAsOf },
      generationType: command.generationType || (manual ? 'manual' : 'ai_plan'), mode: manual ? 'manual' : 'ai_plan',
      action: action, confirmRegenerateOverUserEdits: !zeroRefresh && command.confirmRegenerateOverUserEdits === true,
      actor: command.actor || 'system', now: command.now, businessScopeKey: active && active.businessScopeKey
    });

    if (!plan.persist) return { success: true, wrote: false, persisted: false, outcome: 'NON_ACTIONABLE', reason: plan.reason, draftId: plan.draftId };

    var res = deps.lockedApply(plan, plan.expectedToken, { now: command.now, actor: command.actor || 'system', generationType: plan.row.generation_type });
    var wrote = !!(res && res.wrote === true && res.runStatus === 'COMPLETED');
    return {
      success: !!(res && (res.runStatus === 'COMPLETED')), wrote: wrote, persisted: wrote,
      outcome: res && res.conflict ? 'CONFLICT' : (wrote ? plan.action.toUpperCase() : 'NOT_EXECUTED'),
      draftId: plan.draftId, draftVersion: plan.draftVersion, action: plan.action,
      writtenTables: wrote ? [HEADER_TABLE, KMPR.RUN_JOURNAL_TABLE] : [], result: res
    };
  }

  // ---- direct-row load + plan-for-a-transformed-row (shared by edit / submit / cancel) -------------------------
  function loadFlatById(sheetSet, draftId) {
    var t = sheetSet[HEADER_TABLE]; aType(t && Array.isArray(t.headers), 'loadFlatById: missing ' + HEADER_TABLE);
    var f = findByDraftId_(t, draftId);
    if (f.dup > 1) return { status: 'BLOCKED_CONFLICT', row: null };
    if (f.target === -1) return { status: 'NOT_FOUND', row: null };
    return { status: 'FOUND', row: rowObj_(t.headers, t.rows[f.target]) };
  }
  // build the UPDATE plan for a row transformed IN PLACE by a KMRDV2 lifecycle op (edit/submit/cancel). The token
  // guards against the row as it was BEFORE the transform (existingRow); the client may override with its own token.
  function planForRow_(newRow, existingRow, opts) {
    opts = opts || {};
    var draftVersion = (num(newRow.draft_version) !== null) ? num(newRow.draft_version) : 1;
    var token = opts.expectedToken || expectedTokenForExisting(existingRow, draftVersion);
    var calcRunId = str(newRow.calculation_run_id) || ('RUN::' + newRow.request_allocation_draft_id + '::v' + draftVersion);
    newRow.calculation_run_id = calcRunId;
    return {
      persist: true, recommendationType: RECOMMENDATION_TYPE, op: 'UPDATE', action: opts.action || 'edit',
      draftId: str(newRow.request_allocation_draft_id), draftVersion: draftVersion,
      calculationRunId: calcRunId, expectedToken: token, row: newRow,
      runMeta: { planning_cycle: str(newRow.planning_cycle), business_scope_key: opts.businessScopeKey || '',
        formulaVersion: str(newRow.formula_version), sourceDataAsOf: str(newRow.source_data_as_of) }
    };
  }

  // ---- read-only concurrency token for a flat draft (client obtains it before an edit write) -------------------
  function tokenForDraft(sheetSet, draftId) {
    var r = loadFlatById(sheetSet, draftId);
    if (r.status !== 'FOUND') return { found: false, status: r.status };
    return { found: true, status: str(r.row.status) || 'draft', expectedToken: expectedTokenForExisting(r.row, r.row.draft_version) };
  }

  // ---- per-tier EDIT (order_qty / carton_qty / note) via KMRDV2.applyTierEdit; recommended_qty NEVER rewritten --
  // command = { draftId, edits:[{ naturalKey:{request_bucket[,request_month]}, fields:{order_qty?,carton_qty?,note?} }],
  //             expectedToken?, actor, now }.  deps = { loadById(draftId)->{status,row}, lockedApply(plan,token,opts) }
  function editMonthlyFlat(command, deps) {
    aType(isObj(command) && Array.isArray(command.edits), 'editMonthlyFlat: command.edits required');
    aType(isObj(deps) && typeof deps.loadById === 'function' && typeof deps.lockedApply === 'function', 'editMonthlyFlat: deps.loadById/lockedApply required');
    var ld = deps.loadById(str(command.draftId));
    if (!ld || ld.status !== 'FOUND' || !ld.row) return { success: false, error: (ld && ld.status) || 'DRAFT_NOT_FOUND', stage: 'load' };
    var before = ld.row, working = before, results = [];
    for (var i = 0; i < command.edits.length; i++) {
      var e = command.edits[i] || {}, nk = e.naturalKey || {}, tier = str(nk.request_bucket).toUpperCase();
      if (TIERS.indexOf(tier) === -1) { results.push({ tier: tier || '(none)', ok: false, reason: 'UNKNOWN_TIER' }); continue; }
      var f = e.fields || {}, patch = {};
      if (f.order_qty !== undefined) patch.order_qty = f.order_qty;
      if (f.carton_qty !== undefined) patch.carton_qty = f.carton_qty;
      if (f.note !== undefined) patch.note = f.note;
      var res = KMRDV2.applyTierEdit(working, tier, patch, command.actor || 'user', command.now);
      if (!res.ok) { results.push({ tier: tier, ok: false, reason: res.reason }); continue; }
      working = res.row; results.push({ tier: tier, ok: true });
    }
    var anyApplied = results.some(function (r) { return r.ok; });
    if (!anyApplied) return { success: false, error: 'NO_EDIT_APPLIED', stage: 'apply', results: results };
    var plan = planForRow_(working, before, { expectedToken: command.expectedToken, action: 'edit' });
    var out = deps.lockedApply(plan, plan.expectedToken, { now: command.now, actor: command.actor || 'user' });
    var wrote = !!(out && out.wrote === true && out.runStatus === 'COMPLETED');
    return { success: !!(out && out.runStatus === 'COMPLETED'), wrote: wrote, outcome: out && out.conflict ? 'CONFLICT' : (wrote ? 'EDITED' : 'NOT_EXECUTED'),
      draftId: plan.draftId, results: results, result: out };
  }

  // ---- per-tier SUBMIT via KMRDV2.applySubmit; header status re-derived by KMRDV2.deriveHeaderStatus ------------
  // command = { draftId, buckets?:['T1',...] (default: all submittable tiers), actor, now, expectedToken? }
  function submitMonthlyFlat(command, deps) {
    aType(isObj(command), 'submitMonthlyFlat: command required');
    aType(isObj(deps) && typeof deps.loadById === 'function' && typeof deps.lockedApply === 'function', 'submitMonthlyFlat: deps.loadById/lockedApply required');
    var ld = deps.loadById(str(command.draftId));
    if (!ld || ld.status !== 'FOUND' || !ld.row) return { success: false, error: (ld && ld.status) || 'DRAFT_NOT_FOUND', stage: 'load' };
    var before = ld.row;
    if (str(before.status) === 'cancelled') return { success: false, error: 'HEADER_CANCELLED', stage: 'input' };
    var buckets = (command.buckets && command.buckets.length) ? command.buckets
      : TIERS.filter(function (t) { return KMRDV2.tierSubmittable(before, t); });   // default: every submittable tier
    var sub = KMRDV2.applySubmit(before, buckets, command.actor || 'user', command.now);
    var anySubmitted = Object.keys(sub.results).some(function (k) { return sub.results[k] === 'SUBMITTED'; });
    if (!anySubmitted) return { success: false, error: 'NO_TIER_SUBMITTED', stage: 'apply', results: sub.results, headerStatus: sub.row.status };
    var plan = planForRow_(sub.row, before, { expectedToken: command.expectedToken, action: 'submit' });
    var out = deps.lockedApply(plan, plan.expectedToken, { now: command.now, actor: command.actor || 'user' });
    var wrote = !!(out && out.wrote === true && out.runStatus === 'COMPLETED');
    return { success: !!(out && out.runStatus === 'COMPLETED'), wrote: wrote, outcome: out && out.conflict ? 'CONFLICT' : (wrote ? 'SUBMITTED' : 'NOT_EXECUTED'),
      draftId: plan.draftId, results: sub.results, headerStatus: sub.row.status, result: out };
  }

  // ---- whole-draft CANCEL via KMRDV2.applyCancel (header + all tiers terminal; no line deletion) ---------------
  function cancelMonthlyFlat(command, deps) {
    aType(isObj(command), 'cancelMonthlyFlat: command required');
    aType(isObj(deps) && typeof deps.loadById === 'function' && typeof deps.lockedApply === 'function', 'cancelMonthlyFlat: deps.loadById/lockedApply required');
    var ld = deps.loadById(str(command.draftId));
    if (!ld || ld.status !== 'FOUND' || !ld.row) return { success: false, error: (ld && ld.status) || 'DRAFT_NOT_FOUND', stage: 'load' };
    var before = ld.row;
    var cancelled = KMRDV2.applyCancel(before, command.actor || 'user', command.now, command.reason);
    var plan = planForRow_(cancelled, before, { expectedToken: command.expectedToken, action: 'cancel' });
    var out = deps.lockedApply(plan, plan.expectedToken, { now: command.now, actor: command.actor || 'user' });
    var wrote = !!(out && out.wrote === true && out.runStatus === 'COMPLETED');
    return { success: !!(out && out.runStatus === 'COMPLETED'), wrote: wrote, outcome: out && out.conflict ? 'CONFLICT' : (wrote ? 'CANCELLED' : 'NOT_EXECUTED'), draftId: plan.draftId, result: out };
  }

  // ---- Send Request body from a flat readback DTO (delegates the eligible-tier authority to KMRDV2) -------------
  function buildSendRequestLines(dto) { return KMRDV2.explodeSendRequestLinesFromDto(dto); }

  // ---- flat readback DTO (reads request_order_allocation_drafts ONLY — no join to child lines) ------------------
  function tierDto_(row, t) {
    var p = t.toLowerCase() + '_';
    return {
      tier: t, month: str(row[p + 'month']), recommendedQty: nn(row[p + 'recommended_qty']),
      orderQty: nn(row[p + 'order_qty']), cartonQty: (row[p + 'carton_qty'] === '' || row[p + 'carton_qty'] === undefined) ? null : nn(row[p + 'carton_qty']),
      status: str(row[p + 'status']) || 'draft', submittedBy: str(row[p + 'submitted_by']), submittedAt: str(row[p + 'submitted_at']),
      userEdited: (row[p + 'user_edited'] === true || str(row[p + 'user_edited']).toUpperCase() === 'TRUE'),
      userEditedBy: str(row[p + 'user_edited_by']), note: str(row[p + 'note'])
    };
  }
  function flatReadbackDto(row) {
    aType(isObj(row), 'flatReadbackDto: row required');
    return {
      recommendationType: RECOMMENDATION_TYPE,
      draftId: str(row.request_allocation_draft_id), planningCycle: str(row.planning_cycle),
      scope: { company: str(row.company), country: str(row.country), marketplace: str(row.marketplace), sku: str(row.sku), draftPurpose: str(row.draft_purpose) || 'regular' },
      status: str(row.status) || 'draft', generationType: str(row.generation_type), draftVersion: (num(row.draft_version) !== null) ? num(row.draft_version) : 1,
      provenance: { calculationRunId: str(row.calculation_run_id), formulaVersion: str(row.formula_version), calculatedAt: str(row.calculated_at), sourceDataAsOf: str(row.source_data_as_of) },
      unitsPerCarton: (num(row.units_per_carton) !== null) ? num(row.units_per_carton) : null,
      tiers: TIERS.map(function (t) { return tierDto_(row, t); }),
      audit: { createdBy: str(row.created_by), createdAt: str(row.created_at), updatedBy: str(row.updated_by), updatedAt: str(row.updated_at), cancelledBy: str(row.cancelled_by), cancelledAt: str(row.cancelled_at), cancelReason: str(row.cancel_reason) },
      note: str(row.note)
    };
  }
  // scope-level flat readback: active flat rows for a query → DTOs (header table only, NEVER the child-line table)
  // Rows whose STATUS is terminal-submitted for a scope. readActiveFlatForScope deliberately excludes them, so
  // the caller could not derive them from its result - it tried, and `submittedSkus` was empty by construction
  // for every scope readback under the flat cutover (F1-7N-FB-4E-R4B-R1 §2). Now it has a real source.
  function readSubmittedFlatForScope(sheetSet, query) {
    var t = sheetSet[HEADER_TABLE]; aType(t && Array.isArray(t.headers), 'readSubmittedFlatForScope: missing ' + HEADER_TABLE);
    var raw = str(query.planningCycle);
    var cycle = (raw === '') ? '' : KMRDV2.normalizePlanningCycleMonthly(raw);
    var scope = query.businessScope || {};
    return t.rows.map(function (r) { return withFlatDefaults_(rowObj_(t.headers, r)); })
      .filter(function (o) { return str(o.status) === SUBMITTED_FLAT_STATUS && scopeMatches_(o, scope, cycle); })
      .map(flatReadbackDto);
  }
  function readActiveFlatForScope(sheetSet, query) {
    var t = sheetSet[HEADER_TABLE]; aType(t && Array.isArray(t.headers), 'readActiveFlatForScope: missing ' + HEADER_TABLE);
    // R5A-P0: a blank cycle means "no cycle filter" (scope-level readback); a NON-blank cycle is still strictly
    // normalized (a malformed value throws — the readback caller reports INVALID_PLANNING_CYCLE). Persistence stays strict.
    var raw = str(query.planningCycle);
    var cycle = (raw === '') ? '' : KMRDV2.normalizePlanningCycleMonthly(raw);
    var scope = query.businessScope || {};
    return t.rows.map(function (r) { return withFlatDefaults_(rowObj_(t.headers, r)); })
      .filter(function (o) { return ACTIVE_FLAT_STATUSES[str(o.status)] === 1 && scopeMatches_(o, scope, cycle); })
      .map(flatReadbackDto);
  }
  // READ-ONLY census of the flat table for one scope. It is what the TEMP live diagnostic reports and what the
  // tests assert against: how many rows exist, how many the reader accepts, and - the part that matters - how
  // many were only accepted BECAUSE of the blank-field defaults above.
  function auditFlatForScope(sheetSet, query) {
    var t = sheetSet[HEADER_TABLE];
    if (!t || !Array.isArray(t.headers)) return { tablePresent: false, totalRows: 0, headerCount: 0, scopeRows: 0, active: 0, submitted: 0, other: 0, defaulted: 0, byStatus: {} };
    var raw = str(query && query.planningCycle);
    var cycle = (raw === '') ? '' : KMRDV2.normalizePlanningCycleMonthly(raw);
    var scope = (query && query.businessScope) || {};
    var out = { tablePresent: true, totalRows: t.rows.length, headerCount: t.headers.length, scopeRows: 0, active: 0, submitted: 0, other: 0, defaulted: 0, byStatus: {} };
    t.rows.forEach(function (r) {
      var o0 = rowObj_(t.headers, r), o = withFlatDefaults_(o0);
      if (!scopeMatches_(o, scope, cycle)) return;
      out.scopeRows++;
      if (neededFlatDefaults_(o0)) out.defaulted++;
      var st = str(o.status);
      out.byStatus[st] = (out.byStatus[st] || 0) + 1;
      if (ACTIVE_FLAT_STATUSES[st] === 1) out.active++;
      else if (st === SUBMITTED_FLAT_STATUS) out.submitted++;
      else out.other++;
    });
    return out;
  }

  // ---- R4 one-time MIGRATION planner (pure; orchestrates the frozen KMRDV2 authority — no second algorithm) -----
  // Legacy {headers[], linesByDraftId} → the exact staging population for request_order_allocation_drafts_v2:
  //   * drift-gate against the accepted R3 shape (halt on any change),
  //   * select ONLY actionable headers (frozen classifier notion; proven == has-lines for the accepted set),
  //   * flatten each via KMRDV2.flattenLegacy (ids PRESERVED VERBATIM — never re-minted),
  //   * hard-gate the submitted population.
  // Returns { ok, halt?, summary, report, stagingHeaders, stagingRows }. Mutates nothing.
  function draftActionable_(lines) { var a = false; (lines || []).forEach(function (l) { if (nn(l.recommended_qty) > 0 || nn(l.order_qty) > 0) a = true; }); return a; }
  function planMigration(headers, linesByDraftId, opts) {
    headers = headers || []; linesByDraftId = linesByDraftId || {}; opts = opts || {};
    var expect = opts.expect || {};
    var summary = KMRDV2.summarizeMigration(headers, linesByDraftId);
    // ---- drift gate: the live set must still match the accepted R3 shape ----
    var checks = [
      ['TOTAL_HEADERS', summary.TOTAL_HEADERS], ['ACTIONABLE', summary.ACTIONABLE], ['ALL_ZERO', summary.ALL_ZERO],
      ['NEEDS_MANUAL_REVIEW', summary.NEEDS_MANUAL_REVIEW], ['BLOCKED_CONFLICT', summary.BLOCKED_CONFLICT],
      ['ORPHAN_LINES', summary.ORPHAN_LINES], ['DUPLICATE_T1', summary.DUPLICATE_T1], ['DUPLICATE_T2', summary.DUPLICATE_T2],
      ['DUPLICATE_T3', summary.DUPLICATE_T3], ['T4_PRESENT', summary.T4_PRESENT]
    ];
    var drift = [];
    checks.forEach(function (c) { if (expect[c[0]] !== undefined && Number(expect[c[0]]) !== Number(c[1])) drift.push({ field: c[0], expected: expect[c[0]], live: c[1] }); });
    if (summary.NEEDS_MANUAL_REVIEW > 0 || summary.BLOCKED_CONFLICT > 0) drift.push({ field: 'UNSAFE_ROWS', expected: 0, live: summary.NEEDS_MANUAL_REVIEW + summary.BLOCKED_CONFLICT });
    if (drift.length) return { ok: false, halt: 'R4_LIVE_DATA_DRIFT_FROM_R3', summary: summary, drift: drift };

    // ---- R4C: explicit per-ID authority map (id → canonical YYYY-MM). When provided, the migration NORMALIZES each
    // staging row via KMRDV2.migrateLegacyToCanonical and enforces that the authorized id-set EXACTLY equals the
    // actionable id-set (no prefix logic; unknown/missing/extra id → HALT). When absent, the legacy verbatim
    // selection is preserved (used by the read-only ALL-26 diagnostic and pre-R4C callers). ----
    var authority = opts.authorizedCycleById || null;
    // first pass: identify the actionable id-set (ids with actionable lines) — the migration cohort
    var actionableIds = [], hasLines = 0, submittedExpected = 0;
    headers.forEach(function (h) {
      var id = str(h.request_allocation_draft_id), lines = linesByDraftId[id] || [];
      if (str(h.status) === 'submitted') submittedExpected++;
      if (lines.length > 0) hasLines++;
      if (draftActionable_(lines)) actionableIds.push(id);
    });
    if (authority) {
      var authIds = Object.keys(authority);
      var actSet = {}; actionableIds.forEach(function (id) { actSet[id] = 1; });
      var authSet = {}; authIds.forEach(function (id) { authSet[id] = 1; });
      var missing = authIds.filter(function (id) { return !actSet[id]; });          // authorized but not actionable in source
      var extra = actionableIds.filter(function (id) { return !authSet[id]; });      // actionable in source but not authorized
      if (missing.length || extra.length) return { ok: false, halt: 'MIGRATION_AUTHORIZED_ID_SET_MISMATCH', summary: summary,
        authorized_count: authIds.length, actionable_count: actionableIds.length, missing_ids: missing, extra_actionable_ids: extra };
    }

    // second pass: build staging rows (normalized when authority present; verbatim otherwise)
    var stagingRows = [], preservedIds = 0, convertedIds = 0, rd = 0, rad = 0, submittedMigrated = 0;
    var seenId = {}, dupSelect = 0;
    var norm = { CYCLE_NORMALIZED: 0, STATUS_NORMALIZED: 0, PURPOSE_NORMALIZED: 0, MARKETPLACE_NORMALIZED: 0 };
    var dist = { cycle: {}, status: {}, purpose: {}, marketplace: {} };
    for (var hi = 0; hi < headers.length; hi++) {
      var h = headers[hi], id = str(h.request_allocation_draft_id), lines = linesByDraftId[id] || [];
      if (!draftActionable_(lines)) continue;   // drop non-actionable (all-zero) from V2
      var row;
      if (authority) {
        var mig = KMRDV2.migrateLegacyToCanonical(h, lines, { cycle: str(authority[id]) });
        if (!mig.ok) return { ok: false, halt: mig.halt, summary: summary, id: mig.id, detail: mig };
        row = mig.row;
        if (mig.normalized.cycle_changed) norm.CYCLE_NORMALIZED++;
        if (mig.normalized.status_changed) norm.STATUS_NORMALIZED++;
        if (mig.normalized.purpose_changed) norm.PURPOSE_NORMALIZED++;
        if (mig.normalized.marketplace_changed) norm.MARKETPLACE_NORMALIZED++;
      } else {
        row = KMRDV2.flattenLegacy(h, lines);
      }
      dist.cycle[str(row.planning_cycle)] = (dist.cycle[str(row.planning_cycle)] || 0) + 1;
      dist.status[str(row.status)] = (dist.status[str(row.status)] || 0) + 1;
      dist.purpose[str(row.draft_purpose)] = (dist.purpose[str(row.draft_purpose)] || 0) + 1;
      dist.marketplace[str(row.marketplace)] = (dist.marketplace[str(row.marketplace)] || 0) + 1;
      if (str(row.request_allocation_draft_id) === id && id !== '') preservedIds++; else convertedIds++;
      if (seenId[id]) dupSelect++; seenId[id] = 1;
      var fam = /^RD::/.test(id) ? 'RD' : (/^RAD-/.test(id) ? 'RAD' : 'OTHER');
      if (fam === 'RD') rd++; else if (fam === 'RAD') rad++;
      if (str(row.status) === 'submitted') submittedMigrated++;
      stagingRows.push(row);
    }
    // ---- hard gates ----
    if (convertedIds !== 0) return { ok: false, halt: 'MIGRATION_ID_CONVERTED', summary: summary, convertedIds: convertedIds };
    if (dupSelect !== 0) return { ok: false, halt: 'MIGRATION_DUPLICATE_ID', summary: summary };
    if (expect.SUBMITTED !== undefined && submittedExpected !== Number(expect.SUBMITTED)) return { ok: false, halt: 'R4_LIVE_DATA_DRIFT_FROM_R3', summary: summary, drift: [{ field: 'SUBMITTED', expected: expect.SUBMITTED, live: submittedExpected }] };
    if (submittedMigrated !== submittedExpected) return { ok: false, halt: 'SUBMITTED_NOT_FULLY_MIGRATED', summary: summary, submittedExpected: submittedExpected, submittedMigrated: submittedMigrated };
    if (stagingRows.length !== summary.ACTIONABLE) return { ok: false, halt: 'ACTIONABLE_SELECTION_MISMATCH', summary: summary, selected: stagingRows.length };
    if (hasLines !== summary.ACTIONABLE) return { ok: false, halt: 'HAS_LINES_NE_ACTIONABLE', summary: summary, hasLines: hasLines };   // proves the R3 equivalence still holds

    var report = {
      SOURCE_HEADERS: headers.length, ACTIONABLE: summary.ACTIONABLE,
      NON_ACTIONABLE_DROPPED_FROM_V2: summary.ALL_ZERO, MIGRATE_ROWS: stagingRows.length,
      SUBMITTED_SOURCE: submittedExpected, SUBMITTED_MIGRATED: submittedMigrated,
      RD_MIGRATED: rd, RAD_MIGRATED: rad, PRESERVED_IDS: preservedIds, CONVERTED_IDS: convertedIds,
      TARGET_HEADERS: KMRDV2.V2_HEADERS.length, TARGET_ROWS: stagingRows.length,
      AUTHORITY_APPLIED: !!authority, NORMALIZATION_COUNTS: norm, NORMALIZED_DISTRIBUTIONS: dist
    };
    return { ok: true, summary: summary, report: report, stagingHeaders: KMRDV2.V2_HEADERS.slice(), stagingRows: stagingRows };
  }

  // ---- R4C READ-ONLY staging validator: independently verify request_order_allocation_drafts_v2 before the swap ---
  // stagingHeaders/stagingRows = the written staging tab; sourceHeaders/sourceLinesByDraftId = the untouched legacy.
  // opts.authorizedCycleById = id→canonical YYYY-MM (PLANNING_CYCLE_AUTHORITY_OK); opts.canonicalActiveIdentities =
  // the frozen R4B5 active identities [{company,country,marketplace,sku,draft_purpose,planning_cycle}] (ACTIVE_SCOPE
  // _REUSABLE); opts.oldLineWriteCount = the execute-phase legacy-line write count (OLD_LINE_TABLE_UNTOUCHED; default 0).
  var CANONICAL_STATUSES = { draft: 1, partially_submitted: 1, submitted: 1, cancelled: 1 };
  function validateStaging(stagingHeaders, stagingRows, sourceHeaders, sourceLinesByDraftId, opts) {
    opts = opts || {}; sourceHeaders = sourceHeaders || []; sourceLinesByDraftId = sourceLinesByDraftId || {};
    var V = KMRDV2.V2_HEADERS;
    var schemaOk = Array.isArray(stagingHeaders) && stagingHeaders.length === V.length && stagingHeaders.join('|') === V.join('|');
    var retired = ['request_allocation_line_id', 'category_snapshot', 'series_snapshot', 't4_month', 't4_order_qty', 'net_order_need_snapshot', 'factory_available_qty_snapshot'];
    var noRetired = (stagingHeaders || []).every(function (h) { return retired.indexOf(h) === -1 && !/^t4_/.test(h); });
    schemaOk = schemaOk && noRetired;
    var expectRows = (opts.expectRows !== undefined) ? Number(opts.expectRows) : null;
    var rowCountOk = expectRows === null ? (stagingRows.length > 0) : (stagingRows.length === expectRows);
    // id set + uniqueness
    var ids = {}, idDup = 0; stagingRows.forEach(function (r) { var id = str(r.request_allocation_draft_id); if (ids[id]) idDup++; ids[id] = 1; });
    var idSetOk = idDup === 0 && Object.keys(ids).length === stagingRows.length;
    // id preservation: every staging id exists byte-verbatim in the source headers (never re-minted/converted)
    var srcIds = {}; sourceHeaders.forEach(function (h) { srcIds[str(h.request_allocation_draft_id)] = 1; });
    var idPreservationOk = stagingRows.every(function (r) { return srcIds[str(r.request_allocation_draft_id)] === 1; });
    // submitted present + preserved-as-submitted: every source submitted id appears in staging AS submitted
    var srcSubmitted = sourceHeaders.filter(function (h) { return str(h.status) === 'submitted'; }).map(function (h) { return str(h.request_allocation_draft_id); });
    var stagingById = {}; stagingRows.forEach(function (r) { stagingById[str(r.request_allocation_draft_id)] = r; });
    var submittedSetOk = srcSubmitted.every(function (id) { return stagingById[id] && str(stagingById[id].status) === 'submitted'; });
    // cycle format + authority (format-valid 2026-07 still FAILS authority when the map says 2026-08)
    var cycleFormatOk = stagingRows.every(function (r) { return KMRDV2.CANONICAL_CYCLE_RE.test(str(r.planning_cycle)); });
    var authority = opts.authorizedCycleById || null;
    var cycleAuthorityOk = !!authority && stagingRows.every(function (r) { return str(r.planning_cycle) === str(authority[str(r.request_allocation_draft_id)]); });
    // header status vocab
    var headerStatusOk = stagingRows.every(function (r) { return CANONICAL_STATUSES[str(r.status)] === 1; });
    // draft_purpose (this cohort: exactly regular)
    var draftPurposeOk = stagingRows.every(function (r) { return str(r.draft_purpose) === 'regular'; });
    // canonical marketplace: no KM Walmart survives; each equals the migration-map image of its source token
    var srcById = {}; sourceHeaders.forEach(function (h) { srcById[str(h.request_allocation_draft_id)] = h; });
    var marketplaceOk = stagingRows.every(function (r) {
      var mk = str(r.marketplace); if (mk === 'KM Walmart') return false;
      var src = srcById[str(r.request_allocation_draft_id)];
      var expected = src ? KMRDV2.MIGRATION_MARKETPLACE_MAP[str(src.marketplace)] : undefined;
      return expected !== undefined && mk === expected;
    });
    // natural-scope uniqueness among ACTIVE migrated rows (no duplicate COMPLETE active scope)
    var scopeSeen = {}, scopeDup = 0;
    stagingRows.forEach(function (r) {
      if (ACTIVE_FLAT_STATUSES[str(r.status)] !== 1) return;
      var k = SCOPE_FIELDS.map(function (f) { return str(r[f]); }).join('|') + '|' + str(r.planning_cycle);
      if (scopeSeen[k]) scopeDup++; scopeSeen[k] = 1;
    });
    var naturalScopeOk = scopeDup === 0;
    // active-scope reusable: every ACTIVE migrated row's full natural key is one of the frozen R4B5 canonical
    // identities (marketplace is part of the key; a BLOCKED gap does NOT invalidate a valid future identity — the
    // validator never reads the gap). If no identities supplied → gate cannot pass (fail closed).
    var idents = opts.canonicalActiveIdentities || [];
    var identKey = function (o) { return [str(o.company), str(o.country), str(o.marketplace), str(o.sku), str(o.draft_purpose), str(o.planning_cycle)].join('|'); };
    var identSet = {}; idents.forEach(function (o) { identSet[identKey(o)] = 1; });
    var activeRows = stagingRows.filter(function (r) { return ACTIVE_FLAT_STATUSES[str(r.status)] === 1; });
    var activeScopeReusable = idents.length > 0 && activeRows.every(function (r) { return identSet[identKey(r)] === 1; });
    // tier values match the source lines (order/recommended/carton/month/note/status per bucket) for each migrated id
    var tierOk = true;
    stagingRows.forEach(function (r) {
      var id = str(r.request_allocation_draft_id), lines = sourceLinesByDraftId[id] || [], byB = {};
      lines.forEach(function (l) { byB[str(l.request_bucket).toUpperCase()] = l; });
      TIERS.forEach(function (t) {
        var p = t.toLowerCase() + '_', l = byB[t];
        if (!l) { if (nn(r[p + 'order_qty']) !== 0 || nn(r[p + 'recommended_qty']) !== 0) tierOk = false; return; }
        if (nn(r[p + 'order_qty']) !== nn(l.order_qty)) tierOk = false;
        if (nn(r[p + 'recommended_qty']) !== nn(l.recommended_qty)) tierOk = false;
        if (str(r[p + 'month']) !== str(l.request_month)) tierOk = false;
      });
    });
    // the legacy line table must be untouched by the execute phase (write count injected by the caller; default 0)
    var oldLineTableUntouched = (opts.oldLineWriteCount === undefined) ? true : (Number(opts.oldLineWriteCount) === 0);
    var gates = {
      SCHEMA_OK: schemaOk, ROW_COUNT_OK: rowCountOk, PLANNING_CYCLE_FORMAT_OK: cycleFormatOk,
      PLANNING_CYCLE_AUTHORITY_OK: cycleAuthorityOk, HEADER_STATUS_OK: headerStatusOk, DRAFT_PURPOSE_OK: draftPurposeOk,
      CANONICAL_MARKETPLACE_OK: marketplaceOk, ID_PRESERVATION_OK: idPreservationOk, ID_SET_OK: idSetOk,
      SUBMITTED_SET_OK: submittedSetOk, TIER_VALUES_OK: tierOk, NATURAL_SCOPE_OK: naturalScopeOk,
      ACTIVE_SCOPE_REUSABLE: activeScopeReusable, OLD_LINE_TABLE_UNTOUCHED: oldLineTableUntouched
    };
    var ready = Object.keys(gates).every(function (k) { return gates[k] === true; });
    gates.READY_FOR_SWAP = ready ? 'YES' : 'NO';
    return gates;
  }

  return {
    RECOMMENDATION_TYPE: RECOMMENDATION_TYPE, HEADER_TABLE: HEADER_TABLE,
    v2TableSpecs: v2TableSpecs, v2ExpectedHeaderCount: v2ExpectedHeaderCount,
    tierTuples: tierTuples, expectedTokenForExisting: expectedTokenForExisting,
    tiersFromFactLines: tiersFromFactLines, loadActiveFlat: loadActiveFlat, loadFlatById: loadFlatById,
    planFlat: planFlat, planOperatorDecision: planOperatorDecision,
    actionAuthorizesOrderWrite: actionAuthorizesOrderWrite,
    DECISION_REFUSAL: DECISION_REFUSAL,
    ORDER_AUTHORIZING_ACTIONS: ORDER_AUTHORIZING_ACTIONS,
    NON_ORDER_AUTHORIZING_ACTIONS: NON_ORDER_AUTHORIZING_ACTIONS,
    applyFlat: applyFlat, generateMonthlyFlat: generateMonthlyFlat,
    tokenForDraft: tokenForDraft, editMonthlyFlat: editMonthlyFlat, submitMonthlyFlat: submitMonthlyFlat,
    cancelMonthlyFlat: cancelMonthlyFlat, buildSendRequestLines: buildSendRequestLines,
    flatReadbackDto: flatReadbackDto, readActiveFlatForScope: readActiveFlatForScope,
    readSubmittedFlatForScope: readSubmittedFlatForScope, auditFlatForScope: auditFlatForScope,
    isConcreteScope: isConcreteScope, MAX_READBACK_SCOPES: 25,
    withFlatDefaults: withFlatDefaults_,
    planMigration: planMigration, validateStaging: validateStaging,
    VERSION: 'kmrdv2p-s5r7a-1'
  };
});
