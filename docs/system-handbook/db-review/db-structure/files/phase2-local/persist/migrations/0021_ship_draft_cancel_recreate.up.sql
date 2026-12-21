-- 0021_ship_draft_cancel_recreate.up.sql  (agent K, round e, 2026-12-18; applies AFTER 0001..0020)
-- CANDIDATE, local only, synthetic data only. Implements the Owner decision OD-20261218-01 (1A RELEASE_RECREATE) for
-- Shipment Drafts (outputs/phase2-owner-decisions-20261218/DECISIONS.md): an explicit cancel releases every unconsumed
-- reservation in the same transaction, and an unchanged plan whose approval still holds may get a NEW draft with a NEW id.
-- It opens no role and no cancel permission (who may cancel stays the injected policy, default deny).
--
-- What changes (forward only; no row is deleted; no row is rewritten):
--   1. ship.plan_shipment_links (0014): the one-draft-per-plan PRIMARY KEY (shipping_plan_id) becomes "history + at most
--      one ACTIVE link per plan": PRIMARY KEY (shipment_id), link_status ACTIVE / ENDED, a partial UNIQUE index on the
--      ACTIVE link, the plan basis the draft was made from (plan_version + plan content digest). The append-only trigger
--      is replaced by: no DELETE, no TRUNCATE, and one allowed UPDATE, ACTIVE -> ENDED, only by a 1A cancellation of the
--      same draft whose reservations are all released. ENDED never goes back. Existing links stay ACTIVE (they were the
--      only link of their plan); their basis stays NULL = UNKNOWN, so a re-create after them is refused.
--   2. ship.stock_reservations (0014) UNIQUE (shipping_plan_line_id) and ship.reservation_source_lineage (0017) UNIQUE
--      (shipping_plan_line_id) are relaxed to "one per plan line per draft"; a trigger refuses a second LIVE one (a plan
--      line may hold at most one unreleased reservation / one lineage of a draft whose link is not ENDED) and refuses any
--      reservation / lineage on a cancelled or ended draft.
--   3. ship_cancel.draft_cancellations (0020) gets owner_decision; new rows must be the 1A shape (X shape + owner
--      decision). The 0020 candidates Y (CLOSE_AND_HOLD) and Z (RELEASE_AND_REAPPROVE) and a bare X row can no longer be
--      inserted (CHECK NOT VALID: old candidate rows are kept as history, not rewritten). ship_cancel.reservation_releases
--      accepts only WITH_CANCEL for new rows (the separate named release of Y is retired).
--   4. core.shipments (0005): a draft cancelled through ship_cancel can never be updated again (no revive).
-- All new functions live in schema ship_cancel, so schema ship keeps agent C's object counts (12 tables / 6 functions).
-- Down: 0021_ship_draft_cancel_recreate.down.sql (refuses while 1A history exists unless the disposable-only flag is set;
-- refuses ALWAYS when a plan already holds a re-created draft, because the 0014 / 0017 keys cannot hold that history).

-- ---------------------------------------------------------------------------------------------------------------
-- 3 (first: the link table references it). 1A record on the 0020 tables
-- ---------------------------------------------------------------------------------------------------------------
ALTER TABLE ship_cancel.draft_cancellations ADD COLUMN owner_decision text
  CONSTRAINT ck_ship_cancel_owner_decision CHECK (owner_decision IS NULL OR owner_decision = 'OD-20261218-01');
COMMENT ON COLUMN ship_cancel.draft_cancellations.owner_decision IS 'OD-20261218-01 = Owner decision 1A RELEASE_RECREATE (release with the cancel, re-create with a new draft id). NULL only on candidate rows written before 0021.';
-- new rows: only the 1A shape (X shape: RELEASE_AND_REOPEN / REOPENED_FOR_NEW_DRAFT / RELEASED_WITH_CANCEL, enforced by
-- 0020 ck_ship_cancel_mode_shape) and the owner decision. NOT VALID: candidate rows written before 0021 are not rewritten.
ALTER TABLE ship_cancel.draft_cancellations ADD CONSTRAINT ck_ship_cancel_1a_only
  CHECK (coalesce(owner_decision, '') = 'OD-20261218-01' AND candidate_mode = 'RELEASE_AND_REOPEN') NOT VALID;
