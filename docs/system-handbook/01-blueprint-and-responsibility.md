# 01 系統藍圖與組織責任

> **內容初稿，非全部已驗證。** 整理：Claude，2026-12-16（Asia/Taipei）；Codex 於 2026-12-17 追加 §8～§11：七大核心原則、流程來源覆蓋、Live 主檔對照及命名候選。舊章節的時間與證據保留，不自動升級為今日驗收。
> 來源時間：Owner 決策到 2026-12-16；程式靜態證據最近一次為 pin `49821f46`（2026-12-15，引用 Codex 發布紀錄，今天未重新逐檔核對雲端）；舊 DB 匯出為準備期資料，不是今日 Live 盤點。
> 本檔只**摘要與引用**。已定規則的唯一權威仍是 [22 §6](evidence/canonical/docs/phase2/preparation/22-owner-decision-pack.md#owner-decisions-universal-20261216) 與 22 的 [Already decided](evidence/canonical/docs/phase2/preparation/22-owner-decision-pack.md#already-decided-not-asked-again) 表；兩邊不一致時以 22 為準，並回報差異。

**狀態標記**（每段都用這五種，D-U05 的分類）：

| 標記 | 意思 |
|---|---|
| 【已定】 | Owner 已決定的規則，附 22 的出處 |
| 【現況】 | 已驗證的 Live 行為或已發布程式（附證據層） |
| 【靜態】 | 靜態原始碼或歷史匯出證據，未在今日 Live 重驗 |
| 【待核對】 | 有來源但尚未逐項核對，或現況與文字可能不一致 |
| 【未來】 | 擴充方向，尚未設計或核准 |

另外 **【未取得】** 表示沒有可用來源；未取得不等於 0，也不等於「沒有」。

<a id="bp-overview"></a>
## 1. 全貌（漏斗第一層）

Universal KM 是對**正在使用的 Live 作業系統**的完整說明與延伸，不是另一套新規則【已定 D-U05】。Excel 盤點是說明來源之一；Excel 文字公式不能直接拿去改程式；Live 行為是「現在怎麼做」的證據，不保證它正確。

漏斗由上而下：

| 層 | 問的問題 | 本檔章節 |
|---|---|---|
| 1 全貌 | 系統做什麼、分幾條主線 | §1 |
| 2 組織／公司 | 誰擁有庫存與交易、誰可以操作 | §2 |
| 3 站點／履約 | 在哪裡賣、誰出貨 | §3 |
| 4 倉庫與權利 | 貨在哪、歸誰、能不能用 | §4 |
| 5 流程分支 | 規劃、下單、出貨、收貨、退貨怎麼串 | §5（細節在 [02](02-business-rules-and-workflows.md)） |
| 橫向 | 資料契約、環境、UI／UX | §6（細節在 [03](03-data-contracts-and-integrations.md)） |

<a id="bp-four-categories"></a>
**四大分類與三份大全的對照**（2026-12-16 歷史版；目前網頁仍用此分類，本輪 MD 新入口改見 [§8 七大核心原則](#bp-seven-principles)，不是另一份規則表。*12-17 更正：* 本機網頁 `one-preview-1` 已改用七大核心原則，「目前網頁仍用此分類」是 12-16 當時的敘述；本表只作歷史對照）：

| 四大分類 | 01 本檔 | 02 業務規則與流程 | 03 資料契約與整合 |
|---|---|---|---|
| 公司與責任 | [§2 組織](#bp-organization)、[公司](#bp-companies)、[角色](#bp-roles) | [跨公司](02-business-rules-and-workflows.md#wf-cross-company) | [來源權威](03-data-contracts-and-integrations.md#dc-authority)（公司由權威實體決定） |
| 站點與海外倉 | [§3 站點](#bp-sites)、[履約](#bp-fulfilment)、[§4 倉庫與權利](#bp-warehouses) | [退貨與整新](02-business-rules-and-workflows.md#wf-returns) | [業務概念](03-data-contracts-and-integrations.md#dc-concepts)、[外部整合](03-data-contracts-and-integrations.md#dc-integrations) |
| 供應鏈（工廠下單、出貨） | [§5 流程總覽](#bp-flows) | [閉環](02-business-rules-and-workflows.md#wf-loop)、[規劃](02-business-rules-and-workflows.md#wf-planning)、[AI Plan](02-business-rules-and-workflows.md#wf-ai-plan)、[下單](02-business-rules-and-workflows.md#wf-request)、[出貨](02-business-rules-and-workflows.md#wf-shipping)、[收貨](02-business-rules-and-workflows.md#wf-receiving) | [寫入結果](03-data-contracts-and-integrations.md#dc-writers)、[狀態契約](03-data-contracts-and-integrations.md#dc-state-contracts) |
| 系統治理與規範 | [現在與未來](#bp-current-vs-future)、[UI／UX](#bp-ui-ux)、[環境](#bp-environments)、[待答](#bp-open-questions) | — | [三層](03-data-contracts-and-integrations.md#dc-three-layers)、[讀取完整性](03-data-contracts-and-integrations.md#dc-read-integrity)、[環境隔離](03-data-contracts-and-integrations.md#dc-environments) |

規則仍只在 22 維護；上表每格只指到摘要所在章節。

<a id="bp-current-vs-future"></a>
### 1.1 現在的系統與未來的系統

| 面向 | 現況【現況／靜態】 | 準備中 | 未來【未來】 |
|---|---|---|---|
| 前端 | GitHub Pages 靜態頁 | — | — |
| 後端 | Apps Script Web App（`doPost` 單一入口） | Phase 2 文件、合成 fixtures、結構測試 | Server（WP-1a 起），未授權開工 |
| 資料 | Google Sheets 分頁（舊匯出約 103 tabs） | 分類清冊、欄位整合判斷、232 表**歷史草稿**（不是建置清單） | DB，未建立 |

「本輪沒有改程式」不等於「功能從未實作」：出貨、下單、庫存、規劃在 Live 已存在或部分存在。

<a id="bp-organization"></a>
## 2. 組織與公司

<a id="bp-companies"></a>
### 2.1 公司

| 公司 | 角色 | 狀態 |
|---|---|---|
| KM | 營運公司之一，擁有自己的站點與庫存帳 | 【已定 D-U01／D-U02】 |
| ResUS | 營運公司之一 | 【已定 D-U02】 |
| ResTW | 營運公司之一；台灣與中國工廠的庫存屬 ResTW，可供所有公司使用 | 【已定 D-1、D-U06】 |
| KT | KM 美國公司的台灣子公司，**獨立公司**，有獨立庫存（例如樣品）；母子關係不代表庫存合併 | 【已定 D-U06】 |

- 跨公司操作：同一職能角色可以處理 KM、ResUS、ResTW 三家【已定 D-U02】。不自動擴大到 KT，也沒有宣告 KT 被禁止【已定 D-U06】。
- KT 的交易與開帳「可能也會有」：只記為可能需求，不是已核准功能【已定 D-U06，範圍限記錄】。
- 公司間結算：會做，但排在後面；現在先保留日後結算需要的事實，不做財務分錄【已定 D-1】。

<a id="bp-roles"></a>
### 2.2 角色與公司是兩個維度

【已定 22 §0.6 題 4、D-U02】

- **角色**決定能做什麼動作；**公司**由業務實體（站點、Plan、Shipment 等）決定，由後端推導，不是看操作人屬於哪家公司，也不能只信前端送來的 company。
- 一人一個跨公司角色，不建三份公司角色，不需切換角色；未列出的動作一律拒絕；保留每人帳號與操作紀錄。
- 已開放角色：營運專員、採購、船務（可 Confirm）、營運長、管理員。以後才開放：營運採購主管、執行長、財務長、財務。
- 主管角色開放前，一層營運長（或管理員）核准即可（P-1 暫行）【已定 22 Already decided】。
- 【現況／靜態】角色政策已答 ≠ RBAC 已實作。Phase 1 GS 仍從請求內容取得操作人，只檢查共用 session 與部署層動作白名單（[06 §0.5](evidence/UNBUNDLED-REFERENCES.md#ref-cdd49a800127f08a)）。
- 【待核對】KT 的主檔、角色、交易路由對照（主 MD [§15](evidence/canonical/PHASE2_ENTERPRISE_ERP_ROADMAP_20261028.md#meeting-20261216-1500) 尚待驗證列）。

<a id="bp-sites"></a>
## 3. 站點與履約

站點的粒度是「公司＋國家（或規劃區域）＋marketplace」【靜態：舊匯出 `marketplaces` 表】。逐站對照見主 MD [§14.2 草稿](evidence/canonical/PHASE2_ENTERPRISE_ERP_ROADMAP_20261028.md#site-fulfilment-draft)；本檔不重抄。

| 主題 | 內容 | 狀態 |
|---|---|---|
| 舊匯出總量 | 16 個站點；公司 KM 8、ResTW 5、ResUS 3，沒有 KT；履約 platform 9、self 5、hybrid 2 | 【靜態】不是今日 Live |
| 有完整出處的站點 | 7 組（見 §14.2） | 【靜態】 |
| 其餘 9 站的公司對照、16 站逐列履約類型 | — | 【未取得，12-16 歷史】12-17 已唯讀核對站點及 Listing 主檔，由 [§9](#bp-live-network-20261217) 取代本列缺口；站點與倉的完整服務映射仍未取得 |
| US Target Plus | 屬 KM，可共用 KM US 海外 3PL 庫存；沿用既有分配公式 | 【已定 22 Already decided】 |
| EU | Live 規劃目前以 ResTW／EU／Amazon 一個範圍執行 | 【現況】；粒度見下方問題 Q1 |
| KT 銷售站點 | 舊匯出沒有 | 【未取得】；見問題 Q2 |

<a id="bp-fulfilment"></a>
### 3.1 履約方式決定庫存權威

【已定 D-2】依實際履約方式／倉型決定，不只看 marketplace 一欄：

- Amazon 平台倉 → Amazon 報表為準。
- Walmart 平台倉 → Walmart 報表為準；Walmart 串接目前只是計畫，沒接通前**不是 0**，是未知。
- 由海外倉出貨的站點（含 Walmart 海外倉出貨 SKU）→ 系統 3PL 庫存為準。
- 例外：KM／US／KM Walmart 零平台庫存（PD-18），只適用規劃規則 OP-54～OP-56 的條件。

自配送站點的倉成員：同公司、同國家、啟用中、非工廠、condition 合格的 3PL 倉【靜態：規劃規則 SI-07】；明確成員名單還是自動產生，見 22 的 PD-02（待 Owner）。

<a id="bp-warehouses"></a>
## 4. 倉庫與庫存權利

| 規則 | 狀態 |
|---|---|
| 公司綁倉：每個邏輯倉綁一家公司；同一實體倉可拆成多筆紀錄，例如同一實體倉同時有「某倉」與「KM 某倉」兩筆 | 【已定 D-U01；22 §0.8】 |
| 倉名現在以 Live DB 為主，暫不改名、拆併、遷移；Excel 的代碼不是已核對的 Live ID | 【已定 D-U06】 |
| 工廠庫存屬 ResTW，所有公司可用；每筆異動分別記「需求公司」與「庫存所有公司」 | 【已定 D-1】；【現況，靜態】已部署的工廠分配仍是 CN 共用、TW 只給 ResUS——「已決定、待實作」，何時實作另定（22 §0.7 補記） |
| New 與 Like New 同一主 SKU，分倉保存；池鍵＝倉＋主 SKU；不合併 | 【已定 22 §0.13】 |
| 工廠只出 New；Like New 不參與規劃 | 【已定 22 Already decided】 |
| 異動紀錄與匯入報表快照分開保存 | 【已定 22 §0.11 A3】 |
| 已預留的供應不重複使用；缺 ETA 不猜日期，也不回補供應池 | 【現況】規劃規則 |
| 「系統 3PL 庫存」實際對到哪張表、哪個欄位 | 【待核對】22 §0.7 |

<a id="bp-flows"></a>
## 5. 流程分支總覽

細節（輸入、來源、前置條件、動作、結果、例外、後續）在 [02](02-business-rules-and-workflows.md)。這裡只列主線與**不能混為一談**的層級：

```
需求／FC → Calculate（缺口）→ AI Plan（草稿）→ 人工核對 → Send（Request）→ PO → 工廠完工
       → 配置／Shipping Plan → Shipment Confirm → 在途 → 收貨 → 可用庫存 → 銷售
                                                                   ↘ 退貨 → Like New 倉 → 再販售
```

| 動作 | 產出 | 不等於 |
|---|---|---|
| Calculate | 缺口結果（某個 run／cycle） | 不產生草稿 |
| AI Plan | 下單草稿 | 不是已送出 |
| Send | Request（下單） | 不是 PO 已建立或已完工 |
| Shipping Plan 提交 | 出貨計畫 | 不是已出貨 |
| Shipment Confirm | 庫存異動與出貨事實 | 不是已收貨 |

<a id="bp-cross-cutting"></a>
## 6. 橫向標準

<a id="bp-ui-ux"></a>
### 6.1 UI／UX

【已定 D-U04】UI／UX 品質是全系統標準：專業、品牌一致、實用與互動兼顧。

- 這是品質要求，**不是**已核准的全公司設計系統。本機畫布原型用的色碼與元件屬工程設計，不寫成 Owner 已核准規格。
- 共通要求（工程建議，引用既有做法）：錯誤、未知、保存中狀態要能辨識；必要資訊不能只放在 hover；鍵盤與窄螢幕可用。
- 本機 3D 全貌與分類探索（[README](evidence/UNBUNDLED-REFERENCES.md#ref-2217a9ac2cd0c9e3)，Codex 實作）只是閱讀入口：位置是架構排版，**不是**倉庫地理位置、物流即時狀態或庫存量；狀態標籤沿用節點的 status，不取代本檔與 22 的分層。它不是 Live 介面，也沒有放進任何 Pages 發布（主 MD [§21](evidence/canonical/PHASE2_ENTERPRISE_ERP_ROADMAP_20261028.md#release-3d-update-20261216)）。
- *12-16 晚間：* 畫布 `canvas-3d-4` 新增銀河式全貌、點擊聚焦與「已定內容／藍圖規則／落地狀態／待確認」分層；版式 v1（標題 32～14 px、內文 14 px、標籤 12 px）是**本機工程展示基準**，不是 Owner 已核准的全系統字型或色碼（主 MD [§24](evidence/canonical/PHASE2_ENTERPRISE_ERP_ROADMAP_20261028.md#release-shipment-prep-20261216)）。

<a id="bp-environments"></a>
### 6.2 環境

Live／Sandbox／Local Server 的目標是共同程式基準一致、環境設定與資料隔離；目前**不一致**。見 [03 §7](03-data-contracts-and-integrations.md#dc-environments) 與主 MD [§18](evidence/canonical/PHASE2_ENTERPRISE_ERP_ROADMAP_20261028.md#three-env-inventory-20261216)。本機畫布、3D 套件與 vendor 檔只存在 Main 工作區，**不是**三環境同步的證據。

<a id="bp-open-questions"></a>
## 7. 本層待 Owner 回答（不阻擋其他整理）

| ID | 問題 | 目前理解 | 推薦 | 影響 |
|---|---|---|---|---|
| Q1 | EU 是一個規劃站點，還是拆成各國？ | Live 以 EU 一個範圍規劃；Excel 另列各國站點與倉 | 維持一個規劃站點，各國當出貨目的地。邊界：統一規劃**不代表**各國、不同公司、不同 condition 的庫存可以相加，也不等於「先用法國估運費」 | EU 的 FC、配給、倉對應要幾組 |
| Q2 | KT 有沒有自己的銷售站點？ | 舊匯出沒有 KT 站點 | 先把 KT 庫存當不進銷售規劃的獨立庫存。這是**建議**，不是拒絕規則；KT 若有銷售再列站點 | 補貨、下單規劃是否包含 KT |

出處：主 MD [§14.2](evidence/canonical/PHASE2_ENTERPRISE_ERP_ROADMAP_20261028.md#site-fulfilment-draft)。其他尚未答的業務題（D-3、D-5、PD 系列、P 系列）在 22 §2、§3，不在本層重問。

<a id="bp-seven-principles"></a>
## 8. 企業架構與作業指南：七大核心原則

**一句話定位：以 Kitchen Mama 現有營運系統為基礎，讓企業知識、業務執行、資料與人員／AI 協作連成可審核、可追溯的閉環。**

本輪依 Owner 2026-12-17 直接補充整理。已確認的方向見唯一主節 [D-U09～D-U12](evidence/canonical/docs/phase2/preparation/22-owner-decision-pack.md#owner-blueprint-20261217)；七項名稱與分支是本輪工程整理版，可以繼續調整。不是七個固定功能、七個服務、七個資料庫，也不限制未來模組數量。

<a id="bp-enterprise-vision"></a>
### 8.1 不只是一份簡報

- **已明述方向：** All-in-One 企業 ERP、知識／資源中心與內部 AI Agent 協作；人員能快速找到資料、審核建議、發出指令與派任務給同事。
- **要串起的主線：** 預測／活動 → 缺口／風險 → 補貨／下單 → 審批 → 生產／出貨 → 收貨／庫存 → 銷售／廣告／獲利 → 下一輪建議。
- **簡報同時服務：** 企業全貌、作業手冊、SOP／資源查找、內部討論與 note、已定內容及未來路線；不是只列功能介紹或待答問題。
- **不變的基礎：** 既有 Live、已定公司與角色、來源權威及庫存權利不因新名稱／3D／Agent 而重寫。功能是否已完成要逐項附證據，不能用一個「全自動」包辦。
- **落地順序：** 先補全架構、規則與流程契約，穩定主線與資料，再受控擴充 Agent。Excel B1 提到未來 Supabase 方向；Schema、服務方案與遷移仍待設計，不把附件的技術清單當既定選型。

### 8.2 七項如何找內容

| # | 核心原則 | 一句話用途 | 正文入口 |
|---|---|---|---|
| 1 | 品牌文化、公司組織與責任 | 我們是誰、誰擁有什麼、誰負責什麼 | [組織與責任](#bp-core-governance) |
| 2 | 商業規則與供應鏈計算 | 同一件事應該怎麼算，依哪份規則 | [規則與計算](#bp-core-rules) |
| 3 | 系統、資料與統一視覺準則 | 系統如何一致、安全、可驗證地運作 | [系統準則](#bp-core-standards) |
| 4 | 營運工作流、審批與任務 | 誰在何時做什麼，怎麼交接和完成 | [Workflow](#bp-core-workflows) |
| 5 | 全球站點、海外倉與市場營運 | 在哪裡賣、怎麼履約、今天有哪些事 | [全球營運](#bp-core-global) |
| 6 | 產品線、工廠與供應網絡 | 產品從哪來、由誰供應與運送 | [供應網絡](#bp-core-supply) |
| 7 | 營運洞察、風險預警與 AI 協作 | 哪裡異常、要做什麼、如何追蹤結果 | [洞察與協作](#bp-core-intelligence) |

每個主題只有一個主要歸屬，其他分類透過關聯連過去。例如 SKU 成本公式屬 2、SKU／供應商主檔屬 6、站點的成本結果入口屬 5、異常提醒屬 7；不各寫一套利潤公式。

<a id="bp-core-governance"></a>
### 8.2.1 品牌文化、公司組織與責任

**分支：** 品牌文化／公司定位；公司與子公司；部門與職能角色；操作與審批責任；教育訓練／員工資源。

**已定／明述：** [公司](#bp-companies)、[角色](#bp-roles)、D-U01／02／06。一個跨公司職能角色，不因組織圖再建多套公司角色；公司擁有權、需求公司與操作者分開。品牌使命、價值觀原文尚未提供，不代寫成官方文化。

**落地狀態：** Excel E 欄是職能用途的藍圖；正式 RBAC 與新職位開放仍依 22，不因「高階主管」或新組織圖自動增加寫入／核准權限。

<a id="bp-core-rules"></a>
### 8.2.2 商業規則與供應鏈計算

**分支：** 日均銷售／FC／活動／Target；缺口與期限；平台／自配送的可用供給；海外倉／工廠／Ongoing 配給；來源時點與跨公司剩餘；報價、成本與獲利。

**已定／明述：** 原公式與對照見 [02 §9.2～9.3](02-business-rules-and-workflows.md#wf-blueprint-calculations)。18／30／45／90 天缺口、60 天在途顯示、當月剩餘與未來月份、FC 比例／整數及供給守恆各自有範圍；不能混成一個天數或重複扣庫存。

**落地狀態：** 保留現有唯一計算引擎與 22／規劃規則來源；Excel 的敘述與已定月份規則有差異時，先列異文。成本獲利是新增藍圖，不預先發明財務公式。

<a id="bp-core-standards"></a>
### 8.2.3 系統、資料與統一視覺準則

**分支：** 資料／主鍵／來源權威；API 與讀寫契約；權限／稽核／冪等；環境隔離與版本；錯誤／未知／保存狀態；色彩、文字層級、元件與 2D／2.5D／3D 體驗。

**已定／明述：** D-U04 的品牌品質、E1／E2 的未知與證據邊界，以及 [03](03-data-contracts-and-integrations.md)。規則回答「怎麼算」，本項回答「系統怎麼守住它」，不承接整條採購或出貨 SOP。

**落地狀態：** 既有版式 v1 是工程展示基準；不因附件偏好就把深藍主題、React、Cesium 或字型當全系統定案。共同程式基準一致與環境／資料隔離仍是目標，不是已同步。

<a id="bp-core-workflows"></a>
### 8.2.4 營運工作流、審批與任務

**分支：** 規劃／FC；補貨與出貨；Request／PO／工廠收貨；運輸／目的倉收貨；活動分析；跨部門任務；審批、退回、異常與通知。

**已定／明述：** Workflow 獨立於系統規範。完整節點、API／手動分支、每日／每週／每月節奏，見 [02 §9](02-business-rules-and-workflows.md#wf-enterprise-playbook)。每個步驟要能回答「輸入、前置條件、負責人、審核人、輸出、完成證據、例外、下一步」。

**落地狀態：** 現有主線已部分存在；Google Chat／Email、每月排程、員工派任務與跨流程自動銜接不一概宣稱已接通，也不直接建立 trigger 或寄信。

<a id="bp-core-global"></a>
### 8.2.5 全球站點、海外倉與市場營運

**分支：** 全球地圖；公司／市場／Marketplace；站點日報與待辦；上架與維護；庫存、補貨、銷售、廣告、活動與成本獲利；平台倉／3PL 的服務關係。

**已定／明述：** 地圖以站點為入口，點進去是站點營運工作空間，不只是一張庫存表。站點與倉庫是不同實體，工廠不是海外倉；同公司同國家只能提示候選關聯，不能自動認定是已核准庫存成員。

**落地狀態：** [§9 本輪主檔核對](#bp-live-network-20261217) 補全站點來源；完整服務關係、地理座標、即時報告與地圖尚未完成。EU 規劃粒度與 KT 銷售範圍仍保留原待答，不自行拆國或排除。

<a id="bp-core-supply"></a>
### 8.2.6 產品線、工廠與供應網絡

**分支：** 品牌／產品線／系列／主 SKU／Listing；工廠；供應商；生產／品質／工廠庫存；物流商／貨代／路線／報價；SKU 站點成本與獲利。

**已定／明述：** [D-U11](evidence/canonical/docs/phase2/preparation/22-owner-decision-pack.md#du-11) 新增常態與促銷後成本／獲利監控；[02 §9.6](02-business-rules-and-workflows.md#wf-sku-profitability) 定義需求範圍。節點關聯要可追溯至主檔／單據，不把工廠、採購供應商、物流服務商視為同一種身分。

**落地狀態：** 本輪三張主檔可以核對工廠倉，不能據此補造所有供應商、物流商、產品線的正式關係；這些名單仍需相應權威來源。

<a id="bp-core-intelligence"></a>
### 8.2.7 營運洞察、風險預警與 AI 協作

**分支：** 每日摘要／主管監控；缺貨、積壓、交期與物流異常；跨站點分析；員工任務與結果；通知／文件自動化；知識檢索與 Agent；情境模擬。

**已定／明述：** 人員聚焦審核與決策、發指令與派任務；未來 AI 能協助找資料與做事。建議、草稿、已核准命令、已執行收據與任務完成是不同狀態。

**工程建議／未來：** Agent 沿用相同權限、公司 scope、正式 API 與審批；模擬與真實寫入分離。任務完成不能只靠同事或模型說「完成」，應連到對應成果／單據證據，見 [03 §9](03-data-contracts-and-integrations.md#dc-enterprise-experience)。Digital Twin 是可探索的長期提案，不是現有能力或新階段授權。

<a id="bp-live-network-20261217"></a>
## 9. 全球布局：本輪 Live 主檔核對

**12-21更新：** [最新名稱清單](LIVE-NETWORK-20261221.md#live-network-20261221)已依Owner指定主檔重讀，16站點使用Marketplace display name；12海外倉、2工廠使用Warehouse name，依warehouse_type排除FBA。下列12-17內容作歷史，來源庫存與服務映射不因此已驗收。

【唯讀現況，2026-12-17】只讀 `marketplaces`、`marketplace_skus`、`warehouses` 的識別、公司／國家、狀態、履約與用途欄；不讀價格、庫存量、交易、地址或聯絡資料。16 個站點登記（皆 active），公司分布 KM 8、ResTW 5、ResUS 3。這次是實際主檔讀取，不是重用舊匯出；也不是全業務驗收或原子快照。

| 公司 | 國家／規劃區域 | Marketplace | 站點主檔履約 | 來源列 |
|---|---|---|---|---|
| ResUS | US | Amazon | 平台 | `marketplaces!B2:J2` |
| ResUS | US | EBay | 自配送 | `marketplaces!B3:J3` |
| ResUS | US | Walmart | hybrid | `marketplaces!B4:J4` |
| KM | US | Shopify | 自配送 | `marketplaces!B5:J5` |
| KM | US | KM Amazon | 平台 | `marketplaces!B6:J6` |
| KM | CA | KM Amazon | 平台 | `marketplaces!B7:J7` |
| KM | US | KM Walmart | hybrid | `marketplaces!B8:J8` |
| KM | US | Wayfair | 自配送 | `marketplaces!B9:J9` |
| KM | US | Target | 自配送 | `marketplaces!B10:J10` |
| KM | US | Newegg | 平台 | `marketplaces!B11:J11` |
| ResTW | UK | Amazon | 平台 | `marketplaces!B12:J12` |
| ResTW | EU | Amazon | 平台 | `marketplaces!B13:J13` |
| ResTW | CA | Amazon | 平台 | `marketplaces!B14:J14` |
| ResTW | JP | Amazon | 平台 | `marketplaces!B15:J15` |
| ResTW | AU | Amazon | 平台 | `marketplaces!B16:J16` |
| KM | US | Target Plus | 自配送 | `marketplaces!B17:J17` |

**往下看 Listing 與倉：**

- 本輪 Listing 範圍內 `marketplace_id` 都能連回站點，重複的公司／國家／marketplace 欄位也與該站點一致；不等於所有權限或供給關聯均通過。
- hybrid 不可整站套同一套庫存權威：本輪 ResUS Walmart 的 Listing 為自配送；KM Walmart 同時存在平台與自配送 Listing。實際判定仍要帶 Listing／condition 與既有例外規則。
- 登記 active 不等於有可規劃 Listing。部分站點本輪沒有 Listing；不能推論永久停用，也不能據此保證 AI Plan READY。
- 倉庫表是邏輯紀錄；同代碼可跨公司重複，名稱／代碼不能當唯一所有權鍵。本輪工廠倉歸 ResTW；不把 KT 的樣品庫存與它合併。
- `warehouse_type=FBA` 在本輪資料也包含 marketplace 為 Walmart／KM Walmart 的紀錄，因此圖上暫稱「平台倉紀錄」，不全標成 Amazon FBA，也不改寫 Live 類型。
- 三張表沒有足以證明所有「某 Listing 綁哪個 warehouse_id」的明確關係；國家／公司相符不是授權、預留或跨公司移轉證據。EU 也不能從倉國家自行選一個國家代替整區。
- 具名工廠／3PL、Listing 數量與資料品質核對留在[私有主檔對照](evidence/UNBUNDLED-REFERENCES.md#ref-93d182152a0d5a3e)。它被 Git 忽略，不嵌入公開 Pages／3D 節點資料。

<a id="bp-source-coverage"></a>
## 10. 「流程架構」全內容去向

本輪唯讀核對 Owner 指定最新版工作簿：有效文字 A1:E14，共 44 個非空儲存格；格式範圍 A1:E16 的最後兩列為空。D 欄只有 D3「規範」表頭，**沒有逐列規範正文**，不得假裝已填滿。以下覆蓋全部非空格，不代表每個藍圖功能都已上線。

| 原文儲存格 | 內容 | 本簡報／大全入口 |
|---|---|---|
| `A1:B1` | 企業定位、閉環、自動化、Agent／DB 方向 | [§8.1](#bp-enterprise-vision)、[03 §9](03-data-contracts-and-integrations.md#dc-enterprise-experience) |
| `A2:B2` | 單一角色、公司歸屬 | [§2](#bp-organization)、D-U02／06 |
| `B3:E3` | Workflow／Logic／規範／角色的欄位結構 | [02 §9.1](02-business-rules-and-workflows.md#wf-blueprint-source-contract) |
| `A4:C4`、`E4` | 出貨路徑、四種補貨情境、規劃時程、角色 | [出貨完整路徑](02-business-rules-and-workflows.md#wf-shipment-playbook)、[計算](02-business-rules-and-workflows.md#wf-blueprint-calculations)、[角色](02-business-rules-and-workflows.md#wf-blueprint-role-map) |
| `A5:C5`、`E5` | 下單／PO／收貨／FIFO／配給／月份與角色 | [下單完整路徑](02-business-rules-and-workflows.md#wf-purchase-playbook)、[計算](02-business-rules-and-workflows.md#wf-blueprint-calculations)、[角色](02-business-rules-and-workflows.md#wf-blueprint-role-map) |
| `A6:B6`、`E6` | Campaign 建立、監控及 Review 分析 | [營運輔助流程](02-business-rules-and-workflows.md#wf-supporting-playbook)、[角色](02-business-rules-and-workflows.md#wf-blueprint-role-map) |
| `A7:B7`、`E7` | Tracking／ETA／位置／收貨／歷史與文件 | [出貨後追蹤](02-business-rules-and-workflows.md#wf-shipment-followup)、[角色](02-business-rules-and-workflows.md#wf-blueprint-role-map) |
| `A8:C8`、`E8` | 工廠／海外庫存查詢與比例分配 | [計算](02-business-rules-and-workflows.md#wf-blueprint-calculations)、[輔助流程](02-business-rules-and-workflows.md#wf-supporting-playbook)、[角色](02-business-rules-and-workflows.md#wf-blueprint-role-map) |
| `A9:B9`、`E9` | Site Inventory 的 SKU／Marketplace 維護 | [輔助流程](02-business-rules-and-workflows.md#wf-supporting-playbook)、[角色](02-business-rules-and-workflows.md#wf-blueprint-role-map) |
| `A10:B10`、`E10` | SKU 主檔／區域版本 | [SKU 成本獲利擴充](02-business-rules-and-workflows.md#wf-sku-profitability)、[角色](02-business-rules-and-workflows.md#wf-blueprint-role-map) |
| `A11:B11`、`E11` | 倉內服務、Carrier 報價、預估／實際費用 | [輔助流程](02-business-rules-and-workflows.md#wf-supporting-playbook)、[角色](02-business-rules-and-workflows.md#wf-blueprint-role-map) |
| `A12:B12`、`E12` | Administration | [輔助流程](02-business-rules-and-workflows.md#wf-supporting-playbook)、[角色](02-business-rules-and-workflows.md#wf-blueprint-role-map) |
| `A13:B13`、`E13` | Training：SKU／供應鏈／公司 | [輔助流程](02-business-rules-and-workflows.md#wf-supporting-playbook)、[角色](02-business-rules-and-workflows.md#wf-blueprint-role-map) |
| `A14:B14`、`E14` | General：公司站倉／組織／供應商／財務 | [輔助流程](02-business-rules-and-workflows.md#wf-supporting-playbook)、[角色](02-business-rules-and-workflows.md#wf-blueprint-role-map) |

原文公式符號、Ongoing 時點、審批角色與現行引擎不能靠摘要消除差異，見 [02 的差異登記](02-business-rules-and-workflows.md#wf-blueprint-differences)。

<a id="bp-naming-options"></a>
## 11. 系統命名：歷史候選（現已暫選 ONE）

| 候選 | 中文定位／意象 | 適合的品牌表達 |
|---|---|---|
| **Kitchen Mama NEXUS** | 企業智慧營運中樞；讓人、知識、資料與流程相連 | 最符合環環相扣、未來可擴充的整體平台；本輪首選 |
| **Kitchen Mama ORBIT** | 企業營運宇宙；多個站點與業務主線協同運作 | 最接近「KM 宇宙」與全球探索的記憶點 |
| **Kitchen Mama ONE** | 一體化企業作業平台 | 最直觀、易向員工說明 All-in-One 的共同入口 |

以上是前一輪創意提案，未做商標／域名可用性查核；當時尚未選名。最新暫用選擇見下節，不因此重命名 KMOS、repo、API、資料表、節點 ID 或現有筆記。

<a id="bp-working-name"></a>
### 11.1 暫用名稱：Kitchen Mama ONE

【已定：暫稱】Owner 於 2026-12-17 直接答覆暫時接受 **Kitchen Mama ONE**，之後可以再改。這輪只同步簡報、3D、畫布及指南的顯示名稱；不是永久命名、商標結論或技術 ID 遷移。

七大核心原則同步到本機頁面；每一項先呈現簡明用途，再列已定內容、藍圖流程、落地證據與待確認。原 34 個 nodeId、筆記 schema 與 localStorage key 保留，新增分支只新增 ID。原表 44 個非空格的頁面去向可在「系統、資料與統一視覺準則 → 流程架構完整來源索引」逐列點選。
