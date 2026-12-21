-- tests/t00_helpers.sql : session-local assertion helpers (pg_temp). Loaded before every test file.
-- Output contract: each assertion prints NOTICE "PASS: <label>"; a failure raises "TEST FAIL: <label> ..." and
-- (with ON_ERROR_STOP=1) ends the file with a non-zero psql exit code.
SET client_min_messages = notice;

CREATE FUNCTION pg_temp.ok(p_label text, p_cond boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_cond IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'TEST FAIL: % (condition %)', p_label, coalesce(p_cond::text, 'NULL');
  END IF;
  RAISE NOTICE 'PASS: %', p_label;
END $$;

CREATE FUNCTION pg_temp.eq(p_label text, p_actual anycompatible, p_expected anycompatible) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_actual IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'TEST FAIL: % (actual %, expected %)', p_label, coalesce(p_actual::text, 'NULL'), coalesce(p_expected::text, 'NULL');
  END IF;
  RAISE NOTICE 'PASS: % (= %)', p_label, coalesce(p_actual::text, 'NULL');
END $$;

-- Runs p_sql; it MUST fail with message = p_expected or SQLSTATE = p_expected. The failed statement is rolled back
-- (sub-transaction), so expected-error checks leave no trace.
CREATE FUNCTION pg_temp.expect_error(p_label text, p_sql text, p_expected text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_state text; v_msg text;
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
    IF v_msg = p_expected OR v_state = p_expected THEN
      RAISE NOTICE 'PASS: % (refused % %)', p_label, v_state, v_msg;
      RETURN;
    END IF;
    RAISE EXCEPTION 'TEST FAIL: % (wrong error % %, expected %)', p_label, v_state, v_msg, p_expected;
  END;
  RAISE EXCEPTION 'TEST FAIL: % (statement succeeded, expected %)', p_label, p_expected;
END $$;

-- Rows affected by one statement (used for CAS: 0 rows = version conflict).
CREATE FUNCTION pg_temp.rows(p_sql text) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE n bigint;
BEGIN
  EXECUTE p_sql;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
