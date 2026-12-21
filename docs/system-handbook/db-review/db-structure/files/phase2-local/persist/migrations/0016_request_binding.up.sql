-- 0016_request_binding.up.sql  (agent A, P2-SVC-ATOMIC-GATE, round 2026-12-18 c; applies AFTER 0001..0015)
-- ADDITIVE ONLY: one new table, two functions, four triggers. No existing row is rewritten, no constraint is weakened.
-- Disposable, loopback-only, synthetic-data databases only.
--
-- Why: the public service (persist/src/service.ts) authorizes a request and only THEN hands it to the job machine, whose
-- first registry write creates the jobs.po_document_job row (the first durable request_id -> PO link). In between,
-- another PO could take the same request_id, and the machine then answered about that other PO's record
-- (JOB_REQUEST_ID_CONTENT_MISMATCH carried its recorded fingerprint and state). Counterexample: ROUND/A/logs/01-*.
--
-- What: an immutable request_id -> purchase_order_id binding, written by the service INSIDE its authorization
-- transaction (compare-or-refuse via jobs.po_request_bind), and enforced again by the DB on every later write that
-- links a request_id to a PO (job row INSERT, regenerate command INSERT): a different PO is REQUEST_BINDING_MISMATCH.
-- The binding is append-only (no UPDATE / DELETE / TRUNCATE), like the job rows it protects (C 0008).

CREATE TABLE jobs.po_request_binding (
  request_id         text        PRIMARY KEY CHECK (request_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'),  -- [A:ENG-PK-BINDING]
  purchase_order_id  text        NOT NULL CHECK (purchase_order_id <> ''),                                 -- [A:ENG-NN-BINDING] text form (lease key form)
  bound_source       text        NOT NULL CHECK (bound_source IN ('SERVICE_GATE', 'JOB_INSERT', 'REGENERATE_COMMAND', 'BACKFILL_0016')),
  bound_by_claim     text,                                                                                 -- recorded only; NOT authority
  bound_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_po_request_binding_po ON jobs.po_request_binding (purchase_order_id);
CREATE TRIGGER tg_po_request_binding_append_only BEFORE UPDATE OR DELETE ON jobs.po_request_binding
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_po_request_binding_no_truncate BEFORE TRUNCATE ON jobs.po_request_binding
  FOR EACH STATEMENT EXECUTE FUNCTION audit.km_append_only();

-- Compare-or-refuse primitive. Inserts the binding when the request_id is free and returns the PO the request_id is
-- bound to (the given one, or the one bound earlier). READ COMMITTED: a concurrent uncommitted bind of the same id makes
-- this INSERT wait for that transaction; after it commits, ON CONFLICT DO NOTHING and the next statement (new
-- snapshot) returns that transaction's PO; after it rolls back, this INSERT proceeds. The caller compares.
CREATE FUNCTION jobs.po_request_bind(p_request_id text, p_purchase_order_id text, p_source text, p_claim text)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE v_po text;
BEGIN
  IF p_request_id IS NULL OR p_purchase_order_id IS NULL OR p_purchase_order_id = '' THEN
    PERFORM audit.km_raise('REQUEST_BINDING_ARGUMENT_INVALID');
  END IF;
  INSERT INTO jobs.po_request_binding (request_id, purchase_order_id, bound_source, bound_by_claim)
    VALUES (p_request_id, p_purchase_order_id, p_source, p_claim)
    ON CONFLICT (request_id) DO NOTHING;
  SELECT b.purchase_order_id INTO v_po FROM jobs.po_request_binding b WHERE b.request_id = p_request_id;
  RETURN v_po;
END $$;

-- Enforcement on every row that links a request_id to a PO. AFTER INSERT, so a duplicate request_id still fails on the
-- table's own primary / unique key first (unchanged error codes); only a NEW row for an id bound to ANOTHER PO is
-- refused here. The error text carries the code only (no PO id). TG_ARGV[0] = bound_source for a first bind.
CREATE FUNCTION jobs.po_request_binding_enforce()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_po text;
BEGIN
  v_po := jobs.po_request_bind(NEW.request_id, NEW.purchase_order_id, TG_ARGV[0], NULL);
  IF v_po IS DISTINCT FROM NEW.purchase_order_id THEN
    PERFORM audit.km_raise('REQUEST_BINDING_MISMATCH', TG_TABLE_NAME);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER tg_po_document_job_request_binding AFTER INSERT ON jobs.po_document_job
  FOR EACH ROW EXECUTE FUNCTION jobs.po_request_binding_enforce('JOB_INSERT');
CREATE TRIGGER tg_po_document_regenerate_command_request_binding AFTER INSERT ON jobs.po_document_regenerate_command
  FOR EACH ROW EXECUTE FUNCTION jobs.po_request_binding_enforce('REGENERATE_COMMAND');

-- Backfill from the rows that already link a request_id to a PO (new table only; the source rows are not touched).
-- A request_id whose job row and regenerate command name different POs is contradictory legacy data: refuse (fail
-- closed) instead of choosing one; an operator must decide.
DO $$
DECLARE v_bad bigint;
BEGIN
  SELECT count(*) INTO v_bad FROM jobs.po_document_job j JOIN jobs.po_document_regenerate_command c ON c.request_id = j.request_id
   WHERE c.purchase_order_id IS DISTINCT FROM j.purchase_order_id;
  IF v_bad > 0 THEN
    PERFORM audit.km_raise('UP_REFUSED_REQUEST_BINDING_CONFLICT', v_bad || ' request ids');
  END IF;
END $$;
INSERT INTO jobs.po_request_binding (request_id, purchase_order_id, bound_source)
  SELECT j.request_id, j.purchase_order_id, 'BACKFILL_0016' FROM jobs.po_document_job j;
INSERT INTO jobs.po_request_binding (request_id, purchase_order_id, bound_source)
  SELECT c.request_id, c.purchase_order_id, 'BACKFILL_0016' FROM jobs.po_document_regenerate_command c
  ON CONFLICT (request_id) DO NOTHING;
