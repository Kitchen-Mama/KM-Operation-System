-- 0010_contract_v2.down.sql  (agent A) - reverses 0010_contract_v2.up.sql only; run BEFORE E's 0009 down.
-- Drops the V2 columns (their values go with them; no other row is changed) so 0009 / 0008 down run unchanged.
DROP TRIGGER tg_po_document_job_contract_v2_guard ON jobs.po_document_job;
DROP FUNCTION jobs.po_document_job_contract_v2_guard();
ALTER TABLE jobs.po_document_job DROP CONSTRAINT ck_po_document_job_v2_pins;
ALTER TABLE jobs.po_document_job DROP CONSTRAINT ck_po_document_job_digest_format;
ALTER TABLE jobs.po_document_job DROP COLUMN contract_version;
ALTER TABLE jobs.po_document_attempt DROP CONSTRAINT ck_po_document_attempt_open_phase;
ALTER TABLE jobs.po_document_attempt DROP COLUMN phase;
