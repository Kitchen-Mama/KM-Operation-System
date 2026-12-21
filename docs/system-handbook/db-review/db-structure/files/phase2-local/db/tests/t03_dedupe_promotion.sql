-- tests/t03_dedupe_promotion.sql : dedupe = classification only; promotion holds every non-unique row; no row lost.
SELECT pg_temp.eq('T03.1 PO UNIQUE_KEY rows', (SELECT count(*) FROM staging.v_dedupe_purchase_orders WHERE dedupe_class = 'UNIQUE_KEY'), 2::bigint);  -- PO-0001, PO-0005
SELECT pg_temp.eq('T03.2 PO EXACT_DUPLICATE rows (PO-0002 x2)', (SELECT count(*) FROM staging.v_dedupe_purchase_orders WHERE dedupe_class = 'EXACT_DUPLICATE'), 2::bigint);
SELECT pg_temp.eq('T03.3 PO SUSPECTED_CONFLICT rows (PO-0003 status, PO-0006 company)',
  (SELECT count(*) FROM staging.v_dedupe_purchase_orders WHERE dedupe_class = 'SUSPECTED_CONFLICT'), 4::bigint);
SELECT pg_temp.ok('T03.4 different company is never an exact duplicate',
  (SELECT bool_and(dedupe_class = 'SUSPECTED_CONFLICT') FROM staging.v_dedupe_purchase_orders WHERE source_key = 'SYN-PO-0006'));
SELECT pg_temp.eq('T03.5 PO KEY_VARIANT_SUSPECTED rows', (SELECT count(*) FROM staging.v_dedupe_purchase_orders WHERE dedupe_class = 'KEY_VARIANT_SUSPECTED'), 2::bigint);
SELECT pg_temp.eq('T03.6 PO PK_BLANK rows', (SELECT count(*) FROM staging.v_dedupe_purchase_orders WHERE dedupe_class = 'PK_BLANK'), 1::bigint);
SELECT pg_temp.eq('T03.7 exact-duplicate survivor is a candidate only',
  (SELECT string_agg(DISTINCT status, ',') FROM staging.v_dedupe_exact_duplicate_candidate), 'CANDIDATE_ONLY_NOT_APPLIED'::text);

-- promote every core table
SELECT pg_temp.eq('T03.8 promote purchase_orders (promoted, held)',
  (SELECT promoted::text || '/' || held::text FROM staging.promote_purchase_orders('SYN-BATCH-0001')), '1/10'::text);
SELECT pg_temp.eq('T03.9 PO-0005 held: confirmed NOT NULL po_no is blank',
  (SELECT outcome FROM staging.source_to_core_map WHERE core_table = 'core.purchase_orders' AND source_key = 'SYN-PO-0005'), 'HELD_REQUIRED_BLANK'::text);
SELECT pg_temp.eq('T03.10 promote purchase_order_lines', (SELECT promoted::text || '/' || held::text FROM staging.promote_purchase_order_lines('SYN-BATCH-0001')), '4/0'::text);
SELECT pg_temp.eq('T03.11 promote company_legal_entities', (SELECT promoted FROM staging.promote_company_legal_entities('SYN-BATCH-0001')), 1::bigint);
SELECT pg_temp.eq('T03.12 promote warehouses', (SELECT promoted FROM staging.promote_warehouses('SYN-BATCH-0001')), 2::bigint);
SELECT pg_temp.eq('T03.13 promote marketplaces', (SELECT promoted FROM staging.promote_marketplaces('SYN-BATCH-0001')), 1::bigint);
SELECT pg_temp.eq('T03.14 promote request_orders', (SELECT promoted FROM staging.promote_request_orders('SYN-BATCH-0001')), 1::bigint);
SELECT pg_temp.eq('T03.15 promote request_order_lines', (SELECT promoted FROM staging.promote_request_order_lines('SYN-BATCH-0001')), 2::bigint);
SELECT pg_temp.eq('T03.16 promote shipments', (SELECT promoted FROM staging.promote_shipments('SYN-BATCH-0001')), 1::bigint);
SELECT pg_temp.eq('T03.17 promote shipment_lines', (SELECT promoted FROM staging.promote_shipment_lines('SYN-BATCH-0001')), 1::bigint);
SELECT pg_temp.eq('T03.18 promote shipment_line_allocations', (SELECT promoted FROM staging.promote_shipment_line_allocations('SYN-BATCH-0001')), 1::bigint);
SELECT pg_temp.eq('T03.19 promote warehouse_receipts', (SELECT promoted FROM staging.promote_warehouse_receipts('SYN-BATCH-0001')), 1::bigint);
SELECT pg_temp.eq('T03.20 promote warehouse_receipt_lines', (SELECT promoted FROM staging.promote_warehouse_receipt_lines('SYN-BATCH-0001')), 1::bigint);

