-- 0034_planning_source_gate.up.sql  (lane LB, round l, 2026-12-21; applies AFTER 0001..0033)
-- CANDIDATE, local only, synthetic data only. Engineering SOURCE GATE in front of operational FC planning. It selects NOTHING:
-- staging.six_option_selection is not written, the six decisions (A-D1..A-D6) stay OPEN, no catalog row, no raw / landing row,
-- no old migration and no comparison function (fc_condition_4b, fc_planning_new_candidate, listing_condition_rc5) is changed.
--
-- Why (Codex review 2026-12-20 P1 "operational planning source trust"; counterexamples in ROUND/LB/DECISIVE-COLUMNS.md):
--   1. the landing views keep only the cell TEXT (0004): a decisive cell landed as PLACEHOLDER (0002 cell_kind) that looks blank
--      became a trusted blank and 4B NEW (or RC-5 NEW, or explicit NEW for a 'NEW' template text) and reached
--      staging.fc_planning_operational and staging.v_fc_planning_new_active; 0033 only dropped cell_kind ERROR in 9 columns;
--   2. a duplicated / missing decisive scope column was silently resolved by max() or read as blank;
--   3. untrusted, UNKNOWN and INVALID rows were silently absent from the operational row set: a partial set looked like a complete
--      one, and an all-held set looked like a demand of 0;
--   4. operational planning could use A-D1 NORMALIZE (a staging comparison reading) with no stored normalized listing version and
--      no approval evidence.
--
-- Objects
--   staging.six_source_cell_untrusted()          landed cells of the decisive columns whose cell_kind is not a trusted read
--                                                (trusted: BLANK, EMPTY_STRING, TEXT, NUMBER; untrusted: PLACEHOLDER, ERROR,
--                                                BOOLEAN, DATE_SERIAL). Read only.
--   staging.fc_planning_source_gate(d1)          ONE row per landed FC row (nothing dropped): the 4B reading of fc_condition_4b
--                                                plus untrusted_reasons and gate_class: NEW_TRUSTED | DECIDED_NOT_NEW (Like New)
--                                                | DECIDED_EXCLUDED (REVIEW_REQUIRED) | HELD_UNTRUSTED_SOURCE | HELD_UNKNOWN |
--                                                HELD_INVALID. Untrusted = a decisive FC cell (inventory_condition,
--                                                forecast_binding_status, marketplace_sku_id, company, country, marketplace, sku)
--                                                or, for a bound row, a decisive cell of the bound listing row (marketplace_sku_id,
--                                                inventory_condition, company, country, marketplace, sku) is not a trusted read, or
--                                                the batch header lacks / duplicates an FC scope column. 4B therefore applies
--                                                only to a trusted blank that was read successfully.
--   staging.fc_planning_operational              re-created, same signature, columns and A-D4 refusal: returns only NEW_TRUSTED
--                                                rows. It stays the PRE-GATE row set (name kept; existing callers and suites read
--                                                it); it does not say whether the set is complete and is not the operational entry.
--   staging.fc_planning_operational_status(d1,d4,d5)  one row: OPEN | REFUSED (SIX_OPTION_4B_INCOMPATIBLE,
--                                                SIX_D1_NORMALIZE_NOT_STORED, SIX_OPTION_NOT_PLANNABLE) | NO_SOURCE (no FC row
--                                                landed) | INCOMPLETE (held rows, incl. rows held by the D5 option) | INCONSISTENT
--                                                | COMPLETE, with the counts. Never raises for a refusal; read only.
--   staging.fc_planning_gate_assert(d1,d4,d5)    raises the status refusal code unless the state is COMPLETE (OPEN -> NULL options,
--                                                so the row set is empty as before).
--   staging.v_fc_planning_new_active             re-created: selection -> fc_planning_gate_assert -> fc_planning_operational. The
--                                                operational surface is fail closed: an incomplete set raises
--                                                SOURCE_GATE_INCOMPLETE with the counts; it is never returned as complete or as 0.
-- A-D1 NORMALIZE: comparison (fc_condition_4b('NORMALIZE'), listing_condition_rc5('NORMALIZE'), fc_planning_new_candidate,
-- fc_planning_operational) still answers; OPERATIONAL use is refused (SIX_D1_NORMALIZE_NOT_STORED) because this schema holds no
-- stored normalized listing version and no approval evidence. Selecting NORMALIZE stays possible (nothing is chosen here).
-- Not done here: DB roles / GRANT / REVOKE / RLS (none exist: the COMMENTs are labels, not protection); batch currency (every
-- landed batch is in scope, as in 0007); year / quantity / eligibility (fc/src TS); FC-A quantities (fc/src/reconcile.ts).
-- Down: 0034_planning_source_gate.down.sql restores the 0033 function body, active view and comments byte-for-byte and drops the rest.

