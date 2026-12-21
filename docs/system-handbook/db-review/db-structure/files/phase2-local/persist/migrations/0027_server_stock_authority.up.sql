-- 0027_server_stock_authority.up.sql  (lane AB, round h, 2026-12-19; applies AFTER 0001..0026)
-- CANDIDATE, local only, synthetic data only. Spec: outputs/phase2-ca-commands-review-20261218/CLAUDE-NEXT.md section A
-- ("Server-held stock authority while a pool is SERVER_ACTIVE"); review P1 "consecutive Confirm".
--
-- Defect fixed: after a Server Confirm consumed stock in a SERVER_ACTIVE pool (on_hand 10 -> 4), the next Server draft
-- on the same pool was HELD STOCK_POOL_SOURCE_DRIFT, because the 0017 bridge still demanded pool on_hand = the external
-- (GS) snapshot's bridged quantity (10), i.e. the old GS value was used as the pool base. Nothing is written back to GS.
--
-- Authority model (no cutover is executed; every row is CANDIDATE_NOT_LIVE / SYNTHETIC_TEST):
--   read authority per writer state (ship_writer.read_authority):
--     GS_ACTIVE / PREPARE / FROZEN    -> EXTERNAL_SNAPSHOT  (the pool base is the bridged external reading, 0017 rule)
--     SERVER_ACTIVE / ROLLBACK_PENDING -> SERVER_LEDGER     (the pool base is the Server ledger below)
--   Server ledger of a SERVER_ACTIVE grant (one ship_writer.authority_openings row per grant = per writer epoch):
--     expected on_hand = opening on_hand (approved at the grant: the verified freeze reading net of legacy reservations,
--                        or the carried Server ledger on a re-entry)
--                        - SHIPMENT_OUT consumptions after the opening watermark (pool_version at the grant)
--     Server reserved  = reservations - releases - consumptions (0024 server_open_qty)
--     available        = expected on_hand - Server reserved; legacy (GS) reservations stay netted out and must not move.
--   External snapshots are OBSERVATION only (ship_writer.external_observation): they never set or restore the ledger.
--     UNCHANGED_SINCE_OPENING  the reading equals the opening reference reading
--     SERVER_PROJECTED         the stock cell dropped by exactly a prefix of the Server consumptions since the opening
--                              (a GS projection of Server SHIPMENT_OUT); explained, still not a ledger input
--     LEGACY_MOVED             legacy reserved cell / ledger moved            -> refused (WRITER_LEGACY_MOVED_AFTER_FREEZE)
--     UNEXPLAINED_DELTA        any other stock change (incl. increases)       -> HELD (WRITER_EXTERNAL_DELTA_UNEXPLAINED)
--     UNKNOWN                  head / row / value not OK                      -> refused (WRITER_SOURCE_UNKNOWN)
--   Every Server write (RESERVE / CONSUME) verifies pool identity, the registry state, the grant's opening, the ledger, the
--   observation and, when the caller states it (GUC km.writer_basis), the epoch / registry version / opening it decided on.
--   RELEASE checks identity, state and basis only (a release can only lower the Server's claim).
--
-- What it adds (schema ship_writer only; schema ship keeps 12 tables / 6 functions):
--   ship_writer.authority_openings          append-only; written ONLY by the AFTER INSERT trigger on
--                                            ship_writer.pool_writer_transitions for a transition INTO SERVER_ACTIVE
--   ship_writer.read_authority / movement_watermark / server_ledger / external_observation / pool_authority (read-only)
-- What it replaces (bodies restored byte-for-byte by the down):
--   ship_writer.assert_server_writer (0024)  + opening / ledger / observation / basis checks
--   ship.stock_reservation_apply (0017)      the bridged-base drift check applies to non-SERVER_ACTIVE pools only; a
--                                            SERVER_ACTIVE pool must match its Server ledger instead
-- No backfill: a pool that was already SERVER_ACTIVE before this migration has no opening and is refused
-- (WRITER_AUTHORITY_OPENING_MISSING) until it re-enters through a validated transition.
-- Down: 0027_server_stock_authority.down.sql (SET km.allow_drop_server_authority = 'SYN_DISPOSABLE_ONLY' when history exists).

-- ---------------------------------------------------------------------------------------------------------------
-- 1. read authority per writer state
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ship_writer.read_authority(p_state text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN p_state IN ('GS_ACTIVE', 'PREPARE', 'FROZEN') THEN 'EXTERNAL_SNAPSHOT'
              WHEN p_state IN ('SERVER_ACTIVE', 'ROLLBACK_PENDING') THEN 'SERVER_LEDGER' ELSE NULL END
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- 2. openings (one per SERVER_ACTIVE grant)
-- ---------------------------------------------------------------------------------------------------------------
CREATE TABLE ship_writer.authority_openings (
  opening_id               bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  transition_seq           bigint      NOT NULL UNIQUE REFERENCES ship_writer.pool_writer_transitions (transition_seq),
  warehouse_id             text        NOT NULL CHECK (btrim(warehouse_id) <> ''),
  sku                      text        NOT NULL CHECK (btrim(sku) <> ''),
  stock_pool_id            text        NOT NULL CHECK (btrim(stock_pool_id) <> ''),
  stock_owner_company      text        NOT NULL CHECK (btrim(stock_owner_company) <> ''),
  stock_domain             text        NOT NULL CHECK (stock_domain IN ('FACTORY', 'OVERSEAS')),
  writer_epoch             bigint      NOT NULL CHECK (writer_epoch >= 1),
  registry_version         bigint      NOT NULL CHECK (registry_version >= 1),
  opening_basis            text        NOT NULL CHECK (opening_basis IN ('FREEZE_BRIDGED', 'SERVER_LEDGER_CARRY')),
  opening_on_hand          bigint      NOT NULL CHECK (opening_on_hand >= 0),
  opening_reserved         bigint      NOT NULL CHECK (opening_reserved = 0),     -- a grant starts with no Server claim
  wm_pool_version          bigint      NOT NULL CHECK (wm_pool_version >= 1),
  wm_reserved_n            bigint      NOT NULL, wm_reserved_qty  bigint NOT NULL,
  wm_released_n            bigint      NOT NULL, wm_released_qty  bigint NOT NULL,
  wm_consumed_n            bigint      NOT NULL, wm_consumed_qty  bigint NOT NULL,
  ref_stock_snapshot_id    text        NOT NULL,
  ref_snapshot_version     bigint,
  ref_source_digest        text        NOT NULL,
  ref_raw_stock_qty        text        NOT NULL,
  ref_raw_reserved_qty     text        NOT NULL,
  ref_ledger_reserved_qty  bigint      NOT NULL,
  ref_bridged_qty          bigint      NOT NULL,
  candidate_status         text        NOT NULL DEFAULT 'CANDIDATE_NOT_LIVE' CHECK (candidate_status = 'CANDIDATE_NOT_LIVE'),
  sys_origin               text        NOT NULL DEFAULT 'SYNTHETIC_TEST' CHECK (sys_origin = 'SYNTHETIC_TEST'),
  created_at               timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT uq_ship_writer_opening_epoch UNIQUE (warehouse_id, sku, writer_epoch),
  CONSTRAINT ck_ship_writer_opening_basis CHECK (opening_basis <> 'FREEZE_BRIDGED' OR opening_on_hand = ref_bridged_qty)
);
CREATE INDEX ix_ship_writer_openings_pool ON ship_writer.authority_openings (stock_pool_id, writer_epoch);
COMMENT ON TABLE ship_writer.authority_openings IS 'CANDIDATE Server stock authority opening per SERVER_ACTIVE grant (writer epoch): approved opening on_hand, movement watermark and the external reference reading. The Server ledger of the grant = opening on_hand - consumptions after the watermark; external snapshots are observation only. Written only by the transition trigger; append-only. NOT Live (CANDIDATE_NOT_LIVE, synthetic only). [NO_SOURCE_MAP: runtime system table written only by ship_writer.authority_opening_record; no sheet source.]';
CREATE TRIGGER tg_ship_writer_openings_append_only BEFORE UPDATE OR DELETE ON ship_writer.authority_openings
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_ship_writer_openings_no_truncate BEFORE TRUNCATE ON ship_writer.authority_openings
  FOR EACH STATEMENT EXECUTE FUNCTION audit.km_append_only();

-- Server movement watermark of a pool right now (pool version + counts / sums of reservations, releases, consumptions)
CREATE OR REPLACE FUNCTION ship_writer.movement_watermark(p_stock_pool_id text) RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object(
    'pool_version', (SELECT pool_version FROM ship.stock_pools WHERE stock_pool_id = p_stock_pool_id),
    'reserved_n', (SELECT count(*) FROM ship.stock_reservations WHERE stock_pool_id = p_stock_pool_id),
    'reserved_qty', (SELECT coalesce(sum(qty), 0) FROM ship.stock_reservations WHERE stock_pool_id = p_stock_pool_id),
    'released_n', (SELECT count(*) FROM ship_cancel.reservation_releases WHERE stock_pool_id = p_stock_pool_id),
    'released_qty', (SELECT coalesce(sum(qty), 0) FROM ship_cancel.reservation_releases WHERE stock_pool_id = p_stock_pool_id),
    'consumed_n', (SELECT count(*) FROM ship_confirm.reservation_consumptions WHERE stock_pool_id = p_stock_pool_id),
    'consumed_qty', (SELECT coalesce(sum(qty), 0) FROM ship_confirm.reservation_consumptions WHERE stock_pool_id = p_stock_pool_id))
$$;

-- AFTER INSERT of a transition INTO SERVER_ACTIVE: record the grant's opening from the reading the BEFORE trigger verified
-- (NEW.evidence->'verified'; not re-read) and the pool row the BEFORE trigger locked
CREATE OR REPLACE FUNCTION ship_writer.authority_opening_record()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p ship.stock_pools%ROWTYPE; v jsonb; wm jsonb; key text;
BEGIN
  key := NEW.warehouse_id || '|' || NEW.sku;
  SELECT * INTO p FROM ship.stock_pools WHERE stock_pool_id = NEW.stock_pool_id FOR UPDATE;
  IF NOT FOUND THEN PERFORM audit.km_raise('WRITER_POOL_NOT_FOUND', key); END IF;
  v := NEW.evidence->'verified';
  IF v IS NULL OR v->>'status' IS DISTINCT FROM 'OK' THEN PERFORM audit.km_raise('WRITER_SOURCE_UNKNOWN', key || ' no verified reading on the grant'); END IF;
  IF p.on_hand_qty IS NULL THEN PERFORM audit.km_raise('WRITER_SERVER_LEDGER_MISMATCH', key || ' pool on_hand UNKNOWN at the grant'); END IF;
  wm := ship_writer.movement_watermark(p.stock_pool_id);
  INSERT INTO ship_writer.authority_openings (transition_seq, warehouse_id, sku, stock_pool_id, stock_owner_company, stock_domain, writer_epoch, registry_version,
      opening_basis, opening_on_hand, opening_reserved, wm_pool_version, wm_reserved_n, wm_reserved_qty, wm_released_n, wm_released_qty, wm_consumed_n, wm_consumed_qty,
      ref_stock_snapshot_id, ref_snapshot_version, ref_source_digest, ref_raw_stock_qty, ref_raw_reserved_qty, ref_ledger_reserved_qty, ref_bridged_qty)
    VALUES (NEW.transition_seq, NEW.warehouse_id, NEW.sku, NEW.stock_pool_id, NEW.stock_owner_company, p.stock_domain, NEW.to_epoch, NEW.to_version,
      CASE WHEN NEW.from_state = 'FROZEN' THEN 'FREEZE_BRIDGED' ELSE 'SERVER_LEDGER_CARRY' END, p.on_hand_qty, p.reserved_qty,
      p.pool_version, (wm->>'reserved_n')::bigint, (wm->>'reserved_qty')::bigint, (wm->>'released_n')::bigint, (wm->>'released_qty')::bigint,
      (wm->>'consumed_n')::bigint, (wm->>'consumed_qty')::bigint,
      v->>'stock_snapshot_id', (v->>'snapshot_version')::bigint, v->>'source_digest', v->>'raw_stock_qty', v->>'raw_reserved_qty',
      (v->>'ledger_reserved_qty')::bigint, (v->>'bridged_qty')::bigint);
  RETURN NULL;
END $$;
CREATE TRIGGER tg_ship_writer_transitions_z_opening AFTER INSERT ON ship_writer.pool_writer_transitions
  FOR EACH ROW WHEN (NEW.to_state = 'SERVER_ACTIVE') EXECUTE FUNCTION ship_writer.authority_opening_record();

-- ---------------------------------------------------------------------------------------------------------------
-- 3. Server ledger and external observation of the CURRENT grant (registry epoch) of a pool
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ship_writer.server_ledger(p_stock_pool_id text) RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
DECLARE p ship.stock_pools%ROWTYPE; w ship_writer.pool_writers%ROWTYPE; o ship_writer.authority_openings%ROWTYPE; con bigint; s_open bigint; expected bigint;
BEGIN
  SELECT * INTO p FROM ship.stock_pools WHERE stock_pool_id = p_stock_pool_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'POOL_NOT_FOUND', 'ledger_ok', false); END IF;
  SELECT * INTO w FROM ship_writer.pool_writers WHERE stock_pool_id = p_stock_pool_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'UNREGISTERED', 'ledger_ok', false); END IF;
  SELECT * INTO o FROM ship_writer.authority_openings WHERE stock_pool_id = p_stock_pool_id AND writer_epoch = w.writer_epoch;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'NO_OPENING', 'ledger_ok', false, 'writer_epoch', w.writer_epoch); END IF;
  SELECT coalesce(sum(qty), 0) INTO con FROM ship_confirm.reservation_consumptions WHERE stock_pool_id = p_stock_pool_id AND pool_version_before >= o.wm_pool_version;
  s_open := ship_writer.server_open_qty(p_stock_pool_id);
  expected := o.opening_on_hand - con;
  RETURN jsonb_build_object('status', CASE WHEN p.on_hand_qty IS NOT DISTINCT FROM expected AND p.reserved_qty = s_open THEN 'OK' ELSE 'MISMATCH' END,
    'ledger_ok', p.on_hand_qty IS NOT DISTINCT FROM expected AND p.reserved_qty = s_open,
    'opening_id', o.opening_id, 'writer_epoch', o.writer_epoch, 'registry_version', o.registry_version, 'opening_basis', o.opening_basis,
    'opening_on_hand', o.opening_on_hand, 'consumed_since_opening', con, 'expected_on_hand', expected, 'pool_on_hand', p.on_hand_qty,
    'pool_reserved', p.reserved_qty, 'server_open', s_open, 'available', expected - s_open, 'pool_version', p.pool_version, 'wm_pool_version', o.wm_pool_version);
