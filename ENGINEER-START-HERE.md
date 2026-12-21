# Kitchen Mama ONE / Engineer Review Candidate

This branch contains a limited handbook and DB review candidate, authorized by Owner on 2026-12-21. It is not production acceptance, an aligned Live/Sandbox release, a real-data export, or a writer cutover.

## Start Here

1. Clone this repository and check out `codex/local-server`. Record `git rev-parse HEAD` before reviewing. Do not use an uncommitted development worktree as the baseline.
2. Read [DB Scope and Reproduction](docs/system-handbook/ENGINEER-DB-START.md), then [Known Gaps](docs/system-handbook/evidence/round-l/LF/pack/KNOWN-GAPS.md). Do not apply the SQL to Live, UAT, Sandbox or Supabase.
3. Open `docs/system-handbook/web/tasks.html` directly in a local browser. GitHub displays the HTML source; download or clone the branch to run the offline handbook. Select `ONE-C-06` for DB review and use the engineering report action.
4. Fill the actual checked commit, scope, conclusion and reproducible evidence. The action opens a GitHub Issue draft; the engineer must submit it on GitHub. No access token is stored in the handbook. Repository/Issue access is required and has not been changed by this delivery.
5. Owner can use [Per-Page Events](docs/system-handbook/OWNER-EVENTS-START.md) and fill the six blank role/permission columns. Technical UNKNOWN entries remain engineering work.

## Fixed Candidate

- Build: `20261221-l-5a4d1a5926fb`, handbook R25, task catalog v25 / 61 tasks.
- Source: Claude round l, run `20261221-043745-234169`, manifest `5a4d1a5926fbb8ea62d52e9bb159935c80e8a191fd40bdf969e3a118e4e6d864`.
- DB: 33 migration pairs (0019 unused), 79 tables, 138 views; 2,306 source columns classified. This does not establish business equivalence, real-data quality, business keys, business FK, RLS or Supabase compatibility.
- Claude source-run report: 116 PASS / 1 SKIP; 64 DB cleanup suites PASS. Codex separately verifies candidate file integrity and portable handbook behavior; these are not combined into a new PG-run total.
- Manual M1-M4: UNRUN. READY: NO. [GS Status](docs/system-handbook/GS-STATUS.md): not a full GS source handoff.
- [Delivery Metadata](docs/system-handbook/DELIVERY.json), [File Hash Manifest](docs/system-handbook/DELIVERY-MANIFEST.json), [Migration / Personal Notes](docs/system-handbook/MIGRATION.md).

## Safety Boundaries

Use only disposable local databases with synthetic fixtures and loopback binding. No Live configuration, credentials, real business rows or restricted GS source is included in this candidate. The root application `index.html` is not the handbook entry and is not authorized as a production test target.

GitHub Issues share engineering reports, not browser-local checkboxes or private notes. An engineering conclusion does not approve Owner decisions, grant roles, complete deployment, or clear remaining gates. Do not post credentials, personal paths, customer information or real rows in an Issue.

The handbook contains labelled excerpts/index entries for historical private sources, not the full original evidence archive. Unbundled sources are explicitly listed; their absence must not be counted as a passed check.
