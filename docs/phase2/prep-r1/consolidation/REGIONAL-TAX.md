# B5 Regional 與稅務

狀態：`READY_FOR_OWNER_CODEX_REVIEW`。離線設計候選，未套用到任何資料庫。
本文件**不提供稅率數字，也不是稅務或法律意見**。
逐欄清單：[regional-tax-columns.csv](regional-tax-columns.csv)。

## 結論

**七張表全部沿用，不新增表。** Regional 頁讀 `marketplace_skus`，不另建 `sku_regional_details`。稅則、稅率、匯率分三處管理，每日匯率更新碰不到稅務資料。

## 一筆站點 SKU 怎麼找到稅務資料

```text
marketplace_skus（站點上的 SKU，21 欄）
  ├─ sku_id ────────→ sku_details ────→ series_id ───────────────┐
  └─ marketplace_id → marketplaces ───→ company_legal_entity_id ─┤
                                                                 ↓
                         tax_referral_rates（18 欄，兩個鍵都要相同）
                                      └─ tax_rate_id → tax_rate_components（16 欄，可多列）
```

| 查詢結果 | 畫面顯示 |
|---|---|
| 找不到稅率列 | 「尚無稅務資料」，**不是 0%** |
| 缺 Series 或法人 | 指出缺哪一個 |
| 剛好一列 | 顯示該列與全部組成 |
| 多列 | 依目的國、原產國、HS code 分組**全部列出**，不自動挑 |

## 三種資料不可混用

| 資料 | 存在哪裡 | 更新方式 | 期間與來源 |
|---|---|---|---|
| 稅則編碼（HS code） | `tax_referral_rates.hscode`，配合 `duty_country` | 匯入或人工 | 生效起迄；主表**沒有來源欄** |
| 關稅、VAT、港口稅與其組成 | `duty_rate`、`vat_rate`、`port_tax_rate`、`tax_rate_components` | 匯入或人工 | 生效起迄；只有組成表有 `source_url` |
| 每日匯率 | `marketplace_skus.fx_rate`、`fx_rate_date` | 每日 | 匯率日期 |

每日匯率更新**只能寫這兩欄**，夾帶任何稅率、佣金或價格欄就整筆拒絕。匯率缺漏、為 0 或日期較舊時，保留原值。

三個容易誤認的名稱：

- `tax_referral_rates` 是稅率；`marketplace_skus.referral_fee_rate` 是平台佣金。
- `declared_currency`、`amount_currency` 只說明金額的幣別，不是匯率。
- 每單位稅額換算成當地幣別只供顯示，要附匯率日期，不寫回稅務表。

## 組成明細的規則

- 同一 `component_type` 可以有多個不同 `component_code`，是正常資料。
- 同代碼、期間不重疊，是正常的多期資料。
- 同代碼、期間重疊，標「需確認」，兩列都保留，不任取。
- 前一期截止日等於下一期起始日，標「截止日規則未定」。

**不加總總稅率。** 主表已有 `duty_rate`，組成表也可能有關稅項目。主表是合計，還是另外一項，目前未知，相加可能重複計算。

## 匯入與更新流程（提案）

```text
選檔 → 逐列檢查 → 預覽（新增／不變／變更／需確認／錯誤）→ 人工確認 → 寫入並留紀錄
```

- HS code 一律當文字，避免前面的 0 消失。
- 檔案中空白的稅率**不會**清掉既有稅率，列為需確認。
- 同檔重複列、缺鍵的列不寫入。
- 稅率改變時，建議新增一段有效期，不覆寫舊列。
- 比對鍵（Series、法人、目的國、原產國、HS code、生效日）是提案，未核准。

主表目前看不出稅率依據哪份文件。提案 P-T3 可加 `source_url` 與 `import_batch_id`，本輪只列選項，**維持 Owner 的 18 欄**。

## 已定、提案、未知

| 項目 | 狀態 |
|---|---|
| Regional 使用 `marketplace_skus`；不建 `sku_regional_details` | **Owner 已定** |
| 稅務以 `series_id`＋`company_legal_entity_id` 對應，再以 `tax_rate_id` 連組成 | **Owner 已定（Q10）** |
| 使用專屬稅務資料、HS code，支援各目的地稅則匯入與更新 | **Owner 已定（Q10）** |
| 匯率與稅率分開 | **Owner 已定（Q10）** |
| 匯入預覽、比對鍵、來源欄 | 提案 |
| 稅籍號 `vat_no`、`eori_no` 不在一般畫面顯示 | 提案 P-T2 |
| `sku_details.series` 改由 `series_id` 查得 | 提案 P-T1，條件 G-T1：每列都有 `series_id` 且名稱一致 |
| 多列適用時的優先序、主表與組成的關係、截止日 | **未知** |
| 稅率 5% 存成 0.05 或 5；`rate_type` 的值 | **未知** |

## 最終候選 Tab 完整長相

<!-- TABS:BEGIN 由 tools/build.cjs 產生，勿手改 -->

