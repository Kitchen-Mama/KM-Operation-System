# Site Inventory Independent Display

## Scope

An undated pre-dispatch shipment can legitimately hold replenishment while its reserved
quantity remains unavailable. It must not erase independent normalized sales history or
the current warehouse availability reference.

## Change

- Only `SITE_INVENTORY_DISPLAY` attaches supplemental read-side values to blocked lines.
- Sales uses the existing trusted normalized-rate resolver, including its exclusions and
  quality errors. No client average, weekly fallback, or invented zero is added.
- For a missing planned ETA, a separate in-memory allocation view excludes undated
  pre-dispatch incoming, using the same 18-day-then-FC allocator and warehouse condition,
  company, identity and reconciliation checks.
- `wh_available_stock` is already net of reservations. It is not deducted again, returned
  to a factory pool, or replaced with the total of shared physical warehouse stock.
- The original blocked recommendation, quantities, arrival warnings and action gates stay
  intact. Display stock is explicitly separate from executable recommendations.
- A fresh session-cache shape prevents old blank results surviving the deployment.

## Boundaries

No source dates, reservations, shipment statuses, inventory, plans, or allocations are
written. No Calculate, AI Plan, Send, Submit or Confirm is executed. Invalid sales sources
remain named quality errors; invalid, duplicate or missing stock stays unallocated.

## Verification

The offline incident test reproduces the prior blank behavior from commit `d37bf9d0`.
Synthetic platform/self-fulfilled cases verify sales independence, net stock conservation,
no double reservation deduction, planning hold preservation, and refusal on invalid data.
The paged-read and route-isolation regressions remain required. Browser checks use blocked
network and synthetic data, including retained route input/focus, at desktop/mobile sizes.

Publication and Owner Live acceptance are separate proof levels. See the private release
manifest and status for actual deployment facts; this document is not Live acceptance.

## Order Planning Follow-Up

Order Planning Factory Stock is the same-run factory supply actually applied in T1-T4,
not a substitute for live physical factory stock. An in-flight materialization must not
publish quantities from the previous run, even when those individual rows say READY.

The frontend now names provisional factory values as Calculating / Not confirmed instead
of an unexplained dash. Explicit Search invalidates the materialized read cache and reloads
each concrete site once, so a cached in-flight result cannot survive a completed external
scheduled run. Ordinary renders still deduplicate reads, late superseded reads are rejected,
and manual quantities, run safety fences and All AI Plan preflight remain unchanged.

This follow-up changes no GS code, deployment identity, calculation, trigger or source data.
It does not repair or conceal a server-side failed continuation; that job must independently
finish and pass same-run readiness before All AI Plan can run.
