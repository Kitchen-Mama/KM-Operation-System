# READY FC And AI Plan Recovery

Local repair on top of d6022414. No Live Calculate, AI Plan, cancellation, Send,
property changes or cloud deployment was performed. Push requires this turn's
separate explicit authorization.

## Calculation Boundary

- The currently reachable READY missing-FC case is a missing current month.
  Future T1-T4 missing regular months still fail the existing admission check;
  this release does not promote BLOCKED or SKIPPED rows to READY.
- Monthly Order Planning uses the canonical forecast normalizer for its current
  month only after successful snapshot/schema/identity checks. Missing year or
  blank month means regular FC zero by READY_MISSING_ZERO_V1, not an explicit
  source zero. Valid regular FC wins; current events remain fully counted.
- Invalid, negative, conflicting, unattributable FC or a failed read/header check
  refuses the result instead of zero-filling it. Stock and incoming are unchanged.
- Same-run evidence records the regular base, target, special demand and distinct
  provenance. The Chinese explanation and offline auditor use that evidence.
  Historical missing evidence remains unconfirmed, never retroactively relabelled.
- Gap jobs carry the new policy version. Old completed results are incompatible
  with new AI Plan reads; old in-flight calculations cannot mix policies.

## AI Plan Repair

- Only explicit DONE with a complete cursor, valid whole-number counts and a
  count sum equal to the cursor is completion. An empty/partial success ACK is
  not DONE and missing counts are not displayed as zeros.
- A malformed successful continuation is reconciled once using the read-only
  status endpoint for the same run and scope. An inconclusive status stops;
  failed transports are not blindly replayed.
- Unknown-count results show a read-only status button, not zero counts. A
  running job's explicit resume action never sends another START.
- All checks the existing global job before any new scope start. A RUNNING job
  is identified with its actual scope and progress, with an explicit resume
  action that rechecks its identity and continues it without a new START.
  No job is silently cancelled, stolen or cleared.
- Confirmed NO_ACTION-only counts are benign. Real or unexplained NOT_READY,
  conflict, unverified write/readback or failure still stops remaining sites.
- All remains sequential and non-transactional. Saved drafts survive a stop.
  Existing manual-edit and duplicate-draft guards remain unchanged. No Send.

The Owner supplied a read-only status showing a partially processed CA job;
its identifiers and counts remain in the private incident report, not here.
The original empty-counter response was not captured. The permissive parser
and NO_ACTION stop are reproducible defects; the exact network response that
ended the original browser drive is not independently proven.

## Verification

82 focused Node tests passed:

```text
node --test assets/tests/planning-stock-display-20261212.test.cjs assets/tests/planning-ready-fc-20261213.test.cjs assets/tests/planning-ai-all-20261213.test.cjs assets/tests/planning-gap-chinese-20261213.test.cjs assets/tests/ongoing-workspace-20261212.test.cjs assets/tests/ongoing-release-20261212.test.cjs assets/tests/gap-job-lease.test.cjs
```

Browser fixture checks passed at 1440px / 390px with all network blocked:
unknown counts, actual recovery button target and viewport bounds. The All
scope modal fixture was also rerun. Bundle executable AST and runtime identity
match the canonical 65-module build.

Existing legacy checks remain open: planning-demand 24 pass / 6 fail on both
parent and repair; gap-materialization-job 145 pass / 1 fail on both; the older
request-draft-job script crashes at its outdated facts fixture on both. The
canonical frontend job script retains the same three older source-assertion
failures after updating its DONE fixture to require terminal counts. No full
repository pass claim; older unrerun failures remain historical.

The historical private snapshot was audited without rewriting it: 40,658 checks,
six evidence failures on the same three rows (two missing-proof checks each).
That is not six new affected rows, a new Live calculation or acceptance. A fresh
calculation is required to obtain the new policy evidence.

## Manual Installation

APPS_SCRIPT_SYNC_REQUIRED (replace together over the complete prior backend):

```text
01_router.gs
42_api_v1_recommendation_workspace.gs
46_api_v1_gap_materialization_job.gs
63_api_v1_system_health.gs
90_generated_supply_planning_bundle.gs
```

BUNDLE_REBUILD_REQUIRED = YES (generated locally by the release tool).
No schema migration and no 48_ replacement. Copy from GS-UPDATE and create a
new version of the existing Web App deployment. Do not clear job properties.
Verify the new manifest's policy and module identities, refresh Pages, then run
a separately authorized fresh full Calculate. Old calculations are deliberately
refused; an old draft job may stop with GAP_GENERATION_CHANGED, preserving drafts.
Review any unfinished old work before installing/recalculating.

Only after a new verified calculation should a separately authorized limited
AI Plan repeat test compare draft IDs, quantities, manual fields and untouched
sites. Live acceptance remains PENDING; this release is not full-site approval.