| Tab | 角色 | 現有欄 | ＋提案欄 | 第一步表頭 | 條件通過後可退 | 最終候選 | 只依欄名推定 |
|---|---|---:|---:|---:|---:|---:|---:|
| marketplace_skus | 最終保留 | 21 | 0 | 21 | 0 | 21 | 21 |
| tax_referral_rates | 最終保留 | 18 | 0 | 18 | 0 | 18 | 10 |
| tax_rate_components | 最終保留 | 16 | 0 | 16 | 0 | 16 | 12 |
| sku_details | 最終保留 | 45 | 0 | 45 | 1 | 44 | 44 |
| product_series | 最終保留 | 2 | 0 | 2 | 0 | 2 | 1 |
| marketplaces | 最終保留 | 14 | 0 | 14 | 0 | 14 | 13 |
| company_legal_entities | 最終保留 | 20 | 0 | 20 | 0 | 20 | 19 |

### marketplace_skus

**最終候選表頭（21 欄；`＋` 是尚未核准的提案欄）**

```text
marketplace_sku_id, marketplace_id, sku_id, site_sku, marketplace_product_id, marketplace_sku_status, replenishment_model, fulfillment_model, fx_rate, fx_rate_date, auto_regular_price, auto_minimum_price, auto_msrp, regular_price, minimum_price, msrp, product_url, referral_fee_rate, launch_date, created_at, updated_at
```

### tax_referral_rates

**最終候選表頭（18 欄；`＋` 是尚未核准的提案欄）**

```text
tax_rate_id, series_id, company_legal_entity_id, country_of_origin, duty_country, hscode, duty_rate, vat_no, vat_rate, eori_no, port_tax_rate, declared_value, declared_currency, effective_from, effective_to, note, created_at, updated_at
```

| 提案欄 | 作用 | 值的來源 | 狀態 |
|---|---|---|---|
| source_url | 這列稅率的依據來源；明細表已有同名欄，主表沒有 | 新值 | 選項，未列入表頭 |
| import_batch_id | 由哪一次匯入寫入，供追溯 | 新值 | 選項，未列入表頭 |

### tax_rate_components

**最終候選表頭（16 欄；`＋` 是尚未核准的提案欄）**

```text
tax_component_id, tax_rate_id, component_type, component_code, component_name, rate_type, rate_value, amount_per_unit, amount_currency, quantity_unit, effective_from, effective_to, source_url, note, created_at, updated_at
```

### sku_details

**最終候選表頭（44 欄；`＋` 是尚未核准的提案欄）**

```text
sku_id, sku, product_name, product_name_cn, category, series_id, lifecycle, image_url, gs1_code, gs1_type, item_length, item_width, item_height, item_length_2, item_width_2, item_height_2, item_dimension_unit, item_weight, item_weight_unit, package_length, package_width, package_height, package_dimension_unit, package_weight, package_weight_unit, carton_length, carton_width, carton_height, carton_dimension_unit, carton_weight, carton_weight_unit, units_per_carton, product_use, material, battery_type, magnet_type, minimum_price, msrp, selling_price, base_currency, product_manager, created_at, updated_at, inventory_condition
```

條件通過前全部保留；通過後才可退：

| 欄位 | 改從哪裡讀 | 條件 |
|---|---|---|
| series | product_series.series | G-T1 |

### product_series

**最終候選表頭（2 欄；`＋` 是尚未核准的提案欄）**

```text
series_id, series
```

### marketplaces

**最終候選表頭（14 欄；`＋` 是尚未核准的提案欄）**

```text
marketplace_id, company_legal_entity_id, country, marketplace, marketplace_display_name, marketplace_alias, currency, allocation_priority, status, created_by, created_at, updated_by, updated_at, note
```

### company_legal_entities

**最終候選表頭（20 欄；`＋` 是尚未核准的提案欄）**

```text
company_legal_entity_id, company, legal_name, display_name, country, address_line_1, address_line_2, city, state_or_region, postal_code, tax_or_business_id, contact_name, contact_phone, contact_email, is_active, note, created_by, created_at, updated_by, updated_at
```

<!-- TABS:END -->

## 待決

**Owner**

- **O-8（Q10）**：同一 Series、同一公司有兩列稅率，一列目的國是美國、一列是英國。美國站是否一律只用目的國為美國的那列？建議是。
- **O-9（Q10）**：主表寫關稅 X，組成表又列了兩項關稅。主表的 X 是兩項的合計，還是另外再加？
- **O-10（Q10）**：同一代碼有兩列期間重疊。以生效日較新的為準，還是停用並請人修正？建議請人修正。

**工程（Codex 可答）**

- 稅率的儲存寫法、`rate_type` 的值域、匯率的換算方向。
- 同一站點同一 SKU 是否只有一列。
- `auto_*` 三個價格欄是否由每日匯率重算。

## 驗證

`tests/b5.cjs` 23 項合成測試，數字皆為虛構。**沒有**驗證任何真實稅率、HS code、匯率來源或 Regional 頁面。
