-- fixtures/0001_syn_seed.sql : SYNTHETIC data only (every id / value prefixed SYN- or a vocabulary literal).
-- Not derived from any real row. Uses the real header registry snapshot (header names only) so the staging
-- views pivot exactly like a real export would. Run after all up migrations, in the same psql session as tests/.

INSERT INTO raw.import_batch (batch_id, header_snapshot_id, source_name, is_synthetic, data_authorization)
VALUES ('SYN-BATCH-0001', 'SNAP-LIVE-ROW1-20261217', 'SYN fixture 0001 (hand-written)', true, 'SYNTHETIC_ONLY');

-- Helper (session-local): one source row from a {header: value} object. JSON null = BLANK cell (no value),
-- "" = EMPTY_STRING, number = NUMBER, other = TEXT. Unknown header -> error (no silent drop).
CREATE FUNCTION pg_temp.syn_row(p_batch text, p_sheet text, p_row integer, p_cells jsonb)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  k text; v jsonb; idx integer; snap text;
BEGIN
  SELECT b.header_snapshot_id INTO snap FROM raw.import_batch b WHERE b.batch_id = p_batch;
  IF snap IS NULL THEN RAISE EXCEPTION 'SYN fixture: unknown batch %', p_batch; END IF;
  INSERT INTO raw.source_row (batch_id, header_snapshot_id, sheet, source_row_number, row_identity)
  VALUES (p_batch, snap, p_sheet, p_row, p_sheet || '!R' || p_row);
  FOR k, v IN SELECT e.key, e.value FROM jsonb_each(p_cells) e LOOP
    idx := NULL;
    SELECT h.column_index INTO idx FROM raw.header_column h
     WHERE h.header_snapshot_id = snap AND h.sheet = p_sheet AND btrim(h.header_text) = k;
    IF idx IS NULL THEN RAISE EXCEPTION 'SYN fixture: unknown header %.%', p_sheet, k; END IF;
    INSERT INTO raw.source_cell (batch_id, header_snapshot_id, sheet, source_row_number, column_index, original_value, cell_kind)
    VALUES (p_batch, snap, p_sheet, p_row, idx,
            CASE WHEN jsonb_typeof(v) = 'null' THEN NULL ELSE v #>> '{}' END,
            CASE WHEN jsonb_typeof(v) = 'null' THEN 'BLANK'
                 WHEN v #>> '{}' = '' THEN 'EMPTY_STRING'
                 WHEN jsonb_typeof(v) = 'number' THEN 'NUMBER'
                 ELSE 'TEXT' END);
  END LOOP;
END $$;

-- Masters
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'company_legal_entities', 2, '{"company_legal_entity_id":"SYN-CLE-1","company":"SYN-CO-A","legal_name":"SYN Legal A"}');
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'warehouses', 2, '{"warehouse_id":"SYN-WH-F1","company":"SYN-CO-A","is_factory_warehouse":"TRUE","warehouse_purpose":"GENERAL"}');
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'warehouses', 3, '{"warehouse_id":"SYN-WH-O1","company":"SYN-CO-B","is_factory_warehouse":"FALSE","warehouse_purpose":"REFURBISH"}');
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'marketplaces', 2, '{"marketplace_id":"SYN-MP-1","company":"SYN-CO-A","country":"SYN-C1","marketplace":"SYN-M1"}');