DO $$
BEGIN
  IF to_regprocedure('staging.fc_planning_operational(text, text, text)') IS NULL
     OR to_regprocedure('staging.six_d4_4b_compat(text)') IS NULL
     OR to_regprocedure('staging.fc_condition_4b(text)') IS NULL
     OR to_regprocedure('staging.fc_planning_source_gate(text)') IS NOT NULL
     OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure('staging.fc_planning_operational(text, text, text)')) IS DISTINCT FROM '50524eef957dca70da23c442fc081753' THEN
    PERFORM audit.km_raise('UP_REFUSED_SOURCE_GATE_STATE', 'the 0033 operational entry is absent or drifted, or 0034 is already applied; nothing applied');
  END IF;
END $$;

CREATE FUNCTION staging.six_source_cell_untrusted()
RETURNS TABLE (batch_id text, sheet text, source_row_number integer, header_text text, cell_kind text)
LANGUAGE sql STABLE AS $$
  SELECT sc.batch_id, sc.sheet, sc.source_row_number, hc.header_text, sc.cell_kind
  FROM raw.source_cell sc
  JOIN raw.header_column hc ON hc.header_snapshot_id = sc.header_snapshot_id AND hc.sheet = sc.sheet AND hc.column_index = sc.column_index
  WHERE sc.cell_kind NOT IN ('BLANK', 'EMPTY_STRING', 'TEXT', 'NUMBER')
    AND ((sc.sheet = 'fc_regular_forecast' AND hc.header_text IN ('inventory_condition', 'forecast_binding_status', 'marketplace_sku_id', 'company', 'country', 'marketplace', 'sku'))
      OR (sc.sheet = 'marketplace_skus' AND hc.header_text IN ('marketplace_sku_id', 'inventory_condition', 'company', 'country', 'marketplace', 'sku')))
$$;
COMMENT ON FUNCTION staging.six_source_cell_untrusted() IS
  'CANDIDATE (0034, lane LB): landed cells of the 4B / RC-5 decisive columns whose cell_kind is not a trusted read (PLACEHOLDER, ERROR, BOOLEAN, DATE_SERIAL). Read only.';

CREATE FUNCTION staging.fc_planning_source_gate(p_d1 text)
RETURNS TABLE (batch_id text, source_row_number integer, forecast_id text, bound boolean, listing_source_row_number integer,
               condition_status text, effective_condition text, condition_basis text, condition_reason text,
               untrusted_reasons text, gate_class text, d1_option text)
