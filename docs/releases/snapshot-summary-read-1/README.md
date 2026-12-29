# 本次98更新：22欄讀回與未完成提交收尾

這是第一階段Live修補，只換本包98_；前端、policy、Avg Sales、正式排程與22欄表頭不變。不是Carrier或第二階段發布。

## 已確認的問題

Owner 419部署回報16:02：runtimePatch FACTORY-NA-1、RUNNING、publicationPending=true、schema1、610實體列、SUMMARY_OVERSEAS_TOTAL_MISMATCH。工廠594列已算完，未知數量0、TW配給0。

正式表已寫入，不代表提交已完成：試算表把未知數量的null存成空格，讀回為空字串；舊22欄讀取器只還原factory_qty，未還原海外倉數值，因而在其他站點的未知列拒絕整批。新讀取器只把四個數值欄的空格還原null，不補0、不放寬真正不一致的拒絕。

## Owner操作順序

1. 不清空正式表或隱藏暫存表，不重新按runDaily，不改排程。先確認執行項目沒有仍在執行的Snapshot worker；僅沒有Cloud log不足以判定沒有工作。
2. 將本包 `candidate/gs/98_api_v1_site_allocation_snapshot.gs` 完整更新到同一專案98_，儲存，更新現有/exec部署。不要同時套其他舊包。
3. 執行唯讀 `siteAllocationSnapshotPublicationStatus`。確認runtimePatch為 `SUMMARY-READ-1`。
4. 若 `publicationPending=false`、`jobStatus=DONE`、schema4已成立，跳過本步。若仍 `publicationPending=true` 且沒有活動worker，手動執行一次 `recoverSiteAllocationSnapshotPublication`，不是runDaily。此入口取得原有鎖，核對本次正式表與暫存每欄、單位筆數及批次完全一致，才補完成指標；不重寫正式庫存列、不重新計算、不重設自動重試次數、不改正式排程。若已無待收尾提交，回NO_PENDING_PUBLICATION且writes0。
5. 預期log `PUBLICATION_RECOVERY`：success=true、status=DONE、stockRowsRewritten=false。SCRIPT_LOCK_BUSY表示仍有其他工作，等待後再查狀態；其他拒絕碼請回傳，不能清表或強行通過。
6. 再執行唯讀狀態：success=true、runtimePatch=SUMMARY-READ-1、jobStatus=DONE、schema4、storage2、publicationPending=false、physicalColumns22、physicalRowKindColumn=false；FACTORY與FACTORY_POOL的rowCount應等於presentRows。內部rowsByKind不是正式表新增row_kind。
7. Site Inventory以Ctrl+F5重新載入，再Search。對照同一公司／站點／SKU／品況：3rd Party Stock對overseas_opening_qty、CN對factory_qty、TW為0；展開明細核對各自warehouse。不能拿ResUS/Amazon與KM/Amazon互比。
8. 再看Order Planning工廠／海外庫存及明細、切換站點再切回、同頁重查和重新載入。Avg Sales保持獨立，不等待Snapshot。已確認無庫存或不適用的0正常；真正BLOCKED／UNAVAILABLE仍須保留為未知，不冒充0。

## 本輪驗證與界線

- 全套合成回歸與結構檢查見evidence/tests-summary-read-formal-1.json。
- 先在舊版重現完全相同錯誤，保留before-fix；之後測跨站未知列、正常7/32、真0、未知null、23/26相容、完整提交及10項手動收尾守門。
- 手動收尾須逐欄相等，不只比筆數；缺暫存、批次不同、較新已發布指標、改過的數量、鎖被占用均拒絕。重複呼叫不改正式庫存。
- 原本自動提交的3次／時限上限完全不變；本入口是已寫完資料的顯式驗證收尾，不是無限重試。
- Codex未執行正式函式、部署GS、寫DB或改正式排程。實際畫面／真數字仍待Owner上述驗收；不能以source push代替Live驗收。
