# Campaign Builder Lock Refusal

## Finding

The reported message is emitted by `handleImportCommit_` in `78_` when its
30-second ScriptLock acquisition fails. This refusal occurs before its receipt
or business writes. The response has code `LOCK_UNAVAILABLE`, `retryable: true`
and numeric `writes_performed: 0`. The message alone does not identify which
other execution owns the lock; no Live execution logs were inspected.

This is not evidence of an invalid country, event name or SKU. An existing
campaign's explicit append path already preserves its header and old SKU/FC
records and returns total post-append counts, not just newly added counts.

## Frontend Repair

- Preserve the server's typed refusal metadata through the shared command API.
- For Campaign Builder only, wait 1.2 seconds and retry at most once, only when
  code, explicit zero-write fact, numeric zero count and retry permission all
  agree. Require a stable nonblank request ID.
- Freeze the original request ID, scope, append target and lines before sending;
  both attempts use identical payloads. Recheck production permission each time.
- Use existing identical-command single-flight protection. No parallel retry.
- Show waiting/retrying state while retaining the form and the existing busy
  latch. Persistent refusal restores Save without closing or clearing entries.
- Network errors, missing metadata, partial writes, rollback and unknown outcomes
  never trigger this retry. Unknown outcomes retain the receipt key and the next
  click checks status instead of sending another save.
- Apply to Forecast's existing-event form and the shared Campaign Builder.
- No changes to GS locks, schemas, production identity, allocation or FC formulas.

## Verification

`node --test assets/tests/campaign-lock-retry.test.cjs`: 42/42 passed in one run.
This includes the existing 26 Campaign Builder tests imported by the fixture,
plus 16 adapter/form/integration cases; do not add those 26 again as new tests.
The integration uses actual GS handler source against in-memory synthetic tables
and verifies an append after lock refusal preserves the old header and FC,
creates the new SKU once, and remains idempotent on receipt replay.

`node assets/tests/campaign-builder-browser.cjs`: 25 browser assertions passed
across desktop/mobile, including lost acknowledgement and receipt reconciliation.
Its imported 26 core tests are a rerun, not an additional distinct suite.
All browser requests use local synthetic fixtures. No unfinished Live form was
submitted, refreshed or modified by the agent.

## Release Boundary

Local only. No push, deployment, GS update, Web App version or Live write.
`APPS_SCRIPT_SYNC_REQUIRED = NONE`; `BUNDLE_REBUILD_REQUIRED = false`.
`index.html` cache keys cover the API, Forecast and shared builder scripts.
The separate Request Draft compact-overview package shares this local commit.
Its parent `11132fd2` shipment-display fix is also still unpublished.

After explicit release authorization, review the entire local range, compare
remote ancestry and use a normal non-force push. Manual review commands from
this release checkout:

```powershell
git status --short
git log --oneline origin/main..HEAD
git diff --stat origin/main..HEAD
git push origin HEAD:main
```

The push command is user-owned and has not been executed. Do not copy unrelated
Main working-tree changes into this package. Pages and Live acceptance remain
pending; local tests are not deployment evidence.
