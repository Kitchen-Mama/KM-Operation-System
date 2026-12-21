-- 0022_ship_plan_approval_epoch.down.sql  (agent S, round f)
-- Refuses while approval history exists (an approval record, a plan with approval_epoch > 0, or a link carrying an
-- approval epoch / content fingerprint), unless the session explicitly states a disposable synthetic DB:
--   SET km.allow_drop_ship_approval = 'SYN_DISPOSABLE_ONLY';
-- With the flag, the dropped columns / table lose the approval epochs and fingerprints; no plan, link or draft row is
-- deleted. The 0021 insert guard body is restored exactly (re-creates after a changed plan are then refused again).
DO $$
DECLARE n bigint;
BEGIN
  SELECT (SELECT count(*) FROM ship_approval.plan_approvals)
       + (SELECT count(*) FROM ship.plan_input WHERE approval_epoch <> 0)
       + (SELECT count(*) FROM ship.plan_shipment_links WHERE approval_epoch IS NOT NULL OR content_fingerprint IS NOT NULL) INTO n;
  IF n > 0 AND coalesce(current_setting('km.allow_drop_ship_approval', true), '') <> 'SYN_DISPOSABLE_ONLY' THEN
    PERFORM audit.km_raise('DOWN_REFUSED_APPROVAL_EPOCH_HISTORY_PRESENT', n || ' approval rows / epochs / link bases');
  END IF;
END $$;

-- 0021 bodies, restored exactly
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

ALTER TABLE ship.plan_shipment_links DROP COLUMN content_fingerprint, DROP COLUMN approval_epoch;

DROP TRIGGER tg_ship_plan_input_zz_approval_record ON ship.plan_input;
DROP TRIGGER tg_ship_plan_input_zz_approval_epoch ON ship.plan_input;
DROP FUNCTION ship_approval.plan_approval_record();
DROP FUNCTION ship_approval.plan_epoch_guard();
ALTER TABLE ship.plan_input DROP COLUMN approval_epoch;

DROP TABLE ship_approval.plan_approvals;
DROP FUNCTION ship_approval.plan_content_fingerprint(text);
DROP SCHEMA ship_approval;
