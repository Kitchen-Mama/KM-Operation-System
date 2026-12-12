# Planning Stock Refresh Lifecycle

Parent: `96863b40`. Frontend release: `planning-stock-refresh-20261212-v1`.

## Reproduced Defects

1. The scoped shipment reader expired after five minutes, and `peek()` returned NOT_LOADED instead of the previously confirmed result. An overseas callback could repaint the stock cell as Calculating without starting a replacement shipment read.
2. TTL was measured from request dispatch, not completion. A slow in-flight read could expire and be duplicated before settling.
3. The independent shipment completion callback still used the overseas allocation epoch. A gap/overseas invalidation could suppress the shipment repaint even though that reader was still current.

Five failing regression tests reproduced these lifecycle defects before the repair.

## Repair

- Order Planning opts into labelled last-confirmed shipment snapshots while refreshing. Expiry no longer erases the number. `Updating...` means a background read; `Not refreshed` means the last refresh failed. Its tooltip keeps the named failure. This is display-only and never a current procurement input.
- A first failed read, missing stock or unknown destination still refuses; no number or zero is invented. Cache scope and explicit Search reset remain isolated.
- A stale cell starts a bounded background refresh; failures remain cached until the existing retry/TTL boundary. In-flight requests, including warehouse metadata, remain single-flight regardless of elapsed time. Freshness starts when the result settles.
- Shipment repaint is fenced by shipment-reader identity rather than the unrelated overseas epoch. Replacing the reader on Search still refuses older callbacks.
- The fixed-height row has a compact second status line, tested on desktop and mobile fixtures.

## Ongoing Interpretation

The Owner screenshot shows a calculation job still active (Calculating 0/12). An affected Ongoing read intentionally displays Recalculating while the job is RUNNING; that label is not evidence of a newly started backend calculation. This repair does not bypass that safety fence, start a job, or claim that the live job completed. No Live error or job restart is inferred solely from this screenshot.

If Recalculating remains after a confirmed terminal job state, capture the run identity/status separately before diagnosing another lifecycle defect. Overseas Unallocated requires its own named reason and is not explained by this shipment TTL repair.

## Release Boundary

This sub-change is frontend only, but is shipped with the later-requested Ongoing performance repair. **Follow `ONGOING_PERFORMANCE_20261212.md` for the combined four-file GS install.** Bundle rebuilding remains unnecessary.

Changed runtime files: `assets/js/core/shipment-on-way-display.js`, `assets/js/pages/request-order.js`, `assets/css/pages/request-order.css`, plus matching `index.html` cache tokens. Existing GS deployment, policy hash, business formulas, T2 floor, allocation and AI readiness are unchanged. Install this after the complete `96863b40` release.

Publication is USER-owned, not executed by the agent:

```powershell
git -C "C:/Users/viczh/.codex/worktrees/planning-campaign-tracking-20261211/operation-system" push origin HEAD:main
```

Tests and browser fixtures are synthetic, offline and do not constitute Live acceptance. No source DB, PO, stock, FC, manual quantity or notes are modified. No AI generation or recalculation was started.
