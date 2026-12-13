# AI Plan Zero Refresh And Continue Timeout (2026-12-13)

Status: **NOT PUSHED / NOT DEPLOYED / LIVE FIX NOT YET ACCEPTED.**
Branch `codex/ai-plan-zero-refresh-timeout-20261213`, base `77611f73813665afcec69469c5f55c5165226535`.
**Current release candidate: `ai-plan-zero-refresh-20261213-v3`, code commit
`28bed3e6fb37b7ebbdb6f98c10f962dba4c7a5b8`, five GS files.** It contains everything below (A, B, R1, §6)
plus the Ongoing page queue and the 42_ condition-view index (`ONGOING_QUEUE_PERFORMANCE_20261213.md`).
Earlier labels are history: v1 = `cdc467f7`/`b33f0dc2` (first reviewed candidate); v2 = `35d049f0`
(adds R1; four GS files, byte-identical to v1). v2 is kept only as a named alternative with its own
commit and package; it is **not** published from the branch head.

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

- **Time contract, honestly stated.** 180 s only adds headroom for this one action. A client
  timeout does not abort Apps Script, and the server lease expiring does not stop a running
  execution; a slow pre-read, the last SKU or the network can still exceed the bound. That is why
  the indeterminate answer and the read-only status reconciliation stay - this release does not
  promise that the continue step can never time out again.

## R1 (Codex review 2026-12-13). A retried read-back left the unfinished hint on screen

Reproduced (Codex probe, then `ai-plan-readback-hint-20261213.test.cjs` on the reviewed candidate
`b33f0dc2`): RUN-A DONE → first draft read-back `{ok:false}` → the operator presses "Read drafts
again" → the read lands, the result shows CONFIRMED, but `_roExistingAiPlan_` still holds RUN-A and the
"尚未完成／續跑" hint stays. Causes: the result object did not keep the run ID, and the retry path never
ran the same-run hint settlement that the first read-back runs.

Fix (`assets/js/pages/request-order.js`, read-only, no new action):

- `_roSetAiPlanResult_` records `runId` from the disposition. Every path into DONE already sets it:
  the normal continue, the read-only status reconciliation after an unconfirmed continue, the
  status inspection, and the resume that finds the job terminal (each tested).
- `_roAiPlanRetryReadback_` calls the new `_roAiPlanSettleHintAfterReadback_` after recording the
  answer. It clears a hint only when the result is still the current one, is DONE with read-back OK,
  carries a run ID and scope, that scope is still on screen, and the hint on screen is the same run
  AND the same scope (`_roAiPlanClearExistingHint_(runId, scope)` now also checks the scope).
  Failed, thrown, superseded (null), replaced by a newer result, scope switched, or another run: the
  hint stays. The retry is the existing single `getActive` read; it never starts, continues or cancels.
