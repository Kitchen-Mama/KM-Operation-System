-- 0032_six_d4_4b_option.up.sql  (lane JB, round j, 2026-12-20; applies AFTER 0001..0031)
-- CANDIDATE, local only, synthetic data only. Fixes R-D2 (round i lane D finding F1): neither A-D4 option of 0007 is compatible
-- with Owner decision 4B (doc 22 §6 D-U17 = OD-20261218-04 LEGACY_NEW): RAW_STAGING_ONLY never defaults a blank, and
-- DERIVE_FROM_LISTING joins every planning row to a listing, so an unbound blank FC row can never count as NEW.
--
-- This migration adds NO business decision. It does not select anything: staging.six_option_selection is not touched and all six
-- decisions stay OPEN (the active planning view stays empty). It applies the already decided rule exactly as
-- fc/src/condition.ts resolveFcCondition() (FC_CONDITION_4B_V1) states it:
--   1. FC column inventory_condition / forecast_binding_status / marketplace_sku_id absent from the batch header (or duplicated)
--      -> UNKNOWN (never blank, never NEW, never 0);
--   2. forecast_binding_status REVIEW_REQUIRED (ECMAScript trim + upper) -> EXCLUDED (4B never clears it); any other non-blank
--      value but BOUND -> UNKNOWN;
--   3. a non-blank FC condition that is not NEW / LIKE_NEW (trim + upper) -> INVALID;
--   4. bound row (marketplace_sku_id not blank): the trusted listing of the same batch decides (RC-5: a blank listing condition is
--      NEW with marker RC5_LISTING_BLANK_DEFAULT; otherwise trimmed, case-sensitive NEW / LIKE_NEW); no listing header -> UNKNOWN
--      LISTING_SOURCE_MISSING; no / several listing rows for the id -> UNKNOWN; scope (company / country / marketplace / sku)
--      differs or FC copy differs from the listing -> INVALID;
--   5. unbound row: BOUND status without an id -> UNKNOWN; explicit NEW / LIKE_NEW as written (LIKE_NEW never becomes NEW);
--      trusted blank -> effective NEW, basis and compatibility marker LEGACY_BLANK_FC_DEFAULT (4B), raw blank kept as read.
-- Blank = NULL, '' or whitespace-only in the ECMAScript String.prototype.trim set (staging.km_is_missing, 0013).
--
-- Objects
--   staging.km_js_trim(text), staging.km_js_upper(text)   ECMAScript trim / toUpperCase equivalents for the comparisons above.
--   staging.fc_condition_4b(p_d1)                          one row per landed FC row: status / effective / basis / markers /
--                                                          reason / raw values. p_d1 is the A-D1 storage option of the listing
--                                                          value (RETAIN = raw, as condition.ts reads it; NORMALIZE = 0007's
--                                                          upper(btrim()) copy). Read only.
--   staging.six_option_catalog                             + ('A-D4', 'DERIVE_FROM_LISTING_4B', 'CANDIDATE'); the two old A-D4
--                                                          options become CANDIDATE_NOT_RECOMMENDED, their 0007 text kept as the
--                                                          prefix of the description (still selectable; nothing is REJECTED).
--   staging.fc_planning_new_candidate(d1, d4, d5)          re-created with five columns APPENDED (condition_basis, compat_marker,
--                                                          listing_marker, src_inventory_condition, condition_rule_version) and
--                                                          the new D4 branch. The two 0007 branches return exactly their 0007
--                                                          rows (the appended columns are NULL / the raw copy). The D5 option keeps
--                                                          its 0007 exclusions on top of the 4B rule (it can only remove rows).
--   the 0007 views that depend on it are dropped and re-created with their 0007 text; the REVIEW_REQUIRED invariant view now
--   covers every non-REJECTED A-D4 option (2 x 3 x 3 = 18 option sets). New views: three 4B candidate sets (D1=RETAIN) and the
--   per-row view staging.v_six_d4_4b_condition_d1retain.
-- Not done here (owner of each stays as before): FC-A pairing (one demand for the unique equal unbound + BOUND pair) is a QUANTITY
-- rule of fc/src/reconcile.ts; these SQL objects return rows, never quantities, and must never be summed. A-D1 / A-D2 / A-D3 /
-- A-D5 / A-D6 are untouched. No business FK, no RLS, no Supabase object.
-- Down: 0032_six_d4_4b_option.down.sql restores the 0007 function and views byte-for-byte and the 0007 catalog rows; it refuses
-- while A-D4 = DERIVE_FROM_LISTING_4B is selected, and both directions refuse a catalog that drifted from the expected state.

