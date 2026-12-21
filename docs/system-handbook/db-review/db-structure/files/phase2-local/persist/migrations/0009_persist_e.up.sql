-- 0009_persist_e.up.sql  (agent E, P2-LOCAL-PERSIST, round 2026-12-18; applies AFTER C's 0001..0008)
-- ADDITIVE ONLY (CONTRACT-jobs.md: "new nullable column / new table"). Nothing of C's migrations is edited.
-- Disposable, loopback-only, synthetic-data databases only.

-- 1. The job's attempt record (PO_JOB_RECORD_V1 attempts[i]: render_key, render_digest, drift basis, error, took_over,
--    closed_by, ...) kept with the row, so registry.get() returns what the job wrote. Informational: C's guard still makes
--    a closed attempt row (including this column) immutable and re-checks the lease token on every write.
ALTER TABLE jobs.po_document_attempt ADD COLUMN detail jsonb;  -- [E:ENG-ATTEMPT-DETAIL] nullable

-- 2. Explicit regeneration command (J6). A deliberate re-render is a separate command with its own reference; a new
--    request_id alone never implies regeneration. The registry adapter reads this table when the request reaches its
--    first render intent and then inserts the REGENERATE content claim (generation = max + 1, C's CHECKs apply).
CREATE TABLE jobs.po_document_regenerate_command (
  command_ref       text        PRIMARY KEY CHECK (command_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'),   -- [E:ENG-PK]
  request_id        text        NOT NULL UNIQUE CHECK (request_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'),  -- [E:ENG-UQ] one request per command
  purchase_order_id text        NOT NULL,
  actor_id_claim    text,                                                                                   -- recorded only; NOT authority
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER tg_po_document_regenerate_command_append_only BEFORE UPDATE OR DELETE ON jobs.po_document_regenerate_command
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
