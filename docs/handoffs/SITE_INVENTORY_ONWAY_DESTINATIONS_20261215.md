# Site Inventory Self-Fulfilled Incoming Detail

## Scope

Owner authorized this frontend package's commit and main push. No GS deployment, API contract, inventory, reservation, allocation, calculation, or draft write changes. The separately reported AI Plan readback issue is not part of this package.

- Self-fulfilled first-layer On the Way shows one numeric total, without an artificial platform-zero label.
- Positive confirmed totals open a read-only dialog with exact destination warehouse IDs, labels, and receiver-attributed remaining quantities. Confirmed zero is plain zero. Platform, hybrid, and unresolved fulfillment retain their existing presentation.
- Reuses the same loaded exposure snapshot, frozen plan-line receiver lineage, terminal/import inclusion rules, and remaining-quantity projection as the existing first-layer total. No additional API call is made when opening.
- Groups by warehouse ID, not name. Missing destinations stay explicitly unknown; they are not dropped or guessed. Overdue, long-dated, undated, and historical display-only quantities retain their existing display inclusion, without changing supply eligibility or replenishment formulas.
- Detail must reconcile with the same receiver's total. Invalid quantities, stale site identity, incomplete exposure state, and mismatched totals do not produce a fabricated result.
- Native dialog supports keyboard, mobile, Escape, explicit close, backdrop close, and opener focus restoration. Repainting the incoming read or leaving the page closes the dialog. Opening never toggles the expanded row or changes route inputs.

## Verification Boundary

Targeted Node and offline browser tests cover receiver isolation, merged lineage, partial receipt subtraction, terminal and unfinished import exclusion, exact warehouse grouping, known zero versus unknown, escaping, stale scope/total refusal, no extra API calls, and unchanged route input. Desktop and mobile screenshots use synthetic identities.

Related Node tests pass 37/37. Older lazy-exposure, scoped-read, and shipment-card-r5 integration failures were reproduced with the unchanged baseline page source; this package does not claim a full-repository pass. No Live calculation, AI Plan, Send, Submit, Confirm, or data write was executed. Live acceptance requires a separately authorized release and Owner verification.
