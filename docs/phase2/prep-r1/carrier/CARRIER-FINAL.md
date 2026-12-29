# CARRIER-FINAL：五張表、三層介面的最終設計候選

> 狀態：**DESIGN_CANDIDATE_FOR_OWNER_CODEX_REVIEW**。只是設計，不建表、不執行 SQL、不改 GS／DB／排程／權限。
> 本檔由 `tools/render.cjs` 從 `design/model.cjs` 與 `design/final.src.md` 產生；逐欄清單同時在 `TARGET-COLUMNS.csv`，104 個舊欄的逐欄去向在 `LEGACY-MAP.csv`。
> 依據：Owner 2026-12-29 決定（kickoff 包 OWNER-DECISIONS.md）、claude-2 封存包（MANIFEST `56ec5192…`）的 Carrier 段落與舊欄去向。歷史表頭**不等於目前 Live**，Live 表頭核對另需核准，本輪未執行。

## 1. 結論

- **五張實體表、三層介面不變**：承運商 → 服務 → 時效／每週班次／費率。沒有第六張費用表。
- 合計 **5 張表、96 欄**（claude-2 是 97 欄；差 1 欄，見第 3 節 CH-1）。其中 6 欄是服務表的新增建議，要等 D15 核准。
- 104 個舊欄全部有去向，未對應 0 欄。舊的 carrier_id、lead_time_id、service_schedule_id、rate_card_id **原值保留**；只有舊 service_id 在「同一個服務底下出現兩個以上起運城市」時才 1→n 拆分，拆分對照放在遷移對照檔，不另建執行期表。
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

| # | 欄位 | 型別（建議） | 可空 | 預設 | 單位／意義 | 鍵（候選） | 舊欄來源 | 欄位狀態 | 規則狀態 | 依據 | 待決 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `carrier_id` | text | NOT NULL |  | carrier identifier; legacy value preserved unchanged | PK | carriers.carrier_id | OWNER_DIRECTION | NONE | Owner: five tables / three UI levels (O02) |  |
| 2 | `carrier_code` | text | NULL |  |  | UNIQUE candidate only; scope open (D2) | carriers.carrier_code | OWNER_DIRECTION | OPEN | Owner: five tables / three UI levels (O02) | D2 |
| 3 | `company_name` | text | NULL |  | meaning open: legal/company name vs display (D1); never used for permissions |  | carriers.company_name | OWNER_DIRECTION | OPEN | Owner: five tables / three UI levels (O02) | D1 |
| 4 | `carrier_name` | text | NOT NULL (proposed) |  | carrier display name |  | carriers.carrier_name | OWNER_DIRECTION | PROPOSED | claude-2 candidate (inferred from column name) |  |
| 5 | `carrier_type` | text | NULL |  | value list not established |  | carriers.carrier_type | OWNER_DIRECTION | NONE | Owner: five tables / three UI levels (O02) |  |
| 6 | `contact_name` | text | NULL |  | contact person (personal data; read scope follows Q12, default deny) |  | carriers.contact_name | OWNER_DIRECTION | NONE | Owner: five tables / three UI levels (O02) |  |
| 7 | `contact_email` | text | NULL |  | contact email (personal data; default deny) |  | carriers.contact_email | OWNER_DIRECTION | NONE | Owner: five tables / three UI levels (O02) |  |
| 8 | `contact_phone` | text | NULL |  | contact phone kept as text (leading zeros / +country code preserved) |  | carriers.contact_phone | OWNER_DIRECTION | NONE | Owner: five tables / three UI levels (O02) |  |
| 9 | `address_line_1` | text | NULL |  | carrier office address line 1 |  | carriers.address_line_1 | OWNER_DIRECTION | NONE | Owner: five tables / three UI levels (O02) |  |
| 10 | `address_line_2` | text | NULL |  | carrier office address line 2 |  | carriers.address_line_2 | OWNER_DIRECTION | NONE | Owner: five tables / three UI levels (O02) |  |
| 11 | `city` | text | NULL |  | carrier office city; NOT a service origin |  | carriers.city | OWNER_DIRECTION | NONE | Owner: five tables / three UI levels (O02) |  |
| 12 | `state` | text | NULL |  | address state/province; NOT a status column |  | carriers.state | OWNER_DIRECTION | NONE | Owner: five tables / three UI levels (O02) |  |
| 13 | `country` | text | NULL |  | carrier office country; NOT a service origin |  | carriers.country | OWNER_DIRECTION | NONE | Owner: five tables / three UI levels (O02) |  |
| 14 | `postal_code` | text | NULL |  | office postal code kept as text (leading zeros preserved) |  | carriers.postal_code | OWNER_DIRECTION | NONE | Owner: five tables / three UI levels (O02) |  |
| 15 | `website` | text | NULL |  | carrier website |  | carriers.website | OWNER_DIRECTION | NONE | Owner: five tables / three UI levels (O02) |  |
| 16 | `tax_id` | text | NULL |  | carrier tax identifier (restricted read; Q12) |  | carriers.tax_id | OWNER_DIRECTION | NONE | Owner: five tables / three UI levels (O02) |  |
| 17 | `is_active` | boolean | NOT NULL (proposed) |  | carrier can be chosen for new work; legacy blank is not converted to false |  | carriers.is_active | OWNER_DIRECTION | PROPOSED | claude-2 candidate (inferred from column name) |  |
| 18 | `created_at` | timestamptz | NOT NULL (proposed) | now() (proposed, technical) | technical audit time |  | carriers.created_at | OWNER_DIRECTION | PROPOSED | claude-2 candidate (inferred from column name) |  |
| 19 | `updated_at` | timestamptz | NOT NULL (proposed) | now() (proposed, technical) | technical audit time |  | carriers.updated_at | OWNER_DIRECTION | PROPOSED | claude-2 candidate (inferred from column name) |  |

**舊欄去向**（舊 carriers 19 欄）：

