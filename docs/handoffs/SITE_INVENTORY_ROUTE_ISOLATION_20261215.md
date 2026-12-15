# Site Inventory Route Save Isolation

## Cause And Scope

Owner supplied a read diagnostic showing `INVENTORY_DISPLAY_SOURCE_UNCONFIRMED` while adding Execution Plan routes. The published router marked all mutations as a global source write. The batched stock/sales reader checked this global revision, so an unrelated draft autosave could invalidate a later batch, exhaust recovery, and withdraw already displayed values. This is not evidence that Amazon sales rows are missing.

The candidate introduces `INVENTORY_SOURCE_V1`, a display-only source revision. Only the audited `upsertShippingAllocationDraftAtomic` scratchpad writer is independent; all other writers (including unnamed scheduled imports and unknown actions) remain dependencies. It still advances the global revision, so exposure, Submit, dispatch and other existing readers retain their fences. No stock/forecast/allocation formula, route persistence, permission, credential, inventory quantity or business schema is changed.

One new runtime metadata property, `KM_INVENTORY_SOURCE_REVISION`, is maintained at dispatch/settle for dependency writers. Reads do not initialize or edit Properties. Invalid metadata remains unknown. Legacy global completions remain visible through the legacy suffix; upgrading does not infer that an unknown writer was a route save. Allow old-version in-flight executions to drain during the coordinated rollout before acceptance; no mixed-version concurrency guarantee is claimed.

## Coordinated Release

Owner explicitly authorized Codex to update and deploy the existing Web App, then coordinate main publication. Update only `01_router.gs`, `42_api_v1_recommendation_workspace.gs`, `63_api_v1_system_health.gs`, after exact normalized baseline readback and a private editor backup. Keep the existing deployment URL, access and execute-as settings. No bundle rebuild, trigger change, manual Property edit or business write is part of deployment.

The router, recommendation and health stamps end in `-INVREV1`; the profile hash is `c15ca279761d7ac6c6fe1272372a488ade018f60be7b9423cc4bf511939ecc9f`. Allowed actions, reads, blocked actions, import scopes and security flags are unchanged. No temporary policy exception is introduced. Do not publish only half of the frontend/backend pair.

Package with `KM_RELEASE_OUTPUT=<absolute private output path> node assets/tools/build-site-inventory-route-isolation-20261215.cjs`. The packager writes only output artifacts and baseline copies, validates the computed policy and unchanged permission lists, and records raw/normalized SHA256 for all three GS files. It does not deploy or modify source.

## Verification

Focused Node suite: route-isolation, progressive-read, display-batches, factory-adjustment-policy, shipping-fr-rollout-guard, weekly-duty-treatment-snapshot and shipping-cost-preview. The isolated browser harness blocks network and checks 1440/390 viewports, route-save display stability, input value/node/focus preservation, and real failure withdrawal. These are synthetic checks, not Live business acceptance.

The older DC1 source-epoch suite currently has two pre-existing failures: its read allowlist is stale, and its lifted recommendation harness lacks `_irCurrentCondition_`. The same failures were reproduced using the parent commit's page and DB API, without changing either source file. They are not counted as passed and are outside this patch.

After deployment: verify the new identity and revision contract, then read the full scope while Owner edits routes normally. Codex may perform readonly Search; Owner alone performs any route Save/Submit. Confirm no `Unavailable`/`read failed`, full batch completion, and unchanged manual fields. A genuine source write, transport/auth failure, invalid metadata, or incomplete batch must still stop or invalidate the read; never fabricate zero or silently retain stale data as current.

Readonly diagnosis after loading this build: `JSON.stringify(getSiteInventoryReadDiagnostic())`; `JSON.stringify(await KM.DB.probeSourceRevisions())`. Neither command writes business data.

Release observation, 2026-12-15 Asia/Taipei: all three editor files were backed up and matched the parent source (the old 42 file differed only by one terminal newline). All three candidates were pasted and copied back exactly before saving. The existing Web App deployment UI reported successful version 399, retaining its URL and execute-as/access settings. This is deployment UI evidence, not yet a deployed runtime identity or Owner business acceptance. Focused checks passed 69/69; offline browser checks passed 50 at desktop/mobile sizes. Runtime/Pages follow-up is tracked privately with the package.
