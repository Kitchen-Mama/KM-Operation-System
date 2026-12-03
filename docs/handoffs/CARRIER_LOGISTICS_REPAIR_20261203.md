# Carrier Logistics Repair

Date: 2026-12-03, Asia/Taipei. Candidate branch: `codex/carrier-contract-20261203`, based on Main `d2c59aa6`. This is a code backup and integration candidate, NOT a Production release. No Main push, GAS install, real dispatch, Drive generation or production trigger activation has occurred in this work.

## Completed Code

- Shipment-level chargeable weight uses the maximum of gross kg and cubic centimetres divided by the stored divisor. Missing measurements remain unknown, not zero.
- Optional versioned `pricing_rule` JSON supports density-based CBM, minimum billable quantity and explicit inclusive/exclusive tier boundaries. It never interprets notes or display labels as rules. Unknown keys/versions fail closed.
- Shipping Plan's explicit-rule eligibility uses the same chargeable quantity as pricing. Legacy physical-weight tier ladders retain their previous eligibility rule.
- Exact quoting never substitutes another card when an explicitly selected ID is missing/duplicated/inapplicable, or chooses the first of multiple products.
- Quote fingerprints include nonblank service/rule fields and the chargeable-weight engine revision where applicable. Old affected draft quotations require deliberate repricing; this does not authorize repeating a dispatched shipment.
- Rate-selected `service_id` disambiguates compatible route templates; exact carrier beats a generic-carrier template. Source-warehouse scope and effective dates are checked. Unknown or tied applicable products still refuse.
- Template customs metadata does not introduce a new transport gate. Customs eligibility remains with existing rate, shipment and document authorities; a generic transport route is not permission to use the wrong customs declaration.
- `sea_express` no longer normalizes to ordinary Sea. Lead lookup can filter carrier/service and refuses conflicting days instead of taking the first row.
- Shipment and Shipping Plan option readers pass service identity to lead lookup. Frontend normalization preserves it and inactive transit flags.
- Offline audit tool checks every exported card/template, with distinct output for missing physical lanes, route outcomes, lead ambiguity, node duplicates and incomplete schedules. It never calls Google or dispatch.

## Sandbox Writes

Owner explicitly approved five additive columns: `carrier_rate_cards.service_id/pricing_rule`, plus `service_id` in lead times, schedules and templates. They were backed up and added at the end, preserving all original cells. Written: 170 rule records and 272 service links covering 16 services. Verification: 26,391 checked values, original cells unchanged on the schema pass.

Then 168 confirmed destination codes and 272 notes were synchronized for retained WINIT rows only; prices, currencies, old columns and activation flags were not otherwise rewritten. This adopts Owner's formal `CAR_WINIT` and tax-inclusive batch decision, not a new tax inference.

Owner separately approved one `KM_WINIT_USWC` warehouse master row in Sandbox, copied from the verified Live identity without any inventory data. It occupies row 367. Six Sandbox node fields for the German truck route were changed from Belgium to Germany under Owner's route decision.

WINIT remains inactive. These are candidate rules, not a claim that all density discounts, conditional surcharges, departure bases and schedules have been commercially resolved. The controlled migration lists 120 cards requiring condition/source review. Nothing in this schema approval authorizes Live schema changes.

## Live Repair

Owner chose the German-clearance version of duplicate template `SRT-TOP-CN-DE-TR-P-V1`, then explicitly approved clearing the obsolete ranges after safety review refused the initial attempt.

- Cleared values only: `shipment_route_templates!A33:S33` and `shipment_route_template_nodes!A414:S428`, 304 cells; sheet rows/formatting remain.
- Preserved: template row 62 and German nodes rows 563-577, same retained IDs.
- Existing shipment-route snapshots, documents, stock and reservations were not modified.
- Exact backup and immediate prewrite/readback evidence are controlled locally. Do not restore whole tables over later edits.

## Audit Result And Limits

Live export: 9 carrier masters, 676 rate cards, 77 templates after duplicate cleanup, 91 leads, 91 schedules, 624 nodes. In offline activation simulation on the patched functions:

| Carrier | Cards | Cards With A Matching Physical Route |
|---|---:|---:|
| WINIT | 170 | 170 |
| AGL | 20 | 20 |
| Sinotrans | 2 | 2 |
| TOP Sealand | 484 | 384 |

Amazon Partnered, Bestway, USPS, UPS and FedEx have templates but zero stored rate cards in this export. Template availability does not fabricate a price. Existing explicitly authorized cost-pending/manual workflow remains separate from a priced quotation.

