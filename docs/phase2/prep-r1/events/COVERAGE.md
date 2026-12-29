# 覆蓋率與來源對照

372 個穩定 ID 全數列出，沒有新增、改名或刪除。這是 AI 候選覆核，Owner 與 Codex 驗收欄全部空白，可套用全部為 FALSE。

## 總數

| 項目 | 數量 | 計數方式 |
|---|---:|---|
| 穩定 ID | 372（不重複 372） | EVENTS-BY-PAGE.csv 每列一個 |
| 業務動作 | 150 | row_type = ACTION |
| 工程控制分組 | 222 | row_type = UNLINKED_CONTROL_GROUP |
| 覆核儲存格 | 2232 | 372 × 6，每格都有狀態、來源、理由 |
| CSV 與工作簿「工程原表」差異 | 0 | 372 列 × 39 欄逐格比對 |
| 控制 ID | 不重複 1551；引用 1635 次 | 同一控制可出現在多個事件 |
| 接線未知的控制 | 295 | unknown_count 加總，交工程追查 |
| 複合動作 | 45 | 保留原 ID，標記待拆分 |

## 狀態定義

- 確（CONFIRMED）：最新 Owner 來源直接點名，且與較舊草稿無相反規定。仍未驗收。
- 候（PROPOSED）：有來源，但需要推定、對照，或已由新來源取代舊草稿。
- 衝（CONFLICT）：來源互相矛盾，並列不擇一。
- 未（UNKNOWN）：沒有足夠來源；不代表允許、拒絕或不需核准。
- 工（NOT_BUSINESS_REVIEW）：工程或系統控制，不足以判斷業務。

## 業務動作六欄狀態（150 列）

| 欄位 | 確 | 候 | 衝 | 未 | 工 | 合計 |
|---|---:|---:|---:|---:|---:|---:|
| 角色 `owner_role` | 32 | 75 | 35 | 5 | 3 | 150 |
| 動作 `owner_allowed_action` | 32 | 72 | 37 | 6 | 3 | 150 |
| 範圍 `owner_company_site_warehouse_scope` | 0 | 1 | 115 | 31 | 3 | 150 |
| 欄位 `owner_editable_fields` | 6 | 129 | 2 | 10 | 3 | 150 |
| 審批 `owner_approval` | 0 | 20 | 7 | 120 | 3 | 150 |
| 分離 `owner_sod` | 0 | 7 | 0 | 140 | 3 | 150 |
| 合計 | 70 | 304 | 196 | 312 | 18 | 900 |

222 組工程控制 × 6 欄 = 1332 格，全部為「工」。

## 每頁統計

儲存格統計只計業務動作。

| 頁面 | 動作 | 控制組 | 確 | 候 | 衝 | 未 | 工 |
|---|---:|---:|---:|---:|---:|---:|---:|
| 出貨計畫審查（shipping-plan） | 15 | 8 | 5 | 34 | 23 | 28 | 0 |
| 出貨單總覽（shipping-history） | 22 | 10 | 13 | 35 | 39 | 39 | 6 |
| 全球物流追蹤（global-logistics-map） | 9 | 4 | 8 | 16 | 12 | 18 | 0 |
| 站點庫存（inventory-replenishment） | 21 | 17 | 10 | 30 | 33 | 47 | 6 |
| 出貨分組設定（shipment-grouping） | 2 | 1 | 2 | 4 | 0 | 6 | 0 |
| 物流報價表（carrier-rate-card） | 5 | 14 | 4 | 9 | 2 | 15 | 0 |
| 共用導覽與登入介面（SHELL） | 0 | 7 | 0 | 0 | 0 | 0 | 0 |
| 自動排程（automation-schedule） | 3 | 1 | 4 | 5 | 0 | 9 | 0 |
| 活動總覽（campaign-overview） | 0 | 5 | 0 | 0 | 0 | 0 | 0 |
| 促銷監控（campaign-risk） | 1 | 7 | 2 | 1 | 1 | 2 | 0 |
| 工廠庫存（factory-stock） | 5 | 11 | 2 | 11 | 3 | 14 | 0 |
| 預測管理（fc-summary） | 6 | 16 | 2 | 14 | 8 | 12 | 0 |
| 預測頁面（未啟用）（forecast） | 0 | 5 | 0 | 0 | 0 | 0 | 0 |
| 匯率表（fx-rate-book） | 1 | 2 | 0 | 3 | 0 | 3 | 0 |
| 首頁（home） | 0 | 2 | 0 | 0 | 0 | 0 | 0 |
| 海外倉作業預覽（overseas-ops-preview） | 0 | 3 | 0 | 0 | 0 | 0 | 0 |
| 海外倉庫存（overseas-stock） | 3 | 9 | 2 | 7 | 2 | 7 | 0 |
| 密碼管理（password-management） | 0 | 1 | 0 | 0 | 0 | 0 | 0 |
| 產品策略看板（暫存版本）（product-strategy-board） | 0 | 7 | 0 | 0 | 0 | 0 | 0 |
| 採購單總覽（purchase-order-list） | 2 | 4 | 2 | 4 | 2 | 4 | 0 |
| 採購單工作區（purchase-order-overview） | 7 | 3 | 4 | 16 | 9 | 13 | 0 |
| 訂單規劃（request-order） | 18 | 5 | 6 | 42 | 24 | 36 | 0 |
| 採購需求草稿（request-order-draft） | 12 | 10 | 2 | 28 | 26 | 16 | 0 |
| 銷售展望（sales-outlook） | 0 | 2 | 0 | 0 | 0 | 0 | 0 |
| 站點優先順序（site-priority） | 1 | 2 | 0 | 3 | 0 | 3 | 0 |
| SKU 產品資料（sku-details） | 2 | 11 | 2 | 3 | 2 | 5 | 0 |
| SKU 產品手冊（sku-handbook） | 0 | 5 | 0 | 0 | 0 | 0 | 0 |
| SKU 站點資料（sku-regional-details） | 2 | 10 | 0 | 1 | 7 | 4 | 0 |
| SKU 站點定價（sku-regional-pricing） | 0 | 1 | 0 | 0 | 0 | 0 | 0 |
| 供應鏈畫布（supplychain） | 0 | 6 | 0 | 0 | 0 | 0 | 0 |
| 共用元件：活動建立器（SHARED:campaign-builder） | 1 | 2 | 0 | 3 | 1 | 2 | 0 |
| 共用元件：工廠可用量提示（SHARED:factory-availability-feedback） | 1 | 1 | 0 | 3 | 0 | 3 | 0 |
| 共用元件：批次匯入（SHARED:import-batch） | 8 | 4 | 0 | 25 | 1 | 22 | 0 |
| 共用元件：地球圖（SHARED:km-globe） | 0 | 2 | 0 | 0 | 0 | 0 | 0 |
| 共用元件：資料傳輸（SHARED:km-transport） | 1 | 1 | 0 | 0 | 0 | 0 | 6 |
| 共用元件：頁面啟閉（SHARED:lifecycle） | 0 | 1 | 0 | 0 | 0 | 0 | 0 |
| 共用元件：多選篩選器（SHARED:multi-select-filter） | 0 | 1 | 0 | 0 | 0 | 0 | 0 |
| 共用元件：密碼存取（SHARED:password-access） | 0 | 2 | 0 | 0 | 0 | 0 | 0 |
| 共用元件：效能觀測（SHARED:perf-observer） | 0 | 1 | 0 | 0 | 0 | 0 | 0 |
| 共用元件：欄寬調整（SHARED:resizable-columns） | 0 | 2 | 0 | 0 | 0 | 0 | 0 |
| 共用元件：資料範圍選擇（SHARED:scope-select-modal） | 0 | 4 | 0 | 0 | 0 | 0 | 0 |
| 共用元件：捲動同步（SHARED:scroll-sync） | 0 | 1 | 0 | 0 | 0 | 0 | 0 |
| 共用元件：站點 SKU 編輯（SHARED:site-sku-editor） | 1 | 3 | 0 | 3 | 1 | 2 | 0 |
| 共用元件：固定表頭（SHARED:sticky-header） | 0 | 1 | 0 | 0 | 0 | 0 | 0 |
| 共用元件：頁籤列（SHARED:tab-rail） | 0 | 1 | 0 | 0 | 0 | 0 | 0 |
| 共用元件：範本匯出（SHARED:template-export） | 0 | 1 | 0 | 0 | 0 | 0 | 0 |
| 共用元件：每週草稿編輯（SHARED:weekly-draft-editor） | 0 | 5 | 0 | 0 | 0 | 0 | 0 |
| 工廠 PO 庫存匯入（頁面歸屬待查）（SHARED:po-factory-import） | 1 | 0 | 0 | 4 | 0 | 2 | 0 |

