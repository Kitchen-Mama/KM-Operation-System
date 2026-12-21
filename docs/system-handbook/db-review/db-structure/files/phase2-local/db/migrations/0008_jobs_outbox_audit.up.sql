-- 0008_jobs_outbox_audit.up.sql
-- PO document job persistence (candidate) for agent E, matching F/STATE-MACHINE.md (prior round) and the
-- table contract ../CONTRACT-jobs.md. New engineering tables: no legacy data is ever loaded here, so their
-- constraints are engineering constraints (register ids ENG-*), not decisions about source data.
-- NOT a Drive renderer, NOT Send PO. jobs.local_artifact is for a clearly labelled local adapter only.

-- ---------------------------------------------------------------------------------------------------------
-- States and allowed transitions (data, so the trigger and the application read one table).
-- ---------------------------------------------------------------------------------------------------------
CREATE TABLE jobs.po_job_state (
  state       text    PRIMARY KEY,                    -- [C:ENG-PK-JOBS]
  is_terminal boolean NOT NULL,                       -- [C:ENG-NN-JOBS]
  is_hold     boolean NOT NULL                        -- [C:ENG-NN-JOBS]
);
INSERT INTO jobs.po_job_state (state, is_terminal, is_hold) VALUES
  ('RESERVED',          false, false),
  ('RENDER_PENDING',    false, false),
  ('RETRYABLE',         false, false),
  ('HOLD_UNKNOWN',      false, true),
  ('DONE',              true,  false),
  ('REFUSED',           true,  false),
  ('HOLD_ORPHAN_DRIFT', true,  true);

CREATE TABLE jobs.po_job_transition_rule (
  from_state text NOT NULL,                                                    -- [C:ENG-NN-JOBS] '(none)' = no record
  to_state   text NOT NULL REFERENCES jobs.po_job_state (state),               -- [C:ENG-NN-JOBS] [C:ENG-FK-JOBS]
  PRIMARY KEY (from_state, to_state)                                           -- [C:ENG-PK-JOBS]
);
INSERT INTO jobs.po_job_transition_rule (from_state, to_state) VALUES
  ('(none)', 'RESERVED'),
  ('RESERVED', 'RESERVED'), ('RESERVED', 'RENDER_PENDING'), ('RESERVED', 'REFUSED'), ('RESERVED', 'RETRYABLE'),
  ('RENDER_PENDING', 'DONE'), ('RENDER_PENDING', 'RETRYABLE'), ('RENDER_PENDING', 'HOLD_UNKNOWN'),
  ('RENDER_PENDING', 'HOLD_ORPHAN_DRIFT'), ('RENDER_PENDING', 'RESERVED'),
  ('RETRYABLE', 'RESERVED'),
  ('HOLD_UNKNOWN', 'DONE'), ('HOLD_UNKNOWN', 'HOLD_ORPHAN_DRIFT'), ('HOLD_UNKNOWN', 'RESERVED');

-- ---------------------------------------------------------------------------------------------------------
-- Lease + fencing. One lease per key ('po:' || purchase_order_id). Tokens come from one sequence, so they are
-- strictly increasing per store. A job write must carry the CURRENT lease token (checked by trigger).
-- ---------------------------------------------------------------------------------------------------------
CREATE SEQUENCE jobs.fence_token_seq AS bigint START WITH 1 INCREMENT BY 1 NO CYCLE;

CREATE TABLE jobs.lease (
  lease_key   text        PRIMARY KEY,                                         -- [C:ENG-PK-JOBS]
  holder      text        NOT NULL,                                            -- [C:ENG-NN-JOBS] worker id
  token       bigint      NOT NULL CHECK (token >= 1),                         -- [C:ENG-NN-JOBS] [C:ENG-CK-POSITIVE]
  acquired_at timestamptz NOT NULL,                                            -- [C:ENG-NN-JOBS]
  expires_at  timestamptz NOT NULL,                                            -- [C:ENG-NN-JOBS]
  version     bigint      NOT NULL DEFAULT 1 CHECK (version >= 1),             -- [C:ENG-NN-JOBS] [C:ENG-CK-POSITIVE]
  CHECK (expires_at > acquired_at)                                             -- [C:ENG-CK-INTERVAL]
);

