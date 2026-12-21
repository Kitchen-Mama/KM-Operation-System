-- 0003_header_registry.down.sql (GENERATED)
-- Drops the column map. The header snapshot rows live in append-only raw tables and are removed by 0002 down.
DROP TABLE IF EXISTS staging.column_map;
