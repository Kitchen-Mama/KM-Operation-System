-- 0023_ship_warehouse_flags.up.sql  (agent S, round f, 2026-12-18; applies AFTER 0001..0022)
-- CANDIDATE, local only, synthetic data only. Goal D of round f: wire the Owner warehouse decisions
--   WH-1 (doc 22 D-U18): is_active = FALSE -> refuse a NEW Shipment Draft, even for an approved plan. Never deletes stock,
--        never cancels an existing draft, never blocks a query, a cancel or the controlled release.
--   WH-2 (doc 22 D-U19): is_active = TRUE and is_replenishment_enabled = FALSE -> excluded from automatic replenishment /
--        planning only; an approved shipment still creates its draft. Exposed as data, never a refusal.
--   Shared boundary: the flags come from the trusted warehouse master only (never from the client); a missing column, a
--   failed read or an untrusted source is NOT active.
-- (source: Operation System/outputs/phase2-owner-impl-review-20261218/WAREHOUSE-DECISIONS.md, recorded 2026-12-18T10:22:08Z)
--
-- What changes (forward only; no row is deleted or rewritten):
--   1. ship.source_warehouse_rows (0017) keeps the two flags as RAW TEXT, as read, like the other 0017 flags:
--        raw_is_active, raw_is_replenishment_enabled: 'TRUE' / 'FALSE' (after trim) = OK; NULL = the source did not provide
--        the column / value (MISSING); '' = blank cell (BLANK); anything else = INVALID. Only 'TRUE' is active.
--      Rows written before 0023 have NULL = MISSING, so their warehouse is NOT active until a new snapshot is published.
--      The TS source digest (ship/src/stock_source.ts, format SHIP_SOURCE_V2) covers both columns.
--   2. ship.reservation_source_lineage (0017) records the flags each reservation decision used:
--        raw_is_active, active_flag ('TRUE' only), raw_is_replenishment_enabled, replenishment_flag ('TRUE' / 'FALSE' /
--        'UNKNOWN'). NULL only on rows written before 0023.
--   3. DB backstop on lineage insert (trigger "zz", after the 0017 check and the 0021 recreate guard): the flags are
--      re-derived from the source row; a stated value that differs is refused; a warehouse that is not active is refused
--      (WAREHOUSE_INACTIVE / WAREHOUSE_ACTIVE_UNKNOWN). Together with the 0017 rule "every snapshot of the lineage is the
--      current head" (checked again at the reservation insert) this covers "deactivated after read".
-- Nothing here touches the cancel / release / query path. New function lives in schema ship_wh (schema ship keeps agent
-- C's 12 tables / 6 functions). Down: 0023_ship_warehouse_flags.down.sql.

CREATE SCHEMA ship_wh;

ALTER TABLE ship.source_warehouse_rows
  ADD COLUMN raw_is_active text,
  ADD COLUMN raw_is_replenishment_enabled text;
COMMENT ON COLUMN ship.source_warehouse_rows.raw_is_active IS '0023 WH-1 raw value as read: TRUE / FALSE = OK; NULL = not provided (MISSING); blank = BLANK; else INVALID. Only TRUE is active.';
COMMENT ON COLUMN ship.source_warehouse_rows.raw_is_replenishment_enabled IS '0023 WH-2 raw value as read (same vocabulary). Data only: never blocks a shipment draft.';

ALTER TABLE ship.reservation_source_lineage
  ADD COLUMN raw_is_active text,
  ADD COLUMN active_flag text CONSTRAINT ck_ship_lineage_active_flag CHECK (active_flag IS NULL OR active_flag = 'TRUE'),
  ADD COLUMN raw_is_replenishment_enabled text,
  ADD COLUMN replenishment_flag text CONSTRAINT ck_ship_lineage_replenishment_flag CHECK (replenishment_flag IS NULL OR replenishment_flag IN ('TRUE', 'FALSE', 'UNKNOWN'));
COMMENT ON COLUMN ship.reservation_source_lineage.active_flag IS '0023: TRUE for every lineage written after 0023 (an inactive / unknown warehouse is refused). NULL = written before 0023.';
COMMENT ON COLUMN ship.reservation_source_lineage.replenishment_flag IS '0023: WH-2 flag of the source warehouse at decision time (data only). NULL = written before 0023.';

-- strict flag of a raw text value: TRUE / FALSE / UNKNOWN (missing, blank or anything else)
CREATE OR REPLACE FUNCTION ship_wh.flag_of(v text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN v IS NULL THEN 'UNKNOWN' WHEN btrim(v) = 'TRUE' THEN 'TRUE' WHEN btrim(v) = 'FALSE' THEN 'FALSE' ELSE 'UNKNOWN' END
$$;

CREATE OR REPLACE FUNCTION ship_wh.lineage_warehouse_flags()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE wr ship.source_warehouse_rows%ROWTYPE; act text; rep text;
BEGIN
  SELECT * INTO wr FROM ship.source_warehouse_rows WHERE snapshot_id = NEW.warehouse_snapshot_id AND source_row_id = NEW.warehouse_source_row_id;
  IF NOT FOUND THEN PERFORM audit.km_raise('LINEAGE_WAREHOUSE_ROW_NOT_FOUND', NEW.shipment_line_id); END IF;
  IF (NEW.raw_is_active IS NOT NULL AND NEW.raw_is_active IS DISTINCT FROM wr.raw_is_active)
     OR (NEW.raw_is_replenishment_enabled IS NOT NULL AND NEW.raw_is_replenishment_enabled IS DISTINCT FROM wr.raw_is_replenishment_enabled) THEN
    PERFORM audit.km_raise('LINEAGE_WAREHOUSE_FLAG_MISMATCH', NEW.shipment_line_id);
  END IF;
  act := ship_wh.flag_of(wr.raw_is_active);
  rep := ship_wh.flag_of(wr.raw_is_replenishment_enabled);
  IF act = 'FALSE' THEN PERFORM audit.km_raise('WAREHOUSE_INACTIVE', wr.warehouse_id || ' ' || NEW.shipment_line_id); END IF;
  IF act <> 'TRUE' THEN PERFORM audit.km_raise('WAREHOUSE_ACTIVE_UNKNOWN', wr.warehouse_id || ' ' || NEW.shipment_line_id); END IF;
  IF (NEW.active_flag IS NOT NULL AND NEW.active_flag IS DISTINCT FROM act) OR (NEW.replenishment_flag IS NOT NULL AND NEW.replenishment_flag IS DISTINCT FROM rep) THEN
    PERFORM audit.km_raise('LINEAGE_WAREHOUSE_FLAG_MISMATCH', NEW.shipment_line_id);
  END IF;
  NEW.raw_is_active := wr.raw_is_active;
  NEW.raw_is_replenishment_enabled := wr.raw_is_replenishment_enabled;
  NEW.active_flag := act;
  NEW.replenishment_flag := rep;
  RETURN NEW;
END $$;

-- "zz_w": fires after tg_ship_lineage_check (0017) and tg_ship_lineage_zz_recreate_guard (0021): their codes unchanged
CREATE TRIGGER tg_ship_lineage_zz_warehouse_flags BEFORE INSERT ON ship.reservation_source_lineage
  FOR EACH ROW EXECUTE FUNCTION ship_wh.lineage_warehouse_flags();
