-- tests/t05_six_columns.sql : six-column candidate views. Expected planning membership (fixture FC rows):
--   FC-01 BOUND/NEW listing/copy NEW            -> counted in every option set
--   FC-02 REVIEW_REQUIRED                       -> never
--   FC-03 ' review_required '                   -> never (any spelling)
--   FC-04 'bound' lower case                    -> D5 RETAIN: held; NORMALIZE / DERIVE: counted
--   FC-05 listing LIKE_NEW                      -> never in NEW planning
--   FC-06 unbound, all blank                    -> never (review set; runtime would count it as NEW)
--   FC-07 copy LIKE_NEW vs listing NEW (drift)  -> never
--   FC-08 listing ' new' (non-canonical)        -> D1 RETAIN: no; D1 NORMALIZE: yes
--   FC-09 orphan listing id                     -> never
--   FC-11 copy blank, listing NEW               -> D4 DERIVE: yes; D4 RAW: no
SELECT pg_temp.eq('T05.1 all six decisions OPEN', (SELECT count(*) FROM staging.v_six_decision_status WHERE status = 'OPEN'), 6::bigint);
SELECT pg_temp.eq('T05.2 active planning view empty while OPEN (fail-closed)', (SELECT count(*) FROM staging.v_fc_planning_new_active), 0::bigint);
SELECT pg_temp.eq('T05.3 D1=RETAIN D4=DERIVE D5=RETAIN',
  (SELECT string_agg(forecast_id, ',' ORDER BY forecast_id) FROM staging.v_fc_planning_new_cand_d1retain_d4derive_d5retain), 'SYN-FC-01,SYN-FC-11'::text);
SELECT pg_temp.eq('T05.4 D1=RETAIN D4=DERIVE D5=NORMALIZE',
  (SELECT string_agg(forecast_id, ',' ORDER BY forecast_id) FROM staging.v_fc_planning_new_cand_d1retain_d4derive_d5normalize), 'SYN-FC-01,SYN-FC-04,SYN-FC-11'::text);
SELECT pg_temp.eq('T05.5 D1=RETAIN D4=DERIVE D5=DERIVE_WITH_REVIEW_RECORD',
  (SELECT string_agg(forecast_id, ',' ORDER BY forecast_id) FROM staging.v_fc_planning_new_cand_d1retain_d4derive_d5derive), 'SYN-FC-01,SYN-FC-04,SYN-FC-11'::text);
SELECT pg_temp.eq('T05.6 D1=NORMALIZE D4=DERIVE D5=RETAIN',
  (SELECT string_agg(forecast_id, ',' ORDER BY forecast_id) FROM staging.fc_planning_new_candidate('NORMALIZE', 'DERIVE_FROM_LISTING', 'RETAIN')),
  'SYN-FC-01,SYN-FC-08,SYN-FC-11'::text);
SELECT pg_temp.eq('T05.7 D1=RETAIN D4=RAW D5=RETAIN (blank copy not defaulted to NEW)',
  (SELECT string_agg(forecast_id, ',' ORDER BY forecast_id) FROM staging.fc_planning_new_candidate('RETAIN', 'RAW_STAGING_ONLY', 'RETAIN')), 'SYN-FC-01'::text);
SELECT pg_temp.eq('T05.8 invariant: option combinations checked', (SELECT count(*) FROM staging.v_six_invariant_review_required), 12::bigint);
SELECT pg_temp.eq('T05.9 invariant: REVIEW_REQUIRED-like rows staged', (SELECT max(review_required_like_rows) FROM staging.v_six_invariant_review_required), 2::bigint);
SELECT pg_temp.eq('T05.10 invariant: 0 REVIEW_REQUIRED rows leak into any option set', (SELECT sum(leaked_into_planning) FROM staging.v_six_invariant_review_required), 0::numeric);
SELECT pg_temp.expect_error('T05.11 rejected option DERIVE_BOUND_ONLY cannot be planned',
  $$SELECT * FROM staging.fc_planning_new_candidate('RETAIN', 'DERIVE_FROM_LISTING', 'DERIVE_BOUND_ONLY')$$, 'SIX_OPTION_NOT_PLANNABLE');
SELECT pg_temp.expect_error('T05.12 rejected option cannot be selected',
  $$UPDATE staging.six_option_selection SET selected_option = 'DERIVE_BOUND_ONLY', selected_by = 'SYN-ENGINEER', selected_at = now() WHERE decision_id = 'A-D5'$$,
  'SIX_OPTION_REJECTED');
