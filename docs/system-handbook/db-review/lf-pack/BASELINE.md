# BASELINE：凍結基準（候選，未核准不外傳）

本包所有數字都指向下列同一份凍結基準（第 m 輪，run `20261221-095630-35e253`）。換了任何一個值，就不是這一版；不要用舊輪（j／k／l）的 PASS 替這一版背書。

路徑記號補充：本檔的第 m 輪出處寫成 `<MAIN>/outputs/phase2-calc-timing-20261221/...`；`ROUND/...` 仍指第 l 輪資料夾（`START-HERE.md` 路徑記號），只出現在歷史列。

## 0. 版本說明（2026-12-22 文字刷新）

- 本文字包原是第 l 輪（2026-12-21）凍結文字；2026-12-22 第 m 輪補充 lane S3 依第 m 輪整合者事實（`<MAIN>/outputs/phase2-calc-timing-20261221/integrator/FINAL-FACTS.md`）刷新為第 m 輪基準。逐檔 before／after sha256 記在 S3 的 `EDITS.csv`（私有工作區，不隨包）。
- 已發布的 LS commit `bb88d84a`（Codex「R25」）是**較舊的候選**，不是 Owner 驗收；它只動 `docs/system-handbook`，Phase 2 程式仍未 commit（見 §1）。
- 第 l 輪舊值（2026-12-21 原文，只作歷史對照）：LS HEAD `4f6b2bf17f8520aa99ff848c3f8e82d223bbee9e`；REPRO-MANIFEST 387 列 sha256 `5a4d1a5926fbb8ea62d52e9bb159935c80e8a191fd40bdf969e3a118e4e6d864`；程式快照 369 檔 sha256 `58d3c69d2564e71fdd2c9f077d32de8c536a2424788d4bd0831ca7ef1d423beb`；DB 包 114 檔，PACK-MANIFEST sha256 `5748a1bd4ed2ad58d0fe6b18293755dc23a9c4bc050900ac50f40c448b5ab824`；migration 33 組（0001–0034），dbpkg digest `ec1afb584da98d7964367a9d35bcd20fc6833efa3ca21e48cc06431ebf211154`，P13 baseline digest `08fce056660ee63df2cc4f9e2bbae1a6ba44665324c2c34a328e169282e9ff37`；run `20261221-043745-234169`（報告 sha256 `e051a18943575d0585c0dd20e50af43caa0a59821f0a628bbcaf76899689a9c6`），AUTOMATED 116/117；P25 stamp `20261221050959505`（catalog dump sha256 `d45415c79633d3731034b26c5b692008f5ca2d78e6a156d97f05405217ce8eae`）。

## 1. 程式版本

| 項目 | 值 | 來源 |
|---|---|---|
| LS 分支／HEAD | `codex/local-server` @ `bb88d84ad24241089d825c0dc30ce2242281c60d`（`bb88d84a`，Codex commit「Publish portable handbook and DB review candidate R25」，只含 `docs/system-handbook`；0 個 phase2-local、0 個 docs/phase2 檔） | `git --no-optional-locks rev-parse HEAD`（S3 於 2026-12-22 讀）；`integrator/FINAL-FACTS.md`「Repos」 |
| MAIN HEAD（只作文件位置參考） | `358c9aca`（本輪未變） | `integrator/FINAL-FACTS.md`「Repos」 |
| Phase 2 程式 | **未 commit**（`phase2-local` 是 HEAD 之外的工作樹內容）：只 clone 或 checkout HEAD **無法**重現 | `integrator/FINAL-FACTS.md`「Repos」；`ROUND/G/M1-M4-INSTRUCTIONS.md` §0 |
| 工作樹 manifest | `<MAIN>/outputs/phase2-calc-timing-20261221/integrator/manifest/REPRO-MANIFEST.csv`，**404 列**，sha256 `5ccc2a206a928ae29b6cf9404f679b3bb3c9b89d8046e9191f3420f890b8cd93` | `integrator/FINAL-FACTS.md`「Freeze」 |
| manifest 對 LS 工作樹重驗 | `verify_manifest`：match 404、diff 0、missing 0 | `integrator/FINAL-RESULT.md` §1 |
| 程式快照 | 回歸前＝回歸後，386 檔；快照檔 `<MAIN>/outputs/phase2-calc-timing-20261221/integrator/post-final-phase2-local-sha256.txt` sha256 `6d7037667f750251a0d272ff2be8f08d81a7991b6147fe07eefea27ad109c43c`；對第 l 輪 369 檔：新增 17、改動 36、刪除 0 | `integrator/FINAL-FACTS.md`「Freeze」 |
| DB-only 包 | 組合包內 `db-structure/`（原位置 `<MAIN>/outputs/phase2-calc-timing-20261221/integrator/pack/db-structure`）：116 檔；`PACK-MANIFEST.csv` sha256 `6def3ebd4b8cba2957d819442d21b459c5c7d511ee3df18e1a70ca2f71982550`；`README-zh.md` `980fa8c6e2b6b8e84eb2121239b6c1245a9b2a9d1cb6f7530d116f5ab2068edd`；`VERSION.json` `6a49bb57fa95b5880a78b7c908ddb8181dd65adf6ecb4c0a46b2a949d3881485`；VERIFY PASS | `integrator/FINAL-FACTS.md`「DB pack」；S3 `sha256sum` |
| Migration 集合 | **34 組**（0001–0035，0019 空號；新增 `0035_actor_receipt_cell_presence`，0001–0034 未改）；dbpkg digest `139d6f8ae723b301778f0ef2c1841d408abef3c06dc3757497c04614f0161f24`；P13 baseline digest `6f8ea0d48b222e7a5fc47a9c688ae0c4089bdb221fb1d4a8525d9fbd626c0c23` | `MIGRATIONS.md`；db-structure `VERSION.json`；`evidence/P13-COVERAGE-README.md` |

