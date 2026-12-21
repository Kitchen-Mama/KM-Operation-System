-- 0026_ship_confirm_dispatch.down.sql  (lane D, round g)
-- Refuses while confirmations / consumptions exist, unless the session explicitly states a disposable synthetic DB:
--   SET km.allow_drop_ship_confirm = 'SYN_DISPOSABLE_ONLY';
-- With the flag the confirmation and movement history is dropped; pools are NOT moved back (their on_hand / reserved
-- then no longer reconcile under the 0020 books formula: disposable DB only). No shipment, reservation or receipt row is
-- deleted. ship_cancel.release_apply() is restored to the 0020 body byte for byte (text copied from 0020 by
-- outputs/phase2-ca-commands-20261218/D/tools/gen_0026_down.cjs).
DO $$
DECLARE n bigint;
BEGIN
  SELECT (SELECT count(*) FROM ship_confirm.shipment_confirmations) + (SELECT count(*) FROM ship_confirm.reservation_consumptions) INTO n;
  IF n > 0 AND coalesce(current_setting('km.allow_drop_ship_confirm', true), '') <> 'SYN_DISPOSABLE_ONLY' THEN
    PERFORM audit.km_raise('DOWN_REFUSED_CONFIRM_HISTORY_PRESENT', n || ' confirmation / consumption rows');
  END IF;
END $$;

-- 0020 body, restored exactly
CREATE OR REPLACE FUNCTION ship_cancel.release_apply()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  r ship.stock_reservations%ROWTYPE;
  c ship_cancel.draft_cancellations%ROWTYPE;
  p ship.stock_pools%ROWTYPE;
  st text; booked bigint; released bigint;
BEGIN
  SELECT * INTO r FROM ship.stock_reservations WHERE reservation_id = NEW.reservation_id;
  IF NOT FOUND THEN PERFORM audit.km_raise('RELEASE_RESERVATION_NOT_FOUND', NEW.reservation_id::text); END IF;
  IF r.shipment_id <> NEW.shipment_id OR r.shipment_line_id <> NEW.shipment_line_id OR r.shipping_plan_id <> NEW.shipping_plan_id
     OR r.shipping_plan_line_id <> NEW.shipping_plan_line_id OR r.stock_pool_id <> NEW.stock_pool_id
     OR r.requesting_company <> NEW.requesting_company OR r.stock_owner_company <> NEW.stock_owner_company
     OR r.warehouse_id <> NEW.warehouse_id OR r.sku <> NEW.sku OR r.qty <> NEW.qty THEN
    PERFORM audit.km_raise('RELEASE_LINEAGE_MISMATCH', NEW.reservation_id::text);
  END IF;
  SELECT * INTO c FROM ship_cancel.draft_cancellations WHERE cancellation_id = NEW.cancellation_id;
  IF NOT FOUND OR c.shipment_id <> NEW.shipment_id THEN PERFORM audit.km_raise('RELEASE_CANCELLATION_MISMATCH', NEW.reservation_id::text); END IF;
  IF (NEW.release_kind = 'WITH_CANCEL' AND c.release_path <> 'RELEASED_WITH_CANCEL')
     OR (NEW.release_kind = 'NAMED_RELEASE' AND c.release_path <> 'HELD_FOR_NAMED_RELEASE') THEN
    PERFORM audit.km_raise('RELEASE_KIND_NOT_ALLOWED_FOR_MODE', c.candidate_mode || ' ' || NEW.release_kind);
  END IF;
  SELECT status INTO st FROM core.shipments WHERE shipment_id = NEW.shipment_id;
  IF st IS DISTINCT FROM 'cancelled' THEN PERFORM audit.km_raise('RELEASE_SHIPMENT_NOT_CANCELLED', NEW.shipment_id); END IF;
  SELECT * INTO p FROM ship.stock_pools WHERE stock_pool_id = NEW.stock_pool_id FOR UPDATE;
  IF NOT FOUND THEN PERFORM audit.km_raise('RELEASE_POOL_NOT_FOUND', NEW.stock_pool_id); END IF;
  -- books before this movement: reserved = all reservations of the pool - all releases already written
  SELECT coalesce(sum(qty), 0) INTO booked FROM ship.stock_reservations WHERE stock_pool_id = NEW.stock_pool_id;
  SELECT coalesce(sum(qty), 0) INTO released FROM ship_cancel.reservation_releases WHERE stock_pool_id = NEW.stock_pool_id;
  IF p.reserved_qty <> booked - released THEN
    PERFORM audit.km_raise('RELEASE_POOL_BOOKS_MISMATCH', NEW.stock_pool_id || ' reserved ' || p.reserved_qty || ' books ' || booked || '-' || released);
  END IF;
  IF p.reserved_qty < NEW.qty THEN PERFORM audit.km_raise('RELEASE_EXCEEDS_RESERVED', NEW.stock_pool_id); END IF;
  NEW.pool_reserved_before := p.reserved_qty;  NEW.pool_reserved_after := p.reserved_qty - NEW.qty;
  NEW.pool_version_before  := p.pool_version;  NEW.pool_version_after  := p.pool_version + 1;
  -- nested trigger depth: ship.stock_pool_guard() lets reserved_qty move only from a trigger (0014)
  UPDATE ship.stock_pools SET reserved_qty = reserved_qty - NEW.qty, pool_version = pool_version + 1 WHERE stock_pool_id = NEW.stock_pool_id;
  RETURN NEW;
END $$;

DROP TRIGGER tg_ship_confirm_consumptions_a0_writer_gate ON ship_confirm.reservation_consumptions;
DROP FUNCTION ship_confirm.consumption_writer_gate();
DROP TRIGGER tg_ship_confirm_consumptions_apply ON ship_confirm.reservation_consumptions;
DROP FUNCTION ship_confirm.consumption_apply();
DROP TABLE ship_confirm.reservation_consumptions;
DROP TRIGGER tg_ship_confirm_confirmations_check ON ship_confirm.shipment_confirmations;
DROP FUNCTION ship_confirm.confirmation_check();
DROP TABLE ship_confirm.shipment_confirmations;
DROP SCHEMA ship_confirm;
