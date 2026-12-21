-- 0001_schemas.up.sql
-- KM Phase 2 local DB candidate (P2-LOCAL-DB, round 2026-12-18, pin dc5d7afd).
-- Plain PostgreSQL >= 13 (Supabase-compatible). No extension is created anywhere in this set:
-- sha256() and gen_random_uuid() are core built-ins since PostgreSQL 11 / 13.
-- Disposable, loopback-only, synthetic-data databases only (see ../README.md).

CREATE SCHEMA IF NOT EXISTS raw;      -- verbatim source cells + header snapshots (append-only)
CREATE SCHEMA IF NOT EXISTS staging;  -- per-sheet text views, dedupe classification, six-column candidates
CREATE SCHEMA IF NOT EXISTS core;     -- decided mainline entities (MVP slices S1-S4) only
CREATE SCHEMA IF NOT EXISTS jobs;     -- PO document job registry, attempts, lease/fencing
CREATE SCHEMA IF NOT EXISTS outbox;   -- command receipts + outbox events
CREATE SCHEMA IF NOT EXISTS audit;    -- append-only audit log + migration ledger

-- Migration ledger, written by tools/run_db_tests.cjs after each up/down.
CREATE TABLE IF NOT EXISTS audit.schema_migrations (
  migration_id  text        PRIMARY KEY,                                        -- [C:ENG-PK-LEDGER]
  applied_at    timestamptz NOT NULL DEFAULT now(),                             -- [C:ENG-NN-LEDGER]
  file_sha256   text        NOT NULL CHECK (file_sha256 ~ '^[0-9a-f]{64}$')     -- [C:ENG-NN-LEDGER] [C:ENG-CK-HEX64]
);

-- Shared helper: raise with a stable error code text (used by triggers).
CREATE OR REPLACE FUNCTION audit.km_raise(p_code text, p_detail text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '%', p_code USING DETAIL = coalesce(p_detail, ''), ERRCODE = 'P0001';
END $$;

-- Shared trigger: append-only tables refuse UPDATE / DELETE / TRUNCATE.
CREATE OR REPLACE FUNCTION audit.km_append_only()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM audit.km_raise('APPEND_ONLY_TABLE', TG_TABLE_SCHEMA || '.' || TG_TABLE_NAME || ' ' || TG_OP);
  RETURN NULL;
END $$;

-- Shared helper: sha256 hex of text (UTF-8).
CREATE OR REPLACE FUNCTION audit.km_sha256_hex(p text)
RETURNS text LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT encode(sha256(convert_to(p, 'UTF8')), 'hex')
$$;