## 待決題影響的動作

| 題號 | 題目 | 動作數 |
|---|---|---:|
| Q1 | 出貨計畫與採購需求由誰核准 | 19 |
| Q2 | 管理員「最高權限」包含哪些高風險動作 | 33 |
| Q3 | 站點 SKU、價格與稅率各由誰改 | 7 |
| Q4 | 公司範圍 All 是否包含 KT，且是否不再依站點或倉庫限制個人 | 140 |
| Q5 | 船務回報物流位置，算不算「編輯已確認路線」 | 4 |
| Q6 | PM 在「下單」的 Add/Edit 涵蓋到哪裡，採購能否手動新增需求單 | 13 |
| Q7 | 營運專員能否編輯出貨草稿並按 Confirm | 10 |
| Q8 | 庫存調整由誰核准 | 7 |
| Q9 | 誰可以按重算與 AI Plan | 6 |

## 來源

| 代號 | 檔案 | 位置 | 權威 |
|---|---|---|---|
| IMG-R2 | inputs/owner-roles/workflow-1.png | 流程架構 分頁 B2 | OWNER_LATEST |
| IMG-R4B | inputs/owner-roles/workflow-1.png | 流程架構 分頁 B4 | OWNER_LATEST |
| IMG-R4E | inputs/owner-roles/workflow-1.png | 流程架構 分頁 E4 | OWNER_LATEST |
| IMG-R5B | inputs/owner-roles/workflow-2.png | 流程架構 分頁 B5 | OWNER_LATEST |
| IMG-R5E | inputs/owner-roles/workflow-2.png | 流程架構 分頁 E5 | OWNER_LATEST |
| IMG-R6E | inputs/owner-roles/workflow-2.png | 流程架構 分頁 B6、E6 | OWNER_LATEST |
| IMG-R7B | inputs/owner-roles/workflow-2.png | 流程架構 分頁 B7 | OWNER_LATEST |
| IMG-R7E | inputs/owner-roles/workflow-3.png | 流程架構 分頁 E7 | OWNER_LATEST |
| IMG-R8 | inputs/owner-roles/workflow-3.png | 流程架構 分頁 B8、E8 | OWNER_LATEST |
| IMG-R9 | inputs/owner-roles/workflow-3.png | 流程架構 分頁 B9、E9 | OWNER_LATEST |
| IMG-R10 | inputs/owner-roles/workflow-4.png | 流程架構 分頁 B10、E10（前段角色見 workflow-3.png） | OWNER_LATEST |
| IMG-R11 | inputs/owner-roles/workflow-4.png | 流程架構 分頁 B11、E11 | OWNER_LATEST |
| IMG-R12 | inputs/owner-roles/workflow-4.png | 流程架構 分頁 B12、E12 | OWNER_LATEST |
| OD-Q4 | OWNER-DECISIONS.md | Q4 | OWNER_LATEST |
| OD-Q5 | OWNER-DECISIONS.md | Q5 | OWNER_LATEST |
| OD-Q6 | OWNER-DECISIONS.md | Q6 | OWNER_LATEST |
| OD-Q10 | OWNER-DECISIONS.md | Q10 | OWNER_LATEST |
| OD-Q11 | OWNER-DECISIONS.md | Q11 | OWNER_LATEST |
| OD-Q12 | OWNER-DECISIONS.md | Q12 | OWNER_LATEST |
| OD-REG | OWNER-DECISIONS.md | Already Confirmed / SKU Regional Details | OWNER_LATEST |
| OD-MIX | OWNER-DECISIONS.md | Already Confirmed / production_schedule 條 | OWNER_LATEST |
| BR-SKU | inputs/brief/sku-roadmap.js | 第 24 行 SKU-PERMISSION | OWNER_DECIDED |
| BR-CANCEL | inputs/brief/data-tasks.js | 第 151 行 P2-DEC-DRAFT-CANCEL | OWNER_DECIDED |
| BR-READY | inputs/brief/data-tasks.js | 第 241 行 P2-DEC-READY-CANCEL | OWNER_DECIDED |
| BR-HOLD | inputs/brief/data-tasks.js | 第 153 行 P2-DEC-PO-HOLD | OWNER_DECIDED |
| BR-STOCK | inputs/brief/data-tasks.js | 第 291 行 P2-DEC-STOCK-CORRECTION | OWNER_DECIDED |
| WB-APPR | inputs/events/permissions-initial.xlsx | 逐格來源與驗收（引 22-owner-decision-pack.md:113） | OLDER_POLICY |
| WB-DENY | inputs/events/permissions-initial.xlsx | 逐格來源與驗收（引 06-domain-contracts.md:126） | OLDER_POLICY |
| WB-CO | inputs/events/permissions-initial.xlsx | 逐格來源與驗收（引 01-blueprint:71、06:146） | OLDER_POLICY |
| WB-ROLE | inputs/events/permissions-initial.xlsx | 逐格來源與驗收（引 role-policy.json:47-51） | OLDER_POLICY |
| WB-PRICE | inputs/events/permissions-initial.xlsx | 逐格來源與驗收（引 role-policy.json:76） | OLDER_POLICY |
| WB-SKU | inputs/events/permissions-initial.xlsx | 逐格來源與驗收（引 role-policy.json:77） | OLDER_POLICY |
| WB-WH | inputs/events/permissions-initial.xlsx | 逐格來源與驗收（引 role-policy.json:64） | OLDER_POLICY |
| WB-GUARD | inputs/events/permissions-initial.xlsx | 逐格來源與驗收（引 role-policy.json:87、22:79） | OLDER_POLICY |
| CSV | inputs/events/EVENTS-BY-PAGE.csv | 本列行號見 source_csv_line | ENGINEERING_EVIDENCE |