DO $$
BEGIN
  IF (SELECT count(*) FROM staging.six_option_catalog WHERE decision_id = 'A-D4') <> 2
     OR NOT EXISTS (SELECT 1 FROM staging.six_option_catalog WHERE decision_id = 'A-D4' AND option_code = 'RAW_STAGING_ONLY' AND option_status = 'CANDIDATE'
                     AND description = 'planning uses the FC copy exactly NEW; blank is NOT defaulted to NEW')
     OR NOT EXISTS (SELECT 1 FROM staging.six_option_catalog WHERE decision_id = 'A-D4' AND option_code = 'DERIVE_FROM_LISTING' AND option_status = 'CANDIDATE'
                     AND description = 'derive from listing for bound rows; drift held; unbound -> review set (recommended candidate)') THEN
    PERFORM audit.km_raise('UP_REFUSED_SIX_D4_CATALOG_DRIFT', 'A-D4 catalog rows differ from the 0007 text; stop and review, nothing applied');
  END IF;
END $$;

-- ECMAScript String.prototype.trim whitespace set (the same set as staging.km_is_missing of 0013), written with chr() only.
CREATE FUNCTION staging.km_js_trim(p text)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT regexp_replace(p,
    '^[' || chr(9) || chr(10) || chr(11) || chr(12) || chr(13) || chr(32) || chr(160) || chr(5760) || chr(8192) || '-' || chr(8202) || chr(8232) || chr(8233) || chr(8239) || chr(8287) || chr(12288) || chr(65279) || ']+'
    || '|[' || chr(9) || chr(10) || chr(11) || chr(12) || chr(13) || chr(32) || chr(160) || chr(5760) || chr(8192) || '-' || chr(8202) || chr(8232) || chr(8233) || chr(8239) || chr(8287) || chr(12288) || chr(65279) || ']+$',
    '', 'g')
$$;
COMMENT ON FUNCTION staging.km_js_trim(text) IS
  'CANDIDATE (0032, lane JB): ECMAScript String.prototype.trim. Comparison helper only; never used to change a stored value.';

-- ECMAScript toUpperCase for the four vocabulary words (NEW, LIKE_NEW, BOUND, REVIEW_REQUIRED): ASCII upper under the C collation
-- (locale independent) plus the two non-ASCII letters whose JS upper case is ASCII (U+0131 -> I, U+017F -> S).
CREATE FUNCTION staging.km_js_upper(p text)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT upper(translate(p, chr(305) || chr(383), 'IS') COLLATE "C")
$$;
COMMENT ON FUNCTION staging.km_js_upper(text) IS
  'CANDIDATE (0032, lane JB): toUpperCase equivalent for comparing with NEW / LIKE_NEW / BOUND / REVIEW_REQUIRED only.';

CREATE FUNCTION staging.fc_condition_4b(p_d1 text)
RETURNS TABLE (batch_id text, source_row_number integer, forecast_id text, src_inventory_condition text, src_forecast_binding_status text,
               src_marketplace_sku_id text, condition_status text, effective_condition text, condition_basis text, compat_marker text,
               listing_marker text, reason text, condition_rule_version text, listing_source_row_number integer, d1_option text)
