# AI-REVIEW：給 AI 審查者的指示（候選，未核准不外傳）

把這一頁原文交給任何協助審查的 AI（或人）。工程師對結論負責；AI 的輸出只是草稿。

## 必須遵守

1. **先讀 `BASELINE.md` 與 `KNOWN-GAPS.md`**，再讀其他檔案。確認你審的是 LS HEAD `bb88d84a`（Phase 2 程式未 commit）＋manifest `5ccc2a206a928ae29b6cf9404f679b3bb3c9b89d8046e9191f3420f890b8cd93`（404 列）、run `20261221-095630-35e253` 這一版。版本不同就停下來說明，不要套用。
2. **只以程式、SQL 與可執行證據判斷**：migration 檔、測試檔、測試 log、catalog／static 報告。本包的 Markdown 摘要（包括本頁）是 Claude 寫的說明，**不是正確性的證明**；摘要與 SQL 不一致時以 SQL 為準，並把不一致列為問題。
3. **PASS 不等於正確。** 合成資料的 PASS 不證明真資料可用、業務鍵正確、型別正確或權限安全。「0 unmapped」不是業務等價。
4. 每個問題都要指到**具體位置**：`檔案:行號` 或 `schema.table.column`，再加**重現方式**（指令或 SQL，只能在拋棄式合成 DB 上），以及影響與嚴重度。填到 `ENGINEER-REPLY.csv` 的格式。
5. 證據不夠就寫 **UNKNOWN**，不要猜，不要從欄名推論業務意義。

## 絕對禁止

- **不得對 Live／Sandbox／UAT／任何雲端或 Supabase 專案執行 SQL**，也不得連線。只在本機 127.0.0.1 的拋棄式 PostgreSQL。
- **不得讀取機密**：環境變數檔、憑證、設定檔、瀏覽器設定、Apps Script 設定與受限 GS 檔。本包不含它們；若你在別處看到，不要打開。
- **不得把真資料上傳給 AI**：任何 Live／試算表的資料列（第 2 列以後）都不可貼進 AI 對話或工具。本包只有表頭名稱與合成資料。
- 不得下載、安裝工具或套件；缺工具就記 UNRUN。
- 不得替 Owner 決定：六欄 A-D1..A-D6、角色、資料授權、分享範圍都不是審查者能選的。

## 建議審查順序與要回答的問題

| 順序 | 看什麼 | 判斷 |
|---|---|---|
| 1 | `MIGRATIONS.csv` 全部 34 組（不是只看 0005） | 依序 up／全 down／再 up 是否成立；down 是否真的還原；有沒有破壞性或不可逆步驟沒被標出 |
| 2 | 0002 `raw.source_cell` 與 `LINEAGE.md` | 原值、空白／空字串、cell_kind、append-only、lineage FK 是否足以追溯 |
| 3 | `CROSSWALK.csv` | 是否有來源欄去錯表／欄；staging-only 欄是否誤寫成已遷移 |
| 4 | `DICTIONARY.md`、`ERD.md` | 型別、PK、缺的業務 FK／UNIQUE／CHECK；工程 FK 是否合理 |
| 5 | `DEDUPE.md` 與 0006／0013 | 分類規則是否會誤升級或誤 HOLD；有沒有缺的反例 |
| 6 | 0033／0034／0035 與 `ROUND/LB/DECISIVE-COLUMNS.md` | 不可信來源是否一定 HOLD、NORMALIZE 是否只做比較；LB §7 六項預設 |
| 7 | `TESTS.md` C 組（交易／冪等／未知結果／權限拒絕） | 測試是否真的覆蓋聲稱的情境（讀測試檔，不要只讀 note） |
| 8 | `KNOWN-GAPS.md` G-06／G-07 | 上 Supabase 前最少需要的角色／REVOKE／RLS |

## 輸出格式

每個發現一列：`item, file_or_table_column, line, reproduce, impact, severity, recommendation`；最後由工程師填 `conclusion`（可繼續／修正後繼續／暫停）、`scope`、`engineer`、`date`。AI 不得代填姓名、日期或結論。