LANGUAGE plpgsql STABLE AS $$
#variable_conflict use_column
BEGIN
  RETURN QUERY
  WITH c AS (SELECT * FROM staging.fc_condition_4b(p_d1)),
  hdr AS (
    SELECT ib.batch_id AS b,
           count(h.column_index) FILTER (WHERE h.sheet = 'fc_regular_forecast' AND h.header_text = 'company') AS n_co,
           count(h.column_index) FILTER (WHERE h.sheet = 'fc_regular_forecast' AND h.header_text = 'country') AS n_ct,
           count(h.column_index) FILTER (WHERE h.sheet = 'fc_regular_forecast' AND h.header_text = 'marketplace') AS n_mk,
           count(h.column_index) FILTER (WHERE h.sheet = 'fc_regular_forecast' AND h.header_text = 'sku') AS n_sk
    FROM raw.import_batch ib
    LEFT JOIN raw.header_column h ON h.header_snapshot_id = ib.header_snapshot_id
    GROUP BY ib.batch_id
  ),
  u AS (SELECT * FROM staging.six_source_cell_untrusted()),
  r AS (
    SELECT c.batch_id AS b, c.source_row_number AS rn, c.forecast_id AS fid, NOT staging.km_is_missing(c.src_marketplace_sku_id) AS bnd,
           c.listing_source_row_number AS lrn, c.condition_status AS cs, c.effective_condition AS ce, c.condition_basis AS cb, c.reason AS cr,
           NULLIF(concat_ws(';',
             CASE WHEN hdr.n_co = 0 THEN 'FC_SCOPE_COLUMN_MISSING:company' WHEN hdr.n_co > 1 THEN 'FC_SCOPE_COLUMN_DUPLICATED:company' END,
             CASE WHEN hdr.n_ct = 0 THEN 'FC_SCOPE_COLUMN_MISSING:country' WHEN hdr.n_ct > 1 THEN 'FC_SCOPE_COLUMN_DUPLICATED:country' END,
             CASE WHEN hdr.n_mk = 0 THEN 'FC_SCOPE_COLUMN_MISSING:marketplace' WHEN hdr.n_mk > 1 THEN 'FC_SCOPE_COLUMN_DUPLICATED:marketplace' END,
             CASE WHEN hdr.n_sk = 0 THEN 'FC_SCOPE_COLUMN_MISSING:sku' WHEN hdr.n_sk > 1 THEN 'FC_SCOPE_COLUMN_DUPLICATED:sku' END,
             (SELECT string_agg('FC_CELL_' || u.cell_kind || ':' || u.header_text, ';' ORDER BY u.header_text, u.cell_kind)
                FROM u WHERE u.batch_id = c.batch_id AND u.sheet = 'fc_regular_forecast' AND u.source_row_number = c.source_row_number),
             (SELECT string_agg('LISTING_CELL_' || u.cell_kind || ':' || u.header_text, ';' ORDER BY u.header_text, u.cell_kind)
                FROM u WHERE u.batch_id = c.batch_id AND u.sheet = 'marketplace_skus' AND u.source_row_number = c.listing_source_row_number)
           ), '') AS ur
    FROM c
    JOIN hdr ON hdr.b = c.batch_id
  )
  SELECT r.b, r.rn, r.fid, r.bnd, r.lrn, r.cs, r.ce, r.cb, r.cr, r.ur,
         CASE WHEN r.ur IS NOT NULL THEN 'HELD_UNTRUSTED_SOURCE'
              WHEN r.cs = 'UNKNOWN' THEN 'HELD_UNKNOWN'
              WHEN r.cs = 'INVALID' THEN 'HELD_INVALID'
              WHEN r.cs = 'EXCLUDED' THEN 'DECIDED_EXCLUDED'
              WHEN r.cs = 'RESOLVED' AND r.ce = 'NEW' THEN 'NEW_TRUSTED'
              WHEN r.cs = 'RESOLVED' AND r.ce = 'LIKE_NEW' THEN 'DECIDED_NOT_NEW'
              ELSE 'HELD_UNKNOWN' END,
         p_d1
  FROM r;
END $$;
COMMENT ON FUNCTION staging.fc_planning_source_gate(text) IS
  'CANDIDATE (0034, lane LB): source gate of every landed FC row (nothing dropped): the 4B reading of staging.fc_condition_4b plus untrusted_reasons (decisive cell not a trusted read, FC scope column missing / duplicated) and gate_class. 4B NEW counts only as NEW_TRUSTED (a trusted blank read successfully). HELD rows keep their reason. Read only; rows, not quantities.';

-- ---------------------------------------------------------------------------------------------------------------------------
-- fc_planning_operational: same signature, columns and A-D4 refusal as 0033; rows = NEW_TRUSTED only (a superset of the 0033
-- read-error drop). PRE-GATE row set: completeness is answered by fc_planning_operational_status, not by this function.
-- ---------------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION staging.fc_planning_operational(p_d1 text, p_d4 text, p_d5 text)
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
  JOIN staging.fc_planning_source_gate(p_d1) g ON g.batch_id = p.batch_id AND g.source_row_number = p.source_row_number
  WHERE g.gate_class = 'NEW_TRUSTED';
END $$;
COMMENT ON FUNCTION staging.fc_planning_operational(text, text, text) IS
  'CANDIDATE (0033, re-created by 0034): PRE-GATE row set (name kept for existing callers). A-D4 must be 4B_COMPATIBLE, else SIX_OPTION_4B_INCOMPATIBLE; OPEN (NULL) -> 0 rows; only NEW_TRUSTED rows of staging.fc_planning_source_gate. It does NOT say whether the set is complete and does not refuse A-D1 NORMALIZE: the operational surface is staging.v_fc_planning_new_active (fc_planning_gate_assert). A comment is not a privilege boundary. ROWS, NOT QUANTITIES (FC-A in fc/src/reconcile.ts).';

CREATE FUNCTION staging.fc_planning_operational_status(p_d1 text, p_d4 text, p_d5 text)
RETURNS TABLE (option_set text, gate_state text, refusal_code text, landed_fc_rows bigint, planned_rows bigint,
               held_untrusted_rows bigint, held_unknown_rows bigint, held_invalid_rows bigint, option_held_rows bigint,
               decided_not_new_rows bigint, decided_excluded_rows bigint, detail text)
