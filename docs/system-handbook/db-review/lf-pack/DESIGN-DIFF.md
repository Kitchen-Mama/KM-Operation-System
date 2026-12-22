# DESIGN-DIFF：目前可執行結構 vs 歷史 vNext 設計（候選，未核准不外傳）

> 數字由 `<LF>/tools/crosswalk.cjs` 與 `<LF>/tools/dict_erd.cjs` 機械推得（`<LF>/work/crosswalk-stats.json`、`<LF>/work/dict-stats.json`）。能證明的寫證據；證明不了的寫 **UNKNOWN**。

## 1. 兩邊各是什麼

| | 歷史 vNext 設計 | 目前可執行結構 |
|---|---|---|
| 規模（任務卡說法） | 「142 表／3,197 欄」（任務卡 ONE-C-06 s1） | 34 組 migration（0001–0035，0019 空號）、79 表、138 view（P25、P13） |
| 設計原檔 | **UNKNOWN**。`<LS>/phase2-local/README.md` 與 db-structure `README-zh.md` 都沒有寫它的位置；0005 header 只提到「PREV/C RELATIONSHIPS-vNext appendix」（`0005_core_mainline.up.sql:4`），沒有可解析的路徑。依規則不做遞迴搜尋，因此 142／3,197 **無法在本包驗證** | `MIGRATIONS.csv` 34 組、逐檔 sha256 |
| 本包看得到的 vNext | 0003 `staging.column_map.vnext_target`：每個來源欄一個 vNext 目標（`CROSSWALK.csv` 的 `vnext_target_historical`） | `DICTIONARY.md`（introspected） |

## 2. 可證明的數字

| 指標 | 值 | 推得方式 |
|---|---:|---|
| 來源欄指向的 vNext 表 | 92 | `vnext_target` 前兩段去重 |
| 來源欄指向的 vNext 欄 | 2,300 | `vnext_target` 去重（另 6 欄空白 = 六欄 A-D1..A-D6，見 `crosswalk-stats.json` `six_ids`） |
| 可執行 BASE TABLE | 79 | SCHEMA-DICTIONARY `###` 標題 |
| 可執行表欄位 | 1,333 | 同上加總（P25：types equal 1333/1333） |
| 兩邊都有的表 | 14 | 13 個 core＋`ref.document_templates`；這 14 表的 vNext 欄 **全部**有實體欄（例：`core.shipments` 73/73、`ref.document_templates` 30/30） |
| 只在 vNext（沒建） | 78 表 | core 51、ref 16、staging 6、audit 3、outbox 2 |
| 只在可執行（vNext 沒有） | 65 表 | raw 5、staging 7、jobs 11、outbox 7、audit 2、core 1（`marketplace_sku_listing_history_unapproved`）、ship* 32 |
| vNext 目標 = 可執行 core 目標 | 463 欄 | `vnext_target` 與 `core_target` 字串相同 |
| 有 vNext 目標但無可執行目標 | 1,837 欄 | staging-only |

「142 表 − 92 表 = 50 表」「3,197 欄 − 2,300 欄 = 897 欄」只是算術；那 50 表／897 欄是不是沒有來源表頭的設計表（例如稽核、工程、未來功能），**UNKNOWN**（沒有設計原檔可比對）。

## 3. 主要差異（逐項指證據）

1. **core 只做了 MVP 切片。** 0005 header：「Core tables for the D MVP slices only (12 tables)」（`0005_core_mainline.up.sql:2`）；0011 再加 `core.sku_details`、`ref.document_templates`。vNext 的 core 51 表＋ref 16 表沒有建，例如 `core.shipment_final_output_snapshots`（70 欄）、`core.request_order_allocation_drafts`（53）、`core.shipping_plans`（50）、`ref.logistics_locations`（45）、`core.order_planning_gap`（42）、`ref.carrier_rate_cards`（41）都只停在 staging。
2. **型別：** vNext 目標型別在 0003 只記 `type_status`（例 `TYPE_PROPOSED_NOT_PROFILED`）；可執行 core 商業欄全 `text`（0005 header 第 2–3 行）。核准型別 0。
3. **鍵與關係：** 可執行 core 的 PK 標 `SRC-PK-PROPOSED`；core 之間 0 條 FK、0 個業務 UNIQUE／CHECK（0005 header 第 4–6 行；`ERD.md`）。vNext 的業務關係（RELATIONSHIPS-vNext）是否更多：**UNKNOWN**（原檔未找到）。
4. **raw／staging 設計換了做法：** 0002 選「一張通用逐格 landing（`raw.source_cell`）＋表頭快照」取代 92 張型別化 landing 表（`0002_raw_landing.up.sql:2-10`）。vNext 的 staging 6 表（`staging.import_batches`、`import_sync_runs` 等）沒有建；對應功能由 `raw.import_batch` 與 0013 報告承擔，是否等價 **UNKNOWN**。
5. **出貨工程表是新加的，不是 vNext 落地。** `ship.*`／`ship_*` 32 表（計畫輸入、庫存池、預留、取消、核准、Confirm、writer 交接、期初、調整）為 Server 命令的合成工程表，欄位 0 個對應來源欄（P13 KNOWN_UNMAPPED_EXCEPTION）。例如可執行的 `ship.plan_input` 不是 vNext 的 `core.shipping_plans`：後者 50 欄仍 staging-only。
6. **jobs／outbox／audit 是工程基礎設施**（0008、0009、0012、0015、0016、0018），vNext 只有 `outbox.warehouse_*` 2 表與 `audit.*` 3 表出現在來源欄目標中。
7. **六欄 OPEN：** 6 個來源欄沒有 vNext／core 目標，只有 0007 候選 view 與 0032–0035 工程 gate。

## 4. 不能下的結論

- 不能說「可執行結構 = vNext 設計的 X%」：分母（142／3,197）無法驗證。
- 不能說兩邊都有的 14 表已業務等價：欄名相同，型別、鍵、資料都未驗。
- 不能說只在 vNext 的 78 表「不需要」：是否需要、何時做，屬工程與 Owner 排程，本包不判斷。
