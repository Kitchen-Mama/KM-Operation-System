# Acceptance table (derived from COVERAGE.csv; generated)

<!-- KM_RECONCILE_COUNTS {"baseline_digest":"6f8ea0d48b222e7a5fc47a9c688ae0c4089bdb221fb1d4a8525d9fbd626c0c23","migrations":34,"source_columns_total":2306,"source_columns_distinct":2306,"physical_column_exists":463,"physical_by_schema":{"core":433,"ref":30},"source_loadable":2306,"promotion_implemented":391,"semantic_type_approved":0,"real_data_verified":0,"highest_layer":{"core":433,"pending_decision":6,"ref":30,"staging":1837},"status":{"KNOWN_UNMAPPED_EXCEPTION":471,"PENDING_DECISION_NO_TARGET":6,"PHYSICAL_AND_PROMOTION_IMPLEMENTED":391,"PHYSICAL_NO_PROMOTION":72,"STAGING_ONLY_NOT_PORTED":1837},"folded_0011":72,"folded_0011_by_schema":{"core":42,"ref":30},"physical_only_rows":471,"anomalies":0,"sheets":92,"sheets_with_core_dedupe_view":12,"sheets_with_generic_reports":92,"sheets_business_key_open":92,"physical_mapped_columns_by_table":{"core.company_legal_entities":22,"core.marketplaces":15,"core.purchase_order_lines":44,"core.purchase_orders":50,"core.request_order_lines":41,"core.request_orders":41,"core.shipment_line_allocations":14,"core.shipment_lines":35,"core.shipments":73,"core.sku_details":42,"core.warehouse_receipt_lines":14,"core.warehouse_receipts":12,"core.warehouses":30,"ref.document_templates":30}} -->

GENERATED at 2026-12-21T10:11:21.137Z from the same run as README.md. Baseline digest `6f8ea0d48b222e7a5fc47a9c688ae0c4089bdb221fb1d4a8525d9fbd626c0c23`. OPEN = needs an engineer / Owner decision or real data; it is never shown as PASS.

| id | check | value | status |
|---|---|---|---|
| AC-01 | every migration file on disk is in the plan and applied (census empty) | 34 applied, census issues 0 | PASS |
| AC-02 | each header-map source column appears exactly once | 2306 rows / 2306 distinct | PASS |
| AC-03 | the 72 columns of 0011 are folded into the unified map and physically present | 72 (core 42, ref 30) | PASS |
| AC-04 | no mapped source column lacks its physical column | 0 | PASS |
| AC-05 | no source column has two different targets | 0 | PASS |
| AC-06 | no physical business column without a source map (outside the known-exception list) | 0 | PASS |
| AC-07 | semantic types approved (a text column is NOT a finished type) | 0 | OPEN |
| AC-08 | real data verified | 0 | OPEN |
| AC-09 | physical columns without a promotion function (load path from staging not implemented) | 72 | OPEN |
| AC-10 | business keys decided | 92 of 92 sheets OPEN | OPEN |
| AC-11 | every sheet is covered by the generic exact-duplicate and id-candidate reports | 92 of 92 | PASS |

## Headline (identical to README.md)

| measure | value |
|---|---:|
| migrations applied (baseline) | 34 |
| source columns (header map rows) | 2306 |
| physical_column_exists | 463 (core 433, ref 30) |
| source_loadable (staging landing column exists) | 2306 |
| promotion_implemented | 391 |
| semantic_type_approved | 0 |
| real_data_verified | 0 |
| 0011 columns folded into the unified map | 72 (core 42, ref 30) |
| physical business columns with no source map (rows) | 471 |
| anomalies (MAPPED_TARGET_MISSING + MULTI_TARGET_CONFLICT + UNMAPPED_PHYSICAL_COLUMN) | 0 |
| sheets / with core dedupe view / with generic raw reports / business key OPEN | 92 / 12 / 92 / 92 |
