-- 0018_service_call_effect.up.sql  (agent A, P2-SVC-ATOMIC-GATE side-effect truthfulness, round 2026-12-18 d;
-- applies AFTER 0001..0017). ADDITIVE ONLY: one new append-only table. No existing row is rewritten, no constraint is
-- weakened. Disposable, loopback-only, synthetic-data databases only.
--
-- Why: the public service answers a caller who lost authorization mid-call with ONE uniform DENY that discloses nothing
-- about effects. Before this round that DENY said writes:0 / render_called:false even when the gate had committed a
-- request binding, a regenerate command row had been written and the machine had committed the document
-- (counterexample ROUND/A/logs/01-*). The public answer no longer claims anything about effects; the TRUE per-call
-- outcome is kept HERE, internal only (no public read path; the service never returns these rows).
--
-- One row per writing call (generate / replay / regenerate) that passed the gate (the gate transaction COMMITTED).
-- A call denied before or inside the gate rolls the gate transaction back and persists nothing, so it has no row.
-- Rows are written by the service AFTER the call (best effort, own statement): a crash between the machine's commit and
-- this insert leaves no row; the job registry rows stay the authority for what was committed.
CREATE TABLE jobs.po_service_call_effect (
  effect_id           bigserial   PRIMARY KEY,
  recorded_at         timestamptz NOT NULL DEFAULT clock_timestamp(),
  op                  text        NOT NULL CHECK (op IN ('GENERATE', 'REGENERATE')),
  request_id          text        NOT NULL CHECK (request_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'),
  purchase_order_id   text        NOT NULL CHECK (purchase_order_id <> ''),          -- the PO the gate granted (text form)
  actor_id_claim      text,                                                          -- recorded only; NOT authority
  worker_id           text        NOT NULL CHECK (worker_id <> ''),
  -- the request binding as this call found it: CREATED = this call's gate transaction inserted it
  binding             text        NOT NULL CHECK (binding IN ('CREATED', 'EXISTING')),
  regenerate_command  text        NOT NULL CHECK (regenerate_command IN ('NOT_APPLICABLE', 'NOT_REACHED', 'CREATED', 'EXISTING_SAME', 'REFUSED', 'UNKNOWN')),
  machine             text        NOT NULL CHECK (machine IN ('NOT_CALLED', 'RETURNED', 'THREW')),
  -- observed registry / render / outbox state of this request_id right after the gate and right before this row
  -- (NULL = could not be read); keys: job_state, job_version, attempts, outbox_events, artifact_index, regenerate_commands
  before_snapshot     jsonb       CHECK (before_snapshot IS NULL OR jsonb_typeof(before_snapshot) = 'object'),
  after_snapshot      jsonb       CHECK (after_snapshot IS NULL OR jsonb_typeof(after_snapshot) = 'object'),
  -- what the caller was told: the full projection, the uniform DENY (effects withheld), or "outcome unknown"
  disclosure          text        NOT NULL CHECK (disclosure IN ('DISCLOSED', 'WITHHELD_DENY', 'OUTCOME_UNKNOWN')),
  public_reason       text        NOT NULL CHECK (public_reason ~ '^[A-Z][A-Z0-9_]{0,63}$'),
  internal_cause      text        NOT NULL DEFAULT '' CHECK (length(internal_cause) <= 400)
);
CREATE INDEX ix_po_service_call_effect_request ON jobs.po_service_call_effect (request_id, effect_id);
CREATE TRIGGER tg_po_service_call_effect_append_only BEFORE UPDATE OR DELETE ON jobs.po_service_call_effect
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_po_service_call_effect_no_truncate BEFORE TRUNCATE ON jobs.po_service_call_effect
  FOR EACH STATEMENT EXECUTE FUNCTION audit.km_append_only();
