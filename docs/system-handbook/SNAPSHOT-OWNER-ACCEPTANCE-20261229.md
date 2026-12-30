# Snapshot後端發布驗收紀錄

最新補充：Owner已回覆「測試通過，現在正式進入第二階段，第一階段暫時封包」。下方待驗畫面項目現記為Owner人工測試通過；下一輪自動排程仍未獨立觀察，不冒稱已測。[暫時封包基準與邊界](../handoffs/PHASE1-SNAPSHOT-CLOSEOUT-20261229.md)。既有成功紀錄保留，原凍結包不改。

來源：Owner貼回的2026-12-29台北時間16:21:00恢復結果與16:21:33唯讀狀態；Codex未操作正式函式、GS、DB或排程。本紀錄未變更任何封存包。

## 已通過

- 手動提交收尾success=true、status=DONE、physicalRows610、stockRowsRewritten=false、scheduleChanged=false。
- runtimeStorageContract=SITE_STOCK_SUMMARY_V4、runtimePatch=SUMMARY-READ-1、storageVersion2、summarySchemaVersion4。
- jobStatus=DONE、jobError=null、refused為空、publicationPending=false。
- 正式表610資料列、22欄，physicalRowKindColumn=false；工廠與海外倉採同列彙總，不應再清表或為此重開Daily。
- FACTORY|ALL的rowCount594=presentRows594，lastError=null；FACTORY_POOL|ALL的rowCount89=presentRows89，lastError=null。
- 工廠診斷unconfirmedQtyRows0、positiveTwRows0。507列OK、68列NO_FACTORY_STOCK、3列NO_FORECAST_DENOMINATOR、16列NOT_APPLICABLE；0是有效結果，不能只把正數當成功。
- rowsByKind的OVERSEAS594、FACTORY594、OP_STOCK594、FACTORY_POOL89屬內部相容讀取統計；不是正式表另外新增這些資料列。

## 仍待Owner畫面驗收

1. Ctrl+F5後Search，以同公司/站點/SKU/品況核對3rd Party Stock與overseas_opening_qty、CN與factory_qty、TW0。真實BLOCKED/UNAVAILABLE仍不可偽裝成0。
2. 展開海外倉及工廠明細，核對warehouse與加總，確認非只有總數顯示。
3. Order Planning海外/工廠數量及明細；切站點再切回、重查及重新載入的快取一致性。
4. Avg Sales維持獨立銷售通道正常顯示；不能因後端Snapshot完成就代勾這項。
5. 下一輪原有自動排程是否觸發、兩種缺口完成後完整發布並取代本批，仍待觀察；本次沒有改排程，也不保證整點完成。

後端發布通過不等於全部Live畫面或自動排程驗收通過。Carrier/其他第二階段驗收狀態不因本紀錄改變。