ALTER TABLE ship_cancel.reservation_releases ADD CONSTRAINT ck_ship_cancel_release_with_cancel_only
  CHECK (release_kind = 'WITH_CANCEL') NOT VALID;

-- ---------------------------------------------------------------------------------------------------------------
-- 1. link history + at most one ACTIVE link per plan
-- ---------------------------------------------------------------------------------------------------------------
ALTER TABLE ship.plan_shipment_links DROP CONSTRAINT plan_shipment_links_pkey;
ALTER TABLE ship.plan_shipment_links ADD CONSTRAINT pk_ship_plan_shipment_links_shipment PRIMARY KEY (shipment_id);
ALTER TABLE ship.plan_shipment_links
  ADD COLUMN link_status text NOT NULL DEFAULT 'ACTIVE' CONSTRAINT ck_ship_plan_links_status CHECK (link_status IN ('ACTIVE', 'ENDED')),
  ADD COLUMN ended_at timestamptz,
  ADD COLUMN ended_by_cancellation_id uuid CONSTRAINT fk_ship_plan_links_ended_by REFERENCES ship_cancel.draft_cancellations (cancellation_id),
  ADD COLUMN plan_version bigint CONSTRAINT ck_ship_plan_links_plan_version CHECK (plan_version IS NULL OR plan_version >= 1),
  ADD COLUMN plan_content_digest text CONSTRAINT ck_ship_plan_links_digest CHECK (plan_content_digest IS NULL OR plan_content_digest ~ '^sha256:[0-9a-f]{64}$'),
  ADD CONSTRAINT ck_ship_plan_links_end_shape CHECK ((link_status = 'ACTIVE' AND ended_at IS NULL AND ended_by_cancellation_id IS NULL)
                                                  OR (link_status = 'ENDED' AND ended_at IS NOT NULL AND ended_by_cancellation_id IS NOT NULL));
-- the default existed only to give the pre-0021 rows their (true) status; every new link must state ACTIVE explicitly
ALTER TABLE ship.plan_shipment_links ALTER COLUMN link_status DROP DEFAULT;
CREATE UNIQUE INDEX uq_ship_plan_links_one_active ON ship.plan_shipment_links (shipping_plan_id) WHERE link_status = 'ACTIVE';
CREATE INDEX ix_ship_plan_links_plan ON ship.plan_shipment_links (shipping_plan_id);
COMMENT ON COLUMN ship.plan_shipment_links.link_status IS 'ACTIVE = the current draft of the plan (at most one, uq_ship_plan_links_one_active); ENDED = history, cancelled under 1A. ENDED never returns to ACTIVE.';
COMMENT ON COLUMN ship.plan_shipment_links.plan_version IS 'plan_version the draft was made from (basis of a 1A re-create). NULL = written before 0021 = UNKNOWN.';
COMMENT ON COLUMN ship.plan_shipment_links.plan_content_digest IS 'SHIP_PLAN_CONTENT_V2 digest the draft was made from (basis of a 1A re-create). NULL = written before 0021 = UNKNOWN.';

