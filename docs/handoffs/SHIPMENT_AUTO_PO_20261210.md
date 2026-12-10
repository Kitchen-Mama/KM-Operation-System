# Shipment Automation PO Preparation V3

Owner GS update: replace **22, 32 and 89 together**, save, then update the existing deployment. Wait until active Confirm/document jobs finish first. Keep existing 39/94, all settings, schedules, install flags, job rows and scan properties. Do not run an installer, reset today's scan, or re-confirm shipped records.

The scheduler first calls the existing read-only acceptance preflight. Only `SHIPMENT_PO_ALLOCATION_MISSING` on a ready-to-ship factory shipment can invoke the existing 32 FIFO writer. A private internal fence rechecks target DB, enabled schedule, saved revision, source domain, active/failed jobs and status under the writer's lock. Browser body fields cannot opt into this path. Source revision invalidation surrounds the preparation. The same request/revision is then accepted; the existing worker alone dispatches. Capacity, document, route, missing-field, rate and explicit manual-fallback rules remain unchanged.

A failed or uncertain allocation preparation never dispatches; partial writes are reported UNKNOWN, not zero-write. Existing FIFO state/evidence guards remain authoritative. Manual acceptance does not invoke a new allocation path. Repeated accepted requests reuse their existing job.

The destination code check resolves a blank legacy snapshot only from the saved canonical destination through the existing unique-ID/country resolver. It neither guesses a warehouse nor changes the DB snapshot. Duplicate/missing/wrong-country destinations still block. A valid master code is not proof that every other Confirm prerequisite passes.

V3 logs include per-shipment refusal reasons and preparation results. `BLOCKED_NO_JOBS_QUEUED`, `ZERO_ELIGIBLE`, `SCAN_INCOMPLETE` and `QUEUED_CHECK_JOB_STATUS` distinguish scan outcomes; queued is not business success.

Read Administration > Automation Schedule > Check Status after deployment. Existing same-day completed scan records are historical: deploying does not replay them. The next ordinary scheduled scan uses the new path. Do not clear `SHIP_CONFIRM_SCAN_LAST_RUN_V1` as a test shortcut. For a controlled UAT test use a ready-to-ship fixture with valid rate/route/documents, enough completed PO capacity and no allocations; verify one draft PO allocation set, one accepted scheduler job, one dispatch and ready documents. Test shortage and missing prerequisites separately. No real shipment job was re-run by the agent.

No DB schema additions or security policy changes are required. Overseas stock policy work is a separate Sandbox-only package, not part of this Live GS update.
