-- 0033_six_d4_4b_gate.up.sql  (lane KD, round k, 2026-12-20; applies AFTER 0001..0032)
-- CANDIDATE, local only, synthetic data only. Engineering compatibility GATE for the already decided Owner 4B (doc 22 §6 D-U17)
-- and RC-5. It selects NOTHING: staging.six_option_selection rows are not written, the six decisions stay OPEN, no catalog row
-- and no option text is changed, no old migration is edited, no raw / landing row is touched.
--
-- Why (round j review T1 / T2 / T3, counterexamples in ROUND/KD/MATRIX-T1-T3.md):
--   T2  the two 0007 A-D4 options (RAW_STAGING_ONLY, DERIVE_FROM_LISTING) are 4B-incompatible (0032 marked them
--       CANDIDATE_NOT_RECOMMENDED) but the 0007 selection guard only refuses REJECTED, so they could still be selected and the
--       active planning view then returned their 0007 set (an unbound 4B NEW row missing, a scope-mismatched row planned).
--   T3  the 4B branch applied the A-D5 NORMALIZE / DERIVE_WITH_REVIEW_RECORD exclusion with SQL btrim / upper, which do not
--       remove the ECMAScript whitespace set (NBSP, U+3000, tab ...): a 4B NEW row whose binding status is such a blank was
--       dropped, unlike fc/src/condition.ts.
--   T1  staging.v_six_d1_retain / v_six_d1_normalize (0007) print UNSTATED_PENDING_MR08 for a blank listing condition, whereas
--       RC-5 says NEW + RC5_LISTING_BLANK_DEFAULT. No planning object reads those views; they are labelled history here and
--       staging.listing_condition_rc5(d1) gives the RC-5 reading per D1 option.
--
-- Objects
--   staging.six_d4_4b_compat(option)          fixed engineering class of an A-D4 option code, EXACT text only (no trim / case
--                                             folding): DERIVE_FROM_LISTING_4B -> 4B_COMPATIBLE; the two 0007 codes ->
--                                             INCOMPATIBLE_HISTORY_ONLY; anything else -> UNCLASSIFIED_REFUSED; NULL -> OPEN.
--                                             Catalog status is NOT used (a status edit cannot reopen an option).
--   trigger tg_six_selection_4b_gate          a NEW A-D4 selection that is not 4B_COMPATIBLE is refused
--                                             (SIX_OPTION_4B_INCOMPATIBLE); re-writing a kept old value under a new actor / time
--                                             counts as a new selection. A row that already holds an old value keeps it
--                                             unchanged (history / evidence; only its note may change); clearing it to NULL
--                                             (OPEN) is allowed.
--   staging.six_cell_read_error_rows()        cells landed as cell_kind ERROR in the columns the 4B rule reads (read failures).
--   staging.fc_planning_operational(d1,d4,d5) the ONLY operational planning entry: refuses a D4 that is not 4B_COMPATIBLE
--                                             (SIX_OPTION_4B_INCOMPATIBLE), OPEN (NULL) -> 0 rows, and drops a row whose
--                                             decisive FC cell or bound listing cell is a read ERROR (never NEW from a failed
--                                             read). staging.v_fc_planning_new_active now reads it.
--   staging.fc_planning_new_candidate         re-created, same signature and columns: the 4B branch's D5 NORMALIZE / DERIVE
--                                             exclusion uses km_is_missing / km_js_trim / km_js_upper (ECMAScript); D5 RETAIN
--                                             stays exact (a non-canonical value is held: only removes rows); the two 0007
--                                             branches are unchanged. It stays the COMPARISON surface for every option.
--   staging.listing_condition_rc5(d1)         RC-5 reading of every landed listing row under a D1 option; a missing or
--                                             duplicated listing column -> UNKNOWN.
-- Not done here: business FK, RLS, Supabase; any Owner choice of the six options; FC-A quantities (fc/src/reconcile.ts).
-- Down: 0033_six_d4_4b_gate.down.sql restores the 0032 function body, active view and comments byte-for-byte and drops the rest.

