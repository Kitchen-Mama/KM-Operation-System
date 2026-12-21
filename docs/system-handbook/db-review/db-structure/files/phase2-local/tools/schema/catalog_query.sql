-- catalog_query.sql (lane E, round g). Read-only catalog dump for schema_coverage.cjs --catalog.
-- Run ONLY against a disposable 127.0.0.1 database that has migrations 0001..NNNN applied (integrator, under the PG lock):
--   psql -X -At -v ON_ERROR_STOP=1 -d <disposable db url> -f catalog_query.sql -o <out>/catalog.json
SELECT json_build_object(
  'columns', (SELECT coalesce(json_agg(json_build_object('schema', c.table_schema, 'table', c.table_name, 'column', c.column_name,
                                                         'type', c.data_type, 'nullable', c.is_nullable)
                                       ORDER BY c.table_schema, c.table_name, c.ordinal_position), '[]'::json)
              FROM information_schema.columns c
              WHERE c.table_schema NOT IN ('pg_catalog', 'information_schema') AND c.table_schema NOT LIKE 'pg_toast%'),
  'rls', (SELECT coalesce(json_agg(json_build_object('schema', n.nspname, 'table', t.relname, 'rls', t.relrowsecurity, 'force', t.relforcerowsecurity)), '[]'::json)
          FROM pg_class t JOIN pg_namespace n ON n.oid = t.relnamespace
          WHERE t.relkind IN ('r', 'p') AND n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg_toast%'),
  'policies', (SELECT coalesce(json_agg(row_to_json(p)), '[]'::json) FROM pg_policies p),
  'constraints', (SELECT coalesce(json_agg(json_build_object('schema', n.nspname, 'table', t.relname, 'name', k.conname, 'type', k.contype,
                                                             'def', pg_get_constraintdef(k.oid))), '[]'::json)
                  FROM pg_constraint k JOIN pg_class t ON t.oid = k.conrelid JOIN pg_namespace n ON n.oid = t.relnamespace
                  WHERE n.nspname NOT IN ('pg_catalog', 'information_schema'))
);
