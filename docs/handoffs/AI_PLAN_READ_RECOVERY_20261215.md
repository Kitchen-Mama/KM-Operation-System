# AI Plan Read Recovery

## Release Scope

- Existing Web App updated to version 402; endpoint and access unchanged.
- GS updated: 01, 24, 47, 48, 63. No bundle, schema, trigger, inventory or business-data updates.
- Policy: `62adde03be1e67348704ca1c2e20c4daf35d51461e5a8eb2662e41877372971a`.
- Frontend: AI error explanation, Site Inventory lifecycle fences, pending-stock repaint and read diagnostics.
- No Calculate, AI Plan, Submit or Send executed by Codex.

## Findings

The historical single-SKU exception was truncated to 48 characters and swallowed without a correlated execution log. The exact failing call and whether it was transient remain unproved. Canonical drafts and the generation journal were checked read-only; a missing record alone is not zero-write proof.

## Changes

- Retry a recognized transient Sheets error only in pure active-context and locked-snapshot reads, at most once.
- Never automatically retry generation reservations, keyed writes, Submit or Send.
- Exceptions after reservation begins are `WRITE_OUTCOME_UNKNOWN`, not successful or proven rolled back.
- Keep stable reason codes and bounded, redacted private logs correlated by scope, SKU and execution stage.
- Preserve manual quantities, existing identity, terminal-draft protection and All review/readback gates.
- Fence delayed inventory revision callbacks by mount, search, read sequence and applied scope.
- Repaint stock as pending when a fresh read begins. Keep one sanitized previous-read failure across unmount.

The latest Submit incident's exact backend error was not captured. The lifecycle defects above were reproduced offline; they are not claimed as proof of every historical Unavailable incident.

## Verification

- Related Node tests: 171/171 passed, including real flat-writer fault injection and manual-quantity preservation.
- Progressive inventory browser checks: 64 passed at desktop/mobile widths, with all network blocked.
- AI readback recovery browser checks passed at desktop/mobile widths, with all network blocked.
- Five GS files read back after cloud reload and matched the deployment package.
- These are scoped tests, not a whole-repository pass or Live business acceptance.
- Older integration suites were also attempted and did not pass: draft-job legacy fixture, flat-write legacy fixture, Send save-drain fixture, and two source-shape assertions in the historical exactly-once suite. These failures are not counted as passing coverage.

## Owner Test

1. After pending saves finish, hard refresh to obtain the new frontend.
2. Run one controlled All AI Plan batch. Do not repeatedly start or Submit the same batch.
3. Require complete scope coverage, confirmed draft readback, no failed/uncertain/conflicting rows, and review the saved quantities before Send.
4. NO_ACTION and REALLOCATE are not technical failures; REALLOCATE does not create a transfer order.
5. If any result is unknown, preserve drafts and obtain job status; do not blindly retry or Send.

Publication is not business acceptance. Phase2 gates and WP-1a authorization are unchanged.
