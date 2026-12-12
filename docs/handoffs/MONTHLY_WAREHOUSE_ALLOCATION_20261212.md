# Monthly Warehouse Allocation

Date: 2026-12-12 (Asia/Taipei). Source parent: 76f7e85b.

## Cause

Order Planning still required legacy destination allocation rules, monthly demand weights and manual inventory shares for self-fulfilled receivers. Site Inventory already uses master-backed membership and KMDWA's STOCK_18D_THEN_FC attribution. A Forecast Driven listing can have valid FC but fail the old procurement supply path with DEMAND_ALLOCATION_RULE_NOT_CONFIGURED, WAREHOUSE_SHARE_UNKNOWN or ALLOCATION_FACTS_NOT_READY.

## Fix

- Both workspace products use the existing canonical collector and KMDWA physical-stock attribution for self-fulfilled receivers. No allocation settings, Script Properties or database rows are written.
- Collection uses real source stock independently of legacy monthly demand readiness. Missing stock, invalid FC, unknown sales rates, ambiguous receivers and unresolved shipment facts remain refusals. Never fall back to zero stock or equal shares.
- The complete connected company/country/SKU component is solved together. Warehouse company, condition/purpose, active membership, lineage-owned incoming and platform reserve rules remain in effect. Like New stays excluded from procurement.
- The shared supply solve uses the existing 90-day demand and 18-day protection policy. The returned procurement line still uses its original monthly calculation context, event prep timing, current-month demand and T1-T4 carton/carry ledger. It is not a Site Inventory result relabelled as monthly planning.
- Product, calculation month, cycle, condition and date separate the allocation cache entries. Daily and monthly projections cannot reuse each other's final result.
- Self-fulfilled procurement also opts into the existing dated historical DISPLAY_ONLY opening-supply view, just as platform procurement already does. It remains incoming at its ETA, never physical opening stock or a receipt.
- This does not change the platform receiver/factory contention allocator or invent a transport ETA. It does not promise every Live row will become READY.

## PO Findings and Owner Dates

Historical opening PO lines with no line/header completion date correctly refuse timing. Filling a valid expected_completion_date allows the next calculation to reevaluate them; a known overdue date uses the existing current-month-end assumption. Missing dates are never assumed overdue.

The Owner requires inspection_date, expected_completion_date and expected_ship_date; supplier_expected_ready_date remains optional. This patch does not replace the completion date with that optional date or change PO writers.

The existing mixed-company Request-to-PO conversion copies the request header company, which can be blank, while each PO line keeps its own demand company and company quantities. PO receipt posts to supplier_warehouse_id + SKU; the factory warehouse master, not the PO header, supplies physical pool ownership. Ongoing admits a blank-header-company PO from its line company and verified date. Do not backfill a mixed-company PO header as ResTW merely because its factory is in CN. This is not a blanket claim that the header has no use: workspace company filters and export/legal-party consumers may still require an explicit company. Those contracts are unchanged and were not end-to-end accepted here.

## Update Set

APPS_SCRIPT_SYNC_REQUIRED, delta from PO Ongoing Timing:

1. 01_router.gs
2. 42_api_v1_recommendation_workspace.gs
3. 63_api_v1_system_health.gs

43_, 13_, 48_ and 90_ are unchanged. BUNDLE_REBUILD_REQUIRED: false. No schema migration.

FRONTEND_GITHUB_PAGES_REQUIRED: index.html, production-config.js and production-guard.js as a matched release. The exact preceding policy can continue its frozen non-AI actions during manual rollout; AI draft job actions require the new identity. Database fingerprint, target checks, module-stamp checks and authentication stay enforced.

Build: node assets/tools/build-monthly-warehouse-allocation-20261212.cjs. Output: output/monthly-warehouse-allocation-20261212/GS-UPDATE/. The manifest records the new policy and normalized file hashes. The agent does not deploy GS or publish the frontend.

After matched frontend publication and manual GS deployment, run Order Planning Recalculate All Sites. Check the new run's reason counts and representative Shopify/Target Plus projections before testing AI Plan. Manual Order Qty is not overwritten by this patch. Verify that date-only historical PO blockers cleared; investigate any remaining specific refusal rather than bypassing it. Site Inventory has its own materialized run and does not refresh simply because Order Planning ran.

## Verification Boundary

The new synthetic regression file covers monthly readiness without legacy settings/sales history, stock conservation and request order independence, daily/monthly cache separation, event timing, lineage-owned incoming, zero/invalid FC, missing stock, unknown Sales Driven demand, warehouse company/purpose isolation, Like New and inactive receivers. PO timing regressions cover blank mixed-company headers and independent optional supplier dates.

Two legacy suites were run and also failed against the unmodified HEAD source with the same failures: order-planning-monthly-projection-consumer-f1-4b-fm3d (old frontend wiring/markup expectations) and supply-planning-recommendation-workspace-f1-4b-a (old per-warehouse fanout and read-count expectations). They are not declared green or silently changed. Current PO-main frontend tests are run separately. This is targeted regression verification, not a full-repository pass or Live acceptance.

No Live recalculation, receipt, shipment, request, PO mutation, trigger change, property change or deployment is performed by this package.

Final targeted regression result: 48 Node test entries passed with zero failures, including 15 new monthly warehouse scenarios within their test-file entry, 13 PO timing cases, 10 current AI quantity-chain cases, 16 current frontend cases and 4 matched-release/guard cases. The file-entry suites also report 930 allocator checks, 78 daily workspace checks, 14 platform monthly-incoming scenarios and 17 stock-owner checks. These internal checks are not additional Node test entries. Two legacy baseline failures remain as disclosed above.
