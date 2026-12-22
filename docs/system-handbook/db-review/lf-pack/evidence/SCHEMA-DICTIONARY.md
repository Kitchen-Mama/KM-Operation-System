# Schema dictionary (introspected; generated)

<!-- KM_RECONCILE_COUNTS {"baseline_digest":"6f8ea0d48b222e7a5fc47a9c688ae0c4089bdb221fb1d4a8525d9fbd626c0c23","migrations":34,"source_columns_total":2306,"source_columns_distinct":2306,"physical_column_exists":463,"physical_by_schema":{"core":433,"ref":30},"source_loadable":2306,"promotion_implemented":391,"semantic_type_approved":0,"real_data_verified":0,"highest_layer":{"core":433,"pending_decision":6,"ref":30,"staging":1837},"status":{"KNOWN_UNMAPPED_EXCEPTION":471,"PENDING_DECISION_NO_TARGET":6,"PHYSICAL_AND_PROMOTION_IMPLEMENTED":391,"PHYSICAL_NO_PROMOTION":72,"STAGING_ONLY_NOT_PORTED":1837},"folded_0011":72,"folded_0011_by_schema":{"core":42,"ref":30},"physical_only_rows":471,"anomalies":0,"sheets":92,"sheets_with_core_dedupe_view":12,"sheets_with_generic_reports":92,"sheets_business_key_open":92,"physical_mapped_columns_by_table":{"core.company_legal_entities":22,"core.marketplaces":15,"core.purchase_order_lines":44,"core.purchase_orders":50,"core.request_order_lines":41,"core.request_orders":41,"core.shipment_line_allocations":14,"core.shipment_lines":35,"core.shipments":73,"core.sku_details":42,"core.warehouse_receipt_lines":14,"core.warehouse_receipts":12,"core.warehouses":30,"ref.document_templates":30}} -->

