# Request Factory PO, Notes And Three-Block Review

## Scope

Owner authorized implementation and push. No Live business operation or GS
deployment is performed by the agent. Handbook prototypes are not included.

## Factory PO

Approve opens a required Factory PO form before any mutation. Active positive
T1 and T2/T3 groups each have an input; MERGED has one. Cancel or Escape sends
nothing. Existing card locks and unknown-outcome readback gates still apply.

The existing status action accepts `factory_po_numbers`. It validates the exact
active group set and bounded plain-text values before changing approval. The
existing locked transaction saves a versioned `KM_FACTORY_PO_V1:` record in the
Request header note together with approval. No new table, column or action.

Conversion reads that durable intent, validates it against the current groups,
and writes each Factory PO directly into `purchase_orders.po_no`. System-owned
`km_po_no` and the legacy generated `purchase_order_no` remain unchanged.
There is no second header-update command after conversion. Recovery reuses the
existing PO; a different persisted Factory PO is refused, never overwritten.
Legacy requests without the new intent retain their established conversion.

The positive `request_factory_po_enabled` capability requires the new router
and procurement contract. The frontend and fetch guard refuse the new payload
on an old or unverified backend. Existing production policy, action allowlist
and module stamp values are unchanged, avoiding a new whole-site identity
mismatch while the two GS files await manual synchronization.

## Notes

The old UI wrote line notes but did not render them on the card. Saved notes
now appear below the relevant tier, grouped by identical text and labelled by
SKU. HTML is escaped. Manual-add machine markers are hidden in the presentation
but retained in storage. Add Note appends to the existing note rather than
replacing its marker or previous human text. Tier-specific dirty-state keys now
identify their tier explicitly.

## Layout And Evidence

Desktop shows SKU Details, T1 and T2/T3 as three equal-width blocks in one row.
Narrow screens stack them. SKU Details has five columns: SKU, total stock, total
demand, suggested quantity and approved quantity. Company editing remains in
the tier blocks and allocation drilldown, not in a repeated overview column.

The reported screenshot still showed a read in progress, not a completed empty
result. Previously all site reads ran serially and no SKU result was published
until the entire card finished. The reader now runs at most two scope workers
per card, deduplicates same-scope reads and publishes completed evidence as it
arrives. Missing or failed evidence is labelled, never synthesized as zero.
Source epoch, sequence and token checks reject outdated results. This does not
prove the reported Live SKU has complete saved evidence; no Live read was done.

## Verification

- Focused Request UI/incoming/cancellation suites: 89/89 passed in one run.
- Factory PO, policy, manual-SKU and transaction suites: 118/118 passed in one
  run, including approval rollback before/after landing and idempotent recovery.
- Chrome fixture screenshots cover desktop and narrow layout and modal sizes.
- These are offline checks, not all-repository or Live business acceptance.

## Manual GS Update

`APPS_SCRIPT_SYNC_REQUIRED`:

- `01_router.gs`
- `13_procurement_handlers.gs`

`BUNDLE_REBUILD_REQUIRED = false`. Do not copy 90 or unrelated older packages.
Copy the two complete matching files into the existing production GS project,
save both, and update its existing Web App deployment. Do not change endpoint,
DB target, Properties or triggers. Refresh the page only after preserving any
unsaved edits. Read-only verification after refresh:

```javascript
JSON.stringify(await KM_PRODUCTION_GUARD_.ready().then(() => ({
  verdict: KM_PRODUCTION_GUARD_.verdict,
  policy: KM_PRODUCTION_GUARD_.identity?.policy_sha256,
  factoryPo: KM_PRODUCTION_GUARD_.identity?.request_factory_po_enabled
})))
```

Expected: VERIFIED, unchanged production policy, factoryPo true. This is a
capability check, not cloud source-byte verification or approval/PO acceptance.
Until synchronized, note/layout improvements work but the new approval flow
visibly requests the GS update and sends nothing.
