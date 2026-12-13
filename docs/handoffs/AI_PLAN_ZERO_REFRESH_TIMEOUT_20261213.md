# AI Plan Zero Refresh And Continue Timeout (2026-12-13)

Status: **NOT PUSHED / NOT DEPLOYED / LIVE FIX NOT YET ACCEPTED.**
Branch `codex/ai-plan-zero-refresh-timeout-20261213`, base `77611f73813665afcec69469c5f55c5165226535`.
Release label `ai-plan-zero-refresh-20261213-v1`. Ongoing Orders performance (task part C) ships in a
separate commit and handoff; this document covers correctness parts A, B and the §6 summary only.

All test data below is synthetic (`CO-A / CA / MKT-1 / SYN-SKU-*`). No Live read, write, Calculate,
AI Plan or Send was performed while preparing this release.

## A. Zero refresh refused because of a month-format mismatch

Observed (two Owner-run CA trials): a non-manual draft whose new gap is 0/0/0 kept 0/60/0, and a
manual T3=40 draft kept a recommendation of 40. Both runs reported DONE with NO_ACTION counts.

Root cause: `KMRDV2P.generateMonthlyFlat` compared the zero-refresh fact month with the active
draft month by string equality. Active drafts are read through 68_ `ra10NormalizeSet_` and arrive
as `YYYY-MM`; the fact line built by 47_ `recGenMapGapRowToFacts_` carries the sheet value as text
(a Date or its explicit-GMT string). The same calendar month therefore compared unequal, the row
was classified NOT_ELIGIBLE, and the old positive quantity stayed.

Fix boundary (smallest, no new month parser):

- `assets/js/core/supply-planning-request-draft-v2-persistence.js`: the zero-refresh guard compares
  `calendarMonth_(deps, factMonth)` with `calendarMonth_(deps, draftMonth)`. Both must resolve to a
  canonical `YYYY-MM` through the injected `deps.normalizeMonth`; anything unresolved is refused.
  Without the dependency only already-canonical values compare (previous behaviour).
- `assets/specs/active/apps-script/24_recommendation_orchestrator.gs`: `rpoFlatDeps_` injects
  `normalizeMonth: v => ra10Month_(v, ss)`, the existing project-timezone contract of 68_ (canonical,
  explicit GMT `Date.toString`, otherwise 47_ `recGenProjectCalendarMonth_`; ISO date-only, slash,
  locale and timezone-less strings stay rejected).
- Every other zero-refresh condition is unchanged: same cycle and scope, valid existing draft, all
  three actionable tiers present and matching, explicit numeric 0, facts ready, not stale; duplicate
  drafts and token conflicts still refuse. The existing writer, lock, expected token and readback
  are used. Manual Order Qty / Carton / Note and submitted or cancelled tiers stay protected. No
  all-zero draft is created when no draft exists, no draft is re-created under a new ID, nothing is
  cancelled.
- Residual (not changed): like the existing positive path, the refreshed row stores the fact month
  text as written by the existing writer; reads keep normalizing it.

## B. Draft-job continue timeout contract and driver

Root cause: `requestOrderDraft.job.continue` had no per-action entry, so the client used the
90,000 ms write bound against a 48_ worker slice of 120,000 ms plus a 10,000 ms lock and the last
in-flight SKU. A slow slice could be abandoned by the browser while the server finished. The page
then reported failure without reading the job, showed resume progress as `0 / total`, refused to
resume a job that had already finished, and never cleared an old "resume" hint. (The original HTTP
response of the Live incident was not preserved; this is a reproducible contract defect, not a
proof that every screenshot was a timeout.)

Fix:

- `assets/js/api/operation-system-db-api.js`: `KM_ACTION_WRITE_TIMEOUT_MS_['requestOrderDraft.job.continue'] = 180000`
  (equals the 48_ lease; ≥ lock + budget + 30 s). The global write bound, Send, start, status, cancel
  and every other action are unchanged; the operator override still wins.
- `assets/js/pages/request-order.js`:
  - A continue answer that is not a confirmed success triggers exactly one read-only
    `getRequestOrderDraftJobStatus(runId)`. It is used only when run ID and scope match. RUNNING →
    stop with `AI_PLAN_CONTINUE_UNCONFIRMED` and offer the resume button for that exact run; DONE →
    the strict DONE path (complete cursor, valid counts summing to total, persisted readback).
    Unreadable / foreign run / foreign scope → no success, no extra continue, no START.
  - Resume progress starts at the confirmed cursor. Resuming a job that is already terminal settles
    it read-only instead of starting a new job.
  - The resume hint is cleared only for the same run, after DONE and a successful readback. Late
    answers of a superseded run are ignored.
  - All stays strictly serial and stops on an unconfirmed continuation, keeping the resume button.
  - Result panel: explicit `NO_ACTION` is shown as 「不需新增訂單」, separate from genuine Not ready;
    counts are not changed.

## §6. Current Month Remaining Demand summary

