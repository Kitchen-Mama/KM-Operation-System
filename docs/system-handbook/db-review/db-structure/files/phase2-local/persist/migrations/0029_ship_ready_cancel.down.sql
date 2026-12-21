-- 0029_ship_ready_cancel.down.sql  (lane D, round h)
-- Refuses while external-ops facts or ready-cancel evidence exist, unless the session explicitly states a disposable
-- synthetic DB:
--   SET km.allow_drop_ship_ready_cancel = 'SYN_DISPOSABLE_ONLY';
-- With the flag the fact ledger and the evidence rows are dropped. No shipment, cancellation, release, reservation,
-- receipt or outbox row is deleted (a ready_to_ship cancellation stays as history, without its evidence row).
DO $$
DECLARE n bigint;
BEGIN
  SELECT (SELECT count(*) FROM ship_ready_cancel.external_op_facts) + (SELECT count(*) FROM ship_ready_cancel.ready_cancel_evidence) INTO n;
  IF n > 0 AND coalesce(current_setting('km.allow_drop_ship_ready_cancel', true), '') <> 'SYN_DISPOSABLE_ONLY' THEN
    PERFORM audit.km_raise('DOWN_REFUSED_READY_CANCEL_HISTORY_PRESENT', n || ' fact / evidence rows');
  END IF;
END $$;

DROP TRIGGER tg_ship_cancel_cancellations_zz_ready_evidence ON ship_cancel.draft_cancellations;
DROP FUNCTION ship_ready_cancel.cancellation_needs_evidence();
DROP TABLE ship_ready_cancel.ready_cancel_evidence;
DROP FUNCTION ship_ready_cancel.evidence_check();
DROP TABLE ship_ready_cancel.external_op_facts;
DROP FUNCTION ship_ready_cancel.fact_check();
DROP SCHEMA ship_ready_cancel;
