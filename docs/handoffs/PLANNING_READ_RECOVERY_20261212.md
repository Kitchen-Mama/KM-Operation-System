# Planning Read Recovery and Scoped Zero-Platform Policy

Parent: `9179c46b`. Release: `planning-read-recovery-20261212-v1`.

## Findings

The user observed `ALLOCATION_RESPONSE_INCOMPLETE` while the Order Planning job was running. The live page later recovered its platform reserve, dated Ongoing and monthly ledger after the existing job completed. The original wire failure was hidden by the page; its exact code was not recovered. Do not claim a proven timeout, failed calculation, or missing physical stock solely from that generic message.

Confirmed defects addressed here:

- API failures were replaced with `ALLOCATION_RESPONSE_INCOMPLETE` and Ongoing errors hid their reason.
- Reading one displayed SKU computed an entire marketplace. The display now requests the exact SKU, keeps the two-read concurrency cap and isolates failures by SKU. Backend shared-pool allocation still solves the complete connected component for that SKU.
- Display calculation is deferred while an affected recalculation is running, including queued work. Terminal refresh reloads visible rows. Manual quantities are untouched.
- A SKU without any unfinished formal PO unnecessarily expanded the cross-company demand graph; it now returns the same empty Ongoing result immediately. Excluded PO admission checks remain in place.
- An independently confirmed warehouse allocation was discarded just because the procurement line was blocked. It is now retained only when its version, receiver scope and nonnegative quantities validate.
- The first layer compared UK/GB literally while the planning core already used the canonical alias owner. The first layer and browser fallback now use that existing identity rule without rewriting source rows or combining countries.

## Owner Decision, 2026-12-12

The Owner explicitly confirmed **KM / US / KM Walmart**: platform stock starts at **0**, then counts the site's qualified incoming and allocated overseas supply. This is not permission to zero-fill other sites, unknown reports, invalid existing stock rows or missing warehouse stock.

`KMDR.resolveMarketplaceCurrentStock` owns the narrow `KM_WALMART_ZERO_PLATFORM_V1` policy. A real valid platform stock row wins; an invalid existing row still refuses. The first-layer read reuses that owner. The normal monthly projection retains dated shipment eligibility, and Ongoing retains completion-next-month with a T2 floor. Like New remains excluded. No source DB row is fabricated or persisted.

The new rule can change participating receivers and allocations. A previous DONE state or in-flight partition without this policy version is not accepted for new AI generation or continued calculation. Run a fresh Order Planning calculation after deployment.

## Install

This is a delta from the seven-file `9179c46b` package. Replace these six files together:

1. `01_router.gs`
2. `42_api_v1_recommendation_workspace.gs`
3. `46_api_v1_gap_materialization_job.gs`
4. `56_api_v1_ai_plan_first_layer.gs`
5. `63_api_v1_system_health.gs`
6. `90_generated_supply_planning_bundle.gs`

Save and update the existing Web App deployment. Publish the matching frontend. No `00_config`, restricted module, schema, properties, triggers, PO update, stock edit or FC edit is needed. Bundle 90 is required because the shared stock-policy owner changed; its canonical-source AST parity is verified.

The exact parent policy may still read non-AI actions. AI generation requires the matching new policy and a newly completed run carrying the scoped stock-policy version. Previous calculation quantities are not new-rule acceptance.

USER-owned frontend publication command, not executed by Codex:

```powershell
git -C "C:/Users/viczh/.codex/worktrees/planning-campaign-tracking-20261211/operation-system" push origin HEAD:main
```

## Verification Boundary

Regression tests exercise the real frontend functions, shared pure stock owner, GS handlers, source immutability, exact site scope, UK/GB alias, no-PO short circuit, dated PO cover, deferred display reads and checked AI readiness. No Live business write, recalculation start or AI generation was executed by Codex. The recovered Live display was the existing deployed parent, not browser acceptance of this candidate. The full repository suite is not claimed passing; previously documented baseline transport-test failures remain outside this change.

Final targeted regression: 18 files, 159 passing Node test entries, 0 failed. Generated bundle: 65 canonical modules, AST parity passed. All six packaged GS files are syntax-checked and their LF-normalized hashes match the canonical sources.

## Claude Review and Next Stage

The reviewed preparation artifacts contain 106 catalog rows and 96 cases marked designed/not run. Their C15 compatibility diff correctly describes the narrower factory-owner date exception. Keep the checker frozen and intake unauthorised; selecting a reporting approach is not permission to run an intake.

Update documents only after reading this candidate's final commit:

- Append the source record; retain `704bacb6` and `9179c46b` history. Remote `main` was independently read as `9179c46b` this round. A pushed commit does not prove GS editor, deployment, triggers and DB alignment.
- Add the Owner's exact KM US KM Walmart zero-platform decision and negative cases for every other site and invalid existing report rows.
- Record UK/GB as identity parity repair, not a new country-consolidation decision.
- Describe per-SKU display reads and deferred refresh as operational behavior, not a change to conserved cross-site allocation.
- Do not call the generic allocation error a proven formula defect or a proven timeout. The deployed parent page recovered after the user's run completed.
- Keep PD-07, PD-01/02, TW factory policy and other unapproved decisions pending unless the Owner supplies explicit wording. Keep C15 frozen; the new stock rule does not authorise a checker edit or intake.

No SQL, Server implementation, DB intake, deduplication, Live edits, commit or push for Claude. End this documentation stage with completed work, purpose, progress and blockers.
