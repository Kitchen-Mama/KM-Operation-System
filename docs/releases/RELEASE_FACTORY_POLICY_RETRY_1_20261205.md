# FACTORY-POLICY-RETRY-1 — Main-bound frontend delta

Date: 2026-12-05, Asia/Taipei. Base: Main `53fef369`. Branch `codex/factory-policy-retry-20261205`.
Commits: `0e0c71d7` RED test, `df6f0656` fix, `a2306bed` card, `0198a641` RED (review nits),
`8736fff5` nit fix, `5f09fb50` GS-prep test scope, `6f8c525a` card, `7eaf1321` RED (identity blocker),
`ca75be1e` identity fix, `43dfe189` card, `c803a5f6` comment reword (PG1), plus this card update. Local only: not pushed, not deployed.
APPS_SCRIPT_SYNC_REQUIRED: NO. BUNDLE_REBUILD_REQUIRED: NO. FRONTEND_UPDATE_REQUIRED: YES (5 files; factory-stock.css token only).

## Defect

Native (Sandbox v46, auth4c): the Sandbox guard correctly refused `factoryInventory.workspace.get`
(`SANDBOX_WRITE_NOT_ALLOWED`), and Factory Inventory then showed `Reason: READ_FAILED`, `Retryable: yes`,
"Press Retry" and a Retry button.

Root cause, two links:
1. `assets/js/api/km-transport.js:975-977` (Main 53fef369): every fetch rejection became
   `HTTP_TRANSPORT_ERROR` "The request could not reach the API: <message>", `retryable` true for reads,
   and `isAutoRetryable` (line 298-300: no HTTP status) retried it once. The guard's typed `e.sandboxCode`
   was dropped; only its text survived inside the message.
2. `assets/js/pages/factory-stock.js:233`: `_fsReadFailure_` read `kmTransport.code` / `err.code` only.
   `KM.DB.loadFactoryInventoryWorkspace` throws the workspace code as `err.apiCode`, so every workspace
   failure showed `READ_FAILED`, retryable.

## Change

- `km-transport.js`: a rejection carrying a well-formed `e.sandboxCode` (`/^[A-Z][A-Z0-9_]{2,63}$/`) returns
  that code, `zero_write`, `retryable:false`, `policy_refusal:true`. Not `HTTP_TRANSPORT_ERROR`, so it is never
  auto-retried. Nothing is read from the message. Production never sets `sandboxCode`, so Production
  behaviour is unchanged.
- Client refusal is proved by OBJECT IDENTITY, never by a field (review blocker): `env.errors[]` can be a server
  answer passed through verbatim (`normalizeWorkspaceEnvelope`), so `details.policy_refusal`, `meta.__km_synthesized`
  and `meta.source` are all server-reachable. `km-transport.js` records the refusal result it builds in a private
  `WeakSet` (`isClientRefusal(res)`); `km-api-foundation.js` `transportFailureEnvelope` records its `errors[0]`
  object in its own private `WeakSet` only when the transport proves identity, and exposes
  `KM.api.isClientRefusal(errObj)`. The pass-through keeps the same object reference (test 11); a copy is not in
  the set. `details.policy_refusal` stays as a descriptive field only.
- `operation-system-db-api.js` `loadFactoryInventoryWorkspace`: sets `err.apiPolicyRefusal` only when
  `KM.api.isClientRefusal(errors[0])` is true (never from a field, never from text).
- `factory-stock.js` `_fsReadFailure_`: also reads `err.apiCode`. Typed classification only:
  - Sandbox health-gate verdict (`SANDBOX_BACKEND_*`, `SANDBOX_PIN_*`, `SANDBOX_GATE_*`, `SANDBOX_CALLER_CREDENTIAL_*`,
    `SANDBOX_CONFIG_URL_NOT_HELD`, `SANDBOX_IMPORT_SCOPE_MISMATCH`): `NON_RETRYABLE_SANDBOX_VERDICT`, remedy
    "fix the pin or deployment, then reload";
  - any other `SANDBOX_*` code (unchanged: server-typed `SANDBOX_*` via `apiCode` is the Sandbox router gate), or `apiPolicyRefusal` (the guard's `URL_UNPARSEABLE`, `BODY_UNPARSEABLE`, `KM_BODY_*`,
    `QUERY_BODY_ACTION_MISMATCH`, `NO_ACTION`): `NON_RETRYABLE_POLICY_REFUSAL`;
  - neither shows a Retry button or "Press Retry". Other codes keep their classification; side effect: a workspace
    failure now shows its real code instead of `READ_FAILED` (the four existing non-retryable configuration codes now
    also apply to workspace failures).
- `index.html`: `km-transport.js`, `km-api-foundation.js`, `operation-system-db-api.js`, `factory-stock.js` and the
  declared co-changed `factory-stock.css` move to `fpr1-20261205-v2` (v1 was never released; its bytes changed).

No guard check is relaxed, `factoryInventory.workspace.get` stays unrouted in the Sandbox, and a message
lookalike is NOT classified (tests 4, 8), and a server envelope carrying the flag or a forged
`__km_synthesized` stays retryable (tests 9, 10).

