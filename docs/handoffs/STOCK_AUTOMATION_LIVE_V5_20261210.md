# Live Stock Allocation and Shipment Automation V5

## Install

- Live only. Replace 01 / 32 / 34 / 39 / 42 / 43 / 63 / 89 / 90 / 94 together; optionally add the read-only 97 diagnostic. Update the existing deployment, retaining its URL and access settings.
- 34 / 39 include the already accepted proof-matching snapshot recovery V2. Do not roll them back while installing this package.
- No DB columns, installer, trigger reset, schedule change or second Confirm is needed.
- Do not copy these production 01 / 63 files into Sandbox.

## Stock Acceptance

- Existing eligible warehouses and SKU fulfillment mappings define the receiver pool. No eligibility or business master is changed by this release.
- Shared opening stock funds the 18-day base first, then residual stock follows the existing 90-day demand basis. Each warehouse share is floored. Floor remainders and zero-demand pools remain explicitly unallocated, never rounded up or allocated arbitrarily.
- The whole connected component is solved even when only one site is selected. Missing demand for a participating receiver blocks that component; an absent SKU mapping is not an eligible receiver.
- Read each warehouse allocation and its site reconciliation in the expanded stock detail. In-transit supply is separate from physical opening stock.
- Old materialized gap rows are stale after the policy change. On Live, run the normal all-site gap recalculation before comparing recommendation quantities.
- This is planning allocation only: no inventory movement, PO submission, approval or Send PO is automatic.

## Shipment Evidence

- FBA15GMX418R document-only job SCJ-B8BF0633EBD1 completed at 2026-12-10 16:31:50 Taipei. Both required classes have generated source and PDF IDs in the live registry.
- Its root cause was the document shipping label being unresolved after dispatch when rebuilding a missing snapshot. A later quote cannot replace the earlier Confirm decision. V2 reconstructs only the historical label whose complete digest matches the persisted Confirm proof.
- ZERO_QUEUED means no active work, not that all historic jobs succeeded. V5 reports unresolved latest document failures separately, deduplicating retries and excluding older failures after a newer recovery.
- ALREADY_RAN retains the original same-day scan summary and refusal samples. It does not reset the daily run journal or replay acceptance.
- The 2026-12-10 early scan's nine skips are not explained by the supplied aggregate log alone. Run auditShipmentAutomationReadOnly20261210 from 97 to obtain its retained items and reason codes without scanning or writing.
- A terminal business-data refusal stays manual. Fix its named cause, then use Generate Documents once; do not repeatedly Confirm or blindly reset failed jobs.
- A completed single shipment is not evidence that a future scheduled scan has passed. Accept the next scheduled scan and document worker using accepted/completed counts and required class outputs.
