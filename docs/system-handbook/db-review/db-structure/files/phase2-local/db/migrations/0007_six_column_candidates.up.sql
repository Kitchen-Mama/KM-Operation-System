-- 0007_six_column_candidates.up.sql
-- Six live columns without an accepted mapping (A/SIX-COLUMN-DECISIONS.md, all rows OPEN):
--   A-D1 marketplace_skus.inventory_condition      A-D2 fc_regular_forecast.marketplace_sku_id
--   A-D3 fc_regular_forecast.site_sku              A-D4 fc_regular_forecast.inventory_condition
--   A-D5 fc_regular_forecast.forecast_binding_status   A-D6 sku_details.legacy_inventory_condition
-- Nothing is decided here. Each accepted-able option is a SWITCHABLE candidate; the selection table starts with
-- every decision OPEN (NULL), and the active planning view returns 0 rows until D1, D4 and D5 are selected.
-- Column naming in every view: src_* = verbatim source value (staging), cand_* = value the option would store,
-- derived_* = runtime-derived value (computed, never stored as source). REVIEW_REQUIRED (after trim/upper, i.e. any
-- spelling) is excluded from EVERY planning output under EVERY option; non-canonical binding values are held.

CREATE TABLE staging.six_option_catalog (
  decision_id   text NOT NULL CHECK (decision_id IN ('A-D1', 'A-D2', 'A-D3', 'A-D4', 'A-D5', 'A-D6')),   -- [C:ENG-NN-STAGING] [C:ENG-CK-ENUM]
  option_code   text NOT NULL,                                                                         -- [C:ENG-NN-STAGING]
  option_status text NOT NULL CHECK (option_status IN ('CANDIDATE', 'CANDIDATE_NOT_RECOMMENDED', 'REJECTED')),  -- [C:ENG-NN-STAGING] [C:ENG-CK-ENUM]
  description   text NOT NULL,                                                                         -- [C:ENG-NN-STAGING]
  PRIMARY KEY (decision_id, option_code)                                                               -- [C:ENG-PK-STAGING]
);
INSERT INTO staging.six_option_catalog (decision_id, option_code, option_status, description) VALUES
  ('A-D1', 'RETAIN', 'CANDIDATE', 'verbatim; blank stays blank; non-canonical held (recommended candidate)'),
  ('A-D1', 'NORMALIZE', 'CANDIDATE', 'trim + upper before check; original spelling only in raw'),
  ('A-D1', 'DERIVE', 'REJECTED', 'no independent source; SKU-suffix guessing refused (CX-08)'),
  ('A-D2', 'RETAIN', 'CANDIDATE', 'trim only; blank -> NULL; orphan / duplicate (year,id) held'),
  ('A-D2', 'INFER_AT_MIGRATION', 'REJECTED', 'would record an attribution nobody made (MR-09)'),
  ('A-D3', 'RAW_STAGING_ONLY', 'CANDIDATE', 'raw copy in staging + consistency check only'),
  ('A-D3', 'DERIVE_JOIN', 'CANDIDATE', 'derive from listing for bound rows; drift held (recommended candidate)'),
  ('A-D3', 'RETAIN_CORE_COPY', 'CANDIDATE_NOT_RECOMMENDED', 'denormalised core copy = two sources of truth; no view built'),
  ('A-D4', 'RAW_STAGING_ONLY', 'CANDIDATE', 'planning uses the FC copy exactly NEW; blank is NOT defaulted to NEW'),
  ('A-D4', 'DERIVE_FROM_LISTING', 'CANDIDATE', 'derive from listing for bound rows; drift held; unbound -> review set (recommended candidate)'),
  ('A-D5', 'RETAIN', 'CANDIDATE', 'exact values; NULL/empty/BOUND/REVIEW_REQUIRED canonical; anything else held (fail-closed)'),
  ('A-D5', 'NORMALIZE', 'CANDIDATE', 'trim + upper first; padded/lower-case variants become canonical'),
  ('A-D5', 'DERIVE_WITH_REVIEW_RECORD', 'CANDIDATE', 'BOUND derived from listing id; REVIEW_REQUIRED carried as mandatory review record'),
  ('A-D5', 'DERIVE_BOUND_ONLY', 'REJECTED', 'drops REVIEW_REQUIRED -> excluded forecasts re-enter planning'),
  ('A-D6', 'RETAIN_ROLLBACK_ONLY', 'CANDIDATE', 'verbatim, rollback-only, never a condition authority (recommended candidate)'),
  ('A-D6', 'ARCHIVE_ONLY', 'CANDIDATE', 'value kept in raw only'),
  ('A-D6', 'CONVERT_TO_LISTING', 'REJECTED', 'assigns business meaning, can misclassify stock (MR-07, CX-07)');

