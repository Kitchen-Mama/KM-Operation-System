-- 0022_ship_plan_approval_epoch.up.sql  (agent S, round f, 2026-12-18; applies AFTER 0001..0021)
-- CANDIDATE, local only, synthetic data only. Goal B of round f: cancel -> modify -> re-approve -> re-create under the
-- SAME Plan ID (Owner 1A, OD-20261218-01, doc 22 D-U14: "a changed plan needs re-validation / re-approval").
--
-- Problem fixed (Codex round-e review P1): the 0021 insert guard compared a new link with the plan_version / digest of
-- EVERY ended link, so after v1/d1 was cancelled and the plan was changed and re-approved as v2/d2, no draft could ever
-- be made again for that Plan ID. This migration keeps all history and "at most one ACTIVE draft per plan", and allows
-- a re-create when, for EVERY ended link of the plan, EITHER
--   (a) the new link has the same basis (plan_version + content digest; + the DB content fingerprint when recorded), OR
--   (b) the plan has a NEWER approval than the ended link's basis (approval_epoch strictly greater), and that approval
--       covers the current plan_version and the current content (DB fingerprint recorded at the approval transition).
-- It is never "any re-create": a modified plan that was not re-approved is still refused; old links are never deleted.
--
-- Server-owned approval data (the plan schema had no approval version to bind to):
--   * ship.plan_input.approval_epoch: 0 = no approval recorded (rows written before 0022, and never-approved plans).
--     Nobody may set it. A trigger sets it: an INSERT with status 'approved' -> 1; every UPDATE whose status moves INTO
--     'approved' from another status -> previous + 1. Staying 'approved' never bumps it.
--   * ship_approval.plan_approvals: one append-only row per approval epoch, with the plan_version and the DB content
--     fingerprint at that moment. An INSERT-approved plan has no lines yet, so its fingerprint is NULL (coverage
--     UNKNOWN; it can serve path (a) only, never path (b)).
--   * ship.plan_shipment_links.approval_epoch / content_fingerprint: the approval epoch and DB fingerprint the draft was
--     made under; filled by the insert guard from the plan row (a stated value must equal it). NULL on links written
--     before 0022 = UNKNOWN (path (b) is then impossible for that link; fail closed).
-- The content fingerprint ('pgfp1:<sha256 hex>') covers the same plan facts as the command's SHIP_PLAN_CONTENT_V2
-- digest (header + every line) but is computed in SQL, so the DB can check it without trusting the client or the TS.
-- New objects live in schema ship_approval (schema ship keeps agent C's 12 tables / 6 functions; no foreign key into
-- ship.*, as 0020, so C's out-of-order 0014 / 0017 down still works once 0022 is down).
-- Down: 0022_ship_plan_approval_epoch.down.sql (refuses while approval history exists unless the disposable flag is set;
-- restores the 0021 guard body exactly).

CREATE SCHEMA ship_approval;

-- ---------------------------------------------------------------------------------------------------------------
-- content fingerprint (same facts as SHIP_PLAN_CONTENT_V2; NULL when the plan does not exist)
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ship_approval.plan_content_fingerprint(pid text)
RETURNS text LANGUAGE sql STABLE AS $$
  SELECT 'pgfp1:' || encode(sha256(convert_to(jsonb_build_object(
           'h', jsonb_build_array(p.shipping_plan_id, p.parent_shipping_plan_id, p.company, p.country, p.marketplace, p.source_warehouse_id,
                                  p.destination_warehouse_id, p.destination_type, p.shipping_method),
           'l', coalesce((SELECT jsonb_agg(jsonb_build_array(l.shipping_plan_line_id, l.sku, l.inventory_condition, l.approved_qty, l.marketplace_sku_id)
                                   ORDER BY l.shipping_plan_line_id)
                            FROM ship.plan_input_lines l WHERE l.shipping_plan_id = p.shipping_plan_id), '[]'::jsonb))::text, 'UTF8')), 'hex')
    FROM ship.plan_input p WHERE p.shipping_plan_id = pid
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- approval records (append-only)
-- ---------------------------------------------------------------------------------------------------------------
CREATE TABLE ship_approval.plan_approvals (
  shipping_plan_id     text        NOT NULL CHECK (btrim(shipping_plan_id) <> ''),
  approval_epoch       bigint      NOT NULL CHECK (approval_epoch >= 1),
  plan_version         bigint      NOT NULL CHECK (plan_version >= 1),
  content_fingerprint  text        CHECK (content_fingerprint IS NULL OR content_fingerprint ~ '^pgfp1:[0-9a-f]{64}$'),
  approval_origin      text        NOT NULL CHECK (approval_origin IN ('INSERTED_APPROVED', 'APPROVAL_TRANSITION')),
  prior_status         text,
  approved_by          text,
  approved_at          text,
  recorded_at          timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (shipping_plan_id, approval_epoch),
  CONSTRAINT ck_ship_approval_origin_shape CHECK ((approval_origin = 'INSERTED_APPROVED' AND content_fingerprint IS NULL AND approval_epoch = 1)
                                               OR (approval_origin = 'APPROVAL_TRANSITION' AND content_fingerprint IS NOT NULL))
);
COMMENT ON TABLE ship_approval.plan_approvals IS 'One row per approval epoch of a synthetic plan (ship.plan_input), written only by the 0022 trigger: the plan_version and the DB content fingerprint the approval covers. Append-only. [NO_SOURCE_MAP: runtime system table derived from the fixture-fed synthetic plan input; the real shipping_plans approval columns are NOT read and NOT migrated.]';
CREATE TRIGGER tg_ship_approval_plan_approvals_append_only BEFORE UPDATE OR DELETE ON ship_approval.plan_approvals
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_ship_approval_plan_approvals_no_truncate BEFORE TRUNCATE ON ship_approval.plan_approvals
  FOR EACH STATEMENT EXECUTE FUNCTION audit.km_append_only();

-- ---------------------------------------------------------------------------------------------------------------
-- server-owned approval epoch on the plan
-- ---------------------------------------------------------------------------------------------------------------
ALTER TABLE ship.plan_input ADD COLUMN approval_epoch bigint NOT NULL DEFAULT 0
  CONSTRAINT ck_ship_plan_input_approval_epoch CHECK (approval_epoch >= 0);
COMMENT ON COLUMN ship.plan_input.approval_epoch IS '0022 server-owned: number of transitions INTO approved (INSERT approved = 1). 0 = none recorded. Never written by a caller (trigger APPROVAL_EPOCH_SERVER_OWNED).';

CREATE OR REPLACE FUNCTION ship_approval.plan_epoch_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.approval_epoch IS DISTINCT FROM 0 THEN PERFORM audit.km_raise('APPROVAL_EPOCH_SERVER_OWNED', NEW.shipping_plan_id); END IF;
    IF NEW.status = 'approved' THEN NEW.approval_epoch := 1; END IF;
  ELSE
    IF NEW.approval_epoch IS DISTINCT FROM OLD.approval_epoch THEN PERFORM audit.km_raise('APPROVAL_EPOCH_SERVER_OWNED', OLD.shipping_plan_id); END IF;
    IF NEW.status = 'approved' AND OLD.status IS DISTINCT FROM 'approved' THEN NEW.approval_epoch := OLD.approval_epoch + 1; END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION ship_approval.plan_approval_record()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.approval_epoch > 0 THEN
      INSERT INTO ship_approval.plan_approvals (shipping_plan_id, approval_epoch, plan_version, content_fingerprint, approval_origin, prior_status, approved_by, approved_at)
      VALUES (NEW.shipping_plan_id, NEW.approval_epoch, NEW.plan_version, NULL, 'INSERTED_APPROVED', NULL, NEW.approved_by, NEW.approved_at);
    END IF;
  ELSIF NEW.approval_epoch <> OLD.approval_epoch THEN
    INSERT INTO ship_approval.plan_approvals (shipping_plan_id, approval_epoch, plan_version, content_fingerprint, approval_origin, prior_status, approved_by, approved_at)
    VALUES (NEW.shipping_plan_id, NEW.approval_epoch, NEW.plan_version, ship_approval.plan_content_fingerprint(NEW.shipping_plan_id), 'APPROVAL_TRANSITION', OLD.status, NEW.approved_by, NEW.approved_at);
  END IF;
  RETURN NULL;
END $$;

-- "zz": after any earlier BEFORE trigger of plan_input (there is none today)
CREATE TRIGGER tg_ship_plan_input_zz_approval_epoch BEFORE INSERT OR UPDATE ON ship.plan_input
  FOR EACH ROW EXECUTE FUNCTION ship_approval.plan_epoch_guard();
CREATE TRIGGER tg_ship_plan_input_zz_approval_record AFTER INSERT OR UPDATE ON ship.plan_input
  FOR EACH ROW EXECUTE FUNCTION ship_approval.plan_approval_record();

-- ---------------------------------------------------------------------------------------------------------------
-- link basis: approval epoch + DB content fingerprint (server / DB filled)
-- ---------------------------------------------------------------------------------------------------------------
ALTER TABLE ship.plan_shipment_links
  ADD COLUMN approval_epoch bigint CONSTRAINT ck_ship_plan_links_approval_epoch CHECK (approval_epoch IS NULL OR approval_epoch >= 0),
  ADD COLUMN content_fingerprint text CONSTRAINT ck_ship_plan_links_fingerprint CHECK (content_fingerprint IS NULL OR content_fingerprint ~ '^pgfp1:[0-9a-f]{64}$');
COMMENT ON COLUMN ship.plan_shipment_links.approval_epoch IS '0022: plan approval epoch the draft was made under (filled by the insert guard). NULL = written before 0022 = UNKNOWN.';
COMMENT ON COLUMN ship.plan_shipment_links.content_fingerprint IS '0022: DB content fingerprint of the plan when the draft was made (filled by the insert guard). NULL = written before 0022 = UNKNOWN.';

-- the 0021 guard, with the ended-history rule replaced by (a) same basis OR (b) a newer approval covering the content
CREATE OR REPLACE FUNCTION ship_cancel.link_insert_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE pv bigint; pe bigint; bad bigint; needb bigint; fp text; apv bigint; afp text; afound boolean;
BEGIN
  IF NEW.link_status IS DISTINCT FROM 'ACTIVE' OR NEW.ended_at IS NOT NULL OR NEW.ended_by_cancellation_id IS NOT NULL THEN
    PERFORM audit.km_raise('LINK_INSERT_NOT_ACTIVE', NEW.shipment_id);
  END IF;
  IF NEW.plan_version IS NULL OR NEW.plan_content_digest IS NULL THEN PERFORM audit.km_raise('LINK_BASIS_REQUIRED', NEW.shipment_id); END IF;
  SELECT plan_version, approval_epoch INTO pv, pe FROM ship.plan_input WHERE shipping_plan_id = NEW.shipping_plan_id;
  IF pv IS DISTINCT FROM NEW.plan_version THEN PERFORM audit.km_raise('LINK_BASIS_VERSION_MISMATCH', NEW.shipment_id || ' ' || coalesce(pv::text, 'NULL') || '/' || NEW.plan_version); END IF;
  -- 0022: the approval epoch and the content fingerprint are the DB's, never the inserter's
  IF NEW.approval_epoch IS NULL THEN NEW.approval_epoch := pe; END IF;
  IF NEW.approval_epoch IS DISTINCT FROM pe THEN PERFORM audit.km_raise('LINK_BASIS_EPOCH_MISMATCH', NEW.shipment_id || ' ' || coalesce(pe::text, 'NULL') || '/' || NEW.approval_epoch); END IF;
  fp := ship_approval.plan_content_fingerprint(NEW.shipping_plan_id);
  IF NEW.content_fingerprint IS NOT NULL AND NEW.content_fingerprint IS DISTINCT FROM fp THEN PERFORM audit.km_raise('LINK_BASIS_FINGERPRINT_MISMATCH', NEW.shipment_id); END IF;
  NEW.content_fingerprint := fp;
  -- every ENDED link: (a) the same basis, or (b) a strictly newer approval than its basis
  SELECT count(*) FILTER (WHERE NOT (k.plan_version = NEW.plan_version AND k.plan_content_digest = NEW.plan_content_digest
                                     AND (k.content_fingerprint IS NULL OR k.content_fingerprint = fp))
                            AND NOT (k.approval_epoch IS NOT NULL AND NEW.approval_epoch > k.approval_epoch)),
         count(*) FILTER (WHERE NOT (k.plan_version = NEW.plan_version AND k.plan_content_digest = NEW.plan_content_digest
                                     AND (k.content_fingerprint IS NULL OR k.content_fingerprint = fp)))
    INTO bad, needb FROM ship.plan_shipment_links k WHERE k.shipping_plan_id = NEW.shipping_plan_id AND k.link_status = 'ENDED';
  IF bad > 0 THEN PERFORM audit.km_raise('RECREATE_BASIS_MISMATCH', NEW.shipping_plan_id); END IF;
  -- (b) needs the current approval to cover the current version and content
  IF needb > 0 THEN
    SELECT plan_version, content_fingerprint INTO apv, afp FROM ship_approval.plan_approvals WHERE shipping_plan_id = NEW.shipping_plan_id AND approval_epoch = NEW.approval_epoch;
    afound := FOUND;
    IF NOT afound OR afp IS NULL OR apv IS DISTINCT FROM NEW.plan_version OR afp IS DISTINCT FROM fp THEN
      PERFORM audit.km_raise('RECREATE_APPROVAL_NOT_COVERING', NEW.shipping_plan_id || ' epoch ' || NEW.approval_epoch);
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- the 0021 end guard, with the two 0022 basis columns added to the immutable identity (an end never rewrites them)
CREATE OR REPLACE FUNCTION ship_cancel.link_end_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st text; c ship_cancel.draft_cancellations%ROWTYPE; found_c boolean; nres bigint; nrel bigint;
BEGIN
  IF OLD.link_status IS DISTINCT FROM 'ACTIVE' OR NEW.link_status IS DISTINCT FROM 'ENDED' THEN
    PERFORM audit.km_raise('LINK_TRANSITION_REFUSED', OLD.shipment_id || ' ' || coalesce(OLD.link_status, 'NULL') || ' -> ' || coalesce(NEW.link_status, 'NULL'));
  END IF;
  IF NEW.shipping_plan_id IS DISTINCT FROM OLD.shipping_plan_id OR NEW.shipment_id IS DISTINCT FROM OLD.shipment_id
     OR NEW.command_receipt_id IS DISTINCT FROM OLD.command_receipt_id OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.plan_version IS DISTINCT FROM OLD.plan_version OR NEW.plan_content_digest IS DISTINCT FROM OLD.plan_content_digest
     OR NEW.approval_epoch IS DISTINCT FROM OLD.approval_epoch OR NEW.content_fingerprint IS DISTINCT FROM OLD.content_fingerprint THEN
    PERFORM audit.km_raise('LINK_IDENTITY_IMMUTABLE', OLD.shipment_id);
  END IF;
  SELECT * INTO c FROM ship_cancel.draft_cancellations WHERE cancellation_id = NEW.ended_by_cancellation_id;
  found_c := FOUND;
  SELECT status INTO st FROM core.shipments WHERE shipment_id = OLD.shipment_id;
  IF NOT found_c OR c.shipment_id <> OLD.shipment_id OR c.owner_decision IS DISTINCT FROM 'OD-20261218-01' OR st IS DISTINCT FROM 'cancelled' THEN
    PERFORM audit.km_raise('LINK_END_PRECONDITION', OLD.shipment_id);
  END IF;
  SELECT count(*), count(*) FILTER (WHERE EXISTS (SELECT 1 FROM ship_cancel.reservation_releases x WHERE x.reservation_id = r.reservation_id))
    INTO nres, nrel FROM ship.stock_reservations r WHERE r.shipment_id = OLD.shipment_id;
  IF nres = 0 OR nres <> nrel THEN PERFORM audit.km_raise('LINK_END_RESERVATIONS_NOT_RELEASED', OLD.shipment_id || ' ' || nrel || '/' || nres); END IF;
  RETURN NEW;
END $$;
