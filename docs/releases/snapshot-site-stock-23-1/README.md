# 同列庫存 Snapshot：第一階段 Live 修補

Owner 已明確更正：這次 Snapshot 為第一階段現行 Live 修補，程式碼來源推送 main，不屬於第二階段。GS 與先前提供的已驗證交付檔逐位元組相同；不是要 Owner 換另一份不同的 GS。

## 本輪範圍

採 Owner 已確認的「站點＋SKU＋品況」一列。海外倉與 factory_qty 同列，移除正式 Tab 的兩個 reason、兩個 CN／TW 數量欄，改為 [完整 23 欄](FIELDS.md)。倉庫 ID 保留在各自明細，不新增混淆的彙總 warehouse_id。

只改 98_ 的儲存／相容讀取與 TW 來源工廠過濾。既有前端、登入、Avg Sales 獨立通道、policy、兩種缺口與建議閘門、排程時間皆不改。前端相容 API 暫仍回舊 cn／tw 欄位（cn 為 factory_qty、tw 為 0），不是已改掉畫面兩欄。真正實體庫存及出貨權限不受影響。

## 實際覆寫方式

1. 計算中只寫程式擁有的隱藏工作區，正式 Tab 保留最後成功值。
2. 所有要求單位成功並通過明細合計檢查後，單次矩形寫入第一列及全量正式資料，清空舊尾列與舊欄內容；不是新增到正式表尾。
3. 只有 SITE_STOCK 彙總列在正式 Tab；OP_STOCK／FACTORY_POOL 保留在隱藏技術區供 Order Planning 和整池彈窗讀取。不要刪該區。
4. 寫入結果不明時保留復原日誌與資料，讀取拒絕半套發布；不先清空正式表。
5. 混合舊新批次的局部重算不能被假裝成完整同列結果，須改跑完整 Daily 流程。

## 驗證與限制

固定離線驗證：功能544/544、結構13/13，錯誤／guard／scope均0；395個封存成員核對相符。完整測試收據保留於 Local 封存包，不隨本次三檔來源提交公開。真實計算引擎＋合成資料已驗證：海外 7、工廠 32 同列；FC 權重 100／300／100 分配 CN 160 為 32／96／32；TW 工廠來源排除但台灣目的站保留；缺 FC 的既有零權重行得到 0。不是把 unknown 或讀取失敗補成 0。

實測包含第二次全量取代、失敗保留舊表、提交日誌復原、舊 OP／工廠池在新工作期間仍可讀，以及 metadata 計數不能冒充實際列。

未執行正式 GS、DB／SQL、排程或真瀏覽器。Owner 先前 FAILED＋僅 OVERSEAS787 的實際個案仍需新版完整工作的狀態驗收，不能據此宣稱 Live 已修好。歷史文件及測試保留，不是本輪部署指令；不要執行舊建置工具。

## 發布路線與驗收

本包只把本次第一階段修補的 98_ 來源、完整欄位與驗收說明推送 main。這不代表 GS 已自動部署或正式 DB 已變更；Owner 手動更新既有 GS 部署並驗收，Codex 不代執行正式函式或調整排程。

第二階段及 Ace 的固定路線不變：Claude 各自分支 → Codex 覆核 → codex/local-server → Sandbox 驗收 → Live。本輪不合併整個 Local 分支，也不帶入 Ace 或其他第二階段檔案。

本次第一階段由 Owner 更新現行部署時：

1. 記錄原 98_、部署版本及最後成功資料；確認沒有活動 Snapshot／提交復原工作。不要刪正式 Tab、手動改欄或刪隱藏工作區。
2. 以[本次98_來源](gs/98_api_v1_site_allocation_snapshot.gs)完整替換 98_，不是另建同名函式；儲存並更新既有部署，維持 /exec 不變。若已使用先前交付的同一份檔案，不必因來源改推 main 再替換一次。
3. 先執行唯讀 siteAllocationSnapshotPublicationStatus，保留 jobStatus／jobError／publicationPending。舊表出現 schema1／26 欄是尚未產生新版資料，不是新格式通過。
4. 無活動工作且前置缺口就緒時，只執行一次 runDailySiteAllocationSnapshot。若 WAITING_GAP／DEFER，等前置工作；不要連按或繞過缺口閘門，也不要改正式排程。
5. 完成後再查唯讀狀態：jobStatus=DONE、jobError=null、summarySchemaVersion=3、storageVersion=2、publicationPending=false、physicalColumns=23；physicalRowsByKind 只有 SITE_STOCK。units 的 rowCount／presentRows 一致才算實際資料存在。
6. 檢查同站點 SKU 品況只有一列，兩種數量同列、倉庫明細合計等於工廠量；成功無庫存為 0，真正失敗保留明確狀態。第二次成功重跑不累加列數，輸入不同造成合法筆數差異除外。
7. Site Inventory：核對 3rd Party Stock、Factory share 與整池／本站明細；Order Planning：海外獨立月份規則與 Factory Stock；Avg Sales：仍走 amazon_daily_sales_snapshot，不等待本快照。對照至少一個有庫存及一個確認無庫存 SKU。
8. 快取：同站併發單一請求、5 分鐘期限、Search／寫入／登入變更失效，晚到舊回應不覆蓋新值；實際瀏覽器網路與載入時間由驗收環境確認。
9. Automation 不在本輪改時間。獨立驗證兩種當日缺口完成 → Snapshot 完整發布 → 建議工作，不以 accepted 代替 completed。

若失敗，先提供此唯讀狀態的安全摘要，不貼帳密／token／整份庫存。已切成 23 欄後不能只退回不支援新格式的舊 98_；需保留本版相容讀取或在維護窗口成套復原先前的表與控制狀態。
