# DICTIONARY：可執行結構字典（候選，未核准不外傳）

> 由 `<LF>/tools/dict_erd.cjs`（第 m 輪 S3 以同一邏輯、改指第 m 輪輸入重產） 從 P13 `SCHEMA-DICTIONARY.md`（run `20261221-095630-35e253`，真 PostgreSQL 17.12 拋棄式合成 DB introspection）機械產生；不手改。
> 輸入：`<MAIN>/outputs/phase2-calc-timing-20261221/integrator/final/P13-coverage/coverage-out/SCHEMA-DICTIONARY.md` sha256 `0ebddc0dfe9f2945083eafb389c9fef2e5042e49285ac340c6f6c1f1371d87e9`；`<MAIN>/outputs/phase2-calc-timing-20261221/integrator/final/P25-catalog_real/catalog_real_work_20261221102745502/static/KEYS-CONSTRAINTS.csv` sha256 `dd3134a314d8235f8ad9799326219792860d90998ecccd8d5558adf02a0d69ea`。全文副本：`evidence/SCHEMA-DICTIONARY.md`。
> **結構字典 ≠ 業務字典。** 所有 core/ref 商業欄皆 `text`（0005 header：types NOT_PROFILED），核准語意型別 0、真資料驗證 0；PK 是 `SRC-PK-PROPOSED`，不是已核准業務鍵。

## 1. 總數（由本檔解析得出）

| 項目 | 值 | 來源 |
|---|---:|---|
| 表（BASE TABLE） | 79 | SCHEMA-DICTIONARY `###` 標題 |
| view | 138 | SCHEMA-DICTIONARY `## Views` 清單 |
| 表欄位合計 | 1333 | 各表 columns 加總 |
| 有來源欄對應的表欄位 | 463 | 各表 source-mapped 加總（P13 physical_column_exists 463） |
| 約束 P / F / U / C / 其他 | 79 / 82 / 46 / 413 / 0 | SCHEMA-DICTIONARY 欄位約束標記（X:name）與 `Constraints:` 行，依名稱去重；與 P25「PK 79 FK 82 UQ 46 CHECK 413」相同 |

表數依 schema：audit 2、core 14、jobs 11、outbox 7、raw 5、ref 1、ship 12、ship_approval 1、ship_approve 1、ship_cancel 2、ship_confirm 2、ship_ready_cancel 2、ship_writer 12、staging 7。
view 數依 schema：core 2、outbox 2、staging 134。

## 2. 全部表一覽

| 表 | 類別 | 欄 | 來源對應欄 | 建立於 | PK | FK | UNIQUE | CHECK |
|---|---|---:|---:|---|---:|---:|---:|---:|
| `audit.audit_log` | engineering | 19 | 0 | 0008_jobs_outbox_audit | 1 | 1 | 0 | 1 |
| `audit.schema_migrations` | engineering | 3 | 0 | 0001_schemas | 1 | 0 | 0 | 1 |
| `core.company_legal_entities` | business | 29 | 22 | 0005_core_mainline | 1 | 1 | 0 | 3 |
| `core.marketplace_sku_listing_history_unapproved` | business | 8 | 0 | 0007_six_column_candidates | 1 | 0 | 0 | 1 |
| `core.marketplaces` | business | 22 | 15 | 0005_core_mainline | 1 | 1 | 0 | 3 |
| `core.purchase_order_lines` | business | 51 | 44 | 0005_core_mainline | 1 | 1 | 0 | 3 |
| `core.purchase_orders` | business | 57 | 50 | 0005_core_mainline | 1 | 1 | 0 | 3 |
| `core.request_order_lines` | business | 48 | 41 | 0005_core_mainline | 1 | 1 | 0 | 3 |
| `core.request_orders` | business | 48 | 41 | 0005_core_mainline | 1 | 1 | 0 | 3 |
| `core.shipment_line_allocations` | business | 21 | 14 | 0005_core_mainline | 1 | 1 | 0 | 3 |
| `core.shipment_lines` | business | 42 | 35 | 0005_core_mainline | 1 | 1 | 0 | 3 |
| `core.shipments` | business | 80 | 73 | 0005_core_mainline | 1 | 1 | 0 | 3 |
| `core.sku_details` | business | 50 | 42 | 0011_source_masters | 1 | 1 | 0 | 3 |
| `core.warehouse_receipt_lines` | business | 21 | 14 | 0005_core_mainline | 1 | 1 | 0 | 3 |
| `core.warehouse_receipts` | business | 19 | 12 | 0005_core_mainline | 1 | 1 | 0 | 3 |
| `core.warehouses` | business | 37 | 30 | 0005_core_mainline | 1 | 1 | 0 | 3 |
| `jobs.lease` | engineering | 6 | 0 | 0008_jobs_outbox_audit | 1 | 0 | 0 | 3 |
| `jobs.local_artifact` | engineering | 6 | 0 | 0008_jobs_outbox_audit | 1 | 1 | 1 | 2 |
| `jobs.po_document_attempt` | engineering | 10 | 0 | 0008_jobs_outbox_audit | 1 | 1 | 0 | 5 |
| `jobs.po_document_content_claim` | engineering | 7 | 0 | 0008_jobs_outbox_audit | 1 | 1 | 1 | 5 |
| `jobs.po_document_job` | engineering | 28 | 0 | 0008_jobs_outbox_audit | 1 | 1 | 1 | 16 |
| `jobs.po_document_job_history` | engineering | 11 | 0 | 0008_jobs_outbox_audit | 1 | 1 | 0 | 0 |
| `jobs.po_document_regenerate_command` | engineering | 5 | 0 | 0009_persist_e | 1 | 0 | 1 | 2 |
| `jobs.po_job_state` | engineering | 3 | 0 | 0008_jobs_outbox_audit | 1 | 0 | 0 | 0 |
| `jobs.po_job_transition_rule` | engineering | 2 | 0 | 0008_jobs_outbox_audit | 1 | 1 | 0 | 0 |
| `jobs.po_request_binding` | engineering | 5 | 0 | 0016_request_binding | 1 | 0 | 0 | 3 |
| `jobs.po_service_call_effect` | engineering | 15 | 0 | 0018_service_call_effect | 1 | 0 | 0 | 12 |
| `outbox.aggregate_counter` | engineering | 3 | 0 | 0015_outbox_ops | 1 | 0 | 0 | 1 |
| `outbox.command_receipts` | engineering | 14 | 0 | 0008_jobs_outbox_audit | 1 | 0 | 1 | 5 |
| `outbox.delivery_attempt` | engineering | 11 | 0 | 0012_outbox_delivery | 1 | 1 | 1 | 6 |
| `outbox.delivery_receipt` | engineering | 11 | 0 | 0012_outbox_delivery | 1 | 2 | 0 | 6 |
| `outbox.event_sequence` | engineering | 5 | 0 | 0015_outbox_ops | 1 | 1 | 1 | 1 |
| `outbox.ordered_event_type` | engineering | 4 | 0 | 0015_outbox_ops | 1 | 0 | 0 | 3 |
| `outbox.outbox_events` | engineering | 19 | 0 | 0008_jobs_outbox_audit | 1 | 1 | 1 | 7 |
| `raw.header_column` | engineering | 4 | 0 | 0002_raw_landing | 1 | 1 | 0 | 1 |
| `raw.header_snapshot` | engineering | 6 | 0 | 0002_raw_landing | 1 | 0 | 0 | 1 |
| `raw.import_batch` | engineering | 7 | 0 | 0002_raw_landing | 1 | 1 | 1 | 4 |
| `raw.source_cell` | engineering | 7 | 0 | 0002_raw_landing | 1 | 3 | 0 | 4 |
| `raw.source_row` | engineering | 5 | 0 | 0002_raw_landing | 1 | 1 | 0 | 1 |
| `ref.document_templates` | business | 38 | 30 | 0011_source_masters | 1 | 1 | 0 | 3 |
| `ship.plan_input` | business | 16 | 0 | 0014_ship_draft_slice | 1 | 0 | 0 | 6 |
| `ship.plan_input_lines` | business | 8 | 0 | 0014_ship_draft_slice | 1 | 1 | 0 | 6 |
| `ship.plan_shipment_links` | business | 11 | 0 | 0014_ship_draft_slice | 1 | 4 | 1 | 6 |
| `ship.reservation_source_lineage` | business | 34 | 0 | 0017_stock_source_bridge | 1 | 7 | 0 | 8 |
| `ship.source_heads` | business | 4 | 0 | 0017_stock_source_bridge | 1 | 1 | 0 | 2 |
| `ship.source_listing_rows` | business | 5 | 0 | 0017_stock_source_bridge | 1 | 1 | 1 | 3 |
| `ship.source_snapshots` | business | 9 | 0 | 0017_stock_source_bridge | 1 | 0 | 2 | 9 |
| `ship.source_stock_ledger_rows` | business | 6 | 0 | 0017_stock_source_bridge | 1 | 1 | 0 | 3 |
| `ship.source_stock_rows` | business | 6 | 0 | 0017_stock_source_bridge | 1 | 1 | 1 | 3 |
| `ship.source_warehouse_rows` | business | 9 | 0 | 0017_stock_source_bridge | 1 | 1 | 1 | 2 |
| `ship.stock_pools` | business | 12 | 0 | 0014_ship_draft_slice | 1 | 0 | 1 | 12 |
| `ship.stock_reservations` | business | 15 | 0 | 0014_ship_draft_slice | 1 | 6 | 2 | 1 |
| `ship_approval.plan_approvals` | business | 9 | 0 | 0022_ship_plan_approval_epoch | 1 | 0 | 0 | 6 |
| `ship_approve.approval_commands` | business | 11 | 0 | 0025_ship_plan_approve_command | 1 | 1 | 1 | 9 |
| `ship_cancel.draft_cancellations` | business | 16 | 0 | 0020_cancel_release_candidate | 1 | 2 | 1 | 13 |
| `ship_cancel.reservation_releases` | business | 20 | 0 | 0020_cancel_release_candidate | 1 | 2 | 1 | 4 |
| `ship_confirm.reservation_consumptions` | business | 21 | 0 | 0026_ship_confirm_dispatch | 1 | 2 | 1 | 3 |
| `ship_confirm.shipment_confirmations` | business | 14 | 0 | 0026_ship_confirm_dispatch | 1 | 1 | 2 | 8 |
| `ship_ready_cancel.external_op_facts` | business | 11 | 0 | 0029_ship_ready_cancel | 1 | 2 | 3 | 6 |
| `ship_ready_cancel.ready_cancel_evidence` | business | 11 | 0 | 0029_ship_ready_cancel | 1 | 3 | 3 | 6 |
| `ship_writer.adjust_principals` | business | 7 | 0 | 0031_stock_adjustment | 1 | 0 | 0 | 6 |
| `ship_writer.authority_openings` | business | 30 | 0 | 0027_server_stock_authority | 1 | 2 | 3 | 15 |
| `ship_writer.bootstrap_approvers` | business | 6 | 0 | 0030_opening_bootstrap | 1 | 0 | 0 | 5 |
| `ship_writer.enforcement_modes` | business | 6 | 0 | 0024_pool_writer_registry | 1 | 0 | 0 | 4 |
| `ship_writer.gs_legacy_write_intents` | business | 15 | 0 | 0024_pool_writer_registry | 1 | 0 | 1 | 10 |
| `ship_writer.handover_acks` | business | 15 | 0 | 0028_writer_handover_gate | 1 | 1 | 2 | 6 |
| `ship_writer.handover_packets` | business | 32 | 0 | 0028_writer_handover_gate | 1 | 1 | 2 | 15 |
| `ship_writer.opening_bootstraps` | business | 36 | 0 | 0030_opening_bootstrap | 1 | 1 | 3 | 27 |
| `ship_writer.pool_writer_transitions` | business | 21 | 0 | 0024_pool_writer_registry | 1 | 0 | 1 | 17 |
| `ship_writer.pool_writers` | business | 19 | 0 | 0024_pool_writer_registry | 1 | 0 | 1 | 11 |
| `ship_writer.stock_adjustment_decisions` | business | 21 | 0 | 0031_stock_adjustment | 1 | 2 | 2 | 10 |
| `ship_writer.stock_adjustments` | business | 26 | 0 | 0031_stock_adjustment | 1 | 1 | 1 | 22 |
| `staging.column_map` | engineering | 14 | 0 | 0003_header_registry | 1 | 0 | 0 | 0 |
| `staging.column_map_core_b0011` | engineering | 8 | 0 | 0011_source_masters | 1 | 1 | 0 | 0 |
| `staging.column_type_approval` | engineering | 6 | 0 | 0013_import_classification | 1 | 1 | 0 | 3 |
| `staging.cross_batch_identity` | engineering | 19 | 0 | 0013_import_classification | 1 | 2 | 0 | 8 |
| `staging.six_option_catalog` | engineering | 4 | 0 | 0007_six_column_candidates | 1 | 0 | 0 | 2 |
| `staging.six_option_selection` | engineering | 5 | 0 | 0007_six_column_candidates | 1 | 1 | 0 | 2 |
| `staging.source_to_core_map` | engineering | 8 | 0 | 0006_dedupe_promotion | 1 | 1 | 0 | 1 |

