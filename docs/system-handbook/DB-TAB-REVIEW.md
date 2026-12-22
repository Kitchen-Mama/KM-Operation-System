# DB Tab 核對清單

**任務 ONE-J-01 / DB-02，唯一執行 Owner：Ace。先核對範圍，不要求把所有表立即啟用。**

這是既有來源盤點的整理版，不是今天的 Live 啟用證明。r3 已凍結且未改動；本次未連雲端、未讀業務資料。

## 先看結論

- 舊盤點共 **103 個邏輯 tab**：59 個 A 使用中、11 個 B 未來使用、8 個 C 暫時用不到、25 個 D 待確認。這四種是舊分類，不直接沿用為目前狀態。
- **49 個 tab** 在既有 allowlist 的 GS 靜態節錄有直接引用；47 個原屬 A，另 2 個是待確認的 `logistics_locations`、`supplier_price_list`。程式引用不等於功能已啟用；沒有直接引用也不等於停用，可能有動態取表或受限模組。
- r3 的 **2,306 欄對照涵蓋 92 個 tab**，不是 92 個已完成移植或正在啟用的表。11 個舊盤點表未在 r3 逐欄對照出現，仍保留列帳。
- **61 個優先候選**：原 A 的 59 個，加上上述 2 個有直接引用但舊分類待確認的表。這是核對順序，不是 61 個已確認使用中。
- 隱藏不等於停用；歷史流水、稽核、凍結快照不因沒有寫入就可刪。實際 tab 名稱／sheetId 與目前啟用狀態仍待查證。

## Ace 這一輪看 P 幾

| 優先序 | 表數 | 這輪要做 | 不要求做 |
|---|---:|---|---|
| P1 | 61 | 深入核對流程依賴、來源欄位與r3落點；記錄阻擋與反例 | 不要求一次補完所有未移植功能 |
| P2 | 23 | 先查用途、是否啟用及與P1依賴；有使用／依賴就升為深入核對 | 不預設停用，也不要求全部立即移植 |
| P3 | 19 | 只確認屬未來／歷史／備份，可延後且不影響P1，簡記依據 | 本輪不逐欄驗收、不做功能實作，不刪表 |

**P1～P3 是核對優先序，不是移植完成階段。P3 不用深入看，但不能直接當作完全不用看或可刪除。** 若發現仍被讀寫／參與現行流程，就調整優先序並說明證據。這輪回報先交 P1 結果，再列 P2 範圍結論及 P3 可延後清單。

## 下載與填寫

- [103-tab 完整核對 CSV](DB-TABS.csv)：UTF-8 BOM，Excel 可直接開；固定 BST 編號沿用既有清冊。
- [GS 靜態引用證據 CSV](DB-TAB-EVIDENCE.csv)：逐項列模組、函式、存取模式；不是新的 Live 執行證據。
- **我只填兩欄**：「本次是否啟用」與「我的補充」。可填啟用／停用／歷史保留／待確認；不確定先留白，不需理解 SQL 或自行判斷引用。
- **Ace 填三欄**：查證結果、證據、缺口與下一步。所有回覆欄初始留白，舊 A 分類沒有自動變成 Owner 核准。

## Ace 逐步做

