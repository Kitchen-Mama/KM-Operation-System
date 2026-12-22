# LINEAGE：raw → staging → core 資料血緣（候選，未核准不外傳）

> 只描述**結構**（可執行 SQL 與合成測試）。0 筆真資料被讀或載入（`raw.import_batch.data_authorization` 只允許 `SYNTHETIC_ONLY`／`AUTHORIZED_EXPORT`，本輪全部是合成）。行號 `SD:<n>` = `evidence/SCHEMA-DICTIONARY.md` 第 n 行（P13 introspection）。

## 1. 一張圖

```
Sheet 表頭（快照 SNAP-LIVE-ROW1-20261217，2,306 欄／92 sheet）
  │  0003: raw.header_snapshot / raw.header_column  ＋ staging.column_map（逐欄 DB01 處置、vnext_target、core_table/core_column）
  ▼
raw（0002，append-only）
  raw.import_batch ── raw.source_row ── raw.source_cell(original_value text, cell_kind)
  │  逐格保存原值；不猜型別；空白(NULL) 與空字串('') 分開
  ▼
staging（0004 / 0006 / 0013 / 0007 / 0032–0035）
  staging.land_<sheet>：92 個 text view，每個表頭一欄（原值，不轉型）
  staging.v_dedupe_<t>（12）＋ staging.source_to_core_map（分類／去向，append-only）
  staging.cross_batch_identity（跨批同 id：UNCHANGED / CHANGED_CANDIDATE / CONFLICT）
  staging.v_exact_duplicate_rows / v_id_candidate_columns（92 sheet 通用報告）
  │  staging.promote_<t>（12 個函式，只升 UNIQUE_KEY 列）
  ▼
core / ref（0005 / 0011）
  13 個 core 表 ＋ ref.document_templates 有來源欄；商業欄全 text
  每列 sys_origin / sys_import_batch_id / sys_source_sheet / sys_source_row_number → FK raw.source_row
```

## 2. 每一層保存什麼、在哪裡

| 層 | 物件 | 保存的東西 | 證據 |
|---|---|---|---|
| 表頭 | `raw.header_snapshot`、`raw.header_column` | 快照 id、來源檔 sha256、`captured_note`、逐欄 `header_text`（原文，可含空白） | SD:1162、SD:1176；`<LS>/phase2-local/db/migrations/0003_header_registry.up.sql:24-25` |
| 表頭→目標對照 | `staging.column_map`（0003）、`staging.column_map_core_b0011`（0011，72 欄） | `live_header`、`staging_column`（trim 後，2 列不同）、DB01 處置、`vnext_target`、`core_table`／`core_column`、`six_decision_id` | SD:2418、SD:2440；0003 第 6–20 行 |
| 批次 | `raw.import_batch` | `batch_id`、`header_snapshot_id`、`source_name`、`source_file_sha256`、`is_synthetic`、`data_authorization` | SD:1190–1206 |
| 列 | `raw.source_row` | `(batch_id, sheet, source_row_number)`、`row_identity` | SD:1234–1242 |
| 格（**原值**） | `raw.source_cell` | `original_value text`（NULL ⇔ BLANK；'' ⇔ EMPTY_STRING）、`cell_kind` ∈ BLANK／EMPTY_STRING／TEXT／NUMBER／BOOLEAN／DATE_SERIAL／PLACEHOLDER／ERROR | SD:1210–1230 |
| raw 不可改 | trigger `tg_*_append_only` 於 5 張 raw 表 | UPDATE／DELETE／TRUNCATE 被拒 | `evidence/TRIGGERS.csv` 第 2–6 行；0002 header 第 10 行 |
| staging 讀取 | `staging.land_<sheet>`（92 view） | 每表頭一個 text 欄＝原值；`_batch_id`、`_sheet`、`_source_row_number`、`_row_identity` | 0004 header；`CROSSWALK.csv` `staging_view` |
| 去重分類 | `staging.v_dedupe_<t>`、`staging.source_to_core_map` | 每列 `dedupe_class`、`outcome`（PROMOTED 或 HELD_*），FK 回 `raw.source_row`；append-only | SD:2545–2562；`DEDUPE.md` |
| 升級 | `staging.promote_<t>`（12） | 只把 UNIQUE_KEY 列寫入 core；欄清單即 P13 `promotion_implemented` | `evidence/FUNCTIONS.csv`（12 列 `promote_`，皆 0006） |
| core lineage | 每個 core／ref 表 `sys_origin`、`sys_import_batch_id`、`sys_source_sheet`、`sys_source_row_number`、`sys_row_version` | `sys_origin` ∈ MIGRATED／SERVER_COMMAND／SYNTHETIC_TEST；MIGRATED 時三個來源欄必填且 sheet 名固定；FK 回 `raw.source_row`；lineage 不可改（`LINEAGE_IMMUTABLE`）、版本必須 +1 | SD:78–89；`ERD.md`（14 條 lineage FK）；0005 第 8–20 行 `core.km_row_version_guard` |