GENERATED at 2026-12-21T10:11:21.137Z from information_schema / pg_constraint of the baseline database. Baseline digest `6f8ea0d48b222e7a5fc47a9c688ae0c4089bdb221fb1d4a8525d9fbd626c0c23`. `source` = header-map source column(s) (sheet#column_index); `-` = none. `created by` = the migration whose apply step first showed the column.

## Schema `audit` (engineering)

### `audit.audit_log` (19 columns, 0 source-mapped, created by 0008_jobs_outbox_audit)

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `audit_id` | bigint | NO | P:audit_log_pkey | - |
| 2 | `occurred_at` | timestamp with time zone | NO | - | - |
| 3 | `actor_id` | text | YES | - | - |
| 4 | `actor_kind` | text | YES | C:audit_log_actor_kind_check | - |
| 5 | `initiating_actor_id` | text | YES | - | - |
| 6 | `membership_id` | text | YES | - | - |
| 7 | `role_at_decision` | text | YES | - | - |
| 8 | `policy_version` | text | YES | - | - |
| 9 | `action_id` | text | YES | - | - |
| 10 | `entity_type` | text | YES | - | - |
| 11 | `entity_id` | text | YES | - | - |
| 12 | `demand_company` | text | YES | - | - |
| 13 | `stock_owner_company` | text | YES | - | - |
| 14 | `source_warehouse_id` | text | YES | - | - |
| 15 | `destination_warehouse_id` | text | YES | - | - |
| 16 | `decision_code` | text | NO | - | - |
| 17 | `claims_ignored` | jsonb | YES | - | - |
| 18 | `command_receipt_id` | uuid | YES | F:audit_log_command_receipt_id_fkey | - |
| 19 | `detail` | jsonb | YES | - | - |

Constraints:
- `audit_log_actor_kind_check` C: `CHECK ((actor_kind = ANY (ARRAY['human'::text, 'service'::text, 'synthetic_test'::text])))`
- `audit_log_command_receipt_id_fkey` F: `FOREIGN KEY (command_receipt_id) REFERENCES outbox.command_receipts(receipt_id)`

### `audit.schema_migrations` (3 columns, 0 source-mapped, created by 0001_schemas)

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `migration_id` | text | NO | P:schema_migrations_pkey | - |
| 2 | `applied_at` | timestamp with time zone | NO | - | - |
| 3 | `file_sha256` | text | NO | C:schema_migrations_file_sha256_check | - |

Constraints:
- `schema_migrations_file_sha256_check` C: `CHECK ((file_sha256 ~ '^[0-9a-f]{64}$'::text))`

## Schema `core` (business)

### `core.company_legal_entities` (29 columns, 22 source-mapped, created by 0005_core_mainline)

> CANDIDATE core table (master (company) - E entity scope). All business columns text: types NOT_PROFILED. PK SRC-PK-PROPOSED. No business FK/UNIQUE/CHECK.

| # | column | type | null | constraints | source |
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

Constraints:
- `company_legal_entities_check` C: `CHECK (((sys_origin <> 'MIGRATED'::text) OR ((sys_import_batch_id IS NOT NULL) AND (sys_source_sheet = 'company_legal_entities'::text) AND (sys_source_row_number IS NOT NULL))))`
- `company_legal_entities_sys_import_batch_id_sys_source_shee_fkey` F: `FOREIGN KEY (sys_import_batch_id, sys_source_sheet, sys_source_row_number) REFERENCES raw.source_row(batch_id, sheet, source_row_number)`
- `company_legal_entities_sys_origin_check` C: `CHECK ((sys_origin = ANY (ARRAY['MIGRATED'::text, 'SERVER_COMMAND'::text, 'SYNTHETIC_TEST'::text])))`
- `company_legal_entities_sys_row_version_check` C: `CHECK ((sys_row_version >= 1))`

### `core.marketplace_sku_listing_history_unapproved` (8 columns, 0 source-mapped, created by 0007_six_column_candidates)

> UNAPPROVED_DESIGN (A-D3/A-D4 candidate). Pre-migration listing history is NOT recoverable; no FK (listings not in core); not used by any view.

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `marketplace_sku_id` | text | NO | P:marketplace_sku_listing_history_unapproved_pkey | - |
| 2 | `valid_from` | timestamp with time zone | NO | C:marketplace_sku_listing_history_unapproved_check P:marketplace_sku_listing_history_unapproved_pkey | - |
| 3 | `valid_to` | timestamp with time zone | YES | C:marketplace_sku_listing_history_unapproved_check | - |
| 4 | `site_sku` | text | YES | - | - |
| 5 | `inventory_condition` | text | YES | - | - |
| 6 | `condition_read_status` | text | YES | - | - |
| 7 | `changed_by` | text | YES | - | - |
| 8 | `change_source` | text | NO | - | - |

Constraints:
- `marketplace_sku_listing_history_unapproved_check` C: `CHECK (((valid_to IS NULL) OR (valid_to > valid_from)))`
- `marketplace_sku_listing_history_unapproved_pkey` P: `PRIMARY KEY (marketplace_sku_id, valid_from)`

### `core.marketplaces` (22 columns, 15 source-mapped, created by 0005_core_mainline)

> CANDIDATE core table (master (site) - S2/S3 scope). All business columns text: types NOT_PROFILED. PK SRC-PK-PROPOSED. No business FK/UNIQUE/CHECK.

| # | column | type | null | constraints | source |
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

Constraints:
- `marketplaces_check` C: `CHECK (((sys_origin <> 'MIGRATED'::text) OR ((sys_import_batch_id IS NOT NULL) AND (sys_source_sheet = 'marketplaces'::text) AND (sys_source_row_number IS NOT NULL))))`
- `marketplaces_sys_import_batch_id_sys_source_sheet_sys_sour_fkey` F: `FOREIGN KEY (sys_import_batch_id, sys_source_sheet, sys_source_row_number) REFERENCES raw.source_row(batch_id, sheet, source_row_number)`
- `marketplaces_sys_origin_check` C: `CHECK ((sys_origin = ANY (ARRAY['MIGRATED'::text, 'SERVER_COMMAND'::text, 'SYNTHETIC_TEST'::text])))`
- `marketplaces_sys_row_version_check` C: `CHECK ((sys_row_version >= 1))`

### `core.purchase_order_lines` (51 columns, 44 source-mapped, created by 0005_core_mainline)

> CANDIDATE core table (S3/S4 PO lines). All business columns text: types NOT_PROFILED. PK SRC-PK-CONFIRMED. No business FK/UNIQUE/CHECK.

| # | column | type | null | constraints | source |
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

Constraints:
- `purchase_order_lines_check` C: `CHECK (((sys_origin <> 'MIGRATED'::text) OR ((sys_import_batch_id IS NOT NULL) AND (sys_source_sheet = 'purchase_order_lines'::text) AND (sys_source_row_number IS NOT NULL))))`
- `purchase_order_lines_sys_import_batch_id_sys_source_sheet__fkey` F: `FOREIGN KEY (sys_import_batch_id, sys_source_sheet, sys_source_row_number) REFERENCES raw.source_row(batch_id, sheet, source_row_number)`
- `purchase_order_lines_sys_origin_check` C: `CHECK ((sys_origin = ANY (ARRAY['MIGRATED'::text, 'SERVER_COMMAND'::text, 'SYNTHETIC_TEST'::text])))`
- `purchase_order_lines_sys_row_version_check` C: `CHECK ((sys_row_version >= 1))`

### `core.purchase_orders` (57 columns, 50 source-mapped, created by 0005_core_mainline)

> CANDIDATE core table (S3/S4 PO). All business columns text: types NOT_PROFILED. PK SRC-PK-PROPOSED. No business FK/UNIQUE/CHECK.

| # | column | type | null | constraints | source |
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

Constraints:
- `purchase_orders_check` C: `CHECK (((sys_origin <> 'MIGRATED'::text) OR ((sys_import_batch_id IS NOT NULL) AND (sys_source_sheet = 'purchase_orders'::text) AND (sys_source_row_number IS NOT NULL))))`
- `purchase_orders_sys_import_batch_id_sys_source_sheet_sys_s_fkey` F: `FOREIGN KEY (sys_import_batch_id, sys_source_sheet, sys_source_row_number) REFERENCES raw.source_row(batch_id, sheet, source_row_number)`
- `purchase_orders_sys_origin_check` C: `CHECK ((sys_origin = ANY (ARRAY['MIGRATED'::text, 'SERVER_COMMAND'::text, 'SYNTHETIC_TEST'::text])))`
- `purchase_orders_sys_row_version_check` C: `CHECK ((sys_row_version >= 1))`

### `core.request_order_lines` (48 columns, 41 source-mapped, created by 0005_core_mainline)

> CANDIDATE core table (S3 request lines). All business columns text: types NOT_PROFILED. PK SRC-PK-PROPOSED. No business FK/UNIQUE/CHECK.

| # | column | type | null | constraints | source |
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

Constraints:
- `request_order_lines_check` C: `CHECK (((sys_origin <> 'MIGRATED'::text) OR ((sys_import_batch_id IS NOT NULL) AND (sys_source_sheet = 'request_order_lines'::text) AND (sys_source_row_number IS NOT NULL))))`
- `request_order_lines_sys_import_batch_id_sys_source_sheet_s_fkey` F: `FOREIGN KEY (sys_import_batch_id, sys_source_sheet, sys_source_row_number) REFERENCES raw.source_row(batch_id, sheet, source_row_number)`
- `request_order_lines_sys_origin_check` C: `CHECK ((sys_origin = ANY (ARRAY['MIGRATED'::text, 'SERVER_COMMAND'::text, 'SYNTHETIC_TEST'::text])))`
- `request_order_lines_sys_row_version_check` C: `CHECK ((sys_row_version >= 1))`

### `core.request_orders` (48 columns, 41 source-mapped, created by 0005_core_mainline)

> CANDIDATE core table (S3 request). All business columns text: types NOT_PROFILED. PK SRC-PK-PROPOSED. No business FK/UNIQUE/CHECK.

| # | column | type | null | constraints | source |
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

Constraints:
- `request_orders_check` C: `CHECK (((sys_origin <> 'MIGRATED'::text) OR ((sys_import_batch_id IS NOT NULL) AND (sys_source_sheet = 'request_orders'::text) AND (sys_source_row_number IS NOT NULL))))`
- `request_orders_sys_import_batch_id_sys_source_sheet_sys_so_fkey` F: `FOREIGN KEY (sys_import_batch_id, sys_source_sheet, sys_source_row_number) REFERENCES raw.source_row(batch_id, sheet, source_row_number)`
- `request_orders_sys_origin_check` C: `CHECK ((sys_origin = ANY (ARRAY['MIGRATED'::text, 'SERVER_COMMAND'::text, 'SYNTHETIC_TEST'::text])))`
- `request_orders_sys_row_version_check` C: `CHECK ((sys_row_version >= 1))`

### `core.shipment_line_allocations` (21 columns, 14 source-mapped, created by 0005_core_mainline)

> CANDIDATE core table (S1 PO allocation (ACT-SHIP-302)). All business columns text: types NOT_PROFILED. PK SRC-PK-PROPOSED. No business FK/UNIQUE/CHECK.

| # | column | type | null | constraints | source |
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

Constraints:
- `shipment_line_allocations_check` C: `CHECK (((sys_origin <> 'MIGRATED'::text) OR ((sys_import_batch_id IS NOT NULL) AND (sys_source_sheet = 'shipment_line_allocations'::text) AND (sys_source_row_number IS NOT NULL))))`
- `shipment_line_allocations_sys_import_batch_id_sys_source_s_fkey` F: `FOREIGN KEY (sys_import_batch_id, sys_source_sheet, sys_source_row_number) REFERENCES raw.source_row(batch_id, sheet, source_row_number)`
- `shipment_line_allocations_sys_origin_check` C: `CHECK ((sys_origin = ANY (ARRAY['MIGRATED'::text, 'SERVER_COMMAND'::text, 'SYNTHETIC_TEST'::text])))`
- `shipment_line_allocations_sys_row_version_check` C: `CHECK ((sys_row_version >= 1))`

### `core.shipment_lines` (42 columns, 35 source-mapped, created by 0005_core_mainline)

> CANDIDATE core table (S1/S2 shipment lines). All business columns text: types NOT_PROFILED. PK SRC-PK-PROPOSED. No business FK/UNIQUE/CHECK.

| # | column | type | null | constraints | source |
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

Constraints:
- `shipment_lines_check` C: `CHECK (((sys_origin <> 'MIGRATED'::text) OR ((sys_import_batch_id IS NOT NULL) AND (sys_source_sheet = 'shipment_lines'::text) AND (sys_source_row_number IS NOT NULL))))`
- `shipment_lines_sys_import_batch_id_sys_source_sheet_sys_so_fkey` F: `FOREIGN KEY (sys_import_batch_id, sys_source_sheet, sys_source_row_number) REFERENCES raw.source_row(batch_id, sheet, source_row_number)`
- `shipment_lines_sys_origin_check` C: `CHECK ((sys_origin = ANY (ARRAY['MIGRATED'::text, 'SERVER_COMMAND'::text, 'SYNTHETIC_TEST'::text])))`
- `shipment_lines_sys_row_version_check` C: `CHECK ((sys_row_version >= 1))`

### `core.shipments` (80 columns, 73 source-mapped, created by 0005_core_mainline)

> CANDIDATE core table (S1/S2/S4 shipment). All business columns text: types NOT_PROFILED. PK SRC-PK-PROPOSED. No business FK/UNIQUE/CHECK.

| # | column | type | null | constraints | source |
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

Constraints:
- `shipments_check` C: `CHECK (((sys_origin <> 'MIGRATED'::text) OR ((sys_import_batch_id IS NOT NULL) AND (sys_source_sheet = 'shipments'::text) AND (sys_source_row_number IS NOT NULL))))`
- `shipments_sys_import_batch_id_sys_source_sheet_sys_source__fkey` F: `FOREIGN KEY (sys_import_batch_id, sys_source_sheet, sys_source_row_number) REFERENCES raw.source_row(batch_id, sheet, source_row_number)`
- `shipments_sys_origin_check` C: `CHECK ((sys_origin = ANY (ARRAY['MIGRATED'::text, 'SERVER_COMMAND'::text, 'SYNTHETIC_TEST'::text])))`
- `shipments_sys_row_version_check` C: `CHECK ((sys_row_version >= 1))`

### `core.sku_details` (50 columns, 42 source-mapped, created by 0011_source_masters)

> CANDIDATE (agent B 0011) SKU master (render: dgsSkuLabels_ 39_ 923-934 reads sku / product_name / product_name_cn). All business columns text: types NOT_PROFILED. Surrogate PK only; no business FK/UNIQUE/CHECK.

| # | column | type | null | constraints | source |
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

Constraints:
- `sku_details_check` C: `CHECK (((sys_origin <> 'MIGRATED'::text) OR ((sys_import_batch_id IS NOT NULL) AND (sys_source_sheet = 'sku_details'::text) AND (sys_source_row_number IS NOT NULL))))`
- `sku_details_sys_import_batch_id_sys_source_sheet_sys_sourc_fkey` F: `FOREIGN KEY (sys_import_batch_id, sys_source_sheet, sys_source_row_number) REFERENCES raw.source_row(batch_id, sheet, source_row_number)`
- `sku_details_sys_origin_check` C: `CHECK ((sys_origin = ANY (ARRAY['MIGRATED'::text, 'SERVER_COMMAND'::text, 'SYNTHETIC_TEST'::text])))`
- `sku_details_sys_row_version_check` C: `CHECK ((sys_row_version >= 1))`

### `core.warehouse_receipt_lines` (21 columns, 14 source-mapped, created by 0005_core_mainline)

> CANDIDATE core table (S4 receipt lines). All business columns text: types NOT_PROFILED. PK SRC-PK-PROPOSED. No business FK/UNIQUE/CHECK.

| # | column | type | null | constraints | source |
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

Constraints:
- `warehouse_receipt_lines_check` C: `CHECK (((sys_origin <> 'MIGRATED'::text) OR ((sys_import_batch_id IS NOT NULL) AND (sys_source_sheet = 'warehouse_receipt_lines'::text) AND (sys_source_row_number IS NOT NULL))))`
- `warehouse_receipt_lines_sys_import_batch_id_sys_source_she_fkey` F: `FOREIGN KEY (sys_import_batch_id, sys_source_sheet, sys_source_row_number) REFERENCES raw.source_row(batch_id, sheet, source_row_number)`
- `warehouse_receipt_lines_sys_origin_check` C: `CHECK ((sys_origin = ANY (ARRAY['MIGRATED'::text, 'SERVER_COMMAND'::text, 'SYNTHETIC_TEST'::text])))`
- `warehouse_receipt_lines_sys_row_version_check` C: `CHECK ((sys_row_version >= 1))`

### `core.warehouse_receipts` (19 columns, 12 source-mapped, created by 0005_core_mainline)

> CANDIDATE core table (S4 receipt). All business columns text: types NOT_PROFILED. PK SRC-PK-PROPOSED. No business FK/UNIQUE/CHECK.

| # | column | type | null | constraints | source |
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

Constraints:
- `warehouse_receipts_check` C: `CHECK (((sys_origin <> 'MIGRATED'::text) OR ((sys_import_batch_id IS NOT NULL) AND (sys_source_sheet = 'warehouse_receipts'::text) AND (sys_source_row_number IS NOT NULL))))`
- `warehouse_receipts_sys_import_batch_id_sys_source_sheet_sy_fkey` F: `FOREIGN KEY (sys_import_batch_id, sys_source_sheet, sys_source_row_number) REFERENCES raw.source_row(batch_id, sheet, source_row_number)`
- `warehouse_receipts_sys_origin_check` C: `CHECK ((sys_origin = ANY (ARRAY['MIGRATED'::text, 'SERVER_COMMAND'::text, 'SYNTHETIC_TEST'::text])))`
- `warehouse_receipts_sys_row_version_check` C: `CHECK ((sys_row_version >= 1))`

### `core.warehouses` (37 columns, 30 source-mapped, created by 0005_core_mainline)

> CANDIDATE core table (master (warehouse / factory) - S1-S4). All business columns text: types NOT_PROFILED. PK SRC-PK-PROPOSED. No business FK/UNIQUE/CHECK.

| # | column | type | null | constraints | source |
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

Constraints:
- `warehouses_check` C: `CHECK (((sys_origin <> 'MIGRATED'::text) OR ((sys_import_batch_id IS NOT NULL) AND (sys_source_sheet = 'warehouses'::text) AND (sys_source_row_number IS NOT NULL))))`
- `warehouses_sys_import_batch_id_sys_source_sheet_sys_source_fkey` F: `FOREIGN KEY (sys_import_batch_id, sys_source_sheet, sys_source_row_number) REFERENCES raw.source_row(batch_id, sheet, source_row_number)`
- `warehouses_sys_origin_check` C: `CHECK ((sys_origin = ANY (ARRAY['MIGRATED'::text, 'SERVER_COMMAND'::text, 'SYNTHETIC_TEST'::text])))`
- `warehouses_sys_row_version_check` C: `CHECK ((sys_row_version >= 1))`

## Schema `jobs` (engineering)

### `jobs.lease` (6 columns, 0 source-mapped, created by 0008_jobs_outbox_audit)

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `lease_key` | text | NO | P:lease_pkey | - |
| 2 | `holder` | text | NO | - | - |
| 3 | `token` | bigint | NO | C:lease_token_check | - |
| 4 | `acquired_at` | timestamp with time zone | NO | C:lease_check | - |
| 5 | `expires_at` | timestamp with time zone | NO | C:lease_check | - |
| 6 | `version` | bigint | NO | C:lease_version_check | - |

Constraints:
- `lease_check` C: `CHECK ((expires_at > acquired_at))`
- `lease_token_check` C: `CHECK ((token >= 1))`
- `lease_version_check` C: `CHECK ((version >= 1))`

### `jobs.local_artifact` (6 columns, 0 source-mapped, created by 0008_jobs_outbox_audit)

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `render_key` | text | NO | P:local_artifact_pkey F:local_artifact_render_key_fkey | - |
| 2 | `artifact_id` | text | NO | U:local_artifact_artifact_id_key | - |
| 3 | `adapter` | text | NO | C:local_artifact_adapter_check | - |
| 4 | `relative_path` | text | YES | - | - |
| 5 | `bytes_sha256` | text | YES | C:local_artifact_bytes_sha256_check | - |
| 6 | `created_at` | timestamp with time zone | NO | - | - |

Constraints:
- `local_artifact_adapter_check` C: `CHECK ((adapter = 'LOCAL_ARTIFACT_ADAPTER_NOT_DRIVE'::text))`
- `local_artifact_bytes_sha256_check` C: `CHECK ((bytes_sha256 ~ '^[0-9a-f]{64}$'::text))`
- `local_artifact_render_key_fkey` F: `FOREIGN KEY (render_key) REFERENCES jobs.po_document_job(render_key)`

### `jobs.po_document_attempt` (10 columns, 0 source-mapped, created by 0008_jobs_outbox_audit)

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `request_id` | text | NO | P:po_document_attempt_pkey F:po_document_attempt_request_id_fkey | - |
| 2 | `attempt_no` | integer | NO | C:po_document_attempt_attempt_no_check P:po_document_attempt_pkey | - |
| 3 | `worker_id` | text | NO | - | - |
| 4 | `actor_id_claim` | text | YES | - | - |
| 5 | `fence_token` | bigint | NO | - | - |
| 6 | `opened_at` | timestamp with time zone | NO | - | - |
| 7 | `closed_at` | timestamp with time zone | YES | C:ck_po_document_attempt_open_phase C:po_document_attempt_check | - |
| 8 | `outcome` | text | NO | C:po_document_attempt_check C:po_document_attempt_outcome_check | - |
| 9 | `detail` | jsonb | YES | - | - |
| 10 | `phase` | text | YES | C:ck_po_document_attempt_open_phase C:po_document_attempt_phase_check | - |

Constraints:
- `ck_po_document_attempt_open_phase` C: `CHECK (((closed_at IS NOT NULL) OR (phase IS NOT NULL))) NOT VALID`
- `po_document_attempt_attempt_no_check` C: `CHECK ((attempt_no >= 1))`
- `po_document_attempt_check` C: `CHECK (((outcome = 'OPEN'::text) = (closed_at IS NULL)))`
- `po_document_attempt_outcome_check` C: `CHECK ((outcome ~ '^[A-Z][A-Z0-9_]{0,63}$'::text))`
- `po_document_attempt_phase_check` C: `CHECK ((phase = ANY (ARRAY['RESERVED'::text, 'RENDER_PENDING'::text, 'RENDER_OUTCOME_UNKNOWN'::text])))`
- `po_document_attempt_pkey` P: `PRIMARY KEY (request_id, attempt_no)`
- `po_document_attempt_request_id_fkey` F: `FOREIGN KEY (request_id) REFERENCES jobs.po_document_job(request_id)`

### `jobs.po_document_content_claim` (7 columns, 0 source-mapped, created by 0008_jobs_outbox_audit)

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `purchase_order_id` | text | NO | P:po_document_content_claim_pkey | - |
| 2 | `content_digest_sha256` | text | NO | C:po_document_content_claim_content_digest_sha256_check P:po_document_content_claim_pkey | - |
| 3 | `generation_no` | integer | NO | C:po_document_content_claim_check C:po_document_content_claim_generation_no_check P:po_document_content_claim_pkey | - |
| 4 | `request_id` | text | NO | F:po_document_content_claim_request_id_fkey U:po_document_content_claim_request_id_key | - |
| 5 | `claim_mode` | text | NO | C:po_document_content_claim_check C:po_document_content_claim_check1 C:po_document_content_claim_claim_mode_check | - |
| 6 | `regenerate_command_ref` | text | YES | C:po_document_content_claim_check1 | - |
| 7 | `created_at` | timestamp with time zone | NO | - | - |

Constraints:
- `po_document_content_claim_check` C: `CHECK (((claim_mode = 'FIRST'::text) = (generation_no = 1)))`
- `po_document_content_claim_check1` C: `CHECK (((claim_mode = 'REGENERATE'::text) = (regenerate_command_ref IS NOT NULL)))`
- `po_document_content_claim_claim_mode_check` C: `CHECK ((claim_mode = ANY (ARRAY['FIRST'::text, 'REGENERATE'::text])))`
- `po_document_content_claim_content_digest_sha256_check` C: `CHECK ((content_digest_sha256 ~ '^[0-9a-f]{64}$'::text))`
- `po_document_content_claim_generation_no_check` C: `CHECK ((generation_no >= 1))`
- `po_document_content_claim_pkey` P: `PRIMARY KEY (purchase_order_id, content_digest_sha256, generation_no)`
- `po_document_content_claim_request_id_fkey` F: `FOREIGN KEY (request_id) REFERENCES jobs.po_document_job(request_id)`

### `jobs.po_document_job` (28 columns, 0 source-mapped, created by 0008_jobs_outbox_audit)

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `request_id` | text | NO | P:po_document_job_pkey C:po_document_job_request_id_check | - |
| 2 | `command` | text | NO | C:po_document_job_command_check | - |
| 3 | `purchase_order_id` | text | NO | - | - |
| 4 | `purchase_order_id_kind` | text | NO | C:po_document_job_purchase_order_id_kind_check | - |
| 5 | `state` | text | NO | C:po_document_job_check C:po_document_job_check1 C:po_document_job_check2 C:po_document_job_check3 F:po_document_job_state_fkey | - |
| 6 | `reason` | text | YES | C:po_document_job_check3 | - |
| 7 | `version` | bigint | NO | C:po_document_job_version_check | - |
| 8 | `fence_token` | bigint | NO | C:po_document_job_fence_token_check | - |
| 9 | `request_canonical` | text | NO | - | - |
| 10 | `request_sha256` | text | NO | C:po_document_job_request_sha256_check | - |
| 11 | `request_label` | text | YES | - | - |
| 12 | `legacy_source_checksum` | text | YES | C:po_document_job_legacy_source_checksum_check | - |
| 13 | `source_digest_sha256` | text | YES | C:ck_po_document_job_v2_pins C:po_document_job_check2 C:po_document_job_source_digest_sha256_check | - |
| 14 | `source_digest_format` | text | YES | C:ck_po_document_job_digest_format C:ck_po_document_job_v2_pins C:po_document_job_check2 | - |
| 15 | `source_version` | text | YES | - | - |
| 16 | `template_key` | text | YES | C:ck_po_document_job_v2_pins | - |
| 17 | `template_version` | text | YES | C:ck_po_document_job_v2_pins | - |
| 18 | `render_key` | text | YES | C:po_document_job_check1 U:po_document_job_render_key_key | - |
| 19 | `file_name` | text | YES | - | - |
| 20 | `artifact` | jsonb | YES | C:po_document_job_check | - |
| 21 | `orphan_artifact` | jsonb | YES | - | - |
| 22 | `receipt` | jsonb | YES | C:po_document_job_check | - |
| 23 | `last_write_id` | text | YES | - | - |
| 24 | `last_worker_id` | text | YES | - | - |
| 25 | `current_attempt_no` | integer | YES | C:po_document_job_current_attempt_no_check | - |
| 26 | `created_at` | timestamp with time zone | NO | - | - |
| 27 | `updated_at` | timestamp with time zone | NO | - | - |
| 28 | `contract_version` | text | YES | C:ck_po_document_job_v2_pins C:po_document_job_contract_version_check | - |

Constraints:
- `ck_po_document_job_digest_format` C: `CHECK (((source_digest_format IS NULL) OR (source_digest_format = ANY (ARRAY['PO_JOB_RENDER_INPUT_V1'::text, 'PO_JOB_RENDER_INPUT_V2'::text])))) NOT VALID`
- `ck_po_document_job_v2_pins` C: `CHECK (((contract_version IS NULL) OR (source_digest_sha256 IS NULL) OR ((template_key IS NOT NULL) AND (template_version IS NOT NULL) AND (source_digest_format IS NOT NULL)))) NOT VALID`
- `po_document_job_check` C: `CHECK (((state <> 'DONE'::text) OR ((artifact IS NOT NULL) AND (receipt IS NOT NULL))))`
- `po_document_job_check1` C: `CHECK (((state <> ALL (ARRAY['RENDER_PENDING'::text, 'HOLD_UNKNOWN'::text, 'DONE'::text, 'HOLD_ORPHAN_DRIFT'::text])) OR (render_key IS NOT NULL)))`
- `po_document_job_check2` C: `CHECK (((state <> ALL (ARRAY['RENDER_PENDING'::text, 'HOLD_UNKNOWN'::text, 'DONE'::text, 'HOLD_ORPHAN_DRIFT'::text])) OR ((source_digest_sha256 IS NOT NULL) AND (source_digest_format IS NOT NULL))))`
- `po_document_job_check3` C: `CHECK (((state <> ALL (ARRAY['REFUSED'::text, 'HOLD_ORPHAN_DRIFT'::text])) OR (reason IS NOT NULL)))`
- `po_document_job_command_check` C: `CHECK ((command = 'PO_DOCUMENT_GENERATE_V1'::text))`
- `po_document_job_contract_version_check` C: `CHECK ((contract_version ~ '^PO_JOB_CONTRACT_V[0-9]+$'::text))`
- `po_document_job_current_attempt_no_check` C: `CHECK ((current_attempt_no >= 1))`
- `po_document_job_fence_token_check` C: `CHECK ((fence_token >= 1))`
- `po_document_job_legacy_source_checksum_check` C: `CHECK ((legacy_source_checksum ~ '^CS[0-9A-Fa-f]{8}$'::text))`
- `po_document_job_purchase_order_id_kind_check` C: `CHECK ((purchase_order_id_kind = ANY (ARRAY['string'::text, 'number'::text])))`
- `po_document_job_request_id_check` C: `CHECK ((request_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'::text))`
- `po_document_job_request_sha256_check` C: `CHECK ((request_sha256 ~ '^[0-9a-f]{64}$'::text))`
- `po_document_job_source_digest_sha256_check` C: `CHECK ((source_digest_sha256 ~ '^[0-9a-f]{64}$'::text))`
- `po_document_job_state_fkey` F: `FOREIGN KEY (state) REFERENCES jobs.po_job_state(state)`
- `po_document_job_version_check` C: `CHECK ((version >= 1))`

### `jobs.po_document_job_history` (11 columns, 0 source-mapped, created by 0008_jobs_outbox_audit)

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `history_id` | bigint | NO | P:po_document_job_history_pkey | - |
| 2 | `request_id` | text | NO | F:po_document_job_history_request_id_fkey | - |
| 3 | `from_state` | text | NO | - | - |
| 4 | `to_state` | text | NO | - | - |
| 5 | `version_after` | bigint | NO | - | - |
| 6 | `fence_token` | bigint | NO | - | - |
| 7 | `worker_id` | text | YES | - | - |
| 8 | `attempt_no` | integer | YES | - | - |
| 9 | `reason` | text | YES | - | - |
| 10 | `write_id` | text | YES | - | - |
| 11 | `at` | timestamp with time zone | NO | - | - |

Constraints:
- `po_document_job_history_request_id_fkey` F: `FOREIGN KEY (request_id) REFERENCES jobs.po_document_job(request_id)`

### `jobs.po_document_regenerate_command` (5 columns, 0 source-mapped, created by 0009_persist_e)

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `command_ref` | text | NO | C:po_document_regenerate_command_command_ref_check P:po_document_regenerate_command_pkey | - |
| 2 | `request_id` | text | NO | C:po_document_regenerate_command_request_id_check U:po_document_regenerate_command_request_id_key | - |
| 3 | `purchase_order_id` | text | NO | - | - |
| 4 | `actor_id_claim` | text | YES | - | - |
| 5 | `created_at` | timestamp with time zone | NO | - | - |

Constraints:
- `po_document_regenerate_command_command_ref_check` C: `CHECK ((command_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'::text))`
- `po_document_regenerate_command_request_id_check` C: `CHECK ((request_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'::text))`

### `jobs.po_job_state` (3 columns, 0 source-mapped, created by 0008_jobs_outbox_audit)

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `state` | text | NO | P:po_job_state_pkey | - |
| 2 | `is_terminal` | boolean | NO | - | - |
| 3 | `is_hold` | boolean | NO | - | - |

### `jobs.po_job_transition_rule` (2 columns, 0 source-mapped, created by 0008_jobs_outbox_audit)

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `from_state` | text | NO | P:po_job_transition_rule_pkey | - |
| 2 | `to_state` | text | NO | P:po_job_transition_rule_pkey F:po_job_transition_rule_to_state_fkey | - |

Constraints:
- `po_job_transition_rule_pkey` P: `PRIMARY KEY (from_state, to_state)`
- `po_job_transition_rule_to_state_fkey` F: `FOREIGN KEY (to_state) REFERENCES jobs.po_job_state(state)`

### `jobs.po_request_binding` (5 columns, 0 source-mapped, created by 0016_request_binding)

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `request_id` | text | NO | P:po_request_binding_pkey C:po_request_binding_request_id_check | - |
| 2 | `purchase_order_id` | text | NO | C:po_request_binding_purchase_order_id_check | - |
| 3 | `bound_source` | text | NO | C:po_request_binding_bound_source_check | - |
| 4 | `bound_by_claim` | text | YES | - | - |
| 5 | `bound_at` | timestamp with time zone | NO | - | - |

Constraints:
- `po_request_binding_bound_source_check` C: `CHECK ((bound_source = ANY (ARRAY['SERVICE_GATE'::text, 'JOB_INSERT'::text, 'REGENERATE_COMMAND'::text, 'BACKFILL_0016'::text])))`
- `po_request_binding_purchase_order_id_check` C: `CHECK ((purchase_order_id <> ''::text))`
- `po_request_binding_request_id_check` C: `CHECK ((request_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'::text))`

### `jobs.po_service_call_effect` (15 columns, 0 source-mapped, created by 0018_service_call_effect)

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `effect_id` | bigint | NO | P:po_service_call_effect_pkey | - |
| 2 | `recorded_at` | timestamp with time zone | NO | - | - |
| 3 | `op` | text | NO | C:po_service_call_effect_op_check | - |
| 4 | `request_id` | text | NO | C:po_service_call_effect_request_id_check | - |
| 5 | `purchase_order_id` | text | NO | C:po_service_call_effect_purchase_order_id_check | - |
| 6 | `actor_id_claim` | text | YES | - | - |
| 7 | `worker_id` | text | NO | C:po_service_call_effect_worker_id_check | - |
| 8 | `binding` | text | NO | C:po_service_call_effect_binding_check | - |
| 9 | `regenerate_command` | text | NO | C:po_service_call_effect_regenerate_command_check | - |
| 10 | `machine` | text | NO | C:po_service_call_effect_machine_check | - |
| 11 | `before_snapshot` | jsonb | YES | C:po_service_call_effect_before_snapshot_check | - |
| 12 | `after_snapshot` | jsonb | YES | C:po_service_call_effect_after_snapshot_check | - |
| 13 | `disclosure` | text | NO | C:po_service_call_effect_disclosure_check | - |
| 14 | `public_reason` | text | NO | C:po_service_call_effect_public_reason_check | - |
| 15 | `internal_cause` | text | NO | C:po_service_call_effect_internal_cause_check | - |

Constraints:
- `po_service_call_effect_after_snapshot_check` C: `CHECK (((after_snapshot IS NULL) OR (jsonb_typeof(after_snapshot) = 'object'::text)))`
- `po_service_call_effect_before_snapshot_check` C: `CHECK (((before_snapshot IS NULL) OR (jsonb_typeof(before_snapshot) = 'object'::text)))`
- `po_service_call_effect_binding_check` C: `CHECK ((binding = ANY (ARRAY['CREATED'::text, 'EXISTING'::text])))`
- `po_service_call_effect_disclosure_check` C: `CHECK ((disclosure = ANY (ARRAY['DISCLOSED'::text, 'WITHHELD_DENY'::text, 'OUTCOME_UNKNOWN'::text])))`
- `po_service_call_effect_internal_cause_check` C: `CHECK ((length(internal_cause) <= 400))`
- `po_service_call_effect_machine_check` C: `CHECK ((machine = ANY (ARRAY['NOT_CALLED'::text, 'RETURNED'::text, 'THREW'::text])))`
- `po_service_call_effect_op_check` C: `CHECK ((op = ANY (ARRAY['GENERATE'::text, 'REGENERATE'::text])))`
- `po_service_call_effect_public_reason_check` C: `CHECK ((public_reason ~ '^[A-Z][A-Z0-9_]{0,63}$'::text))`
- `po_service_call_effect_purchase_order_id_check` C: `CHECK ((purchase_order_id <> ''::text))`
- `po_service_call_effect_regenerate_command_check` C: `CHECK ((regenerate_command = ANY (ARRAY['NOT_APPLICABLE'::text, 'NOT_REACHED'::text, 'CREATED'::text, 'EXISTING_SAME'::text, 'REFUSED'::text, 'UNKNOWN'::text])))`
- `po_service_call_effect_request_id_check` C: `CHECK ((request_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'::text))`
- `po_service_call_effect_worker_id_check` C: `CHECK ((worker_id <> ''::text))`

## Schema `outbox` (engineering)

### `outbox.aggregate_counter` (3 columns, 0 source-mapped, created by 0015_outbox_ops)

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `aggregate_type` | text | NO | P:aggregate_counter_pkey | - |
| 2 | `aggregate_id` | text | NO | P:aggregate_counter_pkey | - |
| 3 | `last_seq` | bigint | NO | C:aggregate_counter_last_seq_check | - |

Constraints:
- `aggregate_counter_last_seq_check` C: `CHECK ((last_seq >= 1))`
- `aggregate_counter_pkey` P: `PRIMARY KEY (aggregate_type, aggregate_id)`

### `outbox.command_receipts` (14 columns, 0 source-mapped, created by 0008_jobs_outbox_audit)

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `receipt_id` | uuid | NO | P:command_receipts_pkey | - |
| 2 | `command_type` | text | NO | U:uq_command_receipts_type_actor_key | - |
| 3 | `idempotency_key` | text | NO | C:command_receipts_idempotency_key_check U:uq_command_receipts_type_actor_key | - |
| 4 | `intent_hash` | text | NO | C:command_receipts_intent_hash_check | - |
| 5 | `actor_id` | text | YES | U:uq_command_receipts_type_actor_key | - |
| 6 | `outcome_class` | text | NO | C:command_receipts_outcome_class_check | - |
| 7 | `entity_type` | text | YES | - | - |
| 8 | `entity_id` | text | YES | - | - |
| 9 | `version_after` | bigint | YES | - | - |
| 10 | `business_writes` | integer | YES | C:command_receipts_business_writes_check | - |
| 11 | `result` | jsonb | YES | - | - |
| 12 | `version` | bigint | NO | C:command_receipts_version_check | - |
| 13 | `created_at` | timestamp with time zone | NO | - | - |
| 14 | `updated_at` | timestamp with time zone | NO | - | - |

Constraints:
- `command_receipts_business_writes_check` C: `CHECK ((business_writes >= 0))`
- `command_receipts_idempotency_key_check` C: `CHECK ((idempotency_key ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'::text))`
- `command_receipts_intent_hash_check` C: `CHECK ((intent_hash ~ '^[0-9a-f]{64}$'::text))`
- `command_receipts_outcome_class_check` C: `CHECK ((outcome_class = ANY (ARRAY['ACCEPTED'::text, 'COMMITTED'::text, 'REFUSED_VALIDATION'::text, 'LOCK_BUSY'::text, 'CONFIG_BLOCKED'::text, 'FAILED_ROLLED_BACK'::text, 'UNKNOWN'::text])))`
- `command_receipts_version_check` C: `CHECK ((version >= 1))`
- `uq_command_receipts_type_actor_key` U: `UNIQUE NULLS NOT DISTINCT (command_type, actor_id, idempotency_key)`

### `outbox.delivery_attempt` (11 columns, 0 source-mapped, created by 0012_outbox_delivery)

> CANDIDATE (C3, 0012). Outbox delivery attempts to LOCAL_SYNTHETIC_SINK_NOT_DRIVE_NOT_EMAIL only. At-least-once attempts; not the J6 content claim.

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `event_id` | uuid | NO | U:delivery_attempt_event_id_claim_epoch_key F:delivery_attempt_event_id_fkey P:delivery_attempt_pkey | - |
| 2 | `attempt_no` | integer | NO | C:delivery_attempt_attempt_no_check P:delivery_attempt_pkey | - |
| 3 | `claim_epoch` | bigint | NO | C:delivery_attempt_claim_epoch_check U:delivery_attempt_event_id_claim_epoch_key | - |
| 4 | `worker_id` | text | NO | C:delivery_attempt_worker_id_check | - |
| 5 | `sink_label` | text | NO | C:delivery_attempt_sink_label_check | - |
| 6 | `opened_at` | timestamp with time zone | NO | - | - |
| 7 | `lease_expires_at` | timestamp with time zone | NO | - | - |
| 8 | `closed_at` | timestamp with time zone | YES | C:delivery_attempt_check | - |
| 9 | `outcome` | text | NO | C:delivery_attempt_check C:delivery_attempt_outcome_check | - |
| 10 | `error_code` | text | YES | - | - |
| 11 | `detail` | jsonb | YES | - | - |

Constraints:
- `delivery_attempt_attempt_no_check` C: `CHECK ((attempt_no >= 1))`
- `delivery_attempt_check` C: `CHECK (((outcome = 'OPEN'::text) = (closed_at IS NULL)))`
- `delivery_attempt_claim_epoch_check` C: `CHECK ((claim_epoch >= 1))`
- `delivery_attempt_event_id_claim_epoch_key` U: `UNIQUE (event_id, claim_epoch)`
- `delivery_attempt_event_id_fkey` F: `FOREIGN KEY (event_id) REFERENCES outbox.outbox_events(event_id)`
- `delivery_attempt_outcome_check` C: `CHECK ((outcome = ANY (ARRAY['OPEN'::text, 'DELIVERED_CREATED'::text, 'DELIVERED_ALREADY_PRESENT'::text, 'DELIVERED_CONFIRMED_BY_LOOKUP'::text, 'FAILED_RETRYABLE'::text, 'FAILED_PERMANENT'::text, 'OUTCOME_UNKNOWN'::text, 'SINK_CONFLICT'::text, 'LEASE_EXPIRED_TAKEN_OVER'::text])))`
- `delivery_attempt_pkey` P: `PRIMARY KEY (event_id, attempt_no)`
- `delivery_attempt_sink_label_check` C: `CHECK ((sink_label = 'LOCAL_SYNTHETIC_SINK_NOT_DRIVE_NOT_EMAIL'::text))`
- `delivery_attempt_worker_id_check` C: `CHECK ((worker_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'::text))`

### `outbox.delivery_receipt` (11 columns, 0 source-mapped, created by 0012_outbox_delivery)

> CANDIDATE (C3, 0012). One effective delivery per event (idempotency key = event_id). Not a business state; not PO issued.

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `event_id` | uuid | NO | C:delivery_receipt_check F:delivery_receipt_event_id_attempt_no_fkey F:delivery_receipt_event_id_fkey P:delivery_receipt_pkey | - |
| 2 | `attempt_no` | integer | NO | F:delivery_receipt_event_id_attempt_no_fkey | - |
| 3 | `claim_epoch` | bigint | NO | - | - |
| 4 | `worker_id` | text | NO | - | - |
| 5 | `sink_label` | text | NO | C:delivery_receipt_sink_label_check | - |
| 6 | `sink_key` | text | NO | C:delivery_receipt_check | - |
| 7 | `sink_status` | text | NO | C:delivery_receipt_sink_status_check | - |
| 8 | `payload_sha256` | text | NO | C:delivery_receipt_payload_sha256_check | - |
| 9 | `sink_bytes_sha256` | text | NO | C:delivery_receipt_sink_bytes_sha256_check | - |
| 10 | `relative_path` | text | NO | C:delivery_receipt_relative_path_check | - |
| 11 | `recorded_at` | timestamp with time zone | NO | - | - |

Constraints:
- `delivery_receipt_check` C: `CHECK ((sink_key = (event_id)::text))`
- `delivery_receipt_event_id_attempt_no_fkey` F: `FOREIGN KEY (event_id, attempt_no) REFERENCES outbox.delivery_attempt(event_id, attempt_no)`
- `delivery_receipt_event_id_fkey` F: `FOREIGN KEY (event_id) REFERENCES outbox.outbox_events(event_id)`
- `delivery_receipt_payload_sha256_check` C: `CHECK ((payload_sha256 ~ '^[0-9a-f]{64}$'::text))`
- `delivery_receipt_relative_path_check` C: `CHECK ((relative_path ~ '^evt-[0-9a-f-]{36}\.json$'::text))`
- `delivery_receipt_sink_bytes_sha256_check` C: `CHECK ((sink_bytes_sha256 ~ '^[0-9a-f]{64}$'::text))`
- `delivery_receipt_sink_label_check` C: `CHECK ((sink_label = 'LOCAL_SYNTHETIC_SINK_NOT_DRIVE_NOT_EMAIL'::text))`
- `delivery_receipt_sink_status_check` C: `CHECK ((sink_status = ANY (ARRAY['CREATED'::text, 'ALREADY_PRESENT'::text, 'FOUND_BY_LOOKUP'::text])))`

### `outbox.event_sequence` (5 columns, 0 source-mapped, created by 0015_outbox_ops)

> CANDIDATE (E, 0015). Gapless per-aggregate position of events of registered types, assigned in the producer transaction. Ordering is enforced only by outbox.km_ordered_claim; event_id idempotency alone is not ordering.

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `event_id` | uuid | NO | F:event_sequence_event_id_fkey P:event_sequence_pkey | - |
| 2 | `aggregate_type` | text | NO | U:event_sequence_aggregate_type_aggregate_id_aggregate_seq_key | - |
| 3 | `aggregate_id` | text | NO | U:event_sequence_aggregate_type_aggregate_id_aggregate_seq_key | - |
| 4 | `aggregate_seq` | bigint | NO | C:event_sequence_aggregate_seq_check U:event_sequence_aggregate_type_aggregate_id_aggregate_seq_key | - |
| 5 | `assigned_at` | timestamp with time zone | NO | - | - |

Constraints:
- `event_sequence_aggregate_seq_check` C: `CHECK ((aggregate_seq >= 1))`
- `event_sequence_aggregate_type_aggregate_id_aggregate_seq_key` U: `UNIQUE (aggregate_type, aggregate_id, aggregate_seq)`
- `event_sequence_event_id_fkey` F: `FOREIGN KEY (event_id) REFERENCES outbox.outbox_events(event_id)`

### `outbox.ordered_event_type` (4 columns, 0 source-mapped, created by 0015_outbox_ops)

> CANDIDATE (E, 0015). Event types that need per-aggregate order. Empty by default; which business types belong here is OWNER_PENDING.

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `event_type` | text | NO | C:ordered_event_type_event_type_check P:ordered_event_type_pkey | - |
| 2 | `registered_by` | text | NO | C:ordered_event_type_registered_by_check | - |
| 3 | `note` | text | NO | C:ordered_event_type_note_check | - |
| 4 | `registered_at` | timestamp with time zone | NO | - | - |

Constraints:
- `ordered_event_type_event_type_check` C: `CHECK ((event_type ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'::text))`
- `ordered_event_type_note_check` C: `CHECK ((length(btrim(note)) > 0))`
- `ordered_event_type_registered_by_check` C: `CHECK ((registered_by ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'::text))`

### `outbox.outbox_events` (19 columns, 0 source-mapped, created by 0008_jobs_outbox_audit)

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `event_id` | uuid | NO | P:outbox_events_pkey | - |
| 2 | `event_type` | text | NO | - | - |
| 3 | `aggregate_type` | text | NO | - | - |
| 4 | `aggregate_id` | text | NO | - | - |
| 5 | `dedupe_key` | text | NO | U:outbox_events_dedupe_key_key | - |
| 6 | `command_receipt_id` | uuid | YES | F:outbox_events_command_receipt_id_fkey | - |
| 7 | `payload` | jsonb | NO | - | - |
| 8 | `state` | text | NO | C:outbox_events_check C:outbox_events_check1 C:outbox_events_state_check | - |
| 9 | `attempts` | integer | NO | C:outbox_events_attempts_check | - |
| 10 | `max_attempts` | integer | NO | C:outbox_events_max_attempts_check | - |
| 11 | `claim_epoch` | bigint | NO | C:outbox_events_claim_epoch_check | - |
| 12 | `lease_owner` | text | YES | C:outbox_events_check | - |
| 13 | `lease_expires_at` | timestamp with time zone | YES | C:outbox_events_check | - |
| 14 | `next_attempt_at` | timestamp with time zone | NO | - | - |
| 15 | `last_error_code` | text | YES | - | - |
| 16 | `version` | bigint | NO | C:outbox_events_version_check | - |
| 17 | `created_at` | timestamp with time zone | NO | - | - |
| 18 | `updated_at` | timestamp with time zone | NO | - | - |
| 19 | `delivered_at` | timestamp with time zone | YES | C:outbox_events_check1 | - |

Constraints:
- `outbox_events_attempts_check` C: `CHECK ((attempts >= 0))`
- `outbox_events_check` C: `CHECK (((state <> 'CLAIMED'::text) OR ((lease_owner IS NOT NULL) AND (lease_expires_at IS NOT NULL))))`
- `outbox_events_check1` C: `CHECK (((state = 'DELIVERED'::text) = (delivered_at IS NOT NULL)))`
- `outbox_events_claim_epoch_check` C: `CHECK ((claim_epoch >= 0))`
- `outbox_events_command_receipt_id_fkey` F: `FOREIGN KEY (command_receipt_id) REFERENCES outbox.command_receipts(receipt_id)`
- `outbox_events_max_attempts_check` C: `CHECK ((max_attempts >= 1))`
- `outbox_events_state_check` C: `CHECK ((state = ANY (ARRAY['PENDING'::text, 'CLAIMED'::text, 'DELIVERED'::text, 'FAILED_RETRYABLE'::text, 'HOLD_UNKNOWN'::text, 'DEAD'::text])))`
- `outbox_events_version_check` C: `CHECK ((version >= 1))`

## Schema `raw` (engineering)

### `raw.header_column` (4 columns, 0 source-mapped, created by 0002_raw_landing)

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `header_snapshot_id` | text | NO | F:header_column_header_snapshot_id_fkey P:header_column_pkey | - |
| 2 | `sheet` | text | NO | P:header_column_pkey | - |
| 3 | `column_index` | integer | NO | C:header_column_column_index_check P:header_column_pkey | - |
| 4 | `header_text` | text | NO | - | - |

Constraints:
- `header_column_column_index_check` C: `CHECK ((column_index >= 1))`
- `header_column_header_snapshot_id_fkey` F: `FOREIGN KEY (header_snapshot_id) REFERENCES raw.header_snapshot(header_snapshot_id)`
- `header_column_pkey` P: `PRIMARY KEY (header_snapshot_id, sheet, column_index)`

### `raw.header_snapshot` (6 columns, 0 source-mapped, created by 0002_raw_landing)

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `header_snapshot_id` | text | NO | P:header_snapshot_pkey | - |
| 2 | `source_ref` | text | NO | - | - |
| 3 | `source_sha256` | text | YES | C:header_snapshot_source_sha256_check | - |
| 4 | `captured_note` | text | YES | - | - |
| 5 | `is_synthetic` | boolean | NO | - | - |
| 6 | `created_at` | timestamp with time zone | NO | - | - |

Constraints:
- `header_snapshot_source_sha256_check` C: `CHECK ((source_sha256 ~ '^[0-9a-f]{64}$'::text))`

### `raw.import_batch` (7 columns, 0 source-mapped, created by 0002_raw_landing)

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `batch_id` | text | NO | C:import_batch_batch_id_check U:import_batch_batch_id_header_snapshot_id_key P:import_batch_pkey | - |
| 2 | `header_snapshot_id` | text | NO | U:import_batch_batch_id_header_snapshot_id_key F:import_batch_header_snapshot_id_fkey | - |
| 3 | `source_name` | text | NO | - | - |
| 4 | `source_file_sha256` | text | YES | C:import_batch_source_file_sha256_check | - |
| 5 | `is_synthetic` | boolean | NO | C:import_batch_check | - |
| 6 | `data_authorization` | text | NO | C:import_batch_check C:import_batch_data_authorization_check | - |
| 7 | `created_at` | timestamp with time zone | NO | - | - |

Constraints:
- `import_batch_batch_id_check` C: `CHECK ((batch_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'::text))`
- `import_batch_batch_id_header_snapshot_id_key` U: `UNIQUE (batch_id, header_snapshot_id)`
- `import_batch_check` C: `CHECK ((is_synthetic = (data_authorization = 'SYNTHETIC_ONLY'::text)))`
- `import_batch_data_authorization_check` C: `CHECK ((data_authorization = ANY (ARRAY['SYNTHETIC_ONLY'::text, 'AUTHORIZED_EXPORT'::text])))`
- `import_batch_header_snapshot_id_fkey` F: `FOREIGN KEY (header_snapshot_id) REFERENCES raw.header_snapshot(header_snapshot_id)`
- `import_batch_source_file_sha256_check` C: `CHECK ((source_file_sha256 ~ '^[0-9a-f]{64}$'::text))`

### `raw.source_cell` (7 columns, 0 source-mapped, created by 0002_raw_landing)

> One row per source cell: sheet (source table), header snapshot + column_index (source column), original_value (verbatim text), source_row_number + row_identity (source row), batch_id (import batch). Append-only.

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `batch_id` | text | NO | F:source_cell_batch_id_header_snapshot_id_fkey F:source_cell_batch_id_sheet_source_row_number_fkey P:source_cell_pkey | - |
| 2 | `header_snapshot_id` | text | NO | F:source_cell_batch_id_header_snapshot_id_fkey F:source_cell_header_snapshot_id_sheet_column_index_fkey | - |
| 3 | `sheet` | text | NO | F:source_cell_batch_id_sheet_source_row_number_fkey F:source_cell_header_snapshot_id_sheet_column_index_fkey P:source_cell_pkey | - |
| 4 | `source_row_number` | integer | NO | F:source_cell_batch_id_sheet_source_row_number_fkey P:source_cell_pkey | - |
| 5 | `column_index` | integer | NO | F:source_cell_header_snapshot_id_sheet_column_index_fkey P:source_cell_pkey | - |
| 6 | `original_value` | text | YES | C:source_cell_check C:source_cell_check1 C:source_cell_check2 | - |
| 7 | `cell_kind` | text | NO | C:source_cell_cell_kind_check C:source_cell_check C:source_cell_check1 C:source_cell_check2 | - |

Constraints:
- `source_cell_batch_id_header_snapshot_id_fkey` F: `FOREIGN KEY (batch_id, header_snapshot_id) REFERENCES raw.import_batch(batch_id, header_snapshot_id)`
- `source_cell_batch_id_sheet_source_row_number_fkey` F: `FOREIGN KEY (batch_id, sheet, source_row_number) REFERENCES raw.source_row(batch_id, sheet, source_row_number)`
- `source_cell_cell_kind_check` C: `CHECK ((cell_kind = ANY (ARRAY['BLANK'::text, 'EMPTY_STRING'::text, 'TEXT'::text, 'NUMBER'::text, 'BOOLEAN'::text, 'DATE_SERIAL'::text, 'PLACEHOLDER'::text, 'ERROR'::text])))`
- `source_cell_check` C: `CHECK (((original_value IS NULL) = (cell_kind = 'BLANK'::text)))`
- `source_cell_check1` C: `CHECK ((((original_value = ''::text) IS NOT TRUE) OR (cell_kind = 'EMPTY_STRING'::text)))`
- `source_cell_check2` C: `CHECK (((cell_kind <> 'EMPTY_STRING'::text) OR (original_value = ''::text)))`
- `source_cell_header_snapshot_id_sheet_column_index_fkey` F: `FOREIGN KEY (header_snapshot_id, sheet, column_index) REFERENCES raw.header_column(header_snapshot_id, sheet, column_index)`
- `source_cell_pkey` P: `PRIMARY KEY (batch_id, sheet, source_row_number, column_index)`

### `raw.source_row` (5 columns, 0 source-mapped, created by 0002_raw_landing)

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `batch_id` | text | NO | F:source_row_batch_id_header_snapshot_id_fkey P:source_row_pkey | - |
| 2 | `header_snapshot_id` | text | NO | F:source_row_batch_id_header_snapshot_id_fkey | - |
| 3 | `sheet` | text | NO | P:source_row_pkey | - |
| 4 | `source_row_number` | integer | NO | P:source_row_pkey C:source_row_source_row_number_check | - |
| 5 | `row_identity` | text | NO | - | - |

Constraints:
- `source_row_batch_id_header_snapshot_id_fkey` F: `FOREIGN KEY (batch_id, header_snapshot_id) REFERENCES raw.import_batch(batch_id, header_snapshot_id)`
- `source_row_pkey` P: `PRIMARY KEY (batch_id, sheet, source_row_number)`
- `source_row_source_row_number_check` C: `CHECK ((source_row_number >= 2))`

## Schema `ref` (business)

### `ref.document_templates` (38 columns, 30 source-mapped, created by 0011_source_masters)

> CANDIDATE (agent B 0011) document template registry (render: dgsTemplates_ / dgsSelectPoTemplate_ 39_ 383-397, 896-900). All business columns text: types NOT_PROFILED. Surrogate PK only; no business FK/UNIQUE/CHECK.

| # | column | type | null | constraints | source |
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

Constraints:
- `document_templates_check` C: `CHECK (((sys_origin <> 'MIGRATED'::text) OR ((sys_import_batch_id IS NOT NULL) AND (sys_source_sheet = 'document_templates'::text) AND (sys_source_row_number IS NOT NULL))))`
- `document_templates_sys_import_batch_id_sys_source_sheet_sy_fkey` F: `FOREIGN KEY (sys_import_batch_id, sys_source_sheet, sys_source_row_number) REFERENCES raw.source_row(batch_id, sheet, source_row_number)`
- `document_templates_sys_origin_check` C: `CHECK ((sys_origin = ANY (ARRAY['MIGRATED'::text, 'SERVER_COMMAND'::text, 'SYNTHETIC_TEST'::text])))`
- `document_templates_sys_row_version_check` C: `CHECK ((sys_row_version >= 1))`

## Schema `ship` (business)

### `ship.plan_input` (16 columns, 0 source-mapped, created by 0014_ship_draft_slice)

> FIXTURE_FED_PLAN_INPUT (synthetic only). Approved-plan facts as an INPUT; not a plan workflow. [NO_SOURCE_MAP: SYNTHETIC fixture input only (sys_origin SYNTHETIC_TEST). The mapping to the real shipping_plans sheet is OPEN and NOT migrated; no column here is a migrated source column.]

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `shipping_plan_id` | text | NO | P:plan_input_pkey C:plan_input_shipping_plan_id_check | - |
| 2 | `parent_shipping_plan_id` | text | YES | - | - |
| 3 | `plan_version` | bigint | NO | C:plan_input_plan_version_check | - |
| 4 | `status` | text | NO | C:plan_input_status_check | - |
| 5 | `company` | text | NO | C:plan_input_company_check | - |
| 6 | `country` | text | YES | - | - |
| 7 | `marketplace` | text | YES | - | - |
| 8 | `source_warehouse_id` | text | YES | - | - |
| 9 | `destination_warehouse_id` | text | YES | - | - |
| 10 | `destination_type` | text | YES | - | - |
| 11 | `shipping_method` | text | YES | - | - |
| 12 | `approved_by` | text | YES | - | - |
| 13 | `approved_at` | text | YES | - | - |
| 14 | `sys_origin` | text | NO | C:plan_input_sys_origin_check | - |
| 15 | `sys_created_at` | timestamp with time zone | NO | - | - |
| 16 | `approval_epoch` | bigint | NO | C:ck_ship_plan_input_approval_epoch | - |

Constraints:
- `ck_ship_plan_input_approval_epoch` C: `CHECK ((approval_epoch >= 0))`
- `plan_input_company_check` C: `CHECK ((btrim(company) <> ''::text))`
- `plan_input_plan_version_check` C: `CHECK ((plan_version >= 1))`
- `plan_input_shipping_plan_id_check` C: `CHECK ((shipping_plan_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'::text))`
- `plan_input_status_check` C: `CHECK ((status = ANY (ARRAY['draft'::text, 'pending_approval'::text, 'approved'::text, 'cancelled'::text])))`
- `plan_input_sys_origin_check` C: `CHECK ((sys_origin = 'SYNTHETIC_TEST'::text))`

### `ship.plan_input_lines` (8 columns, 0 source-mapped, created by 0014_ship_draft_slice)

> FIXTURE_FED_PLAN_INPUT lines (synthetic only). [NO_SOURCE_MAP: SYNTHETIC fixture input only (sys_origin SYNTHETIC_TEST). The mapping to the real shipping_plan_lines sheet is OPEN and NOT migrated; inventory_condition is a candidate column with no GS source.]

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `shipping_plan_line_id` | text | NO | P:plan_input_lines_pkey C:plan_input_lines_shipping_plan_line_id_check | - |
| 2 | `shipping_plan_id` | text | NO | F:plan_input_lines_shipping_plan_id_fkey | - |
| 3 | `sku` | text | NO | C:plan_input_lines_sku_check | - |
| 4 | `inventory_condition` | text | NO | C:plan_input_lines_inventory_condition_check | - |
| 5 | `approved_qty` | bigint | YES | C:plan_input_lines_approved_qty_check | - |
| 6 | `sys_origin` | text | NO | C:plan_input_lines_sys_origin_check | - |
| 7 | `sys_created_at` | timestamp with time zone | NO | - | - |
| 8 | `marketplace_sku_id` | text | YES | C:plan_input_lines_marketplace_sku_id_check | - |

Constraints:
- `plan_input_lines_approved_qty_check` C: `CHECK (((approved_qty IS NULL) OR (approved_qty > 0)))`
- `plan_input_lines_inventory_condition_check` C: `CHECK ((btrim(inventory_condition) <> ''::text))`
- `plan_input_lines_marketplace_sku_id_check` C: `CHECK (((marketplace_sku_id IS NULL) OR (marketplace_sku_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'::text)))`
- `plan_input_lines_shipping_plan_id_fkey` F: `FOREIGN KEY (shipping_plan_id) REFERENCES ship.plan_input(shipping_plan_id)`
- `plan_input_lines_shipping_plan_line_id_check` C: `CHECK ((shipping_plan_line_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'::text))`
- `plan_input_lines_sku_check` C: `CHECK ((btrim(sku) <> ''::text))`
- `plan_input_lines_sys_origin_check` C: `CHECK ((sys_origin = 'SYNTHETIC_TEST'::text))`

### `ship.plan_shipment_links` (11 columns, 0 source-mapped, created by 0014_ship_draft_slice)

> Plan <-> Shipment Draft link written by SHIP.DRAFT.FROM_APPROVED_PLAN.V1. [NO_SOURCE_MAP: runtime system table written only by the server command; no sheet source.]

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `shipping_plan_id` | text | NO | F:plan_shipment_links_shipping_plan_id_fkey | - |
| 2 | `shipment_id` | text | NO | P:pk_ship_plan_shipment_links_shipment F:plan_shipment_links_shipment_id_fkey U:plan_shipment_links_shipment_id_key | - |
| 3 | `command_receipt_id` | uuid | NO | F:plan_shipment_links_command_receipt_id_fkey | - |
| 4 | `created_at` | timestamp with time zone | NO | - | - |
| 5 | `link_status` | text | NO | C:ck_ship_plan_links_end_shape C:ck_ship_plan_links_status | - |
| 6 | `ended_at` | timestamp with time zone | YES | C:ck_ship_plan_links_end_shape | - |
| 7 | `ended_by_cancellation_id` | uuid | YES | C:ck_ship_plan_links_end_shape F:fk_ship_plan_links_ended_by | - |
| 8 | `plan_version` | bigint | YES | C:ck_ship_plan_links_plan_version | - |
| 9 | `plan_content_digest` | text | YES | C:ck_ship_plan_links_digest | - |
| 10 | `approval_epoch` | bigint | YES | C:ck_ship_plan_links_approval_epoch | - |
| 11 | `content_fingerprint` | text | YES | C:ck_ship_plan_links_fingerprint | - |

Constraints:
- `ck_ship_plan_links_approval_epoch` C: `CHECK (((approval_epoch IS NULL) OR (approval_epoch >= 0)))`
- `ck_ship_plan_links_digest` C: `CHECK (((plan_content_digest IS NULL) OR (plan_content_digest ~ '^sha256:[0-9a-f]{64}$'::text)))`
- `ck_ship_plan_links_end_shape` C: `CHECK ((((link_status = 'ACTIVE'::text) AND (ended_at IS NULL) AND (ended_by_cancellation_id IS NULL)) OR ((link_status = 'ENDED'::text) AND (ended_at IS NOT NULL) AND (ended_by_cancellation_id IS NOT NULL))))`
- `ck_ship_plan_links_fingerprint` C: `CHECK (((content_fingerprint IS NULL) OR (content_fingerprint ~ '^pgfp1:[0-9a-f]{64}$'::text)))`
- `ck_ship_plan_links_plan_version` C: `CHECK (((plan_version IS NULL) OR (plan_version >= 1)))`
- `ck_ship_plan_links_status` C: `CHECK ((link_status = ANY (ARRAY['ACTIVE'::text, 'ENDED'::text])))`
- `fk_ship_plan_links_ended_by` F: `FOREIGN KEY (ended_by_cancellation_id) REFERENCES ship_cancel.draft_cancellations(cancellation_id)`
- `plan_shipment_links_command_receipt_id_fkey` F: `FOREIGN KEY (command_receipt_id) REFERENCES outbox.command_receipts(receipt_id)`
- `plan_shipment_links_shipment_id_fkey` F: `FOREIGN KEY (shipment_id) REFERENCES core.shipments(shipment_id)`
- `plan_shipment_links_shipping_plan_id_fkey` F: `FOREIGN KEY (shipping_plan_id) REFERENCES ship.plan_input(shipping_plan_id)`

### `ship.reservation_source_lineage` (34 columns, 0 source-mapped, created by 0017_stock_source_bridge)

> Append-only. The raw source values, source row ids, snapshots and resolved eligibility facts behind each reservation, written by SHIP.DRAFT.FROM_APPROVED_PLAN.V1 before the reservation (the reservation trigger requires it). [NO_SOURCE_MAP: runtime system table written only by the server command over synthetic snapshots; no sheet source.]

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `shipment_line_id` | text | NO | P:reservation_source_lineage_pkey F:reservation_source_lineage_shipment_line_id_fkey | - |
| 2 | `shipping_plan_line_id` | text | NO | F:reservation_source_lineage_shipping_plan_line_id_fkey | - |
| 3 | `stock_pool_id` | text | NO | F:reservation_source_lineage_stock_pool_id_fkey | - |
| 4 | `requesting_company` | text | NO | - | - |
| 5 | `listing_snapshot_id` | text | NO | F:fk_ship_lineage_listing_row | - |
| 6 | `listing_source_row_id` | text | NO | F:fk_ship_lineage_listing_row | - |
| 7 | `marketplace_sku_id` | text | NO | - | - |
| 8 | `raw_inventory_condition` | text | YES | - | - |
| 9 | `resolved_condition` | text | NO | C:reservation_source_lineage_resolved_condition_check | - |
| 10 | `condition_status` | text | NO | C:reservation_source_lineage_condition_status_check | - |
| 11 | `warehouse_snapshot_id` | text | NO | F:fk_ship_lineage_warehouse_row | - |
| 12 | `warehouse_source_row_id` | text | NO | F:fk_ship_lineage_warehouse_row | - |
| 13 | `warehouse_id` | text | NO | - | - |
| 14 | `warehouse_company` | text | NO | - | - |
| 15 | `raw_is_factory_warehouse` | text | YES | - | - |
| 16 | `is_factory` | boolean | NO | - | - |
| 17 | `raw_warehouse_purpose` | text | YES | - | - |
| 18 | `resolved_purpose` | text | NO | C:reservation_source_lineage_resolved_purpose_check | - |
| 19 | `purpose_status` | text | NO | C:reservation_source_lineage_purpose_status_check | - |
| 20 | `physical_site_id` | text | YES | - | - |
| 21 | `stock_snapshot_id` | text | NO | F:fk_ship_lineage_stock_row | - |
| 22 | `stock_source_row_id` | text | NO | F:fk_ship_lineage_stock_row | - |
| 23 | `sku` | text | NO | - | - |
| 24 | `raw_stock_qty` | text | YES | - | - |
| 25 | `raw_reserved_qty` | text | YES | - | - |
| 26 | `ledger_reserved_qty` | bigint | NO | - | - |
| 27 | `bridged_qty` | bigint | NO | C:reservation_source_lineage_bridged_qty_check | - |
| 28 | `stock_view_digest` | text | NO | C:reservation_source_lineage_stock_view_digest_check | - |
| 29 | `command_receipt_id` | uuid | NO | F:reservation_source_lineage_command_receipt_id_fkey | - |
| 30 | `created_at` | timestamp with time zone | NO | - | - |
| 31 | `raw_is_active` | text | YES | - | - |
| 32 | `active_flag` | text | YES | C:ck_ship_lineage_active_flag | - |
| 33 | `raw_is_replenishment_enabled` | text | YES | - | - |
| 34 | `replenishment_flag` | text | YES | C:ck_ship_lineage_replenishment_flag | - |

Constraints:
- `ck_ship_lineage_active_flag` C: `CHECK (((active_flag IS NULL) OR (active_flag = 'TRUE'::text)))`
- `ck_ship_lineage_replenishment_flag` C: `CHECK (((replenishment_flag IS NULL) OR (replenishment_flag = ANY (ARRAY['TRUE'::text, 'FALSE'::text, 'UNKNOWN'::text]))))`
- `fk_ship_lineage_listing_row` F: `FOREIGN KEY (listing_snapshot_id, listing_source_row_id) REFERENCES ship.source_listing_rows(snapshot_id, source_row_id)`
- `fk_ship_lineage_stock_row` F: `FOREIGN KEY (stock_snapshot_id, stock_source_row_id) REFERENCES ship.source_stock_rows(snapshot_id, source_row_id)`
- `fk_ship_lineage_warehouse_row` F: `FOREIGN KEY (warehouse_snapshot_id, warehouse_source_row_id) REFERENCES ship.source_warehouse_rows(snapshot_id, source_row_id)`
- `reservation_source_lineage_bridged_qty_check` C: `CHECK ((bridged_qty >= 0))`
- `reservation_source_lineage_command_receipt_id_fkey` F: `FOREIGN KEY (command_receipt_id) REFERENCES outbox.command_receipts(receipt_id)`
- `reservation_source_lineage_condition_status_check` C: `CHECK ((condition_status = ANY (ARRAY['OK'::text, 'BLANK_DEFAULT'::text])))`
- `reservation_source_lineage_purpose_status_check` C: `CHECK ((purpose_status = ANY (ARRAY['OK'::text, 'BLANK_DEFAULT'::text])))`
- `reservation_source_lineage_resolved_condition_check` C: `CHECK ((resolved_condition = ANY (ARRAY['NEW'::text, 'LIKE_NEW'::text])))`
- `reservation_source_lineage_resolved_purpose_check` C: `CHECK ((resolved_purpose = ANY (ARRAY['GENERAL'::text, 'REFURBISH'::text])))`
- `reservation_source_lineage_shipment_line_id_fkey` F: `FOREIGN KEY (shipment_line_id) REFERENCES core.shipment_lines(shipment_line_id)`
- `reservation_source_lineage_shipping_plan_line_id_fkey` F: `FOREIGN KEY (shipping_plan_line_id) REFERENCES ship.plan_input_lines(shipping_plan_line_id)`
- `reservation_source_lineage_stock_pool_id_fkey` F: `FOREIGN KEY (stock_pool_id) REFERENCES ship.stock_pools(stock_pool_id)`
- `reservation_source_lineage_stock_view_digest_check` C: `CHECK ((stock_view_digest ~ '^sha256:[0-9a-f]{64}$'::text))`

### `ship.source_heads` (4 columns, 0 source-mapped, created by 0017_stock_source_bridge)

> Authoritative snapshot per synthetic source kind (forward only, never deleted). The shipment command holds these rows FOR SHARE until COMMIT, so a newer snapshot cannot be published under a running decision. [NO_SOURCE_MAP: runtime system table over synthetic snapshots; no sheet source.]

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `source_kind` | text | NO | F:fk_ship_source_heads_snapshot P:source_heads_pkey C:source_heads_source_kind_check | - |
| 2 | `snapshot_id` | text | NO | F:fk_ship_source_heads_snapshot | - |
| 3 | `snapshot_version` | bigint | NO | C:source_heads_snapshot_version_check | - |
| 4 | `sys_updated_at` | timestamp with time zone | NO | - | - |

Constraints:
- `fk_ship_source_heads_snapshot` F: `FOREIGN KEY (snapshot_id, source_kind) REFERENCES ship.source_snapshots(snapshot_id, source_kind)`
- `source_heads_snapshot_version_check` C: `CHECK ((snapshot_version >= 1))`
- `source_heads_source_kind_check` C: `CHECK ((source_kind = ANY (ARRAY['LISTING_MASTER'::text, 'WAREHOUSE_MASTER'::text, 'FACTORY_STOCK'::text, 'OVERSEAS_STOCK'::text])))`

### `ship.source_listing_rows` (5 columns, 0 source-mapped, created by 0017_stock_source_bridge)

> Synthetic Listing master rows of one snapshot (raw inventory_condition kept as read). [NO_SOURCE_MAP: SYNTHETIC rows only; the real marketplace_skus sheet is NOT read and NOT migrated.]

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `snapshot_id` | text | NO | P:source_listing_rows_pkey F:source_listing_rows_snapshot_id_fkey U:uq_ship_source_listing_rows_msku | - |
| 2 | `source_row_id` | text | NO | P:source_listing_rows_pkey C:source_listing_rows_source_row_id_check | - |
| 3 | `marketplace_sku_id` | text | NO | C:source_listing_rows_marketplace_sku_id_check U:uq_ship_source_listing_rows_msku | - |
| 4 | `sku` | text | NO | C:source_listing_rows_sku_check | - |
| 5 | `raw_inventory_condition` | text | YES | - | - |

Constraints:
- `source_listing_rows_marketplace_sku_id_check` C: `CHECK ((btrim(marketplace_sku_id) <> ''::text))`
- `source_listing_rows_pkey` P: `PRIMARY KEY (snapshot_id, source_row_id)`
- `source_listing_rows_sku_check` C: `CHECK ((btrim(sku) <> ''::text))`
- `source_listing_rows_snapshot_id_fkey` F: `FOREIGN KEY (snapshot_id) REFERENCES ship.source_snapshots(snapshot_id)`
- `source_listing_rows_source_row_id_check` C: `CHECK ((source_row_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'::text))`
- `uq_ship_source_listing_rows_msku` U: `UNIQUE (snapshot_id, marketplace_sku_id)`

### `ship.source_snapshots` (9 columns, 0 source-mapped, created by 0017_stock_source_bridge)

> One observation of one synthetic source (read status, version, observed_at, row count, digest computed by ship/src/stock_source.ts). Append-only. [NO_SOURCE_MAP: SYNTHETIC source observation only (sys_origin SYNTHETIC_TEST). The real Listing master (marketplace_skus), warehouses, factory_stock and overseas_inventory_snapshot sheets are NOT read and NOT migrated; their mapping is OPEN.]

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `snapshot_id` | text | NO | P:source_snapshots_pkey C:source_snapshots_snapshot_id_check U:uq_ship_source_snapshots_kind_id | - |
| 2 | `source_kind` | text | NO | C:source_snapshots_source_kind_check U:uq_ship_source_snapshots_kind_id U:uq_ship_source_snapshots_version | - |
| 3 | `snapshot_version` | bigint | NO | C:source_snapshots_snapshot_version_check U:uq_ship_source_snapshots_version | - |
| 4 | `observed_at` | timestamp with time zone | NO | - | - |
| 5 | `read_status` | text | NO | C:ck_ship_source_snapshots_not_ok_is_empty C:ck_ship_source_snapshots_ok_has_digest C:source_snapshots_read_status_check | - |
| 6 | `row_count` | bigint | NO | C:ck_ship_source_snapshots_not_ok_is_empty C:source_snapshots_row_count_check | - |
| 7 | `source_digest` | text | YES | C:ck_ship_source_snapshots_not_ok_is_empty C:ck_ship_source_snapshots_ok_has_digest C:source_snapshots_source_digest_check | - |
| 8 | `sys_origin` | text | NO | C:source_snapshots_sys_origin_check | - |
| 9 | `sys_created_at` | timestamp with time zone | NO | - | - |

Constraints:
- `ck_ship_source_snapshots_not_ok_is_empty` C: `CHECK (((read_status = 'OK'::text) OR ((row_count = 0) AND (source_digest IS NULL))))`
- `ck_ship_source_snapshots_ok_has_digest` C: `CHECK (((read_status <> 'OK'::text) OR (source_digest IS NOT NULL)))`
- `source_snapshots_read_status_check` C: `CHECK ((read_status = ANY (ARRAY['OK'::text, 'MISSING'::text, 'FAILED'::text, 'UNTRUSTED'::text])))`
- `source_snapshots_row_count_check` C: `CHECK ((row_count >= 0))`
- `source_snapshots_snapshot_id_check` C: `CHECK ((snapshot_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'::text))`
- `source_snapshots_snapshot_version_check` C: `CHECK ((snapshot_version >= 1))`
- `source_snapshots_source_digest_check` C: `CHECK (((source_digest IS NULL) OR (source_digest ~ '^sha256:[0-9a-f]{64}$'::text)))`
- `source_snapshots_source_kind_check` C: `CHECK ((source_kind = ANY (ARRAY['LISTING_MASTER'::text, 'WAREHOUSE_MASTER'::text, 'FACTORY_STOCK'::text, 'OVERSEAS_STOCK'::text])))`
- `source_snapshots_sys_origin_check` C: `CHECK ((sys_origin = 'SYNTHETIC_TEST'::text))`
- `uq_ship_source_snapshots_kind_id` U: `UNIQUE (snapshot_id, source_kind)`
- `uq_ship_source_snapshots_version` U: `UNIQUE (source_kind, snapshot_version)`

### `ship.source_stock_ledger_rows` (6 columns, 0 source-mapped, created by 0017_stock_source_bridge)

> Synthetic reserved-axis movement rows of one stock snapshot (the source reservation ledger the stored reserved cell must equal, 12_:1430-1511). [NO_SOURCE_MAP: SYNTHETIC rows only; the real factory_stock_movements / overseas_inventory_movements sheets are NOT read and NOT migrated.]

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `snapshot_id` | text | NO | P:source_stock_ledger_rows_pkey F:source_stock_ledger_rows_snapshot_id_fkey | - |
| 2 | `source_row_id` | text | NO | P:source_stock_ledger_rows_pkey C:source_stock_ledger_rows_source_row_id_check | - |
| 3 | `warehouse_id` | text | NO | C:source_stock_ledger_rows_warehouse_id_check | - |
| 4 | `sku` | text | NO | C:source_stock_ledger_rows_sku_check | - |
| 5 | `movement_type` | text | NO | - | - |
| 6 | `raw_qty` | text | YES | - | - |

Constraints:
- `source_stock_ledger_rows_pkey` P: `PRIMARY KEY (snapshot_id, source_row_id)`
- `source_stock_ledger_rows_sku_check` C: `CHECK ((btrim(sku) <> ''::text))`
- `source_stock_ledger_rows_snapshot_id_fkey` F: `FOREIGN KEY (snapshot_id) REFERENCES ship.source_snapshots(snapshot_id)`
- `source_stock_ledger_rows_source_row_id_check` C: `CHECK ((source_row_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'::text))`
- `source_stock_ledger_rows_warehouse_id_check` C: `CHECK ((btrim(warehouse_id) <> ''::text))`

### `ship.source_stock_rows` (6 columns, 0 source-mapped, created by 0017_stock_source_bridge)

> Synthetic stock balance rows of one snapshot (raw text values as read; strict integers or UNKNOWN). [NO_SOURCE_MAP: SYNTHETIC rows only; the real factory_stock / overseas_inventory_snapshot sheets are NOT read and NOT migrated.]

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `snapshot_id` | text | NO | P:source_stock_rows_pkey F:source_stock_rows_snapshot_id_fkey U:uq_ship_source_stock_rows_key | - |
| 2 | `source_row_id` | text | NO | P:source_stock_rows_pkey C:source_stock_rows_source_row_id_check | - |
| 3 | `warehouse_id` | text | NO | C:source_stock_rows_warehouse_id_check U:uq_ship_source_stock_rows_key | - |
| 4 | `sku` | text | NO | C:source_stock_rows_sku_check U:uq_ship_source_stock_rows_key | - |
| 5 | `raw_stock_qty` | text | YES | - | - |
| 6 | `raw_reserved_qty` | text | YES | - | - |

Constraints:
- `source_stock_rows_pkey` P: `PRIMARY KEY (snapshot_id, source_row_id)`
- `source_stock_rows_sku_check` C: `CHECK ((btrim(sku) <> ''::text))`
- `source_stock_rows_snapshot_id_fkey` F: `FOREIGN KEY (snapshot_id) REFERENCES ship.source_snapshots(snapshot_id)`
- `source_stock_rows_source_row_id_check` C: `CHECK ((source_row_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'::text))`
- `source_stock_rows_warehouse_id_check` C: `CHECK ((btrim(warehouse_id) <> ''::text))`
- `uq_ship_source_stock_rows_key` U: `UNIQUE (snapshot_id, warehouse_id, sku)`

### `ship.source_warehouse_rows` (9 columns, 0 source-mapped, created by 0017_stock_source_bridge)

> Synthetic warehouse master rows of one snapshot (company, factory flag, purpose, physical site kept as read). [NO_SOURCE_MAP: SYNTHETIC rows only; the real warehouses sheet is NOT read and NOT migrated.]

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `snapshot_id` | text | NO | P:source_warehouse_rows_pkey F:source_warehouse_rows_snapshot_id_fkey U:uq_ship_source_warehouse_rows_wh | - |
| 2 | `source_row_id` | text | NO | P:source_warehouse_rows_pkey C:source_warehouse_rows_source_row_id_check | - |
| 3 | `warehouse_id` | text | NO | C:source_warehouse_rows_warehouse_id_check U:uq_ship_source_warehouse_rows_wh | - |
| 4 | `raw_company` | text | YES | - | - |
| 5 | `raw_is_factory_warehouse` | text | YES | - | - |
| 6 | `raw_warehouse_purpose` | text | YES | - | - |
| 7 | `physical_site_id` | text | YES | - | - |
| 8 | `raw_is_active` | text | YES | - | - |
| 9 | `raw_is_replenishment_enabled` | text | YES | - | - |

Constraints:
- `source_warehouse_rows_pkey` P: `PRIMARY KEY (snapshot_id, source_row_id)`
- `source_warehouse_rows_snapshot_id_fkey` F: `FOREIGN KEY (snapshot_id) REFERENCES ship.source_snapshots(snapshot_id)`
- `source_warehouse_rows_source_row_id_check` C: `CHECK ((source_row_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'::text))`
- `source_warehouse_rows_warehouse_id_check` C: `CHECK ((btrim(warehouse_id) <> ''::text))`
- `uq_ship_source_warehouse_rows_wh` U: `UNIQUE (snapshot_id, warehouse_id)`

### `ship.stock_pools` (12 columns, 0 source-mapped, created by 0014_ship_draft_slice)

> CANDIDATE authoritative stock pool (synthetic). Key (warehouse_id, sku) since 0017 (Owner 22 §0.6 / §0.8 / §0.13; RC-5). on_hand_qty = the quantity bridged from the source (factory: fac_current_stock - fac_reserved_stock; overseas: wh_available_stock); reserved_qty moves only through ship.stock_reservations. stock_owner_company is an attribute and must equal the warehouse master company. inventory_condition is NOT a stock dimension (0017 CHECK, legacy 0014 column). [NO_SOURCE_MAP: SYNTHETIC fixture input (identity, on_hand_qty, stock_owner_company) plus command-maintained runtime columns (reserved_qty, pool_version). The mapping to the real factory_stock / overseas_inventory_snapshot sheets is OPEN and NOT migrated.]

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `stock_pool_id` | text | NO | P:stock_pools_pkey C:stock_pools_stock_pool_id_check | - |
| 2 | `stock_domain` | text | NO | C:stock_pools_stock_domain_check | - |
| 3 | `site_id` | text | YES | - | - |
| 4 | `warehouse_id` | text | NO | C:stock_pools_warehouse_id_check U:uq_ship_stock_pools_wh_sku | - |
| 5 | `sku` | text | NO | C:stock_pools_sku_check U:uq_ship_stock_pools_wh_sku | - |
| 6 | `inventory_condition` | text | NO | C:ck_ship_stock_pools_condition_not_a_key C:stock_pools_inventory_condition_check | - |
| 7 | `stock_owner_company` | text | NO | C:stock_pools_stock_owner_company_check | - |
| 8 | `on_hand_qty` | bigint | YES | C:ck_ship_stock_pools_no_over_reservation C:stock_pools_on_hand_qty_check | - |
| 9 | `reserved_qty` | bigint | NO | C:ck_ship_stock_pools_no_over_reservation C:stock_pools_reserved_qty_check | - |
| 10 | `pool_version` | bigint | NO | C:stock_pools_pool_version_check | - |
| 11 | `sys_origin` | text | NO | C:stock_pools_sys_origin_check | - |
| 12 | `sys_updated_at` | timestamp with time zone | NO | - | - |

Constraints:
- `ck_ship_stock_pools_condition_not_a_key` C: `CHECK ((inventory_condition = 'NOT_A_STOCK_DIMENSION'::text)) NOT VALID`
- `ck_ship_stock_pools_no_over_reservation` C: `CHECK (((on_hand_qty IS NULL) OR (reserved_qty <= on_hand_qty)))`
- `stock_pools_inventory_condition_check` C: `CHECK ((btrim(inventory_condition) <> ''::text))`
- `stock_pools_on_hand_qty_check` C: `CHECK (((on_hand_qty IS NULL) OR (on_hand_qty >= 0)))`
- `stock_pools_pool_version_check` C: `CHECK ((pool_version >= 1))`
- `stock_pools_reserved_qty_check` C: `CHECK ((reserved_qty >= 0))`
- `stock_pools_sku_check` C: `CHECK ((btrim(sku) <> ''::text))`
- `stock_pools_stock_domain_check` C: `CHECK ((stock_domain = ANY (ARRAY['FACTORY'::text, 'OVERSEAS'::text])))`
- `stock_pools_stock_owner_company_check` C: `CHECK ((btrim(stock_owner_company) <> ''::text))`
- `stock_pools_stock_pool_id_check` C: `CHECK ((stock_pool_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'::text))`
- `stock_pools_sys_origin_check` C: `CHECK ((sys_origin = 'SYNTHETIC_TEST'::text))`
- `stock_pools_warehouse_id_check` C: `CHECK ((btrim(warehouse_id) <> ''::text))`
- `uq_ship_stock_pools_wh_sku` U: `UNIQUE (warehouse_id, sku)`

### `ship.stock_reservations` (15 columns, 0 source-mapped, created by 0014_ship_draft_slice)

> Append-only stock reservations written by SHIP.DRAFT.FROM_APPROVED_PLAN.V1. [NO_SOURCE_MAP: runtime system table written only by the server command; no sheet source (GS reservations live as factory_stock_movements / overseas_inventory_movements rows, not migrated here).]

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `reservation_id` | uuid | NO | P:stock_reservations_pkey | - |
| 2 | `shipment_id` | text | NO | F:stock_reservations_shipment_id_fkey U:uq_ship_reservations_plan_line_shipment | - |
| 3 | `shipment_line_id` | text | NO | F:stock_reservations_shipment_line_id_fkey U:stock_reservations_shipment_line_id_key | - |
| 4 | `shipping_plan_id` | text | NO | F:stock_reservations_shipping_plan_id_fkey | - |
| 5 | `shipping_plan_line_id` | text | NO | F:stock_reservations_shipping_plan_line_id_fkey U:uq_ship_reservations_plan_line_shipment | - |
| 6 | `stock_pool_id` | text | NO | F:stock_reservations_stock_pool_id_fkey | - |
| 7 | `requesting_company` | text | NO | - | - |
| 8 | `stock_owner_company` | text | NO | - | - |
| 9 | `site_id` | text | YES | - | - |
| 10 | `warehouse_id` | text | NO | - | - |
| 11 | `sku` | text | NO | - | - |
| 12 | `inventory_condition` | text | NO | - | - |
| 13 | `qty` | bigint | NO | C:stock_reservations_qty_check | - |
| 14 | `command_receipt_id` | uuid | NO | F:stock_reservations_command_receipt_id_fkey | - |
| 15 | `created_at` | timestamp with time zone | NO | - | - |

Constraints:
- `stock_reservations_command_receipt_id_fkey` F: `FOREIGN KEY (command_receipt_id) REFERENCES outbox.command_receipts(receipt_id)`
- `stock_reservations_qty_check` C: `CHECK ((qty > 0))`
- `stock_reservations_shipment_id_fkey` F: `FOREIGN KEY (shipment_id) REFERENCES core.shipments(shipment_id)`
- `stock_reservations_shipment_line_id_fkey` F: `FOREIGN KEY (shipment_line_id) REFERENCES core.shipment_lines(shipment_line_id)`
- `stock_reservations_shipping_plan_id_fkey` F: `FOREIGN KEY (shipping_plan_id) REFERENCES ship.plan_input(shipping_plan_id)`
- `stock_reservations_shipping_plan_line_id_fkey` F: `FOREIGN KEY (shipping_plan_line_id) REFERENCES ship.plan_input_lines(shipping_plan_line_id)`
- `stock_reservations_stock_pool_id_fkey` F: `FOREIGN KEY (stock_pool_id) REFERENCES ship.stock_pools(stock_pool_id)`
- `uq_ship_reservations_plan_line_shipment` U: `UNIQUE (shipping_plan_line_id, shipment_id)`

## Schema `ship_approval` (business)

### `ship_approval.plan_approvals` (9 columns, 0 source-mapped, created by 0022_ship_plan_approval_epoch)

> One row per approval epoch of a synthetic plan (ship.plan_input), written only by the 0022 trigger: the plan_version and the DB content fingerprint the approval covers. Append-only. [NO_SOURCE_MAP: runtime system table derived from the fixture-fed synthetic plan input; the real shipping_plans approval columns are NOT read and NOT migrated.]

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `shipping_plan_id` | text | NO | P:plan_approvals_pkey C:plan_approvals_shipping_plan_id_check | - |
| 2 | `approval_epoch` | bigint | NO | C:ck_ship_approval_origin_shape C:plan_approvals_approval_epoch_check P:plan_approvals_pkey | - |
| 3 | `plan_version` | bigint | NO | C:plan_approvals_plan_version_check | - |
| 4 | `content_fingerprint` | text | YES | C:ck_ship_approval_origin_shape C:plan_approvals_content_fingerprint_check | - |
| 5 | `approval_origin` | text | NO | C:ck_ship_approval_origin_shape C:plan_approvals_approval_origin_check | - |
| 6 | `prior_status` | text | YES | - | - |
| 7 | `approved_by` | text | YES | - | - |
| 8 | `approved_at` | text | YES | - | - |
| 9 | `recorded_at` | timestamp with time zone | NO | - | - |

Constraints:
- `ck_ship_approval_origin_shape` C: `CHECK ((((approval_origin = 'INSERTED_APPROVED'::text) AND (content_fingerprint IS NULL) AND (approval_epoch = 1)) OR ((approval_origin = 'APPROVAL_TRANSITION'::text) AND (content_fingerprint IS NOT NULL))))`
- `plan_approvals_approval_epoch_check` C: `CHECK ((approval_epoch >= 1))`
- `plan_approvals_approval_origin_check` C: `CHECK ((approval_origin = ANY (ARRAY['INSERTED_APPROVED'::text, 'APPROVAL_TRANSITION'::text])))`
- `plan_approvals_content_fingerprint_check` C: `CHECK (((content_fingerprint IS NULL) OR (content_fingerprint ~ '^pgfp1:[0-9a-f]{64}$'::text)))`
- `plan_approvals_pkey` P: `PRIMARY KEY (shipping_plan_id, approval_epoch)`
- `plan_approvals_plan_version_check` C: `CHECK ((plan_version >= 1))`
- `plan_approvals_shipping_plan_id_check` C: `CHECK ((btrim(shipping_plan_id) <> ''::text))`

## Schema `ship_approve` (business)

### `ship_approve.approval_commands` (11 columns, 0 source-mapped, created by 0025_ship_plan_approve_command)

> One row per plan approval epoch produced by the SHIP.PLAN.APPROVE.V1 command (synthetic principal + synthetic default-deny policy); an epoch without a row is a fixture / source status change and is never a trusted approval. Append-only. [NO_SOURCE_MAP: runtime system table written only by the server command; the real shipping_plans approved_by / approved_at cells are NOT read and NOT migrated.]

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `shipping_plan_id` | text | NO | P:approval_commands_pkey C:approval_commands_shipping_plan_id_check | - |
| 2 | `approval_epoch` | bigint | NO | C:approval_commands_approval_epoch_check P:approval_commands_pkey | - |
| 3 | `plan_version` | bigint | NO | C:approval_commands_plan_version_check | - |
| 4 | `plan_content_digest` | text | NO | C:approval_commands_plan_content_digest_check | - |
| 5 | `content_fingerprint` | text | NO | C:approval_commands_content_fingerprint_check | - |
| 6 | `prior_status` | text | NO | C:approval_commands_prior_status_check | - |
| 7 | `approved_by` | text | NO | C:approval_commands_approved_by_check | - |
| 8 | `rule_id` | text | NO | C:approval_commands_rule_id_check | - |
| 9 | `authority` | text | NO | C:approval_commands_authority_check | - |
| 10 | `command_receipt_id` | uuid | NO | F:approval_commands_command_receipt_id_fkey U:approval_commands_command_receipt_id_key | - |
| 11 | `recorded_at` | timestamp with time zone | NO | - | - |

Constraints:
- `approval_commands_approval_epoch_check` C: `CHECK ((approval_epoch >= 1))`
- `approval_commands_approved_by_check` C: `CHECK ((approved_by ~ '^SYN-[A-Za-z0-9._-]{1,64}$'::text))`
- `approval_commands_authority_check` C: `CHECK ((authority = 'SYNTHETIC_NOT_FORMAL_AUTHORIZATION'::text))`
- `approval_commands_command_receipt_id_fkey` F: `FOREIGN KEY (command_receipt_id) REFERENCES outbox.command_receipts(receipt_id)`
- `approval_commands_content_fingerprint_check` C: `CHECK ((content_fingerprint ~ '^pgfp1:[0-9a-f]{64}$'::text))`
- `approval_commands_pkey` P: `PRIMARY KEY (shipping_plan_id, approval_epoch)`
- `approval_commands_plan_content_digest_check` C: `CHECK ((plan_content_digest ~ '^sha256:[0-9a-f]{64}$'::text))`
- `approval_commands_plan_version_check` C: `CHECK ((plan_version >= 1))`
- `approval_commands_prior_status_check` C: `CHECK ((prior_status = 'pending_approval'::text))`
- `approval_commands_rule_id_check` C: `CHECK ((btrim(rule_id) <> ''::text))`
- `approval_commands_shipping_plan_id_check` C: `CHECK ((btrim(shipping_plan_id) <> ''::text))`

## Schema `ship_cancel` (business)

### `ship_cancel.draft_cancellations` (16 columns, 0 source-mapped, created by 0020_cancel_release_candidate)

> CANDIDATE (Owner P0 cancel / release / re-create OPEN; no mode is a default). One row per Shipment Draft cancelled by the SHIP.DRAFT.CANCEL.CANDIDATE.V1 command, with the candidate mode the caller named explicitly. plan_disposition is a recorded candidate fact only: ship.plan_input is fixture-fed and never written. Append-only. [NO_SOURCE_MAP: runtime system table written only by the server candidate command; no sheet source (GS keeps cancel facts as shipments.status / cancelled_by / cancelled_at / cancel_reason cells and plan cells, not migrated here).]

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `cancellation_id` | uuid | NO | P:draft_cancellations_pkey | - |
| 2 | `shipment_id` | text | NO | F:draft_cancellations_shipment_id_fkey U:draft_cancellations_shipment_id_key | - |
| 3 | `shipping_plan_id` | text | NO | C:draft_cancellations_shipping_plan_id_check | - |
| 4 | `candidate_mode` | text | NO | C:ck_ship_cancel_1a_only C:ck_ship_cancel_mode_shape C:draft_cancellations_candidate_mode_check | - |
| 5 | `plan_disposition` | text | NO | C:ck_ship_cancel_mode_shape C:draft_cancellations_plan_disposition_check | - |
| 6 | `release_path` | text | NO | C:ck_ship_cancel_mode_shape C:draft_cancellations_release_path_check | - |
| 7 | `prior_status` | text | NO | - | - |
| 8 | `prior_row_version` | bigint | NO | C:draft_cancellations_prior_row_version_check | - |
| 9 | `requesting_company` | text | NO | C:draft_cancellations_requesting_company_check | - |
| 10 | `reservation_count` | integer | NO | C:draft_cancellations_reservation_count_check | - |
| 11 | `reserved_qty_total` | bigint | NO | C:draft_cancellations_reserved_qty_total_check | - |
| 12 | `cancel_reason` | text | YES | C:draft_cancellations_cancel_reason_check | - |
| 13 | `cancelled_by` | text | NO | C:draft_cancellations_cancelled_by_check | - |
| 14 | `command_receipt_id` | uuid | NO | F:draft_cancellations_command_receipt_id_fkey | - |
| 15 | `created_at` | timestamp with time zone | NO | - | - |
| 16 | `owner_decision` | text | YES | C:ck_ship_cancel_1a_only C:ck_ship_cancel_owner_decision | - |

Constraints:
- `ck_ship_cancel_1a_only` C: `CHECK (((COALESCE(owner_decision, ''::text) = 'OD-20261218-01'::text) AND (candidate_mode = 'RELEASE_AND_REOPEN'::text))) NOT VALID`
- `ck_ship_cancel_mode_shape` C: `CHECK ((((candidate_mode = 'RELEASE_AND_REOPEN'::text) AND (plan_disposition = 'REOPENED_FOR_NEW_DRAFT'::text) AND (release_path = 'RELEASED_WITH_CANCEL'::text)) OR ((candidate_mode = 'CLOSE_AND_HOLD'::text) AND (plan_disposition = 'CLOSED_NO_NEW_DRAFT'::text) AND (release_path = 'HELD_FOR_NAMED_RELEASE'::text)) OR ((candidate_mode = 'RELEASE_AND_REAPPROVE'::text) AND (plan_disposition = 'RETURNED_TO_PENDING_APPROVAL'::text) AND (release_path = 'RELEASED_WITH_CANCEL'::text))))`
- `ck_ship_cancel_owner_decision` C: `CHECK (((owner_decision IS NULL) OR (owner_decision = 'OD-20261218-01'::text)))`
- `draft_cancellations_cancel_reason_check` C: `CHECK (((cancel_reason IS NULL) OR (length(cancel_reason) <= 200)))`
- `draft_cancellations_cancelled_by_check` C: `CHECK ((btrim(cancelled_by) <> ''::text))`
- `draft_cancellations_candidate_mode_check` C: `CHECK ((candidate_mode = ANY (ARRAY['RELEASE_AND_REOPEN'::text, 'CLOSE_AND_HOLD'::text, 'RELEASE_AND_REAPPROVE'::text])))`
- `draft_cancellations_command_receipt_id_fkey` F: `FOREIGN KEY (command_receipt_id) REFERENCES outbox.command_receipts(receipt_id)`
- `draft_cancellations_plan_disposition_check` C: `CHECK ((plan_disposition = ANY (ARRAY['REOPENED_FOR_NEW_DRAFT'::text, 'CLOSED_NO_NEW_DRAFT'::text, 'RETURNED_TO_PENDING_APPROVAL'::text])))`
- `draft_cancellations_prior_row_version_check` C: `CHECK ((prior_row_version >= 1))`
- `draft_cancellations_release_path_check` C: `CHECK ((release_path = ANY (ARRAY['RELEASED_WITH_CANCEL'::text, 'HELD_FOR_NAMED_RELEASE'::text])))`
- `draft_cancellations_requesting_company_check` C: `CHECK ((btrim(requesting_company) <> ''::text))`
- `draft_cancellations_reservation_count_check` C: `CHECK ((reservation_count >= 1))`
- `draft_cancellations_reserved_qty_total_check` C: `CHECK ((reserved_qty_total >= 1))`
- `draft_cancellations_shipment_id_fkey` F: `FOREIGN KEY (shipment_id) REFERENCES core.shipments(shipment_id)`
- `draft_cancellations_shipping_plan_id_check` C: `CHECK ((btrim(shipping_plan_id) <> ''::text))`

### `ship_cancel.reservation_releases` (20 columns, 0 source-mapped, created by 0020_cancel_release_candidate)

> CANDIDATE append-only release movement (Owner P0 OPEN). One row per fully released ship.stock_reservations row; keeps requesting company and stock-owning company apart (22 §0.6); the insert trigger re-checks every copied field against the reservation and moves the pool reserved quantity down. [NO_SOURCE_MAP: runtime system table written only by the server candidate commands; no sheet source (GS writes reservation_release rows to factory_stock_movements / overseas_inventory_movements, 21_:497-519, 12_:1571-1582; not migrated here).]

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `release_id` | uuid | NO | P:reservation_releases_pkey | - |
| 2 | `reservation_id` | uuid | NO | U:reservation_releases_reservation_id_key | - |
| 3 | `cancellation_id` | uuid | NO | F:reservation_releases_cancellation_id_fkey | - |
| 4 | `release_kind` | text | NO | C:ck_ship_cancel_release_with_cancel_only C:reservation_releases_release_kind_check | - |
| 5 | `shipment_id` | text | NO | - | - |
| 6 | `shipment_line_id` | text | NO | - | - |
| 7 | `shipping_plan_id` | text | NO | - | - |
| 8 | `shipping_plan_line_id` | text | NO | - | - |
| 9 | `stock_pool_id` | text | NO | - | - |
| 10 | `requesting_company` | text | NO | - | - |
| 11 | `stock_owner_company` | text | NO | - | - |
| 12 | `warehouse_id` | text | NO | - | - |
| 13 | `sku` | text | NO | - | - |
| 14 | `qty` | bigint | NO | C:ck_ship_cancel_release_pool_moved C:reservation_releases_qty_check | - |
| 15 | `pool_reserved_before` | bigint | YES | C:ck_ship_cancel_release_pool_moved | - |
| 16 | `pool_reserved_after` | bigint | YES | C:ck_ship_cancel_release_pool_moved | - |
| 17 | `pool_version_before` | bigint | YES | C:ck_ship_cancel_release_pool_moved | - |
| 18 | `pool_version_after` | bigint | YES | C:ck_ship_cancel_release_pool_moved | - |
| 19 | `command_receipt_id` | uuid | NO | F:reservation_releases_command_receipt_id_fkey | - |
| 20 | `created_at` | timestamp with time zone | NO | - | - |

Constraints:
- `ck_ship_cancel_release_pool_moved` C: `CHECK (((pool_reserved_after = (pool_reserved_before - qty)) AND (pool_reserved_after >= 0) AND (pool_version_after = (pool_version_before + 1))))`
- `ck_ship_cancel_release_with_cancel_only` C: `CHECK ((release_kind = 'WITH_CANCEL'::text)) NOT VALID`
- `reservation_releases_cancellation_id_fkey` F: `FOREIGN KEY (cancellation_id) REFERENCES ship_cancel.draft_cancellations(cancellation_id)`
- `reservation_releases_command_receipt_id_fkey` F: `FOREIGN KEY (command_receipt_id) REFERENCES outbox.command_receipts(receipt_id)`
- `reservation_releases_qty_check` C: `CHECK ((qty > 0))`
- `reservation_releases_release_kind_check` C: `CHECK ((release_kind = ANY (ARRAY['WITH_CANCEL'::text, 'NAMED_RELEASE'::text])))`

## Schema `ship_confirm` (business)

### `ship_confirm.reservation_consumptions` (21 columns, 0 source-mapped, created by 0026_ship_confirm_dispatch)

> Stock movement SHIPMENT_OUT: one row per fully consumed ship.stock_reservations row at Confirm; the insert trigger moves the pool on_hand and reserved down together. Append-only. [NO_SOURCE_MAP: runtime system table written only by the server command; GS writes shipment_out rows to factory_stock_movements / consumes overseas_inventory_movements reservations (22_:627-664), not migrated here.]

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `consumption_id` | uuid | NO | P:reservation_consumptions_pkey | - |
| 2 | `reservation_id` | uuid | NO | U:reservation_consumptions_reservation_id_key | - |
| 3 | `confirmation_id` | uuid | NO | F:reservation_consumptions_confirmation_id_fkey | - |
| 4 | `movement_type` | text | NO | C:reservation_consumptions_movement_type_check | - |
| 5 | `shipment_id` | text | NO | - | - |
| 6 | `shipment_line_id` | text | NO | - | - |
| 7 | `shipping_plan_line_id` | text | NO | - | - |
| 8 | `stock_pool_id` | text | NO | - | - |
| 9 | `requesting_company` | text | NO | - | - |
| 10 | `stock_owner_company` | text | NO | - | - |
| 11 | `warehouse_id` | text | NO | - | - |
| 12 | `sku` | text | NO | - | - |
| 13 | `qty` | bigint | NO | C:ck_ship_confirm_consumption_moved C:reservation_consumptions_qty_check | - |
| 14 | `on_hand_before` | bigint | YES | C:ck_ship_confirm_consumption_moved | - |
| 15 | `on_hand_after` | bigint | YES | C:ck_ship_confirm_consumption_moved | - |
| 16 | `reserved_before` | bigint | YES | C:ck_ship_confirm_consumption_moved | - |
| 17 | `reserved_after` | bigint | YES | C:ck_ship_confirm_consumption_moved | - |
| 18 | `pool_version_before` | bigint | YES | C:ck_ship_confirm_consumption_moved | - |
| 19 | `pool_version_after` | bigint | YES | C:ck_ship_confirm_consumption_moved | - |
| 20 | `command_receipt_id` | uuid | NO | F:reservation_consumptions_command_receipt_id_fkey | - |
| 21 | `created_at` | timestamp with time zone | NO | - | - |

Constraints:
- `ck_ship_confirm_consumption_moved` C: `CHECK (((on_hand_after = (on_hand_before - qty)) AND (reserved_after = (reserved_before - qty)) AND (on_hand_after >= 0) AND (reserved_after >= 0) AND (pool_version_after = (pool_version_before + 1))))`
- `reservation_consumptions_command_receipt_id_fkey` F: `FOREIGN KEY (command_receipt_id) REFERENCES outbox.command_receipts(receipt_id)`
- `reservation_consumptions_confirmation_id_fkey` F: `FOREIGN KEY (confirmation_id) REFERENCES ship_confirm.shipment_confirmations(confirmation_id)`
- `reservation_consumptions_movement_type_check` C: `CHECK ((movement_type = 'SHIPMENT_OUT'::text))`
- `reservation_consumptions_qty_check` C: `CHECK ((qty > 0))`

### `ship_confirm.shipment_confirmations` (14 columns, 0 source-mapped, created by 0026_ship_confirm_dispatch)

> One row per shipment confirmed by SHIP.SHIPMENT.CONFIRM.V1 (GS Confirm = dispatch transition ready_to_ship -> shipped). Append-only. [NO_SOURCE_MAP: runtime system table written only by the server command; GS keeps this as shipments.status / shipped_at plus shipment_events rows, not migrated here.]

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `confirmation_id` | uuid | NO | P:shipment_confirmations_pkey | - |
| 2 | `shipment_id` | text | NO | U:shipment_confirmations_shipment_id_key | - |
| 3 | `shipping_plan_id` | text | NO | - | - |
| 4 | `prior_status` | text | NO | C:shipment_confirmations_prior_status_check | - |
| 5 | `prior_row_version` | bigint | NO | C:shipment_confirmations_prior_row_version_check | - |
| 6 | `new_status` | text | NO | C:shipment_confirmations_new_status_check | - |
| 7 | `approval_epoch` | bigint | NO | C:shipment_confirmations_approval_epoch_check | - |
| 8 | `approval_receipt_id` | uuid | NO | - | - |
| 9 | `line_count` | bigint | NO | C:shipment_confirmations_line_count_check | - |
| 10 | `qty_total` | bigint | NO | C:shipment_confirmations_qty_total_check | - |
| 11 | `confirmed_by` | text | NO | C:shipment_confirmations_confirmed_by_check | - |
| 12 | `rule_id` | text | NO | C:shipment_confirmations_rule_id_check | - |
| 13 | `command_receipt_id` | uuid | NO | F:shipment_confirmations_command_receipt_id_fkey U:shipment_confirmations_command_receipt_id_key | - |
| 14 | `created_at` | timestamp with time zone | NO | - | - |

Constraints:
- `shipment_confirmations_approval_epoch_check` C: `CHECK ((approval_epoch >= 1))`
- `shipment_confirmations_command_receipt_id_fkey` F: `FOREIGN KEY (command_receipt_id) REFERENCES outbox.command_receipts(receipt_id)`
- `shipment_confirmations_confirmed_by_check` C: `CHECK ((confirmed_by ~ '^SYN-[A-Za-z0-9._-]{1,64}$'::text))`
- `shipment_confirmations_line_count_check` C: `CHECK ((line_count >= 1))`
- `shipment_confirmations_new_status_check` C: `CHECK ((new_status = 'shipped'::text))`
- `shipment_confirmations_prior_row_version_check` C: `CHECK ((prior_row_version >= 1))`
- `shipment_confirmations_prior_status_check` C: `CHECK ((prior_status = 'ready_to_ship'::text))`
- `shipment_confirmations_qty_total_check` C: `CHECK ((qty_total >= 1))`
- `shipment_confirmations_rule_id_check` C: `CHECK ((btrim(rule_id) <> ''::text))`

## Schema `ship_ready_cancel` (business)

### `ship_ready_cancel.external_op_facts` (11 columns, 0 source-mapped, created by 0029_ship_ready_cancel)

> External logistics work observations per shipment (D-U22), recorded by SHIP.SHIPMENT.EXTERNAL_OPS_FACT.V1 from the injected trusted adapter only (synthetic SYN-EXTOPS-* sources only; no real adapter exists). fact_seq = Server version; STARTED is terminal. Append-only. [NO_SOURCE_MAP: runtime system table written only by the server command; GS has no external-ops fact (12_ lets any pre-dispatch status be cancelled, 12_:1759), not migrated.]

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `fact_id` | uuid | NO | P:external_op_facts_pkey | - |
| 2 | `shipment_id` | text | NO | F:external_op_facts_shipment_id_fkey U:uq_ship_ready_cancel_fact_seq U:uq_ship_ready_cancel_fact_source_version | - |
| 3 | `fact_seq` | bigint | NO | C:external_op_facts_fact_seq_check U:uq_ship_ready_cancel_fact_seq | - |
| 4 | `op_state` | text | NO | C:external_op_facts_op_state_check | - |
| 5 | `source_id` | text | NO | C:external_op_facts_source_id_check U:uq_ship_ready_cancel_fact_source_version | - |
| 6 | `source_version` | bigint | NO | C:external_op_facts_source_version_check U:uq_ship_ready_cancel_fact_source_version | - |
| 7 | `source_ref` | text | YES | C:external_op_facts_source_ref_check | - |
| 8 | `observed_at` | timestamp with time zone | NO | - | - |
| 9 | `recorded_by` | text | NO | C:external_op_facts_recorded_by_check | - |
| 10 | `command_receipt_id` | uuid | NO | F:external_op_facts_command_receipt_id_fkey U:external_op_facts_command_receipt_id_key | - |
| 11 | `created_at` | timestamp with time zone | NO | - | - |

Constraints:
- `external_op_facts_command_receipt_id_fkey` F: `FOREIGN KEY (command_receipt_id) REFERENCES outbox.command_receipts(receipt_id)`
- `external_op_facts_fact_seq_check` C: `CHECK ((fact_seq >= 1))`
- `external_op_facts_op_state_check` C: `CHECK ((op_state = ANY (ARRAY['NOT_STARTED'::text, 'STARTED'::text])))`
- `external_op_facts_recorded_by_check` C: `CHECK ((recorded_by ~ '^SYN-[A-Za-z0-9._-]{1,64}$'::text))`
- `external_op_facts_shipment_id_fkey` F: `FOREIGN KEY (shipment_id) REFERENCES core.shipments(shipment_id)`
- `external_op_facts_source_id_check` C: `CHECK ((source_id ~ '^SYN-EXTOPS-[A-Za-z0-9._-]{1,48}$'::text))`
- `external_op_facts_source_ref_check` C: `CHECK (((source_ref IS NULL) OR (source_ref ~ '^SYN-[A-Za-z0-9._:-]{1,96}$'::text)))`
- `external_op_facts_source_version_check` C: `CHECK ((source_version >= 1))`
- `uq_ship_ready_cancel_fact_seq` U: `UNIQUE (shipment_id, fact_seq)`
- `uq_ship_ready_cancel_fact_source_version` U: `UNIQUE (shipment_id, source_id, source_version)`

### `ship_ready_cancel.ready_cancel_evidence` (11 columns, 0 source-mapped, created by 0029_ship_ready_cancel)

> One row per ready_to_ship cancellation (D-U22): the external-ops NOT_STARTED fact (latest, fresh, Server version) the cancel relied on. Append-only. [NO_SOURCE_MAP: runtime system table written only by the server command; GS keeps no such evidence (12_:1759), not migrated.]

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `cancellation_id` | uuid | NO | F:ready_cancel_evidence_cancellation_id_fkey P:ready_cancel_evidence_pkey | - |
| 2 | `shipment_id` | text | NO | U:ready_cancel_evidence_shipment_id_key | - |
| 3 | `fact_id` | uuid | NO | F:ready_cancel_evidence_fact_id_fkey U:ready_cancel_evidence_fact_id_key | - |
| 4 | `fact_seq` | bigint | NO | C:ready_cancel_evidence_fact_seq_check | - |
| 5 | `source_id` | text | NO | - | - |
| 6 | `source_version` | bigint | NO | C:ready_cancel_evidence_source_version_check | - |
| 7 | `max_evidence_age_ms` | bigint | NO | C:ck_ship_ready_cancel_evidence_fresh C:ready_cancel_evidence_max_evidence_age_ms_check | - |
| 8 | `evidence_age_ms` | bigint | NO | C:ck_ship_ready_cancel_evidence_fresh C:ready_cancel_evidence_evidence_age_ms_check | - |
| 9 | `owner_decision` | text | NO | C:ready_cancel_evidence_owner_decision_check | - |
| 10 | `command_receipt_id` | uuid | NO | F:ready_cancel_evidence_command_receipt_id_fkey U:ready_cancel_evidence_command_receipt_id_key | - |
| 11 | `created_at` | timestamp with time zone | NO | - | - |

Constraints:
- `ck_ship_ready_cancel_evidence_fresh` C: `CHECK ((evidence_age_ms <= max_evidence_age_ms))`
- `ready_cancel_evidence_cancellation_id_fkey` F: `FOREIGN KEY (cancellation_id) REFERENCES ship_cancel.draft_cancellations(cancellation_id)`
- `ready_cancel_evidence_command_receipt_id_fkey` F: `FOREIGN KEY (command_receipt_id) REFERENCES outbox.command_receipts(receipt_id)`
- `ready_cancel_evidence_evidence_age_ms_check` C: `CHECK ((evidence_age_ms >= 0))`
- `ready_cancel_evidence_fact_id_fkey` F: `FOREIGN KEY (fact_id) REFERENCES ship_ready_cancel.external_op_facts(fact_id)`
- `ready_cancel_evidence_fact_seq_check` C: `CHECK ((fact_seq >= 1))`
- `ready_cancel_evidence_max_evidence_age_ms_check` C: `CHECK (((max_evidence_age_ms >= 1000) AND (max_evidence_age_ms <= 86400000)))`
- `ready_cancel_evidence_owner_decision_check` C: `CHECK ((owner_decision = 'D-U22'::text))`
- `ready_cancel_evidence_source_version_check` C: `CHECK ((source_version >= 1))`

## Schema `ship_writer` (business)

### `ship_writer.adjust_principals` (7 columns, 0 source-mapped, created by 0031_stock_adjustment)

> CANDIDATE synthetic grant: who may request / approve a Server stock adjustment for one company + warehouse. EMPTY after the migration = every adjustment is refused (real roles are undefined; Owner policy). Not a role model and not RBAC. [NO_SOURCE_MAP: runtime system table, synthetic principals only; no sheet source.]

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `principal_id` | text | NO | P:adjust_principals_pkey C:adjust_principals_principal_id_check | - |
| 2 | `capability` | text | NO | C:adjust_principals_capability_check P:adjust_principals_pkey | - |
| 3 | `stock_owner_company` | text | NO | P:adjust_principals_pkey C:adjust_principals_stock_owner_company_check | - |
| 4 | `warehouse_id` | text | NO | P:adjust_principals_pkey C:adjust_principals_warehouse_id_check | - |
| 5 | `candidate_status` | text | NO | C:adjust_principals_candidate_status_check | - |
| 6 | `sys_origin` | text | NO | C:adjust_principals_sys_origin_check | - |
| 7 | `created_at` | timestamp with time zone | NO | - | - |

Constraints:
- `adjust_principals_candidate_status_check` C: `CHECK ((candidate_status = 'CANDIDATE_NOT_LIVE'::text))`
- `adjust_principals_capability_check` C: `CHECK ((capability = ANY (ARRAY['STOCK_ADJUST_REQUEST'::text, 'STOCK_ADJUST_APPROVE'::text])))`
- `adjust_principals_pkey` P: `PRIMARY KEY (principal_id, capability, stock_owner_company, warehouse_id)`
- `adjust_principals_principal_id_check` C: `CHECK ((principal_id ~ '^SYN-[A-Za-z0-9._:-]{1,120}$'::text))`
- `adjust_principals_stock_owner_company_check` C: `CHECK ((btrim(stock_owner_company) <> ''::text))`
- `adjust_principals_sys_origin_check` C: `CHECK ((sys_origin = 'SYNTHETIC_TEST'::text))`
- `adjust_principals_warehouse_id_check` C: `CHECK ((btrim(warehouse_id) <> ''::text))`

### `ship_writer.authority_openings` (30 columns, 0 source-mapped, created by 0027_server_stock_authority)

> CANDIDATE Server stock authority opening per SERVER_ACTIVE grant (writer epoch): approved opening on_hand, movement watermark and the external reference reading. The Server ledger of the grant = opening on_hand - consumptions after the watermark; external snapshots are observation only. Written only by the transition trigger; append-only. NOT Live (CANDIDATE_NOT_LIVE, synthetic only). [NO_SOURCE_MAP: runtime system table written only by ship_writer.authority_opening_record; no sheet source.]

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `opening_id` | bigint | NO | P:authority_openings_pkey | - |
| 2 | `transition_seq` | bigint | NO | F:authority_openings_transition_seq_fkey U:authority_openings_transition_seq_key | - |
| 3 | `warehouse_id` | text | NO | C:authority_openings_warehouse_id_check U:uq_ship_writer_opening_epoch | - |
| 4 | `sku` | text | NO | C:authority_openings_sku_check U:uq_ship_writer_opening_epoch | - |
| 5 | `stock_pool_id` | text | NO | C:authority_openings_stock_pool_id_check | - |
| 6 | `stock_owner_company` | text | NO | C:authority_openings_stock_owner_company_check | - |
| 7 | `stock_domain` | text | NO | C:authority_openings_stock_domain_check | - |
| 8 | `writer_epoch` | bigint | NO | C:authority_openings_writer_epoch_check U:uq_ship_writer_opening_epoch | - |
| 9 | `registry_version` | bigint | NO | C:authority_openings_registry_version_check | - |
| 10 | `opening_basis` | text | NO | C:authority_openings_opening_basis_check C:ck_ship_writer_opening_basis C:ck_ship_writer_opening_bootstrap | - |
| 11 | `opening_on_hand` | bigint | NO | C:authority_openings_opening_on_hand_check C:ck_ship_writer_opening_basis C:ck_ship_writer_opening_bootstrap | - |
| 12 | `opening_reserved` | bigint | NO | C:authority_openings_opening_reserved_check | - |
| 13 | `wm_pool_version` | bigint | NO | C:authority_openings_wm_pool_version_check | - |
| 14 | `wm_reserved_n` | bigint | NO | - | - |
| 15 | `wm_reserved_qty` | bigint | NO | - | - |
| 16 | `wm_released_n` | bigint | NO | - | - |
| 17 | `wm_released_qty` | bigint | NO | - | - |
| 18 | `wm_consumed_n` | bigint | NO | - | - |
| 19 | `wm_consumed_qty` | bigint | NO | - | - |
| 20 | `ref_stock_snapshot_id` | text | NO | - | - |
| 21 | `ref_snapshot_version` | bigint | YES | - | - |
| 22 | `ref_source_digest` | text | NO | - | - |
| 23 | `ref_raw_stock_qty` | text | NO | - | - |
| 24 | `ref_raw_reserved_qty` | text | NO | - | - |
| 25 | `ref_ledger_reserved_qty` | bigint | NO | - | - |
| 26 | `ref_bridged_qty` | bigint | NO | C:ck_ship_writer_opening_basis C:ck_ship_writer_opening_bootstrap | - |
| 27 | `candidate_status` | text | NO | C:authority_openings_candidate_status_check | - |
| 28 | `sys_origin` | text | NO | C:authority_openings_sys_origin_check | - |
| 29 | `created_at` | timestamp with time zone | NO | - | - |
| 30 | `bootstrap_id` | bigint | YES | F:authority_openings_bootstrap_id_fkey C:ck_ship_writer_opening_bootstrap U:uq_ship_writer_opening_bootstrap | - |

Constraints:
- `authority_openings_bootstrap_id_fkey` F: `FOREIGN KEY (bootstrap_id) REFERENCES ship_writer.opening_bootstraps(bootstrap_id)`
- `authority_openings_candidate_status_check` C: `CHECK ((candidate_status = 'CANDIDATE_NOT_LIVE'::text))`
- `authority_openings_opening_basis_check` C: `CHECK ((opening_basis = ANY (ARRAY['FREEZE_BRIDGED'::text, 'SERVER_LEDGER_CARRY'::text, 'BOOTSTRAP_APPROVED'::text])))`
- `authority_openings_opening_on_hand_check` C: `CHECK ((opening_on_hand >= 0))`
- `authority_openings_opening_reserved_check` C: `CHECK ((opening_reserved = 0))`
- `authority_openings_registry_version_check` C: `CHECK ((registry_version >= 1))`
- `authority_openings_sku_check` C: `CHECK ((btrim(sku) <> ''::text))`
- `authority_openings_stock_domain_check` C: `CHECK ((stock_domain = ANY (ARRAY['FACTORY'::text, 'OVERSEAS'::text])))`
- `authority_openings_stock_owner_company_check` C: `CHECK ((btrim(stock_owner_company) <> ''::text))`
- `authority_openings_stock_pool_id_check` C: `CHECK ((btrim(stock_pool_id) <> ''::text))`
- `authority_openings_sys_origin_check` C: `CHECK ((sys_origin = 'SYNTHETIC_TEST'::text))`
- `authority_openings_transition_seq_fkey` F: `FOREIGN KEY (transition_seq) REFERENCES ship_writer.pool_writer_transitions(transition_seq)`
- `authority_openings_warehouse_id_check` C: `CHECK ((btrim(warehouse_id) <> ''::text))`
- `authority_openings_wm_pool_version_check` C: `CHECK ((wm_pool_version >= 1))`
- `authority_openings_writer_epoch_check` C: `CHECK ((writer_epoch >= 1))`
- `ck_ship_writer_opening_basis` C: `CHECK (((opening_basis <> 'FREEZE_BRIDGED'::text) OR (opening_on_hand = ref_bridged_qty)))`
- `ck_ship_writer_opening_bootstrap` C: `CHECK ((((opening_basis = 'BOOTSTRAP_APPROVED'::text) = (bootstrap_id IS NOT NULL)) AND ((opening_basis <> 'BOOTSTRAP_APPROVED'::text) OR (opening_on_hand = ref_bridged_qty))))`
- `uq_ship_writer_opening_epoch` U: `UNIQUE (warehouse_id, sku, writer_epoch)`

### `ship_writer.bootstrap_approvers` (6 columns, 0 source-mapped, created by 0030_opening_bootstrap)

> CANDIDATE synthetic grant: who may approve an opening bootstrap for one company + warehouse. EMPTY after the migration = every bootstrap is refused (real roles are undefined; Owner policy). Not a role model and not RBAC. [NO_SOURCE_MAP: runtime system table, synthetic principals only; no sheet source.]

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `approver_id` | text | NO | C:bootstrap_approvers_approver_id_check P:bootstrap_approvers_pkey | - |
| 2 | `stock_owner_company` | text | NO | P:bootstrap_approvers_pkey C:bootstrap_approvers_stock_owner_company_check | - |
| 3 | `warehouse_id` | text | NO | P:bootstrap_approvers_pkey C:bootstrap_approvers_warehouse_id_check | - |
| 4 | `candidate_status` | text | NO | C:bootstrap_approvers_candidate_status_check | - |
| 5 | `sys_origin` | text | NO | C:bootstrap_approvers_sys_origin_check | - |
| 6 | `created_at` | timestamp with time zone | NO | - | - |

Constraints:
- `bootstrap_approvers_approver_id_check` C: `CHECK ((approver_id ~ '^SYN-[A-Za-z0-9._:-]{1,120}$'::text))`
- `bootstrap_approvers_candidate_status_check` C: `CHECK ((candidate_status = 'CANDIDATE_NOT_LIVE'::text))`
- `bootstrap_approvers_pkey` P: `PRIMARY KEY (approver_id, stock_owner_company, warehouse_id)`
- `bootstrap_approvers_stock_owner_company_check` C: `CHECK ((btrim(stock_owner_company) <> ''::text))`
- `bootstrap_approvers_sys_origin_check` C: `CHECK ((sys_origin = 'SYNTHETIC_TEST'::text))`
- `bootstrap_approvers_warehouse_id_check` C: `CHECK ((btrim(warehouse_id) <> ''::text))`

### `ship_writer.enforcement_modes` (6 columns, 0 source-mapped, created by 0024_pool_writer_registry)

> CANDIDATE writer-gate mode history (append-only; latest row wins). REGISTERED_ONLY = local back-compat (unregistered pool keeps pre-0024 behaviour); ENFORCE_ALL = every pool needs a registry row (required for any production / cutover use). [NO_SOURCE_MAP: runtime system table written only by ship_writer.set_mode / the 0024 migration; no sheet source.]

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `mode_seq` | bigint | NO | P:enforcement_modes_pkey | - |
| 2 | `mode` | text | NO | C:enforcement_modes_mode_check | - |
| 3 | `set_by` | text | NO | C:enforcement_modes_set_by_check | - |
| 4 | `reason` | text | NO | C:enforcement_modes_reason_check | - |
| 5 | `candidate_status` | text | NO | C:enforcement_modes_candidate_status_check | - |
| 6 | `set_at` | timestamp with time zone | NO | - | - |

Constraints:
- `enforcement_modes_candidate_status_check` C: `CHECK ((candidate_status = 'CANDIDATE_NOT_LIVE'::text))`
- `enforcement_modes_mode_check` C: `CHECK ((mode = ANY (ARRAY['REGISTERED_ONLY'::text, 'ENFORCE_ALL'::text])))`
- `enforcement_modes_reason_check` C: `CHECK (((btrim(reason) <> ''::text) AND (length(reason) <= 200)))`
- `enforcement_modes_set_by_check` C: `CHECK ((set_by ~ '^(SYN-[A-Za-z0-9._:-]{1,120}\|MIGRATION_0024)$'::text))`

### `ship_writer.gs_legacy_write_intents` (15 columns, 0 source-mapped, created by 0024_pool_writer_registry)

> CANDIDATE routing record of a GS legacy draft reservation write (acquire / release / consume) for a pool. Accepted only while GS is the pool writer (GS_ACTIVE / PREPARE) with the current epoch. Moves no stock; a real GS freeze / routing is a separate named step outside this repo. [NO_SOURCE_MAP: runtime system table, synthetic routing candidate only; GS movement sheets are NOT read or migrated.]

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `intent_seq` | bigint | NO | P:gs_legacy_write_intents_pkey | - |
| 2 | `request_id` | text | NO | C:gs_legacy_write_intents_request_id_check U:gs_legacy_write_intents_request_id_key | - |
| 3 | `warehouse_id` | text | NO | C:gs_legacy_write_intents_warehouse_id_check | - |
| 4 | `sku` | text | NO | C:gs_legacy_write_intents_sku_check | - |
| 5 | `stock_owner_company` | text | NO | C:gs_legacy_write_intents_stock_owner_company_check | - |
| 6 | `legacy_owner_id` | text | NO | C:gs_legacy_write_intents_legacy_owner_id_check | - |
| 7 | `movement_type` | text | NO | C:gs_legacy_write_intents_movement_type_check | - |
| 8 | `qty` | bigint | NO | C:gs_legacy_write_intents_qty_check | - |
| 9 | `claimed_writer_epoch` | bigint | NO | C:gs_legacy_write_intents_claimed_writer_epoch_check | - |
| 10 | `gate_result` | text | NO | - | - |
| 11 | `writer_state_seen` | text | YES | - | - |
| 12 | `writer_epoch_seen` | bigint | YES | - | - |
| 13 | `candidate_status` | text | NO | C:gs_legacy_write_intents_candidate_status_check | - |
| 14 | `sys_origin` | text | NO | C:gs_legacy_write_intents_sys_origin_check | - |
| 15 | `created_at` | timestamp with time zone | NO | - | - |

Constraints:
- `gs_legacy_write_intents_candidate_status_check` C: `CHECK ((candidate_status = 'CANDIDATE_NOT_LIVE'::text))`
- `gs_legacy_write_intents_claimed_writer_epoch_check` C: `CHECK ((claimed_writer_epoch >= 0))`
- `gs_legacy_write_intents_legacy_owner_id_check` C: `CHECK ((btrim(legacy_owner_id) <> ''::text))`
- `gs_legacy_write_intents_movement_type_check` C: `CHECK ((movement_type = ANY (ARRAY['reservation_acquire'::text, 'reservation_release'::text, 'reservation_consume'::text])))`
- `gs_legacy_write_intents_qty_check` C: `CHECK ((qty > 0))`
- `gs_legacy_write_intents_request_id_check` C: `CHECK ((request_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'::text))`
- `gs_legacy_write_intents_sku_check` C: `CHECK ((btrim(sku) <> ''::text))`
- `gs_legacy_write_intents_stock_owner_company_check` C: `CHECK ((btrim(stock_owner_company) <> ''::text))`
- `gs_legacy_write_intents_sys_origin_check` C: `CHECK ((sys_origin = 'SYNTHETIC_TEST'::text))`
- `gs_legacy_write_intents_warehouse_id_check` C: `CHECK ((btrim(warehouse_id) <> ''::text))`

### `ship_writer.handover_acks` (15 columns, 0 source-mapped, created by 0028_writer_handover_gate)

> CANDIDATE accepted receiver ACK of a handover packet: applied values equal the destination, digest equal, registry still at the packet epoch / version, receiver snapshot verified. Append-only. The receiver here is a local fake over synthetic source tables. [NO_SOURCE_MAP: runtime system table written only by ship_writer.handover_ack; no sheet source.]

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `ack_id` | bigint | NO | P:handover_acks_pkey | - |
| 2 | `request_id` | text | NO | C:handover_acks_request_id_check U:handover_acks_request_id_key | - |
| 3 | `request_digest` | text | NO | C:handover_acks_request_digest_check | - |
| 4 | `packet_id` | bigint | NO | F:handover_acks_packet_id_fkey U:uq_ship_writer_ack_receiver | - |
| 5 | `receiver_ack_id` | text | NO | C:handover_acks_receiver_ack_id_check U:uq_ship_writer_ack_receiver | - |
| 6 | `packet_digest` | text | NO | - | - |
| 7 | `applied_raw_stock_qty` | text | NO | - | - |
| 8 | `applied_raw_reserved_qty` | text | NO | - | - |
| 9 | `applied_ledger_reserved_qty` | bigint | NO | - | - |
| 10 | `receiver_snapshot_id` | text | NO | - | - |
| 11 | `receiver_snapshot_version` | bigint | YES | - | - |
| 12 | `ack_status` | text | NO | C:handover_acks_ack_status_check | - |
| 13 | `candidate_status` | text | NO | C:handover_acks_candidate_status_check | - |
| 14 | `sys_origin` | text | NO | C:handover_acks_sys_origin_check | - |
| 15 | `created_at` | timestamp with time zone | NO | - | - |

Constraints:
- `handover_acks_ack_status_check` C: `CHECK ((ack_status = 'ACCEPTED'::text))`
- `handover_acks_candidate_status_check` C: `CHECK ((candidate_status = 'CANDIDATE_NOT_LIVE'::text))`
- `handover_acks_packet_id_fkey` F: `FOREIGN KEY (packet_id) REFERENCES ship_writer.handover_packets(packet_id)`
- `handover_acks_receiver_ack_id_check` C: `CHECK ((receiver_ack_id ~ '^SYN-[A-Za-z0-9._:-]{1,120}$'::text))`
- `handover_acks_request_digest_check` C: `CHECK ((request_digest ~ '^[0-9a-f]{32}$'::text))`
- `handover_acks_request_id_check` C: `CHECK ((request_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'::text))`
- `handover_acks_sys_origin_check` C: `CHECK ((sys_origin = 'SYNTHETIC_TEST'::text))`
- `uq_ship_writer_ack_receiver` U: `UNIQUE (packet_id, receiver_ack_id)`

### `ship_writer.handover_packets` (32 columns, 0 source-mapped, created by 0028_writer_handover_gate)

> CANDIDATE handover packet Server -> GS per (pool, writer epoch, registry version) of a ROLLBACK_PENDING pool: destination balance for GS, legacy reservations, movement watermark, digest. Every derived column is computed by the insert trigger, never taken from the caller. Append-only. NOT a real GS write (no GS is reached from here). [NO_SOURCE_MAP: runtime system table written only by ship_writer.handover_prepare; no sheet source.]

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `packet_id` | bigint | NO | P:handover_packets_pkey | - |
| 2 | `request_id` | text | NO | C:handover_packets_request_id_check U:handover_packets_request_id_key | - |
| 3 | `request_digest` | text | NO | C:handover_packets_request_digest_check | - |
| 4 | `warehouse_id` | text | NO | C:handover_packets_warehouse_id_check | - |
| 5 | `sku` | text | NO | C:handover_packets_sku_check | - |
| 6 | `stock_pool_id` | text | NO | C:handover_packets_stock_pool_id_check U:uq_ship_writer_packet_grant | - |
| 7 | `stock_owner_company` | text | NO | C:handover_packets_stock_owner_company_check | - |
| 8 | `stock_domain` | text | YES | C:handover_packets_stock_domain_check | - |
| 9 | `writer_epoch` | bigint | NO | C:handover_packets_writer_epoch_check U:uq_ship_writer_packet_grant | - |
| 10 | `registry_version` | bigint | NO | C:handover_packets_registry_version_check U:uq_ship_writer_packet_grant | - |
| 11 | `opening_id` | bigint | YES | F:handover_packets_opening_id_fkey | - |
| 12 | `expected_on_hand` | bigint | YES | - | - |
| 13 | `consumed_since_opening` | bigint | YES | - | - |
| 14 | `server_open` | bigint | YES | C:handover_packets_server_open_check | - |
| 15 | `wm_pool_version` | bigint | YES | - | - |
| 16 | `wm_consumed_n` | bigint | YES | - | - |
| 17 | `wm_consumed_qty` | bigint | YES | - | - |
| 18 | `legacy_raw_reserved_qty` | text | YES | - | - |
| 19 | `legacy_ledger_reserved_qty` | bigint | YES | - | - |
| 20 | `observed_snapshot_id` | text | YES | - | - |
| 21 | `observed_snapshot_version` | bigint | YES | - | - |
| 22 | `observed_raw_stock_qty` | text | YES | - | - |
| 23 | `observation_class` | text | YES | C:handover_packets_observation_class_check | - |
| 24 | `dest_raw_stock_qty` | text | YES | - | - |
| 25 | `dest_raw_reserved_qty` | text | YES | - | - |
| 26 | `dest_ledger_reserved_qty` | bigint | YES | - | - |
| 27 | `dest_bridged_qty` | bigint | YES | - | - |
| 28 | `packet_digest` | text | YES | C:handover_packets_packet_digest_check | - |
| 29 | `actor_id` | text | NO | C:handover_packets_actor_id_check | - |
| 30 | `candidate_status` | text | NO | C:handover_packets_candidate_status_check | - |
| 31 | `sys_origin` | text | NO | C:handover_packets_sys_origin_check | - |
| 32 | `created_at` | timestamp with time zone | NO | - | - |

Constraints:
- `handover_packets_actor_id_check` C: `CHECK ((actor_id ~ '^SYN-[A-Za-z0-9._:-]{1,120}$'::text))`
- `handover_packets_candidate_status_check` C: `CHECK ((candidate_status = 'CANDIDATE_NOT_LIVE'::text))`
- `handover_packets_observation_class_check` C: `CHECK ((observation_class = ANY (ARRAY['UNCHANGED_SINCE_OPENING'::text, 'SERVER_PROJECTED'::text])))`
- `handover_packets_opening_id_fkey` F: `FOREIGN KEY (opening_id) REFERENCES ship_writer.authority_openings(opening_id)`
- `handover_packets_packet_digest_check` C: `CHECK ((packet_digest ~ '^sha256:[0-9a-f]{64}$'::text))`
- `handover_packets_registry_version_check` C: `CHECK ((registry_version >= 1))`
- `handover_packets_request_digest_check` C: `CHECK ((request_digest ~ '^[0-9a-f]{32}$'::text))`
- `handover_packets_request_id_check` C: `CHECK ((request_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'::text))`
- `handover_packets_server_open_check` C: `CHECK ((server_open = 0))`
- `handover_packets_sku_check` C: `CHECK ((btrim(sku) <> ''::text))`
- `handover_packets_stock_domain_check` C: `CHECK ((stock_domain = ANY (ARRAY['FACTORY'::text, 'OVERSEAS'::text])))`
- `handover_packets_stock_owner_company_check` C: `CHECK ((btrim(stock_owner_company) <> ''::text))`
- `handover_packets_stock_pool_id_check` C: `CHECK ((btrim(stock_pool_id) <> ''::text))`
- `handover_packets_sys_origin_check` C: `CHECK ((sys_origin = 'SYNTHETIC_TEST'::text))`
- `handover_packets_warehouse_id_check` C: `CHECK ((btrim(warehouse_id) <> ''::text))`
- `handover_packets_writer_epoch_check` C: `CHECK ((writer_epoch >= 1))`
- `uq_ship_writer_packet_grant` U: `UNIQUE (stock_pool_id, writer_epoch, registry_version)`

### `ship_writer.opening_bootstraps` (36 columns, 0 source-mapped, created by 0030_opening_bootstrap)

> CANDIDATE approved opening bootstrap of a SERVER_ACTIVE grant made before 0027 (no opening): the explicit source (the grant's verified reading), legacy and open Server reservations, the consumption watermark, the checked books, the external reading class and the approval. Append-only; written only by ship_writer.opening_bootstrap. NOT Live (CANDIDATE_NOT_LIVE, synthetic only). [NO_SOURCE_MAP: runtime system table; no sheet source.]

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `bootstrap_id` | bigint | NO | P:opening_bootstraps_pkey | - |
| 2 | `request_id` | text | NO | C:opening_bootstraps_request_id_check U:opening_bootstraps_request_id_key | - |
| 3 | `request_digest` | text | NO | C:opening_bootstraps_request_digest_check | - |
| 4 | `transition_seq` | bigint | NO | F:opening_bootstraps_transition_seq_fkey U:opening_bootstraps_transition_seq_key | - |
| 5 | `warehouse_id` | text | NO | C:opening_bootstraps_warehouse_id_check U:uq_ship_writer_bootstrap_epoch | - |
| 6 | `sku` | text | NO | C:opening_bootstraps_sku_check U:uq_ship_writer_bootstrap_epoch | - |
| 7 | `stock_pool_id` | text | NO | C:opening_bootstraps_stock_pool_id_check | - |
| 8 | `stock_owner_company` | text | NO | C:opening_bootstraps_stock_owner_company_check | - |
| 9 | `stock_domain` | text | NO | C:opening_bootstraps_stock_domain_check | - |
| 10 | `writer_epoch` | bigint | NO | C:opening_bootstraps_writer_epoch_check U:uq_ship_writer_bootstrap_epoch | - |
| 11 | `registry_version` | bigint | NO | C:opening_bootstraps_registry_version_check | - |
| 12 | `source_kind` | text | NO | C:opening_bootstraps_source_kind_check | - |
| 13 | `source_stock_snapshot_id` | text | NO | - | - |
| 14 | `source_digest` | text | NO | - | - |
| 15 | `source_raw_stock_qty` | text | NO | - | - |
| 16 | `source_bridged_qty` | bigint | NO | C:ck_ship_writer_bootstrap_books C:opening_bootstraps_source_bridged_qty_check | - |
| 17 | `legacy_raw_reserved_qty` | text | NO | - | - |
| 18 | `legacy_ledger_reserved_qty` | bigint | NO | - | - |
| 19 | `server_open_reserved` | bigint | NO | C:opening_bootstraps_server_open_reserved_check | - |
| 20 | `wm_pool_version` | bigint | NO | C:opening_bootstraps_check C:opening_bootstraps_wm_pool_version_check | - |
| 21 | `wm_consumed_n` | bigint | NO | C:opening_bootstraps_wm_consumed_n_check | - |
| 22 | `wm_consumed_qty` | bigint | NO | C:ck_ship_writer_bootstrap_books C:opening_bootstraps_wm_consumed_qty_check | - |
| 23 | `pool_version_at` | bigint | NO | C:opening_bootstraps_check | - |
| 24 | `pool_on_hand_at` | bigint | NO | C:ck_ship_writer_bootstrap_books C:opening_bootstraps_pool_on_hand_at_check | - |
| 25 | `opening_on_hand` | bigint | NO | C:ck_ship_writer_bootstrap_books C:opening_bootstraps_opening_on_hand_check | - |
| 26 | `external_class` | text | NO | C:opening_bootstraps_external_class_check | - |
| 27 | `external_stock_snapshot_id` | text | NO | - | - |
| 28 | `external_raw_stock_qty` | text | NO | - | - |
| 29 | `prepared_by` | text | NO | C:ck_ship_writer_bootstrap_sod C:opening_bootstraps_prepared_by_check | - |
| 30 | `approver_id` | text | NO | C:ck_ship_writer_bootstrap_sod C:opening_bootstraps_approver_id_check | - |
| 31 | `approval_ref` | text | NO | C:opening_bootstraps_approval_ref_check | - |
| 32 | `reason` | text | NO | C:opening_bootstraps_reason_check | - |
| 33 | `receipt` | jsonb | NO | - | - |
| 34 | `candidate_status` | text | NO | C:opening_bootstraps_candidate_status_check | - |
| 35 | `sys_origin` | text | NO | C:opening_bootstraps_sys_origin_check | - |
| 36 | `created_at` | timestamp with time zone | NO | - | - |

Constraints:
- `ck_ship_writer_bootstrap_books` C: `CHECK (((opening_on_hand = source_bridged_qty) AND (pool_on_hand_at = (opening_on_hand - wm_consumed_qty))))`
- `ck_ship_writer_bootstrap_sod` C: `CHECK ((approver_id <> prepared_by))`
- `opening_bootstraps_approval_ref_check` C: `CHECK ((approval_ref ~ '^SYN-[A-Za-z0-9._:-]{1,120}$'::text))`
- `opening_bootstraps_approver_id_check` C: `CHECK ((approver_id ~ '^SYN-[A-Za-z0-9._:-]{1,120}$'::text))`
- `opening_bootstraps_candidate_status_check` C: `CHECK ((candidate_status = 'CANDIDATE_NOT_LIVE'::text))`
- `opening_bootstraps_check` C: `CHECK ((pool_version_at >= wm_pool_version))`
- `opening_bootstraps_external_class_check` C: `CHECK ((external_class = ANY (ARRAY['UNCHANGED_SINCE_GRANT'::text, 'SERVER_PROJECTED'::text])))`
- `opening_bootstraps_opening_on_hand_check` C: `CHECK ((opening_on_hand >= 0))`
- `opening_bootstraps_pool_on_hand_at_check` C: `CHECK ((pool_on_hand_at >= 0))`
- `opening_bootstraps_prepared_by_check` C: `CHECK ((prepared_by ~ '^SYN-[A-Za-z0-9._:-]{1,120}$'::text))`
- `opening_bootstraps_reason_check` C: `CHECK (((btrim(reason) <> ''::text) AND (length(reason) <= 200)))`
- `opening_bootstraps_registry_version_check` C: `CHECK ((registry_version >= 1))`
- `opening_bootstraps_request_digest_check` C: `CHECK ((request_digest ~ '^[0-9a-f]{32}$'::text))`
- `opening_bootstraps_request_id_check` C: `CHECK ((request_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'::text))`
- `opening_bootstraps_server_open_reserved_check` C: `CHECK ((server_open_reserved >= 0))`
- `opening_bootstraps_sku_check` C: `CHECK ((btrim(sku) <> ''::text))`
- `opening_bootstraps_source_bridged_qty_check` C: `CHECK ((source_bridged_qty >= 0))`
- `opening_bootstraps_source_kind_check` C: `CHECK ((source_kind = 'GRANT_VERIFIED_READING'::text))`
- `opening_bootstraps_stock_domain_check` C: `CHECK ((stock_domain = ANY (ARRAY['FACTORY'::text, 'OVERSEAS'::text])))`
- `opening_bootstraps_stock_owner_company_check` C: `CHECK ((btrim(stock_owner_company) <> ''::text))`
- `opening_bootstraps_stock_pool_id_check` C: `CHECK ((btrim(stock_pool_id) <> ''::text))`
- `opening_bootstraps_sys_origin_check` C: `CHECK ((sys_origin = 'SYNTHETIC_TEST'::text))`
- `opening_bootstraps_transition_seq_fkey` F: `FOREIGN KEY (transition_seq) REFERENCES ship_writer.pool_writer_transitions(transition_seq)`
- `opening_bootstraps_warehouse_id_check` C: `CHECK ((btrim(warehouse_id) <> ''::text))`
- `opening_bootstraps_wm_consumed_n_check` C: `CHECK ((wm_consumed_n >= 0))`
- `opening_bootstraps_wm_consumed_qty_check` C: `CHECK ((wm_consumed_qty >= 0))`
- `opening_bootstraps_wm_pool_version_check` C: `CHECK ((wm_pool_version >= 1))`
- `opening_bootstraps_writer_epoch_check` C: `CHECK ((writer_epoch >= 1))`
- `uq_ship_writer_bootstrap_epoch` U: `UNIQUE (warehouse_id, sku, writer_epoch)`

### `ship_writer.pool_writer_transitions` (21 columns, 0 source-mapped, created by 0024_pool_writer_registry)

> CANDIDATE append-only writer transition history per pool (RW-C / D-U20). Each insert is validated by ship_writer.transition_check(). No cutover is executed: every row is synthetic and CANDIDATE_NOT_LIVE. [NO_SOURCE_MAP: runtime system table written only by ship_writer.register_pool / ship_writer.transition; no sheet source.]

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `transition_seq` | bigint | NO | P:pool_writer_transitions_pkey | - |
| 2 | `request_id` | text | NO | C:pool_writer_transitions_request_id_check U:pool_writer_transitions_request_id_key | - |
| 3 | `request_digest` | text | NO | C:pool_writer_transitions_request_digest_check | - |
| 4 | `action` | text | NO | C:ck_ship_writer_transition_shape C:pool_writer_transitions_action_check | - |
| 5 | `warehouse_id` | text | NO | C:pool_writer_transitions_warehouse_id_check | - |
| 6 | `sku` | text | NO | C:pool_writer_transitions_sku_check | - |
| 7 | `stock_pool_id` | text | NO | C:pool_writer_transitions_stock_pool_id_check | - |
| 8 | `stock_owner_company` | text | NO | C:pool_writer_transitions_stock_owner_company_check | - |
| 9 | `from_state` | text | YES | C:ck_ship_writer_transition_shape C:pool_writer_transitions_from_state_check | - |
| 10 | `to_state` | text | NO | C:ck_ship_writer_transition_shape C:pool_writer_transitions_to_state_check | - |
| 11 | `from_version` | bigint | YES | C:ck_ship_writer_transition_shape | - |
| 12 | `to_version` | bigint | NO | C:ck_ship_writer_transition_shape C:pool_writer_transitions_to_version_check | - |
| 13 | `from_epoch` | bigint | YES | C:ck_ship_writer_transition_shape | - |
| 14 | `to_epoch` | bigint | NO | C:ck_ship_writer_transition_shape C:pool_writer_transitions_to_epoch_check | - |
| 15 | `actor_id` | text | NO | C:pool_writer_transitions_actor_id_check | - |
| 16 | `reason` | text | NO | C:pool_writer_transitions_reason_check | - |
| 17 | `approval_ref` | text | YES | C:ck_ship_writer_transition_approval_synthetic | - |
| 18 | `evidence` | jsonb | NO | - | - |
| 19 | `server_open_reserved` | bigint | NO | C:pool_writer_transitions_server_open_reserved_check | - |
| 20 | `candidate_status` | text | NO | C:pool_writer_transitions_candidate_status_check | - |
| 21 | `created_at` | timestamp with time zone | NO | - | - |

Constraints:
- `ck_ship_writer_transition_approval_synthetic` C: `CHECK (((approval_ref IS NULL) OR (approval_ref ~ '^SYN-[A-Za-z0-9._:-]{1,120}$'::text)))`
- `ck_ship_writer_transition_shape` C: `CHECK ((((action = 'REGISTER'::text) AND (from_state IS NULL) AND (from_version IS NULL) AND (from_epoch IS NULL) AND (to_state = 'GS_ACTIVE'::text) AND (to_version = 1) AND (to_epoch = 1)) OR ((action = 'TRANSITION'::text) AND (from_state IS NOT NULL) AND (from_version IS NOT NULL) AND (from_epoch IS NOT NULL))))`
- `pool_writer_transitions_action_check` C: `CHECK ((action = ANY (ARRAY['REGISTER'::text, 'TRANSITION'::text])))`
- `pool_writer_transitions_actor_id_check` C: `CHECK ((actor_id ~ '^SYN-[A-Za-z0-9._:-]{1,120}$'::text))`
- `pool_writer_transitions_candidate_status_check` C: `CHECK ((candidate_status = 'CANDIDATE_NOT_LIVE'::text))`
- `pool_writer_transitions_from_state_check` C: `CHECK (((from_state IS NULL) OR (from_state = ANY (ARRAY['GS_ACTIVE'::text, 'PREPARE'::text, 'FROZEN'::text, 'SERVER_ACTIVE'::text, 'ROLLBACK_PENDING'::text]))))`
- `pool_writer_transitions_reason_check` C: `CHECK (((btrim(reason) <> ''::text) AND (length(reason) <= 200)))`
- `pool_writer_transitions_request_digest_check` C: `CHECK ((request_digest ~ '^[0-9a-f]{32}$'::text))`
- `pool_writer_transitions_request_id_check` C: `CHECK ((request_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'::text))`
- `pool_writer_transitions_server_open_reserved_check` C: `CHECK ((server_open_reserved >= 0))`
- `pool_writer_transitions_sku_check` C: `CHECK ((btrim(sku) <> ''::text))`
- `pool_writer_transitions_stock_owner_company_check` C: `CHECK ((btrim(stock_owner_company) <> ''::text))`
- `pool_writer_transitions_stock_pool_id_check` C: `CHECK ((btrim(stock_pool_id) <> ''::text))`
- `pool_writer_transitions_to_epoch_check` C: `CHECK ((to_epoch >= 1))`
- `pool_writer_transitions_to_state_check` C: `CHECK ((to_state = ANY (ARRAY['GS_ACTIVE'::text, 'PREPARE'::text, 'FROZEN'::text, 'SERVER_ACTIVE'::text, 'ROLLBACK_PENDING'::text])))`
- `pool_writer_transitions_to_version_check` C: `CHECK ((to_version >= 1))`
- `pool_writer_transitions_warehouse_id_check` C: `CHECK ((btrim(warehouse_id) <> ''::text))`

### `ship_writer.pool_writers` (19 columns, 0 source-mapped, created by 0024_pool_writer_registry)

> CANDIDATE current reservation writer per pool (warehouse_id, sku) = RW-C pool key. One writer at a time: GS_ACTIVE / PREPARE -> GS, SERVER_ACTIVE -> Server, FROZEN / ROLLBACK_PENDING -> none. Rows change only together with a validated transition row. NOT a Live writer registration (CANDIDATE_NOT_LIVE, synthetic only). [NO_SOURCE_MAP: runtime system table written only by ship_writer.register_pool / ship_writer.transition; no sheet source.]

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `warehouse_id` | text | NO | P:pool_writers_pkey C:pool_writers_warehouse_id_check | - |
| 2 | `sku` | text | NO | P:pool_writers_pkey C:pool_writers_sku_check | - |
| 3 | `stock_pool_id` | text | NO | C:pool_writers_stock_pool_id_check U:pool_writers_stock_pool_id_key | - |
| 4 | `stock_owner_company` | text | NO | C:pool_writers_stock_owner_company_check | - |
| 5 | `stock_domain` | text | NO | C:pool_writers_stock_domain_check | - |
| 6 | `writer_state` | text | NO | C:ck_ship_writer_server_active_has_freeze C:pool_writers_writer_state_check | - |
| 7 | `writer_epoch` | bigint | NO | C:pool_writers_writer_epoch_check | - |
| 8 | `row_version` | bigint | NO | C:pool_writers_row_version_check | - |
| 9 | `state_since` | timestamp with time zone | NO | - | - |
| 10 | `frozen_at` | timestamp with time zone | YES | - | - |
| 11 | `freeze_stock_snapshot_id` | text | YES | C:ck_ship_writer_server_active_has_freeze | - |
| 12 | `freeze_stock_source_row_id` | text | YES | - | - |
| 13 | `freeze_source_digest` | text | YES | - | - |
| 14 | `freeze_raw_stock_qty` | text | YES | - | - |
| 15 | `freeze_raw_reserved_qty` | text | YES | C:ck_ship_writer_server_active_has_freeze | - |
| 16 | `freeze_ledger_reserved_qty` | bigint | YES | C:ck_ship_writer_server_active_has_freeze | - |
| 17 | `freeze_bridged_qty` | bigint | YES | - | - |
| 18 | `candidate_status` | text | NO | C:pool_writers_candidate_status_check | - |
| 19 | `sys_origin` | text | NO | C:pool_writers_sys_origin_check | - |

Constraints:
- `ck_ship_writer_server_active_has_freeze` C: `CHECK (((writer_state <> ALL (ARRAY['SERVER_ACTIVE'::text, 'ROLLBACK_PENDING'::text])) OR ((freeze_stock_snapshot_id IS NOT NULL) AND (freeze_raw_reserved_qty IS NOT NULL) AND (freeze_ledger_reserved_qty IS NOT NULL))))`
- `pool_writers_candidate_status_check` C: `CHECK ((candidate_status = 'CANDIDATE_NOT_LIVE'::text))`
- `pool_writers_pkey` P: `PRIMARY KEY (warehouse_id, sku)`
- `pool_writers_row_version_check` C: `CHECK ((row_version >= 1))`
- `pool_writers_sku_check` C: `CHECK ((btrim(sku) <> ''::text))`
- `pool_writers_stock_domain_check` C: `CHECK ((stock_domain = ANY (ARRAY['FACTORY'::text, 'OVERSEAS'::text])))`
- `pool_writers_stock_owner_company_check` C: `CHECK ((btrim(stock_owner_company) <> ''::text))`
- `pool_writers_stock_pool_id_check` C: `CHECK ((btrim(stock_pool_id) <> ''::text))`
- `pool_writers_sys_origin_check` C: `CHECK ((sys_origin = 'SYNTHETIC_TEST'::text))`
- `pool_writers_warehouse_id_check` C: `CHECK ((btrim(warehouse_id) <> ''::text))`
- `pool_writers_writer_epoch_check` C: `CHECK ((writer_epoch >= 1))`
- `pool_writers_writer_state_check` C: `CHECK ((writer_state = ANY (ARRAY['GS_ACTIVE'::text, 'PREPARE'::text, 'FROZEN'::text, 'SERVER_ACTIVE'::text, 'ROLLBACK_PENDING'::text])))`

### `ship_writer.stock_adjustment_decisions` (21 columns, 0 source-mapped, created by 0031_stock_adjustment)

> CANDIDATE approval + application of one Server stock adjustment: approver, approval ref, basis, original on hand, delta, on hand after, pool version before / after, receipt. The Server ledger adds these deltas after the opening watermark. Append-only; written only by ship_writer.stock_adjust_approve. NOT Live. [NO_SOURCE_MAP: runtime system table; no sheet source.]

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `decision_id` | bigint | NO | P:stock_adjustment_decisions_pkey | - |
| 2 | `adjustment_id` | bigint | NO | F:stock_adjustment_decisions_adjustment_id_fkey U:stock_adjustment_decisions_adjustment_id_key | - |
| 3 | `request_id` | text | NO | C:stock_adjustment_decisions_request_id_check U:stock_adjustment_decisions_request_id_key | - |
| 4 | `request_digest` | text | NO | C:stock_adjustment_decisions_request_digest_check | - |
| 5 | `stock_pool_id` | text | NO | C:stock_adjustment_decisions_stock_pool_id_check | - |
| 6 | `decision` | text | NO | C:stock_adjustment_decisions_decision_check | - |
| 7 | `approver_id` | text | NO | C:stock_adjustment_decisions_approver_id_check | - |
| 8 | `approval_ref` | text | NO | C:stock_adjustment_decisions_approval_ref_check | - |
| 9 | `writer_epoch` | bigint | NO | - | - |
| 10 | `registry_version` | bigint | NO | - | - |
| 11 | `opening_id` | bigint | NO | F:stock_adjustment_decisions_opening_id_fkey | - |
| 12 | `delta` | bigint | NO | C:ck_ship_writer_adjust_decision_moved C:stock_adjustment_decisions_delta_check | - |
| 13 | `on_hand_before` | bigint | NO | C:ck_ship_writer_adjust_decision_moved | - |
| 14 | `on_hand_after` | bigint | NO | C:ck_ship_writer_adjust_decision_moved | - |
| 15 | `reserved_at` | bigint | NO | C:ck_ship_writer_adjust_decision_moved | - |
| 16 | `pool_version_before` | bigint | NO | C:ck_ship_writer_adjust_decision_moved | - |
| 17 | `pool_version_after` | bigint | NO | C:ck_ship_writer_adjust_decision_moved | - |
| 18 | `receipt` | jsonb | NO | - | - |
| 19 | `candidate_status` | text | NO | C:stock_adjustment_decisions_candidate_status_check | - |
| 20 | `sys_origin` | text | NO | C:stock_adjustment_decisions_sys_origin_check | - |
| 21 | `created_at` | timestamp with time zone | NO | - | - |

Constraints:
- `ck_ship_writer_adjust_decision_moved` C: `CHECK (((on_hand_after = (on_hand_before + delta)) AND (on_hand_after >= 0) AND (on_hand_after >= reserved_at) AND (pool_version_after = (pool_version_before + 1))))`
- `stock_adjustment_decisions_adjustment_id_fkey` F: `FOREIGN KEY (adjustment_id) REFERENCES ship_writer.stock_adjustments(adjustment_id)`
- `stock_adjustment_decisions_approval_ref_check` C: `CHECK ((approval_ref ~ '^SYN-[A-Za-z0-9._:-]{1,120}$'::text))`
- `stock_adjustment_decisions_approver_id_check` C: `CHECK ((approver_id ~ '^SYN-[A-Za-z0-9._:-]{1,120}$'::text))`
- `stock_adjustment_decisions_candidate_status_check` C: `CHECK ((candidate_status = 'CANDIDATE_NOT_LIVE'::text))`
- `stock_adjustment_decisions_decision_check` C: `CHECK ((decision = 'APPLIED'::text))`
- `stock_adjustment_decisions_delta_check` C: `CHECK ((delta <> 0))`
- `stock_adjustment_decisions_opening_id_fkey` F: `FOREIGN KEY (opening_id) REFERENCES ship_writer.authority_openings(opening_id)`
- `stock_adjustment_decisions_request_digest_check` C: `CHECK ((request_digest ~ '^[0-9a-f]{32}$'::text))`
- `stock_adjustment_decisions_request_id_check` C: `CHECK ((request_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'::text))`
- `stock_adjustment_decisions_stock_pool_id_check` C: `CHECK ((btrim(stock_pool_id) <> ''::text))`
- `stock_adjustment_decisions_sys_origin_check` C: `CHECK ((sys_origin = 'SYNTHETIC_TEST'::text))`

### `ship_writer.stock_adjustments` (26 columns, 0 source-mapped, created by 0031_stock_adjustment)

> CANDIDATE Server stock adjustment REQUEST (Owner D-U23 A): pool, basis seen (epoch / registry version / opening / pool version / original on hand / reserved), delta, reason, evidence, requester. Pending until one decision row exists. Moves nothing. Append-only; written only by ship_writer.stock_adjust_request. NOT Live. [NO_SOURCE_MAP: runtime system table; no sheet source.]

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `adjustment_id` | bigint | NO | P:stock_adjustments_pkey | - |
| 2 | `request_id` | text | NO | C:stock_adjustments_request_id_check U:stock_adjustments_request_id_key | - |
| 3 | `request_digest` | text | NO | C:stock_adjustments_request_digest_check | - |
| 4 | `stock_pool_id` | text | NO | C:stock_adjustments_stock_pool_id_check | - |
| 5 | `warehouse_id` | text | NO | C:stock_adjustments_warehouse_id_check | - |
| 6 | `sku` | text | NO | C:stock_adjustments_sku_check | - |
| 7 | `stock_owner_company` | text | NO | C:stock_adjustments_stock_owner_company_check | - |
| 8 | `writer_epoch` | bigint | NO | C:stock_adjustments_writer_epoch_check | - |
| 9 | `registry_version` | bigint | NO | C:stock_adjustments_registry_version_check | - |
| 10 | `opening_id` | bigint | NO | F:stock_adjustments_opening_id_fkey | - |
| 11 | `pool_version_seen` | bigint | NO | C:stock_adjustments_pool_version_seen_check | - |
| 12 | `on_hand_seen` | bigint | NO | C:ck_ship_writer_adjust_not_below_reserved C:ck_ship_writer_adjust_not_negative C:stock_adjustments_on_hand_seen_check | - |
| 13 | `reserved_seen` | bigint | NO | C:ck_ship_writer_adjust_not_below_reserved C:stock_adjustments_reserved_seen_check | - |
| 14 | `delta` | bigint | NO | C:ck_ship_writer_adjust_not_below_reserved C:ck_ship_writer_adjust_not_negative C:stock_adjustments_delta_check | - |
| 15 | `reason_code` | text | NO | C:stock_adjustments_reason_code_check | - |
| 16 | `reason_text` | text | NO | C:stock_adjustments_reason_text_check | - |
| 17 | `evidence_kind` | text | NO | C:ck_ship_writer_adjust_gs_evidence C:stock_adjustments_evidence_kind_check | - |
| 18 | `evidence_ref` | text | NO | C:stock_adjustments_evidence_ref_check | - |
| 19 | `evidence_stock_snapshot_id` | text | YES | C:ck_ship_writer_adjust_gs_evidence | - |
| 20 | `evidence_raw_stock_qty` | text | YES | C:ck_ship_writer_adjust_gs_evidence | - |
| 21 | `external_class_seen` | text | NO | - | - |
| 22 | `requested_by` | text | NO | C:stock_adjustments_requested_by_check | - |
| 23 | `receipt` | jsonb | NO | - | - |
| 24 | `candidate_status` | text | NO | C:stock_adjustments_candidate_status_check | - |
| 25 | `sys_origin` | text | NO | C:stock_adjustments_sys_origin_check | - |
| 26 | `created_at` | timestamp with time zone | NO | - | - |

Constraints:
- `ck_ship_writer_adjust_gs_evidence` C: `CHECK ((((evidence_kind = 'GS_READING'::text) = (evidence_stock_snapshot_id IS NOT NULL)) AND ((evidence_stock_snapshot_id IS NULL) = (evidence_raw_stock_qty IS NULL))))`
- `ck_ship_writer_adjust_not_below_reserved` C: `CHECK (((on_hand_seen + delta) >= reserved_seen))`
- `ck_ship_writer_adjust_not_negative` C: `CHECK (((on_hand_seen + delta) >= 0))`
- `stock_adjustments_candidate_status_check` C: `CHECK ((candidate_status = 'CANDIDATE_NOT_LIVE'::text))`
- `stock_adjustments_delta_check` C: `CHECK ((delta <> 0))`
- `stock_adjustments_evidence_kind_check` C: `CHECK ((evidence_kind = ANY (ARRAY['COUNT_SHEET'::text, 'DAMAGE_REPORT'::text, 'GS_READING'::text])))`
- `stock_adjustments_evidence_ref_check` C: `CHECK ((evidence_ref ~ '^SYN-[A-Za-z0-9._:-]{1,120}$'::text))`
- `stock_adjustments_on_hand_seen_check` C: `CHECK ((on_hand_seen >= 0))`
- `stock_adjustments_opening_id_fkey` F: `FOREIGN KEY (opening_id) REFERENCES ship_writer.authority_openings(opening_id)`
- `stock_adjustments_pool_version_seen_check` C: `CHECK ((pool_version_seen >= 1))`
- `stock_adjustments_reason_code_check` C: `CHECK ((reason_code = ANY (ARRAY['PHYSICAL_COUNT'::text, 'DAMAGE'::text, 'FOUND'::text, 'GS_OBSERVED_CORRECTION'::text])))`
- `stock_adjustments_reason_text_check` C: `CHECK (((btrim(reason_text) <> ''::text) AND (length(reason_text) <= 200)))`
- `stock_adjustments_registry_version_check` C: `CHECK ((registry_version >= 1))`
- `stock_adjustments_request_digest_check` C: `CHECK ((request_digest ~ '^[0-9a-f]{32}$'::text))`
- `stock_adjustments_request_id_check` C: `CHECK ((request_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'::text))`
- `stock_adjustments_requested_by_check` C: `CHECK ((requested_by ~ '^SYN-[A-Za-z0-9._:-]{1,120}$'::text))`
- `stock_adjustments_reserved_seen_check` C: `CHECK ((reserved_seen >= 0))`
- `stock_adjustments_sku_check` C: `CHECK ((btrim(sku) <> ''::text))`
- `stock_adjustments_stock_owner_company_check` C: `CHECK ((btrim(stock_owner_company) <> ''::text))`
- `stock_adjustments_stock_pool_id_check` C: `CHECK ((btrim(stock_pool_id) <> ''::text))`
- `stock_adjustments_sys_origin_check` C: `CHECK ((sys_origin = 'SYNTHETIC_TEST'::text))`
- `stock_adjustments_warehouse_id_check` C: `CHECK ((btrim(warehouse_id) <> ''::text))`
- `stock_adjustments_writer_epoch_check` C: `CHECK ((writer_epoch >= 1))`

## Schema `staging` (engineering)

### `staging.column_map` (14 columns, 0 source-mapped, created by 0003_header_registry)

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `sheet` | text | NO | P:column_map_pkey | - |
| 2 | `column_index` | integer | NO | P:column_map_pkey | - |
| 3 | `live_header` | text | NO | - | - |
| 4 | `staging_view` | text | NO | - | - |
| 5 | `staging_column` | text | NO | - | - |
| 6 | `disposition_id` | text | NO | - | - |
| 7 | `disposition` | text | NO | - | - |
| 8 | `db01_status` | text | NO | - | - |
| 9 | `type_status` | text | NO | - | - |
| 10 | `vnext_target` | text | YES | - | - |
| 11 | `core_table` | text | YES | - | - |
| 12 | `core_column` | text | YES | - | - |
| 13 | `core_status` | text | NO | - | - |
| 14 | `six_decision_id` | text | YES | - | - |

Constraints:
- `column_map_pkey` P: `PRIMARY KEY (sheet, column_index)`

### `staging.column_map_core_b0011` (8 columns, 0 source-mapped, created by 0011_source_masters)

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `sheet` | text | NO | P:column_map_core_b0011_pkey F:column_map_core_b0011_sheet_column_index_fkey | - |
| 2 | `column_index` | integer | NO | P:column_map_core_b0011_pkey F:column_map_core_b0011_sheet_column_index_fkey | - |
| 3 | `live_header` | text | NO | - | - |
| 4 | `target_table` | text | NO | - | - |
| 5 | `target_column` | text | NO | - | - |
| 6 | `disposition_id` | text | NO | - | - |
| 7 | `disposition` | text | NO | - | - |
| 8 | `migration_id` | text | NO | - | - |

Constraints:
- `column_map_core_b0011_pkey` P: `PRIMARY KEY (sheet, column_index)`
- `column_map_core_b0011_sheet_column_index_fkey` F: `FOREIGN KEY (sheet, column_index) REFERENCES staging.column_map(sheet, column_index)`

### `staging.column_type_approval` (6 columns, 0 source-mapped, created by 0013_import_classification)

> CANDIDATE (agent B 0013): register of engineer-approved semantic types per source column. Empty: no type is approved. Append-only.

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `sheet` | text | NO | P:column_type_approval_pkey F:column_type_approval_sheet_column_index_fkey | - |
| 2 | `column_index` | integer | NO | P:column_type_approval_pkey F:column_type_approval_sheet_column_index_fkey | - |
| 3 | `approved_type` | text | NO | C:column_type_approval_approved_type_check | - |
| 4 | `approval_ref` | text | NO | C:column_type_approval_approval_ref_check P:column_type_approval_pkey | - |
| 5 | `approved_by` | text | NO | C:column_type_approval_approved_by_check | - |
| 6 | `approved_at` | timestamp with time zone | NO | - | - |

Constraints:
- `column_type_approval_approval_ref_check` C: `CHECK ((NOT staging.km_is_missing(approval_ref)))`
- `column_type_approval_approved_by_check` C: `CHECK ((NOT staging.km_is_missing(approved_by)))`
- `column_type_approval_approved_type_check` C: `CHECK ((NOT staging.km_is_missing(approved_type)))`
- `column_type_approval_pkey` P: `PRIMARY KEY (sheet, column_index, approval_ref)`
- `column_type_approval_sheet_column_index_fkey` F: `FOREIGN KEY (sheet, column_index) REFERENCES staging.column_map(sheet, column_index)`

### `staging.cross_batch_identity` (19 columns, 0 source-mapped, created by 0013_import_classification)

> CANDIDATE (agent B 0013, G5): cross-batch content comparison of a re-seen source id. Classification only; core is never written; resolution OPEN. Append-only.

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `core_table` | text | NO | P:cross_batch_identity_pkey | - |
| 2 | `source_key` | text | NO | - | - |
| 3 | `incoming_batch_id` | text | NO | F:cross_batch_identity_incoming_batch_id_incoming_sheet_inco_fkey P:cross_batch_identity_pkey | - |
| 4 | `incoming_sheet` | text | NO | F:cross_batch_identity_incoming_batch_id_incoming_sheet_inco_fkey P:cross_batch_identity_pkey | - |
| 5 | `incoming_source_row_number` | integer | NO | F:cross_batch_identity_incoming_batch_id_incoming_sheet_inco_fkey P:cross_batch_identity_pkey | - |
| 6 | `incoming_content_sha256` | text | NO | C:cross_batch_identity_incoming_content_sha256_check | - |
| 7 | `incoming_dedupe_class` | text | NO | - | - |
| 8 | `reference_kind` | text | NO | C:cross_batch_identity_check1 C:cross_batch_identity_check2 C:cross_batch_identity_reference_kind_check | - |
| 9 | `reference_key` | text | NO | - | - |
| 10 | `reference_batch_id` | text | YES | C:cross_batch_identity_check1 F:cross_batch_identity_reference_batch_id_reference_sheet_re_fkey | - |
| 11 | `reference_sheet` | text | YES | C:cross_batch_identity_check1 F:cross_batch_identity_reference_batch_id_reference_sheet_re_fkey | - |
| 12 | `reference_source_row_number` | integer | YES | C:cross_batch_identity_check1 F:cross_batch_identity_reference_batch_id_reference_sheet_re_fkey | - |
| 13 | `reference_core_origin` | text | YES | C:cross_batch_identity_check2 | - |
| 14 | `reference_core_row_version` | bigint | YES | C:cross_batch_identity_check2 | - |
| 15 | `reference_content_sha256` | text | NO | C:cross_batch_identity_reference_content_sha256_check | - |
| 16 | `classification` | text | NO | C:cross_batch_identity_check C:cross_batch_identity_classification_check | - |
| 17 | `reason` | text | NO | - | - |
| 18 | `outcome` | text | NO | C:cross_batch_identity_check C:cross_batch_identity_outcome_check | - |
| 19 | `classified_at` | timestamp with time zone | NO | - | - |

Constraints:
- `cross_batch_identity_check` C: `CHECK (((classification = 'UNCHANGED'::text) = (outcome = 'NO_ACTION_UNCHANGED'::text)))`
- `cross_batch_identity_check1` C: `CHECK (((reference_kind <> 'EARLIER_BATCH_ROW'::text) OR ((reference_batch_id IS NOT NULL) AND (reference_sheet IS NOT NULL) AND (reference_source_row_number IS NOT NULL))))`
- `cross_batch_identity_check2` C: `CHECK (((reference_kind <> 'CORE_ROW'::text) OR ((reference_core_origin IS NOT NULL) AND (reference_core_row_version IS NOT NULL))))`
- `cross_batch_identity_classification_check` C: `CHECK ((classification = ANY (ARRAY['UNCHANGED'::text, 'CHANGED_CANDIDATE'::text, 'CONFLICT'::text])))`
- `cross_batch_identity_incoming_batch_id_incoming_sheet_inco_fkey` F: `FOREIGN KEY (incoming_batch_id, incoming_sheet, incoming_source_row_number) REFERENCES raw.source_row(batch_id, sheet, source_row_number)`
- `cross_batch_identity_incoming_content_sha256_check` C: `CHECK ((incoming_content_sha256 ~ '^[0-9a-f]{64}$'::text))`
- `cross_batch_identity_outcome_check` C: `CHECK ((outcome = ANY (ARRAY['NO_ACTION_UNCHANGED'::text, 'HELD_FOR_REVIEW'::text])))`
- `cross_batch_identity_pkey` P: `PRIMARY KEY (core_table, incoming_batch_id, incoming_sheet, incoming_source_row_number)`
- `cross_batch_identity_reference_batch_id_reference_sheet_re_fkey` F: `FOREIGN KEY (reference_batch_id, reference_sheet, reference_source_row_number) REFERENCES raw.source_row(batch_id, sheet, source_row_number)`
- `cross_batch_identity_reference_content_sha256_check` C: `CHECK ((reference_content_sha256 ~ '^[0-9a-f]{64}$'::text))`
- `cross_batch_identity_reference_kind_check` C: `CHECK ((reference_kind = ANY (ARRAY['CORE_ROW'::text, 'EARLIER_BATCH_ROW'::text])))`

### `staging.six_option_catalog` (4 columns, 0 source-mapped, created by 0007_six_column_candidates)

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `decision_id` | text | NO | C:six_option_catalog_decision_id_check P:six_option_catalog_pkey | - |
| 2 | `option_code` | text | NO | P:six_option_catalog_pkey | - |
| 3 | `option_status` | text | NO | C:six_option_catalog_option_status_check | - |
| 4 | `description` | text | NO | - | - |

Constraints:
- `six_option_catalog_decision_id_check` C: `CHECK ((decision_id = ANY (ARRAY['A-D1'::text, 'A-D2'::text, 'A-D3'::text, 'A-D4'::text, 'A-D5'::text, 'A-D6'::text])))`
- `six_option_catalog_option_status_check` C: `CHECK ((option_status = ANY (ARRAY['CANDIDATE'::text, 'CANDIDATE_NOT_RECOMMENDED'::text, 'REJECTED'::text])))`
- `six_option_catalog_pkey` P: `PRIMARY KEY (decision_id, option_code)`

### `staging.six_option_selection` (5 columns, 0 source-mapped, created by 0007_six_column_candidates)

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `decision_id` | text | NO | C:six_option_selection_decision_id_check F:six_option_selection_decision_id_selected_option_fkey P:six_option_selection_pkey | - |
| 2 | `selected_option` | text | YES | C:six_option_selection_check F:six_option_selection_decision_id_selected_option_fkey | - |
| 3 | `selected_by` | text | YES | C:six_option_selection_check | - |
| 4 | `selected_at` | timestamp with time zone | YES | C:six_option_selection_check | - |
| 5 | `note` | text | YES | - | - |

Constraints:
- `six_option_selection_check` C: `CHECK (((selected_option IS NULL) OR ((selected_by IS NOT NULL) AND (selected_at IS NOT NULL))))`
- `six_option_selection_decision_id_check` C: `CHECK ((decision_id = ANY (ARRAY['A-D1'::text, 'A-D2'::text, 'A-D3'::text, 'A-D4'::text, 'A-D5'::text, 'A-D6'::text])))`
- `six_option_selection_decision_id_selected_option_fkey` F: `FOREIGN KEY (decision_id, selected_option) REFERENCES staging.six_option_catalog(decision_id, option_code)`

### `staging.source_to_core_map` (8 columns, 0 source-mapped, created by 0006_dedupe_promotion)

| # | column | type | null | constraints | source |
|---:|---|---|---|---|---|
| 1 | `batch_id` | text | NO | F:source_to_core_map_batch_id_sheet_source_row_number_fkey P:source_to_core_map_pkey | - |
| 2 | `sheet` | text | NO | F:source_to_core_map_batch_id_sheet_source_row_number_fkey P:source_to_core_map_pkey | - |
| 3 | `source_row_number` | integer | NO | F:source_to_core_map_batch_id_sheet_source_row_number_fkey P:source_to_core_map_pkey | - |
| 4 | `core_table` | text | NO | P:source_to_core_map_pkey | - |
| 5 | `source_key` | text | YES | - | - |
| 6 | `dedupe_class` | text | NO | - | - |
| 7 | `outcome` | text | NO | C:source_to_core_map_outcome_check | - |
| 8 | `mapped_at` | timestamp with time zone | NO | - | - |

Constraints:
- `source_to_core_map_batch_id_sheet_source_row_number_fkey` F: `FOREIGN KEY (batch_id, sheet, source_row_number) REFERENCES raw.source_row(batch_id, sheet, source_row_number)`
- `source_to_core_map_outcome_check` C: `CHECK ((outcome = ANY (ARRAY['PROMOTED'::text, 'HELD_EXACT_DUPLICATE'::text, 'HELD_SUSPECTED_CONFLICT'::text, 'HELD_KEY_VARIANT_SUSPECTED'::text, 'HELD_PK_BLANK'::text, 'HELD_REQUIRED_BLANK'::text, 'HELD_ALREADY_IN_CORE'::text])))`
- `source_to_core_map_pkey` P: `PRIMARY KEY (batch_id, sheet, source_row_number, core_table)`

## Views (138)

`core.v_factory_po_display_projection`, `core.v_factory_po_document_projection`, `outbox.v_order_blocked`, `outbox.v_order_unsequenced`, `staging.land_amazon_daily_sales_snapshot`, `staging.land_amazon_inventory_health_snapshot`, `staging.land_amazon_inventory_snapshot`, `staging.land_amazon_monthly_sales_summary_snapshot`, `staging.land_amazon_weekly_sales_snapshot`, `staging.land_campaign_sku_lines`, `staging.land_campaigns`, `staging.land_carrier_import_job_details`, `staging.land_carrier_import_jobs`, `staging.land_carrier_lead_times`, `staging.land_carrier_rate_cards`, `staging.land_carrier_service_schedules`, `staging.land_carriers`, `staging.land_company_legal_entities`, `staging.land_document_template_fields`, `staging.land_document_templates`, `staging.land_external_sku_mappings`, `staging.land_factory_price_list`, `staging.land_factory_stock`, `staging.land_factory_stock_allocation_plans`, `staging.land_factory_stock_movements`, `staging.land_factory_stock_override_audit`, `staging.land_fc_regular_forecast`, `staging.land_fc_special_events`, `staging.land_fc_target_rules`, `staging.land_generated_documents`, `staging.land_import_batch_changes`, `staging.land_import_batches`, `staging.land_import_sync_issues`, `staging.land_import_sync_runs`, `staging.land_inventory_replenishment_daily_status`, `staging.land_inventory_replenishment_gap`, `staging.land_inventory_replenishment_overrides`, `staging.land_logistics_locations`, `staging.land_marketplace_skus`, `staging.land_marketplaces`, `staging.land_mixed_carton_rules`, `staging.land_order_planning_gap`, `staging.land_overseas_inventory_movements`, `staging.land_overseas_inventory_snapshot`, `staging.land_payment_terms_master`, `staging.land_pricing_change_log`, `staging.land_pricing_list`, `staging.land_product_features`, `staging.land_production_schedule`, `staging.land_purchase_order_lines`, `staging.land_purchase_orders`, `staging.land_recommendation_calculation_runs`, `staging.land_replenishment_route_rules`, `staging.land_request_order_allocation_draft_lines`, `staging.land_request_order_allocation_drafts`, `staging.land_request_order_line_sources`, `staging.land_request_order_lines`, `staging.land_request_order_po_links`, `staging.land_request_order_site_confirmations`, `staging.land_request_orders`, `staging.land_shipment_confirm_jobs`, `staging.land_shipment_events`, `staging.land_shipment_final_output_line_pos`, `staging.land_shipment_final_output_lines`, `staging.land_shipment_final_output_snapshots`, `staging.land_shipment_line_allocations`, `staging.land_shipment_lines`, `staging.land_shipment_plan_links`, `staging.land_shipment_revision_log`, `staging.land_shipment_route_template_nodes`, `staging.land_shipment_route_templates`, `staging.land_shipment_routes`, `staging.land_shipments`, `staging.land_shipping_allocation_draft_lines`, `staging.land_shipping_allocation_drafts`, `staging.land_shipping_plan_lines`, `staging.land_shipping_plans`, `staging.land_sku_details`, `staging.land_sku_handbook_summaries`, `staging.land_sku_regional_details`, `staging.land_supplier_price_list`, `staging.land_tax_rate_components`, `staging.land_tax_referral_rates`, `staging.land_warehouse_inbound_lines`, `staging.land_warehouse_inbound_package_items`, `staging.land_warehouse_inbound_packages`, `staging.land_warehouse_inbounds`, `staging.land_warehouse_integration_events`, `staging.land_warehouse_integrations`, `staging.land_warehouse_operation_integrations`, `staging.land_warehouse_outbound_allocations`, `staging.land_warehouse_outbound_lines`, `staging.land_warehouse_outbounds`, `staging.land_warehouse_receipt_lines`, `staging.land_warehouse_receipts`, `staging.land_warehouses`, `staging.v_cross_batch_held`, `staging.v_dedupe_all`, `staging.v_dedupe_company_legal_entities`, `staging.v_dedupe_exact_duplicate_candidate`, `staging.v_dedupe_marketplaces`, `staging.v_dedupe_purchase_order_lines`, `staging.v_dedupe_purchase_orders`, `staging.v_dedupe_request_order_lines`, `staging.v_dedupe_request_orders`, `staging.v_dedupe_shipment_line_allocations`, `staging.v_dedupe_shipment_lines`, `staging.v_dedupe_shipments`, `staging.v_dedupe_warehouse_receipt_lines`, `staging.v_dedupe_warehouse_receipts`, `staging.v_dedupe_warehouses`, `staging.v_exact_duplicate_rows`, `staging.v_fc_planning_new_active`, `staging.v_fc_planning_new_cand_d1retain_d4derive4b_d5derive`, `staging.v_fc_planning_new_cand_d1retain_d4derive4b_d5normalize`, `staging.v_fc_planning_new_cand_d1retain_d4derive4b_d5retain`, `staging.v_fc_planning_new_cand_d1retain_d4derive_d5derive`, `staging.v_fc_planning_new_cand_d1retain_d4derive_d5normalize`, `staging.v_fc_planning_new_cand_d1retain_d4derive_d5retain`, `staging.v_fc_planning_review_set`, `staging.v_header_drift`, `staging.v_id_candidate_columns`, `staging.v_multi_detail_purchase_order_lines`, `staging.v_multi_detail_request_order_lines`, `staging.v_multi_detail_shipment_line_allocations`, `staging.v_multi_detail_shipment_lines`, `staging.v_multi_detail_warehouse_receipt_lines`, `staging.v_raw_row_fingerprint`, `staging.v_six_d1_normalize`, `staging.v_six_d1_retain`, `staging.v_six_d2_retain`, `staging.v_six_d3_d4_derive_join`, `staging.v_six_d4_4b_condition_d1retain`, `staging.v_six_d5_options`, `staging.v_six_d6_options`, `staging.v_six_decision_status`, `staging.v_six_invariant_review_required`, `staging.v_six_source`