| # | 舊欄 | 處理 | 去向 | ID 處理 | 依據 | 說明 |
|---|---|---|---|---|---|---|
| 1 | `carrier_id` | KEEP_SAME_NAME | carriers.carrier_id | LEGACY_ID_PRESERVED | Owner: five tables / three UI levels (O02) |  |
| 2 | `carrier_code` | KEEP_SAME_NAME | carriers.carrier_code |  | Owner: five tables / three UI levels (O02) |  |
| 3 | `company_name` | KEEP_SAME_NAME | carriers.company_name |  | Owner: five tables / three UI levels (O02) |  |
| 4 | `carrier_name` | KEEP_SAME_NAME | carriers.carrier_name |  | claude-2 candidate (inferred from column name) |  |
| 5 | `carrier_type` | KEEP_SAME_NAME | carriers.carrier_type |  | Owner: five tables / three UI levels (O02) |  |
| 6 | `contact_name` | KEEP_SAME_NAME | carriers.contact_name |  | Owner: five tables / three UI levels (O02) |  |
| 7 | `contact_email` | KEEP_SAME_NAME | carriers.contact_email |  | Owner: five tables / three UI levels (O02) |  |
| 8 | `contact_phone` | KEEP_SAME_NAME | carriers.contact_phone |  | Owner: five tables / three UI levels (O02) |  |
| 9 | `address_line_1` | KEEP_SAME_NAME | carriers.address_line_1 |  | Owner: five tables / three UI levels (O02) |  |
| 10 | `address_line_2` | KEEP_SAME_NAME | carriers.address_line_2 |  | Owner: five tables / three UI levels (O02) |  |
| 11 | `city` | KEEP_SAME_NAME | carriers.city |  | Owner: five tables / three UI levels (O02) |  |
| 12 | `state` | KEEP_SAME_NAME | carriers.state |  | Owner: five tables / three UI levels (O02) |  |
| 13 | `country` | KEEP_SAME_NAME | carriers.country |  | Owner: five tables / three UI levels (O02) |  |
| 14 | `postal_code` | KEEP_SAME_NAME | carriers.postal_code |  | Owner: five tables / three UI levels (O02) |  |
| 15 | `website` | KEEP_SAME_NAME | carriers.website |  | Owner: five tables / three UI levels (O02) |  |
| 16 | `tax_id` | KEEP_SAME_NAME | carriers.tax_id |  | Owner: five tables / three UI levels (O02) |  |
| 17 | `is_active` | KEEP_SAME_NAME | carriers.is_active |  | claude-2 candidate (inferred from column name) |  |
| 18 | `created_at` | KEEP_SAME_NAME | carriers.created_at |  | claude-2 candidate (inferred from column name) |  |
| 19 | `updated_at` | KEEP_SAME_NAME | carriers.updated_at |  | claude-2 candidate (inferred from column name) |  |

### 5.2 carrier_services（介面第 2 層，新增的第五張表）

- 一列代表：一個服務。起運城市不同就是不同服務；`origin_city` 空白＝國家層級服務。
- 主鍵 `service_id`；外鍵 `carrier_id → carriers`（RESTRICT）。
- 服務身分候選：carrier_id＋origin_country＋origin_region＋origin_city＋destination_country＋destination_region＋shipping_method＋last_mile_delivery。**不加硬性 UNIQUE**；有空白值時一般 UNIQUE 不會擋重複（Postgres 需 NULLS NOT DISTINCT 才擋），重複由唯讀盤點列出、人工處理。
- 6 個 D15 欄位只是建議，沒有核准前不加約束、不設預設。

| # | 欄位 | 型別（建議） | 可空 | 預設 | 單位／意義 | 鍵（候選） | 舊欄來源 | 欄位狀態 | 規則狀態 | 依據 | 待決 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `service_id` | text | NOT NULL |  | legacy service_id preserved when the legacy service has one origin-city group; split legacy services get new ids, 1->n recorded in the migration crosswalk (not a runtime table) | PK | carrier_lead_times.service_id<br>carrier_service_schedules.service_id<br>carrier_rate_cards.service_id | OWNER_DIRECTION | CONFIRMED | Owner: different origin cities are different services (O05) | new-id format (engineering) |
| 2 | `carrier_id` | text | NOT NULL |  | owning carrier; moved here from three child tables, only when all child rows agree | FK -> carriers (RESTRICT); index | carrier_lead_times.carrier_id<br>carrier_service_schedules.carrier_id<br>carrier_rate_cards.carrier_id | OWNER_DIRECTION | NONE | Owner: five tables / three UI levels (O02) |  |
| 3 | `service_name` | text | NULL |  | display name for the service |  |  | PENDING_D15 | OPEN | D15 (not approved) | D15 |
| 4 | `origin_country` | text | NOT NULL |  | origin country is mandatory; code system (ISO 3166 or free text) not verified, stored as given | identity part; index with destination_country + shipping_method | carrier_lead_times.origin_country<br>carrier_service_schedules.origin_country<br>carrier_rate_cards.origin_country | OWNER_DIRECTION | CONFIRMED | Owner Q1: origin country required, origin place optional, specific-then-country fallback |  |
| 5 | `origin_region` | text | NULL |  | region/province level (e.g. Guangdong); a different geographic level from city, never equated with a city; whether region is a fallback tier is open | identity part | carrier_lead_times.origin_region<br>carrier_service_schedules.origin_region | OWNER_DIRECTION | OPEN | Owner Q1: origin country required, origin place optional, specific-then-country fallback | QA-1 |
| 6 | `origin_city` | text | NULL |  | optional origin place; NULL = country-level service used as fallback; exact value match only, no substring/fuzzy merge; port values are not reclassified | identity part (O05) | carrier_service_schedules.origin_city<br>carrier_rate_cards.origin_city | OWNER_DIRECTION | CONFIRMED | Owner Q1: origin country required, origin place optional, specific-then-country fallback + Owner: different origin cities are different services (O05) | QA-1 (place level / port) |
| 7 | `destination_country` | text | NOT NULL (proposed) |  | destination country of the country/country quote level | identity part; index | carrier_lead_times.destination_country<br>carrier_service_schedules.destination_country<br>carrier_rate_cards.destination_country | OWNER_DIRECTION | PROPOSED | Owner Q1: origin country required, origin place optional, specific-then-country fallback |  |
| 8 | `destination_region` | text | NULL |  | destination region | identity part | carrier_lead_times.destination_region<br>carrier_service_schedules.destination_region | OWNER_DIRECTION | NONE | Owner: five tables / three UI levels (O02) |  |
| 9 | `shipping_method` | text | NOT NULL (proposed) |  | method token stored as-is (never translated before matching) | identity part; index | carrier_lead_times.shipping_method<br>carrier_service_schedules.shipping_method<br>carrier_rate_cards.shipping_method | OWNER_DIRECTION | PROPOSED | claude-2 candidate (inferred from column name) |  |
| 10 | `last_mile_delivery` | text | NULL |  | value type (text or yes/no) open | identity part | carrier_lead_times.last_mile_delivery<br>carrier_service_schedules.last_mile_delivery<br>carrier_rate_cards.last_mile_delivery | OWNER_DIRECTION | OPEN | Owner: five tables / three UI levels (O02) | D7 |
| 11 | `schedule_required` | boolean | NULL |  | service needs a weekly slot; NULL = unknown, never read as false |  | carrier_lead_times.schedule_required | OWNER_DIRECTION | PROPOSED | P-C1 (claude-1 proposal) |  |
| 12 | `default_schedule_timezone` | text | NULL |  | IANA zone used only when a slot has no schedule_timezone |  |  | PENDING_D15 | OPEN | D15 (not approved) | D15 |
| 13 | `is_active` | boolean | NOT NULL (if approved) |  | service can be chosen for new work |  |  | PENDING_D15 | OPEN | D15 (not approved) | D15 |
| 14 | `note` | text | NULL |  | free note |  |  | PENDING_D15 | OPEN | D15 (not approved) | D15 |
| 15 | `created_at` | timestamptz | NOT NULL (if approved) | now() (if approved) | technical audit time |  |  | PENDING_D15 | OPEN | D15 (not approved) | D15 |
| 16 | `updated_at` | timestamptz | NOT NULL (if approved) | now() (if approved) | technical audit time |  |  | PENDING_D15 | OPEN | D15 (not approved) | D15 |

