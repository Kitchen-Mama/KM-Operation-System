# PO Main Verification: 2026-12-09

Base commit: `f86d7d285af0be4db61eac6feef2a68c6e5241f0`.

The assembled production checkout passed **380 tests**, no failures or skips:

```powershell
node --test assets/tests/po-main-*.test.cjs assets/tests/live-confirm-main-20261208.test.cjs assets/tests/live-po-number-display-20261208.test.cjs assets/tests/live-shipping-onway-display-20261208.test.cjs assets/tests/live-schedule-safety-20261208.test.cjs assets/tests/live-forecast-active-skus-20261208.test.cjs assets/tests/gap-job-lease.test.cjs assets/tests/daily-warehouse-allocation.test.cjs
```

Browser tests require Playwright and a Chrome executable (`PLAYWRIGHT_MODULE`,
`CHROME_EXECUTABLE`). They use isolated headless contexts, synthetic fixtures,
blocked network and no logged-in browser profile. Six browser scenarios cover
1440/1024/390 widths, measured filter alignment, blank History before Search,
filter/reset/pagination behavior, escaping and read-only order inspection.

Other verification includes 15-line conversion, 14,160 units / 354 cartons,
server numbering locks/high-water/idempotence, rollback fault injection,
generation lifecycle, authoritative readback, merged ledger persistence,
schema installation/refusals, and old/new production-policy rollout gates.

`node assets/tools/check-published-bundle-equivalence.cjs` passed for 65 modules.
Canonical source/bundle executable AST, source hashes and loaded bundle identity
match. Unchanged shipment dispatch/renderers, Live Confirm queue/installer,
Shipping Review, Shipping History, Automation Schedule and private configuration
files were checked outside the release diff.

Two older factory suites (`factory-atomic-commit`, `po-factory-batch-boundary`)
cannot run in either clean baseline or this checkout: their existing helper
requires an untracked `output/dw2-workflow-20261122/release-4/...` fixture. That
baseline limitation was reproduced; the tests were not disabled or rewritten.
This report does not claim a repository-wide clean test run.

No Live GS deployment, real order/receipt/stock mutation, trigger installation or
Live transaction acceptance was performed. The owner must follow INSTALL before
using the promoted PO writes on Live.
