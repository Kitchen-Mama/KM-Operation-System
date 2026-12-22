# GS-REVIEW-START：GS 審查子包（第 n 輪，2026-12-22）

> **候選，未核准不外傳。這不是 GS 移植完成的驗收。** 本子包只交盤點、差異與下一切片提案；GS 在本輪沒有被修改，GS 對等測試在 DB 包內是 NOT_RUN。本子包與 DB 候選 `km-db-candidate-r3` 分開，DB 候選不等它。所有數字由 `build-gs-review.cjs` 從下列來源重算，不符就不建包。本子包沒有打開任何 GS 原始碼，也不含受限模組的名稱或內容。

## 1. GS 清冊 377（Server-only 2 另列）

| 範圍 | 列數 | 可執行（合成 TS） | stub | 未移植 | 受限 |
|---|---:|---:|---:|---:|---:|
| **GS-only** | **377** | 7 | 1 | 361 | 8 |
| **Server-only（不算 GS 移植）** | **2** | 2 | 0 | 0 | 0 |
| 原混合清冊（orig_row 1–379 各一次） | 379 | | | | |

- 這是分類計數，不是完成率；7／377 不是「1.9% 完成」。「可執行」= 合成資料上的本機 TS 實作，沒有正式角色、沒有 GS 寫回，不是 Production 能力。
- Server-only 2：orig_row 376 `shipment.externalOpsFact`、377 `pool.writerRegistry`（GS 沒有對應）。
- 受限 8 列：名稱與內容一律不讀、不列；本副本中 8 列的模組／動作／位置欄一律顯示「withheld」。注意：來源清冊有 2 列受限列仍帶有模組與動作名稱（第 m 輪 S2「受限列只顯示 withheld」的說法不完全正確），本副本已一併隱去、未顯示；另有 2 格（一列未移植列）寫出受限設定檔名，也改成「withheld」，該列分類不變。原清冊未改，請 Codex 覆核。分類由有授權的覆核者（Codex）確認。
- 檔案：`GS-LEDGER-377.csv`（第 l 輪 LE 清冊，原 ID 不變；來源 sha256 `93a58951e2c5142007e97e30002a9fffcbf21bcf4e464b09408b31fd39e71ad1`）。

## 2. 計算規則覆蓋 20 列

| 狀態 | 列數 |
|---|---:|
| 已實作（TS） | 4 |
| 僅 Live 相容（只在 GS pin，TS 沒有） | 10 |
| Owner 已定但未實作 | 5 |
| 未知 | 1 |

覆蓋表是規則對照，**不是整個規劃引擎**。檔案：`CALC-COVERAGE-20.csv`（第 m 輪 MA/COVERAGE.csv；來源 sha256 `2c6a5cfe0885d7affb0e8c7a6cd28c1942fe572411a1d9a7ba9569c412dae4b4`）。**來源瑕疵已修：** C17 列規則文字「company quota first, then by FC ratio…」中有一個未加引號的逗號，使該列多一格、後面錯位；本檔把兩段接回同一欄（1 列），沒有改任何值，狀態仍是「Owner已定但未實作」。原 MA 檔未改。

## 3. D-U24（Ongoing 月份規則）差異：哪裡已是新規則、哪裡仍是舊規則

Owner 已定的 D-U24（不重問）：本月完工 → T2、下月完工 → T3，之後逐月；原公司與跨公司同一規則，即最早可用期 = max(M+2, C+2)。GS pin `dc5d7afd`（與已發布 main 的同一 blob）兩個方向都用 max(M+2, C+1)。唯一行為差異：**完工月 C ≥ M+1 時新規則晚一期**；C ≤ M 相同。

| 位置 | 現況 | 負責人 | 下一步 |
|---|---|---|---|
| TS `ts/src/ext/ongoing_timing.ts`（T1） | **新規則已實作並測**（D30 20/20、D33 對拍 4/4：C≤M 相同、C≥M+1 晚一期） | Codex | 技術覆核 |
| GS G1 `KMOOP.ongoingAvailableDate` | **仍是舊規則**（核心 +1 → +2） | Codex（GS 變更候選／release owner） | 本輪 GS 寫入未授權；排入 GS 修改批次 |
| GS G2 `allocateDatedCompanySurplus` | 比較不變；假設標籤與版本字串須改 | Codex | 同上 |
| GS G3–G6（42_／43_／46_ 版本字串、note token、planningRuleVersion） | 仍是舊規則字串；G6 改版後 OP-51 gate 會把 D-U24 前的 DONE 狀態標為 INCOMPATIBLE | Codex | 同上 |
| GS G7 Site Inventory 日曆路徑 | **不是** D-U24 consumer；完工日原樣入帳；工程缺口 ENG-G7 | Ace（Site Inventory 路徑） | 追溯是否應遵守 D-U24，列具體差異 |
| DB（migration） | 沒有月份／期別物件；D-U24 只在 TS 層 | Claude | 見 DB 候選 KNOWN-GAPS G-19 |