-- insert: always ACTIVE, always with its basis; after ENDED history the basis must equal that history (DB backstop of
-- RECREATE_REVALIDATION_REQUIRED; the content digest itself is computed by the command, the DB re-checks the version)
CREATE OR REPLACE FUNCTION ship_cancel.link_insert_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE pv bigint; bad bigint;
BEGIN
  IF NEW.link_status IS DISTINCT FROM 'ACTIVE' OR NEW.ended_at IS NOT NULL OR NEW.ended_by_cancellation_id IS NOT NULL THEN
    PERFORM audit.km_raise('LINK_INSERT_NOT_ACTIVE', NEW.shipment_id);
  END IF;
  IF NEW.plan_version IS NULL OR NEW.plan_content_digest IS NULL THEN PERFORM audit.km_raise('LINK_BASIS_REQUIRED', NEW.shipment_id); END IF;
  SELECT plan_version INTO pv FROM ship.plan_input WHERE shipping_plan_id = NEW.shipping_plan_id;
  IF pv IS DISTINCT FROM NEW.plan_version THEN PERFORM audit.km_raise('LINK_BASIS_VERSION_MISMATCH', NEW.shipment_id || ' ' || coalesce(pv::text, 'NULL') || '/' || NEW.plan_version); END IF;
  SELECT count(*) INTO bad FROM ship.plan_shipment_links k WHERE k.shipping_plan_id = NEW.shipping_plan_id AND k.link_status = 'ENDED'
     AND (k.plan_version IS DISTINCT FROM NEW.plan_version OR k.plan_content_digest IS DISTINCT FROM NEW.plan_content_digest);
  IF bad > 0 THEN PERFORM audit.km_raise('RECREATE_BASIS_MISMATCH', NEW.shipping_plan_id); END IF;
  RETURN NEW;
END $$;

-- update: only ACTIVE -> ENDED, nothing else changes, and only for a 1A-cancelled draft whose reservations are all released
CREATE OR REPLACE FUNCTION ship_cancel.link_end_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st text; c ship_cancel.draft_cancellations%ROWTYPE; found_c boolean; nres bigint; nrel bigint;
BEGIN
  IF OLD.link_status IS DISTINCT FROM 'ACTIVE' OR NEW.link_status IS DISTINCT FROM 'ENDED' THEN
    PERFORM audit.km_raise('LINK_TRANSITION_REFUSED', OLD.shipment_id || ' ' || coalesce(OLD.link_status, 'NULL') || ' -> ' || coalesce(NEW.link_status, 'NULL'));
  END IF;
  IF NEW.shipping_plan_id IS DISTINCT FROM OLD.shipping_plan_id OR NEW.shipment_id IS DISTINCT FROM OLD.shipment_id
     OR NEW.command_receipt_id IS DISTINCT FROM OLD.command_receipt_id OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.plan_version IS DISTINCT FROM OLD.plan_version OR NEW.plan_content_digest IS DISTINCT FROM OLD.plan_content_digest THEN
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

DROP TRIGGER tg_ship_plan_shipment_links_append_only ON ship.plan_shipment_links;
CREATE TRIGGER tg_ship_plan_shipment_links_insert_guard BEFORE INSERT ON ship.plan_shipment_links
  FOR EACH ROW EXECUTE FUNCTION ship_cancel.link_insert_guard();
CREATE TRIGGER tg_ship_plan_shipment_links_end_only BEFORE UPDATE ON ship.plan_shipment_links
  FOR EACH ROW EXECUTE FUNCTION ship_cancel.link_end_guard();
CREATE TRIGGER tg_ship_plan_shipment_links_no_delete BEFORE DELETE ON ship.plan_shipment_links
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_ship_plan_shipment_links_no_truncate BEFORE TRUNCATE ON ship.plan_shipment_links
  FOR EACH STATEMENT EXECUTE FUNCTION audit.km_append_only();

-- ---------------------------------------------------------------------------------------------------------------
-- 2. reservations / lineage: one per plan line per draft; at most one LIVE per plan line; never on an ended draft
-- ---------------------------------------------------------------------------------------------------------------
ALTER TABLE ship.stock_reservations DROP CONSTRAINT stock_reservations_shipping_plan_line_id_key;
ALTER TABLE ship.stock_reservations ADD CONSTRAINT uq_ship_reservations_plan_line_shipment UNIQUE (shipping_plan_line_id, shipment_id);
ALTER TABLE ship.reservation_source_lineage DROP CONSTRAINT reservation_source_lineage_shipping_plan_line_id_key;
CREATE INDEX ix_ship_lineage_plan_line ON ship.reservation_source_lineage (shipping_plan_line_id);