LANGUAGE plpgsql STABLE AS $$
#variable_conflict use_column
BEGIN
  IF p_d1 IS NULL OR p_d1 NOT IN ('RETAIN', 'NORMALIZE') THEN
    PERFORM audit.km_raise('SIX_OPTION_NOT_PLANNABLE', 'A-D1 ' || coalesce(p_d1, '(OPEN)'));
  END IF;
  RETURN QUERY
  WITH hdr AS (
    SELECT ib.batch_id AS b,
           count(h.column_index) FILTER (WHERE h.sheet = 'fc_regular_forecast' AND h.header_text = 'inventory_condition') AS fc_cond,
           count(h.column_index) FILTER (WHERE h.sheet = 'fc_regular_forecast' AND h.header_text = 'forecast_binding_status') AS fc_bind,
           count(h.column_index) FILTER (WHERE h.sheet = 'fc_regular_forecast' AND h.header_text = 'marketplace_sku_id') AS fc_msid,
           (count(h.column_index) FILTER (WHERE h.sheet = 'marketplace_skus' AND h.header_text = 'marketplace_sku_id') = 1
            AND count(h.column_index) FILTER (WHERE h.sheet = 'marketplace_skus' AND h.header_text = 'inventory_condition') = 1
            AND count(h.column_index) FILTER (WHERE h.sheet = 'marketplace_skus' AND h.header_text = 'company') = 1
            AND count(h.column_index) FILTER (WHERE h.sheet = 'marketplace_skus' AND h.header_text = 'country') = 1
            AND count(h.column_index) FILTER (WHERE h.sheet = 'marketplace_skus' AND h.header_text = 'marketplace') = 1
            AND count(h.column_index) FILTER (WHERE h.sheet = 'marketplace_skus' AND h.header_text = 'sku') = 1) AS ls_ok
    FROM raw.import_batch ib
    LEFT JOIN raw.header_column h ON h.header_snapshot_id = ib.header_snapshot_id
    GROUP BY ib.batch_id
  ),
  lst AS (
    SELECT m._batch_id AS b, m._source_row_number AS rn, staging.km_js_trim(m.marketplace_sku_id) AS id,
           coalesce(staging.km_js_trim(m.company), '') AS co, coalesce(staging.km_js_trim(m.country), '') AS ct,
           coalesce(staging.km_js_trim(m.marketplace), '') AS mk, coalesce(staging.km_js_trim(m.sku), '') AS sk,
           CASE p_d1 WHEN 'RETAIN' THEN m.inventory_condition ELSE NULLIF(upper(btrim(m.inventory_condition)), '') END AS cond
    FROM staging.land_marketplace_skus m
    WHERE NOT staging.km_is_missing(m.marketplace_sku_id)
  ),
  fc AS (
    SELECT f._batch_id AS b, f._source_row_number AS rn, f.forecast_id AS fid,
           f.inventory_condition AS c_raw, f.forecast_binding_status AS s_raw, f.marketplace_sku_id AS m_raw,
           staging.km_is_missing(f.inventory_condition) AS c_blank,
           CASE WHEN staging.km_is_missing(f.inventory_condition) THEN NULL
                WHEN staging.km_js_upper(staging.km_js_trim(f.inventory_condition)) IN ('NEW', 'LIKE_NEW')
                  THEN staging.km_js_upper(staging.km_js_trim(f.inventory_condition)) END AS c_exp,
           CASE WHEN staging.km_is_missing(f.forecast_binding_status) THEN 'NONE'
                WHEN staging.km_js_upper(staging.km_js_trim(f.forecast_binding_status)) = 'BOUND' THEN 'BOUND'
                WHEN staging.km_js_upper(staging.km_js_trim(f.forecast_binding_status)) = 'REVIEW_REQUIRED' THEN 'REVIEW'
                ELSE 'UNRECOGNIZED' END AS bs,
           NOT staging.km_is_missing(f.marketplace_sku_id) AS bound,
           staging.km_js_trim(f.marketplace_sku_id) AS lid,
           coalesce(staging.km_js_trim(f.company), '') AS co, coalesce(staging.km_js_trim(f.country), '') AS ct,
           coalesce(staging.km_js_trim(f.marketplace), '') AS mk, coalesce(staging.km_js_trim(f.sku), '') AS sk
    FROM staging.land_fc_regular_forecast f
  ),
  j AS (
    SELECT fc.*, hdr.fc_cond, hdr.fc_bind, hdr.fc_msid, hdr.ls_ok,
           (SELECT count(*) FROM lst x WHERE x.b = fc.b AND x.id = fc.lid) AS l_n,
           l1.rn AS l_rn, l1.co AS l_co, l1.ct AS l_ct, l1.mk AS l_mk, l1.sk AS l_sk, l1.cond AS l_cond,
           CASE WHEN l1.rn IS NULL THEN NULL
                WHEN staging.km_is_missing(l1.cond) THEN 'NEW'
                WHEN staging.km_js_trim(l1.cond) IN ('NEW', 'LIKE_NEW') THEN staging.km_js_trim(l1.cond) END AS l_eff,
           (l1.rn IS NOT NULL AND staging.km_is_missing(l1.cond)) AS l_rc5
    FROM fc
    JOIN hdr ON hdr.b = fc.b
    LEFT JOIN LATERAL (SELECT x.* FROM lst x WHERE fc.bound AND x.b = fc.b AND x.id = fc.lid ORDER BY x.rn LIMIT 1) l1 ON true
  ),
  d AS (
    SELECT j.*,
      CASE
        WHEN j.fc_cond = 0 THEN 'UNKNOWN:FC_CONDITION_COLUMN_MISSING'
        WHEN j.fc_cond > 1 THEN 'UNKNOWN:FC_CONDITION_COLUMN_DUPLICATED'
        WHEN j.fc_bind = 0 THEN 'UNKNOWN:FC_BINDING_STATUS_COLUMN_MISSING'
        WHEN j.fc_bind > 1 THEN 'UNKNOWN:FC_BINDING_STATUS_COLUMN_DUPLICATED'
        WHEN j.fc_msid = 0 THEN 'UNKNOWN:FC_BINDING_COLUMN_MISSING'
        WHEN j.fc_msid > 1 THEN 'UNKNOWN:FC_BINDING_COLUMN_DUPLICATED'
        WHEN j.bs = 'REVIEW' THEN 'EXCLUDED:FC_REVIEW_REQUIRED'
        WHEN j.bs = 'UNRECOGNIZED' THEN 'UNKNOWN:FC_BINDING_STATUS_UNRECOGNIZED'
        WHEN NOT j.c_blank AND j.c_exp IS NULL THEN 'INVALID:FC_CONDITION_INVALID'
        WHEN j.bound AND NOT j.ls_ok THEN 'UNKNOWN:LISTING_SOURCE_MISSING'
        WHEN j.bound AND j.l_n = 0 THEN 'UNKNOWN:FC_LISTING_BINDING_UNRESOLVED'
        WHEN j.bound AND j.l_n > 1 THEN 'UNKNOWN:FC_LISTING_BINDING_AMBIGUOUS'
        WHEN j.bound AND (j.l_co <> j.co OR j.l_ct <> j.ct OR j.l_mk <> j.mk OR j.l_sk <> j.sk) THEN 'INVALID:FC_LISTING_SCOPE_MISMATCH'
        WHEN j.bound AND j.l_eff IS NULL THEN 'INVALID:LISTING_CONDITION_INVALID'
        WHEN j.bound AND j.c_exp IS NOT NULL AND j.c_exp <> j.l_eff THEN 'INVALID:FC_LISTING_CONDITION_MISMATCH'
        WHEN j.bound THEN 'RESOLVED:TRUSTED_LISTING'
        WHEN j.bs = 'BOUND' THEN 'UNKNOWN:FC_BINDING_INCONSISTENT'
        WHEN j.c_exp IS NOT NULL THEN 'RESOLVED:FC_EXPLICIT'
        ELSE 'RESOLVED:LEGACY_BLANK_FC_DEFAULT'
      END AS dec
    FROM j
  )
  SELECT d.b, d.rn, d.fid, d.c_raw, d.s_raw, d.m_raw,
         split_part(d.dec, ':', 1),
         CASE d.dec WHEN 'RESOLVED:TRUSTED_LISTING' THEN d.l_eff WHEN 'RESOLVED:FC_EXPLICIT' THEN d.c_exp
                    WHEN 'RESOLVED:LEGACY_BLANK_FC_DEFAULT' THEN 'NEW' END,
         CASE WHEN d.dec LIKE 'RESOLVED:%' THEN split_part(d.dec, ':', 2) END,
         CASE WHEN d.dec = 'RESOLVED:LEGACY_BLANK_FC_DEFAULT' THEN 'LEGACY_BLANK_FC_DEFAULT' END,
         CASE WHEN d.dec = 'RESOLVED:TRUSTED_LISTING' AND d.l_rc5 THEN 'RC5_LISTING_BLANK_DEFAULT' END,
         CASE WHEN d.dec NOT LIKE 'RESOLVED:%' THEN split_part(d.dec, ':', 2) END,
         'FC_CONDITION_4B_V1'::text,
         CASE WHEN d.bound THEN d.l_rn END,
         p_d1
  FROM d;
