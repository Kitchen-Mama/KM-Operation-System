# Independent Planning Inventory Display

Parent: `229d4abe`. Release: `planning-stock-display-20261212-v1`.

## Owner Rules

The Owner superseded the earlier column definition on 2026-12-12:

- Platform-fulfilled Site Inventory = platform stock + dispatched incoming **to the platform**.
- Platform-fulfilled Overseas Inventory = allocated physical overseas stock + allocated dispatched incoming **to the overseas warehouse**.
- Warehouse-fulfilled Site Inventory = explicit 0; Overseas Inventory = allocated overseas stock + allocated dispatched incoming to the overseas warehouse.
- Overseas stock remains allocated across the connected eligible sites. Never copy a whole pool to each site. The two columns must not duplicate stock or incoming.

This changes display classification, not procurement supply eligibility, completion-next-month/T2-floor timing, the allocation formula, PO company rights or manual Order Qty/Notes.

## Repair

The stock display formerly invoked full Order Planning recommendations and paused those reads during a gap job. The platform Site Inventory column also waited for that overseas result.

- `STOCK_DISPLAY` requests retain the server-owned monthly context and connected warehouse allocation, but do not read PO lines, run PO admission/global surplus, or calculate production batches. They return no usable purchase recommendation.
- Stock-only and full recommendations have distinct cache identities. The frontend validates the stock-purpose echo, product, calculation date, receiver and SKU before adopting an allocation.
- The platform stock/on-way column is independent of overseas allocation and Ongoing. On-way uses the existing saved warehouse master type convention: FBA (including WFS) is platform, 3PL is overseas. Unknown destinations refuse instead of becoming invented zero. The scoped shipment read is unchanged; one bounded warehouse-metadata read is shared per reader for five minutes.
- Inventory queue work precedes background Ongoing work. A running PO job defers Ongoing only. Its error cannot clear confirmed stock. A terminal read-side gap refresh retains independently confirmed stock within its five-minute TTL.
- Like New exclusion, approved missing-year skips, unknown-stock refusals and source immutability remain in effect.

## Install

This is a **three-file GS delta from the complete `229d4abe` release**. Replace together:

1. `01_router.gs`
2. `42_api_v1_recommendation_workspace.gs`
3. `63_api_v1_system_health.gs`

Save and update the existing Web App deployment. Publish the matching frontend, including foundation transport, request-order and shipment-on-way scripts. Bundle 90 has not changed and does not require replacement if the parent is already installed. No schema, properties, triggers, stock, PO or FC edits are required.

The exact parent policy remains readable for non-AI actions only. Stock-only display explicitly rejects a backend lacking its purpose marker rather than quietly executing/adopting an old procurement response. AI still requires a matched deployment and the existing checked gap readiness; this display-only change does not introduce a new calculation rule version.

USER-owned publication, not executed by the agent:

```powershell
git -C "C:/Users/viczh/.codex/worktrees/planning-campaign-tracking-20261211/operation-system" push origin HEAD:main
```

## Acceptance

Local tests exercise actual frontend functions, the scoped shipment reader, canonical GS handlers, cache/product/date isolation, stock conservation and unchanged dated PO rules. Tests are synthetic; they do not constitute Live acceptance or a claim about Live latency. No remote write, Live recalculation or AI generation was performed.

Targeted regression: 20 files, 188 passing Node test entries, 0 failed. All three packaged GS sources and five frontend scripts pass syntax checks. The package manifest records LF-normalized source hashes. This is not a claim that the entire repository suite passes.

After installing both sides, inspect one platform and one warehouse-fulfilled site while the Owner's next calculation is running: platform Site Inventory should not wait for overseas/Ongoing; the overseas allocation should load through the stock-only path; Ongoing may remain Recalculating. Verify source totals and destination classification before AI testing.

For Claude: document-only update of the source record and latest column definition, preserving prior definitions as history. Keep the checker frozen and all previously unapproved decisions pending. No SQL, Server implementation, intake, Live edits, commit or push is authorised for Claude by this handoff.