CREATE OR REPLACE FUNCTION ship_cancel.reservation_recreate_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st text; ended bigint; live bigint;
BEGIN
  SELECT status INTO st FROM core.shipments WHERE shipment_id = NEW.shipment_id;
  SELECT count(*) INTO ended FROM ship.plan_shipment_links WHERE shipment_id = NEW.shipment_id AND link_status = 'ENDED';
  IF st = 'cancelled' OR ended > 0 THEN PERFORM audit.km_raise('RESERVATION_ON_ENDED_DRAFT', NEW.shipment_id); END IF;
  SELECT count(*) INTO live FROM ship.stock_reservations r
   WHERE r.shipping_plan_line_id = NEW.shipping_plan_line_id AND r.shipment_id <> NEW.shipment_id
     AND NOT EXISTS (SELECT 1 FROM ship_cancel.reservation_releases x WHERE x.reservation_id = r.reservation_id);
  IF live > 0 THEN PERFORM audit.km_raise('PLAN_LINE_RESERVATION_STILL_ACTIVE', NEW.shipping_plan_line_id); END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION ship_cancel.lineage_recreate_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE sid text; st text; ended bigint; live bigint;
BEGIN
  SELECT shipment_id INTO sid FROM core.shipment_lines WHERE shipment_line_id = NEW.shipment_line_id;
  SELECT status INTO st FROM core.shipments WHERE shipment_id = sid;
  SELECT count(*) INTO ended FROM ship.plan_shipment_links WHERE shipment_id = sid AND link_status = 'ENDED';
  IF st = 'cancelled' OR ended > 0 THEN PERFORM audit.km_raise('LINEAGE_ON_ENDED_DRAFT', NEW.shipment_line_id); END IF;
  SELECT count(*) INTO live FROM ship.reservation_source_lineage g JOIN core.shipment_lines l ON l.shipment_line_id = g.shipment_line_id
   WHERE g.shipping_plan_line_id = NEW.shipping_plan_line_id AND g.shipment_line_id <> NEW.shipment_line_id
     AND NOT EXISTS (SELECT 1 FROM ship.plan_shipment_links k WHERE k.shipment_id = l.shipment_id AND k.link_status = 'ENDED');
  IF live > 0 THEN PERFORM audit.km_raise('PLAN_LINE_LINEAGE_STILL_ACTIVE', NEW.shipping_plan_line_id); END IF;
  RETURN NEW;
END $$;

-- "zz": fires after the 0014 / 0017 BEFORE INSERT triggers (alphabetical), so their refusal codes are unchanged
CREATE TRIGGER tg_ship_stock_reservations_zz_recreate_guard BEFORE INSERT ON ship.stock_reservations
  FOR EACH ROW EXECUTE FUNCTION ship_cancel.reservation_recreate_guard();
CREATE TRIGGER tg_ship_lineage_zz_recreate_guard BEFORE INSERT ON ship.reservation_source_lineage
  FOR EACH ROW EXECUTE FUNCTION ship_cancel.lineage_recreate_guard();

-- ---------------------------------------------------------------------------------------------------------------
-- 4. no revive: a draft cancelled through ship_cancel is never updated again (status, version, cells)
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ship_cancel.cancelled_draft_immutable()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'cancelled' AND EXISTS (SELECT 1 FROM ship_cancel.draft_cancellations k WHERE k.shipment_id = OLD.shipment_id) THEN
    PERFORM audit.km_raise('CANCELLED_DRAFT_IMMUTABLE', OLD.shipment_id);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tg_shipments_zz_cancelled_immutable BEFORE UPDATE ON core.shipments
  FOR EACH ROW EXECUTE FUNCTION ship_cancel.cancelled_draft_immutable();
