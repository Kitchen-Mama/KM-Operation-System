# Ongoing Company Rights and T2 Availability

Release: `ongoing-company-t2-20261212-v1`. Parent: `704bacb6`.

## Owner Rules

Owner confirmed on 2026-12-12: use `km_qty`, `resus_qty`, `restw_qty` as PO company quantity rights. PO header company is the selected factory's owner; it is not the demand company. Preserve demand company and rights on PO lines.

For a December planning run: December/January completion can first cover February T2; February completion can first cover March T3. The rule is completion-next-month with a T2 floor. It is a procurement assumption, not an actual logistics ETA, receipt, or balance movement.

Only uncompleted quantity (`ordered_qty - completed_qty`) becomes Ongoing. Completed stock remains under factory stock; shipped units remain under shipment authority. Company rights on partly completed mixed-company rows are a read-only proportional floor view; residual whole units are retained, not guessed or assigned to a company. An unresolved company receipt split blocks affected recommendations rather than ordering against silently discarded units.

Protect each company's known T2/T3 net need before releasing surplus to other legal receivers. Unknown active owner demand freezes donation. A known zero demand is not unknown; a source owner with no active New listing is not given a fabricated FC. Like New is never a receiver. No T4 protection or PO cover is used to increase the T1-T3 recommendation.

## Changes

- The frontend did not load KMOOP. The index now loads its canonical module before the Order Planning page.
- Company rights are split before site allocation instead of rejecting mixed-company PO lines.
- The recommendation request DTO preserves `planningProduct=ORDER_PLANNING`; the server still owns calculation date/month. It does not accept a client date override.
- Platform and self-fulfilled monthly projections consume the same dated Ongoing allocation. The UI reads the canonical adopted quantity, including transferred surplus, and marks unavailable/blocked replies rather than displaying a guessed zero. Ownership-only diagnostics remain separate.
- Existing deterministic FIFO allocation is reused for owned protection and dated surplus transfer. Later eligible production protects later own demand so early receipts are not stranded. Current factory/overseas planning credits are resolved through the existing conserved allocation authority before deciding releasable Ongoing.
- PO creation requires a unique active factory with a known owner and writes that owner to the header. Demand line quantities and companies are unchanged.
- A header with a different company can lend its schedule only when the unique factory master proves that owner and the line uses that same factory. Other conflicts remain refused.
- Resumable slices check a source fingerprint against the prepass. This detects changes between slices; it is not a transactional snapshot of the whole Live system. Old in-flight partitions without this contract require restart.
- A pre-upgrade DONE state is incompatible with AI checked readiness. A new-rule recalculation is required before generating AI drafts.
- Gap notes carry `ONGOING_T2_FLOOR` and the cross-company transfer provenance.

No Live PO quantity, FC, date, stock or ownership cell was edited by this release. Existing blank PO headers are not backfilled automatically; blank header company remains compatible. Only newly created POs receive the factory owner automatically.

## Install

Finish or cancel any old Order Planning recalculation first. Publish the matched frontend and replace these **seven** GS files, then save and update the existing Web App deployment:

1. `01_router.gs`
2. `13_procurement_handlers.gs`
3. `42_api_v1_recommendation_workspace.gs`
4. `43_api_v1_gap_materialization.gs`
5. `46_api_v1_gap_materialization_job.gs`
6. `63_api_v1_system_health.gs`
7. `90_generated_supply_planning_bundle.gs`

No `00_config`, restricted module, schema installation, property reset or trigger installation. Bundle 90 is required this time: it is generated from the changed canonical pure module and was AST-checked.

The previous exact policy may read legacy non-AI actions. AI generation requires the matched new policy, target and module stamps. A previous DONE calculation is not proof that the new quantity rules were applied; run Recalculate All Sites again after deployment, inspect its new run identity and expanded provenance, then accept before AI Plan.

USER-only frontend publication command (not executed by Codex):

```powershell
git -C "C:/Users/viczh/.codex/worktrees/planning-campaign-tracking-20261211/operation-system" push origin HEAD:main
```

## Verification Limits

Synthetic cases exercise the real pure source and GS handlers, company rights, partial receipt, date floors, known-zero versus unknown owner need, self fulfillment, ownership date inheritance, canonical UI quantity, DTO preservation, input drift and PO creation/rollback. Synthetic success is not Live acceptance. Codex did not run a Live recalculation, AI generation, PO creation or shipment action.

The targeted run covers 17 test files and 150 passing Node test entries. A broader run also included two older transport test files, which fail identically against unmodified parent `704bacb6`: `recommendation-day-horizon-transport-f1-4b-fm4a.test.js` and `recommendation-monthly-projection-transport-f1-4b-fm3c2.test.js`. Their legacy read-count/DTO fixture expectations were not changed. This is not a claim that the entire repository test suite passes. Browser and deployed Live acceptance remain pending.

## Claude Follow-up

The three planning documents are useful analysis, not approved Server implementation specifications. Append a new candidate source row after reading this release's final commit; do not rewrite the historical 704bacb6 observations.

Update the planning rule catalog, blueprint and designed parity cases for these explicitly confirmed Owner rules only:

- Header factory ownership is separate from demand company and PO rights.
- Mixed-company rights, uncompleted quantity and read-only floor residuals.
- Completion-next-month/T2 floor, including the December/January/February examples.
- Own-company T2/T3 protection, legal surplus donation, unknown-demand holds and no duplicate stock/PO credit.
- Self-fulfilled monthly receivers consume PO cover (the prior observed PD-07 gap is addressed by this candidate, not claimed deployed).
- Between-slice drift detection is not a full input snapshot.

Do not describe one physical unit as consumed across two different planning products merely because both views simulate it. Conservation is within each product/run and shared allocation component. A single immutable input snapshot may serve both products, but their horizons and allocation policies need not yield one identical result; any such unification remains a proposal.

C15's underlying header-company date fallback now has a factory-owner exception. Provide a read-only compatibility diff against its frozen source before any real intake. Do not modify the frozen checker, contract or tests without separate review/authorization. Keep PD-01/02 and all unapproved policies pending; this task does not approve the rest of D-1 or D-2 to D-5.

No SQL, Server implementation, fresh DB intake, deduplication, file cleanup, Live edits, commit or push is authorized for Claude. Report completed work, purpose, current gate and blockers after this bounded documentation stage.