CREATE TABLE staging.six_option_selection (
  decision_id     text        PRIMARY KEY CHECK (decision_id IN ('A-D1', 'A-D2', 'A-D3', 'A-D4', 'A-D5', 'A-D6')),  -- [C:ENG-PK-STAGING] [C:ENG-CK-ENUM]
  selected_option text,
  selected_by     text,
  selected_at     timestamptz,
  note            text,
  FOREIGN KEY (decision_id, selected_option) REFERENCES staging.six_option_catalog (decision_id, option_code),       -- [C:ENG-FK-STAGING]
  CHECK (selected_option IS NULL OR (selected_by IS NOT NULL AND selected_at IS NOT NULL))                           -- [C:ENG-CK-STATE]
);
INSERT INTO staging.six_option_selection (decision_id) VALUES
  ('A-D1'), ('A-D2'), ('A-D3'), ('A-D4'), ('A-D5'), ('A-D6');

CREATE OR REPLACE FUNCTION staging.six_selection_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.selected_option IS NOT NULL AND EXISTS (
       SELECT 1 FROM staging.six_option_catalog c
        WHERE c.decision_id = NEW.decision_id AND c.option_code = NEW.selected_option AND c.option_status = 'REJECTED') THEN
    PERFORM audit.km_raise('SIX_OPTION_REJECTED', NEW.decision_id || ' ' || NEW.selected_option);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tg_six_selection_guard BEFORE INSERT OR UPDATE ON staging.six_option_selection
  FOR EACH ROW EXECUTE FUNCTION staging.six_selection_guard();
CREATE TRIGGER tg_six_selection_no_delete BEFORE DELETE ON staging.six_option_selection
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();

CREATE OR REPLACE VIEW staging.v_six_decision_status AS
SELECT s.decision_id, coalesce(s.selected_option, '(OPEN)') AS selected_option,
       CASE WHEN s.selected_option IS NULL THEN 'OPEN' ELSE 'SELECTED_CANDIDATE' END AS status, s.selected_by, s.selected_at
FROM staging.six_option_selection s;

-- ---------------------------------------------------------------------------------------------------------
-- Source values (verbatim, with lineage). One row per source cell of the six columns.
-- ---------------------------------------------------------------------------------------------------------
CREATE OR REPLACE VIEW staging.v_six_source AS
SELECT 'A-D1'::text AS decision_id, m._batch_id AS batch_id, m._sheet AS sheet, m._source_row_number AS source_row_number, m.marketplace_sku_id AS row_key,
       m.inventory_condition AS src_value FROM staging.land_marketplace_skus m
UNION ALL
SELECT 'A-D2', f._batch_id, f._sheet, f._source_row_number, f.forecast_id, f.marketplace_sku_id FROM staging.land_fc_regular_forecast f
UNION ALL
SELECT 'A-D3', f._batch_id, f._sheet, f._source_row_number, f.forecast_id, f.site_sku FROM staging.land_fc_regular_forecast f
UNION ALL
SELECT 'A-D4', f._batch_id, f._sheet, f._source_row_number, f.forecast_id, f.inventory_condition FROM staging.land_fc_regular_forecast f
UNION ALL
SELECT 'A-D5', f._batch_id, f._sheet, f._source_row_number, f.forecast_id, f.forecast_binding_status FROM staging.land_fc_regular_forecast f
UNION ALL
SELECT 'A-D6', s._batch_id, s._sheet, s._source_row_number, s.sku, s.legacy_inventory_condition FROM staging.land_sku_details s;

