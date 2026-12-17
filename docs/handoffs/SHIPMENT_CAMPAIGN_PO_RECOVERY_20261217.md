# Shipment bounds, Campaign recovery and PO document repair

## Changes

- Packing-aware Shipment Draft cards edit both No. Start and No. End under the
  existing production capability. Changing either shifts the other while keeping
  the physical carton count. Both actual inputs are validated and sent through
  the existing packing numbering contract; source-aware dirty recovery keeps
  distinct keys for both bounds. Overview remains read-only.
- Shipment Details and Carrier collections already sort numerically by No. Start
  after projections. Added single/multiple-worksheet assertions, including stable
  mixed-carton ties. No storage sorting or historical-file rewriting is performed.
- Forecast's existing-event append no longer deadlocks on a missing receipt.
  A status-only click retains UNKNOWN and offers Retry Previous Save. A subsequent
  click checks again, then requires explicit confirmation before resending the
  identical request ID and original payload. Late commits are reconciled without
  resending. Newer edits remain visible and are not mixed into the old request.
  Missing receipt is NOT zero-write proof; no new ID or automatic unknown replay.
  Pending is resolved before new-form validation and cached duplicate checks.
- PO filenames can use unmapped PO_NO, KM_NO, TOTAL_QTY and SHIP_MONTH from this
  PO's canonical facts. Explicit mappings are never replaced; missing identities,
  invalid dates and unknown quantities still block before document reservation.
- PO template reads normalize only exact Google file URLs or recognized ID/edit
  suffixes. Probe and copy receive the same ID; stored template rows are unchanged.
  An inaccessible file still blocks issue. This does not grant Drive permissions.
- Send PO can wait through at most two additional explicitly pre-start, zero-write,
  retryable lock refusals. It keeps the same input and entity guard. Unknown,
  partial and document-generation outcomes never enter this automatic wait path.

## Deployment

Frontend scripts: shipping-history.js, fc-summary.js, purchase-order-overview.js;
index cache keys updated. Frontend publishing alone does not update Apps Script.

Apps Script: synchronize the COMPLETE 39_document_runtime_service.gs, Save, then
update the EXISTING Web App deployment. No 01/12/13/63/90 changes, policy change,
bundle rebuild, new schema or authorization is required by this package. Do not
replace newer GS39 with the older filename-only package.

Template configuration should store a pure file ID, not a trailing /edit URL.
The read normalization tolerates the supported link forms but does not repair
sharing, deleted files or wrong MIME types. Back up the existing deployment first.

## Verification

- Targeted Node suites in one run: 171/171, no skips (includes existing imported
  Campaign cases once, the PO unit/lock suites and actual handler synthetic IO).
- Document carton order: 15 fixture assertions.
- Shipment numbering browser: 12/12 across desktop and narrow mobile fixtures.
- Campaign recovery browser: 2/2; PO lock-wait browser: 2/2. No Live requests.
- Shipment packing unknown-outcome guard: 2/2.

Known baseline failures are not suppressed: the old carton-rollout package test
has one stale policy-hash assertion (6/7, same failure with unmodified HEAD), and
the legacy document-runtime end-to-end fixture expects absent dfoSanitize_. Do
not alter production identity or unrelated renderer code to satisfy these tests.

Synthetic tests and source publication are not Live business acceptance. No
production Send, receipt recovery, generation, email or stock write was performed.
