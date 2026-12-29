# 第一階段 Snapshot：22 欄完整契約

本版移除正式 `site_allocation_snapshot` 的 `row_kind`。每個 `site_key＋sku＋inventory_condition` 一列，海外分配量與 `factory_qty` 同列；不再有 OVERSEAS／FACTORY／OP_STOCK／FACTORY_POOL 四種正式列。這是第一階段 Sheets 相容修補，不是第二階段 Supabase 15 欄明細表。

不要先手動改表頭。新版 98_ 在完整 Daily 計算與發布成功後，自動寫入以下22個有效表頭並清空舊尾列／多餘欄內容；不會先清空正式資料。

```tsv
unit_key	generation	run_id	site_key	company	country	marketplace	sku	inventory_condition	calculation_date	calculated_at	source_revision	formula_version	overseas_state	overseas_opening_qty	overseas_base18_qty	overseas_warehouse_qty_json	overseas_receiver_count	factory_state	factory_qty	factory_pools_json	display_line_json
```

| # | 欄位 | 用途 |
|---|---|---|
| 1 | unit_key | 程式產生的彙總單位識別，不是每列唯一ID |
| 2 | generation | 已發布批次識別 |
| 3 | run_id | 計算工作識別 |
| 4 | site_key | 站點識別 |
| 5 | company | 所屬公司 |
| 6 | country | 目的站點國家，不是倉庫國家 |
| 7 | marketplace | 目的平台 |
| 8 | sku | SKU文字，保留前導零 |
| 9 | inventory_condition | 品況，例如 NEW |
| 10 | calculation_date | 計算日，依既有台北計算規則 |
| 11 | calculated_at | 計算時間 |
| 12 | source_revision | 來源版本，用於過期及一致性驗證 |
| 13 | formula_version | 本版固定 SITE_STOCK_SUMMARY_V4 |
| 14 | overseas_state | 海外分配狀態 |
| 15 | overseas_opening_qty | 本站分得海外庫存數量 |
| 16 | overseas_base18_qty | 既有18日基準分配數量，不改公式 |
| 17 | overseas_warehouse_qty_json | 各海外 warehouse_id 對應本站分配量 |
| 18 | overseas_receiver_count | 海外分配接收站點數 |
| 19 | factory_state | 工廠分配狀態 |
| 20 | factory_qty | 本站工廠分配量，非負整數，TW來源工廠不參與 |
| 21 | factory_pools_json | 各工廠池 warehouseId 與 allocatedToSite 等明細，合計須等於 factory_qty |
| 22 | display_line_json | 原畫面資料與來源元資料的相容封裝，目前不能刪除 |

## 舊欄位去向

- 先前23欄：只移除 `row_kind`，其後欄位左移一格，版本改為V4。
- 原26欄：移除 `row_kind`、`overseas_reason`、`factory_reason`；`factory_cn_qty`／`factory_tw_qty` 合成 `factory_qty`。不是把不同舊列直接當相同欄位貼進來。
- 倉庫ID只保留在兩種明細JSON，不新增容易混淆的單一 warehouse_id。
- TW來源工廠不分配，但不刪除實體TW庫存，也不排除台灣目的站。
- 成功確認沒有庫存或沒有適用分配為0；讀取失敗或未知不能假造0。

## 技術相容資料

讀取介面仍相容原26欄的內部物件，工廠整池與Order Planning獨立月份資料仍保存在程式擁有的隱藏工作區。狀態log裡的 `rowsByKind` 可能仍有四種名稱，那是內部相容統計，不是正式Tab還有 `row_kind`。不要刪除隱藏工作區。

新版 `PUBLICATION_STATUS` 的 `physicalColumns=22`、`physicalRowKindColumn=false` 才是在核對正式表；`runtimeStorageContract=SITE_STOCK_SUMMARY_V4` 是核對實際執行的新程式，不代表資料已完成發布。