類別取自 SCHEMA-DICTIONARY 的 schema 標題（business／engineering）。`ship*` 被標 business 只表示「出貨工程表」，其欄位 0 個對應來源欄（P13 KNOWN_UNMAPPED_EXCEPTION 471 列），**不是已遷移的來源欄**。

## 3. 有來源欄對應的表（core / ref）逐欄

`source` = `sheet#column_index`（見 CROSSWALK.csv）；`-` = 系統欄（`sys_*` CAS 版本與 lineage）或無來源。

### `core.company_legal_entities`（29 欄，22 對應來源，建立於 0005_core_mainline）

> CANDIDATE core table (master (company) - E entity scope). All business columns text: types NOT_PROFILED. PK SRC-PK-PROPOSED. No business FK/UNIQUE/CHECK.

| # | 欄 | 型別 | NULL | 約束 | 來源 |
|---:|---|---|---|---|---|
| 1 | `company_legal_entity_id` | text | NO | P:company_legal_entities_pkey | company_legal_entities#1 |
| 2 | `company` | text | YES | - | company_legal_entities#2 |
| 3 | `legal_name` | text | YES | - | company_legal_entities#3 |
| 4 | `display_name` | text | YES | - | company_legal_entities#4 |
| 5 | `country` | text | YES | - | company_legal_entities#5 |
| 6 | `address_line_1` | text | YES | - | company_legal_entities#6 |
| 7 | `address_line_2` | text | YES | - | company_legal_entities#7 |
| 8 | `city` | text | YES | - | company_legal_entities#8 |
| 9 | `state_or_region` | text | YES | - | company_legal_entities#9 |
| 10 | `postal_code` | text | YES | - | company_legal_entities#10 |
| 11 | `tax_or_business_id` | text | YES | - | company_legal_entities#11 |
| 12 | `contact_name` | text | YES | - | company_legal_entities#12 |
| 13 | `contact_phone` | text | YES | - | company_legal_entities#13 |
| 14 | `contact_email` | text | YES | - | company_legal_entities#14 |
| 15 | `is_active` | text | YES | - | company_legal_entities#15 |
| 16 | `effective_from` | text | YES | - | company_legal_entities#16 |
| 17 | `effective_to` | text | YES | - | company_legal_entities#17 |
| 18 | `note` | text | YES | - | company_legal_entities#18 |
| 19 | `created_by` | text | YES | - | company_legal_entities#19 |
| 20 | `created_at` | text | YES | - | company_legal_entities#20 |
| 21 | `updated_by` | text | YES | - | company_legal_entities#21 |
| 22 | `updated_at` | text | YES | - | company_legal_entities#22 |
| 23 | `sys_row_version` | bigint | NO | C:company_legal_entities_sys_row_version_check | - |
| 24 | `sys_origin` | text | NO | C:company_legal_entities_check C:company_legal_entities_sys_origin_check | - |
| 25 | `sys_import_batch_id` | text | YES | C:company_legal_entities_check F:company_legal_entities_sys_import_batch_id_sys_source_shee_fkey | - |
| 26 | `sys_source_sheet` | text | YES | C:company_legal_entities_check F:company_legal_entities_sys_import_batch_id_sys_source_shee_fkey | - |
| 27 | `sys_source_row_number` | integer | YES | C:company_legal_entities_check F:company_legal_entities_sys_import_batch_id_sys_source_shee_fkey | - |
| 28 | `sys_created_at` | timestamp with time zone | NO | - | - |
| 29 | `sys_updated_at` | timestamp with time zone | NO | - | - |

### `core.marketplaces`（22 欄，15 對應來源，建立於 0005_core_mainline）

> CANDIDATE core table (master (site) - S2/S3 scope). All business columns text: types NOT_PROFILED. PK SRC-PK-PROPOSED. No business FK/UNIQUE/CHECK.

