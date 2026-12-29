# B3 需求單到採購單（Request／PO）

狀態：`READY_FOR_OWNER_CODEX_REVIEW`。離線設計候選，未套用到任何資料庫。
逐欄清單：[procurement-columns.csv](procurement-columns.csv)。

## 結論

**需求單與 PO 用同一筆主檔，靠狀態往前走，不再轉抄成另一張單。** 實體表沿用 `purchase_orders`、`purchase_order_lines`。`request_orders`、`request_order_lines` 轉換後改為唯讀歷史，不刪。

```text
order_planning_gap（缺口）
   → request_order_allocation_drafts ─1:n→ draft_lines（每月一列）
   → purchase_orders（需求單階段 → PO 階段，同一個系統 ID）
        └─1:n→ purchase_order_lines
                 └─1:n→ request_order_line_sources（每個站點要多少）
request_order_po_links：一張需求拆成多張 PO、或多張需求併成一張 PO 的追溯
```

日常使用的表由 10 張變 8 張，但**欄位沒有大幅減少**：PO 主檔要多接 19 欄、PO 行要多接 10 欄，因為需求階段的送出、核准、駁回等資訊在 PO 沒有同義欄。真正減少的是「同一件事存兩份」。

## 已定、提案、未知

| 項目 | 狀態 | 內容 |
|---|---|---|
| 系統 ID | **Owner 已定（Q6）** | 需求單第一次建立時就產生，之後不變。放在 `purchase_order_id` 是提案 |
| PO 合併 | **Owner 已定（Q7）** | 依 Series。`series_id` 由 SKU 查得，不另加欄 |
| 需求與 PO 合併 | **Owner 已定方向（O08）** | 不可刪需求、來源、草稿歷史 |
| 手動全站重新分配、每日 14:00 | **Owner 已定意向（Q5）** | 本卡只寫契約，不接線 |
| payment_terms_master | **延後（O09）** | `payment_term_id` 保留，不建外鍵 |
| production_schedule | **不在範圍** | 未納入 |
| 同 Series 但公司、幣別、供應商、工廠或倉庫不同 | **未知** | 先不合併，列出差異（O-2） |
| `po_no`、`km_po_no`、`purchase_order_no` | **未知（E4）** | 三欄都留。不互相代填，也不把工廠編號當成其中之一 |
| 人看的 PO 編號何時給 | **未知** | 需求階段留空（O-3） |
| 改少數量時誰先減 | **未知** | 標示超額，不自動減（O-4） |
| 箱數進位多出的量歸誰 | **未知（Q8）** | 標示「未指定」（O-5） |

## 需求欄位怎麼接到 PO

逐欄對照在 CSV。三類處理不同：

| 類別 | 需求主檔 41 欄 | 需求行 41 欄 | 處理 |
|---|---:|---:|---|
| PO 沒有同義欄 | 19 | 10 | 提案新增到 PO |
| PO 有同名欄 | 18 | 27 | 值一致才接；衝突時保留 PO 原值並列出 |
| 識別碼、狀態、語意未明 | 4 | 4 | 個別處理，見 CSV |

**同名不代表同一件事。** `created_at`、`completed_at`、`cancelled_at` 在需求與 PO 各發生一次；`total_qty` 在需求是「想要多少」，在 PO 是「下了多少」。這些不可直接覆蓋。

容易誤併的欄位：`request_date` 不是 `order_date`；`estimated_amount` 不是 `total_amount`；`request_order_version` 不是 `po_version`；`source` 不等於 `source_type`。

## 拆單、合併與改數量

| 動作 | 保留什麼 | 顯示什麼 |
|---|---|---|
| 依 Series 合併 | 每個站點的來源列原樣保留 | 這張 PO 由哪些需求、哪些站組成 |
| 拆單 | 數量守恆，每站的量也守恆；新行指回原行 | 原單與子單 |
| 增加數量 | 來源列不變 | 「未指定 N 件」 |
| 減少數量 | 來源列不變 | 「超額 N 件，需處理」 |
| 取消 | 草稿、需求、來源都留 | 誰、何時、原因 |

