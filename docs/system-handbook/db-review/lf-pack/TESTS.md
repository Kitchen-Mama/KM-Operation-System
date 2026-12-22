# TESTS：DB 相關真 PostgreSQL 合成測試（候選，未核准不外傳）

> 由 `<LF>/tools/tests_md.cjs` 的同一邏輯（第 m 輪 S3 改指第 m 輪報告重產）從 `<MAIN>/outputs/phase2-calc-timing-20261221/integrator/final/run-all-report.json`（sha256 `b9659d450369b68312896a699afcc017984a7c0258d56de9da7a6fb15d3e5f60`）逐列複製；不重新判定。下方 §E–§H 的 `ROUND` = 第 l 輪資料夾 `<MAIN>/outputs/phase2-ship-actor-source-gate-20261221`（歷史列）。
> run `20261221-095630-35e253`，node v24.14.0，PostgreSQL 17.12（P25 log），合成資料、127.0.0.1、拋棄式 cluster。**通過 ≠ 正確性證明**；全部是合成資料，真資料 0。

## 0. 本輪判定（分開列，不合併）

| 行 | 值 | 來源 |
|---|---|---|
| AUTOMATED | 125/126 PASS，FAIL 0，非 PASS：U10:SKIP/SKIPPED_TESTS | run-all-report.json `verdicts.automated` |
| PG CLEANUP | PASS（68 套 DB） | `verdicts.cleanup` |
| MANUAL | M1=UNRUN M2=UNRUN M3=UNRUN M4=UNRUN | `manual` |
| READY | NO（M1–M4 UNRUN） | integrator/FINAL-FACTS.md「Full run」 |

## A. 結構／migration／覆蓋（DB 結構本體）

| run-all id | 檔案 | 狀態 | counts | 說明（run-all note，節錄） | 指令（run-all，路徑已換成佔位） |
|---|---|---|---|---|---|
| P1 | `phase2-local/db/tools/run_db_tests.cjs` | PASS (OK) | steps=46 failed=0 assertions_passed=185 | C: migrations up / fixtures / t01-t07 / down / t90 empty / rebuild on a disposable loopback cluster. | `node phase2-local/db/tools/run_db_tests.cjs --db-url postgresql://km_test@127.0.0.1:55432/postgres --i-understand-disposable --psql <pg-bin>/psql.exe --expect-data-dir-contains pg-test --log-dir <log-dir>/P1-run_db_tests   (cwd <LS>)` |
| P40 | `phase2-local/tools/dbpkg/mig_cycle.cjs` | PASS (OK) | steps=16 failed=0 scenarios_pass=4 scenarios_fail=0 scenarios_skip=0 | round l LD: every migration up, full down to an empty DB, re-up with an identical structure fingerprint; table / view counts checked against the P25-reviewed catalog (79 / 138). The same suite runs from inside the DB-only pack. | `node phase2-local/tools/dbpkg/mig_cycle.cjs --pg-bin <pg-bin> --pg-root <pg-root> --port 56060 --log-dir <log-dir>/P40-mig_cycle --timeout-ms 780000 --expect-tables 79 --expect-views 138   (cwd <LS>)` |
| P40Z | `phase2-local/tools/dbpkg/mig_cycle.cjs` | PASS (OK) | steps=16 failed=0 scenarios_pass=4 scenarios_fail=0 scenarios_skip=0 | round l LD: P40 on the Chinese root. | `node phase2-local/tools/dbpkg/mig_cycle.cjs --pg-bin <pg-bin> --pg-root <pg-root-zh> --port 56061 --log-dir <log-dir>/P40Z-mig_cycle_zh --timeout-ms 780000 --expect-tables 79 --expect-views 138   (cwd <LS>)` |
| P11 | `phase2-local/persist/tests/reconcile_db.test.cjs` | PASS (OK) | steps=112 failed=0 warn=0 scenarios_skip=0 | B: 0013 G5 cross-batch / G7 blank / G6 projection / 80-table reports + per-migration down fingerprints. Round l: includes 0034 UP / DOWN / REBUILD. | `node phase2-local/persist/tests/reconcile_db.test.cjs --pg-bin <pg-bin> --pg-root <pg-root> --port 55621 --log-dir <log-dir>/P11-reconcile_db   (cwd <LS>)` |
| P12 | `phase2-local/persist/tests/reconcile_coverage.test.cjs` | PASS (OK) | steps=17 failed=0 | B: coverage generator counter-examples C0-C8 on scratch copies (cleanup proven by the leftover watch). | `node phase2-local/persist/tests/reconcile_coverage.test.cjs --pg-bin <pg-bin> --pg-root <pg-root> --port 55622 --log-dir <log-dir>/P12-reconcile_coverage --scratch <log-dir>/P12-reconcile_coverage/scratch   (cwd <LS>)` |
| P13 | `phase2-local/db_reconcile/generate.cjs` | PASS (OK) | steps=1 failed=0 anomalies=0 | B: coverage report from DB introspection of the final migration set (--strict: 0 anomalies). | `node phase2-local/db_reconcile/generate.cjs --pg-bin <pg-bin> --pg-root <pg-root> --port 55620 --log-dir <log-dir>/P13-coverage --out <log-dir>/P13-coverage/coverage-out --strict   (cwd <LS>)` |
| P25 | `phase2-local/persist/tests/catalog_real.test.cjs` | PASS (OK) | steps=24 failed=0 scenarios_pass=14 scenarios_fail=0 scenarios_skip=0 | F (round h): every migration (directory read at run time) on a disposable DB; real catalog vs static coverage (objects, columns, types, keys, checks, triggers, functions, RLS), 0 unexplained; 2,306 source columns re-derived; negative controls N1-N7. Structure  | `node phase2-local/persist/tests/catalog_real.test.cjs --pg-bin <pg-bin> --pg-root <pg-root> --port 55820 --log-dir <log-dir>/P25-catalog_real --timeout-ms 780000   (cwd <LS>)` |
| P25Z | `phase2-local/persist/tests/catalog_real.test.cjs` | PASS (OK) | steps=24 failed=0 scenarios_pass=14 scenarios_fail=0 scenarios_skip=0 | F (round h): P25 on the Chinese root. | `node phase2-local/persist/tests/catalog_real.test.cjs --pg-bin <pg-bin> --pg-root <pg-root-zh> --port 55821 --log-dir <log-dir>/P25Z-catalog_real_zh --timeout-ms 780000   (cwd <LS>)` |
| D21 | `phase2-local/persist/tests/promotion_plan.test.cjs` | PASS (OK) | tests=34 pass=34 fail=0 skipped=0 todo=0 cancelled=0 | D (round i): four-way column map invariants M1-M8 over the migrations found at run time (+ temp-copy mutations); typed-promotion dry-run refuses without REAL profiling evidence (no approve path, counts-only profile); dedupe classes report / hold only, no uniqu | `node --test --test-reporter=tap phase2-local/persist/tests/promotion_plan.test.cjs   (cwd <LS>, TZ=Asia/Taipei)` |

