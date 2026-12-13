# Ongoing Orders Loading: Queue Fairness (2026-12-13)

Status: **NOT PUSHED / NOT DEPLOYED / LIVE FIX NOT YET ACCEPTED.** Frontend-only change in
`assets/js/pages/request-order.js`; no GS file, no bundle, no calculation rule, no write path changed.
Ships with the AI Plan zero-refresh release (`AI_PLAN_ZERO_REFRESH_TIMEOUT_20261213.md`) and must be
published together with it: both use the index marker `ai-plan-zero-refresh-20261213-v1`, so publishing
the first commit alone and this one later under the same marker would let browsers keep the older file.

All numbers below are **synthetic, offline, mock latency** (virtual clock). They are not Live
measurements and do not claim a Live speed-up.

## Observation and what it does not prove

The Owner saw some rows with an Ongoing number while others stayed at `Calculating...` for a long time.
The screenshot alone does not show whether the backend was slow, stuck, or never asked.

## Root cause (page queue, reproduced offline)

Stock and Ongoing reads share one two-slot queue (`_roDrainOverseasAllocation_`). In `77611f73`:

1. Stock always went first, and Ongoing started only when **no** read of any kind was active, so
   Ongoing ran one at a time and only after every stock read had finished.
2. Every finished read repaints all visible rows. The repaint redraws the stock cell, and a stock value
   older than 300 s schedules a refresh. When one stock pass over the page takes longer than 300 s
   (about 12 s per stock read for 50 rows over two slots), the refreshes never stop and keep the queue
   non-empty. Ongoing then never gets a slot, **even with no user action**.
3. Each repaint scanned the whole data array for every visible row (O(rows × data)).

Reproduction: `assets/tests/ongoing-queue-performance-20261213.test.cjs` runs the real page functions of
`77611f73` and of this tree in a vm against a fake `recommendation.workspace.get` with virtual time.
Base: 0 / 50 Ongoing rows in 30 min in the saturated scenario; fix: 50 / 50.

## Change (smallest, page only)

- Queue policy, still two slots:
  1. first-load stock is still picked first, but it does not take the second slot while an Ongoing read
     waits and none runs, so one Ongoing read always progresses;
  2. with no first-load stock waiting, Ongoing may use both slots;
  3. a refresh of an already-confirmed stock value (shown as last confirmed, labelled `Updating...`)
     runs last.
  Old-epoch jobs still settle without running; every job promise settles and its slot is released.
- Repaint builds one row-key map per repaint, only when rows are on screen.

Kept unchanged: one request per row and purpose, the same payload (`STOCK_DISPLAY` / `ONGOING_DISPLAY`,
full competitor solve on the server), pagination and response validation, the 300 s TTL, the
single-flight cache key (purpose + company/country/marketplace/SKU + epoch), last-confirmed labelling of
stock, the Ongoing `RECALCULATING` deferral during a gap job, error states, and every server path. No
timeout, concurrency, retry or TTL was raised. No cache across requests was added.

## Results (synthetic; mock latency; seeded jitter ±15 %)

Scenarios: `single` 1 row; `table50` 50 rows over 12 scopes (stock 8 s, Ongoing 12 s, render every
60 s); `starvation` 50 rows, stock 14 s, render every 30 s; `slowIO50` stock 16 s, Ongoing 30 s;
`rows144` 144 rows (larger than the 50-row page, only to show scaling). Saturated scenarios are cut at
the horizon.

| Scenario | Arm | Ongoing rows ready | First Ongoing (s) | Median (s) | P95 (s) | Last Ongoing (s) | Last stock (s) | Stock reads | Ongoing reads | Max concurrent | Dup in-flight | Repaints | Row-key scans |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| single | base | 1 / 1 | 21 | 21 | n/a | 21 | 7 | 2 | 2 | 1 | 0 | 27 | 54 |
| single | fix | 1 / 1 | 13 | 13 | n/a | 13 | 7 | 2 | 2 | 2 | 0 | 27 | 54 |
| table50 | base | 50 / 50 | 217 | 913 | 1809 | 1831 | 205 | 550 | 89 | 2 | 0 | 4239 | 21,195,000 |
| table50 | fix | 50 / 50 | 20 | 307 | 489 | 501 | 393 | 153 | 236 | 2 | 0 | 3592 | 359,200 |
| starvation | base | 0 / 50 | n/a | n/a | n/a | n/a | 359 | 257 | 0 | 2 | 0 | 6568 | 32,840,000 |
| starvation | fix | 50 / 50 | 25 | 311 | 586 | 610 | 694 | 69 | 220 | 2 | 0 | 6450 | 645,000 |
| slowIO50 | base | 0 / 50 | n/a | n/a | n/a | n/a | 410 | 452 | 0 | 2 | 0 | 6962 | 34,810,000 |
| slowIO50 | fix | 50 / 50 | 46 | 764 | 1121 | 1150 | 794 | 50 | 214 | 2 | 0 | 6412 | 641,200 |
| rows144 | base | 0 / 144 | n/a | n/a | n/a | n/a | 436 | 1205 | 0 | 2 | 0 | 11234 | 465,896,448 |
| rows144 | fix | 144 / 144 | 16 | 730 | 1123 | 1157 | 855 | 144 | 637 | 2 | 0 | 9851 | 2,837,088 |