END $$;
COMMENT ON FUNCTION staging.fc_condition_4b(text) IS
  'CANDIDATE (0032, lane JB): Owner 4B (D-U17) effective condition of every landed FC row, mirroring fc/src/condition.ts resolveFcCondition (FC_CONDITION_4B_V1). Read only; raw values returned exactly as landed. Rows, not quantities.';

-- ---------------------------------------------------------------------------------------------------------------------------
-- Catalog: the new option; the two 0007 A-D4 options keep their text (as prefix) and stay selectable.
-- ---------------------------------------------------------------------------------------------------------------------------
INSERT INTO staging.six_option_catalog (decision_id, option_code, option_status, description) VALUES
  ('A-D4', 'DERIVE_FROM_LISTING_4B', 'CANDIDATE',
   'Owner 4B (D-U17): bound -> trusted listing condition (RC-5 blank listing = NEW); unbound + trusted blank -> NEW, basis and marker LEGACY_BLANK_FC_DEFAULT, raw blank kept; unbound explicit NEW / LIKE_NEW as written (LIKE_NEW never NEW); REVIEW_REQUIRED excluded; missing column / listing source / unresolved binding -> UNKNOWN, refused (staging.fc_condition_4b; 4B-compatible candidate)');
UPDATE staging.six_option_catalog
   SET option_status = 'CANDIDATE_NOT_RECOMMENDED',
       description = description || ' [0032 R-D2: not compatible with Owner 4B (D-U17); kept for comparison, see DERIVE_FROM_LISTING_4B]'
 WHERE decision_id = 'A-D4' AND option_code IN ('RAW_STAGING_ONLY', 'DERIVE_FROM_LISTING');

