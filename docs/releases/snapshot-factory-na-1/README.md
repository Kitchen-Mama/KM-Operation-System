# 第一階段 Snapshot：工廠不適用列阻擋發布修補

本版維持22欄、每站點＋SKU＋品況一列、海外量與factory_qty同列，欄位完整定義見[FIELDS.md](FIELDS.md)。本次只換[98_ GS](gs/98_api_v1_site_allocation_snapshot.gs)，前端、policy、排程時間與原始庫存不變。屬第一階段Live修補，來源推main。

## Owner 418狀態的判讀

runtimeStorageContract=SITE_STOCK_SUMMARY_V4表示新程式已載入，但jobStatus=FAILED、summarySchemaVersion1、FACTORY|ALL拒絕FACTORY_QTY_UNCONFIRMED_OR_TW_ALLOCATED，不能算已完成發布。表頭22但1871列讀取SUMMARY_ROW_FORMAT_INVALID，只表示現有資料不符合新契約；不應靠手動清空來掩蓋或繞過。

## 可重現的程式缺陷與修補

原真實計算器對LIKE_NEW固定回NOT_APPLICABLE／LIKE_NEW_NOT_PLANNED、數量null，因為此品況不參與規劃。舊儲存檢查把這種已確認不適用與真正UNAVAILABLE混在一起，導致一列即可擋住整個工廠單位。離線已用真實計算器與舊98原碼重現同一拒絕代碼。

只有同時符合LIKE_NEW、不適用的指定原因、兩個數量皆null且沒有池分配的情況，才在正式表存factory_qty=0、factory_state=NOT_APPLICABLE。相容API讀回時仍還原原本不適用／null契約，不改舊畫面或交易語義。NEW未知數量、真正投影失敗、正數TW分配仍拒絕，不補0。

新增runtimePatch=FACTORY-NA-1及factoryDiagnostics彙總：各狀態／品況筆數、確認不適用筆數、未確認數量筆數、正數TW筆數。不輸出SKU、站點庫存或憑證。這可縮小若仍失敗時的實際原因；目前不能斷言這是正式資料唯一的原因。

## 驗證

功能574/574、結構13/13，錯誤／guard／scope均0。新增14個反例及正向測試，涵蓋舊原碼拒絕重現、真實NEW＋LIKE_NEW引擎輸出、整個Factory worker到完整發布、海外7／工廠32同列、不適用0、API還原、輸入不被改動，以及NEW真正投影失敗仍拒絕全批並保留原表。原560項不降低斷言。真平台與正式數字仍待Owner驗收。

## 不要清空；更新後只啟動一次

1. 確認沒有活動Snapshot及publicationPending未決提交，備份現有98_；若仍有工作執行先不要中途換碼。
2. 完整替換本次98_、儲存並更新既有部署，/exec不變。main push不會代替GS部署，本版與418來源不同。
3. 執行唯讀siteAllocationSnapshotPublicationStatus，確認runtimePatch=FACTORY-NA-1。舊FAILED／舊refused在新工作完成前可能還存在。
4. 無活動工作與未決提交、兩種當日缺口就緒時，只執行一次runDailySiteAllocationSnapshot；若等待缺口就等原流程續跑。不要清正式Tab、刪隱藏工作區、連按兩次或移除閘門。
5. 完成再查：success=true、DONE、jobError=null、refused為空、summarySchemaVersion4、storageVersion2、publicationPending=false、physicalColumns22、physicalRowKindColumn=false，rowCount／presentRows相符。同列的兩種量及明細由Owner抽查。
6. 若仍FAILED，請回傳runtimePatch、refused、factoryDiagnostics與code；不要清資料重試。unconfirmedQtyRows非0或positiveTwRows非0不能當成無庫存。
7. 成功後按Search讀新批次。重複Run可能回SKIPPED_ALREADY_CURRENT，這是去重，不是未覆寫；不需要為了測試第二次而改庫存或清表。後續既有每日流程在完整成功時自動取代。

Codex未部署GS、執行正式函式、寫DB或改正式排程。本次工廠修補與第二階段PO設計完全分開。
