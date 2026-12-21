-- tests/t06_jobs_cas_fencing.sql : PO document job registry - lease/fencing, CAS, transitions, pins, J6 claim,
-- local artifact create-if-absent. Synthetic ids only. Not a renderer test; no Drive.
CREATE TEMP TABLE t6 (k text PRIMARY KEY, v bigint);

-- worker A acquires the PO lease
INSERT INTO t6 SELECT 'tokA', token FROM jobs.lease_acquire('po:SYN-PO-0001', 'SYN-WORKER-A', 60000) WHERE ok;
SELECT pg_temp.eq('T06.1 worker A got a lease', (SELECT count(*) FROM t6 WHERE k = 'tokA'), 1::bigint);
SELECT pg_temp.ok('T06.2 second acquire while held is BUSY',
  (SELECT NOT ok AND holder = 'SYN-WORKER-A' FROM jobs.lease_acquire('po:SYN-PO-0001', 'SYN-WORKER-B', 60000)));
SELECT pg_temp.expect_error('T06.3 TTL out of range refused', $$SELECT * FROM jobs.lease_acquire('po:SYN-PO-0009', 'SYN-W', 0)$$, 'LEASE_TTL_INVALID');

SELECT pg_temp.expect_error('T06.4 insert without the current lease token refused',
  format($$INSERT INTO jobs.po_document_job (request_id, command, purchase_order_id, purchase_order_id_kind, state, version, fence_token, request_canonical)
           VALUES ('SYN-REQ-1', 'PO_DOCUMENT_GENERATE_V1', 'SYN-PO-0001', 'string', 'RESERVED', 1, %s, '{"syn":1}')$$, (SELECT v FROM t6 WHERE k = 'tokA') + 1000),
  'LEASE_NOT_HELD');
SELECT pg_temp.expect_error('T06.5 insert in a non-initial state refused',
  format($$INSERT INTO jobs.po_document_job (request_id, command, purchase_order_id, purchase_order_id_kind, state, version, fence_token, request_canonical)
           VALUES ('SYN-REQ-1', 'PO_DOCUMENT_GENERATE_V1', 'SYN-PO-0001', 'string', 'DONE', 1, %s, '{"syn":1}')$$, (SELECT v FROM t6 WHERE k = 'tokA')),
  'JOB_ILLEGAL_TRANSITION');
SELECT pg_temp.eq('T06.6 RESERVED insert under the lease',
  pg_temp.rows(format($$INSERT INTO jobs.po_document_job (request_id, command, purchase_order_id, purchase_order_id_kind, state, version, fence_token,
           request_canonical, last_worker_id, current_attempt_no, last_write_id)
           VALUES ('SYN-REQ-1', 'PO_DOCUMENT_GENERATE_V1', 'SYN-PO-0001', 'string', 'RESERVED', 1, %s, '{"syn":1}', 'SYN-WORKER-A', 1, 'w1')$$,
           (SELECT v FROM t6 WHERE k = 'tokA'))), 1::bigint);
SELECT pg_temp.eq('T06.7 request_sha256 computed by the DB',
  (SELECT request_sha256 FROM jobs.po_document_job WHERE request_id = 'SYN-REQ-1'), encode(sha256(convert_to('{"syn":1}', 'UTF8')), 'hex'));
SELECT pg_temp.expect_error('T06.8 request PK: same request_id twice',
  format($$INSERT INTO jobs.po_document_job (request_id, command, purchase_order_id, purchase_order_id_kind, state, version, fence_token, request_canonical)
           VALUES ('SYN-REQ-1', 'PO_DOCUMENT_GENERATE_V1', 'SYN-PO-0001', 'string', 'RESERVED', 1, %s, '{"syn":2}')$$, (SELECT v FROM t6 WHERE k = 'tokA')),
  '23505');
SELECT pg_temp.eq('T06.9 attempt 1 opened',
  pg_temp.rows(format($$INSERT INTO jobs.po_document_attempt (request_id, attempt_no, worker_id, fence_token) VALUES ('SYN-REQ-1', 1, 'SYN-WORKER-A', %s)$$,
               (SELECT v FROM t6 WHERE k = 'tokA'))), 1::bigint);
SELECT pg_temp.expect_error('T06.10 second OPEN attempt refused',
  format($$INSERT INTO jobs.po_document_attempt (request_id, attempt_no, worker_id, fence_token) VALUES ('SYN-REQ-1', 2, 'SYN-WORKER-A', %s)$$,
         (SELECT v FROM t6 WHERE k = 'tokA')), '23505');
