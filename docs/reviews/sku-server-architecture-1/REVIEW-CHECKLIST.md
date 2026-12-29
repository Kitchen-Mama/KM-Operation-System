# Ace 審查清單

所有勾選先保持空白。請依嚴重度列發現，每項附「檔案：行號、實際行為、風險／影響、最小建議修正」。沒有問題也請明列未驗證範圍。

## A. 認證與授權邊界

- [ ] `app.ts` 是否只採信 Bearer token 與伺服器取得的 principal，不接受 query／body 自稱角色、法人、站點或使用者。
- [ ] `principal-supabase.ts` 的過期／撤銷／未開通／停權／上游不可用是否正確區分；不要以一封 email 被允許登入代替這條鏈。
- [ ] `policy.ts` 與實際 SQL 的角色／capability 是否一致。現在是 SKU 一般內容唯讀 MVP；不要推論已實作全公司所有事件權限。
- [ ] `config.ts`、`full-api-start.ts`、`auth-only-start.ts` 的環境與來源限制是否合理。公開副本的 Dev 參照已換為合成值，不是可使用的專案設定。

## B. DB、RLS 與敏感欄位

- [ ] 依 `DB-STATUS.md` 檢查四份既有定義的 RLS、GRANT／REVOKE、SECURITY DEFINER／INVOKER、search_path 與角色邊界。
- [ ] 一般 SKU 回應是否確實排除價格等受限欄位；`contract/projection.ts`、SQL RPC 投影與 API serializer 是否一致，而非只靠前端藏欄位。
- [ ] API 與 RPC 是否均沿用呼叫者身分，而非 service-role 形成繞過；身分／session／scope 變更是否會失效。
- [ ] 候選 DDL 不能當作目前雲端實際 schema 的證明。需要平台核對的項目請另列，不直接執行。

## C. API 與一致性

- [ ] `sku-source-supabase.ts` 分頁數量、重複 ID、revision 改變、缺欄／多欄、逾時與上游錯誤是否拒絕得當；不應混讀兩批資料。
- [ ] `integrity.ts`、`sku-read-model.ts` 的篩選、排序、查無資料與無權限是否分開；搜尋條件與頁面組合是否正確。
- [ ] 輸入長度、未知欄位、CORS、錯誤與日誌去識別化是否足夠。失敗不可偽裝成空陣列或成功。

## D. 前端與 Server 組裝

- [ ] 從 `live-shell.entry.html` 經 shell/controller/session/API adapter 到讀取結果，是否有繞過 API 的資料通道或與舊 GS 強耦合。
- [ ] `full-api-compose.ts` 沒有注入真實 write store；記憶體 writer、未接線的選單、Regional 等是否清楚停用，不讓 UI 暗示已可正式寫入。
- [ ] `static.ts`、`static-shell.ts`、`server.ts` 的靜態 allowlist、CSP、SDK pin、圖片二進位處理與同源範圍是否合理。
- [ ] 登出／重登／source_revision 改變時，舊畫面與快取是否可能誤用；需要真瀏覽器才能確認的項目另列。

## E. 後續演進

- [ ] 未來 Supabase writer 的交易、併發版本、冪等、審計與站點分配應放在哪一層；目前 `sku-writer.ts`／`interactions-compose.ts` 只提供模型證據。
- [ ] `db/proposals/` 兩份仍是提案。評估可以繼續的方向與最小修正，不把它們當已採用規格，不執行遷移。
- [ ] 指出應先解決的架構問題，與可在後續模組導入時處理的事項；不自行新增業務規則或重做整個系統。

## 回報格式

1. 結論：可繼續／需先修正／資訊不足。
2. Findings：按嚴重度排序，附具體檔案與行號、重現／推論依據及最小修正。
3. 尚缺工程事實：只問必要問題，將實碼事實與註解／歷史提案分開。
4. 本次讀取檔案、測試項目、未跑項與對應 commit。
5. 建議下一個單一目標；不要自行套用正式設定、權限或 DB。

Owner 最終驗收：[ ]；Codex 最終覆核：[ ]。