## 3. 原值在哪裡、在哪裡會失去資訊

- **原值只在 `raw.source_cell.original_value`**（加 `cell_kind`）。staging view 與 core 欄是它的投影。
- landing view 只保留文字、**丟掉 `cell_kind`**；重複表頭以 `max()` 取一個值（`ROUND/LB/DECISIVE-COLUMNS.md` §C 引 0004:694-725、0004:698-701）。0034 為規劃決定欄補了 gate，其他欄位沒有這個保護。
- core 商業欄全 `text`，不轉型；型別核准登記表 `staging.column_type_approval` 0 筆（P13 README Flags）。
- 一列沒升到 core（HELD）時，原值仍在 raw，去向在 `staging.source_to_core_map`；不刪不合併。

## 4. 逐欄去向統計（由 `CROSSWALK.csv` 推得；與 P13、P25 兩份報告逐列 0 差異）

| 最高層 | 欄數 | 狀態 | 意思 |
|---|---:|---|---|
| core | 433 | 391 `PHYSICAL_AND_PROMOTION_IMPLEMENTED`＋42 `PHYSICAL_NO_PROMOTION` | 有實體 core 欄；391 有 staging→core 升級函式 |
| ref | 30 | 30 `PHYSICAL_NO_PROMOTION` | `ref.document_templates`；沒有升級函式 |
| staging | 1,837 | `STAGING_ONLY_NOT_PORTED` | 只可在 staging view 讀原值，**沒有 core 目標** |
| pending_decision | 6 | `PENDING_DECISION_NO_TARGET` | 六欄 A-D1..A-D6，OPEN |
| **合計** | **2,306** | | P13 `source_columns_total`；P25 core 463／staging 1,843 |

72 個「有實體欄但沒有升級函式」= 0011 加的 `core.sku_details` 42 欄＋`ref.document_templates` 30 欄（P13 `folded_0011_by_schema`；ACCEPTANCE AC-09 OPEN）：這些欄目前只能由 server 命令或測試寫入，不能從 staging 載入。

另有 471 個實體欄**沒有來源欄**（P13 `KNOWN_UNMAPPED_EXCEPTION`）：`core.marketplace_sku_listing_history_unapproved` 8 欄＋32 張 `ship*` 出貨工程表 463 欄（逐表見 `evidence/P13-COVERAGE-README.md` 第 57 行）。它們是工程表，**不是已遷移的來源欄**。

## 5. 不可寫成「已完成業務遷移」

- 1,837 個 staging-only 欄：只能讀原值，沒有 core 表。
- 463 個 core／ref 欄：有欄位、多數有升級路徑，但型別 0 核准、真資料 0 驗證、業務鍵 92/92 OPEN（ACCEPTANCE AC-07／08／10）。
- 「0 unmapped／0 anomalies」只表示每欄有去向、沒有雙重目標（AC-04／05／06），**不是業務等價**。