| # | 欄 | 型別 | NULL | 約束 | 來源 |
|---:|---|---|---|---|---|
| 1 | `marketplace_id` | text | NO | P:marketplaces_pkey | marketplaces#1 |
| 2 | `company` | text | YES | - | marketplaces#2 |
| 3 | `country` | text | YES | - | marketplaces#3 |
| 4 | `marketplace` | text | YES | - | marketplaces#4 |
| 5 | `marketplace_display_name` | text | YES | - | marketplaces#5 |
| 6 | `marketplace_alias` | text | YES | - | marketplaces#6 |
| 7 | `currency` | text | YES | - | marketplaces#7 |
| 8 | `fulfillment_model` | text | YES | - | marketplaces#8 |
| 9 | `allocation_priority` | text | YES | - | marketplaces#9 |
| 10 | `status` | text | YES | - | marketplaces#10 |
| 11 | `created_by` | text | YES | - | marketplaces#11 |
| 12 | `created_at` | text | YES | - | marketplaces#12 |
| 13 | `updated_by` | text | YES | - | marketplaces#13 |
| 14 | `updated_at` | text | YES | - | marketplaces#14 |
| 15 | `note` | text | YES | - | marketplaces#15 |
| 16 | `sys_row_version` | bigint | NO | C:marketplaces_sys_row_version_check | - |
| 17 | `sys_origin` | text | NO | C:marketplaces_check C:marketplaces_sys_origin_check | - |
| 18 | `sys_import_batch_id` | text | YES | C:marketplaces_check F:marketplaces_sys_import_batch_id_sys_source_sheet_sys_sour_fkey | - |
| 19 | `sys_source_sheet` | text | YES | C:marketplaces_check F:marketplaces_sys_import_batch_id_sys_source_sheet_sys_sour_fkey | - |
| 20 | `sys_source_row_number` | integer | YES | C:marketplaces_check F:marketplaces_sys_import_batch_id_sys_source_sheet_sys_sour_fkey | - |
| 21 | `sys_created_at` | timestamp with time zone | NO | - | - |
| 22 | `sys_updated_at` | timestamp with time zone | NO | - | - |

### `core.purchase_order_lines`（51 欄，44 對應來源，建立於 0005_core_mainline）

> CANDIDATE core table (S3/S4 PO lines). All business columns text: types NOT_PROFILED. PK SRC-PK-CONFIRMED. No business FK/UNIQUE/CHECK.

| # | 欄 | 型別 | NULL | 約束 | 來源 |
|---:|---|---|---|---|---|
| 1 | `purchase_order_line_id` | text | NO | P:purchase_order_lines_pkey | purchase_order_lines#1 |
| 2 | `purchase_order_id` | text | YES | - | purchase_order_lines#2 |
| 3 | `request_order_line_id` | text | YES | - | purchase_order_lines#3 |
| 4 | `request_order_id` | text | YES | - | purchase_order_lines#4 |
| 5 | `request_bucket` | text | YES | - | purchase_order_lines#5 |
| 6 | `sku` | text | YES | - | purchase_order_lines#6 |
| 7 | `company` | text | YES | - | purchase_order_lines#7 |
| 8 | `series` | text | YES | - | purchase_order_lines#8 |
| 9 | `factory_item_no` | text | YES | - | purchase_order_lines#9 |
| 10 | `factory_item_name` | text | YES | - | purchase_order_lines#10 |
| 11 | `supplier_id` | text | YES | - | purchase_order_lines#11 |
| 12 | `supplier_name` | text | YES | - | purchase_order_lines#12 |
| 13 | `supplier_sku` | text | YES | - | purchase_order_lines#13 |
| 14 | `supplier_warehouse_id` | text | YES | - | purchase_order_lines#14 |
| 15 | `km_qty` | text | YES | - | purchase_order_lines#15 |
| 16 | `resus_qty` | text | YES | - | purchase_order_lines#16 |
| 17 | `restw_qty` | text | YES | - | purchase_order_lines#17 |
| 18 | `recommended_qty` | text | YES | - | purchase_order_lines#18 |
| 19 | `requested_qty` | text | YES | - | purchase_order_lines#19 |
| 20 | `approved_qty` | text | YES | - | purchase_order_lines#20 |
| 21 | `ordered_qty` | text | YES | - | purchase_order_lines#21 |
| 22 | `completed_qty` | text | YES | - | purchase_order_lines#22 |
| 23 | `shipped_qty` | text | YES | - | purchase_order_lines#23 |
| 24 | `remaining_qty` | text | YES | - | purchase_order_lines#24 |
| 25 | `carton_qty` | text | YES | - | purchase_order_lines#25 |
| 26 | `units_per_carton` | text | YES | - | purchase_order_lines#26 |
| 27 | `unit_cost` | text | YES | - | purchase_order_lines#27 |
| 28 | `line_amount` | text | YES | - | purchase_order_lines#28 |
| 29 | `currency` | text | YES | - | purchase_order_lines#29 |
| 30 | `line_status` | text | YES | - | purchase_order_lines#30 |
| 31 | `inspection_date` | text | YES | - | purchase_order_lines#31 |
| 32 | `expected_completion_date` | text | YES | - | purchase_order_lines#32 |
| 33 | `expected_ship_date` | text | YES | - | purchase_order_lines#33 |
| 34 | `related_shipment_id` | text | YES | - | purchase_order_lines#34 |
| 35 | `note` | text | YES | - | purchase_order_lines#35 |
| 36 | `created_at` | text | YES | - | purchase_order_lines#36 |
| 37 | `updated_at` | text | YES | - | purchase_order_lines#37 |
| 38 | `supplier_expected_ready_date` | text | YES | - | purchase_order_lines#38 |
| 39 | `actual_completion_date` | text | YES | - | purchase_order_lines#39 |
| 40 | `import_batch_id` | text | YES | - | purchase_order_lines#40 |
| 41 | `opening_completed_qty` | text | YES | - | purchase_order_lines#41 |
| 42 | `opening_shipped_qty` | text | YES | - | purchase_order_lines#42 |
| 43 | `opening_lineage_qty` | text | YES | - | purchase_order_lines#43 |
| 44 | `opening_reconcile_status` | text | YES | - | purchase_order_lines#44 |
| 45 | `sys_row_version` | bigint | NO | C:purchase_order_lines_sys_row_version_check | - |
| 46 | `sys_origin` | text | NO | C:purchase_order_lines_check C:purchase_order_lines_sys_origin_check | - |
| 47 | `sys_import_batch_id` | text | YES | C:purchase_order_lines_check F:purchase_order_lines_sys_import_batch_id_sys_source_sheet__fkey | - |
| 48 | `sys_source_sheet` | text | YES | C:purchase_order_lines_check F:purchase_order_lines_sys_import_batch_id_sys_source_sheet__fkey | - |
| 49 | `sys_source_row_number` | integer | YES | C:purchase_order_lines_check F:purchase_order_lines_sys_import_batch_id_sys_source_sheet__fkey | - |
| 50 | `sys_created_at` | timestamp with time zone | NO | - | - |
| 51 | `sys_updated_at` | timestamp with time zone | NO | - | - |

### `core.purchase_orders`（57 欄，50 對應來源，建立於 0005_core_mainline）

> CANDIDATE core table (S3/S4 PO). All business columns text: types NOT_PROFILED. PK SRC-PK-PROPOSED. No business FK/UNIQUE/CHECK.