## 372 個 ID 清單

六個字依序為：角色、動作、範圍、欄位、審批、分離。

### 出貨計畫審查（shipping-plan）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `ACT-SHIP-101` | 載入或重新整理出貨計畫，重讀在途資料 | 確確衝候未未 | Q4 |
| `ACT-SHIP-102` | 儲存出貨明細數量 | 候候衝候未未 | Q4 |
| `ACT-SHIP-103` | 編輯混箱內 SKU 並儲存 | 候候衝候未未 | Q4 |
| `ACT-SHIP-104` | 送出出貨計畫（超過工廠庫存時另行確認） | 候候衝候衝候 | Q1、Q4 |
| `ACT-SHIP-105` | 核准出貨計畫 | 衝衝衝候衝候 | Q1、Q4 |
| `ACT-SHIP-106` | 拒絕或退回出貨計畫 | 衝衝衝候衝候 | Q1、Q4 |
| `ACT-SHIP-107` | 取消出貨計畫 | 衝衝衝未未未 | Q2、Q4 |
| `ACT-SHIP-108` | 將出貨計畫標示為完成 | 候候衝候未未 | Q4 |
| `ACT-SHIP-109` | 重試建立出貨草稿 | 候候衝候候未 | Q1、Q4 |
| `ACT-SHIP-110` | 新增並儲存出貨計畫備註 | 候候衝確未未 | Q4 |
| `ACT-SHIP-111` | 查詢物流報價與服務選項 | 確確衝候未未 | Q4 |
| `ACT-SHIP-112` | 儲存選用的物流報價 | 候候衝候未未 | Q4 |
| `ACT-SHIP-113` | 儲存運輸服務（未選報價） | 候候衝候未未 | Q4 |
| `ACT-SHIP-114` | 變更並儲存報關類型 | 候候衝候未未 | Q4 |
| `ACT-SHIP-190` | 舊版計畫卡的送出、取消、核准、退回、完成及備註 | 未未未未未未 |  |
| `CTLGRP:PG-shipping-plan:Cancel:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-shipping-plan:Create:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-shipping-plan:Retry:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-shipping-plan:Save:CLIENT_STORAGE_WRITE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-shipping-plan:Save:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-shipping-plan:UNKNOWN:HANDLER_NOT_FOUND_AT_PIN:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-shipping-plan:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-shipping-plan:pure_UI:CLIENT_UI_WITH_RERENDER_READ:STATIC` | 控制分組 | 工工工工工工 |  |

### 出貨單總覽（shipping-history）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `ACT-SHIP-201` | 載入出貨單、重讀結果或開啟文件 | 確確衝候未未 | Q4 |
| `ACT-SHIP-202` | 編輯出貨欄位並儲存（箱號、識別碼、日期、目的地） | 衝衝衝確候未 | Q1、Q4、Q7 |
| `ACT-SHIP-203` | 取消出貨草稿 | 衝衝衝候未未 | Q2、Q4 |
| `ACT-SHIP-204` | 開啟報價編輯、重新查驗或讀取承運商 | 確確衝候未未 | Q4 |
| `ACT-SHIP-205` | 採用報價並儲存運輸服務 | 衝衝衝候候未 | Q1、Q4、Q7 |
| `ACT-SHIP-206` | 無報價繼續作業（需填原因與確認） | 衝衝衝候候未 | Q1、Q4、Q7 |
| `ACT-SHIP-207` | 補填空白承運商及原因 | 衝衝衝候候未 | Q1、Q4、Q7 |
| `ACT-SHIP-208` | 人工回報物流位置 | 候候衝候未未 | Q4、Q5 |
| `ACT-SHIP-209` | 依伺服器證據解除暫停 | 未未衝未未未 | Q4 |
| `ACT-SHIP-210` | 唯讀查驗人工回報的位置 | 確確衝候未未 | Q4 |
| `ACT-SHIP-301` | 確認出貨流程（含預讀、儲存、PO 分配及確認） | 衝衝衝候候未 | Q1、Q4、Q7 |
| `ACT-SHIP-302` | 確認出貨第 2 步：準備 PO 分配 | 衝衝衝候候未 | Q1、Q4、Q7 |
| `ACT-SHIP-303` | 確認出貨第 3 步：同步執行 | 衝衝衝候候未 | Q1、Q4、Q7 |
| `ACT-SHIP-304` | 確認出貨第 3 步：提交背景工作 | 衝衝衝候候未 | Q1、Q4、Q7 |
| `ACT-SHIP-305` | 查詢確認出貨的進度 | 確確衝候未未 | Q4 |
| `ACT-SHIP-306` | 確認已讀取出貨結果 | 未未衝候未未 | Q4 |
| `ACT-SHIP-307` | 查詢出貨證據與執行狀態 | 確確衝候未未 | Q4 |
| `ACT-SHIP-401` | 產生出貨文件 | 候候衝候未未 | Q4、Q7 |
| `ACT-SHIP-402` | 產生、重試或重新產生文件 | 候候衝候未未 | Q4、Q7 |
| `ACT-SHIP-403` | 查詢文件產生狀態 | 確確衝候未未 | Q4 |
| `ACT-SHIP-404` | 唯讀檢查文件數值 | 候候衝候未未 | Q4 |
| `ACT-SYS-001` | 系統自動讀取可用功能（頁面啟動或確認出貨前） | 工工工工工工 |  |
| `CTLGRP:PG-shipping-history:Cancel:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-shipping-history:Cancel:CLIENT_UI_WITH_RERENDER_READ:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-shipping-history:Confirm:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-shipping-history:Confirm:CLIENT_UI_WITH_RERENDER_READ:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-shipping-history:Export:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-shipping-history:Import:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-shipping-history:UNKNOWN:NO_BINDING_FOUND:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-shipping-history:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-shipping-history:pure_UI:CLIENT_UI_WITH_RERENDER_READ:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-shipping-history:pure_UI:STATIC_BOUND_VIA_JS_LISTENER:STATIC` | 控制分組 | 工工工工工工 |  |

