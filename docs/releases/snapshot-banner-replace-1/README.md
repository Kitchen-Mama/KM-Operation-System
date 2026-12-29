# Snapshot Banner / Replacement Follow-up

Owner requested removal of the remaining allocation-loading technical line and replacement instead of accumulating Snapshot rows. Based on fixed sales-channel-2 manifest 2e0e803f3fc9ab37bf265995bb62c50738b351d6a22277cf9c2b7d96a136c796; all 355 source members matched before copying. The old package is unchanged.

## Changes

1. Ordinary Snapshot states no longer create/show the technical banner above Site Inventory, including LOADING/NOT_READY/STALE/ERROR. Existing old banner content is cleared. Actual cell/read error states remain, and an explicit display-only preview keeps its safety warning. The loading progress no longer borrows allocation-specific backend copy.
2. GS98 publication cleanup keeps exact unit + generation pairs, not whole generations. A partially failed unit keeping g1 no longer retains all other units' g1 duplicates. Each completed publication replaces old rows of successful units; failed units retain their last published success. Orphan/failed staging is removed. Active staging is protected.
3. Readers still follow validated publication pointers. New rows are staged while computing, so old/new may temporarily coexist during an active run. We intentionally do not clear the entire sheet at job start: a failed calculation must not erase the last successful Snapshot. After cleanup completes there is only the current published version per unit, not historical batches. No new staging Tab is added.
4. Cleanup failure is reported as CLEANUP_SKIPPED, not falsely called successful replacement. Corrupt or incomplete publication state prevents deletion.

No allocator, FC formula, sales formula, API contract, action policy, daily schedule or recommendation gate changed. GS01/42 independent-sales and stable-page-order repairs from a46f6e1e remain required. This follow-up adds GS98 to the Owner update set; do not use the older two-file-only instruction as the final set.

## Owner Update / Test

Update 01_router,42_api_v1_recommendation_workspace and98_api_v1_site_allocation_snapshot from the final delivery folder. Save and update the existing /exec deployment with a new version. If 01/42 were already updated to a46f6e1e, only98 changed since then. The production sales reader is in01, so100 is not required for sales and can be removed after01 is installed. Do not change other GS/DB/schedules.

After deployment, when no Snapshot job is active, run runDailySiteAllocationSnapshot once or await the existing daily run. Do not repeatedly start the gap one-shot chain. Wait for worker continuations and final publication/cleanup. Completed editor invocation alone is insufficient.

Verify no ordinary allocation technical banner remains; Avg Sales is independent and numeric where the sales basis is valid; US/Amazon's overseas unit publishes after the EBay ordering repair; CN/TW and details agree; Order Planning stocks load; five-minute cache invalidation still works. Compare final Snapshot unit/generation pairs after a second successful rebuild: old pairs for successful units must not remain. During RUNNING temporary staging is expected. Do not delete sheet rows manually.

## Evidence / Limits

New synthetic cases reproduce the old partial-generation retention bug and test successful replacement, partial failure, idempotency, active staging, corrupt control state and deletion failure, plus all banner states. Existing functional/structural suites are rerun, not replaced.

First run replace-formal-1: 476/478 functional,13/13 structural,errors/guard/scope0. Failures were token expectation X16 and source-preservation SA-44 still declaring the old scope. The old receipt remains. Their assertions were updated for the new cache token and explicitly declared cleanup block; independent tests retain exact surrounding-source checks. No missing data was converted to0.

No production function,GS write,DB write,schedule change or deployment was performed by Codex. New live GS and numeric acceptance remain Owner pending.
