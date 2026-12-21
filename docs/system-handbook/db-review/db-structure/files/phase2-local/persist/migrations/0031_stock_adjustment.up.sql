-- 0031_stock_adjustment.up.sql  (lane E2, round i, 2026-12-19; applies AFTER 0001..0030)
-- CANDIDATE, local only, synthetic data only. NOT a real stock adjustment: every row is CANDIDATE_NOT_LIVE / SYNTHETIC_TEST.
-- Spec: outputs/phase2-h-progress-review-20261219/CLAUDE-NEXT.md section E, fourth bullet; Owner decision D-U23 (stock
-- correction A, doc 22 §6): while the Server holds a pool, a real stock-count correction is booked by an APPROVED Server
-- stock adjustment command; GS is evidence / observation only and never resets the opening.
--
-- Two steps (separation of duties):
--   ship_writer.stock_adjust_request(jsonb)  a requester proposes {pool, delta, reason, evidence} against the basis it saw
--                                            (writer epoch / registry version / opening id / pool version / original on
--                                            hand). Nothing moves: the row is PENDING_APPROVAL.
--   ship_writer.stock_adjust_approve(jsonb)  a DIFFERENT principal approves one pending adjustment. Under the pool lock every
--                                            guard is re-checked; then pool on_hand += delta (pool_version + 1) and one
--                                            decision row records original value / delta / after / approval / receipt.
-- Refused (nothing written): negative stock, below the Server reserved quantity, any basis or version drift between what
-- the requester saw, what the approver states and the pool now, an unknown / moved source, a ledger that does not reconcile,
-- an unauthorised or cross-scope principal (the principal table is EMPTY after this migration: default deny, real roles are
-- undefined), the requester approving their own request, a second decision on the same adjustment.
-- Idempotent: request ids (request and approve separately); the same id + body replays the stored receipt.
--
-- Ledger (replaces the 0027 bodies; the down restores them byte-for-byte):
--   ship_writer.server_ledger         expected on_hand = opening - consumptions + APPROVED adjustments since the watermark.
--                                     The opening row is never changed (it is append-only anyway).
--   ship_writer.external_observation  a GS reading is explained (class SERVER_PROJECTED) when its change since the opening
--                                     reference equals (a prefix of the approved adjustments) - (a prefix of the Server
--                                     consumptions), both in pool-version order since the watermark. With no adjustment this
--                                     is exactly the 0027 rule. A reading change that no approved adjustment explains stays
--                                     UNEXPLAINED_DELTA (HELD); an adjustment never releases a hold by itself: it only makes
--                                     the exact explained amount explainable for the NEXT command, which re-reads it.
-- Down: 0031_stock_adjustment.down.sql (SET km.allow_drop_stock_adjust = 'SYN_DISPOSABLE_ONLY' when history exists).

-- ---------------------------------------------------------------------------------------------------------------
-- 1. synthetic principals (default deny: empty)
-- ---------------------------------------------------------------------------------------------------------------
CREATE TABLE ship_writer.adjust_principals (
  principal_id         text        NOT NULL CHECK (principal_id ~ '^SYN-[A-Za-z0-9._:-]{1,120}$'),
  capability           text        NOT NULL CHECK (capability IN ('STOCK_ADJUST_REQUEST', 'STOCK_ADJUST_APPROVE')),
  stock_owner_company  text        NOT NULL CHECK (btrim(stock_owner_company) <> ''),
  warehouse_id         text        NOT NULL CHECK (btrim(warehouse_id) <> ''),
  candidate_status     text        NOT NULL DEFAULT 'CANDIDATE_NOT_LIVE' CHECK (candidate_status = 'CANDIDATE_NOT_LIVE'),
  sys_origin           text        NOT NULL CHECK (sys_origin = 'SYNTHETIC_TEST'),
  created_at           timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (principal_id, capability, stock_owner_company, warehouse_id)
);
COMMENT ON TABLE ship_writer.adjust_principals IS 'CANDIDATE synthetic grant: who may request / approve a Server stock adjustment for one company + warehouse. EMPTY after the migration = every adjustment is refused (real roles are undefined; Owner policy). Not a role model and not RBAC. [NO_SOURCE_MAP: runtime system table, synthetic principals only; no sheet source.]';
CREATE TRIGGER tg_ship_writer_adjust_principals_append_only BEFORE UPDATE OR DELETE ON ship_writer.adjust_principals
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_ship_writer_adjust_principals_no_truncate BEFORE TRUNCATE ON ship_writer.adjust_principals
  FOR EACH STATEMENT EXECUTE FUNCTION audit.km_append_only();