### 全球物流追蹤（global-logistics-map）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `ACT-INV-010` | 全部收貨或儲存收貨紀錄 | 確確衝確未未 | Q4 |
| `ACT-INV-011` | 下載唯讀收貨診斷 | 候候衝候未未 | Q4 |
| `ACT-SHIP-501` | 載入物流地圖、篩選、重試或查看路線明細 | 確確衝候未未 | Q4 |
| `ACT-SHIP-502` | 更新或回報物流位置 | 候候衝候未未 | Q4、Q5 |
| `ACT-SHIP-503` | 更新預計到貨日 | 確確衝確未未 | Q4 |
| `ACT-SHIP-504` | 建立追蹤路線前先預覽驗證 | 衝候衝候未未 | Q4、Q5 |
| `ACT-SHIP-505` | 確認建立追蹤路線 | 衝衝衝候未未 | Q2、Q4、Q5 |
| `ACT-SHIP-506` | 查詢追蹤路線建立結果 | 候候衝候未未 | Q4 |
| `ACT-SHIP-507` | 下載位置診斷 | 候候衝候未未 | Q4 |
| `CTLGRP:PG-global-logistics-map:UNKNOWN:HANDLER_EXPR_UNRESOLVED:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-global-logistics-map:UNKNOWN:NO_BINDING_FOUND:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-global-logistics-map:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-global-logistics-map:pure_UI:CLIENT_UI_WITH_RERENDER_READ:STATIC` | 控制分組 | 工工工工工工 |  |

### 站點庫存（inventory-replenishment）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `ACT-MD-001` | 新增或編輯 SKU 並儲存 | 衝衝衝衝未未 | Q3、Q4 |
| `ACT-MD-002` | 編輯並儲存 SKU 規劃模式 | 候候衝候未未 | Q3、Q4 |
| `ACT-MD-003` | 刪除 SKU | 衝衝衝未未未 | Q2、Q4 |
| `ACT-MD-004` | 匯入 SKU | 候候衝候未未 | Q2、Q3、Q4 |
| `ACT-MD-005` | 新增或儲存站點 | 確確衝候未未 | Q4 |
| `ACT-MD-006` | 同步站點資料 | 未未衝未未未 | Q4 |
| `ACT-SHIP-001` | 搜尋站點庫存或重新讀取資料 | 確確衝候未未 | Q4 |
| `ACT-SHIP-002` | 重新計算庫存缺口 | 候候衝候未未 | Q4、Q9 |
| `ACT-SHIP-003` | 讀取缺口計算進度與結果 | 候候衝候未未 | Q4 |
| `ACT-SHIP-004` | 取消缺口計算或人工重設 | 衝衝衝候未未 | Q2、Q4 |
| `ACT-SHIP-005` | 啟動 AI 出貨路線建議 | 候候衝候未未 | Q4、Q9 |
| `ACT-SHIP-006` | 新增出貨路線 | 候候衝候未未 | Q4 |
| `ACT-SHIP-007` | 編輯並儲存一組出貨路線 | 確確衝候未未 | Q4 |
| `ACT-SHIP-008` | 編輯草稿數量並延後批次儲存 | 確確衝候未未 | Q4 |
| `ACT-SHIP-009` | 移除路線中的單筆明細 | 衝衝衝候未未 | Q2、Q4 |
| `ACT-SHIP-010` | 移除整組路線 | 衝衝衝候未未 | Q2、Q4 |
| `ACT-SHIP-011` | 送出出貨規劃 | 確確衝候候未 | Q4 |
| `ACT-SHIP-012` | 舊版配給工作區的儲存或取消 | 未未衝未未未 | Q4 |
| `ACT-SHIP-013` | 儲存需求分配規則 | 衝衝衝未未未 | Q2、Q4 |
| `ACT-SHIP-014` | 查詢倉庫分配設定 | 候候衝候未未 | Q4 |
| `ACT-SYS-003` | 系統自動檢查資料來源版本 | 工工工工工工 |  |
| `CTLGRP:PG-inventory-replenishment:Cancel:CLIENT_STORAGE_WRITE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-inventory-replenishment:Cancel:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-inventory-replenishment:Cancel:CLIENT_UI_WITH_RERENDER_READ:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-inventory-replenishment:Create:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-inventory-replenishment:Export:CLIENT_FILE_EXPORT:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-inventory-replenishment:Import:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-inventory-replenishment:Load:CLIENT_UI_WITH_RERENDER_READ:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-inventory-replenishment:Refresh:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-inventory-replenishment:Retry:CLIENT_UI_WITH_RERENDER_READ:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-inventory-replenishment:UNKNOWN:DYNAMIC_DISPATCH:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-inventory-replenishment:UNKNOWN:HANDLER_NOT_FOUND_AT_PIN:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-inventory-replenishment:UNKNOWN:STATIC_VALUE_OR_DOM_REF_ONLY:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-inventory-replenishment:pure_UI:CLIENT_STORAGE_WRITE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-inventory-replenishment:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-inventory-replenishment:pure_UI:CLIENT_UI_WITH_RERENDER_READ:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-inventory-replenishment:pure_UI:NAVIGATION:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-inventory-replenishment:pure_UI:STATIC_BOUND_VIA_JS_LISTENER:STATIC` | 控制分組 | 工工工工工工 |  |

