# Order Planning AI Plan Quantity Closure

Date: 2026-12-11 (Asia/Taipei). Source parent: 61ac2944, following the published 8a3542a5 release.

## Findings and Fixes

The calculation authority already deducts eligible site stock, dated incoming, overseas transfer and allocated factory supply before merged-carton production. AI Plan must use the stored T1-T3 production batches verbatim; T4 is visibility only. No demand, allocation or carton formula is changed by this patch.

Two integration defects were reproduced using actual published modules and synthetic in-memory Sheets:

- 24_ dropped the canonical recommendation verdict when forwarding to the flat persistence owner. It now transports the verdict unchanged, so unavailable/stale recommendations can refuse a draft write.
- 48_ expected the old flat gap-state object while 47_ returns a checked envelope. DONE run identity was lost and the binding became NONE. It now reads canonical structured readiness, refuses invalid/cancelled/in-flight state and detects a changed gap generation before continuing.

The new cross-layer test covers projection -> materialized row -> bounded AI job -> actual locked flat writer -> actual readback, plus the actual recommendation card. It also covers carton carry, zero need, stale/unavailable verdicts, changed run identity and preservation of manual Order Qty.

## Quantity Authority

Demand is not the order quantity. Each period's platform gap is reduced by its eligible supply; remaining new-production need goes through the canonical merged-carton planner. AI Plan's total is the sum of T1-T3 batches. Existing surplus and newly purchased quantities are not added together as an order recommendation. User-edited quantities remain the execution authority after saving; regenerating recommendations does not silently overwrite them.

This is quantity verification, not proof of on-time delivery. Missing lead/transit time remains TIMING_UNVERIFIED. Neither a READY row nor a DONE AI job alone proves that the full latest cross-site calculation completed or that saved drafts were read back successfully.

## Deployment

APPS_SCRIPT_SYNC_REQUIRED (delta from the prior campaign/tracking GS package):

1. 01_router.gs
2. 24_recommendation_orchestrator.gs
3. 48_api_v1_request_order_draft_job.gs
4. 63_api_v1_system_health.gs

The cumulative package for an installed V10 also includes the prior 20_campaign_write_handlers.gs and 90_generated_supply_planning_bundle.gs, for six files total. 90_ is unchanged by this patch; no bundle rebuild is needed. Use the cumulative package if the prior campaign/event GS update was not installed or is uncertain.

Policy SHA-256: `1e2012c92c42746ca4047eee3eee1c6e4c465c26e3cee03adb088b7d3b599f8f`.
24_ stamp: `ORDER-AI-QUANTITY-20261211-24-V2`.
48_ stamp: `ORDER-AI-QUANTITY-20261211-48-V2`.

Replace the selected set together in the existing correct Live project, save, and update the existing Web App deployment. No DB/schema migration, property clearing, trigger reinstall, shipment/PO command or endpoint replacement is part of this update.

FRONTEND_GITHUB_PAGES_REQUIRED: index.html, production-config.js, production-guard.js. The frontend accepts exact previously supported identities for their existing non-AI actions, but AI draft job actions require this corrected GS policy. Do not remove the identity/module/target gates to make a partially updated project work.

GIT_ONLY: regression tests and package builder. DOCUMENTATION_ONLY: this handoff and Claude's next-task brief. Business data and replay reports remain ignored; no real business row is included in the package or commit.

## Verification and Acceptance Boundary

Passed locally: 9 actual-module cross-layer scenarios; 12 release/guard cases; 14 monthly-incoming cases; 14 listing/condition cases; 78 daily-warehouse checks; 50 flat/weekly coexistence checks; 16 Order Planning frontend cases; 6 gap-lease scenarios; 4 V9 identity cases; 2 campaign release cases. Restoring either old 24_ or old 48_ makes the new cross-layer regression fail, confirming that both defects are covered.

Three legacy suites still fail against both this candidate and the unchanged 61ac2944 baseline: request-order-draft-job-f1-4b-fm6r4e2b2 (old fixture lacks a valid merged production ledger); request-order-flat-v2-write-textformat-and-truthful-result-f1-7n-fa-3c-r5c (fixture does not load the existing ra10FormatMonths_ dependency); recommendation-gap-readiness-f1-4b-fm6r1v (old NONE/DONE fixtures and retired raw-gap total contract). They were not rewritten or counted as passing. This is not a full-repository green-suite claim.

The unauthenticated Live capabilities probe returned AUTH_REQUIRED, not deployment evidence. GS installation remains unverified and user-owned; frontend publication cannot substitute for it.

No agent-generated Live draft, Request Order, PO, stock mutation, shipment or campaign is part of this verification. Live data was inspected read-only. Current rows may still belong to a prior or cancelled global run; this release does not mark them DONE or approve their allocations.

After manual GS deployment: verify the target/version first, complete the intended gap recalculation, then invoke AI Plan in one explicit Company/Country/Marketplace scope and inspect its saved draft readback. If the gap run is cancelled/in-flight, a row is not of that run, the ledger is invalid or readback fails, do not claim AI Plan business acceptance or retry business writes blindly. This final Live business acceptance remains user-owned.

Rebuild the package with `node assets/tools/build-order-ai-quantity-20261211.cjs`. Output is under `output/order-ai-quantity-20261211/`, ignored by Git.