一張需求可拆成多張 PO，多張需求也可併成一張，所以 `request_order_po_links` **不能退役**。拆單後哪一張沿用原系統 ID 尚未決定，建議原單留原 ID、子單新 ID，並用 `parent_purchase_order_id` 指回。

## 退欄條件

| 條件 | 全部成立才算通過 |
|---|---|
| G-P1 | 每個有值的 t1–t3 月份都剛好對到一列 draft_line，十個欄位一致，且已知只寫明細行 |
| G-P2 | 需求表轉唯讀：每筆需求與需求行都有新位置，數量與站點合計一致，衝突已處理，狀態對照已核准 |
| G-P3 | 合計、剩餘量、公司別數量、行金額、Series、SKU 逐列重算一致，公式已確認 |

另發現：缺口表有 t1–t4，草稿只有 t1–t3。第 4 期是否刻意只看不下單，待工程確認。

## 未來指令：全站重新分配

> **只是契約。** 沒有按鈕、排程、權限或程式。它**不是** Snapshot 重新整理。

**入口**：Site Inventory 與 Order Planning 的 AI Support，兩處送同一個指令。每日 14:00 也用同一個指令。14:00 是**預定時間，不保證準點**，也不保證上游已就緒。

| 輸入 | 說明 |
|---|---|
| `request_key` | 防重複。每日執行用日期組成 |
| `surface` | 從哪裡發起 |
| `requested_by` | 發起人；系統觸發另行標示 |
| `scope` | 全部站點。是否可只選部分 SKU **未定** |
| `input_version` | 所依據的 PO、工廠庫存、缺口版本 |
| `reason` | 例如「PO 數量已改」 |

| 項目 | 規則 |
|---|---|
| 誰可以發起 | **未知**。角色圖已提供，但逐事件權限尚未對應；未知時不允許 |
| 重複點擊 | 同鍵同內容回傳同一次執行；同鍵不同內容拒絕 |
| 兩人同時按 | 同一範圍一次只跑一個；第二人看到「進行中」與發起時間 |
| 執行中資料又變 | 結果標為輸入過期，不發布，提示重跑 |
| 發布 | 全站完整成功才一次換新，不出現半套結果 |
| 失敗或結果不明 | 繼續顯示上一版與其時間；結果不明先查證，不自動重跑 |
| 頁面快取 | 結果帶版本。版本不同就標示過期並重新載入，不混用兩版 |
| 影響範圍 | 建議只更新分配結果，**不改** PO 數量、已確認出貨、草稿歷史 |

| 回報 | 使用者看到 |
|---|---|
| ACCEPTED | 已受理，尚未完成 |
| BUSY | 已有一個在執行 |
| COMPLETED | 已更新，附版本與時間；沒有變動也要明說 |
| STALE_INPUT | 資料在執行中改變，未採用 |
| BLOCKED_UPSTREAM | 前置資料未就緒，未執行 |
| FAILED／UNKNOWN_OUTCOME | 未更新／待查證，仍顯示上一版 |

**驗收**：兩個入口結果相同；連點只跑一次；兩人同時按不重疊；執行中改 PO 不發布舊結果；中途失敗時每個站都維持上一版；舊分頁會提示過期；無權限者伺服器端拒絕；PO 數量前後不變。

## 最終候選 Tab 完整長相

<!-- TABS:BEGIN 由 tools/build.cjs 產生，勿手改 -->

| Tab | 角色 | 現有欄 | ＋提案欄 | 第一步表頭 | 條件通過後可退 | 最終候選 | 只依欄名推定 |
|---|---|---:|---:|---:|---:|---:|---:|
| order_planning_gap | 最終使用 | 42 | 0 | 42 | 0 | 42 | 42 |
| request_order_allocation_drafts | 最終使用 | 53 | 0 | 53 | 30 | 23 | 50 |
| request_order_allocation_draft_lines | 最終使用 | 33 | 0 | 33 | 0 | 33 | 32 |
| purchase_orders | 最終使用 | 50 | 19 | 69 | 5 | 64 | 47 |
| purchase_order_lines | 最終使用 | 44 | 10 | 54 | 7 | 47 | 38 |
| request_order_line_sources | 最終使用 | 31 | 1 | 32 | 1 | 31 | 29 |
| request_order_po_links | 最終使用 | 9 | 0 | 9 | 0 | 9 | 8 |
| request_order_site_confirmations | 最終使用 | 15 | 0 | 15 | 0 | 15 | 15 |
| request_orders | 轉換後唯讀歷史 | 41 | 0 | — | — | — | 40 |
| request_order_lines | 轉換後唯讀歷史 | 41 | 0 | — | — | — | 36 |

