# B4 人工裝箱流程

狀態：`READY_FOR_OWNER_CODEX_REVIEW`。離線設計候選，未套用到任何資料庫。
逐欄清單：[packing-columns.csv](packing-columns.csv)。

## 結論

**現在不新增表。** 先沿用 `mixed_carton_rules` 與 `shipment_lines`。兩張新表（箱子、箱內容）只列為選項，等確認系統沒有同類的表，也確認真的有「每箱裝法不同」的需求再決定。

自動混箱不在範圍，本卡只定義人工流程。

## 三件不同的事

| 名稱 | 意思 | 例子 |
|---|---|---|
| 混 SKU 紙箱 | 一個紙箱裝兩種以上 SKU | 6 號箱：A 6 件＋B 4 件 |
| 合併出貨 | 多個計畫合成一筆出貨 | 三個計畫一起出，每箱仍是單一 SKU |
| 併櫃 | 多筆出貨共用一個貨櫃 | 與其他出貨同櫃 |

三者互相獨立，不能共用一個「合併」開關。本卡只處理第一種。

## 從哪裡進入

既有任務規劃把裝箱放在 **Shipping Plan Review**，流程由此開始。輸入資料沒有證明那裡已有裝箱按鈕，也**沒有**證據顯示 Site Inventory 有混箱按鈕。

```text
Shipping Plan Review 選一筆計畫
  → 1 草稿：把每一行的件數分到各箱
  → 2 檢查：列出確定的錯誤，和規則沒寫到的情況
  → 3 確認：鎖定裝箱結果
```

| 步驟 | 使用者做什麼 | 寫入什麼 | 不會做什麼 |
|---|---|---|---|
| 草稿 | 新增箱、填件數、隨時可改 | 只有裝箱草稿 | 不扣庫存、不改計畫數量、不改 PO |
| 檢查 | 看問題清單並修正 | 不寫入 | 不自動搬動件數 |
| 確認 | 確認整份裝箱 | 裝箱結果 | 不扣庫存。庫存仍由既有出貨流程負責 |

計畫在草稿期間被改過，確認時要停下來重新核對，不能套用舊草稿。草稿實際存在哪裡**未定**。

**資料缺口**：流程從「計畫」開始，但輸入包只有「出貨行」的表頭，沒有運送計畫的表頭。`shipment_lines.shipping_plan_line_id` 顯示兩者有關聯，但出貨行在哪一步才建立並不清楚。若確認裝箱時還沒有出貨行，選項 B 的箱內容表就要改連計畫行。

## 檢查結果怎麼分

| 類別 | 情況 | 處理 |
|---|---|---|
| 確定錯誤 | 件數不是正整數、箱號重複、裝超過、還沒裝完、規則明確禁止 | 必須修正（提案） |
| 規則沒寫到 | 這對 SKU 沒有規則；只有單向規則；規則互相衝突 | 標示，不自動允許也不自動禁止 |
| 政策未定 | 不同公司、不同電池類型、不同目的地同箱 | 標示，等 Owner 決定 |
| 資料缺漏 | 電池類型空白 | 標示缺資料，**不當成沒有電池** |

SKU 資料完整，只代表知道尺寸和重量，**不代表兩個 SKU 可以同箱**。`units_per_carton` 是單一 SKU 的箱入數，也不能拿來當混箱容量。

`mixed_carton_rules` 沒有電池或目的地欄。電池類型在 `sku_details.battery_type`，政策本身目前沒有任何來源。

## 現有欄位能做到多少

`shipment_lines` 用起訖箱號加每箱件數記錄裝箱。前包說它「無法表達同箱多 SKU」，更準確的說法如下：

| 裝法 | 現有欄位 | 說明 |
|---|---|---|
| 每箱都一樣的混箱，例如 5、6 號箱都是 A 6＋B 4 | **或許可以** | 兩行填同一段箱號。是否真的這樣用，未核 |
| 5 號箱 A 10；6 號箱 A 6＋B 4 | 不行 | A 在兩箱件數不同，一行只有一個每箱件數 |
| 每箱自己的尺寸與重量 | 不行 | 沒有以箱為單位的資料 |
| 直接加總各行箱數 | 會算錯 | 上例實際 2 箱，加總得 3 箱 |

## 選項

| 選項 | 做法 | 好處 | 代價 |
|---|---|---|---|
| **A（目前建議）** | 不加表，不開放「每箱裝法不同」 | 不改結構 | 只能處理單 SKU 箱；每箱相同的混箱要先核對現況 |
| B | 新增箱子表 10 欄、箱內容表 5 欄 | 任何裝法都記得清楚，有每箱尺寸與重量，箱數正確 | 多兩張表；箱單、出貨文件、收貨都要改讀；舊混箱紀錄補不回來 |

選 B 之前要先確認：是否已有箱子、箱內容或收貨明細表（E8）。