- `_roAiPlanFinishDone_` now re-checks after its await instead of trusting the `show` decided
  before it: a newer manual token or a newer result means no toast and no repaint as current. It also
  no longer resets the progress UI of a job that started while the read-back waited
  (`_roAiPlanOwnsUi_`: only the driver that owns the running job, or nobody busy). Before this fix a
  status-inspection read-back that landed after a new job started reset that job's busy flag
  (reproduced on `b33f0dc2`). The existing late-CONTINUE test did not cover this.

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
| `assets/tests/ai-plan-readback-hint-20261213.test.cjs` | 9/9 | R1: REPRO on `b33f0dc2`; fail→retry OK clears exactly that hint; fail→fail / thrown / null keep it; retry pending while a newer result or a scope switch arrives; same scope other run; same run other scope; run identity on all four DONE paths; late inspection read-back vs a newly started job (REPRO on `b33f0dc2`); late manual read-back after a newer token |
| `assets/tests/ai-plan-result-split-browser-20261213.cjs` | PASS 1440/390 | network blocked; NO_ACTION vs Not ready; unknown never 0; exact resume run |
| Existing browser fixtures (recovery, All, gap proof, stock refresh) | PASS | unchanged |
| Adjacent sweep, 164 files, sequential (Claude, for cdc467f7/b33f0dc2) | identical to base | 161 files give the same exit / pass / fail on `77611f73` and on this tree; the 3 differing files are the new suites |
| R1 re-run (Claude, after the R1 fix) | unchanged | the 12 suites that extract the changed functions plus the 3 new A/B suites: same pass/fail as before R1 (continue 11/0, All 24/0, zero refresh 10/0, summary 3/0, Ongoing perf 9/0; the pre-existing failures of canonical-job, popup-manual-only, terminal-counts and two hydration suites unchanged); live-confirm-main 26/2 and stock-display 9/0 as before; result-split and recovery browser fixtures PASS. The full 165-file sweep was not re-run for R1. |
| v3 re-run (Claude, after Ongoing stage 2), sequential | see note | new condition-view 4/4; readback-hint 9/0; continue 11/0; zero refresh 10/0; All 24/0; summary 3/0; stock-display 9/0 and ongoing-release 4/0 after widening their stamp regex by the optional `-CONDVIEWIDX1` (same pattern as earlier rounds); stock-refresh 5/0; gap-proof 9/0; ready-fc 17/0; ongoing-workspace 13/0; ongoing-company-supply 7/0; po-main-ongoing-display 5/0; order-planning-warehouse-allocation exit 0; Ongoing browser 1440/390 PASS. Same as on `35d049f0` (checked in a detached worktree): ongoing-performance 6/1, rollout-policy 13/4, live-confirm-main 26/2 (pre-existing) |
| Codex re-run (v3 review, `28bed3e6`) | 47/47 + 93/93 | six new/fixed suites 47/47; nine adjacent suites 93/93; Ongoing browser 1440/390 PASS; Phase 2 structure 6/6; v3 package and policy hashes re-checked. Not the full sweep, C15, 258 cases or Live |
| Codex re-run (review, cdc467f7/b33f0dc2) | 33/33 | the four new A/B/C suites; Ongoing browser fixture 1440/390 PASS; Codex did not re-run the full sweep or verify the 70 historical failures |

Pre-existing failures (same on base, not fixed here) include rollout-policy, core-bundle identity,
backend-contracts, request-draft-display and several old custom scripts. This is not a full-repo
pass and not the 250 parity cases. C15 was not run.

## Release identity

### Current candidate: v3

```text
Code commit          28bed3e6fb37b7ebbdb6f98c10f962dba4c7a5b8
Release              ai-plan-zero-refresh-20261213-v3
Package              C:/Users/viczh/kmc/wt-azr/output/ai-plan-zero-refresh-20261213-v3/GS-UPDATE/ (local, git-ignored)
APPS_SCRIPT_SYNC_REQUIRED (replace all five together over the complete 77611f73 backend; LF-normalized SHA-256):
01_router.gs                              34134807e817195b1da57b355efb6158a85a678e54d4bd7f97560a3324e74f0d
24_recommendation_orchestrator.gs         5bc39a60d876a3d65247805f73e8fec628145ea22ed3363e67ef7da2545c177d
42_api_v1_recommendation_workspace.gs     ab701acfed09992efcb22cd6d48ebbfa52a0ed37e8b5c20fcdc820ce6c2eb8d0
63_api_v1_system_health.gs                da8d0d8a767bdb8fc8e7f2472f3c192913ec91f18fe146a235adb835701bb3aa
90_generated_supply_planning_bundle.gs    14944e8647b8e0a4d694e8dd0a2a9f1165e5c6e70f25b52b090a34e2b76776d8
BUNDLE_REBUILD_REQUIRED = YES, already done by engineering: 90_ differs from 77611f73 and was generated
  locally (bundle content hash below). The Owner installs the 90_ file from the package as is; nothing
  is rebuilt or hand-edited in Apps Script.
Frontend (index markers -v3): index.html, production-config.js, production-guard.js,
          assets/js/pages/request-order.js, assets/js/api/operation-system-db-api.js
policy_sha256        e0f9fd632e3dbca5b6553427126dec9e0ababeb77ba060e472a641bb7349feea
pre-policies accepted by the v3 frontend: 0c41d5b9… (Live parent), 823a35b9… (v2); AI Plan stays
  disabled by orderAiReady() unless the backend reports exactly e0f9fd63…
bundle content hash  f7ce1fb59315a237af8287b993e4130e0167153fc5f118c263c7a2177a3bee0b
RPO_BUILD_VERSION_   ORDER-AI-QUANTITY-20261211-24-V2-ZEROMONTH1
RECO_WS_BUILD_VERSION_ ends -READYFCZERO1-CONDVIEWIDX1 (pinned in 01_ and 63_, so 42_ must match them)
```

