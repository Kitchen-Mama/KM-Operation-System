-- 0025_ship_plan_approve_command.down.sql  (lane D, round g)
-- Refuses while command approvals exist, unless the session explicitly states a disposable synthetic DB:
--   SET km.allow_drop_ship_approve = 'SYN_DISPOSABLE_ONLY';
-- With the flag the trust records are dropped (every epoch then reads as an untrusted fixture approval); no plan,
-- 0022 record, receipt or draft row is deleted or changed.
DO $$
DECLARE n bigint;
BEGIN
  SELECT count(*) INTO n FROM ship_approve.approval_commands;
  IF n > 0 AND coalesce(current_setting('km.allow_drop_ship_approve', true), '') <> 'SYN_DISPOSABLE_ONLY' THEN
    PERFORM audit.km_raise('DOWN_REFUSED_APPROVE_COMMAND_HISTORY_PRESENT', n || ' command approvals');
  END IF;
END $$;

DROP FUNCTION ship_approve.apply_plan_approval(text, bigint, text, text, text, text, uuid);
DROP TRIGGER tg_ship_approve_commands_check ON ship_approve.approval_commands;
DROP FUNCTION ship_approve.approval_command_check();
DROP TABLE ship_approve.approval_commands;
DROP SCHEMA ship_approve;
