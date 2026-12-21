-- tests/t02_raw_traceability.sql : raw lineage, append-only, FK and cell-kind checks (needs fixtures).
SELECT pg_temp.ok('T02.1 fixture batch is synthetic',
  (SELECT is_synthetic AND data_authorization = 'SYNTHETIC_ONLY' FROM raw.import_batch WHERE batch_id = 'SYN-BATCH-0001'));
SELECT pg_temp.eq('T02.2 every raw row has a row_identity "<sheet>!R<n>"',
  (SELECT count(*) FROM raw.source_row WHERE row_identity <> sheet || '!R' || source_row_number), 0::bigint);
-- blank vs empty string survive into the staging view
SELECT pg_temp.ok('T02.3 BLANK cell -> NULL in staging view',
  (SELECT po_no IS NULL FROM staging.land_purchase_orders WHERE purchase_order_id = 'SYN-PO-0005'));
SELECT pg_temp.ok('T02.4 EMPTY_STRING cell -> '''' in staging view',
  (SELECT purchase_order_id = '' FROM staging.land_purchase_orders WHERE _source_row_number = 9));
SELECT pg_temp.ok('T02.5 trailing-space key kept verbatim',
  EXISTS (SELECT 1 FROM staging.land_purchase_orders WHERE purchase_order_id = 'SYN-PO-0004 '));
SELECT pg_temp.ok('T02.6 numeric cell kept as verbatim text',
  (SELECT ordered_qty = '10' FROM staging.land_purchase_order_lines WHERE purchase_order_line_id = 'SYN-POL-0001'));
SELECT pg_temp.eq('T02.7 header drift for fixture batch', (SELECT count(*) FROM staging.v_header_drift WHERE batch_id = 'SYN-BATCH-0001'), 0::bigint);

SELECT pg_temp.expect_error('T02.8 UPDATE raw.source_cell refused',
  $$UPDATE raw.source_cell SET original_value = 'X' WHERE batch_id = 'SYN-BATCH-0001'$$, 'APPEND_ONLY_TABLE');
SELECT pg_temp.expect_error('T02.9 DELETE raw.source_row refused',
  $$DELETE FROM raw.source_row WHERE batch_id = 'SYN-BATCH-0001'$$, 'APPEND_ONLY_TABLE');
SELECT pg_temp.expect_error('T02.10 TRUNCATE raw.source_cell refused',
  $$TRUNCATE raw.source_cell$$, 'APPEND_ONLY_TABLE');
SELECT pg_temp.expect_error('T02.11 DELETE raw.header_column refused',
  $$DELETE FROM raw.header_column$$, 'APPEND_ONLY_TABLE');
SELECT pg_temp.expect_error('T02.12 FK: cell without source row',
  $$INSERT INTO raw.source_cell VALUES ('SYN-BATCH-0001','SNAP-LIVE-ROW1-20261217','purchase_orders',999,1,'SYN-X','TEXT')$$, '23503');
SELECT pg_temp.expect_error('T02.13 FK: cell on a column index not in the header snapshot',
  $$INSERT INTO raw.source_cell VALUES ('SYN-BATCH-0001','SNAP-LIVE-ROW1-20261217','purchase_orders',2,999,'SYN-X','TEXT')$$, '23503');
SELECT pg_temp.expect_error('T02.14 CHECK: BLANK cell with a value',
  $$INSERT INTO raw.source_row VALUES ('SYN-BATCH-0001','SNAP-LIVE-ROW1-20261217','purchase_orders',900,'purchase_orders!R900');
    INSERT INTO raw.source_cell VALUES ('SYN-BATCH-0001','SNAP-LIVE-ROW1-20261217','purchase_orders',900,1,'SYN-X','BLANK')$$, '23514');
SELECT pg_temp.expect_error('T02.15 CHECK: EMPTY_STRING kind with non-empty value',
  $$INSERT INTO raw.source_row VALUES ('SYN-BATCH-0001','SNAP-LIVE-ROW1-20261217','purchase_orders',901,'purchase_orders!R901');
    INSERT INTO raw.source_cell VALUES ('SYN-BATCH-0001','SNAP-LIVE-ROW1-20261217','purchase_orders',901,1,'SYN-X','EMPTY_STRING')$$, '23514');
SELECT pg_temp.expect_error('T02.16 PK: duplicate source row',
  $$INSERT INTO raw.source_row VALUES ('SYN-BATCH-0001','SNAP-LIVE-ROW1-20261217','purchase_orders',2,'purchase_orders!R2')$$, '23505');
SELECT pg_temp.expect_error('T02.17 batch synthetic flag must match authorization',
  $$INSERT INTO raw.import_batch (batch_id, header_snapshot_id, source_name, is_synthetic, data_authorization)
    VALUES ('SYN-BATCH-BAD','SNAP-LIVE-ROW1-20261217','x', false, 'SYNTHETIC_ONLY')$$, '23514');
SELECT pg_temp.eq('T02.18 failed statements left no rows', (SELECT count(*) FROM raw.source_row WHERE source_row_number >= 900), 0::bigint);