### order_planning_gap

**最終候選表頭（42 欄；`＋` 是尚未核准的提案欄）**

```text
company, country, marketplace, sku, calculation_status, calculation_month, t1_month, t1_gap_qty, t1_suggested_qty, t2_month, t2_gap_qty, t2_suggested_qty, t3_month, t3_gap_qty, t3_suggested_qty, t4_month, t4_gap_qty, t4_suggested_qty, note, calculated_at, updated_at, factory_available_qty_snapshot, reallocation_in_qty_snapshot, reallocation_out_qty_snapshot, production_basis, production_units_per_carton, t1_new_production_need_qty, t1_period_use_qty, t1_carry_out_qty, t2_new_production_need_qty, t2_period_use_qty, t2_carry_out_qty, t3_new_production_need_qty, t3_period_use_qty, t3_carry_out_qty, t4_new_production_need_qty, t4_period_use_qty, t4_carry_out_qty, t1_demand_qty, t2_demand_qty, t3_demand_qty, t4_demand_qty
```

### request_order_allocation_drafts

**最終候選表頭（23 欄；`＋` 是尚未核准的提案欄）**

```text
request_allocation_draft_id, planning_cycle, company, country, marketplace, sku, status, generation_type, draft_purpose, draft_version, calculation_run_id, formula_version, calculated_at, source_data_as_of, units_per_carton, created_by, created_at, updated_by, updated_at, cancelled_by, cancelled_at, cancel_reason, note
```

條件通過前全部保留；通過後才可退：

| 欄位 | 改從哪裡讀 | 條件 |
|---|---|---|
| t1_month | request_order_allocation_draft_lines.request_month（該月份一列） | G-P1 |
| t1_recommended_qty | request_order_allocation_draft_lines.recommended_qty（該月份一列） | G-P1 |
| t1_order_qty | request_order_allocation_draft_lines.order_qty（該月份一列） | G-P1 |
| t1_carton_qty | request_order_allocation_draft_lines.carton_qty（該月份一列） | G-P1 |
| t1_status | request_order_allocation_draft_lines.line_status（該月份一列） | G-P1 |
| t1_submitted_by | request_order_allocation_draft_lines.submitted_by（該月份一列） | G-P1 |
| t1_submitted_at | request_order_allocation_draft_lines.submitted_at（該月份一列） | G-P1 |
| t1_user_edited | request_order_allocation_draft_lines.user_edited（該月份一列） | G-P1 |
| t1_user_edited_by | request_order_allocation_draft_lines.user_edited_by（該月份一列） | G-P1 |
| t1_note | request_order_allocation_draft_lines.note（該月份一列） | G-P1 |
| t2_month | request_order_allocation_draft_lines.request_month（該月份一列） | G-P1 |
| t2_recommended_qty | request_order_allocation_draft_lines.recommended_qty（該月份一列） | G-P1 |
| t2_order_qty | request_order_allocation_draft_lines.order_qty（該月份一列） | G-P1 |
| t2_carton_qty | request_order_allocation_draft_lines.carton_qty（該月份一列） | G-P1 |
| t2_status | request_order_allocation_draft_lines.line_status（該月份一列） | G-P1 |
| t2_submitted_by | request_order_allocation_draft_lines.submitted_by（該月份一列） | G-P1 |
| t2_submitted_at | request_order_allocation_draft_lines.submitted_at（該月份一列） | G-P1 |
| t2_user_edited | request_order_allocation_draft_lines.user_edited（該月份一列） | G-P1 |
| t2_user_edited_by | request_order_allocation_draft_lines.user_edited_by（該月份一列） | G-P1 |
| t2_note | request_order_allocation_draft_lines.note（該月份一列） | G-P1 |
| t3_month | request_order_allocation_draft_lines.request_month（該月份一列） | G-P1 |
| t3_recommended_qty | request_order_allocation_draft_lines.recommended_qty（該月份一列） | G-P1 |
| t3_order_qty | request_order_allocation_draft_lines.order_qty（該月份一列） | G-P1 |
| t3_carton_qty | request_order_allocation_draft_lines.carton_qty（該月份一列） | G-P1 |
| t3_status | request_order_allocation_draft_lines.line_status（該月份一列） | G-P1 |
| t3_submitted_by | request_order_allocation_draft_lines.submitted_by（該月份一列） | G-P1 |
| t3_submitted_at | request_order_allocation_draft_lines.submitted_at（該月份一列） | G-P1 |
| t3_user_edited | request_order_allocation_draft_lines.user_edited（該月份一列） | G-P1 |
| t3_user_edited_by | request_order_allocation_draft_lines.user_edited_by（該月份一列） | G-P1 |
| t3_note | request_order_allocation_draft_lines.note（該月份一列） | G-P1 |

