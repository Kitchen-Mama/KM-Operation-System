# Order Planning AI / PO Repair (2026-12-10)

## Owner-Approved Rollout

The owner explicitly approved exact previous-policy compatibility on 2026-12-10. Only policy `a258fd47865482ba1a197a759ed3bd4d9012c7e1d32ca6eedad219f518c5b7a5` and its frozen pre-AI action snapshot are preserved. All identity, DB, module and password write checks remain. The four new AI actions require the exact new policy and scoped capability; even an old deployment advertising that capability cannot enable them.

The matching frontend may be published first without interrupting that exact prior deployment. The owner then replaces/deploys GS; AI stays hidden until the new backend verifies. No cloud GS update or deployment is performed by the agent. Existing Live PO template configuration repair is independent and complete.

## Evidence

- Live `order_planning_gap` originally had 38 columns and was missing `t1_demand_qty` through `t4_demand_qty`. The agent appended these four headers at AM1:AP1 on 2026-12-10, verified the readback and preserved existing cells. No business values were filled or recalculated.
- The first sampled rows are dated 2026-12-09; their production ledger columns are blank. A legacy READY label does not prove a current calculation.
- Live policy disabled all four request-driven draft job actions. This release enables only Order Planning scope jobs, not Site Inventory Shipment AI generation.
- The 23 PO LINE_ITEMS controllers incorrectly used `collection_item`. Their field_type cells were corrected to `collection`, read back and compared cell-for-cell. No PO was sent, no document generated and no email sent by the agent.

## Owner GS Update

New required updates for this round: `01_router.gs`, `48_api_v1_request_order_draft_job.gs`, `63_api_v1_system_health.gs`. The remaining seven files in this folder are the previously supplied planning dependencies; if those exact versions are already installed, they need not be pasted again. Do not remove unrelated modules, change access permissions or change triggers.

1. Run `kmPoMainReadOnly20261209()` in the editor. Module identities must match. This is HEAD source verification, not proof of the published deployment.
2. Require `schema_ready:true`. The agent already appended the four missing Demand headers and verified supplier-ready/order-date headers. No additional install is normally needed. If the read-only check reports anything missing, stop and report its table/column names; do not run unrelated repair functions.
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
