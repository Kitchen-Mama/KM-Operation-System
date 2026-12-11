# New-Only Planning

Owner decision, 2026-12-11 (Asia/Taipei): Like New does not participate in calculations.

## Scope

- Exclude LIKE_NEW listings from Site Inventory gap/replenishment, Order Planning production/order recommendations and AI Plan generation from those results.
- Return a skipped line with LIKE_NEW_NOT_PLANNED, not MISSING_SKU_MAPPING, for a Like New-only scope or SKU. Do not compute horizons or monthly production for it; do not harvest it as a factory/overseas supply receiver.
- On the next recalculation, upsert SKIPPED and blank previous gap, suggested quantity and production-ledger fields. Keep run lineage. Count these rows as skipped, not blocked or errors.
- When New and Like New share the legacy company/country/marketplace/master-SKU key, the New result owns that key. Never overwrite it with a Like New skip. Explicit Like New gap reads must not return the New row.
- Retain listing Condition, distinct Site SKU identity, physical stock, FC records, warehouse purpose isolation, and existing orders/manual quantities. Stock-only queries remain available; planning does not allocate refurbished stock. No new SKU suffix inference.
- Missing mappings, invalid conditions and genuinely missing facts for New remain refusals, not silently skipped.

This supersedes earlier Phase 2 planning requirements to calculate Like New gaps. Keep listing-grain identities and stock isolation in the Phase 2 model; do not merge New and Like New FC or balances. No change to Claude's files is made here.

## Update Set

APPS_SCRIPT_SYNC_REQUIRED. If the preceding Order AI Quantity V2 package is installed, replace these four files together:

1. 01_router.gs
2. 42_api_v1_recommendation_workspace.gs
3. 43_api_v1_gap_materialization.gs
4. 63_api_v1_system_health.gs

Save and update the existing Web App deployment in the correct Live project. No schema migration, DB deletion, property reset, trigger change or bundle rebuild.

The cumulative package also contains 20_, 24_, 48_ and 90_ from the preceding releases (eight GS files total). Those four files are unchanged in this patch. If installation of the earlier releases is uncertain, use the cumulative set rather than mixing versions.

Policy SHA-256: `382060cf58d776bbc11450fb42d04631bda78f7168389d2992ad4da00fbc7dc3`.

FRONTEND_GITHUB_PAGES_REQUIRED: index.html, production-config.js and production-guard.js, to match the registered module stamps. The exact preceding backend identity remains accepted for its frozen non-AI actions during rollout. AI job actions require the new identity; target, module and safety flags remain enforced.

Build: `node assets/tools/build-new-only-planning-20261211.cjs`. Ignored output: `output/new-only-planning-20261211/GS-UPDATE/`.

## Acceptance Boundary

Local verification uses synthetic in-memory data only. No Live recalculation, draft creation, stock write or cloud deployment is performed by the agent.

After deployment and before AI Plan, run both intended gap recalculations to completion. This is required to replace stale pre-policy quantities. Verify Like New-only rows are SKIPPED with blank numeric fields and no SCOPE_ERRORS from exclusion, and verify New results in mixed scopes remain present. Other blocked/failed rows must still be investigated separately; this patch does not claim to fix all previous blocked rows.

Existing saved drafts and user-entered quantities are not deleted or silently revised. Review them separately; exclusion is not an authorization to delete business records.

Local tests cover an all-Like-New scope, a mixed scope with the same master SKU, a mixed scope with a distinct excluded SKU, preserved New arithmetic, real missing-mapping refusal, both materializers overwriting stale positive rows, no supply receivers for excluded rows, stock-purpose isolation, explicit condition read protection, and actual AI job refusal of SKIPPED rows even with stale positive fields.