### request_order_allocation_draft_lines

**最終候選表頭（33 欄；`＋` 是尚未核准的提案欄）**

```text
request_allocation_line_id, request_allocation_draft_id, request_month, request_bucket, regular_demand_snapshot, special_event_demand_snapshot, destination_stock_snapshot, third_party_available_qty_snapshot, qualified_incoming_snapshot, approved_supply_snapshot, factory_available_qty_snapshot, target_pct_snapshot, calculated_gap_qty_snapshot, recommended_shipping_qty_snapshot, residual_production_required_snapshot, reallocation_in_qty_snapshot, reallocation_out_qty_snapshot, net_order_need_snapshot, recommended_qty, order_qty, carton_qty, units_per_carton, allocation_method, recommendation_reason, recommendation_flags, line_status, submitted_by, submitted_at, note, created_at, updated_at, user_edited, user_edited_by
```

### purchase_orders

**最終候選表頭（64 欄；`＋` 是尚未核准的提案欄）**

```text
purchase_order_id, po_no, km_po_no, warehouse_id, supplier_name, order_status, order_date, deposit_due_date, inspection_date, expected_completion_date, expected_ship_date, deposit_amount, balance_amount, paid_amount, payment_status, payment_term_id, currency, note, purchase_order_no, po_version, parent_purchase_order_id, request_order_id, company, supplier_id, factory_id, supplier_expected_ready_date, supplier_confirmed_ready_date, request_bucket, created_by, created_at, updated_by, updated_at, issued_by, issued_at, confirmed_by, confirmed_at, cancelled_by, cancelled_at, completed_by, completed_at, closure_reason, closed_by, closed_at, source_type, import_batch_id, ＋request_order_no, ＋request_order_version, ＋tier_group, ＋estimated_amount, ＋source, ＋source_ref_type, ＋source_ref_id, ＋submitted_by, ＋submitted_at, ＋approved_by, ＋approved_at, ＋rejected_by, ＋rejected_at, ＋rejected_reason, ＋request_batch_id, ＋request_scope, ＋source_calculation_run_id, ＋request_date, ＋cancel_reason
```

條件通過前全部保留；通過後才可退：

| 欄位 | 改從哪裡讀 | 條件 |
|---|---|---|
| subtotal_amount | 由 purchase_order_lines 加總 | G-P3 |
| total_sku | 由 purchase_order_lines 加總 | G-P3 |
| total_qty | 由 purchase_order_lines 加總 | G-P3 |
| total_cartons | 由 purchase_order_lines 加總 | G-P3 |
| total_amount | 由 purchase_order_lines 加總 | G-P3 |

