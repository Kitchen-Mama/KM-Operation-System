-- tests/t04_core_cas.sql : CAS on core rows, PK, confirmed NOT NULL, lineage check (needs t03 promotion).
SELECT pg_temp.eq('T04.1 CAS update with the current version -> 1 row',
  pg_temp.rows($$UPDATE core.purchase_orders SET order_status = 'SYN-STATUS-X', sys_row_version = sys_row_version + 1
                 WHERE purchase_order_id = 'SYN-PO-0001' AND sys_row_version = 1$$), 1::bigint);
SELECT pg_temp.eq('T04.2 CAS update with a stale version -> 0 rows (EDIT_CONFLICT for the caller)',
  pg_temp.rows($$UPDATE core.purchase_orders SET order_status = 'SYN-STATUS-Y', sys_row_version = sys_row_version + 1
                 WHERE purchase_order_id = 'SYN-PO-0001' AND sys_row_version = 1$$), 0::bigint);
SELECT pg_temp.eq('T04.3 stale write did not apply', (SELECT order_status || '@' || sys_row_version FROM core.purchase_orders WHERE purchase_order_id = 'SYN-PO-0001'), 'SYN-STATUS-X@2'::text);
SELECT pg_temp.expect_error('T04.4 update without version increment refused',
  $$UPDATE core.purchase_orders SET note = 'SYN' WHERE purchase_order_id = 'SYN-PO-0001'$$, 'EDIT_CONFLICT_VERSION_NOT_INCREMENTED');
SELECT pg_temp.expect_error('T04.5 lineage is immutable',
  $$UPDATE core.purchase_orders SET sys_source_row_number = 3, sys_row_version = sys_row_version + 1 WHERE purchase_order_id = 'SYN-PO-0001'$$, 'LINEAGE_IMMUTABLE');
SELECT pg_temp.expect_error('T04.6 PK duplicate refused',
  $$INSERT INTO core.purchase_orders (purchase_order_id, po_no, sys_origin) VALUES ('SYN-PO-0001', 'SYN-PONO-X', 'SYNTHETIC_TEST')$$, '23505');
SELECT pg_temp.expect_error('T04.7 confirmed NOT NULL po_no (DBC-8)',
  $$INSERT INTO core.purchase_orders (purchase_order_id, po_no, sys_origin) VALUES ('SYN-PO-0100', NULL, 'SYNTHETIC_TEST')$$, '23502');
SELECT pg_temp.expect_error('T04.8 MIGRATED row without lineage refused',
  $$INSERT INTO core.purchase_orders (purchase_order_id, po_no, sys_origin) VALUES ('SYN-PO-0101', 'SYN-PONO-101', 'MIGRATED')$$, '23514');
SELECT pg_temp.expect_error('T04.9 lineage FK to a non-existent raw row refused',
  $$INSERT INTO core.purchase_orders (purchase_order_id, po_no, sys_origin, sys_import_batch_id, sys_source_sheet, sys_source_row_number)
    VALUES ('SYN-PO-0102', 'SYN-PONO-102', 'MIGRATED', 'SYN-BATCH-0001', 'purchase_orders', 777)$$, '23503');
-- No business FK: a PO line pointing at an unknown PO is accepted (FK BLOCKED_PENDING_DATA, not invented)
SELECT pg_temp.eq('T04.10 no invented business FK (orphan PO line accepted as SERVER/SYNTHETIC row)',
  pg_temp.rows($$INSERT INTO core.purchase_order_lines (purchase_order_line_id, purchase_order_id, sys_origin)
                 VALUES ('SYN-POL-0100', 'SYN-PO-NOT-THERE', 'SYNTHETIC_TEST')$$), 1::bigint);
-- transaction atomicity: two writes in one transaction, second fails -> neither persists
SELECT pg_temp.expect_error('T04.11 multi-statement transaction rolls back as a unit',
  $$UPDATE core.shipments SET status = 'SYN-SHIPPED', sys_row_version = sys_row_version + 1 WHERE shipment_id = 'SYN-SH-0001';
    INSERT INTO core.shipments (shipment_id, sys_origin) VALUES ('SYN-SH-0001', 'SYNTHETIC_TEST')$$, '23505');
SELECT pg_temp.eq('T04.12 first write of the failed transaction is gone',
  (SELECT status || '@' || sys_row_version FROM core.shipments WHERE shipment_id = 'SYN-SH-0001'), 'draft@1'::text);