END $$;

-- The external (GS) reading of a pool, classified against the current grant's reference reading. Observation only.
CREATE OR REPLACE FUNCTION ship_writer.external_observation(p_stock_pool_id text) RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
DECLARE w ship_writer.pool_writers%ROWTYPE; o ship_writer.authority_openings%ROWTYPE; rd jsonb; d bigint; hit bigint;
BEGIN
  SELECT * INTO w FROM ship_writer.pool_writers WHERE stock_pool_id = p_stock_pool_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('class', 'NOT_SERVER_LEDGER', 'why', 'UNREGISTERED'); END IF;
  SELECT * INTO o FROM ship_writer.authority_openings WHERE stock_pool_id = p_stock_pool_id AND writer_epoch = w.writer_epoch;
  IF NOT FOUND THEN RETURN jsonb_build_object('class', 'NOT_SERVER_LEDGER', 'why', 'NO_OPENING', 'writer_epoch', w.writer_epoch); END IF;
  rd := ship_writer.source_reading(o.stock_domain, o.warehouse_id, o.sku);
  IF rd->>'status' <> 'OK' THEN RETURN jsonb_build_object('class', 'UNKNOWN', 'reading', rd); END IF;
  IF rd->>'raw_reserved_qty' IS DISTINCT FROM o.ref_raw_reserved_qty OR (rd->>'ledger_reserved_qty')::bigint IS DISTINCT FROM o.ref_ledger_reserved_qty THEN
    RETURN jsonb_build_object('class', 'LEGACY_MOVED', 'ref_raw_reserved_qty', o.ref_raw_reserved_qty, 'ref_ledger_reserved_qty', o.ref_ledger_reserved_qty, 'reading', rd);
  END IF;
  d := ship.raw_int(rd->>'raw_stock_qty') - ship.raw_int(o.ref_raw_stock_qty);
  IF d = 0 THEN RETURN jsonb_build_object('class', 'UNCHANGED_SINCE_OPENING', 'delta', 0, 'stock_snapshot_id', rd->>'stock_snapshot_id', 'snapshot_version', rd->'snapshot_version'); END IF;
  IF d < 0 THEN
    SELECT count(*) INTO hit FROM (
      SELECT sum(y.qty) OVER (ORDER BY y.pool_version_before, y.consumption_id ROWS UNBOUNDED PRECEDING) AS cum
        FROM ship_confirm.reservation_consumptions y WHERE y.stock_pool_id = p_stock_pool_id AND y.pool_version_before >= o.wm_pool_version) z
     WHERE z.cum = -d;
    IF hit > 0 THEN RETURN jsonb_build_object('class', 'SERVER_PROJECTED', 'delta', d, 'stock_snapshot_id', rd->>'stock_snapshot_id', 'snapshot_version', rd->'snapshot_version'); END IF;
  END IF;
  RETURN jsonb_build_object('class', 'UNEXPLAINED_DELTA', 'delta', d, 'ref_raw_stock_qty', o.ref_raw_stock_qty, 'reading', rd);