-- ---------------------------------------------------------------------------------------------------------
-- A-D1 listing condition: candidate stored value per option + runtime-derived effective condition.
-- ---------------------------------------------------------------------------------------------------------
CREATE OR REPLACE VIEW staging.v_six_d1_retain AS
SELECT m._batch_id AS batch_id, m._source_row_number AS source_row_number, m.marketplace_sku_id,
       m.inventory_condition AS src_inventory_condition,
       m.inventory_condition AS cand_inventory_condition,
       CASE WHEN m.inventory_condition IS NULL OR m.inventory_condition = '' OR m.inventory_condition IN ('NEW', 'LIKE_NEW')
            THEN NULL ELSE 'NON_CANONICAL_HELD' END AS hold_reason,
       CASE WHEN m.inventory_condition IN ('NEW', 'LIKE_NEW') THEN m.inventory_condition
            WHEN m.inventory_condition IS NULL OR m.inventory_condition = '' THEN 'UNSTATED_PENDING_MR08'
            ELSE NULL END AS derived_effective_condition
FROM staging.land_marketplace_skus m;

CREATE OR REPLACE VIEW staging.v_six_d1_normalize AS
SELECT m._batch_id AS batch_id, m._source_row_number AS source_row_number, m.marketplace_sku_id,
       m.inventory_condition AS src_inventory_condition,
       NULLIF(upper(btrim(m.inventory_condition)), '') AS cand_inventory_condition,
       CASE WHEN NULLIF(upper(btrim(m.inventory_condition)), '') IS NULL
              OR upper(btrim(m.inventory_condition)) IN ('NEW', 'LIKE_NEW') THEN NULL
            ELSE 'NON_CANONICAL_HELD' END AS hold_reason,
       (m.inventory_condition IS DISTINCT FROM NULLIF(upper(btrim(m.inventory_condition)), '')) AS changed_by_normalization,
       CASE WHEN upper(btrim(m.inventory_condition)) IN ('NEW', 'LIKE_NEW') THEN upper(btrim(m.inventory_condition))
            WHEN NULLIF(btrim(m.inventory_condition), '') IS NULL THEN 'UNSTATED_PENDING_MR08'
            ELSE NULL END AS derived_effective_condition
FROM staging.land_marketplace_skus m;

-- A-D2 listing id on FC rows (single option RETAIN): trim only, blank -> NULL, no inference.
CREATE OR REPLACE VIEW staging.v_six_d2_retain AS
SELECT f._batch_id AS batch_id, f._source_row_number AS source_row_number, f.forecast_id, f.year,
       f.marketplace_sku_id AS src_marketplace_sku_id,
       NULLIF(btrim(f.marketplace_sku_id), '') AS cand_marketplace_sku_id,
       CASE
         WHEN NULLIF(btrim(f.marketplace_sku_id), '') IS NULL THEN NULL
         WHEN NOT EXISTS (SELECT 1 FROM staging.land_marketplace_skus m
                           WHERE m._batch_id = f._batch_id AND m.marketplace_sku_id = btrim(f.marketplace_sku_id)) THEN 'ORPHAN_LISTING_ID_HELD'
         WHEN (SELECT count(*) FROM staging.land_fc_regular_forecast x
                WHERE x._batch_id = f._batch_id AND x.year IS NOT DISTINCT FROM f.year
                  AND NULLIF(btrim(x.marketplace_sku_id), '') = btrim(f.marketplace_sku_id)) > 1 THEN 'DUPLICATE_YEAR_LISTING_HELD'
         ELSE NULL END AS hold_reason
FROM staging.land_fc_regular_forecast f;

-- A-D3 / A-D4 derived-by-join (current listing; history NOT recoverable before migration).
CREATE OR REPLACE VIEW staging.v_six_d3_d4_derive_join AS
SELECT f._batch_id AS batch_id, f._source_row_number AS source_row_number, f.forecast_id,
       f.site_sku AS src_site_sku, f.inventory_condition AS src_inventory_condition,
       m.site_sku AS derived_site_sku, m.inventory_condition AS derived_listing_condition_verbatim,
       CASE WHEN m.marketplace_sku_id IS NULL THEN 'UNBOUND_REVIEW_SET_PENDING_DECISION'
            WHEN f.site_sku IS DISTINCT FROM m.site_sku THEN 'SITE_SKU_DRIFT_HELD'
            ELSE NULL END AS d3_hold_reason,
       CASE WHEN m.marketplace_sku_id IS NULL THEN 'UNBOUND_REVIEW_SET_PENDING_DECISION'
            WHEN coalesce(NULLIF(upper(btrim(f.inventory_condition)), ''), 'NEW')
                 IS DISTINCT FROM upper(btrim(m.inventory_condition)) THEN 'CONDITION_DRIFT_HELD'
            ELSE NULL END AS d4_hold_reason
