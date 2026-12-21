-- 0012_outbox_delivery.up.sql  (agent C, P2-INTEGRATION-03, round 2026-12-18 b)
-- CANDIDATE, local only. Recoverable delivery of outbox.outbox_events (C 0008) to an explicitly labelled LOCAL
-- SYNTHETIC SINK. NOT Drive, NOT e-mail, NOT any business API, NOT Send PO, NOT a "PO issued" or factory-order state.
-- ADDITIVE ONLY: new tables + new functions in schema outbox. No column, constraint or row of 0001..0011 is changed.
--
-- Guarantee (honest): delivery ATTEMPTS are at-least-once; the LOGICAL EFFECT at the sink is idempotent because the sink
-- is create-if-absent keyed by event_id. There is NO exactly-once across this database and the file system (or any
-- external service). A sink write and the DB settle are two separate commits; the gap is closed by lookup, not by a
-- distributed transaction.
--
-- This delivery claim (outbox_events.claim_epoch / lease_owner, rows in outbox.delivery_attempt) is NOT the J6 claim
-- (jobs.po_document_content_claim: one document per PO + content digest). Different tables, different meaning: the J6
-- claim decides whether a document may be rendered; this claim decides which worker may deliver an already committed
-- event right now.
--
-- Event state machine (states from 0008, transitions owned by the functions below):
--   PENDING -claim-> CLAIMED
--   FAILED_RETRYABLE -claim (next_attempt_at reached)-> CLAIMED
--   CLAIMED -claim by another worker after lease expiry (takeover, epoch+1)-> CLAIMED
--   CLAIMED -settle DELIVERED_*-> DELIVERED (immutable, 0008 trigger)
--   CLAIMED -settle FAILED_RETRYABLE, attempts < max-> FAILED_RETRYABLE (bounded exponential backoff)
--   CLAIMED -settle FAILED_RETRYABLE, attempts >= max-> HOLD_UNKNOWN (last_error_code HOLD_MAX_ATTEMPTS)
--   CLAIMED -settle OUTCOME_UNKNOWN-> HOLD_UNKNOWN (HOLD_SINK_OUTCOME_UNKNOWN)
--   CLAIMED -settle SINK_CONFLICT-> HOLD_UNKNOWN (HOLD_SINK_KEY_CONFLICT)
--   CLAIMED -settle FAILED_PERMANENT-> DEAD
--   CLAIMED (lease expired) -claim with attempts >= max-> HOLD_UNKNOWN (HOLD_MAX_ATTEMPTS_AFTER_LEASE_LOSS)
--   HOLD_UNKNOWN -named manual requeue-> PENDING (who may do this: OWNER_PENDING; internal function, no public path)
-- The fence is claim_epoch: settle / renew succeed only for state = CLAIMED AND claim_epoch = caller's epoch AND
-- lease_owner = caller. A lease that expired but was not taken over still holds the fence (nobody else has the epoch).

