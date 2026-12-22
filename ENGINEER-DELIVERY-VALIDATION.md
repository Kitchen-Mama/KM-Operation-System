# Permissions And Review Scope Revision

- Entry: [latest permissions review](docs/system-handbook/PERMISSIONS-REVIEW.md), task ONE-C-20.
- Owner policy: seven direct answers recorded; 150 business actions and 222 engineering groups, 372 stable IDs.
- Workbook: 2232 documented cells; zero Owner acceptance cells auto-filled. Engineering inheritance is not an independent grant.
- Original workbooks, r3 and GS package bytes unchanged. No Live roles, database data or deployment changed.
- Ace DB scope: P1 61 in-depth; P2 23 scope/use review; P3 19 defer/retention check only, not deletion permission.
- Package: 337 payload files, 920 local links, privacy/link issues 0.
- Manifest: `77513c536e49dd624b8b447a5d229698342ef76bf0d4633e124f276b509560f2`.
- Local Server keeps its equivalent, locally reserialized DB-TABS.csv; 103 rows and field values were verified identical, and the file is not overwritten.
- Full Live/PG/browser acceptance is not inferred; see the scoped test evidence below.

## Scoped Verification

- Installed handbook unit tests: 113/113 PASS.
- Task/report/permission entry browser tests: 9/9 PASS at desktop and mobile widths; no inferred Owner acceptance.
- Saved XLSX formula/style/worksheet order and source-preservation checks PASS; 56 source positions checked.
- Native Excel interaction, full browser regression, PG regression and Live RBAC acceptance were NOT_RUN.

## Prior Revision Evidence (Historical)

# DB Tab Handoff Revision

Local candidate only; NOT PUSHED. Prior published branch baseline: 87f3918a.

- Entry: [DB tab review](docs/system-handbook/DB-TAB-REVIEW.md), task ONE-J-01 / DB-02.
- 103 historical source tabs: 59 A, 11 B, 8 C, 25 D; none is automatically confirmed active.
- 49 static-reference tabs; 92 r3 crosswalk tabs / 2306 columns; 61 review-priority candidates.
- Owner activation and Ace result fields remain blank. No Live metadata or business rows were read.
- 906 local links checked; share scan 0 findings. DB/GS package bytes and frozen 386 Phase 2 files unchanged.
- Current navigation/CSV revision did not rerun the full browser suite or PG regression.
- Manifest: `9fcb1756d38c8a417eb78669bf0d04525f25ba9314975e8b147a0d55bb709e1d`.

## Prior Published Validation (Historical)

# Ace Handoff Navigation Revision

Current portable manifest: `7432320ccb2959820c0e20cfd6db9f1110ed12896f28133ab8c86350cdb3dd70`.