FROM staging.land_fc_regular_forecast f
LEFT JOIN staging.land_marketplace_skus m
       ON m._batch_id = f._batch_id AND m.marketplace_sku_id = NULLIF(btrim(f.marketplace_sku_id), '')
      AND (SELECT count(*) FROM staging.land_marketplace_skus y
            WHERE y._batch_id = m._batch_id AND y.marketplace_sku_id = m.marketplace_sku_id) = 1;

-- A-D5 binding status per option. review_required_like is option-independent (any spelling).
CREATE OR REPLACE VIEW staging.v_six_d5_options AS
SELECT f._batch_id AS batch_id, f._source_row_number AS source_row_number, f.forecast_id, o.option_code AS d5_option,
       f.forecast_binding_status AS src_forecast_binding_status,
       (upper(btrim(coalesce(f.forecast_binding_status, ''))) = 'REVIEW_REQUIRED') AS review_required_like,
       CASE o.option_code
         WHEN 'RETAIN' THEN NULLIF(f.forecast_binding_status, '')
         WHEN 'NORMALIZE' THEN NULLIF(upper(btrim(f.forecast_binding_status)), '')
         WHEN 'DERIVE_WITH_REVIEW_RECORD' THEN
           CASE WHEN upper(btrim(coalesce(f.forecast_binding_status, ''))) = 'REVIEW_REQUIRED' THEN 'REVIEW_REQUIRED'
                WHEN NULLIF(btrim(f.marketplace_sku_id), '') IS NOT NULL THEN 'BOUND' ELSE NULL END
       END AS cand_forecast_binding_status,
       CASE o.option_code
         WHEN 'RETAIN' THEN NOT (NULLIF(f.forecast_binding_status, '') IS NULL
                                 OR f.forecast_binding_status IN ('BOUND', 'REVIEW_REQUIRED'))
         ELSE NOT (NULLIF(upper(btrim(f.forecast_binding_status)), '') IS NULL
                   OR upper(btrim(f.forecast_binding_status)) IN ('BOUND', 'REVIEW_REQUIRED'))
       END AS non_canonical_held
FROM staging.land_fc_regular_forecast f
CROSS JOIN (SELECT option_code FROM staging.six_option_catalog
             WHERE decision_id = 'A-D5' AND option_status = 'CANDIDATE') o;

-- A-D6 legacy condition: rollback-only / archive-only. Never read by planning.
CREATE OR REPLACE VIEW staging.v_six_d6_options AS
SELECT s._batch_id AS batch_id, s._source_row_number AS source_row_number, s.sku, o.option_code AS d6_option,
       s.legacy_inventory_condition AS src_legacy_inventory_condition,
       CASE o.option_code WHEN 'RETAIN_ROLLBACK_ONLY' THEN s.legacy_inventory_condition ELSE NULL END AS cand_legacy_inventory_condition,
       'ROLLBACK_ONLY_NOT_A_CONDITION_AUTHORITY'::text AS usage
FROM staging.land_sku_details s
CROSS JOIN (SELECT option_code FROM staging.six_option_catalog
             WHERE decision_id = 'A-D6' AND option_status = 'CANDIDATE') o;

-- ---------------------------------------------------------------------------------------------------------
-- Planning input candidate: FC rows that count as NEW demand under (D1, D4, D5) options.
-- STRICT: any NULL option (decision OPEN) returns no rows (fail-closed). Unknown / rejected option -> raises.
-- Exclusions under every option: REVIEW_REQUIRED-like flag, non-canonical binding (per D5 option), unbound or
-- ambiguous listing, listing condition not exactly NEW after the D1 option, FC copy drift (D4 DERIVE), FC copy not
-- exactly NEW (D4 RAW). Excluded rows are listed in staging.v_fc_planning_review_set, never dropped.
-- ---------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION staging.fc_planning_new_candidate(p_d1 text, p_d4 text, p_d5 text)
RETURNS TABLE (batch_id text, source_row_number integer, forecast_id text, year text, company text, country text,
               marketplace text, sku text, marketplace_sku_id text, planning_condition text, option_set text)