SELECT pg_temp.expect_error('T06.11 RESERVED -> DONE is illegal',
  format($$UPDATE jobs.po_document_job SET state = 'DONE', version = version + 1, fence_token = %s, artifact = '{}', receipt = '{}',
           render_key = 'POJOB1:SYN-REQ-1:x', source_digest_sha256 = repeat('a', 64), source_digest_format = 'SYN_FMT' WHERE request_id = 'SYN-REQ-1'$$,
         (SELECT v FROM t6 WHERE k = 'tokA')), 'JOB_ILLEGAL_TRANSITION');
SELECT pg_temp.expect_error('T06.12 RENDER_PENDING without the strong source digest refused (legacy CS alone is not enough)',
  format($$UPDATE jobs.po_document_job SET state = 'RENDER_PENDING', version = version + 1, fence_token = %s,
           render_key = 'POJOB1:SYN-REQ-1:CS0000ABCD', legacy_source_checksum = 'CS0000ABCD' WHERE request_id = 'SYN-REQ-1'$$,
         (SELECT v FROM t6 WHERE k = 'tokA')), '23514');
SELECT pg_temp.expect_error('T06.13 update without version increment refused',
  format($$UPDATE jobs.po_document_job SET reason = 'SYN' , fence_token = %s WHERE request_id = 'SYN-REQ-1'$$, (SELECT v FROM t6 WHERE k = 'tokA')),
  'JOB_VERSION_NOT_INCREMENTED');
SELECT pg_temp.eq('T06.14 CAS RESERVED -> RENDER_PENDING with pins (expect_version 1)',
  pg_temp.rows(format($$UPDATE jobs.po_document_job SET state = 'RENDER_PENDING', version = version + 1, fence_token = %s, last_write_id = 'w2',
           render_key = 'POJOB1:SYN-REQ-1:CS0000ABCD', legacy_source_checksum = 'CS0000ABCD',
           source_digest_sha256 = repeat('a', 64), source_digest_format = 'SYN_RENDER_INPUT_V1', source_version = 'SYN-SRC-V1', file_name = 'SYN.pdf'
           WHERE request_id = 'SYN-REQ-1' AND version = 1$$, (SELECT v FROM t6 WHERE k = 'tokA'))), 1::bigint);
SELECT pg_temp.eq('T06.15 CAS with stale expect_version -> 0 rows',
  pg_temp.rows(format($$UPDATE jobs.po_document_job SET state = 'RETRYABLE', version = version + 1, fence_token = %s WHERE request_id = 'SYN-REQ-1' AND version = 1$$,
               (SELECT v FROM t6 WHERE k = 'tokA'))), 0::bigint);
SELECT pg_temp.expect_error('T06.16 pinned strong digest cannot be rewritten (drift -> REFUSED, never overwrite)',
  format($$UPDATE jobs.po_document_job SET state = 'RETRYABLE', version = version + 1, fence_token = %s, source_digest_sha256 = repeat('b', 64)
           WHERE request_id = 'SYN-REQ-1'$$, (SELECT v FROM t6 WHERE k = 'tokA')), 'SOURCE_PIN_IMMUTABLE');
SELECT pg_temp.expect_error('T06.17 pinned legacy checksum cannot be rewritten',
  format($$UPDATE jobs.po_document_job SET state = 'RETRYABLE', version = version + 1, fence_token = %s, legacy_source_checksum = 'CS1111ABCD'
           WHERE request_id = 'SYN-REQ-1'$$, (SELECT v FROM t6 WHERE k = 'tokA')), 'SOURCE_PIN_IMMUTABLE');

-- lease expiry + takeover: A's lease is replaced by a 1 ms lease, it expires, B takes over
SELECT pg_temp.ok('T06.18 A releases and re-acquires with a 1 ms TTL',
  jobs.lease_release('po:SYN-PO-0001', (SELECT v FROM t6 WHERE k = 'tokA')));
UPDATE t6 SET v = (SELECT token FROM jobs.lease_acquire('po:SYN-PO-0001', 'SYN-WORKER-A', 1)) WHERE k = 'tokA';
SELECT pg_sleep(0.05);
INSERT INTO t6 SELECT 'tokB', token FROM jobs.lease_acquire('po:SYN-PO-0001', 'SYN-WORKER-B', 60000) WHERE ok AND took_over;
SELECT pg_temp.eq('T06.19 B took over the expired lease', (SELECT count(*) FROM t6 WHERE k = 'tokB'), 1::bigint);
SELECT pg_temp.ok('T06.20 fencing tokens strictly increase', (SELECT (SELECT v FROM t6 WHERE k = 'tokB') > (SELECT v FROM t6 WHERE k = 'tokA')));
SELECT pg_temp.expect_error('T06.21 stale worker A cannot continue writing (old token)',
  format($$UPDATE jobs.po_document_job SET state = 'HOLD_UNKNOWN', version = version + 1, fence_token = %s WHERE request_id = 'SYN-REQ-1'$$,
         (SELECT v FROM t6 WHERE k = 'tokA')), 'REGISTRY_STALE_FENCE');