| # | 欄 | 型別 | NULL | 約束 | 來源 |
|---:|---|---|---|---|---|
| 1 | `purchase_order_id` | text | NO | P:purchase_orders_pkey | purchase_orders#1 |
| 2 | `po_no` | text | NO | - | purchase_orders#2 |
| 3 | `km_po_no` | text | YES | - | purchase_orders#3 |
| 4 | `warehouse_id` | text | YES | - | purchase_orders#4 |
| 5 | `supplier_name` | text | YES | - | purchase_orders#5 |
| 6 | `order_status` | text | YES | - | purchase_orders#6 |
| 7 | `order_date` | text | YES | - | purchase_orders#7 |
| 8 | `deposit_due_date` | text | YES | - | purchase_orders#8 |
| 9 | `inspection_date` | text | YES | - | purchase_orders#9 |
| 10 | `expected_completion_date` | text | YES | - | purchase_orders#10 |
| 11 | `expected_ship_date` | text | YES | - | purchase_orders#11 |
| 12 | `subtotal_amount` | text | YES | - | purchase_orders#12 |
| 13 | `deposit_amount` | text | YES | - | purchase_orders#13 |
| 14 | `balance_amount` | text | YES | - | purchase_orders#14 |
| 15 | `paid_amount` | text | YES | - | purchase_orders#15 |
| 16 | `payment_status` | text | YES | - | purchase_orders#16 |
| 17 | `payment_term_id` | text | YES | - | purchase_orders#17 |
| 18 | `currency` | text | YES | - | purchase_orders#18 |
| 19 | `note` | text | YES | - | purchase_orders#19 |
| 20 | `purchase_order_no` | text | YES | - | purchase_orders#20 |
| 21 | `po_version` | text | YES | - | purchase_orders#21 |
| 22 | `parent_purchase_order_id` | text | YES | - | purchase_orders#22 |
| 23 | `request_order_id` | text | YES | - | purchase_orders#23 |
| 24 | `company` | text | YES | - | purchase_orders#24 |
| 25 | `supplier_id` | text | YES | - | purchase_orders#25 |
| 26 | `factory_id` | text | YES | - | purchase_orders#26 |
| 27 | `total_sku` | text | YES | - | purchase_orders#27 |
| 28 | `total_qty` | text | YES | - | purchase_orders#28 |
| 29 | `total_cartons` | text | YES | - | purchase_orders#29 |
| 30 | `total_amount` | text | YES | - | purchase_orders#30 |
| 31 | `supplier_expected_ready_date` | text | YES | - | purchase_orders#31 |
| 32 | `supplier_confirmed_ready_date` | text | YES | - | purchase_orders#32 |
| 33 | `request_bucket` | text | YES | - | purchase_orders#33 |
| 34 | `created_by` | text | YES | - | purchase_orders#34 |
| 35 | `created_at` | text | YES | - | purchase_orders#35 |
| 36 | `updated_by` | text | YES | - | purchase_orders#36 |
| 37 | `updated_at` | text | YES | - | purchase_orders#37 |
| 38 | `issued_by` | text | YES | - | purchase_orders#38 |
| 39 | `issued_at` | text | YES | - | purchase_orders#39 |
| 40 | `confirmed_by` | text | YES | - | purchase_orders#40 |
| 41 | `confirmed_at` | text | YES | - | purchase_orders#41 |
| 42 | `cancelled_by` | text | YES | - | purchase_orders#42 |
| 43 | `cancelled_at` | text | YES | - | purchase_orders#43 |
| 44 | `completed_by` | text | YES | - | purchase_orders#44 |
| 45 | `completed_at` | text | YES | - | purchase_orders#45 |
| 46 | `closure_reason` | text | YES | - | purchase_orders#46 |
| 47 | `closed_by` | text | YES | - | purchase_orders#47 |
| 48 | `closed_at` | text | YES | - | purchase_orders#48 |
| 49 | `source_type` | text | YES | - | purchase_orders#49 |
| 50 | `import_batch_id` | text | YES | - | purchase_orders#50 |
| 51 | `sys_row_version` | bigint | NO | C:purchase_orders_sys_row_version_check | - |
| 52 | `sys_origin` | text | NO | C:purchase_orders_check C:purchase_orders_sys_origin_check | - |
| 53 | `sys_import_batch_id` | text | YES | C:purchase_orders_check F:purchase_orders_sys_import_batch_id_sys_source_sheet_sys_s_fkey | - |
| 54 | `sys_source_sheet` | text | YES | C:purchase_orders_check F:purchase_orders_sys_import_batch_id_sys_source_sheet_sys_s_fkey | - |
| 55 | `sys_source_row_number` | integer | YES | C:purchase_orders_check F:purchase_orders_sys_import_batch_id_sys_source_sheet_sys_s_fkey | - |
| 56 | `sys_created_at` | timestamp with time zone | NO | - | - |
| 57 | `sys_updated_at` | timestamp with time zone | NO | - | - |

### `core.request_order_lines`（48 欄，41 對應來源，建立於 0005_core_mainline）

> CANDIDATE core table (S3 request lines). All business columns text: types NOT_PROFILED. PK SRC-PK-PROPOSED. No business FK/UNIQUE/CHECK.

| # | 欄 | 型別 | NULL | 約束 | 來源 |
|---:|---|---|---|---|---|
| 1 | `request_order_line_id` | text | NO | P:request_order_lines_pkey | request_order_lines#1 |
| 2 | `request_order_id` | text | YES | - | request_order_lines#2 |
| 3 | `sku` | text | YES | - | request_order_lines#3 |
| 4 | `series` | text | YES | - | request_order_lines#4 |
| 5 | `company` | text | YES | - | request_order_lines#5 |
| 6 | `request_bucket` | text | YES | - | request_order_lines#6 |
| 7 | `request_month` | text | YES | - | request_order_lines#7 |
| 8 | `inspection_date` | text | YES | - | request_order_lines#8 |
| 9 | `expected_ready_date` | text | YES | - | request_order_lines#9 |
| 10 | `expected_ship_date` | text | YES | - | request_order_lines#10 |
| 11 | `requested_qty` | text | YES | - | request_order_lines#11 |
| 12 | `approved_qty` | text | YES | - | request_order_lines#12 |
| 13 | `km_qty` | text | YES | - | request_order_lines#13 |
| 14 | `resus_qty` | text | YES | - | request_order_lines#14 |
| 15 | `restw_qty` | text | YES | - | request_order_lines#15 |
| 16 | `units_per_carton` | text | YES | - | request_order_lines#16 |
| 17 | `carton_qty` | text | YES | - | request_order_lines#17 |
| 18 | `shortage_qty` | text | YES | - | request_order_lines#18 |
| 19 | `supplier_id` | text | YES | - | request_order_lines#19 |
| 20 | `supplier_name` | text | YES | - | request_order_lines#20 |
| 21 | `supplier_sku` | text | YES | - | request_order_lines#21 |
| 22 | `unit_cost` | text | YES | - | request_order_lines#22 |
| 23 | `estimated_amount` | text | YES | - | request_order_lines#23 |
| 24 | `currency` | text | YES | - | request_order_lines#24 |
| 25 | `calculation_method` | text | YES | - | request_order_lines#25 |
| 26 | `line_status` | text | YES | - | request_order_lines#26 |
| 27 | `purchase_order_line_id` | text | YES | - | request_order_lines#27 |
| 28 | `note` | text | YES | - | request_order_lines#28 |
| 29 | `created_at` | text | YES | - | request_order_lines#29 |
| 30 | `updated_at` | text | YES | - | request_order_lines#30 |
| 31 | `supplier_expected_ready_date` | text | YES | - | request_order_lines#31 |
| 32 | `tier_type` | text | YES | - | request_order_lines#32 |
| 33 | `factory_item_no` | text | YES | - | request_order_lines#33 |
| 34 | `factory_item_name` | text | YES | - | request_order_lines#34 |
| 35 | `supplier_warehouse_id` | text | YES | - | request_order_lines#35 |
| 36 | `recommended_qty` | text | YES | - | request_order_lines#36 |
| 37 | `reallocation_qty` | text | YES | - | request_order_lines#37 |
| 38 | `linked_purchase_order_line_id` | text | YES | - | request_order_lines#38 |
| 39 | `cancelled_by` | text | YES | - | request_order_lines#39 |
| 40 | `cancelled_at` | text | YES | - | request_order_lines#40 |
| 41 | `cancel_reason` | text | YES | - | request_order_lines#41 |
| 42 | `sys_row_version` | bigint | NO | C:request_order_lines_sys_row_version_check | - |
| 43 | `sys_origin` | text | NO | C:request_order_lines_check C:request_order_lines_sys_origin_check | - |
| 44 | `sys_import_batch_id` | text | YES | C:request_order_lines_check F:request_order_lines_sys_import_batch_id_sys_source_sheet_s_fkey | - |
| 45 | `sys_source_sheet` | text | YES | C:request_order_lines_check F:request_order_lines_sys_import_batch_id_sys_source_sheet_s_fkey | - |
| 46 | `sys_source_row_number` | integer | YES | C:request_order_lines_check F:request_order_lines_sys_import_batch_id_sys_source_sheet_s_fkey | - |
| 47 | `sys_created_at` | timestamp with time zone | NO | - | - |
| 48 | `sys_updated_at` | timestamp with time zone | NO | - | - |

### `core.request_orders`（48 欄，41 對應來源，建立於 0005_core_mainline）

> CANDIDATE core table (S3 request). All business columns text: types NOT_PROFILED. PK SRC-PK-PROPOSED. No business FK/UNIQUE/CHECK.

