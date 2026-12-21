-- 0028_writer_handover_gate.up.sql  (lane AB, round h, 2026-12-19; applies AFTER 0001..0027)
-- CANDIDATE, local only, synthetic data only. Spec: outputs/phase2-ca-commands-review-20261218/CLAUDE-NEXT.md section B
-- ("handover back to GS only when reconciled"); review P1 "handover". Owner RW-C (one writer per pool) is unchanged.
--
-- Defect fixed (0024, C14): ROLLBACK_PENDING -> GS_ACTIVE was APPLIED with only Server open reservations = 0 and a non-
-- empty approval reference, while the Server ledger said 4 / 6 and the GS reading still said 10 / 10. Zeroing the Server
-- reservations is not completion, and an approval reference is not balance evidence.
--
-- Symmetric handover gate (the mirror of the FROZEN -> SERVER_ACTIVE flip, which needs an OK reading equal to the pool):
--   1. ship_writer.handover_prepare  (ROLLBACK_PENDING only; expected epoch + registry version; the grant's opening; the
--      Server ledger reconciles; Server open = 0; the external reading is explainable) records ONE packet per
--      (pool, epoch, registry version): destination balance for GS (FACTORY: stock = Server on_hand + legacy reserved,
--      reserved cell / ledger = the frozen legacy reservations; OVERSEAS: stock = Server on_hand), the movement
--      watermark, the epoch / version, and a sha256 packet digest (KM_HANDOVER_PACKET_V1, mirrored in writer/src/handover.ts).
--   2. the GS receiver applies the packet OUTSIDE this DB (here: a local fake receiver over the synthetic source tables)
--      and answers an ACK; ship_writer.handover_ack accepts it only when the registry is still at the packet's epoch /
--      version (else STALE), the digest matches, the applied values equal the destination, and the receiver's snapshot is
--      OK and shows exactly the destination for the pool. Only ACCEPTED ACKs are stored.
--   3. ROLLBACK_PENDING -> GS_ACTIVE (replaced ship_writer.transition_check) needs evidence.handover_packet_id of the
--      CURRENT epoch / version, an accepted ACK, unchanged Server books since the packet, and the CURRENT head reading equal
--      to the destination (no older than the ACK's snapshot). The approval reference stays required, separately: human
--      approval and objective reconciliation are two different checks. Anything unknown / drifted stays ROLLBACK_PENDING
--      (no writer): GS never gains write authority otherwise.
--   ROLLBACK_PENDING -> SERVER_ACTIVE (re-entry) no longer demands pool on_hand = the external bridged value (that froze
--   every pool that had shipped); it needs the Server ledger to reconcile, legacy unchanged since the freeze and an
--   explainable external reading (unchanged / Server-projected / the destination of an ACKed packet of this epoch). The
--   0027 trigger records a SERVER_LEDGER_CARRY opening for the new grant.
--   FROZEN -> SERVER_ACTIVE is unchanged (R-ONCE: pool base = bridged freeze reading).
--   ship_writer.formal_single_writer_preflight: a FORMAL single-writer claim needs ENFORCE_ALL, no unregistered pool, no
--   SERVER_ACTIVE pool without an opening or with a broken ledger. It never claims cross-system (GS) dual-write
--   prevention: no real GS freeze / routing evidence exists in this repo.
-- Down: 0028_writer_handover_gate.down.sql (SET km.allow_drop_writer_handover = 'SYN_DISPOSABLE_ONLY' when history exists).

-- ---------------------------------------------------------------------------------------------------------------
-- 1. packet digest (canonical text; writer/src/handover.ts computes the same)
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ship_writer.handover_digest(p_warehouse_id text, p_sku text, p_stock_pool_id text, p_company text, p_domain text,
    p_epoch bigint, p_version bigint, p_opening_id bigint, p_expected_on_hand bigint, p_raw_stock text, p_raw_reserved text, p_ledger_reserved bigint)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT 'sha256:' || encode(sha256(convert_to(concat_ws('|', 'KM_HANDOVER_PACKET_V1', p_warehouse_id, p_sku, p_stock_pool_id, p_company, p_domain,
    p_epoch::text, p_version::text, p_opening_id::text, p_expected_on_hand::text, p_raw_stock, p_raw_reserved, p_ledger_reserved::text), 'UTF8')), 'hex')
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- 2. packets
-- ---------------------------------------------------------------------------------------------------------------
CREATE TABLE ship_writer.handover_packets (
  packet_id                  bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id                 text        NOT NULL UNIQUE CHECK (request_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'),
  request_digest             text        NOT NULL CHECK (request_digest ~ '^[0-9a-f]{32}$'),
  warehouse_id               text        NOT NULL CHECK (btrim(warehouse_id) <> ''),
  sku                        text        NOT NULL CHECK (btrim(sku) <> ''),
  stock_pool_id              text        NOT NULL CHECK (btrim(stock_pool_id) <> ''),
  stock_owner_company        text        NOT NULL CHECK (btrim(stock_owner_company) <> ''),
  stock_domain               text        CHECK (stock_domain IN ('FACTORY', 'OVERSEAS')),
  writer_epoch               bigint      NOT NULL CHECK (writer_epoch >= 1),
  registry_version           bigint      NOT NULL CHECK (registry_version >= 1),
  opening_id                 bigint      REFERENCES ship_writer.authority_openings (opening_id),
  expected_on_hand           bigint,
  consumed_since_opening     bigint,
  server_open                bigint      CHECK (server_open = 0),
  wm_pool_version            bigint,
  wm_consumed_n              bigint,
  wm_consumed_qty            bigint,
  legacy_raw_reserved_qty    text,
  legacy_ledger_reserved_qty bigint,
  observed_snapshot_id       text,
  observed_snapshot_version  bigint,
  observed_raw_stock_qty     text,
  observation_class          text        CHECK (observation_class IN ('UNCHANGED_SINCE_OPENING', 'SERVER_PROJECTED')),
  dest_raw_stock_qty         text,
  dest_raw_reserved_qty      text,
  dest_ledger_reserved_qty   bigint,
  dest_bridged_qty           bigint,
  packet_digest              text        CHECK (packet_digest ~ '^sha256:[0-9a-f]{64}$'),
  actor_id                   text        NOT NULL CHECK (actor_id ~ '^SYN-[A-Za-z0-9._:-]{1,120}$'),
  candidate_status           text        NOT NULL DEFAULT 'CANDIDATE_NOT_LIVE' CHECK (candidate_status = 'CANDIDATE_NOT_LIVE'),
  sys_origin                 text        NOT NULL DEFAULT 'SYNTHETIC_TEST' CHECK (sys_origin = 'SYNTHETIC_TEST'),
  created_at                 timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT uq_ship_writer_packet_grant UNIQUE (stock_pool_id, writer_epoch, registry_version)
);
COMMENT ON TABLE ship_writer.handover_packets IS 'CANDIDATE handover packet Server -> GS per (pool, writer epoch, registry version) of a ROLLBACK_PENDING pool: destination balance for GS, legacy reservations, movement watermark, digest. Every derived column is computed by the insert trigger, never taken from the caller. Append-only. NOT a real GS write (no GS is reached from here). [NO_SOURCE_MAP: runtime system table written only by ship_writer.handover_prepare; no sheet source.]';
CREATE TRIGGER tg_ship_writer_packets_append_only BEFORE UPDATE OR DELETE ON ship_writer.handover_packets
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_ship_writer_packets_no_truncate BEFORE TRUNCATE ON ship_writer.handover_packets
  FOR EACH STATEMENT EXECUTE FUNCTION audit.km_append_only();

CREATE OR REPLACE FUNCTION ship_writer.handover_packet_check()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p ship.stock_pools%ROWTYPE; w ship_writer.pool_writers%ROWTYPE; o ship_writer.authority_openings%ROWTYPE; lg jsonb; ob jsonb; key text; led bigint;
BEGIN
  key := NEW.warehouse_id || '|' || NEW.sku;
  SELECT * INTO p FROM ship.stock_pools WHERE warehouse_id = NEW.warehouse_id AND sku = NEW.sku FOR UPDATE;   -- lock order: pool, then registry
  IF NOT FOUND THEN PERFORM audit.km_raise('WRITER_POOL_NOT_FOUND', key); END IF;
  SELECT * INTO w FROM ship_writer.pool_writers WHERE warehouse_id = NEW.warehouse_id AND sku = NEW.sku FOR UPDATE;
  IF NOT FOUND THEN PERFORM audit.km_raise('WRITER_POOL_UNREGISTERED', key); END IF;
  IF p.stock_pool_id <> NEW.stock_pool_id OR w.stock_pool_id <> NEW.stock_pool_id THEN PERFORM audit.km_raise('WRITER_POOL_MISMATCH', key || ' pool ' || NEW.stock_pool_id); END IF;
  IF w.stock_owner_company <> NEW.stock_owner_company THEN PERFORM audit.km_raise('WRITER_COMPANY_MISMATCH', key); END IF;
  IF w.writer_state <> 'ROLLBACK_PENDING' THEN PERFORM audit.km_raise('WRITER_HANDOVER_NOT_ROLLBACK_PENDING', key || ' state ' || w.writer_state); END IF;
  IF NEW.writer_epoch IS DISTINCT FROM w.writer_epoch THEN PERFORM audit.km_raise('WRITER_EPOCH_STALE', key || ' expected ' || NEW.writer_epoch || ' current ' || w.writer_epoch); END IF;
  IF NEW.registry_version IS DISTINCT FROM w.row_version THEN PERFORM audit.km_raise('WRITER_VERSION_CONFLICT', key || ' expected ' || NEW.registry_version || ' current ' || w.row_version); END IF;
  SELECT * INTO o FROM ship_writer.authority_openings WHERE stock_pool_id = w.stock_pool_id AND writer_epoch = w.writer_epoch;
  IF NOT FOUND THEN PERFORM audit.km_raise('WRITER_AUTHORITY_OPENING_MISSING', key || ' epoch ' || w.writer_epoch); END IF;
  IF ship_writer.server_open_qty(p.stock_pool_id) <> 0 THEN PERFORM audit.km_raise('WRITER_ROLLBACK_SERVER_RESERVATIONS_OPEN', key); END IF;
  lg := ship_writer.server_ledger(p.stock_pool_id);
  IF NOT coalesce((lg->>'ledger_ok')::boolean, false) THEN PERFORM audit.km_raise('WRITER_SERVER_LEDGER_MISMATCH', key || ' ' || lg::text); END IF;
  ob := ship_writer.external_observation(p.stock_pool_id);
  IF ob->>'class' = 'UNKNOWN' THEN PERFORM audit.km_raise('WRITER_SOURCE_UNKNOWN', key || ' ' || ob::text); END IF;
  IF ob->>'class' = 'LEGACY_MOVED' THEN PERFORM audit.km_raise('WRITER_LEGACY_MOVED_AFTER_FREEZE', key || ' ' || ob::text); END IF;
  IF ob->>'class' NOT IN ('UNCHANGED_SINCE_OPENING', 'SERVER_PROJECTED') THEN PERFORM audit.km_raise('WRITER_HANDOVER_SOURCE_CHANGED', key || ' ' || ob::text); END IF;
  -- every derived column is computed here (the caller supplies identity, expectations and the actor only)
  led := o.ref_ledger_reserved_qty;
  NEW.stock_domain := o.stock_domain; NEW.opening_id := o.opening_id;
  NEW.expected_on_hand := (lg->>'expected_on_hand')::bigint; NEW.consumed_since_opening := (lg->>'consumed_since_opening')::bigint; NEW.server_open := 0;
  NEW.wm_pool_version := p.pool_version;
  SELECT count(*), coalesce(sum(qty), 0) INTO NEW.wm_consumed_n, NEW.wm_consumed_qty FROM ship_confirm.reservation_consumptions WHERE stock_pool_id = p.stock_pool_id;
  NEW.legacy_raw_reserved_qty := o.ref_raw_reserved_qty; NEW.legacy_ledger_reserved_qty := led;
  NEW.observed_snapshot_id := ob->>'stock_snapshot_id'; NEW.observed_snapshot_version := (ob->>'snapshot_version')::bigint;
  NEW.observed_raw_stock_qty := (ship.raw_int(o.ref_raw_stock_qty) + coalesce((ob->>'delta')::bigint, 0))::text; NEW.observation_class := ob->>'class';
  NEW.dest_raw_stock_qty := CASE WHEN o.stock_domain = 'FACTORY' THEN (NEW.expected_on_hand + led)::text ELSE NEW.expected_on_hand::text END;
  NEW.dest_raw_reserved_qty := o.ref_raw_reserved_qty; NEW.dest_ledger_reserved_qty := led; NEW.dest_bridged_qty := NEW.expected_on_hand;
  NEW.packet_digest := ship_writer.handover_digest(NEW.warehouse_id, NEW.sku, NEW.stock_pool_id, NEW.stock_owner_company, NEW.stock_domain, NEW.writer_epoch, NEW.registry_version,
    NEW.opening_id, NEW.expected_on_hand, NEW.dest_raw_stock_qty, NEW.dest_raw_reserved_qty, NEW.dest_ledger_reserved_qty);
  RETURN NEW;
END $$;
CREATE TRIGGER tg_ship_writer_packets_check BEFORE INSERT ON ship_writer.handover_packets
  FOR EACH ROW EXECUTE FUNCTION ship_writer.handover_packet_check();

CREATE OR REPLACE FUNCTION ship_writer.handover_prepare(p_request_id text, p_warehouse_id text, p_sku text, p_stock_pool_id text, p_company text,
    p_expected_epoch bigint, p_expected_version bigint, p_actor text)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE dg text; k ship_writer.handover_packets%ROWTYPE; outcome text := 'APPLIED';
BEGIN
  dg := md5(jsonb_build_array('HANDOVER_PREPARE', p_warehouse_id, p_sku, p_stock_pool_id, p_company, p_expected_epoch, p_expected_version, p_actor)::text);
  SELECT * INTO k FROM ship_writer.handover_packets WHERE request_id = p_request_id;
  IF FOUND THEN
    IF k.request_digest <> dg THEN PERFORM audit.km_raise('WRITER_REQUEST_ID_REUSED', p_request_id); END IF;
    outcome := 'REPLAY';
  ELSE
    IF p_expected_epoch IS NULL OR p_expected_version IS NULL THEN PERFORM audit.km_raise('WRITER_EXPECTATION_REQUIRED', p_request_id); END IF;
    SELECT * INTO k FROM ship_writer.handover_packets WHERE stock_pool_id = p_stock_pool_id AND writer_epoch = p_expected_epoch AND registry_version = p_expected_version;
    IF FOUND THEN PERFORM audit.km_raise('WRITER_HANDOVER_PACKET_EXISTS', p_stock_pool_id || ' packet ' || k.packet_id || ' request ' || k.request_id); END IF;
    INSERT INTO ship_writer.handover_packets (request_id, request_digest, warehouse_id, sku, stock_pool_id, stock_owner_company, writer_epoch, registry_version, actor_id)
      VALUES (p_request_id, dg, p_warehouse_id, p_sku, p_stock_pool_id, p_company, p_expected_epoch, p_expected_version, p_actor) RETURNING * INTO k;
  END IF;
  RETURN jsonb_build_object('outcome', outcome, 'request_id', k.request_id, 'packet_id', k.packet_id, 'warehouse_id', k.warehouse_id, 'sku', k.sku,
    'stock_pool_id', k.stock_pool_id, 'stock_owner_company', k.stock_owner_company, 'stock_domain', k.stock_domain, 'writer_epoch', k.writer_epoch,
    'registry_version', k.registry_version, 'opening_id', k.opening_id, 'expected_on_hand', k.expected_on_hand, 'consumed_since_opening', k.consumed_since_opening,
    'legacy_raw_reserved_qty', k.legacy_raw_reserved_qty, 'legacy_ledger_reserved_qty', k.legacy_ledger_reserved_qty, 'observation_class', k.observation_class,
    'dest_raw_stock_qty', k.dest_raw_stock_qty, 'dest_raw_reserved_qty', k.dest_raw_reserved_qty, 'dest_ledger_reserved_qty', k.dest_ledger_reserved_qty,
    'dest_bridged_qty', k.dest_bridged_qty, 'packet_digest', k.packet_digest, 'candidate_status', k.candidate_status);
END $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 3. receiver ACKs (only ACCEPTED ones are stored; a refused ACK raises and leaves nothing)
-- ---------------------------------------------------------------------------------------------------------------
CREATE TABLE ship_writer.handover_acks (
  ack_id                       bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id                   text        NOT NULL UNIQUE CHECK (request_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'),
  request_digest               text        NOT NULL CHECK (request_digest ~ '^[0-9a-f]{32}$'),
  packet_id                    bigint      NOT NULL REFERENCES ship_writer.handover_packets (packet_id),
  receiver_ack_id              text        NOT NULL CHECK (receiver_ack_id ~ '^SYN-[A-Za-z0-9._:-]{1,120}$'),
  packet_digest                text        NOT NULL,
  applied_raw_stock_qty        text        NOT NULL,
  applied_raw_reserved_qty     text        NOT NULL,
  applied_ledger_reserved_qty  bigint      NOT NULL,
  receiver_snapshot_id         text        NOT NULL,
  receiver_snapshot_version    bigint,
  ack_status                   text        NOT NULL DEFAULT 'ACCEPTED' CHECK (ack_status = 'ACCEPTED'),
  candidate_status             text        NOT NULL DEFAULT 'CANDIDATE_NOT_LIVE' CHECK (candidate_status = 'CANDIDATE_NOT_LIVE'),
  sys_origin                   text        NOT NULL DEFAULT 'SYNTHETIC_TEST' CHECK (sys_origin = 'SYNTHETIC_TEST'),
  created_at                   timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT uq_ship_writer_ack_receiver UNIQUE (packet_id, receiver_ack_id)
);
COMMENT ON TABLE ship_writer.handover_acks IS 'CANDIDATE accepted receiver ACK of a handover packet: applied values equal the destination, digest equal, registry still at the packet epoch / version, receiver snapshot verified. Append-only. The receiver here is a local fake over synthetic source tables. [NO_SOURCE_MAP: runtime system table written only by ship_writer.handover_ack; no sheet source.]';
CREATE TRIGGER tg_ship_writer_acks_append_only BEFORE UPDATE OR DELETE ON ship_writer.handover_acks
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_ship_writer_acks_no_truncate BEFORE TRUNCATE ON ship_writer.handover_acks
  FOR EACH STATEMENT EXECUTE FUNCTION audit.km_append_only();

CREATE OR REPLACE FUNCTION ship_writer.handover_ack_check()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE k ship_writer.handover_packets%ROWTYPE; w ship_writer.pool_writers%ROWTYPE; sn ship.source_snapshots%ROWTYPE; sr ship.source_stock_rows%ROWTYPE;
        bad bigint; led bigint; key text;
BEGIN
  SELECT * INTO k FROM ship_writer.handover_packets WHERE packet_id = NEW.packet_id;
  IF NOT FOUND THEN PERFORM audit.km_raise('WRITER_HANDOVER_PACKET_NOT_FOUND', coalesce(NEW.packet_id::text, 'NULL')); END IF;
  key := k.warehouse_id || '|' || k.sku;
  PERFORM 1 FROM ship.stock_pools WHERE stock_pool_id = k.stock_pool_id FOR UPDATE;   -- lock order: pool, then registry
  SELECT * INTO w FROM ship_writer.pool_writers WHERE stock_pool_id = k.stock_pool_id FOR UPDATE;
  IF NOT FOUND OR w.writer_state <> 'ROLLBACK_PENDING' OR w.writer_epoch <> k.writer_epoch OR w.row_version <> k.registry_version THEN
    PERFORM audit.km_raise('WRITER_HANDOVER_ACK_STALE', key || ' packet e' || k.writer_epoch || ' v' || k.registry_version || ' registry ' || coalesce(w.writer_state, 'NONE') || ' e' || coalesce(w.writer_epoch::text, '-') || ' v' || coalesce(w.row_version::text, '-'));
  END IF;
  IF NEW.packet_digest IS DISTINCT FROM k.packet_digest THEN PERFORM audit.km_raise('WRITER_HANDOVER_ACK_DIGEST_MISMATCH', key || ' packet ' || k.packet_id); END IF;
  IF NEW.applied_raw_stock_qty IS DISTINCT FROM k.dest_raw_stock_qty OR NEW.applied_raw_reserved_qty IS DISTINCT FROM k.dest_raw_reserved_qty
     OR NEW.applied_ledger_reserved_qty IS DISTINCT FROM k.dest_ledger_reserved_qty THEN
    PERFORM audit.km_raise('WRITER_HANDOVER_ACK_BALANCE_MISMATCH', key || ' applied ' || NEW.applied_raw_stock_qty || '/' || NEW.applied_raw_reserved_qty || '/' || NEW.applied_ledger_reserved_qty
      || ' destination ' || k.dest_raw_stock_qty || '/' || k.dest_raw_reserved_qty || '/' || k.dest_ledger_reserved_qty);
  END IF;
  -- the receiver's snapshot must exist, be OK, of the pool's stock kind, and show exactly the destination for the pool
  SELECT * INTO sn FROM ship.source_snapshots WHERE snapshot_id = NEW.receiver_snapshot_id
     AND source_kind = CASE k.stock_domain WHEN 'FACTORY' THEN 'FACTORY_STOCK' ELSE 'OVERSEAS_STOCK' END;
  IF NOT FOUND OR sn.read_status <> 'OK' THEN PERFORM audit.km_raise('WRITER_HANDOVER_ACK_UNVERIFIABLE', key || ' snapshot ' || coalesce(NEW.receiver_snapshot_id, 'NULL') || ' not an OK stock snapshot'); END IF;
  SELECT * INTO sr FROM ship.source_stock_rows WHERE snapshot_id = sn.snapshot_id AND warehouse_id = k.warehouse_id AND sku = k.sku;
  IF NOT FOUND THEN PERFORM audit.km_raise('WRITER_HANDOVER_ACK_UNVERIFIABLE', key || ' snapshot ' || sn.snapshot_id || ' has no row'); END IF;
  SELECT count(*) FILTER (WHERE movement_type NOT IN ('reservation_acquire', 'reservation_release') OR ship.raw_int(raw_qty) IS NULL), coalesce(sum(ship.raw_int(raw_qty)), 0)
    INTO bad, led FROM ship.source_stock_ledger_rows WHERE snapshot_id = sn.snapshot_id AND warehouse_id = k.warehouse_id AND sku = k.sku;
  IF sr.raw_stock_qty IS DISTINCT FROM k.dest_raw_stock_qty OR sr.raw_reserved_qty IS DISTINCT FROM k.dest_raw_reserved_qty OR bad > 0 OR led <> k.dest_ledger_reserved_qty THEN
    PERFORM audit.km_raise('WRITER_HANDOVER_ACK_UNVERIFIABLE', key || ' snapshot ' || sn.snapshot_id || ' shows ' || coalesce(sr.raw_stock_qty, 'NULL') || '/' || coalesce(sr.raw_reserved_qty, 'NULL') || '/' || led
      || ' destination ' || k.dest_raw_stock_qty || '/' || k.dest_raw_reserved_qty || '/' || k.dest_ledger_reserved_qty);
  END IF;
  NEW.receiver_snapshot_version := sn.snapshot_version;
  NEW.ack_status := 'ACCEPTED';
  RETURN NEW;
END $$;
CREATE TRIGGER tg_ship_writer_acks_check BEFORE INSERT ON ship_writer.handover_acks
  FOR EACH ROW EXECUTE FUNCTION ship_writer.handover_ack_check();

CREATE OR REPLACE FUNCTION ship_writer.handover_ack(p_request_id text, p_packet_id bigint, p_ack jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE dg text; a ship_writer.handover_acks%ROWTYPE; outcome text := 'APPLIED';
BEGIN
  dg := md5(jsonb_build_array('HANDOVER_ACK', p_packet_id, coalesce(p_ack, '{}'::jsonb))::text);
  SELECT * INTO a FROM ship_writer.handover_acks WHERE request_id = p_request_id;
  IF FOUND THEN
    IF a.request_digest <> dg THEN PERFORM audit.km_raise('WRITER_REQUEST_ID_REUSED', p_request_id); END IF;
    outcome := 'REPLAY';
  ELSE
    SELECT * INTO a FROM ship_writer.handover_acks WHERE packet_id = p_packet_id AND receiver_ack_id = p_ack->>'receiver_ack_id';
    IF FOUND THEN
      -- the same receiver ACK sent again under another request id: the same content is a replay, anything else a conflict
      IF a.packet_digest IS DISTINCT FROM p_ack->>'packet_digest' OR a.applied_raw_stock_qty IS DISTINCT FROM p_ack->>'applied_raw_stock_qty'
         OR a.applied_raw_reserved_qty IS DISTINCT FROM p_ack->>'applied_raw_reserved_qty' OR a.applied_ledger_reserved_qty::text IS DISTINCT FROM p_ack->>'applied_ledger_reserved_qty'
         OR a.receiver_snapshot_id IS DISTINCT FROM p_ack->>'receiver_snapshot_id' THEN
        PERFORM audit.km_raise('WRITER_HANDOVER_ACK_CONFLICT', 'packet ' || p_packet_id || ' receiver ack ' || coalesce(p_ack->>'receiver_ack_id', 'NULL'));
      END IF;
      outcome := 'REPLAY';
    ELSE
      IF p_ack IS NULL OR jsonb_typeof(p_ack) <> 'object' OR coalesce(p_ack->>'applied_ledger_reserved_qty', '') !~ '^[0-9]{1,15}$' THEN
        PERFORM audit.km_raise('WRITER_HANDOVER_ACK_UNVERIFIABLE', 'packet ' || coalesce(p_packet_id::text, 'NULL') || ' ack shape');
      END IF;
      INSERT INTO ship_writer.handover_acks (request_id, request_digest, packet_id, receiver_ack_id, packet_digest, applied_raw_stock_qty, applied_raw_reserved_qty,
          applied_ledger_reserved_qty, receiver_snapshot_id)
        VALUES (p_request_id, dg, p_packet_id, p_ack->>'receiver_ack_id', p_ack->>'packet_digest', p_ack->>'applied_raw_stock_qty', p_ack->>'applied_raw_reserved_qty',
          (p_ack->>'applied_ledger_reserved_qty')::bigint, p_ack->>'receiver_snapshot_id') RETURNING * INTO a;
    END IF;
  END IF;
  RETURN jsonb_build_object('outcome', outcome, 'request_id', p_request_id, 'ack_id', a.ack_id, 'packet_id', a.packet_id, 'receiver_ack_id', a.receiver_ack_id,
    'receiver_snapshot_id', a.receiver_snapshot_id, 'receiver_snapshot_version', a.receiver_snapshot_version, 'ack_status', a.ack_status, 'candidate_status', a.candidate_status);
END $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 4. transition validation, replaced (0024 body + the handover gate + the Server-ledger re-entry)
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ship_writer.transition_check()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p ship.stock_pools%ROWTYPE; w ship_writer.pool_writers%ROWTYPE; found_w boolean; s_open bigint; rd jsonb; ev jsonb; key text;
        k ship_writer.handover_packets%ROWTYPE; a ship_writer.handover_acks%ROWTYPE; lg jsonb; ob jsonb; pk text;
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
  -- 0028: handing the pool back to GS needs a reconciled, ACKed handover of THIS grant (an approval reference is not
  -- balance evidence; zero Server reservations is not completion)
  IF NEW.from_state = 'ROLLBACK_PENDING' AND NEW.to_state = 'GS_ACTIVE' THEN
    ev := NEW.evidence;
    pk := ev->>'handover_packet_id';
    IF pk IS NULL OR pk !~ '^[0-9]{1,18}$' THEN PERFORM audit.km_raise('WRITER_HANDOVER_EVIDENCE_REQUIRED', key || ' evidence ' || ev::text); END IF;
    SELECT * INTO k FROM ship_writer.handover_packets WHERE packet_id = pk::bigint AND stock_pool_id = p.stock_pool_id;
    IF NOT FOUND THEN PERFORM audit.km_raise('WRITER_HANDOVER_PACKET_NOT_FOUND', key || ' packet ' || pk); END IF;
    IF k.writer_epoch <> w.writer_epoch OR k.registry_version <> w.row_version THEN
      PERFORM audit.km_raise('WRITER_HANDOVER_PACKET_STALE', key || ' packet e' || k.writer_epoch || ' v' || k.registry_version || ' registry e' || w.writer_epoch || ' v' || w.row_version);
    END IF;
    SELECT * INTO a FROM ship_writer.handover_acks WHERE packet_id = k.packet_id AND ack_status = 'ACCEPTED' ORDER BY ack_id LIMIT 1;
    IF NOT FOUND THEN PERFORM audit.km_raise('WRITER_HANDOVER_ACK_MISSING', key || ' packet ' || k.packet_id); END IF;
    lg := ship_writer.server_ledger(p.stock_pool_id);
    IF NOT coalesce((lg->>'ledger_ok')::boolean, false) OR s_open <> 0 OR p.pool_version <> k.wm_pool_version OR (lg->>'expected_on_hand')::bigint IS DISTINCT FROM k.expected_on_hand THEN
      PERFORM audit.km_raise('WRITER_HANDOVER_BOOKS_MOVED', key || ' packet ' || k.packet_id || ' ledger ' || lg::text);
    END IF;
    rd := ship_writer.source_reading(p.stock_domain, NEW.warehouse_id, NEW.sku);
    IF rd->>'status' <> 'OK' OR rd->>'raw_stock_qty' IS DISTINCT FROM k.dest_raw_stock_qty OR rd->>'raw_reserved_qty' IS DISTINCT FROM k.dest_raw_reserved_qty
       OR (rd->>'ledger_reserved_qty')::bigint IS DISTINCT FROM k.dest_ledger_reserved_qty OR (rd->>'snapshot_version')::bigint < a.receiver_snapshot_version THEN
      PERFORM audit.km_raise('WRITER_HANDOVER_NOT_RECONCILED', key || ' packet ' || k.packet_id || ' destination ' || k.dest_raw_stock_qty || '/' || k.dest_raw_reserved_qty || '/' || k.dest_ledger_reserved_qty || ' current ' || rd::text);
    END IF;
    NEW.evidence := ev || jsonb_build_object('handover_verified', jsonb_build_object('packet_id', k.packet_id, 'packet_digest', k.packet_digest, 'ack_id', a.ack_id, 'reading', rd));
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
    IF NEW.from_state = 'FROZEN' THEN
      -- R-ONCE: the pool base stays the bridged quantity (net of legacy); it must equal the freeze reading's bridged qty
      IF p.on_hand_qty IS NULL OR p.on_hand_qty <> (rd->>'bridged_qty')::bigint THEN
        PERFORM audit.km_raise('WRITER_POOL_BASE_DRIFT', key || ' pool on_hand ' || coalesce(p.on_hand_qty::text, 'NULL') || ' bridged ' || (rd->>'bridged_qty'));
      END IF;
    ELSE
      -- 0028 re-entry: the Server ledger of the grant being resumed is the base (it may have shipped); the external
      -- reading must be explainable: unchanged / Server-projected, or the destination of an ACKed packet of this epoch
      lg := ship_writer.server_ledger(p.stock_pool_id);
      IF NOT coalesce((lg->>'ledger_ok')::boolean, false) THEN PERFORM audit.km_raise('WRITER_SERVER_LEDGER_MISMATCH', key || ' ' || lg::text); END IF;
      ob := ship_writer.external_observation(p.stock_pool_id);
      IF ob->>'class' NOT IN ('UNCHANGED_SINCE_OPENING', 'SERVER_PROJECTED') AND NOT EXISTS (
           SELECT 1 FROM ship_writer.handover_packets hk JOIN ship_writer.handover_acks ha ON ha.packet_id = hk.packet_id
            WHERE hk.stock_pool_id = p.stock_pool_id AND hk.writer_epoch = w.writer_epoch AND hk.dest_raw_stock_qty = rd->>'raw_stock_qty'
              AND hk.dest_raw_reserved_qty = rd->>'raw_reserved_qty' AND hk.dest_ledger_reserved_qty = (rd->>'ledger_reserved_qty')::bigint
              AND hk.expected_on_hand = (lg->>'expected_on_hand')::bigint) THEN
        PERFORM audit.km_raise('WRITER_EXTERNAL_DELTA_UNEXPLAINED', key || ' ' || ob::text);
      END IF;
    END IF;
    NEW.evidence := ev || jsonb_build_object('verified', rd);
  END IF;
  RETURN NEW;
END $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 5. formal single-writer preflight (candidate; startup check, read-only)
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ship_writer.formal_single_writer_preflight() RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
DECLARE m text; unreg bigint; unreg_list text; noopen bigint; badledger bigint; refusals jsonb := '[]'::jsonb;
BEGIN
  m := ship_writer.current_mode();
  SELECT count(*), string_agg(p.stock_pool_id, ',' ORDER BY p.stock_pool_id) INTO unreg, unreg_list FROM ship.stock_pools p
   WHERE NOT EXISTS (SELECT 1 FROM ship_writer.pool_writers w WHERE w.stock_pool_id = p.stock_pool_id);
  SELECT count(*) INTO noopen FROM ship_writer.pool_writers w WHERE w.writer_state IN ('SERVER_ACTIVE', 'ROLLBACK_PENDING')
     AND NOT EXISTS (SELECT 1 FROM ship_writer.authority_openings o WHERE o.stock_pool_id = w.stock_pool_id AND o.writer_epoch = w.writer_epoch);
  SELECT count(*) INTO badledger FROM ship_writer.pool_writers w WHERE w.writer_state IN ('SERVER_ACTIVE', 'ROLLBACK_PENDING')
     AND NOT coalesce((ship_writer.server_ledger(w.stock_pool_id)->>'ledger_ok')::boolean, false);
  IF m <> 'ENFORCE_ALL' THEN refusals := refusals || jsonb_build_array('WRITER_PREFLIGHT_ENFORCE_ALL_REQUIRED'); END IF;
  IF unreg > 0 THEN refusals := refusals || jsonb_build_array('WRITER_PREFLIGHT_UNREGISTERED_POOLS'); END IF;
  IF noopen > 0 THEN refusals := refusals || jsonb_build_array('WRITER_AUTHORITY_OPENING_MISSING'); END IF;
  IF badledger > 0 THEN refusals := refusals || jsonb_build_array('WRITER_SERVER_LEDGER_MISMATCH'); END IF;
  RETURN jsonb_build_object('mode', m, 'unregistered_pools', unreg, 'unregistered_sample', left(coalesce(unreg_list, ''), 400),
    'server_grants_without_opening', noopen, 'server_ledger_mismatch', badledger,
    'formal_claim', CASE WHEN jsonb_array_length(refusals) = 0 THEN 'LOCAL_DB_SINGLE_WRITER_GATE_ENFORCED' ELSE 'REFUSED' END, 'refusals', refusals,
    'scope', 'LOCAL_DB_ONLY', 'cross_system', 'NOT_PROVEN_NO_REAL_GS_FREEZE_ROUTING_EVIDENCE', 'candidate_status', 'CANDIDATE_NOT_LIVE');
END $$;
