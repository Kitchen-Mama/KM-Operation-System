-- 0029_ship_ready_cancel.up.sql  (lane D, round h, 2026-12-19; applies AFTER 0001..0028)
-- CANDIDATE, local only, synthetic data only. NOT deployed. Owner decision D-U22 (doc 22; ready_to_ship cancel = C):
-- a ready_to_ship shipment that is not Confirmed may be cancelled ONLY when the Server can verify that external logistics
-- work has NOT STARTED. STARTED or UNKNOWN is always refused and goes to named manual handling. UNKNOWN is never
-- NOT_STARTED. A status name, a frontend checkbox, a note or a self-reported actor is never evidence.
-- Commands: ship/src/external_ops.ts (SHIP.SHIPMENT.EXTERNAL_OPS_FACT.V1: the injected trusted adapter's observation is
-- recorded under the shipment row lock) and ship/src/ready_cancel.ts (SHIP.SHIPMENT.READY_CANCEL.V1).
--
-- Objects (schema ship_ready_cancel; nothing added to schema ship, so ship stays 12 tables / 6 functions; no foreign key
-- into ship.*, so agent C's out-of-order 0014 / 0017 down + up keeps working):
--   * ship_ready_cancel.external_op_facts: append-only ledger of external-ops observations per shipment. fact_seq is the
--     Server version (1, 2, 3 ... per shipment, CAS by the insert trigger); source_version is the adapter's own version
--     and must grow. STARTED is terminal (a later NOT_STARTED is refused). Only synthetic sources (SYN-EXTOPS-*) can be
--     recorded: no real external source exists until a later migration admits one (default deny in the DB as well).
--     The insert trigger takes the shipment row lock itself, so a fact can never slip between a cancel / Confirm that
--     holds that lock and its commit.
--   * ship_ready_cancel.ready_cancel_evidence: one row per ready_to_ship cancellation: which fact (the latest, NOT_STARTED,
--     fresh) the cancel relied on. Its insert trigger re-derives every fact from the cancellation (same transaction),
--     the shipment, the fact ledger and the receipt.
--   * a DEFERRED constraint trigger on ship_cancel.draft_cancellations: at COMMIT, a cancellation whose prior status is
--     not 'draft' must have its evidence row, and only 'draft' / 'ready_to_ship' are cancellable prior statuses.
-- The 1A record shape (OD-20261218-01, 0021 ck_ship_cancel_1a_only) is reused for the cancellation and its releases:
-- release with the cancel, plan open for a new draft (D-U22 keeps 1A). A shipment with a confirmation or a consumption
-- can never get evidence (never undo SHIPMENT_OUT).
-- Down: 0029_ship_ready_cancel.down.sql (refuses while facts / evidence exist unless the disposable-only flag is set).

CREATE SCHEMA ship_ready_cancel;

CREATE TABLE ship_ready_cancel.external_op_facts (
  fact_id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_id         text        NOT NULL REFERENCES core.shipments (shipment_id),
  fact_seq            bigint      NOT NULL CHECK (fact_seq >= 1),
  op_state            text        NOT NULL CHECK (op_state IN ('NOT_STARTED', 'STARTED')),     -- UNKNOWN is never recorded: no fact = UNKNOWN
  source_id           text        NOT NULL CHECK (source_id ~ '^SYN-EXTOPS-[A-Za-z0-9._-]{1,48}$'),   -- synthetic trusted adapters only
  source_version      bigint      NOT NULL CHECK (source_version >= 1),
  source_ref          text        CHECK (source_ref IS NULL OR source_ref ~ '^SYN-[A-Za-z0-9._:-]{1,96}$'),
  observed_at         timestamptz NOT NULL,
  recorded_by         text        NOT NULL CHECK (recorded_by ~ '^SYN-[A-Za-z0-9._-]{1,64}$'),
  command_receipt_id  uuid        NOT NULL UNIQUE REFERENCES outbox.command_receipts (receipt_id),
  created_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_ship_ready_cancel_fact_seq UNIQUE (shipment_id, fact_seq),
  CONSTRAINT uq_ship_ready_cancel_fact_source_version UNIQUE (shipment_id, source_id, source_version)
);
COMMENT ON TABLE ship_ready_cancel.external_op_facts IS 'External logistics work observations per shipment (D-U22), recorded by SHIP.SHIPMENT.EXTERNAL_OPS_FACT.V1 from the injected trusted adapter only (synthetic SYN-EXTOPS-* sources only; no real adapter exists). fact_seq = Server version; STARTED is terminal. Append-only. [NO_SOURCE_MAP: runtime system table written only by the server command; GS has no external-ops fact (12_ lets any pre-dispatch status be cancelled, 12_:1759), not migrated.]';
CREATE INDEX ix_ship_ready_cancel_facts_shipment ON ship_ready_cancel.external_op_facts (shipment_id, fact_seq);
CREATE TRIGGER tg_ship_ready_cancel_facts_append_only BEFORE UPDATE OR DELETE ON ship_ready_cancel.external_op_facts
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_ship_ready_cancel_facts_no_truncate BEFORE TRUNCATE ON ship_ready_cancel.external_op_facts
  FOR EACH STATEMENT EXECUTE FUNCTION audit.km_append_only();

CREATE OR REPLACE FUNCTION ship_ready_cancel.fact_check()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE prev ship_ready_cancel.external_op_facts%ROWTYPE; found_prev boolean; rc outbox.command_receipts%ROWTYPE;
BEGIN
  -- the shipment row lock: the same boundary as cancel / mark-ready / Confirm (they all hold it FOR UPDATE)
  PERFORM 1 FROM core.shipments WHERE shipment_id = NEW.shipment_id FOR UPDATE;
  IF NOT FOUND THEN PERFORM audit.km_raise('EXTOPS_SHIPMENT_NOT_FOUND', NEW.shipment_id); END IF;
  SELECT * INTO prev FROM ship_ready_cancel.external_op_facts WHERE shipment_id = NEW.shipment_id ORDER BY fact_seq DESC LIMIT 1;
  found_prev := FOUND;
  IF NEW.fact_seq <> (CASE WHEN found_prev THEN prev.fact_seq + 1 ELSE 1 END) THEN
    PERFORM audit.km_raise('EXTOPS_FACT_SEQ_NOT_NEXT', NEW.shipment_id || ' ' || NEW.fact_seq);
  END IF;
  IF found_prev THEN
    IF NEW.source_id <> prev.source_id THEN PERFORM audit.km_raise('EXTOPS_SOURCE_CHANGED', NEW.shipment_id); END IF;
    IF NEW.source_version <= prev.source_version THEN PERFORM audit.km_raise('EXTOPS_SOURCE_VERSION_NOT_NEWER', NEW.shipment_id || ' ' || NEW.source_version || '<=' || prev.source_version); END IF;
    IF prev.op_state = 'STARTED' AND NEW.op_state = 'NOT_STARTED' THEN PERFORM audit.km_raise('EXTOPS_STARTED_IS_TERMINAL', NEW.shipment_id); END IF;
    IF NEW.observed_at < prev.observed_at THEN PERFORM audit.km_raise('EXTOPS_OBSERVED_AT_REGRESSED', NEW.shipment_id); END IF;
  END IF;
  IF NEW.observed_at > now() + interval '5 minutes' THEN PERFORM audit.km_raise('EXTOPS_OBSERVED_IN_FUTURE', NEW.shipment_id); END IF;
  SELECT * INTO rc FROM outbox.command_receipts WHERE receipt_id = NEW.command_receipt_id;
  IF NOT FOUND OR rc.command_type <> 'SHIPMENT_EXTERNAL_OPS_FACT_V1' OR rc.entity_id IS DISTINCT FROM NEW.shipment_id OR rc.actor_id IS DISTINCT FROM NEW.recorded_by OR rc.outcome_class <> 'COMMITTED' THEN
    PERFORM audit.km_raise('EXTOPS_RECEIPT_MISMATCH', NEW.shipment_id);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tg_ship_ready_cancel_facts_check BEFORE INSERT ON ship_ready_cancel.external_op_facts
  FOR EACH ROW EXECUTE FUNCTION ship_ready_cancel.fact_check();

CREATE TABLE ship_ready_cancel.ready_cancel_evidence (
  cancellation_id      uuid        PRIMARY KEY REFERENCES ship_cancel.draft_cancellations (cancellation_id),
  shipment_id          text        NOT NULL UNIQUE,
  fact_id              uuid        NOT NULL UNIQUE REFERENCES ship_ready_cancel.external_op_facts (fact_id),
  fact_seq             bigint      NOT NULL CHECK (fact_seq >= 1),
  source_id            text        NOT NULL,
  source_version       bigint      NOT NULL CHECK (source_version >= 1),
  max_evidence_age_ms  bigint      NOT NULL CHECK (max_evidence_age_ms BETWEEN 1000 AND 86400000),
  evidence_age_ms      bigint      NOT NULL CHECK (evidence_age_ms >= 0),
  owner_decision       text        NOT NULL CHECK (owner_decision = 'D-U22'),
  command_receipt_id   uuid        NOT NULL UNIQUE REFERENCES outbox.command_receipts (receipt_id),
  created_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_ship_ready_cancel_evidence_fresh CHECK (evidence_age_ms <= max_evidence_age_ms)
);
COMMENT ON TABLE ship_ready_cancel.ready_cancel_evidence IS 'One row per ready_to_ship cancellation (D-U22): the external-ops NOT_STARTED fact (latest, fresh, Server version) the cancel relied on. Append-only. [NO_SOURCE_MAP: runtime system table written only by the server command; GS keeps no such evidence (12_:1759), not migrated.]';
CREATE TRIGGER tg_ship_ready_cancel_evidence_append_only BEFORE UPDATE OR DELETE ON ship_ready_cancel.ready_cancel_evidence
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_ship_ready_cancel_evidence_no_truncate BEFORE TRUNCATE ON ship_ready_cancel.ready_cancel_evidence
  FOR EACH STATEMENT EXECUTE FUNCTION audit.km_append_only();

CREATE OR REPLACE FUNCTION ship_ready_cancel.evidence_check()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE c ship_cancel.draft_cancellations%ROWTYPE; f ship_ready_cancel.external_op_facts%ROWTYPE; st text; last_seq bigint; started bigint; age bigint; n bigint; rc outbox.command_receipts%ROWTYPE;
BEGIN
  SELECT * INTO c FROM ship_cancel.draft_cancellations WHERE cancellation_id = NEW.cancellation_id;
  IF NOT FOUND OR c.shipment_id <> NEW.shipment_id OR c.prior_status <> 'ready_to_ship' OR c.command_receipt_id <> NEW.command_receipt_id THEN
    PERFORM audit.km_raise('READY_CANCEL_EVIDENCE_CANCELLATION_MISMATCH', NEW.shipment_id);
  END IF;
  -- the cancellation and the status move were written in THIS transaction (a cancellation written earlier is never adopted)
  IF (SELECT x.xmin FROM ship_cancel.draft_cancellations x WHERE x.cancellation_id = NEW.cancellation_id) IS DISTINCT FROM xid(pg_current_xact_id())
     OR (SELECT x.xmin FROM core.shipments x WHERE x.shipment_id = NEW.shipment_id) IS DISTINCT FROM xid(pg_current_xact_id()) THEN
    PERFORM audit.km_raise('READY_CANCEL_EVIDENCE_NOT_THIS_TRANSACTION', NEW.shipment_id);
  END IF;
  SELECT status INTO st FROM core.shipments WHERE shipment_id = NEW.shipment_id;
  IF st IS DISTINCT FROM 'cancelled' THEN PERFORM audit.km_raise('READY_CANCEL_EVIDENCE_STATUS_NOT_CANCELLED', NEW.shipment_id); END IF;
  -- never undo a consumption: a confirmed / consumed shipment can never get ready-cancel evidence
  SELECT (SELECT count(*) FROM ship_confirm.shipment_confirmations WHERE shipment_id = NEW.shipment_id) + (SELECT count(*) FROM ship_confirm.reservation_consumptions WHERE shipment_id = NEW.shipment_id) INTO n;
  IF n > 0 THEN PERFORM audit.km_raise('READY_CANCEL_EVIDENCE_SHIPMENT_CONSUMED', NEW.shipment_id); END IF;
  SELECT * INTO f FROM ship_ready_cancel.external_op_facts WHERE fact_id = NEW.fact_id;
  IF NOT FOUND OR f.shipment_id <> NEW.shipment_id OR f.fact_seq <> NEW.fact_seq OR f.source_id <> NEW.source_id OR f.source_version <> NEW.source_version THEN
    PERFORM audit.km_raise('READY_CANCEL_EVIDENCE_FACT_MISMATCH', NEW.shipment_id);
  END IF;
  SELECT max(fact_seq), count(*) FILTER (WHERE op_state = 'STARTED') INTO last_seq, started FROM ship_ready_cancel.external_op_facts WHERE shipment_id = NEW.shipment_id;
  IF last_seq IS DISTINCT FROM f.fact_seq THEN PERFORM audit.km_raise('READY_CANCEL_EVIDENCE_NOT_LATEST', NEW.shipment_id || ' ' || f.fact_seq || '/' || coalesce(last_seq::text, 'NULL')); END IF;
  IF f.op_state <> 'NOT_STARTED' OR started > 0 THEN PERFORM audit.km_raise('READY_CANCEL_EVIDENCE_STARTED', NEW.shipment_id); END IF;
  age := floor(extract(epoch FROM (now() - f.observed_at)) * 1000)::bigint;
  IF age < 0 THEN age := 0; END IF;
  IF NEW.evidence_age_ms <> age OR age > NEW.max_evidence_age_ms THEN
    PERFORM audit.km_raise('READY_CANCEL_EVIDENCE_STALE', NEW.shipment_id || ' age ' || age || ' max ' || NEW.max_evidence_age_ms);
  END IF;
  SELECT * INTO rc FROM outbox.command_receipts WHERE receipt_id = NEW.command_receipt_id;
  IF NOT FOUND OR rc.command_type <> 'SHIPMENT_READY_CANCEL_V1' OR rc.entity_id IS DISTINCT FROM NEW.shipment_id OR rc.outcome_class <> 'COMMITTED' OR rc.actor_id IS DISTINCT FROM c.cancelled_by THEN
    PERFORM audit.km_raise('READY_CANCEL_EVIDENCE_RECEIPT_MISMATCH', NEW.shipment_id);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tg_ship_ready_cancel_evidence_check BEFORE INSERT ON ship_ready_cancel.ready_cancel_evidence
  FOR EACH ROW EXECUTE FUNCTION ship_ready_cancel.evidence_check();

-- at COMMIT: a non-draft cancellation needs its evidence; nothing but draft / ready_to_ship is a cancellable prior status
CREATE OR REPLACE FUNCTION ship_ready_cancel.cancellation_needs_evidence()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.prior_status NOT IN ('draft', 'ready_to_ship') THEN
    PERFORM audit.km_raise('READY_CANCEL_PRIOR_STATUS_REFUSED', NEW.shipment_id || ' ' || NEW.prior_status);
  END IF;
  IF NEW.prior_status = 'ready_to_ship' AND NOT EXISTS (SELECT 1 FROM ship_ready_cancel.ready_cancel_evidence e WHERE e.cancellation_id = NEW.cancellation_id) THEN
    PERFORM audit.km_raise('READY_CANCEL_EVIDENCE_MISSING', NEW.shipment_id);
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER tg_ship_cancel_cancellations_zz_ready_evidence AFTER INSERT ON ship_cancel.draft_cancellations
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ship_ready_cancel.cancellation_needs_evidence();
