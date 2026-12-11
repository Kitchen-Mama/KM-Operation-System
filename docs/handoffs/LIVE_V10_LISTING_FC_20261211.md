# V10: Listing Condition and Regular FC Identity

## Scope and Release State

Local-only code, not pushed and not deployed by the agent. Live schema changes below were explicitly requested and applied through bounded native Sheets requests. No shipment was confirmed, stock posted, PO sent, or business FC quantity edited.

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

Use output/live-v10-20261211/GS-UPDATE.zip (17 GS files), replacing each same-named file in the correct Live project. Save and create/update the Web App deployment version before enabling the new frontend. Never run the old V9 preparation tool over this release.

Changed from V9: 01, 03, 04, 13, 42, 43, 53, 56, 61, 63 and rebuilt 90. The full package also carries unchanged V8 shipment/document modules for coherent installation. Router health pins enforce matching versions; the FC client refuses writes through an older backend policy. No new API action or write permission was added.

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

Owner explicitly approved pushing only that isolated hotfix: main advanced from 24d144da to 7dfbbc10. GitHub Pages then served live-v9-identity-20261211. Browser verification on the original Live tab: US / Shopify returned All 101 and CO1100-R; PRODUCTION_IDENTITY_MISMATCH was absent. No GS deployment was performed by the agent. V10 remains local and must preserve this hotfix when later integrated.

1. Verify backend health matches the package manifest; refresh frontend with V10 assets.
2. Add a separate LIKE_NEW listing for a test master SKU using a distinct Site SKU. Leave the original NEW listing unchanged.
3. Save distinct FC quantities for both listing IDs in the same year; editing Like New must preserve every New quantity and forecast_id.
4. CSV: site_sku alone plus scope/year resolves the listing. Ambiguous master-only input must return zero_write and leave the whole batch unchanged.
5. In the Like New stock view, use the same exact master SKU in a REFURBISH warehouse. It must not appear in New or create ordinary manufacturing demand.
6. Test Order Planning V9 net-need recalculation separately with current Live inputs. The historical replay is not a fresh Live acceptance.
7. Shipment Automation/WI54610026 and Send PO still require the owner's Live business acceptance. No successful production shipment/PO test is claimed by this FC release.
