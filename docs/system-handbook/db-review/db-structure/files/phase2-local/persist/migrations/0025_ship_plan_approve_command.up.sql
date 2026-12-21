-- 0025_ship_plan_approve_command.up.sql  (lane D, round g, 2026-12-18; applies AFTER 0001..0024)
-- CANDIDATE, local only, synthetic data only. NOT a formal role, NOT deployed.
--
-- The trusted Approve command SHIP.PLAN.APPROVE.V1 (ship/src/approve.ts). Builds on 0022: the plan's approval_epoch and
-- the append-only ship_approval.plan_approvals record stay SERVER / TRIGGER owned and unchanged. This migration adds:
--   * ship_approve.approval_commands: one append-only row per approval epoch that was produced by the Approve COMMAND
--     (receipt, actor, synthetic rule, the TS content digest the approver saw, the DB content fingerprint that 0022
--     recorded for that epoch). An epoch WITHOUT a row here was produced by a fixture / source status change: it is
--     NOT a trusted Approve (spec D: "a fixture status change is not a trusted Approve").
--   * ship_approve.apply_plan_approval(...): the only write path the command uses for the plan status. Under the plan
--     row lock it re-checks pending_approval + expected version + expected DB fingerprint, moves the status to
--     approved (0022 trigger: epoch + 1, record with fingerprint), and writes the approval_commands row.
--   * an insert check on approval_commands that re-derives everything from the plan, the 0022 record and the receipt.
-- GS basis (pin dc5d7afd): approve = pending_approval -> approved, writes status / approved_by / approved_at
-- (11_:1265-1268); a combined child is refused (11_:1146-1147); a repeat approve writes nothing (11_:1225-1263).
-- Not taken from GS: GS takes the approver from the request body with no authorization (11_:951-952, 1067).
-- Fixture writes to ship.plan_input are NOT blocked (the plan editor is GS / the fixture); they are only never trusted.
-- No foreign key into ship.* (same rule as 0020 / 0022): C's out-of-order 0014 / 0017 down keeps working once 0025 is down.
-- Down: 0025_ship_plan_approve_command.down.sql (refuses while command approvals exist unless the disposable flag).

CREATE SCHEMA ship_approve;

CREATE TABLE ship_approve.approval_commands (
  shipping_plan_id     text        NOT NULL CHECK (btrim(shipping_plan_id) <> ''),
  approval_epoch       bigint      NOT NULL CHECK (approval_epoch >= 1),
  plan_version         bigint      NOT NULL CHECK (plan_version >= 1),
  plan_content_digest  text        NOT NULL CHECK (plan_content_digest ~ '^sha256:[0-9a-f]{64}$'),
  content_fingerprint  text        NOT NULL CHECK (content_fingerprint ~ '^pgfp1:[0-9a-f]{64}$'),
  prior_status         text        NOT NULL CHECK (prior_status = 'pending_approval'),
  approved_by          text        NOT NULL CHECK (approved_by ~ '^SYN-[A-Za-z0-9._-]{1,64}$'),
  rule_id              text        NOT NULL CHECK (btrim(rule_id) <> ''),
  authority            text        NOT NULL CHECK (authority = 'SYNTHETIC_NOT_FORMAL_AUTHORIZATION'),
  command_receipt_id   uuid        NOT NULL UNIQUE REFERENCES outbox.command_receipts (receipt_id),
  recorded_at          timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (shipping_plan_id, approval_epoch)
);
COMMENT ON TABLE ship_approve.approval_commands IS 'One row per plan approval epoch produced by the SHIP.PLAN.APPROVE.V1 command (synthetic principal + synthetic default-deny policy); an epoch without a row is a fixture / source status change and is never a trusted approval. Append-only. [NO_SOURCE_MAP: runtime system table written only by the server command; the real shipping_plans approved_by / approved_at cells are NOT read and NOT migrated.]';
CREATE TRIGGER tg_ship_approve_commands_append_only BEFORE UPDATE OR DELETE ON ship_approve.approval_commands
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_ship_approve_commands_no_truncate BEFORE TRUNCATE ON ship_approve.approval_commands
  FOR EACH STATEMENT EXECUTE FUNCTION audit.km_append_only();