## B. 規劃 gate（六欄 OPEN、4B／RC-5、0034／0035 來源 gate）

| run-all id | 檔案 | 狀態 | counts | 說明（run-all note，節錄） | 指令（run-all，路徑已換成佔位） |
|---|---|---|---|---|---|
| P32 | `phase2-local/persist/tests/r_d2_4b.test.cjs` | PASS (OK) | steps=35 failed=0 scenarios_pass=24 scenarios_fail=0 scenarios_skip=0 | JB (round j): R-D2 fix, migration 0032. A-D4 option DERIVE_FROM_LISTING_4B + staging.fc_condition_4b mirror fc/src/condition.ts (4B, D-U17) row by row; missing column / source -> UNKNOWN; Like New / REVIEW_REQUIRED kept; FC-A unchanged (rows, not quantities);  | `node phase2-local/persist/tests/r_d2_4b.test.cjs --pg-bin <pg-bin> --pg-root <pg-root> --port 55880 --log-dir <log-dir>/P32-r_d2_4b --timeout-ms 780000   (cwd <LS>)` |
| P32Z | `phase2-local/persist/tests/r_d2_4b.test.cjs` | PASS (OK) | steps=35 failed=0 scenarios_pass=24 scenarios_fail=0 scenarios_skip=0 | JB (round j): P32 on the Chinese root. | `node phase2-local/persist/tests/r_d2_4b.test.cjs --pg-bin <pg-bin> --pg-root <pg-root-zh> --port 55881 --log-dir <log-dir>/P32Z-r_d2_4b_zh --timeout-ms 780000   (cwd <LS>)` |
| P35 | `phase2-local/persist/tests/r_d2_gate.test.cjs` | PASS (OK) | steps=33 failed=0 scenarios_pass=20 scenarios_fail=0 scenarios_skip=0 | KD (round k): migration 0033 engineering gate for decided 4B / RC-5. The 4B-incompatible 0007 A-D4 options (and every whitespace / case / look-alike / new code) are refused at the selection and at the operational planning entry staging.fc_planning_operational  | `node phase2-local/persist/tests/r_d2_gate.test.cjs --pg-bin <pg-bin> --pg-root <pg-root> --port 55980 --log-dir <log-dir>/P35-r_d2_gate --timeout-ms 780000   (cwd <LS>)` |
| P35Z | `phase2-local/persist/tests/r_d2_gate.test.cjs` | PASS (OK) | steps=33 failed=0 scenarios_pass=20 scenarios_fail=0 scenarios_skip=0 | KD (round k): P35 on the Chinese root. | `node phase2-local/persist/tests/r_d2_gate.test.cjs --pg-bin <pg-bin> --pg-root <pg-root-zh> --port 55981 --log-dir <log-dir>/P35Z-r_d2_gate_zh --timeout-ms 780000   (cwd <LS>)` |
| P38 | `phase2-local/persist/tests/source_gate.test.cjs` | PASS (OK) | steps=38 failed=0 scenarios_pass=21 scenarios_fail=0 scenarios_skip=0 | round l LB (card B, P0): migration 0034 planning source gate: PLACEHOLDER / ERROR / BOOLEAN / DATE_SERIAL decisive cells, missing or duplicated scope columns and missing sources are held with a reason (never dropped, never 0, never complete); operational statu | `node phase2-local/persist/tests/source_gate.test.cjs --pg-bin <pg-bin> --pg-root <pg-root> --port 56020 --log-dir <log-dir>/P38-source_gate --timeout-ms 780000   (cwd <LS>)` |
| P38Z | `phase2-local/persist/tests/source_gate.test.cjs` | PASS (OK) | steps=38 failed=0 scenarios_pass=21 scenarios_fail=0 scenarios_skip=0 | round l LB: P38 on the Chinese root. | `node phase2-local/persist/tests/source_gate.test.cjs --pg-bin <pg-bin> --pg-root <pg-root-zh> --port 56021 --log-dir <log-dir>/P38Z-source_gate_zh --timeout-ms 780000   (cwd <LS>)` |
| P42 | `phase2-local/persist/tests/source_gate_defaults.test.cjs` | PASS (OK) | steps=36 failed=0 scenarios_pass=21 scenarios_fail=0 scenarios_skip=0 | round m MB (B1): 0034 six engineering defaults, a positive and a negative case each; 0035: a decisive header present without a cell row is HELD (FC_CELL_MISSING / LISTING_CELL_MISSING, gate INCOMPLETE), only an explicit BLANK cell is a trusted blank (4B not wi | `node phase2-local/persist/tests/source_gate_defaults.test.cjs --pg-bin <pg-bin> --pg-root <pg-root> --port 56124 --log-dir <log-dir>/P42-source_gate_defaults --timeout-ms 780000   (cwd <LS>)` |
| P42Z | `phase2-local/persist/tests/source_gate_defaults.test.cjs` | PASS (OK) | steps=36 failed=0 scenarios_pass=21 scenarios_fail=0 scenarios_skip=0 | round m MB: P42 on the Chinese root. | `node phase2-local/persist/tests/source_gate_defaults.test.cjs --pg-bin <pg-bin> --pg-root <pg-root-zh> --port 56125 --log-dir <log-dir>/P42Z-source_gate_defaults_zh --timeout-ms 780000   (cwd <LS>)` |

## C. 交易／冪等／未知結果／權限拒絕

| run-all id | 檔案 | 狀態 | counts | 說明（run-all note，節錄） | 指令（run-all，路徑已換成佔位） |
|---|---|---|---|---|---|
| P8 | `phase2-local/persist/tests/ship_core.test.cjs` | PASS (OK) | steps=103 failed=0 scenarios_pass=12 scenarios_fail=0 scenarios_skip=0 | C: approved synthetic plan -> Shipment Draft + reservations in one transaction K01-K12 (+ RQ-B1 marker step). Round l LA A2: an idempotency hit is honoured only for the receipt actor (another actor gets the command policy-denied answer); owner replay unchanged | `node phase2-local/persist/tests/ship_core.test.cjs --pg-bin <pg-bin> --pg-root <pg-root> --port 55630 --log-dir <log-dir>/P8-ship_core --timeout-ms 1080000   (cwd <LS>)` |
| P8Z | `phase2-local/persist/tests/ship_core.test.cjs` | PASS (OK) | steps=103 failed=0 scenarios_pass=12 scenarios_fail=0 scenarios_skip=0 | Integrator (round g): P8 on the Chinese root (exact data-dir PREFLIGHT; static check names the one plan-status write path). Round l LA A2: an idempotency hit is honoured only for the receipt actor (another actor gets the command policy-denied answer); owner re | `node phase2-local/persist/tests/ship_core.test.cjs --pg-bin <pg-bin> --pg-root <pg-root-zh> --port 55636 --log-dir <log-dir>/P8Z-ship_core_zh --timeout-ms 1080000   (cwd <LS>)` |
| P16 | `phase2-local/persist/tests/ship_cancel.test.cjs` | PASS (OK) | steps=127 failed=0 scenarios_pass=26 scenarios_fail=0 scenarios_skip=0 | K (round e): Owner 1A RELEASE_RECREATE: SHIP.DRAFT.CANCEL.V1 + re-create with a new draft id on 0021 (history + one ACTIVE draft per plan), R01-R16 + 0021 migration proof; Confirm/Dispatch are synthetic stand-ins only. (Round d X/Y/Z candidates retired.) Round | `node phase2-local/persist/tests/ship_cancel.test.cjs --pg-bin <pg-bin> --pg-root <pg-root> --port 55665 --log-dir <log-dir>/P16-ship_cancel --timeout-ms 1080000   (cwd <LS>)` |
| P16Z | `phase2-local/persist/tests/ship_cancel.test.cjs` | PASS (OK) | steps=127 failed=0 scenarios_pass=26 scenarios_fail=0 scenarios_skip=0 | Integrator (round g): P16 on the Chinese root. Round l LA A2: an idempotency hit is honoured only for the receipt actor (another actor gets the command policy-denied answer); owner replay unchanged. | `node phase2-local/persist/tests/ship_cancel.test.cjs --pg-bin <pg-bin> --pg-root <pg-root-zh> --port 55666 --log-dir <log-dir>/P16Z-ship_cancel_zh --timeout-ms 1080000   (cwd <LS>)` |
| P19 | `phase2-local/persist/tests/contract_shared_gate_commit.test.cjs` | PASS (OK) | steps=86 failed=0 scenarios_pass=10 scenarios_fail=0 scenarios_skip=0 | E: GATE_COMMIT_FAILED resolved from the PostgreSQL commit log (COMMITTED / ABORTED / NO_WRITE / UNRESOLVED); writes:0 only when the abort is proven; UNKNOWN -> query same request_id; audit row per failure. | `node phase2-local/persist/tests/contract_shared_gate_commit.test.cjs --pg-bin <pg-bin> --pg-root <pg-root> --port 55720 --log-dir <log-dir>/P19-gate_commit --timeout-ms 1080000   (cwd <LS>)` |
| P19Z | `phase2-local/persist/tests/contract_shared_gate_commit.test.cjs` | PASS (OK) | steps=86 failed=0 scenarios_pass=10 scenarios_fail=0 scenarios_skip=0 | Integrator (round g): P19 on the --pg-root-zh Chinese root (exact data-dir PREFLIGHT). | `node phase2-local/persist/tests/contract_shared_gate_commit.test.cjs --pg-bin <pg-bin> --pg-root <pg-root-zh> --port 55721 --log-dir <log-dir>/P19Z-gate_commit_zh --timeout-ms 1080000   (cwd <LS>)` |
| P21 | `phase2-local/persist/tests/gate_commit_matrix.test.cjs` | PASS (OK) | steps=95 failed=0 scenarios_pass=19 scenarios_fail=0 scenarios_skip=0 | A2 (round g): deterministic GATE_COMMIT_FAILED matrix (before / during / after COMMIT x COMMITTED / ABORTED / NO_WRITE / UNRESOLVED; GC05-during = GM09), test-only seam cannot arm outside tests, pg_store xid / resolveCommit / bindingCreatedHere negatives, audi | `node phase2-local/persist/tests/gate_commit_matrix.test.cjs --pg-bin <pg-bin> --pg-root <pg-root> --port 55740 --log-dir <log-dir>/P21-gate_commit_matrix --timeout-ms 1080000   (cwd <LS>)` |
| P21Z | `phase2-local/persist/tests/gate_commit_matrix.test.cjs` | PASS (OK) | steps=95 failed=0 scenarios_pass=19 scenarios_fail=0 scenarios_skip=0 | A2 (round g): P21 on the Chinese root. | `node phase2-local/persist/tests/gate_commit_matrix.test.cjs --pg-bin <pg-bin> --pg-root <pg-root-zh> --port 55742 --log-dir <log-dir>/P21Z-gate_commit_matrix_zh --timeout-ms 1080000   (cwd <LS>)` |
| P22 | `phase2-local/persist/tests/ship_approve.test.cjs` | PASS (OK) | steps=105 failed=0 scenarios_pass=9 scenarios_fail=0 scenarios_skip=0 | D (round g): local SHIP.PLAN.APPROVE.V1 (synthetic principal, default-deny policy, expected version + digest, server epoch 0022, receipt / idempotency / audit / fake outbox in one tx; plan status only via ship_approve.apply_plan_approval) A01-A09 + migration p | `node phase2-local/persist/tests/ship_approve.test.cjs --pg-bin <pg-bin> --pg-root <pg-root> --port 55760 --log-dir <log-dir>/P22-ship_approve --timeout-ms 780000   (cwd <LS>)` |
| P22Z | `phase2-local/persist/tests/ship_approve.test.cjs` | PASS (OK) | steps=105 failed=0 scenarios_pass=9 scenarios_fail=0 scenarios_skip=0 | D (round g): P22 on the Chinese root. Round l LA A2: an idempotency hit is honoured only for the receipt actor (another actor gets the command policy-denied answer); owner replay unchanged. | `node phase2-local/persist/tests/ship_approve.test.cjs --pg-bin <pg-bin> --pg-root <pg-root-zh> --port 55761 --log-dir <log-dir>/P22Z-ship_approve_zh --timeout-ms 780000   (cwd <LS>)` |
| P23 | `phase2-local/persist/tests/ship_confirm.test.cjs` | PASS (OK) | steps=109 failed=0 scenarios_pass=14 scenarios_fail=0 scenarios_skip=0 | D (round g): MARK_READY + CONFIRM (= GS dispatch ready_to_ship -> shipped) in one tx with reservation consumption + stock movement through the writer gate; cancel/confirm two-connection race, rollback, no double deduct, stale version, scope refusal, one active | `node phase2-local/persist/tests/ship_confirm.test.cjs --pg-bin <pg-bin> --pg-root <pg-root> --port 55770 --log-dir <log-dir>/P23-ship_confirm --timeout-ms 780000   (cwd <LS>)` |
| P23Z | `phase2-local/persist/tests/ship_confirm.test.cjs` | PASS (OK) | steps=109 failed=0 scenarios_pass=14 scenarios_fail=0 scenarios_skip=0 | D (round g): P23 on the Chinese root. Round l LA A2: an idempotency hit is honoured only for the receipt actor (another actor gets the command policy-denied answer); owner replay unchanged. | `node phase2-local/persist/tests/ship_confirm.test.cjs --pg-bin <pg-bin> --pg-root <pg-root-zh> --port 55771 --log-dir <log-dir>/P23Z-ship_confirm_zh --timeout-ms 780000   (cwd <LS>)` |
| P37 | `phase2-local/persist/tests/ship_actor_status.test.cjs` | PASS (OK) | steps=56 failed=0 scenarios_pass=14 scenarios_fail=0 scenarios_skip=0 | round l LA (card A, P0): all seven HTTP status routes actor-bound (L00-L11: reproducer L01, seven-route twin matrix with a committed positive control per route, cross-command, cross-company / warehouse, revoke, entity misbinding, in flight, same request kept,  | `node phase2-local/persist/tests/ship_actor_status.test.cjs --pg-bin <pg-bin> --pg-root <pg-root> --port 56000 --log-dir <log-dir>/P37-ship_actor_status --timeout-ms 780000   (cwd <LS>)` |
| P37Z | `phase2-local/persist/tests/ship_actor_status.test.cjs` | PASS (OK) | steps=56 failed=0 scenarios_pass=14 scenarios_fail=0 scenarios_skip=0 | round l LA: P37 on the Chinese root (HTTP 56011). | `node phase2-local/persist/tests/ship_actor_status.test.cjs --pg-bin <pg-bin> --pg-root <pg-root-zh> --port 56001 --log-dir <log-dir>/P37Z-ship_actor_status_zh --timeout-ms 780000   (cwd <LS>)` |
| P41 | `phase2-local/persist/tests/ship_actor_race.test.cjs` | PASS (OK) | steps=49 failed=0 scenarios_pass=7 scenarios_fail=0 scenarios_skip=0 | round m MB (B1): two real connections, different actors, the same request_id on all seven commands (same body, different body, uncommitted, replay after commit); 0035 receipt key (command_type, actor_id, request_id): a peer gets exactly the unused-id answer (n | `node phase2-local/persist/tests/ship_actor_race.test.cjs --pg-bin <pg-bin> --pg-root <pg-root> --port 56120 --log-dir <log-dir>/P41-ship_actor_race --timeout-ms 780000 --http-port 56130   (cwd <LS>)` |
| P41Z | `phase2-local/persist/tests/ship_actor_race.test.cjs` | PASS (OK) | steps=49 failed=0 scenarios_pass=7 scenarios_fail=0 scenarios_skip=0 | round m MB: P41 on the Chinese root. | `node phase2-local/persist/tests/ship_actor_race.test.cjs --pg-bin <pg-bin> --pg-root <pg-root-zh> --port 56121 --log-dir <log-dir>/P41Z-ship_actor_race_zh --timeout-ms 780000 --http-port 56131   (cwd <LS>)` |

## D. 去重／數量對帳（純程式，無 PG）

| run-all id | 檔案 | 狀態 | counts | 說明（run-all note，節錄） | 指令（run-all，路徑已換成佔位） |
|---|---|---|---|---|---|
| D11 | `phase2-local/fc/test/reconcile.test.mjs` | PASS (OK) | tests=34 pass=34 fail=0 skipped=0 todo=0 cancelled=0 | C (round g): FC reconciliation + Owner FC-A (D-U21): a unique legacy-unbound + BOUND NEW pair of EXACTLY equal decimal quantity counts once (100+100 -> 100, FC_A_UNIQUE_EQUAL_PAIR); unequal / non-unique / multi-unbound / same-listing / unproven revision stay P | `node --test --test-reporter=tap phase2-local/fc/test/reconcile.test.mjs   (cwd <LS>, TZ=Asia/Taipei)` |
| D12 | `phase2-local/fc/test/reconcile_static.test.mjs` | PASS (OK) | tests=6 pass=6 fail=0 skipped=0 todo=0 cancelled=0 | C: no REVIEW_REQUIRED writer, no automatic delete / merge, no default max / sum for ambiguous keys. | `node --test --test-reporter=tap phase2-local/fc/test/reconcile_static.test.mjs   (cwd <LS>, TZ=Asia/Taipei)` |

## E. 從 DB-only 包內實跑（整合者；與上表分開計數）

### E-1 第 m 輪最終包（本版）

包 = 組合包內 `db-structure/`（原位置 `<MAIN>/outputs/phase2-calc-timing-20261221/integrator/pack/db-structure`；116 檔；PACK-MANIFEST sha256 `6def3ebd4b8cba2957d819442d21b459c5c7d511ee3df18e1a70ca2f71982550`；34 組 migration）。

| 包內 suite | 結果 | 來源行 |
|---|---|---|
| verify | `VERIFY PASS problems=0`，READBACK 116/116 | `<MAIN>/outputs/phase2-calc-timing-20261221/integrator/pack-suites.stdout.log` 開頭 |
| PK1 經 `pack_runner`（真 PG，port 56060） | **PASS**，17 步 0 失敗，4/4 情境，79 表／138 view，cleanup PASS。本版 DB 包的 PK1 自動帶 `--expect-tables 79 --expect-views 138`，不再 SKIP | `<MAIN>/outputs/phase2-calc-timing-20261221/integrator/pk1-final.stdout.log` 末行 `PACK-RESULT suite=PK1 status=PASS`；`integrator/FINAL-FACTS.md`「DB pack」 |
| P1 | PASS，46 步 0 失敗 | `<MAIN>/outputs/phase2-calc-timing-20261221/integrator/pack-suites.stdout.log`（整合者 2026-12-22 補跑，晚於 FINAL-FACTS） |
| P25 | PASS，24 步，14/14 | 同上 |
| P35 | PASS，33 步，20/20 | 同上 |
| P32 | PASS，35 步，24/24 | 同上 |

註：上表是整合者從 db-structure 包直接跑；從**組合包**（`run-combined.cjs`）跑的只有 PK1（`pk1-final`）。run-all 的 P40 是 16 步、包內 PK1 是 17 步（包內多一步 VERSION.json 比對）；兩者分開記，不相加。

### E-2 第 l 輪舊包（歷史紀錄，2026-12-21 原文保留，不是本版）

> 以下是第 l 輪包（PACK-MANIFEST `5748a1bd4ed2ad58d0fe6b18293755dc23a9c4bc050900ac50f40c448b5ab824`，114 檔，33 組 migration）的實跑紀錄，來源 `ROUND/integrator/pack-runs/*.out.txt`。當時 PK1 經 `pack_runner` 為 SKIP（runner 不傳表／view 參考數）；第 m 輪的包已改成自動帶參考數（E-1）。這段只作歷史，不替本版背書。

| 包內 suite | 結果 | 來源行 |
|---|---|---|
| verify | `VERIFY PASS problems=0`，READBACK 114/114 | `ROUND/integrator/pack/verify-db-structure.out.txt` |
| PK1 經 `pack_runner` | **SKIP**（17 步 0 失敗，4 情境中 1 個 skip：runner 不傳表／view 參考數） | `pack-runs/PK1-ascii.out.txt` 末行 `PACK-RESULT suite=PK1 status=SKIP` |
| PK1x = 直接跑 `mig_cycle.cjs --expect-tables 79 --expect-views 138` | ASCII 17/17、4/4；中文 17/17、4/4 | `pack-runs/PK1x-ascii.out.txt`、`PK1x-zh.out.txt` |
| P1 | PASS，46 步，185 assertions | `pack-runs/P1-ascii.out.txt` |
| P25 | PASS，24/24、14/14 | `pack-runs/P25-ascii.out.txt` |
| P35 | PASS，33/33、20/20 | `pack-runs/P35-ascii.out.txt` |
| P32 | PASS，35/35、24/24 | `pack-runs/P32-ascii.out.txt` |

## F. 首跑失敗（修前重現），由各 lane 保留，不刪

### F-1 第 m 輪新增（MB：0035 收據鍵綁 actor、缺格 gate）

| lane | 首跑 | 結果 | 證據 |
|---|---|---|---|
| MB B1（兩連線、不同 actor、同一 request_id） | 修前程式上跑新 suite | R01–R05 FAIL，48 步中 6 失敗（log 保留） | `<MAIN>/outputs/phase2-calc-timing-20261221/MB/logs/pgrun-race-prefix-ascii-1.out`；說明 `<MAIN>/outputs/phase2-calc-timing-20261221/MB/RESULT.md`「B1 checklist」第 1 項 |
| MB B1 | 最終測試在 iso 修前狀態 | exit 1，R01–R05 FAIL（48 步中 5 失敗） | `<MAIN>/outputs/phase2-calc-timing-20261221/MB/logs/pgrun-iso-pre-race-ascii.out` |
| MB B1（0035 前的缺格案例） | M1 反例 | FC-14／FC-15（截斷）／FC-17 在 0035 前被當 NEW_TRUSTED 並進規劃 | `<MAIN>/outputs/phase2-calc-timing-20261221/MB/RESULT.md`「B1 checklist」第 8 項 |
| MB 變異 | B1 13 個、B2 6 個 | 19/19 被抓到（B2 有 3 個只被靜態檢查抓到；B1-M08 只有 source_gate_defaults 抓到，race_service／contract_shared 沒抓到） | `<MAIN>/outputs/phase2-calc-timing-20261221/MB/RESULT.md`「Mutants」 |

### F-2 第 l 輪（歷史，原文保留）

| lane | 首跑 | 結果 | 證據 |
|---|---|---|---|
| LB（0034 來源 gate） | 在 0033（無 0034）上跑新 suite，run 1 | 27 步 / 15 失敗（多數為「函式不存在」，弱證據，保留） | `ROUND/LB/runs/pre0033-ascii-1/stdout.txt` |
| LB | 同上 RETRY（改 `statusOf` 捕捉不存在） | exit 1，`SUMMARY steps=28 failed=16 scenarios pass=0 fail=15`；行為性失敗：SG01 洩漏 12 個 id、SG05 NORMALIZE 被當 operational、SC1 無來源回 0、SC3／SC4 無完整性訊號 | `ROUND/LB/runs/pre0033-ascii-2-RETRY/stdout.txt`；說明 `ROUND/LB/RESULT.md` §4 |
| LB 變異 | K1–K12（K4 run 1 為工具 `$$` 替換錯誤，不計） | 12/12 被行為抓到；K4 只以 K4-RETRY 計 | `ROUND/LB/RESULT.md` §5；`ROUND/LB/runs/iso-mutant-K*` |
| LA（status 路由綁 actor） | 新 suite 在未改的 round k 程式上 | `SUMMARY steps=52 failed=7 scenarios pass=5 fail=7` | `ROUND/LA/logs/pgrun-prefix-ascii-1.out` |
| LA A2（command 重送） | L12／L13 在 A2 前程式上 | run 1 `steps=55 failed=2`（L13 第一版期望寫錯，保留）；run 2 `--only L12,L13` `failed=2 skip=11` | `ROUND/LA/logs/pgrun-a2-prefix-ascii-1.out`、`-2.out`；`ROUND/LA/RESULT.md` §8.4 |
| LA 變異 | M1–M10、N1–N11 | 10/10、11/11 caught；第一批 mutant setup 為 INVALID（缺目錄），保留 | `ROUND/LA/RESULT.md` §5、§8.2 |
| LD（DB-only 包） | 單元測試首跑 | **未保留成 log**（`integrator/FINAL-RESULT.md` §4 第 8 點） | 只有後續 75/75 |

## G. SKIP（不是 PASS）

| 項目 | 原因 | 來源 |
|---|---|---|
| U10 `pg_disposable.test.cjs` | 1 case `BLOCKED_TOOLING`（T31 symlink；Windows 不允許建 symlink），97/98 pass，0 fail | run-all-report.json `verdicts.automated.not_passed`；`integrator/FINAL-FACTS.md`「Full run」 |
| （歷史）PK1 經 `pack_runner` | 第 l 輪舊包：runner 不傳參考數，該情境 skip。第 m 輪包已 PASS（§E-1） | 上表 E-2 |

## H. 人工 UNRUN／本包不跑

| 項目 | 狀態 | 原因 |
|---|---|---|
| M1–M4 | UNRUN | 工程師人工項目；runner 永遠印 UNRUN（`ROUND/G/M1-M4-INSTRUCTIONS.md`） |
| C1–C3、D5、P9、P9Z | NOT_RUN（包內） | GS 歷史對等需 GS pin 原文，本批不含 GS（db-structure `VERSION.json` `not_run`）。註：P9／P9Z 在第 m 輪完整回歸（工作樹，不是包內）為 PASS 90/90（`integrator/FINAL-FACTS.md`「Full run」） |
| T1–T7 tsc | NOT_RUN（包內） | 編譯器不放包內；要跑須依核准 lock 安裝 |
| 不同 actor 兩連線搶同一 request-id | **第 m 輪已實測**：P41／P41Z 49/49（7 情境，7 個指令） | 上表 C；`<MAIN>/outputs/phase2-calc-timing-20261221/MB/RESULT.md`「B1 checklist」第 2 項。（2026-12-21 第 l 輪原文：「真兩 session 搶同一 request-id advisory lock（跨 actor）｜未執行｜`ROUND/LA/RESULT.md` §8.4 末段」） |
| 時間側通道（advisory lock 仍以裸 request_id 為鍵） | 未消除、未宣稱 | 同一 request_id 的別人會等待擁有者的 lock（MB R03 記錄）；`KNOWN-GAPS.md` G-08、G-16 |
| P11 由 LB 重跑 | 未執行（LB 不擁有）；第 m 輪最終 run 的 P11 為 PASS 112 步 | `ROUND/LB/RESULT.md` §6；上表 A |
| 任何 Live／Sandbox／Supabase 上的 SQL | 未執行、本包禁止 | `START-HERE.md` |

## I. 這些測試不證明什麼

- 不證明真資料可載入：`real_data_verified` 0、`semantic_type_approved` 0（P13 ACCEPTANCE AC-07／AC-08 OPEN）。
- 不證明業務鍵／業務 FK：AC-10 92/92 sheet 業務鍵 OPEN；core 之間 0 條 FK（`ERD.md`）。
- 不證明存取隔離：RLS 0、policy 0；9 個 staging 函式 EXECUTE 給 PUBLIC（`ROUND/LB/PERMISSION-BOUNDARY.md` §2；第 m 輪 P38 SG08 清單仍是同 9 個，`<MAIN>/outputs/phase2-calc-timing-20261221/integrator/final/P38_source_gate.log`）。0035 新增的 `staging.six_source_cell_missing()` 不在 SG08 清單內，其 EXECUTE 權限未量測：UNKNOWN（G-06）。
- 不證明 Drive／Gmail 跨系統 ACID：outbox 為 at-least-once + 冪等 sink（P5 note）。
- 交易／冪等測試的 actor、policy、company 皆為合成（SYN-*），不是正式角色。
- 不證明時間上不可分辨：P41 證明不同 actor 拿不到別人的收據與「是否用過」的答案，但等待時間仍可能不同（G-08）。
