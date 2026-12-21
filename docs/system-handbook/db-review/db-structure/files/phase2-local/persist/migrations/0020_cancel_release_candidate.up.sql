-- 0020_cancel_release_candidate.up.sql  (P2 cancel / release CANDIDATE, agent H, 2026-12-18 d; applies AFTER 0001..0019)
-- CANDIDATE, local only, synthetic data only. NOT an Owner policy: cancel / release / re-create is OPEN (Owner P0).
-- ADDITIVE ONLY: one new schema (ship_cancel), two append-only tables, two trigger functions. No existing table gets a
-- column, no existing constraint is weakened, no existing row is rewritten.
--
-- Why a separate schema and no foreign key into ship.*: agent C's suites take 0017 and 0014 down and up again while
-- every later migration stays applied (ship_core.test.cjs migrationProof M0..M3) and count the tables / functions of
-- schema ship. A foreign key from here into ship.stock_reservations / ship.stock_pools would make "DROP TABLE" in the
-- 0014 down fail, and a table in schema ship would change C's counts. The links into ship.* are therefore checked by
-- the triggers below (plpgsql, run time), not by declared foreign keys. Foreign keys go only to 0005 / 0008 tables.
--
-- What it records (GS trace: outputs/phase2-ship-bridge-20261218/H/CANCEL-TRACE.md):
--   * ship_cancel.draft_cancellations   one row per cancelled Shipment Draft: the candidate mode the caller named, the
--                                       prior status / row version, the requesting company, the plan disposition the
--                                       mode implies, whether the reservations were released with the cancel or are
--                                       held for a separate named release. There is NO default mode (no DEFAULT, NOT NULL).
--   * ship_cancel.reservation_releases  the append-only release movement: one row per released reservation (full
--                                       release, never partial), requesting company and stock owner copied from the
--                                       reservation and re-checked, pool reserved / version before and after. Its insert
--                                       trigger moves ship.stock_pools.reserved_qty down (nested trigger depth, the same
--                                       path 0014 uses to move it up). Nothing is updated in place except the pool row.
-- Conservation after this migration: pool.reserved_qty = SUM(reservations of the pool) - SUM(releases of the pool).

CREATE SCHEMA ship_cancel;

CREATE TABLE ship_cancel.draft_cancellations (
  cancellation_id      uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_id          text        NOT NULL UNIQUE REFERENCES core.shipments (shipment_id),       -- one cancellation per draft, ever
  shipping_plan_id     text        NOT NULL CHECK (btrim(shipping_plan_id) <> ''),
  candidate_mode       text        NOT NULL CHECK (candidate_mode IN ('RELEASE_AND_REOPEN', 'CLOSE_AND_HOLD', 'RELEASE_AND_REAPPROVE')),  -- NO DEFAULT
  plan_disposition     text        NOT NULL CHECK (plan_disposition IN ('REOPENED_FOR_NEW_DRAFT', 'CLOSED_NO_NEW_DRAFT', 'RETURNED_TO_PENDING_APPROVAL')),
  release_path         text        NOT NULL CHECK (release_path IN ('RELEASED_WITH_CANCEL', 'HELD_FOR_NAMED_RELEASE')),
  prior_status         text        NOT NULL,
  prior_row_version    bigint      NOT NULL CHECK (prior_row_version >= 1),
  requesting_company   text        NOT NULL CHECK (btrim(requesting_company) <> ''),
  reservation_count    integer     NOT NULL CHECK (reservation_count >= 1),
  reserved_qty_total   bigint      NOT NULL CHECK (reserved_qty_total >= 1),
  cancel_reason        text        CHECK (cancel_reason IS NULL OR length(cancel_reason) <= 200),
  cancelled_by         text        NOT NULL CHECK (btrim(cancelled_by) <> ''),                    -- server-resolved actor id
  command_receipt_id   uuid        NOT NULL REFERENCES outbox.command_receipts (receipt_id),
  created_at           timestamptz NOT NULL DEFAULT now(),
  -- each candidate mode has exactly one shape; nothing here picks a mode
  CONSTRAINT ck_ship_cancel_mode_shape CHECK (
       (candidate_mode = 'RELEASE_AND_REOPEN'    AND plan_disposition = 'REOPENED_FOR_NEW_DRAFT'       AND release_path = 'RELEASED_WITH_CANCEL')
    OR (candidate_mode = 'CLOSE_AND_HOLD'        AND plan_disposition = 'CLOSED_NO_NEW_DRAFT'          AND release_path = 'HELD_FOR_NAMED_RELEASE')
    OR (candidate_mode = 'RELEASE_AND_REAPPROVE' AND plan_disposition = 'RETURNED_TO_PENDING_APPROVAL' AND release_path = 'RELEASED_WITH_CANCEL'))
);
COMMENT ON TABLE ship_cancel.draft_cancellations IS 'CANDIDATE (Owner P0 cancel / release / re-create OPEN; no mode is a default). One row per Shipment Draft cancelled by the SHIP.DRAFT.CANCEL.CANDIDATE.V1 command, with the candidate mode the caller named explicitly. plan_disposition is a recorded candidate fact only: ship.plan_input is fixture-fed and never written. Append-only. [NO_SOURCE_MAP: runtime system table written only by the server candidate command; no sheet source (GS keeps cancel facts as shipments.status / cancelled_by / cancelled_at / cancel_reason cells and plan cells, not migrated here).]';
CREATE TRIGGER tg_ship_cancel_cancellations_append_only BEFORE UPDATE OR DELETE ON ship_cancel.draft_cancellations
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_ship_cancel_cancellations_no_truncate BEFORE TRUNCATE ON ship_cancel.draft_cancellations
  FOR EACH STATEMENT EXECUTE FUNCTION audit.km_append_only();