-- every fact of the row is re-derived from the plan row, the 0022 record of that epoch and the receipt
CREATE OR REPLACE FUNCTION ship_approve.approval_command_check()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p ship.plan_input%ROWTYPE; a ship_approval.plan_approvals%ROWTYPE; rc outbox.command_receipts%ROWTYPE;
BEGIN
  SELECT * INTO p FROM ship.plan_input WHERE shipping_plan_id = NEW.shipping_plan_id;
  IF NOT FOUND THEN PERFORM audit.km_raise('APPROVE_PLAN_NOT_FOUND', NEW.shipping_plan_id); END IF;
  IF p.status IS DISTINCT FROM 'approved' OR p.approval_epoch IS DISTINCT FROM NEW.approval_epoch OR p.plan_version IS DISTINCT FROM NEW.plan_version
     OR p.approved_by IS DISTINCT FROM NEW.approved_by THEN
    PERFORM audit.km_raise('APPROVE_PLAN_STATE_MISMATCH', NEW.shipping_plan_id || ' ' || coalesce(p.status, 'NULL') || ' epoch ' || p.approval_epoch || '/' || NEW.approval_epoch);
  END IF;
  SELECT * INTO a FROM ship_approval.plan_approvals WHERE shipping_plan_id = NEW.shipping_plan_id AND approval_epoch = NEW.approval_epoch;
  IF NOT FOUND OR a.approval_origin <> 'APPROVAL_TRANSITION' OR a.prior_status IS DISTINCT FROM 'pending_approval'
     OR a.plan_version <> NEW.plan_version OR a.content_fingerprint IS DISTINCT FROM NEW.content_fingerprint
     OR NEW.content_fingerprint IS DISTINCT FROM ship_approval.plan_content_fingerprint(NEW.shipping_plan_id) THEN
    PERFORM audit.km_raise('APPROVE_RECORD_MISMATCH', NEW.shipping_plan_id || ' epoch ' || NEW.approval_epoch);
  END IF;
  -- the transition and this row in ONE transaction: an older (fixture) epoch can never be marked as a command approval later
  IF (SELECT x.xmin::text FROM ship_approval.plan_approvals x WHERE x.shipping_plan_id = NEW.shipping_plan_id AND x.approval_epoch = NEW.approval_epoch)
     IS DISTINCT FROM (pg_current_xact_id()::text::numeric % 4294967296)::text THEN
    PERFORM audit.km_raise('APPROVE_RECORD_NOT_THIS_TRANSACTION', NEW.shipping_plan_id || ' epoch ' || NEW.approval_epoch);
  END IF;
  SELECT * INTO rc FROM outbox.command_receipts WHERE receipt_id = NEW.command_receipt_id;
  IF NOT FOUND OR rc.command_type <> 'SHIPPING_PLAN_APPROVE_V1' OR rc.outcome_class <> 'COMMITTED' OR rc.entity_type IS DISTINCT FROM 'shipping_plan'
     OR rc.entity_id IS DISTINCT FROM NEW.shipping_plan_id OR rc.actor_id IS DISTINCT FROM NEW.approved_by THEN
    PERFORM audit.km_raise('APPROVE_RECEIPT_MISMATCH', NEW.shipping_plan_id);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tg_ship_approve_commands_check BEFORE INSERT ON ship_approve.approval_commands
  FOR EACH ROW EXECUTE FUNCTION ship_approve.approval_command_check();

-- the command's write path: status move + trusted record, under the plan row lock, all-or-nothing (raises on any drift)
CREATE OR REPLACE FUNCTION ship_approve.apply_plan_approval(p_plan text, p_expected_version bigint, p_expected_fingerprint text, p_digest text,
                                                           p_actor text, p_rule text, p_receipt uuid)
RETURNS TABLE (approval_epoch bigint, content_fingerprint text) LANGUAGE plpgsql AS $$
#variable_conflict use_column
DECLARE p ship.plan_input%ROWTYPE; fp text; ep bigint;
BEGIN
  SELECT * INTO p FROM ship.plan_input WHERE shipping_plan_id = p_plan FOR UPDATE;
  IF NOT FOUND THEN PERFORM audit.km_raise('APPROVE_PLAN_NOT_FOUND', p_plan); END IF;
  IF p.status IS DISTINCT FROM 'pending_approval' THEN PERFORM audit.km_raise('APPROVE_STATUS_NOT_PENDING', p_plan || ' ' || coalesce(p.status, 'NULL')); END IF;
  IF p.plan_version IS DISTINCT FROM p_expected_version THEN PERFORM audit.km_raise('APPROVE_VERSION_DRIFT', p_plan); END IF;
  fp := ship_approval.plan_content_fingerprint(p_plan);
  IF fp IS DISTINCT FROM p_expected_fingerprint THEN PERFORM audit.km_raise('APPROVE_CONTENT_DRIFT', p_plan); END IF;
  UPDATE ship.plan_input SET status = 'approved', approved_by = p_actor, approved_at = to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
   WHERE shipping_plan_id = p_plan AND status = 'pending_approval' AND plan_version = p_expected_version;
  IF NOT FOUND THEN PERFORM audit.km_raise('APPROVE_CAS_LOST', p_plan); END IF;
  SELECT x.approval_epoch INTO ep FROM ship.plan_input x WHERE x.shipping_plan_id = p_plan;
  INSERT INTO ship_approve.approval_commands (shipping_plan_id, approval_epoch, plan_version, plan_content_digest, content_fingerprint, prior_status, approved_by, rule_id, authority, command_receipt_id)
  VALUES (p_plan, ep, p_expected_version, p_digest, fp, 'pending_approval', p_actor, p_rule, 'SYNTHETIC_NOT_FORMAL_AUTHORIZATION', p_receipt);
  approval_epoch := ep; content_fingerprint := fp;
  RETURN NEXT;
END $$;
COMMENT ON FUNCTION ship_approve.apply_plan_approval(text, bigint, text, text, text, text, uuid) IS 'Lane D round g: the Approve command write path (status pending_approval -> approved + trusted approval_commands row), all-or-nothing. CANDIDATE, synthetic only.';
