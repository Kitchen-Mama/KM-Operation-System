# B1 路線、事件與地點

狀態：`READY_FOR_OWNER_CODEX_REVIEW`。離線設計候選，未套用到任何資料庫。
逐欄清單：[routes-columns.csv](routes-columns.csv)。

## 結論

**五張表都保留，不合併成更少的表。** 它們記的是五種不同的事。能合併的是畫面，使用者只需要兩個頁面。

| 表 | 一列代表 | 回答的問題 | 會不會被改 |
|---|---|---|---|
| logistics_locations | 一個地點 | 這個港口、倉庫、工廠是哪裡 | 主檔，可維護 |
| route_templates | 一個路線範本 | 這類貨通常怎麼走 | 使用者自行維護（Q4） |
| route_template_nodes | 範本上的一站 | 通常經過哪些站、隔幾天 | 隨範本維護 |
| shipment_routes | 某筆出貨計畫上的一站 | **這筆貨**打算怎麼走 | 確認後只有 Admin、COO 可改（Q11） |
| shipment_events | 一次實際發生的事 | 這筆貨實際到哪了 | 建議只追加（提案） |

`shipment_routes` 名稱像「路線」，表頭卻有 `sequence_no`、`node_type`，所以一列其實是一站。

```text
carrier_services ─1:n→ route_templates ─1:n→ route_template_nodes ─(提案)→ logistics_locations
                                                  │ 建立出貨時複製
shipments ─1:n→ shipment_routes（計畫中的每一站，位置是當時的快照）
        └─1:n→ shipment_events（實際事件；可指向某一站，也可以沒有對應站）
```

## 畫面怎麼合併

| 頁面 | 一次看到 | 背後的表 |
|---|---|---|
| 路線範本 | 範本基本資料＋站點清單，同頁編輯；從地點主檔選地點 | route_templates、route_template_nodes、logistics_locations |
| 出貨路線 | 一條時間軸：每站左邊是計畫、右邊是實際事件 | shipment_routes、shipment_events |

不做「查看舊版路線」的畫面。

## 已定、提案、未知

| 項目 | 狀態 | 內容 |
|---|---|---|
| 修改已確認路線 | **Owner 已定（Q11）** | 只有 Admin、COO。其他角色、角色不明、確認狀態不明都拒絕 |
| 舊版瀏覽 | **Owner 已定（Q11）** | 不需要。本設計也不刪既有稽核與事件 |
| 範本維護 | **Owner 已定（Q4）** | 使用者自行維護完整服務與範本 |
| 不同起運城市 | **Owner 已定** | 是不同服務；範本經 `service_id` 連到服務，不另加城市欄 |
| 範本站點連到地點主檔 | 提案 P-R1 | 新增 `logistics_location_id`，由人確認對應 |
| 出貨站點位置固定為快照 | 提案 P-R3 | 地點主檔日後更正，不改寫舊出貨 |
| 實際到離日由事件推算 | 提案 P-R4 | 先並存，對帳通過才退欄 |
| 更正事件用新列指向舊列 | 提案 P-R5 | 新增 `supersedes_event_id` |
| 記錄路線修改人 | 提案 P-R6 | 新增 `updated_by`。現有表頭只有 `updated_at`，**看不出是誰改的** |
| 範本的路線欄改由服務讀取 | 提案 P-R7 | 五欄，條件 G-R1 |
| 未確認路線誰能改 | **未知** | Q11 只講已確認路線，不推定「人人可改」 |
| `node_code` 是否等於 `location_code` | **未知（E7）** | 相同只當提示，不自動對應 |
| `transit_type`、`customs_type` 屬服務或費率 | **未知（E7）** | 原欄保留 |
| `location_ref_type`、`event_type`、各狀態的值 | **未知（E1）** | 不解讀 |

## 退欄條件

| 條件 | 全部成立才算通過 | 不通過時 |
|---|---|---|
| G-R1 | 每個範本都有 `service_id`、服務存在、五欄與服務完全一致 | 保留原欄並列出衝突。範本承運商空白可能代表「通用範本」，不當成一致 |
| G-R2 | 每個非佔位站點都經人工對到地點、五欄一致；佔位站點五欄皆空 | 保留原欄 |
| G-R3 | 已知誰在寫實際日期、事件類型意義已定、每個日期都對得到唯一事件 | 保留原欄；衝突時顯示原值與事件值 |

與前包的差別：`node_name` 改為**保留**。佔位站點還沒有實際地點，名稱只存在這一欄，改查主檔會遺失。

## 修改已確認路線的邊界

1. 改計畫站點，不改、不刪任何實際事件。
2. 要刪的站點若已有事件，停下來要求處理，不默默刪除。刪了站點，事件就失去所屬站。
3. 本設計不新增歷史表。Owner 說不必保留舊版，這是否也包含「誰在何時改過」的技術紀錄，仍要確認（O-1）。

## 為什麼不把站點塞進範本的一個欄位

jsonb 可以搜尋、也能建索引。不採用的理由是：無法用外鍵保證地點存在；兩人同時改不同站會撞在同一列；事件無法用一般外鍵指向某一站。

## 最終候選 Tab 完整長相

「第一步表頭」＝現有欄加提案欄，什麼都不刪。「最終候選」＝條件通過後的樣子。

<!-- TABS:BEGIN 由 tools/build.cjs 產生，勿手改 -->

