# Candidate Publication Validation

Build `20261221-l-5a4d1a5926fb`; handbook R25, task catalog v25 / 61 tasks.

## Codex Independent Checks

- Installed Local Server handbook: 97/97 unit tests and 80/80 browser tests PASS, zero FAIL/SKIP.
- Desktop/mobile widths: 1440, 390, 320. Includes 3D canvas pixel/interaction checks, local-only requests, task/notes preservation, fresh-workspace import, existing-workspace conflict protection and GitHub report draft generation.
- 250 candidate files verified unchanged before and after the complete installed test run.
- Delivery manifest SHA-256: `195a7284e213c7b51d39e754c98cfdd7a770f4dfcc892e5f6b834d286ff70626`.
- 313 local file links resolve; 372 event rows retain six blank Owner permission columns.
- DB pack readback: 114/114 file hashes match; package verify PASS with zero problems.
- Privacy-pattern scan: zero personal absolute paths or credential-pattern findings. No real rows, Live configuration, restricted GS source, raw logs, tools binaries or node_modules are newly published.

## Source Results, Not New Codex PG Runs

Claude round l reports 116 PASS / 1 SKIP and 64 PG cleanup suites PASS. Codex did not rerun those PG suites as part of this publication. Source run: `20261221-043745-234169`; original manifest `5a4d1a5926fbb8ea62d52e9bb159935c80e8a191fd40bdf969e3a118e4e6d864`.

Manual M1-M4 remain UNRUN. READY remains NO. Real-data quality, business keys/FK, RLS, Supabase and three-environment alignment are not accepted.

## Reporting Limit

GitHub Issue draft content and destination were tested locally without submitting an Issue. Actual engineer access and whether Issues are enabled have not been verified or changed. JSON export remains the fallback. No Owner confirmation is automatically checked.

## Failed Preflights

The first portable unit checks found omitted README boundary statements; the packaging documentation was corrected, without weakening assertions. A subsequent browser preflight was 77/80 because a new test selector matched both a button and its detail panel; it was narrowed to the actual button. That failed browser record is retained privately. The installed full run above is the final result; preflight counts are not added to it.

The source package intentionally includes labelled historical excerpts/index entries; unbundled original sources are not represented as verified evidence.

## Whitespace Inspection

`git diff --cached --check` is non-clean: byte-pinned DB source files retain original CRLF and some original/generated documents have a blank line at EOF. These formatting findings are not counted as a passed check. SQL, source files and their recorded hashes were not rewritten to suppress them. The three scoped inherited-blank rules for the original playbook and generated vendor bundles are documented in the candidate .gitattributes; there is no repository-wide whitespace override.
