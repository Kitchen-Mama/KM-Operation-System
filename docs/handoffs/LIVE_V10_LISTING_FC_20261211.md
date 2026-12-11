# V10: Listing Condition and Regular FC Identity

## Scope and Release State

Owner authorized publishing V10 to main on 2026-12-11. GS deployment remains owner-operated. Live schema changes below were explicitly requested and applied through bounded native Sheets requests. No shipment was confirmed, stock posted, PO sent, or business FC quantity edited.

This release includes the unpushed V9 Order Planning monthly incoming fix. Do not install individual files from different release folders.

## Data Contract

- Master SKU remains product/physical stock identity, for example CO1100-R.
- marketplace_skus owns inventory_condition: NEW or LIKE_NEW; blank legacy values mean NEW.
- A site can sell both conditions using distinct Site SKU and marketplace_sku_id.
- FC identity is forecast_id (PK), unique year + marketplace_sku_id. Keep master SKU for joins and aggregation, Site SKU for display/import. Do not replace master SKU values with Site SKU.
- Forecast quantities are per listing. Never copy a legacy FC into both conditions.
- Regular FC table editing, builder, CSV import, annual diagnostics and Add SKU retain listing identity. Bare master-SKU imports are accepted only if exactly one listing matches full company/country/marketplace scope. An ambiguous row refuses the whole batch before writes.
- New manufacturing/Order Planning/AI paths exclude LIKE_NEW demand. Like New uses REFURBISH physical warehouses, not new-product factory supply.
- Current Like New site stock/FC view is read-only for execution planning. Listing-aware shipment lineage, platform stock sources and special-event authoring remain acceptance work; planning writes are deliberately held rather than borrowing New facts.

## Live Schema Migration Applied

- marketplace_skus P: inventory_condition. Existing 593 listing rows initialized NEW; dropdown NEW/LIKE_NEW.
- sku_details AQ: renamed legacy_inventory_condition and hidden. Existing values preserved for rollback, no longer authoritative.
- warehouses AC/AD: existing warehouse_purpose / is_replenishment_enabled remain authoritative. Header notes now reference listing condition.
- fc_regular_forecast AA: marketplace_sku_id; AB: site_sku; AC: inventory_condition; AD: forecast_binding_status.
- 1,115 FC rows uniquely bound to existing New listings. No duplicate year/listing binding found.
- 6 legacy rows marked REVIEW_REQUIRED without assigning a listing. These are excluded from listing-level planning, retained for review.
- Before/after comparison: all 29,172 original A:Z cells' userEnteredValue (including formulas) unchanged. Stock and FC quantities were not migrated into invented listings.

### Review Required

| FC Row | Year | Company / Country / Marketplace | Master SKU |
| --- | --- | --- | --- |
| 230 | 2026 | KM / US / Shopify | MO5600-FC |
| 490 | 2026 | KM / US / Walmart | CO1200-R |
| 491 | 2026 | KM / US / Walmart | MG0110-E |
| 495 | 2026 | KM / US / Walmart | CO1105-O |
| 496 | 2026 | KM / US / Walmart | CO1150-AG |
| 497 | 2026 | KM / US / Walmart | CO2102-FA |

Do not silently equate Walmart with KM Walmart, or assign a different Site SKU by name similarity. Resolve against actual listing authority first. BOUND values require an exact valid marketplace_sku_id and matching scope/master SKU.

## GS Update

Use the refreshed output/live-v10-20261211/GS-UPDATE.zip (18 GS files), replacing each same-named file in the correct Live project. This supersedes the earlier 17-file V10 package: 46 is now required. Save and create/update the existing Web App deployment version. Never run the old V9 preparation tool over this release.

Changed from V9: 01, 03, 04, 13, 42, 43, 46, 53, 56, 61, 63 and rebuilt 90. The full package also carries unchanged V8 shipment/document modules for coherent installation. Router health pins enforce matching versions; the FC client refuses writes through an older backend policy. No new API action or write permission was added.

The DB migration is already applied: do not re-add columns or initialize all Condition cells again. Re-export the Live DB before Claude Phase 2 analysis; the earlier Local Server XLSX predates this schema. Align Live, Sandbox and Local Server only after release acceptance; do not copy Live jobs, secrets or triggers into Sandbox.

## Acceptance

### Validation Evidence

- Listing/Condition suite: 19 node tests plus the daily warehouse fixture's 70 assertions passed (reported as 20 test entries together).
- Offline Chrome desktop 1440 and mobile 390: 18 form/listing checks passed; all network requests blocked.
- Order Planning / shipment progress selected regression run: 69 test entries passed, including 14 monthly incoming cases.
- FC share suites: 130 and 202 assertions passed; all 38 mutation tests caught their injected faults. FC builder suites: 56 and 51 assertions passed.
- Legacy FC performance suite: 179 passed, 3 stale expectations remain (draft vs active API default; single-quote health-manifest parser vs JSON; historical release ledger). It is not reported as fully green. Its real mutation checks all caught 18 injected faults.
- Another old FC write-outcome harness stops at an undefined _fcActiveSkuLoad_ fixture dependency; no claim of a clean full-repository run.
- Published Apps Script bundle rebuilt from 65 source modules with AST equivalence validation. Source and package hashes are checked separately.
- Native Sheet values/format/validation verified through the API; no authenticated Live business acceptance performed.