LANGUAGE plpgsql STABLE AS $$
#variable_conflict use_column
DECLARE
  v_set text := 'D1=' || coalesce(p_d1, '(OPEN)') || ';D4=' || coalesce(p_d4, '(OPEN)') || ';D5=' || coalesce(p_d5, '(OPEN)');
  v_landed bigint; v_gate bigint; v_planned bigint; v_hu bigint; v_hk bigint; v_hi bigint; v_oh bigint; v_dn bigint; v_dx bigint; v_extra bigint;
  v_state text;
BEGIN
  IF p_d1 IS NULL OR p_d4 IS NULL OR p_d5 IS NULL THEN
    RETURN QUERY SELECT v_set, 'OPEN'::text, NULL::text, NULL::bigint, NULL::bigint, NULL::bigint, NULL::bigint, NULL::bigint, NULL::bigint, NULL::bigint, NULL::bigint,
      'a six decision is OPEN: there is no operational planning set (0 rows by design; not a demand of 0)'::text;
    RETURN;
  END IF;
  IF staging.six_d4_4b_compat(p_d4) <> '4B_COMPATIBLE' THEN
    RETURN QUERY SELECT v_set, 'REFUSED'::text, 'SIX_OPTION_4B_INCOMPATIBLE'::text, NULL::bigint, NULL::bigint, NULL::bigint, NULL::bigint, NULL::bigint, NULL::bigint, NULL::bigint, NULL::bigint,
      ('operational planning refuses A-D4 ' || p_d4 || ' (' || staging.six_d4_4b_compat(p_d4) || ')')::text;
    RETURN;
  END IF;
  IF p_d1 = 'NORMALIZE' THEN
    RETURN QUERY SELECT v_set, 'REFUSED'::text, 'SIX_D1_NORMALIZE_NOT_STORED'::text, NULL::bigint, NULL::bigint, NULL::bigint, NULL::bigint, NULL::bigint, NULL::bigint, NULL::bigint, NULL::bigint,
      'operational planning refuses A-D1 NORMALIZE: no stored normalized listing version and no approval evidence exist in this schema; comparison only: staging.fc_condition_4b / staging.listing_condition_rc5 (''NORMALIZE'')'::text;
    RETURN;
  END IF;
  IF p_d1 <> 'RETAIN' OR p_d5 NOT IN ('RETAIN', 'NORMALIZE', 'DERIVE_WITH_REVIEW_RECORD') THEN
    RETURN QUERY SELECT v_set, 'REFUSED'::text, 'SIX_OPTION_NOT_PLANNABLE'::text, NULL::bigint, NULL::bigint, NULL::bigint, NULL::bigint, NULL::bigint, NULL::bigint, NULL::bigint, NULL::bigint,
      ('not a plannable option set: ' || v_set)::text;
    RETURN;
  END IF;
  SELECT count(*) INTO v_landed FROM raw.source_row sr WHERE sr.sheet = 'fc_regular_forecast';
  IF v_landed = 0 THEN
    RETURN QUERY SELECT v_set, 'NO_SOURCE'::text, 'SOURCE_GATE_NO_FC_SOURCE'::text, 0::bigint, NULL::bigint, NULL::bigint, NULL::bigint, NULL::bigint, NULL::bigint, NULL::bigint, NULL::bigint,
      'no FC row is landed: the demand is unknown, not 0'::text;
    RETURN;
  END IF;
  WITH g AS (SELECT * FROM staging.fc_planning_source_gate(p_d1)),
       p AS (SELECT * FROM staging.fc_planning_operational(p_d1, p_d4, p_d5))
  SELECT (SELECT count(*) FROM g),
         (SELECT count(*) FROM p),
         (SELECT count(*) FROM g WHERE g.gate_class = 'HELD_UNTRUSTED_SOURCE'),
         (SELECT count(*) FROM g WHERE g.gate_class = 'HELD_UNKNOWN'),
         (SELECT count(*) FROM g WHERE g.gate_class = 'HELD_INVALID'),
         (SELECT count(*) FROM g WHERE g.gate_class = 'NEW_TRUSTED'
            AND NOT EXISTS (SELECT 1 FROM p WHERE p.batch_id = g.batch_id AND p.source_row_number = g.source_row_number)),
         (SELECT count(*) FROM g WHERE g.gate_class = 'DECIDED_NOT_NEW'),
         (SELECT count(*) FROM g WHERE g.gate_class = 'DECIDED_EXCLUDED'),
         (SELECT count(*) FROM p WHERE NOT EXISTS (SELECT 1 FROM g WHERE g.gate_class = 'NEW_TRUSTED' AND g.batch_id = p.batch_id AND g.source_row_number = p.source_row_number))
    INTO v_gate, v_planned, v_hu, v_hk, v_hi, v_oh, v_dn, v_dx, v_extra;
  v_state := CASE WHEN v_extra > 0 OR v_gate <> v_landed THEN 'INCONSISTENT'
                  WHEN v_hu + v_hk + v_hi + v_oh > 0 THEN 'INCOMPLETE'
                  ELSE 'COMPLETE' END;
  RETURN QUERY SELECT v_set, v_state,
    CASE v_state WHEN 'INCONSISTENT' THEN 'SOURCE_GATE_INCONSISTENT' WHEN 'INCOMPLETE' THEN 'SOURCE_GATE_INCOMPLETE' END::text,
    v_landed, v_planned, v_hu, v_hk, v_hi, v_oh, v_dn, v_dx,
    ('landed ' || v_landed || ', gate rows ' || v_gate || ', planned ' || v_planned || '; held: untrusted source ' || v_hu || ', unknown ' || v_hk ||
     ', invalid ' || v_hi || ', by the D5 option ' || v_oh || '; decided not NEW ' || v_dn || ', excluded ' || v_dx || ', not trusted but planned ' || v_extra ||
     '; held rows: staging.fc_planning_source_gate(''' || p_d1 || ''')')::text;
END $$;
COMMENT ON FUNCTION staging.fc_planning_operational_status(text, text, text) IS
  'CANDIDATE (0034, lane LB): completeness of the operational FC planning set for (D1, D4, D5): OPEN | REFUSED (SIX_OPTION_4B_INCOMPATIBLE, SIX_D1_NORMALIZE_NOT_STORED, SIX_OPTION_NOT_PLANNABLE) | NO_SOURCE | INCOMPLETE (held untrusted / unknown / invalid rows or rows held by the D5 option) | INCONSISTENT | COMPLETE, with row counts. Never a quantity; an incomplete set is never 0 or complete. Read only.';

CREATE FUNCTION staging.fc_planning_gate_assert(p_d1 text, p_d4 text, p_d5 text)
RETURNS TABLE (gate_d1 text, gate_d4 text, gate_d5 text, gate_state text)
LANGUAGE plpgsql STABLE AS $$
DECLARE
  s record;
BEGIN
  SELECT * INTO s FROM staging.fc_planning_operational_status(p_d1, p_d4, p_d5);
  IF s.gate_state = 'OPEN' THEN
    RETURN QUERY SELECT NULL::text, NULL::text, NULL::text, 'OPEN'::text;
    RETURN;
  END IF;
  IF s.gate_state IS DISTINCT FROM 'COMPLETE' THEN
    PERFORM audit.km_raise(coalesce(s.refusal_code, 'SOURCE_GATE_INCONSISTENT'), s.option_set || ' ' || coalesce(s.gate_state, '(none)') || ': ' || coalesce(s.detail, ''));
  END IF;
  RETURN QUERY SELECT p_d1, p_d4, p_d5, 'COMPLETE'::text;
END $$;
COMMENT ON FUNCTION staging.fc_planning_gate_assert(text, text, text) IS
  'CANDIDATE (0034, lane LB): fail-closed gate of the operational surface: raises the refusal code of staging.fc_planning_operational_status unless the set is COMPLETE; OPEN returns NULL options (empty set, as before). Read only.';

CREATE OR REPLACE VIEW staging.v_fc_planning_new_active AS
SELECT p.*
FROM staging.six_option_selection s1
JOIN staging.six_option_selection s4 ON s4.decision_id = 'A-D4'
JOIN staging.six_option_selection s5 ON s5.decision_id = 'A-D5'
CROSS JOIN LATERAL staging.fc_planning_gate_assert(s1.selected_option, s4.selected_option, s5.selected_option) g
CROSS JOIN LATERAL staging.fc_planning_operational(g.gate_d1, g.gate_d4, g.gate_d5) p
WHERE s1.decision_id = 'A-D1';
COMMENT ON VIEW staging.v_fc_planning_new_active IS
  'Active planning set (0007; re-pointed by 0033 and 0034): the OPERATIONAL surface. Follows the selection table through staging.fc_planning_gate_assert, then staging.fc_planning_operational. 0 rows while D1 / D4 / D5 is OPEN; raises SIX_OPTION_4B_INCOMPATIBLE, SIX_D1_NORMALIZE_NOT_STORED, SOURCE_GATE_NO_FC_SOURCE or SOURCE_GATE_INCOMPLETE instead of returning a partial set. Rows, not quantities.';
