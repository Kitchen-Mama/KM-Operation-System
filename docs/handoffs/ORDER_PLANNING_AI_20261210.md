# Order Planning AI / PO Repair (2026-12-10)

## Rollout Pending

The AI frontend/policy changes are prepared and tested locally, not yet pushed to main or deployed. An automatic security review refused adding the old policy to the global identity compatibility list. That change was NOT applied. No compatibility bypass is included in this package.

Do not deploy this new-policy GS package independently of the matching frontend release: either direction of a mismatched rollout can temporarily block Live reads. Await explicit approval for a narrowly scoped compatibility change, or coordinate the backend/frontend update with the owner. Existing Live PO template configuration repair is independent and complete.

## Evidence

- Live `order_planning_gap` has 38 columns and is missing `t1_demand_qty` through `t4_demand_qty`.
- The first sampled rows are dated 2026-12-09; their production ledger columns are blank. A legacy READY label does not prove a current calculation.
- Live policy disabled all four request-driven draft job actions. This release enables only Order Planning scope jobs, not Site Inventory Shipment AI generation.
- The 23 PO LINE_ITEMS controllers incorrectly used `collection_item`. Their field_type cells were corrected to `collection`, read back and compared cell-for-cell. No PO was sent, no document generated and no email sent by the agent.

## Owner GS Update

Replace the ten GS files in this folder together. Do not remove unrelated modules, change access permissions or change triggers.

1. Run `kmPoMainReadOnly20261209()` in the editor. Module identities must match. This is HEAD source verification, not proof of the published deployment.
2. Run `kmPoMainInstall20261209()` once to append missing headers only. It does not recalculate gaps or change business records. Run the read-only check again; require `schema_ready:true`.
3. Update the existing web-app deployment to a new version. Keep its URL and access settings unchanged.
4. Reload the published frontend. Order Planning AI Support is available only after the exact backend policy and scoped capability match.
5. Select one company/country/marketplace and run the existing Order Planning gap recalculation. Wait for DONE; inspect READY/BLOCKED results and the current run timestamp. Do not reuse yesterday's legacy READY rows.
6. Verify Demand Summary and Suggest Order: Suggest Order equals T1 + T2 + T3 Production batch; T4 is visibility only. Missing data is not zero.
7. Click AI Support to create suggestions. The existing resumable job persists draft suggestions and reads them back. It does not Submit, approve, create/send a PO or move inventory automatically.

Production acceptance requires these owner actions. Offline tests do not establish a successful live recalculation or draft write.

## Boundaries

- Start accepts exactly one concrete scope. Continue/cancel require an explicit durable runId. No overwrite-confirmation or planning-cycle override is accepted through the Live gate.
- Existing source-readiness, gap-generation binding, lease, idempotency, manual-edit conflict and schema checks remain in force.
- Site Inventory gap logic is unchanged. Shipment AI generation remains blocked by the Live policy; this was a read-only confirmation request.
- An unauthenticated capability probe returned AUTH_REQUIRED, not an AI capability verdict. The signed-in Live Site Inventory AI Support menu was inspected and exposes only the two recalculation actions, not AI Plan generation.
- `_PO_SCHEMA_BAK_20261209_*` sheets are older schema/data copies, not the active calculation tables. No runtime reference to these names was found in the tracked sources. Keep them until acceptance/rollback needs are resolved; no backup sheets were deleted.
