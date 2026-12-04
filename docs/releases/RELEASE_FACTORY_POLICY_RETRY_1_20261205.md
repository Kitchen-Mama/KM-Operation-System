# FACTORY-POLICY-RETRY-1 — Main-bound frontend delta

Date: 2026-12-05, Asia/Taipei. Base: Main `53fef369`. Branch `codex/factory-policy-retry-20261205`
(commits `0e0c71d7` RED test, `df6f0656` fix). Local only: not pushed, not deployed.
APPS_SCRIPT_SYNC_REQUIRED: NO. BUNDLE_REBUILD_REQUIRED: NO. FRONTEND_UPDATE_REQUIRED: YES (3 files).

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
- `factory-stock.js` `_fsReadFailure_`: also reads `err.apiCode`; a typed `SANDBOX_*` code is
  `NON_RETRYABLE_POLICY_REFUSAL` (no Retry button, no "Press Retry"). Other codes keep their classification;
  side effect: a workspace failure now shows its real code instead of `READ_FAILED` (the four existing
  non-retryable configuration codes now also apply to workspace failures).
- `index.html`: `km-transport.js`, `factory-stock.js` and the declared co-changed `factory-stock.css` move to
  `fpr1-20261205-v1`.

No guard check is relaxed, `factoryInventory.workspace.get` stays unrouted in the Sandbox, and a message
lookalike is NOT classified (test 4).

## Files

| file | before (LF = bytes; blob) | after (LF = bytes; blob) | token |
| --- | --- | --- | --- |
| `assets/js/api/km-transport.js` | `e9d502dd…` / `0c0ff606` | `91ff27da…` / `6856b909` | `r76-a2sad3-20261129` -> `fpr1-20261205-v1` |
| `assets/js/pages/factory-stock.js` | `50b566e8…` / `93c2fd87` | `1fdb6f32…` / `b88746cc` | `po200-shared-20261127-v2` -> `fpr1-20261205-v1` |
| `index.html` | `09aa99fa…` / `77d37ca5` | `4072a2ac…` / `d8823a7c` | also `factory-stock.css` `r76-a2sad3-20261129` -> `fpr1-20261205-v1` |

## Tests

`assets/tests/factory-policy-refusal-retry-r1.test.cjs` (real adapter chain + `loadFactoryInventoryWorkspace`
+ the page's own `_fsReadFailure_` / `_fsStateHtml_`; fetch rejects in the guard's `namedError` shape):
RED 3/2 on 53fef369 -> 5/0. Cases: cross-layer typed + non-retryable + exactly one guard call; renderer has no
button / "Press Retry"; control network failure retryable with Retry (one auto retry, as before); lookalike
message stays retryable; malformed typed code not trusted.

Regression (one at a time, baseline = same suite on 53fef369 without the fix): identical FAIL sets for
shared-api-transport-reliability-f1-7n-fb-4e (365/7), shared-transport-timeout-classification r3 (115/5),
s3-r1a-factory-inventory-loading-stability (54/6), factory-inventory-adjustment-stability-r1 (94/1);
factory-template-live-cache-bust-f1-7n-r1 9/1 -> 10/0; s3-r8-request-budget-and-settlement 70/0.
NOT RUN (stop before the fix and after it alike): apps-script-read-redirect-transport r4a1 (reads 00_config,
refused by the private-read guard), km-body-request-contract s8-r4d-e5 (SyntaxError in the suite itself),
po-factory-200-rows (needs a git-ignored output/ package).

## Rollback

`git revert df6f0656` (restores the three files and tokens above), or re-publish the before blobs. No data,
GS or settings involved.

## Known follow-up (not in this delta)

`production-guard.js` refuses with plain `Error('PRODUCTION_ACTION_NOT_ENABLED')` etc. (no typed property), so a
Production client-side policy refusal is still flattened to `HTTP_TRANSPORT_ERROR` and auto-retried once. Typing it
(e.g. a `productionCode` property carried the same way) is a separate, reviewed change.