-- ---------------------------------------------------------------------------------------------------------------
-- 2. adjustment requests and decisions (append-only)
-- ---------------------------------------------------------------------------------------------------------------
CREATE TABLE ship_writer.stock_adjustments (
  adjustment_id              bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id                 text        NOT NULL UNIQUE CHECK (request_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'),
  request_digest             text        NOT NULL CHECK (request_digest ~ '^[0-9a-f]{32}$'),
  stock_pool_id              text        NOT NULL CHECK (btrim(stock_pool_id) <> ''),
  warehouse_id               text        NOT NULL CHECK (btrim(warehouse_id) <> ''),
  sku                        text        NOT NULL CHECK (btrim(sku) <> ''),
  stock_owner_company        text        NOT NULL CHECK (btrim(stock_owner_company) <> ''),
  writer_epoch               bigint      NOT NULL CHECK (writer_epoch >= 1),
  registry_version           bigint      NOT NULL CHECK (registry_version >= 1),
  opening_id                 bigint      NOT NULL REFERENCES ship_writer.authority_openings (opening_id),
  pool_version_seen          bigint      NOT NULL CHECK (pool_version_seen >= 1),
  on_hand_seen               bigint      NOT NULL CHECK (on_hand_seen >= 0),          -- the original value
  reserved_seen              bigint      NOT NULL CHECK (reserved_seen >= 0),
  delta                      bigint      NOT NULL CHECK (delta <> 0),
  reason_code                text        NOT NULL CHECK (reason_code IN ('PHYSICAL_COUNT', 'DAMAGE', 'FOUND', 'GS_OBSERVED_CORRECTION')),
  reason_text                text        NOT NULL CHECK (btrim(reason_text) <> '' AND length(reason_text) <= 200),
  evidence_kind              text        NOT NULL CHECK (evidence_kind IN ('COUNT_SHEET', 'DAMAGE_REPORT', 'GS_READING')),
  evidence_ref               text        NOT NULL CHECK (evidence_ref ~ '^SYN-[A-Za-z0-9._:-]{1,120}$'),
  evidence_stock_snapshot_id text,
  evidence_raw_stock_qty     text,
  external_class_seen        text        NOT NULL,
  requested_by               text        NOT NULL CHECK (requested_by ~ '^SYN-[A-Za-z0-9._:-]{1,120}$'),
  receipt                    jsonb       NOT NULL,
  candidate_status           text        NOT NULL DEFAULT 'CANDIDATE_NOT_LIVE' CHECK (candidate_status = 'CANDIDATE_NOT_LIVE'),
  sys_origin                 text        NOT NULL DEFAULT 'SYNTHETIC_TEST' CHECK (sys_origin = 'SYNTHETIC_TEST'),
  created_at                 timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT ck_ship_writer_adjust_not_negative CHECK (on_hand_seen + delta >= 0),
  CONSTRAINT ck_ship_writer_adjust_not_below_reserved CHECK (on_hand_seen + delta >= reserved_seen),
  CONSTRAINT ck_ship_writer_adjust_gs_evidence CHECK ((evidence_kind = 'GS_READING') = (evidence_stock_snapshot_id IS NOT NULL)
    AND (evidence_stock_snapshot_id IS NULL) = (evidence_raw_stock_qty IS NULL))
);
CREATE INDEX ix_ship_writer_adjustments_pool ON ship_writer.stock_adjustments (stock_pool_id, adjustment_id);
COMMENT ON TABLE ship_writer.stock_adjustments IS 'CANDIDATE Server stock adjustment REQUEST (Owner D-U23 A): pool, basis seen (epoch / registry version / opening / pool version / original on hand / reserved), delta, reason, evidence, requester. Pending until one decision row exists. Moves nothing. Append-only; written only by ship_writer.stock_adjust_request. NOT Live. [NO_SOURCE_MAP: runtime system table; no sheet source.]';
CREATE TRIGGER tg_ship_writer_adjustments_append_only BEFORE UPDATE OR DELETE ON ship_writer.stock_adjustments
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_ship_writer_adjustments_no_truncate BEFORE TRUNCATE ON ship_writer.stock_adjustments
  FOR EACH STATEMENT EXECUTE FUNCTION audit.km_append_only();

CREATE TABLE ship_writer.stock_adjustment_decisions (
  decision_id                bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  adjustment_id              bigint      NOT NULL UNIQUE REFERENCES ship_writer.stock_adjustments (adjustment_id),
  request_id                 text        NOT NULL UNIQUE CHECK (request_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'),
  request_digest             text        NOT NULL CHECK (request_digest ~ '^[0-9a-f]{32}$'),
  stock_pool_id              text        NOT NULL CHECK (btrim(stock_pool_id) <> ''),
  decision                   text        NOT NULL CHECK (decision = 'APPLIED'),
  approver_id                text        NOT NULL CHECK (approver_id ~ '^SYN-[A-Za-z0-9._:-]{1,120}$'),
  approval_ref               text        NOT NULL CHECK (approval_ref ~ '^SYN-[A-Za-z0-9._:-]{1,120}$'),
  writer_epoch               bigint      NOT NULL,
  registry_version           bigint      NOT NULL,
  opening_id                 bigint      NOT NULL REFERENCES ship_writer.authority_openings (opening_id),
  delta                      bigint      NOT NULL CHECK (delta <> 0),
  on_hand_before             bigint      NOT NULL,
  on_hand_after              bigint      NOT NULL,
  reserved_at                bigint      NOT NULL,
  pool_version_before        bigint      NOT NULL,
  pool_version_after         bigint      NOT NULL,
  receipt                    jsonb       NOT NULL,
  candidate_status           text        NOT NULL DEFAULT 'CANDIDATE_NOT_LIVE' CHECK (candidate_status = 'CANDIDATE_NOT_LIVE'),
  sys_origin                 text        NOT NULL DEFAULT 'SYNTHETIC_TEST' CHECK (sys_origin = 'SYNTHETIC_TEST'),
  created_at                 timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT ck_ship_writer_adjust_decision_moved CHECK (on_hand_after = on_hand_before + delta AND on_hand_after >= 0 AND on_hand_after >= reserved_at
    AND pool_version_after = pool_version_before + 1)
);
CREATE INDEX ix_ship_writer_adjust_decisions_pool ON ship_writer.stock_adjustment_decisions (stock_pool_id, pool_version_before);
COMMENT ON TABLE ship_writer.stock_adjustment_decisions IS 'CANDIDATE approval + application of one Server stock adjustment: approver, approval ref, basis, original on hand, delta, on hand after, pool version before / after, receipt. The Server ledger adds these deltas after the opening watermark. Append-only; written only by ship_writer.stock_adjust_approve. NOT Live. [NO_SOURCE_MAP: runtime system table; no sheet source.]';
CREATE TRIGGER tg_ship_writer_adjust_decisions_append_only BEFORE UPDATE OR DELETE ON ship_writer.stock_adjustment_decisions
  FOR EACH ROW EXECUTE FUNCTION audit.km_append_only();
CREATE TRIGGER tg_ship_writer_adjust_decisions_no_truncate BEFORE TRUNCATE ON ship_writer.stock_adjustment_decisions
  FOR EACH STATEMENT EXECUTE FUNCTION audit.km_append_only();

-- ---------------------------------------------------------------------------------------------------------------
-- 3. Server ledger + external observation, 0031 bodies
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ship_writer.server_ledger(p_stock_pool_id text) RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
DECLARE p ship.stock_pools%ROWTYPE; w ship_writer.pool_writers%ROWTYPE; o ship_writer.authority_openings%ROWTYPE; con bigint; adj bigint; s_open bigint; expected bigint;
BEGIN
  SELECT * INTO p FROM ship.stock_pools WHERE stock_pool_id = p_stock_pool_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'POOL_NOT_FOUND', 'ledger_ok', false); END IF;
  SELECT * INTO w FROM ship_writer.pool_writers WHERE stock_pool_id = p_stock_pool_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'UNREGISTERED', 'ledger_ok', false); END IF;
  SELECT * INTO o FROM ship_writer.authority_openings WHERE stock_pool_id = p_stock_pool_id AND writer_epoch = w.writer_epoch;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'NO_OPENING', 'ledger_ok', false, 'writer_epoch', w.writer_epoch); END IF;
  SELECT coalesce(sum(qty), 0) INTO con FROM ship_confirm.reservation_consumptions WHERE stock_pool_id = p_stock_pool_id AND pool_version_before >= o.wm_pool_version;
  -- 0031 (Owner D-U23 A): approved Server stock adjustments since the watermark; never an external reading
  SELECT coalesce(sum(delta), 0) INTO adj FROM ship_writer.stock_adjustment_decisions WHERE stock_pool_id = p_stock_pool_id AND pool_version_before >= o.wm_pool_version;
  s_open := ship_writer.server_open_qty(p_stock_pool_id);
  expected := o.opening_on_hand - con + adj;
  RETURN jsonb_build_object('status', CASE WHEN p.on_hand_qty IS NOT DISTINCT FROM expected AND p.reserved_qty = s_open THEN 'OK' ELSE 'MISMATCH' END,
    'ledger_ok', p.on_hand_qty IS NOT DISTINCT FROM expected AND p.reserved_qty = s_open,
    'opening_id', o.opening_id, 'writer_epoch', o.writer_epoch, 'registry_version', o.registry_version, 'opening_basis', o.opening_basis,
    'opening_on_hand', o.opening_on_hand, 'consumed_since_opening', con, 'adjusted_since_opening', adj, 'expected_on_hand', expected, 'pool_on_hand', p.on_hand_qty,
    'pool_reserved', p.reserved_qty, 'server_open', s_open, 'available', expected - s_open, 'pool_version', p.pool_version, 'wm_pool_version', o.wm_pool_version);
