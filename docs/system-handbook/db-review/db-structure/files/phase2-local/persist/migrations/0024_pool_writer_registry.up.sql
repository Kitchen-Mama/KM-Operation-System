-- 0024_pool_writer_registry.up.sql  (lane B, round g, 2026-12-18; applies AFTER 0001..0023)
-- CANDIDATE, local only, synthetic data only. Owner RW-C (doc 22 D-U20, OWNER-DECISIONS.md 2026-12-18T11:49:55Z):
--   pool = warehouse record + main SKU; at any time each pool has exactly ONE reservation writer, GS or Server, never both.
--   Only the direction is approved. NO cutover is executed by this migration or by any test. Date, order, legacy
--   reservation reconciliation, in-flight GS drafts, anomalous reservations and rollback each need a separate named
--   approval. An engineering candidate is never registered as the Live formal writer (every row here is
--   candidate_status = 'CANDIDATE_NOT_LIVE' and sys_origin = 'SYNTHETIC_TEST'; approval references must be 'SYN-...').
--
-- What it adds (new schema ship_writer only; schema ship keeps agent C's 12 tables / 6 functions; no column is added to
-- an existing table, no constraint is weakened, no row is rewritten):
--   1. ship_writer.pool_writers             current writer state per pool key (warehouse_id, sku): state, writer_epoch,
--                                           row_version, freeze reading. Written ONLY together with a transition row.
--   2. ship_writer.pool_writer_transitions  append-only history; every insert is validated (state matrix, expected
--                                           version / epoch, pool / company identity, books, source reading).
--   3. ship_writer.enforcement_modes        append-only mode history: REGISTERED_ONLY (local back-compat: a pool with
--                                           no registry row keeps today's behaviour) or ENFORCE_ALL (an unregistered pool
--                                           is refused). The up inserts REGISTERED_ONLY so the existing suites
--                                           (P8 / P9 / P14 / P16) keep working. PRODUCTION / any cutover MUST use ENFORCE_ALL.
--   4. ship_writer.gs_legacy_write_intents  CANDIDATE routing record of a GS legacy draft write (acquire / release /
--                                           consume) for a pool: accepted only while GS is that pool's writer and the
--                                           claimed epoch is current. It moves no stock. GS itself is outside this repo.
--   5. DB guards on the Server reservation write path (no change to ship/** TS):
--        tg_ship_stock_reservations_a0_writer_gate   BEFORE INSERT ON ship.stock_reservations
--        tg_ship_cancel_releases_a0_writer_gate      BEFORE INSERT ON ship_cancel.reservation_releases
--      ("a0" sorts before the 0014/0017 "apply" triggers, so the writer refusal is the first error.)
--
-- States (all CANDIDATE engineering states; none grants a business privilege):
--   GS_ACTIVE         GS is the writer. Server reserve / release refused.
--   PREPARE           precheck in progress; GS is still the writer.
--   FROZEN            no writer (the GS-side freeze is a separate named manual step outside this repo).
--   SERVER_ACTIVE     the Server is the writer; legacy GS reservations must not move (checked at every reservation).
--   ROLLBACK_PENDING  rollback started from SERVER_ACTIVE; no writer. Only possible while Server open reservations = 0.
-- Allowed: GS_ACTIVE->PREPARE, PREPARE->GS_ACTIVE, PREPARE->FROZEN, FROZEN->GS_ACTIVE, FROZEN->SERVER_ACTIVE,
--          SERVER_ACTIVE->ROLLBACK_PENDING, ROLLBACK_PENDING->GS_ACTIVE, ROLLBACK_PENDING->SERVER_ACTIVE.
-- writer_epoch +1 on every entry into GS_ACTIVE or SERVER_ACTIVE (a new writer grant); row_version +1 on every transition.
-- Pool base is NOT switched: a SERVER_ACTIVE pool keeps the 0017 bridged base (net of legacy). Opening at physical is a
-- reconciliation candidate (writer/src/reconcile.ts), not executed here.
-- Down: 0024_pool_writer_registry.down.sql (SET km.allow_drop_writer_registry = 'SYN_DISPOSABLE_ONLY' when history exists).

CREATE SCHEMA ship_writer;

-- ---------------------------------------------------------------------------------------------------------------
-- 1. enforcement mode history
-- ---------------------------------------------------------------------------------------------------------------
CREATE TABLE ship_writer.enforcement_modes (
  mode_seq          bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  mode              text        NOT NULL CHECK (mode IN ('REGISTERED_ONLY', 'ENFORCE_ALL')),
  set_by            text        NOT NULL CHECK (set_by ~ '^(SYN-[A-Za-z0-9._:-]{1,120}|MIGRATION_0024)$'),
  reason            text        NOT NULL CHECK (btrim(reason) <> '' AND length(reason) <= 200),
  candidate_status  text        NOT NULL DEFAULT 'CANDIDATE_NOT_LIVE' CHECK (candidate_status = 'CANDIDATE_NOT_LIVE'),
  set_at            timestamptz NOT NULL DEFAULT clock_timestamp()
);
COMMENT ON TABLE ship_writer.enforcement_modes IS 'CANDIDATE writer-gate mode history (append-only; latest row wins). REGISTERED_ONLY = local back-compat (unregistered pool keeps pre-0024 behaviour); ENFORCE_ALL = every pool needs a registry row (required for any production / cutover use). [NO_SOURCE_MAP: runtime system table written only by ship_writer.set_mode / the 0024 migration; no sheet source.]';
CREATE TRIGGER tg_ship_writer_modes_append_only BEFORE UPDATE OR DELETE ON ship_writer.enforcement_modes
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_ship_writer_modes_no_truncate BEFORE TRUNCATE ON ship_writer.enforcement_modes
  FOR EACH STATEMENT EXECUTE FUNCTION audit.km_append_only();

-- the current mode; no row at all = ENFORCE_ALL (fail closed)
CREATE OR REPLACE FUNCTION ship_writer.current_mode() RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce((SELECT mode FROM ship_writer.enforcement_modes ORDER BY mode_seq DESC LIMIT 1), 'ENFORCE_ALL')
$$;

-- ENFORCE_ALL is refused while an unregistered pool still holds Server open reservations: they could then never be released
-- (the release gate refuses an unregistered pool under ENFORCE_ALL, and registration needs Server open reservations = 0).
CREATE OR REPLACE FUNCTION ship_writer.set_mode(p_mode text, p_actor text, p_reason text) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE s bigint; stranded text;
BEGIN
  IF p_mode = 'ENFORCE_ALL' THEN
    SELECT string_agg(p.stock_pool_id, ',' ORDER BY p.stock_pool_id) INTO stranded FROM ship.stock_pools p
     WHERE NOT EXISTS (SELECT 1 FROM ship_writer.pool_writers w WHERE w.warehouse_id = p.warehouse_id AND w.sku = p.sku)
       AND ship_writer.server_open_qty(p.stock_pool_id) > 0;
    IF stranded IS NOT NULL THEN PERFORM audit.km_raise('WRITER_MODE_STRANDS_RESERVATIONS', stranded); END IF;
  END IF;
  INSERT INTO ship_writer.enforcement_modes (mode, set_by, reason) VALUES (p_mode, p_actor, p_reason) RETURNING mode_seq INTO s;
  RETURN s;
END $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 2. registry + append-only transition history
-- ---------------------------------------------------------------------------------------------------------------
CREATE TABLE ship_writer.pool_writer_transitions (
  transition_seq        bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id            text        NOT NULL UNIQUE CHECK (request_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'),
  request_digest        text        NOT NULL CHECK (request_digest ~ '^[0-9a-f]{32}$'),
  action                text        NOT NULL CHECK (action IN ('REGISTER', 'TRANSITION')),
  warehouse_id          text        NOT NULL CHECK (btrim(warehouse_id) <> ''),
  sku                   text        NOT NULL CHECK (btrim(sku) <> ''),
  stock_pool_id         text        NOT NULL CHECK (btrim(stock_pool_id) <> ''),
  stock_owner_company   text        NOT NULL CHECK (btrim(stock_owner_company) <> ''),
  from_state            text        CHECK (from_state IS NULL OR from_state IN ('GS_ACTIVE', 'PREPARE', 'FROZEN', 'SERVER_ACTIVE', 'ROLLBACK_PENDING')),
  to_state              text        NOT NULL CHECK (to_state IN ('GS_ACTIVE', 'PREPARE', 'FROZEN', 'SERVER_ACTIVE', 'ROLLBACK_PENDING')),
  from_version          bigint,
  to_version            bigint      NOT NULL CHECK (to_version >= 1),
  from_epoch            bigint,
  to_epoch              bigint      NOT NULL CHECK (to_epoch >= 1),
  actor_id              text        NOT NULL CHECK (actor_id ~ '^SYN-[A-Za-z0-9._:-]{1,120}$'),     -- synthetic principals only
  reason                text        NOT NULL CHECK (btrim(reason) <> '' AND length(reason) <= 200),
  approval_ref          text        CONSTRAINT ck_ship_writer_transition_approval_synthetic CHECK (approval_ref IS NULL OR approval_ref ~ '^SYN-[A-Za-z0-9._:-]{1,120}$'),
  evidence              jsonb       NOT NULL DEFAULT '{}'::jsonb,
  server_open_reserved  bigint      NOT NULL DEFAULT 0 CHECK (server_open_reserved >= 0),   -- set by the check trigger
  candidate_status      text        NOT NULL DEFAULT 'CANDIDATE_NOT_LIVE' CHECK (candidate_status = 'CANDIDATE_NOT_LIVE'),
  created_at            timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT ck_ship_writer_transition_shape CHECK (
    (action = 'REGISTER' AND from_state IS NULL AND from_version IS NULL AND from_epoch IS NULL AND to_state = 'GS_ACTIVE' AND to_version = 1 AND to_epoch = 1)
    OR (action = 'TRANSITION' AND from_state IS NOT NULL AND from_version IS NOT NULL AND from_epoch IS NOT NULL))
);
CREATE INDEX ix_ship_writer_transitions_pool ON ship_writer.pool_writer_transitions (warehouse_id, sku, transition_seq);
COMMENT ON TABLE ship_writer.pool_writer_transitions IS 'CANDIDATE append-only writer transition history per pool (RW-C / D-U20). Each insert is validated by ship_writer.transition_check(). No cutover is executed: every row is synthetic and CANDIDATE_NOT_LIVE. [NO_SOURCE_MAP: runtime system table written only by ship_writer.register_pool / ship_writer.transition; no sheet source.]';
CREATE TRIGGER tg_ship_writer_transitions_append_only BEFORE UPDATE OR DELETE ON ship_writer.pool_writer_transitions
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_ship_writer_transitions_no_truncate BEFORE TRUNCATE ON ship_writer.pool_writer_transitions
  FOR EACH STATEMENT EXECUTE FUNCTION audit.km_append_only();

CREATE TABLE ship_writer.pool_writers (
  warehouse_id                 text        NOT NULL CHECK (btrim(warehouse_id) <> ''),
  sku                          text        NOT NULL CHECK (btrim(sku) <> ''),
  stock_pool_id                text        NOT NULL UNIQUE CHECK (btrim(stock_pool_id) <> ''),
  stock_owner_company          text        NOT NULL CHECK (btrim(stock_owner_company) <> ''),
  stock_domain                 text        NOT NULL CHECK (stock_domain IN ('FACTORY', 'OVERSEAS')),
  writer_state                 text        NOT NULL CHECK (writer_state IN ('GS_ACTIVE', 'PREPARE', 'FROZEN', 'SERVER_ACTIVE', 'ROLLBACK_PENDING')),
  writer_epoch                 bigint      NOT NULL CHECK (writer_epoch >= 1),
  row_version                  bigint      NOT NULL CHECK (row_version >= 1),
  state_since                  timestamptz NOT NULL,
  frozen_at                    timestamptz,
  freeze_stock_snapshot_id     text,
  freeze_stock_source_row_id   text,
  freeze_source_digest         text,
  freeze_raw_stock_qty         text,
  freeze_raw_reserved_qty      text,
  freeze_ledger_reserved_qty   bigint,
  freeze_bridged_qty           bigint,
  candidate_status             text        NOT NULL DEFAULT 'CANDIDATE_NOT_LIVE' CHECK (candidate_status = 'CANDIDATE_NOT_LIVE'),
  sys_origin                   text        NOT NULL CHECK (sys_origin = 'SYNTHETIC_TEST'),
  PRIMARY KEY (warehouse_id, sku),
  CONSTRAINT ck_ship_writer_server_active_has_freeze CHECK (writer_state NOT IN ('SERVER_ACTIVE', 'ROLLBACK_PENDING')
    OR (freeze_stock_snapshot_id IS NOT NULL AND freeze_raw_reserved_qty IS NOT NULL AND freeze_ledger_reserved_qty IS NOT NULL))
);
COMMENT ON TABLE ship_writer.pool_writers IS 'CANDIDATE current reservation writer per pool (warehouse_id, sku) = RW-C pool key. One writer at a time: GS_ACTIVE / PREPARE -> GS, SERVER_ACTIVE -> Server, FROZEN / ROLLBACK_PENDING -> none. Rows change only together with a validated transition row. NOT a Live writer registration (CANDIDATE_NOT_LIVE, synthetic only). [NO_SOURCE_MAP: runtime system table written only by ship_writer.register_pool / ship_writer.transition; no sheet source.]';
CREATE TRIGGER tg_ship_writer_pool_writers_no_delete BEFORE DELETE ON ship_writer.pool_writers
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_ship_writer_pool_writers_no_truncate BEFORE TRUNCATE ON ship_writer.pool_writers
  FOR EACH STATEMENT EXECUTE FUNCTION audit.km_append_only();

-- ---------------------------------------------------------------------------------------------------------------
-- 3. helpers
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ship_writer.transition_allowed(f text, t text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT (f, t) IN (('GS_ACTIVE', 'PREPARE'), ('PREPARE', 'GS_ACTIVE'), ('PREPARE', 'FROZEN'), ('FROZEN', 'GS_ACTIVE'), ('FROZEN', 'SERVER_ACTIVE'),
                    ('SERVER_ACTIVE', 'ROLLBACK_PENDING'), ('ROLLBACK_PENDING', 'GS_ACTIVE'), ('ROLLBACK_PENDING', 'SERVER_ACTIVE'))
$$;
-- every transition except the precheck start / abort needs a (synthetic) named approval reference
CREATE OR REPLACE FUNCTION ship_writer.transition_needs_approval(f text, t text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT NOT ((f, t) IN (('GS_ACTIVE', 'PREPARE'), ('PREPARE', 'GS_ACTIVE')))
$$;
CREATE OR REPLACE FUNCTION ship_writer.epoch_step(t text) RETURNS bigint LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN t IN ('GS_ACTIVE', 'SERVER_ACTIVE') THEN 1::bigint ELSE 0::bigint END
$$;

-- Server open reservations of a pool: Σ reservations - Σ releases (0014 / 0020 books) - Σ consumptions (lane D 0026
-- ship_confirm.reservation_consumptions, counted only when that table exists: 0024 applies before 0026)
CREATE OR REPLACE FUNCTION ship_writer.server_open_qty(p_stock_pool_id text) RETURNS bigint LANGUAGE plpgsql STABLE AS $$
DECLARE r bigint; rel bigint; con bigint := 0;
BEGIN
  SELECT coalesce(sum(qty), 0) INTO r FROM ship.stock_reservations WHERE stock_pool_id = p_stock_pool_id;
  SELECT coalesce(sum(qty), 0) INTO rel FROM ship_cancel.reservation_releases WHERE stock_pool_id = p_stock_pool_id;
  IF to_regclass('ship_confirm.reservation_consumptions') IS NOT NULL THEN
    EXECUTE 'SELECT coalesce(sum(qty), 0) FROM ship_confirm.reservation_consumptions WHERE stock_pool_id = $1' INTO con USING p_stock_pool_id;
  END IF;
  RETURN r - rel - con;
END $$;

-- The current source reading of a pool (head of its stock kind). status OK only when the head is OK, the row exists, the
-- values are strict non-negative integers, every reserved-axis ledger row is valid and the ledger sum = stored reserved.
-- Anything else is a named non-OK status: UNKNOWN is never 0.
CREATE OR REPLACE FUNCTION ship_writer.source_reading(p_domain text, p_warehouse_id text, p_sku text) RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
DECLARE kind text; h ship.source_heads%ROWTYPE; sn ship.source_snapshots%ROWTYPE; sr ship.source_stock_rows%ROWTYPE;
        bad bigint; led bigint; cur bigint; res bigint;
BEGIN
  kind := CASE p_domain WHEN 'FACTORY' THEN 'FACTORY_STOCK' WHEN 'OVERSEAS' THEN 'OVERSEAS_STOCK' ELSE NULL END;
  IF kind IS NULL THEN RETURN jsonb_build_object('status', 'DOMAIN_UNKNOWN'); END IF;
  SELECT * INTO h FROM ship.source_heads WHERE source_kind = kind;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'NO_HEAD', 'kind', kind); END IF;
  SELECT * INTO sn FROM ship.source_snapshots WHERE snapshot_id = h.snapshot_id;
  IF sn.read_status IS DISTINCT FROM 'OK' THEN RETURN jsonb_build_object('status', 'HEAD_NOT_OK', 'kind', kind, 'stock_snapshot_id', h.snapshot_id, 'read_status', sn.read_status); END IF;
  SELECT * INTO sr FROM ship.source_stock_rows WHERE snapshot_id = h.snapshot_id AND warehouse_id = p_warehouse_id AND sku = p_sku;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'ROW_ABSENT', 'kind', kind, 'stock_snapshot_id', h.snapshot_id); END IF;
  SELECT count(*) FILTER (WHERE movement_type NOT IN ('reservation_acquire', 'reservation_release') OR ship.raw_int(raw_qty) IS NULL
                          OR (movement_type = 'reservation_acquire' AND ship.raw_int(raw_qty) <= 0) OR (movement_type = 'reservation_release' AND ship.raw_int(raw_qty) >= 0)),
         coalesce(sum(ship.raw_int(raw_qty)), 0)
    INTO bad, led FROM ship.source_stock_ledger_rows WHERE snapshot_id = h.snapshot_id AND warehouse_id = p_warehouse_id AND sku = p_sku;
  cur := ship.raw_int(sr.raw_stock_qty); res := ship.raw_int(sr.raw_reserved_qty);
  IF bad > 0 OR cur IS NULL OR res IS NULL OR cur < 0 OR res < 0 THEN
    RETURN jsonb_build_object('status', 'VALUE_UNKNOWN', 'kind', kind, 'stock_snapshot_id', h.snapshot_id, 'bad_ledger_rows', bad);
  END IF;
  IF res <> led THEN RETURN jsonb_build_object('status', 'LEDGER_MISMATCH', 'kind', kind, 'stock_snapshot_id', h.snapshot_id, 'raw_reserved_qty', sr.raw_reserved_qty, 'ledger_reserved_qty', led); END IF;
  IF kind = 'FACTORY_STOCK' AND res > cur THEN RETURN jsonb_build_object('status', 'VALUE_UNKNOWN', 'kind', kind, 'stock_snapshot_id', h.snapshot_id, 'why', 'reserved > stock'); END IF;
  RETURN jsonb_build_object('status', 'OK', 'kind', kind, 'stock_snapshot_id', sn.snapshot_id, 'snapshot_version', sn.snapshot_version, 'observed_at', sn.observed_at,
    'source_digest', sn.source_digest, 'stock_source_row_id', sr.source_row_id, 'raw_stock_qty', sr.raw_stock_qty, 'raw_reserved_qty', sr.raw_reserved_qty,
    'ledger_reserved_qty', led, 'bridged_qty', CASE WHEN kind = 'FACTORY_STOCK' THEN cur - res ELSE cur END);
END $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 4. transition validation (BEFORE INSERT on the history). Lock order everywhere: pool row, then registry row.
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ship_writer.transition_check()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p ship.stock_pools%ROWTYPE; w ship_writer.pool_writers%ROWTYPE; found_w boolean; s_open bigint; rd jsonb; ev jsonb; key text;
BEGIN
  key := NEW.warehouse_id || '|' || NEW.sku;
  SELECT * INTO p FROM ship.stock_pools WHERE warehouse_id = NEW.warehouse_id AND sku = NEW.sku FOR UPDATE;
  IF NOT FOUND THEN PERFORM audit.km_raise('WRITER_POOL_NOT_FOUND', key); END IF;
  SELECT * INTO w FROM ship_writer.pool_writers WHERE warehouse_id = NEW.warehouse_id AND sku = NEW.sku FOR UPDATE;
  found_w := FOUND;
  IF p.stock_pool_id <> NEW.stock_pool_id THEN PERFORM audit.km_raise('WRITER_POOL_MISMATCH', key || ' pool ' || p.stock_pool_id || ' <> ' || NEW.stock_pool_id); END IF;
  IF p.stock_owner_company <> NEW.stock_owner_company THEN PERFORM audit.km_raise('WRITER_COMPANY_MISMATCH', key || ' company ' || p.stock_owner_company || ' <> ' || NEW.stock_owner_company); END IF;
  s_open := ship_writer.server_open_qty(p.stock_pool_id);
  IF p.reserved_qty <> s_open THEN PERFORM audit.km_raise('WRITER_POOL_BOOKS_MISMATCH', key || ' reserved ' || p.reserved_qty || ' books ' || s_open); END IF;
  NEW.server_open_reserved := s_open;
  IF NEW.action = 'REGISTER' THEN
    IF found_w THEN PERFORM audit.km_raise('WRITER_ALREADY_REGISTERED', key || ' state ' || w.writer_state || ' epoch ' || w.writer_epoch); END IF;
    IF s_open <> 0 THEN PERFORM audit.km_raise('WRITER_REGISTER_SERVER_RESERVATIONS_OPEN', key || ' open ' || s_open); END IF;
    RETURN NEW;
  END IF;
  IF NOT found_w THEN PERFORM audit.km_raise('WRITER_POOL_UNREGISTERED', key); END IF;
  IF w.stock_pool_id <> NEW.stock_pool_id THEN PERFORM audit.km_raise('WRITER_POOL_MISMATCH', key); END IF;
  IF w.stock_owner_company <> NEW.stock_owner_company THEN PERFORM audit.km_raise('WRITER_COMPANY_MISMATCH', key); END IF;
  IF NEW.from_state IS DISTINCT FROM w.writer_state THEN
    IF NEW.to_state = w.writer_state THEN PERFORM audit.km_raise('WRITER_TRANSITION_DUPLICATE', key || ' already ' || w.writer_state || ' epoch ' || w.writer_epoch); END IF;
    PERFORM audit.km_raise('WRITER_STATE_MISMATCH', key || ' expected ' || NEW.from_state || ' current ' || w.writer_state);
  END IF;
  IF NEW.from_epoch IS DISTINCT FROM w.writer_epoch THEN PERFORM audit.km_raise('WRITER_EPOCH_STALE', key || ' expected ' || NEW.from_epoch || ' current ' || w.writer_epoch); END IF;
  IF NEW.from_version IS DISTINCT FROM w.row_version THEN PERFORM audit.km_raise('WRITER_VERSION_CONFLICT', key || ' expected ' || NEW.from_version || ' current ' || w.row_version); END IF;
  IF NOT ship_writer.transition_allowed(NEW.from_state, NEW.to_state) THEN PERFORM audit.km_raise('WRITER_TRANSITION_NOT_ALLOWED', key || ' ' || NEW.from_state || ' -> ' || NEW.to_state); END IF;
  IF NEW.to_version <> w.row_version + 1 OR NEW.to_epoch <> w.writer_epoch + ship_writer.epoch_step(NEW.to_state) THEN
    PERFORM audit.km_raise('WRITER_VERSION_NOT_DERIVED', key);
  END IF;
  IF ship_writer.transition_needs_approval(NEW.from_state, NEW.to_state) AND NEW.approval_ref IS NULL THEN
    PERFORM audit.km_raise('WRITER_APPROVAL_REF_REQUIRED', key || ' ' || NEW.from_state || ' -> ' || NEW.to_state);
  END IF;
  -- leaving the Server writer (or aborting back to GS) is clean only while the Server holds nothing in this pool
  IF NEW.to_state IN ('GS_ACTIVE', 'ROLLBACK_PENDING') AND s_open <> 0 THEN
    PERFORM audit.km_raise('WRITER_ROLLBACK_SERVER_RESERVATIONS_OPEN', key || ' open ' || s_open || ' (forward only)');
  END IF;
  IF NEW.to_state = 'SERVER_ACTIVE' THEN
    rd := ship_writer.source_reading(p.stock_domain, NEW.warehouse_id, NEW.sku);
    IF rd->>'status' <> 'OK' THEN PERFORM audit.km_raise('WRITER_SOURCE_UNKNOWN', key || ' ' || rd::text); END IF;
    ev := NEW.evidence;
    IF ev->>'stock_snapshot_id' IS DISTINCT FROM rd->>'stock_snapshot_id' OR ev->>'source_digest' IS DISTINCT FROM rd->>'source_digest'
       OR ev->>'raw_stock_qty' IS DISTINCT FROM rd->>'raw_stock_qty' OR ev->>'raw_reserved_qty' IS DISTINCT FROM rd->>'raw_reserved_qty' THEN
      PERFORM audit.km_raise('WRITER_SOURCE_DRIFT', key || ' evidence ' || ev::text || ' current ' || rd::text);
    END IF;
    IF NEW.from_state = 'FROZEN' AND (w.frozen_at IS NULL OR (rd->>'observed_at')::timestamptz <= w.frozen_at) THEN
      PERFORM audit.km_raise('WRITER_FREEZE_READING_BEFORE_FREEZE', key || ' observed ' || (rd->>'observed_at') || ' frozen ' || coalesce(w.frozen_at::text, 'NULL'));
    END IF;
    IF NEW.from_state = 'ROLLBACK_PENDING' AND ((rd->>'raw_reserved_qty') IS DISTINCT FROM w.freeze_raw_reserved_qty
       OR (rd->>'ledger_reserved_qty')::bigint IS DISTINCT FROM w.freeze_ledger_reserved_qty) THEN
      PERFORM audit.km_raise('WRITER_LEGACY_MOVED_AFTER_FREEZE', key || ' freeze ' || coalesce(w.freeze_raw_reserved_qty, 'NULL') || ' now ' || (rd->>'raw_reserved_qty'));
    END IF;
    -- R-ONCE: the pool base stays the bridged quantity (net of legacy); it must equal the freeze reading's bridged qty
    IF p.on_hand_qty IS NULL OR p.on_hand_qty <> (rd->>'bridged_qty')::bigint THEN
      PERFORM audit.km_raise('WRITER_POOL_BASE_DRIFT', key || ' pool on_hand ' || coalesce(p.on_hand_qty::text, 'NULL') || ' bridged ' || (rd->>'bridged_qty'));
    END IF;
    NEW.evidence := ev || jsonb_build_object('verified', rd);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tg_ship_writer_transitions_check BEFORE INSERT ON ship_writer.pool_writer_transitions
  FOR EACH ROW EXECUTE FUNCTION ship_writer.transition_check();

-- registry rows follow the latest validated transition of their pool exactly; freeze fields are derived, not supplied
CREATE OR REPLACE FUNCTION ship_writer.pool_writer_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE t ship_writer.pool_writer_transitions%ROWTYPE; pd text; v jsonb;
BEGIN
  SELECT * INTO t FROM ship_writer.pool_writer_transitions WHERE warehouse_id = NEW.warehouse_id AND sku = NEW.sku ORDER BY transition_seq DESC LIMIT 1;
  IF NOT FOUND OR t.to_state <> NEW.writer_state OR t.to_version <> NEW.row_version OR t.to_epoch <> NEW.writer_epoch
     OR t.stock_pool_id <> NEW.stock_pool_id OR t.stock_owner_company <> NEW.stock_owner_company THEN
    PERFORM audit.km_raise('WRITER_REGISTRY_WRITE_WITHOUT_TRANSITION', NEW.warehouse_id || '|' || NEW.sku);
  END IF;
  SELECT stock_domain INTO pd FROM ship.stock_pools WHERE stock_pool_id = NEW.stock_pool_id;
  IF pd IS DISTINCT FROM NEW.stock_domain THEN PERFORM audit.km_raise('WRITER_POOL_MISMATCH', NEW.stock_pool_id || ' domain'); END IF;
  IF TG_OP = 'INSERT' THEN
    IF t.action <> 'REGISTER' THEN PERFORM audit.km_raise('WRITER_REGISTRY_WRITE_WITHOUT_TRANSITION', NEW.warehouse_id || '|' || NEW.sku || ' insert'); END IF;
    NEW.frozen_at := NULL;
    NEW.freeze_stock_snapshot_id := NULL; NEW.freeze_stock_source_row_id := NULL; NEW.freeze_source_digest := NULL;
    NEW.freeze_raw_stock_qty := NULL; NEW.freeze_raw_reserved_qty := NULL; NEW.freeze_ledger_reserved_qty := NULL; NEW.freeze_bridged_qty := NULL;
  ELSE
    IF NEW.warehouse_id <> OLD.warehouse_id OR NEW.sku <> OLD.sku OR NEW.stock_pool_id <> OLD.stock_pool_id OR NEW.stock_owner_company <> OLD.stock_owner_company
       OR NEW.stock_domain <> OLD.stock_domain OR NEW.sys_origin <> OLD.sys_origin THEN
      PERFORM audit.km_raise('WRITER_REGISTRY_IDENTITY_IMMUTABLE', OLD.warehouse_id || '|' || OLD.sku);
    END IF;
    IF t.action <> 'TRANSITION' OR t.from_version IS DISTINCT FROM OLD.row_version OR t.from_state IS DISTINCT FROM OLD.writer_state OR t.from_epoch IS DISTINCT FROM OLD.writer_epoch THEN
      PERFORM audit.km_raise('WRITER_REGISTRY_WRITE_WITHOUT_TRANSITION', OLD.warehouse_id || '|' || OLD.sku || ' v' || OLD.row_version);
    END IF;
    NEW.frozen_at := CASE WHEN t.to_state = 'FROZEN' THEN t.created_at ELSE OLD.frozen_at END;
    IF t.to_state = 'SERVER_ACTIVE' AND t.from_state = 'FROZEN' THEN
      v := t.evidence->'verified';
      NEW.freeze_stock_snapshot_id := v->>'stock_snapshot_id'; NEW.freeze_stock_source_row_id := v->>'stock_source_row_id'; NEW.freeze_source_digest := v->>'source_digest';
      NEW.freeze_raw_stock_qty := v->>'raw_stock_qty'; NEW.freeze_raw_reserved_qty := v->>'raw_reserved_qty';
      NEW.freeze_ledger_reserved_qty := (v->>'ledger_reserved_qty')::bigint; NEW.freeze_bridged_qty := (v->>'bridged_qty')::bigint;
    ELSE
      NEW.freeze_stock_snapshot_id := OLD.freeze_stock_snapshot_id; NEW.freeze_stock_source_row_id := OLD.freeze_stock_source_row_id; NEW.freeze_source_digest := OLD.freeze_source_digest;
      NEW.freeze_raw_stock_qty := OLD.freeze_raw_stock_qty; NEW.freeze_raw_reserved_qty := OLD.freeze_raw_reserved_qty;
      NEW.freeze_ledger_reserved_qty := OLD.freeze_ledger_reserved_qty; NEW.freeze_bridged_qty := OLD.freeze_bridged_qty;
    END IF;
  END IF;
  NEW.state_since := t.created_at;
  RETURN NEW;
END $$;
CREATE TRIGGER tg_ship_writer_pool_writers_guard BEFORE INSERT OR UPDATE ON ship_writer.pool_writers
  FOR EACH ROW EXECUTE FUNCTION ship_writer.pool_writer_guard();

-- ---------------------------------------------------------------------------------------------------------------
-- 5. commands (one call = part of the caller's transaction). Replay: same request_id + same parameters -> REPLAY with the
--    recorded result and no change; same request_id + different parameters -> WRITER_REQUEST_ID_REUSED. A refused call
--    raises (the caller's transaction rolls back) and leaves no row.
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ship_writer.result_of(t ship_writer.pool_writer_transitions, outcome text) RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object('outcome', outcome, 'request_id', t.request_id, 'transition_seq', t.transition_seq, 'action', t.action, 'warehouse_id', t.warehouse_id,
    'sku', t.sku, 'stock_pool_id', t.stock_pool_id, 'stock_owner_company', t.stock_owner_company, 'from_state', t.from_state, 'to_state', t.to_state,
    'from_version', t.from_version, 'to_version', t.to_version, 'from_epoch', t.from_epoch, 'to_epoch', t.to_epoch, 'server_open_reserved', t.server_open_reserved,
    'candidate_status', t.candidate_status)
$$;

CREATE OR REPLACE FUNCTION ship_writer.register_pool(p_request_id text, p_warehouse_id text, p_sku text, p_company text, p_actor text, p_reason text)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE dg text; t ship_writer.pool_writer_transitions%ROWTYPE; p ship.stock_pools%ROWTYPE;
BEGIN
  dg := md5(jsonb_build_array('REGISTER', p_warehouse_id, p_sku, p_company, p_actor, p_reason)::text);
  SELECT * INTO t FROM ship_writer.pool_writer_transitions WHERE request_id = p_request_id;
  IF FOUND THEN
    IF t.request_digest = dg THEN RETURN ship_writer.result_of(t, 'REPLAY'); END IF;
    PERFORM audit.km_raise('WRITER_REQUEST_ID_REUSED', p_request_id);
  END IF;
  SELECT * INTO p FROM ship.stock_pools WHERE warehouse_id = p_warehouse_id AND sku = p_sku;
  IF NOT FOUND THEN PERFORM audit.km_raise('WRITER_POOL_NOT_FOUND', coalesce(p_warehouse_id, 'NULL') || '|' || coalesce(p_sku, 'NULL')); END IF;
  INSERT INTO ship_writer.pool_writer_transitions (request_id, request_digest, action, warehouse_id, sku, stock_pool_id, stock_owner_company,
      from_state, to_state, from_version, to_version, from_epoch, to_epoch, actor_id, reason)
    VALUES (p_request_id, dg, 'REGISTER', p_warehouse_id, p_sku, p.stock_pool_id, p_company, NULL, 'GS_ACTIVE', NULL, 1, NULL, 1, p_actor, p_reason)
    RETURNING * INTO t;
  INSERT INTO ship_writer.pool_writers (warehouse_id, sku, stock_pool_id, stock_owner_company, stock_domain, writer_state, writer_epoch, row_version, state_since, sys_origin)
    VALUES (p_warehouse_id, p_sku, p.stock_pool_id, p_company, p.stock_domain, 'GS_ACTIVE', 1, 1, t.created_at, 'SYNTHETIC_TEST');
  RETURN ship_writer.result_of(t, 'APPLIED');
END $$;

CREATE OR REPLACE FUNCTION ship_writer.transition(p_request_id text, p_warehouse_id text, p_sku text, p_stock_pool_id text, p_company text,
    p_from_state text, p_to_state text, p_expected_version bigint, p_expected_epoch bigint, p_actor text, p_reason text, p_approval_ref text, p_evidence jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE dg text; t ship_writer.pool_writer_transitions%ROWTYPE;
BEGIN
  dg := md5(jsonb_build_array('TRANSITION', p_warehouse_id, p_sku, p_stock_pool_id, p_company, p_from_state, p_to_state, p_expected_version, p_expected_epoch,
            p_actor, p_reason, p_approval_ref, coalesce(p_evidence, '{}'::jsonb))::text);
  SELECT * INTO t FROM ship_writer.pool_writer_transitions WHERE request_id = p_request_id;
  IF FOUND THEN
    IF t.request_digest = dg THEN RETURN ship_writer.result_of(t, 'REPLAY'); END IF;
    PERFORM audit.km_raise('WRITER_REQUEST_ID_REUSED', p_request_id);
  END IF;
  IF p_expected_version IS NULL OR p_expected_epoch IS NULL OR p_from_state IS NULL THEN PERFORM audit.km_raise('WRITER_EXPECTATION_REQUIRED', p_request_id); END IF;
  INSERT INTO ship_writer.pool_writer_transitions (request_id, request_digest, action, warehouse_id, sku, stock_pool_id, stock_owner_company,
      from_state, to_state, from_version, to_version, from_epoch, to_epoch, actor_id, reason, approval_ref, evidence)
    VALUES (p_request_id, dg, 'TRANSITION', p_warehouse_id, p_sku, p_stock_pool_id, p_company, p_from_state, p_to_state,
            p_expected_version, p_expected_version + 1, p_expected_epoch, p_expected_epoch + ship_writer.epoch_step(p_to_state),
            p_actor, p_reason, p_approval_ref, coalesce(p_evidence, '{}'::jsonb))
    RETURNING * INTO t;
  UPDATE ship_writer.pool_writers SET writer_state = t.to_state, writer_epoch = t.to_epoch, row_version = t.to_version
   WHERE warehouse_id = p_warehouse_id AND sku = p_sku;
  RETURN ship_writer.result_of(t, 'APPLIED');
END $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 6. the Server write gate (reserve / release). Returns the basis; raises a WRITER_* code otherwise.
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ship_writer.assert_server_writer(p_action text, p_stock_pool_id text, p_warehouse_id text, p_sku text, p_company text)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE w ship_writer.pool_writers%ROWTYPE; rd jsonb; key text;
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
  IF p_action = 'RESERVE' THEN
    -- legacy (GS) reservations must not have moved since the freeze reading (drift class D1); unknown source = refused
    rd := ship_writer.source_reading(w.stock_domain, p_warehouse_id, p_sku);
    IF rd->>'status' <> 'OK' THEN PERFORM audit.km_raise('WRITER_SOURCE_UNKNOWN', key || ' ' || rd::text); END IF;
    IF (rd->>'raw_reserved_qty') IS DISTINCT FROM w.freeze_raw_reserved_qty OR (rd->>'ledger_reserved_qty')::bigint IS DISTINCT FROM w.freeze_ledger_reserved_qty THEN
      PERFORM audit.km_raise('WRITER_LEGACY_MOVED_AFTER_FREEZE', key || ' freeze ' || w.freeze_raw_reserved_qty || '/' || w.freeze_ledger_reserved_qty
        || ' now ' || (rd->>'raw_reserved_qty') || '/' || (rd->>'ledger_reserved_qty'));
    END IF;
  END IF;
  RETURN 'SERVER_ACTIVE epoch ' || w.writer_epoch;
END $$;

CREATE OR REPLACE FUNCTION ship_writer.reservation_writer_gate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM ship_writer.assert_server_writer('RESERVE', NEW.stock_pool_id, NEW.warehouse_id, NEW.sku, NEW.stock_owner_company);
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION ship_writer.release_writer_gate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM ship_writer.assert_server_writer('RELEASE', NEW.stock_pool_id, NEW.warehouse_id, NEW.sku, NEW.stock_owner_company);
  RETURN NEW;
END $$;
CREATE TRIGGER tg_ship_stock_reservations_a0_writer_gate BEFORE INSERT ON ship.stock_reservations
  FOR EACH ROW EXECUTE FUNCTION ship_writer.reservation_writer_gate();
CREATE TRIGGER tg_ship_cancel_releases_a0_writer_gate BEFORE INSERT ON ship_cancel.reservation_releases
  FOR EACH ROW EXECUTE FUNCTION ship_writer.release_writer_gate();

-- ---------------------------------------------------------------------------------------------------------------
-- 7. GS legacy write routing record (CANDIDATE; moves no stock; GS is outside this repo)
-- ---------------------------------------------------------------------------------------------------------------
CREATE TABLE ship_writer.gs_legacy_write_intents (
  intent_seq            bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id            text        NOT NULL UNIQUE CHECK (request_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'),
  warehouse_id          text        NOT NULL CHECK (btrim(warehouse_id) <> ''),
  sku                   text        NOT NULL CHECK (btrim(sku) <> ''),
  stock_owner_company   text        NOT NULL CHECK (btrim(stock_owner_company) <> ''),
  legacy_owner_id       text        NOT NULL CHECK (btrim(legacy_owner_id) <> ''),          -- the GS shipment (owner) id
  movement_type         text        NOT NULL CHECK (movement_type IN ('reservation_acquire', 'reservation_release', 'reservation_consume')),
  qty                   bigint      NOT NULL CHECK (qty > 0),
  claimed_writer_epoch  bigint      NOT NULL CHECK (claimed_writer_epoch >= 0),
  gate_result           text        NOT NULL DEFAULT 'UNSET',
  writer_state_seen     text,
  writer_epoch_seen     bigint,
  candidate_status      text        NOT NULL DEFAULT 'CANDIDATE_NOT_LIVE' CHECK (candidate_status = 'CANDIDATE_NOT_LIVE'),
  sys_origin            text        NOT NULL CHECK (sys_origin = 'SYNTHETIC_TEST'),
  created_at            timestamptz NOT NULL DEFAULT clock_timestamp()
);
COMMENT ON TABLE ship_writer.gs_legacy_write_intents IS 'CANDIDATE routing record of a GS legacy draft reservation write (acquire / release / consume) for a pool. Accepted only while GS is the pool writer (GS_ACTIVE / PREPARE) with the current epoch. Moves no stock; a real GS freeze / routing is a separate named step outside this repo. [NO_SOURCE_MAP: runtime system table, synthetic routing candidate only; GS movement sheets are NOT read or migrated.]';
CREATE TRIGGER tg_ship_writer_gs_intents_append_only BEFORE UPDATE OR DELETE ON ship_writer.gs_legacy_write_intents
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_ship_writer_gs_intents_no_truncate BEFORE TRUNCATE ON ship_writer.gs_legacy_write_intents
  FOR EACH STATEMENT EXECUTE FUNCTION audit.km_append_only();

CREATE OR REPLACE FUNCTION ship_writer.gs_intent_gate()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE w ship_writer.pool_writers%ROWTYPE; key text;
BEGIN
  key := NEW.warehouse_id || '|' || NEW.sku;
  PERFORM 1 FROM ship.stock_pools WHERE warehouse_id = NEW.warehouse_id AND sku = NEW.sku FOR UPDATE;   -- lock order: pool, then registry
  SELECT * INTO w FROM ship_writer.pool_writers WHERE warehouse_id = NEW.warehouse_id AND sku = NEW.sku FOR SHARE;
  IF NOT FOUND THEN
    IF ship_writer.current_mode() = 'REGISTERED_ONLY' THEN
      NEW.gate_result := 'UNREGISTERED_LOCAL_BACKCOMPAT'; NEW.writer_state_seen := NULL; NEW.writer_epoch_seen := NULL;
      RETURN NEW;
    END IF;
    PERFORM audit.km_raise('WRITER_POOL_UNREGISTERED', key || ' mode ENFORCE_ALL');
  END IF;
  IF w.stock_owner_company <> NEW.stock_owner_company THEN PERFORM audit.km_raise('WRITER_COMPANY_MISMATCH', key || ' company ' || NEW.stock_owner_company || ' <> ' || w.stock_owner_company); END IF;
  IF w.writer_state NOT IN ('GS_ACTIVE', 'PREPARE') THEN
    PERFORM audit.km_raise('WRITER_GS_NOT_ACTIVE', key || ' state ' || w.writer_state || ' epoch ' || w.writer_epoch || ' ' || NEW.movement_type || ' by ' || NEW.legacy_owner_id);
  END IF;
  IF NEW.claimed_writer_epoch <> w.writer_epoch THEN
    PERFORM audit.km_raise('WRITER_EPOCH_STALE', key || ' claimed ' || NEW.claimed_writer_epoch || ' current ' || w.writer_epoch);
  END IF;
  NEW.gate_result := 'GS_WRITER'; NEW.writer_state_seen := w.writer_state; NEW.writer_epoch_seen := w.writer_epoch;
  RETURN NEW;
END $$;
CREATE TRIGGER tg_ship_writer_gs_intents_gate BEFORE INSERT ON ship_writer.gs_legacy_write_intents
  FOR EACH ROW EXECUTE FUNCTION ship_writer.gs_intent_gate();

-- local back-compat default (see header). Production / cutover: ship_writer.set_mode('ENFORCE_ALL', ...).
INSERT INTO ship_writer.enforcement_modes (mode, set_by, reason)
  VALUES ('REGISTERED_ONLY', 'MIGRATION_0024', 'local back-compat default: unregistered pools keep pre-0024 behaviour; production must set ENFORCE_ALL');
