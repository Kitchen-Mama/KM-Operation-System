-- 0016_request_binding.down.sql  (agent A) - reverses 0016_request_binding.up.sql only; run BEFORE 0015..0009 down.
-- Drops the binding table with its rows. Every binding that has a job row or regenerate command is re-derived by the
-- up's backfill; a binding written by the service gate whose job never reached its first write is lost (it guarded no
-- record). No other table's row is changed.
DROP TRIGGER tg_po_document_regenerate_command_request_binding ON jobs.po_document_regenerate_command;
DROP TRIGGER tg_po_document_job_request_binding ON jobs.po_document_job;
DROP FUNCTION jobs.po_request_binding_enforce();
DROP FUNCTION jobs.po_request_bind(text, text, text, text);
DROP TABLE jobs.po_request_binding;
