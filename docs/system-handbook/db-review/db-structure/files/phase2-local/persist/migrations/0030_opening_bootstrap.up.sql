-- 0030_opening_bootstrap.up.sql  (lane E2, round i, 2026-12-19; applies AFTER 0001..0029)
-- CANDIDATE, local only, synthetic data only. Spec: outputs/phase2-h-progress-review-20261219/CLAUDE-NEXT.md section E,
-- second bullet: a pool that was SERVER_ACTIVE before 0027 has no opening and is refused (WRITER_AUTHORITY_OPENING_MISSING).
-- This adds a candidate BOOTSTRAP CONTRACT for exactly that case. Nothing is back-filled by this migration: it only adds the
-- contract; every bootstrap is a separate, explicitly approved call.
--
-- Contract of ship_writer.opening_bootstrap(request jsonb) (all fields required, strict keys, no defaults):
--   explicit source          source_kind = 'GRANT_VERIFIED_READING': the reading the 0024 transition check verified on the
--                            pool's CURRENT grant (pool_writer_transitions.evidence->'verified'), named by snapshot id,
--                            source digest and bridged quantity. No other source exists; a grant without a verified
--                            reading is refused (SOURCE_UNKNOWN).
--   opening on hand          = that bridged quantity, stated by the caller and compared. Never a default, never 0 unless the
--                            verified reading said 0, never recomputed from shipments (OPENING_MISMATCH otherwise).
--   legacy reservations      raw / ledger legacy reserved stated; must equal the freeze values of the registry, the verified
--                            reading AND the current reading (LEGACY_MISMATCH / LEGACY_MOVED).
--   open Server reservations stated; must equal ship_writer.server_open_qty and the pool's reserved_qty.
--   consumption watermark    wm_pool_version = pool_version_before of the first Server consumption of this grant (or the
--                            current pool version when there is none), the count and sum of the consumptions at / after
--                            it, and the current pool version / on hand (VERSION_DRIFT). The watermark must separate the
--                            consumptions by the grant time (WATERMARK_NOT_AT_GRANT). Then the books are CHECKED, never
--                            computed: pool on_hand = opening - consumptions since the watermark (BOOKS_UNEXPLAINED).
--   external reading         the current GS reading must be explainable against the grant reading: unchanged, or dropped by
--                            exactly a prefix of those consumptions (a GS projection). Anything else is refused
--                            (EXTERNAL_UNEXPLAINED); a reading that is not OK is refused (SOURCE_UNKNOWN).
--   approval evidence        prepared_by and approver_id are different synthetic principals; the approver must hold a
--                            synthetic grant in ship_writer.bootstrap_approvers for exactly the pool's company + warehouse
--                            (the table is EMPTY after this migration: default deny, real roles are undefined);
--                            approval_ref 'SYN-...'.
--   idempotency              request_id; the same request replays the stored receipt, a different body under the same id is
--                            refused (REQUEST_ID_REUSED). Advisory lock per request id; pool row lock, then the registry row
--                            (0024 lock order).
-- Result: one ship_writer.opening_bootstraps row (the evidence) and one ship_writer.authority_openings row with the new
-- basis BOOTSTRAP_APPROVED, linked by bootstrap_id, for the grant's transition_seq. The pool, the registry, the
-- transitions, the GS source rows and every ship.* row are NOT changed. From then on the 0027 ledger applies unchanged.
--
-- What it changes in 0027's ship_writer.authority_openings (restored by the down):
--   + column bootstrap_id (FK, unique), + CHECK ck_ship_writer_opening_bootstrap, basis CHECK widened by 'BOOTSTRAP_APPROVED',
--   + BEFORE INSERT trigger tg_ship_writer_openings_a0_bootstrap_guard (a BOOTSTRAP_APPROVED row must match its record).
-- Down: 0030_opening_bootstrap.down.sql (SET km.allow_drop_opening_bootstrap = 'SYN_DISPOSABLE_ONLY' when history exists).

