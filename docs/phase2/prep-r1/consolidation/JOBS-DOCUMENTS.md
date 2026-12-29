# B2 確認工作與產出文件

狀態：`READY_FOR_OWNER_CODEX_REVIEW`。離線設計候選，未套用到任何資料庫。
逐欄清單：[jobs-document-columns.csv](jobs-document-columns.csv)。

## 結論

**最終留兩張表：工作（H1）與文件（H2）。** 一個工作可以產生 0 到多份文件，所以不能併成一張。兩張舊表先唯讀保留，因為 16 個舊欄在新表頭沒有位置，新舊是否同一張表也未證實。

H1、H2 只是 Owner 表頭的代號，**實際表名仍未知**。本文件也不主張把其他類型的工作都併進 H1。

```text
shipments ─1:n→ H1 確認工作 ─1:n→ H2 產出文件 ─→ 重新產生時指回原文件（原列保留）
```

## 三件事要分開看

| 事實 | 看哪裡 | 不能推論成 |
|---|---|---|
| 系統已接受請求 | H1 有列，並有 `accepted_revision` | 已出貨、文件已好 |
| 已承諾出貨 | H1.`dispatch_committed_at` 有值 | 文件都成功 |
| 某份文件產出成功 | H2 該列的狀態與檔案 | 整個工作完成 |

例：出貨已承諾，發票成功、裝箱單失敗。正確顯示是「已承諾出貨；文件 1/2，裝箱單失敗」。重試只補裝箱單，**不再送一次出貨承諾**。

## 恢復機制的意義與來源

| 機制 | 欄位 | 內容 | 來源等級 |
|---|---|---|---|
| 防重複 | `request_key`、`input_fingerprint` | 同鍵同內容回傳既有工作；同鍵不同內容拒絕 | 前包文件＋提案 P-J1；鍵的唯一範圍**未定** |
| 出貨承諾 | `dispatch_committed_at` | 只寫一次 | 提案 P-J2 |
| 租約 | `lease_expires_at`、`generation` | 到期才能接手；接手後舊執行者寫不進來 | 前包文件＋提案 P-J3 |
| 重試 | `attempt_count`、`next_attempt_at` | 次數與下次時間 | **只依欄名推定** |
| 一工作多文件 | H2.`job_id` | 文件回連工作 | 前包文件；取代舊 `documents_json` 是提案 P-J4 |
| 重新產生 | `regenerated_from_document_id` | 新列指回舊列 | 前包文件 |
| 工作進度 | `status`、`stage` | 值與轉移**未知（E1）** | 不推定 |

## 兩個會遺失資料的地方

1. **失敗紀錄**：H1 只有「最後一次」錯誤。第二次失敗會蓋掉第一次。舊表的 `last_error_stage`、`last_error_at` 在 H1 也沒有對應。
2. **出貨結果**：舊 `dispatch_outcome` 記的是結果，新 `dispatch_committed_at` 記的是時間。「失敗」或「結果不明」轉不成時間，不可捏造一個值，也不可留空後當成「沒做過」而重送。

先確認有沒有既有的執行紀錄可保存每次失敗。若沒有，再另案評估補欄或新增紀錄表。本輪**不新增任何表或欄**。

## 舊表何時可退

全部成立才談退役：實際表名與新舊關係已確認；16 個無對應欄逐一決定；時間基準已證實；`documents_json` 逐份核對成 H2 列；`dispatch_outcome` 的每個值都有去處。

## 最終候選 Tab 完整長相

<!-- TABS:BEGIN 由 tools/build.cjs 產生，勿手改 -->

| Tab | 角色 | 現有欄 | ＋提案欄 | 第一步表頭 | 條件通過後可退 | 最終候選 | 只依欄名推定 |
|---|---|---:|---:|---:|---:|---:|---:|
| H1 確認工作 | 最終保留 | 21 | 0 | 21 | 0 | 21 | 13 |
| H2 產出文件 | 最終保留 | 26 | 0 | 26 | 0 | 26 | 19 |
| 舊 shipment_confirm_jobs | 舊表，只供對照 | 30 | 0 | — | — | — | 20 |
| 舊 generated_documents | 舊表，只供對照 | 30 | 0 | — | — | — | 24 |

