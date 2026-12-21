-- catalog_indexes.sql (lane F, round h). Supplement to E's catalog_query.sql: pg_constraint does not list unique INDEXES (partial or not).
-- Read-only. Run only against a disposable 127.0.0.1 database (catalog_real.test.cjs does).
SELECT coalesce(json_agg(json_build_object('schema', n.nspname, 'table', t.relname, 'name', i.relname, 'unique', x.indisunique,
                                           'primary', x.indisprimary, 'valid', x.indisvalid, 'def', pg_get_indexdef(x.indexrelid))
                         ORDER BY n.nspname, t.relname, i.relname), '[]'::json)
FROM pg_index x
JOIN pg_class i ON i.oid = x.indexrelid
JOIN pg_class t ON t.oid = x.indrelid
JOIN pg_namespace n ON n.oid = t.relnamespace
WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg_toast%';