DO $$
BEGIN
  IF (SELECT count(*) FROM staging.six_option_catalog WHERE decision_id = 'A-D4') <> 3
     OR NOT EXISTS (SELECT 1 FROM staging.six_option_catalog WHERE decision_id = 'A-D4' AND option_code = 'DERIVE_FROM_LISTING_4B' AND option_status = 'CANDIDATE')
     OR NOT EXISTS (SELECT 1 FROM staging.six_option_catalog WHERE decision_id = 'A-D4' AND option_code = 'RAW_STAGING_ONLY' AND option_status = 'CANDIDATE_NOT_RECOMMENDED')
     OR NOT EXISTS (SELECT 1 FROM staging.six_option_catalog WHERE decision_id = 'A-D4' AND option_code = 'DERIVE_FROM_LISTING' AND option_status = 'CANDIDATE_NOT_RECOMMENDED')
     OR to_regprocedure('staging.fc_condition_4b(text)') IS NULL
     OR to_regprocedure('staging.fc_planning_operational(text, text, text)') IS NOT NULL THEN
    PERFORM audit.km_raise('UP_REFUSED_SIX_GATE_STATE', 'A-D4 catalog / 0032 objects are not in the 0032 state, or 0033 is already applied; nothing applied');
  END IF;
END $$;

CREATE FUNCTION staging.six_d4_4b_compat(p_option text)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE
           WHEN p_option IS NULL THEN 'OPEN'
           WHEN p_option = 'DERIVE_FROM_LISTING_4B' THEN '4B_COMPATIBLE'
           WHEN p_option IN ('RAW_STAGING_ONLY', 'DERIVE_FROM_LISTING') THEN 'INCOMPATIBLE_HISTORY_ONLY'
           ELSE 'UNCLASSIFIED_REFUSED'
         END
$$;
COMMENT ON FUNCTION staging.six_d4_4b_compat(text) IS
  'CANDIDATE (0033, lane KD): engineering class of an A-D4 option code against decided 4B (D-U17). Exact text only; an unknown or new code is refused until a reviewed migration classifies it. Not an Owner selection.';

CREATE FUNCTION staging.six_selection_4b_gate()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.decision_id = 'A-D4' AND NEW.selected_option IS NOT NULL
     AND staging.six_d4_4b_compat(NEW.selected_option) <> '4B_COMPATIBLE'
     AND (TG_OP = 'INSERT' OR NEW.selected_option IS DISTINCT FROM OLD.selected_option
          OR NEW.selected_by IS DISTINCT FROM OLD.selected_by OR NEW.selected_at IS DISTINCT FROM OLD.selected_at) THEN
    PERFORM audit.km_raise('SIX_OPTION_4B_INCOMPATIBLE', 'A-D4 ' || NEW.selected_option || ' ' || staging.six_d4_4b_compat(NEW.selected_option));
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tg_six_selection_4b_gate BEFORE INSERT OR UPDATE ON staging.six_option_selection
  FOR EACH ROW EXECUTE FUNCTION staging.six_selection_4b_gate();

CREATE FUNCTION staging.six_cell_read_error_rows()
RETURNS TABLE (batch_id text, sheet text, source_row_number integer, header_text text)
LANGUAGE sql STABLE AS $$
  SELECT sc.batch_id, sc.sheet, sc.source_row_number, hc.header_text
  FROM raw.source_cell sc
  JOIN raw.header_column hc ON hc.header_snapshot_id = sc.header_snapshot_id AND hc.sheet = sc.sheet AND hc.column_index = sc.column_index
  WHERE sc.cell_kind = 'ERROR'
    AND ((sc.sheet = 'fc_regular_forecast' AND hc.header_text IN ('inventory_condition', 'forecast_binding_status', 'marketplace_sku_id'))
      OR (sc.sheet = 'marketplace_skus' AND hc.header_text IN ('marketplace_sku_id', 'inventory_condition', 'company', 'country', 'marketplace', 'sku')))