SELECT pg_temp.expect_error('T06.22 stale worker A cannot close its attempt',
  format($$UPDATE jobs.po_document_attempt SET outcome = 'ABANDONED_BEFORE_RENDER', closed_at = now(), fence_token = %s WHERE request_id = 'SYN-REQ-1' AND attempt_no = 1$$,
         (SELECT v FROM t6 WHERE k = 'tokA')), 'REGISTRY_STALE_FENCE');
SELECT pg_temp.eq('T06.23 B (current token) moves RENDER_PENDING -> HOLD_UNKNOWN',
  pg_temp.rows(format($$UPDATE jobs.po_document_job SET state = 'HOLD_UNKNOWN', version = version + 1, fence_token = %s, last_worker_id = 'SYN-WORKER-B'
           WHERE request_id = 'SYN-REQ-1' AND version = 2$$, (SELECT v FROM t6 WHERE k = 'tokB'))), 1::bigint);
SELECT pg_temp.eq('T06.24 B closes attempt 1 as taken over',
  pg_temp.rows(format($$UPDATE jobs.po_document_attempt SET outcome = 'TAKEN_OVER', closed_at = now(), fence_token = %s WHERE request_id = 'SYN-REQ-1' AND attempt_no = 1$$,
               (SELECT v FROM t6 WHERE k = 'tokB'))), 1::bigint);
SELECT pg_temp.expect_error('T06.25 closed attempt is immutable',
  format($$UPDATE jobs.po_document_attempt SET outcome = 'DONE', fence_token = %s WHERE request_id = 'SYN-REQ-1' AND attempt_no = 1$$,
         (SELECT v FROM t6 WHERE k = 'tokB')), 'ATTEMPT_CLOSED_IMMUTABLE');

-- local artifact adapter: create-if-absent per render key
SELECT pg_temp.eq('T06.26 local artifact created once',
  pg_temp.rows($$INSERT INTO jobs.local_artifact (render_key, artifact_id, adapter) VALUES ('POJOB1:SYN-REQ-1:CS0000ABCD', 'SYN-ART-1', 'LOCAL_ARTIFACT_ADAPTER_NOT_DRIVE')
                 ON CONFLICT (render_key) DO NOTHING$$), 1::bigint);
SELECT pg_temp.eq('T06.27 second create with the same render key creates nothing',
  pg_temp.rows($$INSERT INTO jobs.local_artifact (render_key, artifact_id, adapter) VALUES ('POJOB1:SYN-REQ-1:CS0000ABCD', 'SYN-ART-2', 'LOCAL_ARTIFACT_ADAPTER_NOT_DRIVE')
                 ON CONFLICT (render_key) DO NOTHING$$), 0::bigint);
SELECT pg_temp.expect_error('T06.28 adapter label must say LOCAL ... NOT_DRIVE',
  $$INSERT INTO jobs.local_artifact (render_key, artifact_id, adapter) VALUES ('POJOB1:SYN-REQ-1:CS0000ABCD', 'SYN-ART-3', 'DRIVE')$$, '23514');

-- J6 candidate: one FIRST claim per PO + content digest; regeneration only by explicit command
SELECT pg_temp.eq('T06.29 FIRST content claim',
  pg_temp.rows($$INSERT INTO jobs.po_document_content_claim (purchase_order_id, content_digest_sha256, generation_no, request_id, claim_mode)
                 VALUES ('SYN-PO-0001', repeat('a', 64), 1, 'SYN-REQ-1', 'FIRST')$$), 1::bigint);
SELECT pg_temp.eq('T06.30 B inserts a second request for the same PO (RESERVED)',
  pg_temp.rows(format($$INSERT INTO jobs.po_document_job (request_id, command, purchase_order_id, purchase_order_id_kind, state, version, fence_token, request_canonical)
           VALUES ('SYN-REQ-2', 'PO_DOCUMENT_GENERATE_V1', 'SYN-PO-0001', 'string', 'RESERVED', 1, %s, '{"syn":2}')$$, (SELECT v FROM t6 WHERE k = 'tokB'))), 1::bigint);
