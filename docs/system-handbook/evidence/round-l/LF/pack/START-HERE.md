# START-HERE：DB 工程師檢查包（第一批，只含 DB）

> **候選，未核准不外傳。** 本包是第 l 輪（2026-12-21）本機候選；不是 DB 驗收、不是上線許可、不是 M1–M4 簽核、不是 GS 移植驗收。要交給外部工程師前，Owner 必須先核准分享範圍（`SHARE-LIST.csv`）。
>
> **絕對不要碰 Live。** 不連 Live／Sandbox／UAT、不對任何雲端或 Supabase 專案執行 SQL、不讀機密、不把真資料交給任何 AI。只在自己電腦的拋棄式 PostgreSQL、合成資料、127.0.0.1 上重現。

路徑記號：`<LS>` = Local Server 工作樹根目錄（含 `phase2-local/`）；`<MAIN>` = Operation System 工作樹根目錄；`ROUND` = `<MAIN>/outputs/phase2-ship-actor-source-gate-20261221`；`<LF>` = `ROUND/LF`。本包內檔案以相對路徑引用。

## 1. 目標

請工程師用程式、SQL 與可執行證據判斷：**目前可執行的 DB 結構（33 組 migration、79 表、138 view）方向是否可繼續本機開發**，並逐項列出要先修的問題。結論三選一：可繼續／修正後繼續／暫停，並寫限定範圍。

## 2. 非目標（本批不做、不要求）

- GS 原始碼與完整移植驗收：**另批**。本批不要求先看 GS；必要的來源規則只用已准許的追溯證據說明（例如 `ROUND/LB/DECISIVE-COLUMNS.md` 的 file:line）。
- 真資料品質、業務鍵、型別核准、六欄（A-D1..A-D6）選擇：都 OPEN，需 Owner／資料授權，見 `KNOWN-GAPS.md`。
- RLS／Supabase／正式角色／正式登入／Drive／Gmail：未設計或未驗證。
- 部署、writer 切換、刪列合併、匯入真資料：不在任何授權內。

## 3. 閱讀順序

1. `BASELINE.md`：凍結版本（LS HEAD、manifest、run id、工具版本、表頭快照）。先確認你手上的檔案就是這一版。
2. `KNOWN-GAPS.md`：還沒做／沒驗的範圍。**先讀缺口，再看 PASS。**
3. `MIGRATIONS.md` ＋ `MIGRATIONS.csv`：33 組 up／down、sha256、用途；乾淨 DB 升級／降版／再升級指令。
4. `LINEAGE.md`：raw → staging → core 血緣，原值保存在哪裡。
5. `CROSSWALK.csv`：2,306 個來源欄逐欄去向（sheet 欄 → raw → staging → core）。
6. `DICTIONARY.md`（全文 `evidence/SCHEMA-DICTIONARY.md`）與 `ERD.md`：表、欄、約束、工程 FK。
7. `DESIGN-DIFF.md`：可執行結構 vs 歷史 vNext 設計。
8. `DEDUPE.md`：去重候選與反例（未讀真資料，沒有做實際去重）。
9. `TESTS.md`：真 PG 合成測試、首跑失敗、SKIP、UNRUN。
10. `AI-REVIEW.md`：若用 AI 輔助審查，先給它這份。
11. `ENGINEER-REPLY.csv`：空白回覆表，一列一個審查面向。

## 4. 工程師要回答的問題

| # | 問題 | 主要證據 |
|---|---|---|
| Q1 | 33 組 migration 能否在乾淨 PostgreSQL 17 依序升級、全降、再升級且結構相同？哪一組的 down 不可接受？ | `MIGRATIONS.md`、`TESTS.md` P40／P11 |
| Q2 | raw（`raw.source_cell` 逐格原值＋`cell_kind`）→ staging（92 個 `land_<sheet>` text view）→ core／ref（13 個 core 表＋`ref.document_templates` 有來源對應）的分層是否合理？原值與 lineage 保存是否足夠？ | `LINEAGE.md`、`ERD.md` |
| Q3 | 2,306 個來源欄的去向（core 433、ref 30、staging only 1,837、待決 6）有沒有錯配？哪些欄應該先升級到 core？ | `CROSSWALK.csv`、`evidence/ACCEPTANCE.md` |
| Q4 | core 商業欄全是 `text`、PK 是提議值、core 之間 0 條 FK：要補哪些業務鍵／FK／CHECK、需要什麼資料證據？ | `DICTIONARY.md`、`ERD.md`、`KNOWN-GAPS.md` |
| Q5 | 去重只分類不刪除（0006／0013／FC reconcile）：分類規則與 HOLD 設計是否可用？反例是否足夠？ | `DEDUPE.md` |
| Q6 | 交易／冪等／未知結果／權限拒絕（合成）設計是否可繼續？ | `TESTS.md` C 組 |
| Q7 | 0033／0034 規劃 gate（不可信來源、NORMALIZE 只做比較）與 LB §7 六項工程預設是否可接受？ | `KNOWN-GAPS.md` G-09、`ROUND/LB/RESULT.md` §7 |
| Q8 | 權限邊界：0 角色、RLS 0、9 個 staging 函式 EXECUTE 給 PUBLIC。上 Supabase 前最少要做什麼？ | `KNOWN-GAPS.md` G-06／G-07 |
| Q9 | 可執行結構與歷史 vNext 設計的差距中，哪些是缺漏、哪些是刻意不做？ | `DESIGN-DIFF.md` |

每個回答請指到具體檔案＋行號或 `表.欄`，並寫重現方式（`ENGINEER-REPLY.csv`）。

## 5. 怎麼重現（最短路徑）

只需要 DB-only 包 `ROUND/integrator/pack/db-structure/`（114 檔，PACK-MANIFEST sha256 `5748a1bd4ed2ad58d0fe6b18293755dc23a9c4bc050900ac50f40c448b5ab824`）＋ Node v24.14.0 ＋ PostgreSQL 17.12 binaries（自備，已核准來源；本包不下載）。指令見 `MIGRATIONS.md`「乾淨資料庫」一節。全量重現（M1）見 `ROUND/G/M1-M4-INSTRUCTIONS.md` §1–§3。

## 6. 本包的限制

- 所有 PASS 都來自合成資料；**通過不是正確性證明**，也不是業務等價。「0 unmapped」只表示每個來源欄都有去向，不表示已完成業務遷移。
- 表頭快照是 2026-12-17 的凍結快照，本輪沒有重讀 Live 表頭（`BASELINE.md` §3）。
- 本包所有文字由 Claude 產生、尚未經 Codex 覆核；檔案清單與 sha256 見 `SHARE-LIST.csv`。
- 文中 `ROUND/...`、`<LS>/...`、`<MAIN>/...` 的引用是**出處指標**（私有工作區），不在分享清單內；只拿到本包的人讀不到它們。需要哪一份，由 Owner 另行核准分享，不要自行索取整個 outputs 資料夾。
- `<LF>/tools/` 的 7 個腳本可從凍結報告重產本包的 CSV／字典／ERD／TESTS／SHARE-LIST（只讀凍結檔，不連 DB）。
