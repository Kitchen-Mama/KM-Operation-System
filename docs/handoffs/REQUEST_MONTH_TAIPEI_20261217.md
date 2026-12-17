# Request Draft Month Timestamp Read Repair

## Confirmed Cause

Owner's read-only diagnostic showed equivalent Request and source months stored
as an ISO timestamp at Taipei month-start. The saved gap row was READY and its
run readiness was complete, so this was not evidence of missing forecasts or a
failed calculation.

`2026-12-31T16:00:00.000Z` is `2027-01-01 00:00:00` in Asia/Taipei. The Request
Draft target reader used `String(month).slice(0, 7)`, incorrectly producing
`2026-12`. The existing gap-proof reader already interpreted its own tier dates
in the business timezone and correctly produced `2027-01`. Comparing the two
representations produced a false MONTH_MISMATCH and suppressed the entire SKU
aggregate because one site's input did not appear to match.

## Repair

- Use a focused month reader based on the existing `_roDateInputValue_` Taipei
  calendar-date parser. Explicit valid YYYY-MM strings remain unchanged.
- For zoned ISO timestamps, convert the instant to Asia/Taipei first and only
  then take the calendar month. Operator/browser timezone is not the authority.
- Invalid dates, invalid months and unzoned timestamp strings remain unknown.
  Do not shift a genuinely different month just to fit a T1/T2/T3 bucket.
- Apply the same read conversion to source targets, Add SKU's existing-month
  default, and the read-only company-allocation month labels.
- Preserve raw records, signatures and write payload contracts. No API-wide
  month normalization, source rewrite, stored-cell conversion or formula change.
- Bump only the Request Draft script cache key in index.html.

## Verification

- Month parser suite: 28/28, covering UTC month/year boundaries, offsets, leap
  day, invalid values and different operator timezones.
- Request UI/incoming/cancellation suites: 91/91 after final verification.
  New browser cases preserve raw timestamp values, resolve the correct tier,
  display aggregate quantities and continue refusing a real month mismatch.
- All tests use offline fixtures; no Live calculation or business write.

## Release Boundary

Local successor to published `5c541d60`. Not pushed by this diagnostic task.
Requires a fresh explicit push authorization before publication. No Apps Script
source, policy, bundle or Web App update. Do not request Calculate, AI Plan, Send
or a DB correction to repair this display bug.

`APPS_SCRIPT_SYNC_REQUIRED = NONE`; `BUNDLE_REBUILD_REQUIRED = false`.
The previous release's Factory PO GS synchronization is a separate matter and
must not be described as undone or additionally required by this patch.