## 最終候選 Tab 完整長相

<!-- TABS:BEGIN 由 tools/build.cjs 產生，勿手改 -->

| Tab | 角色 | 現有欄 | ＋提案欄 | 第一步表頭 | 條件通過後可退 | 最終候選 | 只依欄名推定 |
|---|---|---:|---:|---:|---:|---:|---:|
| mixed_carton_rules | 最終保留 | 13 | 0 | 13 | 0 | 13 | 9 |
| shipment_lines | 最終保留 | 35 | 0 | 35 | 0 | 35 | 33 |
| shipment_cartons | 選項，未採用 | 0 | 0 | — | — | — | 0 |
| shipment_carton_contents | 選項，未採用 | 0 | 0 | — | — | — | 0 |

### mixed_carton_rules

**最終候選表頭（13 欄；`＋` 是尚未核准的提案欄）**

```text
mixed_carton_rule_id, rule_name, company, carton_type, allowed_sku_group, sku, compatible_sku, max_units_per_carton, is_allowed, priority, note, created_at, updated_at
```

### shipment_lines

**最終候選表頭（35 欄；`＋` 是尚未核准的提案欄）**

```text
shipment_line_id, shipment_id, shipping_plan_line_id, sku, expiration_date, inventory_status, source_inventory_location_id, source_outbound_line_id, source_inbound_line_id, shipment_qty, shipment_received_qty, factory_stock_allocation_qty, shipment_carton_qty, carton_no_start, carton_no_end, units_per_carton, shipment_carton_cbm, gross_weight, net_weight, purchase_order_line_id, note, created_at, updated_at, snapshot_current_stock, snapshot_avg_sales_per_day, snapshot_days_of_supply, snapshot_suggested_qty, snapshot_target_days, snapshot_fc_context, snapshot_event_context, snapshot_avg_sales_source, snapshot_avg_sales_warning, line_status, opening_received_qty, import_batch_id
```

### shipment_cartons

**選項表頭（10 欄，未採用、不計入最終候選）**

```text
shipment_id, carton_no, carton_version, length, width, height, dimension_unit, gross_weight, weight_unit, status
```

| 提案欄 | 作用 | 值的來源 | 狀態 |
|---|---|---|---|
| shipment_id | 所屬出貨 | 新值 | 選項，未列入表頭 |
| carton_no | 同一出貨內的箱號 | 新值 | 選項，未列入表頭 |
| carton_version | 改箱開新版本，不覆蓋舊版 | 新值 | 選項，未列入表頭 |
| length | 箱長 | 新值 | 選項，未列入表頭 |
| width | 箱寬 | 新值 | 選項，未列入表頭 |
| height | 箱高 | 新值 | 選項，未列入表頭 |
| dimension_unit | 尺寸單位 | 新值 | 選項，未列入表頭 |
| gross_weight | 箱毛重 | 新值 | 選項，未列入表頭 |
| weight_unit | 重量單位 | 新值 | 選項，未列入表頭 |
| status | 箱狀態（值域未定） | 新值 | 選項，未列入表頭 |

### shipment_carton_contents

**選項表頭（5 欄，未採用、不計入最終候選）**

```text
shipment_id, carton_no, carton_version, shipment_line_id, qty
```

| 提案欄 | 作用 | 值的來源 | 狀態 |
|---|---|---|---|
| shipment_id | 所屬出貨 | 新值 | 選項，未列入表頭 |
| carton_no | 箱號 | 新值 | 選項，未列入表頭 |
| carton_version | 箱版本 | 新值 | 選項，未列入表頭 |
| shipment_line_id | 指回出貨行 | 新值 | 選項，未列入表頭 |
| qty | 這一箱放了這一行的數量；同一行所有箱加總不得超過 shipment_qty（P-K2 提案） | 新值 | 選項，未列入表頭 |

<!-- TABS:END -->

## 待決

**Owner**

- **O-6（Q9）**：A 與 B 沒有任何混箱規則時，同事把它們裝進同一箱，系統要擋下，還是提醒後由人確認？建議提醒後由人確認並留紀錄。
- **O-7（Q9）**：帶電池與不帶電池、KM 與 ResUS 的貨、送兩個不同倉的貨，各自能不能同箱？三項請分別回答。

**工程（Codex 可答）**

- 是否已有箱子類的表；混箱現在怎麼記（E8）。
- `mixed_carton_rules` 目前是否被任何流程讀取；`priority`、`max_units_per_carton`、`allowed_sku_group` 的意義。
- Shipping Plan Review 的實際入口、裝箱前後狀態、運送計畫的表頭，以及出貨行何時建立。

## 驗證

`tests/b4.cjs` 22 項合成測試。**沒有**驗證畫面、真實裝箱紀錄、庫存流程或危險品規範。