LANGUAGE plpgsql STABLE STRICT AS $$
#variable_conflict use_column
BEGIN
  IF p_d1 NOT IN ('RETAIN', 'NORMALIZE') OR p_d4 NOT IN ('RAW_STAGING_ONLY', 'DERIVE_FROM_LISTING')
     OR p_d5 NOT IN ('RETAIN', 'NORMALIZE', 'DERIVE_WITH_REVIEW_RECORD') THEN
    PERFORM audit.km_raise('SIX_OPTION_NOT_PLANNABLE', p_d1 || '/' || p_d4 || '/' || p_d5);
  END IF;
  RETURN QUERY
  WITH lst AS (
    SELECT m._batch_id AS b, m.marketplace_sku_id AS id,
           CASE p_d1 WHEN 'RETAIN' THEN m.inventory_condition
                     ELSE NULLIF(upper(btrim(m.inventory_condition)), '') END AS cond
    FROM staging.land_marketplace_skus m
    WHERE NULLIF(btrim(m.marketplace_sku_id), '') IS NOT NULL
  ),
  lst1 AS (
    SELECT l.b, l.id, l.cond FROM lst l
    WHERE (SELECT count(*) FROM lst x WHERE x.b = l.b AND x.id = l.id) = 1
  ),
  fc AS (
    SELECT f.*, NULLIF(btrim(f.marketplace_sku_id), '') AS lid,
           (upper(btrim(coalesce(f.forecast_binding_status, ''))) = 'REVIEW_REQUIRED') AS review_like,
           CASE WHEN p_d5 = 'RETAIN'
                THEN (NULLIF(f.forecast_binding_status, '') IS NULL OR f.forecast_binding_status IN ('BOUND', 'REVIEW_REQUIRED'))
                ELSE (NULLIF(upper(btrim(f.forecast_binding_status)), '') IS NULL
                      OR upper(btrim(f.forecast_binding_status)) IN ('BOUND', 'REVIEW_REQUIRED')) END AS d5_ok
    FROM staging.land_fc_regular_forecast f
  )
  SELECT fc._batch_id, fc._source_row_number, fc.forecast_id, fc.year, fc.company, fc.country, fc.marketplace, fc.sku,
         fc.lid, 'NEW'::text, ('D1=' || p_d1 || ';D4=' || p_d4 || ';D5=' || p_d5)::text
  FROM fc
  JOIN lst1 ON lst1.b = fc._batch_id AND lst1.id = fc.lid
  WHERE NOT fc.review_like
    AND fc.d5_ok
    AND lst1.cond = 'NEW'
    AND CASE p_d4
          WHEN 'DERIVE_FROM_LISTING'
            THEN coalesce(NULLIF(upper(btrim(fc.inventory_condition)), ''), 'NEW') = 'NEW'
          ELSE fc.inventory_condition = 'NEW'
        END;
END $$;

-- Candidate views (fixed option sets) for side-by-side comparison.
CREATE OR REPLACE VIEW staging.v_fc_planning_new_cand_d1retain_d4derive_d5retain AS
  SELECT * FROM staging.fc_planning_new_candidate('RETAIN', 'DERIVE_FROM_LISTING', 'RETAIN');
CREATE OR REPLACE VIEW staging.v_fc_planning_new_cand_d1retain_d4derive_d5normalize AS
  SELECT * FROM staging.fc_planning_new_candidate('RETAIN', 'DERIVE_FROM_LISTING', 'NORMALIZE');
CREATE OR REPLACE VIEW staging.v_fc_planning_new_cand_d1retain_d4derive_d5derive AS
  SELECT * FROM staging.fc_planning_new_candidate('RETAIN', 'DERIVE_FROM_LISTING', 'DERIVE_WITH_REVIEW_RECORD');

-- Active view: follows the selection table; 0 rows while any of D1/D4/D5 is OPEN.
CREATE OR REPLACE VIEW staging.v_fc_planning_new_active AS
SELECT p.*
FROM staging.six_option_selection s1
JOIN staging.six_option_selection s4 ON s4.decision_id = 'A-D4'
JOIN staging.six_option_selection s5 ON s5.decision_id = 'A-D5'
CROSS JOIN LATERAL staging.fc_planning_new_candidate(s1.selected_option, s4.selected_option, s5.selected_option) p
WHERE s1.decision_id = 'A-D1';