`_roCurrentMonthRemainingText_` shows the same-run trace `currentMonth.demandQty` only when the
matched, current, non-provisional row carries `currentMonth` evidence for every part. Policy 0
(`DEFAULT_ZERO_*`) and source 0 (`EXPLICIT_ZERO`) are labelled differently. Otherwise 待確認
(row present) or `--` (no row). It feeds nothing into Calculate, AI Plan or Send.

## Tests (local, synthetic)

| Suite | Result | Notes |
| --- | --- | --- |
| `assets/tests/ai-plan-zero-refresh-month-20261213.test.cjs` | 10/10 | REPRO on base core (GMT, UTC-zone GMT → NOT_ELIGIBLE, 0/60/0 kept); real 47_→24_→68_→bundle integration (Date at Taipei month start, GMT, canonical); 17 refusal cases with zero writes; manual / submitted / duplicate / token race |
| `assets/tests/ai-plan-continue-timeout-20261213.test.cjs` | 11/11 | resolver vs base; 48_ contract; fake transport: expiry + RUNNING / DONE / unreadable / foreign; resume cursor; DONE resume; hint; late answer; All stop; REPRO of base driver |
| `assets/tests/planning-current-month-summary-20261213.test.cjs` | 3/3 | real 42_/43_ evidence writers |
| `assets/tests/ai-plan-result-split-browser-20261213.cjs` | PASS 1440/390 | network blocked; NO_ACTION vs Not ready; unknown never 0; exact resume run |
| Existing browser fixtures (recovery, All, gap proof, stock refresh) | PASS | unchanged |
| Adjacent sweep, 164 files, sequential | identical to base | 161 files give the same exit / pass / fail on `77611f73` and on this tree; the 3 differing files are the new suites |

Pre-existing failures (same on base, not fixed here) include rollout-policy, core-bundle identity,
backend-contracts, request-draft-display and several old custom scripts. This is not a full-repo
pass and not the 250 parity cases. C15 was not run.

## Release identity

```text
APPS_SCRIPT_SYNC_REQUIRED (replace together over the complete 77611f73 backend):
01_router.gs
24_recommendation_orchestrator.gs
63_api_v1_system_health.gs
90_generated_supply_planning_bundle.gs
BUNDLE_REBUILD_REQUIRED = YES (generated by assets/tools/build-ai-plan-zero-refresh-20261213.cjs)
Frontend: index.html, production-config.js, production-guard.js,
          assets/js/pages/request-order.js, assets/js/api/operation-system-db-api.js
policy_sha256        823a35b94d6a2d2fa5f4a0c2e35ef0ad2961a7e54a0125996a3a995fd3d76109
parent policy        0c41d5b9e72182f007837e0ba7697dcdfb8e99aad90e604a18ac4caede022ce7
bundle content hash  f7ce1fb59315a237af8287b993e4130e0167153fc5f118c263c7a2177a3bee0b
RPO_BUILD_VERSION_   ORDER-AI-QUANTITY-20261211-24-V2-ZEROMONTH1
```

LF-normalized file hashes are in `output/ai-plan-zero-refresh-20261213/GS-UPDATE/MANIFEST.json`
(local package, git-ignored). The new frontend accepts the parent policy as a pre-policy, but
`orderAiReady()` keeps AI Plan disabled until the backend reports exactly the new policy.

New Calculate: **not required.** The gap / admission generation (`GAP_JOB_BUILD_VERSION_`, 42_/43_/46_)
is unchanged, and 48_ is unchanged, so the current verified run remains valid input.

## Owner install (manual, not done by any agent)

1. Make sure no AI Plan job is running for any site (read the status only; do not cancel drafts).
2. In the Apps Script project, replace exactly the four GS files from the package, save, and create a
   new version of the existing Web App deployment. No schema change, no Properties change, no trigger.
3. Read-only identity check while signed in: `getClientCapabilities` should report
   `policy_sha256 = 823a35b9…`, `bound_equals_constant = true`, `module_stamps_ok = true`.
4. Publish / refresh Pages with the five frontend files (index markers `ai-plan-zero-refresh-20261213-v1`) from
   the branch head, which also contains the Ongoing queue commit (`ONGOING_QUEUE_PERFORMANCE_20261213.md`);
   publish both commits together.
5. Rollback: reinstall the `77611f73` versions of the same four GS files plus frontend and create a new
   deployment version. Drafts already refreshed to 0 by the new code stay 0; reverting the URL does
   not undo writes.

## Acceptance plan (needs separate Owner authorisation; not executed)

1. CA / Amazon scope only, AI Plan twice, no Send. Before each run confirm the current run is DONE and
   unchanged and no other job is running.
2. After each run: explicit DONE with complete cursor and counts; read back all CA drafts.
3. Expect: the non-manual 0/60/0 draft becomes 0/0/0 under the same draft ID; the manual T3=40 draft
   keeps Order Qty 40 while its recommendation becomes 0; no new IDs, no doubling, non-CA rows and all
   manual fields unchanged; second run changes nothing further.
4. Only after that: decide on All. Send, formal cancellation and PO writes need their own approval.

## Not proven

Live behaviour of this release; that the Live incident responses were timeouts; behaviour on months
written in other formats than those tested; anything outside Order Planning AI Plan.
