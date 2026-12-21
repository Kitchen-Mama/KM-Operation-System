-- 0021_ship_draft_cancel_recreate.down.sql  (agent K, round e)
-- Refuses while 1A history exists (an ENDED link, a link carrying its plan basis, a 1A cancellation record), unless the
-- session explicitly states a disposable synthetic DB:
--   SET km.allow_drop_ship_recreate = 'SYN_DISPOSABLE_ONLY';
-- Refuses ALWAYS (flag or not) when a plan already holds more than one draft link, or a plan line more than one
-- reservation / lineage row: the 0014 / 0017 keys cannot hold that history, and this down never deletes history to make
-- them fit. Such a disposable database is dropped whole instead (DROP DATABASE).
-- With the flag, the dropped columns lose: link status / end, the plan basis, the owner decision. Rows are not deleted;
-- pools are not moved (a release stays a release; 0020 keeps the release rows).
DO $$
DECLARE n bigint; irr bigint;
BEGIN
  SELECT (SELECT count(*) FROM ship.plan_shipment_links WHERE link_status = 'ENDED' OR plan_version IS NOT NULL OR plan_content_digest IS NOT NULL)
       + (SELECT count(*) FROM ship_cancel.draft_cancellations WHERE owner_decision IS NOT NULL) INTO n;
  IF n > 0 AND coalesce(current_setting('km.allow_drop_ship_recreate', true), '') <> 'SYN_DISPOSABLE_ONLY' THEN
    PERFORM audit.km_raise('DOWN_REFUSED_RECREATE_HISTORY_PRESENT', n || ' link/cancellation rows');
  END IF;
  SELECT (SELECT count(*) FROM (SELECT shipping_plan_id FROM ship.plan_shipment_links GROUP BY 1 HAVING count(*) > 1) a)
       + (SELECT count(*) FROM (SELECT shipping_plan_line_id FROM ship.stock_reservations GROUP BY 1 HAVING count(*) > 1) b)
       + (SELECT count(*) FROM (SELECT shipping_plan_line_id FROM ship.reservation_source_lineage GROUP BY 1 HAVING count(*) > 1) c) INTO irr;
  IF irr > 0 THEN
    PERFORM audit.km_raise('DOWN_IRREVERSIBLE_RECREATE_HISTORY', irr || ' plans / plan lines hold re-created drafts');
  END IF;
END $$;

DROP TRIGGER tg_shipments_zz_cancelled_immutable ON core.shipments;
DROP FUNCTION ship_cancel.cancelled_draft_immutable();

DROP TRIGGER tg_ship_lineage_zz_recreate_guard ON ship.reservation_source_lineage;
DROP TRIGGER tg_ship_stock_reservations_zz_recreate_guard ON ship.stock_reservations;
DROP FUNCTION ship_cancel.lineage_recreate_guard();
DROP FUNCTION ship_cancel.reservation_recreate_guard();
DROP INDEX ship.ix_ship_lineage_plan_line;
ALTER TABLE ship.reservation_source_lineage ADD CONSTRAINT reservation_source_lineage_shipping_plan_line_id_key UNIQUE (shipping_plan_line_id);
ALTER TABLE ship.stock_reservations DROP CONSTRAINT uq_ship_reservations_plan_line_shipment;
ALTER TABLE ship.stock_reservations ADD CONSTRAINT stock_reservations_shipping_plan_line_id_key UNIQUE (shipping_plan_line_id);

DROP TRIGGER tg_ship_plan_shipment_links_no_truncate ON ship.plan_shipment_links;
DROP TRIGGER tg_ship_plan_shipment_links_no_delete ON ship.plan_shipment_links;
DROP TRIGGER tg_ship_plan_shipment_links_end_only ON ship.plan_shipment_links;
DROP TRIGGER tg_ship_plan_shipment_links_insert_guard ON ship.plan_shipment_links;
DROP FUNCTION ship_cancel.link_end_guard();
DROP FUNCTION ship_cancel.link_insert_guard();
DROP INDEX ship.ix_ship_plan_links_plan;
DROP INDEX ship.uq_ship_plan_links_one_active;
ALTER TABLE ship.plan_shipment_links DROP CONSTRAINT ck_ship_plan_links_end_shape;
ALTER TABLE ship.plan_shipment_links DROP COLUMN plan_content_digest, DROP COLUMN plan_version, DROP COLUMN ended_by_cancellation_id,
  DROP COLUMN ended_at, DROP COLUMN link_status;
ALTER TABLE ship.plan_shipment_links DROP CONSTRAINT pk_ship_plan_shipment_links_shipment;
ALTER TABLE ship.plan_shipment_links ADD CONSTRAINT plan_shipment_links_pkey PRIMARY KEY (shipping_plan_id);
-- 0014 trigger, restored exactly
CREATE TRIGGER tg_ship_plan_shipment_links_append_only BEFORE UPDATE OR DELETE ON ship.plan_shipment_links
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();

ALTER TABLE ship_cancel.reservation_releases DROP CONSTRAINT ck_ship_cancel_release_with_cancel_only;
ALTER TABLE ship_cancel.draft_cancellations DROP CONSTRAINT ck_ship_cancel_1a_only;
ALTER TABLE ship_cancel.draft_cancellations DROP COLUMN owner_decision;