-- ---------------------------------------------------------------------------------------------------------------------------
-- Planning candidate function: re-created (columns appended), so its dependent 0007 views are dropped first and re-created after.
-- ---------------------------------------------------------------------------------------------------------------------------
DROP VIEW staging.v_six_invariant_review_required;
DROP VIEW staging.v_fc_planning_new_active;
DROP VIEW staging.v_fc_planning_new_cand_d1retain_d4derive_d5derive;
DROP VIEW staging.v_fc_planning_new_cand_d1retain_d4derive_d5normalize;
DROP VIEW staging.v_fc_planning_new_cand_d1retain_d4derive_d5retain;
DROP FUNCTION staging.fc_planning_new_candidate(text, text, text);

CREATE FUNCTION staging.fc_planning_new_candidate(p_d1 text, p_d4 text, p_d5 text)
RETURNS TABLE (batch_id text, source_row_number integer, forecast_id text, year text, company text, country text,
               marketplace text, sku text, marketplace_sku_id text, planning_condition text, option_set text,
               condition_basis text, compat_marker text, listing_marker text, src_inventory_condition text, condition_rule_version text)
LANGUAGE plpgsql STABLE STRICT AS $$
#variable_conflict use_column
BEGIN
  IF p_d1 NOT IN ('RETAIN', 'NORMALIZE') OR p_d4 NOT IN ('RAW_STAGING_ONLY', 'DERIVE_FROM_LISTING', 'DERIVE_FROM_LISTING_4B')
     OR p_d5 NOT IN ('RETAIN', 'NORMALIZE', 'DERIVE_WITH_REVIEW_RECORD') THEN
    PERFORM audit.km_raise('SIX_OPTION_NOT_PLANNABLE', p_d1 || '/' || p_d4 || '/' || p_d5);
  END IF;
  IF p_d4 = 'DERIVE_FROM_LISTING_4B' THEN
    -- 4B rule per row (staging.fc_condition_4b), then the D5 option's own 0007 exclusions (they can only remove rows)
    RETURN QUERY
    SELECT c.batch_id, c.source_row_number, c.forecast_id, f.year, f.company, f.country, f.marketplace, f.sku,
           NULLIF(staging.km_js_trim(f.marketplace_sku_id), ''), 'NEW'::text, ('D1=' || p_d1 || ';D4=' || p_d4 || ';D5=' || p_d5)::text,
           c.condition_basis, c.compat_marker, c.listing_marker, c.src_inventory_condition, c.condition_rule_version
    FROM staging.fc_condition_4b(p_d1) c
    JOIN staging.land_fc_regular_forecast f ON f._batch_id = c.batch_id AND f._source_row_number = c.source_row_number
    WHERE c.condition_status = 'RESOLVED' AND c.effective_condition = 'NEW'
      AND upper(btrim(coalesce(f.forecast_binding_status, ''))) <> 'REVIEW_REQUIRED'
      AND CASE WHEN p_d5 = 'RETAIN'
               THEN (NULLIF(f.forecast_binding_status, '') IS NULL OR f.forecast_binding_status IN ('BOUND', 'REVIEW_REQUIRED'))
               ELSE (NULLIF(upper(btrim(f.forecast_binding_status)), '') IS NULL
                     OR upper(btrim(f.forecast_binding_status)) IN ('BOUND', 'REVIEW_REQUIRED')) END;
    RETURN;
  END IF;
  -- the two 0007 options: the 0007 query unchanged, five appended columns (no 4B provenance for these options)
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
         fc.lid, 'NEW'::text, ('D1=' || p_d1 || ';D4=' || p_d4 || ';D5=' || p_d5)::text,
         NULL::text, NULL::text, NULL::text, fc.inventory_condition, NULL::text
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
COMMENT ON FUNCTION staging.fc_planning_new_candidate(text, text, text) IS
  'CANDIDATE (0007, re-created by 0032): FC rows counted as NEW demand under (D1, D4, D5); OPEN (NULL) option -> 0 rows. ROWS, NOT QUANTITIES: an Owner FC-A unique equal pair (unbound + BOUND) appears as two rows here and is counted ONCE only by fc/src/reconcile.ts (FC_A_UNIQUE_EQUAL_PAIR); never sum these rows.';

