-- tests/t90_after_full_down.sql : run after every down migration (reverse order). The database must be back to
-- empty: no KM schema, no KM function, no extension. Proves the down scripts are complete.
SELECT pg_temp.eq('T90.1 no KM schema left',
  (SELECT count(*) FROM pg_namespace WHERE nspname IN ('raw','staging','core','jobs','outbox','audit')), 0::bigint);
SELECT pg_temp.eq('T90.2 no extension left besides plpgsql', (SELECT count(*) FROM pg_extension WHERE extname <> 'plpgsql'), 0::bigint);
SELECT pg_temp.eq('T90.3 no user tables anywhere outside system schemas',
  (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r','v','S','f','p','m') AND n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg\_%'), 0::bigint);