### V9 Emergency Identity Mismatch (Separate Fix)

The owner confirmed V9 was deployed. The inspected Live tab loaded production-config.js and production-guard.js with the V8 cache token. Its config policy was 94592c...; that guard did not know V9 policy e981ba.... A real-guard offline test reproduced PRODUCTION_IDENTITY_MISMATCH and verified an exact-policy, unchanged-allowlist fix. Wrong DB, unknown policy and unsafe flags remain blocked. An unauthenticated endpoint check returned AUTH_REQUIRED and is not presented as authenticated deployment-health evidence.

output/live-v9-identity-20261211/FRONTEND-ONLY.zip is a two-runtime-file hotfix for the currently deployed V9. It needs no GS or DB update. Do not publish V10 frontend files alone against V9; the listing/FC writer intentionally requires the V10 backend contract.

Owner explicitly approved pushing that isolated hotfix first: main advanced from 24d144da to 7dfbbc10. GitHub Pages then served live-v9-identity-20261211. Browser verification on the original Live tab: US / Shopify returned All 101 and CO1100-R; PRODUCTION_IDENTITY_MISMATCH was absent. No GS deployment was performed by the agent. V10 preserves the exact-policy V9 compatibility and reject-unsafe checks.

### Recalculate All Sites and Target Plus (2026-12-11)

- Read-only Live evidence: OP had 593 rows, only ResUS 135 updated by today's run; 458 rows remained on yesterday's run. Continuation logs repeatedly entered cursor 0/12. A 350-second execution had WORKER_START but no durable completed-company progress.
- Code defect: each row upsert reread the entire result sheet and wrote one row before the company checkpoint. The replacement reads the key index once, validates before writes, and batches contiguous owned cells. Custom columns/formulas and other scopes are not overwritten. Allocation still runs over the complete company and conserved cross-company prepass; it was not split into competing partial allocations.
- 46 exits after each complete company, checkpoints before starting the next worker, and checks cancellation/run ownership before the result batch. A cancellation arriving during an error cannot resurrect the old run.
- Derived gap rows can update without changing the underlying inventory/FC source revision. The frontend previously retained such cached rows indefinitely. Search now retires the gap answer and its in-flight response; session reuse has a 60-second bound. Expansion/Search rereads the stored result, without recalculating or inventing zeroes.
- Target Plus CO1105-Z in the inspected DB: READY, D18/D30/D45 0, D90 gap 57 / suggested 80, calculated 2026-12-11 13:41:19. The screenshot showed Recalculate required; its exact cached payload was not captured. Indefinite derived-result reuse is a reproducible stale-answer path, not proof of every prior browser state. Policy suffixes are now recognized by the CALC identity parser, removing the false Other warning: CALC.
- New V10 calculations must carry CONDITION=MPSKU_V2. Old SKU_V1 rows remain withheld until recalculated; READY alone does not make an old-condition result valid.
- Offline batch/cache regression covers 593 rows with two reads/two write blocks, retry idempotency, custom formula retention, duplicate/schema refusal, zeroes, 57/80 passthrough, and policy withholding. This is not a measured Live runtime or end-to-end completion claim.
- Added regression: 8 runtime scenarios passed. Offline Chrome Forecast-driven Target Plus: 10 checks passed across desktop 1440/mobile 390; a second Search displayed changed derived values while sourceRevision stayed identical. Existing selected core/shipment/allocation run: 57 test entries passed. Gap self-healing: 33 assertions passed.
- The old gap-job suite still reports 145 passed/1 failed (W21 source-count expectation); the exact failure also reproduces on unchanged main 7dfbbc10. The old materialization suite retains its historical exact build-suffix failure. Neither is reported as a new passing full-repository suite.

After replacing all 18 GS files and updating the deployment, refresh the frontend, run Order Planning Recalculate All Sites through DONE, then run Site Inventory Recalculate All Sites through DONE. Do not cancel to navigate; completed scope counts must advance. Verify current-run lineage and MPSKU_V2 markers, then Search Target Plus again. No trigger/marker/cache reset is required or performed by the agent.

1. Verify backend health matches the package manifest; refresh frontend with V10 assets.
2. Add a separate LIKE_NEW listing for a test master SKU using a distinct Site SKU. Leave the original NEW listing unchanged.
3. Save distinct FC quantities for both listing IDs in the same year; editing Like New must preserve every New quantity and forecast_id.
4. CSV: site_sku alone plus scope/year resolves the listing. Ambiguous master-only input must return zero_write and leave the whole batch unchanged.
5. In the Like New stock view, use the same exact master SKU in a REFURBISH warehouse. It must not appear in New or create ordinary manufacturing demand.
6. Test Order Planning V9 net-need recalculation separately with current Live inputs. The historical replay is not a fresh Live acceptance.
7. Shipment Automation/WI54610026 and Send PO still require the owner's Live business acceptance. No successful production shipment/PO test is claimed by this FC release.