END $$;

-- one read of everything a command needs to decide under the pool lock (pure read; the caller holds the pool row lock)
CREATE OR REPLACE FUNCTION ship_writer.pool_authority(p_stock_pool_id text) RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
DECLARE w ship_writer.pool_writers%ROWTYPE; m text;
BEGIN
  m := ship_writer.current_mode();
  SELECT * INTO w FROM ship_writer.pool_writers WHERE stock_pool_id = p_stock_pool_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('stock_pool_id', p_stock_pool_id, 'registered', false, 'mode', m, 'read_authority', 'EXTERNAL_SNAPSHOT',
      'write_authority', CASE WHEN m = 'REGISTERED_ONLY' THEN 'UNREGISTERED_LOCAL_BACKCOMPAT' ELSE 'NONE' END);
  END IF;
  RETURN jsonb_build_object('stock_pool_id', p_stock_pool_id, 'registered', true, 'mode', m, 'warehouse_id', w.warehouse_id, 'sku', w.sku,
    'writer_state', w.writer_state, 'writer_epoch', w.writer_epoch, 'row_version', w.row_version,
    'read_authority', ship_writer.read_authority(w.writer_state),
    'write_authority', CASE w.writer_state WHEN 'SERVER_ACTIVE' THEN 'SERVER' WHEN 'GS_ACTIVE' THEN 'GS' WHEN 'PREPARE' THEN 'GS' ELSE 'NONE' END,
    'ledger', CASE WHEN w.writer_state IN ('SERVER_ACTIVE', 'ROLLBACK_PENDING') THEN ship_writer.server_ledger(p_stock_pool_id) ELSE NULL END,
    'external', CASE WHEN w.writer_state IN ('SERVER_ACTIVE', 'ROLLBACK_PENDING') THEN ship_writer.external_observation(p_stock_pool_id) ELSE NULL END);
