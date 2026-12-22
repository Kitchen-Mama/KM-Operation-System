# 僅候選、未外傳｜DB-only 工程師重現包（profile `db-structure`）

> **僅候選、未外傳。** 這不是外傳授權、不是安裝或上線許可、不是 M1–M4 簽核、也不是 GS 對等結果。只供 Owner 指定工程師在本機、合成資料、127.0.0.1 上自行重現 DB 結構。若要交給外部，仍需 Owner 另行核准分享範圍。

## 1. 這包是什麼

- 用途：SQL structure: every migration up / down / re-up on a disposable synthetic DB, C fixtures + t01-t07, catalog vs static coverage, 0032 / 0033 planning gates. No GS pin needed.
- 內容：`files/` 下 **116** 個檔案，全部來自輸入 manifest（sha256 `5ccc2a206a928ae29b6cf9404f679b3bb3c9b89d8046e9191f3420f890b8cd93`，404 列），逐檔 sha256 相符才複製。不整根複製；只含具名入口、它們的 require / import 閉包、具名 asset 與 suite 執行時會讀的 migration / 測試 SQL 目錄列。
- `PACK-MANIFEST.csv`（sha256 `6def3ebd4b8cba2957d819442d21b459c5c7d511ee3df18e1a70ca2f71982550`）：每檔 path、sha256、bytes、為什麼被納入。`VERSION.json`：輸入 manifest、migration 清單與 digest、suite 清單、NOT_RUN 清單、run id（`20261221-095630-35e253`）。
- Suite 清單 digest（`VERSION.json` 的 `suites`，含固定參數）：`b76841192d4ef4adbb331cb1477789bcb048c8bc7d0541db3cb867b49ea0c7f1`；`verify` 會重算，手改 suite / 固定參數會被拒絕。
- Migration：34 組（0001_schemas … 0035_actor_receipt_cell_presence），digest `139d6f8ae723b301778f0ef2c1841d408abef3c06dc3757497c04614f0161f24`。
- 不含：真業務資料、設定、憑證、受限 GS、任何 `.gs`、試算表、node_modules、log、TypeScript 編譯器、瀏覽器設定。依名稱排除、從未開啟的 manifest 列：TYPESCRIPT_INSTALL 2。

## 2. 需要的工具（本包不下載任何東西）

| 工具 | 版本 | 來源 |
|---|---|---|
| Node.js | v24.14.0（以 type stripping 執行 `.ts`，本 profile 不需 npm install） | 工程師已有的核准安裝 |
| PostgreSQL | **17.12**（x86_64-windows；需 `bin/psql.exe`、`pg_ctl.exe`、`initdb.exe`） | 工程師已持有、經核准來源取得的 binaries。參考值（僅供比對，不是下載指示）：zip `postgresql-17.12-1-windows-x64-binaries.zip` 386,263,884 bytes，sha256 `a2cd8a774389347b70be7748ac4a37ef43cb6ee539c5fc3e85ae264b15e4a04c`。沒有就記 UNRUN，不要自行下載。 |

`--pg-root` 必須是路徑含 `pg-test` 的空目錄（例：`%LOCALAPPDATA%/km-phase2-tools/pg-test`；中文路徑亦可）。每個 suite 只在該 root 下建立自己的 run 目錄、只聽 127.0.0.1，結束後刪除自己的 run 目錄；清理失敗即 FAIL。一次只跑一套。

## 3. 步驟

在包的根目錄（本檔所在處）執行：

```powershell
node files/phase2-local/tools/dbpkg/verify.cjs --pack .
node files/phase2-local/tools/dbpkg/pack_runner.cjs --suite list
node files/phase2-local/tools/dbpkg/pack_runner.cjs --suite PK1 --pg-bin <abs pgsql/bin> --pg-root <abs .../pg-test> --port 56060 --log-dir <abs log dir 在包外>
node files/phase2-local/tools/dbpkg/pack_runner.cjs --suite P1 --pg-bin <abs pgsql/bin> --pg-root <abs .../pg-test> --port 56061 --log-dir <abs log dir 在包外>
node files/phase2-local/tools/dbpkg/pack_runner.cjs --suite P25 --pg-bin <abs pgsql/bin> --pg-root <abs .../pg-test> --port 55820 --log-dir <abs log dir 在包外>
node files/phase2-local/tools/dbpkg/pack_runner.cjs --suite P35 --pg-bin <abs pgsql/bin> --pg-root <abs .../pg-test> --port 55980 --log-dir <abs log dir 在包外>
node files/phase2-local/tools/dbpkg/pack_runner.cjs --suite P32 --pg-bin <abs pgsql/bin> --pg-root <abs .../pg-test> --port 55880 --log-dir <abs log dir 在包外>
```

`verify` 對每個檔案重新讀回並比對 sha256；缺檔、多檔、hash 漂移、連結 / junction、受限名稱都會拒絕（exit 1）。`pack_runner` 每次執行前都先跑同一個 verify，不通過就不啟動資料庫。

