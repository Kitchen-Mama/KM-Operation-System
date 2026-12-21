-- 0001_schemas.down.sql : reverses 0001 only. Every later down must have run first
-- (DROP SCHEMA without CASCADE fails if anything else is still inside: that is intended).
DROP FUNCTION IF EXISTS audit.km_sha256_hex(text);
DROP FUNCTION IF EXISTS audit.km_append_only();
DROP FUNCTION IF EXISTS audit.km_raise(text, text);
DROP TABLE IF EXISTS audit.schema_migrations;
DROP SCHEMA IF EXISTS audit;
DROP SCHEMA IF EXISTS outbox;
DROP SCHEMA IF EXISTS jobs;
DROP SCHEMA IF EXISTS core;
DROP SCHEMA IF EXISTS staging;
DROP SCHEMA IF EXISTS raw;
