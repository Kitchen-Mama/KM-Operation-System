# ND3 Production GS Preparation

Date: 2026-12-04, Asia/Taipei.
Immutable Main base: `d2c59aa6979971f29bf765a875fbcab4ca448b88`.
Preparation worktree base: U-on-Main `55c94c4442ceaa727c34da1a74819c49af5084ef`.
Status: source preparation for the explicitly Owner-authorized Main push.
Live update is Owner-only and NOT performed by Codex. The corresponding ND3
frontend is NOT included in this commit.

## Scope

APPS_SCRIPT_SYNC_REQUIRED: BOTH `01_router.gs` and `63_api_v1_system_health.gs`.
BUNDLE_REBUILD_REQUIRED: NO. FRONTEND_UPDATE_REQUIRED: NO for this preparation.
Test and this report are GIT_ONLY.

The eight actions already have real Main routes and owners:

| Action | Handler | Owner |
| --- | --- | --- |
| updateShippingPlanStatus | handleUpdateShippingPlanStatus_ | 11_ |
| completeShippingPlan | handleCompleteShippingPlan_ | 11_ |
| updateShippingPlanLineQty | handleUpdateShippingPlanLineQty_ | 11_ |
| appendShippingPlanNote | handleAppendShippingPlanNote_ | 11_ |
| shippingPlan.rateCardOptions | handleShippingPlanRateCardOptions_ | 11_ |
| shippingPlan.selectRateCard | handleShippingPlanSelectRateCard_ | 11_ |
| updateShipment | handleUpdateShipment_ | 12_ |
| shippingPlan.mixedCartons.save | handleWeeklyDraftLines_ | 83_ |

63_ registers these actions, taking the registry count from 63 to 71. Its
required-action list version moves 20 -> 28, not 21: canonical decision
D-S8-B3-173 and release-stamp test H3 count added registry rows, not releases.
63_'s existing SYS_BUILD_VERSION_ gains exactly `-ND3`; its self-expectation
and 01_'s Production profile SYS expectation match that same new value.
01_ has no other change. RTR_BUILD_VERSION_, global deployment release
(`F1-7N-FC-1B-E3-R4-A2-R1-R6-R7-R71`), action contract 25, transport contract,
all other module expectations, endpoint, DB fingerprint, policy hash, action
allowlist and import scopes remain unchanged. No action is newly authorized.

No frontend, Package U, business owner, bundle, private configuration, settings,
trigger, data or Sandbox installation is changed. Do not copy Sandbox fixed63
or any entire candidate tree into Production.

## Verification

Run from this worktree:

```text
node --test assets/tests/nd3-production-health-release.test.cjs
```

Executed in this preparation: 32 tests PASS, 0 FAIL, 0 skipped; exit 0.
`git diff --check`: clean. Native Production update/readback: NOT RUN.

The focused test runs the actual Main-derived router doPost, Production
action/module checks and health functions in a local VM. Business handlers
are recording stubs, but each of the eight declarations is verified against
its unchanged immutable Main owner. GAS services, session success, DB identity,
external owner stamps and runtime/schema authorities are synthetic; no real
DB, private file, credential or network is accessed.

Coverage includes baseline RED for all eight probes; exact GS-only delta;
eight dispatches; eight missing-route refusals; eight missing-handler health
and dispatch refusals; matching SYS/self/profile stamps; both mixed-version
pair refusals; unchanged profile/allowlist and U frontend; authentication,
unknown-action and invalid mixed-carton-payload refusals. Health cannot detect
a removed route body by itself, so dispatch is tested independently.
These are local source checks, not native business-workflow acceptance.

## Owner Manual Release

1. Recheck the latest Main and the current Production public sources before
   integration or installation. Stop on unexplained drift. Preserve newer
   accepted fixes; do not overwrite a later router/profile from an old copy.
   Review the exact four-file preparation separately from any future frontend.
2. Record the current existing Web App deployment/version and retain BOTH old
   public 01_ and 63_ source files as the rollback pair. Keep endpoint, access,
   execution identity, bound DB, secrets, properties and settings unchanged.
3. Owner manually updates BOTH public files from
   `assets/specs/active/apps-script/` in the correct Production project.
   Wait for both saves and independently read back their public contents.
   Do not publish either half alone: mixed pairs deliberately refuse requests.
4. Owner creates ONE new version containing BOTH files, then updates the
   EXISTING Web App deployment to that version. No clasp or automated Live
   editing is part of this preparation. Do not change triggers or settings.
5. Using the existing authenticated same-origin application transport, make
   a read-only `system.health` POST with `probe_actions` containing all eight
   actions in the table. Do not put credentials in URLs, logs or Git, and do
   not POST those eight business actions as a smoke test.
6. Verify `success:true`, `ok:true`, `read_only:true`, zero write counters,
   the unchanged global release, action contract 25, list version 28, count
   71 and system-health module build equal to the old full stamp plus `-ND3`.
   Require `mixed_deployment:false`, no required absent/stale modules,
   `router_ready:true`, `db_reachable:true`, `schema_ready:true`, and every
   caller-probe action known, available and mapped to its exact handler.
   Optional absences are not permission to install or run a migration.
7. Record the actual new version/readback and health evidence. Keep the old
   frontend, including accepted Package U, unchanged. GS first; only after
   these checks pass may a separately reviewed/authorized ND3 frontend be
   published. This prep does not claim that future frontend is installed or
   that Submit/Approve/mixed-carton business execution has passed natively.

## Rollback

On a source, stamp or health mismatch, stop before frontend publication.
Owner repoints the existing deployment to the previously recorded known-good
version containing BOTH old files. If restoring editor sources, restore BOTH
old 01_ and 63_ together; never mix the new SYS declaration with an old profile
expectation. The GS source baseline at the preparation SHA is identical to
immutable Main. Do not roll back Package U, clear data, replay business actions,
change settings or recreate triggers. Recheck authenticated read-only health;
the old registry's known ND3 gaps return and must not be labelled a new PASS.