| Suite | 檔案 | 允許 port | 預期結果 |
|---|---|---|---|
| PK1 | `tools/dbpkg/mig_cycle.cjs` | 56060–56079（suite 自己的 slot，或 55432） | `SUMMARY ... failed=0`、`# dbpkg_mig_cycle total N pass N fail 0`；UP 全部、DOWN 後 t90 全空、re-UP fingerprint 相同；表 / view 數印出；`pack_runner` 依 `VERSION.json` 的固定參數自動帶 `--expect-tables 79 --expect-views 138`（全部 33 組 migration，0001–0034、0019 空號；數字來自已覆核的 P25 catalog），不帶參數時該情境只會 SKIP；清理 PASS |
| P1 | `db/tools/run_db_tests.cjs` | 任一 49152–65535 | run_db_tests：0001–0008 UP、fixtures、t01–t07、DOWN、t90 空、重建；`SUMMARY` 0 失敗；cluster 停止且 run 目錄刪除 |
| P25 | `persist/tests/catalog_real.test.cjs` | 55820–55829（suite 自己的 slot，或 55432） | catalog vs static 0 unexplained；2,306 來源欄；N1–N7 反例；`# catalog_real ... fail 0` |
| P35 | `persist/tests/r_d2_gate.test.cjs` | 55980–55999（suite 自己的 slot，或 55432） | 0033 gate G00–G11、M1–M8；六欄 OPEN；`# r_d2_gate ... fail 0` |
| P32 | `persist/tests/r_d2_4b.test.cjs` | 55880–55889（suite 自己的 slot，或 55432） | 0032 4B 選項 up / down / re-up；`# r_d2_4b ... fail 0` |

`pack_runner` 印出 `PACK-RESULT suite=<id> status=PASS|FAIL|UNRUN`。只有 suite exit 0、SUMMARY 0 失敗、清理行 PASS 才是 PASS。

## 4. 升版 / 降版指令

PK1（`mig_cycle.cjs`）自動做：依 `persist/tests/world.ts` 的 migrationPlan 順序全部 UP → 記錄表 / view 數與 catalog fingerprint → 反序全部 DOWN → C 的 `t90_after_full_down.sql` 確認全空 → 再 UP → fingerprint 必須相同。手動做法（只對拋棄式合成 DB）：

```powershell
# UP（每組一個交易；順序 = VERSION.json migrations）
psql -X -w -v ON_ERROR_STOP=1 -1 -d <url> -f files/phase2-local/<dir>/migrations/<id>.up.sql -c "INSERT INTO audit.schema_migrations (migration_id, file_sha256) VALUES ('<id>', '<up sha256>')"
# DOWN（反序；每組一個交易）
psql -X -w -v ON_ERROR_STOP=1 -1 -d <url> -c "DELETE FROM audit.schema_migrations WHERE migration_id = '<id>'" -f files/phase2-local/<dir>/migrations/<id>.down.sql
```

0001–0008 在 `db/migrations`，0009 以後在 `persist/migrations`（0019 空號）。部分 down 在有歷史資料時會刻意拒絕（例如 0025 / 0026 / 0029 / 0032 / 0033），需該 suite 說明的合成旗標；這是設計，不是錯誤。

| # | migration | up sha256 (前 12) | down sha256 (前 12) |
|---|---|---|---|
| 1 | `0001_schemas` | `14d13f3dab57` | `682aa7dc1e71` |
| 2 | `0002_raw_landing` | `771663d6f635` | `eaebeb022d67` |
| 3 | `0003_header_registry` | `4ed1e1aa887b` | `8ffb4be9774a` |
| 4 | `0004_staging_views` | `358a0c5c9ee4` | `ab452bd4aea8` |
| 5 | `0005_core_mainline` | `8047c89e7c44` | `3b9069fb68a7` |
| 6 | `0006_dedupe_promotion` | `a87a887a75dd` | `2f9bd2e8995c` |
| 7 | `0007_six_column_candidates` | `5526591d9b8f` | `ef22f62bd63c` |
| 8 | `0008_jobs_outbox_audit` | `c9900200901f` | `b807c004f7d8` |
| 9 | `0009_persist_e` | `9e3d5fe20f42` | `56b78ce1bdef` |
| 10 | `0010_contract_v2` | `d89f8e1018b7` | `c96f0bb073ab` |
| 11 | `0011_source_masters` | `e579cc7224de` | `c73d95c0c571` |
| 12 | `0012_outbox_delivery` | `804467902e5e` | `c21a1af61815` |
| 13 | `0013_import_classification` | `e7217efa858c` | `60c427cdc369` |
| 14 | `0014_ship_draft_slice` | `ff0959a1bcf2` | `3e2c6ad917c1` |
| 15 | `0015_outbox_ops` | `9f6af50968a1` | `eac995574ef7` |
| 16 | `0016_request_binding` | `659be69d6eb3` | `83bf163d03f7` |
| 17 | `0017_stock_source_bridge` | `d5b1565330da` | `e7a1a8a7af08` |
| 18 | `0018_service_call_effect` | `2e91a8082507` | `a70e6b567ae5` |
| 19 | `0020_cancel_release_candidate` | `08e4aa16284d` | `8d1f7fe3cb61` |
| 20 | `0021_ship_draft_cancel_recreate` | `006249cba1d1` | `ea9fe173b2a9` |
| 21 | `0022_ship_plan_approval_epoch` | `1be7b539658b` | `d712e4e015df` |
| 22 | `0023_ship_warehouse_flags` | `68d7653e3eed` | `76724b0b4e00` |
| 23 | `0024_pool_writer_registry` | `96c5b50bfcf9` | `f7f7719bba72` |
| 24 | `0025_ship_plan_approve_command` | `e3b75bfab1b2` | `75dec0cdc7cb` |
| 25 | `0026_ship_confirm_dispatch` | `c89b253fbcdd` | `3edccd35fbf9` |
| 26 | `0027_server_stock_authority` | `454d59ddf68e` | `0fd8bf650b82` |
| 27 | `0028_writer_handover_gate` | `93cbe6b27e7d` | `ee753a0ab402` |
| 28 | `0029_ship_ready_cancel` | `e6cfd6c79b76` | `3cf3abdd0592` |
| 29 | `0030_opening_bootstrap` | `4995477cd1ee` | `57272af08f31` |
| 30 | `0031_stock_adjustment` | `9e2f1431bea0` | `a2326e3b5a20` |
| 31 | `0032_six_d4_4b_option` | `2f00438df39d` | `47808ccf7299` |
| 32 | `0033_six_d4_4b_gate` | `6f12451948aa` | `66ed2a2d48fd` |
| 33 | `0034_planning_source_gate` | `7a949514489f` | `9283a7adfb3b` |
| 34 | `0035_actor_receipt_cell_presence` | `49919fc42286` | `44a1dd4fa6ce` |