## Files

The repository stores these files LF; a Windows checkout has them CRLF. Hashes are sha256 (first 16 hex);
"LF" = the committed content (`git show <rev>:<file>`), "CRLF checkout" = the working-tree bytes on this machine.

| file | before (Main 53fef369): LF / blob | after: LF / blob | after: CRLF checkout | token |
| --- | --- | --- | --- | --- |
| `assets/js/api/km-transport.js` | `e9d502dd7990f8bd` / `0c0ff606` | `6e7d4d597fcd04ae` / `0f4b5862` | `1f6e8df8601cf347` | `r76-a2sad3-20261129` -> `fpr1-20261205-v2` |
| `assets/js/api/km-api-foundation.js` | `0928b3f5dae90ec0` / `811ab0f0` | `46acfeed958430dc` / `675521a7` | `f1551d4e2a17dd28` | `warehouse-lifecycle-20261125-v1` -> `fpr1-20261205-v2` |
| `assets/js/api/operation-system-db-api.js` | `b3845ccac89142a9` / `13f5cdc9` | `a040c44e36c141cc` / `c50f235a` | `c552dda6f98977b1` | `shipment-workspace-active-20261126-v1` -> `fpr1-20261205-v2` |
| `assets/js/pages/factory-stock.js` | `50b566e888501f26` / `93c2fd87` | `e646700d19835d88` / `ce5e1910` | `914e9051e2be94b3` | `po200-shared-20261127-v2` -> `fpr1-20261205-v2` |
| `index.html` | `09aa99fa0282f546` / `77d37ca5` | `4620a00925e8bb10` / `daff5f4a` | `fceb84df6d9db15a` | also `factory-stock.css` (bytes unchanged, blob `1c0f9bbe`) `r76-a2sad3-20261129` -> `fpr1-20261205-v2` |

## Tests

`assets/tests/factory-policy-refusal-retry-r1.test.cjs` (real adapter chain + `loadFactoryInventoryWorkspace`
+ the page's own `_fsReadFailure_` / `_fsStateHtml_`; fetch rejects in the guard's `namedError` shape):
RED 3/2 on 53fef369 -> 5/0 (`df6f0656`); review cases RED 6/2 (`0198a641`) -> 8/0 (`8736fff5`);
identity blocker RED 8/3 (`7eaf1321`) -> 11/0 (`ca75be1e`).
Cases: cross-layer typed + non-retryable + exactly one guard call; renderer has no button / "Press Retry";
control network failure retryable with Retry (one auto retry, as before); lookalike message stays retryable;
malformed typed code not trusted; six non-SANDBOX guard codes typed and non-retryable; four verdict codes get the
verdict state and reload remedy; an `apiCode` without the typed flag stays retryable; an HTTP-200 server envelope
with `details.policy_refusal:true` stays TRANSIENT/retryable with Retry, also with forged `meta.__km_synthesized` /
`source:"transport"`; `KM.api.isClientRefusal` is true only for the synthesized object (false for a JSON or
`Object.assign` copy, a server error with the same fields, and a network failure).

Regression (one at a time; rerun after `ca75be1e`, FAIL sets compared to the same suite at `7eaf1321`, and
earlier to 53fef369, identical): identical FAIL sets for
shared-api-transport-reliability-f1-7n-fb-4e (365/7), shared-transport-timeout-classification r3 (115/5),
s3-r1a-factory-inventory-loading-stability (54/6), factory-inventory-adjustment-stability-r1 (94/1); the same
counts for sku-read-path-reliability-f1-7n-fb-4c-r1 (183/6) and deployment-identity-and-workset-truth fb-3a
(6 FAIL of 201); factory-template-live-cache-bust-f1-7n-r1 9/1 -> 10/0; s3-r8-request-budget-and-settlement 70/0;
km-api-foundation-compat 49/1 (PG1 offender list campaign-risk.js only, as on Main; a factory-stock.js comment
naming the foundation global had added it, reworded in `c803a5f6`); nd3-production-health-release 32/0 after `5f09fb50` (its "frontend unchanged since U" check compared the WORKING
TREE, so any later frontend change failed it; it is now scoped to the GS-prep commit U..53fef369, intent unchanged).
NOT RUN (before and after alike): apps-script-read-redirect-transport r4a1 (reads 00_config, refused by the
private-read guard), km-body-request-contract s8-r4d-e5 (SyntaxError in the suite itself), po-factory-200-rows
(needs a git-ignored output/ package).

## Rollback

Revert the branch's commits (`git revert ca75be1e 7eaf1321 6f8c525a 5f09fb50 8736fff5 0198a641 a2306bed df6f0656 0e0c71d7`,
or only the product commits `c803a5f6 ca75be1e 8736fff5 df6f0656`), or re-publish the before blobs above. No data, GS or settings involved.

## Known follow-up (not in this delta)

`production-guard.js` refuses with plain `Error('PRODUCTION_ACTION_NOT_ENABLED')` etc. (no typed property), so a
Production client-side policy refusal is still flattened to `HTTP_TRANSPORT_ERROR` and auto-retried once. Typing it
(e.g. a `productionCode` property carried the same way) is a separate, reviewed change.