- Start at [Ace step-by-step handoff](docs/system-handbook/ACE-HANDOFF.md#one-j-01). It identifies ONE-J-01, six DB checks, an optional GS check, exact evidence files and separate DB/GS Issue draft links.
- GitHub renders the MD guide, not the interactive HTML. Downloaded task links select ONE-J-01 and can open its blank Ace report dialog; they never submit an Issue or preselect acceptance.
- The old generated entry wrongly redirected actual task/DB/GS links to gap notices. Its source-path rewrite is fixed and now checked semantically, not merely for reachable destinations. Query parameters are preserved.
- This revision: 113/113 installed handbook unit tests; 31/31 installed browser checks for direct task/report links, tasks, report/version guards, legacy migration and refresh; 3/3 focused entry/Issue-link checks. Zero FAIL/SKIP. Desktop/mobile 1440/390/320; no external requests or original workspace mutations in direct-link tests.
- 331 payload files, 892 checked local links, zero link/share-scan problems. All installed payload hashes match the candidate. No new full 90-test 3D/brand browser run is claimed for this navigation-only revision; the prior complete run is archived below.
- DB and GS files are byte-identical to a94eab41. DB r3 digest remains `ce741bf2853baa4682fd4ddff931a6306fcaa95d61bbe0d2301e75818a8b56b5`; 55+116 file checks, 25 claims, share scan 0 and LF_BASELINE MATCH pass. No new PG full regression, Live read, deployment, Issue submission or permission grant.
- READY NO; M1-M4 UNRUN. Candidate review does not mean Owner approval or final migration acceptance. GitHub access remains unverified; manual Issue submission and JSON fallback remain required.

## Archived a94eab41 Validation

The following describes the previously published baseline, not the newer navigation revision.

# Engineer Candidate Validation: r3 / GS Review / Task v27

Limited candidate on codex/local-server. Owner business review precedes Ace technical acceptance. READY NO; M1-M4 UNRUN.

## Exact Versions

- Portable delivery manifest SHA-256: ef14f2d8995281f78fa1a4bbb00b5cb114af6d1234d12bbedc8c5415b95fb1bc.
- DB r3 combined manifest SHA-256: ce741bf2853baa4682fd4ddff931a6306fcaa95d61bbe0d2301e75818a8b56b5.
- 328 payload files plus DELIVERY-MANIFEST.json; 65 stable task entries in Item/Subitem groups.
- Public main baseline used by N1: bafa38b1. Later event-display release: 1ac3f6d3. This docs-only candidate does not merge all public application code or establish Sandbox/cloud parity.

## Codex Independent Checks

- Actual isolated publication installation: one final complete run, 113/113 unit and 90/90 browser tests PASS, zero FAIL/SKIP. All 19 suite files returned exit 0.
- Desktop/mobile widths 1440, 390, 320; file-only requests; task migration, rollback, notes, imports, Issue draft/version guards and 3D canvas/interaction checks.
- All 328 installed payload hashes unchanged after tests. Portable task release gate PASS.
- 853 local links resolve; no missing-link or share-scan findings. 92 unavailable original source/locator references explicitly route to the unbundled-evidence ledger. A reachable gap notice is not verified source evidence.
- Both allowlisted permission xlsx containers scanned, no macros, active objects or external relationships. Initial draft: 57 actions / 171 source-backed cells, 372 stable IDs; 222 engineering groups blank. Every draft cell remains unapproved by Owner. Blank template retained.
- r3 verifier: 55 outer + 116 DB files match, 25 claims PASS, share scan 0, LF_BASELINE MATCH. r3 source bytes and its digest are unchanged.

## Not This Acceptance

No new full PostgreSQL regression was run by Codex in this publication. Package PG results are Claude's round-n evidence; round-m 125 PASS / 1 SKIP is not relabeled as a new run.

No Live migration samples, business-key/FK correctness, real-data reconciliation, RLS, Supabase differences, formal roles, writer cutover or cloud deployment are accepted. Six unresolved source fields remain separate from six Owner permission columns. BC-11/12/21 remain unlanded candidates; BC-13 partial. The header-company trust edge needs engineering review before landing.

GS is a review inventory/next-slice package, not a full port: 377 GS actions = 7 executable synthetic TS + 1 stub + 361 not ported + 8 restricted; 2 Server-only actions separate. The DB pack does not include GS parity sources. External links and Ace's real GitHub permissions remain unverified.

## Reporting and Failures

Open [tasks](docs/system-handbook/web/tasks.html), select the Ace subitem, create a version-pinned GitHub Issue draft, then submit manually. No token is stored and an Issue does not automatically update or approve local tasks across computers. JSON export remains available. No Issue was submitted by Codex.

Failed preflights were preserved privately: two source-root path assertions and one old blank-workbook wording assertion failed in the initial portable tests. That failed run was stopped. A subsequent complete preflight had three failures because one historical test assumed exactly three handoff links, before the draft workbook and summary added two. Tests now verify portable mapping, the actual delivery link list and both workbook entries without dropping the original blank template or Owner non-approval assertions. No failed preflight is combined with the final complete run above.

Byte-pinned source SQL/TS/generated text retains original line endings. Git whitespace findings, if present, are not treated as test passes and source hashes are not changed to hide them.