## 5. 不在本包、不可算 PASS

| 項目 | 狀態 | 原因 |
|---|---|---|
| C1 | NOT_RUN | GS_PIN_SOURCE_NOT_IN_PACK：portable checksum vs GS pin dc5d7afd: needs the pinned GS text + allow-list, not part of any dbpkg profile |
| C2 | NOT_RUN | GS_PIN_SOURCE_NOT_IN_PACK：preview port vs GS pin |
| C3 | NOT_RUN | GS_PIN_SOURCE_NOT_IN_PACK：identity / join / template port vs GS pin |
| D5 | NOT_RUN | GS_PIN_SOURCE_NOT_IN_PACK：TS ext_pin_parity vs GS pin unit text |
| P9 | NOT_RUN | GS_PIN_SOURCE_NOT_IN_PACK：ship_replay small GS parity (gs_source.cjs at the pin) |
| P9Z | NOT_RUN | GS_PIN_SOURCE_NOT_IN_PACK：P9 on the Chinese root |
| T1-T7 | NOT_RUN | TOOL_NOT_IN_PACK：tsc typecheck: the TypeScript compiler is never copied; install it only from the approved lock (see README), else UNRUN |
| M1-M4 | NOT_RUN | ENGINEER_OWNED：manual engineer items; this pack never fills them in |

GS 歷史對等（pin `dc5d7afd`）需要另有存取規則的 GS 原文與 allow-list，本包刻意不含。沒有 GS pin 來源不阻擋 SQL 結構檢查，但 GS 對等一律記 NOT_RUN，不得計入 PASS。

## 6. 已知缺口

- **Port slot：** 既有 suite（P25 / P32 / P35 及 ship 系列）只接受自己的 port slot 或 55432，PK1 只接受 56060–56079 或 55432。請用上表的預設 port，或改用 55432 / 該 suite 的 slot 內的 port；slot 外的 port 不會啟動資料庫，`pack_runner` 回 `UNRUN PORT_OUTSIDE_SUITE_SLOT`（不是 FAIL，也不是 PASS）。port 被其他程序佔用時同樣不算 PASS，換 slot 內另一個 port 重跑（記為 RETRY）。P1 不限 slot（49152–65535）。
- **0 業務列、0 核准語意型別、六欄 D1–D6 仍 OPEN。** 結構可重現 ≠ 真資料驗收。
- **權限：** Supabase RLS 表與 policy 皆 0；不可把這個 DB 直接開給瀏覽器或匿名 API。comparison 函式的 COMMENT 不是權限邊界。
- **TypeScript typecheck（T1–T7）：** 編譯器不在包內；要跑須用核准的 `package-lock.json`（完整 manifest 內）另行安裝，否則 UNRUN。
- **輸入 manifest 之後新增或修改的檔案不在本包。** 以最終 manifest 重建後再比對 `PACK-MANIFEST.csv` sha256。

## 7. 簽核（空白，由人填；本工具不代填）

| 項目 | 結論（可繼續／修正後繼續／暫停） | 限定範圍 | 阻擋 | 證據（log 路徑 / sha256） | 姓名與日期 |
|---|---|---|---|---|---|
| verify 讀回 |  |  |  |  |  |
| PK1 |  |  |  |  |  |
| P1 |  |  |  |  |  |
| P25 |  |  |  |  |  |
| P35 |  |  |  |  |  |
| P32 |  |  |  |  |  |
| M1–M4 |  |  |  |  |  |