## Main narrow package (REV3 §8, 2026-12-05)

**Latest Main, read-only fetch:** `git fetch origin main` and `git ls-remote origin refs/heads/main` both answered
`53fef369c23710250fd515336ff91511c403bcec` - the base of this branch, so nothing landed on Main since. Trial merge
(`git merge-tree --write-tree origin/main 7db818ca`): fast-forward, no conflict, result tree `51416fd703a79cd87ed5a671911f3478dbc4368c`
= the tree of `7db818ca`. No rebase needed.

**Product diff** (5 files, +73 / -19): `assets/js/api/km-transport.js`, `assets/js/api/km-api-foundation.js`,
`assets/js/api/operation-system-db-api.js`, `assets/js/pages/factory-stock.js`, `index.html` (5 tokens -> `fpr1-20261205-v2`). No
`assets/specs` file. Tests: `assets/tests/factory-policy-refusal-retry-r1.test.cjs` (new), `assets/tests/nd3-production-health-release.test.cjs`
(scope narrowed, acknowledged by its owner). This card.

| role | commits (full SHA) |
| --- | --- |
| product | `df6f0656816f6bfc75e373c2dc2e0a9e9da70e14`, `8736fff5431ca25766d6e9b9f77105d9fdbdcbfe`, `ca75be1e04b917306af140cdd5e080fa132b0a9c`, `c803a5f623ffb6224ff6d4c09b70f6db467ab335` |
| tests | `0e0c71d7833ee6e2dc66b74225d1d6d389561922`, `0198a6415676f89e6af5d39ba1846a33595b02e2`, `7eaf13219f02a2f328021e71af5b60bc44af8024`, `5f09fb50192f168efc6603c3e24f553230fe2ad9` |
| card | `a2306bed126a624976bdbff05a166e9d3ca5faac`, `6f8c525aa430bc0eb18c3006c003350743e0fc7a`, `43dfe1894437e2f9ac88cc12dae1335205963a27`, `7db818ca5f39a8e2a496ed263b1f99d0ba858193`, plus this section |

**Dependencies:** Main `53fef369` only. APPS_SCRIPT_SYNC_REQUIRED: NO; BUNDLE_REBUILD_REQUIRED: NO; no data / settings / trigger.
Independent of Chat, T, PO200, W, F, ALLOC, ORDER. NOT in this package and never to Main: the Sandbox copy `-auth4g`, the Sandbox
guard / overlay / pin binding, and every TEST tool or reproducer.

**Regressions on the merge result** (fresh worktree at `7db818ca`, one suite at a time): factory-policy-refusal-retry-r1 11/0;
km-api-foundation-compat 49/1 (PG1 offender `campaign-risk.js` only, as on Main); factory-template-live-cache-bust 10/0;
nd3-production-health-release 32/0; s3-r8 70/0; and with the same FAIL sets as Main `53fef369`: shared-api-transport fb-4e 365/7,
timeout r3 115/5, s3-r1a 54/6, factory-inventory-adjustment 94/1, sku-read-path 183/6, fb-3a 6 of 201. NOT RUN as listed above.

**Reviews:** first review APPROVE WITH NITS (nits closed in `8736fff5`); nit round REQUEST CHANGES (blocker: a server-reachable field
decided the refusal), closed by `ca75be1e`; identity fix independent review APPROVE WITH NITS; its two nits (`c803a5f6` and the Sandbox
branch file sync) were verified closed by the coordinator - not a second independent review.

**Minimum native evidence and what is missing:** native NOT RUN anywhere. (1) Sandbox: `-auth4g` retest - Factory Inventory shows the
policy refusal with no Retry and no automatic retry (card on the Sandbox branch); not served yet. (2) Production after publish (read-only):
the page serves the five `fpr1-20261205-v2` tokens and Factory Inventory loads normally. Production never sets `sandboxCode`, so the
refusal branch cannot fire there; the visible Production change is that a workspace read failure shows its real code instead of
`READ_FAILED`. The old message-only reproducer case stays red by design (no message-text classification).

**Paired rollback (frontend only):** `git revert --no-edit c803a5f6 ca75be1e 8736fff5 df6f0656` (product; restores the five old tokens),
or the whole range; then the user publishes. No Apps Script step, nothing to pair on the GS side.

**Sensitive-history scan** of `53fef369..7db818ca` (12 commits, added lines and messages): Apps Script / deployment ids 0, real `/exec` ids 0
(the test uses a synthetic `P` x 40 id), webhooks 0, caller credential values 0, PIN files / symbols 0, temporary-folder or scratch paths 0, secret
values 0, sheet ids 0. Emails: only the `Co-Authored-By` noreply trailer (12). Private-name mentions: two card lines naming the private config
file as the reason a suite was NOT RUN (text only, no content), and one property-name match (the word envelope) in km-api-foundation.js (not a file).

Production guard follow-up (untyped `production-guard.js` errors) stays separate, as above.
