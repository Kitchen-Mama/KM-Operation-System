-- 0015_outbox_ops.up.sql  (agent E, P2-OUTBOX-OPS, round 2026-12-18 c)
-- CANDIDATE, local only. Operational additions for the local outbox worker of 0012. Delivery target stays the explicitly
-- labelled LOCAL SYNTHETIC SINK only (NOT Drive, NOT e-mail, NOT any business API).
-- ADDITIVE ONLY: new tables, one AFTER INSERT trigger and new functions in schema outbox. No column, constraint or row
-- of 0001..0012 is changed; no existing row is rewritten (no backfill).
--
-- 1. Per-aggregate ORDER (opt-in). event_id idempotency is NOT an ordering guarantee: the plain 0012 claim can deliver
--    a later event of an aggregate before an earlier one (for example while the earlier one waits in retry backoff).
--    A consumer that needs order gets it from:
--      * outbox.ordered_event_type  - explicit registry of event types that need order. EMPTY by default. Which business
--        event types belong here is OWNER_PENDING; tests register SYN types only.
--      * outbox.event_sequence      - one gapless sequence number per (aggregate_type, aggregate_id) for events of a
--        registered type, assigned in the producer's transaction by an AFTER INSERT trigger. The counter row lock is
--        held until the producer commits, so numbers follow commit order and a rolled-back insert leaves no gap.
--      * outbox.km_ordered_claim    - like km_delivery_claim (0012) but a sequenced event is claimable only when every
--        earlier sequenced event of the same aggregate is DELIVERED. A later event is HELD BACK (stays in its state,
--        never claimed) while its predecessor is pending, in backoff, CLAIMED, HOLD_UNKNOWN or DEAD.
--        outbox.v_order_blocked lists what is held back and why. Skipping a DEAD/HOLD predecessor is OWNER_PENDING
--        (no function does it).
--    Events of a registered type inserted BEFORE the type was registered have no sequence row ("unsequenced legacy");
--    km_ordered_claim never claims them (v_order_unsequenced lists them).
-- 2. Lease release for a bounded loop's finally: outbox.km_ops_release_lease ends the caller's own lease early (fenced,
--    like renew). It does NOT close the attempt; the next claim takes it over as LEASE_EXPIRED_TAKEN_OVER and always
--    looks the sink up first, so a release never causes a blind second write.
--
-- Function names deliberately avoid the km_delivery_ prefix (0012's down/rebuild proofs count km_delivery% functions).
-- No object here depends on a 0012 table at DDL level (PL/pgSQL bodies only), so 0012 down/up can run while 0015 is
-- applied.

-- ---------------------------------------------------------------------------------------------------------------------
-- 1a. Registry of event types that need per-aggregate order (append-only).
-- ---------------------------------------------------------------------------------------------------------------------
CREATE TABLE outbox.ordered_event_type (
  event_type    text        PRIMARY KEY CHECK (event_type ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'),          -- [E:ENG-PK]
  registered_by text        NOT NULL CHECK (registered_by ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'),         -- [E:ENG-CK]
  note          text        NOT NULL CHECK (length(btrim(note)) > 0),                                       -- [E:ENG-CK]
  registered_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TRIGGER tg_ordered_event_type_append_only BEFORE UPDATE OR DELETE ON outbox.ordered_event_type
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();

-- ---------------------------------------------------------------------------------------------------------------------
-- 1b. Per-aggregate counter (one row per aggregate; only +1 updates; never deleted) and the sequence (append-only).
-- ---------------------------------------------------------------------------------------------------------------------
CREATE TABLE outbox.aggregate_counter (
  aggregate_type text   NOT NULL,
  aggregate_id   text   NOT NULL,
  last_seq       bigint NOT NULL CHECK (last_seq >= 1),                                                     -- [E:ENG-CK]
  PRIMARY KEY (aggregate_type, aggregate_id)                                                                -- [E:ENG-PK]
);
CREATE OR REPLACE FUNCTION outbox.km_aggregate_counter_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.aggregate_type <> OLD.aggregate_type OR NEW.aggregate_id <> OLD.aggregate_id OR NEW.last_seq <> OLD.last_seq + 1 THEN
    PERFORM audit.km_raise('AGGREGATE_COUNTER_STEP_INVALID', OLD.aggregate_type || '/' || OLD.aggregate_id || ' ' || OLD.last_seq || ' -> ' || NEW.last_seq);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tg_aggregate_counter_guard BEFORE UPDATE ON outbox.aggregate_counter
  FOR EACH ROW EXECUTE FUNCTION outbox.km_aggregate_counter_guard();
CREATE TRIGGER tg_aggregate_counter_no_delete BEFORE DELETE ON outbox.aggregate_counter
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();

CREATE TABLE outbox.event_sequence (
  event_id       uuid        PRIMARY KEY REFERENCES outbox.outbox_events (event_id),                       -- [E:ENG-PK] [E:ENG-FK]
  aggregate_type text        NOT NULL,
  aggregate_id   text        NOT NULL,
  aggregate_seq  bigint      NOT NULL CHECK (aggregate_seq >= 1),                                          -- [E:ENG-CK]
  assigned_at    timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (aggregate_type, aggregate_id, aggregate_seq)                                                      -- [E:ENG-UQ] one event per position
);
CREATE TRIGGER tg_event_sequence_append_only BEFORE UPDATE OR DELETE ON outbox.event_sequence
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();

-- Assign the next position in the producer's transaction (registered types only; other types are untouched).
CREATE OR REPLACE FUNCTION outbox.km_assign_aggregate_seq()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_seq bigint;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM outbox.ordered_event_type t WHERE t.event_type = NEW.event_type) THEN
    RETURN NULL;
  END IF;
  INSERT INTO outbox.aggregate_counter AS c (aggregate_type, aggregate_id, last_seq)
  VALUES (NEW.aggregate_type, NEW.aggregate_id, 1)
  ON CONFLICT (aggregate_type, aggregate_id) DO UPDATE SET last_seq = c.last_seq + 1
  RETURNING c.last_seq INTO v_seq;
  INSERT INTO outbox.event_sequence (event_id, aggregate_type, aggregate_id, aggregate_seq)
  VALUES (NEW.event_id, NEW.aggregate_type, NEW.aggregate_id, v_seq);
  RETURN NULL;
END $$;
CREATE TRIGGER tg_outbox_events_assign_seq AFTER INSERT ON outbox.outbox_events
  FOR EACH ROW EXECUTE FUNCTION outbox.km_assign_aggregate_seq();

-- ---------------------------------------------------------------------------------------------------------------------
-- 1c. Ordered claim. Same state machine and fence as outbox.km_delivery_claim (0012); differences:
--     * every requested event type must be registered in outbox.ordered_event_type (else ORDERED_CLAIM_TYPE_NOT_REGISTERED);
--     * only sequenced events are candidates, and only when every earlier position of the aggregate is DELIVERED;
--     * the result also carries aggregate_seq and prev_event_id (the event at aggregate_seq - 1, NULL for position 1),
--       so the consumer can check the expected predecessor itself.
-- ---------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION outbox.km_ordered_claim(p_worker text, p_ttl_ms integer, p_event_types text[], p_sink_label text)
RETURNS TABLE (action text, event_id uuid, claim_epoch bigint, attempt_no integer, attempts integer, max_attempts integer,
               event_type text, aggregate_type text, aggregate_id text, dedupe_key text, payload jsonb,
               lease_expires_at timestamptz, took_over_from text, prior_outcome text,
               aggregate_seq bigint, prev_event_id uuid)
LANGUAGE plpgsql AS $$
#variable_conflict use_column
DECLARE
  v outbox.outbox_events%ROWTYPE;
  v_now timestamptz := clock_timestamp();
  v_prev text;
  v_took text;
  v_exp timestamptz;
  v_seq bigint;
  v_pred uuid;
BEGIN
  IF p_worker IS NULL OR p_worker !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$' THEN
    PERFORM audit.km_raise('DELIVERY_WORKER_INVALID', coalesce(p_worker, 'NULL'));
  END IF;
  IF p_ttl_ms IS NULL OR p_ttl_ms < 100 OR p_ttl_ms > 3600000 THEN
    PERFORM audit.km_raise('DELIVERY_TTL_INVALID', coalesce(p_ttl_ms::text, 'NULL'));
  END IF;
  IF p_event_types IS NULL OR cardinality(p_event_types) = 0 THEN
    PERFORM audit.km_raise('DELIVERY_EVENT_TYPES_REQUIRED');
  END IF;
  IF p_sink_label IS DISTINCT FROM 'LOCAL_SYNTHETIC_SINK_NOT_DRIVE_NOT_EMAIL' THEN
    PERFORM audit.km_raise('DELIVERY_SINK_NOT_LOCAL', coalesce(p_sink_label, 'NULL'));
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(p_event_types) AS t(x) WHERE NOT EXISTS (SELECT 1 FROM outbox.ordered_event_type o WHERE o.event_type = t.x)) THEN
    PERFORM audit.km_raise('ORDERED_CLAIM_TYPE_NOT_REGISTERED', array_to_string(p_event_types, ','));
  END IF;

  SELECT e.* INTO v FROM outbox.outbox_events e
    JOIN outbox.event_sequence s ON s.event_id = e.event_id
   WHERE e.event_type = ANY (p_event_types)
     AND ((e.state IN ('PENDING', 'FAILED_RETRYABLE') AND e.next_attempt_at <= v_now)
          OR (e.state = 'CLAIMED' AND e.lease_expires_at <= v_now))
     AND NOT EXISTS (SELECT 1 FROM outbox.event_sequence p JOIN outbox.outbox_events pe ON pe.event_id = p.event_id
                      WHERE p.aggregate_type = s.aggregate_type AND p.aggregate_id = s.aggregate_id
                        AND p.aggregate_seq < s.aggregate_seq AND pe.state <> 'DELIVERED')
   ORDER BY e.next_attempt_at, s.aggregate_seq, e.created_at, e.event_id
   LIMIT 1
   FOR UPDATE OF e SKIP LOCKED;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  SELECT s.aggregate_seq INTO v_seq FROM outbox.event_sequence s WHERE s.event_id = v.event_id;
  SELECT p.event_id INTO v_pred FROM outbox.event_sequence p
   WHERE p.aggregate_type = v.aggregate_type AND p.aggregate_id = v.aggregate_id AND p.aggregate_seq = v_seq - 1;

  SELECT a.outcome INTO v_prev FROM outbox.delivery_attempt a
   WHERE a.event_id = v.event_id ORDER BY a.attempt_no DESC LIMIT 1;

  IF v.state = 'CLAIMED' THEN
    v_took := v.lease_owner;
    UPDATE outbox.delivery_attempt a
       SET outcome = 'LEASE_EXPIRED_TAKEN_OVER', closed_at = v_now, error_code = 'LEASE_EXPIRED',
           detail = jsonb_build_object('taken_over_by', p_worker, 'lease_expires_at', v.lease_expires_at, 'ordered_claim', true)
     WHERE a.event_id = v.event_id AND a.outcome = 'OPEN';
    v_prev := 'LEASE_EXPIRED_TAKEN_OVER';
  END IF;

  IF v.attempts >= v.max_attempts THEN
    UPDATE outbox.outbox_events e
       SET state = 'HOLD_UNKNOWN', lease_owner = NULL, lease_expires_at = NULL,
           last_error_code = CASE WHEN v.state = 'CLAIMED' THEN 'HOLD_MAX_ATTEMPTS_AFTER_LEASE_LOSS' ELSE 'HOLD_MAX_ATTEMPTS' END,
           version = e.version + 1, updated_at = v_now
     WHERE e.event_id = v.event_id;
    RETURN QUERY SELECT 'HELD_MAX_ATTEMPTS'::text, v.event_id, v.claim_epoch, NULL::integer, v.attempts, v.max_attempts,
      v.event_type, v.aggregate_type, v.aggregate_id, v.dedupe_key, NULL::jsonb, NULL::timestamptz, v_took, v_prev, v_seq, v_pred;
    RETURN;
  END IF;

  v_exp := v_now + make_interval(secs => p_ttl_ms / 1000.0);
  UPDATE outbox.outbox_events e
     SET state = 'CLAIMED', claim_epoch = e.claim_epoch + 1, lease_owner = p_worker, lease_expires_at = v_exp,
         attempts = e.attempts + 1, version = e.version + 1, updated_at = v_now
   WHERE e.event_id = v.event_id;
  INSERT INTO outbox.delivery_attempt (event_id, attempt_no, claim_epoch, worker_id, sink_label, opened_at, lease_expires_at)
  VALUES (v.event_id, v.attempts + 1, v.claim_epoch + 1, p_worker, p_sink_label, v_now, v_exp);

  RETURN QUERY SELECT 'CLAIMED'::text, v.event_id, v.claim_epoch + 1, v.attempts + 1, v.attempts + 1, v.max_attempts,
    v.event_type, v.aggregate_type, v.aggregate_id, v.dedupe_key, v.payload, v_exp, v_took, v_prev, v_seq, v_pred;
END $$;

-- What the ordered claim holds back, and why (read-only diagnostics).
CREATE VIEW outbox.v_order_blocked AS
SELECT e.event_id, e.event_type, s.aggregate_type, s.aggregate_id, s.aggregate_seq, e.state,
       b.event_id AS blocking_event_id, b.aggregate_seq AS blocking_seq, be.state AS blocking_state,
       be.last_error_code AS blocking_error_code
  FROM outbox.outbox_events e
  JOIN outbox.event_sequence s ON s.event_id = e.event_id
  JOIN LATERAL (SELECT p.event_id, p.aggregate_seq FROM outbox.event_sequence p JOIN outbox.outbox_events pe ON pe.event_id = p.event_id
                 WHERE p.aggregate_type = s.aggregate_type AND p.aggregate_id = s.aggregate_id
                   AND p.aggregate_seq < s.aggregate_seq AND pe.state <> 'DELIVERED'
                 ORDER BY p.aggregate_seq LIMIT 1) b ON true
  JOIN outbox.outbox_events be ON be.event_id = b.event_id
 WHERE e.state <> 'DELIVERED';

CREATE VIEW outbox.v_order_unsequenced AS
SELECT e.event_id, e.event_type, e.aggregate_type, e.aggregate_id, e.state, e.created_at
  FROM outbox.outbox_events e
  JOIN outbox.ordered_event_type t ON t.event_type = e.event_type
 WHERE NOT EXISTS (SELECT 1 FROM outbox.event_sequence s WHERE s.event_id = e.event_id);

-- ---------------------------------------------------------------------------------------------------------------------
-- 2. Early release of the caller's own lease (bounded loop finally). Fenced exactly like renew (0012
--    km_delivery_fence: state CLAIMED + same epoch + same owner, else OUTBOX_STALE_FENCE). Sets the lease expiry to
--    now; the attempt stays OPEN until the next claim closes it as LEASE_EXPIRED_TAKEN_OVER.
-- ---------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION outbox.km_ops_release_lease(p_event_id uuid, p_epoch bigint, p_worker text)
RETURNS timestamptz LANGUAGE plpgsql AS $$
DECLARE
  v outbox.outbox_events%ROWTYPE;
  v_now timestamptz := clock_timestamp();
BEGIN
  v := outbox.km_delivery_fence(p_event_id, p_epoch, p_worker);
  UPDATE outbox.outbox_events e SET lease_expires_at = v_now, version = e.version + 1, updated_at = v_now
   WHERE e.event_id = v.event_id;
  UPDATE outbox.delivery_attempt a SET lease_expires_at = v_now
   WHERE a.event_id = v.event_id AND a.claim_epoch = p_epoch AND a.outcome = 'OPEN';
  RETURN v_now;
END $$;

COMMENT ON TABLE outbox.ordered_event_type IS 'CANDIDATE (E, 0015). Event types that need per-aggregate order. Empty by default; which business types belong here is OWNER_PENDING.';
COMMENT ON TABLE outbox.event_sequence IS 'CANDIDATE (E, 0015). Gapless per-aggregate position of events of registered types, assigned in the producer transaction. Ordering is enforced only by outbox.km_ordered_claim; event_id idempotency alone is not ordering.';
