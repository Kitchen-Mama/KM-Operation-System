# ACE-REPLY-FORM：工程師技術驗收回覆格式（km-db-candidate-r3）

> 候選，未核准不外傳。空白表；Claude／Codex 不代填、不代勾。請在 Owner 完成業務核對之後填寫。

## 必填欄位（`ACE-REPLY.csv` 同名欄）

| 欄 | 怎麼填 |
|---|---|
| verdict 結論 | 三選一：**可繼續**／**修正後繼續**／**暫停** |
| scope 限定範圍 | 你的結論只適用的範圍（例如「34 組 migration 升降版」「staging 分層」「權限邊界」） |
| candidate 候選名稱 | `km-db-candidate-r3` |
| manifest_sha256 | 你用 `--expect-manifest-sha` 驗證通過的 64 位 hex（包外提供的值） |
| file 檔案 | 具體檔案路徑（相對本資料夾）＋行號 |
| table_column 表／欄 | `schema.table.column`（沒有就寫 —） |
| finding 問題或確認 | 一句話描述 |
| repro_steps 重現步驟 | 從本資料夾根目錄開始的指令 |
| evidence 證據 | 你的輸出（PASS／FAIL 行、log 檔名；不要附真資料或憑證） |
| task_id 任務 ID | 手冊任務 ID（回報 Issue 用） |

## 回報方式

- GitHub Issue：標題帶任務 ID 與 manifest_sha256 前 12 碼，內文貼上 CSV 內容或附檔。不要貼 token、密碼或任何真資料。GitHub 存取權尚未驗證；若無法開 Issue，把填好的 CSV 交回 Owner。
- 回報不是自動通過；由 Codex 分流、Claude 修正後再請你複驗。
