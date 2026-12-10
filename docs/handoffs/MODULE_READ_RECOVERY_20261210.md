# Module Read Gate / Shipment Audit V2

Follow-up: the live blocker has now been identified as `APL_BUILD_VERSION_` in file 56. Use the three-file [APL Identity Recovery](APL_IDENTITY_RECOVERY_20261210.md); the initial unknown-module investigation notes below are historical.

## Observed Evidence

- Owner reports all nine planning-repair GS files saved and deployed. The exact mismatched cloud symbols are not yet observed.
- Production screenshot reports `PRODUCTION_MODULE_MISMATCH`. This is the router's module-version refusal, not evidence of a failed Sheets connection. Do not remove the target/module checks or change their expected versions to match stale code.
- The 11:19 document run inspected eight candidates, skipped eight and stopped its scan with `SCAN_BUDGET_EXHAUSTED`, with no scan finish timestamp. The worker's old `ZERO_ELIGIBLE` summary is incorrect for that incomplete scan. The excerpt does not prove document generation succeeded or failed.
- Owner has a job currently executing. Codex did not cancel, restart, enqueue, Confirm, Generate, reset properties, deploy or change schedules.

## Read-Only Diagnosis

The frontend now retains the backend's safe `modules` symbol list and the typed refusal, instead of labelling it `HTTP_TRANSPORT_ERROR`. Business requests remain blocked; no automatic network retry is attempted for this refusal. This improves diagnosis, not the underlying deployed version mismatch.

[96_owner_readonly_module_report.gs](../../assets/specs/active/apps-script/96_owner_readonly_module_report.gs) is an optional editor-only helper, `kmReadOnlyModuleReport20261210`.

It reads build constants already loaded in the editor, logs expected/actual versions and file names, and returns `mismatches`. It has no Sheets, Drive, property, trigger, job or deployment operations. It requires no install, prepare, schema migration or deployment. Its result explicitly says `EDITOR_HEAD_SOURCE_NOT_DEPLOYMENT`: a clean editor report does not prove that the published web app is using that source. Never use it as authorization to rerun a shipment.

Obtain the module list from the normal authenticated page's refusal, or compare the owner's editor report with the published version. Update only the identified stale/missing source dependencies, retaining the exact reviewed expected stamps. If editor modules match but the page still refuses, verify that the existing `/exec` deployment points to the saved matching version; do not create a new endpoint.

## Owner Automation Update (After Current Job Finishes)

Replace these TWO existing files together, keeping their names:

1. [89_api_v1_shipment_confirm_job.gs](../../assets/specs/active/apps-script/89_api_v1_shipment_confirm_job.gs)
2. [94_live_confirm_install_schedule.gs](../../assets/specs/active/apps-script/94_live_confirm_install_schedule.gs)

39 is unchanged from the owner's deployed V1 package. Save and update the existing deployment only when the current job has settled. No install/prepare, manual daily job run, journal reset, Trigger recreation, inventory mutation or schedule change is required. Codex has not performed a cloud update.

V2 changes:

- An incomplete scan is `SCAN_INCOMPLETE`, with its scan counts, stop reason and unfinished timestamp retained in the worker audit. Failed scans and partial failures cannot be reported as successful completion.
- The document entry drains accepted work without opportunistically starting a new Confirm scan. The default continuation worker retains scan/resume behavior and existing wake-up calculation.
- Document and worker summaries use the same outcome classifier. `ZERO_QUEUED` means no queued work was processed, not that a full eligibility scan found no candidates. A fully finished scan with no processed jobs is `SCAN_COMPLETE`, with its counts shown separately.
- Target gates, schedules, queue contracts, current request IDs, leases, dispatch fencing and document reuse remain unchanged. Audit marker is `LIVE-SHIPMENT-PROGRESS-20261210-V2`; existing status property keys remain compatible.

No production read recovery or scheduled business success has been verified yet. Do not infer either from local tests or Apps Script Runtime Completed.

## Local Verification

103 focused Node regressions pass, including actual guard-to-transport module refusals, no retries/business dispatch, read-only source audit, unfinished scans, manual continuation/idempotency and unchanged target/install/schedule function hashes. Offline desktop/mobile Shipment Progress checks pass 20 assertions, with zero outbound requests. `git diff --check` passes.

Two older shared-transport suites still fail dated router/release-token expectations; the pre-change transport/guard/index loaded from Git in memory also fail those historical expectations. These suites are not reported as passing. No protection, old assertion or unrelated release metadata was removed to make them pass.
