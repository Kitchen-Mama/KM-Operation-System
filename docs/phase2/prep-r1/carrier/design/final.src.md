# CARRIER-FINAL：五張表、三層介面的最終設計候選

> 狀態：**DESIGN_CANDIDATE_FOR_OWNER_CODEX_REVIEW**。只是設計，不建表、不執行 SQL、不改 GS／DB／排程／權限。
> 本檔由 `tools/render.cjs` 從 `design/model.cjs` 與 `design/final.src.md` 產生；逐欄清單同時在 `TARGET-COLUMNS.csv`，104 個舊欄的逐欄去向在 `LEGACY-MAP.csv`。
> 依據：Owner 2026-12-29 決定（kickoff 包 OWNER-DECISIONS.md）、claude-2 封存包（MANIFEST `56ec5192…`）的 Carrier 段落與舊欄去向。歷史表頭**不等於目前 Live**，Live 表頭核對另需核准，本輪未執行。

## 1. 結論

- **五張實體表、三層介面不變**：承運商 → 服務 → 時效／每週班次／費率。沒有第六張費用表。
- 合計 **{{COUNT:tables}} 張表、{{COUNT:columns}} 欄**（claude-2 是 97 欄；差 1 欄，見第 3 節 CH-1）。其中 {{COUNT:pendingD15}} 欄是服務表的新增建議，要等 D15 核准。
- 104 個舊欄全部有去向，未對應 {{COUNT:legacyUnmapped}} 欄。舊的 carrier_id、lead_time_id、service_schedule_id、rate_card_id **原值保留**；只有舊 service_id 在「同一個服務底下出現兩個以上起運城市」時才 1→n 拆分，拆分對照放在遷移對照檔，不另建執行期表。
- 費率、時效只連服務，不連班次：一個服務三個班次、兩段費率期間，費率仍是 2 列，不是 6 列（第 8 節）。

## 2. 三層介面與五張表

```
介面第 1 層  carriers（承運商）
               │ 1:n  carrier_id
介面第 2 層  carrier_services（服務：承運商＋起運國〔＋起運區域／城市〕＋目的地＋運輸方式＋尾程）
               │ 1:n  service_id（三張子表都只連 service_id）
介面第 3 層  ├─ carrier_service_lead_times（時效，可多期）
             ├─ carrier_service_slots（固定星期的每週班次，可多筆）
             └─ carrier_rate_cards（費率，可多個計價條件、多期）
```

- 子表**繼承**服務的路線事實：carrier_id、origin_country、origin_region、origin_city、destination_country、destination_region、shipping_method、last_mile_delivery。子表不再重複存這些值。
- 班次只在 D15 核准後，才在自身時區空白時繼承服務的 `default_schedule_timezone`；未核准前，空白＝未知。
- 原本四個分頁（承運商、時效、班次、費率）；服務主檔是新增的第五張（O02）。

## 3. 相對 claude-2 的改動

| # | 改動 | 原因 |
|---|---|---|
| CH-1 | `carrier_rate_cards.origin_city` 從目標費率表移除，改由服務繼承（費率表 33 → 32 欄） | O05 起運城市是服務身分；Q1 起運地可選、找不到具體地點就用國家層級報價。地點放在服務層，費率就不必再存一次；舊欄在 LEGACY-MAP 標為移入服務並做一致性檢查 |
| CH-2 | `carrier_services.origin_city` 由「建議不可空」改為**可空**：空白＝國家層級服務 | Q1：起運國必填、起運地可選 |
| CH-3 | 舊費率 origin_city 空白的意思定為「國家層級報價」（D10 的起運端） | Q1 回退到國家層級報價。目的地端的城市／郵遞區號／倉庫空白仍未定（QA-3） |
| CH-4 | `fuel_surcharge` 定為百分比；`customs_fee`、`doc_fee` 定為按票（每筆出貨） | Q2。百分比的存法、計算基數、「一票」指什麼仍未定（QA-2） |
| CH-5 | `currency` 新增列預設 USD；舊列空白**不自動補 USD** | Q2 預設 USD；把預設寫回舊資料是資料修改，要另外確認（QA-2） |
| CH-6 | 時效天數明定「起訖兩天都算」 | Q3。起算點、日曆日／工作日、星期編號、DST、生效日端點仍未定（QA-4） |
| CH-7 | 拆分服務的舊時效列：不複製、不自動指派，先保留待使用者維護 | Q4：不同城市可有不同時效，使用者自行維護完整服務 |
| CH-8 | 起運區域（如廣東）與城市（如深圳）是不同層級，不視為相同、不當成自動回退層 | Q1「不得把城市、區域、港口默認相等」；區域是否為回退層是 QA-1 |