服務表沒有自己的舊表；欄位來源見 5.3–5.5 的「移入服務」列。

### 5.3 carrier_service_lead_times（介面第 3 層：時效）

- 一列代表：一個服務在一段生效期間的一組時效。不連班次。
- 主鍵 `lead_time_id`（舊值保留）；外鍵 `service_id → carrier_services`。
- 天數口徑：起訖兩天都算（Q3）。例：週一出發、週三到，記為 3 天。空白＝未知，0＝明確為 0 天。舊值不重算。

| # | 欄位 | 型別（建議） | 可空 | 預設 | 單位／意義 | 鍵（候選） | 舊欄來源 | 欄位狀態 | 規則狀態 | 依據 | 待決 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `lead_time_id` | text | NOT NULL |  | legacy value preserved unchanged | PK | carrier_lead_times.lead_time_id | OWNER_DIRECTION | NONE | Owner: five tables / three UI levels (O02) |  |
| 2 | `service_id` | text | NOT NULL |  | owning service; route facts inherited from it; rows of a split legacy service are held for users, not cloned | FK -> carrier_services (RESTRICT); index | carrier_lead_times.service_id | OWNER_DIRECTION | CONFIRMED | Owner Q4: different origin cities may have different lead times; users maintain services |  |
| 3 | `lead_time_basis` | text | NULL |  | start event (cutoff / departure / other) not defined |  | carrier_lead_times.lead_time_basis | OWNER_DIRECTION | OPEN | Owner: five tables / three UI levels (O02) | D6 |
| 4 | `min_days` | numeric | NULL |  | days, counting both the start day and the end day (Q3); NULL = unknown, 0 = explicit zero; calendar/working days per calendar_type (open) | CHECK >= 0 (proposed) | carrier_lead_times.min_days | OWNER_DIRECTION | CONFIRMED | Owner Q3: lead-time start and end days are counted | D6; calendar semantics open |
| 5 | `max_days` | numeric | NULL |  | days, inclusive counting (Q3); NULL = unknown | CHECK >= 0, >= min_days (proposed) | carrier_lead_times.max_days | OWNER_DIRECTION | CONFIRMED | Owner Q3: lead-time start and end days are counted |  |
| 6 | `avg_days` | numeric | NULL |  | days, inclusive counting (Q3); NULL = unknown; never computed from min/max | CHECK between min/max (proposed) | carrier_lead_times.avg_days | OWNER_DIRECTION | CONFIRMED | Owner Q3: lead-time start and end days are counted |  |
| 7 | `calendar_type` | text | NULL |  | calendar vs working days; value list and holiday source not established |  | carrier_lead_times.calendar_type | OWNER_DIRECTION | OPEN | Owner: five tables / three UI levels (O02) | D6 / Q3 remainder |
| 8 | `effective_from` | date | NULL |  | start of validity; endpoint inclusion not decided |  | carrier_lead_times.effective_from | OWNER_DIRECTION | OPEN | Owner: five tables / three UI levels (O02) | Q3 remainder |
| 9 | `effective_to` | date | NULL |  | end of validity; NULL meaning (open-ended vs unknown) and endpoint inclusion not decided |  | carrier_lead_times.effective_to | OWNER_DIRECTION | OPEN | Owner: five tables / three UI levels (O02) | Q3 remainder |
| 10 | `is_active` | boolean | NOT NULL (proposed) |  | row in use |  | carrier_lead_times.is_active | OWNER_DIRECTION | PROPOSED | claude-2 candidate (inferred from column name) |  |
| 11 | `source_type` | text | NULL |  | where the lead time came from; values not established |  | carrier_lead_times.source_type | OWNER_DIRECTION | NONE | Owner: five tables / three UI levels (O02) |  |
| 12 | `note` | text | NULL |  | free note |  | carrier_lead_times.note | OWNER_DIRECTION | NONE | Owner: five tables / three UI levels (O02) |  |
| 13 | `created_at` | timestamptz | NOT NULL (proposed) | now() (proposed, technical) | technical audit time |  | carrier_lead_times.created_at | OWNER_DIRECTION | PROPOSED | claude-2 candidate (inferred from column name) |  |
| 14 | `updated_at` | timestamptz | NOT NULL (proposed) | now() (proposed, technical) | technical audit time |  | carrier_lead_times.updated_at | OWNER_DIRECTION | PROPOSED | claude-2 candidate (inferred from column name) |  |

**舊欄去向**（舊 carrier_lead_times 22 欄）：

