-- 0011_source_masters.down.sql  (agent B) exact reverse of the up file. Drops only objects 0011 created.
DROP FUNCTION IF EXISTS core.km_po_source_lock(text);
DROP FUNCTION IF EXISTS core.km_po_source_version(text);
DROP FUNCTION IF EXISTS core.km_source_rows(text, text);
DROP TABLE IF EXISTS staging.column_map_core_b0011;
DROP TABLE IF EXISTS ref."document_templates";
DROP TABLE IF EXISTS core."sku_details";
DROP SCHEMA IF EXISTS ref;