END $$;

CREATE OR REPLACE FUNCTION ship_writer.external_observation(p_stock_pool_id text) RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
DECLARE w ship_writer.pool_writers%ROWTYPE; o ship_writer.authority_openings%ROWTYPE; rd jsonb; d bigint; ea bigint; ec bigint;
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
  -- 0031: explained = (prefix of APPROVED adjustments) - (prefix of Server consumptions), both since the watermark, in pool
  -- version order (with no adjustment: the 0027 rule). The smallest explaining pair is reported.
  SELECT a.a, c.c INTO ea, ec FROM
    (SELECT 0::bigint AS a, 0::bigint AS n UNION ALL
     SELECT sum(x.delta) OVER (ORDER BY x.pool_version_before, x.decision_id ROWS UNBOUNDED PRECEDING),
            row_number() OVER (ORDER BY x.pool_version_before, x.decision_id)
       FROM ship_writer.stock_adjustment_decisions x WHERE x.stock_pool_id = p_stock_pool_id AND x.pool_version_before >= o.wm_pool_version) a,
    (SELECT 0::bigint AS c, 0::bigint AS n UNION ALL
     SELECT sum(y.qty) OVER (ORDER BY y.pool_version_before, y.consumption_id ROWS UNBOUNDED PRECEDING),
            row_number() OVER (ORDER BY y.pool_version_before, y.consumption_id)
       FROM ship_confirm.reservation_consumptions y WHERE y.stock_pool_id = p_stock_pool_id AND y.pool_version_before >= o.wm_pool_version) c
   WHERE a.a - c.c = d
   ORDER BY a.n, c.n LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('class', 'SERVER_PROJECTED', 'delta', d, 'explained_by_adjustments', ea, 'explained_by_consumptions', ec,
      'stock_snapshot_id', rd->>'stock_snapshot_id', 'snapshot_version', rd->'snapshot_version');
  END IF;
  RETURN jsonb_build_object('class', 'UNEXPLAINED_DELTA', 'delta', d, 'ref_raw_stock_qty', o.ref_raw_stock_qty, 'reading', rd);
