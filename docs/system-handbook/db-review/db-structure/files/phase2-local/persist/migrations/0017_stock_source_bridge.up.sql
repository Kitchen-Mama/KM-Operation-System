-- 0017_stock_source_bridge.up.sql  (P2-STOCK-BRIDGE, agent C, 2026-12-18 d)
-- CANDIDATE, local only, synthetic data only. Forward migration on top of 0014 (frozen). Rewrites no existing row.
--
-- Owner authority (LS/docs/phase2/preparation/22-owner-decision-pack.md):
--   §0.6 line 77   factory pool key warehouse_id|sku, factory owner ResTW, usable by every company; every movement keeps
--                  requesting company and stock-owning company apart.
--   §0.8 line 110  one company per warehouse record; same site, different companies = different warehouse records.
--   §0.13 lines 510-514 (round 38) New / Like New share the master SKU in different warehouses; condition comes only from
--                  the trusted Listing; warehouse purpose is an eligibility check; pool = warehouse record + master SKU;
--                  blank field -> RC-5 default, whole source missing / failed / untrusted -> UNKNOWN, refused.
--   §0.13 line 522 (round 40) a factory supplies New only: FACTORY_NOT_LIKE_NEW_SOURCE.
--   06-domain-contracts.md line 242 (RC-5), RC-2 (cross-company only for factory stock).
--
-- What changes
--   1. ship.stock_pools key: (warehouse_id, sku, inventory_condition, stock_owner_company) -> (warehouse_id, sku).
--      The new UNIQUE is strictly stronger than the old one, so no constraint is weakened. stock_owner_company stays an
--      attribute. inventory_condition is no longer a stock dimension: new rows must carry 'NOT_A_STOCK_DIMENSION'
--      (CHECK ... NOT VALID: rows written before 0017 are not rewritten; they can no longer take a reservation).
--   2. ship.plan_input_lines gets a nullable marketplace_sku_id (the Listing the line sells). NULL = no trusted Listing.
--   3. Synthetic source snapshots (listing master, warehouse master, factory stock, overseas stock + reservation ledger)
--      with read status, version, observation time, row count and digest; one head per source kind.
--   4. ship.reservation_source_lineage: one row per reservation, the source facts the decision used.
--   5. ship.stock_reservation_apply() is replaced: the pool-condition equality is gone (condition is not a pool fact);
--      in its place every reservation needs a lineage row whose snapshots are the current heads and whose facts pass the
--      RC-5 eligibility rules. Down restores the 0014 body exactly.
--
-- Nothing here is real data or a migrated source column. The 92 sheet business keys stay OPEN.

-- ---------------------------------------------------------------------------------------------------------------
-- 1. pool key realignment
-- ---------------------------------------------------------------------------------------------------------------
ALTER TABLE ship.stock_pools ADD CONSTRAINT uq_ship_stock_pools_wh_sku UNIQUE (warehouse_id, sku);
ALTER TABLE ship.stock_pools DROP CONSTRAINT uq_ship_stock_pools_key;   -- implied by uq_ship_stock_pools_wh_sku
ALTER TABLE ship.stock_pools ALTER COLUMN inventory_condition SET DEFAULT 'NOT_A_STOCK_DIMENSION';
ALTER TABLE ship.stock_pools ADD CONSTRAINT ck_ship_stock_pools_condition_not_a_key
  CHECK (inventory_condition = 'NOT_A_STOCK_DIMENSION') NOT VALID;
COMMENT ON TABLE ship.stock_pools IS 'CANDIDATE authoritative stock pool (synthetic). Key (warehouse_id, sku) since 0017 (Owner 22 §0.6 / §0.8 / §0.13; RC-5). on_hand_qty = the quantity bridged from the source (factory: fac_current_stock - fac_reserved_stock; overseas: wh_available_stock); reserved_qty moves only through ship.stock_reservations. stock_owner_company is an attribute and must equal the warehouse master company. inventory_condition is NOT a stock dimension (0017 CHECK, legacy 0014 column). [NO_SOURCE_MAP: SYNTHETIC fixture input (identity, on_hand_qty, stock_owner_company) plus command-maintained runtime columns (reserved_qty, pool_version). The mapping to the real factory_stock / overseas_inventory_snapshot sheets is OPEN and NOT migrated.]';