| # | 欄 | 型別 | NULL | 約束 | 來源 |
|---:|---|---|---|---|---|
| 1 | `request_order_id` | text | NO | P:request_orders_pkey | request_orders#1 |
| 2 | `request_order_no` | text | YES | - | request_orders#2 |
| 3 | `request_order_version` | text | YES | - | request_orders#3 |
| 4 | `parent_request_order_id` | text | YES | - | request_orders#4 |
| 5 | `company` | text | YES | - | request_orders#5 |
| 6 | `supplier_id` | text | YES | - | request_orders#6 |
| 7 | `supplier_name` | text | YES | - | request_orders#7 |
| 8 | `factory_id` | text | YES | - | request_orders#8 |
| 9 | `warehouse_id` | text | YES | - | request_orders#9 |
| 10 | `request_status` | text | YES | - | request_orders#10 |
| 11 | `tier_group` | text | YES | - | request_orders#11 |
| 12 | `total_sku` | text | YES | - | request_orders#12 |
| 13 | `total_qty` | text | YES | - | request_orders#13 |
| 14 | `total_cartons` | text | YES | - | request_orders#14 |
| 15 | `estimated_amount` | text | YES | - | request_orders#15 |
| 16 | `currency` | text | YES | - | request_orders#16 |
| 17 | `source` | text | YES | - | request_orders#17 |
| 18 | `source_ref_type` | text | YES | - | request_orders#18 |
| 19 | `source_ref_id` | text | YES | - | request_orders#19 |
| 20 | `created_by` | text | YES | - | request_orders#20 |
| 21 | `created_at` | text | YES | - | request_orders#21 |
| 22 | `submitted_by` | text | YES | - | request_orders#22 |
| 23 | `submitted_at` | text | YES | - | request_orders#23 |
| 24 | `approved_by` | text | YES | - | request_orders#24 |
| 25 | `approved_at` | text | YES | - | request_orders#25 |
| 26 | `rejected_by` | text | YES | - | request_orders#26 |
| 27 | `rejected_at` | text | YES | - | request_orders#27 |
| 28 | `rejected_reason` | text | YES | - | request_orders#28 |
| 29 | `cancelled_by` | text | YES | - | request_orders#29 |
| 30 | `cancelled_at` | text | YES | - | request_orders#30 |
| 31 | `completed_by` | text | YES | - | request_orders#31 |
| 32 | `completed_at` | text | YES | - | request_orders#32 |
| 33 | `note` | text | YES | - | request_orders#33 |
| 34 | `updated_by` | text | YES | - | request_orders#34 |
| 35 | `updated_at` | text | YES | - | request_orders#35 |
| 36 | `request_batch_id` | text | YES | - | request_orders#36 |
| 37 | `request_scope` | text | YES | - | request_orders#37 |
| 38 | `source_calculation_run_id` | text | YES | - | request_orders#38 |
| 39 | `request_date` | text | YES | - | request_orders#39 |
| 40 | `converted_purchase_order_id` | text | YES | - | request_orders#40 |
| 41 | `cancel_reason` | text | YES | - | request_orders#41 |
| 42 | `sys_row_version` | bigint | NO | C:request_orders_sys_row_version_check | - |
| 43 | `sys_origin` | text | NO | C:request_orders_check C:request_orders_sys_origin_check | - |
| 44 | `sys_import_batch_id` | text | YES | C:request_orders_check F:request_orders_sys_import_batch_id_sys_source_sheet_sys_so_fkey | - |
| 45 | `sys_source_sheet` | text | YES | C:request_orders_check F:request_orders_sys_import_batch_id_sys_source_sheet_sys_so_fkey | - |
| 46 | `sys_source_row_number` | integer | YES | C:request_orders_check F:request_orders_sys_import_batch_id_sys_source_sheet_sys_so_fkey | - |
| 47 | `sys_created_at` | timestamp with time zone | NO | - | - |
| 48 | `sys_updated_at` | timestamp with time zone | NO | - | - |

### `core.shipment_line_allocations`（21 欄，14 對應來源，建立於 0005_core_mainline）

> CANDIDATE core table (S1 PO allocation (ACT-SHIP-302)). All business columns text: types NOT_PROFILED. PK SRC-PK-PROPOSED. No business FK/UNIQUE/CHECK.

| # | 欄 | 型別 | NULL | 約束 | 來源 |
|---:|---|---|---|---|---|
| 1 | `shipment_line_allocation_id` | text | NO | P:shipment_line_allocations_pkey | shipment_line_allocations#1 |
| 2 | `shipment_line_id` | text | YES | - | shipment_line_allocations#2 |
| 3 | `purchase_order_line_id` | text | YES | - | shipment_line_allocations#3 |
| 4 | `sku` | text | YES | - | shipment_line_allocations#4 |
| 5 | `allocated_qty` | text | YES | - | shipment_line_allocations#5 |
| 6 | `shipped_qty` | text | YES | - | shipment_line_allocations#6 |
| 7 | `allocation_status` | text | YES | - | shipment_line_allocations#7 |
| 8 | `created_by` | text | YES | - | shipment_line_allocations#8 |
| 9 | `created_at` | text | YES | - | shipment_line_allocations#9 |
| 10 | `updated_at` | text | YES | - | shipment_line_allocations#10 |
| 11 | `released_by` | text | YES | - | shipment_line_allocations#11 |
| 12 | `released_at` | text | YES | - | shipment_line_allocations#12 |
| 13 | `release_reason` | text | YES | - | shipment_line_allocations#13 |
| 14 | `note` | text | YES | - | shipment_line_allocations#14 |
| 15 | `sys_row_version` | bigint | NO | C:shipment_line_allocations_sys_row_version_check | - |
| 16 | `sys_origin` | text | NO | C:shipment_line_allocations_check C:shipment_line_allocations_sys_origin_check | - |
| 17 | `sys_import_batch_id` | text | YES | C:shipment_line_allocations_check F:shipment_line_allocations_sys_import_batch_id_sys_source_s_fkey | - |
| 18 | `sys_source_sheet` | text | YES | C:shipment_line_allocations_check F:shipment_line_allocations_sys_import_batch_id_sys_source_s_fkey | - |
| 19 | `sys_source_row_number` | integer | YES | C:shipment_line_allocations_check F:shipment_line_allocations_sys_import_batch_id_sys_source_s_fkey | - |
| 20 | `sys_created_at` | timestamp with time zone | NO | - | - |
| 21 | `sys_updated_at` | timestamp with time zone | NO | - | - |

### `core.shipment_lines`（42 欄，35 對應來源，建立於 0005_core_mainline）

> CANDIDATE core table (S1/S2 shipment lines). All business columns text: types NOT_PROFILED. PK SRC-PK-PROPOSED. No business FK/UNIQUE/CHECK.

