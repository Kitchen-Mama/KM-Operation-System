# Snapshot 同列彙總：完整欄位

本檔是第一階段 Live Snapshot 修補的欄位契約，來源推送 main 不表示正式 DB 已修改。這是目前 Sheets 相容修補的 **23 欄**，不是階段二 Supabase 的 15 欄明細表。不要把兩份表頭互換。

## 可直接貼上的第一列

下列一行為 Tab 分隔，順序必須完全相同。**建議讓通過驗收的新版 98 在完整發布時自動改表頭，不先手動改正式表。**

```tsv
unit_key	generation	run_id	row_kind	site_key	company	country	marketplace	sku	inventory_condition	calculation_date	calculated_at	source_revision	formula_version	overseas_state	overseas_opening_qty	overseas_base18_qty	overseas_warehouse_qty_json	overseas_receiver_count	factory_state	factory_qty	factory_pools_json	display_line_json
```

| # | 欄位 | 用途／型態 |
|---|---|---|
| 1 | unit_key | 彙總單位文字識別，由程式產生；不是每列唯一鍵 |
| 2 | generation | 已發布批次識別，文字 |
| 3 | run_id | 計算工作識別，文字 |
| 4 | row_kind | 正式可見列固定 SITE_STOCK |
| 5 | site_key | 站點識別，文字 |
| 6 | company | 所屬公司代碼，文字 |
| 7 | country | 目的站點國家，不是來源倉國家 |
| 8 | marketplace | 站點平台名稱，文字 |
| 9 | sku | SKU 文字，保留前導零；不可試算表自動轉數字 |
| 10 | inventory_condition | 品況，例如 NEW／LIKE_NEW |
| 11 | calculation_date | 台北計算日 YYYY-MM-DD |
| 12 | calculated_at | 來源計算時間 ISO 文字，不手動改時區 |
| 13 | source_revision | 計算依據版本，供過期與一致性判斷 |
| 14 | formula_version | 本版彙總契約標記 SITE_STOCK_SUMMARY_V3 |
| 15 | overseas_state | 海外分配結果狀態；不是額外的原因文字 |
| 16 | overseas_opening_qty | 本站分得海外倉數量；成功確認無庫存時為 0 |
| 17 | overseas_base18_qty | 原 18 日分配基準數量，沿用既有算法；未知時不假造數字 |
| 18 | overseas_warehouse_qty_json | 各海外倉 warehouse_id 對應本站分配量的 JSON 物件 |
| 19 | overseas_receiver_count | 原海外倉分配接收站點數；沿用原契約 |
| 20 | factory_state | 工廠分配結果狀態；真正失敗不可當成成功的 0 |
| 21 | factory_qty | 本站分得工廠庫存，非負整數；TW 來源工廠不參與 |
| 22 | factory_pools_json | 工廠池明細 JSON 陣列，含 warehouseId、來源與 allocatedToSite；合計須等於 factory_qty |
| 23 | display_line_json | 既有 Site Inventory 顯示行與元資料的相容封裝；目前前端必需，不手動編輯 |

## 舊 26 欄如何變更

- 移除 overseas_reason、factory_reason。錯誤代碼仍保留在後端控制狀態／紀錄，不放這兩個可見欄。
- factory_cn_qty、factory_tw_qty 合為 factory_qty。TW 來源工廠不分配；不刪原始 TW 實體庫存、不排除台灣目的站。
- 其餘 22 個欄名保留，位置依上列契約重排。row_kind 改為 SITE_STOCK；display_line_json 改為相容封裝，不能只改表頭而不換 GS。
- 唯一粒度為 site_key＋sku＋inventory_condition；同一列同時存 overseas_opening_qty 與 factory_qty，不再拆 OVERSEAS／FACTORY 兩列。
- 不新增彙總 warehouse_id。多倉資料各放在其海外／工廠明細，不把不同類型倉庫混成一個 ID。

## 不可手動刪除的技術資料

Order Planning 的獨立月份規則與整池工廠彈窗仍需 OP_STOCK／FACTORY_POOL 資料。它們保存在程式擁有的隱藏工作區，不增加正式 Tab 彙總列。該工作區內部仍沿用 26 欄相容格式；不是正式 Tab 的新表頭，也不是可任意清除的歷史備份。

只有完整計算成功才整表取代；失敗保留最後成功發布資料。成功讀取但確定無適用庫存為 0；資料讀取失敗或未知不能變 0。