-- purchase_orders: dedupe classes
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'purchase_orders', 2,  '{"purchase_order_id":"SYN-PO-0001","po_no":"SYN-PONO-1","warehouse_id":"SYN-WH-F1","order_status":"draft"}');
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'purchase_orders', 3,  '{"purchase_order_id":"SYN-PO-0002","po_no":"SYN-PONO-2","order_status":"draft"}');
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'purchase_orders', 4,  '{"purchase_order_id":"SYN-PO-0002","po_no":"SYN-PONO-2","order_status":"draft"}');
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'purchase_orders', 5,  '{"purchase_order_id":"SYN-PO-0003","po_no":"SYN-PONO-3","order_status":"draft"}');
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'purchase_orders', 6,  '{"purchase_order_id":"SYN-PO-0003","po_no":"SYN-PONO-3","order_status":"issued"}');
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'purchase_orders', 7,  '{"purchase_order_id":"syn-po-0004","po_no":"SYN-PONO-4"}');
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'purchase_orders', 8,  '{"purchase_order_id":"SYN-PO-0004 ","po_no":"SYN-PONO-4"}');
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'purchase_orders', 9,  '{"purchase_order_id":"","po_no":"SYN-PONO-9"}');
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'purchase_orders', 10, '{"purchase_order_id":"SYN-PO-0005","po_no":null}');
-- same key, different company: NOT an exact duplicate (company is part of the content) -> conflict, held
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'purchase_orders', 11, '{"purchase_order_id":"SYN-PO-0006","po_no":"SYN-PONO-6","company":"SYN-CO-A"}');
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'purchase_orders', 12, '{"purchase_order_id":"SYN-PO-0006","po_no":"SYN-PONO-6","company":"SYN-CO-B"}');

-- purchase_order_lines: legal multi-detail (same PO + SKU, different company / line id) and projection cases
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'purchase_order_lines', 2, '{"purchase_order_line_id":"SYN-POL-0001","purchase_order_id":"SYN-PO-0001","sku":"SYN-SKU-A","company":"SYN-CO-A","ordered_qty":10}');
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'purchase_order_lines', 3, '{"purchase_order_line_id":"SYN-POL-0002","purchase_order_id":"SYN-PO-0001","sku":"SYN-SKU-A","company":"SYN-CO-B","ordered_qty":5}');
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'purchase_order_lines', 4, '{"purchase_order_line_id":"SYN-POL-0003","purchase_order_id":"SYN-PO-0001","sku":"SYN-SKU-B","company":"SYN-CO-A","ordered_qty":7}');
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'purchase_order_lines', 5, '{"purchase_order_line_id":"SYN-POL-0004","purchase_order_id":"SYN-PO-0001","sku":"SYN-SKU-B","company":"SYN-CO-A","ordered_qty":""}');

-- request / shipment / allocation / receipt: promotion path
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'request_orders', 2, '{"request_order_id":"SYN-RO-0001","company":"SYN-CO-A","warehouse_id":"SYN-WH-F1"}');
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'request_order_lines', 2, '{"request_order_line_id":"SYN-ROL-0001","request_order_id":"SYN-RO-0001","sku":"SYN-SKU-A","company":"SYN-CO-A","request_month":"2026-01"}');
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'request_order_lines', 3, '{"request_order_line_id":"SYN-ROL-0002","request_order_id":"SYN-RO-0001","sku":"SYN-SKU-A","company":"SYN-CO-A","request_month":"2026-02"}');
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'shipments', 2, '{"shipment_id":"SYN-SH-0001","company":"SYN-CO-A","status":"draft","source_warehouse_id":"SYN-WH-F1"}');
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'shipment_lines', 2, '{"shipment_line_id":"SYN-SHL-0001","shipment_id":"SYN-SH-0001","sku":"SYN-SKU-A","shipment_qty":3}');
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'shipment_line_allocations', 2, '{"shipment_line_allocation_id":"SYN-SLA-0001","shipment_line_id":"SYN-SHL-0001","purchase_order_line_id":"SYN-POL-0001","sku":"SYN-SKU-A","allocated_qty":3}');
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'warehouse_receipts', 2, '{"warehouse_receipt_id":"SYN-WR-0001","warehouse_id":"SYN-WH-O1"}');
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'warehouse_receipt_lines', 2, '{"warehouse_receipt_line_id":"SYN-WRL-0001","warehouse_receipt_id":"SYN-WR-0001","sku":"SYN-SKU-A","received_qty":3}');