「本機已對齊 Main」不代表 TS 要回退成舊 C+1：D-U24 是已核准的新規則。檔案：`DU24-CONSUMERS.csv`（第 m 輪 MA；來源 sha256 `19980d63f3b176983b37eff2dab7296c4293373e5472ab57b195dc9cc3c11f11`）。

## 4. 缺口追蹤

`GS-GAP-TRACKING.csv`：42 列（第 m 輪 S2；每列有負責人、行動項、類型、下一步；來源 sha256 `73d565307311715aa2f3af92c096c4d9d206d15673452b92657ad0064fd48940`）。其中 FE-376 一列（376 檔只核 157）由本輪 lane N1 處理，本子包不更新。

## 5. 提案：下一個可執行切片 GS-NEXT-1（D-U24 Ongoing 期別，GS 端變更候選＋與 TS 權威對拍）

選它的原因：規則已定（D-U24）、TS 權威已實作並測、GS 位置已精確定位（G1–G6，皆在允許讀取的 pin 模組內），所以可以「先重現、再修、再對拍」，不需要新的業務決定。

| 欄 | 內容 |
|---|---|
| 一條流程 | Order Planning 的 Ongoing 可用期：`ongoingAvailableDate` → `allocateDatedCompanySurplus`（own pass＋surplus pass）→ `recoWsOngoingGlobal_` |
| 一組角色／範圍 | 只讀規劃計算；合成 PO（KM 與 ResUS 兩家公司、各一站點）；不寫任何表、不接正式角色 |
| 一組讀寫契約 | 輸入：下單月 M、完工日 C、完工日是否可信、所屬公司／跨公司；輸出：最早可用期（T2／T3／T4…或「不可用」）＋規則版本字串。**零寫入** |
| 唯一負責人 | Codex（GS 變更候選與發布決定）；對拍 harness 擴充由 Claude 做子項；Ace 技術驗收 |
| 不做 | G7 Site Inventory 路徑、任何 Live／UAT 實跑、GS 部署 |

**驗收案例（先在未改的 pin 上重現：A3、A4、A7 必須 FAIL，其餘 PASS；改完後全部 PASS）：**

| # | 情境（合成） | 預期（D-U24） | 未改 pin 的結果 |
|---|---|---|---|
| A1 | C = M（本月完工） | T2 | T2（相同） |
| A2 | C = M−1（已逾期完工月） | T2 | T2（相同） |
| A3 | C = M+1（下月完工） | **T3** | T2（舊規則，應 FAIL） |
| A4 | C = M+2 | **T4** | T3（應 FAIL） |
| A5 | 同一 C，原公司 vs 跨公司 surplus | 兩者相同期別 | 兩者相同（但都用舊規則） |
| A6 | 完工日缺漏或不可信 | 不可用（不猜、不當 0、不當本月） | `ONGOING_ETA_UNRESOLVED`（缺漏）；pin 沒有「可信」旗標 → 記為 ENG-C02 |
| A7 | 規則版本字串（G2–G6） | 新版本字串；改版前的 DONE 狀態被 OP-51 gate 判 INCOMPATIBLE | 舊字串（應 FAIL） |
| A8 | 已收貨部分（反例） | 不當 Ongoing、不延後 | 與 TS C03 一致 |
| N1 | 反例：C ≥ M+1 卻得到 T2 | 必須被 A3 抓到 | — |

前置條件：GS 修改需另行授權（本輪沒有）；修改候選只在隔離副本做，經 Codex 覆核與 Owner 發布決定後才可能上線。

## 6. 本子包不是什麼

- 不是 GS 移植完成驗收；不是 GS 對等測試結果（DB 包內 P9／P9Z、C1–C3、D5 皆 NOT_RUN）。
- 不含 GS 原始碼、受限模組、Apps Script 設定、真資料。行號與函式名來自已核准的 pin 讀取摘錄（第 m 輪 MA，經 allowlist）。
- 本輪 GS 審查子包未讀真資料；這句只限定本子包。