-- 0007 views, same text
CREATE OR REPLACE VIEW staging.v_fc_planning_new_cand_d1retain_d4derive_d5retain AS
  SELECT * FROM staging.fc_planning_new_candidate('RETAIN', 'DERIVE_FROM_LISTING', 'RETAIN');
CREATE OR REPLACE VIEW staging.v_fc_planning_new_cand_d1retain_d4derive_d5normalize AS
  SELECT * FROM staging.fc_planning_new_candidate('RETAIN', 'DERIVE_FROM_LISTING', 'NORMALIZE');
CREATE OR REPLACE VIEW staging.v_fc_planning_new_cand_d1retain_d4derive_d5derive AS
  SELECT * FROM staging.fc_planning_new_candidate('RETAIN', 'DERIVE_FROM_LISTING', 'DERIVE_WITH_REVIEW_RECORD');

CREATE OR REPLACE VIEW staging.v_fc_planning_new_active AS
SELECT p.*
FROM staging.six_option_selection s1
JOIN staging.six_option_selection s4 ON s4.decision_id = 'A-D4'
JOIN staging.six_option_selection s5 ON s5.decision_id = 'A-D5'
CROSS JOIN LATERAL staging.fc_planning_new_candidate(s1.selected_option, s4.selected_option, s5.selected_option) p
WHERE s1.decision_id = 'A-D1';