### H1 確認工作

**最終候選表頭（21 欄；`＋` 是尚未核准的提案欄）**

```text
job_id, shipment_id, job_type, request_key, accepted_revision, input_fingerprint, source_payload_file_id, source, status, stage, dispatch_committed_at, attempt_count, next_attempt_at, generation, lease_expires_at, last_error_code, last_error_message, requested_by, created_at, updated_at, completed_at
```

### H2 產出文件

**最終候選表頭（26 欄；`＋` 是尚未核准的提案欄）**

```text
document_id, template_id, template_key, job_id, template_version, related_entity_type, related_entity_id, document_type, series_id, warehouse_id, carrier_id, file_name, file_id, file_url, pdf_file_id, pdf_file_url, output_folder_id, generated_by, generated_at, status, email_status, email_sent_at, regenerated_from_document_id, note, created_at, updated_at
```

### 舊 shipment_confirm_jobs

**舊表，只供對照：原表頭全部保留（30 欄）**

```text
job_id, request_key, request_id, environment_id, shipment_id, accepted_revision, input_fingerprint, route_mode, route_template_id, source, state, stage, attempts, generation, lease_owner, lease_until_ms, next_eligible_ms, wait_count, dispatch_outcome, documents_json, last_error_code, last_error_stage, last_error_at, last_error_message, run_key, accepted_by, accepted_at, updated_at, completed_at, contract_version
```

| 舊欄位 | 對應候選 | 註 |
|---|---|---|
| job_id | H1 確認工作.job_id | 同名；是否同一張表未證實 |
| request_key | H1 確認工作.request_key | 同名；是否同一張表未證實 |
| request_id | （留在舊表） | H1 沒有此欄 |
| environment_id | （留在舊表） | H1 沒有此欄 |
| shipment_id | H1 確認工作.shipment_id | 同名；是否同一張表未證實 |
| accepted_revision | H1 確認工作.accepted_revision | 同名；是否同一張表未證實 |
| input_fingerprint | H1 確認工作.input_fingerprint | 同名；是否同一張表未證實 |
| route_mode | （留在舊表） | H1 沒有此欄 |
| route_template_id | （留在舊表） | H1 沒有此欄 |
| source | H1 確認工作.source | 同名；是否同一張表未證實 |
| state | H1 確認工作.status | 值域是否相同未知 |
| stage | H1 確認工作.stage | 同名；是否同一張表未證實 |
| attempts | H1 確認工作.attempt_count | 可能同義 |
| generation | H1 確認工作.generation | 同名；是否同一張表未證實 |
| lease_owner | （留在舊表） | H1 沒有；是否刻意拿掉待答 |
| lease_until_ms | H1 確認工作.lease_expires_at | 毫秒的時間基準未證實，不可直接轉 |
| next_eligible_ms | H1 確認工作.next_attempt_at | 同上 |
| wait_count | （留在舊表） | H1 沒有此欄 |
| dispatch_outcome | H1 確認工作.dispatch_committed_at（只能部分對應） | 結果不是時間；失敗或不明的結果沒有地方放 |
| documents_json | H2 產出文件.job_id（一工作多文件） | 逐份拆列前要核對內容 |
| last_error_code | H1 確認工作.last_error_code | 同名；是否同一張表未證實 |
| last_error_stage | （留在舊表） | H1 沒有；失敗發生在哪一步會遺失 |
| last_error_at | （留在舊表） | H1 沒有；失敗時間會遺失 |
| last_error_message | H1 確認工作.last_error_message | 同名；是否同一張表未證實 |
| run_key | （留在舊表） | H1 沒有此欄 |
| accepted_by | H1 確認工作.requested_by | 接受人不一定等於申請人 |
| accepted_at | H1 確認工作.created_at | 接受時間不一定等於建立時間 |
| updated_at | H1 確認工作.updated_at | 同名；是否同一張表未證實 |
| completed_at | H1 確認工作.completed_at | 同名；是否同一張表未證實 |
| contract_version | （留在舊表） | H1 沒有此欄 |

