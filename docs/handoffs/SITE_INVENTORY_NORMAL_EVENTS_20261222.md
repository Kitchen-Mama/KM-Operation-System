# Site Inventory: Current and Upcoming Event FC

## Scope

Normal events already use the same Site Inventory event eligibility and selling-day demand as named special events. There is no event-name exclusion. An event applies only to its matching site and SKU; a missing SKU event is not created or borrowed from another site.

This update labels the column Event FC and the detail card Current & Upcoming Events. Rows distinguish In progress from Upcoming. Quantity tooltips identify the calculation date and remaining-FC arithmetic.

Remaining event FC = original FC / inclusive event calendar days * selling days after the site's calculation date through event end. Completed events contribute zero. Future events retain their full quantity. The site planning timezone determines the date. Quantities retain precision until display; display uses ceiling as before. Event FC remains separate from target-adjusted regular FC. Monthly procurement timing and saved shortage snapshots are unchanged.

## Verification

- Seven focused regressions: Normal and named events, proration, count-once total, site/SKU isolation, inactive/elapsed/future-window exclusion, legacy date ranges, invalid quantity, escaped text, timezone boundary and both replenishment modes.
- Eight existing FC/Tier regressions remain passing.
- Offline browser checks at 1440, 390 and 320 pixels: 27 assertions, zero external requests and zero page errors.
- Local Main and Local Server pass the same seven unit and 27 browser checks.
- Sandbox receives the minimum Site Inventory selling-window dependencies and existing main company/marketplace event-scope guard; its monthly procurement functions and environment bindings are not replaced. This is not full baseline parity or a cloud Sandbox acceptance.

No event records, database rows, credentials or Apps Script deployments are changed by this frontend release. Recalculation of historical saved shortage results remains a separate operator action, not a side effect of viewing an event.