| # | 舊欄 | 處理 | 去向 | ID 處理 | 依據 | 說明 |
|---|---|---|---|---|---|---|
| 1 | `lead_time_id` | KEEP_SAME_NAME | carrier_service_lead_times.lead_time_id | LEGACY_ID_PRESERVED | Owner: five tables / three UI levels (O02) |  |
| 2 | `carrier_id` | MOVE_TO_SERVICE_INHERIT | carrier_services.carrier_id |  | O02 | moved only when every child row of the service agrees; a disagreement is held as a conflict, nothing is overwritten |
| 3 | `origin_country` | MOVE_TO_SERVICE_INHERIT | carrier_services.origin_country |  | O02 | moved only when every child row of the service agrees; a disagreement is held as a conflict, nothing is overwritten |
| 4 | `origin_region` | MOVE_TO_SERVICE_INHERIT | carrier_services.origin_region |  | O02 | moved only when every child row of the service agrees; a disagreement is held as a conflict, nothing is overwritten |
| 5 | `destination_country` | MOVE_TO_SERVICE_INHERIT | carrier_services.destination_country |  | O02 | moved only when every child row of the service agrees; a disagreement is held as a conflict, nothing is overwritten |
| 6 | `destination_region` | MOVE_TO_SERVICE_INHERIT | carrier_services.destination_region |  | O02 | moved only when every child row of the service agrees; a disagreement is held as a conflict, nothing is overwritten |
| 7 | `shipping_method` | MOVE_TO_SERVICE_INHERIT | carrier_services.shipping_method |  | O02 | moved only when every child row of the service agrees; a disagreement is held as a conflict, nothing is overwritten |
| 8 | `last_mile_delivery` | MOVE_TO_SERVICE_INHERIT | carrier_services.last_mile_delivery |  | O02 | moved only when every child row of the service agrees; a disagreement is held as a conflict, nothing is overwritten |
| 9 | `lead_time_basis` | KEEP_SAME_NAME | carrier_service_lead_times.lead_time_basis |  | Owner: five tables / three UI levels (O02) |  |
| 10 | `min_days` | KEEP_SAME_NAME | carrier_service_lead_times.min_days |  | Owner Q3: lead-time start and end days are counted |  |
| 11 | `max_days` | KEEP_SAME_NAME | carrier_service_lead_times.max_days |  | Owner Q3: lead-time start and end days are counted |  |
| 12 | `avg_days` | KEEP_SAME_NAME | carrier_service_lead_times.avg_days |  | Owner Q3: lead-time start and end days are counted |  |
| 13 | `calendar_type` | KEEP_SAME_NAME | carrier_service_lead_times.calendar_type |  | Owner: five tables / three UI levels (O02) |  |
| 14 | `schedule_required` | MOVE_TO_SERVICE_INHERIT | carrier_services.schedule_required |  | P-C1 | moved only when every child row of the service agrees; a disagreement is held as a conflict, nothing is overwritten |
| 15 | `effective_from` | KEEP_SAME_NAME | carrier_service_lead_times.effective_from |  | Owner: five tables / three UI levels (O02) |  |
| 16 | `effective_to` | KEEP_SAME_NAME | carrier_service_lead_times.effective_to |  | Owner: five tables / three UI levels (O02) |  |
| 17 | `is_active` | KEEP_SAME_NAME | carrier_service_lead_times.is_active |  | claude-2 candidate (inferred from column name) |  |
| 18 | `source_type` | KEEP_SAME_NAME | carrier_service_lead_times.source_type |  | Owner: five tables / three UI levels (O02) |  |
| 19 | `note` | KEEP_SAME_NAME | carrier_service_lead_times.note |  | Owner: five tables / three UI levels (O02) |  |
| 20 | `created_at` | KEEP_SAME_NAME | carrier_service_lead_times.created_at |  | claude-2 candidate (inferred from column name) |  |
| 21 | `updated_at` | KEEP_SAME_NAME | carrier_service_lead_times.updated_at |  | claude-2 candidate (inferred from column name) |  |
| 22 | `service_id` | KEY_TO_SERVICE | carrier_service_lead_times.service_id (FK) + carrier_services.service_id (PK source) | PRESERVED_OR_1_TO_N (split only when the legacy service has more than one origin-city group) | O05 + Q4 | child row keeps its own PK; only service_id changes when the legacy service is split |

### 5.4 carrier_service_slots（介面第 3 層：每週班次）

- 一列代表：一個服務每週一個固定星期的截貨／出發班次。可多筆。沒有「每 N 小時」的表示法。
- 主鍵 `service_schedule_id`（舊值與實體欄名保留）；外鍵 `service_id → carrier_services`。
- 星期欄保留原始數字。編號規則（1–7 從週一，或 0–6 從週日）未定前，不加 CHECK、不轉成星期名稱。

