-- 0026_ship_confirm_dispatch.up.sql  (lane D, round g, 2026-12-18; applies AFTER 0001..0025)
-- CANDIDATE, local only, synthetic data only. NOT deployed. The minimal Confirm transaction (ship/src/confirm.ts).
--
-- GS basis (pin dc5d7afd): in GS "Confirm" IS the dispatch transition. confirmShipmentAndDispatch (22_:269) moves the
-- shipment to CSD_CONFIRMED_STATUS_ = 'shipped' (22_:65, 22_:724), a dispatched status (22_:852-853, 12_:1656); there
-- is no separate "confirmed" state. The queued accept path refuses anything but 'ready_to_ship' (89_:324). The core
-- writes, under one lock: factory current -= take and reserved -= the shipment's reservation (21_ factoryStockApplyDeltaTx_,
-- movement 'shipment_out', 22_:627-664); overseas: the shipment's reservation is consumed (22_:630-646); status,
-- shipped_at / shipped_by, updated_* (22_:719-729). Books must reconcile first (22_:548-555); only the declared source is
-- used (22_:504-511, 22_:1251-1267). NOT modelled here (gap list): route nodes / events (22_:667-712), PO allocation
-- execution (22_:584, 734), documents / Drive (22_:747-775), carton / required-field gates (22_:440-454), destination /
-- platform gates (22_:451-452), destination receipt and in-transit states (31_).
--
-- Objects (schema ship_confirm; nothing added to schema ship, so ship stays 12 tables / 6 functions):
--   * ship_confirm.shipment_confirmations: one row per confirmed shipment (receipt, actor, synthetic rule, the trusted
--     approval epoch the draft was made under, prior status / version, totals). Append-only.
--   * ship_confirm.reservation_consumptions: one row per consumed reservation = the stock movement 'SHIPMENT_OUT'.
--     Its insert trigger re-checks the reservation, the confirmation and the pool books, then moves the pool:
--     on_hand_qty - qty AND reserved_qty - qty (available unchanged), pool_version + 1. Append-only.
--   * ship_cancel.release_apply() is REPLACED so that (a) the pool books include consumptions and (b) a consumed
--     reservation can never be released. The 0020 body is restored byte for byte by the down.
-- Conservation after this migration: pool.reserved_qty = SUM(reservations) - SUM(releases) - SUM(consumptions);
-- pool.on_hand_qty = (opening on_hand) - SUM(consumptions) (direct fixture writes to on_hand stay possible, as before).
-- Down: 0026_ship_confirm_dispatch.down.sql (refuses while confirmations exist unless the disposable flag).

CREATE SCHEMA ship_confirm;