-- ---------------------------------------------------------------------------------------------------------------------
-- 1. Delivery attempts (one row per claim; closed rows immutable; never deleted).
-- ---------------------------------------------------------------------------------------------------------------------
CREATE TABLE outbox.delivery_attempt (
  event_id         uuid        NOT NULL REFERENCES outbox.outbox_events (event_id),                       -- [C3:ENG-FK]
  attempt_no       integer     NOT NULL CHECK (attempt_no >= 1),                                          -- [C3:ENG-CK]
  claim_epoch      bigint      NOT NULL CHECK (claim_epoch >= 1),                                         -- [C3:ENG-CK] fence token
  worker_id        text        NOT NULL CHECK (worker_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'),        -- [C3:ENG-CK]
  sink_label       text        NOT NULL CHECK (sink_label = 'LOCAL_SYNTHETIC_SINK_NOT_DRIVE_NOT_EMAIL'),  -- [C3:ENG-CK-LOCAL-ONLY]
  opened_at        timestamptz NOT NULL DEFAULT clock_timestamp(),
  lease_expires_at timestamptz NOT NULL,
  closed_at        timestamptz,
  outcome          text        NOT NULL DEFAULT 'OPEN' CHECK (outcome IN ('OPEN',
                     'DELIVERED_CREATED', 'DELIVERED_ALREADY_PRESENT', 'DELIVERED_CONFIRMED_BY_LOOKUP',
                     'FAILED_RETRYABLE', 'FAILED_PERMANENT', 'OUTCOME_UNKNOWN', 'SINK_CONFLICT',
                     'LEASE_EXPIRED_TAKEN_OVER')),                                                       -- [C3:ENG-CK-ENUM]
  error_code       text,
  detail           jsonb,
  PRIMARY KEY (event_id, attempt_no),                                                                     -- [C3:ENG-PK]
  UNIQUE (event_id, claim_epoch),                                                                         -- [C3:ENG-UQ] one attempt per fence token
  CHECK ((outcome = 'OPEN') = (closed_at IS NULL))                                                        -- [C3:ENG-CK-STATE]
);
CREATE UNIQUE INDEX ux_delivery_attempt_one_open ON outbox.delivery_attempt (event_id) WHERE outcome = 'OPEN';

CREATE OR REPLACE FUNCTION outbox.km_delivery_attempt_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.outcome <> 'OPEN' THEN
    PERFORM audit.km_raise('DELIVERY_ATTEMPT_CLOSED_IMMUTABLE', OLD.event_id::text || '#' || OLD.attempt_no);
  END IF;
  IF NEW.event_id <> OLD.event_id OR NEW.attempt_no <> OLD.attempt_no OR NEW.claim_epoch <> OLD.claim_epoch
     OR NEW.worker_id <> OLD.worker_id OR NEW.sink_label <> OLD.sink_label OR NEW.opened_at <> OLD.opened_at THEN
    PERFORM audit.km_raise('DELIVERY_ATTEMPT_IDENTITY_IMMUTABLE', OLD.event_id::text || '#' || OLD.attempt_no);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tg_delivery_attempt_guard BEFORE UPDATE ON outbox.delivery_attempt
  FOR EACH ROW EXECUTE FUNCTION outbox.km_delivery_attempt_guard();
CREATE TRIGGER tg_delivery_attempt_no_delete BEFORE DELETE ON outbox.delivery_attempt
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();

-- ---------------------------------------------------------------------------------------------------------------------
-- 2. Delivery receipt: at most ONE per event (the effective delivery). Append-only.
-- ---------------------------------------------------------------------------------------------------------------------
CREATE TABLE outbox.delivery_receipt (
  event_id          uuid        PRIMARY KEY REFERENCES outbox.outbox_events (event_id),                   -- [C3:ENG-PK] [C3:ENG-FK]
  attempt_no        integer     NOT NULL,
  claim_epoch       bigint      NOT NULL,
  worker_id         text        NOT NULL,
  sink_label        text        NOT NULL CHECK (sink_label = 'LOCAL_SYNTHETIC_SINK_NOT_DRIVE_NOT_EMAIL'),  -- [C3:ENG-CK-LOCAL-ONLY]
  sink_key          text        NOT NULL,
  sink_status       text        NOT NULL CHECK (sink_status IN ('CREATED', 'ALREADY_PRESENT', 'FOUND_BY_LOOKUP')),
  payload_sha256    text        NOT NULL CHECK (payload_sha256 ~ '^[0-9a-f]{64}$'),
  sink_bytes_sha256 text        NOT NULL CHECK (sink_bytes_sha256 ~ '^[0-9a-f]{64}$'),
  relative_path     text        NOT NULL CHECK (relative_path ~ '^evt-[0-9a-f-]{36}\.json$'),
  recorded_at       timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (event_id, attempt_no) REFERENCES outbox.delivery_attempt (event_id, attempt_no),            -- [C3:ENG-FK]
  CHECK (sink_key = event_id::text)                                                                       -- idempotency key = event id
);
CREATE TRIGGER tg_delivery_receipt_append_only BEFORE UPDATE OR DELETE ON outbox.delivery_receipt
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();

-- ---------------------------------------------------------------------------------------------------------------------
-- 3. Claim: at most one event per call, FOR UPDATE SKIP LOCKED. Takes over an expired lease (closes the old OPEN
--    attempt as LEASE_EXPIRED_TAKEN_OVER, epoch + 1). action = 'CLAIMED' or 'HELD_MAX_ATTEMPTS' (nothing to deliver).
-- ---------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION outbox.km_delivery_claim(p_worker text, p_ttl_ms integer, p_event_types text[], p_sink_label text)
RETURNS TABLE (action text, event_id uuid, claim_epoch bigint, attempt_no integer, attempts integer, max_attempts integer,
               event_type text, aggregate_type text, aggregate_id text, dedupe_key text, payload jsonb,
               lease_expires_at timestamptz, took_over_from text, prior_outcome text)
LANGUAGE plpgsql AS $$
#variable_conflict use_column
DECLARE
  v outbox.outbox_events%ROWTYPE;
  v_now timestamptz := clock_timestamp();
  v_prev text;
  v_took text;
  v_exp timestamptz;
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

  SELECT e.* INTO v FROM outbox.outbox_events e
   WHERE e.event_type = ANY (p_event_types)
     AND ((e.state IN ('PENDING', 'FAILED_RETRYABLE') AND e.next_attempt_at <= v_now)
          OR (e.state = 'CLAIMED' AND e.lease_expires_at <= v_now))
   ORDER BY e.next_attempt_at, e.created_at, e.event_id
   LIMIT 1
   FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  SELECT a.outcome INTO v_prev FROM outbox.delivery_attempt a
   WHERE a.event_id = v.event_id ORDER BY a.attempt_no DESC LIMIT 1;

  IF v.state = 'CLAIMED' THEN
    v_took := v.lease_owner;
    UPDATE outbox.delivery_attempt a
       SET outcome = 'LEASE_EXPIRED_TAKEN_OVER', closed_at = v_now, error_code = 'LEASE_EXPIRED',
           detail = jsonb_build_object('taken_over_by', p_worker, 'lease_expires_at', v.lease_expires_at)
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
      v.event_type, v.aggregate_type, v.aggregate_id, v.dedupe_key, NULL::jsonb, NULL::timestamptz, v_took, v_prev;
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
    v.event_type, v.aggregate_type, v.aggregate_id, v.dedupe_key, v.payload, v_exp, v_took, v_prev;
END $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- 4. Fence check shared by renew and settle (row locked FOR UPDATE by the caller).
-- ---------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION outbox.km_delivery_fence(p_event_id uuid, p_epoch bigint, p_worker text)
RETURNS outbox.outbox_events LANGUAGE plpgsql AS $$
DECLARE
  v outbox.outbox_events%ROWTYPE;
BEGIN
  SELECT e.* INTO v FROM outbox.outbox_events e WHERE e.event_id = p_event_id FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM audit.km_raise('DELIVERY_EVENT_NOT_FOUND', coalesce(p_event_id::text, 'NULL'));
  END IF;
  IF v.state <> 'CLAIMED' OR v.claim_epoch IS DISTINCT FROM p_epoch OR v.lease_owner IS DISTINCT FROM p_worker THEN
    PERFORM audit.km_raise('OUTBOX_STALE_FENCE', v.event_id::text || ' state ' || v.state || ' epoch ' || v.claim_epoch
      || ' owner ' || coalesce(v.lease_owner, 'NULL') || ' <> caller epoch ' || coalesce(p_epoch::text, 'NULL') || ' ' || coalesce(p_worker, 'NULL'));
  END IF;
  RETURN v;
END $$;

CREATE OR REPLACE FUNCTION outbox.km_delivery_renew(p_event_id uuid, p_epoch bigint, p_worker text, p_ttl_ms integer)
RETURNS timestamptz LANGUAGE plpgsql AS $$
DECLARE
  v outbox.outbox_events%ROWTYPE;
  v_exp timestamptz;
BEGIN
  IF p_ttl_ms IS NULL OR p_ttl_ms < 100 OR p_ttl_ms > 3600000 THEN
    PERFORM audit.km_raise('DELIVERY_TTL_INVALID', coalesce(p_ttl_ms::text, 'NULL'));
  END IF;
  v := outbox.km_delivery_fence(p_event_id, p_epoch, p_worker);
  v_exp := clock_timestamp() + make_interval(secs => p_ttl_ms / 1000.0);
  UPDATE outbox.outbox_events e SET lease_expires_at = v_exp, version = e.version + 1, updated_at = clock_timestamp()
   WHERE e.event_id = v.event_id;
  UPDATE outbox.delivery_attempt a SET lease_expires_at = v_exp
   WHERE a.event_id = v.event_id AND a.claim_epoch = p_epoch AND a.outcome = 'OPEN';
  RETURN v_exp;
END $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- 5. Settle: close the caller's OPEN attempt and move the event. One statement = one transaction.
-- ---------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION outbox.km_delivery_settle(p_event_id uuid, p_epoch bigint, p_worker text, p_outcome text,
  p_error_code text, p_detail jsonb, p_receipt jsonb, p_backoff_base_ms integer, p_backoff_max_ms integer)
RETURNS TABLE (event_state text, next_attempt_at timestamptz, last_error_code text, attempt_no integer)
LANGUAGE plpgsql AS $$
#variable_conflict use_column
DECLARE
  v outbox.outbox_events%ROWTYPE;
  v_now timestamptz := clock_timestamp();
  v_att integer;
  v_state text;
  v_next timestamptz;
  v_err text;
  v_delay double precision;
BEGIN
  IF p_backoff_base_ms IS NULL OR p_backoff_max_ms IS NULL OR p_backoff_base_ms < 1 OR p_backoff_max_ms < p_backoff_base_ms
     OR p_backoff_max_ms > 86400000 THEN
    PERFORM audit.km_raise('DELIVERY_BACKOFF_INVALID', coalesce(p_backoff_base_ms::text, 'NULL') || '/' || coalesce(p_backoff_max_ms::text, 'NULL'));
  END IF;
  IF p_outcome IS NULL OR p_outcome NOT IN ('DELIVERED_CREATED', 'DELIVERED_ALREADY_PRESENT', 'DELIVERED_CONFIRMED_BY_LOOKUP',
       'FAILED_RETRYABLE', 'FAILED_PERMANENT', 'OUTCOME_UNKNOWN', 'SINK_CONFLICT') THEN
    PERFORM audit.km_raise('DELIVERY_OUTCOME_INVALID', coalesce(p_outcome, 'NULL'));
  END IF;
  v := outbox.km_delivery_fence(p_event_id, p_epoch, p_worker);

  UPDATE outbox.delivery_attempt a SET outcome = p_outcome, closed_at = v_now, error_code = p_error_code, detail = p_detail
   WHERE a.event_id = v.event_id AND a.claim_epoch = p_epoch AND a.outcome = 'OPEN'
   RETURNING a.attempt_no INTO v_att;
  IF v_att IS NULL THEN
    PERFORM audit.km_raise('DELIVERY_ATTEMPT_NOT_OPEN', v.event_id::text || ' epoch ' || p_epoch);
  END IF;

  IF p_outcome LIKE 'DELIVERED\_%' THEN
    IF p_receipt IS NULL OR jsonb_typeof(p_receipt) <> 'object' THEN
      PERFORM audit.km_raise('DELIVERY_RECEIPT_REQUIRED', v.event_id::text);
    END IF;
    INSERT INTO outbox.delivery_receipt (event_id, attempt_no, claim_epoch, worker_id, sink_label, sink_key, sink_status,
                                         payload_sha256, sink_bytes_sha256, relative_path)
    VALUES (v.event_id, v_att, p_epoch, p_worker, p_receipt ->> 'sink_label', p_receipt ->> 'sink_key', p_receipt ->> 'sink_status',
            p_receipt ->> 'payload_sha256', p_receipt ->> 'sink_bytes_sha256', p_receipt ->> 'relative_path');
    v_state := 'DELIVERED'; v_next := v.next_attempt_at; v_err := NULL;
    UPDATE outbox.outbox_events e SET state = 'DELIVERED', delivered_at = v_now, lease_owner = NULL, lease_expires_at = NULL,
           last_error_code = NULL, version = e.version + 1, updated_at = v_now
     WHERE e.event_id = v.event_id;
  ELSIF p_outcome = 'FAILED_RETRYABLE' THEN
    IF v.attempts >= v.max_attempts THEN
      v_state := 'HOLD_UNKNOWN'; v_next := v.next_attempt_at; v_err := 'HOLD_MAX_ATTEMPTS';
    ELSE
      v_delay := least(p_backoff_max_ms::double precision, p_backoff_base_ms::double precision * power(2, greatest(v.attempts - 1, 0)));
      v_state := 'FAILED_RETRYABLE'; v_next := v_now + make_interval(secs => v_delay / 1000.0); v_err := coalesce(p_error_code, 'FAILED_RETRYABLE');
    END IF;
    UPDATE outbox.outbox_events e SET state = v_state, next_attempt_at = v_next, lease_owner = NULL, lease_expires_at = NULL,
           last_error_code = v_err, version = e.version + 1, updated_at = v_now
     WHERE e.event_id = v.event_id;
  ELSE
    v_next := v.next_attempt_at;
    IF p_outcome = 'FAILED_PERMANENT' THEN v_state := 'DEAD'; v_err := coalesce(p_error_code, 'FAILED_PERMANENT');
    ELSIF p_outcome = 'OUTCOME_UNKNOWN' THEN v_state := 'HOLD_UNKNOWN'; v_err := 'HOLD_SINK_OUTCOME_UNKNOWN';
    ELSE v_state := 'HOLD_UNKNOWN'; v_err := 'HOLD_SINK_KEY_CONFLICT';
    END IF;
    UPDATE outbox.outbox_events e SET state = v_state, lease_owner = NULL, lease_expires_at = NULL,
           last_error_code = v_err, version = e.version + 1, updated_at = v_now
     WHERE e.event_id = v.event_id;
  END IF;
  RETURN QUERY SELECT v_state, v_next, v_err, v_att;
END $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- 6. Named manual requeue of a HOLD_UNKNOWN event (INTERNAL; who may call it is OWNER_PENDING and is NOT decided here;
--    no public service exposes it). Grants extra attempts, records an audit row. The next claim always looks the sink
--    up first, so a requeue never causes a blind duplicate. DEAD and DELIVERED are never requeued.
-- ---------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION outbox.km_delivery_hold_requeue(p_event_id uuid, p_operator text, p_actor_kind text,
  p_extra_attempts integer, p_note text)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  v outbox.outbox_events%ROWTYPE;
BEGIN
  IF p_operator IS NULL OR p_operator !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$' THEN
    PERFORM audit.km_raise('HOLD_REQUEUE_OPERATOR_REQUIRED', coalesce(p_operator, 'NULL'));
  END IF;
  IF p_extra_attempts IS NULL OR p_extra_attempts < 1 OR p_extra_attempts > 10 THEN
    PERFORM audit.km_raise('HOLD_REQUEUE_ATTEMPTS_INVALID', coalesce(p_extra_attempts::text, 'NULL'));
  END IF;
  IF p_note IS NULL OR length(btrim(p_note)) = 0 THEN
    PERFORM audit.km_raise('HOLD_REQUEUE_NOTE_REQUIRED');
  END IF;
  SELECT e.* INTO v FROM outbox.outbox_events e WHERE e.event_id = p_event_id FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM audit.km_raise('DELIVERY_EVENT_NOT_FOUND', coalesce(p_event_id::text, 'NULL'));
  END IF;
  IF v.state <> 'HOLD_UNKNOWN' THEN
    PERFORM audit.km_raise('HOLD_REQUEUE_NOT_HELD', v.event_id::text || ' ' || v.state);
  END IF;
  UPDATE outbox.outbox_events e SET state = 'PENDING', next_attempt_at = clock_timestamp(),
         max_attempts = greatest(e.max_attempts, e.attempts) + p_extra_attempts,
         last_error_code = 'REQUEUED_FROM:' || coalesce(v.last_error_code, 'NULL'), version = e.version + 1, updated_at = clock_timestamp()
   WHERE e.event_id = v.event_id;
  INSERT INTO audit.audit_log (actor_id, actor_kind, action_id, entity_type, entity_id, decision_code, detail)
  VALUES (p_operator, p_actor_kind, 'OUTBOX_HOLD_REQUEUE', 'outbox_event', v.event_id::text, 'HOLD_REQUEUED',
          jsonb_build_object('previous_error', v.last_error_code, 'extra_attempts', p_extra_attempts, 'note', p_note,
                             'authority', 'OWNER_PENDING_INTERNAL_ONLY'));
  RETURN 'PENDING';
END $$;

COMMENT ON TABLE outbox.delivery_attempt IS 'CANDIDATE (C3, 0012). Outbox delivery attempts to LOCAL_SYNTHETIC_SINK_NOT_DRIVE_NOT_EMAIL only. At-least-once attempts; not the J6 content claim.';
COMMENT ON TABLE outbox.delivery_receipt IS 'CANDIDATE (C3, 0012). One effective delivery per event (idempotency key = event_id). Not a business state; not PO issued.';