| # | 欄位 | 型別（建議） | 可空 | 預設 | 單位／意義 | 鍵（候選） | 舊欄來源 | 欄位狀態 | 規則狀態 | 依據 | 待決 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `service_schedule_id` | text | NOT NULL |  | legacy value preserved unchanged (physical name kept) | PK | carrier_service_schedules.service_schedule_id | OWNER_DIRECTION | NONE | Owner: five tables / three UI levels (O02) |  |
| 2 | `service_id` | text | NOT NULL |  | owning service; route facts inherited from it | FK -> carrier_services (RESTRICT); index | carrier_service_schedules.service_id | OWNER_DIRECTION | CONFIRMED | Owner: all current slots of a service share lead time and rates (O04) |  |
| 3 | `schedule_name` | text | NULL |  | display label of the slot |  | carrier_service_schedules.schedule_name | OWNER_DIRECTION | NONE | Owner: five tables / three UI levels (O02) |  |
| 4 | `cargo_cutoff_weekday` | smallint | NULL |  | fixed weekday of cargo cutoff; numeric encoding (ISO 1-7 vs 0-6) not decided, raw value kept, no CHECK applied |  | carrier_service_schedules.cargo_cutoff_weekday | OWNER_DIRECTION | OPEN | Owner: fixed weekly slots (O03, reaffirmed 2026-12-29 decisions) | Q3 remainder (weekday encoding) |
| 5 | `cargo_cutoff_time` | time | NULL |  | local cutoff time in the slot time zone |  | carrier_service_schedules.cargo_cutoff_time | OWNER_DIRECTION | NONE | Owner: five tables / three UI levels (O02) |  |
| 6 | `scheduled_departure_weekday` | smallint | NULL |  | fixed departure weekday; same encoding question |  | carrier_service_schedules.scheduled_departure_weekday | OWNER_DIRECTION | OPEN | Owner: fixed weekly slots (O03, reaffirmed 2026-12-29 decisions) | Q3 remainder (weekday encoding) |
| 7 | `departure_week_offset` | smallint | NULL |  | weeks between cutoff and departure; meaning not decided |  | carrier_service_schedules.departure_week_offset | OWNER_DIRECTION | OPEN | Owner: five tables / three UI levels (O02) | Q3 remainder |
| 8 | `departure_type` | text | NULL |  | values not established |  | carrier_service_schedules.departure_type | OWNER_DIRECTION | NONE | Owner: five tables / three UI levels (O02) |  |
| 9 | `schedule_timezone` | text | NULL |  | IANA zone of the slot; NULL = unknown (falls back to service default only if D15 approved); DST handling open |  | carrier_service_schedules.schedule_timezone | OWNER_DIRECTION | OPEN | Owner: five tables / three UI levels (O02) | Q3 remainder (DST); D15 |
| 10 | `effective_from` | date | NULL |  | start of validity; endpoint inclusion not decided |  | carrier_service_schedules.effective_from | OWNER_DIRECTION | OPEN | Owner: five tables / three UI levels (O02) | Q3 remainder |
| 11 | `effective_to` | date | NULL |  | end of validity; NULL meaning not decided |  | carrier_service_schedules.effective_to | OWNER_DIRECTION | OPEN | Owner: five tables / three UI levels (O02) | Q3 remainder |
| 12 | `is_active` | boolean | NOT NULL (proposed) |  | slot in use |  | carrier_service_schedules.is_active | OWNER_DIRECTION | PROPOSED | claude-2 candidate (inferred from column name) |  |
| 13 | `note` | text | NULL |  | free note |  | carrier_service_schedules.note | OWNER_DIRECTION | NONE | Owner: five tables / three UI levels (O02) |  |
| 14 | `created_at` | timestamptz | NOT NULL (proposed) | now() (proposed, technical) | technical audit time |  | carrier_service_schedules.created_at | OWNER_DIRECTION | PROPOSED | claude-2 candidate (inferred from column name) |  |
| 15 | `updated_at` | timestamptz | NOT NULL (proposed) | now() (proposed, technical) | technical audit time |  | carrier_service_schedules.updated_at | OWNER_DIRECTION | PROPOSED | claude-2 candidate (inferred from column name) |  |

**舊欄去向**（舊 carrier_service_schedules 23 欄）：

| # | 舊欄 | 處理 | 去向 | ID 處理 | 依據 | 說明 |
|---|---|---|---|---|---|---|
| 1 | `service_schedule_id` | KEEP_SAME_NAME | carrier_service_slots.service_schedule_id | LEGACY_ID_PRESERVED | Owner: five tables / three UI levels (O02) |  |
| 2 | `carrier_id` | MOVE_TO_SERVICE_INHERIT | carrier_services.carrier_id |  | O02 | moved only when every child row of the service agrees; a disagreement is held as a conflict, nothing is overwritten |
| 3 | `origin_country` | MOVE_TO_SERVICE_INHERIT | carrier_services.origin_country |  | O02 | moved only when every child row of the service agrees; a disagreement is held as a conflict, nothing is overwritten |
| 4 | `origin_region` | MOVE_TO_SERVICE_INHERIT | carrier_services.origin_region |  | O02 | moved only when every child row of the service agrees; a disagreement is held as a conflict, nothing is overwritten |
| 5 | `origin_city` | MOVE_TO_SERVICE_INHERIT | carrier_services.origin_city |  | O05 + Q1 | moved only when every child row of the service agrees; a disagreement is held as a conflict, nothing is overwritten |
| 6 | `destination_country` | MOVE_TO_SERVICE_INHERIT | carrier_services.destination_country |  | O02 | moved only when every child row of the service agrees; a disagreement is held as a conflict, nothing is overwritten |
| 7 | `destination_region` | MOVE_TO_SERVICE_INHERIT | carrier_services.destination_region |  | O02 | moved only when every child row of the service agrees; a disagreement is held as a conflict, nothing is overwritten |
| 8 | `shipping_method` | MOVE_TO_SERVICE_INHERIT | carrier_services.shipping_method |  | O02 | moved only when every child row of the service agrees; a disagreement is held as a conflict, nothing is overwritten |
| 9 | `last_mile_delivery` | MOVE_TO_SERVICE_INHERIT | carrier_services.last_mile_delivery |  | O02 | moved only when every child row of the service agrees; a disagreement is held as a conflict, nothing is overwritten |
| 10 | `schedule_name` | KEEP_SAME_NAME | carrier_service_slots.schedule_name |  | Owner: five tables / three UI levels (O02) |  |
| 11 | `cargo_cutoff_weekday` | KEEP_SAME_NAME | carrier_service_slots.cargo_cutoff_weekday |  | Owner: fixed weekly slots (O03, reaffirmed 2026-12-29 decisions) |  |
| 12 | `cargo_cutoff_time` | KEEP_SAME_NAME | carrier_service_slots.cargo_cutoff_time |  | Owner: five tables / three UI levels (O02) |  |
| 13 | `scheduled_departure_weekday` | KEEP_SAME_NAME | carrier_service_slots.scheduled_departure_weekday |  | Owner: fixed weekly slots (O03, reaffirmed 2026-12-29 decisions) |  |
| 14 | `departure_week_offset` | KEEP_SAME_NAME | carrier_service_slots.departure_week_offset |  | Owner: five tables / three UI levels (O02) |  |
| 15 | `departure_type` | KEEP_SAME_NAME | carrier_service_slots.departure_type |  | Owner: five tables / three UI levels (O02) |  |
| 16 | `schedule_timezone` | KEEP_SAME_NAME | carrier_service_slots.schedule_timezone |  | Owner: five tables / three UI levels (O02) |  |
| 17 | `effective_from` | KEEP_SAME_NAME | carrier_service_slots.effective_from |  | Owner: five tables / three UI levels (O02) |  |
| 18 | `effective_to` | KEEP_SAME_NAME | carrier_service_slots.effective_to |  | Owner: five tables / three UI levels (O02) |  |
| 19 | `is_active` | KEEP_SAME_NAME | carrier_service_slots.is_active |  | claude-2 candidate (inferred from column name) |  |
| 20 | `note` | KEEP_SAME_NAME | carrier_service_slots.note |  | Owner: five tables / three UI levels (O02) |  |
| 21 | `created_at` | KEEP_SAME_NAME | carrier_service_slots.created_at |  | claude-2 candidate (inferred from column name) |  |
| 22 | `updated_at` | KEEP_SAME_NAME | carrier_service_slots.updated_at |  | claude-2 candidate (inferred from column name) |  |
| 23 | `service_id` | KEY_TO_SERVICE | carrier_service_slots.service_id (FK) + carrier_services.service_id (PK source) | PRESERVED_OR_1_TO_N (split only when the legacy service has more than one origin-city group) | O05 + Q4 | child row keeps its own PK; only service_id changes when the legacy service is split |