SELECT pg_temp.expect_error('T06.31 cross-request: a new request_id cannot claim the same PO content again',
  $$INSERT INTO jobs.po_document_content_claim (purchase_order_id, content_digest_sha256, generation_no, request_id, claim_mode)
    VALUES ('SYN-PO-0001', repeat('a', 64), 1, 'SYN-REQ-2', 'FIRST')$$, '23505');
SELECT pg_temp.expect_error('T06.32 REGENERATE without an explicit command ref refused',
  $$INSERT INTO jobs.po_document_content_claim (purchase_order_id, content_digest_sha256, generation_no, request_id, claim_mode)
    VALUES ('SYN-PO-0001', repeat('a', 64), 2, 'SYN-REQ-2', 'REGENERATE')$$, '23514');
SELECT pg_temp.eq('T06.33 explicit REGENERATE (generation 2) accepted',
  pg_temp.rows($$INSERT INTO jobs.po_document_content_claim (purchase_order_id, content_digest_sha256, generation_no, request_id, claim_mode, regenerate_command_ref)
                 VALUES ('SYN-PO-0001', repeat('a', 64), 2, 'SYN-REQ-2', 'REGENERATE', 'SYN-CMD-REGEN-1')$$), 1::bigint);
SELECT pg_temp.expect_error('T06.34 one content claim per request_id (a request cannot claim a second content version)',
  $$INSERT INTO jobs.po_document_content_claim (purchase_order_id, content_digest_sha256, generation_no, request_id, claim_mode)
    VALUES ('SYN-PO-0001', repeat('c', 64), 1, 'SYN-REQ-2', 'FIRST')$$, '23505');

-- finish SYN-REQ-1: HOLD_UNKNOWN -> DONE (lookup FOUND), then terminal
SELECT pg_temp.eq('T06.35 HOLD_UNKNOWN -> DONE with artifact + receipt',
  pg_temp.rows(format($$UPDATE jobs.po_document_job SET state = 'DONE', version = version + 1, fence_token = %s,
           artifact = '{"artifact_id":"SYN-ART-1"}', receipt = '{"outcome":"DONE"}' WHERE request_id = 'SYN-REQ-1' AND version = 3$$,
           (SELECT v FROM t6 WHERE k = 'tokB'))), 1::bigint);
SELECT pg_temp.expect_error('T06.36 DONE is terminal',
  format($$UPDATE jobs.po_document_job SET state = 'RESERVED', version = version + 1, fence_token = %s WHERE request_id = 'SYN-REQ-1'$$,
         (SELECT v FROM t6 WHERE k = 'tokB')), 'JOB_TERMINAL_IMMUTABLE');
SELECT pg_temp.expect_error('T06.37 request identity immutable',
  format($$UPDATE jobs.po_document_job SET request_canonical = '{"syn":9}', version = version + 1, fence_token = %s WHERE request_id = 'SYN-REQ-2'$$,
         (SELECT v FROM t6 WHERE k = 'tokB')), 'JOB_IDENTITY_IMMUTABLE');
SELECT pg_temp.expect_error('T06.38 jobs are never deleted', $$DELETE FROM jobs.po_document_job WHERE request_id = 'SYN-REQ-1'$$, 'APPEND_ONLY_TABLE');
SELECT pg_temp.eq('T06.39 history has every transition of SYN-REQ-1',
  (SELECT string_agg(from_state || '>' || to_state, ',' ORDER BY history_id) FROM jobs.po_document_job_history WHERE request_id = 'SYN-REQ-1'),
  '(none)>RESERVED,RESERVED>RENDER_PENDING,RENDER_PENDING>HOLD_UNKNOWN,HOLD_UNKNOWN>DONE'::text);
SELECT pg_temp.expect_error('T06.40 history is append-only', $$UPDATE jobs.po_document_job_history SET reason = 'x'$$, 'APPEND_ONLY_TABLE');
SELECT pg_temp.ok('T06.41 release only by the holder token',
  NOT jobs.lease_release('po:SYN-PO-0001', (SELECT v FROM t6 WHERE k = 'tokA')) AND jobs.lease_release('po:SYN-PO-0001', (SELECT v FROM t6 WHERE k = 'tokB')));
SELECT pg_temp.expect_error('T06.42 after release no write is possible (LEASE_NOT_HELD)',
  format($$UPDATE jobs.po_document_job SET state = 'RENDER_PENDING', version = version + 1, fence_token = %s, render_key = 'POJOB1:SYN-REQ-2:x',
           source_digest_sha256 = repeat('a', 64), source_digest_format = 'SYN_FMT' WHERE request_id = 'SYN-REQ-2'$$,
         (SELECT v FROM t6 WHERE k = 'tokB')), 'LEASE_NOT_HELD');