## 4. 已採用的 Owner 決定與落點

| 決定 | 落在哪裡 | 還沒決定的部分 |
|---|---|---|
| O02 五張表、三層介面 | 本檔全部 | 無 |
| O03／今日確認 固定星期班次；海運通常一班，空運／卡車／鐵路可多班（如二四六），不是每 48 小時 | carrier_service_slots；無間隔欄位 | 星期編號（QA-4） |
| O04 同服務現行班次共用時效與費率 | 時效、費率只連 service_id | 無 |
| O05 起運城市不同＝不同服務 | carrier_services 身分欄；舊服務拆分規則（第 7 節） | 新 ID 格式（工程） |
| Q1 起運國必填、起運地可選、先具體後國家 | origin_country NOT NULL；origin_city 可空；比對規則（第 9 節） | 區域層、港口、跨承運商比較範圍（QA-1）；目的地空白與同分（QA-3） |
| Q2 預設 USD、燃油為百分比、報關／文件按票、維持五表 | currency、fuel_surcharge、customs_fee、doc_fee | 存法、基數、一票的定義、其他幣別（QA-2） |
| Q3 時效起訖當天都算 | min_days／max_days／avg_days 的單位說明 | 起算點、日曆、星期編號、DST、生效端點（QA-4） |
| Q4 不同城市可有不同時效；使用者自行維護 | 拆分時時效列保留待維護（CH-7） | 無 |
| Q12 角色依工作流程來源；不轉用 Snapshot 共用密碼權限 | 聯絡資料、稅號、價格的讀取範圍標示「依 Q12，預設拒絕」 | 逐事件權限屬 Room C／後續，不在本房 |

## 5. 五張表的完整欄位

欄位狀態：`OWNER_DIRECTION`＝Owner 表頭已列、五表方向已定；`PENDING_D15`＝服務表新增建議，未核准。
規則狀態：`CONFIRMED`＝Owner 已說明的行為；`PROPOSED`＝工程建議，未核准；`OPEN`＝待決，不設預設、不加約束；`NONE`＝只保留值。
所有 PK／FK／UNIQUE／CHECK 都是**候選**，現況型別與鍵沒有核對。

### 5.1 carriers（介面第 1 層）

- 一列代表：一家承運商。主鍵 `carrier_id`；無外鍵。
- 被參照：carrier_services.carrier_id（本房）；shipments、generated_documents、logistics_locations 也參照 carrier_id（其他房，只列出不重設計）。
- 地址欄（city／state／country／postal_code）是承運商公司地址，**不是**服務起運地。

{{COLUMNS:carriers}}

**舊欄去向**（舊 carriers {{COUNT:legacyPerTable.carriers}} 欄）：

{{LEGACY:carriers}}

### 5.2 carrier_services（介面第 2 層，新增的第五張表）

- 一列代表：一個服務。起運城市不同就是不同服務；`origin_city` 空白＝國家層級服務。
- 主鍵 `service_id`；外鍵 `carrier_id → carriers`（RESTRICT）。
- 服務身分候選：carrier_id＋origin_country＋origin_region＋origin_city＋destination_country＋destination_region＋shipping_method＋last_mile_delivery。**不加硬性 UNIQUE**；有空白值時一般 UNIQUE 不會擋重複（Postgres 需 NULLS NOT DISTINCT 才擋），重複由唯讀盤點列出、人工處理。
- 6 個 D15 欄位只是建議，沒有核准前不加約束、不設預設。

{{COLUMNS:carrier_services}}

服務表沒有自己的舊表；欄位來源見 5.3–5.5 的「移入服務」列。

### 5.3 carrier_service_lead_times（介面第 3 層：時效）

- 一列代表：一個服務在一段生效期間的一組時效。不連班次。
- 主鍵 `lead_time_id`（舊值保留）；外鍵 `service_id → carrier_services`。
- 天數口徑：起訖兩天都算（Q3）。例：週一出發、週三到，記為 3 天。空白＝未知，0＝明確為 0 天。舊值不重算。