### 5.5 carrier_rate_cards（介面第 3 層：費率）

- 一列代表：一個服務在一組計價條件與一段生效期間下的一筆價格。只連 service_id。
- 主鍵 `rate_card_id`（舊值保留，出貨可能參照）；外鍵 `service_id → carrier_services`；`destination_warehouse_id` 指向倉庫主檔為候選（倉庫表身分未核）。
- 計價條件欄：destination_city、destination_postal_code_start／end、destination_warehouse_id、charge_type、charge_unit、weight_tier（＋unit）、transit_type、battery_type、customs_type、import_duty_treatment、pricing_rule，再加生效期間。
- 幣別：五張表裡唯一的幣別欄是 `currency`，unit_rate、min_charge、customs_fee、doc_fee 都以它計；fuel_surcharge 是百分比，沒有幣別。

| # | 欄位 | 型別（建議） | 可空 | 預設 | 單位／意義 | 鍵（候選） | 舊欄來源 | 欄位狀態 | 規則狀態 | 依據 | 待決 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `rate_card_id` | text | NOT NULL |  | legacy value preserved unchanged (shipments may reference it) | PK | carrier_rate_cards.rate_card_id | OWNER_DIRECTION | NONE | Owner: five tables / three UI levels (O02) |  |
| 2 | `service_id` | text | NOT NULL |  | owning service; carrier, origin country/place, destination country, method, last mile are inherited from it | FK -> carrier_services (RESTRICT); index | carrier_rate_cards.service_id | OWNER_DIRECTION | CONFIRMED | Owner: all current slots of a service share lead time and rates (O04) + Owner: different origin cities are different services (O05) |  |
| 3 | `destination_city` | text | NULL |  | destination city condition; blank meaning (any vs not filled) open | pricing condition | carrier_rate_cards.destination_city | OWNER_DIRECTION | OPEN | Owner: five tables / three UI levels (O02) | QA-3 (destination blanks) |
| 4 | `destination_postal_code_start` | text | NULL |  | postal range start; TEXT, leading zeros preserved, never cast to number; range comparison rule open | pricing condition | carrier_rate_cards.destination_postal_code_start | OWNER_DIRECTION | OPEN | Owner: five tables / three UI levels (O02) | D12; QA-3 |
| 5 | `destination_postal_code_end` | text | NULL |  | postal range end; TEXT; comparison rule open | pricing condition | carrier_rate_cards.destination_postal_code_end | OWNER_DIRECTION | OPEN | Owner: five tables / three UI levels (O02) | D12; QA-3 |
| 6 | `destination_warehouse_id` | text | NULL |  | destination warehouse condition; blank meaning open | pricing condition; FK candidate | carrier_rate_cards.destination_warehouse_id | OWNER_DIRECTION | OPEN | Owner: five tables / three UI levels (O02) | QA-3 |
| 7 | `charge_type` | text | NULL |  | what is charged (values not established) | pricing condition | carrier_rate_cards.charge_type | OWNER_DIRECTION | NONE | Owner: five tables / three UI levels (O02) |  |
| 8 | `charge_unit` | text | NULL |  | unit of unit_rate (kg / cbm / box ...; values not established) | pricing condition | carrier_rate_cards.charge_unit | OWNER_DIRECTION | NONE | Owner: five tables / three UI levels (O02) |  |
| 9 | `dim_divisor` | numeric | NULL |  | volumetric divisor; NULL = not applicable/unknown | CHECK > 0 (proposed) | carrier_rate_cards.dim_divisor | OWNER_DIRECTION | PROPOSED | claude-2 candidate (documented meaning) |  |
| 10 | `min_box_weight` | numeric | NULL |  | minimum chargeable weight per box, unit in min_box_weight_unit | CHECK >= 0 (proposed) | carrier_rate_cards.min_box_weight | OWNER_DIRECTION | PROPOSED | claude-2 candidate (inferred from column name) |  |
| 11 | `min_box_weight_unit` | text | NULL |  | unit of min_box_weight |  | carrier_rate_cards.min_box_weight_unit | OWNER_DIRECTION | NONE | Owner: five tables / three UI levels (O02) |  |
| 12 | `weight_tier` | text | NULL |  | tier text as quoted; interval interpretation open, not parsed | pricing condition | carrier_rate_cards.weight_tier | OWNER_DIRECTION | OPEN | Owner: five tables / three UI levels (O02) | tier interval rule (with QA-3 data profile) |
| 13 | `weight_tier_unit` | text | NULL |  | unit of weight_tier | pricing condition | carrier_rate_cards.weight_tier_unit | OWNER_DIRECTION | NONE | Owner: five tables / three UI levels (O02) |  |
| 14 | `currency` | text | NULL on legacy; USD for new rows | 'USD' for NEW rows only (Owner default); legacy blanks are not auto-filled | currency of unit_rate, min_charge, customs_fee and doc_fee (the only currency column in five tables) | CHECK 3-letter code (proposed) | carrier_rate_cards.currency | OWNER_DIRECTION | CONFIRMED | Owner Q2: default USD; fuel is a percent; customs/document per shipment(ticket) | QA-2 (fees in another currency) |
| 15 | `unit_rate` | numeric | NULL |  | price per charge_unit; NULL = unknown, 0 = explicit free | CHECK >= 0 (proposed) | carrier_rate_cards.unit_rate | OWNER_DIRECTION | NONE | Owner: five tables / three UI levels (O02) |  |
| 16 | `min_charge` | numeric | NULL |  | minimum charge in currency; NULL = unknown | CHECK >= 0 (proposed) | carrier_rate_cards.min_charge | OWNER_DIRECTION | NONE | Owner: five tables / three UI levels (O02) |  |
| 17 | `fuel_surcharge` | numeric | NULL |  | PERCENT surcharge (confirmed); storage scale (8 vs 0.08) and base (freight subtotal vs subtotal incl. other fees) open; NULL = unknown, 0 = explicit none; quote engine must not use it until QA-2 |  | carrier_rate_cards.fuel_surcharge | OWNER_DIRECTION | CONFIRMED | Owner Q2: default USD; fuel is a percent; customs/document per shipment(ticket) | QA-2 (scale, base) |
| 18 | `customs_fee` | numeric | NULL |  | amount PER SHIPMENT/TICKET (confirmed) in currency; what one ticket is (shipment / declaration / bill) open; NULL = unknown, 0 = explicit none |  | carrier_rate_cards.customs_fee | OWNER_DIRECTION | CONFIRMED | Owner Q2: default USD; fuel is a percent; customs/document per shipment(ticket) | QA-2 (ticket identity) |
| 19 | `doc_fee` | numeric | NULL |  | amount PER SHIPMENT/TICKET (confirmed) in currency; ticket identity open; NULL = unknown, 0 = explicit none |  | carrier_rate_cards.doc_fee | OWNER_DIRECTION | CONFIRMED | Owner Q2: default USD; fuel is a percent; customs/document per shipment(ticket) | QA-2 (ticket identity) |
| 20 | `transit_type` | text | NULL |  | transit type condition; also appears on route templates (E7, Room B) | pricing condition | carrier_rate_cards.transit_type | OWNER_DIRECTION | NONE | Owner: five tables / three UI levels (O02) |  |
| 21 | `battery_type` | text | NULL |  | battery category condition | pricing condition | carrier_rate_cards.battery_type | OWNER_DIRECTION | NONE | Owner: five tables / three UI levels (O02) |  |
| 22 | `customs_type` | text | NULL |  | customs category condition (E7) | pricing condition | carrier_rate_cards.customs_type | OWNER_DIRECTION | NONE | Owner: five tables / three UI levels (O02) |  |
| 23 | `import_duty_treatment` | text | NULL |  | duty treatment condition (e.g. who pays); not a tax rate | pricing condition | carrier_rate_cards.import_duty_treatment | OWNER_DIRECTION | NONE | Owner: five tables / three UI levels (O02) |  |
| 24 | `effective_from` | date | NULL |  | start of validity; endpoint inclusion not decided; overlaps are reported, never auto-resolved |  | carrier_rate_cards.effective_from | OWNER_DIRECTION | OPEN | Owner: five tables / three UI levels (O02) | Q3 remainder; D13 |
| 25 | `effective_to` | date | NULL |  | end of validity; NULL meaning not decided |  | carrier_rate_cards.effective_to | OWNER_DIRECTION | OPEN | Owner: five tables / three UI levels (O02) | Q3 remainder |
| 26 | `status` | text | NULL |  | value list not established (E1) |  | carrier_rate_cards.status | OWNER_DIRECTION | OPEN | Owner: five tables / three UI levels (O02) | E1 |
| 27 | `note` | text | NULL |  | free note |  | carrier_rate_cards.note | OWNER_DIRECTION | NONE | Owner: five tables / three UI levels (O02) |  |
| 28 | `source_file_name` | text | NULL |  | quote file name the row came from |  | carrier_rate_cards.source_file_name | OWNER_DIRECTION | NONE | Owner: five tables / three UI levels (O02) |  |
| 29 | `import_batch_id` | text | NULL |  | import batch reference |  | carrier_rate_cards.import_batch_id | OWNER_DIRECTION | NONE | Owner: five tables / three UI levels (O02) |  |
| 30 | `created_at` | timestamptz | NOT NULL (proposed) | now() (proposed, technical) | technical audit time |  | carrier_rate_cards.created_at | OWNER_DIRECTION | PROPOSED | claude-2 candidate (inferred from column name) |  |
| 31 | `updated_at` | timestamptz | NOT NULL (proposed) | now() (proposed, technical) | technical audit time |  | carrier_rate_cards.updated_at | OWNER_DIRECTION | PROPOSED | claude-2 candidate (inferred from column name) |  |
| 32 | `pricing_rule` | text | NULL |  | pricing rule text as quoted; not parsed; precedence open | pricing condition | carrier_rate_cards.pricing_rule | OWNER_DIRECTION | OPEN | Owner: five tables / three UI levels (O02) | D13 |

