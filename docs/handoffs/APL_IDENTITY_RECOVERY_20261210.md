# APL Identity Recovery

## Confirmed Live Evidence

Read-only inspection on Dec 10 confirmed the existing Production web-app deployment is version 371 (12:09 Taipei). The live page names `APL_BUILD_VERSION_` in its `PRODUCTION_MODULE_MISMATCH` refusal. Cloud editor file 56 declares `F1-7N-FB-4E-R4B-R1`, whereas the saved Router requires `F1-7N-FC-1B-E3-R4-A2-R1-R6-R7-R64`. Router policy and bundle identities match the previous nine-file delivery.

This mismatch is also present in that local delivery. It was a release validation omission, not evidence that the owner omitted the nine-file update or that Sheets was unreachable. The previous dependency test did not include 56.

The corrected release assigns the reviewed 56 source a new explicit identity, `PLANNING-REPAIR-20261210-APL-V1`, and pins 01/63 to that exact value. It does not accept an arbitrary stale identity, remove the module requirement or enable AI Plan writes. All 56 executable code from `APL_SEQ_` onward remains byte-identical; only release metadata changes.

## Owner Update

Replace these THREE existing GS files together:

1. [01_router.gs](../../assets/specs/active/apps-script/01_router.gs)
2. [56_api_v1_ai_plan_first_layer.gs](../../assets/specs/active/apps-script/56_api_v1_ai_plan_first_layer.gs)
3. [63_api_v1_system_health.gs](../../assets/specs/active/apps-script/63_api_v1_system_health.gs)

Save all three and update the EXISTING web-app deployment to the new saved version. Keep its endpoint, permissions, daily schedules and current jobs unchanged. Wait for the current Shipment execution to finish before deploying. Do not run install/prepare, Confirm, Generate or daily handlers as part of this repair. No schema, DB row, job ledger or stock adjustment is needed.

The owner retained GS deployment responsibility; Codex only prepared the local files and performed read-only cloud inspection. A Git push does not deploy these GS files. The frontend policy hash is regenerated to match this exact profile; allowed actions, read actions, blocked actions, imports, target identity and AI flags remain unchanged.

## Diagnostic Output

Optional: replace the previous temporary 96 helper with [96_owner_readonly_module_report.gs](../../assets/specs/active/apps-script/96_owner_readonly_module_report.gs). `kmReadOnlyModuleReport20261210` now logs one short summary followed by one short record for each mismatch, rather than losing the mismatch list to the single-line log limit. It performs no DB, property, job or Trigger operations. It checks editor HEAD, not the deployed web-app snapshot.

After the three-file update, editor diagnostics should show `modules_ok:true` and `mismatch_count:0`. The normal authenticated page must also load successfully before Production reads are considered restored. A clean editor report alone is not sufficient proof of published version alignment.

## Verification

The copied cloud 56 executable body and the local reviewed body both have 16,753 normalized characters and FNV-1a fingerprint `f3b5a114`. The local executable-body SHA256 is fixed in regression coverage; this repair changes no composer calculation or table access.

Regression tests reproduce the exact APL-only refusal through the actual Router, accept only the repaired identity, and still refuse a wrong DB target. The release builder now checks every one of the nine delivered module declarations against both Router and Health before writing any release files; a stale 56 is a tested build failure. The diagnostic also tests a mismatch after 64 passing modules to ensure it remains visible.