TOP's remaining 100 cards reference 14 warehouse codes with no active same-country master match: LAS1, VGT2, IUTE, SLC2, SLC3, DEN8, RYY2, STL3, HOU8, IUSF, LAX2T, WINIT_EU, XAU1, KM AMZLG&S. These are not guessed or globally remapped. A rate intended for an as-yet-unregistered warehouse need not block other valid lanes, but cannot count as physically verified itself.

55 of all 91 schedules have missing structural fields; 46 of those are WINIT. Completeness is not proof the others are operational. Unknown departures/timezones and source-basis discrepancies remain open.

Independent Sandbox export after the scoped edits also gives 170/170 WINIT route matches. Both exports were read independently; Live warehouse rows were not silently used to prove Sandbox coverage.

Audit mode is **offline activation simulation**, not installed GAS, native Confirm, document readiness, carrier booking or end-to-end dispatch. Sample freight does not test every conditional surcharge or every physical shipment. WINIT's 170 routes are not an authorization to activate them all.

## Tests

11 focused suites pass, including the new 17-case contract suite, existing 32-case Shipping Plan quotation policy, rate maintenance, recorded-rate recovery, no-rate policy, dispatch status/follow-up, dispatch, shared route parity and route inventory.

`shipment-receipt-route-f1-shipment-receipt-r1b.test.js` crashes before checks because its old extraction markers are missing; it crashes identically on clean Main `d2c59aa6`. It is not counted as passing. No private source was read; one census suite hides two forbidden filenames, reported separately. Browser suites and native Google execution were NOT RUN.

One existing test expectation was deliberately corrected: measured zero gross with nonzero volume can incur dimensional freight; unknown weights still do not price. The rest of its 32 tests pass.

The canonical builder rebuilt Main's 64-module bundle and its two hash pins. Source hash: `d125f28d5ab314d11b8467645ef2e3d191c0166d8ef6221f52030866b41d896e`; AST/runtime equivalence passes. R17 has a different 65-module source set: integrate source changes there and rebuild once; NEVER overwrite its generated bundle/router/health with this Main-based candidate wholesale.

## Required Integration And Release

1. Preserve R17's source freeze and worktree. Its integration owner reviews/merges only these source changes, keeping both sides in `11_`, `12_`, `17_`, `22_`, DB API and route authority.
2. Read actual Sandbox v44 public source and distinguish deployed source from editor HEAD. Preserve Sandbox profile/private files and invoice mapping. Do not install a Main-profile router in Sandbox.
3. Finalize module stamps, policy identity, capability pairing and cache tokens on the integrated source. This backup candidate does not claim those release identities are ready. Rebuild on the integrated module manifest, not the Main-only manifest above.
4. Test the real Sandbox rate options/select/receipt, chargeable tiers and service-specific route/lead selection, then one authorized TEST Confirm through real Drive. Existing accepted jobs/quotes and source-write fencing must remain safe.
5. Resolve source-conditional pricing/schedule data and missing warehouse masters in bounded subsets. Activate only the validated subset after Sandbox acceptance and Live readback; no automatic bulk `True` conversion.
6. Only then merge/push Main and perform separately authorized GAS/config switching. Branch push is backup, not shipping. Existing R17 CHAT/ORDER/ALLOC/F priorities remain; T stays OFF and undelivered.

## Storage And Backup

All new evidence is under Main's `tmp/carrier-contract-20261203/`; no new worktree or external test folder was created. Raw exports, financial data and backups must not be staged or pushed.

Local Server's 12 reviewed planning/governance documents were committed and pushed as `31017c22` on existing `codex/local-server`. The remaining four handoff documents were then checked and backed up in `4f6b2bf1`; that worktree is clean and tracks the same remote branch. These are documentation backups, not a server deployment.

Long-term maintenance target remains three named roots: Main, Sandbox, Local Server. A temporary reviewed repair branch is not a fourth product/environment. Do not move active/dirty historical worktrees or delete remote branches during this repair. After owners finish, inventory each HEAD/dirty state, consolidate required history/evidence inside the three roots, update paths, verify, and retire only proven-unused worktrees with explicit approval.

Controlled reports: `tmp/carrier-contract-20261203/all-carrier-final-audit.json/.csv`, `sandbox-final-audit.json/.csv`, migration, exact before-data and readbacks. These paths are local evidence, not repository artifacts.
