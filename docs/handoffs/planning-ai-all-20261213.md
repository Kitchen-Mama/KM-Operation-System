# Order Planning AI Plan All

Frontend-only follow-up to `682b15f3`, explicitly authorized for push to main.
No Apps Script replacement, bundle build, backend deployment, formula change,
Calculate, Live AI Plan, Send or business-data write was performed.

## Selection And Execution

- Order Planning AI Plan alone opts into All countries / All marketplaces.
  Recalculate Current Scope and Inventory retain concrete selections only.
- All expands the active canonical scope registry, not the current table filter.
  Company identity is retained; ambiguous registry IDs refuse selection.
  A concrete country can select all its marketplaces across their companies.
- The confirmation names the selected scope count and the partial-completion
  boundary. All is not a transaction and does not roll back completed sites.
- Every selected scope is read before the first write. Unreadable, stale,
  in-flight or failed calculation readiness refuses the batch. Proven scopes
  with zero READY rows are skipped without starting draft jobs.
- Quantity-bearing scopes must name the same completed calculation run/cycle.
  Each is rechecked before its job starts. A changed local calculation generation
  or changed run/cycle stops the remaining queue.
- One existing canonical scope job runs at a time. The next scope waits for
  terminal DONE and successful persisted-draft readback. There is no browser
  per-SKU generator, new backend writer or new persistence mechanism.
- Failed, incomplete, malformed-count, unconfirmed-readback, conflict,
  committed-unverified, not-ready or needs-confirmation outcomes stop the queue.
  All does not silently join an already-running job.
- Cancel stops remaining sites and requests cancellation of the current exact
  job ID, including when start was still pending. Saved drafts remain. Reload
  does not restore the multi-site queue; existing single-job resume is unchanged.
- Existing backend identity, manual-edit, duplicate-draft and zero-refresh rules
  remain authoritative. A frontend fixture's repeated-run identity check is not
  evidence that Live persistence has passed an idempotency acceptance test.

## Verification

Focused Node command (51 passing):

```text
node --test assets/tests/planning-ai-all-20261213.test.cjs assets/tests/planning-gap-chinese-20261213.test.cjs assets/tests/planning-stock-display-20261212.test.cjs assets/tests/ongoing-workspace-20261212.test.cjs
```

`planning-ai-all-browser-20261213.cjs` passed at 1440px and 390px using the
shipped modal, the real Order Planning modal entry and a stubbed confirmation
handler. Network access was blocked. These are browser fixture checks, not a
Live draft write. Screenshots remain in the private audit output directory.

Older scripts were rerun and compared with the parent frontend:

- `ai-plan-canonical-job-f1-4b-fm6r4e3.test.js`: 42 pass / 3 fail on both.
- `ai-support-scope-modal-f1-ai-support-scope-r1.test.js`: 51 pass / 1 fail on
  both, after updating the intentionally changed concrete-only source assertion.
- `ai-plan-result-popup-manual-only-f1-7n-fa-3c-r5d.test.js`: 53 pass / 3 fail
  on both, after updating the explicit batch/manual context assertion.

The failures are existing label/source-shape assertions; they remain open and
are not represented as fixed. The two other historical failure files cited in
earlier audit handoffs were not rerun in this change. No full-suite pass claim.

## Release And Acceptance

Refresh Pages to load `planning-ai-all-20261213-v1` for request-order.js and
scope-select-modal.js. The existing Chinese Gap stylesheet version stays pinned.
`APPS_SCRIPT_SYNC_REQUIRED = NONE`; `BUNDLE_REBUILD_REQUIRED = NO`.

Live acceptance remains PENDING. All being available is not a safety approval
for full-site AI Plan. The Owner-approved missing-FC-on-READY rule still needs
engineering/evidence/UI/auditor alignment (UK-21); this change does not implement
it, erase historical audit failures, or request missing FC from the Owner again.
Controlled repeated AI Plan writes require separate authorization and comparison
of draft IDs, quantities, manual fields and untouched scopes before broader use.
Send and formal cancellation are outside this release.