$$;
COMMENT ON FUNCTION staging.six_cell_read_error_rows() IS
  'CANDIDATE (0033, lane KD): landed cells of kind ERROR in the columns the 4B / RC-5 rule reads. A failed cell read is never a trusted blank: fc_planning_operational drops such rows. Read only.';

-- ---------------------------------------------------------------------------------------------------------------------------
-- fc_planning_new_candidate: 0032 body except the 4B branch's D5 exclusion (ECMAScript blank / trim / upper). Same signature
-- and result columns, so the dependent views stay as they are.
-- ---------------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION staging.fc_planning_new_candidate(p_d1 text, p_d4 text, p_d5 text)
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
    -- 4B rule per row (staging.fc_condition_4b), then the D5 option's exclusion (it can only remove rows). 0033: NORMALIZE and
    -- DERIVE_WITH_REVIEW_RECORD compare with ECMAScript blank / trim / upper, as fc/src/condition.ts reads the binding status.
    RETURN QUERY
    SELECT c.batch_id, c.source_row_number, c.forecast_id, f.year, f.company, f.country, f.marketplace, f.sku,
           NULLIF(staging.km_js_trim(f.marketplace_sku_id), ''), 'NEW'::text, ('D1=' || p_d1 || ';D4=' || p_d4 || ';D5=' || p_d5)::text,
           c.condition_basis, c.compat_marker, c.listing_marker, c.src_inventory_condition, c.condition_rule_version
    FROM staging.fc_condition_4b(p_d1) c
    JOIN staging.land_fc_regular_forecast f ON f._batch_id = c.batch_id AND f._source_row_number = c.source_row_number
    WHERE c.condition_status = 'RESOLVED' AND c.effective_condition = 'NEW'
      AND staging.km_js_upper(staging.km_js_trim(coalesce(f.forecast_binding_status, ''))) <> 'REVIEW_REQUIRED'
      AND upper(btrim(coalesce(f.forecast_binding_status, ''))) <> 'REVIEW_REQUIRED'
      AND CASE WHEN p_d5 = 'RETAIN'
               THEN (NULLIF(f.forecast_binding_status, '') IS NULL OR f.forecast_binding_status IN ('BOUND', 'REVIEW_REQUIRED'))
               ELSE (staging.km_is_missing(f.forecast_binding_status)
                     OR staging.km_js_upper(staging.km_js_trim(f.forecast_binding_status)) IN ('BOUND', 'REVIEW_REQUIRED')) END;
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
  'CANDIDATE (0007, re-created by 0032 and 0033): COMPARISON surface. FC rows counted as NEW demand under (D1, D4, D5) for side-by-side review of every option, including the 4B-incompatible 0007 A-D4 options kept as history. NOT an operational entry: operational planning reads staging.fc_planning_operational (0033), which refuses those options. OPEN (NULL) option -> 0 rows. ROWS, NOT QUANTITIES: an FC-A unique equal pair is counted ONCE only by fc/src/reconcile.ts; never sum these rows.';

CREATE FUNCTION staging.fc_planning_operational(p_d1 text, p_d4 text, p_d5 text)
RETURNS TABLE (batch_id text, source_row_number integer, forecast_id text, year text, company text, country text,
               marketplace text, sku text, marketplace_sku_id text, planning_condition text, option_set text,
               condition_basis text, compat_marker text, listing_marker text, src_inventory_condition text, condition_rule_version text)
