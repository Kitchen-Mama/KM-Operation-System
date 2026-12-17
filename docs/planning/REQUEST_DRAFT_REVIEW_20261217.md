# Request Draft Review Contract

## Scope

This package integrates the previously local staged SKU/tier cancellation work with
the current Shipment numbering baseline. It changes no forecast/allocation formula
and performs no business operation during release verification.

## Details Period

- The planning horizon starts at the saved calculation date and ends on the final
  day of the last retained request month. It includes current-month remaining FC
  and every intervening forecast month, even when only some months are requested.
- Horizon demand is remaining-month demand plus the saved future monthly demands.
- Horizon net gap is uncovered remaining-month demand plus the saved destination
  gaps through that horizon. Stock and qualified incoming are already applied.
  Overseas/factory coverage is not deducted from this particular metric.
- Selected-month destination gap, overseas/factory coverage and new-production
  need remain separate metrics. They must not be mislabeled as the entire horizon.
- Missing current-month evidence, omitted/unknown incoming or an unreadable scope
  leaves the horizon total unknown. A selected-month value is not substituted.
- Cross-site totals are reference sums, not permission to share stock ownership.
  Monthly explanations remain available under the second-level review.

## Staged Cancellation

Mark/Undo is local to the card and changes no persisted line. Save confirms the
union of the selected SKU/tier line IDs, sends one cancellation command and reads
back the canonical Request once. Quantity/date edits, if present, precede this
command. These are sequential endpoints, not one cross-endpoint transaction.
Unknown/partial responses stop the sequence and require readback before retry.
Cancelled lines remain in history and are excluded from Details/request totals.
Unsaved marks are memory-only; the unload warning is not durable recovery.

## Optional Combined PO

- Default: existing T1 and T2/T3 split conversion.
- A Draft-only Option can select one combined PO. Save persists the choice before
  Submit; changing it after approval or after any PO output is refused.
- Storage: exactly one `KM_PO_GROUPING_V1:` line in `request_orders.note`, followed
  by JSON containing only `mode`, either `SPLIT` or `MERGED`. Missing means SPLIT;
  malformed/duplicate metadata fails closed. Other note text is preserved.
- The existing ScriptLock and Request snapshot/compensation path cover the setting.
  The command compares the expected mode and complete trimmed note before writing,
  then verifies the setting by readback. No table/column migration is introduced.
- A merged PO header has `request_bucket=MERGED`. Every original PO line retains
  its T1/T2/T3 bucket, company, source Request line, quantity, backlink and dates.
  Inconsistent tier dates are not guessed into one header date. Incompatible
  supplier/factory/currency identities are refused unless the existing verified
  purchase-setup contract supplies one consistent commercial identity.
- Conversion recovery detects the expected persisted grouping; an incomplete
  existing output is not treated as complete and no replacement PO is guessed.

## Rollout

Git/Pages publication does not deploy Apps Script. This package requires manual
sync of `01_router.gs`, `13_procurement_handlers.gs` and
`63_api_v1_system_health.gs`. For an environment still on Web App 402, also include
the previous Shipment `12_shipment_handlers.gs` and unchanged generated `90_`
bundle from the same commit; the private cumulative package contains all five.
The bundle is not rebuilt by this package.

The client accepts the exact previous two policy identities for existing actions.
The new PO option requires the exact new policy plus client/server capability flags.
Requests already marked MERGED cannot Submit/Approve/convert through an unverified
older backend. Partial module sync fails the existing stamp check.

Do not downgrade to a pre-grouping backend after merged metadata or PO output has
been saved. Preserve that data and reconcile it before any owner-reviewed rollback;
an old converter cannot interpret the new grouping. No automatic rollback or
business retry is part of this release. Live Save/Submit/Approve acceptance remains
separate from offline tests and static publication verification.
