-- 0014_ship_draft_slice.up.sql  (P2-SHIP-DRAFT, agent C, 2026-12-18 c)
-- CANDIDATE, local only, synthetic data only. Shipment slice: fixture-fed approved-plan input, an authoritative stock
-- pool with a version, append-only reservations, a plan <-> draft link. Reuses core.shipments / core.shipment_lines
-- (0005) and outbox.command_receipts / outbox.outbox_events (0008). Adds no column to, and weakens no constraint of, any
-- existing table; rewrites no existing row.
-- Rules traced to public GS in outputs/phase2-ship-slice-20261218/C/GS-TRACE.md. Nothing here is an Owner policy:
-- stock ownership (D-1), condition on stock (R9), cancel / release and roles stay OPEN.

CREATE SCHEMA ship;

-- ---------------------------------------------------------------------------------------------------------------
-- FIXTURE-FED approved-plan input. The shipment command only READS these rows; nothing in this slice approves a plan.
-- Status vocabulary = the values 11_ writes to shipping_plans.status (11_:770, 1205, 1266, 1281, 1303).
-- ---------------------------------------------------------------------------------------------------------------
CREATE TABLE ship.plan_input (
  shipping_plan_id         text        PRIMARY KEY CHECK (shipping_plan_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'),
  parent_shipping_plan_id  text,
  plan_version             bigint      NOT NULL CHECK (plan_version >= 1),
  status                   text        NOT NULL CHECK (status IN ('draft', 'pending_approval', 'approved', 'cancelled')),
  company                  text        NOT NULL CHECK (btrim(company) <> ''),   -- requesting (demand) company
  country                  text,
  marketplace              text,
  source_warehouse_id      text,
  destination_warehouse_id text,
  destination_type         text,
  shipping_method          text,
  approved_by              text,
  approved_at              text,
  sys_origin               text        NOT NULL CHECK (sys_origin = 'SYNTHETIC_TEST'),
  sys_created_at           timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE ship.plan_input IS 'FIXTURE_FED_PLAN_INPUT (synthetic only). Approved-plan facts as an INPUT; not a plan workflow. [NO_SOURCE_MAP: SYNTHETIC fixture input only (sys_origin SYNTHETIC_TEST). The mapping to the real shipping_plans sheet is OPEN and NOT migrated; no column here is a migrated source column.]';

CREATE TABLE ship.plan_input_lines (
  shipping_plan_line_id    text        PRIMARY KEY CHECK (shipping_plan_line_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'),
  shipping_plan_id         text        NOT NULL REFERENCES ship.plan_input (shipping_plan_id),
  sku                      text        NOT NULL CHECK (btrim(sku) <> ''),
  inventory_condition      text        NOT NULL CHECK (btrim(inventory_condition) <> ''),  -- CANDIDATE (R9: GS stock has none)
  approved_qty             bigint      CHECK (approved_qty IS NULL OR approved_qty > 0),    -- NULL = UNKNOWN, never 0
  sys_origin               text        NOT NULL CHECK (sys_origin = 'SYNTHETIC_TEST'),
  sys_created_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_ship_plan_input_lines_plan ON ship.plan_input_lines (shipping_plan_id);
COMMENT ON TABLE ship.plan_input_lines IS 'FIXTURE_FED_PLAN_INPUT lines (synthetic only). [NO_SOURCE_MAP: SYNTHETIC fixture input only (sys_origin SYNTHETIC_TEST). The mapping to the real shipping_plan_lines sheet is OPEN and NOT migrated; inventory_condition is a candidate column with no GS source.]';

-- ---------------------------------------------------------------------------------------------------------------
-- Authoritative stock pool. available = on_hand_qty - reserved_qty (21_:94 factory; 05_:626-641 overseas keeps the
-- same identity: on_hand = wh_available + wh_reserved). on_hand_qty NULL = UNKNOWN (never 0).
-- Pool key keeps the stock-owning company as its own column: rows of different owners are never merged (D-1 OPEN).
-- ---------------------------------------------------------------------------------------------------------------
CREATE TABLE ship.stock_pools (
  stock_pool_id            text        PRIMARY KEY CHECK (stock_pool_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'),
  stock_domain             text        NOT NULL CHECK (stock_domain IN ('FACTORY', 'OVERSEAS')),  -- 12_:954-984
  site_id                  text,                                                                -- UNKNOWN in GS stock rows
  warehouse_id             text        NOT NULL CHECK (btrim(warehouse_id) <> ''),
  sku                      text        NOT NULL CHECK (btrim(sku) <> ''),
  inventory_condition      text        NOT NULL CHECK (btrim(inventory_condition) <> ''),
  stock_owner_company      text        NOT NULL CHECK (btrim(stock_owner_company) <> ''),
  on_hand_qty              bigint      CHECK (on_hand_qty IS NULL OR on_hand_qty >= 0),
  reserved_qty             bigint      NOT NULL DEFAULT 0 CHECK (reserved_qty >= 0),
  pool_version             bigint      NOT NULL DEFAULT 1 CHECK (pool_version >= 1),
  sys_origin               text        NOT NULL CHECK (sys_origin = 'SYNTHETIC_TEST'),
  sys_updated_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_ship_stock_pools_no_over_reservation CHECK (on_hand_qty IS NULL OR reserved_qty <= on_hand_qty),
  CONSTRAINT uq_ship_stock_pools_key UNIQUE (warehouse_id, sku, inventory_condition, stock_owner_company)
);
COMMENT ON TABLE ship.stock_pools IS 'CANDIDATE authoritative stock pool (synthetic). reserved_qty moves only through ship.stock_reservations. [NO_SOURCE_MAP: SYNTHETIC fixture input (identity, on_hand_qty, stock_owner_company) plus command-maintained runtime columns (reserved_qty, pool_version). The mapping to the real factory_stock / overseas_inventory_snapshot sheets is OPEN and NOT migrated; stock_owner_company and inventory_condition have no GS source (D-1 / R9 open).]';

CREATE OR REPLACE FUNCTION ship.stock_pool_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.pool_version <> OLD.pool_version + 1 THEN
    PERFORM audit.km_raise('STOCK_POOL_VERSION_NOT_INCREMENTED', OLD.stock_pool_id || ' ' || OLD.pool_version || ' -> ' || NEW.pool_version);
  END IF;
  IF NEW.stock_pool_id <> OLD.stock_pool_id OR NEW.warehouse_id <> OLD.warehouse_id OR NEW.sku <> OLD.sku
     OR NEW.inventory_condition <> OLD.inventory_condition OR NEW.stock_owner_company <> OLD.stock_owner_company
     OR NEW.stock_domain <> OLD.stock_domain OR NEW.site_id IS DISTINCT FROM OLD.site_id THEN
    PERFORM audit.km_raise('STOCK_POOL_IDENTITY_IMMUTABLE', OLD.stock_pool_id);
  END IF;
  -- reserved_qty may change only from the reservation trigger (nested depth), never by a direct UPDATE
  IF NEW.reserved_qty <> OLD.reserved_qty AND pg_trigger_depth() < 2 THEN
    PERFORM audit.km_raise('STOCK_POOL_RESERVED_DIRECT_WRITE_REFUSED', OLD.stock_pool_id);
  END IF;
  NEW.sys_updated_at := now();
  RETURN NEW;
END $$;
CREATE TRIGGER tg_ship_stock_pools_guard BEFORE UPDATE ON ship.stock_pools
  FOR EACH ROW EXECUTE FUNCTION ship.stock_pool_guard();
CREATE TRIGGER tg_ship_stock_pools_no_delete BEFORE DELETE ON ship.stock_pools
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();

-- ---------------------------------------------------------------------------------------------------------------
-- Plan <-> draft link: one draft per plan, ever (cancel / release policy OPEN; this key would have to be revisited then).
-- ---------------------------------------------------------------------------------------------------------------
CREATE TABLE ship.plan_shipment_links (
  shipping_plan_id         text        PRIMARY KEY REFERENCES ship.plan_input (shipping_plan_id),
  shipment_id              text        NOT NULL UNIQUE REFERENCES core.shipments (shipment_id),
  command_receipt_id       uuid        NOT NULL REFERENCES outbox.command_receipts (receipt_id),
  created_at               timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE ship.plan_shipment_links IS 'Plan <-> Shipment Draft link written by SHIP.DRAFT.FROM_APPROVED_PLAN.V1. [NO_SOURCE_MAP: runtime system table written only by the server command; no sheet source.]';
CREATE TRIGGER tg_ship_plan_shipment_links_append_only BEFORE UPDATE OR DELETE ON ship.plan_shipment_links
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();

-- ---------------------------------------------------------------------------------------------------------------
-- Reservations: append-only (release / cancel OPEN). Every row keeps requesting company, stock-owning company,
-- site / warehouse / SKU / condition and the source plan line. One reservation per plan line and per shipment line.
-- ---------------------------------------------------------------------------------------------------------------
CREATE TABLE ship.stock_reservations (
  reservation_id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_id              text        NOT NULL REFERENCES core.shipments (shipment_id),
  shipment_line_id         text        NOT NULL UNIQUE REFERENCES core.shipment_lines (shipment_line_id),
  shipping_plan_id         text        NOT NULL REFERENCES ship.plan_input (shipping_plan_id),
  shipping_plan_line_id    text        NOT NULL UNIQUE REFERENCES ship.plan_input_lines (shipping_plan_line_id),
  stock_pool_id            text        NOT NULL REFERENCES ship.stock_pools (stock_pool_id),
  requesting_company       text        NOT NULL,
  stock_owner_company      text        NOT NULL,
  site_id                  text,
  warehouse_id             text        NOT NULL,
  sku                      text        NOT NULL,
  inventory_condition      text        NOT NULL,
  qty                      bigint      NOT NULL CHECK (qty > 0),
  command_receipt_id       uuid        NOT NULL REFERENCES outbox.command_receipts (receipt_id),
  created_at               timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE ship.stock_reservations IS 'Append-only stock reservations written by SHIP.DRAFT.FROM_APPROVED_PLAN.V1. [NO_SOURCE_MAP: runtime system table written only by the server command; no sheet source (GS reservations live as factory_stock_movements / overseas_inventory_movements rows, not migrated here).]';
CREATE INDEX ix_ship_stock_reservations_pool ON ship.stock_reservations (stock_pool_id);
CREATE INDEX ix_ship_stock_reservations_shipment ON ship.stock_reservations (shipment_id);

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
CREATE TRIGGER tg_ship_stock_reservations_apply BEFORE INSERT ON ship.stock_reservations
  FOR EACH ROW EXECUTE FUNCTION ship.stock_reservation_apply();
CREATE TRIGGER tg_ship_stock_reservations_append_only BEFORE UPDATE OR DELETE ON ship.stock_reservations
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_ship_stock_reservations_no_truncate BEFORE TRUNCATE ON ship.stock_reservations
  FOR EACH STATEMENT EXECUTE FUNCTION audit.km_append_only();