**舊欄去向**（舊 carrier_rate_cards 40 欄）：

| # | 舊欄 | 處理 | 去向 | ID 處理 | 依據 | 說明 |
|---|---|---|---|---|---|---|
| 1 | `rate_card_id` | KEEP_SAME_NAME | carrier_rate_cards.rate_card_id | LEGACY_ID_PRESERVED | Owner: five tables / three UI levels (O02) |  |
| 2 | `carrier_id` | MOVE_TO_SERVICE_INHERIT | carrier_services.carrier_id |  | O02 | moved only when every child row of the service agrees; a disagreement is held as a conflict, nothing is overwritten |
| 3 | `origin_country` | MOVE_TO_SERVICE_INHERIT | carrier_services.origin_country |  | O02 | moved only when every child row of the service agrees; a disagreement is held as a conflict, nothing is overwritten |
| 4 | `origin_city` | MOVE_TO_SERVICE_INHERIT | carrier_services.origin_city |  | O05 + Q1 | blank origin_city = country-level quote (Q1); a value must equal the owning service city, otherwise the row is held for review |
| 5 | `destination_country` | MOVE_TO_SERVICE_INHERIT | carrier_services.destination_country |  | O02 | moved only when every child row of the service agrees; a disagreement is held as a conflict, nothing is overwritten |
| 6 | `destination_city` | KEEP_SAME_NAME | carrier_rate_cards.destination_city |  | Owner: five tables / three UI levels (O02) |  |
| 7 | `destination_postal_code_start` | KEEP_SAME_NAME | carrier_rate_cards.destination_postal_code_start |  | Owner: five tables / three UI levels (O02) |  |
| 8 | `destination_postal_code_end` | KEEP_SAME_NAME | carrier_rate_cards.destination_postal_code_end |  | Owner: five tables / three UI levels (O02) |  |
| 9 | `destination_warehouse_id` | KEEP_SAME_NAME | carrier_rate_cards.destination_warehouse_id |  | Owner: five tables / three UI levels (O02) |  |
| 10 | `shipping_method` | MOVE_TO_SERVICE_INHERIT | carrier_services.shipping_method |  | O02 | moved only when every child row of the service agrees; a disagreement is held as a conflict, nothing is overwritten |
| 11 | `last_mile_delivery` | MOVE_TO_SERVICE_INHERIT | carrier_services.last_mile_delivery |  | O02 | moved only when every child row of the service agrees; a disagreement is held as a conflict, nothing is overwritten |
| 12 | `shipping_method_label` | DERIVE_DISPLAY | display dictionary for shipping_method (location to be decided by engineering; not a new Carrier table) |  | P-C2 | retire only after the dictionary reproduces every legacy label; until then the legacy column stays in the legacy table |
| 13 | `charge_type` | KEEP_SAME_NAME | carrier_rate_cards.charge_type |  | Owner: five tables / three UI levels (O02) |  |
| 14 | `charge_unit` | KEEP_SAME_NAME | carrier_rate_cards.charge_unit |  | Owner: five tables / three UI levels (O02) |  |
| 15 | `dim_divisor` | KEEP_SAME_NAME | carrier_rate_cards.dim_divisor |  | claude-2 candidate (documented meaning) |  |
| 16 | `min_box_weight` | KEEP_SAME_NAME | carrier_rate_cards.min_box_weight |  | claude-2 candidate (inferred from column name) |  |
| 17 | `min_box_weight_unit` | KEEP_SAME_NAME | carrier_rate_cards.min_box_weight_unit |  | Owner: five tables / three UI levels (O02) |  |
| 18 | `weight_tier` | KEEP_SAME_NAME | carrier_rate_cards.weight_tier |  | Owner: five tables / three UI levels (O02) |  |
| 19 | `weight_tier_unit` | KEEP_SAME_NAME | carrier_rate_cards.weight_tier_unit |  | Owner: five tables / three UI levels (O02) |  |
| 20 | `currency` | KEEP_SAME_NAME | carrier_rate_cards.currency |  | Owner Q2: default USD; fuel is a percent; customs/document per shipment(ticket) |  |
| 21 | `unit_rate` | KEEP_SAME_NAME | carrier_rate_cards.unit_rate |  | Owner: five tables / three UI levels (O02) |  |
| 22 | `min_charge` | KEEP_SAME_NAME | carrier_rate_cards.min_charge |  | Owner: five tables / three UI levels (O02) |  |
| 23 | `fuel_surcharge` | KEEP_SAME_NAME | carrier_rate_cards.fuel_surcharge |  | Owner Q2: default USD; fuel is a percent; customs/document per shipment(ticket) |  |
| 24 | `customs_fee` | KEEP_SAME_NAME | carrier_rate_cards.customs_fee |  | Owner Q2: default USD; fuel is a percent; customs/document per shipment(ticket) |  |
| 25 | `doc_fee` | KEEP_SAME_NAME | carrier_rate_cards.doc_fee |  | Owner Q2: default USD; fuel is a percent; customs/document per shipment(ticket) |  |
| 26 | `transit_type` | KEEP_SAME_NAME | carrier_rate_cards.transit_type |  | Owner: five tables / three UI levels (O02) |  |
| 27 | `battery_type` | KEEP_SAME_NAME | carrier_rate_cards.battery_type |  | Owner: five tables / three UI levels (O02) |  |
| 28 | `customs_type` | KEEP_SAME_NAME | carrier_rate_cards.customs_type |  | Owner: five tables / three UI levels (O02) |  |
| 29 | `customs_type_label` | DERIVE_DISPLAY | display dictionary for customs_type (same condition) |  | P-C2 | same as shipping_method_label |
| 30 | `import_duty_treatment` | KEEP_SAME_NAME | carrier_rate_cards.import_duty_treatment |  | Owner: five tables / three UI levels (O02) |  |
| 31 | `effective_from` | KEEP_SAME_NAME | carrier_rate_cards.effective_from |  | Owner: five tables / three UI levels (O02) |  |
| 32 | `effective_to` | KEEP_SAME_NAME | carrier_rate_cards.effective_to |  | Owner: five tables / three UI levels (O02) |  |
| 33 | `status` | KEEP_SAME_NAME | carrier_rate_cards.status |  | Owner: five tables / three UI levels (O02) |  |
| 34 | `note` | KEEP_SAME_NAME | carrier_rate_cards.note |  | Owner: five tables / three UI levels (O02) |  |
| 35 | `source_file_name` | KEEP_SAME_NAME | carrier_rate_cards.source_file_name |  | Owner: five tables / three UI levels (O02) |  |
| 36 | `import_batch_id` | KEEP_SAME_NAME | carrier_rate_cards.import_batch_id |  | Owner: five tables / three UI levels (O02) |  |
| 37 | `created_at` | KEEP_SAME_NAME | carrier_rate_cards.created_at |  | claude-2 candidate (inferred from column name) |  |
| 38 | `updated_at` | KEEP_SAME_NAME | carrier_rate_cards.updated_at |  | claude-2 candidate (inferred from column name) |  |
| 39 | `service_id` | KEY_TO_SERVICE | carrier_rate_cards.service_id (FK) + carrier_services.service_id (PK source) | PRESERVED_OR_1_TO_N (split only when the legacy service has more than one origin-city group) | O05 + Q4 | child row keeps its own PK; only service_id changes when the legacy service is split |
| 40 | `pricing_rule` | KEEP_SAME_NAME | carrier_rate_cards.pricing_rule |  | Owner: five tables / three UI levels (O02) |  |

## 6. 舊欄去向統計

| 處理 | 欄數 |
|---|---|
| KEEP_SAME_NAME（原名保留在對應的新表） | 77 |
| MOVE_TO_SERVICE_INHERIT（移入服務，子表繼承） | 22 |
| KEY_TO_SERVICE（三張子表的 service_id，成為服務主鍵的來源與子表外鍵） | 3 |
| DERIVE_DISPLAY（顯示文字，字典能逐列重現才退役） | 2 |
| 合計 | 104 |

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