| # | 欄 | 型別 | NULL | 約束 | 來源 |
|---:|---|---|---|---|---|
| 1 | `shipment_line_id` | text | NO | P:shipment_lines_pkey | shipment_lines#1 |
| 2 | `shipment_id` | text | YES | - | shipment_lines#2 |
| 3 | `shipping_plan_line_id` | text | YES | - | shipment_lines#3 |
| 4 | `sku` | text | YES | - | shipment_lines#4 |
| 5 | `expiration_date` | text | YES | - | shipment_lines#5 |
| 6 | `inventory_status` | text | YES | - | shipment_lines#6 |
| 7 | `source_inventory_location_id` | text | YES | - | shipment_lines#7 |
| 8 | `source_outbound_line_id` | text | YES | - | shipment_lines#8 |
| 9 | `source_inbound_line_id` | text | YES | - | shipment_lines#9 |
| 10 | `shipment_qty` | text | YES | - | shipment_lines#10 |
| 11 | `shipment_received_qty` | text | YES | - | shipment_lines#11 |
| 12 | `factory_stock_allocation_qty` | text | YES | - | shipment_lines#12 |
| 13 | `shipment_carton_qty` | text | YES | - | shipment_lines#13 |
| 14 | `carton_no_start` | text | YES | - | shipment_lines#14 |
| 15 | `carton_no_end` | text | YES | - | shipment_lines#15 |
| 16 | `units_per_carton` | text | YES | - | shipment_lines#16 |
| 17 | `shipment_carton_cbm` | text | YES | - | shipment_lines#17 |
| 18 | `gross_weight` | text | YES | - | shipment_lines#18 |
| 19 | `net_weight` | text | YES | - | shipment_lines#19 |
| 20 | `purchase_order_line_id` | text | YES | - | shipment_lines#20 |
| 21 | `note` | text | YES | - | shipment_lines#21 |
| 22 | `created_at` | text | YES | - | shipment_lines#22 |
| 23 | `updated_at` | text | YES | - | shipment_lines#23 |
| 24 | `snapshot_current_stock` | text | YES | - | shipment_lines#24 |
| 25 | `snapshot_avg_sales_per_day` | text | YES | - | shipment_lines#25 |
| 26 | `snapshot_days_of_supply` | text | YES | - | shipment_lines#26 |
| 27 | `snapshot_suggested_qty` | text | YES | - | shipment_lines#27 |
| 28 | `snapshot_target_days` | text | YES | - | shipment_lines#28 |
| 29 | `snapshot_fc_context` | text | YES | - | shipment_lines#29 |
| 30 | `snapshot_event_context` | text | YES | - | shipment_lines#30 |
| 31 | `snapshot_avg_sales_source` | text | YES | - | shipment_lines#31 |
| 32 | `snapshot_avg_sales_warning` | text | YES | - | shipment_lines#32 |
| 33 | `line_status` | text | YES | - | shipment_lines#33 |
| 34 | `opening_received_qty` | text | YES | - | shipment_lines#34 |
| 35 | `import_batch_id` | text | YES | - | shipment_lines#35 |
| 36 | `sys_row_version` | bigint | NO | C:shipment_lines_sys_row_version_check | - |
| 37 | `sys_origin` | text | NO | C:shipment_lines_check C:shipment_lines_sys_origin_check | - |
| 38 | `sys_import_batch_id` | text | YES | C:shipment_lines_check F:shipment_lines_sys_import_batch_id_sys_source_sheet_sys_so_fkey | - |
| 39 | `sys_source_sheet` | text | YES | C:shipment_lines_check F:shipment_lines_sys_import_batch_id_sys_source_sheet_sys_so_fkey | - |
| 40 | `sys_source_row_number` | integer | YES | C:shipment_lines_check F:shipment_lines_sys_import_batch_id_sys_source_sheet_sys_so_fkey | - |
| 41 | `sys_created_at` | timestamp with time zone | NO | - | - |
| 42 | `sys_updated_at` | timestamp with time zone | NO | - | - |

### `core.shipments`（80 欄，73 對應來源，建立於 0005_core_mainline）

> CANDIDATE core table (S1/S2/S4 shipment). All business columns text: types NOT_PROFILED. PK SRC-PK-PROPOSED. No business FK/UNIQUE/CHECK.

| # | 欄 | 型別 | NULL | 約束 | 來源 |
|---:|---|---|---|---|---|
| 1 | `shipment_id` | text | NO | P:shipments_pkey | shipments#1 |
| 2 | `shipment_no` | text | YES | - | shipments#2 |
| 3 | `shipping_plan_id` | text | YES | - | shipments#3 |
| 4 | `external_shipment_id` | text | YES | - | shipments#4 |
| 5 | `reference_id` | text | YES | - | shipments#5 |
| 6 | `source_warehouse_id` | text | YES | - | shipments#6 |
| 7 | `warehouse_code` | text | YES | - | shipments#7 |
| 8 | `company` | text | YES | - | shipments#8 |
| 9 | `country` | text | YES | - | shipments#9 |
| 10 | `marketplace` | text | YES | - | shipments#10 |
| 11 | `ship_from` | text | YES | - | shipments#11 |
| 12 | `destination` | text | YES | - | shipments#12 |
| 13 | `destination_warehouse_id` | text | YES | - | shipments#13 |
| 14 | `destination_type` | text | YES | - | shipments#14 |
| 15 | `carrier_id` | text | YES | - | shipments#15 |
| 16 | `rate_card_id` | text | YES | - | shipments#16 |
| 17 | `import_duty_treatment` | text | YES | - | shipments#17 |
| 18 | `shipping_method` | text | YES | - | shipments#18 |
| 19 | `last_mile_delivery` | text | YES | - | shipments#19 |
| 20 | `shipments_customs_type` | text | YES | - | shipments#20 |
| 21 | `status` | text | YES | - | shipments#21 |
| 22 | `sales_order_id` | text | YES | - | shipments#22 |
| 23 | `booking_no` | text | YES | - | shipments#23 |
| 24 | `master_tracking_number` | text | YES | - | shipments#24 |
| 25 | `tracking_number` | text | YES | - | shipments#25 |
| 26 | `container_no` | text | YES | - | shipments#26 |
| 27 | `bl_no` | text | YES | - | shipments#27 |
| 28 | `invoice_no` | text | YES | - | shipments#28 |
| 29 | `etd` | text | YES | - | shipments#29 |
| 30 | `eta` | text | YES | - | shipments#30 |
| 31 | `is_cross_dock` | text | YES | - | shipments#31 |
| 32 | `temperature_requirement` | text | YES | - | shipments#32 |
| 33 | `hazmat_flag` | text | YES | - | shipments#33 |
| 34 | `actual_departure_date` | text | YES | - | shipments#34 |
| 35 | `actual_arrival_date` | text | YES | - | shipments#35 |
| 36 | `customs_clearance_date` | text | YES | - | shipments#36 |
| 37 | `delivered_date` | text | YES | - | shipments#37 |
| 38 | `shipment_total_qty` | text | YES | - | shipments#38 |
| 39 | `shipment_total_cartons` | text | YES | - | shipments#39 |
| 40 | `shipment_total_cbm` | text | YES | - | shipments#40 |
| 41 | `shipment_total_gross_weight` | text | YES | - | shipments#41 |
| 42 | `shipment_total_net_weight` | text | YES | - | shipments#42 |
| 43 | `estimated_freight_cost` | text | YES | - | shipments#43 |
| 44 | `estimated_duty` | text | YES | - | shipments#44 |
| 45 | `estimated_customs_fee` | text | YES | - | shipments#45 |
| 46 | `estimated_total_cost` | text | YES | - | shipments#46 |
| 47 | `estimated_unit_cost` | text | YES | - | shipments#47 |
| 48 | `freight_cost_actual` | text | YES | - | shipments#48 |
| 49 | `duty_actual` | text | YES | - | shipments#49 |
| 50 | `total_cost_actual` | text | YES | - | shipments#50 |
| 51 | `currency` | text | YES | - | shipments#51 |
| 52 | `note` | text | YES | - | shipments#52 |
| 53 | `created_by` | text | YES | - | shipments#53 |
| 54 | `created_at` | text | YES | - | shipments#54 |
| 55 | `updated_at` | text | YES | - | shipments#55 |
| 56 | `shipped_at` | text | YES | - | shipments#56 |
| 57 | `shipped_by` | text | YES | - | shipments#57 |
| 58 | `hidden_from_draft_at` | text | YES | - | shipments#58 |
| 59 | `hidden_from_draft_by` | text | YES | - | shipments#59 |
| 60 | `warehouse_id` | text | YES | - | shipments#60 |
| 61 | `total_gross_weight` | text | YES | - | shipments#61 |
| 62 | `total_net_weight` | text | YES | - | shipments#62 |
| 63 | `updated_by` | text | YES | - | shipments#63 |
| 64 | `rate_card_version` | text | YES | - | shipments#64 |
| 65 | `cancelled_by` | text | YES | - | shipments#65 |
| 66 | `cancelled_at` | text | YES | - | shipments#66 |
| 67 | `cancel_reason` | text | YES | - | shipments#67 |
| 68 | `estimated_duty_currency` | text | YES | - | shipments#68 |
| 69 | `record_origin` | text | YES | - | shipments#69 |
| 70 | `opening_as_of` | text | YES | - | shipments#70 |
| 71 | `import_batch_id` | text | YES | - | shipments#71 |
| 72 | `opening_supply_mode` | text | YES | - | shipments#72 |
| 73 | `final_output_validated_digest` | text | YES | - | shipments#73 |
| 74 | `sys_row_version` | bigint | NO | C:shipments_sys_row_version_check | - |
| 75 | `sys_origin` | text | NO | C:shipments_check C:shipments_sys_origin_check | - |
| 76 | `sys_import_batch_id` | text | YES | C:shipments_check F:shipments_sys_import_batch_id_sys_source_sheet_sys_source__fkey | - |
| 77 | `sys_source_sheet` | text | YES | C:shipments_check F:shipments_sys_import_batch_id_sys_source_sheet_sys_source__fkey | - |
| 78 | `sys_source_row_number` | integer | YES | C:shipments_check F:shipments_sys_import_batch_id_sys_source_sheet_sys_source__fkey | - |
| 79 | `sys_created_at` | timestamp with time zone | NO | - | - |
| 80 | `sys_updated_at` | timestamp with time zone | NO | - | - |

