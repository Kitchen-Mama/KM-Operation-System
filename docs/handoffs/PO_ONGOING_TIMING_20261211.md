# PO Ongoing Timing

Date: 2026-12-11 (Asia/Taipei). Source parent: 6aabbedf.

## Cause and Owner Rule

An issued PO can have a valid header expected_completion_date and a blank line expected_completion_date. The workspace previously passed only the line date to the ongoing runtime. That makes the unreceived quantity ONGOING_ETA_UNRESOLVED even though the PO workspace displays a date from the header. Expiry itself did not produce that refusal: valid old incoming dates already carried through the time-phased engine.

Owner now explicitly permits overdue, uncompleted PO quantities to be planned as completing in the calculation's current month. This is a planning assumption, not proof of production, factory receipt, shipment or destination arrival.

## Read-Side Fix

- Keep the existing consistent-read lock, unique-header, status and line-drift gates.
- Prefer an explicit line expected_completion_date. If it is blank, use the verified unique PO header's expected_completion_date. An explicit invalid line date never falls back; an explicitly conflicting header company cannot lend a date.
- Normalize actual Date cells with the target spreadsheet timezone; textual dates must be real YYYY-MM-DD dates. Both dates blank or invalid still refuse supply timing.
- When a valid date is earlier than the explicit calculationDate, use the end of that calculation month as its effective planning date. Do not use the browser clock. Non-overdue dates remain exact; future-month supply is never accelerated.
- Keep originalDate, effectiveDate, dateSource and the OVERDUE_CURRENT_MONTH_END assumption on the ongoing events and workspace line. Materialized notes identify header fallback and overdue assumption, subject to the existing bounded-note contract.
- Keep quantity and receiver allocation under KMSF/KMOOP/KMOOR. Only ordered minus completed enters ongoing supply. Received/shipped quantities are never recreated. A future-factory-ready date is not an FBA arrival ETA.
- No input snapshot, PO field, physical stock, received count, manual order quantity, trigger or property is modified. Historical rows need no direct backfill. Header edits become visible through the read-side fallback while a blank line remains blank; explicit per-line schedules remain authoritative.

Like New exclusion remains in place. Missing dates are not replaced by an assumed date; only known overdue dates can be rolled forward.

## Update Set

APPS_SCRIPT_SYNC_REQUIRED, delta from the New-Only Planning package:

1. 01_router.gs
2. 42_api_v1_recommendation_workspace.gs
3. 43_api_v1_gap_materialization.gs
4. 63_api_v1_system_health.gs

The cumulative package also contains unchanged 20_, 24_, 48_ and 90_ from preceding releases. No bundle rebuild or schema migration is required. 13_ is unchanged: this is not a new PO write operation.

Policy SHA-256: `94ae91bcf9074cd7bba7de7bb7e0f8493993b3bba2173efead76ef4cd2bb0a80`.

FRONTEND_GITHUB_PAGES_REQUIRED: index.html, production-config.js and production-guard.js. Update frontend and GS as a matched release. The exact preceding policy remains accepted only for frozen non-AI actions; AI job actions require the new identity. Do not bypass target/module/auth gates.

Build: `node assets/tools/build-po-ongoing-timing-20261211.cjs`. Output: `output/po-ongoing-timing-20261211/GS-UPDATE/`, ignored by Git. Save the four delta GS files together in the correct project and update the existing Web App deployment. Do not reset jobs, install triggers, change endpoints, post receipts or delete data as part of this release.

## Verification Boundary

Synthetic tests execute the actual public GS modules, the actual ongoing chain, the consistent-read locks, monthly projection and gap mapper. They cover header fallback, line precedence, overdue dates, year rollover/leap February, partial receipt, fully received quantities, invalid/missing dates, Date timezone, duplicate/missing headers, read drift and lock refusal, company isolation, multi-line independence and source immutability.

The selected local regression run passed 96 Node test entries, including 11 new timing scenarios, the unchanged 14 monthly-incoming cases and 78 daily-warehouse checks, actual AI quantity-chain tests, listing/condition isolation, version gates, lease and monthly/weekly coexistence tests, plus the unchanged pure ongoing runtime and timing-adapter suites. This is not a full-repository green-suite claim. The projection-to-recommendation case verifies the remaining T1-T3 batch total after known ongoing supply, rather than treating FC demand as the recommendation.

After matched publication/deployment, rerun the intended gap calculations and inspect notes and quantities before AI Plan. A PO whose only defect was a blank line date with a valid unique header should no longer be ONGOING_ETA_UNRESOLVED. Other failures remain refusals. Existing materialized rows are not changed by deploying code alone.

No Live recalculation, business write or cloud deployment is part of local verification. The synthetic result does not prove Live business acceptance. Do not automatically send requests, issue POs, receive stock or execute the reserved test shipment.