SELECT pg_temp.eq('T03.21 no source row lost: map rows = raw rows for the 12 core sheets',
  (SELECT count(*) FROM staging.source_to_core_map WHERE batch_id = 'SYN-BATCH-0001'),
  (SELECT count(*) FROM raw.source_row r WHERE r.batch_id = 'SYN-BATCH-0001'
     AND 'core.' || r.sheet IN (SELECT DISTINCT core_table FROM staging.column_map WHERE core_table IS NOT NULL)));
SELECT pg_temp.eq('T03.22 promoted rows = core rows with lineage',
  (SELECT count(*) FROM staging.source_to_core_map WHERE outcome = 'PROMOTED'),
  (SELECT (SELECT count(*) FROM core.purchase_orders) + (SELECT count(*) FROM core.purchase_order_lines)
        + (SELECT count(*) FROM core.company_legal_entities) + (SELECT count(*) FROM core.warehouses)
        + (SELECT count(*) FROM core.marketplaces) + (SELECT count(*) FROM core.request_orders)
        + (SELECT count(*) FROM core.request_order_lines) + (SELECT count(*) FROM core.shipments)
        + (SELECT count(*) FROM core.shipment_lines) + (SELECT count(*) FROM core.shipment_line_allocations)
        + (SELECT count(*) FROM core.warehouse_receipts) + (SELECT count(*) FROM core.warehouse_receipt_lines)));
SELECT pg_temp.ok('T03.23 core row carries its raw lineage',
  (SELECT sys_origin = 'MIGRATED' AND sys_import_batch_id = 'SYN-BATCH-0001' AND sys_source_sheet = 'purchase_orders' AND sys_source_row_number = 2
     FROM core.purchase_orders WHERE purchase_order_id = 'SYN-PO-0001'));
SELECT pg_temp.expect_error('T03.24 second promotion of the same batch refused',
  $$SELECT * FROM staging.promote_purchase_orders('SYN-BATCH-0001')$$, 'PROMOTION_ALREADY_RUN');
SELECT pg_temp.expect_error('T03.25 source_to_core_map is append-only',
  $$DELETE FROM staging.source_to_core_map$$, 'APPEND_ONLY_TABLE');

-- legal multi-detail: two lines same PO + SKU, different company -> both kept, listed, never merged
SELECT pg_temp.eq('T03.26 multi-detail lines for PO-0001/SKU-A',
  (SELECT count(*) FROM staging.v_multi_detail_purchase_order_lines WHERE parent_id = 'SYN-PO-0001' AND sku = 'SYN-SKU-A'), 2::bigint);
SELECT pg_temp.eq('T03.27 both lines exist in core storage',
  (SELECT count(*) FROM core.purchase_order_lines WHERE purchase_order_id = 'SYN-PO-0001' AND sku = 'SYN-SKU-A'), 2::bigint);
SELECT pg_temp.eq('T03.28 request lines differing by month are multi-detail, not merged',
  (SELECT count(DISTINCT request_month) FROM staging.v_multi_detail_request_order_lines WHERE parent_id = 'SYN-RO-0001'), 2::bigint);
-- factory document projection: one row per (PO, SKU), display only
SELECT pg_temp.eq('T03.29 projection rows (PO-0001: SKU-A, SKU-B)',
  (SELECT count(*) FROM core.v_factory_po_document_projection WHERE purchase_order_id = 'SYN-PO-0001'), 2::bigint);
SELECT pg_temp.eq('T03.30 projection SKU-A total 15 across companies',
  (SELECT ordered_qty_total FROM core.v_factory_po_document_projection WHERE purchase_order_id = 'SYN-PO-0001' AND sku = 'SYN-SKU-A'), 15::numeric);
SELECT pg_temp.eq('T03.31 projection SKU-B blank qty held, not summed',
  (SELECT qty_status || '|' || coalesce(ordered_qty_total::text, 'NULL') FROM core.v_factory_po_document_projection
    WHERE purchase_order_id = 'SYN-PO-0001' AND sku = 'SYN-SKU-B'), 'QTY_NOT_NUMERIC_OR_BLANK_HELD|NULL'::text);
SELECT pg_temp.eq('T03.32 raw rows untouched after classification + promotion',
  (SELECT count(*) FROM raw.source_row WHERE batch_id = 'SYN-BATCH-0001' AND sheet = 'purchase_orders'), 11::bigint);