### `core.sku_details`（50 欄，42 對應來源，建立於 0011_source_masters）

> CANDIDATE (agent B 0011) SKU master (render: dgsSkuLabels_ 39_ 923-934 reads sku / product_name / product_name_cn). All business columns text: types NOT_PROFILED. Surrogate PK only; no business FK/UNIQUE/CHECK.

| # | 欄 | 型別 | NULL | 約束 | 來源 |
|---:|---|---|---|---|---|
| 1 | `sys_row_id` | bigint | NO | P:sku_details_pkey | - |
| 2 | `sku` | text | YES | - | sku_details#1 |
| 3 | `product_name` | text | YES | - | sku_details#2 |
| 4 | `product_name_cn` | text | YES | - | sku_details#3 |
| 5 | `category` | text | YES | - | sku_details#4 |
| 6 | `series` | text | YES | - | sku_details#5 |
| 7 | `lifecycle` | text | YES | - | sku_details#6 |
| 8 | `image_url` | text | YES | - | sku_details#7 |
| 9 | `gs1_code` | text | YES | - | sku_details#8 |
| 10 | `gs1_type` | text | YES | - | sku_details#9 |
| 11 | `item_length` | text | YES | - | sku_details#10 |
| 12 | `item_width` | text | YES | - | sku_details#11 |
| 13 | `item_height` | text | YES | - | sku_details#12 |
| 14 | `item_length_2` | text | YES | - | sku_details#13 |
| 15 | `item_width_2` | text | YES | - | sku_details#14 |
| 16 | `item_height_2` | text | YES | - | sku_details#15 |
| 17 | `item_dimension_unit` | text | YES | - | sku_details#16 |
| 18 | `item_weight` | text | YES | - | sku_details#17 |
| 19 | `item_weight_unit` | text | YES | - | sku_details#18 |
| 20 | `package_length` | text | YES | - | sku_details#19 |
| 21 | `package_width` | text | YES | - | sku_details#20 |
| 22 | `package_height` | text | YES | - | sku_details#21 |
| 23 | `package_dimension_unit` | text | YES | - | sku_details#22 |
| 24 | `package_weight` | text | YES | - | sku_details#23 |
| 25 | `package_weight_unit` | text | YES | - | sku_details#24 |
| 26 | `carton_length` | text | YES | - | sku_details#25 |
| 27 | `carton_width` | text | YES | - | sku_details#26 |
| 28 | `carton_height` | text | YES | - | sku_details#27 |
| 29 | `carton_dimension_unit` | text | YES | - | sku_details#28 |
| 30 | `carton_weight` | text | YES | - | sku_details#29 |
| 31 | `carton_weight_unit` | text | YES | - | sku_details#30 |
| 32 | `units_per_carton` | text | YES | - | sku_details#31 |
| 33 | `product_use` | text | YES | - | sku_details#32 |
| 34 | `material` | text | YES | - | sku_details#33 |
| 35 | `battery_type` | text | YES | - | sku_details#34 |
| 36 | `magnet_type` | text | YES | - | sku_details#35 |
| 37 | `minimum_price` | text | YES | - | sku_details#36 |
| 38 | `msrp` | text | YES | - | sku_details#37 |
| 39 | `selling_price` | text | YES | - | sku_details#38 |
| 40 | `base_currency` | text | YES | - | sku_details#39 |
| 41 | `pm` | text | YES | - | sku_details#40 |
| 42 | `created_at` | text | YES | - | sku_details#41 |
| 43 | `updated_at` | text | YES | - | sku_details#42 |
| 44 | `sys_row_version` | bigint | NO | C:sku_details_sys_row_version_check | - |
| 45 | `sys_origin` | text | NO | C:sku_details_check C:sku_details_sys_origin_check | - |
| 46 | `sys_import_batch_id` | text | YES | C:sku_details_check F:sku_details_sys_import_batch_id_sys_source_sheet_sys_sourc_fkey | - |
| 47 | `sys_source_sheet` | text | YES | C:sku_details_check F:sku_details_sys_import_batch_id_sys_source_sheet_sys_sourc_fkey | - |
| 48 | `sys_source_row_number` | integer | YES | C:sku_details_check F:sku_details_sys_import_batch_id_sys_source_sheet_sys_sourc_fkey | - |
| 49 | `sys_created_at` | timestamp with time zone | NO | - | - |
| 50 | `sys_updated_at` | timestamp with time zone | NO | - | - |

### `core.warehouse_receipt_lines`（21 欄，14 對應來源，建立於 0005_core_mainline）

> CANDIDATE core table (S4 receipt lines). All business columns text: types NOT_PROFILED. PK SRC-PK-PROPOSED. No business FK/UNIQUE/CHECK.

| # | 欄 | 型別 | NULL | 約束 | 來源 |
|---:|---|---|---|---|---|
| 1 | `warehouse_receipt_line_id` | text | NO | P:warehouse_receipt_lines_pkey | warehouse_receipt_lines#1 |
| 2 | `warehouse_receipt_id` | text | YES | - | warehouse_receipt_lines#2 |
| 3 | `warehouse_inbound_line_id` | text | YES | - | warehouse_receipt_lines#3 |
| 4 | `sku` | text | YES | - | warehouse_receipt_lines#4 |
| 5 | `received_qty` | text | YES | - | warehouse_receipt_lines#5 |
| 6 | `accepted_qty` | text | YES | - | warehouse_receipt_lines#6 |
| 7 | `damaged_qty` | text | YES | - | warehouse_receipt_lines#7 |
| 8 | `inventory_status` | text | YES | - | warehouse_receipt_lines#8 |
| 9 | `lot_no` | text | YES | - | warehouse_receipt_lines#9 |
| 10 | `expiration_date` | text | YES | - | warehouse_receipt_lines#10 |
| 11 | `location_id` | text | YES | - | warehouse_receipt_lines#11 |
| 12 | `movement_id` | text | YES | - | warehouse_receipt_lines#12 |
| 13 | `created_at` | text | YES | - | warehouse_receipt_lines#13 |
| 14 | `updated_at` | text | YES | - | warehouse_receipt_lines#14 |
| 15 | `sys_row_version` | bigint | NO | C:warehouse_receipt_lines_sys_row_version_check | - |
| 16 | `sys_origin` | text | NO | C:warehouse_receipt_lines_check C:warehouse_receipt_lines_sys_origin_check | - |
| 17 | `sys_import_batch_id` | text | YES | C:warehouse_receipt_lines_check F:warehouse_receipt_lines_sys_import_batch_id_sys_source_she_fkey | - |
| 18 | `sys_source_sheet` | text | YES | C:warehouse_receipt_lines_check F:warehouse_receipt_lines_sys_import_batch_id_sys_source_she_fkey | - |
| 19 | `sys_source_row_number` | integer | YES | C:warehouse_receipt_lines_check F:warehouse_receipt_lines_sys_import_batch_id_sys_source_she_fkey | - |
| 20 | `sys_created_at` | timestamp with time zone | NO | - | - |
| 21 | `sys_updated_at` | timestamp with time zone | NO | - | - |

### `core.warehouse_receipts`（19 欄，12 對應來源，建立於 0005_core_mainline）

> CANDIDATE core table (S4 receipt). All business columns text: types NOT_PROFILED. PK SRC-PK-PROPOSED. No business FK/UNIQUE/CHECK.

| # | 欄 | 型別 | NULL | 約束 | 來源 |
|---:|---|---|---|---|---|
| 1 | `warehouse_receipt_id` | text | NO | P:warehouse_receipts_pkey | warehouse_receipts#1 |
| 2 | `warehouse_receipt_no` | text | YES | - | warehouse_receipts#2 |
| 3 | `warehouse_inbound_id` | text | YES | - | warehouse_receipts#3 |
| 4 | `warehouse_id` | text | YES | - | warehouse_receipts#4 |
| 5 | `receipt_type` | text | YES | - | warehouse_receipts#5 |
| 6 | `received_at` | text | YES | - | warehouse_receipts#6 |
| 7 | `received_by` | text | YES | - | warehouse_receipts#7 |
| 8 | `provider_receipt_no` | text | YES | - | warehouse_receipts#8 |
| 9 | `status` | text | YES | - | warehouse_receipts#9 |
| 10 | `note` | text | YES | - | warehouse_receipts#10 |
| 11 | `created_at` | text | YES | - | warehouse_receipts#11 |
| 12 | `updated_at` | text | YES | - | warehouse_receipts#12 |
| 13 | `sys_row_version` | bigint | NO | C:warehouse_receipts_sys_row_version_check | - |
| 14 | `sys_origin` | text | NO | C:warehouse_receipts_check C:warehouse_receipts_sys_origin_check | - |
| 15 | `sys_import_batch_id` | text | YES | C:warehouse_receipts_check F:warehouse_receipts_sys_import_batch_id_sys_source_sheet_sy_fkey | - |
| 16 | `sys_source_sheet` | text | YES | C:warehouse_receipts_check F:warehouse_receipts_sys_import_batch_id_sys_source_sheet_sy_fkey | - |
| 17 | `sys_source_row_number` | integer | YES | C:warehouse_receipts_check F:warehouse_receipts_sys_import_batch_id_sys_source_sheet_sy_fkey | - |
| 18 | `sys_created_at` | timestamp with time zone | NO | - | - |
| 19 | `sys_updated_at` | timestamp with time zone | NO | - | - |

