# Shipment Progress / Procurement Hotfix

Release: `LIVE-SHIPMENT-PROGRESS-20261210-V1`

The Dec 10 follow-up supersedes the 89/94 audit behavior and owner update steps below: [Module Read Recovery / V2](MODULE_READ_RECOVERY_20261210.md). File 39 is unchanged. Do not deploy while the owner's current job is running.

## Owner GS Update

Replace the contents of these THREE EXISTING files, keeping their exact names:

1. [39_document_runtime_service.gs](../../assets/specs/active/apps-script/39_document_runtime_service.gs)
2. [89_api_v1_shipment_confirm_job.gs](../../assets/specs/active/apps-script/89_api_v1_shipment_confirm_job.gs)
3. [94_live_confirm_install_schedule.gs](../../assets/specs/active/apps-script/94_live_confirm_install_schedule.gs)

Save all three together, then update the EXISTING web-app deployment to a new version. Keep its URL, access settings, configuration and schedules unchanged. Do not create duplicate files/functions. The owner, not Codex, performs this cloud update.

Do NOT run install/prepare, the daily handlers, Confirm, or Generate to verify this update. No schema migration, property reset or inventory adjustment is needed. Existing job IDs, leases, dispatch checkpoints and generated files must be retained.

After updating, open Administration > Automation Schedule > Shipment Execution Results > Check Status. This is a read-only query. New worker/document summaries appear only after a real later execution; absence of a summary immediately after deployment is not failure. New execution logs contain `LIVE-SHIPMENT-PROGRESS-20261210-V1`. If executions still show old code, investigate deployment/trigger version binding before recreating any triggers.

Frontend changes work with the current backend. Manual priority, document batch continuation and new execution summaries require the GS update; pushing Git main alone does NOT deploy Apps Script.

## Changes

- Warehouse code/name search filters eligible choices only. Typing or Enter never selects a warehouse or changes the saved lane. Enter focuses the native option list; the user explicitly selects.
- Confirm displays queued / dispatch / document / completed / review states, timestamps and job ID. Bounded status polling is read-only, single-flight and never resends Confirm. Reload recovers the same durable request ID.
- Document metadata has a read-only status refresh. Canonical metadata replaces misleading legacy Generate controls. A generation transport failure becomes status-only recovery rather than another write.
- Read-only Overview no longer fetches a rate-card quote for every rendered/collapsed shipment. Editable card expansion and Confirm still run their existing checks.
- Procurement Save/Submit permits partial cartons while retaining whole-unit, non-negative and exact-company-split validation. Unit quantity is never rounded; carton display rounds up. Shipping/inventory carton rules are unchanged.
- Worker processes accepted jobs before a due scan; eligible manual work takes priority. A live manual lease backs off instead of causing a one-second scan loop.
- Background documents render at most one new class per batch, and check remaining budget before reserving a class. Continuations reuse READY outputs and never repeat a completed dispatch. Rendering one class can still take time; this does not promise a fixed completion time.
- Scan checkpoints, worker and document handlers log bounded summaries. Runtime completion, scan acceptance and completed business jobs are reported separately. Skipped/failed reasons are visible.

## Evidence / Limits

Cloud sources 39, 89 and 94 were compared read-only with the main baseline before editing. Their normalized FNV fingerprints match the release manifest. No cloud file, deployment, schedule, permission, actual stock or existing shipment job was modified or rerun by Codex.

The two user-reported shipments have completed MANUAL jobs and READY outputs. This is not evidence of scheduled Automation success. The old scan's business reasons must be read from its saved scan result; Apps Script Completed and missing logs alone do not establish either business success or business failure.

Regression coverage includes real in-memory Request Save -> Submit -> Approve -> PO conversion with 37 units at 10/carton (4 cartons, still 37 units), duplicate conversion reuse, lease/fencing/unknown-outcome recovery, partial document continuation, and offline desktop/mobile browser checks. No real Confirm/Generate is used as a test.

Verified: 176 focused Node regressions, 18 document recovery checks, 4 date/busy/partial-carton browser tests, 50 warehouse browser checks and 20 progress browser checks. Two older S7 document/boot-audit suites remain incompatible with the current source anchors/boot census; their failures were reproduced against baseline `81d4821` in memory and were not hidden or reclassified as passing.

Hashes: [shipment-progress-20261210.json](../../assets/tests/fixtures/shipment-progress-20261210.json)

Rebuild mechanical adapter mirror / hash manifest: `node scripts/build-shipment-progress-release.cjs`.