LANGUAGE plpgsql STABLE STRICT AS $$
#variable_conflict use_column
BEGIN
  IF staging.six_d4_4b_compat(p_d4) <> '4B_COMPATIBLE' THEN
    PERFORM audit.km_raise('SIX_OPTION_4B_INCOMPATIBLE', 'operational planning refuses A-D4 ' || p_d4 || ' (' || staging.six_d4_4b_compat(p_d4) || ')');
  END IF;
  RETURN QUERY
  SELECT p.batch_id, p.source_row_number, p.forecast_id, p.year, p.company, p.country, p.marketplace, p.sku, p.marketplace_sku_id,
         p.planning_condition, p.option_set, p.condition_basis, p.compat_marker, p.listing_marker, p.src_inventory_condition, p.condition_rule_version
  FROM staging.fc_planning_new_candidate(p_d1, p_d4, p_d5) p
  JOIN staging.fc_condition_4b(p_d1) c ON c.batch_id = p.batch_id AND c.source_row_number = p.source_row_number
  WHERE NOT EXISTS (SELECT 1 FROM staging.six_cell_read_error_rows() e
                     WHERE e.batch_id = p.batch_id AND e.sheet = 'fc_regular_forecast' AND e.source_row_number = p.source_row_number)
    AND NOT EXISTS (SELECT 1 FROM staging.six_cell_read_error_rows() e
                     WHERE e.batch_id = p.batch_id AND e.sheet = 'marketplace_skus' AND e.source_row_number = c.listing_source_row_number);
END $$;
COMMENT ON FUNCTION staging.fc_planning_operational(text, text, text) IS
  'CANDIDATE (0033, lane KD): the operational planning entry. A-D4 must be 4B_COMPATIBLE (staging.six_d4_4b_compat), else SIX_OPTION_4B_INCOMPATIBLE; OPEN (NULL) -> 0 rows; a row with a read-ERROR decisive cell is dropped. ROWS, NOT QUANTITIES (FC-A in fc/src/reconcile.ts).';

CREATE OR REPLACE VIEW staging.v_fc_planning_new_active AS
SELECT p.*
FROM staging.six_option_selection s1
JOIN staging.six_option_selection s4 ON s4.decision_id = 'A-D4'
JOIN staging.six_option_selection s5 ON s5.decision_id = 'A-D5'
CROSS JOIN LATERAL staging.fc_planning_operational(s1.selected_option, s4.selected_option, s5.selected_option) p
WHERE s1.decision_id = 'A-D1';

-- ---------------------------------------------------------------------------------------------------------------------------
-- T1: RC-5 reading of the listing condition per D1 option (the 0007 D1 views stay as history).
-- ---------------------------------------------------------------------------------------------------------------------------
CREATE FUNCTION staging.listing_condition_rc5(p_d1 text)
RETURNS TABLE (batch_id text, source_row_number integer, marketplace_sku_id text, src_inventory_condition text, cand_inventory_condition text,
               condition_status text, effective_condition text, listing_marker text, reason text, d1_option text)
