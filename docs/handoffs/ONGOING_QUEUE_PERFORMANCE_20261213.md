# Ongoing Orders Loading: Queue Fairness + Backend Condition-View Index (2026-12-13)

Status: **NOT PUSHED / NOT DEPLOYED / LIVE FIX NOT YET ACCEPTED.**

Two stages, separate commits:

Current release candidate: **v3, code commit `28bed3e6`** (both stages plus the AI Plan fixes and R1);
install and rollback steps are in `AI_PLAN_ZERO_REFRESH_TIMEOUT_20261213.md` (five GS files).

| Stage | Commit | What changes | Ships as |
|---|---|---|---|
| 1. Page queue fairness | `b33f0dc2` | `assets/js/pages/request-order.js` only | with the AI Plan release (`AI_PLAN_ZERO_REFRESH_TIMEOUT_20261213.md`); marker v1, then v2 with R1 (`35d049f0`) |
| 2. Backend condition-view index | `28bed3e6` | `42_` (one function), its stamp pins in `01_`/`63_`, policy, guard, markers v3 | release `ai-plan-zero-refresh-20261213-v3`, package `output/ai-plan-zero-refresh-20261213-v3/GS-UPDATE/` |

Stage 1 is a page change only: it removes **waiting**, not server work. Stage 2 lowers server CPU per
request in one function; it does not change any sheet read, any rule or any output (exact parity below).
Alternative (history only): v2 (`35d049f0`, its own package, four GS files, policy `823a35b9…`) leaves
stage 2 out; it is not published from the branch head. Stage 2 cannot ship without the v2 content,
because the v3 package is cumulative over the Live parent `77611f73`.

All numbers below are **synthetic and offline** (mock latency on a virtual clock for stage 1; Node CPU
on a synthetic world for stage 2). They are not Live measurements and do not claim a Live speed-up.

## Corrections after Codex review (2026-12-13)

The stage-1 text below is kept; these statements replace the earlier readings of it.

- **Trade-off, not only a gain.** In `table50` the last Ongoing first value moved 1831 s → 501 s, but the
  last **stock** first value moved **205 s → 393 s**: stock now shares a slot with Ongoing. The same holds in
  `starvation` (359 → 694 s), `slowIO50` (410 → 794 s) and `rows144` (436 → 855 s).
- **Read counts are whole-simulation counts.** "153 stock / 236 Ongoing reads" are all reads during the
  whole simulated period, including refreshes after expiry. They are not the time for the first 100
  required requests.
- **Median / P95 are positions inside one simulation run**: the distribution of each row's first-READY
  time in one seeded discrete-event run. They are not request-latency percentiles from repeated
  independent benchmarks.
- **The ~500 s floor is a model floor**: 100 required first requests, mock latencies 8 s / 12 s, two slots.
  It says nothing about how much the backend itself could still be optimised.
- **Exact refresh behaviour** (replaces "READY rows are no longer re-queued"):
  - within the 300 s TTL a READY stock or Ongoing value is served from the page cache; no read;
  - a read already in flight for the same purpose + scope + epoch is joined, never duplicated
    (single-flight);
  - after 300 s, drawing the stock cell schedules **one** refresh at the lowest priority; the last value
    stays visible as `Updating...`, then `Not refreshed` on failure;
  - after 300 s, the next table render re-reads Ongoing for the visible rows; the row goes back to
    `LOADING` and shows `Calculating...` until the answer (the last Ongoing value is **not** kept);
  - repaint only rewrites cells; it does not start Ongoing reads, so there is no self-loop. New test:
    one Ongoing re-read per scope per expiry, at least 300 s apart, bounded total work, all promises
    settle.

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
  (they are the server's, and stage 1 does not touch the server; stage 2 changes one server function
  with exact output parity, see below).
- Failures and pagination errors end in a named error (`Unavailable`), never permanent `Calculating...`.
- Epoch change mid-flight: late answers ignored, all promises settle, slots released.
- No duplicate in-flight request for the same purpose, scope and page; at most two concurrent reads.
- Fake API exposes no write member (any other call throws): zero business writes.
- Browser fixture `assets/tests/ongoing-queue-browser-20261213.cjs`, 1440 / 390, network blocked: Ongoing
  values appear while stock first loads are still running; a repeated render adds no request; 100
  reads for 50 rows; the failing row shows `Unavailable`; refreshed stock keeps `380 Updating...`
  inside its cell.

## Stage 2: backend profile of `ONGOING_DISPLAY` (offline)

Harness: the real `42_` handler (`handleRecommendationWorkspaceGet_` with `readPurpose: ONGOING_DISPLAY`)
and its real call graph (`43_`, `17_`, `90_` core), run in Node against a synthetic Sheet adapter
(12 scopes, 3 companies, shared 3PL, factory PO lines, events, Like New listings). Function times are
wall-clock in Node, sampled per request; not Apps Script times.

| World | Before: per request | `recoWsApplyConditionView_` share | After: per request |
|---|---|---|---|
| 40 SKUs | ~550 ms | ~290 ms | ~270 ms |
| 150 SKUs | ~4,670 ms | ~3.9 s (84 %) | ~750 ms (ConditionView ~22–33 ms) |

**Root cause found:** `recoWsApplyConditionView_` looked up the New listings of each output row by
scanning the **whole** `marketplace_skus` list for every row (rows × listings), normalising four fields
of each listing every time. Operation count in the test world: `recoWsStr_` calls **22,726,821 → 66,621**.

