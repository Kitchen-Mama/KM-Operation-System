-- 0024_pool_writer_registry.down.sql  (lane B, round g)
-- Refuses while writer-registry history exists (a registry row, a transition, a GS intent, or any mode change after the
-- migration's own REGISTERED_ONLY row), unless the session explicitly states a disposable synthetic DB:
--   SET km.allow_drop_writer_registry = 'SYN_DISPOSABLE_ONLY';
-- With the flag the ship_writer schema is dropped (its history is lost); no ship.* / ship_cancel.* row is touched.
-- The two gate triggers are dropped with IF EXISTS: agent C's migration proof (ship_core.test.cjs M1..M3) drops and
-- rebuilds ship.stock_reservations while later migrations stay applied, which removes the 0024 trigger with the table.
DO $$
DECLARE n bigint;
BEGIN
  SELECT (SELECT count(*) FROM ship_writer.pool_writers)
       + (SELECT count(*) FROM ship_writer.pool_writer_transitions)
       + (SELECT count(*) FROM ship_writer.gs_legacy_write_intents)
       + (SELECT count(*) FROM ship_writer.enforcement_modes WHERE set_by <> 'MIGRATION_0024') INTO n;
  IF n > 0 AND coalesce(current_setting('km.allow_drop_writer_registry', true), '') <> 'SYN_DISPOSABLE_ONLY' THEN
    PERFORM audit.km_raise('DOWN_REFUSED_WRITER_REGISTRY_HISTORY_PRESENT', n || ' registry / transition / intent / mode rows');
  END IF;
END $$;

DROP TRIGGER IF EXISTS tg_ship_cancel_releases_a0_writer_gate ON ship_cancel.reservation_releases;
DROP TRIGGER IF EXISTS tg_ship_stock_reservations_a0_writer_gate ON ship.stock_reservations;

DROP TABLE ship_writer.gs_legacy_write_intents;
DROP FUNCTION ship_writer.gs_intent_gate();
DROP FUNCTION ship_writer.release_writer_gate();
DROP FUNCTION ship_writer.reservation_writer_gate();
DROP FUNCTION ship_writer.assert_server_writer(text, text, text, text, text);
DROP FUNCTION ship_writer.transition(text, text, text, text, text, text, text, bigint, bigint, text, text, text, jsonb);
DROP FUNCTION ship_writer.register_pool(text, text, text, text, text, text);
DROP FUNCTION ship_writer.result_of(ship_writer.pool_writer_transitions, text);
DROP TABLE ship_writer.pool_writers;
DROP FUNCTION ship_writer.pool_writer_guard();
DROP TABLE ship_writer.pool_writer_transitions;
DROP FUNCTION ship_writer.transition_check();
DROP FUNCTION ship_writer.source_reading(text, text, text);
DROP FUNCTION ship_writer.server_open_qty(text);
DROP FUNCTION ship_writer.epoch_step(text);
DROP FUNCTION ship_writer.transition_needs_approval(text, text);
DROP FUNCTION ship_writer.transition_allowed(text, text);
DROP TABLE ship_writer.enforcement_modes;
DROP FUNCTION ship_writer.set_mode(text, text, text);
DROP FUNCTION ship_writer.current_mode();
DROP SCHEMA ship_writer;
