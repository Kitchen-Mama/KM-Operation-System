# Claude 下一步：離線驗證器與決策清單

日期：2026-12-11，Asia/Taipei。接續 `14-codex-review-response.md`，本輪屬於移植準備工具，不是正式 Server 實作。

## 審核結論

分類方向與五項共用主檔 FK 原則可保留；59／11／8／25 是這份匯出與程式證據下的暫定分類，不是全部 Live 流程已驗收。不可因此刪表、合併交易或宣稱三環境已對齊。

請先修正兩處證據語意：

1. `pricing_list.updated_at/updated_by=import` 只證明該列標示匯入更新，不能證明價格被改，也不能唯一證明是哪一個 importer。公開 04_ 既有列同步路徑只更新 ASIN／metadata，明確不改價格。區分「新增初始價格列」「既有價格實際變更」「ASIN／身份同步」「人工修改未知」，沒有前後價格與 command/journal 就不能把 90 列稱為 90 次價格變更或已確認稽核漏記。
2. 13_ 的 `supplier_price_list` 需求不等於 `factory_price_list` 可刪；已知結構缺口仍只屬舊匯出。Confirm condition guard 不能只因幾個模組找不到字串就宣稱整條呼叫鏈一定沒有，缺少依賴證據應保留 UNKNOWN。

Codex 本輪已修補公開 24_／48_ 的 AI Plan verdict 傳遞與 checked gap-state binding。下一輪引用 main 的本次發布版本，保留舊 pin，補列這兩個程式差異；前端發布不代表 GS 已更新。不要讀取受限模組或推測其內容。

## 可直接開始的準備工作

工作地點仍為既有 Local Server。只新增 `tools/phase2/`、`tests/phase2/` 的離線準備驗證器與對應文件；不要修改應用程式、歷史 SQL、GS 或任何其他 checkout。不安裝 Server、不連 Supabase、不使用網路、不 commit/push。

以既有 `15-fresh-export-requirements.md` 為契約，做一個唯讀 intake checker，先只對合成 xlsx fixtures 執行：

- 用現有可靠的 workbook parser，欄位依 header 名稱定位，不依 P／AA 等固定位置。
- 檢查 raw 路徑已 ignore 且未 tracked；拒絕覆寫 input，記錄開始／結束 hash 和大小。
- 檢查 tab／header、listing ID 與 scoped Site SKU 唯一性、FC year＋listing 綁定與孤兒連結、事件 line ID、condition、gap lineage marker、目的倉 alias 衝突。
- 外部 metadata 缺失、未知來源／版本／時區要回 REVIEW_REQUIRED，不能自動 PASS。
- NEW／LIKE_NEW 不合併、不從 SKU 後綴猜 condition；舊 FC 不複製到兩個 listing。
- 空白／0／缺欄／公式／無 cached result 要分開；數字型 ID 只標格式風險，不猜回前導零；不合併幣別或自行換算時區。
- C9 先檢查已核對的實際 supplier contract，缺欄只報告，不補價格或改 schema。新增欄位是 drift 提醒，不直接當資料損毀。
- 輸出分開：可版本控管報告只有規則、代碼、數量、工具版本；列值、ID 與衝突樣本只在 git-ignored work。不要把真實值放入 CLI log、fixture 或公開文件。

合成測試至少涵蓋：正常、欄位換序、缺欄、額外欄、重複 ID、同 scope 重複 Site SKU、合法 New/Like New 雙 listing、FC 重複／孤兒／待綁定、空白與真零、formula/cache 缺失、alias 衝突、未知時區／版本、input hash 不變、raw 被 tracked／未 ignore。報告必須標「合成測試已執行」而不是 Live 驗收。

沒有新匯出就不要重跑舊檔得出新 Live 結論；工具完成後停在合成測試結果。Owner 提供新檔與 metadata 後，才做一次唯讀 intake，不能自動 dedupe／轉換／載入。

## 決策收斂，不反覆擴張文件

新增一頁 `16-owner-decisions.md`，只保留阻擋第一條流程的決策；每項列選項、建議、影響與待核准：

- Factory stock 的實際權屬：不能因表上沒有 company 就猜共用或分公司。對照倉庫 owner、權屬分配和 ledger authority。
- Stock model：建議內部 balance＋movement ledger 統一模型，外部 snapshots 保持獨立權威；不同 warehouse／owner／condition pool 不合併。
- Listing condition：建議有依賴後不可直接變更，改建新 listing；Site SKU relabel 另保留 alias 與歷史快照。此為提案，尚未核准。
- Confirm condition 不符、超過核准量：建議拒絕一般流程，若需例外則另走有權限且可稽核的重新核准，不用默認警告放行。不可直接改 Live。
- 價格稽核：建議真正改價／幣別時記前後值與來源，純 ASIN 同步不冒充改價；初始建價可另記 CREATE 事件。

WMS 串接、Amazon account→company、RO 資料用途、retention／timezone 等未確認事項保留；不要代 Owner 填答案，也不要因非核心細節擋住其餘合成驗證器工作。

交付：工具操作方式、合成測試命令與結果、privacy 檢查、上述兩處證據修正、決策清單、仍未通過的 gates。既有 232-table SQL 不重寫；Phase 1 完整驗收、三環境對齊與核心契約核准前，不開始 Server 業務實作。