| 提案欄 | 作用 | 值的來源 | 狀態 |
|---|---|---|---|
| request_order_no | 需求單編號（不等於 PO 編號） | request_orders.request_order_no | 提案，未准 |
| request_order_version | 需求單版本（不等於 po_version） | request_orders.request_order_version | 提案，未准 |
| tier_group | 級距群組 | request_orders.tier_group | 提案，未准 |
| estimated_amount | 需求階段的預估金額（不等於實際金額） | request_orders.estimated_amount | 提案，未准 |
| source | 需求來源（不等於 source_type） | request_orders.source | 提案，未准 |
| source_ref_type | 來源參照類型 | request_orders.source_ref_type | 提案，未准 |
| source_ref_id | 來源參照 ID | request_orders.source_ref_id | 提案，未准 |
| submitted_by | 需求送出人 | request_orders.submitted_by | 提案，未准 |
| submitted_at | 需求送出時間 | request_orders.submitted_at | 提案，未准 |
| approved_by | 核准人 | request_orders.approved_by | 提案，未准 |
| approved_at | 核准時間 | request_orders.approved_at | 提案，未准 |
| rejected_by | 駁回人 | request_orders.rejected_by | 提案，未准 |
| rejected_at | 駁回時間 | request_orders.rejected_at | 提案，未准 |
| rejected_reason | 駁回原因 | request_orders.rejected_reason | 提案，未准 |
| request_batch_id | 需求批次 | request_orders.request_batch_id | 提案，未准 |
| request_scope | 需求範圍 | request_orders.request_scope | 提案，未准 |
| source_calculation_run_id | 來源計算批次 | request_orders.source_calculation_run_id | 提案，未准 |
| request_date | 需求日期（不等於 order_date） | request_orders.request_date | 提案，未准 |
| cancel_reason | 取消原因 | request_orders.cancel_reason | 提案，未准 |

### purchase_order_lines

**最終候選表頭（47 欄；`＋` 是尚未核准的提案欄）**

```text
purchase_order_line_id, purchase_order_id, request_order_line_id, request_bucket, sku, company, factory_item_no, factory_item_name, supplier_id, supplier_name, supplier_sku, supplier_warehouse_id, recommended_qty, requested_qty, approved_qty, ordered_qty, completed_qty, shipped_qty, carton_qty, units_per_carton, unit_cost, currency, line_status, inspection_date, expected_completion_date, expected_ship_date, related_shipment_id, note, created_at, updated_at, supplier_expected_ready_date, actual_completion_date, import_batch_id, opening_completed_qty, opening_shipped_qty, opening_lineage_qty, opening_reconcile_status, ＋request_month, ＋expected_ready_date, ＋shortage_qty, ＋estimated_amount, ＋calculation_method, ＋tier_type, ＋reallocation_qty, ＋cancelled_by, ＋cancelled_at, ＋cancel_reason
```

條件通過前全部保留；通過後才可退：

| 欄位 | 改從哪裡讀 | 條件 |
|---|---|---|
| request_order_id | 經 request_order_line_id 查得 | G-P3 |
| series | sku → sku_details.series_id → product_series | G-P3 |
| km_qty | request_order_line_sources 依公司加總 | G-P3 |
| resus_qty | request_order_line_sources 依公司加總 | G-P3 |
| restw_qty | request_order_line_sources 依公司加總 | G-P3 |
| remaining_qty | 由數量欄計算（公式未知） | G-P3 |
| line_amount | 數量 × unit_cost（用哪個數量未知） | G-P3 |

| 提案欄 | 作用 | 值的來源 | 狀態 |
|---|---|---|---|
| request_month | 需求月份 | request_order_lines.request_month | 提案，未准 |
| expected_ready_date | 需求階段的預計備妥日 | request_order_lines.expected_ready_date | 提案，未准 |
| shortage_qty | 短缺數量 | request_order_lines.shortage_qty | 提案，未准 |
| estimated_amount | 需求階段的預估金額（不等於實際金額） | request_order_lines.estimated_amount | 提案，未准 |
| calculation_method | 計算方式 | request_order_lines.calculation_method | 提案，未准 |
| tier_type | 級距類型 | request_order_lines.tier_type | 提案，未准 |
| reallocation_qty | 調撥數量 | request_order_lines.reallocation_qty | 提案，未准 |
| cancelled_by | 取消人 | request_order_lines.cancelled_by | 提案，未准 |
| cancelled_at | 取消時間 | request_order_lines.cancelled_at | 提案，未准 |
| cancel_reason | 取消原因 | request_order_lines.cancel_reason | 提案，未准 |