END $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 4. the Server write gate, replaced (0024 body + opening / basis / ledger / observation)
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ship_writer.assert_server_writer(p_action text, p_stock_pool_id text, p_warehouse_id text, p_sku text, p_company text)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE w ship_writer.pool_writers%ROWTYPE; rd jsonb; key text; o ship_writer.authority_openings%ROWTYPE; lg jsonb; ob jsonb; b text; bj jsonb;
BEGIN
  key := coalesce(p_warehouse_id, 'NULL') || '|' || coalesce(p_sku, 'NULL');
  -- RESERVE (0014 reservations), RELEASE (0020 releases), CONSUME (lane D 0026 consumptions at Confirm): all move reserved
  IF p_action IS NULL OR p_action NOT IN ('RESERVE', 'RELEASE', 'CONSUME') THEN PERFORM audit.km_raise('WRITER_ACTION_UNKNOWN', coalesce(p_action, 'NULL')); END IF;
  PERFORM 1 FROM ship.stock_pools WHERE stock_pool_id = p_stock_pool_id FOR UPDATE;   -- lock order: pool, then registry
  SELECT * INTO w FROM ship_writer.pool_writers WHERE warehouse_id = p_warehouse_id AND sku = p_sku FOR SHARE;
  IF NOT FOUND THEN
    SELECT * INTO w FROM ship_writer.pool_writers WHERE stock_pool_id = p_stock_pool_id FOR SHARE;
    IF FOUND THEN PERFORM audit.km_raise('WRITER_POOL_MISMATCH', key || ' pool ' || p_stock_pool_id || ' registered as ' || w.warehouse_id || '|' || w.sku); END IF;
    IF ship_writer.current_mode() = 'REGISTERED_ONLY' THEN RETURN 'UNREGISTERED_LOCAL_BACKCOMPAT'; END IF;
    PERFORM audit.km_raise('WRITER_POOL_UNREGISTERED', key || ' mode ENFORCE_ALL');
  END IF;
  IF w.stock_pool_id <> p_stock_pool_id THEN PERFORM audit.km_raise('WRITER_POOL_MISMATCH', key || ' pool ' || p_stock_pool_id || ' <> ' || w.stock_pool_id); END IF;
  IF w.stock_owner_company <> p_company THEN PERFORM audit.km_raise('WRITER_COMPANY_MISMATCH', key || ' company ' || coalesce(p_company, 'NULL') || ' <> ' || w.stock_owner_company); END IF;
  IF w.writer_state <> 'SERVER_ACTIVE' THEN
    PERFORM audit.km_raise('WRITER_POOL_NOT_SERVER_ACTIVE', key || ' state ' || w.writer_state || ' epoch ' || w.writer_epoch || ' action ' || p_action);
  END IF;
  -- 0027: the grant's opening (no backfill: a grant made before 0027 has none and is refused)
  SELECT * INTO o FROM ship_writer.authority_openings WHERE stock_pool_id = p_stock_pool_id AND writer_epoch = w.writer_epoch;
  IF NOT FOUND THEN PERFORM audit.km_raise('WRITER_AUTHORITY_OPENING_MISSING', key || ' epoch ' || w.writer_epoch); END IF;
  -- 0027: the caller's decision basis (km.writer_basis = {"<pool>": {"epoch", "version", "opening_id"}}), when stated
  b := current_setting('km.writer_basis', true);
  IF b IS NOT NULL AND btrim(b) <> '' THEN
    bj := b::jsonb -> p_stock_pool_id;
    IF bj IS NOT NULL AND ((bj->>'epoch')::bigint IS DISTINCT FROM w.writer_epoch OR (bj->>'version')::bigint IS DISTINCT FROM w.row_version
                           OR (bj->>'opening_id')::bigint IS DISTINCT FROM o.opening_id) THEN
      PERFORM audit.km_raise('WRITER_AUTHORITY_BASIS_STALE', key || ' basis ' || bj::text || ' current epoch ' || w.writer_epoch || ' version ' || w.row_version || ' opening ' || o.opening_id);
    END IF;
  END IF;
  IF p_action = 'RESERVE' THEN
    -- legacy (GS) reservations must not have moved since the freeze reading (drift class D1); unknown source = refused
    rd := ship_writer.source_reading(w.stock_domain, p_warehouse_id, p_sku);
    IF rd->>'status' <> 'OK' THEN PERFORM audit.km_raise('WRITER_SOURCE_UNKNOWN', key || ' ' || rd::text); END IF;
    IF (rd->>'raw_reserved_qty') IS DISTINCT FROM w.freeze_raw_reserved_qty OR (rd->>'ledger_reserved_qty')::bigint IS DISTINCT FROM w.freeze_ledger_reserved_qty THEN
      PERFORM audit.km_raise('WRITER_LEGACY_MOVED_AFTER_FREEZE', key || ' freeze ' || w.freeze_raw_reserved_qty || '/' || w.freeze_ledger_reserved_qty
        || ' now ' || (rd->>'raw_reserved_qty') || '/' || (rd->>'ledger_reserved_qty'));
    END IF;
  END IF;
  IF p_action IN ('RESERVE', 'CONSUME') THEN
    -- 0027: the Server ledger is the authority; it must reconcile before anything more is taken from it
    lg := ship_writer.server_ledger(p_stock_pool_id);
    IF NOT coalesce((lg->>'ledger_ok')::boolean, false) THEN PERFORM audit.km_raise('WRITER_SERVER_LEDGER_MISMATCH', key || ' ' || lg::text); END IF;
    -- 0027: the external reading is observation only; a change the Server cannot explain holds the write
    ob := ship_writer.external_observation(p_stock_pool_id);
    IF ob->>'class' = 'UNKNOWN' THEN PERFORM audit.km_raise('WRITER_SOURCE_UNKNOWN', key || ' ' || ob::text); END IF;
    IF ob->>'class' = 'LEGACY_MOVED' THEN PERFORM audit.km_raise('WRITER_LEGACY_MOVED_AFTER_FREEZE', key || ' ' || ob::text); END IF;
    IF ob->>'class' NOT IN ('UNCHANGED_SINCE_OPENING', 'SERVER_PROJECTED') THEN PERFORM audit.km_raise('WRITER_EXTERNAL_DELTA_UNEXPLAINED', key || ' ' || ob::text); END IF;
  END IF;
  RETURN 'SERVER_ACTIVE epoch ' || w.writer_epoch;
