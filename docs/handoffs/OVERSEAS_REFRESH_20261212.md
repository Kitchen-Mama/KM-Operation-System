# Overseas Allocation Display Refresh

Parent: `938d9148`. Frontend release: `overseas-refresh-20261212-v1`.

## Reproduction

The overseas display independently rejected READY allocations after five minutes. Ongoing completion repaints every visible allocation cell, so a valid previously confirmed overseas share could turn into Unallocated solely because of elapsed time. The stock snapshot still existed and no new allocation failure was needed. This is the overseas counterpart of the shipment TTL defect; the preceding repair covered Site Inventory, not this branch.

The new tests reproduce an expired 320 physical + 80 incoming allocation, finish an Ongoing read, and require the cell to remain 400 with an Updating label while a stock-only refresh is queued. No real workbook or Live calculation was used.

## Repair

- Expiry schedules a stock-only refresh without erasing the last confirmed site allocation. Both the total and its expanded warehouse reconciliation are visibly marked as a prior confirmation while updating or after failure.
- A failed/malformed refresh keeps the named error and the prior number as Not refreshed, never as a newly confirmed allocation. A first failed read still shows Unallocated, with no fabricated zero. Only explicit EMPTY evidence may replace a former nonzero allocation with zero.
- Cached LOADING requests remain single-flight past five minutes. Settled cache TTL begins at completion. New responses are tracked by receiver adoption, so a stale READY object cannot hide a missing/wrong-product/wrong-date result or prevent a verified EMPTY update.
- Search/epoch supersession fences scheduled refreshes and stale responses. Ongoing reads never modify physical allocation quantities, manual quantities or notes.

This is a presentation lifecycle change only. It does not change allocation, PO timing, supply accounting, materialized gaps, AI readiness or Send semantics. A prior display snapshot is never supplied to the calculation engine.

## Calculate, AI Plan and Send

The intended workflow is Calculate to a verified completed run, then AI Plan from the matching materialized `order_planning_gap` results, then Send from the generated draft. Completion of the individual display-only Ongoing/overseas reads is not an input to those backend quantities. Actual RUNNING/FAILED/CANCELLED_PARTIAL jobs, BLOCKED gap rows, mismatched run/cycle or failed readiness must not be dismissed as a cosmetic delay. No new automation or bypass is introduced.

## Release

**APPS_SCRIPT_SYNC_REQUIRED: none. BUNDLE_REBUILD_REQUIRED: false.**

Publish `assets/js/pages/request-order.js` and the matching `index.html` cache key after the complete parent `938d9148` release. The prior four-file GS deployment remains required, but this follow-up adds no GS, policy, schema, properties, triggers or business-data changes. No backend calculation needs to be restarted solely to fix this display.

USER-owned publication, not executed by the agent:

```powershell
git -C "C:/Users/viczh/.codex/worktrees/planning-campaign-tracking-20261211/operation-system" push origin HEAD:main
```

Verification: **23 files, 205 passing Node test entries, 0 failed**, plus offline Playwright at 1440px and 390px. Browser fixtures exercise the actual Ongoing completion callback repaint, preserve the expired overseas total with an Updating label, then adopt the new stock-only response without a duplicate request. Status text fits the fixed-height row and manual input remains unchanged. The full page passes `node --check`.

These are synthetic/offline checks, not Live acceptance. The prior legacy factory-contention test failure documented in `ONGOING_PERFORMANCE_20261212.md` remains outside this display change; the entire repository suite is not claimed passing. No frozen checker, intake, real export, Server implementation or restricted module was touched.
