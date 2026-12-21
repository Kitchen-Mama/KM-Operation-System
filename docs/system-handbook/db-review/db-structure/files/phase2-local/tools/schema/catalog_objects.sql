-- catalog_objects.sql (lane F, round h). Read-only: user triggers and user functions of a disposable database.
SELECT json_build_object(
  'triggers', (SELECT coalesce(json_agg(json_build_object('schema', n.nspname, 'table', c.relname, 'name', g.tgname, 'constraint_trigger', g.tgconstraint <> 0, 'enabled', g.tgenabled)
                                         ORDER BY n.nspname, c.relname, g.tgname), '[]'::json)
               FROM pg_trigger g JOIN pg_class c ON c.oid = g.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
               WHERE NOT g.tgisinternal AND n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg_toast%'),
  'functions', (SELECT coalesce(json_agg(json_build_object('schema', n.nspname, 'name', p.proname, 'kind', p.prokind) ORDER BY n.nspname, p.proname, p.oid), '[]'::json)
                FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg_toast%'
                  AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e'))
);