END $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 5. reservation trigger, 0027 body (0017 body + Server-ledger base for SERVER_ACTIVE pools)
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ship.stock_reservation_apply()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  p ship.stock_pools%ROWTYPE;
  l ship.plan_input_lines%ROWTYPE;
  pl ship.plan_input%ROWTYPE;
  g ship.reservation_source_lineage%ROWTYPE;
  stale bigint;
  wst text;
  lg jsonb;
BEGIN
  SELECT * INTO p FROM ship.stock_pools WHERE stock_pool_id = NEW.stock_pool_id FOR UPDATE;
  IF NOT FOUND THEN PERFORM audit.km_raise('RESERVATION_POOL_NOT_FOUND', NEW.stock_pool_id); END IF;
  IF p.on_hand_qty IS NULL THEN PERFORM audit.km_raise('RESERVATION_STOCK_QTY_UNKNOWN', p.stock_pool_id); END IF;
  -- 0017: pool identity = (warehouse_id, sku); condition is not a pool fact
  IF p.warehouse_id <> NEW.warehouse_id OR p.sku <> NEW.sku
     OR p.stock_owner_company <> NEW.stock_owner_company OR p.site_id IS DISTINCT FROM NEW.site_id THEN
    PERFORM audit.km_raise('RESERVATION_POOL_IDENTITY_MISMATCH', NEW.stock_pool_id);
  END IF;
  SELECT * INTO l FROM ship.plan_input_lines WHERE shipping_plan_line_id = NEW.shipping_plan_line_id;
  SELECT * INTO pl FROM ship.plan_input WHERE shipping_plan_id = l.shipping_plan_id;
  IF l.shipping_plan_id <> NEW.shipping_plan_id OR l.sku <> NEW.sku OR l.inventory_condition <> NEW.inventory_condition
     OR pl.company <> NEW.requesting_company OR pl.source_warehouse_id IS DISTINCT FROM NEW.warehouse_id THEN
    PERFORM audit.km_raise('RESERVATION_LINEAGE_MISMATCH', NEW.shipping_plan_line_id);
  END IF;
  IF l.approved_qty IS NULL OR NEW.qty > l.approved_qty THEN
    PERFORM audit.km_raise('RESERVATION_EXCEEDS_PLAN_LINE', NEW.shipping_plan_line_id);
  END IF;
  -- 0017: a reservation needs its source lineage (eligibility, ledger and value checks ran on that insert)
  SELECT * INTO g FROM ship.reservation_source_lineage WHERE shipment_line_id = NEW.shipment_line_id;
  IF NOT FOUND THEN PERFORM audit.km_raise('RESERVATION_SOURCE_LINEAGE_MISSING', NEW.shipment_line_id); END IF;
  IF g.shipping_plan_line_id <> NEW.shipping_plan_line_id OR g.stock_pool_id <> NEW.stock_pool_id OR g.resolved_condition <> NEW.inventory_condition
     OR g.warehouse_company <> p.stock_owner_company OR g.requesting_company <> NEW.requesting_company OR g.warehouse_id <> NEW.warehouse_id
     OR g.physical_site_id IS DISTINCT FROM p.site_id OR g.command_receipt_id <> NEW.command_receipt_id THEN
    PERFORM audit.km_raise('RESERVATION_SOURCE_LINEAGE_MISMATCH', NEW.shipment_line_id);
  END IF;
  IF p.stock_domain <> (CASE WHEN g.is_factory THEN 'FACTORY' ELSE 'OVERSEAS' END) THEN
    PERFORM audit.km_raise('STOCK_DOMAIN_SOURCE_MISMATCH', NEW.stock_pool_id);
  END IF;
  -- conservation. 0027: while the Server holds the pool's authority (SERVER_ACTIVE) the base is the Server ledger (the
  -- a0 writer gate also checked the external observation); otherwise the pool holds exactly the quantity bridged from the
  -- source row the decision read (0017)
  SELECT writer_state INTO wst FROM ship_writer.pool_writers WHERE stock_pool_id = p.stock_pool_id;
  IF wst IS NOT DISTINCT FROM 'SERVER_ACTIVE' THEN
    lg := ship_writer.server_ledger(p.stock_pool_id);
    IF NOT coalesce((lg->>'ledger_ok')::boolean, false) THEN PERFORM audit.km_raise('WRITER_SERVER_LEDGER_MISMATCH', NEW.stock_pool_id || ' ' || lg::text); END IF;
  ELSE
    IF p.on_hand_qty <> g.bridged_qty THEN PERFORM audit.km_raise('STOCK_POOL_SOURCE_DRIFT', NEW.stock_pool_id); END IF;
  END IF;
  -- the decision's snapshots must still be the authoritative heads
  SELECT count(*) INTO stale FROM (VALUES (g.listing_snapshot_id), (g.warehouse_snapshot_id), (g.stock_snapshot_id)) v(id)
   WHERE NOT EXISTS (SELECT 1 FROM ship.source_heads h WHERE h.snapshot_id = v.id);
  IF stale > 0 THEN PERFORM audit.km_raise('STOCK_SOURCE_SNAPSHOT_STALE', NEW.shipment_line_id); END IF;
  -- the pool CHECK ck_ship_stock_pools_no_over_reservation refuses an over-reservation (SQLSTATE 23514)
  UPDATE ship.stock_pools SET reserved_qty = reserved_qty + NEW.qty, pool_version = pool_version + 1
   WHERE stock_pool_id = NEW.stock_pool_id;
  RETURN NEW;
END $$;