LANGUAGE plpgsql STABLE AS $$
#variable_conflict use_column
BEGIN
  IF p_d1 IS NULL OR p_d1 NOT IN ('RETAIN', 'NORMALIZE') THEN
    PERFORM audit.km_raise('SIX_OPTION_NOT_PLANNABLE', 'A-D1 ' || coalesce(p_d1, '(OPEN)'));
  END IF;
  RETURN QUERY
  WITH hdr AS (
    SELECT ib.batch_id AS b,
           count(h.column_index) FILTER (WHERE h.sheet = 'marketplace_skus' AND h.header_text = 'inventory_condition') AS n_cond
    FROM raw.import_batch ib
    LEFT JOIN raw.header_column h ON h.header_snapshot_id = ib.header_snapshot_id
    GROUP BY ib.batch_id
  ),
  m AS (
    SELECT l._batch_id AS b, l._source_row_number AS rn, l.marketplace_sku_id AS id, l.inventory_condition AS raw_c,
           CASE p_d1 WHEN 'RETAIN' THEN l.inventory_condition ELSE NULLIF(upper(btrim(l.inventory_condition)), '') END AS cand,
           hdr.n_cond
    FROM staging.land_marketplace_skus l
    JOIN hdr ON hdr.b = l._batch_id
  ),
  d AS (
    SELECT m.*,
      CASE WHEN m.n_cond = 0 THEN 'UNKNOWN:LISTING_CONDITION_COLUMN_MISSING'
           WHEN m.n_cond > 1 THEN 'UNKNOWN:LISTING_CONDITION_COLUMN_DUPLICATED'
           WHEN staging.km_is_missing(m.cand) THEN 'RESOLVED:NEW:RC5'
           WHEN staging.km_js_trim(m.cand) IN ('NEW', 'LIKE_NEW') THEN 'RESOLVED:' || staging.km_js_trim(m.cand) || ':'
           ELSE 'INVALID:LISTING_CONDITION_INVALID' END AS dec
    FROM m
  )
  SELECT d.b, d.rn, d.id, d.raw_c, d.cand,
         split_part(d.dec, ':', 1),
         CASE WHEN d.dec LIKE 'RESOLVED:%' THEN split_part(d.dec, ':', 2) END,
         CASE WHEN d.dec = 'RESOLVED:NEW:RC5' THEN 'RC5_LISTING_BLANK_DEFAULT' END,
         CASE WHEN d.dec NOT LIKE 'RESOLVED:%' THEN split_part(d.dec, ':', 2) END,
         p_d1
  FROM d;
END $$;
COMMENT ON FUNCTION staging.listing_condition_rc5(text) IS
  'CANDIDATE (0033, lane KD): RC-5 effective condition of every landed listing row under an A-D1 option (RETAIN = raw, NORMALIZE = 0007 upper(btrim()) copy): ECMAScript blank -> NEW + RC5_LISTING_BLANK_DEFAULT; trimmed case-sensitive NEW / LIKE_NEW; else INVALID; missing / duplicated column -> UNKNOWN. Same reading as staging.fc_condition_4b uses for bound rows. Read only; selects nothing.';

COMMENT ON VIEW staging.v_six_d1_retain IS
  'HISTORY / COMPARISON (0007; labelled by 0033): derived_effective_condition is the pre-RC-5 reading (blank -> UNSTATED_PENDING_MR08; only NULL / empty count as blank). No planning object reads this view. RC-5 reading: staging.listing_condition_rc5(''RETAIN'').';
COMMENT ON VIEW staging.v_six_d1_normalize IS
  'HISTORY / COMPARISON (0007; labelled by 0033): derived_effective_condition is the pre-RC-5 reading (blank -> UNSTATED_PENDING_MR08). No planning object reads this view. RC-5 reading: staging.listing_condition_rc5(''NORMALIZE'').';
COMMENT ON VIEW staging.v_fc_planning_new_cand_d1retain_d4derive_d5retain IS
  'HISTORY / COMPARISON (0033): A-D4 DERIVE_FROM_LISTING is 4B-incompatible (INCOMPATIBLE_HISTORY_ONLY); operational planning refuses it.';
COMMENT ON VIEW staging.v_fc_planning_new_cand_d1retain_d4derive_d5normalize IS
  'HISTORY / COMPARISON (0033): A-D4 DERIVE_FROM_LISTING is 4B-incompatible (INCOMPATIBLE_HISTORY_ONLY); operational planning refuses it.';
COMMENT ON VIEW staging.v_fc_planning_new_cand_d1retain_d4derive_d5derive IS
  'HISTORY / COMPARISON (0033): A-D4 DERIVE_FROM_LISTING is 4B-incompatible (INCOMPATIBLE_HISTORY_ONLY); operational planning refuses it.';
COMMENT ON VIEW staging.v_fc_planning_new_active IS
  'Active planning set (0007; re-pointed by 0033): follows the selection table through staging.fc_planning_operational. 0 rows while D1 / D4 / D5 is OPEN; raises SIX_OPTION_4B_INCOMPATIBLE while A-D4 holds a 4B-incompatible value kept from before 0033.';