{{COLUMNS:carrier_service_lead_times}}

**舊欄去向**（舊 carrier_lead_times {{COUNT:legacyPerTable.carrier_lead_times}} 欄）：

{{LEGACY:carrier_lead_times}}

### 5.4 carrier_service_slots（介面第 3 層：每週班次）

- 一列代表：一個服務每週一個固定星期的截貨／出發班次。可多筆。沒有「每 N 小時」的表示法。
- 主鍵 `service_schedule_id`（舊值與實體欄名保留）；外鍵 `service_id → carrier_services`。
- 星期欄保留原始數字。編號規則（1–7 從週一，或 0–6 從週日）未定前，不加 CHECK、不轉成星期名稱。

{{COLUMNS:carrier_service_slots}}

**舊欄去向**（舊 carrier_service_schedules {{COUNT:legacyPerTable.carrier_service_schedules}} 欄）：

{{LEGACY:carrier_service_schedules}}

### 5.5 carrier_rate_cards（介面第 3 層：費率）

- 一列代表：一個服務在一組計價條件與一段生效期間下的一筆價格。只連 service_id。
- 主鍵 `rate_card_id`（舊值保留，出貨可能參照）；外鍵 `service_id → carrier_services`；`destination_warehouse_id` 指向倉庫主檔為候選（倉庫表身分未核）。
- 計價條件欄：destination_city、destination_postal_code_start／end、destination_warehouse_id、charge_type、charge_unit、weight_tier（＋unit）、transit_type、battery_type、customs_type、import_duty_treatment、pricing_rule，再加生效期間。
- 幣別：五張表裡唯一的幣別欄是 `currency`，unit_rate、min_charge、customs_fee、doc_fee 都以它計；fuel_surcharge 是百分比，沒有幣別。

{{COLUMNS:carrier_rate_cards}}

**舊欄去向**（舊 carrier_rate_cards {{COUNT:legacyPerTable.carrier_rate_cards}} 欄）：

{{LEGACY:carrier_rate_cards}}

## 6. 舊欄去向統計

| 處理 | 欄數 |
|---|---|
| KEEP_SAME_NAME（原名保留在對應的新表） | {{COUNT:legacyByAction.KEEP_SAME_NAME}} |
| MOVE_TO_SERVICE_INHERIT（移入服務，子表繼承） | {{COUNT:legacyByAction.MOVE_TO_SERVICE_INHERIT}} |
| KEY_TO_SERVICE（三張子表的 service_id，成為服務主鍵的來源與子表外鍵） | {{COUNT:legacyByAction.KEY_TO_SERVICE}} |
| DERIVE_DISPLAY（顯示文字，字典能逐列重現才退役） | {{COUNT:legacyByAction.DERIVE_DISPLAY}} |
| 合計 | {{COUNT:legacyColumns}} |

「移入服務」只在同一服務的所有子列值一致時才搬；不一致就記為衝突、整組保留待處理，不覆蓋任何值。舊表與舊列都**不刪除**。

另外，路線範本（shipment_route_templates）的 carrier_id、origin_country、destination_country、destination_region、last_mile_delivery 五欄在 claude-2 標為「有 service_id 時由服務繼承」。那張表屬 Room B，本房只列出、不改寫。

## 7. 舊 ID 保留與 1→n 拆分

1. carrier_id、lead_time_id、service_schedule_id、rate_card_id：原值保留，不重新編號。
2. 每個舊 service_id，依班次與費率列的 `origin_city` **完全相同的值**分組（空白自成一組＝國家層級）。不做大小寫轉換、不做包含比對、不做相似比對；「Shenzhen」與「Shenzhen City」是兩組，由盤點清單交人工判斷。
3. 只有一組：服務沿用舊 service_id。
4. 兩組以上：每組各給一個新 service_id（建議格式 `<舊ID>~<序號>`，最終格式由工程決定），對照記在遷移對照檔（一個舊 ID 對多個新 ID）。這個對照檔只在遷移期間使用，不是執行期業務表（claude-2 C3）。
5. 舊時效列沒有城市欄：舊服務只有一組時，直接掛上；兩組以上時，**不複製、不指派**，先保留在舊表並標示待使用者維護（Q4）。新的城市服務顯示「缺時效」，由使用者補。
6. service_id 空白的舊列：不依路線欄猜服務，保留待處理。
7. 參照舊 service_id 的路線範本，若該服務被拆分，就標為待人工選擇（Room B 範圍）。

