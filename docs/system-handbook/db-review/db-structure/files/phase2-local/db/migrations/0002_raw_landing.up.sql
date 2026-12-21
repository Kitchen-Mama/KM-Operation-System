-- 0002_raw_landing.up.sql
-- Raw traceability layer. Design choice: ONE generic cell-level landing (raw.source_cell) for all 92 sheets,
-- plus a header snapshot registry, instead of 92 typed landing tables. Reasons:
--   * no type is guessed at landing (888 columns are TYPE_UNKNOWN, 0 are profiled);
--   * a header move / rename in a later export needs a new header snapshot, not new DDL;
--   * blank (no cell) and empty string stay distinct (original_value NULL vs '' + cell_kind);
--   * every cell keeps source table (sheet), source column (header snapshot + column index + header text),
--     original value (text), source row identity and import batch.
-- Named per-sheet columns are provided by the generated views staging.land_<sheet> (0004).
-- raw.* is append-only: UPDATE / DELETE / TRUNCATE are refused by trigger.

CREATE TABLE raw.header_snapshot (
  header_snapshot_id text        PRIMARY KEY,                                          -- [C:ENG-PK-RAW]
  source_ref         text        NOT NULL,                                             -- [C:ENG-NN-RAW] file + row, e.g. LIVE-HEADERS.json row 1
  source_sha256      text        CHECK (source_sha256 ~ '^[0-9a-f]{64}$'),             -- [C:ENG-CK-HEX64]
  captured_note      text,
  is_synthetic       boolean     NOT NULL,                                             -- [C:ENG-NN-RAW]
  created_at         timestamptz NOT NULL DEFAULT now()                                -- [C:ENG-NN-RAW]
);

CREATE TABLE raw.header_column (
  header_snapshot_id text    NOT NULL REFERENCES raw.header_snapshot (header_snapshot_id),  -- [C:ENG-FK-RAW]
  sheet              text    NOT NULL,                                                     -- [C:ENG-NN-RAW]
  column_index       integer NOT NULL CHECK (column_index >= 1),                           -- [C:ENG-NN-RAW] [C:ENG-CK-POSITIVE]
  header_text        text    NOT NULL,                                                     -- [C:ENG-NN-RAW] verbatim (may carry whitespace)
  PRIMARY KEY (header_snapshot_id, sheet, column_index)                                    -- [C:ENG-PK-RAW]
);

