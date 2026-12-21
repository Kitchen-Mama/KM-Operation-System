-- 0023_ship_warehouse_flags.down.sql  (agent S, round f)
-- Refuses while warehouse-flag history exists (a source row or a lineage row carrying a flag), unless the session
-- explicitly states a disposable synthetic DB:
--   SET km.allow_drop_warehouse_flags = 'SYN_DISPOSABLE_ONLY';
-- With the flag, the flag columns are dropped; no row is deleted. Snapshots published with flags then no longer match
-- their SHIP_SOURCE_V2 digest under older code (read as UNTRUSTED, fail closed).
DO $$
DECLARE n bigint;
BEGIN
  SELECT (SELECT count(*) FROM ship.source_warehouse_rows WHERE raw_is_active IS NOT NULL OR raw_is_replenishment_enabled IS NOT NULL)
       + (SELECT count(*) FROM ship.reservation_source_lineage WHERE raw_is_active IS NOT NULL OR active_flag IS NOT NULL
            OR raw_is_replenishment_enabled IS NOT NULL OR replenishment_flag IS NOT NULL) INTO n;
  IF n > 0 AND coalesce(current_setting('km.allow_drop_warehouse_flags', true), '') <> 'SYN_DISPOSABLE_ONLY' THEN
    PERFORM audit.km_raise('DOWN_REFUSED_WAREHOUSE_FLAG_HISTORY_PRESENT', n || ' warehouse / lineage rows with flags');
  END IF;
END $$;

DROP TRIGGER tg_ship_lineage_zz_warehouse_flags ON ship.reservation_source_lineage;
DROP FUNCTION ship_wh.lineage_warehouse_flags();
DROP FUNCTION ship_wh.flag_of(text);
DROP SCHEMA ship_wh;
ALTER TABLE ship.reservation_source_lineage DROP COLUMN replenishment_flag, DROP COLUMN raw_is_replenishment_enabled, DROP COLUMN active_flag, DROP COLUMN raw_is_active;
ALTER TABLE ship.source_warehouse_rows DROP COLUMN raw_is_replenishment_enabled, DROP COLUMN raw_is_active;