-- Review set: every FC row NOT counted under the strictest reading, with all reasons (never dropped).
CREATE OR REPLACE VIEW staging.v_fc_planning_review_set AS
SELECT f._batch_id AS batch_id, f._source_row_number AS source_row_number, f.forecast_id, f.forecast_binding_status AS src_forecast_binding_status,
       f.marketplace_sku_id AS src_marketplace_sku_id, f.inventory_condition AS src_inventory_condition,
       concat_ws(';',
         CASE WHEN upper(btrim(coalesce(f.forecast_binding_status, ''))) = 'REVIEW_REQUIRED' THEN 'REVIEW_REQUIRED_FLAG' END,
         CASE WHEN NOT (NULLIF(f.forecast_binding_status, '') IS NULL OR f.forecast_binding_status IN ('BOUND', 'REVIEW_REQUIRED'))
              THEN 'NON_CANONICAL_BINDING_EXACT' END,
         CASE WHEN NULLIF(btrim(f.marketplace_sku_id), '') IS NULL THEN 'UNBOUND_PENDING_DECISION' END,
         d.d4_hold_reason, d.d3_hold_reason) AS reasons
FROM staging.land_fc_regular_forecast f
JOIN staging.v_six_d3_d4_derive_join d ON d.batch_id = f._batch_id AND d.source_row_number = f._source_row_number
WHERE upper(btrim(coalesce(f.forecast_binding_status, ''))) = 'REVIEW_REQUIRED'
   OR NOT (NULLIF(f.forecast_binding_status, '') IS NULL OR f.forecast_binding_status IN ('BOUND', 'REVIEW_REQUIRED'))
   OR NULLIF(btrim(f.marketplace_sku_id), '') IS NULL
   OR d.d4_hold_reason IS NOT NULL OR d.d3_hold_reason IS NOT NULL;

-- Count invariant (A-D5): REVIEW_REQUIRED-like rows that leak into ANY candidate option set. Must be 0 everywhere.
CREATE OR REPLACE VIEW staging.v_six_invariant_review_required AS
SELECT o1.option_code AS d1, o4.option_code AS d4, o5.option_code AS d5,
       (SELECT count(*) FROM staging.land_fc_regular_forecast f
         WHERE upper(btrim(coalesce(f.forecast_binding_status, ''))) = 'REVIEW_REQUIRED') AS review_required_like_rows,
       (SELECT count(*) FROM staging.fc_planning_new_candidate(o1.option_code, o4.option_code, o5.option_code) p
          JOIN staging.land_fc_regular_forecast f ON f._batch_id = p.batch_id AND f._source_row_number = p.source_row_number
         WHERE upper(btrim(coalesce(f.forecast_binding_status, ''))) = 'REVIEW_REQUIRED') AS leaked_into_planning
FROM staging.six_option_catalog o1, staging.six_option_catalog o4, staging.six_option_catalog o5
WHERE o1.decision_id = 'A-D1' AND o1.option_status = 'CANDIDATE'
  AND o4.decision_id = 'A-D4' AND o4.option_status = 'CANDIDATE'
  AND o5.decision_id = 'A-D5' AND o5.option_status = 'CANDIDATE';

-- ---------------------------------------------------------------------------------------------------------
-- UNAPPROVED_DESIGN: listing history. Not an approved table; existing history is NOT recoverable from the sheet
-- (the runtime overwrites listings in place). It would only record changes made after migration.
-- ---------------------------------------------------------------------------------------------------------
CREATE TABLE core.marketplace_sku_listing_history_unapproved (
  marketplace_sku_id    text        NOT NULL,                                       -- [C:ENG-NN-UNAPPROVED]
  valid_from            timestamptz NOT NULL,                                       -- [C:ENG-NN-UNAPPROVED]
  valid_to              timestamptz,
  site_sku              text,
  inventory_condition   text,
  condition_read_status text,
  changed_by            text,
  change_source         text        NOT NULL,                                       -- [C:ENG-NN-UNAPPROVED]
  PRIMARY KEY (marketplace_sku_id, valid_from),                                     -- [C:ENG-PK-UNAPPROVED]
  CHECK (valid_to IS NULL OR valid_to > valid_from)                                 -- [C:ENG-CK-INTERVAL]
);
COMMENT ON TABLE core.marketplace_sku_listing_history_unapproved IS
  'UNAPPROVED_DESIGN (A-D3/A-D4 candidate). Pre-migration listing history is NOT recoverable; no FK (listings not in core); not used by any view.';