-- ---------------------------------------------------------------------------------------------------------------
-- 2. the Listing a plan line sells (fixture-fed, like the rest of plan_input_lines)
-- ---------------------------------------------------------------------------------------------------------------
ALTER TABLE ship.plan_input_lines ADD COLUMN marketplace_sku_id text
  CHECK (marketplace_sku_id IS NULL OR marketplace_sku_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$');

-- ---------------------------------------------------------------------------------------------------------------
-- 3. source snapshots
-- ---------------------------------------------------------------------------------------------------------------
CREATE TABLE ship.source_snapshots (
  snapshot_id       text        PRIMARY KEY CHECK (snapshot_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'),
  source_kind       text        NOT NULL CHECK (source_kind IN ('LISTING_MASTER', 'WAREHOUSE_MASTER', 'FACTORY_STOCK', 'OVERSEAS_STOCK')),
  snapshot_version  bigint      NOT NULL CHECK (snapshot_version >= 1),
  observed_at       timestamptz NOT NULL,
  read_status       text        NOT NULL CHECK (read_status IN ('OK', 'MISSING', 'FAILED', 'UNTRUSTED')),
  row_count         bigint      NOT NULL CHECK (row_count >= 0),
  source_digest     text        CHECK (source_digest IS NULL OR source_digest ~ '^sha256:[0-9a-f]{64}$'),
  sys_origin        text        NOT NULL CHECK (sys_origin = 'SYNTHETIC_TEST'),
  sys_created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_ship_source_snapshots_version UNIQUE (source_kind, snapshot_version),
  CONSTRAINT uq_ship_source_snapshots_kind_id UNIQUE (snapshot_id, source_kind),
  CONSTRAINT ck_ship_source_snapshots_ok_has_digest CHECK (read_status <> 'OK' OR source_digest IS NOT NULL),
  CONSTRAINT ck_ship_source_snapshots_not_ok_is_empty CHECK (read_status = 'OK' OR (row_count = 0 AND source_digest IS NULL))
);
COMMENT ON TABLE ship.source_snapshots IS 'One observation of one synthetic source (read status, version, observed_at, row count, digest computed by ship/src/stock_source.ts). Append-only. [NO_SOURCE_MAP: SYNTHETIC source observation only (sys_origin SYNTHETIC_TEST). The real Listing master (marketplace_skus), warehouses, factory_stock and overseas_inventory_snapshot sheets are NOT read and NOT migrated; their mapping is OPEN.]';
CREATE TRIGGER tg_ship_source_snapshots_append_only BEFORE UPDATE OR DELETE ON ship.source_snapshots
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_ship_source_snapshots_no_truncate BEFORE TRUNCATE ON ship.source_snapshots
  FOR EACH STATEMENT EXECUTE FUNCTION audit.km_append_only();

-- the authoritative (current) snapshot per source kind; moves forward only
CREATE TABLE ship.source_heads (
  source_kind       text        PRIMARY KEY CHECK (source_kind IN ('LISTING_MASTER', 'WAREHOUSE_MASTER', 'FACTORY_STOCK', 'OVERSEAS_STOCK')),
  snapshot_id       text        NOT NULL,
  snapshot_version  bigint      NOT NULL CHECK (snapshot_version >= 1),
  sys_updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_ship_source_heads_snapshot FOREIGN KEY (snapshot_id, source_kind) REFERENCES ship.source_snapshots (snapshot_id, source_kind)
);
COMMENT ON TABLE ship.source_heads IS 'Authoritative snapshot per synthetic source kind (forward only, never deleted). The shipment command holds these rows FOR SHARE until COMMIT, so a newer snapshot cannot be published under a running decision. [NO_SOURCE_MAP: runtime system table over synthetic snapshots; no sheet source.]';

CREATE OR REPLACE FUNCTION ship.source_head_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v bigint; rc bigint; n bigint; k text;
BEGIN
  SELECT snapshot_version, row_count, source_kind INTO v, rc, k FROM ship.source_snapshots WHERE snapshot_id = NEW.snapshot_id;
  IF NOT FOUND OR k <> NEW.source_kind OR v <> NEW.snapshot_version THEN
    PERFORM audit.km_raise('SOURCE_HEAD_SNAPSHOT_MISMATCH', NEW.source_kind || ' ' || NEW.snapshot_id);
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.source_kind <> OLD.source_kind THEN PERFORM audit.km_raise('SOURCE_HEAD_KIND_IMMUTABLE', OLD.source_kind); END IF;
    IF NEW.snapshot_version <= OLD.snapshot_version THEN
      PERFORM audit.km_raise('SOURCE_HEAD_NOT_FORWARD', OLD.source_kind || ' ' || OLD.snapshot_version || ' -> ' || NEW.snapshot_version);
    END IF;
  END IF;
  -- the published row count must equal the rows actually stored (a snapshot is sealed once it is head)
  SELECT CASE k
    WHEN 'LISTING_MASTER'   THEN (SELECT count(*) FROM ship.source_listing_rows   r WHERE r.snapshot_id = NEW.snapshot_id)
    WHEN 'WAREHOUSE_MASTER' THEN (SELECT count(*) FROM ship.source_warehouse_rows r WHERE r.snapshot_id = NEW.snapshot_id)
    ELSE (SELECT count(*) FROM ship.source_stock_rows r WHERE r.snapshot_id = NEW.snapshot_id)
         + (SELECT count(*) FROM ship.source_stock_ledger_rows r WHERE r.snapshot_id = NEW.snapshot_id) END INTO n;
  IF n <> rc THEN PERFORM audit.km_raise('SOURCE_SNAPSHOT_ROW_COUNT_MISMATCH', NEW.snapshot_id || ' ' || n || '/' || rc); END IF;
  NEW.sys_updated_at := now();
  RETURN NEW;
END $$;

-- rows may be added to a snapshot only while it is newer than its kind's head (sealed after publish)
CREATE OR REPLACE FUNCTION ship.source_row_seal_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE k text; v bigint; hv bigint; st text;
BEGIN
  SELECT source_kind, snapshot_version, read_status INTO k, v, st FROM ship.source_snapshots WHERE snapshot_id = NEW.snapshot_id;
  IF NOT FOUND THEN PERFORM audit.km_raise('SOURCE_ROW_SNAPSHOT_NOT_FOUND', NEW.snapshot_id); END IF;
  IF st <> 'OK' THEN PERFORM audit.km_raise('SOURCE_ROW_IN_NOT_OK_SNAPSHOT', NEW.snapshot_id || ' ' || st); END IF;
  IF (TG_TABLE_NAME = 'source_listing_rows' AND k <> 'LISTING_MASTER') OR (TG_TABLE_NAME = 'source_warehouse_rows' AND k <> 'WAREHOUSE_MASTER')
     OR (TG_TABLE_NAME IN ('source_stock_rows', 'source_stock_ledger_rows') AND k NOT IN ('FACTORY_STOCK', 'OVERSEAS_STOCK')) THEN
    PERFORM audit.km_raise('SOURCE_ROW_KIND_MISMATCH', TG_TABLE_NAME || ' ' || NEW.snapshot_id || ' ' || k);
  END IF;
  SELECT snapshot_version INTO hv FROM ship.source_heads WHERE source_kind = k;
  IF FOUND AND v <= hv THEN PERFORM audit.km_raise('SOURCE_SNAPSHOT_SEALED', NEW.snapshot_id); END IF;
  RETURN NEW;
END $$;

CREATE TABLE ship.source_listing_rows (
  snapshot_id              text NOT NULL REFERENCES ship.source_snapshots (snapshot_id),
  source_row_id            text NOT NULL CHECK (source_row_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'),
  marketplace_sku_id       text NOT NULL CHECK (btrim(marketplace_sku_id) <> ''),
  sku                      text NOT NULL CHECK (btrim(sku) <> ''),
  raw_inventory_condition  text,                     -- raw value as read; NULL / blank = RC-5 default NEW
  PRIMARY KEY (snapshot_id, source_row_id),
  CONSTRAINT uq_ship_source_listing_rows_msku UNIQUE (snapshot_id, marketplace_sku_id)
);
COMMENT ON TABLE ship.source_listing_rows IS 'Synthetic Listing master rows of one snapshot (raw inventory_condition kept as read). [NO_SOURCE_MAP: SYNTHETIC rows only; the real marketplace_skus sheet is NOT read and NOT migrated.]';

CREATE TABLE ship.source_warehouse_rows (
  snapshot_id                text NOT NULL REFERENCES ship.source_snapshots (snapshot_id),
  source_row_id              text NOT NULL CHECK (source_row_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'),
  warehouse_id               text NOT NULL CHECK (btrim(warehouse_id) <> ''),
  raw_company                text,                   -- the one company of this warehouse record (§0.8); blank = UNKNOWN (no default)
  raw_is_factory_warehouse   text,                   -- 'TRUE' / 'FALSE' / blank (= FALSE, 05_ ovsReadWarehouseRecord_); else UNKNOWN
  raw_warehouse_purpose      text,                   -- GENERAL / REFURBISH / blank (= GENERAL, RC-5); else invalid
  physical_site_id           text,                   -- the physical site several warehouse records may share (D-U01)
  PRIMARY KEY (snapshot_id, source_row_id),
  CONSTRAINT uq_ship_source_warehouse_rows_wh UNIQUE (snapshot_id, warehouse_id)
);
COMMENT ON TABLE ship.source_warehouse_rows IS 'Synthetic warehouse master rows of one snapshot (company, factory flag, purpose, physical site kept as read). [NO_SOURCE_MAP: SYNTHETIC rows only; the real warehouses sheet is NOT read and NOT migrated.]';

CREATE TABLE ship.source_stock_rows (
  snapshot_id        text NOT NULL REFERENCES ship.source_snapshots (snapshot_id),
  source_row_id      text NOT NULL CHECK (source_row_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'),
  warehouse_id       text NOT NULL CHECK (btrim(warehouse_id) <> ''),
  sku                text NOT NULL CHECK (btrim(sku) <> ''),
  raw_stock_qty      text,     -- FACTORY_STOCK: fac_current_stock (21_:73); OVERSEAS_STOCK: wh_available_stock (05_:341-344)
  raw_reserved_qty   text,     -- fac_reserved_stock / wh_reserved_stock (stored reserved cell)
  PRIMARY KEY (snapshot_id, source_row_id),
  CONSTRAINT uq_ship_source_stock_rows_key UNIQUE (snapshot_id, warehouse_id, sku)
);
COMMENT ON TABLE ship.source_stock_rows IS 'Synthetic stock balance rows of one snapshot (raw text values as read; strict integers or UNKNOWN). [NO_SOURCE_MAP: SYNTHETIC rows only; the real factory_stock / overseas_inventory_snapshot sheets are NOT read and NOT migrated.]';

CREATE TABLE ship.source_stock_ledger_rows (
  snapshot_id        text NOT NULL REFERENCES ship.source_snapshots (snapshot_id),
  source_row_id      text NOT NULL CHECK (source_row_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'),
  warehouse_id       text NOT NULL CHECK (btrim(warehouse_id) <> ''),
  sku                text NOT NULL CHECK (btrim(sku) <> ''),
  movement_type      text NOT NULL,        -- reservation_acquire / reservation_release (21_ / 05_ vocabulary); anything else = UNKNOWN
  raw_qty            text,                 -- signed: acquire > 0, release < 0 (12_:1477)
  PRIMARY KEY (snapshot_id, source_row_id)
);
COMMENT ON TABLE ship.source_stock_ledger_rows IS 'Synthetic reserved-axis movement rows of one stock snapshot (the source reservation ledger the stored reserved cell must equal, 12_:1430-1511). [NO_SOURCE_MAP: SYNTHETIC rows only; the real factory_stock_movements / overseas_inventory_movements sheets are NOT read and NOT migrated.]';

CREATE TRIGGER tg_ship_source_listing_rows_seal BEFORE INSERT ON ship.source_listing_rows FOR EACH ROW EXECUTE FUNCTION ship.source_row_seal_guard();
CREATE TRIGGER tg_ship_source_warehouse_rows_seal BEFORE INSERT ON ship.source_warehouse_rows FOR EACH ROW EXECUTE FUNCTION ship.source_row_seal_guard();
CREATE TRIGGER tg_ship_source_stock_rows_seal BEFORE INSERT ON ship.source_stock_rows FOR EACH ROW EXECUTE FUNCTION ship.source_row_seal_guard();
CREATE TRIGGER tg_ship_source_stock_ledger_rows_seal BEFORE INSERT ON ship.source_stock_ledger_rows FOR EACH ROW EXECUTE FUNCTION ship.source_row_seal_guard();
CREATE TRIGGER tg_ship_source_listing_rows_append_only BEFORE UPDATE OR DELETE ON ship.source_listing_rows FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_ship_source_warehouse_rows_append_only BEFORE UPDATE OR DELETE ON ship.source_warehouse_rows FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_ship_source_stock_rows_append_only BEFORE UPDATE OR DELETE ON ship.source_stock_rows FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_ship_source_stock_ledger_rows_append_only BEFORE UPDATE OR DELETE ON ship.source_stock_ledger_rows FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_ship_source_listing_rows_no_truncate BEFORE TRUNCATE ON ship.source_listing_rows FOR EACH STATEMENT EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_ship_source_warehouse_rows_no_truncate BEFORE TRUNCATE ON ship.source_warehouse_rows FOR EACH STATEMENT EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_ship_source_stock_rows_no_truncate BEFORE TRUNCATE ON ship.source_stock_rows FOR EACH STATEMENT EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_ship_source_stock_ledger_rows_no_truncate BEFORE TRUNCATE ON ship.source_stock_ledger_rows FOR EACH STATEMENT EXECUTE FUNCTION audit.km_append_only();

CREATE TRIGGER tg_ship_source_heads_guard BEFORE INSERT OR UPDATE ON ship.source_heads FOR EACH ROW EXECUTE FUNCTION ship.source_head_guard();
CREATE TRIGGER tg_ship_source_heads_no_delete BEFORE DELETE ON ship.source_heads FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_ship_source_heads_no_truncate BEFORE TRUNCATE ON ship.source_heads FOR EACH STATEMENT EXECUTE FUNCTION audit.km_append_only();

-- strict integer of a raw text value (12_ shipmentBooksInt_: ^[+-]?digits$ after trim); NULL = not a number / blank
CREATE OR REPLACE FUNCTION ship.raw_int(v text) RETURNS bigint LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN v IS NOT NULL AND btrim(v) ~ '^[+-]?[0-9]{1,15}$' THEN btrim(v)::bigint ELSE NULL END
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- 4. lineage of every reservation: the source facts its decision used
-- ---------------------------------------------------------------------------------------------------------------
CREATE TABLE ship.reservation_source_lineage (
  shipment_line_id           text        PRIMARY KEY REFERENCES core.shipment_lines (shipment_line_id),
  shipping_plan_line_id      text        NOT NULL UNIQUE REFERENCES ship.plan_input_lines (shipping_plan_line_id),
  stock_pool_id              text        NOT NULL REFERENCES ship.stock_pools (stock_pool_id),
  requesting_company         text        NOT NULL,
  listing_snapshot_id        text        NOT NULL,
  listing_source_row_id      text        NOT NULL,
  marketplace_sku_id         text        NOT NULL,
  raw_inventory_condition    text,
  resolved_condition         text        NOT NULL CHECK (resolved_condition IN ('NEW', 'LIKE_NEW')),
  condition_status           text        NOT NULL CHECK (condition_status IN ('OK', 'BLANK_DEFAULT')),
  warehouse_snapshot_id      text        NOT NULL,
  warehouse_source_row_id    text        NOT NULL,
  warehouse_id               text        NOT NULL,
  warehouse_company          text        NOT NULL,
  raw_is_factory_warehouse   text,
  is_factory                 boolean     NOT NULL,
  raw_warehouse_purpose      text,
  resolved_purpose           text        NOT NULL CHECK (resolved_purpose IN ('GENERAL', 'REFURBISH')),
  purpose_status             text        NOT NULL CHECK (purpose_status IN ('OK', 'BLANK_DEFAULT')),
  physical_site_id           text,
  stock_snapshot_id          text        NOT NULL,
  stock_source_row_id        text        NOT NULL,
  sku                        text        NOT NULL,
  raw_stock_qty              text,
  raw_reserved_qty           text,
  ledger_reserved_qty        bigint      NOT NULL,
  bridged_qty                bigint      NOT NULL CHECK (bridged_qty >= 0),
  stock_view_digest          text        NOT NULL CHECK (stock_view_digest ~ '^sha256:[0-9a-f]{64}$'),
  command_receipt_id         uuid        NOT NULL REFERENCES outbox.command_receipts (receipt_id),
  created_at                 timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_ship_lineage_listing_row FOREIGN KEY (listing_snapshot_id, listing_source_row_id) REFERENCES ship.source_listing_rows (snapshot_id, source_row_id),
  CONSTRAINT fk_ship_lineage_warehouse_row FOREIGN KEY (warehouse_snapshot_id, warehouse_source_row_id) REFERENCES ship.source_warehouse_rows (snapshot_id, source_row_id),
  CONSTRAINT fk_ship_lineage_stock_row FOREIGN KEY (stock_snapshot_id, stock_source_row_id) REFERENCES ship.source_stock_rows (snapshot_id, source_row_id)
);
COMMENT ON TABLE ship.reservation_source_lineage IS 'Append-only. The raw source values, source row ids, snapshots and resolved eligibility facts behind each reservation, written by SHIP.DRAFT.FROM_APPROVED_PLAN.V1 before the reservation (the reservation trigger requires it). [NO_SOURCE_MAP: runtime system table written only by the server command over synthetic snapshots; no sheet source.]';
CREATE TRIGGER tg_ship_lineage_append_only BEFORE UPDATE OR DELETE ON ship.reservation_source_lineage FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_ship_lineage_no_truncate BEFORE TRUNCATE ON ship.reservation_source_lineage FOR EACH STATEMENT EXECUTE FUNCTION audit.km_append_only();

-- the lineage row must repeat its source rows exactly and must satisfy the bridge / ledger / eligibility rules
CREATE OR REPLACE FUNCTION ship.reservation_lineage_check()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  lr ship.source_listing_rows%ROWTYPE; wr ship.source_warehouse_rows%ROWTYPE; sr ship.source_stock_rows%ROWTYPE;
  sk text; led bigint; bad bigint; cur bigint; res bigint; br bigint; pl ship.plan_input_lines%ROWTYPE;
BEGIN
  SELECT * INTO lr FROM ship.source_listing_rows WHERE snapshot_id = NEW.listing_snapshot_id AND source_row_id = NEW.listing_source_row_id;
  SELECT * INTO wr FROM ship.source_warehouse_rows WHERE snapshot_id = NEW.warehouse_snapshot_id AND source_row_id = NEW.warehouse_source_row_id;
  SELECT * INTO sr FROM ship.source_stock_rows WHERE snapshot_id = NEW.stock_snapshot_id AND source_row_id = NEW.stock_source_row_id;
  SELECT source_kind INTO sk FROM ship.source_snapshots WHERE snapshot_id = NEW.stock_snapshot_id;
  SELECT * INTO pl FROM ship.plan_input_lines WHERE shipping_plan_line_id = NEW.shipping_plan_line_id;
  IF lr.marketplace_sku_id IS DISTINCT FROM NEW.marketplace_sku_id OR lr.raw_inventory_condition IS DISTINCT FROM NEW.raw_inventory_condition
     OR lr.sku <> NEW.sku OR pl.sku <> NEW.sku OR pl.marketplace_sku_id IS DISTINCT FROM NEW.marketplace_sku_id
     OR wr.warehouse_id <> NEW.warehouse_id OR wr.raw_company IS DISTINCT FROM NEW.warehouse_company
     OR wr.raw_is_factory_warehouse IS DISTINCT FROM NEW.raw_is_factory_warehouse OR wr.raw_warehouse_purpose IS DISTINCT FROM NEW.raw_warehouse_purpose
     OR wr.physical_site_id IS DISTINCT FROM NEW.physical_site_id
     OR sr.warehouse_id <> NEW.warehouse_id OR sr.sku <> NEW.sku
     OR sr.raw_stock_qty IS DISTINCT FROM NEW.raw_stock_qty OR sr.raw_reserved_qty IS DISTINCT FROM NEW.raw_reserved_qty THEN
    PERFORM audit.km_raise('LINEAGE_SOURCE_VALUE_MISMATCH', NEW.shipment_line_id);
  END IF;
  -- RC-5 resolution, re-derived from the raw values (blank -> default; anything else -> refused)
  IF NOT ((coalesce(btrim(lr.raw_inventory_condition), '') = '' AND NEW.resolved_condition = 'NEW' AND NEW.condition_status = 'BLANK_DEFAULT')
          OR (btrim(lr.raw_inventory_condition) IN ('NEW', 'LIKE_NEW') AND NEW.resolved_condition = btrim(lr.raw_inventory_condition) AND NEW.condition_status = 'OK')) THEN
    PERFORM audit.km_raise('LINEAGE_CONDITION_NOT_DERIVED', NEW.shipment_line_id);
  END IF;
  IF NOT ((coalesce(btrim(wr.raw_warehouse_purpose), '') = '' AND NEW.resolved_purpose = 'GENERAL' AND NEW.purpose_status = 'BLANK_DEFAULT')
          OR (btrim(wr.raw_warehouse_purpose) IN ('GENERAL', 'REFURBISH') AND NEW.resolved_purpose = btrim(wr.raw_warehouse_purpose) AND NEW.purpose_status = 'OK')) THEN
    PERFORM audit.km_raise('LINEAGE_PURPOSE_NOT_DERIVED', NEW.shipment_line_id);
  END IF;
  IF NOT ((coalesce(btrim(wr.raw_is_factory_warehouse), '') IN ('', 'FALSE') AND NEW.is_factory = false)
          OR (btrim(wr.raw_is_factory_warehouse) = 'TRUE' AND NEW.is_factory = true)) THEN
    PERFORM audit.km_raise('LINEAGE_FACTORY_FLAG_NOT_DERIVED', NEW.shipment_line_id);
  END IF;
  IF coalesce(btrim(wr.raw_company), '') = '' THEN PERFORM audit.km_raise('LINEAGE_WAREHOUSE_COMPANY_UNKNOWN', NEW.shipment_line_id); END IF;
  IF sk IS DISTINCT FROM (CASE WHEN NEW.is_factory THEN 'FACTORY_STOCK' ELSE 'OVERSEAS_STOCK' END) THEN
    PERFORM audit.km_raise('LINEAGE_STOCK_DOMAIN_MISMATCH', NEW.shipment_line_id);
  END IF;
  -- eligibility (Owner §0.13 / RC-5 / RC-2)
  IF NEW.is_factory AND NEW.resolved_condition = 'LIKE_NEW' THEN PERFORM audit.km_raise('FACTORY_NOT_LIKE_NEW_SOURCE', NEW.shipment_line_id); END IF;
  IF (NEW.resolved_condition = 'NEW' AND NEW.resolved_purpose <> 'GENERAL') OR (NEW.resolved_condition = 'LIKE_NEW' AND NEW.resolved_purpose <> 'REFURBISH') THEN
    PERFORM audit.km_raise('WAREHOUSE_PURPOSE_INELIGIBLE', NEW.shipment_line_id);
  END IF;
  IF pl.inventory_condition <> NEW.resolved_condition THEN PERFORM audit.km_raise('PLAN_LISTING_CONDITION_MISMATCH', NEW.shipment_line_id); END IF;
  IF NOT NEW.is_factory AND NEW.requesting_company <> NEW.warehouse_company THEN PERFORM audit.km_raise('OVERSEAS_CROSS_COMPANY_SOURCE', NEW.shipment_line_id); END IF;
  -- source books: stored reserved cell = signed sum of the snapshot's reserved-axis ledger rows
  SELECT count(*) FILTER (WHERE movement_type NOT IN ('reservation_acquire', 'reservation_release') OR ship.raw_int(raw_qty) IS NULL
                          OR (movement_type = 'reservation_acquire' AND ship.raw_int(raw_qty) <= 0) OR (movement_type = 'reservation_release' AND ship.raw_int(raw_qty) >= 0)),
         coalesce(sum(ship.raw_int(raw_qty)), 0)
    INTO bad, led FROM ship.source_stock_ledger_rows WHERE snapshot_id = NEW.stock_snapshot_id AND warehouse_id = NEW.warehouse_id AND sku = NEW.sku;
  cur := ship.raw_int(sr.raw_stock_qty); res := ship.raw_int(sr.raw_reserved_qty);
  IF bad > 0 OR cur IS NULL OR res IS NULL THEN PERFORM audit.km_raise('LINEAGE_STOCK_UNKNOWN', NEW.shipment_line_id); END IF;
  IF res <> led OR NEW.ledger_reserved_qty <> led THEN PERFORM audit.km_raise('RESERVATION_LEDGER_MISMATCH', NEW.shipment_line_id); END IF;
  br := CASE WHEN NEW.is_factory THEN cur - res ELSE cur END;
  IF br <> NEW.bridged_qty THEN PERFORM audit.km_raise('LINEAGE_BRIDGED_QTY_MISMATCH', NEW.shipment_line_id); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tg_ship_lineage_check BEFORE INSERT ON ship.reservation_source_lineage FOR EACH ROW EXECUTE FUNCTION ship.reservation_lineage_check();

-- ---------------------------------------------------------------------------------------------------------------
-- 5. reservation trigger, 0017 body
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ship.stock_reservation_apply()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  p ship.stock_pools%ROWTYPE;
  l ship.plan_input_lines%ROWTYPE;
  pl ship.plan_input%ROWTYPE;
  g ship.reservation_source_lineage%ROWTYPE;
  stale bigint;
BEGIN
  SELECT * INTO p FROM ship.stock_pools WHERE stock_pool_id = NEW.stock_pool_id FOR UPDATE;
  IF NOT FOUND THEN PERFORM audit.km_raise('RESERVATION_POOL_NOT_FOUND', NEW.stock_pool_id); END IF;
  IF p.on_hand_qty IS NULL THEN PERFORM audit.km_raise('RESERVATION_STOCK_QTY_UNKNOWN', p.stock_pool_id); END IF;
  -- 0017: pool identity = (warehouse_id, sku); condition is not a pool fact
  IF p.warehouse_id <> NEW.warehouse_id OR p.sku <> NEW.sku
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
  -- 0017: a reservation needs its source lineage (eligibility, ledger and value checks ran on that insert)
  SELECT * INTO g FROM ship.reservation_source_lineage WHERE shipment_line_id = NEW.shipment_line_id;
  IF NOT FOUND THEN PERFORM audit.km_raise('RESERVATION_SOURCE_LINEAGE_MISSING', NEW.shipment_line_id); END IF;
  IF g.shipping_plan_line_id <> NEW.shipping_plan_line_id OR g.stock_pool_id <> NEW.stock_pool_id OR g.resolved_condition <> NEW.inventory_condition
     OR g.warehouse_company <> p.stock_owner_company OR g.requesting_company <> NEW.requesting_company OR g.warehouse_id <> NEW.warehouse_id
     OR g.physical_site_id IS DISTINCT FROM p.site_id OR g.command_receipt_id <> NEW.command_receipt_id THEN
    PERFORM audit.km_raise('RESERVATION_SOURCE_LINEAGE_MISMATCH', NEW.shipment_line_id);
  END IF;
  IF p.stock_domain <> (CASE WHEN g.is_factory THEN 'FACTORY' ELSE 'OVERSEAS' END) THEN
    PERFORM audit.km_raise('STOCK_DOMAIN_SOURCE_MISMATCH', NEW.stock_pool_id);
  END IF;
  -- conservation: the pool holds exactly the quantity bridged from the source row the decision read
  IF p.on_hand_qty <> g.bridged_qty THEN PERFORM audit.km_raise('STOCK_POOL_SOURCE_DRIFT', NEW.stock_pool_id); END IF;
  -- the decision's snapshots must still be the authoritative heads
  SELECT count(*) INTO stale FROM (VALUES (g.listing_snapshot_id), (g.warehouse_snapshot_id), (g.stock_snapshot_id)) v(id)
   WHERE NOT EXISTS (SELECT 1 FROM ship.source_heads h WHERE h.snapshot_id = v.id);
  IF stale > 0 THEN PERFORM audit.km_raise('STOCK_SOURCE_SNAPSHOT_STALE', NEW.shipment_line_id); END IF;
  -- the pool CHECK ck_ship_stock_pools_no_over_reservation refuses an over-reservation (SQLSTATE 23514)
  UPDATE ship.stock_pools SET reserved_qty = reserved_qty + NEW.qty, pool_version = pool_version + 1
   WHERE stock_pool_id = NEW.stock_pool_id;
  RETURN NEW;
END $$;
