# 02 業務規則與流程

> **內容初稿，非全部已驗證。** 整理：Claude，2026-12-16（Asia/Taipei）；Codex 於 2026-12-17 追加 §9：依 Owner 本輪補充與「流程架構」完整展開作業指南。既有章節的發布／驗收層級不變。
> 來源時間：Owner 決策到 2026-12-16；程式靜態證據最近 pin `49821f46`（2026-12-15，引用 Codex 紀錄）；規劃規則目錄與合成案例為準備期文件。
> 本檔只**摘要與引用**。規則權威在 22（[§6](evidence/canonical/docs/phase2/preparation/22-owner-decision-pack.md#owner-decisions-universal-20261216)、Already decided 表）、[規劃規則目錄](evidence/UNBUNDLED-REFERENCES.md#ref-b7e8ba8b0450476f)、[06 領域契約](evidence/UNBUNDLED-REFERENCES.md#ref-32ed0e7c5e46168b)。狀態標記同 [01](01-blueprint-and-responsibility.md)：【已定】【現況】【靜態】【待核對】【未來】【未取得】。
> 沒有設計的銜接標 **【缺口】**，不編新規則填空。

<a id="wf-loop"></a>
## 1. 閉環總覽

| # | 流程 | 主要動作 | 產出的權威紀錄 | 完成層級（不可混用） |
|---|---|---|---|---|
| 1 | [規劃](#wf-planning) | Calculate | 缺口結果（run／cycle） | 工作 DONE ≠ 每列來源一致 |
| 2 | [補貨草稿](#wf-ai-plan) | AI Plan | 下單草稿 | 單站 DONE ≠ All 全站完成 ≠ 可 Send |
| 3 | [下單](#wf-request) | Send → Request → PO | Request、PO | Send ≠ PO 建立 ≠ 完工 |
| 4 | [出貨](#wf-shipping) | 配置 → Shipping Plan → Shipment Confirm | 出貨計畫、Shipment、庫存異動 | 計畫提交 ≠ 已出貨 |
| 5 | [在途與收貨](#wf-receiving) | 在途 → 收貨 | 收貨與可用庫存 | 已出貨 ≠ 已收貨 |
| 6 | [退貨與整新](#wf-returns) | 退貨 → Like New 倉 → 再販售 | 【缺口】 | — |

每段按「輸入／來源／前置條件／動作／結果與狀態／例外與恢復／後續」整理。

<a id="wf-planning"></a>
## 2. 規劃：需求與 Calculate

| 項目 | 內容 | 狀態 |
|---|---|---|
| 輸入 | 站點 × 主 SKU 的 FC、銷售平均、庫存（依 D-2 權威）、在途、PO 未完工量 | 【現況】 |
| 來源 | 平台倉看平台報表；海外倉看系統 3PL；未串接的來源是未知，不是 0 | 【已定 D-2】 |
| 前置條件 | 同一來源世代；Order Planning 的 READY 結果中，缺 FC 月份算 0（含當月）；BLOCKED／SKIPPED 列、庫存或無效來源不在此列 | 【已定 OP-84】 |
| 動作 | Calculate 產生缺口結果，帶 run 與 cycle | 【現況】 |
| 結果與狀態 | 缺口 job DONE／ready；每列有 lineage | 【現況】 |
| 例外與恢復 | blocked 不能猜成可下單量；工作 DONE 不能取代每列 lineage 檢查 | 【現況】 |
| 後續 | AI Plan 只讀已存的缺口結果 | 【現況】 |

關鍵規則（引用，不重述細節）：

- PO 供應時點：明細日期優先，其次已驗證的表頭日期，逾期＝月底；PO 必要日期【已定 06 RC-11】。
- 完工次月起算、最早 T2；先保護原公司需求，再分配跨公司剩餘【已定 規劃規則；S26】。
- KM／US／KM Walmart 零平台庫存例外（PD-18），只在 OP-54～OP-56 條件下【已定】。
- 【待 Owner】22 §2 的 PD-01（Site Inventory 分配政策）、PD-05（當月未滿足量）、PD-09（單一輸入快照）等，不在此代答。

<a id="wf-ai-plan"></a>
## 3. 補貨草稿：AI Plan

| 項目 | 內容 | 狀態 |
|---|---|---|
| 輸入 | 已存的缺口結果（同 run／cycle）、既有草稿、人工數量 | 【現況】 |
| 前置條件 | 缺口 ready；lineage 相符 | 【現況】 |
| 動作 | 單站工作：START → 分段 CONTINUE → DONE → 草稿讀回；All 由頁面依序跑各站 | 【靜態 pin `49821f46`】 |
| 結果與狀態 | 每站 counts：created、NO_ACTION（不需下單，不是失敗）、failed、未確認寫入、衝突 | 【現況】 |
| 例外與恢復 | 中斷後用「續跑既有 AI Plan」接回原工作，不開新工作；結果未知不盲目重送；人工數量、已送出項目不覆寫 | 【現況】 |
| 後續 | Owner 核對後才 Send | 【已定】 |

已知限制【靜態】：後端只保存最近一個站點的工作；All 的站點佇列在頁面記憶體，重新整理後不保證繼續；成功沒有結構化生命週期紀錄。DONE 只代表 cursor 到底，仍可能含 failed。

目前證據【現況，引用 Codex 與 Owner 貼回，Claude 未獨立重驗】：Target Plus 單站已完成並完整讀回、無衝突（較早）。之後 Owner 跑完一次 All：9 站完成、7 站沒有 READY 結果而略過；1 個已提交項目保留、略過自動重建，待人工覆核；另有不需下單（NO_ACTION）與只需調撥的結果。**All 跑到摘要終點 ≠ 全站全品項驗收**；略過站點、待覆核項目、只需調撥項目都沒有因此解決，也沒有自動建立調撥單。最新分層在主 MD [§20](evidence/canonical/PHASE2_ENTERPRISE_ERP_ROADMAP_20261028.md#all-send-update-20261216)（較早的 [§16](evidence/canonical/PHASE2_ENTERPRISE_ERP_ROADMAP_20261028.md#ai-plan-status-20261216)、§19.1 保留為歷史）。

【未來】跨刷新可恢復的 All 批次、成功也記的遮罩日誌、run／scope／attempt 關聯（提案，未設計）。

<a id="wf-request"></a>
## 4. 下單：Send、Request、PO

| 項目 | 內容 | 狀態 |
|---|---|---|
| 輸入 | 人工核對過的草稿 | 【現況】 |
| 前置條件 | 相關範圍最新缺口；草稿可讀且無歧義；沒有未確認寫入或衝突；Owner 核對數量；既有送出檢查 | 【現況】 |
| 動作（政策） | Send 建立 Request；Request 建立是**全有或全無**（一條錯就整張不建立；目標設計是先驗證、零寫入） | 【已定 22 §0.8】 |
| 動作（現況） | Send 依 Series 分段寫入，每段有持久紀錄（journal）；中斷時可能停在部分完成，用原 key 與原 checksum 從原紀錄續完，不重開新的 Send。**這不是跨 Series 的單一交易**；與上一列的政策目標之間仍有差距 | 【現況，引用 Codex 2026-12-16 Live 恢復紀錄】 |
| 核准 | 主管角色開放前，營運長（或管理員）一層核准 | 【已定 P-1 暫行】 |
| 結果與狀態 | Send 的結果是 Request Order Draft；Draft Submit、核准、轉 PO 是**之後另外的業務動作**，Send 完成 ≠ 已對工廠正式下 PO。PO → 工廠完工；Ongoing＝PO 未收貨 | 【現況】 |
| 例外與恢復 | 人工數量保護、全零不產生送單明細、正式取消是三件不同的事 | 【現況】 |
| 後續 | PO 完工日期進入規劃的供應時點 | 【已定 RC-11】 |

- PO 公司：工廠表頭公司；三家公司 PO 權屬分開記錄；所有權、使用權、PO 明細需求公司分開【已定 D-1】。
- 【已定 [D-U08](evidence/canonical/docs/phase2/preparation/22-owner-decision-pack.md#du-08)；程式已上 Git／Pages，GS 未部署】每張 Request 可選 T1 與 T2/T3 合併一張 PO，預設關閉（仍分開轉）；只在 Draft 時可改，按 Save 才保存。合併只合表頭，明細的分期與公司照舊，也不合併公司庫存權利；不把 Send 改成交易。見 [§8.4](#wf-request-draft-review-20261217)。
- 【待 Owner】P-9（預留、出貨、收貨後的取消／沖銷）、P-11（PO 通知）。
- 【缺口】KT 的下單路由：KT 是否有需求、由誰下單，未定。
- 【現況，引用 Codex，Claude 未獨立重驗】2026-12-16 一次 Send 初次傳輸失敗（Failed to fetch）。這是**結果未知**，不能據此判成零寫入。依原紀錄回讀為部分完成，Codex 用原 key／原 checksum 續完，正式畫面與結構化成功紀錄均顯示 COMPLETED，輸出逐張核對通過；沒有執行 Draft Submit／核准／轉 PO。當時畫面回報的張數因計數缺陷重複計算，不能當成實際單據數；修正已於 12-16 發布到前端（main `29e9e380`；新版介面 Live 操作驗收仍待）（主 MD [§20](evidence/canonical/PHASE2_ENTERPRISE_ERP_ROADMAP_20261028.md#all-send-update-20261216)）。失敗成因（網路、Google 服務或其他）未取得證據，不推論為筆數太多。

<a id="wf-shipping"></a>
## 5. 出貨：配置、Shipping Plan、Shipment

| 項目 | 內容 | 狀態 |
|---|---|---|
| 輸入 | 配置草稿（來源倉、目的倉、數量）；路線；報價 | 【現況】 |
| 來源 | 來源倉的庫存權利（公司綁倉、condition 合格） | 【已定 D-U01、22 §0.13】 |
| 前置條件 | Shipping Plan 批次提交**全有或全無**（一站錯整批退回）；營運長一層核准 | 【已定 22 §0.8】 |
| 動作 | Shipping Plan 提交 → Shipment Confirm（船務可 Confirm） | 【已定 角色政策】 |
| 結果與狀態 | Shipment 草稿、已出貨、在途、已收貨是不同狀態 | 【現況】 |
| 例外與恢復 | 出貨量超出核准、來源與 Listing condition 不符：通知並拒絕；修正後重新驗證；**沒有**強行核准的例外 | 【已定 D-4】 |
| 後續 | 在途（ETA）與收貨 | — |

- 報價：依服務、路線、目的地、報關方式配對；初估與已保存費用分開，不替使用者選未知的實際目的倉【現況】。
- 拼箱箱序號（*12-16 晚間*）：前端 `defc29a7` 已發布（Git＋Pages），GS 四檔**尚未同步**，所以新欄位在 Live 仍關閉；箱號是實體箱的序號，同箱 SKU 共用，**不改**箱數、數量或庫存；受控 Save 驗收未做（主 MD [§24](evidence/canonical/PHASE2_ENTERPRISE_ERP_ROADMAP_20261028.md#release-shipment-prep-20261216)）【現況，部分發布】。
- Confirm Shipment 是 Phase 2 第一條垂直流程的設計對象（[20](evidence/UNBUNDLED-REFERENCES.md#ref-73f2a6c4c73aeaee)、[21 案例](evidence/UNBUNDLED-REFERENCES.md#ref-e8126f5a5c0b7191)）；合成結構測試**不等於**模型、DB 或 Live 已驗證。

<a id="wf-receiving"></a>
## 6. 在途與收貨

| 項目 | 內容 | 狀態 |
|---|---|---|
| 在途顯示 | ETA 分段 ≤18、19–30、31–45、46–60 天，**互斥**，每筆只算一段 | 【已定 22 §0.9、D-U03】 |
| 例外 | 缺 ETA 不當 0、不猜日期 | 【現況】規劃規則 |
| 額外顯示 | 逾期、超過 60 天、ETA 未提供另列顯示、不靜默丟棄 | 【工程建議，未經 Owner 定案】見 22 [ETA 段](evidence/canonical/docs/phase2/preparation/22-owner-decision-pack.md#eta-extra-rows)；四段 Owner 決策不自動改 Total 或缺口公式 |
| 計算 | 60 天顯示**不改**補貨公式與 Total | 【已定 D-U03】 |
| Self fulfilled 在途 | 數量連結可看目的倉與數量；按目的倉分組，不是全倉共享池 | 【現況，已發布前端】 |
| 收貨 | 收貨後成為可用庫存 | 【缺口】收貨的權威紀錄、部分收貨、差異處理的流程文件尚未整理。預留解除、在途減少或餘額變化**都不能**當成「已完成收貨」的證據 |

<a id="wf-returns"></a>
## 7. 退貨與整新（Like New）

| 項目 | 內容 | 狀態 |
|---|---|---|
| 來源 | Like New 來自站點退貨，送到海外整新倉；工廠沒有 Like New | 【已定】 |
| SKU 與倉 | 與 New 同一主 SKU，分倉保存 | 【已定 22 §0.13】 |
| 規劃 | Like New 不參與規劃 | 【已定】 |
| 再販售 | 到有對應 Listing 的站點 | 【現況】 |
| 何時可售、損耗、入帳時點、Refurbish→New | — | 【缺口】未設計 |

<a id="wf-cross-company"></a>
## 8. 跨公司與尚未設計的銜接

| 主題 | 狀態 |
|---|---|
| 公司內移轉 vs 公司間交易 | 分開；細節【缺口】 |
| 公司間結算 | 【已定】會做、排在後面；現在只保留事實 |
| 借貨、拼箱、跨公司移轉、Refurbish-New | 【缺口】留到對應流程 |
| KT 的交易、開帳 | 【未來】只記為可能需求（D-U06） |
| 3PL／WMS 串接 | 【待 Owner】P-13 |

<a id="wf-surplus-review-20261216"></a>
### 8.1 過剩供給配給：規則、實作與呈報差異

Owner 於 2026-12-16 再次補充：安全地用其他公司／站點的剩餘供給補缺口；工廠剩餘維持工廠供給分類；本月 Ongoing 剩餘從其他公司的 T2 起、下月剩餘從 T3 起抵用；報告需明示「From 來源公司」。此段記錄補充與待對齊差異，不取代 22 的權威規則，不表示已部署新計算。

| 範圍 | 公開程式靜態核對（`29e9e380`） | 邊界與下一步 |
|---|---|---|
| 工廠現貨剩餘 | KMXCO 先保護原持有人 T1～T3，再依來源資格分配剩餘，保存來源倉／移出入 ledger | 不將平台庫存、海外倉或未完工 PO 當工廠現貨；TW 工廠現行資格限制仍須另包對齊 D-1 |
| Ongoing 剩餘 | `42_` 呼叫 KMOOP：先原公司，再跨公司；保留 `ownerCompany`、`SURPLUS_TRANSFER`，供給守恆；只分給合格來源與需求 | 規劃抵用不等於實際移轉、收貨、開票或結算 |
| 月份 | 現行是「完工次月，且不早於 T2」 | 以 T1 為下月：本月完工→T2；下月完工也→T2，不是本輪描述的 T3。須先確認「過剩月份」與「完工月份」基準，再另改引擎／GS與測試；本輪未改公式 |
| From 來源公司 | `43_` 的 note 已保存 `ONGOING_COMPANY_SURPLUS` 公司方向與數量；完整 GAP_TRACE 的 incoming 尚未保留 ownerCompany | 審核 popup 尚無可靠逐月 From 明細；不可把 note 的全期摘要硬套至單一月份，也不可猜來源 |
| 其他站點實體庫存 | 工廠／Ongoing 的配給機制不能證明所有平台或海外倉庫存可任意跨站使用 | 地點、公司、condition、原需求、預留、運輸時點均須核對；不得自動建立調撥或把不同帳庫存直接相加 |

靜態來源（固定於 `29e9e380`，不以落後的本機工作樹代替發布原始碼）：[工廠剩餘引擎](https://github.com/Kitchen-Mama/KM-Operation-System/blob/29e9e380291c93861d2ade0af4012ae522c60d39/assets/js/core/supply-planning-factory-xco-final.js)、[Ongoing 引擎](https://github.com/Kitchen-Mama/KM-Operation-System/blob/29e9e380291c93861d2ade0af4012ae522c60d39/assets/js/core/supply-planning-ongoing-order-projection.js)、[後端呼叫](https://github.com/Kitchen-Mama/KM-Operation-System/blob/29e9e380291c93861d2ade0af4012ae522c60d39/assets/specs/active/apps-script/42_api_v1_recommendation_workspace.gs)、[缺口保存](https://github.com/Kitchen-Mama/KM-Operation-System/blob/29e9e380291c93861d2ade0af4012ae522c60d39/assets/specs/active/apps-script/43_api_v1_gap_materialization.gs)。本輪未重跑 Live Calculate／AI Plan／Send；靜態呼叫與離線測試不算 Live 驗收。

<a id="wf-surplus-resolution-20261216"></a>
### 8.2 跨公司過剩時點定調 V1

**狀態：Owner 委託 Codex 協調後的設計定調，尚未實作／發布。** 本節取代 §8.1 的「月份基準待定」，不改寫 §8.1 所記的既有程式現況。交由 Claude 同步至 22 唯一決策主節後，其他文件引用該主節；委託定調不代表本輪授權部署 GS、執行重算或改動既有單據。

**決策主節：** 22 [D-U07](evidence/canonical/docs/phase2/preparation/22-owner-decision-pack.md#du-07)（全文、界線、From 呈報欄位都在那裡；本節只留簡表）。重點：M＝同批計算月；C＝可信預計完工月份；自家 `max(M+2, C+1)`、跨公司剩餘 `max(M+2, C+2)`；過剩是保護原公司需求、預留與已分配權利後的剩餘；這是規劃交接緩衝，不是運期；工廠現貨另循現貨規則；工廠不是海外倉。

| 已驗證預計完工月份 | 自家公司最早抵用 | 跨公司剩餘最早抵用 |
|---|---|---|
| 本月 M | T2 | T2 |
| 下月 M+1 | T2 | T3 |
| 下下月 M+2 | T3 | T4（先列未分配／後期供給，不自動擴張目前 T2／T3 的分配執行範圍） |

缺日期不加 fallback、From 沒有逐月證據顯示未確認等細則，見 D-U07。

*12-16 晚間註：* Excel 藍圖「流程架構」C5 對原公司完工時點的寫法與 D-U07 不同；保留為異文，**不覆蓋**定調，也不代表跨公司過剩引擎已完成（Codex 內容核對，私有）。

**工程邊界：** 最小工程計畫（提案）見主 MD [§22.3](evidence/canonical/PHASE2_ENTERPRISE_ERP_ROADMAP_20261028.md#surplus-du07-plan-20261216)。後續必須調整既有唯一配給引擎／GS 呼叫及追蹤保存，不另造第二套分配器；對帳、守恆、原公司保護、日期負向案例與逐月來源讀回通過後，才另行申請受控發布。不得為驗證而自動重跑 AI Plan、Send 或改寫已提交項目。

<a id="wf-coo-release-20261216"></a>
### 8.3 COO 審核前端發布證據

`29e9e380` 的 Send 計數／SKU 彙總介面發布保留為歷史；*12-16 16:26 更正：* `c1c630fd` 之後又發布 `0c53cbda`（Draft 指定子 SKU 的 T1／T2／T3 各別軟取消，留紀錄、讀回後更新）與 `37f6661f`（在途 KM 來源碼辨識與逐站顯示，不改配給或缺口公式），見主 MD [§23](evidence/canonical/PHASE2_ENTERPRISE_ERP_ROADMAP_20261028.md#release-prep-20261216)；以下是 `c1c630fd` 當時的紀錄：最新前端為 `c1c630fd`，Pages `49747686234` 成功，index／procurement.css／request-order-draft.js 三檔與提交 SHA-256 一致（Codex 執行並讀回，2026-12-16）。本包為 COO 摘要、可編輯彙總 Appr.、公司合計不符時禁止 Save／Submit，以及第一層無橫向捲動；沒有改 GS 或新業務結果。相關前端測試 55/55，最後月份文案後受影響套件 17/17；不是全 repo 通過。Owner 新版 Live 操作驗收仍待，亦不表示 §8.2 的配給時點／From 已實作。*12-16 晚間註：* 批次取消（同卡多選、Save 時合併送出）在本機 `772a7954`，**未發布**；Live 仍是逐項取消。*12-17 更正：* 已整合為 `8ea7a351`，隨 `3bfe4fe6` 發布到 Git／Pages；GS 未部署、Live 未驗收，見 [§8.4](#wf-request-draft-review-20261217)。

<a id="wf-request-draft-review-20261217"></a>
### 8.4 Request Draft 審核發布 `3bfe4fe6`（12-17）

【現況，引用 Codex 發布紀錄，Claude 未獨立重驗】Git main `3bfe4fe6` 整合四個提交：取消鎖證明與讀回加速、批次取消（原本機 `772a7954`）、主修復 `f704bf57`、到貨截止日缺失時保留未知。Pages 六檔與提交一致。**GS 未同步、未部署**；沒有任何業務動作；Owner 新版 Live 操作驗收待。完整分層見主 MD [§25](evidence/canonical/PHASE2_ENTERPRISE_ERP_ROADMAP_20261028.md#release-request-draft-20261217)。

| 項目 | 規則／現況 | 不是什麼 |
|---|---|---|
| 期間淨缺口 | 顯示契約補足：「期間淨缺口」＝計算日到最後申請月份月底（含本月剩餘 FC 與中間各月），已扣可抵用庫存與合格到貨、未扣海外倉／工廠；和「申請月份仍需新製」分開顯示。缺本月或到貨證據（含到貨截止日缺失／無效）時顯示未知 | 沒有改 FC、配給或新製引擎；不拿申請月份冒充全期；跨站加總只是參考，不代表共用庫存權利 |
| 合併 PO 選項 | [D-U08](evidence/canonical/docs/phase2/preparation/22-owner-decision-pack.md#du-08)：每張預設關閉；表頭存在既有 note 的唯一版本化紀錄；明細保留分期與公司 | 不是新欄位或新 DB schema；不是跨端點交易；舊後端下 Option 關閉 |
| 標記取消 | 卡片上標記、可 Undo，只在記憶體；按 Save 才一次送出取消清單並讀回一次；數量／日期修改先送；結果不明立即停止、不自動重送；被取消的明細留在歷史 | 不是背景自動取消；不是刷新後仍可恢復的持久批次（離頁警告不是持久恢復）；不是跨端點交易 |

<a id="wf-enterprise-playbook"></a>
## 9. 企業工作流與作業指南

本節讓「流程架構」原文能在簡報找到，不把所有藍圖寫成已上線。七大分類入口見 [01 §8](01-blueprint-and-responsibility.md#bp-seven-principles)；Owner 本輪方向的唯一主節是 [D-U09～D-U12](evidence/canonical/docs/phase2/preparation/22-owner-decision-pack.md#owner-blueprint-20261217)。

<a id="wf-blueprint-source-contract"></a>
### 9.1 先分清用途、定調與證據

每條工作流的簡報順序固定為：**一句話用途 → 已定規則／已明述藍圖 → 流程與交接 → 落地狀態 → 差異／待確認**。計算不是 SOP，SOP 不是權限；原表 B3／C3／D3／E3 也把它們分開，D4:D14 未填規範正文。

每個流程節點至少能追問：來源與版本、公司／SKU／condition、輸入、前置條件、操作者、審核人、輸出、完成證據、例外與恢復、後續流程。這些是文件欄位建議，不是新 DB Schema。

<a id="wf-blueprint-calculations"></a>
### 9.2 計算類內容的完整收納

**12-21 Owner核對版：** [六種公式、Target／ETA／配給與PO完整索引](CALCULATION-RULES-20261221.md#owner-calculations-20261221)。本輪明確更新Ongoing時點為原公司及跨公司均本月T2、下月T3、依序順延；下列工作簿與D-U07差異保留為歷史，不再以舊「原公司下月T2」覆蓋新決定。簡報收錄不代表引擎已修改或驗收。

以下是 Owner 工作簿 C4／C5／C8、B5 的**藍圖原意整理**；已定細則仍引用 22／規劃規則，與引擎的差異不靠改寫公式消失。

| 情境 | 供給端 | 需求端／時間 | 出處 |
|---|---|---|---|
| 平台履約 × Sales Driven | 站點庫存＋本站獲配海外倉庫存＋合格在途 | 未來各期間的平均日銷需求＋期間活動 FC | C4 情境 1 |
| 平台履約 × Forecast Driven | 同上 | 未來各月份對應的日 FC／Target＋期間活動 FC | C4 情境 2 |
| 自配送 × Sales Driven | 本站獲配庫存＋合格在途；不再加一份平台庫存 | 平均日銷需求＋期間活動 FC | C4 情境 3 |
| 自配送 × Forecast Driven | 同上 | 對應月份的日 FC／Target＋期間活動 FC | C4 情境 4 |
| 平台履約下單 | 站點庫存／在途＋獲配海外倉／其在途＋獲配工廠現貨＋獲配 Ongoing | 當月日 FC × 剩餘天數＋未來三個月 FC＋對應活動 | C5 |
| 自配送下單 | 獲配海外倉／其在途＋獲配工廠現貨＋獲配 Ongoing | 同上；不虛構平台倉庫存 | C5 |

- **供需讀法：** C4／C5 原式是「供給減需求」的餘缺表達，不能直接把正餘量叫缺口。簡報先交代涵蓋期間、總需求、可抵用供給、仍缺多少／申請多少；後面才展開算法。這是口徑說明，不改現有引擎符號與保存契約。
- **平均日銷：** C4 明述取過去 30 天中的非活動日，排除系統已知活動日期；不能又把活動銷量當一般銷量加一次。可用天數為零或資料不完整時怎麼處理，依權威規則核對，不自行補零。
- **FC 與 Target：** 使用各站各 SKU、各月份的 FC 與該月 Target%；跨月份不能把單一日 FC／Target 直接乘整段 90 天。Regular 與 Special Event 的來源、活動重疊及計入方式沿用既有規則。
- **不同視窗：** 缺口顯示 18／30／45／90 天；在途顯示 ≤18、19–30、31–45、46–60 天四段互斥（D-U03）。兩者不混用、不暗改 Total；計算抵用要看合格來源及 ETA，不是看到在途總數就全扣。
- **海外倉配給：** C4 先以日 FC 滿足 18 天最低需求；不足時按站點優先權、逐日分配，足夠時再依 FC 比例。總配給不超過 100%、保留整數並無條件捨去，不強制分光尾數。優先權同分與分母為零等邊界要對照正式規則，不另造平均分配法。
- **公司／工廠／PO：** B5／C8 以公司間 FC 與公司內站點 FC 比例分層，總比例 ≤100%、整數捨去；公司層與站點層不是同一個分母。工廠現貨與未收貨 PO 必須分開，已收貨量不得再作 Ongoing 抵第二次。
- **PO 變動：** C5 未修改、未接收時按原訂單的公司／站點分配；改量但未接收時先公司配額、再公司內 FC；部分接收後，剩餘未接收量留 Ongoing、已接收量入 Factory Stock。這些是明述藍圖，逐項驗證狀態與 ledger 後才確認實作一致。
- **過剩與時點：** 先保護原需求／預留／權利，再配給剩餘；工廠剩餘仍是工廠供給，未完工仍是 Ongoing；報告要顯示 From 公司／來源／月份。原公司與跨公司最早月份以 [D-U07](evidence/canonical/docs/phase2/preparation/22-owner-decision-pack.md#du-07) 為準，C5 異文見下表，不重問已定月份。

<a id="wf-shipment-playbook"></a>
### 9.3 出貨／補貨：完整路徑

**用途：** 把站點缺口轉成可審核、可出貨、可追蹤的供給安排。出處：B4；計算引用 §9.2，不在每張流程卡再算一次。

| 步驟 | 工作與交接 | 結果／把關 |
|---|---|---|
| 1 | Site Inventory → 缺口／Route 建議 → Draft Plan | 來源完整、可用時間與庫存權利合格；建議不是已出貨 |
| 2 | 編輯／審查 Route → Submit Route → Shipping Plan | 保留來源倉、目的站點、SKU、數量與批次；拼箱不是把公司帳混在一起 |
| 3 | Shipping Plan Review → 編輯 Carrier／Note／SKU → Submit | 既有批次檢查與全有或全無政策；Google Chat 通知是藍圖交接，不當作審批本身 |
| 4 | 核准或退回 | 核准依既定角色；退回通知原申請人，修正重送或取消；不能繞過拒絕直接前進 |
| 5 | 核准後建立 Shipment Draft | Shipping Plan 與 Shipment 保留正式關聯，不以 UI 上出現卡片當完成收據 |
| 6A | 若平台／海外倉 API 確實支援並已核准串接：建 Shipment、取得箱號／IDs／ETD／ETA／目的倉 | 只有接通且確認的欄位才能自動回填，不宣稱所有 Marketplace API 已可用 |
| 6B | 無可用 API：使用者在外部後台建單，再回填箱號、Shipment／Reference ID、ETD／ETA、目的倉並 Save | 手動與 API 共用驗證與來源契約，不另造一套庫存邏輯 |
| 7 | 核對 ready to ship → Confirm Shipment | 按既有來源／數量／角色檢查；結果未知先對帳，不重扣庫存或盲目重送 |
| 8 | 產 Shipment Detail／Carrier 文件；可用 API 的標籤／棧板標籤另依能力 | 確認文件生成狀態及版本；Confirm、文件成功與寄送成功分別記錄 |
| 9 | 按核准流程寄對應文件給工廠／Carrier → 更新 Overview／Tracking | 自動 Email／Chat 是未來串接方向，收件人、失敗恢復與正式發送須另外驗證 |

**B4 保留的三個設計問題：** Site Inventory 如何納入拼箱；借貨如何在來源權利與返還／移轉下運作；如何把生產、出貨、航運及入倉期限串成一條閉環。Shipment 已存在的拼箱功能不代表上述 Site Inventory 整合都已完成，不能以概念圖代替時效與權利驗證。

**B4 另已明述的未來方向：** Agent 導入後，利用各站點／SKU 的歷史銷售推估未來 90 天出貨需求。這是後續預測能力的藍圖，不表示已替換現在的 FC、已選好模型或保證預測準確，更不自動放行出貨。

<a id="wf-purchase-playbook"></a>
### 9.4 下單／PO／工廠收貨：完整路徑

**用途：** 由可信需求提出採購申請，再把核准的供給接回工廠庫存與出貨。出處：B5、C5。

| 步驟 | 工作與交接 | 結果／把關 |
|---|---|---|
| 1 | Forecast Management 查詢／維護 Regular、Special Event；Order Planning Calculate | 同批需求／供給／時點證據完整；不是已建立 Request |
| 2 | AI Plan → Order Draft Plan → 編輯／審核 → Send Request | 草稿、人工數量保護、寫入未知與中斷恢復沿用現有契約；Send 不等於 PO |
| 3 | Request Order Draft → Submit → 通知 → 核准／退回 | 退回後通知、修正重送或取消；審批由權威政策決定，不用 Excel 職稱自動放行 |
| 4 | 核准後進 Purchase Order Workspace | 預設 T1／T2T3 分組，D-U08 允許逐張合併；保留公司與分期明細，需匹配後端版本 |
| 5 | 編輯 ETD／ETA／Factory PO ID → Send PO／產 PO 文件 → Email 工廠 → 更新 Overview | Request 核准、PO 建立、正式下 PO、文件與對外寄送各有完成證據；不是按一次就全部成功 |
| 6 | PO 完工後以實際 Receive PO 數量入 Factory Stock | 有可信收貨／庫存紀錄才增加庫存；部分收貨與未收貨量分離，拒絕超收，不把預計日期當完成 |
| 7 | Shipment SKU 依 FIFO 概念連回對應 PO 來源 | B5 明述此方向；排序基準、部分收／出、跨公司權利、舊單缺資料的實作證據逐項核對，不從 PO 編號字串猜 FIFO |

**建議呈報：** 為什麼要下這單 → 需求涵蓋期間 → 現有供給何時能抵用 → 仍需新製／本次申請量 → 公司配額／T1～T3 → 預計時點與風險。庫存與到貨已抵用的淨缺口不能再扣一次；MOQ／整箱與前期餘量造成的差異在月度理由中交代，沿用已發布顯示契約，不重算另一套數字。

<a id="wf-shipment-followup"></a>
### 9.5 出貨後追蹤、日／週／月節奏與異常

| 藍圖內容 | 原文已明述 | 目前不能宣稱 |
|---|---|---|
| Shipment Tracking | 更新 ETA／位置；Carrier API 可用時自動更新；目的地實收量可由可用 API 或受控人工操作確認 | 地圖動畫＝GPS；在途減少＝已收貨 |
| Shipment Overview | 查當前／歷史 Shipment、重新下載文件 | 一份舊文件＝最新版本；缺文件＝未出貨 |
| Global 監控 | 站點概況、銷售異常、Carrier 位置／經緯度方向（B7） | 已讀三張主檔就有完整座標、路線與即時數據 |
| 每日 | 更新銷售資料、定時缺口計算（B4／B5） | 已安裝每日 trigger 或每次資料都完整 |
| 每週 | 補貨建議（B4） | 週幾／幾點／補跑策略已定 |
| 每月 | 每月 5 日產 AI 建議 Order Draft Plan（B5） | 已啟動正式排程或可跳過人工審核 |
| 例外 | 考量交期／航期，異常時提出緊急下單、出貨或通知（B4） | 未經權限／審批就自動建立急單或對外寄信 |

**閉環的工程整理：** 從需求日往前追溯入倉／清關／航運／可出貨／完工／最晚下單時點；各段用可信日期與來源，缺任一段顯示風險與待辦，不補虛構日期。實際物流模型與緊急權限要另行定案。當前 Ongoing 月份緩衝不是這套完整交期模型的替代品。

<a id="wf-sku-profitability"></a>
### 9.6 SKU Management：站點成本與獲利藍圖

**Owner 已明確新增方向，見 [D-U11](evidence/canonical/docs/phase2/preparation/22-owner-decision-pack.md#du-11)。** 在 B10 的主 SKU／區域版本之外，補上「同一 SKU 在各站點常態與活動後，到底成本多少、賺多少、差在哪」的監控入口；本輪沒有新增上線報表。

| 面向 | 要能看清楚的內容 | 尚須確認的細項 |
|---|---|---|
| 比較對象 | 公司／站點／Listing／主 SKU／condition、期間、幣別 | 歷史主檔變動如何保留同口徑 |
| 常態 | 售價與折扣、產品／運輸／倉儲／平台等來源成本、收入與可解釋的利潤 | 成本權威、認列時點、匯率、稅費與分攤方式 |
| 促銷／活動後 | 連回 Campaign、活動價／費用、廣告、實際結果與常態基準差異 | 歸因窗口、跨活動重疊、退貨／退款及資料結案時間 |
| 預估 vs 實際 | 分開列來源、截至日、已確認與尚缺費用 | 不把計畫報價、訂單量或未結算收入當成實際獲利 |
| 異常與任務 | 成本上升／低利潤／來源未齊，連到負責人與待查項 | 門檻、角色與通知規則待確認，不先寫死數字 |

公式只在「規則與計算」維護一次；站點／SKU 頁、日報與 Agent 透過同一契約讀取結果。毛利、貢獻利潤、淨利的名稱與扣項未定，不能用同一個 Profit 標籤混在一起。來源費用缺漏時顯示未完整，不拿零補齊。

<a id="wf-supporting-playbook"></a>
### 9.7 其餘主線與資源中心

| 來源 | 模組 | 原文明述的用途與銜接 |
|---|---|---|
| B6 | Campaign Performance | 新增／監控 Campaign、查詢資料，後續接站點資料做 Review 分析；連到成本獲利，不混同常態績效 |
| B8／C8 | 工廠／海外倉 | 查詢、小更新；作主線可獲配供給的權威來源之一；工廠比例另引用 §9.2，不把全倉數量都給一站 |
| B9 | Site Inventory 維護 | Add／Edit SKU 與 Marketplace；主檔維護不等於調庫存或改已提交單據 |
| B10 | SKU Details／Regional Details | 主 SKU 資料與各國各站版本；新增成本獲利見 §9.6 |
| B11 | 報價管理 | 倉內服務、Carrier 各運輸方式費用；Shipping／Shipment Draft 區分預估與實際，保存版本／匹配條件 |
| B12 | Administration | 管理員管理入口；不把「最高權限」解釋成可繞過數量、來源、交易或未知結果的保護 |
| B13 | Training Center | SKU 認識、供應鏈、公司介紹；連 SOP、資源與工作流，官方品牌文化仍待原文 |
| B14 | General | 公司站點／倉、公司組織／角色、工廠／供應商、未來開帳財務；資料與財務邏輯不因分類入口就已上線 |

<a id="wf-task-collaboration"></a>
### 9.8 任務、AI 指令與知識的交接

Owner 已提出員工派任務及呼叫 Agent 的方向（D-U09）；以下是**待設計的工程整理**，不是已部署任務引擎。

`發現問題／收到指令 → 附來源與影響範圍 → 指派負責人／期限 → 檢視建議或草稿 → 必要審批 → 受控執行 → 收據／成果核對 → 完成或退回／升級`

- 人員任務和業務命令分開：指派「檢查某站缺口」不代表對方獲准 Send／Confirm；任務勾完成不直接改庫存。
- 任務關聯站點／SKU／單據／規則版本；期限、優先級與狀態需有來源，未知不猜健康正常。
- Agent 先找權威資料／規則，再提出計畫；執行仍走既有 scope、權限、審批、命令與讀回。不能因聊天要求就略過庫存來源或公司歸屬。
- note 的問題／建議／已採用要能分辨；採用要有 Owner 來源，再更新正式規格。這不是目前瀏覽器筆記已具備跨人即時同步。

<a id="wf-blueprint-role-map"></a>
### 9.9 原表 E 欄的角色用途：完整索引，不代替 RBAC

原表共列營運專員、船務、營運採購主管、採購、財務、CEO、CFO、COO、PM、管理員；下表保留各列「除 Read 之外」的用途，未列出的權限不補造。**22 已定角色／開放階段與暫行審批優先**；頁面的 Read 與另一審批節點的 Approve 必須拆開，不由職稱或這張摘要自動推權限。

| 來源 | 原文明列的非純 Read 用途 | 其他邊界 |
|---|---|---|
| E4 出貨 | 營運專員／船務／營運採購主管 Edit／Submit | 其餘列出的職能 Read；管理員另有匯入等管理用途 |
| E5 下單 | 營運採購主管／採購 Edit／Submit；PM Add／Edit | 其餘列出職能 Read；不改已定誰可以核准 |
| E6 Campaign | 營運專員／船務／營運採購主管 Add | 其餘列出職能 Read；原格沒寫 Edit，不自行增加 |
| E7 Tracking | 船務／營運採購主管 Edit | 其餘列出職能 Read |
| E8 倉儲 | 船務／營運採購主管 Edit | 不等於可跳過受控異動與對帳 |
| E9 Site Inventory 維護 | 營運專員／船務／營運採購主管 Edit／Add | 另列管理員；其他職能原格未列，不補權限 |
| E10 SKU | PM Add／Edit | 其餘列出職能 Read |
| E11 報價 | 船務／營運採購主管 Add／Edit | 其餘列出職能 Read |
| E12 Administration | 僅列管理員管理用途 | 不新增其他角色或略過保護的通道 |
| E13 Training | 營運採購主管 Add／Edit | 其餘列出職能 Read |
| E14 General | 營運採購主管／財務／CEO／CFO／COO／PM Add／Edit | 營運專員／船務／採購 Read；管理員沿用既有治理 |

尚未開放的角色僅保留藍圖用途，不據此啟用正式帳號或安裝權限。

<a id="wf-blueprint-differences"></a>
### 9.10 不藏起來的差異與銜接問題

| 議題 | 明確保留的判定 |
|---|---|
| C5 原公司 Ongoing 本月／下月完工時點 | 與 D-U07 的自家／跨公司拆分不同；以 D-U07 為唯一決策，不覆寫、不重問，也不假稱新引擎已發布 |
| 日／週／每月 5 日排程、自動急單與通知 | 原文明述目標；具體時刻、完整來源、核准、外部串接與恢復契約逐項驗證，不替 Owner 啟動 |
| 比例／無條件捨去與供給不足 | ≤100% 不表示必須分完；同分、分母為零、缺 FC 或整數尾數依既有規則核對，缺明文時保留待確認 |
| E 欄角色 vs 已開放角色／核准政策 | 逐頁動作與跨流程審批分開；不能用 Excel 的 Add／Edit／Read 表取代正式角色政策 |
| 收貨與 FIFO | 藍圖有明文，但實際收貨事實、權利與來源鏈需證據；並非在途消失就收貨、編號較小就是較早 |
| 地圖、Agent、模擬與獲利 | 不以動畫／AI 回答代替可信狀態，不複製計算器；預估／實際／未知、正式／Sandbox 明確分開 |