## 2. 實際重跑

| 項目 | 值 | 來源 |
|---|---|---|
| run id | `20261221-095630-35e253`（2026-12-21T09:56:30Z 開始） | `<MAIN>/outputs/phase2-calc-timing-20261221/integrator/LATEST.json`（sha256 `f0758bf1ba42e77c3a5a49edca73c53bf6e47e2a0a69aa6a81e65f9742901f71`） |
| 報告 | `<MAIN>/outputs/phase2-calc-timing-20261221/integrator/final/run-all-report.json` sha256 `b9659d450369b68312896a699afcc017984a7c0258d56de9da7a6fb15d3e5f60` | `LATEST.json` `report_json_sha256` |
| 判定 | AUTOMATED 125/126 PASS（FAIL 0，SKIP 1：U10）；PG CLEANUP PASS（68）；MANUAL 4 UNRUN；READY NO | `TESTS.md` §0；`integrator/FINAL-FACTS.md`「Full run」 |
| P13 覆蓋報告產生時間 | 2026-12-21T10:11:21.137Z（同一 run） | `evidence/P13-COVERAGE-README.md` 第 5 行 |
| P25 catalog 對比 | stamp `20261221102745502`；catalog dump sha256 `7530ec6deb3a97b7d164ad4073ce55bc082395ca7d64db2b805922dee1dc3eac`（columns 4589、constraints 621、indexes 147） | `<MAIN>/outputs/phase2-calc-timing-20261221/integrator/final/P25-catalog_real/catalog_real.20261221102745502.log` 第 17 行 |
| 從最終 DB 包跑 | PK1 PASS（17 步、4/4、79/138、cleanup PASS）；整合者 2026-12-22 另從 db-structure 包跑 P1／P25／P35／P32 皆 PASS | `TESTS.md` §E-1 |

## 3. 來源表頭快照（歷史輸入，不是本輪讀取）

| 項目 | 值 | 來源 |
|---|---|---|
| 快照 id | `SNAP-LIVE-ROW1-20261217` | `<LS>/phase2-local/db/migrations/0003_header_registry.up.sql:25` |
| 擷取日期 | **2026-12-17**（`captured_note` = `HEADER_ROW_ONLY: 0 business rows; captured 2026-12-17`） | 同上 |
| 內容 | 只有第 1 列表頭：2,306 個表頭、92 張 sheet、0 業務列 | 0003 header 第 2–3 行；P13 `sheets 92` |
| 原檔 sha256 | `40b1b87c0670f0838c23267eccfe7dd4f288d564f9dc099851d774d005c568f8`（LIVE-HEADERS.json row 1） | 0003 header 第 2 行 |
| 本輪是否重讀 Live 表頭 | **否**。可驗的是「快照各欄都有去向」，不是「現行 Live 每欄已重新核對」 | Codex 第 k 輪 `ENGINEER-DB-REVIEW.md` §一 |

## 4. 工具版本（與第 l 輪相同，未變）

| 工具 | 版本 | 來源 |
|---|---|---|
| Node.js | v24.14.0（`.ts` 以 type stripping 執行，不是型別檢查） | run-all-report.json `node` |
| TypeScript | 5.9.3（只做 typecheck，T1–T7） | run-all T1 note；`M1-M4-INSTRUCTIONS.md` §2 |
| PostgreSQL | 17.12（x86_64-windows, msvc-19.44.35229, 64-bit） | P13 `BASELINE.json` `pg_version`；P25 log |
| PostgreSQL binaries 參考值 | zip `postgresql-17.12-1-windows-x64-binaries.zip` 386,263,884 bytes，sha256 `a2cd8a774389347b70be7748ac4a37ef43cb6ee539c5fc3e85ae264b15e4a04c`（只供比對，**不是下載指示**） | db-structure `README-zh.md` §2 |

## 5. 歷史設計與可執行 schema 分開

| | 歷史 vNext 設計 | 可執行 schema（本基準） |
|---|---|---|
| 是什麼 | 設計稿；本包只看得到它在 0003 `staging.column_map.vnext_target` 留下的逐欄目標 | 34 組 migration 套到真 PostgreSQL 17.12 後 introspect 的結構 |
| 數字 | 任務卡 ONE-C-06 s1 所說「142 表／3,197 欄」：**設計原檔位置 UNKNOWN**，本包無法驗證；來源欄指向的 vNext 目標 = 92 表／2,300 欄（由 CROSSWALK 推得） | 79 表、138 view、1,333 表欄位、PK 79／FK 82／UNIQUE 46／CHECK 413（0035 以新的 `uq_command_receipts_type_actor_key` 取代 0008 的收據唯一鍵，UNIQUE 數不變） |
| 證據 | `DESIGN-DIFF.md` | `DICTIONARY.md`、`evidence/SCHEMA-DICTIONARY.md`、P25 |

兩者不可互相代表：可執行 schema 不是 vNext 全量落地；vNext 目標也不是已建好的表。
