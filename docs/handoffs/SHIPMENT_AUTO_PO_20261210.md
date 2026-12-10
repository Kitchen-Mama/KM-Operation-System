# Shipment Automation And Document Stability V4

Owner GS update: replace **22, 32, 39 and 89 together**, save, then update the existing deployment. This combined V4 replaces the not-yet-installed V3 package. Keep existing 94, all settings, schedules, install flags, job rows and scan properties. Wait until active Confirm/document jobs finish first. Do not run an installer, reset today's scan, or re-confirm shipped records.

The combined Live folder also includes **01, 48 and 63** from the already-published Order Planning AI rollout, so the owner can synchronize those pending files in the same deployment. Those three retain the exact main policy and module pins; they are not Sandbox files. The earlier nine planning dependencies were reported installed by the owner and are not reverted or re-generated here. Total: seven Live GS files. Overseas **42/43/90** belong only to the separate Sandbox package.

The scheduler first calls the existing read-only acceptance preflight. Only `SHIPMENT_PO_ALLOCATION_MISSING` on a ready-to-ship factory shipment can invoke the existing 32 FIFO writer. A private internal fence rechecks target DB, enabled schedule, saved revision, source domain, active/failed jobs and status under the writer's lock. Browser body fields cannot opt into this path. Source revision invalidation surrounds the preparation. The same request/revision is then accepted; the existing worker alone dispatches. Capacity, document, route, missing-field, rate and explicit manual-fallback rules remain unchanged.

A failed or uncertain allocation preparation never dispatches; partial writes are reported UNKNOWN, not zero-write. Existing FIFO state/evidence guards remain authoritative. Manual acceptance does not invoke a new allocation path. Repeated accepted requests reuse their existing job.

The destination code check resolves a blank legacy snapshot only from the saved canonical destination through the existing unique-ID/country resolver. It neither guesses a warehouse nor changes the DB snapshot. Duplicate/missing/wrong-country destinations still block. A valid master code is not proof that every other Confirm prerequisite passes.

V3 logs include per-shipment refusal reasons and preparation results. `BLOCKED_NO_JOBS_QUEUED`, `ZERO_ELIGIBLE`, `SCAN_INCOMPLETE` and `QUEUED_CHECK_JOB_STATUS` distinguish scan outcomes; queued is not business success.

Read Administration > Automation Schedule > Check Status after deployment. Existing same-day completed scan records are historical: deploying does not replay them. The next ordinary scheduled scan uses the new path. Do not clear `SHIP_CONFIRM_SCAN_LAST_RUN_V1` as a test shortcut. For a controlled UAT test use a ready-to-ship fixture with valid rate/route/documents, enough completed PO capacity and no allocations; verify one draft PO allocation set, one accepted scheduler job, one dispatch and ready documents. Test shortage and missing prerequisites separately. No real shipment job was re-run by the agent.

No DB schema additions or security policy changes are required. Overseas stock policy work is a separate Sandbox-only package, not part of this Live GS update.

## Document Stability

Generate Documents rejoins an active job, or queues a new documents-only manual job for an already-dispatched shipment. It never invokes Confirm, PO execution or inventory deduction. Existing registry READY rows, attempt leases and reconciliation protections remain authoritative. A missing snapshot is recoverable only with the saved Confirm-time validated digest; the worker uses the original digest-gated finalizer, not a new snapshot writer. Imported history without a final snapshot/proof remains blocked.

An existing final snapshot skips the redundant finalization lock/read; the previous finalizer already returned that same immutable snapshot idempotently. Ledger checkpoints batch their fields under the existing lock instead of making one Spreadsheet RPC per cell. Low-budget deferrals now count toward a bounded wait limit. Pending jobs with no registry rows are displayed as PENDING, not as a failed generation. Card progress remains visible, but no progress panel is mounted at page level.

The code and fixture tests are verified locally. Live business success is still unverified until the owner deploys and the existing pending jobs finish. The agent did not replay any real Confirm, document generator, trigger or inventory transaction. Two older policy-fixture assertions and obsolete comment-marker-based FIFO test harnesses fail on the untouched baseline; current focused policy and real FIFO integration coverage passes. They were not worked around by changing runtime protections.