-- 0007 invariant, now over every non-REJECTED A-D4 option (CANDIDATE and CANDIDATE_NOT_RECOMMENDED): 2 x 3 x 3 option sets
CREATE OR REPLACE VIEW staging.v_six_invariant_review_required AS
SELECT o1.option_code AS d1, o4.option_code AS d4, o5.option_code AS d5,
       (SELECT count(*) FROM staging.land_fc_regular_forecast f
         WHERE upper(btrim(coalesce(f.forecast_binding_status, ''))) = 'REVIEW_REQUIRED') AS review_required_like_rows,
       (SELECT count(*) FROM staging.fc_planning_new_candidate(o1.option_code, o4.option_code, o5.option_code) p
          JOIN staging.land_fc_regular_forecast f ON f._batch_id = p.batch_id AND f._source_row_number = p.source_row_number
         WHERE upper(btrim(coalesce(f.forecast_binding_status, ''))) = 'REVIEW_REQUIRED') AS leaked_into_planning
FROM staging.six_option_catalog o1, staging.six_option_catalog o4, staging.six_option_catalog o5
WHERE o1.decision_id = 'A-D1' AND o1.option_status = 'CANDIDATE'
  AND o4.decision_id = 'A-D4' AND o4.option_status IN ('CANDIDATE', 'CANDIDATE_NOT_RECOMMENDED')
  AND o5.decision_id = 'A-D5' AND o5.option_status = 'CANDIDATE';

-- 4B candidate sets (D1=RETAIN) side by side with the 0007 ones, and the per-row 4B view (every FC row, with its reason)
CREATE OR REPLACE VIEW staging.v_fc_planning_new_cand_d1retain_d4derive4b_d5retain AS
  SELECT * FROM staging.fc_planning_new_candidate('RETAIN', 'DERIVE_FROM_LISTING_4B', 'RETAIN');
CREATE OR REPLACE VIEW staging.v_fc_planning_new_cand_d1retain_d4derive4b_d5normalize AS
  SELECT * FROM staging.fc_planning_new_candidate('RETAIN', 'DERIVE_FROM_LISTING_4B', 'NORMALIZE');
CREATE OR REPLACE VIEW staging.v_fc_planning_new_cand_d1retain_d4derive4b_d5derive AS
  SELECT * FROM staging.fc_planning_new_candidate('RETAIN', 'DERIVE_FROM_LISTING_4B', 'DERIVE_WITH_REVIEW_RECORD');
CREATE OR REPLACE VIEW staging.v_six_d4_4b_condition_d1retain AS
  SELECT * FROM staging.fc_condition_4b('RETAIN');

COMMENT ON VIEW staging.v_six_d4_4b_condition_d1retain IS
  'CANDIDATE (0032): Owner 4B per-row reading of every landed FC row (D1=RETAIN). UNKNOWN / INVALID / EXCLUDED rows keep their reason; nothing is dropped.';
COMMENT ON VIEW staging.v_fc_planning_review_set IS
  '0007 strictest reading (pre-4B options): lists unbound rows as UNBOUND_PENDING_DECISION. Under DERIVE_FROM_LISTING_4B the unbound blank rows are decided by 4B; read staging.v_six_d4_4b_condition_d1retain instead.';
