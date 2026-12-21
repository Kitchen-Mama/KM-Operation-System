-- 0014_ship_draft_slice.down.sql  (P2-SHIP-DRAFT, agent C)
-- Refuses while reservation / link history exists, unless the session explicitly states a disposable synthetic DB:
--   SET km.allow_drop_ship_slice = 'SYN_DISPOSABLE_ONLY';
-- (same pattern as 0012). Rows this slice wrote into core.shipments / core.shipment_lines / outbox.* (0005 / 0008)
-- are not touched here; they belong to those migrations.
DO $$
DECLARE n bigint;
BEGIN
  SELECT (SELECT count(*) FROM ship.stock_reservations) + (SELECT count(*) FROM ship.plan_shipment_links) INTO n;
  IF n > 0 AND coalesce(current_setting('km.allow_drop_ship_slice', true), '') <> 'SYN_DISPOSABLE_ONLY' THEN
    PERFORM audit.km_raise('DOWN_REFUSED_SHIP_HISTORY_PRESENT', n || ' reservation/link rows');
  END IF;
END $$;

DROP TABLE ship.stock_reservations;
DROP FUNCTION ship.stock_reservation_apply();
DROP TABLE ship.plan_shipment_links;
DROP TABLE ship.stock_pools;
DROP FUNCTION ship.stock_pool_guard();
DROP TABLE ship.plan_input_lines;
DROP TABLE ship.plan_input;
DROP SCHEMA ship;