CREATE OR REPLACE FUNCTION jobs.lease_acquire(p_key text, p_owner text, p_ttl_ms integer)
RETURNS TABLE (ok boolean, token bigint, expires_at timestamptz, took_over boolean, holder text)
LANGUAGE plpgsql AS $$
#variable_conflict use_column
DECLARE
  v_now  timestamptz := clock_timestamp();
  v_prev jobs.lease%ROWTYPE;
  v_row  jobs.lease%ROWTYPE;
BEGIN
  IF p_key IS NULL OR p_key = '' OR p_owner IS NULL OR p_owner = '' THEN
    PERFORM audit.km_raise('LEASE_ARGUMENT_INVALID');
  END IF;
  IF p_ttl_ms IS NULL OR p_ttl_ms < 1 OR p_ttl_ms > 3600000 THEN
    PERFORM audit.km_raise('LEASE_TTL_INVALID', coalesce(p_ttl_ms::text, 'NULL'));
  END IF;
  SELECT * INTO v_prev FROM jobs.lease l WHERE l.lease_key = p_key FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO jobs.lease AS l (lease_key, holder, token, acquired_at, expires_at)
    VALUES (p_key, p_owner, nextval('jobs.fence_token_seq'), v_now, v_now + p_ttl_ms * interval '1 millisecond')
    ON CONFLICT (lease_key) DO NOTHING
    RETURNING l.* INTO v_row;
    IF v_row.lease_key IS NULL THEN
      SELECT * INTO v_prev FROM jobs.lease l WHERE l.lease_key = p_key;
      RETURN QUERY SELECT false, NULL::bigint, v_prev.expires_at, false, v_prev.holder;
      RETURN;
    END IF;
    RETURN QUERY SELECT true, v_row.token, v_row.expires_at, false, v_row.holder;
    RETURN;
  END IF;
  IF v_prev.expires_at > v_now THEN
    RETURN QUERY SELECT false, NULL::bigint, v_prev.expires_at, false, v_prev.holder;
    RETURN;
  END IF;
  UPDATE jobs.lease AS l
     SET holder = p_owner, token = nextval('jobs.fence_token_seq'), acquired_at = v_now,
         expires_at = v_now + p_ttl_ms * interval '1 millisecond', version = l.version + 1
   WHERE l.lease_key = p_key
  RETURNING l.* INTO v_row;
  RETURN QUERY SELECT true, v_row.token, v_row.expires_at, true, v_row.holder;
END $$;

CREATE OR REPLACE FUNCTION jobs.lease_release(p_key text, p_token bigint)
RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE v_n integer;
BEGIN
  DELETE FROM jobs.lease l WHERE l.lease_key = p_key AND l.token = p_token;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n = 1;
END $$;

-- Raises LEASE_NOT_HELD unless p_token is the current token of the lease. FOR SHARE: a concurrent takeover
-- waits until this write commits, so a check-then-write race cannot let a stale token through.
CREATE OR REPLACE FUNCTION jobs.assert_current_lease(p_key text, p_token bigint)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_tok bigint;
BEGIN
  SELECT l.token INTO v_tok FROM jobs.lease l WHERE l.lease_key = p_key FOR SHARE;
  IF v_tok IS NULL THEN
    PERFORM audit.km_raise('LEASE_NOT_HELD', p_key);
  ELSIF p_token IS NULL OR p_token < v_tok THEN
    PERFORM audit.km_raise('REGISTRY_STALE_FENCE', p_key || ' token ' || coalesce(p_token::text, 'NULL') || ' < ' || v_tok);
  ELSIF p_token <> v_tok THEN
    PERFORM audit.km_raise('LEASE_NOT_HELD', p_key || ' token ' || p_token || ' <> ' || v_tok);
  END IF;
END $$;