| Tab | 角色 | 現有欄 | ＋提案欄 | 第一步表頭 | 條件通過後可退 | 最終候選 | 只依欄名推定 |
|---|---|---:|---:|---:|---:|---:|---:|
| logistics_locations | 最終保留 | 45 | 0 | 45 | 0 | 45 | 45 |
| route_templates | 最終保留 | 20 | 0 | 20 | 5 | 15 | 18 |
| route_template_nodes | 最終保留 | 19 | 1 | 20 | 5 | 15 | 15 |
| shipment_routes | 最終保留 | 24 | 1 | 25 | 2 | 23 | 21 |
| shipment_events | 最終保留 | 20 | 1 | 21 | 0 | 21 | 16 |

### logistics_locations

**最終候選表頭（45 欄；`＋` 是尚未核准的提案欄）**

```text
logistics_location_id, location_code, location_name, local_name, location_type, country, subdivision_code, state, region, city, district, address_line_1, address_line_2, postal_code, latitude, longitude, coordinate_accuracy, coordinate_source_type, coordinate_source_reference, coordinate_verified_at, coordinate_verified_by, verification_status, un_locode, iata_code, icao_code, port_code, rail_terminal_code, border_gateway_code, terminal_name, warehouse_id, factory_id, carrier_id, timezone, map_label_priority, is_active, effective_from, effective_to, record_status, import_action, source_scope, note, created_by, created_at, updated_by, updated_at
```

### route_templates（實體名 `shipment_route_templates`，不改名）

**最終候選表頭（15 欄；`＋` 是尚未核准的提案欄）**

```text
route_template_id, route_template_name, route_version, origin_warehouse_id, destination_warehouse_id, transit_type, customs_type, priority, is_active, effective_from, effective_to, note, created_at, updated_at, service_id
```

條件通過前全部保留；通過後才可退：

| 欄位 | 改從哪裡讀 | 條件 |
|---|---|---|
| origin_country | carrier_services.origin_country | G-R1 |
| destination_country | carrier_services.destination_country | G-R1 |
| destination_region | carrier_services.destination_region | G-R1 |
| carrier_id | carrier_services.carrier_id | G-R1 |
| last_mile_delivery | carrier_services.last_mile_delivery | G-R1 |

### route_template_nodes（實體名 `shipment_route_template_nodes`，不改名）

**最終候選表頭（15 欄；`＋` 是尚未核准的提案欄）**

```text
route_template_node_id, route_template_id, node_sequence, node_type, node_code, node_name, planned_event_type, default_offset_days, transport_mode_to_next, is_destination_placeholder, is_required, note, created_at, updated_at, ＋logistics_location_id
```

條件通過前全部保留；通過後才可退：

| 欄位 | 改從哪裡讀 | 條件 |
|---|---|---|
| country | logistics_locations.country | G-R2 |
| region | logistics_locations.region | G-R2 |
| city | logistics_locations.city | G-R2 |
| latitude | logistics_locations.latitude | G-R2 |
| longitude | logistics_locations.longitude | G-R2 |

| 提案欄 | 作用 | 值的來源 | 狀態 |
|---|---|---|---|
| logistics_location_id | 指向地點主檔；地址欄對帳一致後才可改查主檔 | 新值 | 提案，未准 |

### shipment_routes

**最終候選表頭（23 欄；`＋` 是尚未核准的提案欄）**

```text
shipment_route_id, shipment_id, route_template_id, route_template_node_id, sequence_no, node_type, node_code, location_ref_type, location_ref_id, location_name, country, region, city, latitude, longitude, transport_mode, planned_event_type, planned_arrival_date, planned_departure_date, status, created_at, updated_at, ＋updated_by
```

條件通過前全部保留；通過後才可退：

| 欄位 | 改從哪裡讀 | 條件 |
|---|---|---|
| actual_arrival_date | shipment_events（依事件推算） | G-R3 |
| actual_departure_date | shipment_events（依事件推算） | G-R3 |

| 提案欄 | 作用 | 值的來源 | 狀態 |
|---|---|---|---|
| updated_by | 最後修改路線的人；現有表頭只有 updated_at | 新值 | 提案，未准 |

### shipment_events

**最終候選表頭（21 欄；`＋` 是尚未核准的提案欄）**

```text
shipment_event_id, shipment_id, shipment_route_id, event_sequence, event_time, event_type, event_status, location_name, country, city, latitude, longitude, source, source_event_id, raw_status, note, created_by, created_at, updated_by, updated_at, ＋supersedes_event_id
```

| 提案欄 | 作用 | 值的來源 | 狀態 |
|---|---|---|---|
| supersedes_event_id | 更正時指向被更正的事件；原事件保留 | 新值 | 提案，未准 |

<!-- TABS:END -->

## 待決

**Owner**

- **O-1**：COO 把已確認出貨的第 3 站由甲港改成乙港。系統不留舊版畫面，但要不要記下「誰、何時改的」？建議要記。若既有稽核沒有記錄，就需要 `updated_by`。

**工程（Codex 可答）**

- E7：站點代碼與地點代碼是否一一對應。
- `event_type` 哪些值代表到達、離開；目前誰在寫 `actual_*_date`。
- `source_event_id` 在同一來源內是否保證唯一。
- 由事件時間換成到達日期時，用當地時區還是系統時區。

## 驗證

`tests/b1.cjs` 23 項合成測試，只驗證本文件的規則。**沒有**驗證 Live 表頭、資料列、實際權限或 RLS。