## 8. 具體例子：一個服務、三個班次、兩段費率期間

服務 `SVC-A`：承運商 C1，中國深圳 → 美國，空運。每週二、四、六截貨；費率 2026-01-01 起一段、2026-07-01 起一段；時效一組。

| 表 | 列 | 說明 |
|---|---|---|
| carrier_services | 1 | SVC-A |
| carrier_service_slots | 3 | SL-TUE、SL-THU、SL-SAT（星期欄存原始數字，編號規則未定） |
| carrier_rate_cards | 2 | RC-H1（2026-01-01 起）、RC-H2（2026-07-01 起），兩列都只有 service_id = SVC-A |
| carrier_service_lead_times | 1 | LT-1，service_id = SVC-A |

- 不會出現 3 × 2 = 6 列費率。任何一個班次要找費率，都是用它的 service_id 找到同一組 RC-H1／RC-H2；三個班次拿到的費率完全一樣。
- 兩段期間的接縫（RC-H1 的截止日與 RC-H2 的起始日）若剛好相接，會標為「端點待決」，不自行判斷重疊與否（QA-4）。合成檢查 E01–E03 驗證這個例子。

## 9. 起運地比對（Q1）

輸入：起運國（必填）、起運地（可選）、目的國。候選：同起運國、同目的國的服務。

| 情況 | 結果 |
|---|---|
| 沒有起運國 | 請求無效 |
| 有起運地，剛好一個服務的 origin_city 與它完全相同 | 用這個服務 |
| 有起運地，兩個以上服務完全相同 | **待決：同分**（D13），不挑 |
| 有起運地，沒有相同城市，也沒有只填區域的服務 | 回退到國家層級服務（origin_city 與 origin_region 都空白）；剛好一個就用，兩個以上同分待決 |
| 有起運地，沒有相同城市，但有只填區域的服務（如廣東） | **待決：地理層級**。系統沒有「深圳屬於廣東」的資料，區域也不是已核准的回退層（QA-1） |
| 沒有起運地 | 只看國家層級服務；城市服務不適用 |

- 比對只用完全相同的值，不轉大小寫、不做包含或相似比對；港口名稱放在城市欄時不會被改判成城市。
- 這個規則只在「呼叫端給的候選集合」裡判斷。要不要跨承運商比較（例如 A 承運商有深圳報價時，是否就不看 B 承運商的中國國家報價）未定，列在 QA-1。
- 目的地端的城市／郵遞區號／倉庫條件：空白的意思與郵遞區間比較規則都未定，遇到就標待決（QA-3）。

## 10. 不採用的方案

| 方案 | 為什麼不採用 |
|---|---|
| 費用子表 `carrier_rate_fees` | 會成為第六張表；O02 定為五張，Owner 也再次確認維持五張 |
| 每筆費用加 `*_basis` 欄 | Q2 已確定燃油為百分比、報關／文件按票，不需要 basis 欄 |
| 在服務表加起運地類型欄（城市／區域／港口） | 新欄位需另外核准；先用唯讀盤點列出現有值交人工分類（QA-1） |
| 費率表保留 origin_city 作為計價條件 | 會讓「城市」同時出現在服務與費率兩層，與 O05 衝突（CH-1） |
| 把舊時效列複製到每個拆分後的城市服務 | Q4 不准無證據複製 |

## 11. 待決題（只列真正未定、會影響這五張表的）

見 REPORT.md 第 5 節，共 6 題，每題附具體例子。D4（舊 service_id 在三張子表是否同義）屬工程唯讀盤點，不問 Owner。

## 12. 遷移前需要的唯讀盤點（本輪未執行，需另准）

只要彙總數字，不匯出資料列。詳見 REPORT.md 第 6 節。

## 13. 本檔沒有做的事

- 沒有建表、沒有 SQL、沒有 RLS、沒有遷移、沒有種子資料。
- 沒有讀 Live、Sandbox、DB、GS 或任何資料列；型別、唯一性、外鍵現況都未核。
- 沒有修改路線、工作、採購、裝箱、稅務等其他房的設計。
