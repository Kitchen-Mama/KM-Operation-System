-- tests/t07_outbox_txn_audit.sql : receipts UNIQUE, core change + receipt + outbox in one transaction (commit and
-- rollback), outbox CAS / epoch / delivered immutability, audit append-only.
SELECT pg_temp.eq('T07.1 receipt inserted',
  pg_temp.rows($$INSERT INTO outbox.command_receipts (command_type, idempotency_key, intent_hash, outcome_class)
                 VALUES ('SYN.shipment.update', 'SYN-KEY-1', repeat('1', 64), 'COMMITTED')$$), 1::bigint);
SELECT pg_temp.expect_error('T07.2 same (command_type, idempotency_key) refused -> app compares intent_hash',
  $$INSERT INTO outbox.command_receipts (command_type, idempotency_key, intent_hash, outcome_class)
    VALUES ('SYN.shipment.update', 'SYN-KEY-1', repeat('2', 64), 'COMMITTED')$$, '23505');
SELECT pg_temp.eq('T07.3 same key under another command_type is a different receipt',
  pg_temp.rows($$INSERT INTO outbox.command_receipts (command_type, idempotency_key, intent_hash, outcome_class)
                 VALUES ('SYN.shipment.confirm', 'SYN-KEY-1', repeat('1', 64), 'ACCEPTED')$$), 1::bigint);
SELECT pg_temp.expect_error('T07.4 settled receipt outcome cannot change',
  $$UPDATE outbox.command_receipts SET outcome_class = 'UNKNOWN', version = version + 1 WHERE command_type = 'SYN.shipment.update'$$, 'RECEIPT_OUTCOME_SETTLED');
SELECT pg_temp.expect_error('T07.5 receipt intent hash immutable',
  $$UPDATE outbox.command_receipts SET intent_hash = repeat('3', 64), version = version + 1 WHERE command_type = 'SYN.shipment.confirm'$$, 'RECEIPT_IDENTITY_IMMUTABLE');

-- One transaction: core CAS + receipt + outbox. Failure at the end rolls back all three.
SELECT pg_temp.expect_error('T07.6 failing transaction (outbox dedupe clash) raises',
  $$UPDATE core.shipments SET status = 'SYN-CONFIRMED', sys_row_version = sys_row_version + 1 WHERE shipment_id = 'SYN-SH-0001' AND sys_row_version = 1;
    INSERT INTO outbox.command_receipts (command_type, idempotency_key, intent_hash, outcome_class) VALUES ('SYN.shipment.confirm', 'SYN-KEY-2', repeat('4', 64), 'COMMITTED');
    INSERT INTO outbox.outbox_events (event_type, aggregate_type, aggregate_id, dedupe_key, payload) VALUES ('SYN.doc', 'shipment', 'SYN-SH-0001', 'SYN-DEDUPE-1', '{}');
    INSERT INTO outbox.outbox_events (event_type, aggregate_type, aggregate_id, dedupe_key, payload) VALUES ('SYN.doc', 'shipment', 'SYN-SH-0001', 'SYN-DEDUPE-1', '{}')$$,
  '23505');
SELECT pg_temp.eq('T07.7 rollback: shipment unchanged', (SELECT status || '@' || sys_row_version FROM core.shipments WHERE shipment_id = 'SYN-SH-0001'), 'draft@1'::text);
SELECT pg_temp.eq('T07.8 rollback: no receipt SYN-KEY-2', (SELECT count(*) FROM outbox.command_receipts WHERE idempotency_key = 'SYN-KEY-2'), 0::bigint);
SELECT pg_temp.eq('T07.9 rollback: no outbox event', (SELECT count(*) FROM outbox.outbox_events), 0::bigint);
-- same unit of work without the clash commits all three
DO $$
BEGIN
  UPDATE core.shipments SET status = 'SYN-CONFIRMED', sys_row_version = sys_row_version + 1 WHERE shipment_id = 'SYN-SH-0001' AND sys_row_version = 1;
  INSERT INTO outbox.command_receipts (command_type, idempotency_key, intent_hash, outcome_class) VALUES ('SYN.shipment.confirm', 'SYN-KEY-2', repeat('4', 64), 'COMMITTED');
  INSERT INTO outbox.outbox_events (event_type, aggregate_type, aggregate_id, dedupe_key, payload, command_receipt_id)
  SELECT 'SYN.doc', 'shipment', 'SYN-SH-0001', 'SYN-DEDUPE-1', '{}', r.receipt_id FROM outbox.command_receipts r WHERE r.idempotency_key = 'SYN-KEY-2';