### request_order_line_sources

**最終候選表頭（31 欄；`＋` 是尚未核准的提案欄）**

```text
request_order_line_source_id, request_order_line_id, request_order_id, company, country, marketplace, site_sku, marketplace_product_id, tier_type, source_month, forecast_qty, current_stock, on_the_way_qty, shortage_qty, reallocation_qty, recommended_qty, requested_qty, approved_qty, allocation_method, source_bucket, source_priority, source_type, note, created_at, updated_at, request_allocation_draft_id, ownership_company, warehouse_id, factory_allocated_qty, line_source_id, ＋purchase_order_line_id
```

條件通過前全部保留；通過後才可退：

| 欄位 | 改從哪裡讀 | 條件 |
|---|---|---|
| sku | 經所屬行查得 | G-P3 |

| 提案欄 | 作用 | 值的來源 | 狀態 |
|---|---|---|---|
| purchase_order_line_id | 讓來源分配也能直接連到 PO 行（O08 方向） | 新值 | 提案，未准 |

### request_order_po_links

**最終候選表頭（9 欄；`＋` 是尚未核准的提案欄）**

```text
request_order_po_link_id, request_order_id, link_status, purchase_order_id, supplier_warehouse_id, split_method, created_by, created_at, note
```

### request_order_site_confirmations

**最終候選表頭（15 欄；`＋` 是尚未核准的提案欄）**

```text
confirmation_id, planning_cycle, planning_month, company, country, marketplace, series, status, confirmed_by, confirmed_at, note, created_at, updated_at, site_confirmation_id, bucket
```

### request_orders

**轉換後唯讀歷史：原表頭全部保留（41 欄）**

```text
request_order_id, request_order_no, request_order_version, parent_request_order_id, company, supplier_id, supplier_name, factory_id, warehouse_id, request_status, tier_group, total_sku, total_qty, total_cartons, estimated_amount, currency, source, source_ref_type, source_ref_id, created_by, created_at, submitted_by, submitted_at, approved_by, approved_at, rejected_by, rejected_at, rejected_reason, cancelled_by, cancelled_at, completed_by, completed_at, note, updated_by, updated_at, request_batch_id, request_scope, source_calculation_run_id, request_date, converted_purchase_order_id, cancel_reason
```