CREATE TABLE ship_confirm.shipment_confirmations (
  confirmation_id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_id              text        NOT NULL UNIQUE,
  shipping_plan_id         text        NOT NULL,
  prior_status             text        NOT NULL CHECK (prior_status = 'ready_to_ship'),
  prior_row_version        bigint      NOT NULL CHECK (prior_row_version >= 1),
  new_status               text        NOT NULL CHECK (new_status = 'shipped'),
  approval_epoch           bigint      NOT NULL CHECK (approval_epoch >= 1),
  approval_receipt_id      uuid        NOT NULL,
  line_count               bigint      NOT NULL CHECK (line_count >= 1),
  qty_total                bigint      NOT NULL CHECK (qty_total >= 1),
  confirmed_by             text        NOT NULL CHECK (confirmed_by ~ '^SYN-[A-Za-z0-9._-]{1,64}$'),
  rule_id                  text        NOT NULL CHECK (btrim(rule_id) <> ''),
  command_receipt_id       uuid        NOT NULL UNIQUE REFERENCES outbox.command_receipts (receipt_id),
  created_at               timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE ship_confirm.shipment_confirmations IS 'One row per shipment confirmed by SHIP.SHIPMENT.CONFIRM.V1 (GS Confirm = dispatch transition ready_to_ship -> shipped). Append-only. [NO_SOURCE_MAP: runtime system table written only by the server command; GS keeps this as shipments.status / shipped_at plus shipment_events rows, not migrated here.]';
CREATE TRIGGER tg_ship_confirm_confirmations_append_only BEFORE UPDATE OR DELETE ON ship_confirm.shipment_confirmations
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_ship_confirm_confirmations_no_truncate BEFORE TRUNCATE ON ship_confirm.shipment_confirmations
  FOR EACH STATEMENT EXECUTE FUNCTION audit.km_append_only();

CREATE OR REPLACE FUNCTION ship_confirm.confirmation_check()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s core.shipments%ROWTYPE; k ship.plan_shipment_links%ROWTYPE; a ship_approve.approval_commands%ROWTYPE; nl bigint; q numeric; rc outbox.command_receipts%ROWTYPE;
BEGIN
  SELECT * INTO s FROM core.shipments WHERE shipment_id = NEW.shipment_id;
  IF NOT FOUND OR s.status IS DISTINCT FROM 'shipped' OR s.sys_row_version <> NEW.prior_row_version + 1 OR s.shipping_plan_id IS DISTINCT FROM NEW.shipping_plan_id THEN
    PERFORM audit.km_raise('CONFIRM_SHIPMENT_STATE_MISMATCH', NEW.shipment_id);
  END IF;
  -- the status move and this record in ONE transaction: a shipment shipped earlier by anything else is never adopted
  IF (SELECT x.xmin::text FROM core.shipments x WHERE x.shipment_id = NEW.shipment_id) IS DISTINCT FROM (pg_current_xact_id()::text::numeric % 4294967296)::text THEN
    PERFORM audit.km_raise('CONFIRM_STATUS_NOT_THIS_TRANSACTION', NEW.shipment_id);
  END IF;
  SELECT * INTO k FROM ship.plan_shipment_links WHERE shipment_id = NEW.shipment_id;
  IF NOT FOUND OR k.link_status <> 'ACTIVE' OR k.shipping_plan_id <> NEW.shipping_plan_id OR k.approval_epoch IS DISTINCT FROM NEW.approval_epoch THEN
    PERFORM audit.km_raise('CONFIRM_LINK_MISMATCH', NEW.shipment_id);
  END IF;
  -- the draft must come from a COMMAND approval (0025) that covers exactly the content the draft was made from
  SELECT * INTO a FROM ship_approve.approval_commands WHERE shipping_plan_id = NEW.shipping_plan_id AND approval_epoch = NEW.approval_epoch;
  IF NOT FOUND OR a.content_fingerprint IS DISTINCT FROM k.content_fingerprint OR a.command_receipt_id <> NEW.approval_receipt_id THEN
    PERFORM audit.km_raise('CONFIRM_APPROVAL_NOT_TRUSTED', NEW.shipment_id || ' epoch ' || NEW.approval_epoch);
  END IF;
  SELECT count(*), coalesce(sum(CASE WHEN shipment_qty ~ '^[1-9][0-9]{0,17}$' THEN shipment_qty::numeric END), 0) INTO nl, q FROM core.shipment_lines WHERE shipment_id = NEW.shipment_id;
  IF nl <> NEW.line_count OR q <> NEW.qty_total THEN PERFORM audit.km_raise('CONFIRM_TOTALS_MISMATCH', NEW.shipment_id); END IF;
  SELECT * INTO rc FROM outbox.command_receipts WHERE receipt_id = NEW.command_receipt_id;
  IF NOT FOUND OR rc.command_type <> 'SHIPMENT_CONFIRM_V1' OR rc.entity_id IS DISTINCT FROM NEW.shipment_id OR rc.actor_id IS DISTINCT FROM NEW.confirmed_by THEN
    PERFORM audit.km_raise('CONFIRM_RECEIPT_MISMATCH', NEW.shipment_id);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tg_ship_confirm_confirmations_check BEFORE INSERT ON ship_confirm.shipment_confirmations
  FOR EACH ROW EXECUTE FUNCTION ship_confirm.confirmation_check();

CREATE TABLE ship_confirm.reservation_consumptions (
  consumption_id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id           uuid        NOT NULL UNIQUE,              -- ship.stock_reservations; consumed once, ever
  confirmation_id          uuid        NOT NULL REFERENCES ship_confirm.shipment_confirmations (confirmation_id),
  movement_type            text        NOT NULL CHECK (movement_type = 'SHIPMENT_OUT'),
  shipment_id              text        NOT NULL,
  shipment_line_id         text        NOT NULL,
  shipping_plan_line_id    text        NOT NULL,
  stock_pool_id            text        NOT NULL,
  requesting_company       text        NOT NULL,
  stock_owner_company      text        NOT NULL,
  warehouse_id             text        NOT NULL,
  sku                      text        NOT NULL,
  qty                      bigint      NOT NULL CHECK (qty > 0),
  on_hand_before           bigint,
  on_hand_after            bigint,
  reserved_before          bigint,
  reserved_after           bigint,
  pool_version_before      bigint,
  pool_version_after       bigint,
  command_receipt_id       uuid        NOT NULL REFERENCES outbox.command_receipts (receipt_id),
  created_at               timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_ship_confirm_consumption_moved CHECK (on_hand_after = on_hand_before - qty AND reserved_after = reserved_before - qty
                                                     AND on_hand_after >= 0 AND reserved_after >= 0 AND pool_version_after = pool_version_before + 1)
);
CREATE INDEX ix_ship_confirm_consumptions_pool ON ship_confirm.reservation_consumptions (stock_pool_id);
CREATE INDEX ix_ship_confirm_consumptions_shipment ON ship_confirm.reservation_consumptions (shipment_id);
COMMENT ON TABLE ship_confirm.reservation_consumptions IS 'Stock movement SHIPMENT_OUT: one row per fully consumed ship.stock_reservations row at Confirm; the insert trigger moves the pool on_hand and reserved down together. Append-only. [NO_SOURCE_MAP: runtime system table written only by the server command; GS writes shipment_out rows to factory_stock_movements / consumes overseas_inventory_movements reservations (22_:627-664), not migrated here.]';
CREATE TRIGGER tg_ship_confirm_consumptions_append_only BEFORE UPDATE OR DELETE ON ship_confirm.reservation_consumptions
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_ship_confirm_consumptions_no_truncate BEFORE TRUNCATE ON ship_confirm.reservation_consumptions
  FOR EACH STATEMENT EXECUTE FUNCTION audit.km_append_only();

CREATE OR REPLACE FUNCTION ship_confirm.consumption_apply()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r ship.stock_reservations%ROWTYPE; c ship_confirm.shipment_confirmations%ROWTYPE; p ship.stock_pools%ROWTYPE; booked bigint; released bigint; consumed bigint; lq text;
BEGIN
  SELECT * INTO r FROM ship.stock_reservations WHERE reservation_id = NEW.reservation_id;
  IF NOT FOUND THEN PERFORM audit.km_raise('CONSUME_RESERVATION_NOT_FOUND', NEW.reservation_id::text); END IF;
  IF r.shipment_id <> NEW.shipment_id OR r.shipment_line_id <> NEW.shipment_line_id OR r.shipping_plan_line_id <> NEW.shipping_plan_line_id
     OR r.stock_pool_id <> NEW.stock_pool_id OR r.requesting_company <> NEW.requesting_company OR r.stock_owner_company <> NEW.stock_owner_company
     OR r.warehouse_id <> NEW.warehouse_id OR r.sku <> NEW.sku OR r.qty <> NEW.qty THEN
    PERFORM audit.km_raise('CONSUME_LINEAGE_MISMATCH', NEW.reservation_id::text);
  END IF;
  IF EXISTS (SELECT 1 FROM ship_cancel.reservation_releases x WHERE x.reservation_id = NEW.reservation_id) THEN
    PERFORM audit.km_raise('CONSUME_RESERVATION_RELEASED', NEW.reservation_id::text);
  END IF;
  SELECT shipment_qty INTO lq FROM core.shipment_lines WHERE shipment_line_id = NEW.shipment_line_id;
  IF lq IS DISTINCT FROM NEW.qty::text THEN PERFORM audit.km_raise('CONSUME_LINE_QTY_MISMATCH', NEW.shipment_line_id); END IF;
  SELECT * INTO c FROM ship_confirm.shipment_confirmations WHERE confirmation_id = NEW.confirmation_id;
  IF NOT FOUND OR c.shipment_id <> NEW.shipment_id OR c.command_receipt_id <> NEW.command_receipt_id THEN
    PERFORM audit.km_raise('CONSUME_CONFIRMATION_MISMATCH', NEW.reservation_id::text);
  END IF;
  SELECT * INTO p FROM ship.stock_pools WHERE stock_pool_id = NEW.stock_pool_id FOR UPDATE;
  IF NOT FOUND THEN PERFORM audit.km_raise('CONSUME_POOL_NOT_FOUND', NEW.stock_pool_id); END IF;
  IF p.on_hand_qty IS NULL THEN PERFORM audit.km_raise('CONSUME_STOCK_QTY_UNKNOWN', NEW.stock_pool_id); END IF;
  SELECT coalesce(sum(qty), 0) INTO booked FROM ship.stock_reservations WHERE stock_pool_id = NEW.stock_pool_id;
  SELECT coalesce(sum(qty), 0) INTO released FROM ship_cancel.reservation_releases WHERE stock_pool_id = NEW.stock_pool_id;
  SELECT coalesce(sum(qty), 0) INTO consumed FROM ship_confirm.reservation_consumptions WHERE stock_pool_id = NEW.stock_pool_id;
  IF p.reserved_qty <> booked - released - consumed THEN
    PERFORM audit.km_raise('CONSUME_POOL_BOOKS_MISMATCH', NEW.stock_pool_id || ' reserved ' || p.reserved_qty || ' books ' || booked || '-' || released || '-' || consumed);
  END IF;
  IF p.reserved_qty < NEW.qty OR p.on_hand_qty < NEW.qty THEN PERFORM audit.km_raise('CONSUME_EXCEEDS_POOL', NEW.stock_pool_id); END IF;
  NEW.on_hand_before := p.on_hand_qty;   NEW.on_hand_after := p.on_hand_qty - NEW.qty;
  NEW.reserved_before := p.reserved_qty; NEW.reserved_after := p.reserved_qty - NEW.qty;
  NEW.pool_version_before := p.pool_version; NEW.pool_version_after := p.pool_version + 1;
  -- nested trigger depth: ship.stock_pool_guard() lets reserved_qty move only from a trigger (0014)
  UPDATE ship.stock_pools SET on_hand_qty = on_hand_qty - NEW.qty, reserved_qty = reserved_qty - NEW.qty, pool_version = pool_version + 1
   WHERE stock_pool_id = NEW.stock_pool_id;
  RETURN NEW;
END $$;
CREATE TRIGGER tg_ship_confirm_consumptions_apply BEFORE INSERT ON ship_confirm.reservation_consumptions
  FOR EACH ROW EXECUTE FUNCTION ship_confirm.consumption_apply();

-- RW-C (Owner, doc 22 D-U20): a consumption moves the pool's reserved quantity, so it is a Server reservation write and
-- goes through lane B's 0024 writer gate under its own action 'CONSUME' (0024 accepts RESERVE / RELEASE / CONSUME; lane B
-- REQUESTS D-2, round g follow-up). 0024's server_open_qty subtracts these consumptions, so S drops to 0 once every
-- reservation of the pool is released or consumed.
-- "a0" sorts before "apply": the writer refusal is the first error, nothing moves.
CREATE OR REPLACE FUNCTION ship_confirm.consumption_writer_gate()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM ship_writer.assert_server_writer('CONSUME', NEW.stock_pool_id, NEW.warehouse_id, NEW.sku, NEW.stock_owner_company);
  RETURN NEW;