CREATE TABLE raw.import_batch (
  batch_id           text        PRIMARY KEY CHECK (batch_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'),  -- [C:ENG-PK-RAW] [C:ENG-CK-IDFORMAT]
  header_snapshot_id text        NOT NULL REFERENCES raw.header_snapshot (header_snapshot_id),         -- [C:ENG-FK-RAW]
  source_name        text        NOT NULL,                                                             -- [C:ENG-NN-RAW]
  source_file_sha256 text        CHECK (source_file_sha256 ~ '^[0-9a-f]{64}$'),                        -- [C:ENG-CK-HEX64]
  is_synthetic       boolean     NOT NULL,                                                             -- [C:ENG-NN-RAW]
  data_authorization text        NOT NULL CHECK (data_authorization IN ('SYNTHETIC_ONLY', 'AUTHORIZED_EXPORT')),  -- [C:ENG-NN-RAW] [C:ENG-CK-ENUM]
  created_at         timestamptz NOT NULL DEFAULT now(),                                               -- [C:ENG-NN-RAW]
  UNIQUE (batch_id, header_snapshot_id),                                                               -- [C:ENG-UQ-RAW] FK target only
  CHECK (is_synthetic = (data_authorization = 'SYNTHETIC_ONLY'))                                      -- [C:ENG-CK-ENUM]
);

CREATE TABLE raw.source_row (
  batch_id           text    NOT NULL,                                               -- [C:ENG-NN-RAW]
  header_snapshot_id text    NOT NULL,                                               -- [C:ENG-NN-RAW]
  sheet              text    NOT NULL,                                               -- [C:ENG-NN-RAW] source table
  source_row_number  integer NOT NULL CHECK (source_row_number >= 2),                -- [C:ENG-NN-RAW] [C:ENG-CK-POSITIVE] row 1 = header
  row_identity       text    NOT NULL,                                               -- [C:ENG-NN-RAW] '<sheet>!R<n>' at export time
  PRIMARY KEY (batch_id, sheet, source_row_number),                                  -- [C:ENG-PK-RAW]
  FOREIGN KEY (batch_id, header_snapshot_id)
    REFERENCES raw.import_batch (batch_id, header_snapshot_id)                       -- [C:ENG-FK-RAW]
);

CREATE TABLE raw.source_cell (
  batch_id           text    NOT NULL,                                               -- [C:ENG-NN-RAW]
  header_snapshot_id text    NOT NULL,                                               -- [C:ENG-NN-RAW]
  sheet              text    NOT NULL,                                               -- [C:ENG-NN-RAW]
  source_row_number  integer NOT NULL,                                               -- [C:ENG-NN-RAW]
  column_index       integer NOT NULL,                                               -- [C:ENG-NN-RAW]
  original_value     text,                                                           -- verbatim cell text; NULL only for BLANK
  cell_kind          text    NOT NULL CHECK (cell_kind IN ('BLANK', 'EMPTY_STRING', 'TEXT', 'NUMBER', 'BOOLEAN',
                                                           'DATE_SERIAL', 'PLACEHOLDER', 'ERROR')),            -- [C:ENG-NN-RAW] [C:ENG-CK-ENUM]
  PRIMARY KEY (batch_id, sheet, source_row_number, column_index),                    -- [C:ENG-PK-RAW]
  FOREIGN KEY (batch_id, sheet, source_row_number)
    REFERENCES raw.source_row (batch_id, sheet, source_row_number),                  -- [C:ENG-FK-RAW]
  FOREIGN KEY (header_snapshot_id, sheet, column_index)
    REFERENCES raw.header_column (header_snapshot_id, sheet, column_index),          -- [C:ENG-FK-RAW]
  FOREIGN KEY (batch_id, header_snapshot_id)
    REFERENCES raw.import_batch (batch_id, header_snapshot_id),                      -- [C:ENG-FK-RAW]
  CHECK ((original_value IS NULL) = (cell_kind = 'BLANK')),                          -- [C:ENG-CK-ENUM]
  CHECK ((original_value = '') IS NOT TRUE OR cell_kind = 'EMPTY_STRING'),           -- [C:ENG-CK-ENUM]
  CHECK (cell_kind <> 'EMPTY_STRING' OR original_value = '')                         -- [C:ENG-CK-ENUM]
);

CREATE INDEX ix_source_cell_sheet ON raw.source_cell (sheet, batch_id);

CREATE TRIGGER tg_header_snapshot_append_only BEFORE UPDATE OR DELETE ON raw.header_snapshot
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_header_column_append_only BEFORE UPDATE OR DELETE ON raw.header_column
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_import_batch_append_only BEFORE UPDATE OR DELETE ON raw.import_batch
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_source_row_append_only BEFORE UPDATE OR DELETE ON raw.source_row
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_source_cell_append_only BEFORE UPDATE OR DELETE ON raw.source_cell
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_header_snapshot_no_truncate BEFORE TRUNCATE ON raw.header_snapshot
  FOR EACH STATEMENT EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_header_column_no_truncate BEFORE TRUNCATE ON raw.header_column
  FOR EACH STATEMENT EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_import_batch_no_truncate BEFORE TRUNCATE ON raw.import_batch
  FOR EACH STATEMENT EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_source_row_no_truncate BEFORE TRUNCATE ON raw.source_row
  FOR EACH STATEMENT EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_source_cell_no_truncate BEFORE TRUNCATE ON raw.source_cell
  FOR EACH STATEMENT EXECUTE FUNCTION audit.km_append_only();

COMMENT ON TABLE raw.source_cell IS
  'One row per source cell: sheet (source table), header snapshot + column_index (source column), original_value (verbatim text), source_row_number + row_identity (source row), batch_id (import batch). Append-only.';
