# EU France Planning Estimate

Owner decisions, 2026-12-15 Asia/Taipei: EU plans without an actual destination use France for initial estimates. This is not an actual warehouse selection or an execution quote. A plan with an actual destination never uses this fallback. Customs, taxes, battery classification, rate-card applicability, pending-selection and approval protections remain in effect.

## Manual Rollout

1. Publish the frontend configuration and exact prior-policy compatibility first. Owner explicitly authorized this compatibility, limited to the old and new hashes in `assets/specs/active/shipping-fr-estimate-release-20261215.json`; no permission or other validation changes.
2. Replace and save only `01_router.gs`, `11_shipping_plan_handlers.gs`, `63_api_v1_system_health.gs` from the same package. No bundle rebuild, schema, trigger or Property change. Owner reported these three files saved, but not yet deployed.
3. Owner deploys a new version of the existing Web App, retaining its URL, access and execute-as settings.
4. Read back the deployed identity and quote options before business testing. Editor contents are not deployed-version evidence. Remove the temporary compatibility after verified deployment; it also expires at 2026-12-16 12:32:14 Asia/Taipei.
5. Owner may review and Save an editable plan. Codex does not Submit, Approve, Confirm or modify existing plans as part of publication.

New policy: `a7ada7f0073b8592da66551d4ad8ad00077c136b323a23e12f9fa7d3eb3f8c4d`.
Prior policy: `c2eaf726c396630b0adb7f95382553164bd642be432d3b2f7ec9cf486a6a5db8`.

The temporary exception accepts the prior identity as itself, never pretends it is the new backend. Existing exact-current-policy action gates are unchanged. Wrong database, profile, module state, security flags and unrelated hashes are still rejected.

## Package And Tests

Deployment follow-up, 2026-12-15 Asia/Taipei: Owner supplied a Console response showing the expected new policy, database fingerprint, valid module stamps and a priced France planning estimate on an editable draft. This is Owner-supplied readback, not a direct Codex backend call. The temporary prior-policy exception is now removed; unrelated historical compatibility and action restrictions remain unchanged. No Save or business write was performed by Codex. Owner Save acceptance is still pending. Mixed-currency estimates deliberately have no combined total without currency conversion.

`assets/tools/build-shipping-fr-estimate-20261215.cjs` writes artifacts only, to the absolute directory in `KM_RELEASE_OUTPUT`. It does not edit source, settings or deployments. Its manifest records raw and normalized SHA256 for all three GS files and both policy hashes.

Focused checks: `node --test assets/tests/shipping-fr-rollout-guard-20261215.test.cjs assets/tests/factory-adjustment-policy-20261214.test.cjs assets/tests/weekly-duty-treatment-snapshot.test.cjs assets/tests/shipping-cost-preview-20261215.test.cjs`.

These are local synthetic tests, not database or Live acceptance. The original unrelated factory-handler working-tree candidate is excluded from this release.