P95 is reported only with at least 20 samples. In `table50` the last Ongoing value at 501 s is close to
the two-slot lower bound (50 × (8 + 12) / 2 ≈ 500 s): the remaining time is per-request server cost.

## Parity and safety (local proof)

- Where the base run completes (`single`, `table50`, error and epoch cases), the final per-row stock and
  Ongoing values (state, totals, detail, error) are deep-equal between base and fix.
- In every scenario the fix's values equal an independent expectation from the deterministic fake
  server (not derived from page code).
- The page applies the same server responses through the unchanged `_roApplyOngoingPlan_` /
  stock adoption code; the server allocation itself is not touched by this change, so company
  protection, admission, T2 floor, Like New exclusion and conservation are unchanged by construction
  (they are the server's, and the server is unchanged).
- Failures and pagination errors end in a named error (`Unavailable`), never permanent `Calculating...`.
- Epoch change mid-flight: late answers ignored, all promises settle, slots released.
- No duplicate in-flight request for the same purpose, scope and page; at most two concurrent reads.
- Fake API exposes no write member (any other call throws): zero business writes.
- Browser fixture `assets/tests/ongoing-queue-browser-20261213.cjs`, 1440 / 390, network blocked: Ongoing
  values appear while stock first loads are still running; a repeated render adds no request; 100
  reads for 50 rows; the failing row shows `Unavailable`; refreshed stock keeps `380 Updating...`
  inside its cell.

## Residual cost and risks (not solved here)

- **Per-row server cost is unchanged.** Every row still sends its own request, and every request reads
  all canonical tables (one sheet read costs about 1–2 s regardless of rows). The fix removes waiting,
  not server work.
- **Stock first loads finish later** in mixed load (`table50`: 393 s vs 205 s) because they now share a
  slot with Ongoing.
- **Ongoing re-read after 300 s** sets the row back to `Calculating...` on the next table render (existing
  behaviour; now visible because Ongoing is no longer starved).
- **Saturation remains** when a stock read takes more than about 12 s: background stock refreshes keep
  both slots busy while the page is open (same on base; now lowest priority).
- Not measured: real Apps Script read times, server CPU per SKU, payload size, Live concurrency limits.

## Next options (proposal only; need review and approval)

1. **Per-site Ongoing read with a client SKU list** (42_ contract change): one table read per site page
   instead of per row, keeping the full competing-group solve per SKU. Needs a SKU-count cap per request
   against the 45 s read bound, pagination that does not recompute everything per page, and partial
   failure handling. Largest expected gain; GS change and new tests required.
2. **Keep the last confirmed Ongoing value labelled while it re-reads**, like stock. Display-contract
   change; small.
3. **Trigger stock refreshes only from user renders, not from repaints**, to end saturation. Changes when
   `Updating...` is shown; needs a decision on the label.
4. **Display from the stored same-run Calculate evidence** with proven run / version / freshness lineage.
   Architecture change; not started.

## Manual check after publication (Owner; read-only; not done by any agent)

1. Order Planning, one scope, Search. Within the first minute some Ongoing cells show numbers while some
   Overseas cells still show `Calculating...` (Ongoing no longer waits for every stock read).
2. Leave the page open 10 minutes without clicking: Ongoing cells must not stay at `Calculating...`
   indefinitely; an expired stock value shows the last number with `Updating...` or `Not refreshed`.
3. Expand one row: the Ongoing detail lines and the Overseas detail match the row's cell values.
4. Click Search again / switch page quickly: no row ends in permanent `Calculating...`.
5. A row whose read fails shows `Unavailable` with a reason on hover, never `0`.
6. No draft, PO or Send action is triggered by any of this (display reads only).

## Tests

| Suite | Result |
|---|---|
| `assets/tests/ongoing-queue-performance-20261213.test.cjs` | 9/9 (5 scenarios, starvation repro, failures, epoch change, queue policy) |
| `assets/tests/ongoing-queue-browser-20261213.cjs` | PASS 1440/390 |
| `assets/tests/planning-stock-refresh-browser-20261212.cjs` | PASS (unchanged) |
| Adjacent sweep, 165 files sequential | 161 shared files identical to base `77611f73`; the 4 differing files are new suites, all passing |

Pre-existing failures are unchanged (same files fail the same way on base). Not a full-repo pass.
