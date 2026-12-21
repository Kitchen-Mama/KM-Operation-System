-- tests/t01_structure.sql : schema objects, header registry coverage (2,306) and no extensions.
SELECT pg_temp.eq('T01.1 schemas present', (SELECT count(*) FROM pg_namespace WHERE nspname IN ('raw','staging','core','jobs','outbox','audit')), 6::bigint);
SELECT pg_temp.eq('T01.2 header registry rows', (SELECT count(*) FROM raw.header_column WHERE header_snapshot_id = 'SNAP-LIVE-ROW1-20261217'), 2306::bigint);
SELECT pg_temp.eq('T01.3 column_map rows', (SELECT count(*) FROM staging.column_map), 2306::bigint);
SELECT pg_temp.eq('T01.4 distinct sheets', (SELECT count(DISTINCT sheet) FROM staging.column_map), 92::bigint);
SELECT pg_temp.eq('T01.5 land views', (SELECT count(*) FROM information_schema.views WHERE table_schema = 'staging' AND table_name LIKE 'land\_%'), 92::bigint);
-- every header lands as a real column of its staging view (catalog check, not a text check)
SELECT pg_temp.eq('T01.6 every header is a staging view column',
  (SELECT count(*) FROM staging.column_map m
     JOIN information_schema.columns c ON c.table_schema = 'staging' AND c.table_name = 'land_' || m.sheet AND c.column_name = m.staging_column),
  2306::bigint);
SELECT pg_temp.eq('T01.7 core tables (12 mainline + 1 unapproved history)',
  (SELECT count(*) FROM information_schema.tables WHERE table_schema = 'core' AND table_type = 'BASE TABLE'), 13::bigint);
SELECT pg_temp.eq('T01.8 implemented core columns match column_map',
  (SELECT count(*) FROM staging.column_map m JOIN information_schema.columns c
      ON c.table_schema = 'core' AND 'core.' || c.table_name = m.core_table AND c.column_name = m.core_column),
  (SELECT count(*) FROM staging.column_map WHERE core_status = 'IMPLEMENTED_TEXT_CANDIDATE'));
SELECT pg_temp.eq('T01.9 core business columns are all text',
  (SELECT count(*) FROM staging.column_map m JOIN information_schema.columns c
      ON c.table_schema = 'core' AND 'core.' || c.table_name = m.core_table AND c.column_name = m.core_column
    WHERE c.data_type <> 'text'), 0::bigint);
SELECT pg_temp.eq('T01.10 six-column rows pending', (SELECT count(*) FROM staging.column_map WHERE core_status = 'PENDING_DECISION_SIX_COLUMN'), 6::bigint);
SELECT pg_temp.eq('T01.11 no extension besides plpgsql', (SELECT count(*) FROM pg_extension WHERE extname <> 'plpgsql'), 0::bigint);
-- no business FK on core tables: only the lineage FK (sys_import_batch_id ...) -> raw.source_row
SELECT pg_temp.eq('T01.12 core FKs are lineage-only',
  (SELECT count(*) FROM pg_constraint k JOIN pg_namespace n ON n.oid = k.connamespace
    WHERE n.nspname = 'core' AND k.contype = 'f' AND k.confrelid <> 'raw.source_row'::regclass), 0::bigint);
SELECT pg_temp.eq('T01.13 no business UNIQUE on core tables',
  (SELECT count(*) FROM pg_constraint k JOIN pg_namespace n ON n.oid = k.connamespace WHERE n.nspname = 'core' AND k.contype = 'u'), 0::bigint);
SELECT pg_temp.eq('T01.14 core NOT NULL business columns = po_no only',
  (SELECT string_agg(c.table_name || '.' || c.column_name, ',') FROM information_schema.columns c
    WHERE c.table_schema = 'core' AND c.is_nullable = 'NO' AND c.column_name NOT LIKE 'sys\_%'
      AND c.table_name <> 'marketplace_sku_listing_history_unapproved'
      AND NOT EXISTS (SELECT 1 FROM information_schema.table_constraints tc
                        JOIN information_schema.key_column_usage ku ON ku.constraint_name = tc.constraint_name AND ku.table_schema = tc.table_schema
                       WHERE tc.table_schema = 'core' AND tc.table_name = c.table_name AND tc.constraint_type = 'PRIMARY KEY'
                         AND ku.column_name = c.column_name)),
  'purchase_orders.po_no'::text);
