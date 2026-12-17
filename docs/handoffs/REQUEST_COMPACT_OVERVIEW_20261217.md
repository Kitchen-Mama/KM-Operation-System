# Request Draft Compact Overview

## Presentation Contract

- Merge Details and SKU In Total into one full-width SKU Details table.
- Six visible columns: SKU, Company allocation quantities, total stock, total
  demand, suggested order quantity, approved order quantity. One row per SKU.
- Retain T1 and T2/T3 editing, schedules, allocation drilldown and staged SKU
  cancellation. Company totals and approved targets remain separate until matched.
- Approved targets and the overview footer update without replacing a focused
  approval input. Invalid splits still block Save and Submit.
- Use matching 96 by 30 pixel Add SKU / Add Note controls.

## Totals And Scope

The display summarizes the existing validated same-run evidence; it does not
change FC, stock ownership, allocation, production batches or persisted orders.

- Total demand covers current-month remaining FC and T1 through T3, including
  months which have no active request. Those months still explain consumption.
- Total stock is opening supply plus qualified incoming through the T3 month end
  and the saved overseas/factory allocation for that period, not merely the
  amount credited to the selected request months.
- Classify allocated overseas opening under overseas stock, not site stock, and
  count it only once. Do not use an entire shared warehouse pool.
- Late incoming remains visible in period supply, but is not applied to an
  earlier demand date or used to recompute the saved suggestion.
- Suggested orders count only active selected request months. Removing a request
  month does not remove that month's FC or simulate a new engine run.
- Missing/omitted incoming or an unrecognized opening source leaves period totals
  unconfirmed. A missing value is never presented as zero.

## Drilldown

- SKU opens aggregate demand / stock / suggestion, all expanded by default.
- Stock shows five short source labels and quantities. Definitions use native
  hover tooltips; no explanatory paragraphs in the stock tile.
- A compact ledger shows current remaining FC followed by T1, T2 and T3 demand,
  existing-stock credit and selected suggestions. Non-requested periods have no
  selected suggestion. Existing production carry remains distinct from stock.
- List sites in one compact table; a site link opens just that site's breakdown.
- A separate monthly-evidence drilldown retains the existing detailed arithmetic.
- Remove an old dialog synchronously before opening its replacement, preventing
  duplicate dialog IDs and accidental reads of the preceding aggregate view.
- White table cells, light-gray headers, neutral dividers, dark quantities and
  blue links. Override legacy green table styling only inside these dialogs.

## Verification And Release

Offline Chrome checks cover six-column compactness; default expansion; desktop
and narrow viewports; no horizontal scrolling in popups; current FC consumption;
the 1 + 320 + 35 stock example; late arrivals; unknown evidence; overseas opening
classification; approval mismatch; staged cancellation; add-SKU replay and cache.
The four focused suites passed 83/83 in one execution, including Chrome at
1440, 1024, 390 and 320 pixels. These are offline fixtures, not Live acceptance
or a full-repository test result.

No Live write, GS edit, policy change or deployment is part of this package.
`APPS_SCRIPT_SYNC_REQUIRED = NONE`; `BUNDLE_REBUILD_REQUIRED = false`.

The local branch is based on the still-unpublished `11132fd2` shipment-display
fix. The two packages must not be described as already on main or Pages. Publish
only after a new explicit authorization, normal remote comparison and review of
the exact commit range. Never include the unrelated local handbook prototype.