### 出貨分組設定（shipment-grouping）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `ACT-SHIP-601` | 查詢出貨分組政策 | 確確未候未未 | Q4 |
| `ACT-SHIP-602` | 儲存出貨分組政策 | 候候未候未未 | Q2、Q4 |
| `CTLGRP:PG-shipment-grouping:UNKNOWN:NO_BINDING_FOUND:UNKNOWN` | 控制分組 | 工工工工工工 |  |

### 物流報價表（carrier-rate-card）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `ACT-CARR-001` | 載入、重讀報價或顯示運輸天數 | 確確未候未未 | Q4 |
| `ACT-CARR-002` | 儲存價格、新增物流服務或費率 | 確確未候未未 | Q4 |
| `ACT-CARR-003` | 匯入報價範本 | 衝衝未候未未 | Q2、Q4 |
| `ACT-CARR-004` | 匯出報價更新或主範本 | 候候未候未未 | Q4 |
| `ACT-CARR-005` | 編輯並儲存運輸天數 | 候候未候未未 | Q4 |
| `CTLGRP:PG-carrier-rate-card:Cancel:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-carrier-rate-card:Create:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-carrier-rate-card:Export:CLIENT_FILE_EXPORT:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-carrier-rate-card:Export:CLIENT_FILE_READ:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-carrier-rate-card:Export:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-carrier-rate-card:Import:CLIENT_FILE_READ:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-carrier-rate-card:Refresh:CLIENT_UI_WITH_RERENDER_READ:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-carrier-rate-card:Retry:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-carrier-rate-card:Retry:CLIENT_UI_WITH_RERENDER_READ:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-carrier-rate-card:Save:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-carrier-rate-card:Save:CLIENT_UI_WITH_RERENDER_READ:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-carrier-rate-card:UNKNOWN:NO_BINDING_FOUND:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-carrier-rate-card:UNKNOWN:STATIC_VALUE_OR_DOM_REF_ONLY:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-carrier-rate-card:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |

### 共用導覽與登入介面（SHELL）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `CTLGRP:PG-SHELL:Cancel:STATIC_BOUND_VIA_JS_LISTENER:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-SHELL:UNKNOWN:NO_BINDING_FOUND:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-SHELL:UNKNOWN:STATIC_VALUE_OR_DOM_REF_ONLY:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-SHELL:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-SHELL:pure_UI:CLIENT_UI_WITH_RERENDER_READ:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-SHELL:pure_UI:NAVIGATION:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-SHELL:pure_UI:STATIC_BOUND_VIA_JS_LISTENER:STATIC` | 控制分組 | 工工工工工工 |  |

### 自動排程（automation-schedule）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `ACT-SYS-010` | 載入或重試讀取自動排程 | 確確未候未未 | Q4 |
| `ACT-SYS-011` | 儲存並套用排程 | 候候未候未未 | Q2、Q4 |
| `ACT-SYS-012` | 查詢確認掃描的狀態 | 確確未候未未 | Q4 |
| `CTLGRP:PG-automation-schedule:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |

### 活動總覽（campaign-overview）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `CTLGRP:PG-campaign-overview:Cancel:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-campaign-overview:Refresh:CLIENT_UI_WITH_RERENDER_READ:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-campaign-overview:UNKNOWN:HANDLER_EXPR_UNRESOLVED:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-campaign-overview:UNKNOWN:NO_BINDING_FOUND:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-campaign-overview:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |

### 促銷監控（campaign-risk）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `ACT-C20-CAMPAIGN-RISK-R01` | 重試讀取促銷監控 | 確確衝候未未 | Q4 |
| `CTLGRP:PG-campaign-risk:Cancel:CLIENT_STORAGE_WRITE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-campaign-risk:Cancel:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-campaign-risk:Confirm:CLIENT_STORAGE_WRITE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-campaign-risk:Create:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-campaign-risk:Retry:CLIENT_UI_WITH_RERENDER_READ:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-campaign-risk:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-campaign-risk:pure_UI:CLIENT_UI_WITH_RERENDER_READ:STATIC` | 控制分組 | 工工工工工工 |  |

### 工廠庫存（factory-stock）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `ACT-INV-201` | 載入工廠庫存、重試或切換頁籤 | 確確未候未未 | Q4 |
| `ACT-INV-202` | 確認工廠庫存調整 | 候衝未候候未 | Q4、Q8 |
| `ACT-INV-203` | 驗證待匯入的工廠庫存 | 候候未候未未 | Q2、Q4 |
| `ACT-INV-204` | 確認寫入工廠匯入資料 | 候候未候候未 | Q2、Q4、Q8 |
| `ACT-INV-206` | 儲存台灣工廠設定 | 衝衝未未未未 | Q2、Q4 |
| `CTLGRP:PG-factory-stock:Cancel:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-factory-stock:Cancel:STATIC_BOUND_VIA_JS_LISTENER:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-factory-stock:Create:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-factory-stock:Export:CLIENT_FILE_EXPORT:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-factory-stock:Import:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-factory-stock:Retry:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-factory-stock:Retry:CLIENT_UI_WITH_RERENDER_READ:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-factory-stock:UNKNOWN:NO_BINDING_FOUND:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-factory-stock:UNKNOWN:STATIC_VALUE_OR_DOM_REF_ONLY:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-factory-stock:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-factory-stock:pure_UI:STATIC_BOUND_VIA_JS_LISTENER:STATIC` | 控制分組 | 工工工工工工 |  |

### 預測管理（fc-summary）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `ACT-C20-FC-SUMMARY-R01` | 選擇預測站點或重試讀取 | 確確衝候未未 | Q4 |
| `ACT-C20-FC-SUMMARY-W02` | 儲存預測管理資料（待工程確認欄位） | 候候衝候未未 | Q4、Q6 |
| `ACT-C20-FC-SUMMARY-W03` | 刪除預測管理資料（待工程確認範圍） | 衝衝衝候未未 | Q2、Q4 |
| `ACT-C20-FC-SUMMARY-W04` | 儲存預測變更（待工程確認欄位） | 候候衝候未未 | Q4 |
| `ACT-C20-FC-SUMMARY-W05` | 儲存預測變更（另一個控制） | 候候衝候未未 | Q4 |
| `ACT-C20-FC-SUMMARY-W06` | 儲存預測管理資料（另一個控制） | 候候衝候未未 | Q4 |
| `CTLGRP:PG-fc-summary:Cancel:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-fc-summary:Confirm:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-fc-summary:Create:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-fc-summary:Export:CLIENT_FILE_EXPORT:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-fc-summary:Import:CLIENT_FILE_READ:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-fc-summary:Import:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-fc-summary:Load:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-fc-summary:Refresh:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-fc-summary:Save:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-fc-summary:UNKNOWN:HANDLER_NOT_FOUND_AT_PIN:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-fc-summary:UNKNOWN:NO_BINDING_FOUND:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-fc-summary:UNKNOWN:STATIC_VALUE_OR_DOM_REF_ONLY:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-fc-summary:pure_UI:CLIENT_STORAGE_WRITE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-fc-summary:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-fc-summary:pure_UI:CLIENT_UI_WITH_RERENDER_READ:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-fc-summary:pure_UI:STATIC_BOUND_VIA_JS_LISTENER:STATIC` | 控制分組 | 工工工工工工 |  |