-- Six-column cases: listings
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'marketplace_skus', 2, '{"marketplace_sku_id":"SYN-MS-1","sku":"SYN-SKU-A","site_sku":"SYN-SITE-A","inventory_condition":"NEW"}');
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'marketplace_skus', 3, '{"marketplace_sku_id":"SYN-MS-2","sku":"SYN-SKU-A","site_sku":"SYN-SITE-A2","inventory_condition":"LIKE_NEW"}');
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'marketplace_skus', 4, '{"marketplace_sku_id":"SYN-MS-3","sku":"SYN-SKU-B","site_sku":"SYN-SITE-B","inventory_condition":" new"}');
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'marketplace_skus', 5, '{"marketplace_sku_id":"SYN-MS-4","sku":"SYN-SKU-C","site_sku":"SYN-SITE-C","inventory_condition":null}');

-- Six-column cases: FC rows (expected planning membership documented in tests/t05_six_columns.sql)
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'fc_regular_forecast', 2,  '{"forecast_id":"SYN-FC-01","year":"2026","sku":"SYN-SKU-A","marketplace_sku_id":"SYN-MS-1","site_sku":"SYN-SITE-A","inventory_condition":"NEW","forecast_binding_status":"BOUND"}');
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'fc_regular_forecast', 3,  '{"forecast_id":"SYN-FC-02","year":"2027","sku":"SYN-SKU-A","marketplace_sku_id":"SYN-MS-1","site_sku":"SYN-SITE-A","inventory_condition":"NEW","forecast_binding_status":"REVIEW_REQUIRED"}');
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'fc_regular_forecast', 4,  '{"forecast_id":"SYN-FC-03","year":"2028","sku":"SYN-SKU-A","marketplace_sku_id":"SYN-MS-1","site_sku":"SYN-SITE-A","inventory_condition":"NEW","forecast_binding_status":" review_required "}');
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'fc_regular_forecast', 5,  '{"forecast_id":"SYN-FC-04","year":"2029","sku":"SYN-SKU-A","marketplace_sku_id":"SYN-MS-1","site_sku":"SYN-SITE-A","inventory_condition":"NEW","forecast_binding_status":"bound"}');
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'fc_regular_forecast', 6,  '{"forecast_id":"SYN-FC-05","year":"2026","sku":"SYN-SKU-A","marketplace_sku_id":"SYN-MS-2","site_sku":"SYN-SITE-A2","inventory_condition":"LIKE_NEW","forecast_binding_status":"BOUND"}');
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'fc_regular_forecast', 7,  '{"forecast_id":"SYN-FC-06","year":"2026","sku":"SYN-SKU-D","marketplace_sku_id":"","site_sku":"","inventory_condition":"","forecast_binding_status":""}');
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'fc_regular_forecast', 8,  '{"forecast_id":"SYN-FC-07","year":"2030","sku":"SYN-SKU-A","marketplace_sku_id":"SYN-MS-1","site_sku":"SYN-SITE-A","inventory_condition":"LIKE_NEW","forecast_binding_status":"BOUND"}');
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'fc_regular_forecast', 9,  '{"forecast_id":"SYN-FC-08","year":"2026","sku":"SYN-SKU-B","marketplace_sku_id":"SYN-MS-3","site_sku":"SYN-SITE-B","inventory_condition":"NEW","forecast_binding_status":"BOUND"}');
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'fc_regular_forecast', 10, '{"forecast_id":"SYN-FC-09","year":"2026","sku":"SYN-SKU-E","marketplace_sku_id":"SYN-MS-ORPHAN","site_sku":"SYN-SITE-E","inventory_condition":"NEW","forecast_binding_status":"BOUND"}');
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'fc_regular_forecast', 11, '{"forecast_id":"SYN-FC-11","year":"2031","sku":"SYN-SKU-A","marketplace_sku_id":"SYN-MS-1","site_sku":"SYN-SITE-A","inventory_condition":null,"forecast_binding_status":"BOUND"}');

-- sku_details: legacy condition (rollback-only)
SELECT pg_temp.syn_row('SYN-BATCH-0001', 'sku_details', 2, '{"sku":"SYN-SKU-A","legacy_inventory_condition":"LIKE_NEW"}');