| 舊欄位 | 對應候選 | 註 |
|---|---|---|
| request_order_id | purchase_orders.request_order_id | 舊需求 ID，保留作追溯鍵 |
| request_order_no | purchase_orders.request_order_no | PO 沒有同義欄，提案新增 |
| request_order_version | purchase_orders.request_order_version | PO 沒有同義欄，提案新增 |
| parent_request_order_id | purchase_orders.parent_purchase_order_id | 要先換成新 ID；拆單與改版語意待核 |
| company | purchase_orders.company | 同名；值一致才接 |
| supplier_id | purchase_orders.supplier_id | 同名；值一致才接 |
| supplier_name | purchase_orders.supplier_name | 同名；值一致才接 |
| factory_id | purchase_orders.factory_id | 同名；值一致才接 |
| warehouse_id | purchase_orders.warehouse_id | 同名；值一致才接 |
| request_status | purchase_orders.order_status | 狀態值與轉移未知，不可直接抄 |
| tier_group | purchase_orders.tier_group | PO 沒有同義欄，提案新增 |
| total_sku | purchase_orders.total_sku | 同名但階段不同：需求合計不一定等於下單合計 |
| total_qty | purchase_orders.total_qty | 同名但階段不同：需求合計不一定等於下單合計 |
| total_cartons | purchase_orders.total_cartons | 同名但階段不同：需求合計不一定等於下單合計 |
| estimated_amount | purchase_orders.estimated_amount | PO 沒有同義欄，提案新增 |
| currency | purchase_orders.currency | 同名；值一致才接 |
| source | purchase_orders.source | PO 沒有同義欄，提案新增 |
| source_ref_type | purchase_orders.source_ref_type | PO 沒有同義欄，提案新增 |
| source_ref_id | purchase_orders.source_ref_id | PO 沒有同義欄，提案新增 |
| created_by | purchase_orders.created_by | 同名但事件不同：需求階段與 PO 階段各有一次，衝突時不覆蓋 |
| created_at | purchase_orders.created_at | 同名但事件不同：需求階段與 PO 階段各有一次，衝突時不覆蓋 |
| submitted_by | purchase_orders.submitted_by | PO 沒有同義欄，提案新增 |
| submitted_at | purchase_orders.submitted_at | PO 沒有同義欄，提案新增 |
| approved_by | purchase_orders.approved_by | PO 沒有同義欄，提案新增 |
| approved_at | purchase_orders.approved_at | PO 沒有同義欄，提案新增 |
| rejected_by | purchase_orders.rejected_by | PO 沒有同義欄，提案新增 |
| rejected_at | purchase_orders.rejected_at | PO 沒有同義欄，提案新增 |
| rejected_reason | purchase_orders.rejected_reason | PO 沒有同義欄，提案新增 |
| cancelled_by | purchase_orders.cancelled_by | 同名但事件不同：需求階段與 PO 階段各有一次，衝突時不覆蓋 |
| cancelled_at | purchase_orders.cancelled_at | 同名但事件不同：需求階段與 PO 階段各有一次，衝突時不覆蓋 |
| completed_by | purchase_orders.completed_by | 同名但事件不同：需求階段與 PO 階段各有一次，衝突時不覆蓋 |
| completed_at | purchase_orders.completed_at | 同名但事件不同：需求階段與 PO 階段各有一次，衝突時不覆蓋 |
| note | purchase_orders.note | 同名；值一致才接 |
| updated_by | purchase_orders.updated_by | 同名；值一致才接 |
| updated_at | purchase_orders.updated_at | 同名；值一致才接 |
| request_batch_id | purchase_orders.request_batch_id | PO 沒有同義欄，提案新增 |
| request_scope | purchase_orders.request_scope | PO 沒有同義欄，提案新增 |
| source_calculation_run_id | purchase_orders.source_calculation_run_id | PO 沒有同義欄，提案新增 |
| request_date | purchase_orders.request_date | PO 沒有同義欄，提案新增 |
| converted_purchase_order_id | purchase_orders.purchase_order_id | 統一後就是同一筆；舊值留作追溯 |
| cancel_reason | purchase_orders.cancel_reason | PO 沒有同義欄，提案新增 |

### request_order_lines

**轉換後唯讀歷史：原表頭全部保留（41 欄）**

```text
request_order_line_id, request_order_id, sku, series, company, request_bucket, request_month, inspection_date, expected_ready_date, expected_ship_date, requested_qty, approved_qty, km_qty, resus_qty, restw_qty, units_per_carton, carton_qty, shortage_qty, supplier_id, supplier_name, supplier_sku, unit_cost, estimated_amount, currency, calculation_method, line_status, purchase_order_line_id, note, created_at, updated_at, supplier_expected_ready_date, tier_type, factory_item_no, factory_item_name, supplier_warehouse_id, recommended_qty, reallocation_qty, linked_purchase_order_line_id, cancelled_by, cancelled_at, cancel_reason
```

