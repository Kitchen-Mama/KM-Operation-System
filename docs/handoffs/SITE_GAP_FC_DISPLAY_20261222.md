# Site Inventory FC and Tier Display

## Scope

This release changes inventory-page presentation. It does not change the canonical daily shortage engine, carton rounding owner, inventory balances, shipment commands, Apps Script deployment, or database schema.

## Recommendation Summary

The canonical D18, D30, D45 and D90 horizons remain cumulative and retain their original values. The primary summary now displays non-overlapping intervals: 0-18, 19-30, 31-45 and 46-90 days.

- Additional Gap is the difference between adjacent cumulative gaps, starting from zero.
- Additional Qty is the difference between adjacent cumulative carton-rounded suggestions. The renderer does not round each interval again.
- For example, cumulative quantities of 120, 120, 120, 120 display as 120, 0, 0, 0. They never mean four orders totaling 480.
- A later interval with no additional shortage may say Covered by earlier tier. This does not erase an earlier shortage.
- A missing or decreasing cumulative endpoint cannot produce a plausible zero interval. Its difference is unavailable.
- Initial rendering and asynchronous cell updates use the same presentation adapter. Source objects are not mutated.

Arrival timing still matters. Incoming stock cannot retroactively cover demand that occurred before its ETA. A large total on-the-way balance therefore does not by itself establish that no near-term shortage exists.

## FC Reference

The old 90 days FC heading is replaced by FC (Rem. + 3 Mo.). It is a calendar-month reference, not a fixed 90-day demand measure.

The main cell and Forecast Breakdown use the same data:

1. Current-month regular FC after the site's calculation day through month end.
2. The following three full calendar months of regular FC, including correct forecast years.
3. Each month's own Target rule percentage.

The current month's adjusted monthly FC is divided by its real calendar-day count, multiplied by remaining days, then rounded for the displayed quantity. The displayed total equals the displayed component sum. At month end the empty remaining period is zero. Missing required source values remain unavailable, not zero.

Special-event FC stays in Upcoming Event and is not added to this general-FC reference. Sales-Driven and Forecast-Driven items display the same reference; their operational demand models remain different. In particular, Sales-Driven demand does not switch to regular forecast as a consequence of this display change.

The legacy `forecast60d` snapshot/property name remains for compatibility. Existing historical snapshots are not rewritten. The legacy exported `IRMap.forecast60d` function remains available, but the inventory display now reads `forecastWindow.referenceTotal`. Planning-only two-month allocation continues to use its original next-month entries.

## Verification

- The new focused regression covers pre-arrival shortage, non-duplicated tiers, carton headroom, missing/decreasing endpoints, asynchronous cell patching, Target%, month end, leap year, and year rollover.
- Browser checks cover 1440, 390 and 320 pixels, both planning models, missing next-year forecasts, header fit, and tier quantities. Test data is synthetic; external requests are blocked.
- Eight selected test files pass. Six older selected test files also fail on the unmodified release baseline, with matching failure messages. They remain disclosed; this is not a claim that the entire repository test suite is green.
- Router, partial HTML, initialization fallback, and CSS cache references are updated together.

## Synchronization Boundary

Only this display fix is synchronized into the local Main, Local Server, and workspace-mapped Sandbox folders. The older Sandbox receives a bounded display-function backport plus the standalone site-calendar utility, not a replacement of its other business code or environment configuration.

This is not evidence of full Live/Sandbox/Local Server baseline parity, nor of a Sandbox cloud Apps Script deployment. No Apps Script source change is required for this frontend-only release. Stored calculations are not recalculated by loading or expanding a row.
