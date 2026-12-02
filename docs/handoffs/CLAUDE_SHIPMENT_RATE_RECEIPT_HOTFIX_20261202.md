# Shipment Rate Receipt Hotfix - 2026-12-02

## Scope And Cause

This is an isolated Main hotfix on top of `65740b19`, not the R15 integration candidate. The owner explicitly authorized the DB repair and push to Main.

The affected ready-to-ship row carried a rate-card ID and an inherited estimate, but its `rate_card_version` was blank. `createShipmentFromApprovedPlan_` in `12_shipment_handlers.gs` copies the plan's exact quote into the new shipment without issuing a shipment-selection receipt. A copied plan estimate is not proof that the shipment's own quote was selected. This explains the observed row shape; historical user clicks were not independently reconstructed.

`handleShipmentRateCardOptions_` correctly returned `current.state = NONE`, `chosen = false` and `RATE_CARD_ALREADY_RECORDED`. That last code explains why the automatic no-quote route is unavailable, but the page displayed it as a generic shipping-service error with no recovery instruction.

## Repair And Verification

- The existing Production UI's explicit **Use this rate card** command was used once for the original matching quote. Its existing locked server writer issued and read back the selection receipt. No receipt was fabricated or written directly through Sheets.
- A bounded native Sheets read before and after, using the same unformatted representation, showed changes only to `rate_card_version`, `updated_at` and `updated_by`.
- The same rate, estimate, currency, quantities, dates and `ready_to_ship` status remain. The UI now shows **Chosen** and a current execution estimate.
- Confirm/dispatch was NOT submitted. Stock, PO allocations, routes and generated documents were not modified by this repair.
- The read-only document diagnostic still reports `FINAL_OUTPUT_PO_ALLOCATION_QTY_MISMATCH` before PO preparation. This is not proof of a second DB defect: the normal final-confirm sequence in `shipping-history.js` first saves execution fields, then calls the canonical shipment allocation writer, then dispatches. That sequence was not executed or bypassed. Successful dispatch and document generation are NOT claimed.

## Code Change

Only `_shCostPendingMessage_` changes runtime behavior:

- Recorded card with `NONE` or `UNREADABLE` selection: explain that its receipt is missing/unreadable and direct the operator to **Transport rate card > Edit > Use this rate card**, after reviewing the matching quote.
- `PENDING`: require checking the saved outcome first, without encouraging a blind retry.
- `COMPLETE`, `STALE`, unknown pricing, no-rate policy and dispatch gates remain unchanged. No automatic selection or dispatch was added.

The `shipping-history.js` entry token in `index.html` is now `shipment-rate-receipt-20261202-v1`. The PO200 cache test changes only that entry-point expectation; its importer token and business assertions remain unchanged.

## Evidence

Local, fake-data evidence only unless explicitly stated above:

- New `shipment-recorded-rate-recovery.cjs`: original implementation failed 3 of the initial 4 message tests; repaired implementation passes all 5 tests, including the real options/selection/receipt path with labelled tax-only fixtures.
- Seven focused suites: Node test runner reports 50 passing tests, zero failures. Includes no-rate policy, receipt recovery, PO200 cache, Weekly duty snapshot, quote policy, draft repricing and carrier maintenance. The two custom harness suites also report their own internal assertions.
- `shipment-no-rate-browser.cjs`: 20 checks pass at widths 1440 and 390. Missing/unreadable/pending receipt blocks the real page's Confirm preflight with zero extra writes; no outbound browser requests. This is local Chrome with fake DB, not live dispatch acceptance.
- No full regression sweep is claimed.

## Claude Next Steps

1. Read this handoff before further Main integration. Merge the latest Main hotfix once after checking ancestry; do not cherry-pick it into an already merged line.
2. Preserve this page's new cache token and receipt-specific guidance alongside the existing DUTY2 and cargo-type changes. Keep each other page's correct token.
3. Rerun the affected suites above on the merged candidate and retain all receipt, no-quote and dispatch protections.
4. Do not bulk backfill receipts, change carrier terms, provision columns, deploy Apps Script or dispatch shipments as part of integration.
5. R15, S/Q2, BC, Chat and the paused JP reservation remain outside this hotfix.

`APPS_SCRIPT_SYNC_REQUIRED = NONE`

`BUNDLE_REBUILD_REQUIRED = NO`

Production Apps Script version 364 is unchanged. This task's code release is a front-end Main push only. To undo the front-end change, revert its isolated commit; doing so does not undo the verified DB selection. Never clear a valid live receipt merely to match an old blank value.