-- the cancellation must describe the draft exactly as it is in this transaction (status already set to 'cancelled')
CREATE OR REPLACE FUNCTION ship_cancel.cancellation_check()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st text; pid text; co text; lk bigint; n bigint; q bigint;
BEGIN
  SELECT status, shipping_plan_id INTO st, pid FROM core.shipments WHERE shipment_id = NEW.shipment_id;
  IF NOT FOUND THEN PERFORM audit.km_raise('CANCEL_SHIPMENT_NOT_FOUND', NEW.shipment_id); END IF;
  IF st IS DISTINCT FROM 'cancelled' THEN PERFORM audit.km_raise('CANCEL_STATUS_NOT_SET', NEW.shipment_id || ' ' || coalesce(st, 'NULL')); END IF;
  IF pid IS DISTINCT FROM NEW.shipping_plan_id THEN PERFORM audit.km_raise('CANCEL_PLAN_MISMATCH', NEW.shipment_id); END IF;
  SELECT count(*) INTO lk FROM ship.plan_shipment_links WHERE shipping_plan_id = NEW.shipping_plan_id AND shipment_id = NEW.shipment_id;
  IF lk <> 1 THEN PERFORM audit.km_raise('CANCEL_NOT_A_LINKED_DRAFT', NEW.shipment_id); END IF;
  SELECT company INTO co FROM ship.plan_input WHERE shipping_plan_id = NEW.shipping_plan_id;
  IF co IS DISTINCT FROM NEW.requesting_company THEN PERFORM audit.km_raise('CANCEL_REQUESTING_COMPANY_MISMATCH', NEW.shipment_id); END IF;
  SELECT count(*), coalesce(sum(qty), 0) INTO n, q FROM ship.stock_reservations WHERE shipment_id = NEW.shipment_id;
  IF n <> NEW.reservation_count OR q <> NEW.reserved_qty_total THEN
    PERFORM audit.km_raise('CANCEL_RESERVATION_TOTALS_MISMATCH', NEW.shipment_id || ' ' || n || '/' || q);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tg_ship_cancel_cancellations_check BEFORE INSERT ON ship_cancel.draft_cancellations
  FOR EACH ROW EXECUTE FUNCTION ship_cancel.cancellation_check();

CREATE TABLE ship_cancel.reservation_releases (
  release_id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id         uuid        NOT NULL UNIQUE,              -- ship.stock_reservations; one full release per reservation, ever (checked by trigger)
  cancellation_id        uuid        NOT NULL REFERENCES ship_cancel.draft_cancellations (cancellation_id),
  release_kind           text        NOT NULL CHECK (release_kind IN ('WITH_CANCEL', 'NAMED_RELEASE')),
  shipment_id            text        NOT NULL,
  shipment_line_id       text        NOT NULL,
  shipping_plan_id       text        NOT NULL,
  shipping_plan_line_id  text        NOT NULL,
  stock_pool_id          text        NOT NULL,
  requesting_company     text        NOT NULL,
  stock_owner_company    text        NOT NULL,
  warehouse_id           text        NOT NULL,
  sku                    text        NOT NULL,
  qty                    bigint      NOT NULL CHECK (qty > 0),
  pool_reserved_before   bigint,                                   -- set by the trigger
  pool_reserved_after    bigint,
  pool_version_before    bigint,
  pool_version_after     bigint,
  command_receipt_id     uuid        NOT NULL REFERENCES outbox.command_receipts (receipt_id),
  created_at             timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_ship_cancel_release_pool_moved CHECK (pool_reserved_after = pool_reserved_before - qty AND pool_reserved_after >= 0
                                                      AND pool_version_after = pool_version_before + 1)
);
CREATE INDEX ix_ship_cancel_releases_pool ON ship_cancel.reservation_releases (stock_pool_id);
CREATE INDEX ix_ship_cancel_releases_shipment ON ship_cancel.reservation_releases (shipment_id);
COMMENT ON TABLE ship_cancel.reservation_releases IS 'CANDIDATE append-only release movement (Owner P0 OPEN). One row per fully released ship.stock_reservations row; keeps requesting company and stock-owning company apart (22 §0.6); the insert trigger re-checks every copied field against the reservation and moves the pool reserved quantity down. [NO_SOURCE_MAP: runtime system table written only by the server candidate commands; no sheet source (GS writes reservation_release rows to factory_stock_movements / overseas_inventory_movements, 21_:497-519, 12_:1571-1582; not migrated here).]';
CREATE TRIGGER tg_ship_cancel_releases_append_only BEFORE UPDATE OR DELETE ON ship_cancel.reservation_releases
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_ship_cancel_releases_no_truncate BEFORE TRUNCATE ON ship_cancel.reservation_releases
  FOR EACH STATEMENT EXECUTE FUNCTION audit.km_append_only();

-- release movement: copy-check against the reservation, mode / path check, pool books check, then move the pool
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
CREATE TRIGGER tg_ship_cancel_releases_apply BEFORE INSERT ON ship_cancel.reservation_releases
  FOR EACH ROW EXECUTE FUNCTION ship_cancel.release_apply();
