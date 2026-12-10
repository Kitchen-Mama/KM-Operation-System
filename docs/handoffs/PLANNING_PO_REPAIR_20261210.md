# Planning, Warehouse Picker And PO Repair

## Deployment Boundary

Frontend changes are for main and the local Sandbox R15. Cloud Apps Script deployment remains OWNER-MANAGED.
No Production Confirm, Generate, Submit, stock write, trigger change, or PO correction was executed by the agent.
The prior 39/89/94 Shipment progress update was confirmed deployed by the owner; it is not replaced by this package.

## What Changed

- Warehouse input immediately shows matching options below it. Typing, Enter and Escape never choose a warehouse.
- Unchanged Request resubmission skips the redundant full detail save. Only typed, zero-write lock refusals retry, at most twice. Unknown outcomes never replay.
- Site Inventory = platform stock + dispatched, unreceived shipment quantity for the exact company/country/marketplace/SKU. This is a view composition; engine stock inputs are untouched.
- Overseas Inventory = the site's allocated opening stock + allocated dispatched incoming. Planned/draft shipments are not shown as dispatched stock.
- Daily self-fulfilled warehouse membership follows active same-company/country 3PL masters. Shared lots are allocated once across the connected site group; missing demand holds the group unallocated.
- Each warehouse allocation is floored before summation, without redistributing fractional remainder. Only bounded IEEE-754 calculation dust is repaired before flooring.
- Demand Summary persists the calculation's own T1-T4 demand; no current forecast is mixed with an old stored gap.
- Suggest Order and the Demand Summary total use the same validated T1-T3 production-batch ledger. T4 remains observation-only.
- PO header Save now supports Factory PO No and Supplier Expected Ready. The editor verifies both field acknowledgements and fresh raw DB values before closing.
- PO edits validate the whole patch before writing; a failed write restores affected fields. No quantity, status, line, stock or movement is edited by this path.
- Request-derived PO Order Date comes from Request submitted_at in Taipei, not conversion/Send PO time. Existing dates are preserved.

## Production GS Files

Replace these together in the existing Production project; do not create a new endpoint or change access permissions.

1. [01 Router](../../assets/specs/active/apps-script/01_router.gs)
2. [13 Procurement Handlers](../../assets/specs/active/apps-script/13_procurement_handlers.gs)
3. [42 Recommendation Workspace](../../assets/specs/active/apps-script/42_api_v1_recommendation_workspace.gs)
4. [43 Gap Materialization](../../assets/specs/active/apps-script/43_api_v1_gap_materialization.gs)
5. [46 Gap Job](../../assets/specs/active/apps-script/46_api_v1_gap_materialization_job.gs)
6. [56 First Layer](../../assets/specs/active/apps-script/56_api_v1_ai_plan_first_layer.gs)
7. [63 System Health](../../assets/specs/active/apps-script/63_api_v1_system_health.gs)
8. [90 Generated Core](../../assets/specs/active/apps-script/90_generated_supply_planning_bundle.gs)
9. [95 Owner Installer](../../assets/specs/active/apps-script/95_po_main_install.gs)

The reproducible package is output/planning-repair-20261210/GS-UPDATE, including MANIFEST.json.
Router/client policy changes update the core content identity only; allowed actions, reads, scopes, endpoint and target identity are unchanged.

## Owner Steps

1. Replace all nine GS files, save, and run kmPoMainReadOnly20261209.
2. Run kmPoMainInstall20261209 once. It appends missing headers, never rewrites business rows. This update adds t1_demand_qty through t4_demand_qty to order_planning_gap.
3. Update the EXISTING Web App deployment to the new saved version.
4. Reload the frontend and run Order Planning recalculation for the intended scope. Verify current-cycle DONE/readiness and MERGED_BATCH_V1 output before using AI Plan.
5. For existing blank PO dates, run kmPoOrderDatesPreview20261210 first. Inspect candidates/skips. Only then run kmPoOrderDatesApply20261210 to fill trusted blanks. Missing or ambiguous Request dates remain skipped; dates already present are never overwritten. Pending-receipt fences still apply.
6. Test one intended PO edit and its DB readback. Save never sends the PO or changes inventory.

## Automation And AI Plan Readiness

- The owner confirmed the previous 39/89/94 update was deployed. Automation can be tested with an intentionally prepared eligible Ready-to-Ship shipment, complete allocations and passing preflight.
- The observed previous daily scan only skipped candidates (missing PO allocation, not ready, or preflight blocked). That is not automatic business success; recent successful manual confirmations are separate.
- This work does not rerun any existing shipment job. Judge the next automatic run by per-shipment results, worker/document summary and actual files, not Apps Script Completed alone.
- AI Plan quantity logic is covered offline. A live test of the repaired demand display requires the new GS, headers and a successful current-cycle recalculation. Old/incomplete rows remain visibly unconfirmed.

## Sandbox

Local URL: http://127.0.0.1:59514/
The R15 overlay is derived from verified R14; its guard, UAT endpoint and transport restrictions are preserved.
UAT GS files are separately assembled under output/sandbox-uat-20261210-r15/apps-script in the owner's original workspace.
Do NOT copy the Production router or Production installer into UAT. UAT requires its own existing target/profile guards and the same four added demand headers.
No new R15 cloud backend has been deployed by the agent; local frontend readiness is not UAT backend acceptance.

## Verification

- 163 focused Node tests passed across shipment scheduling, Request/PO transactions, core materialization, guarded reads and UI consumers.
- 70 real recommendation-workspace checks passed with synthetic Sheets data; zero Production business writes.
- 54 warehouse desktop/mobile checks and 28 PO editor desktop/mobile checks passed with all outbound network blocked.
- Four Request date/partial-carton/busy-state browser tests passed at desktop/tablet/mobile sizes.
- The older po-production-orderdate-browser harness depends on an absent historical output directory. The new self-contained po-edit-repair-browser harness exercises current main UI, normalizer and real GS handlers instead.
