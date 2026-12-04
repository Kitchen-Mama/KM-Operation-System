# FACTORY-POLICY-RETRY-1 — Main-bound frontend delta

Date: 2026-12-05, Asia/Taipei. Base: Main `53fef369`. Branch `codex/factory-policy-retry-20261205`.
Commits: `0e0c71d7` RED test, `df6f0656` fix, `a2306bed` card, `0198a641` RED (review nits),
`8736fff5` nit fix, `5f09fb50` GS-prep test scope, plus this card update. Local only: not pushed, not deployed.
APPS_SCRIPT_SYNC_REQUIRED: NO. BUNDLE_REBUILD_REQUIRED: NO. FRONTEND_UPDATE_REQUIRED: YES (4 files).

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
- `operation-system-db-api.js` `loadFactoryInventoryWorkspace`: carries that typed `details.policy_refusal`
  as `err.apiPolicyRefusal` (never from text).
- `factory-stock.js` `_fsReadFailure_`: also reads `err.apiCode`. Typed classification only:
  - Sandbox health-gate verdict (`SANDBOX_BACKEND_*`, `SANDBOX_PIN_*`, `SANDBOX_GATE_*`, `SANDBOX_CALLER_CREDENTIAL_*`,
    `SANDBOX_CONFIG_URL_NOT_HELD`, `SANDBOX_IMPORT_SCOPE_MISMATCH`): `NON_RETRYABLE_SANDBOX_VERDICT`, remedy
    "fix the pin or deployment, then reload";
  - any other `SANDBOX_*` code, or `apiPolicyRefusal` (the guard's `URL_UNPARSEABLE`, `BODY_UNPARSEABLE`, `KM_BODY_*`,
    `QUERY_BODY_ACTION_MISMATCH`, `NO_ACTION`): `NON_RETRYABLE_POLICY_REFUSAL`;
  - neither shows a Retry button or "Press Retry". Other codes keep their classification; side effect: a workspace
    failure now shows its real code instead of `READ_FAILED` (the four existing non-retryable configuration codes now
    also apply to workspace failures).
- `index.html`: `km-transport.js`, `operation-system-db-api.js`, `factory-stock.js` and the declared co-changed
  `factory-stock.css` move to `fpr1-20261205-v1`.

No guard check is relaxed, `factoryInventory.workspace.get` stays unrouted in the Sandbox, and a message
lookalike is NOT classified (tests 4, 8).

## Files

The repository stores these files LF; a Windows checkout has them CRLF. Hashes are sha256 (first 16 hex);
"LF" = the committed content (`git show <rev>:<file>`), "CRLF checkout" = the working-tree bytes on this machine.

| file | before: LF / blob | after: LF / blob | after: CRLF checkout | token |
| --- | --- | --- | --- | --- |
| `assets/js/api/km-transport.js` | `e9d502dd7990f8bd` / `0c0ff606` | `232c4822fb11364d` / `6856b909` | `91ff27daa27b5d01` | `r76-a2sad3-20261129` -> `fpr1-20261205-v1` |
| `assets/js/api/operation-system-db-api.js` | `b3845ccac89142a9` / `13f5cdc9` | `e5c8f0b3947d9d39` / `bbee26b8` | `59a70ba5b9a72891` | `shipment-workspace-active-20261126-v1` -> `fpr1-20261205-v1` |
| `assets/js/pages/factory-stock.js` | `50b566e888501f26` / `93c2fd87` | `14863718573053b5` / `bd835820` | `ba37cd34b44d2f62` | `po200-shared-20261127-v2` -> `fpr1-20261205-v1` |
| `index.html` | `09aa99fa0282f546` / `77d37ca5` | `03795e4abeb01190` / `fc5ef2bf` | `9702f0ff5696138e` | also `factory-stock.css` `r76-a2sad3-20261129` -> `fpr1-20261205-v1` |

## Tests

`assets/tests/factory-policy-refusal-retry-r1.test.cjs` (real adapter chain + `loadFactoryInventoryWorkspace`
+ the page's own `_fsReadFailure_` / `_fsStateHtml_`; fetch rejects in the guard's `namedError` shape):
RED 3/2 on 53fef369 -> 5/0 (`df6f0656`); review cases RED 6/2 (`0198a641`) -> 8/0 (`8736fff5`).
Cases: cross-layer typed + non-retryable + exactly one guard call; renderer has no button / "Press Retry";
control network failure retryable with Retry (one auto retry, as before); lookalike message stays retryable;
malformed typed code not trusted; six non-SANDBOX guard codes typed and non-retryable; four verdict codes get the
verdict state and reload remedy; an `apiCode` without the typed flag stays retryable.

Regression (one at a time, baseline = same suite on 53fef369 without the fix): identical FAIL sets for
shared-api-transport-reliability-f1-7n-fb-4e (365/7), shared-transport-timeout-classification r3 (115/5),
s3-r1a-factory-inventory-loading-stability (54/6), factory-inventory-adjustment-stability-r1 (94/1); the same
counts for sku-read-path-reliability-f1-7n-fb-4c-r1 (183/6) and deployment-identity-and-workset-truth fb-3a
(6 FAIL of 201); factory-template-live-cache-bust-f1-7n-r1 9/1 -> 10/0; s3-r8-request-budget-and-settlement 70/0;
nd3-production-health-release 32/0 after `5f09fb50` (its "frontend unchanged since U" check compared the WORKING
TREE, so any later frontend change failed it; it is now scoped to the GS-prep commit U..53fef369, intent unchanged).
NOT RUN (before and after alike): apps-script-read-redirect-transport r4a1 (reads 00_config, refused by the
private-read guard), km-body-request-contract s8-r4d-e5 (SyntaxError in the suite itself), po-factory-200-rows
(needs a git-ignored output/ package).

## Rollback

Revert the branch's commits (`git revert 5f09fb50 8736fff5 0198a641 a2306bed df6f0656 0e0c71d7`, or only the
product commits `8736fff5 df6f0656`), or re-publish the before blobs above. No data, GS or settings involved.

## Known follow-up (not in this delta)

`production-guard.js` refuses with plain `Error('PRODUCTION_ACTION_NOT_ENABLED')` etc. (no typed property), so a
Production client-side policy refusal is still flattened to `HTTP_TRANSPORT_ERROR` and auto-retried once. Typing it
(e.g. a `productionCode` property carried the same way) is a separate, reviewed change.