1. 先看下方 A 區與 D 區的兩個直接引用表，確認哪些頁面／動作依賴它們；以實際 branch commit 記錄，不把 pin 證據當現行部署。
2. 對照 [r3 欄位對照](db-review/lf-pack/CROSSWALK.csv)、[資料字典](db-review/lf-pack/DICTIONARY.md)與[已知缺口](db-review/lf-pack/KNOWN-GAPS.md)。CSV 已給每個 tab 的 staging、core 候選與欄數，不必自己找表。
3. B／C 區先核對是否歷史、備援或下一階段；D 區確認用途與依賴。舊表名被截短／叫工作表104～106的，不得猜實際對應，更不得刪表。
4. 不在 r3 的 11 表逐列給「保留歷史／下一切片／需補映射」建議；未確認前不排除。不要因 raw/staging 有落點就回報業務等價。
5. 本輪只使用已有本機結構證據。沒有目前 Live metadata，實際名稱、sheetId、啟用狀態填 NOT_RUN／待確認；另列最小唯讀查證申請，不自行連線。
6. 回到 [交接入口 Step 5](ACE-HANDOFF.md#step-5)開 DB Issue 草稿，在 DB-02 填 `TAB:BST-xxx`、邏輯表名、欄位、預期／實際、證據與下一位；或回傳填好的 CSV。不要只在自己電腦勾選。

## 來源與界線

- 舊來源表清冊：`phase2-db-folders-gs-dc5d7afd-20261217/B/SOURCE-TABLES.csv`，103 列；來源標示 S8 舊、非原子快照，所有列目前 Live 狀態原本就是 NEED_LIVE_HEADER_SNAPSHOT。
- 直接引用：同輪 `D/gs/gs_tabs.csv`，只涵蓋當時 allowlist 的字面量／常數存取，並非所有執行路徑。完整函式證據已附成本頁 CSV。
- r3 固定 digest：`ce741bf2853baa4682fd4ddff931a6306fcaa95d61bbe0d2301e75818a8b56b5`；92 表、2,306 欄由凍結 CROSSWALK 重新統計，未更改包內資料。
- 不含帳密、業務列、Live 連線或停用／刪除操作；這份清單不是 SQL schema migration 指令。

## A 舊版使用中候選：59 表，優先核對

| 編號 | 邏輯 tab | 用途 | 直接引用 | r3 對照欄數 |
|---|---|---|---|---|
| BST-007 | `company_legal_entities` | 主檔 | 0 | 22 |
| BST-008 | `shipment_confirm_jobs` | 工作佇列 | 2 | 30 |
| BST-009 | `marketplaces` | 主檔／設定 | 8 | 15 |
| BST-010 | `marketplace_skus` | 主檔 | 10 | 16 |
| BST-011 | `pricing_list` | 主檔（現行狀態） | 1 | 32 |
| BST-012 | `pricing_change_log` | 歷史（稽核） | 0 | 15 |
| BST-013 | `fc_regular_forecast` | 交易（計畫輸入） | 6 | 30 |
| BST-014 | `fc_special_events` | 交易（計畫輸入） | 2 | 29 |
| BST-015 | `fc_target_rules` | 設定（選配，未填值） | 1 | 31 |
| BST-016 | `campaigns` | 交易／設定 | 1 | 27 |
| BST-017 | `campaign_sku_lines` | 交易 | 1 | 27 |
| BST-018 | `warehouses` | 主檔 | 20 | 30 |
| BST-020 | `overseas_inventory_snapshot` | 快照（餘額） | 8 | 17 |
| BST-021 | `overseas_inventory_movements` | 流水 | 6 | 24 |
| BST-034 | `amazon_daily_sales_snapshot` | 快照（外部來源） | 0 | 36 |
| BST-035 | `amazon_weekly_sales_snapshot` | 快照（外部來源） | 0 | 29 |
| BST-037 | `amazon_inventory_snapshot` | 快照（外部來源） | 2 | 33 |
| BST-038 | `amazon_inventory_health_snapshot` | 快照（外部來源） | 0 | 23 |
| BST-041 | `inventory_replenishment_gap` | 派生結果 | 1 | 17 |
| BST-042 | `factory_stock_override_audit` | 歷史（稽核） | 3 | 25 |
| BST-043 | `shipping_allocation_drafts` | 交易（草稿） | 6 | 36 |
| BST-044 | `shipping_allocation_draft_lines` | 交易（草稿） | 3 | 31 |
| BST-045 | `shipping_plans` | 交易 | 11 | 50 |
| BST-046 | `shipping_plan_lines` | 交易 | 7 | 30 |
| BST-047 | `shipment_plan_links` | 交易（關聯） | 5 | 7 |
| BST-048 | `shipments` | 交易 | 21 | 73 |
| BST-049 | `shipment_lines` | 交易 | 17 | 35 |
| BST-050 | `shipment_final_output_snapshots` | 快照（凍結事實） | 4 | 70 |
| BST-051 | `shipment_final_output_lines` | 快照（凍結事實） | 3 | 44 |
| BST-052 | `shipment_final_output_line_pos` | 快照（凍結事實） | 0 | 10 |
| BST-053 | `shipment_events` | 歷史／流水 | 2 | 20 |
| BST-054 | `shipment_routes` | 交易（路線進度） | 2 | 24 |
| BST-055 | `shipment_route_templates` | 設定 | 1 | 20 |
| BST-056 | `shipment_route_template_nodes` | 設定 | 1 | 19 |
| BST-060 | `carriers` | 主檔 | 9 | 19 |
| BST-061 | `carrier_rate_cards` | 設定（版本） | 6 | 41 |
| BST-062 | `carrier_lead_times` | 設定 | 4 | 22 |
| BST-063 | `carrier_service_schedules` | 設定 | 0 | 23 |
| BST-069 | `factory_stock` | 快照（餘額） | 10 | 8 |
| BST-071 | `factory_stock_movements` | 流水 | 10 | 15 |
| BST-072 | `shipment_line_allocations` | 交易 | 10 | 14 |
| BST-075 | `order_planning_gap` | 派生結果 | 0 | 42 |
| BST-076 | `recommendation_calculation_runs` | 歷史（計算紀錄） | 0 | 16 |
| BST-077 | `request_order_allocation_drafts` | 交易（草稿） | 1 | 53 |
| BST-079 | `request_orders` | 交易 | 12 | 41 |
| BST-080 | `request_order_lines` | 交易 | 10 | 41 |
| BST-081 | `request_order_line_sources` | 交易 | 1 | 31 |
| BST-084 | `purchase_orders` | 交易 | 12 | 50 |
| BST-085 | `purchase_order_lines` | 交易 | 14 | 44 |
| BST-090 | `document_templates` | 設定 | 0 | 30 |
| BST-091 | `document_template_fields` | 設定 | 0 | 24 |
| BST-092 | `generated_documents` | 歷史（文件登記） | 0 | 30 |
| BST-093 | `import_sync_runs` | 歷史（工作紀錄） | 1 | 29 |
| BST-094 | `import_sync_issues` | 歷史 | 1 | 20 |
| BST-096 | `sku_details` | 主檔 | 15 | 43 |
| BST-097 | `sku_regional_details` | 主檔 | 2 | 16 |
| BST-098 | `tax_referral_rates` | 主檔／設定 | 1 | 18 |
| BST-102 | `import_batches` | 歷史（匯入稽核） | 3 | 16 |
| BST-103 | `import_batch_changes` | 歷史（匯入稽核） | 2 | 12 |

## D 待確認：25 表，不直接判停用

| 編號 | 邏輯 tab | 用途 | 直接引用 | r3 對照欄數 |
|---|---|---|---|---|
| BST-019 | `warehouse_integrations` | 設定 | 0 | 17 |
| BST-022 | `warehouse_inbounds` | 交易 | 0 | 30 |
| BST-023 | `warehouse_inbound_lines` | 交易 | 0 | 18 |
| BST-024 | `warehouse_inbound_packages` | 交易 | 0 | 20 |
| BST-025 | `warehouse_inbound_package_items` | 交易 | 0 | 11 |
| BST-026 | `warehouse_receipts` | 交易 | 0 | 12 |
| BST-027 | `warehouse_receipt_lines` | 交易 | 0 | 14 |
| BST-028 | `warehouse_outbounds` | 交易 | 0 | 39 |
| BST-029 | `warehouse_outbound_lines` | 交易 | 0 | 19 |
| BST-030 | `warehouse_outbound_allocations` | 交易 | 0 | 18 |
| BST-032 | `warehouse_operation_integrations` | 歷史 | 0 | 24 |
| BST-033 | `warehouse_integration_events` | 歷史 | 0 | 13 |
| BST-036 | `amazon_monthly_sales_summary_snapshot` | 快照 | 0 | 26 |
| BST-039 | `inventory_replenishment_overrides` | 設定 | 0 | 21 |
| BST-057 | `logistics_locations` | 主檔 | 1 | 45 |
| BST-059 | `replenishment_route_rules` | 設定 | 0 | 20 |
| BST-066 | `carrier_quote_history` | 歷史 | 0 | 0 |
| BST-078 | `request_order_allocation_draft_lines` | 交易（草稿） | 0 | 33 |
| BST-083 | `request_order_site_confirmations` | 交易 | 0 | 15 |
| BST-087 | `payment_terms_master` | 主檔 | 0 | 13 |
| BST-088 | `supplier_price_list` | 主檔 | 1 | 19 |
| BST-095 | `factory_price_list` | 主檔 | 0 | 21 |
| BST-099 | `tax_rate_components` | 主檔／設定 | 0 | 16 |
| BST-100 | `product_features` | 主檔 | 0 | 18 |
| BST-101 | `sku_handbook_summaries` | 主檔 | 0 | 8 |

## B 舊版未來使用：11 表，不預設啟用

| 編號 | 邏輯 tab | 用途 | 直接引用 | r3 對照欄數 |
|---|---|---|---|---|
| BST-031 | `external_sku_mappings` | 設定 | 0 | 14 |
| BST-040 | `inventory_replenishment_daily_status` | 派生結果 | 0 | 30 |
| BST-064 | `carrier_rate_breakdowns` | 設定 | 0 | 0 |
| BST-065 | `carrier_fee_types` | 設定 | 0 | 0 |
| BST-067 | `carrier_import_jobs` | 歷史 | 0 | 16 |
| BST-068 | `carrier_import_job_details` | 歷史 | 0 | 11 |
| BST-073 | `sales_orders` | 交易 | 0 | 0 |
| BST-074 | `sales_order_lines` | 交易 | 0 | 0 |
| BST-082 | `request_order_po_links` | 交易（關聯） | 0 | 9 |
| BST-086 | `production_schedule` | 交易 | 0 | 15 |
| BST-089 | `mixed_carton_rules` | 設定 | 0 | 13 |

## C 舊版暫不用與備份：8 表，先保留

| 編號 | 邏輯 tab | 用途 | 直接引用 | r3 對照欄數 |
|---|---|---|---|---|
| BST-001 | `_po_schema_bak_20261209__order_planning_gap` | 測試備份 | 0 | 0 |
| BST-002 | `_po_schema_bak_20261209__purchase_order_lines` | 測試備份 | 0 | 0 |
| BST-003 | `_po_schema_bak_20261209__purchase_orders` | 測試備份 | 0 | 0 |
| BST-004 | `_po_schema_bak_20261209__request_order_line_sources` | 測試備份 | 0 | 0 |
| BST-005 | `_po_schema_bak_20261209__request_order_lines` | 測試備份 | 0 | 0 |
| BST-006 | `_po_schema_bak_20261209__request_orders` | 測試備份 | 0 | 0 |
| BST-058 | `shipment_revision_log` | 歷史 | 0 | 13 |
| BST-070 | `factory_stock_allocation_plans` | 派生結果 | 0 | 20 |

