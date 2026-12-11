# Planning Verification and Campaign / Tracking UI

Date: 2026-12-11 (Asia/Taipei)
Base: main 2d65be43e64a5a6a33f900bf50f835f99de4daf6
Boundary: local candidate only. No Live DB writes, GS editor changes, deployment, trigger changes or remote Git writes.

## Changes

- Promotion Risk Tracker is now Promo Monitor in the page and navigation.
- Add Promotion accepts the additive Promotion type through the shared frontend and published GS validator. Existing types and validation remain intact.
- Campaign Overview paginates campaign identities first. Expand a campaign for SKU, Site SKU, Forecast and pricing details. Existing scope, date and product filters remain available.
- Forecast joins use campaign and line identity, with legacy SKU fallback only when unique. Blank or ambiguous forecasts remain unknown, while real zero remains zero. Same-name campaigns in different scopes are never merged.
- Global Shipment shows nonzero lifecycle status groups only. Arrival awaiting receipt is not confused with completed receipt. Per-card delay/exception badges remain.
- Position-diagnostic download is hidden outside explicit debug mode.
- Search matches SKU and Site SKU on the shipment's own non-cancelled lines, together with the existing shipment/tracking/container keys. Cards and map share the same filtered collection.
- Forecast Management reads a complete selected-site saved-event catalogue rather than the report's filtered SKU/year slice. Failed reads are unavailable with Retry, not an empty list. Saved campaigns with no FC rows are also selectable.
- Select a saved event and use Add SKUs to Event. Appends preserve the exact campaign header/name/type and original SKU/FC rows, using one journaled command with locked duplicate checks. Legacy event-name promotion types are retained only for an explicit exact existing target; new campaigns keep the strict type list.

## GS Update for an Existing V10 Installation

APPS_SCRIPT_SYNC_REQUIRED:

1. 01_router.gs
2. 20_campaign_write_handlers.gs
3. 63_api_v1_system_health.gs
4. 90_generated_supply_planning_bundle.gs

BUNDLE_REBUILD_REQUIRED: YES (completed locally; 65 modules, AST equivalence PASS).

Replace these four files together in the existing correct Live project, save, and update the existing Web App deployment to a new version. Do not create another endpoint. Do not run schema migrations, reinstall triggers, clear properties or execute shipment / PO commands for this UI update.

The generated GS-UPDATE/MANIFEST.json contains the candidate policy hash and normalized-LF hashes for these four files. The new frontend explicitly accepts the exact installed V10 identity during manual rollout; wrong DBs, unknown identities, unsafe flags and module failures still fail closed. New Promotion types and explicit event appends require the updated GS before saving.

Reproduce the package after review:

```powershell
node assets/tools/build-campaign-tracking-20261211.cjs
```

The real business inputs and detailed calculation report are excluded from Git under output/planning-verification-20261211/. They must not be included in a commit or the GS zip.

## Verification Scope

- Live browser and native spreadsheet reads were read-only. Inputs were collected over multiple reads, not an atomic or historical snapshot.
- Correction (2026-12-11, after release): both requested Shopify rows reproduce at the saved calculation date after including frozen shipping-plan receiver lineage. The earlier replay omitted lineage snapshots and incorrectly shared an arrival owned by another site. The next calculation day's rolling demand differs normally. No production calculation change is required. NON_ATOMIC read evidence does not certify an exact historical input snapshot.
- Amazon Order Planning: the saved monthly arithmetic reproduces when its existing factory allocation is supplied. The last global run was cancelled, and its cross-site factory allocation was not reapproved. This is not a completed-run acceptance.
- No recalculation, shipment confirmation, stock posting, document generation, PO send or campaign creation was performed against Live.

## Local Tests

- Shared Promotion core and GS handler fixtures, including existing validation, rollback and idempotency.
- Daily warehouse workspace: 78 checks, including frozen plan receiver ownership and exclusion from another site's incoming supply.
- Monthly dated incoming: 14 cases; listing / condition isolation: 14 cases.
- Existing V9 identity regressions plus exact V10 / new candidate identity tests, unsafe-target refusals, and published-bundle type parity.
- Campaign Overview: 36 browser checks across 1440px and 390px, including expansion, scoped filters, zero/blank/ambiguous forecasts and duplicate campaign names.
- Campaign builder: 25 browser checks, including selecting Promotion on mobile and local lost-acknowledgement recovery.
- Global Shipment: 37 browser checks across desktop/mobile, including SKU/Site SKU search, cancelled-line exclusion, failure-state clearing, zero outbound requests, WebGL pixel checks and drag interaction.
- Forecast Management: 30 desktop/mobile browser checks against the actual page and local GS handlers, including empty filtered report inputs, other-year saved events, empty-FC saved headers, legacy promotion type retention, readable numeric inputs, exact-header preservation, one-command append, duplicate replay and read-failure Retry. The legacy uniqueness suite passes 116 checks and rejects all 13 mutants.

All browser authoring writes were to isolated synthetic fixtures, not Live.

Legacy test caveat: supply-planning-apps-script-bundle.test.js fails its old byte-for-byte generator and KMCID-owner assertions. Both failures were reproduced against untouched base 2d65be43. The published-bundle builder's AST equivalence check passes; this task does not rewrite those pre-existing published-core differences.

## Release Boundary

Release follow-up (2026-12-11): the user subsequently authorized publishing 8a3542a5 to main. Remote main, the successful Pages build, and 14 changed frontend assets were verified against that release. Apps Script synchronization remains a separate user-owned operation, not inferred from the frontend release. The verification correction and regression follow-up are local-only and need no GS update. The instructions below describe the original pre-release boundary, not a fresh permission to push.

No push or deployment is authorized in this task. Keep the candidate on its isolated codex/planning-campaign-tracking-20261211 branch until reviewed. Do not switch or reset the dirty main workspace. Remote integration and Apps Script synchronization remain user-owned separate steps.

Manual Git release commands, from this task's isolated worktree after review:

```powershell
git status --short
git branch --show-current
git show --stat HEAD
git push origin HEAD:main
```

The push must be a normal fast-forward. If main advanced, stop and integrate/retest; never force-push. Apps Script replacement/deployment is a separate manual step using the four-file package above.
