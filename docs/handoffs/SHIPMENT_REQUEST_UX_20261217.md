# Shipment And Request Draft Review

Status: local candidate. No Live business mutation or Apps Script deployment performed by this package. Publication and Live acceptance are separate checks.

## Shipment Merge

The consolidation writer now accepts zero physical cartons only for a fully validated mixed-carton member whose entire quantity belongs to a shared box. The representative retains physical-carton ownership. Ordinary zero-carton rows, missing validation, changed quantities, malformed groups and incompatible combined packing are refused before mutation. Existing locks, reservation reconciliation, lineage and readback remain in place.

## Request Details

Three expandable summaries share the same selected request-month scope: demand, inventory credited to those months, and suggested production batches. They are not the approved quantities. Current-month and earlier demand consume supply first; the dated, monthly trace remains under Gap Details. Cross-site totals are reporting sums, not a shared inventory pool.

Credited supply = destination coverage + allocated overseas coverage + allocated factory coverage + used prior-production carry. Suggested quantity includes carton rounding. Opening stock and qualified incoming are reference quantities, not an additional deduction. A missing source remains unknown; source-specific consumption is not fabricated when the saved trace only proves combined coverage. No forecasting or allocation formula changes.

## Add SKU

Draft-only Add SKU stages a canonical, non-terminal SKU, T1/T2/T3, an explicit month and company quantities. Save uses the existing line-quantity command and one canonical readback; Submit requires a prior confirmed Save. Local additions can be removed without network writes. Existing dates, unsaved edits, cancellation intent and per-card locks are retained.

The existing line note stores a bounded manual-add marker. Under the same transaction lock, exact replay reuses a complete matching line/source pair; mismatches, missing source evidence, stale master data and duplicate keys refuse before writes. New manual sources have no inferred site or gap lineage. Existing company-allocation behavior is unchanged for requests without the new marker.

## Compatibility

No action or table is added. The production identity includes a positive manual-SKU capability, and both UI and fetch guard require the exact new policy before sending that payload. Exact prior release identities retain their established operations and PO grouping behavior. Partial GS synchronization fails closed.

Apps Script files requiring synchronization as a coherent set: 01, 12, 13 and 63. Bundle 90 is unchanged; it is included only in the cumulative local update package. No automatic Apps Script push or deployment is performed.

The presentation and seven-category redesign remain on hold. This package does not change Gate decisions, WP-1a, G-3 or cross-company allocation rules.
