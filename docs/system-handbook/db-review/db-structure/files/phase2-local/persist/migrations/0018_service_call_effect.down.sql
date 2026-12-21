-- 0018_service_call_effect.down.sql  (agent A) - reverses 0018_service_call_effect.up.sql only; run BEFORE 0017 down.
-- Drops the internal per-call effect journal with its rows (internal audit only; no other table refers to it, and no
-- other table's row is changed). The job registry, bindings and regenerate commands it described are untouched.
DROP TRIGGER tg_po_service_call_effect_no_truncate ON jobs.po_service_call_effect;
DROP TRIGGER tg_po_service_call_effect_append_only ON jobs.po_service_call_effect;
DROP TABLE jobs.po_service_call_effect;
