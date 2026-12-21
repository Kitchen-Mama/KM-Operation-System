-- 0012_outbox_delivery.down.sql  (agent C) - reverses 0012_outbox_delivery.up.sql only; run BEFORE 0011/0010/0009/0008 down.
-- Delivery history is never dropped silently: if outbox.delivery_attempt or outbox.delivery_receipt hold rows, this
-- down REFUSES unless the session explicitly sets km.allow_drop_delivery_history = 'SYN_DISPOSABLE_ONLY' (disposable
-- synthetic test databases only). outbox.outbox_events rows (0008) are left exactly as they are.
DO $$
BEGIN
  IF ((SELECT count(*) FROM outbox.delivery_attempt) + (SELECT count(*) FROM outbox.delivery_receipt)) > 0
     AND current_setting('km.allow_drop_delivery_history', true) IS DISTINCT FROM 'SYN_DISPOSABLE_ONLY' THEN
    PERFORM audit.km_raise('DOWN_REFUSED_DELIVERY_HISTORY_PRESENT',
      'set km.allow_drop_delivery_history = SYN_DISPOSABLE_ONLY only on a disposable synthetic database');
  END IF;
END $$;
DROP FUNCTION outbox.km_delivery_hold_requeue(uuid, text, text, integer, text);
DROP FUNCTION outbox.km_delivery_settle(uuid, bigint, text, text, text, jsonb, jsonb, integer, integer);
DROP FUNCTION outbox.km_delivery_renew(uuid, bigint, text, integer);
DROP FUNCTION outbox.km_delivery_fence(uuid, bigint, text);
DROP FUNCTION outbox.km_delivery_claim(text, integer, text[], text);
DROP TABLE outbox.delivery_receipt;
DROP TABLE outbox.delivery_attempt;
DROP FUNCTION outbox.km_delivery_attempt_guard();