### 預測頁面（未啟用）（forecast）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `CTLGRP:PG-forecast:Cancel:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-forecast:Save:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-forecast:UNKNOWN:NO_BINDING_FOUND:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-forecast:UNKNOWN:STATIC_VALUE_OR_DOM_REF_ONLY:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-forecast:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |

### 匯率表（fx-rate-book）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `ACT-C20-FX-RATE-BOOK-W01` | 匯率表事件（無可見名稱，待工程說明） | 候候未候未未 | Q2、Q4 |
| `CTLGRP:PG-fx-rate-book:UNKNOWN:NO_BINDING_FOUND:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-fx-rate-book:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |

### 首頁（home）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `CTLGRP:PG-home:Create:CLIENT_STORAGE_WRITE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-home:UNKNOWN:STATIC_VALUE_OR_DOM_REF_ONLY:UNKNOWN` | 控制分組 | 工工工工工工 |  |

### 海外倉作業預覽（overseas-ops-preview）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `CTLGRP:PG-overseas-ops-preview:UNKNOWN:DYNAMIC_DISPATCH:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-overseas-ops-preview:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-overseas-ops-preview:pure_UI:CLIENT_UI_WITH_RERENDER_READ:STATIC` | 控制分組 | 工工工工工工 |  |

### 海外倉庫存（overseas-stock）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `ACT-INV-101` | 載入海外倉庫存、查看資訊或篩選 | 確確未候未未 | Q4 |
| `ACT-INV-102` | 匯入海外倉庫存（舊版儲存格匯入） | 候衝未候候未 | Q2、Q4、Q8 |
| `ACT-INV-103` | 確認海外倉庫存調整 | 候衝未候候未 | Q4、Q8 |
| `CTLGRP:PG-overseas-stock:Cancel:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-overseas-stock:Cancel:STATIC_BOUND_VIA_JS_LISTENER:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-overseas-stock:Create:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-overseas-stock:Export:CLIENT_FILE_EXPORT:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-overseas-stock:Import:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-overseas-stock:UNKNOWN:NO_BINDING_FOUND:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-overseas-stock:UNKNOWN:STATIC_VALUE_OR_DOM_REF_ONLY:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-overseas-stock:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-overseas-stock:pure_UI:STATIC_BOUND_VIA_JS_LISTENER:STATIC` | 控制分組 | 工工工工工工 |  |

### 密碼管理（password-management）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `CTLGRP:PG-password-management:pure_UI:EXTERNAL_LINK:STATIC` | 控制分組 | 工工工工工工 |  |

### 產品策略看板（暫存版本）（product-strategy-board）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `CTLGRP:PG-product-strategy-board:Cancel:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-product-strategy-board:Create:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-product-strategy-board:Save:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-product-strategy-board:UNKNOWN:HANDLER_NOT_FOUND_AT_PIN:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-product-strategy-board:UNKNOWN:NO_BINDING_FOUND:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-product-strategy-board:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-product-strategy-board:pure_UI:CLIENT_UI_WITH_RERENDER_READ:STATIC` | 控制分組 | 工工工工工工 |  |

### 採購單總覽（purchase-order-list）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `ACT-C20-PURCHASE-ORDER-LIST-R01` | 開啟採購單匯入 | 候候衝候未未 | Q2、Q4 |
| `ACT-PO-301` | 載入採購單清單、重試或開啟工作區 | 確確衝候未未 | Q4 |
| `CTLGRP:PG-purchase-order-list:Cancel:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-purchase-order-list:Ready:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-purchase-order-list:UNKNOWN:STATIC_VALUE_OR_DOM_REF_ONLY:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-purchase-order-list:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |

### 採購單工作區（purchase-order-overview）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `ACT-INV-001` | 讀取前置條件並開啟採購收貨視窗 | 候候衝候未未 | Q4、Q6 |
| `ACT-INV-002` | 確認採購收貨 | 候候衝確未未 | Q4、Q6 |
| `ACT-PO-201` | 載入、重試或展開採購單 | 確確衝候未未 | Q4 |
| `ACT-PO-202` | 編輯並儲存採購單、日期、工廠 PO 或備註 | 候候衝確候未 | Q1、Q4、Q6 |
| `ACT-PO-203` | 發送採購單 | 候候衝候候未 | Q1、Q4 |
| `ACT-PO-204` | 取消採購單 | 衝衝衝未未未 | Q2、Q4 |
| `ACT-PO-205` | 重試產生採購文件 | 候候衝候未未 | Q4 |
| `CTLGRP:PG-purchase-order-overview:Cancel:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-purchase-order-overview:Save:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-purchase-order-overview:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |

### 訂單規劃（request-order）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `ACT-PO-001` | 載入訂單規劃或套用日期範圍 | 確確衝候未未 | Q4 |
| `ACT-PO-002` | 重新計算訂單規劃 | 候候衝候未未 | Q4、Q9 |
| `ACT-PO-003` | 系統自動查詢規劃計算進度 | 候候衝候未未 | Q4 |
| `ACT-PO-004` | 取消規劃計算 | 衝衝衝候未未 | Q2、Q4 |
| `ACT-PO-005` | 啟動單一站點 AI 規劃 | 候候衝候未未 | Q4、Q9 |
| `ACT-PO-006` | 系統自動接續 AI 規劃 | 候候衝候未未 | Q4、Q9 |
| `ACT-PO-007` | 讀取規劃工作狀態 | 候候衝候未未 | Q4 |
| `ACT-PO-008` | 取消 AI 規劃 | 衝衝衝候未未 | Q2、Q4 |
| `ACT-PO-009` | 接續既有 AI 規劃 | 候候衝候未未 | Q4、Q9 |
| `ACT-PO-010` | 重新讀取規劃草稿 | 確確衝候未未 | Q4 |
| `ACT-PO-011` | 編輯訂購量、月份配給或備註 | 候候衝候未未 | Q4、Q6 |
| `ACT-PO-012` | 首次編輯時先建立規劃草稿 | 衝衝衝候未未 | Q4、Q6 |
| `ACT-PO-013` | 確認站點並儲存 | 候未衝候未未 | Q4、Q6 |
| `ACT-PO-014` | 發送採購需求前先預覽 | 候候衝候未未 | Q4 |
| `ACT-PO-015` | 確認發送採購需求 | 確確衝候候未 | Q4 |
| `ACT-PO-016` | 系統查詢發送結果（逾時後恢復） | 候候衝候未未 | Q4 |
| `ACT-PO-017` | 編輯並儲存目標比例 | 候候衝候未未 | Q4 |
| `ACT-PO-018` | 更新並儲存基礎預測 | 候候衝候未未 | Q4 |
| `CTLGRP:PG-request-order:Cancel:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-request-order:UNKNOWN:NO_BINDING_FOUND:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-request-order:UNKNOWN:STATIC_VALUE_OR_DOM_REF_ONLY:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-request-order:UNKNOWN:WRITE_ONLY_DEEP_VERIFY:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-request-order:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |

### 採購需求草稿（request-order-draft）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `ACT-PO-101` | 載入或重試讀取採購需求草稿 | 確確衝候未未 | Q4 |
| `ACT-PO-102` | 人工建立需求草稿並新增 SKU 明細 | 衝衝衝候未未 | Q4、Q6 |
| `ACT-PO-103` | 儲存採購需求草稿 | 候候衝候未未 | Q4、Q6 |
| `ACT-PO-104` | 送出採購需求草稿 | 候候衝候衝候 | Q1、Q4、Q6 |
| `ACT-PO-105` | 核准採購需求 | 衝衝衝候衝候 | Q1、Q4 |
| `ACT-PO-106` | 拒絕採購需求 | 衝衝衝候衝候 | Q1、Q4 |
| `ACT-PO-107` | 取消 SKU 配給層級或復原 | 衝衝衝候未未 | Q2、Q4 |
| `ACT-PO-108` | 新增並儲存採購需求備註 | 候候衝候未未 | Q4、Q6 |
| `ACT-PO-109` | 選擇工廠並儲存 | 候候衝候未未 | Q4、Q6 |
| `ACT-PO-110` | 核准並建立 PO 前先檢查價格 | 候候衝候未未 | Q1、Q4 |
| `ACT-PO-111` | 核准並建立採購單 | 衝衝衝候衝候 | Q1、Q4 |
| `ACT-PO-112` | 編輯並儲存備妥日或出貨日 | 候候衝候未未 | Q4、Q6 |
| `CTLGRP:PG-request-order-draft:Approve:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-request-order-draft:Cancel:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-request-order-draft:Cancel:CLIENT_UI_WITH_RERENDER_READ:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-request-order-draft:Create:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-request-order-draft:Create:CLIENT_UI_WITH_RERENDER_READ:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-request-order-draft:Load:CLIENT_UI_WITH_RERENDER_READ:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-request-order-draft:UNKNOWN:HANDLER_EXPR_UNRESOLVED:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-request-order-draft:UNKNOWN:HANDLER_NOT_FOUND_AT_PIN:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-request-order-draft:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-request-order-draft:pure_UI:CLIENT_UI_WITH_RERENDER_READ:STATIC` | 控制分組 | 工工工工工工 |  |

### 銷售展望（sales-outlook）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `CTLGRP:PG-sales-outlook:UNKNOWN:NO_BINDING_FOUND:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-sales-outlook:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |

### 站點優先順序（site-priority）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `ACT-C20-SITE-PRIORITY-W01` | 站點優先順序事件（無可見名稱，待工程說明） | 候候未候未未 | Q2、Q4 |
| `CTLGRP:PG-site-priority:UNKNOWN:NO_BINDING_FOUND:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-site-priority:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |

### SKU 產品資料（sku-details）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `ACT-C20-SKU-DETAILS-W01` | 儲存 SKU 產品資料 | 確確候候未未 |  |
| `ACT-C20-SKU-DETAILS-W02` | 儲存 SKU 費率 | 衝衝未候未未 | Q3、Q4 |
| `CTLGRP:PG-sku-details:Cancel:CLIENT_STORAGE_WRITE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-sku-details:Cancel:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-sku-details:Confirm:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-sku-details:Create:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-sku-details:Export:CLIENT_FILE_EXPORT:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-sku-details:Export:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-sku-details:Import:CLIENT_FILE_READ:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-sku-details:Refresh:CLIENT_UI_WITH_RERENDER_READ:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-sku-details:Retry:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-sku-details:pure_UI:CLIENT_STORAGE_WRITE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-sku-details:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |

### SKU 產品手冊（sku-handbook）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `CTLGRP:PG-sku-handbook:Cancel:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-sku-handbook:Retry:CLIENT_UI_WITH_RERENDER_READ:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-sku-handbook:pure_UI:CLIENT_STORAGE_WRITE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-sku-handbook:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-sku-handbook:pure_UI:STATIC_BOUND_VIA_JS_LISTENER:STATIC` | 控制分組 | 工工工工工工 |  |

### SKU 站點資料（sku-regional-details）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `ACT-C20-SKU-REGIONAL-DETAILS-W01` | 預覽或確認寫入站點價格變更 | 衝衝衝候未未 | Q3、Q4 |
| `ACT-C20-SKU-REGIONAL-DETAILS-W02` | 站點資料動態按鈕（名稱待工程說明） | 衝衝衝衝未未 | Q3、Q4 |
| `CTLGRP:PG-sku-regional-details:Cancel:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-sku-regional-details:Confirm:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-sku-regional-details:Create:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-sku-regional-details:Export:CLIENT_FILE_EXPORT:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-sku-regional-details:Import:CLIENT_FILE_READ:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-sku-regional-details:Import:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-sku-regional-details:Retry:CLIENT_UI_WITH_RERENDER_READ:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-sku-regional-details:Save:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-sku-regional-details:UNKNOWN:NO_BINDING_FOUND:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-sku-regional-details:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |

### SKU 站點定價（sku-regional-pricing）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `CTLGRP:PG-sku-regional-pricing:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |

### 供應鏈畫布（supplychain）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `CTLGRP:PG-supplychain:UNKNOWN:HANDLER_EXPR_UNRESOLVED:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-supplychain:UNKNOWN:HANDLER_NOT_FOUND_AT_PIN:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-supplychain:UNKNOWN:NO_BINDING_FOUND:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-supplychain:pure_UI:CLIENT_STORAGE_WRITE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-supplychain:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-supplychain:pure_UI:STATIC_BOUND_VIA_JS_LISTENER:STATIC` | 控制分組 | 工工工工工工 |  |

### 共用元件：活動建立器（SHARED:campaign-builder）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `ACT-C20-SH-CAMPAIGN-BUILDER-W01` | 活動建立器事件（無可見名稱，待工程說明） | 候候衝候未未 | Q4 |
| `CTLGRP:PG-SHARED-campaign-builder:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-SHARED-campaign-builder:pure_UI:CLIENT_UI_WITH_RERENDER_READ:STATIC` | 控制分組 | 工工工工工工 |  |

### 共用元件：工廠可用量提示（SHARED:factory-availability-feedback）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `ACT-INV-207` | 寫入遭拒後系統自動提示工廠可用量 | 候候未候未未 | Q4 |
| `CTLGRP:PG-SHARED-factory-availability-feedback:pure_UI:CLIENT_UI_WITH_RERENDER_READ:STATIC` | 控制分組 | 工工工工工工 |  |

### 共用元件：批次匯入（SHARED:import-batch）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `ACT-IMP-001` | 下載空白匯入範本或匯出現有資料 | 候候未候未未 | Q2 |
| `ACT-IMP-002` | 驗證批次匯入，或套用位置後重新驗證 | 候候未候未未 | Q2 |
| `ACT-IMP-003` | 套用批次匯入（依各資料類型另列操作） | 候候未未未未 | Q2 |
| `ACT-IMP-004` | 查詢本批匯入狀態或結果 | 候候未候未未 | Q2 |
| `ACT-IMP-005` | 查看批次匯入歷史 | 候候未候未未 | Q2 |
| `ACT-INV-104` | 確認套用海外倉批次庫存匯入 | 候候未候候未 | Q2、Q4、Q8 |
| `ACT-INV-205` | 確認套用工廠批次庫存匯入 | 候候未候候未 | Q2、Q4、Q8 |
| `ACT-PO-302` | 確認套用採購單批次匯入 | 候候衝候未未 | Q2、Q4 |
| `CTLGRP:PG-SHARED-import-batch:Export:CLIENT_FILE_EXPORT:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-SHARED-import-batch:Import:CLIENT_UI_WITH_RERENDER_READ:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-SHARED-import-batch:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-SHARED-import-batch:pure_UI:CLIENT_UI_WITH_RERENDER_READ:STATIC` | 控制分組 | 工工工工工工 |  |

### 共用元件：地球圖（SHARED:km-globe）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `CTLGRP:PG-SHARED-km-globe:UNKNOWN:HANDLER_NOT_FOUND_AT_PIN:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-SHARED-km-globe:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |

### 共用元件：資料傳輸（SHARED:km-transport）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `ACT-SYS-002` | 系統自動檢查服務健康狀態 | 工工工工工工 |  |
| `CTLGRP:PG-SHARED-km-transport:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |

### 共用元件：頁面啟閉（SHARED:lifecycle）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `CTLGRP:PG-SHARED-lifecycle:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |

### 共用元件：多選篩選器（SHARED:multi-select-filter）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `CTLGRP:PG-SHARED-multi-select-filter:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |

### 共用元件：密碼存取（SHARED:password-access）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `CTLGRP:PG-SHARED-password-access:pure_UI:CLIENT_STORAGE_WRITE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-SHARED-password-access:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |

### 共用元件：效能觀測（SHARED:perf-observer）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `CTLGRP:PG-SHARED-perf-observer:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |

### 共用元件：欄寬調整（SHARED:resizable-columns）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `CTLGRP:PG-SHARED-resizable-columns:pure_UI:CLIENT_STORAGE_WRITE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-SHARED-resizable-columns:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |

### 共用元件：資料範圍選擇（SHARED:scope-select-modal）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `CTLGRP:PG-SHARED-scope-select-modal:Cancel:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-SHARED-scope-select-modal:Confirm:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-SHARED-scope-select-modal:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-SHARED-scope-select-modal:pure_UI:CLIENT_UI_WITH_RERENDER_READ:STATIC` | 控制分組 | 工工工工工工 |  |

### 共用元件：捲動同步（SHARED:scroll-sync）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `CTLGRP:PG-SHARED-scroll-sync:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |

### 共用元件：站點 SKU 編輯（SHARED:site-sku-editor）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `ACT-C20-SH-SITE-SKU-EDITOR-R01` | 站點 SKU 編輯器事件（無可見名稱，待工程說明） | 候候衝候未未 | Q3、Q4 |
| `CTLGRP:PG-SHARED-site-sku-editor:Cancel:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-SHARED-site-sku-editor:UNKNOWN:HANDLER_NOT_FOUND_AT_PIN:UNKNOWN` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-SHARED-site-sku-editor:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |

### 共用元件：固定表頭（SHARED:sticky-header）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `CTLGRP:PG-SHARED-sticky-header:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |

### 共用元件：頁籤列（SHARED:tab-rail）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `CTLGRP:PG-SHARED-tab-rail:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |

### 共用元件：範本匯出（SHARED:template-export）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `CTLGRP:PG-SHARED-template-export:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |

### 共用元件：每週草稿編輯（SHARED:weekly-draft-editor）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `CTLGRP:PG-SHARED-weekly-draft-editor:Cancel:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-SHARED-weekly-draft-editor:Create:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-SHARED-weekly-draft-editor:Load:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-SHARED-weekly-draft-editor:Save:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |
| `CTLGRP:PG-SHARED-weekly-draft-editor:pure_UI:CLIENT_UI_STATIC_CANDIDATE:STATIC` | 控制分組 | 工工工工工工 |  |

### 工廠 PO 庫存匯入（頁面歸屬待查）（SHARED:po-factory-import）

| ID | 操作 | 六欄 | 待決題 |
|---|---|---|---|
| `ACT-PO-303` | 套用工廠 PO 庫存匯入（新收貨、既有庫存開帳或更新未收量） | 候候未候候未 | Q2、Q4、Q8 |
