# Ongoing Performance and Stock Refresh

Parent: `96863b40`. Release: `planning-ongoing-performance-20261212-v1`.

## Evidence and Scope

The Owner reports an active calculation and persistent Ongoing Recalculating. The screenshot shows Calculating 0/12, which may be the factory pre-pass before company-slice progress starts. The screenshot alone does not prove a timeout, a restarted job or the exact Live bottleneck. No Live run was cancelled, restarted or timed by the agent.

Confirmed source-level excess work:

- Factory pre-pass candidate SKUs were filtered **after** complete marketplace recommendations had already been computed. A server-internal SKU allowlist now reaches the canonical handler before expansion, including every pagination call. It is not a client payload option. The complete competing site graph for each selected SKU remains intact.
- Ongoing baselines unnecessarily computed forecast-only clean-sales diagnostics and unused display/AI horizons. An explicit internal baseline flag skips that auxiliary work, reuses the condition-scoped row cache, and converts the raw forecast table once outside the site loop. Sales-driven demand still resolves its real rate. Monthly demand, current-stock credits and the allocation authority are unchanged.
- Ongoing display requested a full procurement recommendation. `ONGOING_DISPLAY` now returns only the dated canonical PO allocation/admission, avoiding the additional requested-site procurement and overseas presentation pass. The global baseline needed to protect company demand still runs; it is not replaced by raw PO sums or a pool-per-site shortcut. The frontend requires the purpose echo.

Also included: the five-minute shipment-cache lifecycle repair in `PLANNING_STOCK_REFRESH_20261212.md`. Last-confirmed quantities remain visibly labelled during refresh/failure; no stale display snapshot enters planning or AI.

## Rules Kept

Three company rights, unfinished quantity only, completion-next-month with a T2 floor, own T2/T3 protection before legal surplus, unknown-owner donation refusal, Like New exclusion, exact stock/incoming column separation, source immutability, manual quantities/notes and existing checked AI readiness all remain unchanged. No new schema, storage, allocation formula, checker rule or Server implementation is introduced.

The cross-company plan is still necessary. This change removes duplicate/unused work; it does not promise instant calculation or prove the current Live job completed. A future persisted result-read design would need explicit run/snapshot lineage and is not silently implemented here.

## Install

Replace these **four GS files together**, as a delta from complete `96863b40`:

1. `01_router.gs`
2. `42_api_v1_recommendation_workspace.gs`
3. `43_api_v1_gap_materialization.gs`
4. `63_api_v1_system_health.gs`

Publish the matching frontend, save GS and update the existing Web App deployment. Bundle 90 and module 46 are unchanged. No properties, triggers or business rows need manual editing. The exact parent policy is allowed for non-AI reads; AI requires the matched policy and existing checked run readiness. No calculation rule version is changed because output semantics are retained.

If the Owner's old job is still RUNNING, do not repeatedly press Start. Confirm its current status and let it terminate or use the existing Cancel action and confirm cancellation before the Owner installs/restarts. Never infer terminal status from a display timeout alone.

USER-owned publication, not executed by the agent:

```powershell
git -C "C:/Users/viczh/.codex/worktrees/planning-campaign-tracking-20261211/operation-system" push origin HEAD:main
```

## Verification

Targeted regression: **22 files, 200 passing Node test entries, 0 failed**. Offline Playwright fixtures pass at 1440px and 390px: the last-confirmed number persists through expiry and a slow refresh, status text fits the fixed-height row, the same request is not duplicated, and manual input stays unchanged. Network requests were blocked in these fixtures; this is not Live acceptance.

An independent in-memory comparison against `96863b40` matched **18 complete public recommendation lines** across six scenarios and three companies (including self fulfillment, current stock and different completion months), not just totals.

Additional legacy suite `factory-contention-prepass-f1-4b-fm7r2gb.test.js` fails both this candidate and parent `96863b40` with the same I/K2/K3 assertions and line-107 missing `factoryCoveredQty` crash. Parent GS source was loaded from Git into memory without checkout or rewriting files. This suite was not weakened or counted as passing. The entire repository suite is not claimed green.

No frozen C15 checker or intake was run or edited. PO date/status resolution is unchanged by this diff; the previously documented factory-owner-header discrepancy remains, not a new compatibility approval.

For Claude: document only the new source, narrowed pre-pass, display-purpose separation and stock-refresh lifecycle. Preserve prior behavior as history. Do not turn local parity evidence into Live acceptance or claim that 0/12 proves a timeout. All other pending decisions and intake gates remain unchanged.
