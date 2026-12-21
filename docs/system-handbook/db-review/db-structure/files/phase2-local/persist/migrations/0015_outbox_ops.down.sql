-- 0015_outbox_ops.down.sql  (agent E) - reverses 0015_outbox_ops.up.sql only; run BEFORE 0014/0013/0012 down.
-- Ordering history is never dropped silently: if outbox.ordered_event_type, outbox.aggregate_counter or
-- outbox.event_sequence hold rows, this down REFUSES unless the session explicitly sets the same disposable-only switch
-- as 0012 (km.allow_drop_delivery_history = 'SYN_DISPOSABLE_ONLY'), which is set only by the cleanup of a
-- marker-verified disposable synthetic test database. outbox.outbox_events rows (0008) are left exactly as they are.
DO $$
BEGIN
  IF ((SELECT count(*) FROM outbox.ordered_event_type) + (SELECT count(*) FROM outbox.aggregate_counter)
      + (SELECT count(*) FROM outbox.event_sequence)) > 0
     AND current_setting('km.allow_drop_delivery_history', true) IS DISTINCT FROM 'SYN_DISPOSABLE_ONLY' THEN
    PERFORM audit.km_raise('DOWN_REFUSED_ORDERING_HISTORY_PRESENT',
      'set km.allow_drop_delivery_history = SYN_DISPOSABLE_ONLY only on a disposable synthetic database');
  END IF;
END $$;
DROP FUNCTION outbox.km_ops_release_lease(uuid, bigint, text);
DROP VIEW outbox.v_order_unsequenced;
DROP VIEW outbox.v_order_blocked;
DROP FUNCTION outbox.km_ordered_claim(text, integer, text[], text);
DROP TRIGGER tg_outbox_events_assign_seq ON outbox.outbox_events;
DROP FUNCTION outbox.km_assign_aggregate_seq();
DROP TABLE outbox.event_sequence;
DROP TABLE outbox.aggregate_counter;
DROP FUNCTION outbox.km_aggregate_counter_guard();
DROP TABLE outbox.ordered_event_type;
