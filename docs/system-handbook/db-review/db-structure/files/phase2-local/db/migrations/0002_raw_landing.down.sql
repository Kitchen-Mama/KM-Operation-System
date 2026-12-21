-- 0002_raw_landing.down.sql : rollback of the raw layer DDL. This is a schema rollback of a disposable
-- database, not a data deletion path: DROP TABLE is the only way these append-only tables go away.
DROP TABLE IF EXISTS raw.source_cell;
DROP TABLE IF EXISTS raw.source_row;
DROP TABLE IF EXISTS raw.import_batch;
DROP TABLE IF EXISTS raw.header_column;
DROP TABLE IF EXISTS raw.header_snapshot;