**Change:** a lazy per-request index of New listings by company / country / marketplace / SKU, built on
first use, freed with the request. Rows with a `marketplace_sku_id` still use the existing id map.
Nothing persists between requests; no TTL; no new read; no sheet, writer, trigger or scheduler.

**Parity (exact):**

- 400 random seeds × 3 conditions: the base function (`b33f0dc2` 42_) and the indexed function give
  deep-equal output rows, row cache and raw snapshots (including duplicate listings, blank conditions,
  Like New, missing ids, foreign scope);
- whole handler, base vs indexed: 90 envelopes (full / `STOCK_DISPLAY` / `ONGOING_DISPLAY` × 9 scopes),
  including 19 Ongoing lines with dated sources, compared field by field, deep-equal; zero writes.

**What remains per request after stage 2** (not changed; proposal only):

- `recoWsOngoingGlobal_` ~700 ms in the 150-SKU world, spread over warehouse / marketplace expansion,
  daily warehouse allocation, warehouse rules, horizons and shipment-line candidates (54 calls per
  request); no single hot spot above ~20 %;
- about **8 direct sheet reads beyond the canonical read** per Ongoing request: `purchase_orders` and
  `purchase_order_lines` (the drift re-check under lock in `recoWsPoHeaders_`), `marketplaces` twice,
  `warehouses`, `marketplace_skus`, `fc_regular_forecast`, `overseas_inventory_snapshot` (the pool facts in
  `43_ gapOpReadSupplyPoolFacts_`). **Assumption, not measured in this round:** an Apps Script sheet read
  may cost on the order of 1–2 s with a large fixed part; if so, these reads would dominate Live time more
  than CPU. This estimate is not a fixed value or a guarantee. Not changed: `43_` feeds the gap job, and
  reusing the canonical read there changes the read authority and the drift guard, which needs review.

## Residual cost and risks (not solved here)

- **Request count and sheet I/O are unchanged by both stages.** Every row still sends its own request,
  and every request still reads all canonical tables plus the ~8 direct reads above. Stage 1 removes
  waiting in the page queue only; stage 2 lowers server CPU in one function only. Neither reduces the
  number of requests or sheet reads, and the Live effect of either is unmeasured.
- **Stock first loads finish later** in mixed load (`table50`: 393 s vs 205 s) because they now share a
  slot with Ongoing.
- **Ongoing re-read after 300 s** sets the row back to `Calculating...` on the next table render (existing
  behaviour; now visible because Ongoing is no longer starved). Pinned by the new lifecycle test as the
  current contract; changing it is option 2 below.
- **Stage 2 lowers CPU only** (Node, synthetic world). If sheet reads dominate Live time (the
  unverified assumption above), its Live gain may be small.
- **Saturation remains** when a stock read takes more than about 12 s: background stock refreshes keep
  both slots busy while the page is open (same on base; now lowest priority).
- Not measured: real Apps Script read times, server CPU per SKU, payload size, Live concurrency limits.

## Next options (proposal only; need review and approval)

1. **Bounded per-site Ongoing batch** (42_ contract change). Request shape: `readPurpose:
   ONGOING_DISPLAY`, one company / country / marketplace, `skus: [...]` with a hard cap (start at 10,
   tune against the 45 s read bound from Live timings), the canonical read and the pool facts read
   **once** for the batch. Per SKU the server still solves the **full** competing group (every company and
   site that competes for the same PO lines), never just the requested site. Response: one line per
   requested SKU with its own `ongoingAdmission`, so a failed SKU is a named per-SKU error and the others
   still apply; a SKU not returned is `Unavailable`, never 0. Pagination by SKU list, not by recomputing
   everything per page. Time budget: stop before the bound and return `hasMore` with the remaining SKUs.
   Versioning: same `ONGOING_COMPANY_T2_V1` envelope, a new module stamp, and the page keeps the per-row
   path for older backends. Parity plan: for each SKU, batch result vs the per-row result field by field
   (sources, dates, rights, admission, protected / shareable / unallocated quantities, conservation)
   over randomized synthetic worlds, plus the 90-envelope handler comparison. Expected gain: 8 sheet
   reads + one canonical read per **batch** instead of per row.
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
| `assets/tests/ongoing-queue-performance-20261213.test.cjs` | 10/10 after stage 2 (adds the lifecycle-after-TTL test); 9/9 at stage 1 |
| `assets/tests/ongoing-backend-condition-view-20261213.test.cjs` (stage 2) | 4/4: 400-seed parity, op count, 90-envelope handler parity with no writes, stamp pinned in 01_ and 63_ |
| `assets/tests/ongoing-queue-browser-20261213.cjs` | PASS 1440/390 |
| `assets/tests/planning-stock-refresh-browser-20261212.cjs` | PASS (unchanged) |
| Adjacent sweep, 165 files sequential (stage 1 only) | 161 shared files gave the same result as on base `77611f73`; the 4 differing files are new suites, all passing. Not re-run for stage 2; Codex has not re-run it |
| Stage 2 adjacent suites, sequential | see `AI_PLAN_ZERO_REFRESH_TIMEOUT_20261213.md`, "v3" |

Pre-existing failures are unchanged (same files fail the same way on base). Not a full-repo pass.
