# Platform Overseas Reserve Repair

Release: `platform-overseas-20261212-v1`. Parent: `9a23dab3`.

## Changes

- Platform listings expose their company/country/condition-scoped physical 3PL reserve. It is not FBA sellable stock and does not gain an invented arrival date.
- Order Planning's Site Inventory display is site stock + all dispatched site-bound incoming + physical overseas allocation. Overseas incoming is not counted twice. Unknown allocation remains unavailable, never zero.
- Monthly procurement excludes Like New/inactive receivers from New stock holds. A real active New self-fulfilled receiver still holds its shared pool, preventing duplicate procurement credit.
- Owner-approved missing-future-year scopes only: ResUS/US/Walmart and KM/US/Target. Materialized rows become SKIPPED with no numeric suggestion. A configured future-year FC row restores calculation, including a valid zero FC row. Invalid existing FC is not hidden as missing.
- The resumable job passes its frozen calculation month to pool eligibility checks.

## Live Data Correction

One KM/US/KM Walmart listing's existing 2026 FC record had a legacy marketplace label and no listing binding. Its unique listing was verified before changing five identity/binding cells. Monthly FC quantities, formulas, validation and all other cell values were preserved and read back. No bulk alias normalization or quantity repair was performed.

## Installation

Frontend changes and GS are a matched release. Replace these five GS files from this package, save, then update the existing Web App deployment to a new version:

1. `01_router.gs`
2. `42_api_v1_recommendation_workspace.gs`
3. `43_api_v1_gap_materialization.gs`
4. `46_api_v1_gap_materialization_job.gs`
5. `63_api_v1_system_health.gs`

Do not replace `00_config`, restricted modules, or the 90 bundle. No trigger/property reset or new schema setup is required. Publish the matching frontend before testing AI Plan. The exact prior deployment remains readable with the frozen non-AI action list; AI Plan requires the matched policy and verified target/module identity.

The candidate is on `codex/planning-campaign-tracking-20261211`, not the primary workspace's main checkout. Review and publish from this worktree; do not accidentally push the primary checkout's older HEAD. The following is a USER-only manual command, not executed by Codex:

```powershell
git -C "C:/Users/viczh/.codex/worktrees/planning-campaign-tracking-20261211/operation-system" push origin HEAD:main
```

After both sides are published, refresh the page and run Recalculate All Sites once. Check the run's terminal status and expanded gap explanations before testing AI Plan. Manual Order Qty is not changed by recalculation. This repair does not submit requests, create POs, receive stock, or dispatch shipments.

## Verification Boundary

Synthetic regression coverage includes physical reserve attribution, company/condition isolation, no doubled incoming, dated T1 receipts, carton rounding, future-year skip/resume, conservative shared-pool holds, and identity gates. Live recalculation, AI generation and GS deployment are Owner actions, not performed by Codex. A synthetic pass is not Live business acceptance.

Final targeted run: 65 Node test entries passed across 13 files, zero failures. Some legacy files contain additional internal scenario assertions, so this is the runner's entry count, not a universal test-suite total. Claude's separate offline checker: 109 synthetic tests passed.

The old `factory-contention-prepass-f1-4b-fm7r2gb.test.js` suite fails in both this candidate and the unchanged parent (same assertions and missing `factoryCoveredQty` fixture crash). It is recorded separately, not counted as a passing test. Browser rendering could not be checked because the local computer-use runtime fails with Windows sandbox error 1920; actual frontend functions were exercised in VM tests instead.

Remote main was verified read-only at `9a23dab3fcdd1c00521966bffc27a2aea6e50bae` during this review. This proves only the parent code was pushed, not that Pages, GS or Live calculations match this candidate.

## Claude Next Stage

The C15 offline-checker stage is complete: 109 synthetic tests were independently rerun successfully. Purpose: validate a future export without modifying business data. It has not validated a fresh Live export, aligned the three environments, or authorized Server implementation.

Next instructions:

1. Freeze the checker feature set and preserve the passing test report. Do not add more speculative checks.
2. Record this repair as a new candidate baseline only after reading its final commit/hash. Keep local code, remote main, Pages, GS editor, deployed GS, triggers and DB export as separate evidence. Do not label one synchronized merely because another changed.
3. Record the specific FC binding correction separately from any general vocabulary/deduplication decision. Do not automatically merge companies, listings, conditions or event identities.
4. Wait for an Owner-provided fresh Live export, source/time metadata and explicit read-only intake authorization. Keep NON_ATOMIC/UNKNOWN evidence where appropriate, use a unique output directory, preserve source hash, and run the frozen checker once.
5. Report completed work, purpose, current gate, blockers and required Owner action after that stage. No Live/GS edits, Git push, SQL execution, deduplication, data conversion, directory cleanup or Server implementation before Phase 1 acceptance, three-environment alignment and Codex/Owner review.