END $$;
SELECT pg_temp.ok('T07.10 commit: shipment, receipt and outbox all present',
  (SELECT sys_row_version = 2 FROM core.shipments WHERE shipment_id = 'SYN-SH-0001')
  AND EXISTS (SELECT 1 FROM outbox.outbox_events e JOIN outbox.command_receipts r ON r.receipt_id = e.command_receipt_id WHERE r.idempotency_key = 'SYN-KEY-2'));
SELECT pg_temp.expect_error('T07.11 outbox FK to an unknown receipt refused',
  $$INSERT INTO outbox.outbox_events (event_type, aggregate_type, aggregate_id, dedupe_key, payload, command_receipt_id)
    VALUES ('SYN.doc', 'shipment', 'SYN-SH-0001', 'SYN-DEDUPE-9', '{}', gen_random_uuid())$$, '23503');
-- outbox claim with epoch (CAS)
SELECT pg_temp.eq('T07.12 claim PENDING -> CLAIMED with epoch 1 (CAS on version)',
  pg_temp.rows($$UPDATE outbox.outbox_events SET state = 'CLAIMED', claim_epoch = claim_epoch + 1, lease_owner = 'SYN-W1',
                 lease_expires_at = now() + interval '1 minute', attempts = attempts + 1, version = version + 1
                 WHERE dedupe_key = 'SYN-DEDUPE-1' AND version = 1 AND state = 'PENDING'$$), 1::bigint);
SELECT pg_temp.eq('T07.13 concurrent claim with old version -> 0 rows',
  pg_temp.rows($$UPDATE outbox.outbox_events SET state = 'CLAIMED', claim_epoch = claim_epoch + 1, lease_owner = 'SYN-W2',
                 lease_expires_at = now() + interval '1 minute', version = version + 1 WHERE dedupe_key = 'SYN-DEDUPE-1' AND version = 1$$), 0::bigint);
SELECT pg_temp.expect_error('T07.14 claim epoch cannot go back',
  $$UPDATE outbox.outbox_events SET claim_epoch = 0, version = version + 1 WHERE dedupe_key = 'SYN-DEDUPE-1'$$, 'OUTBOX_STALE_EPOCH');
SELECT pg_temp.expect_error('T07.15 CLAIMED needs a lease owner',
  $$UPDATE outbox.outbox_events SET lease_owner = NULL, version = version + 1 WHERE dedupe_key = 'SYN-DEDUPE-1'$$, '23514');
SELECT pg_temp.eq('T07.16 deliver',
  pg_temp.rows($$UPDATE outbox.outbox_events SET state = 'DELIVERED', delivered_at = now(), version = version + 1 WHERE dedupe_key = 'SYN-DEDUPE-1' AND version = 2$$), 1::bigint);
SELECT pg_temp.expect_error('T07.17 DELIVERED is immutable',
  $$UPDATE outbox.outbox_events SET state = 'PENDING', delivered_at = NULL, version = version + 1 WHERE dedupe_key = 'SYN-DEDUPE-1'$$, 'OUTBOX_DELIVERED_IMMUTABLE');
SELECT pg_temp.expect_error('T07.18 outbox rows never deleted', $$DELETE FROM outbox.outbox_events$$, 'APPEND_ONLY_TABLE');
-- audit
SELECT pg_temp.eq('T07.19 audit row', pg_temp.rows($$INSERT INTO audit.audit_log (actor_id, actor_kind, action_id, entity_type, entity_id, decision_code)
                 VALUES ('SYN-ACTOR-1', 'synthetic_test', 'SYN-ACT', 'shipment', 'SYN-SH-0001', 'SYN_ALLOWED')$$), 1::bigint);
SELECT pg_temp.expect_error('T07.20 audit UPDATE refused', $$UPDATE audit.audit_log SET decision_code = 'X'$$, 'APPEND_ONLY_TABLE');
SELECT pg_temp.expect_error('T07.21 audit DELETE refused', $$DELETE FROM audit.audit_log$$, 'APPEND_ONLY_TABLE');
SELECT pg_temp.expect_error('T07.22 audit TRUNCATE refused', $$TRUNCATE audit.audit_log$$, 'APPEND_ONLY_TABLE');