### Alternative (history): v2

```text
Code commit 35d049f0, release ai-plan-zero-refresh-20261213-v2, frontend markers -v2
Package     C:/Users/viczh/kmc/wt-azr/output/ai-plan-zero-refresh-20261213/GS-UPDATE/
GS (four):  01_router.gs, 24_recommendation_orchestrator.gs, 63_api_v1_system_health.gs,
            90_generated_supply_planning_bundle.gs (42_ stays at 77611f73)
policy_sha256 823a35b94d6a2d2fa5f4a0c2e35ef0ad2961a7e54a0125996a3a995fd3d76109; same bundle f7ce1fb5…
```

Never mix the two: no v2 file in a v3 install, no v3 file in a v2 install, no v2 frontend with a v3
backend or the reverse.

New Calculate: **not required** for v3, provided the verified run still passes the existing readiness
and version checks. The gap / admission generation (`GAP_JOB_BUILD_VERSION_`) and 48_ are unchanged;
the 42_ change is display-read code with exact output parity, and `GAP_JOB_BUILD_VERSION_` does not
include the 42_ stamp. The checks before AI Plan are not skipped.

## Owner install of v3 (manual, not done by any agent)

1. Read-only: make sure no AI Plan or gap calculation job is running. If one is, do not cancel or
   recalculate; note its state and choose the install time.
2. In the Apps Script project, replace **all five** GS files with the copies in the **v3 package**
   (01_, 24_, 42_, 63_, 90_). Do not take any file from the v2 package. Save, then create a new version
   of the existing Web App deployment. No schema, Properties or trigger change.
3. Read-only identity check while signed in: `getClientCapabilities` reports
   `policy_sha256 = e0f9fd63…`, `bound_equals_constant = true`, `module_stamps_ok = true`. The Pages
   marker does not prove the backend; the editor files and the deployed Web App version are separate
   evidence.
4. Publish Pages from `28bed3e6` (the five frontend files with markers `-v3`). Until backend and
   frontend both match v3, do not run AI Plan.

## Rollback

- **v3 → 77611f73:** reinstall the `77611f73` versions of **the same five** GS files (01_, 24_, 42_,
  63_, 90_) and the matching `77611f73` frontend, then create a new Web App version. Leaving the v3 42_
  in place with the old 01_/63_ breaks the module-stamp check.
- **v3 → v2:** reinstall the v2 package (four files) **and** the `77611f73` 42_, plus the v2 frontend
  (`35d049f0`), then create a new Web App version and check `823a35b9…`. Switching the URL alone is not
  a rollback.
- **v2 → 77611f73** (only if v2 was installed): the four v2 files back to `77611f73`, plus frontend.
- In every case drafts already written stay as written (for example refreshed to 0). Rollback does not
  undo writes, and real data must not be cleaned to roll back.

## Acceptance plan (needs separate Owner authorisation; not executed)

1. CA / Amazon scope only, AI Plan twice, no Send. Before each run confirm the current run is DONE and
   unchanged and no other job is running.
2. After each run: explicit DONE with complete cursor and counts; read back all CA drafts.
3. Expect: the non-manual 0/60/0 draft becomes 0/0/0 under the same draft ID; the manual T3=40 draft
   keeps Order Qty 40 while its recommendation becomes 0; no new IDs, no doubling, non-CA rows and all
   manual fields unchanged; second run changes nothing further.
4. Only after that: decide on All. Send, formal cancellation and PO writes need their own approval.

## Not proven

Codex's private probe `codex-review-recovery-probe.cjs` asserts the OLD behaviour and does not
extract the new helpers, so it is expected to fail on this tree; the public suite above carries the
reproduction instead.

Live behaviour of this release; that the continue step cannot time out again; that the Live incident responses were timeouts; behaviour on months
written in other formats than those tested; anything outside Order Planning AI Plan.
