-- 0030_opening_bootstrap.down.sql  (lane E2, round i, 2026-12-19)
-- Refuses while bootstrap history exists (an opening_bootstraps row or a synthetic approver grant), unless the session
-- explicitly states a disposable synthetic DB:
--   SET km.allow_drop_opening_bootstrap = 'SYN_DISPOSABLE_ONLY';
-- With the flag the BOOTSTRAP_APPROVED openings are removed again (those grants return to "no opening" = refused, exactly
-- the pre-0030 state); every other opening, the pools, the registry, the transitions and every ship.* row are kept.
-- 0027's ship_writer.authority_openings is restored to its 0027 shape (column, constraints, trigger).
DO $$
DECLARE n bigint; m bigint;
BEGIN
  SELECT count(*) FROM ship_writer.opening_bootstraps INTO n;
  SELECT count(*) FROM ship_writer.bootstrap_approvers INTO m;
  IF (n > 0 OR m > 0) AND coalesce(current_setting('km.allow_drop_opening_bootstrap', true), '') <> 'SYN_DISPOSABLE_ONLY' THEN
    PERFORM audit.km_raise('DOWN_REFUSED_OPENING_BOOTSTRAP_HISTORY_PRESENT', n || ' bootstrap rows, ' || m || ' approver grants');
  END IF;
END $$;

ALTER TABLE ship_writer.authority_openings DISABLE TRIGGER tg_ship_writer_openings_append_only;
DELETE FROM ship_writer.authority_openings WHERE opening_basis = 'BOOTSTRAP_APPROVED';
ALTER TABLE ship_writer.authority_openings ENABLE TRIGGER tg_ship_writer_openings_append_only;

DROP TRIGGER tg_ship_writer_openings_a0_bootstrap_guard ON ship_writer.authority_openings;
ALTER TABLE ship_writer.authority_openings DROP CONSTRAINT ck_ship_writer_opening_bootstrap;
ALTER TABLE ship_writer.authority_openings DROP CONSTRAINT uq_ship_writer_opening_bootstrap;
ALTER TABLE ship_writer.authority_openings DROP COLUMN bootstrap_id;
ALTER TABLE ship_writer.authority_openings DROP CONSTRAINT authority_openings_opening_basis_check;
ALTER TABLE ship_writer.authority_openings ADD CONSTRAINT authority_openings_opening_basis_check
  CHECK (opening_basis IN ('FREEZE_BRIDGED', 'SERVER_LEDGER_CARRY'));

DROP FUNCTION ship_writer.opening_bootstrap(jsonb);
DROP FUNCTION ship_writer.authority_opening_bootstrap_guard();
DROP TABLE ship_writer.opening_bootstraps;
DROP TABLE ship_writer.bootstrap_approvers;
DROP FUNCTION ship_writer.req_int(jsonb, text, text);
DROP FUNCTION ship_writer.req_text(jsonb, text, text);
