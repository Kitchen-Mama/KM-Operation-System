-- 0017_stock_source_bridge.down.sql  (P2-STOCK-BRIDGE, agent C)
-- Refuses while bridge history exists (lineage rows, source snapshots, a plan line naming a Listing, or a pool row
-- written under the 0017 key), unless the session explicitly states a disposable synthetic DB:
--   SET km.allow_drop_stock_bridge = 'SYN_DISPOSABLE_ONLY';
-- Reservations themselves belong to 0014 and are not touched. The 0014 reservation trigger body is restored exactly.
DO $$
DECLARE n bigint;
BEGIN
  SELECT (SELECT count(*) FROM ship.reservation_source_lineage) + (SELECT count(*) FROM ship.source_snapshots)
       + (SELECT count(*) FROM ship.plan_input_lines WHERE marketplace_sku_id IS NOT NULL)
       + (SELECT count(*) FROM ship.stock_pools WHERE inventory_condition = 'NOT_A_STOCK_DIMENSION') INTO n;
  IF n > 0 AND coalesce(current_setting('km.allow_drop_stock_bridge', true), '') <> 'SYN_DISPOSABLE_ONLY' THEN
    PERFORM audit.km_raise('DOWN_REFUSED_STOCK_BRIDGE_HISTORY_PRESENT', n || ' bridge rows');
  END IF;
END $$;

-- 0014 body of ship.stock_reservation_apply(), restored byte-for-byte between the dollar quotes
CREATE OR REPLACE FUNCTION ship.stock_reservation_apply()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  p ship.stock_pools%ROWTYPE;
  l ship.plan_input_lines%ROWTYPE;
  pl ship.plan_input%ROWTYPE;
BEGIN
  SELECT * INTO p FROM ship.stock_pools WHERE stock_pool_id = NEW.stock_pool_id FOR UPDATE;
  IF NOT FOUND THEN PERFORM audit.km_raise('RESERVATION_POOL_NOT_FOUND', NEW.stock_pool_id); END IF;
  IF p.on_hand_qty IS NULL THEN PERFORM audit.km_raise('RESERVATION_STOCK_QTY_UNKNOWN', p.stock_pool_id); END IF;
  IF p.warehouse_id <> NEW.warehouse_id OR p.sku <> NEW.sku OR p.inventory_condition <> NEW.inventory_condition
     OR p.stock_owner_company <> NEW.stock_owner_company OR p.site_id IS DISTINCT FROM NEW.site_id THEN
    PERFORM audit.km_raise('RESERVATION_POOL_IDENTITY_MISMATCH', NEW.stock_pool_id);
  END IF;
  SELECT * INTO l FROM ship.plan_input_lines WHERE shipping_plan_line_id = NEW.shipping_plan_line_id;
  SELECT * INTO pl FROM ship.plan_input WHERE shipping_plan_id = l.shipping_plan_id;
  IF l.shipping_plan_id <> NEW.shipping_plan_id OR l.sku <> NEW.sku OR l.inventory_condition <> NEW.inventory_condition
     OR pl.company <> NEW.requesting_company OR pl.source_warehouse_id IS DISTINCT FROM NEW.warehouse_id THEN
    PERFORM audit.km_raise('RESERVATION_LINEAGE_MISMATCH', NEW.shipping_plan_line_id);
  END IF;
  IF l.approved_qty IS NULL OR NEW.qty > l.approved_qty THEN
    PERFORM audit.km_raise('RESERVATION_EXCEEDS_PLAN_LINE', NEW.shipping_plan_line_id);
  END IF;
  -- the pool CHECK ck_ship_stock_pools_no_over_reservation refuses an over-reservation (SQLSTATE 23514)
  UPDATE ship.stock_pools SET reserved_qty = reserved_qty + NEW.qty, pool_version = pool_version + 1
   WHERE stock_pool_id = NEW.stock_pool_id;
  RETURN NEW;
END $$;

DROP TABLE ship.reservation_source_lineage;
DROP FUNCTION ship.reservation_lineage_check();
DROP FUNCTION ship.raw_int(text);
DROP TABLE ship.source_heads;
DROP FUNCTION ship.source_head_guard();
DROP TABLE ship.source_stock_ledger_rows;
DROP TABLE ship.source_stock_rows;
DROP TABLE ship.source_warehouse_rows;
DROP TABLE ship.source_listing_rows;
DROP FUNCTION ship.source_row_seal_guard();
DROP TABLE ship.source_snapshots;

ALTER TABLE ship.plan_input_lines DROP COLUMN marketplace_sku_id;

-- restore the 0014 pool key (stock_pools rows were never rewritten; the 4-column key is implied by the 2-column one)
ALTER TABLE ship.stock_pools DROP CONSTRAINT ck_ship_stock_pools_condition_not_a_key;
ALTER TABLE ship.stock_pools ALTER COLUMN inventory_condition DROP DEFAULT;
ALTER TABLE ship.stock_pools ADD CONSTRAINT uq_ship_stock_pools_key UNIQUE (warehouse_id, sku, inventory_condition, stock_owner_company);
ALTER TABLE ship.stock_pools DROP CONSTRAINT uq_ship_stock_pools_wh_sku;
COMMENT ON TABLE ship.stock_pools IS 'CANDIDATE authoritative stock pool (synthetic). reserved_qty moves only through ship.stock_reservations. [NO_SOURCE_MAP: SYNTHETIC fixture input (identity, on_hand_qty, stock_owner_company) plus command-maintained runtime columns (reserved_qty, pool_version). The mapping to the real factory_stock / overseas_inventory_snapshot sheets is OPEN and NOT migrated; stock_owner_company and inventory_condition have no GS source (D-1 / R9 open).]';
