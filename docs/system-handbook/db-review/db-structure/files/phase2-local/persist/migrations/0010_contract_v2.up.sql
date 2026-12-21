-- 0010_contract_v2.up.sql  (agent A, P2-INTEGRATION-01, round 2026-12-18 b; applies AFTER C's 0001..0008 + E's 0009)
-- PO_JOB_CONTRACT_V2 (CODE/contract/contract.ts + CONTRACT.md). ADDITIVE ONLY: new nullable columns, new CHECK
-- constraints added NOT VALID (existing rows are not checked and NOT rewritten; every new INSERT / UPDATE is), one new
-- trigger. Nothing of C's 0008 or E's 0009 is edited; C's ATTEMPT_CLOSED_IMMUTABLE rule is untouched (it also covers
-- the new column: a closed attempt's phase can never change).
-- Disposable, loopback-only, synthetic-data databases only.
--
-- Legacy rule (rows written before 0010, contract V1):
--   * jobs.po_document_job.contract_version IS NULL  => contract V1 row.
--   * jobs.po_document_attempt.phase IS NULL on an OPEN row => phase not recorded; the adapter derives it from the
--     V1 detail JSON (detail.outcome RENDER_PENDING / RENDER_OUTCOME_UNKNOWN, else RESERVED) and says so
--     (phase_source = 'LEGACY_DETAIL'). The row itself is not rewritten; the next write of that open row sets phase.
--   * source_digest_format 'PO_JOB_RENDER_INPUT_V1' => the pin is compared with the V1 render digest, never re-pinned.

-- 1. attempt phase: the ONE representation of "open, not settled" (outcome 'OPEN', closed_at NULL, phase = how far)
ALTER TABLE jobs.po_document_attempt ADD COLUMN phase text
  CHECK (phase IN ('RESERVED', 'RENDER_PENDING', 'RENDER_OUTCOME_UNKNOWN'));                          -- [A:ENG-CK-ENUM]
-- an open attempt written under V2 must say its phase (legacy open rows: see rule above)
ALTER TABLE jobs.po_document_attempt ADD CONSTRAINT ck_po_document_attempt_open_phase
  CHECK (closed_at IS NOT NULL OR phase IS NOT NULL) NOT VALID;                                       -- [A:ENG-CK-STATE]

-- 2. contract version of the job row (NULL = V1, see legacy rule)
ALTER TABLE jobs.po_document_job ADD COLUMN contract_version text
  CHECK (contract_version ~ '^PO_JOB_CONTRACT_V[0-9]+$');                                            -- [A:ENG-CK-ENUM]
-- render digest format: only the two known formats (legacy rows already hold V1)
ALTER TABLE jobs.po_document_job ADD CONSTRAINT ck_po_document_job_digest_format
  CHECK (source_digest_format IS NULL OR source_digest_format IN ('PO_JOB_RENDER_INPUT_V1', 'PO_JOB_RENDER_INPUT_V2')) NOT VALID;  -- [A:ENG-CK-ENUM]
-- a V2 row that pinned a render (RENDER_PENDING and later) carries its template pin and the V2 digest format
ALTER TABLE jobs.po_document_job ADD CONSTRAINT ck_po_document_job_v2_pins
  CHECK (contract_version IS NULL OR source_digest_sha256 IS NULL
         OR (template_key IS NOT NULL AND template_version IS NOT NULL AND source_digest_format IS NOT NULL)) NOT VALID;  -- [A:ENG-CK-STATE]

-- 3. pins that 0008 does not guard: template_key / template_version / contract_version never change once set
CREATE OR REPLACE FUNCTION jobs.po_document_job_contract_v2_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.template_key IS NOT NULL AND NEW.template_key IS DISTINCT FROM OLD.template_key THEN
    PERFORM audit.km_raise('TEMPLATE_PIN_IMMUTABLE', 'template_key');
  END IF;
  IF OLD.template_version IS NOT NULL AND NEW.template_version IS DISTINCT FROM OLD.template_version THEN
    PERFORM audit.km_raise('TEMPLATE_PIN_IMMUTABLE', 'template_version');
  END IF;
  IF NEW.contract_version IS DISTINCT FROM OLD.contract_version THEN
    PERFORM audit.km_raise('CONTRACT_VERSION_IMMUTABLE', coalesce(OLD.contract_version, 'NULL') || ' -> ' || coalesce(NEW.contract_version, 'NULL'));
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tg_po_document_job_contract_v2_guard BEFORE UPDATE ON jobs.po_document_job
  FOR EACH ROW EXECUTE FUNCTION jobs.po_document_job_contract_v2_guard();