-- ---------------------------------------------------------------------------------------------------------
-- Job registry: one row per request_id (F: PO_JOB_RECORD_V1).
-- ---------------------------------------------------------------------------------------------------------
CREATE TABLE jobs.po_document_job (
  request_id              text        PRIMARY KEY CHECK (request_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'),  -- [C:ENG-PK-JOBS] [C:ENG-CK-IDFORMAT]
  command                 text        NOT NULL CHECK (command = 'PO_DOCUMENT_GENERATE_V1'),                    -- [C:ENG-NN-JOBS] [C:ENG-CK-ENUM]
  purchase_order_id       text        NOT NULL,                                                                -- [C:ENG-NN-JOBS] as given, text form
  purchase_order_id_kind  text        NOT NULL CHECK (purchase_order_id_kind IN ('string', 'number')),          -- [C:ENG-NN-JOBS] [C:ENG-CK-ENUM] keeps legacy F1 visible
  state                   text        NOT NULL REFERENCES jobs.po_job_state (state),                           -- [C:ENG-NN-JOBS] [C:ENG-FK-JOBS]
  reason                  text,
  version                 bigint      NOT NULL CHECK (version >= 1),                                           -- [C:ENG-NN-JOBS] [C:ENG-CK-POSITIVE] CAS
  fence_token             bigint      NOT NULL CHECK (fence_token >= 1),                                       -- [C:ENG-NN-JOBS] [C:ENG-CK-POSITIVE]
  request_canonical       text        NOT NULL,                                                                -- [C:ENG-NN-JOBS] full canonical text = equality test
  request_sha256          text        NOT NULL CHECK (request_sha256 ~ '^[0-9a-f]{64}$'),                       -- [C:ENG-NN-JOBS] [C:ENG-CK-HEX64] set by trigger
  request_label           text,                                                                                -- legacy CS######## display label only
  legacy_source_checksum  text        CHECK (legacy_source_checksum ~ '^CS[0-9A-Fa-f]{8}$'),                    -- [C:ENG-CK-ENUM] compat field, never sole evidence
  source_digest_sha256    text        CHECK (source_digest_sha256 ~ '^[0-9a-f]{64}$'),                          -- [C:ENG-CK-HEX64] strong digest of real render input
  source_digest_format    text,
  source_version          text,
  template_key            text,
  template_version        text,
  render_key              text        UNIQUE,                                                                  -- [C:ENG-UQ-JOBS]
  file_name               text,
  artifact                jsonb,
  orphan_artifact         jsonb,
  receipt                 jsonb,
  last_write_id           text,
  last_worker_id          text,
  current_attempt_no      integer     CHECK (current_attempt_no >= 1),                                         -- [C:ENG-CK-POSITIVE]
  created_at              timestamptz NOT NULL DEFAULT now(),                                                  -- [C:ENG-NN-JOBS]
  updated_at              timestamptz NOT NULL DEFAULT now(),                                                  -- [C:ENG-NN-JOBS]
  CHECK (state <> 'DONE' OR (artifact IS NOT NULL AND receipt IS NOT NULL)),                                   -- [C:ENG-CK-STATE]
  CHECK (state NOT IN ('RENDER_PENDING', 'HOLD_UNKNOWN', 'DONE', 'HOLD_ORPHAN_DRIFT') OR render_key IS NOT NULL),  -- [C:ENG-CK-STATE]
  CHECK (state NOT IN ('RENDER_PENDING', 'HOLD_UNKNOWN', 'DONE', 'HOLD_ORPHAN_DRIFT')
         OR (source_digest_sha256 IS NOT NULL AND source_digest_format IS NOT NULL)),                          -- [C:ENG-CK-STATE] strong pin required before render
  CHECK (state NOT IN ('REFUSED', 'HOLD_ORPHAN_DRIFT') OR reason IS NOT NULL)                                  -- [C:ENG-CK-STATE]
);
CREATE INDEX ix_po_document_job_po ON jobs.po_document_job (purchase_order_id);

CREATE TABLE jobs.po_document_job_history (
  history_id     bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,                           -- [C:ENG-PK-JOBS]
  request_id     text        NOT NULL REFERENCES jobs.po_document_job (request_id),             -- [C:ENG-NN-JOBS] [C:ENG-FK-JOBS]
  from_state     text        NOT NULL,                                                          -- [C:ENG-NN-JOBS] '(none)' on insert
  to_state       text        NOT NULL,                                                          -- [C:ENG-NN-JOBS]
  version_after  bigint      NOT NULL,                                                          -- [C:ENG-NN-JOBS]
  fence_token    bigint      NOT NULL,                                                          -- [C:ENG-NN-JOBS]
  worker_id      text,
  attempt_no     integer,
  reason         text,
  write_id       text,
  at             timestamptz NOT NULL DEFAULT clock_timestamp()                                 -- [C:ENG-NN-JOBS]
);

CREATE TABLE jobs.po_document_attempt (
  request_id     text        NOT NULL REFERENCES jobs.po_document_job (request_id),             -- [C:ENG-NN-JOBS] [C:ENG-FK-JOBS]
  attempt_no     integer     NOT NULL CHECK (attempt_no >= 1),                                  -- [C:ENG-NN-JOBS] [C:ENG-CK-POSITIVE]
  worker_id      text        NOT NULL,                                                          -- [C:ENG-NN-JOBS]
  actor_id_claim text,                                                                          -- recorded only; NOT authority (task E)
  fence_token    bigint      NOT NULL,                                                          -- [C:ENG-NN-JOBS]
  opened_at      timestamptz NOT NULL DEFAULT clock_timestamp(),                                -- [C:ENG-NN-JOBS]
  closed_at      timestamptz,
  outcome        text        NOT NULL DEFAULT 'OPEN' CHECK (outcome ~ '^[A-Z][A-Z0-9_]{0,63}$'), -- [C:ENG-NN-JOBS] [C:ENG-CK-ENUM]
  PRIMARY KEY (request_id, attempt_no),                                                         -- [C:ENG-PK-JOBS]
  CHECK ((outcome = 'OPEN') = (closed_at IS NULL))                                              -- [C:ENG-CK-STATE]
);
CREATE UNIQUE INDEX uq_po_document_attempt_one_open ON jobs.po_document_attempt (request_id) WHERE closed_at IS NULL /* [C:ENG-UQ-JOBS] */;

-- J6 candidate: cross-request uniqueness per PO + content version. A second FIRST claim for the same
-- (purchase_order_id, content digest) fails on the primary key, so a new request id can never silently
-- produce another document for the same content. Deliberate regeneration needs claim_mode REGENERATE, the next
-- generation_no and an explicit command reference. Whether a duplicate is REUSED or REFUSED is a candidate mode
-- in the application (E), not decided here.
CREATE TABLE jobs.po_document_content_claim (
  purchase_order_id      text        NOT NULL,                                                  -- [C:ENG-NN-JOBS]
  content_digest_sha256  text        NOT NULL CHECK (content_digest_sha256 ~ '^[0-9a-f]{64}$'), -- [C:ENG-NN-JOBS] [C:ENG-CK-HEX64]
  generation_no          integer     NOT NULL CHECK (generation_no >= 1),                       -- [C:ENG-NN-JOBS] [C:ENG-CK-POSITIVE]
  request_id             text        NOT NULL UNIQUE REFERENCES jobs.po_document_job (request_id),  -- [C:ENG-NN-JOBS] [C:ENG-UQ-JOBS] [C:ENG-FK-JOBS]
  claim_mode             text        NOT NULL CHECK (claim_mode IN ('FIRST', 'REGENERATE')),     -- [C:ENG-NN-JOBS] [C:ENG-CK-ENUM]
  regenerate_command_ref text,
  created_at             timestamptz NOT NULL DEFAULT now(),                                    -- [C:ENG-NN-JOBS]
  PRIMARY KEY (purchase_order_id, content_digest_sha256, generation_no),                        -- [C:ENG-PK-JOBS]
  CHECK ((claim_mode = 'FIRST') = (generation_no = 1)),                                         -- [C:ENG-CK-STATE]
  CHECK ((claim_mode = 'REGENERATE') = (regenerate_command_ref IS NOT NULL))                    -- [C:ENG-CK-STATE]
);

-- Local artifact adapter (create-if-absent per render_key). LOCAL ONLY: not Drive, no Drive guarantee.
CREATE TABLE jobs.local_artifact (
  render_key     text        PRIMARY KEY REFERENCES jobs.po_document_job (render_key),          -- [C:ENG-PK-JOBS] [C:ENG-FK-JOBS]
  artifact_id    text        NOT NULL UNIQUE,                                                   -- [C:ENG-NN-JOBS] [C:ENG-UQ-JOBS]
  adapter        text        NOT NULL CHECK (adapter = 'LOCAL_ARTIFACT_ADAPTER_NOT_DRIVE'),     -- [C:ENG-NN-JOBS] [C:ENG-CK-ENUM]
  relative_path  text,
  bytes_sha256   text        CHECK (bytes_sha256 ~ '^[0-9a-f]{64}$'),                            -- [C:ENG-CK-HEX64]
  created_at     timestamptz NOT NULL DEFAULT now()                                             -- [C:ENG-NN-JOBS]
);

-- ---------------------------------------------------------------------------------------------------------
-- Job write guard: identity immutable, terminal immutable, CAS increment, fencing, transition table,
-- pinned source immutable. Every refusal raises a stable code (see CONTRACT-jobs.md section 4).
-- ---------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION jobs.po_document_job_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_from text;
  v_terminal boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.state <> 'RESERVED' THEN
      PERFORM audit.km_raise('JOB_ILLEGAL_TRANSITION', '(none) -> ' || NEW.state);
    END IF;
    IF NEW.version <> 1 THEN
      PERFORM audit.km_raise('JOB_VERSION_INVALID', 'insert version must be 1');
    END IF;
    PERFORM jobs.assert_current_lease('po:' || NEW.purchase_order_id, NEW.fence_token);
    NEW.request_sha256 := audit.km_sha256_hex(NEW.request_canonical);
    RETURN NEW;
  END IF;
  -- UPDATE
  IF NEW.request_id IS DISTINCT FROM OLD.request_id OR NEW.command IS DISTINCT FROM OLD.command
     OR NEW.purchase_order_id IS DISTINCT FROM OLD.purchase_order_id
     OR NEW.purchase_order_id_kind IS DISTINCT FROM OLD.purchase_order_id_kind
     OR NEW.request_canonical IS DISTINCT FROM OLD.request_canonical
     OR NEW.request_sha256 IS DISTINCT FROM OLD.request_sha256
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    PERFORM audit.km_raise('JOB_IDENTITY_IMMUTABLE', OLD.request_id);
  END IF;
  SELECT s.is_terminal INTO v_terminal FROM jobs.po_job_state s WHERE s.state = OLD.state;
  IF v_terminal THEN
    PERFORM audit.km_raise('JOB_TERMINAL_IMMUTABLE', OLD.request_id || ' ' || OLD.state);
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    PERFORM audit.km_raise('JOB_VERSION_NOT_INCREMENTED', OLD.version || ' -> ' || NEW.version);
  END IF;
  IF NEW.fence_token < OLD.fence_token THEN
    PERFORM audit.km_raise('REGISTRY_STALE_FENCE', OLD.request_id || ' ' || NEW.fence_token || ' < ' || OLD.fence_token);
  END IF;
  PERFORM jobs.assert_current_lease('po:' || NEW.purchase_order_id, NEW.fence_token);
  v_from := OLD.state;
  IF NOT EXISTS (SELECT 1 FROM jobs.po_job_transition_rule r WHERE r.from_state = v_from AND r.to_state = NEW.state) THEN
    PERFORM audit.km_raise('JOB_ILLEGAL_TRANSITION', v_from || ' -> ' || NEW.state);
  END IF;
  IF OLD.legacy_source_checksum IS NOT NULL AND NEW.legacy_source_checksum IS DISTINCT FROM OLD.legacy_source_checksum THEN
    PERFORM audit.km_raise('SOURCE_PIN_IMMUTABLE', 'legacy_source_checksum');
  END IF;
  IF OLD.source_digest_sha256 IS NOT NULL AND NEW.source_digest_sha256 IS DISTINCT FROM OLD.source_digest_sha256 THEN
    PERFORM audit.km_raise('SOURCE_PIN_IMMUTABLE', 'source_digest_sha256');
  END IF;
  IF OLD.source_digest_format IS NOT NULL AND NEW.source_digest_format IS DISTINCT FROM OLD.source_digest_format THEN
    PERFORM audit.km_raise('SOURCE_PIN_IMMUTABLE', 'source_digest_format');
  END IF;
  IF OLD.source_version IS NOT NULL AND NEW.source_version IS DISTINCT FROM OLD.source_version THEN
    PERFORM audit.km_raise('SOURCE_PIN_IMMUTABLE', 'source_version');
  END IF;
  IF OLD.render_key IS NOT NULL AND NEW.render_key IS DISTINCT FROM OLD.render_key THEN
    PERFORM audit.km_raise('RENDER_KEY_IMMUTABLE', OLD.render_key);
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER tg_po_document_job_guard BEFORE INSERT OR UPDATE ON jobs.po_document_job
  FOR EACH ROW EXECUTE FUNCTION jobs.po_document_job_guard();

CREATE OR REPLACE FUNCTION jobs.po_document_job_history_write()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO jobs.po_document_job_history
    (request_id, from_state, to_state, version_after, fence_token, worker_id, attempt_no, reason, write_id)
  VALUES
    (NEW.request_id, CASE WHEN TG_OP = 'INSERT' THEN '(none)' ELSE OLD.state END, NEW.state, NEW.version,
     NEW.fence_token, NEW.last_worker_id, NEW.current_attempt_no, NEW.reason, NEW.last_write_id);
  RETURN NULL;
END $$;

CREATE TRIGGER tg_po_document_job_history AFTER INSERT OR UPDATE ON jobs.po_document_job
  FOR EACH ROW EXECUTE FUNCTION jobs.po_document_job_history_write();

CREATE TRIGGER tg_po_document_job_no_delete BEFORE DELETE ON jobs.po_document_job
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_po_document_job_history_append_only BEFORE UPDATE OR DELETE ON jobs.po_document_job_history
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_po_document_content_claim_append_only BEFORE UPDATE OR DELETE ON jobs.po_document_content_claim
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_local_artifact_append_only BEFORE UPDATE OR DELETE ON jobs.local_artifact
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();

CREATE OR REPLACE FUNCTION jobs.po_document_attempt_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_po text;
BEGIN
  SELECT j.purchase_order_id INTO v_po FROM jobs.po_document_job j WHERE j.request_id = NEW.request_id;
  IF v_po IS NULL THEN
    PERFORM audit.km_raise('JOB_NOT_FOUND', NEW.request_id);
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.closed_at IS NOT NULL THEN
      PERFORM audit.km_raise('ATTEMPT_CLOSED_IMMUTABLE', NEW.request_id || '#' || OLD.attempt_no);
    END IF;
    IF NEW.request_id <> OLD.request_id OR NEW.attempt_no <> OLD.attempt_no OR NEW.worker_id <> OLD.worker_id
       OR NEW.opened_at <> OLD.opened_at OR NEW.actor_id_claim IS DISTINCT FROM OLD.actor_id_claim THEN
      PERFORM audit.km_raise('ATTEMPT_IDENTITY_IMMUTABLE', NEW.request_id || '#' || OLD.attempt_no);
    END IF;
  END IF;
  PERFORM jobs.assert_current_lease('po:' || v_po, NEW.fence_token);
  RETURN NEW;
END $$;

CREATE TRIGGER tg_po_document_attempt_guard BEFORE INSERT OR UPDATE ON jobs.po_document_attempt
  FOR EACH ROW EXECUTE FUNCTION jobs.po_document_attempt_guard();
CREATE TRIGGER tg_po_document_attempt_no_delete BEFORE DELETE ON jobs.po_document_attempt
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();

-- ---------------------------------------------------------------------------------------------------------
-- Command receipts + outbox (06 sec 0.2 / 0.3; D COMMAND-CONTRACTS sec 2). Generic, used by the PO job and
-- later mainline commands.
-- ---------------------------------------------------------------------------------------------------------
CREATE TABLE outbox.command_receipts (
  receipt_id      uuid        PRIMARY KEY DEFAULT gen_random_uuid(),                                   -- [C:ENG-PK-OUTBOX]
  command_type    text        NOT NULL,                                                                -- [C:ENG-NN-OUTBOX]
  idempotency_key text        NOT NULL CHECK (idempotency_key ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'),  -- [C:ENG-NN-OUTBOX] [C:ENG-CK-IDFORMAT]
  intent_hash     text        NOT NULL CHECK (intent_hash ~ '^[0-9a-f]{64}$'),                          -- [C:ENG-NN-OUTBOX] [C:ENG-CK-HEX64]
  actor_id        text,                                                                                -- server-derived (task E); NULL until IAM exists
  outcome_class   text        NOT NULL CHECK (outcome_class IN ('ACCEPTED', 'COMMITTED', 'REFUSED_VALIDATION',
                                'LOCK_BUSY', 'CONFIG_BLOCKED', 'FAILED_ROLLED_BACK', 'UNKNOWN')),      -- [C:ENG-NN-OUTBOX] [C:ENG-CK-ENUM]
  entity_type     text,
  entity_id       text,
  version_after   bigint,
  business_writes integer     CHECK (business_writes >= 0),                                            -- [C:ENG-CK-POSITIVE]
  result          jsonb,
  version         bigint      NOT NULL DEFAULT 1 CHECK (version >= 1),                                 -- [C:ENG-NN-OUTBOX] [C:ENG-CK-POSITIVE]
  created_at      timestamptz NOT NULL DEFAULT now(),                                                  -- [C:ENG-NN-OUTBOX]
  updated_at      timestamptz NOT NULL DEFAULT now(),                                                  -- [C:ENG-NN-OUTBOX]
  UNIQUE (command_type, idempotency_key)                                                               -- [C:ENG-UQ-OUTBOX] D COMMAND-CONTRACTS sec 2
);

CREATE TABLE outbox.outbox_events (
  event_id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),                                -- [C:ENG-PK-OUTBOX]
  event_type         text        NOT NULL,                                                             -- [C:ENG-NN-OUTBOX]
  aggregate_type     text        NOT NULL,                                                             -- [C:ENG-NN-OUTBOX]
  aggregate_id       text        NOT NULL,                                                             -- [C:ENG-NN-OUTBOX]
  dedupe_key         text        NOT NULL UNIQUE,                                                      -- [C:ENG-NN-OUTBOX] [C:ENG-UQ-OUTBOX]
  command_receipt_id uuid        REFERENCES outbox.command_receipts (receipt_id),                      -- [C:ENG-FK-OUTBOX]
  payload            jsonb       NOT NULL,                                                             -- [C:ENG-NN-OUTBOX] no secrets, no e-mail addresses
  state              text        NOT NULL DEFAULT 'PENDING' CHECK (state IN ('PENDING', 'CLAIMED', 'DELIVERED',
                                   'FAILED_RETRYABLE', 'HOLD_UNKNOWN', 'DEAD')),                     -- [C:ENG-NN-OUTBOX] [C:ENG-CK-ENUM]
  attempts           integer     NOT NULL DEFAULT 0 CHECK (attempts >= 0),                             -- [C:ENG-NN-OUTBOX] [C:ENG-CK-POSITIVE]
  max_attempts       integer     NOT NULL DEFAULT 5 CHECK (max_attempts >= 1),                         -- [C:ENG-NN-OUTBOX] [C:ENG-CK-POSITIVE]
  claim_epoch        bigint      NOT NULL DEFAULT 0 CHECK (claim_epoch >= 0),                          -- [C:ENG-NN-OUTBOX] [C:ENG-CK-POSITIVE]
  lease_owner        text,
  lease_expires_at   timestamptz,
  next_attempt_at    timestamptz NOT NULL DEFAULT now(),                                               -- [C:ENG-NN-OUTBOX]
  last_error_code    text,
  version            bigint      NOT NULL DEFAULT 1 CHECK (version >= 1),                              -- [C:ENG-NN-OUTBOX] [C:ENG-CK-POSITIVE]
  created_at         timestamptz NOT NULL DEFAULT now(),                                               -- [C:ENG-NN-OUTBOX]
  updated_at         timestamptz NOT NULL DEFAULT now(),                                               -- [C:ENG-NN-OUTBOX]
  delivered_at       timestamptz,
  CHECK (state <> 'CLAIMED' OR (lease_owner IS NOT NULL AND lease_expires_at IS NOT NULL)),            -- [C:ENG-CK-STATE]
  CHECK ((state = 'DELIVERED') = (delivered_at IS NOT NULL))                                           -- [C:ENG-CK-STATE]
);
CREATE INDEX ix_outbox_events_ready ON outbox.outbox_events (state, next_attempt_at);

CREATE OR REPLACE FUNCTION outbox.versioned_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.version <> OLD.version + 1 THEN
    PERFORM audit.km_raise('VERSION_NOT_INCREMENTED', TG_TABLE_NAME || ' ' || OLD.version || ' -> ' || NEW.version);
  END IF;
  IF TG_TABLE_NAME = 'command_receipts' THEN
    IF NEW.command_type <> OLD.command_type OR NEW.idempotency_key <> OLD.idempotency_key
       OR NEW.intent_hash <> OLD.intent_hash OR NEW.actor_id IS DISTINCT FROM OLD.actor_id THEN
      PERFORM audit.km_raise('RECEIPT_IDENTITY_IMMUTABLE', OLD.receipt_id::text);
    END IF;
    IF OLD.outcome_class <> 'ACCEPTED' AND NEW.outcome_class <> OLD.outcome_class THEN
      PERFORM audit.km_raise('RECEIPT_OUTCOME_SETTLED', OLD.outcome_class || ' -> ' || NEW.outcome_class);
    END IF;
  ELSE
    IF OLD.state = 'DELIVERED' THEN
      PERFORM audit.km_raise('OUTBOX_DELIVERED_IMMUTABLE', OLD.event_id::text);
    END IF;
    IF NEW.dedupe_key <> OLD.dedupe_key OR NEW.payload <> OLD.payload OR NEW.event_type <> OLD.event_type
       OR NEW.aggregate_type <> OLD.aggregate_type OR NEW.aggregate_id <> OLD.aggregate_id THEN
      PERFORM audit.km_raise('OUTBOX_IDENTITY_IMMUTABLE', OLD.event_id::text);
    END IF;
    IF NEW.claim_epoch < OLD.claim_epoch THEN
      PERFORM audit.km_raise('OUTBOX_STALE_EPOCH', OLD.claim_epoch || ' -> ' || NEW.claim_epoch);
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER tg_command_receipts_versioned BEFORE UPDATE ON outbox.command_receipts
  FOR EACH ROW EXECUTE FUNCTION outbox.versioned_guard();
CREATE TRIGGER tg_outbox_events_versioned BEFORE UPDATE ON outbox.outbox_events
  FOR EACH ROW EXECUTE FUNCTION outbox.versioned_guard();
CREATE TRIGGER tg_command_receipts_no_delete BEFORE DELETE ON outbox.command_receipts
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_outbox_events_no_delete BEFORE DELETE ON outbox.outbox_events
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();

-- ---------------------------------------------------------------------------------------------------------
-- Audit log (append-only). E IDENTITY-TRUST-CONTRACT sec 8 fields as separate columns.
-- Never stored: token, password, shared secret, full payload, e-mail address.
-- ---------------------------------------------------------------------------------------------------------
CREATE TABLE audit.audit_log (
  audit_id            bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,                         -- [C:ENG-PK-AUDIT]
  occurred_at         timestamptz NOT NULL DEFAULT clock_timestamp(),                               -- [C:ENG-NN-AUDIT]
  actor_id            text,
  actor_kind          text        CHECK (actor_kind IN ('human', 'service', 'synthetic_test')),      -- [C:ENG-CK-ENUM]
  initiating_actor_id text,
  membership_id       text,
  role_at_decision    text,
  policy_version      text,
  action_id           text,
  entity_type         text,
  entity_id           text,
  demand_company      text,
  stock_owner_company text,
  source_warehouse_id text,
  destination_warehouse_id text,
  decision_code       text        NOT NULL,                                                         -- [C:ENG-NN-AUDIT]
  claims_ignored      jsonb,
  command_receipt_id  uuid        REFERENCES outbox.command_receipts (receipt_id),                  -- [C:ENG-FK-AUDIT]
  detail              jsonb
);
CREATE TRIGGER tg_audit_log_append_only BEFORE UPDATE OR DELETE ON audit.audit_log
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_audit_log_no_truncate BEFORE TRUNCATE ON audit.audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION audit.km_append_only();
