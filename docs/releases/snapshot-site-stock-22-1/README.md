# 第一階段 Live Snapshot：移除 row_kind 與修補完整發布

本次屬第一階段現行Live修補，程式來源推main；不是第二階段整合或Ace審查包。只更新[98_ GS](gs/98_api_v1_site_allocation_snapshot.gs)、本說明與[完整22欄](FIELDS.md)，不帶入其他前端或第二階段修改。

## 本次修補

- 正式表移除 row_kind，改為每站點＋SKU＋品況一列，海外量與 factory_qty 同列。保留 warehouse ID 明細，TW來源工廠不參與分配。
- 支援讀取原26欄及先前23欄，避免更新程式當下就無法讀取正確的舊資料。
- Owner回報 `jobStatus=FAILED`、`jobError=SUMMARY_ROW_KIND_INVALID`。離線已用舊23欄程式＋不相容資料列重現同一代碼：舊版在完整發布前先解讀舊列，因此整批重算也會被舊列擋住。
- 新版只對已知22／23／26欄表頭建立延遲讀取介面。完整DAILY發布不讀取／猜測舊列欄位，從全部新算出的單位組成新表；只有全部成功才覆寫。一般畫面與局部刷新仍嚴格拒絕不相容舊列；未知表頭一律拒絕。
- 唯讀狀態在資料解碼失敗時，仍回報實際表頭數、實體筆數及舊row_kind分布，不再全部顯示空白。新增執行中契約標記，區分「程式更新了」與「資料真的發布了」。

這修補了可重現的失敗路徑，不表示已直接查證或修好正式資料。原26欄／23欄封存包、正式表與其他修改都保留。

## 驗證

離線功能560/560、結構13/13，錯誤／guard／scope均0。包含：舊錯誤原碼重現、26→22與23→22、表頭23但資料仍26欄的失敗狀態、全量成功才取代、工廠失敗不清表、局部刷新不能繞過舊列檢查、第二次覆寫不追加、未知提交復原、海外7與工廠32同列、既有Order Planning／工廠彈窗API資料保留。既有算法、Avg Sales獨立通道、前端、policy與排程時間不變。

第一個開發回歸因測試內重複宣告變數而中止，紀錄保留；已修測試名稱，沒有放寬數量／安全斷言。真瀏覽器、真數值、Apps Script平台與排程尚未驗收。

## Owner 操作順序

1. 先確認沒有Snapshot工作正在執行。若仍RUNNING或publicationPending=true，先保留狀態，不中途替換或反覆按Run。你回報的FAILED不是成功，不必為了保留那次工作一直等待。
2. 備份現有98_；完整取代為本次檔案並儲存，不另建重複函式。不手改表頭、不刪正式Tab、不刪隱藏工作區。
3. 更新既有部署為新版本，/exec不變。本次GS與先前23欄版本不同，不能因main已push就省略更新GS；編輯器／時間觸發執行也須確認已儲存最新原碼。
4. 執行唯讀 `siteAllocationSnapshotPublicationStatus`。應看到 `runtimeStorageContract=SITE_STOCK_SUMMARY_V4`、`targetPhysicalColumns=22`。若尚未完整重算，summarySchemaVersion仍1／3、舊jobError仍存在，不能誤判已完成。
5. 無活動工作、未決提交，且兩種當日缺口已就緒時，手動執行一次 `runDailySiteAllocationSnapshot`。若等待缺口，讓原流程續跑，不連按或繞過。完整發布可能接續已等待中的建議工作，不會調整每日排程時間。
6. 完成後再執行唯讀狀態，驗收：

```text
success: true
runtimeStorageContract: SITE_STOCK_SUMMARY_V4
targetPhysicalColumns: 22
jobStatus: DONE
jobError: null
summarySchemaVersion: 4
storageVersion: 2
publicationPending: false
physicalColumns: 22
physicalRowKindColumn: false
```

7. 實體筆數合理、各單位rowCount等於presentRows；同站點SKU品況不重複，海外與工廠量同列，工廠明細合計等於factory_qty。成功無庫存為0。若Sheet原來有row_kind篩選條件，檢查是否仍在用舊欄位置篩選；不要把被篩選隱藏當作資料未產生。
8. 按Search讀新資料，抽查Site Inventory海外量／工廠本站與整池明細、Order Planning海外與工廠量；Avg Sales不等待此Snapshot。確認快取失效後不再回舊批次。真數值由Owner驗收，不以離線測試替代。

## 不做的事與回退

不修改正式排程時間，不按InstallDaily／RemoveDaily，也不由Codex執行正式函式、改GS／DB或部署。每日時間不變不代表當天自動重跑；若今天排程已FAILED，本次更新後需Owner依上列條件單次Run，或等下一次既有排程。

已切成22欄後不能只退回不支援22欄的舊GS；需在維護窗口成套復原表、控制狀態及對應程式，或保留本版相容讀取。計算失敗保留先前表；未知提交由有上限的日誌復原，禁止手動先清空表。