END $$;
CREATE TRIGGER tg_ship_confirm_consumptions_a0_writer_gate BEFORE INSERT ON ship_confirm.reservation_consumptions
  FOR EACH ROW EXECUTE FUNCTION ship_confirm.consumption_writer_gate();

-- ---------------------------------------------------------------------------------------------------------------
-- 0020 release trigger, replaced: books include consumptions; a consumed reservation is never released
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ship_cancel.release_apply()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  r ship.stock_reservations%ROWTYPE;
  c ship_cancel.draft_cancellations%ROWTYPE;
  p ship.stock_pools%ROWTYPE;
  st text; booked bigint; released bigint; consumed bigint;
BEGIN
  SELECT * INTO r FROM ship.stock_reservations WHERE reservation_id = NEW.reservation_id;
  IF NOT FOUND THEN PERFORM audit.km_raise('RELEASE_RESERVATION_NOT_FOUND', NEW.reservation_id::text); END IF;
  IF r.shipment_id <> NEW.shipment_id OR r.shipment_line_id <> NEW.shipment_line_id OR r.shipping_plan_id <> NEW.shipping_plan_id
     OR r.shipping_plan_line_id <> NEW.shipping_plan_line_id OR r.stock_pool_id <> NEW.stock_pool_id
     OR r.requesting_company <> NEW.requesting_company OR r.stock_owner_company <> NEW.stock_owner_company
     OR r.warehouse_id <> NEW.warehouse_id OR r.sku <> NEW.sku OR r.qty <> NEW.qty THEN
    PERFORM audit.km_raise('RELEASE_LINEAGE_MISMATCH', NEW.reservation_id::text);
  END IF;
  -- 0026: a reservation consumed by Confirm left the warehouse; it is never released
  IF EXISTS (SELECT 1 FROM ship_confirm.reservation_consumptions y WHERE y.reservation_id = NEW.reservation_id) THEN
    PERFORM audit.km_raise('RELEASE_RESERVATION_CONSUMED', NEW.reservation_id::text);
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
  -- books before this movement: reserved = all reservations - all releases - all consumptions (0026) of the pool
  SELECT coalesce(sum(qty), 0) INTO booked FROM ship.stock_reservations WHERE stock_pool_id = NEW.stock_pool_id;
  SELECT coalesce(sum(qty), 0) INTO released FROM ship_cancel.reservation_releases WHERE stock_pool_id = NEW.stock_pool_id;
  SELECT coalesce(sum(qty), 0) INTO consumed FROM ship_confirm.reservation_consumptions WHERE stock_pool_id = NEW.stock_pool_id;
  IF p.reserved_qty <> booked - released - consumed THEN
    PERFORM audit.km_raise('RELEASE_POOL_BOOKS_MISMATCH', NEW.stock_pool_id || ' reserved ' || p.reserved_qty || ' books ' || booked || '-' || released || '-' || consumed);
  END IF;
  IF p.reserved_qty < NEW.qty THEN PERFORM audit.km_raise('RELEASE_EXCEEDS_RESERVED', NEW.stock_pool_id); END IF;
  NEW.pool_reserved_before := p.reserved_qty;  NEW.pool_reserved_after := p.reserved_qty - NEW.qty;
  NEW.pool_version_before  := p.pool_version;  NEW.pool_version_after  := p.pool_version + 1;
  -- nested trigger depth: ship.stock_pool_guard() lets reserved_qty move only from a trigger (0014)
  UPDATE ship.stock_pools SET reserved_qty = reserved_qty - NEW.qty, pool_version = pool_version + 1 WHERE stock_pool_id = NEW.stock_pool_id;
  RETURN NEW;
END $$;
