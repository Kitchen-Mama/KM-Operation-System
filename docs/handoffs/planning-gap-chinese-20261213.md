# Chinese Gap Explanation

Presentation-only follow-up to b854eb0c. No Apps Script, formula, allocation,
policy stamp, AI Plan or Send changes.

## Frontend

- Gap dialog uses four Chinese steps: demand, dated supply, allocated offsets,
  then carton rounding and carry.
- Separates destination gap from the suggested new batch.
- Shows current-month consumption before T1, late arrival restrictions and
  timing uncertainty. Missing current-month evidence is visibly unconfirmed,
  never described as a verified zero.
- Original references and calculation identity are closed by default under
  advanced source details. Same-run validation remains mandatory.
- Preserves keyboard focus, Escape, manual quantities and legacy refusal.
- Refresh Pages to load `planning-gap-zh-20261213-v1`. No GS replacement or fresh
  Calculate is needed just for this presentation change.

## Audit Boundary

The read-only offline audit covers every stored scope and row of the completed
run. It separately checks arithmetic, source availability, physical supply caps
and canonical replay. Reconstructing recorded shared-warehouse holds is explicitly
not an independent export of Script Properties. Formal Live acceptance remains
pending configuration verification and missing current-month source facts.

The private report, source snapshots and per-row CSV remain outside this checkout,
under the primary workspace's `outputs/order-planning-verification-20261213/`.
Do not copy real reconciliation quantities or source identifiers to public docs.

No Calculate, AI Plan, Send, draft change, C15, intake or deployment was executed.
