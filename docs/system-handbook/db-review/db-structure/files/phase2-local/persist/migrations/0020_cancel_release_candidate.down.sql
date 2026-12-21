-- 0020_cancel_release_candidate.down.sql  (agent H, CANDIDATE)
-- Refuses while cancel / release history exists, unless the session explicitly states a disposable synthetic DB:
--   SET km.allow_drop_cancel_candidate = 'SYN_DISPOSABLE_ONLY';
-- Why it refuses: a release moved ship.stock_pools.reserved_qty down. Dropping the release rows would leave
-- reserved_qty < SUM(reservations), which agent C's command then holds as RESERVATION_BOOKS_MISMATCH. This down does
-- NOT move any pool back and does not touch core.shipments rows the candidate set to 'cancelled' (0005 owns them).
DO $$
DECLARE n bigint;
BEGIN
  SELECT (SELECT count(*) FROM ship_cancel.draft_cancellations) + (SELECT count(*) FROM ship_cancel.reservation_releases) INTO n;
  IF n > 0 AND coalesce(current_setting('km.allow_drop_cancel_candidate', true), '') <> 'SYN_DISPOSABLE_ONLY' THEN
    PERFORM audit.km_raise('DOWN_REFUSED_CANCEL_HISTORY_PRESENT', n || ' cancellation/release rows');
  END IF;
END $$;

DROP TABLE ship_cancel.reservation_releases;
DROP FUNCTION ship_cancel.release_apply();
DROP TABLE ship_cancel.draft_cancellations;
DROP FUNCTION ship_cancel.cancellation_check();
DROP SCHEMA ship_cancel;