| 舊欄位 | 對應候選 | 註 |
|---|---|---|
| request_order_line_id | purchase_order_lines.request_order_line_id | 舊需求行 ID，保留作追溯鍵 |
| request_order_id | purchase_order_lines.request_order_id | 同名；值一致才接 |
| sku | purchase_order_lines.sku | 同名；值一致才接 |
| series | purchase_order_lines.series | 同名；值一致才接 |
| company | purchase_order_lines.company | 同名；值一致才接 |
| request_bucket | purchase_order_lines.request_bucket | 同名；值一致才接 |
| request_month | purchase_order_lines.request_month | PO 行沒有同義欄，提案新增 |
| inspection_date | purchase_order_lines.inspection_date | 同名；值一致才接 |
| expected_ready_date | purchase_order_lines.expected_ready_date | PO 行沒有同義欄，提案新增 |
| expected_ship_date | purchase_order_lines.expected_ship_date | 同名；值一致才接 |
| requested_qty | purchase_order_lines.requested_qty | 同名；值一致才接 |
| approved_qty | purchase_order_lines.approved_qty | 同名；值一致才接 |
| km_qty | purchase_order_lines.km_qty | 同名；是否等於來源依公司加總待核 |
| resus_qty | purchase_order_lines.resus_qty | 同名；是否等於來源依公司加總待核 |
| restw_qty | purchase_order_lines.restw_qty | 同名；是否等於來源依公司加總待核 |
| units_per_carton | purchase_order_lines.units_per_carton | 同名；值一致才接 |
| carton_qty | purchase_order_lines.carton_qty | 同名；值一致才接 |
| shortage_qty | purchase_order_lines.shortage_qty | PO 行沒有同義欄，提案新增 |
| supplier_id | purchase_order_lines.supplier_id | 同名；值一致才接 |
| supplier_name | purchase_order_lines.supplier_name | 同名；值一致才接 |
| supplier_sku | purchase_order_lines.supplier_sku | 同名；值一致才接 |
| unit_cost | purchase_order_lines.unit_cost | 同名；值一致才接 |
| estimated_amount | purchase_order_lines.estimated_amount | PO 行沒有同義欄，提案新增 |
| currency | purchase_order_lines.currency | 同名；值一致才接 |
| calculation_method | purchase_order_lines.calculation_method | PO 行沒有同義欄，提案新增 |
| line_status | purchase_order_lines.line_status | 狀態值未知，不可直接抄 |
| purchase_order_line_id | purchase_order_lines.purchase_order_line_id | 統一後就是同一行；舊值留作追溯 |
| note | purchase_order_lines.note | 同名；值一致才接 |
| created_at | purchase_order_lines.created_at | 同名；值一致才接 |
| updated_at | purchase_order_lines.updated_at | 同名；值一致才接 |
| supplier_expected_ready_date | purchase_order_lines.supplier_expected_ready_date | 同名；值一致才接 |
| tier_type | purchase_order_lines.tier_type | PO 行沒有同義欄，提案新增 |
| factory_item_no | purchase_order_lines.factory_item_no | 同名；值一致才接 |
| factory_item_name | purchase_order_lines.factory_item_name | 同名；值一致才接 |
| supplier_warehouse_id | purchase_order_lines.supplier_warehouse_id | 同名；值一致才接 |
| recommended_qty | purchase_order_lines.recommended_qty | 同名；值一致才接 |
| reallocation_qty | purchase_order_lines.reallocation_qty | PO 行沒有同義欄，提案新增 |
| linked_purchase_order_line_id | （留在歷史表） | 與 purchase_order_line_id 的差別未知 |
| cancelled_by | purchase_order_lines.cancelled_by | PO 行沒有同義欄，提案新增 |
| cancelled_at | purchase_order_lines.cancelled_at | PO 行沒有同義欄，提案新增 |
| cancel_reason | purchase_order_lines.cancel_reason | PO 行沒有同義欄，提案新增 |

<!-- TABS:END -->

## 待決

**Owner**

- **O-2**：同一 Series，但一批用 USD 向甲供應商買、另一批用 CNY 向乙供應商買。要分成兩張 PO 嗎？建議分開。
- **O-3**：人看的 PO 編號何時給：建立需求時、核准時，還是發給工廠時？建議核准成為 PO 時。
- **O-4**：PO 由 48 改成 24，但 A 站已分 20、B 站已分 10，超出 6 件。要由人指定誰減，還是有固定順序？
- **O-5（Q8）**：需求 30、每箱 24，所以下單 48，多出 18 件。這 18 件算誰的？

**工程（Codex 可答）**

- 三個 PO 編號欄、兩組重複 ID 欄的差別（E4）；各狀態值與轉移（E1）；`remaining_qty` 公式（E5）；缺口列的穩定識別（E6）。
- 草稿的寬欄與明細行，哪一邊是權威。
- `request_order_site_confirmations` 是否仍在使用。
- 來源列的哪個數量欄才是「已分配量」（表頭有 requested、approved、recommended、factory_allocated）。

## 驗證

`tests/b3.cjs` 29 項合成測試。**沒有**驗證真實訂單、狀態轉移、排程或任何寫入。
