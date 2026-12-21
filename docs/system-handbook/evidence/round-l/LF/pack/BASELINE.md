# BASELINE：凍結基準（候選，未核准不外傳）

本包所有數字都指向下列同一份凍結基準。換了任何一個值，就不是這一版；不要用舊輪（j／k）的 PASS 替這一版背書。

## 1. 程式版本

| 項目 | 值 | 來源 |
|---|---|---|
| LS 分支／HEAD | `codex/local-server` @ `4f6b2bf17f8520aa99ff848c3f8e82d223bbee9e`（`4f6b2bf1`） | `git --no-optional-locks rev-parse HEAD`（LF 於 2026-12-21 讀）；`ROUND/pre-LS-HEAD.txt` |
| MAIN HEAD（只作文件位置參考） | `358c9aca` | `ROUND/pre-Main-HEAD.txt`；`integrator/FINAL-RESULT.md` §1 |
| Phase 2 程式 | **未 commit**：只 clone 或 checkout HEAD **無法**重現 | `ROUND/G/M1-M4-INSTRUCTIONS.md` §0 |
| 工作樹 manifest | `ROUND/integrator/manifest/REPRO-MANIFEST.csv`，**387 列**，sha256 `5a4d1a5926fbb8ea62d52e9bb159935c80e8a191fd40bdf969e3a118e4e6d864` | `integrator/FINAL-RESULT.md` §1 |
| manifest 對 LS 工作樹重驗（LF） | `SUMMARY rows=387 match=387 eol_only=0 diff=0 missing=0`，exit 0 | `<LF>/work/verify-manifest.out.txt`（工具 `<MAIN>/outputs/phase2-baseline-db-ship-20261220/JE/verify_manifest.cjs`，唯讀） |
| 程式快照 | `ROUND/integrator/close-phase2-local-sha256.txt`，369 檔，sha256 `58d3c69d2564e71fdd2c9f077d32de8c536a2424788d4bd0831ca7ef1d423beb` | `ADDENDUM-RULES.md`「The baseline is FROZEN」 |
| DB-only 包 | `ROUND/integrator/pack/db-structure/`：114 檔；`PACK-MANIFEST.csv` sha256 `5748a1bd4ed2ad58d0fe6b18293755dc23a9c4bc050900ac50f40c448b5ab824`；`README-zh.md` `cda74e3d6833fe37e79acfce6ca33cd6f127dfdecfb1e2467a26d1beda3097af`；`VERSION.json` `5ee333f72267c1de836f5f76a4b8012411915953edc72557a3d808eb7452d7c3` | `integrator/FINAL-RESULT.md` §1；LF `sha256sum` |
| Migration 集合 | 33 組（0001–0034，0019 空號）；dbpkg digest `ec1afb584da98d7964367a9d35bcd20fc6833efa3ca21e48cc06431ebf211154`；P13 baseline digest `08fce056660ee63df2cc4f9e2bbae1a6ba44665324c2c34a328e169282e9ff37` | `MIGRATIONS.md` |

## 2. 實際重跑

| 項目 | 值 | 來源 |
|---|---|---|
| run id | `20261221-043745-234169`（2026-12-21T04:37:45Z 開始） | `ROUND/integrator/LATEST.json`（sha256 `aa7425d9a77f69e9ab366c4c67fe08ac66391f29e66c62f0037a31e59854643b`） |
| 報告 | `ROUND/integrator/final/run-all-report.json` sha256 `e051a18943575d0585c0dd20e50af43caa0a59821f0a628bbcaf76899689a9c6` | `LATEST.json` `report_json_sha256` |
| 判定 | AUTOMATED 116/117 PASS（FAIL 0，SKIP 1：U10）；PG CLEANUP PASS（64）；MANUAL 4 UNRUN；READY NO | `TESTS.md` §0 |
| P13 覆蓋報告產生時間 | 2026-12-21T04:55:33.457Z（同一 run） | `evidence/P13-COVERAGE-README.md` 第 5 行 |
| P25 catalog 對比 | stamp `20261221050959505`；catalog dump sha256 `d45415c79633d3731034b26c5b692008f5ca2d78e6a156d97f05405217ce8eae`（columns 4589、constraints 621、indexes 147） | `ROUND/integrator/final/P25-catalog_real/catalog_real.20261221050959505.log` |

## 3. 來源表頭快照（歷史輸入，不是本輪讀取）

| 項目 | 值 | 來源 |
|---|---|---|
| 快照 id | `SNAP-LIVE-ROW1-20261217` | `<LS>/phase2-local/db/migrations/0003_header_registry.up.sql:25` |
| 擷取日期 | **2026-12-17**（`captured_note` = `HEADER_ROW_ONLY: 0 business rows; captured 2026-12-17`） | 同上 |
| 內容 | 只有第 1 列表頭：2,306 個表頭、92 張 sheet、0 業務列 | 0003 header 第 2–3 行；P13 `sheets 92` |
| 原檔 sha256 | `40b1b87c0670f0838c23267eccfe7dd4f288d564f9dc099851d774d005c568f8`（LIVE-HEADERS.json row 1） | 0003 header 第 2 行 |
| 本輪是否重讀 Live 表頭 | **否**。可驗的是「快照各欄都有去向」，不是「現行 Live 每欄已重新核對」 | Codex 第 k 輪 `ENGINEER-DB-REVIEW.md` §一 |

## 4. 工具版本

| 工具 | 版本 | 來源 |
|---|---|---|
| Node.js | v24.14.0（`.ts` 以 type stripping 執行，不是型別檢查） | run-all-report.json `node` |
| TypeScript | 5.9.3（只做 typecheck，T1–T7） | run-all T1 note；`M1-M4-INSTRUCTIONS.md` §2 |
| PostgreSQL | 17.12（x86_64-windows, msvc-19.44.35229, 64-bit） | P13 `BASELINE.json` `pg_version`；P25 log |
| PostgreSQL binaries 參考值 | zip `postgresql-17.12-1-windows-x64-binaries.zip` 386,263,884 bytes，sha256 `a2cd8a774389347b70be7748ac4a37ef43cb6ee539c5fc3e85ae264b15e4a04c`（只供比對，**不是下載指示**） | db-structure `README-zh.md` §2 |

## 5. 歷史設計與可執行 schema 分開

| | 歷史 vNext 設計 | 可執行 schema（本基準） |
|---|---|---|
| 是什麼 | 設計稿；本包只看得到它在 0003 `staging.column_map.vnext_target` 留下的逐欄目標 | 33 組 migration 套到真 PostgreSQL 17.12 後 introspect 的結構 |
| 數字 | 任務卡 ONE-C-06 s1 所說「142 表／3,197 欄」：**設計原檔位置 UNKNOWN**，本包無法驗證；來源欄指向的 vNext 目標 = 92 表／2,300 欄（由 CROSSWALK 推得） | 79 表、138 view、1,333 表欄位、PK 79／FK 82／UNIQUE 46／CHECK 413 |
| 證據 | `DESIGN-DIFF.md` | `DICTIONARY.md`、`evidence/SCHEMA-DICTIONARY.md`、P25 |

兩者不可互相代表：可執行 schema 不是 vNext 全量落地；vNext 目標也不是已建好的表。
