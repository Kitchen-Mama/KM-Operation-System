# AI Plan All: REALLOCATE non-purchasing completion

Date: 2026-12-14 (Asia/Taipei). Frontend-only fix on the published a91908c2 baseline.

## Incident and cause

The Owner's pasted backend status for EU / Amazon was DONE, cursor=total=39:
created=8, regenerated=0, notReady=31, NO_ACTION=30, REALLOCATE=1. All failure,
conflict, confirmation and committed-unverified counters were zero. The screenshot
showed All stopped with REVIEW_REQUIRED after three scope jobs. Existing drafts
were retained; later sites did not run.

The backend intentionally reports non-order recommendations under NOT_READY with
their exact reason code. The batch coordinator accepted only NO_ACTION, so a
known REALLOCATE recommendation was incorrectly treated as a blocking readiness
problem. KMREC defines REALLOCATE as known zero new-production quantity with
positive reallocation evidence. REALLOCATE_AND_NEW_ORDER remains distinct.

## Changes and boundaries

- All may advance after a verified DONE and successful draft read-back when the
  entire notReady bucket is exactly explained by nonnegative integer NO_ACTION
  and REALLOCATE counts. Missing, negative, fractional, string, mismatched or
  unknown positive reasons do not grant this exception.
- Failures, conflicts, confirmation needs and unverified writes still stop All.
  MANUAL_REVIEW, stale recommendations and skipped REALLOCATE_AND_NEW_ORDER do
  not qualify for the exception.
- The result panel and completion summary separate reallocation-only rows from
  no-action rows and genuine not-ready rows, and explicitly state that no transfer
  order was created. A stopped review also retains the scope's reported counts.
- No formula, recommendation owner, quantity, core persistence, GS handler,
  endpoint, policy, permission or Send behavior changed. No transfer command is
  added. Existing manual fields and drafts are not cleared by this fix.
- Only the request-order script cache marker changes to
  ai-plan-reallocate-20261214-v1. Other v3 assets retain their existing markers.

## Verification

Run from the release worktree:

```text
node --test assets/tests/planning-ai-all-20261213.test.cjs assets/tests/ai-plan-continue-timeout-20261213.test.cjs assets/tests/ai-plan-readback-hint-20261213.test.cjs assets/tests/ai-plan-zero-refresh-month-20261213.test.cjs
node assets/tests/ai-plan-result-split-browser-20261213.cjs
```

The focused suite includes a reproduction using the pinned published a91908c2
page, the same synthetic 8/30/1 EU outcome against the fixed coordinator, real
KMREC and flat-persistence non-order classification, strict reason accounting,
read-back failure, all blocking counter categories, timeout recovery and manual
zero-refresh protection. The browser fixture uses synthetic data, blocks network
and checks the result panel at 1440 and 390 px. These are not Live write tests or
a full repository pass. Codex ran 72 focused Node tests (72 passed, 0 failed),
and the offline browser fixture passed at 1440 and 390 px. `git diff --check`
passed. No full repository sweep was run.

## Release and next test

APPS_SCRIPT_SYNC_REQUIRED: none.
BUNDLE_REBUILD_REQUIRED: no.
NEW_WEB_APP_VERSION_REQUIRED: no.

No push or deploy is authorized by the repair request alone. Publish only after
the Owner separately authorizes the exact local release; verify the served
request-order cache marker and file after publication.

The stopped All queue is not resumable after it ended/reloaded. It did not undo
the completed sites. Do not clear job Properties, delete drafts or blindly start
another All. After publication, first inspect the retained drafts and the latest
job state. A separately authorized test can run EU alone before deciding which
remaining scopes to run; earlier completed sites need not be rerun automatically.

The fix does not refresh or delete pre-existing drafts for a REALLOCATE verdict:
it preserves the current backend's non-writing semantics. Draft quantities,
manual decisions and send eligibility still require their existing review.

No Live job was started, continued or cancelled during this repair, and no
business data was changed. User-supplied job evidence is distinct from a direct
Codex backend read; the Console read attempt was not completed.