SELECT pg_temp.expect_error('T05.13 unknown option cannot be selected (FK to catalog)',
  $$UPDATE staging.six_option_selection SET selected_option = 'SYN-NOPE', selected_by = 'SYN-ENGINEER', selected_at = now() WHERE decision_id = 'A-D5'$$, '23503');
SELECT pg_temp.expect_error('T05.14 selection needs who + when',
  $$UPDATE staging.six_option_selection SET selected_option = 'RETAIN' WHERE decision_id = 'A-D5'$$, '23514');
-- review set keeps every excluded row with reasons (never dropped)
SELECT pg_temp.ok('T05.15 review set holds FC-02, FC-03, FC-04, FC-06, FC-07, FC-09',
  (SELECT array_agg(forecast_id ORDER BY forecast_id) FROM staging.v_fc_planning_review_set)
   @> ARRAY['SYN-FC-02','SYN-FC-03','SYN-FC-04','SYN-FC-06','SYN-FC-07','SYN-FC-09']);
SELECT pg_temp.ok('T05.16 unbound row reason recorded',
  (SELECT reasons LIKE '%UNBOUND_PENDING_DECISION%' FROM staging.v_fc_planning_review_set WHERE forecast_id = 'SYN-FC-06'));
-- source vs derived separation
SELECT pg_temp.ok('T05.17 D1 retain keeps verbatim source and holds non-canonical',
  (SELECT src_inventory_condition = ' new' AND cand_inventory_condition = ' new' AND hold_reason = 'NON_CANONICAL_HELD'
     FROM staging.v_six_d1_retain WHERE marketplace_sku_id = 'SYN-MS-3'));
SELECT pg_temp.ok('T05.18 D1 blank listing condition is NOT derived as NEW',
  (SELECT derived_effective_condition = 'UNSTATED_PENDING_MR08' FROM staging.v_six_d1_retain WHERE marketplace_sku_id = 'SYN-MS-4'));
SELECT pg_temp.eq('T05.19 D2 orphan listing id held', (SELECT hold_reason FROM staging.v_six_d2_retain WHERE forecast_id = 'SYN-FC-09'), 'ORPHAN_LISTING_ID_HELD'::text);
SELECT pg_temp.eq('T05.20 six source cells visible (10 FC x4 + 4 listings + 1 sku)', (SELECT count(*) FROM staging.v_six_source), 45::bigint);
SELECT pg_temp.eq('T05.21 D6 rollback-only never feeds planning',
  (SELECT string_agg(DISTINCT usage, ',') FROM staging.v_six_d6_options), 'ROLLBACK_ONLY_NOT_A_CONDITION_AUTHORITY'::text);
-- switching: select a candidate set, active view follows it
UPDATE staging.six_option_selection SET selected_option = 'RETAIN', selected_by = 'SYN-ENGINEER', selected_at = now() WHERE decision_id = 'A-D1';
UPDATE staging.six_option_selection SET selected_option = 'DERIVE_FROM_LISTING', selected_by = 'SYN-ENGINEER', selected_at = now() WHERE decision_id = 'A-D4';
SELECT pg_temp.eq('T05.22 still empty while D5 OPEN', (SELECT count(*) FROM staging.v_fc_planning_new_active), 0::bigint);
UPDATE staging.six_option_selection SET selected_option = 'NORMALIZE', selected_by = 'SYN-ENGINEER', selected_at = now() WHERE decision_id = 'A-D5';
SELECT pg_temp.eq('T05.23 active view follows selection (D5=NORMALIZE)',
  (SELECT string_agg(forecast_id, ',' ORDER BY forecast_id) FROM staging.v_fc_planning_new_active), 'SYN-FC-01,SYN-FC-04,SYN-FC-11'::text);
-- reset to OPEN (synthetic selection was only for the switch test)
UPDATE staging.six_option_selection SET selected_option = NULL, selected_by = NULL, selected_at = NULL;
SELECT pg_temp.eq('T05.24 reset to OPEN', (SELECT count(*) FROM staging.v_six_decision_status WHERE status = 'OPEN'), 6::bigint);
SELECT pg_temp.ok('T05.25 listing history table is marked UNAPPROVED_DESIGN',
  obj_description('core.marketplace_sku_listing_history_unapproved'::regclass) LIKE 'UNAPPROVED_DESIGN%');
