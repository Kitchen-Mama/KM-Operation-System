-- 0005_core_mainline.down.sql (GENERATED)
DROP TABLE IF EXISTS core."warehouse_receipt_lines";
DROP TABLE IF EXISTS core."warehouse_receipts";
DROP TABLE IF EXISTS core."shipment_line_allocations";
DROP TABLE IF EXISTS core."shipment_lines";
DROP TABLE IF EXISTS core."shipments";
DROP TABLE IF EXISTS core."purchase_order_lines";
DROP TABLE IF EXISTS core."purchase_orders";
DROP TABLE IF EXISTS core."request_order_lines";
DROP TABLE IF EXISTS core."request_orders";
DROP TABLE IF EXISTS core."marketplaces";
DROP TABLE IF EXISTS core."warehouses";
DROP TABLE IF EXISTS core."company_legal_entities";
DROP FUNCTION IF EXISTS core.km_row_version_guard();