### `core.warehouses`（37 欄，30 對應來源，建立於 0005_core_mainline）

> CANDIDATE core table (master (warehouse / factory) - S1-S4). All business columns text: types NOT_PROFILED. PK SRC-PK-PROPOSED. No business FK/UNIQUE/CHECK.

| # | 欄 | 型別 | NULL | 約束 | 來源 |
|---:|---|---|---|---|---|
| 1 | `warehouse_id` | text | NO | P:warehouses_pkey | warehouses#1 |
| 2 | `warehouse_code` | text | YES | - | warehouses#2 |
| 3 | `warehouse_name` | text | YES | - | warehouses#3 |
| 4 | `warehouse_type` | text | YES | - | warehouses#4 |
| 5 | `company` | text | YES | - | warehouses#5 |
| 6 | `marketplace` | text | YES | - | warehouses#6 |
| 7 | `warehouse_owner` | text | YES | - | warehouses#7 |
| 8 | `is_factory_warehouse` | text | YES | - | warehouses#8 |
| 9 | `is_active` | text | YES | - | warehouses#9 |
| 10 | `logistics_region` | text | YES | - | warehouses#10 |
| 11 | `address_line1` | text | YES | - | warehouses#11 |
| 12 | `address_line2` | text | YES | - | warehouses#12 |
| 13 | `city` | text | YES | - | warehouses#13 |
| 14 | `state` | text | YES | - | warehouses#14 |
| 15 | `subdivision_code` | text | YES | - | warehouses#15 |
| 16 | `postal_code` | text | YES | - | warehouses#16 |
| 17 | `country` | text | YES | - | warehouses#17 |
| 18 | `contact_name` | text | YES | - | warehouses#18 |
| 19 | `contact_email` | text | YES | - | warehouses#19 |
| 20 | `contact_phone` | text | YES | - | warehouses#20 |
| 21 | `timezone` | text | YES | - | warehouses#21 |
| 22 | `is_receiving_enabled` | text | YES | - | warehouses#22 |
| 23 | `is_shipping_enabled` | text | YES | - | warehouses#23 |
| 24 | `created_by` | text | YES | - | warehouses#24 |
| 25 | `created_at` | text | YES | - | warehouses#25 |
| 26 | `updated_by` | text | YES | - | warehouses#26 |
| 27 | `updated_at` | text | YES | - | warehouses#27 |
| 28 | `note` | text | YES | - | warehouses#28 |
| 29 | `warehouse_purpose` | text | YES | - | warehouses#29 |
| 30 | `is_replenishment_enabled` | text | YES | - | warehouses#30 |
| 31 | `sys_row_version` | bigint | NO | C:warehouses_sys_row_version_check | - |
| 32 | `sys_origin` | text | NO | C:warehouses_check C:warehouses_sys_origin_check | - |
| 33 | `sys_import_batch_id` | text | YES | C:warehouses_check F:warehouses_sys_import_batch_id_sys_source_sheet_sys_source_fkey | - |
| 34 | `sys_source_sheet` | text | YES | C:warehouses_check F:warehouses_sys_import_batch_id_sys_source_sheet_sys_source_fkey | - |
| 35 | `sys_source_row_number` | integer | YES | C:warehouses_check F:warehouses_sys_import_batch_id_sys_source_sheet_sys_source_fkey | - |
| 36 | `sys_created_at` | timestamp with time zone | NO | - | - |
| 37 | `sys_updated_at` | timestamp with time zone | NO | - | - |

### `ref.document_templates`（38 欄，30 對應來源，建立於 0011_source_masters）

> CANDIDATE (agent B 0011) document template registry (render: dgsTemplates_ / dgsSelectPoTemplate_ 39_ 383-397, 896-900). All business columns text: types NOT_PROFILED. Surrogate PK only; no business FK/UNIQUE/CHECK.

| # | 欄 | 型別 | NULL | 約束 | 來源 |
|---:|---|---|---|---|---|
| 1 | `sys_row_id` | bigint | NO | P:document_templates_pkey | - |
| 2 | `template_id` | text | YES | - | document_templates#1 |
| 3 | `template_key` | text | YES | - | document_templates#2 |
| 4 | `template_name` | text | YES | - | document_templates#3 |
| 5 | `document_type` | text | YES | - | document_templates#4 |
| 6 | `related_entity_type` | text | YES | - | document_templates#5 |
| 7 | `document_category` | text | YES | - | document_templates#6 |
| 8 | `document_usage` | text | YES | - | document_templates#7 |
| 9 | `series` | text | YES | - | document_templates#8 |
| 10 | `sku` | text | YES | - | document_templates#9 |
| 11 | `supplier_id` | text | YES | - | document_templates#10 |
| 12 | `factory_id` | text | YES | - | document_templates#11 |
| 13 | `carrier_id` | text | YES | - | document_templates#12 |
| 14 | `country` | text | YES | - | document_templates#13 |
| 15 | `marketplace` | text | YES | - | document_templates#14 |
| 16 | `language` | text | YES | - | document_templates#15 |
| 17 | `template_file_type` | text | YES | - | document_templates#16 |
| 18 | `template_file_id` | text | YES | - | document_templates#17 |
| 19 | `template_drive_url` | text | YES | - | document_templates#18 |
| 20 | `output_folder_id` | text | YES | - | document_templates#19 |
| 21 | `file_name_rule` | text | YES | - | document_templates#20 |
| 22 | `template_version` | text | YES | - | document_templates#21 |
| 23 | `status` | text | YES | - | document_templates#22 |
| 24 | `is_active` | text | YES | - | document_templates#23 |
| 25 | `effective_from` | text | YES | - | document_templates#24 |
| 26 | `effective_to` | text | YES | - | document_templates#25 |
| 27 | `remark` | text | YES | - | document_templates#26 |
| 28 | `created_by` | text | YES | - | document_templates#27 |
| 29 | `created_at` | text | YES | - | document_templates#28 |
| 30 | `updated_by` | text | YES | - | document_templates#29 |
| 31 | `updated_at` | text | YES | - | document_templates#30 |
| 32 | `sys_row_version` | bigint | NO | C:document_templates_sys_row_version_check | - |
| 33 | `sys_origin` | text | NO | C:document_templates_check C:document_templates_sys_origin_check | - |
| 34 | `sys_import_batch_id` | text | YES | C:document_templates_check F:document_templates_sys_import_batch_id_sys_source_sheet_sy_fkey | - |
| 35 | `sys_source_sheet` | text | YES | C:document_templates_check F:document_templates_sys_import_batch_id_sys_source_sheet_sy_fkey | - |
| 36 | `sys_source_row_number` | integer | YES | C:document_templates_check F:document_templates_sys_import_batch_id_sys_source_sheet_sy_fkey | - |
| 37 | `sys_created_at` | timestamp with time zone | NO | - | - |
| 38 | `sys_updated_at` | timestamp with time zone | NO | - | - |

## 4. 工程表（raw / staging / jobs / outbox / audit / ship*）

逐欄內容見 `evidence/SCHEMA-DICTIONARY.md`（同一 run，未改寫）。這些表承載匯入血緣、去重分類、工作／收據／outbox、稽核與出貨合成命令；其欄位不對應任何來源欄。

## 5. 不可從本字典推論

- 型別：`text` 是無損儲存選擇，不是完成的型別（P13 README「Flags」）。`staging.column_type_approval` 0 筆。
- 業務鍵／業務 FK／業務 CHECK：0005 header 寫明「NO business FK (all BLOCKED_PENDING_DATA), NO business UNIQUE, NO business CHECK」（`<LS>/phase2-local/db/migrations/0005_core_mainline.up.sql:2-6`）。
- RLS / policy：0 / 0（P25 log `CHECK RLS` / `CHECK policies`）。