### 舊 generated_documents

**舊表，只供對照：原表頭全部保留（30 欄）**

```text
document_id, template_id, template_key, template_version, related_entity_type, related_entity_id, document_type, series, sku, supplier_id, factory_id, carrier_id, country, marketplace, language, file_name, file_id, file_url, pdf_file_id, pdf_file_url, output_folder_id, generated_by, generated_at, status, email_status, email_sent_at, regenerated_from_document_id, note, created_at, updated_at
```

| 舊欄位 | 對應候選 | 註 |
|---|---|---|
| document_id | H2 產出文件.document_id | 同名；是否同一張表未證實 |
| template_id | H2 產出文件.template_id | 同名；是否同一張表未證實 |
| template_key | H2 產出文件.template_key | 同名；是否同一張表未證實 |
| template_version | H2 產出文件.template_version | 同名；是否同一張表未證實 |
| related_entity_type | H2 產出文件.related_entity_type | 同名；是否同一張表未證實 |
| related_entity_id | H2 產出文件.related_entity_id | 同名；是否同一張表未證實 |
| document_type | H2 產出文件.document_type | 同名；是否同一張表未證實 |
| series | H2 產出文件.series_id | 文字能否唯一對到系列待核 |
| sku | （留在舊表） | H2 沒有此欄 |
| supplier_id | （留在舊表） | H2 沒有此欄 |
| factory_id | （留在舊表） | H2 沒有此欄 |
| carrier_id | H2 產出文件.carrier_id | 同名；是否同一張表未證實 |
| country | （留在舊表） | H2 沒有此欄 |
| marketplace | （留在舊表） | H2 沒有此欄 |
| language | （留在舊表） | H2 沒有此欄 |
| file_name | H2 產出文件.file_name | 同名；是否同一張表未證實 |
| file_id | H2 產出文件.file_id | 同名；是否同一張表未證實 |
| file_url | H2 產出文件.file_url | 同名；是否同一張表未證實 |
| pdf_file_id | H2 產出文件.pdf_file_id | 同名；是否同一張表未證實 |
| pdf_file_url | H2 產出文件.pdf_file_url | 同名；是否同一張表未證實 |
| output_folder_id | H2 產出文件.output_folder_id | 同名；是否同一張表未證實 |
| generated_by | H2 產出文件.generated_by | 同名；是否同一張表未證實 |
| generated_at | H2 產出文件.generated_at | 同名；是否同一張表未證實 |
| status | H2 產出文件.status | 同名；是否同一張表未證實 |
| email_status | H2 產出文件.email_status | 同名；是否同一張表未證實 |
| email_sent_at | H2 產出文件.email_sent_at | 同名；是否同一張表未證實 |
| regenerated_from_document_id | H2 產出文件.regenerated_from_document_id | 同名；是否同一張表未證實 |
| note | H2 產出文件.note | 同名；是否同一張表未證實 |
| created_at | H2 產出文件.created_at | 同名；是否同一張表未證實 |
| updated_at | H2 產出文件.updated_at | 同名；是否同一張表未證實 |

<!-- TABS:END -->

## 待決

本卡沒有需要 Owner 選擇的業務題。

**工程（Codex 可答）**

1. H1、H2 的實際表名；與兩張舊表是否同一張（E3）。
2. `lease_owner` 是否刻意拿掉（E3）。
3. `job_type` 有哪些值，哪些含出貨承諾（E2）；`status`、`stage` 與文件 `status` 的值（E1）。
4. `request_key` 在什麼範圍內唯一：全系統、每筆出貨，或每筆出貨加工作類型。
5. 是否已有保存每次失敗的執行紀錄。

## 驗證

`tests/b2.cjs` 18 項合成測試，狀態值都是測試自訂。**沒有**驗證實際表、狀態值、程式的恢復流程或檔案權限。