-- ---------------------------------------------------------------------------------------------------------------
-- 1. strict request readers (shared with 0031)
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ship_writer.req_text(p jsonb, k text, code text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  IF p IS NULL OR NOT (p ? k) OR jsonb_typeof(p -> k) IS DISTINCT FROM 'string' OR btrim(p ->> k) = '' THEN
    PERFORM audit.km_raise(code, 'field ' || k || ' must be a non-empty string');
  END IF;
  RETURN p ->> k;
END $$;
CREATE OR REPLACE FUNCTION ship_writer.req_int(p jsonb, k text, code text) RETURNS bigint LANGUAGE plpgsql AS $$
BEGIN
  IF p IS NULL OR NOT (p ? k) OR jsonb_typeof(p -> k) IS DISTINCT FROM 'number' OR (p ->> k) !~ '^-?[0-9]{1,15}$' THEN
    PERFORM audit.km_raise(code, 'field ' || k || ' must be an integer');
  END IF;
  RETURN (p ->> k)::bigint;
END $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 2. synthetic approvers (default deny: empty)
-- ---------------------------------------------------------------------------------------------------------------
CREATE TABLE ship_writer.bootstrap_approvers (
  approver_id          text        NOT NULL CHECK (approver_id ~ '^SYN-[A-Za-z0-9._:-]{1,120}$'),
  stock_owner_company  text        NOT NULL CHECK (btrim(stock_owner_company) <> ''),
  warehouse_id         text        NOT NULL CHECK (btrim(warehouse_id) <> ''),
  candidate_status     text        NOT NULL DEFAULT 'CANDIDATE_NOT_LIVE' CHECK (candidate_status = 'CANDIDATE_NOT_LIVE'),
  sys_origin           text        NOT NULL CHECK (sys_origin = 'SYNTHETIC_TEST'),
  created_at           timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (approver_id, stock_owner_company, warehouse_id)
);
COMMENT ON TABLE ship_writer.bootstrap_approvers IS 'CANDIDATE synthetic grant: who may approve an opening bootstrap for one company + warehouse. EMPTY after the migration = every bootstrap is refused (real roles are undefined; Owner policy). Not a role model and not RBAC. [NO_SOURCE_MAP: runtime system table, synthetic principals only; no sheet source.]';
CREATE TRIGGER tg_ship_writer_bootstrap_approvers_append_only BEFORE UPDATE OR DELETE ON ship_writer.bootstrap_approvers
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_ship_writer_bootstrap_approvers_no_truncate BEFORE TRUNCATE ON ship_writer.bootstrap_approvers
  FOR EACH STATEMENT EXECUTE FUNCTION audit.km_append_only();

-- ---------------------------------------------------------------------------------------------------------------
-- 3. bootstrap records (the evidence; one per grant)
-- ---------------------------------------------------------------------------------------------------------------
CREATE TABLE ship_writer.opening_bootstraps (
  bootstrap_id               bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id                 text        NOT NULL UNIQUE CHECK (request_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'),
  request_digest             text        NOT NULL CHECK (request_digest ~ '^[0-9a-f]{32}$'),
  transition_seq             bigint      NOT NULL UNIQUE REFERENCES ship_writer.pool_writer_transitions (transition_seq),
  warehouse_id               text        NOT NULL CHECK (btrim(warehouse_id) <> ''),
  sku                        text        NOT NULL CHECK (btrim(sku) <> ''),
  stock_pool_id              text        NOT NULL CHECK (btrim(stock_pool_id) <> ''),
  stock_owner_company        text        NOT NULL CHECK (btrim(stock_owner_company) <> ''),
  stock_domain               text        NOT NULL CHECK (stock_domain IN ('FACTORY', 'OVERSEAS')),
  writer_epoch               bigint      NOT NULL CHECK (writer_epoch >= 1),
  registry_version           bigint      NOT NULL CHECK (registry_version >= 1),
  source_kind                text        NOT NULL CHECK (source_kind = 'GRANT_VERIFIED_READING'),
  source_stock_snapshot_id   text        NOT NULL,
  source_digest              text        NOT NULL,
  source_raw_stock_qty       text        NOT NULL,
  source_bridged_qty         bigint      NOT NULL CHECK (source_bridged_qty >= 0),
  legacy_raw_reserved_qty    text        NOT NULL,
  legacy_ledger_reserved_qty bigint      NOT NULL,
  server_open_reserved       bigint      NOT NULL CHECK (server_open_reserved >= 0),
  wm_pool_version            bigint      NOT NULL CHECK (wm_pool_version >= 1),
  wm_consumed_n              bigint      NOT NULL CHECK (wm_consumed_n >= 0),     -- Server consumptions AT / AFTER the watermark
  wm_consumed_qty            bigint      NOT NULL CHECK (wm_consumed_qty >= 0),
  pool_version_at            bigint      NOT NULL CHECK (pool_version_at >= wm_pool_version),
  pool_on_hand_at            bigint      NOT NULL CHECK (pool_on_hand_at >= 0),
  opening_on_hand            bigint      NOT NULL CHECK (opening_on_hand >= 0),
  external_class             text        NOT NULL CHECK (external_class IN ('UNCHANGED_SINCE_GRANT', 'SERVER_PROJECTED')),
  external_stock_snapshot_id text        NOT NULL,
  external_raw_stock_qty     text        NOT NULL,
  prepared_by                text        NOT NULL CHECK (prepared_by ~ '^SYN-[A-Za-z0-9._:-]{1,120}$'),
  approver_id                text        NOT NULL CHECK (approver_id ~ '^SYN-[A-Za-z0-9._:-]{1,120}$'),
  approval_ref               text        NOT NULL CHECK (approval_ref ~ '^SYN-[A-Za-z0-9._:-]{1,120}$'),
  reason                     text        NOT NULL CHECK (btrim(reason) <> '' AND length(reason) <= 200),
  receipt                    jsonb       NOT NULL,
  candidate_status           text        NOT NULL DEFAULT 'CANDIDATE_NOT_LIVE' CHECK (candidate_status = 'CANDIDATE_NOT_LIVE'),
  sys_origin                 text        NOT NULL DEFAULT 'SYNTHETIC_TEST' CHECK (sys_origin = 'SYNTHETIC_TEST'),
  created_at                 timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT uq_ship_writer_bootstrap_epoch UNIQUE (warehouse_id, sku, writer_epoch),
  CONSTRAINT ck_ship_writer_bootstrap_sod CHECK (approver_id <> prepared_by),
  CONSTRAINT ck_ship_writer_bootstrap_books CHECK (opening_on_hand = source_bridged_qty AND pool_on_hand_at = opening_on_hand - wm_consumed_qty)
);
COMMENT ON TABLE ship_writer.opening_bootstraps IS 'CANDIDATE approved opening bootstrap of a SERVER_ACTIVE grant made before 0027 (no opening): the explicit source (the grant''s verified reading), legacy and open Server reservations, the consumption watermark, the checked books, the external reading class and the approval. Append-only; written only by ship_writer.opening_bootstrap. NOT Live (CANDIDATE_NOT_LIVE, synthetic only). [NO_SOURCE_MAP: runtime system table; no sheet source.]';
CREATE TRIGGER tg_ship_writer_bootstraps_append_only BEFORE UPDATE OR DELETE ON ship_writer.opening_bootstraps
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_ship_writer_bootstraps_no_truncate BEFORE TRUNCATE ON ship_writer.opening_bootstraps
  FOR EACH STATEMENT EXECUTE FUNCTION audit.km_append_only();

-- ---------------------------------------------------------------------------------------------------------------
-- 4. openings: a third basis, tied to its bootstrap record
-- ---------------------------------------------------------------------------------------------------------------
ALTER TABLE ship_writer.authority_openings ADD COLUMN bootstrap_id bigint REFERENCES ship_writer.opening_bootstraps (bootstrap_id);
ALTER TABLE ship_writer.authority_openings ADD CONSTRAINT uq_ship_writer_opening_bootstrap UNIQUE (bootstrap_id);
ALTER TABLE ship_writer.authority_openings DROP CONSTRAINT authority_openings_opening_basis_check;
ALTER TABLE ship_writer.authority_openings ADD CONSTRAINT authority_openings_opening_basis_check
  CHECK (opening_basis IN ('FREEZE_BRIDGED', 'SERVER_LEDGER_CARRY', 'BOOTSTRAP_APPROVED'));
ALTER TABLE ship_writer.authority_openings ADD CONSTRAINT ck_ship_writer_opening_bootstrap
  CHECK ((opening_basis = 'BOOTSTRAP_APPROVED') = (bootstrap_id IS NOT NULL) AND (opening_basis <> 'BOOTSTRAP_APPROVED' OR opening_on_hand = ref_bridged_qty));
COMMENT ON COLUMN ship_writer.authority_openings.bootstrap_id IS 'lane E2 0030: set only for opening_basis BOOTSTRAP_APPROVED (an approved bootstrap of a pre-0027 grant). For those rows opening_on_hand / ref_* are the grant''s verified reading, wm_pool_version is the bootstrap watermark, wm_consumed_* count the consumptions BEFORE it and wm_reserved_* / wm_released_* are the totals at the bootstrap.';

CREATE OR REPLACE FUNCTION ship_writer.authority_opening_bootstrap_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE b ship_writer.opening_bootstraps%ROWTYPE;
BEGIN
  IF NEW.opening_basis IS DISTINCT FROM 'BOOTSTRAP_APPROVED' THEN RETURN NEW; END IF;
  SELECT * INTO b FROM ship_writer.opening_bootstraps WHERE bootstrap_id = NEW.bootstrap_id;
  IF NOT FOUND OR b.stock_pool_id <> NEW.stock_pool_id OR b.writer_epoch <> NEW.writer_epoch OR b.transition_seq <> NEW.transition_seq
     OR b.opening_on_hand <> NEW.opening_on_hand OR b.wm_pool_version <> NEW.wm_pool_version OR b.source_stock_snapshot_id <> NEW.ref_stock_snapshot_id
     OR b.warehouse_id <> NEW.warehouse_id OR b.sku <> NEW.sku THEN
    PERFORM audit.km_raise('OPENING_BOOTSTRAP_RECORD_MISMATCH', NEW.stock_pool_id || ' bootstrap ' || coalesce(NEW.bootstrap_id::text, 'NULL'));
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tg_ship_writer_openings_a0_bootstrap_guard BEFORE INSERT ON ship_writer.authority_openings
  FOR EACH ROW EXECUTE FUNCTION ship_writer.authority_opening_bootstrap_guard();

-- ---------------------------------------------------------------------------------------------------------------
-- 5. the bootstrap command
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ship_writer.opening_bootstrap(p jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  keys constant text[] := ARRAY['request_id', 'stock_pool_id', 'warehouse_id', 'sku', 'stock_owner_company', 'expected_writer_epoch', 'expected_registry_version',
    'source_kind', 'source_stock_snapshot_id', 'source_digest', 'source_bridged_qty', 'legacy_raw_reserved_qty', 'legacy_ledger_reserved_qty',
    'server_open_reserved', 'wm_pool_version', 'wm_consumed_n', 'wm_consumed_qty', 'pool_version', 'pool_on_hand', 'opening_on_hand',
    'prepared_by', 'approver_id', 'approval_ref', 'reason'];
  inv constant text := 'OPENING_BOOTSTRAP_REQUEST_INVALID';
  extra text; rid text; dig text; prev ship_writer.opening_bootstraps%ROWTYPE;
  pool_id text; wh text; sk text; co text; e_epoch bigint; e_ver bigint; s_kind text; s_snap text; s_dig text; s_br bigint;
  l_raw text; l_led bigint; open_st bigint; wm bigint; wm_n bigint; wm_q bigint; pv bigint; poh bigint; ooh bigint;
  prep text; appr text; aref text; why text; key text;
  pl ship.stock_pools%ROWTYPE; w ship_writer.pool_writers%ROWTYPE; g ship_writer.pool_writer_transitions%ROWTYPE;
  v jsonb; rd jsonb; s_open bigint; con_n bigint; con_q bigint; nsep bigint; d bigint; hit bigint; ext text;
  pre_n bigint; pre_q bigint; mw jsonb; rc jsonb; b_id bigint; o_id bigint;
BEGIN
  IF p IS NULL OR jsonb_typeof(p) IS DISTINCT FROM 'object' THEN PERFORM audit.km_raise(inv, 'request is not a JSON object'); END IF;
  SELECT string_agg(k, ',' ORDER BY k) INTO extra FROM jsonb_object_keys(p) AS k WHERE NOT (k = ANY (keys));
  IF extra IS NOT NULL THEN PERFORM audit.km_raise(inv, 'unknown keys ' || extra); END IF;
  rid := ship_writer.req_text(p, 'request_id', inv);
  IF rid !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$' THEN PERFORM audit.km_raise(inv, 'request_id format'); END IF;
  pool_id := ship_writer.req_text(p, 'stock_pool_id', inv); wh := ship_writer.req_text(p, 'warehouse_id', inv);
  sk := ship_writer.req_text(p, 'sku', inv); co := ship_writer.req_text(p, 'stock_owner_company', inv);
  e_epoch := ship_writer.req_int(p, 'expected_writer_epoch', inv); e_ver := ship_writer.req_int(p, 'expected_registry_version', inv);
  s_kind := ship_writer.req_text(p, 'source_kind', inv); s_snap := ship_writer.req_text(p, 'source_stock_snapshot_id', inv);
  s_dig := ship_writer.req_text(p, 'source_digest', inv); s_br := ship_writer.req_int(p, 'source_bridged_qty', inv);
  l_raw := ship_writer.req_text(p, 'legacy_raw_reserved_qty', inv); l_led := ship_writer.req_int(p, 'legacy_ledger_reserved_qty', inv);
  open_st := ship_writer.req_int(p, 'server_open_reserved', inv);
  wm := ship_writer.req_int(p, 'wm_pool_version', inv); wm_n := ship_writer.req_int(p, 'wm_consumed_n', inv); wm_q := ship_writer.req_int(p, 'wm_consumed_qty', inv);
  pv := ship_writer.req_int(p, 'pool_version', inv); poh := ship_writer.req_int(p, 'pool_on_hand', inv); ooh := ship_writer.req_int(p, 'opening_on_hand', inv);
  prep := ship_writer.req_text(p, 'prepared_by', inv); appr := ship_writer.req_text(p, 'approver_id', inv);
  aref := ship_writer.req_text(p, 'approval_ref', 'OPENING_BOOTSTRAP_APPROVAL_REF_REQUIRED'); why := ship_writer.req_text(p, 'reason', inv);
  IF prep !~ '^SYN-[A-Za-z0-9._:-]{1,120}$' OR appr !~ '^SYN-[A-Za-z0-9._:-]{1,120}$' THEN PERFORM audit.km_raise(inv, 'synthetic principals only'); END IF;
  IF aref !~ '^SYN-[A-Za-z0-9._:-]{1,120}$' THEN PERFORM audit.km_raise('OPENING_BOOTSTRAP_APPROVAL_REF_REQUIRED', 'approval_ref must be SYN-'); END IF;
  IF length(why) > 200 THEN PERFORM audit.km_raise(inv, 'reason too long'); END IF;
  dig := md5(p::text);
  key := wh || '|' || sk;

  -- idempotency: one request id = one body, ever
  PERFORM pg_advisory_xact_lock(hashtextextended('km.opening_bootstrap|' || rid, 0));
  SELECT * INTO prev FROM ship_writer.opening_bootstraps WHERE request_id = rid;
  IF FOUND THEN
    IF prev.request_digest <> dig THEN PERFORM audit.km_raise('OPENING_BOOTSTRAP_REQUEST_ID_REUSED', rid); END IF;
    RETURN prev.receipt || jsonb_build_object('replay', true, 'bootstrap_id', prev.bootstrap_id,
      'opening_id', (SELECT o.opening_id FROM ship_writer.authority_openings o WHERE o.bootstrap_id = prev.bootstrap_id));
  END IF;

  -- lock order: pool row, then registry row (0024)
  SELECT * INTO pl FROM ship.stock_pools WHERE stock_pool_id = pool_id FOR UPDATE;
  IF NOT FOUND THEN PERFORM audit.km_raise('OPENING_BOOTSTRAP_POOL_NOT_FOUND', pool_id); END IF;
  IF pl.warehouse_id <> wh OR pl.sku <> sk OR pl.stock_owner_company <> co THEN PERFORM audit.km_raise('OPENING_BOOTSTRAP_POOL_MISMATCH', key || ' pool ' || pool_id); END IF;
  -- approval evidence: separation of duties, then the synthetic grant for exactly this company + warehouse (default deny)
  IF appr = prep THEN PERFORM audit.km_raise('OPENING_BOOTSTRAP_SOD', appr); END IF;
  IF NOT EXISTS (SELECT 1 FROM ship_writer.bootstrap_approvers a WHERE a.approver_id = appr AND a.stock_owner_company = co AND a.warehouse_id = wh) THEN
    PERFORM audit.km_raise('OPENING_BOOTSTRAP_APPROVER_NOT_AUTHORIZED', appr || ' for ' || co || ' / ' || wh);
  END IF;
  SELECT * INTO w FROM ship_writer.pool_writers WHERE warehouse_id = wh AND sku = sk FOR SHARE;
  IF NOT FOUND THEN PERFORM audit.km_raise('OPENING_BOOTSTRAP_POOL_UNREGISTERED', key); END IF;
  IF w.stock_pool_id <> pool_id OR w.stock_owner_company <> co THEN PERFORM audit.km_raise('OPENING_BOOTSTRAP_POOL_MISMATCH', key || ' registered as ' || w.stock_pool_id); END IF;
  IF w.writer_state <> 'SERVER_ACTIVE' THEN PERFORM audit.km_raise('OPENING_BOOTSTRAP_NOT_SERVER_ACTIVE', key || ' state ' || w.writer_state); END IF;
  IF w.writer_epoch <> e_epoch OR w.row_version <> e_ver THEN
    PERFORM audit.km_raise('OPENING_BOOTSTRAP_BASIS_STALE', key || ' epoch ' || w.writer_epoch || ' version ' || w.row_version || ' stated ' || e_epoch || '/' || e_ver);
  END IF;
  IF EXISTS (SELECT 1 FROM ship_writer.authority_openings o WHERE o.stock_pool_id = pool_id AND o.writer_epoch = w.writer_epoch) THEN
    PERFORM audit.km_raise('OPENING_BOOTSTRAP_NOT_NEEDED', key || ' epoch ' || w.writer_epoch || ' already has an opening');
  END IF;

  -- explicit source: the verified reading of the CURRENT grant
  SELECT * INTO g FROM ship_writer.pool_writer_transitions t
   WHERE t.stock_pool_id = pool_id AND t.warehouse_id = wh AND t.sku = sk AND t.to_state = 'SERVER_ACTIVE' AND t.to_epoch = w.writer_epoch
   ORDER BY t.transition_seq DESC LIMIT 1;
  IF NOT FOUND THEN PERFORM audit.km_raise('OPENING_BOOTSTRAP_GRANT_NOT_FOUND', key || ' epoch ' || w.writer_epoch); END IF;
  v := g.evidence -> 'verified';
  IF v IS NULL OR v ->> 'status' IS DISTINCT FROM 'OK' OR (v ->> 'bridged_qty') IS NULL OR (v ->> 'raw_stock_qty') IS NULL THEN
    PERFORM audit.km_raise('OPENING_BOOTSTRAP_SOURCE_UNKNOWN', key || ' the grant has no verified reading');
  END IF;
  IF s_kind <> 'GRANT_VERIFIED_READING' THEN PERFORM audit.km_raise('OPENING_BOOTSTRAP_SOURCE_KIND_UNKNOWN', s_kind); END IF;
  IF s_snap IS DISTINCT FROM v ->> 'stock_snapshot_id' OR s_dig IS DISTINCT FROM v ->> 'source_digest' OR s_br IS DISTINCT FROM (v ->> 'bridged_qty')::bigint THEN
    PERFORM audit.km_raise('OPENING_BOOTSTRAP_SOURCE_MISMATCH', key || ' grant reading ' || (v ->> 'stock_snapshot_id') || ' bridged ' || (v ->> 'bridged_qty'));
  END IF;
  -- the opening IS the verified bridged quantity: never a default 0, never recomputed from shipments
  IF ooh <> s_br THEN PERFORM audit.km_raise('OPENING_BOOTSTRAP_OPENING_MISMATCH', key || ' stated ' || ooh || ' verified ' || s_br); END IF;
  -- legacy (GS) reservations: stated = registry freeze = grant reading = current reading
  IF l_raw IS DISTINCT FROM w.freeze_raw_reserved_qty OR l_led IS DISTINCT FROM w.freeze_ledger_reserved_qty
     OR l_raw IS DISTINCT FROM v ->> 'raw_reserved_qty' OR l_led IS DISTINCT FROM (v ->> 'ledger_reserved_qty')::bigint THEN
    PERFORM audit.km_raise('OPENING_BOOTSTRAP_LEGACY_MISMATCH', key || ' freeze ' || coalesce(w.freeze_raw_reserved_qty, 'NULL') || '/' || coalesce(w.freeze_ledger_reserved_qty::text, 'NULL'));
  END IF;
  rd := ship_writer.source_reading(w.stock_domain, wh, sk);
  IF rd ->> 'status' IS DISTINCT FROM 'OK' THEN PERFORM audit.km_raise('OPENING_BOOTSTRAP_SOURCE_UNKNOWN', key || ' current reading ' || rd::text); END IF;
  IF rd ->> 'raw_reserved_qty' IS DISTINCT FROM w.freeze_raw_reserved_qty OR (rd ->> 'ledger_reserved_qty')::bigint IS DISTINCT FROM w.freeze_ledger_reserved_qty THEN
    PERFORM audit.km_raise('OPENING_BOOTSTRAP_LEGACY_MOVED', key || ' now ' || (rd ->> 'raw_reserved_qty') || '/' || (rd ->> 'ledger_reserved_qty'));
  END IF;
  -- the pool as the caller saw it
  IF pl.on_hand_qty IS NULL THEN PERFORM audit.km_raise('OPENING_BOOTSTRAP_POOL_QTY_UNKNOWN', pool_id); END IF;
  IF pl.pool_version <> pv OR pl.on_hand_qty <> poh THEN
    PERFORM audit.km_raise('OPENING_BOOTSTRAP_VERSION_DRIFT', pool_id || ' now ' || pl.on_hand_qty || ' v' || pl.pool_version || ' stated ' || poh || ' v' || pv);
  END IF;
  -- open Server reservations
  s_open := ship_writer.server_open_qty(pool_id);
  IF s_open <> open_st OR pl.reserved_qty <> s_open THEN
    PERFORM audit.km_raise('OPENING_BOOTSTRAP_OPEN_RESERVATIONS_MISMATCH', pool_id || ' server open ' || s_open || ' pool reserved ' || pl.reserved_qty || ' stated ' || open_st);
  END IF;
  -- consumption watermark: stated, counted, and separating the consumptions at the grant time
  IF wm < 1 OR wm > pl.pool_version THEN PERFORM audit.km_raise('OPENING_BOOTSTRAP_WATERMARK_INVALID', pool_id || ' wm ' || wm); END IF;
  SELECT count(*), coalesce(sum(y.qty), 0) INTO con_n, con_q FROM ship_confirm.reservation_consumptions y WHERE y.stock_pool_id = pool_id AND y.pool_version_before >= wm;
  IF con_n <> wm_n OR con_q <> wm_q THEN
    PERFORM audit.km_raise('OPENING_BOOTSTRAP_WATERMARK_MISMATCH', pool_id || ' after wm ' || con_n || ' / ' || con_q || ' stated ' || wm_n || ' / ' || wm_q);
  END IF;
  SELECT count(*) INTO nsep FROM ship_confirm.reservation_consumptions y WHERE y.stock_pool_id = pool_id
     AND ((y.pool_version_before >= wm AND y.created_at < g.created_at) OR (y.pool_version_before < wm AND y.created_at >= g.created_at));
  IF nsep > 0 THEN PERFORM audit.km_raise('OPENING_BOOTSTRAP_WATERMARK_NOT_AT_GRANT', pool_id || ' ' || nsep || ' consumptions on the wrong side of the grant'); END IF;
  -- the books are CHECKED, never computed
  IF pl.on_hand_qty <> ooh - con_q THEN
    PERFORM audit.km_raise('OPENING_BOOTSTRAP_BOOKS_UNEXPLAINED', pool_id || ' on_hand ' || pl.on_hand_qty || ' <> opening ' || ooh || ' - consumed ' || con_q);
  END IF;
  -- the current external reading against the grant reading: unchanged or a GS projection of those consumptions
  d := ship.raw_int(rd ->> 'raw_stock_qty') - ship.raw_int(v ->> 'raw_stock_qty');
  IF d IS NULL THEN PERFORM audit.km_raise('OPENING_BOOTSTRAP_SOURCE_UNKNOWN', key || ' raw stock not an integer'); END IF;
  IF d = 0 THEN ext := 'UNCHANGED_SINCE_GRANT';
  ELSE
    SELECT count(*) INTO hit FROM (
      SELECT sum(y.qty) OVER (ORDER BY y.pool_version_before, y.consumption_id ROWS UNBOUNDED PRECEDING) AS cum
        FROM ship_confirm.reservation_consumptions y WHERE y.stock_pool_id = pool_id AND y.pool_version_before >= wm) z
     WHERE z.cum = -d;
    IF hit = 0 THEN PERFORM audit.km_raise('OPENING_BOOTSTRAP_EXTERNAL_UNEXPLAINED', key || ' GS delta ' || d || ' since the grant reading'); END IF;
    ext := 'SERVER_PROJECTED';
  END IF;

  SELECT count(*), coalesce(sum(y.qty), 0) INTO pre_n, pre_q FROM ship_confirm.reservation_consumptions y WHERE y.stock_pool_id = pool_id AND y.pool_version_before < wm;
  mw := ship_writer.movement_watermark(pool_id);
  rc := jsonb_build_object('outcome', 'BOOTSTRAPPED', 'reason', 'OPENING_BOOTSTRAPPED', 'replay', false, 'request_id', rid,
    'stock_pool_id', pool_id, 'warehouse_id', wh, 'sku', sk, 'writer_epoch', w.writer_epoch, 'registry_version', w.row_version,
    'grant_transition_seq', g.transition_seq, 'opening_basis', 'BOOTSTRAP_APPROVED', 'opening_on_hand', ooh, 'wm_pool_version', wm,
    'consumed_since_watermark', con_q, 'expected_on_hand', ooh - con_q, 'server_open_reserved', s_open, 'external_class', ext,
    'approver_id', appr, 'approval_ref', aref, 'candidate_status', 'CANDIDATE_NOT_LIVE');
  INSERT INTO ship_writer.opening_bootstraps (request_id, request_digest, transition_seq, warehouse_id, sku, stock_pool_id, stock_owner_company, stock_domain,
      writer_epoch, registry_version, source_kind, source_stock_snapshot_id, source_digest, source_raw_stock_qty, source_bridged_qty,
      legacy_raw_reserved_qty, legacy_ledger_reserved_qty, server_open_reserved, wm_pool_version, wm_consumed_n, wm_consumed_qty,
      pool_version_at, pool_on_hand_at, opening_on_hand, external_class, external_stock_snapshot_id, external_raw_stock_qty,
      prepared_by, approver_id, approval_ref, reason, receipt)
    VALUES (rid, dig, g.transition_seq, wh, sk, pool_id, co, w.stock_domain, w.writer_epoch, w.row_version, s_kind, s_snap, s_dig, v ->> 'raw_stock_qty', s_br,
      l_raw, l_led, s_open, wm, con_n, con_q, pl.pool_version, pl.on_hand_qty, ooh, ext, rd ->> 'stock_snapshot_id', rd ->> 'raw_stock_qty',
      prep, appr, aref, why, rc)
    RETURNING bootstrap_id INTO b_id;
  INSERT INTO ship_writer.authority_openings (transition_seq, warehouse_id, sku, stock_pool_id, stock_owner_company, stock_domain, writer_epoch, registry_version,
      opening_basis, opening_on_hand, opening_reserved, wm_pool_version, wm_reserved_n, wm_reserved_qty, wm_released_n, wm_released_qty, wm_consumed_n, wm_consumed_qty,
      ref_stock_snapshot_id, ref_snapshot_version, ref_source_digest, ref_raw_stock_qty, ref_raw_reserved_qty, ref_ledger_reserved_qty, ref_bridged_qty, bootstrap_id)
    VALUES (g.transition_seq, wh, sk, pool_id, co, w.stock_domain, w.writer_epoch, w.row_version,
      'BOOTSTRAP_APPROVED', ooh, 0, wm, (mw ->> 'reserved_n')::bigint, (mw ->> 'reserved_qty')::bigint, (mw ->> 'released_n')::bigint, (mw ->> 'released_qty')::bigint,
      pre_n, pre_q, v ->> 'stock_snapshot_id', (v ->> 'snapshot_version')::bigint, v ->> 'source_digest', v ->> 'raw_stock_qty', v ->> 'raw_reserved_qty',
      (v ->> 'ledger_reserved_qty')::bigint, (v ->> 'bridged_qty')::bigint, b_id)
    RETURNING opening_id INTO o_id;
  RETURN rc || jsonb_build_object('bootstrap_id', b_id, 'opening_id', o_id);
END $$;
