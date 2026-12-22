# ERD：工程 FK 關係圖（候選，未核准不外傳）

> 由 `<LF>/tools/dict_erd.cjs`（第 m 輪 S3 以同一邏輯、改指第 m 輪輸入重產） 從 P25 static `KEYS-CONSTRAINTS.csv`（未 drop 的 FOREIGN KEY）產生，並與 P13 `SCHEMA-DICTIONARY.md` 的 catalog `F:` 行逐條比對。
> FK：static 82、catalog 82；只在 static 0、只在 catalog 0。
> **只有工程 FK（lineage、命令／收據、出貨工程表 → core.shipments 等）。業務 FK 未驗證：core 表之間 0 條 FK（0005 header：all BLOCKED_PENDING_DATA）。** 圖上的線不代表業務關係已核准。

Mermaid 實體名 = `schema__table`（`.` 改 `__`）。邊標籤 = 子表 FK 欄位。

```mermaid
erDiagram
  core__shipment_lines ||--o{ ship__reservation_source_lineage : "shipment_line_id"
  core__shipment_lines ||--o{ ship__stock_reservations : "shipment_line_id"
  core__shipments ||--o{ ship_cancel__draft_cancellations : "shipment_id"
  core__shipments ||--o{ ship_ready_cancel__external_op_facts : "shipment_id"
  core__shipments ||--o{ ship__plan_shipment_links : "shipment_id"
  core__shipments ||--o{ ship__stock_reservations : "shipment_id"
  jobs__po_document_job ||--o{ jobs__local_artifact : "render_key"
  jobs__po_document_job ||--o{ jobs__po_document_attempt : "request_id"
  jobs__po_document_job ||--o{ jobs__po_document_content_claim : "request_id"
  jobs__po_document_job ||--o{ jobs__po_document_job_history : "request_id"
  jobs__po_job_state ||--o{ jobs__po_document_job : "state"
  jobs__po_job_state ||--o{ jobs__po_job_transition_rule : "to_state"
  outbox__command_receipts ||--o{ audit__audit_log : "command_receipt_id"
  outbox__command_receipts ||--o{ outbox__outbox_events : "command_receipt_id"
  outbox__command_receipts ||--o{ ship_approve__approval_commands : "command_receipt_id"
  outbox__command_receipts ||--o{ ship_cancel__draft_cancellations : "command_receipt_id"
  outbox__command_receipts ||--o{ ship_cancel__reservation_releases : "command_receipt_id"
  outbox__command_receipts ||--o{ ship_confirm__reservation_consumptions : "command_receipt_id"
  outbox__command_receipts ||--o{ ship_confirm__shipment_confirmations : "command_receipt_id"
  outbox__command_receipts ||--o{ ship_ready_cancel__external_op_facts : "command_receipt_id"
  outbox__command_receipts ||--o{ ship_ready_cancel__ready_cancel_evidence : "command_receipt_id"
  outbox__command_receipts ||--o{ ship__plan_shipment_links : "command_receipt_id"
  outbox__command_receipts ||--o{ ship__reservation_source_lineage : "command_receipt_id"
  outbox__command_receipts ||--o{ ship__stock_reservations : "command_receipt_id"
  outbox__delivery_attempt ||--o{ outbox__delivery_receipt : "event_id, attempt_no"
  outbox__outbox_events ||--o{ outbox__delivery_attempt : "event_id"
  outbox__outbox_events ||--o{ outbox__delivery_receipt : "event_id"
  outbox__outbox_events ||--o{ outbox__event_sequence : "event_id"
  raw__header_column ||--o{ raw__source_cell : "header_snapshot_id, sheet, column_index"
  raw__header_snapshot ||--o{ raw__header_column : "header_snapshot_id"
  raw__header_snapshot ||--o{ raw__import_batch : "header_snapshot_id"
  raw__import_batch ||--o{ raw__source_cell : "batch_id, header_snapshot_id"
  raw__import_batch ||--o{ raw__source_row : "batch_id, header_snapshot_id"
  raw__source_row ||--o{ core__company_legal_entities : "sys_import_batch_id, sys_source_sheet, sys_source_row_number"
  raw__source_row ||--o{ core__marketplaces : "sys_import_batch_id, sys_source_sheet, sys_source_row_number"
  raw__source_row ||--o{ core__purchase_order_lines : "sys_import_batch_id, sys_source_sheet, sys_source_row_number"
  raw__source_row ||--o{ core__purchase_orders : "sys_import_batch_id, sys_source_sheet, sys_source_row_number"
  raw__source_row ||--o{ core__request_order_lines : "sys_import_batch_id, sys_source_sheet, sys_source_row_number"
  raw__source_row ||--o{ core__request_orders : "sys_import_batch_id, sys_source_sheet, sys_source_row_number"
  raw__source_row ||--o{ core__shipment_line_allocations : "sys_import_batch_id, sys_source_sheet, sys_source_row_number"
  raw__source_row ||--o{ core__shipment_lines : "sys_import_batch_id, sys_source_sheet, sys_source_row_number"
  raw__source_row ||--o{ core__shipments : "sys_import_batch_id, sys_source_sheet, sys_source_row_number"
  raw__source_row ||--o{ core__sku_details : "sys_import_batch_id, sys_source_sheet, sys_source_row_number"
  raw__source_row ||--o{ core__warehouse_receipt_lines : "sys_import_batch_id, sys_source_sheet, sys_source_row_number"
  raw__source_row ||--o{ core__warehouse_receipts : "sys_import_batch_id, sys_source_sheet, sys_source_row_number"
  raw__source_row ||--o{ core__warehouses : "sys_import_batch_id, sys_source_sheet, sys_source_row_number"
  raw__source_row ||--o{ raw__source_cell : "batch_id, sheet, source_row_number"
  raw__source_row ||--o{ ref__document_templates : "sys_import_batch_id, sys_source_sheet, sys_source_row_number"
  raw__source_row ||--o{ staging__cross_batch_identity : "incoming_batch_id, incoming_sheet, incoming_source_row_number"
  raw__source_row ||--o{ staging__cross_batch_identity : "reference_batch_id, reference_sheet, reference_source_row_number"
  raw__source_row ||--o{ staging__source_to_core_map : "batch_id, sheet, source_row_number"
  ship_cancel__draft_cancellations ||--o{ ship_cancel__reservation_releases : "cancellation_id"
  ship_cancel__draft_cancellations ||--o{ ship_ready_cancel__ready_cancel_evidence : "cancellation_id"
  ship_cancel__draft_cancellations ||--o{ ship__plan_shipment_links : "ended_by_cancellation_id"
  ship_confirm__shipment_confirmations ||--o{ ship_confirm__reservation_consumptions : "confirmation_id"
  ship_ready_cancel__external_op_facts ||--o{ ship_ready_cancel__ready_cancel_evidence : "fact_id"
  ship_writer__authority_openings ||--o{ ship_writer__handover_packets : "opening_id"
  ship_writer__authority_openings ||--o{ ship_writer__stock_adjustment_decisions : "opening_id"
  ship_writer__authority_openings ||--o{ ship_writer__stock_adjustments : "opening_id"
  ship_writer__handover_packets ||--o{ ship_writer__handover_acks : "packet_id"
  ship_writer__opening_bootstraps ||--o{ ship_writer__authority_openings : "bootstrap_id"
  ship_writer__pool_writer_transitions ||--o{ ship_writer__authority_openings : "transition_seq"
  ship_writer__pool_writer_transitions ||--o{ ship_writer__opening_bootstraps : "transition_seq"
  ship_writer__stock_adjustments ||--o{ ship_writer__stock_adjustment_decisions : "adjustment_id"
  ship__plan_input_lines ||--o{ ship__reservation_source_lineage : "shipping_plan_line_id"
  ship__plan_input_lines ||--o{ ship__stock_reservations : "shipping_plan_line_id"
  ship__plan_input ||--o{ ship__plan_input_lines : "shipping_plan_id"
  ship__plan_input ||--o{ ship__plan_shipment_links : "shipping_plan_id"
  ship__plan_input ||--o{ ship__stock_reservations : "shipping_plan_id"
  ship__source_listing_rows ||--o{ ship__reservation_source_lineage : "listing_snapshot_id, listing_source_row_id"
  ship__source_snapshots ||--o{ ship__source_heads : "snapshot_id, source_kind"
  ship__source_snapshots ||--o{ ship__source_listing_rows : "snapshot_id"
  ship__source_snapshots ||--o{ ship__source_stock_ledger_rows : "snapshot_id"
  ship__source_snapshots ||--o{ ship__source_stock_rows : "snapshot_id"
  ship__source_snapshots ||--o{ ship__source_warehouse_rows : "snapshot_id"
  ship__source_stock_rows ||--o{ ship__reservation_source_lineage : "stock_snapshot_id, stock_source_row_id"
  ship__source_warehouse_rows ||--o{ ship__reservation_source_lineage : "warehouse_snapshot_id, warehouse_source_row_id"
  ship__stock_pools ||--o{ ship__reservation_source_lineage : "stock_pool_id"
  ship__stock_pools ||--o{ ship__stock_reservations : "stock_pool_id"
  staging__column_map ||--o{ staging__column_map_core_b0011 : "sheet, column_index"
  staging__column_map ||--o{ staging__column_type_approval : "sheet, column_index"
  staging__six_option_catalog ||--o{ staging__six_option_selection : "decision_id, selected_option"
```

## 沒有任何 FK 的表（14）

`audit.schema_migrations`、`core.marketplace_sku_listing_history_unapproved`、`jobs.lease`、`jobs.po_document_regenerate_command`、`jobs.po_request_binding`、`jobs.po_service_call_effect`、`outbox.aggregate_counter`、`outbox.ordered_event_type`、`ship_approval.plan_approvals`、`ship_writer.adjust_principals`、`ship_writer.bootstrap_approvers`、`ship_writer.enforcement_modes`、`ship_writer.gs_legacy_write_intents`、`ship_writer.pool_writers`。

## 分類

- core/ref → raw.source_row（lineage：sys_import_batch_id, sys_source_sheet, sys_source_row_number）：14 條。
- core/ref → core/ref（業務關係）：0 條。
- 其他（raw 內部、staging、jobs／outbox／audit、ship* 工程表）：68 條。
