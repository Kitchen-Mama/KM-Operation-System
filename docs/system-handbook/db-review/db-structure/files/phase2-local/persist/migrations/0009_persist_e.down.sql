-- 0009_persist_e.down.sql  (agent E) - reverses 0009_persist_e.up.sql only; run BEFORE C's 0008 down.
DROP TABLE jobs.po_document_regenerate_command;
ALTER TABLE jobs.po_document_attempt DROP COLUMN detail;