END $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 4. request
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ship_writer.stock_adjust_request(p jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  keys constant text[] := ARRAY['request_id', 'stock_pool_id', 'warehouse_id', 'sku', 'stock_owner_company', 'expected_writer_epoch', 'expected_registry_version',
    'expected_opening_id', 'expected_pool_version', 'original_on_hand', 'delta', 'reason_code', 'reason_text', 'evidence_kind', 'evidence_ref',
    'evidence_stock_snapshot_id', 'evidence_raw_stock_qty', 'requested_by'];
  inv constant text := 'STOCK_ADJUST_REQUEST_INVALID';
  extra text; rid text; dig text; prev ship_writer.stock_adjustments%ROWTYPE;
  pool_id text; wh text; sk text; co text; e_epoch bigint; e_ver bigint; e_open bigint; e_pv bigint; orig bigint; dl bigint;
  rcode text; rtext text; ekind text; eref text; esnap text; eraw text; who text; key text;
  pl ship.stock_pools%ROWTYPE; w ship_writer.pool_writers%ROWTYPE; o ship_writer.authority_openings%ROWTYPE; lg jsonb; ob jsonb; rd jsonb; rc jsonb; a_id bigint;
BEGIN
  IF p IS NULL OR jsonb_typeof(p) IS DISTINCT FROM 'object' THEN PERFORM audit.km_raise(inv, 'request is not a JSON object'); END IF;
  SELECT string_agg(k, ',' ORDER BY k) INTO extra FROM jsonb_object_keys(p) AS k WHERE NOT (k = ANY (keys));
  IF extra IS NOT NULL THEN PERFORM audit.km_raise(inv, 'unknown keys ' || extra); END IF;
  rid := ship_writer.req_text(p, 'request_id', inv);
  IF rid !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$' THEN PERFORM audit.km_raise(inv, 'request_id format'); END IF;
  pool_id := ship_writer.req_text(p, 'stock_pool_id', inv); wh := ship_writer.req_text(p, 'warehouse_id', inv);
  sk := ship_writer.req_text(p, 'sku', inv); co := ship_writer.req_text(p, 'stock_owner_company', inv);
  e_epoch := ship_writer.req_int(p, 'expected_writer_epoch', inv); e_ver := ship_writer.req_int(p, 'expected_registry_version', inv);
  e_open := ship_writer.req_int(p, 'expected_opening_id', inv); e_pv := ship_writer.req_int(p, 'expected_pool_version', inv);
  orig := ship_writer.req_int(p, 'original_on_hand', inv); dl := ship_writer.req_int(p, 'delta', inv);
  rcode := ship_writer.req_text(p, 'reason_code', inv); rtext := ship_writer.req_text(p, 'reason_text', inv);
  ekind := ship_writer.req_text(p, 'evidence_kind', inv); eref := ship_writer.req_text(p, 'evidence_ref', inv);
  who := ship_writer.req_text(p, 'requested_by', inv);
  IF rcode NOT IN ('PHYSICAL_COUNT', 'DAMAGE', 'FOUND', 'GS_OBSERVED_CORRECTION') OR length(rtext) > 200 THEN PERFORM audit.km_raise(inv, 'reason'); END IF;
  IF ekind NOT IN ('COUNT_SHEET', 'DAMAGE_REPORT', 'GS_READING') OR eref !~ '^SYN-[A-Za-z0-9._:-]{1,120}$' THEN PERFORM audit.km_raise(inv, 'evidence'); END IF;
  IF ekind = 'GS_READING' THEN
    esnap := ship_writer.req_text(p, 'evidence_stock_snapshot_id', inv); eraw := ship_writer.req_text(p, 'evidence_raw_stock_qty', inv);
  ELSIF p ? 'evidence_stock_snapshot_id' OR p ? 'evidence_raw_stock_qty' THEN
    PERFORM audit.km_raise(inv, 'a GS reading reference belongs to evidence_kind GS_READING only');
  END IF;
  IF who !~ '^SYN-[A-Za-z0-9._:-]{1,120}$' THEN PERFORM audit.km_raise(inv, 'synthetic principals only'); END IF;
  IF dl = 0 THEN PERFORM audit.km_raise(inv, 'delta 0'); END IF;
  dig := md5(p::text);
  key := wh || '|' || sk;

  PERFORM pg_advisory_xact_lock(hashtextextended('km.stock_adjust_request|' || rid, 0));
  SELECT * INTO prev FROM ship_writer.stock_adjustments WHERE request_id = rid;
  IF FOUND THEN
    IF prev.request_digest <> dig THEN PERFORM audit.km_raise('STOCK_ADJUST_REQUEST_ID_REUSED', rid); END IF;
    RETURN prev.receipt || jsonb_build_object('replay', true, 'adjustment_id', prev.adjustment_id,
      'decided', EXISTS (SELECT 1 FROM ship_writer.stock_adjustment_decisions x WHERE x.adjustment_id = prev.adjustment_id));
  END IF;

  -- lock order: pool row, then registry row (0024)
  SELECT * INTO pl FROM ship.stock_pools WHERE stock_pool_id = pool_id FOR UPDATE;
  IF NOT FOUND THEN PERFORM audit.km_raise('STOCK_ADJUST_POOL_NOT_FOUND', pool_id); END IF;
  IF pl.warehouse_id <> wh OR pl.sku <> sk OR pl.stock_owner_company <> co THEN PERFORM audit.km_raise('STOCK_ADJUST_POOL_MISMATCH', key || ' pool ' || pool_id); END IF;
  IF NOT EXISTS (SELECT 1 FROM ship_writer.adjust_principals a WHERE a.principal_id = who AND a.capability = 'STOCK_ADJUST_REQUEST' AND a.stock_owner_company = co AND a.warehouse_id = wh) THEN
    PERFORM audit.km_raise('STOCK_ADJUST_REQUESTER_NOT_AUTHORIZED', who || ' for ' || co || ' / ' || wh);
  END IF;
  SELECT * INTO w FROM ship_writer.pool_writers WHERE warehouse_id = wh AND sku = sk FOR SHARE;
  IF NOT FOUND THEN PERFORM audit.km_raise('STOCK_ADJUST_POOL_UNREGISTERED', key); END IF;
  IF w.stock_pool_id <> pool_id OR w.stock_owner_company <> co THEN PERFORM audit.km_raise('STOCK_ADJUST_POOL_MISMATCH', key || ' registered as ' || w.stock_pool_id); END IF;
  -- GS differences never change the opening: only a Server-held pool (SERVER_ACTIVE with an opening) takes an adjustment
  IF w.writer_state <> 'SERVER_ACTIVE' THEN PERFORM audit.km_raise('STOCK_ADJUST_POOL_NOT_SERVER_ACTIVE', key || ' state ' || w.writer_state); END IF;
  SELECT * INTO o FROM ship_writer.authority_openings WHERE stock_pool_id = pool_id AND writer_epoch = w.writer_epoch;
  IF NOT FOUND THEN PERFORM audit.km_raise('STOCK_ADJUST_OPENING_MISSING', key || ' epoch ' || w.writer_epoch); END IF;
  IF w.writer_epoch <> e_epoch OR w.row_version <> e_ver OR o.opening_id <> e_open THEN
    PERFORM audit.km_raise('STOCK_ADJUST_BASIS_STALE', key || ' epoch ' || w.writer_epoch || ' version ' || w.row_version || ' opening ' || o.opening_id);
  END IF;
  IF pl.on_hand_qty IS NULL THEN PERFORM audit.km_raise('STOCK_ADJUST_POOL_QTY_UNKNOWN', pool_id); END IF;
  IF pl.pool_version <> e_pv OR pl.on_hand_qty <> orig THEN
    PERFORM audit.km_raise('STOCK_ADJUST_VERSION_DRIFT', pool_id || ' now ' || pl.on_hand_qty || ' v' || pl.pool_version || ' stated ' || orig || ' v' || e_pv);
  END IF;
  lg := ship_writer.server_ledger(pool_id);
  IF NOT coalesce((lg->>'ledger_ok')::boolean, false) THEN PERFORM audit.km_raise('STOCK_ADJUST_LEDGER_MISMATCH', pool_id || ' ' || lg::text); END IF;
  ob := ship_writer.external_observation(pool_id);
  IF ob->>'class' = 'UNKNOWN' THEN PERFORM audit.km_raise('STOCK_ADJUST_SOURCE_UNKNOWN', pool_id || ' ' || ob::text); END IF;
  IF ob->>'class' = 'LEGACY_MOVED' THEN PERFORM audit.km_raise('STOCK_ADJUST_LEGACY_MOVED', pool_id || ' ' || ob::text); END IF;
  IF pl.on_hand_qty + dl < 0 THEN PERFORM audit.km_raise('STOCK_ADJUST_NEGATIVE_STOCK', pool_id || ' ' || pl.on_hand_qty || ' + ' || dl); END IF;
  IF pl.on_hand_qty + dl < pl.reserved_qty THEN PERFORM audit.km_raise('STOCK_ADJUST_BELOW_RESERVED', pool_id || ' ' || pl.on_hand_qty || ' + ' || dl || ' < reserved ' || pl.reserved_qty); END IF;
  IF ekind = 'GS_READING' THEN
    rd := ship_writer.source_reading(w.stock_domain, wh, sk);
    IF rd->>'status' IS DISTINCT FROM 'OK' OR rd->>'stock_snapshot_id' IS DISTINCT FROM esnap OR rd->>'raw_stock_qty' IS DISTINCT FROM eraw THEN
      PERFORM audit.km_raise('STOCK_ADJUST_EVIDENCE_STALE', pool_id || ' GS reading named ' || esnap || ' / ' || eraw || ' is not the current head reading');
    END IF;
  END IF;
  rc := jsonb_build_object('outcome', 'PENDING_APPROVAL', 'reason', 'STOCK_ADJUSTMENT_PENDING_APPROVAL', 'replay', false, 'request_id', rid,
    'stock_pool_id', pool_id, 'writer_epoch', w.writer_epoch, 'registry_version', w.row_version, 'opening_id', o.opening_id,
    'pool_version_seen', pl.pool_version, 'original_on_hand', pl.on_hand_qty, 'reserved_seen', pl.reserved_qty, 'delta', dl,
    'on_hand_if_applied', pl.on_hand_qty + dl, 'external_class_seen', ob->>'class', 'requested_by', who, 'candidate_status', 'CANDIDATE_NOT_LIVE');
  INSERT INTO ship_writer.stock_adjustments (request_id, request_digest, stock_pool_id, warehouse_id, sku, stock_owner_company, writer_epoch, registry_version, opening_id,
      pool_version_seen, on_hand_seen, reserved_seen, delta, reason_code, reason_text, evidence_kind, evidence_ref, evidence_stock_snapshot_id, evidence_raw_stock_qty,
      external_class_seen, requested_by, receipt)
    VALUES (rid, dig, pool_id, wh, sk, co, w.writer_epoch, w.row_version, o.opening_id, pl.pool_version, pl.on_hand_qty, pl.reserved_qty, dl, rcode, rtext, ekind, eref,
      esnap, eraw, ob->>'class', who, rc)
    RETURNING adjustment_id INTO a_id;
  RETURN rc || jsonb_build_object('adjustment_id', a_id, 'decided', false);
END $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 5. approve (= apply). The only place in this migration that moves a pool.
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ship_writer.stock_adjust_approve(p jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  keys constant text[] := ARRAY['request_id', 'adjustment_id', 'expected_pool_version', 'approver_id', 'approval_ref'];
  inv constant text := 'STOCK_ADJUST_REQUEST_INVALID';
  extra text; rid text; dig text; prev ship_writer.stock_adjustment_decisions%ROWTYPE; a ship_writer.stock_adjustments%ROWTYPE;
  a_id bigint; e_pv bigint; appr text; aref text;
  pl ship.stock_pools%ROWTYPE; w ship_writer.pool_writers%ROWTYPE; o ship_writer.authority_openings%ROWTYPE; lg jsonb; ob jsonb; rc jsonb; d_id bigint;
BEGIN
  IF p IS NULL OR jsonb_typeof(p) IS DISTINCT FROM 'object' THEN PERFORM audit.km_raise(inv, 'request is not a JSON object'); END IF;
  SELECT string_agg(k, ',' ORDER BY k) INTO extra FROM jsonb_object_keys(p) AS k WHERE NOT (k = ANY (keys));
  IF extra IS NOT NULL THEN PERFORM audit.km_raise(inv, 'unknown keys ' || extra); END IF;
  rid := ship_writer.req_text(p, 'request_id', inv);
  IF rid !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$' THEN PERFORM audit.km_raise(inv, 'request_id format'); END IF;
  a_id := ship_writer.req_int(p, 'adjustment_id', inv); e_pv := ship_writer.req_int(p, 'expected_pool_version', inv);
  appr := ship_writer.req_text(p, 'approver_id', inv);
  aref := ship_writer.req_text(p, 'approval_ref', 'STOCK_ADJUST_APPROVAL_REF_REQUIRED');
  IF appr !~ '^SYN-[A-Za-z0-9._:-]{1,120}$' THEN PERFORM audit.km_raise(inv, 'synthetic principals only'); END IF;
  IF aref !~ '^SYN-[A-Za-z0-9._:-]{1,120}$' THEN PERFORM audit.km_raise('STOCK_ADJUST_APPROVAL_REF_REQUIRED', 'approval_ref must be SYN-'); END IF;
  dig := md5(p::text);

  PERFORM pg_advisory_xact_lock(hashtextextended('km.stock_adjust_approve|' || rid, 0));
  SELECT * INTO prev FROM ship_writer.stock_adjustment_decisions WHERE request_id = rid;
  IF FOUND THEN
    IF prev.request_digest <> dig THEN PERFORM audit.km_raise('STOCK_ADJUST_REQUEST_ID_REUSED', rid); END IF;
    RETURN prev.receipt || jsonb_build_object('replay', true, 'decision_id', prev.decision_id);
  END IF;
  SELECT * INTO a FROM ship_writer.stock_adjustments WHERE adjustment_id = a_id;
  IF NOT FOUND THEN PERFORM audit.km_raise('STOCK_ADJUST_NOT_FOUND', a_id::text); END IF;

  -- lock order: pool row, then registry row (0024); every check below runs under the pool lock
  SELECT * INTO pl FROM ship.stock_pools WHERE stock_pool_id = a.stock_pool_id FOR UPDATE;
  IF NOT FOUND THEN PERFORM audit.km_raise('STOCK_ADJUST_POOL_NOT_FOUND', a.stock_pool_id); END IF;
  IF EXISTS (SELECT 1 FROM ship_writer.stock_adjustment_decisions x WHERE x.adjustment_id = a_id) THEN
    PERFORM audit.km_raise('STOCK_ADJUST_ALREADY_DECIDED', a_id::text);
  END IF;
  IF appr = a.requested_by THEN PERFORM audit.km_raise('STOCK_ADJUST_SOD', appr); END IF;
  IF NOT EXISTS (SELECT 1 FROM ship_writer.adjust_principals x WHERE x.principal_id = appr AND x.capability = 'STOCK_ADJUST_APPROVE'
                 AND x.stock_owner_company = a.stock_owner_company AND x.warehouse_id = a.warehouse_id) THEN
    PERFORM audit.km_raise('STOCK_ADJUST_APPROVER_NOT_AUTHORIZED', appr || ' for ' || a.stock_owner_company || ' / ' || a.warehouse_id);
  END IF;
  SELECT * INTO w FROM ship_writer.pool_writers WHERE warehouse_id = a.warehouse_id AND sku = a.sku FOR SHARE;
  IF NOT FOUND OR w.stock_pool_id <> a.stock_pool_id THEN PERFORM audit.km_raise('STOCK_ADJUST_POOL_UNREGISTERED', a.warehouse_id || '|' || a.sku); END IF;
  IF w.writer_state <> 'SERVER_ACTIVE' THEN PERFORM audit.km_raise('STOCK_ADJUST_POOL_NOT_SERVER_ACTIVE', a.stock_pool_id || ' state ' || w.writer_state); END IF;
  SELECT * INTO o FROM ship_writer.authority_openings WHERE stock_pool_id = a.stock_pool_id AND writer_epoch = w.writer_epoch;
  IF NOT FOUND THEN PERFORM audit.km_raise('STOCK_ADJUST_OPENING_MISSING', a.stock_pool_id || ' epoch ' || w.writer_epoch); END IF;
  IF w.writer_epoch <> a.writer_epoch OR w.row_version <> a.registry_version OR o.opening_id <> a.opening_id THEN
    PERFORM audit.km_raise('STOCK_ADJUST_BASIS_STALE', a.stock_pool_id || ' requested at epoch ' || a.writer_epoch || ' version ' || a.registry_version || ' opening ' || a.opening_id);
  END IF;
  IF pl.on_hand_qty IS NULL THEN PERFORM audit.km_raise('STOCK_ADJUST_POOL_QTY_UNKNOWN', a.stock_pool_id); END IF;
  IF pl.pool_version <> a.pool_version_seen OR pl.pool_version <> e_pv OR pl.on_hand_qty <> a.on_hand_seen THEN
    PERFORM audit.km_raise('STOCK_ADJUST_VERSION_DRIFT', a.stock_pool_id || ' now ' || pl.on_hand_qty || ' v' || pl.pool_version || ' requested at ' || a.on_hand_seen || ' v' || a.pool_version_seen || ' approver stated v' || e_pv);
  END IF;
  lg := ship_writer.server_ledger(a.stock_pool_id);
  IF NOT coalesce((lg->>'ledger_ok')::boolean, false) THEN PERFORM audit.km_raise('STOCK_ADJUST_LEDGER_MISMATCH', a.stock_pool_id || ' ' || lg::text); END IF;
  ob := ship_writer.external_observation(a.stock_pool_id);
  IF ob->>'class' = 'UNKNOWN' THEN PERFORM audit.km_raise('STOCK_ADJUST_SOURCE_UNKNOWN', a.stock_pool_id || ' ' || ob::text); END IF;
  IF ob->>'class' = 'LEGACY_MOVED' THEN PERFORM audit.km_raise('STOCK_ADJUST_LEGACY_MOVED', a.stock_pool_id || ' ' || ob::text); END IF;
  IF pl.on_hand_qty + a.delta < 0 THEN PERFORM audit.km_raise('STOCK_ADJUST_NEGATIVE_STOCK', a.stock_pool_id); END IF;
  IF pl.on_hand_qty + a.delta < pl.reserved_qty THEN PERFORM audit.km_raise('STOCK_ADJUST_BELOW_RESERVED', a.stock_pool_id || ' reserved ' || pl.reserved_qty); END IF;

  UPDATE ship.stock_pools SET on_hand_qty = on_hand_qty + a.delta, pool_version = pool_version + 1 WHERE stock_pool_id = a.stock_pool_id;
  rc := jsonb_build_object('outcome', 'APPLIED', 'reason', 'STOCK_ADJUSTMENT_APPLIED', 'replay', false, 'request_id', rid, 'adjustment_id', a_id,
    'stock_pool_id', a.stock_pool_id, 'writer_epoch', w.writer_epoch, 'opening_id', o.opening_id, 'delta', a.delta,
    'on_hand_before', pl.on_hand_qty, 'on_hand_after', pl.on_hand_qty + a.delta, 'reserved_at', pl.reserved_qty,
    'pool_version_before', pl.pool_version, 'pool_version_after', pl.pool_version + 1, 'requested_by', a.requested_by, 'approver_id', appr, 'approval_ref', aref,
    'candidate_status', 'CANDIDATE_NOT_LIVE');
  INSERT INTO ship_writer.stock_adjustment_decisions (adjustment_id, request_id, request_digest, stock_pool_id, decision, approver_id, approval_ref, writer_epoch,
      registry_version, opening_id, delta, on_hand_before, on_hand_after, reserved_at, pool_version_before, pool_version_after, receipt)
    VALUES (a_id, rid, dig, a.stock_pool_id, 'APPLIED', appr, aref, w.writer_epoch, w.row_version, o.opening_id, a.delta, pl.on_hand_qty, pl.on_hand_qty + a.delta,
      pl.reserved_qty, pl.pool_version, pl.pool_version + 1, rc)
    RETURNING decision_id INTO d_id;
  RETURN rc || jsonb_build_object('decision_id', d_id, 'ledger_after', ship_writer.server_ledger(a.stock_pool_id) -> 'status',
    'external_class_after', ship_writer.external_observation(a.stock_pool_id) -> 'class');
END $$;
