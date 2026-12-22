# SKU 優先：模組化移植 Roadmap

**目標：先把 SKU Details／SKU Regional Details 的 DB、事件與 API 做成可驗收的小模組，再擴展出貨、下單。** 既有前置成果保留，不重做 r3；本頁與任務 Roadmap 不代表環境、資料搬遷或發布授權。最新：[q輪覆核／新指令](CLAUDE-Q-REVIEW-AND-NEXT.md)、[Owner PM與雙尺寸決定](SKU-OWNER-DECISIONS-20261222.md)。

## 現在從哪裡開始

- [整體任務與 Roadmap](web/tasks.html)：v29，保留原 65 個任務，新增 13 個 SKU 單向子任務及 2 個獨立追蹤；舊全面同步轉參考，不以轉參考冒稱完成。
- [欄位精簡 R1](web/tasks.html?stage=R1)：Claude 先離線整理 SKU 兩表與直接依賴，不用等全系統審完。
- [範圍、API 與權限 R2](web/tasks.html?stage=R2)：Ace 確認環境與範圍；Owner 可先核對現有權限草稿。
- [Claude 第 q 輪覆核與下一輪指令](CLAUDE-Q-REVIEW-AND-NEXT.md)：修正品牌基準價／雙尺寸、更新PM分工、做Q1-Q2逐列對帳；p輪文件保留作歷史。

原勾選、備註、決策、封存與自訂任務沿用同一儲存格式；更新前自動留備份，可回復。新關卡用新 ID，不用歷史完成狀態替新 MVP 簽核。Roadmap 進度是本機紀錄，不是部署或跨電腦同步。

## 全部藍圖

| 階段 | 目標 | 關卡／交付 | 現在狀態 |
|---|---|---|---|
| R0 前置保留 | r3、事件清冊、欄位對照、合成測試與既有規格 | 候選證據保留；未驗部分不改成完成 | 保留供引用，不重做 |
| R1 SKU 欄位精簡 | `sku_details`／`sku_regional_details`＋直接依賴 | Claude 字典 → Codex 來源覆核 → Owner 用途確認 | 本輪主線，未完成 |
| R2 事件與 API 契約 | 範圍、環境、鍵與型別、角色、欄位、同步與副作用 | Ace 範圍；Claude 契約；Owner 權限；Codex 技術覆核 | 本輪主線，部分可並行 |
| R3 SKU DB／API MVP | 隔離測試環境、模組 migration、最小 API 與合成資料 | 啟動／測試／回復流程；未支援事件明確拒絕 | 尚未建立，不連正式環境 |
| R4 獨立驗證與驗收 | Codex 獨立驗證 → Ace 工程驗收 → Owner 業務驗收 | 新模組固定版本、實際結果與未跑項 | 待 R3，不借用 r3 digest 驗新模組 |
| R5 出貨模組 | 計畫、草稿、預留、Shipment 按獨立切片移植 | 逐切片契約、資料對帳、權限及正反測試 | 後續，待定範圍與排程 |
| R6 下單／採購模組 | Order／PO、Ongoing、工廠收貨與文件 | 依切片採用 C2／D-U24 等候選，重新驗證 | 後續，不現在落地全部候選 |
| R7 正式切換與營運 | 真資料對帳、備份回復、監控、逐池／逐模組單一 writer | 資料授權、工程與業務驗收、另行發布批准 | 未授權，不自動雙寫或切換 |

模組化先指責任、契約與資料邊界清楚，不強制現在建立多個微服務或多台 Server。後續順序需依前一模組驗收調整，不承諾尚未估算的日期。

## Item 與單向交付

| 任務 | 唯一執行 Owner | 下一步／完成條件 |
|---|---|---|
| [SKU-FRONTEND-BASELINE](web/tasks.html?task=SKU-FRONTEND-BASELINE) | Codex | 核對共用前端HTML／CSS／JS基準、環境設定及Dev新API差異，不做三環境整包同步 |
| [SKU-PLAN-ACE](web/tasks.html?task=SKU-PLAN-ACE) | Ace | 回覆下列五題，交 Claude 起草契約 |
| [SKU-COLUMNS](web/tasks.html?task=SKU-COLUMNS) | Claude | 欄位字典、去留理由、直接依賴、來源與未知；交 Codex |
| [SKU-COLUMNS-REVIEW](web/tasks.html?task=SKU-COLUMNS-REVIEW) | Codex | 獨立抽查用途與讀寫路徑、同步／副作用；交 Owner |
| [SKU-COLUMNS-OWNER](web/tasks.html?task=SKU-COLUMNS-OWNER) | 我 | 確認業務用途與最小欄位；不是批准 Live 刪欄 |
| [SKU-API-CONTRACT](web/tasks.html?task=SKU-API-CONTRACT) | Claude | 逐事件 API、鍵／型別、錯誤與負向測試；交 Codex |
| [SKU-PERMISSION](web/tasks.html?task=SKU-PERMISSION) | 我 | 核對現有工作簿的 SKU 權限；不重填、不代簽接線 |
| [SKU-CONTRACT-REVIEW](web/tasks.html?task=SKU-CONTRACT-REVIEW) | Codex | 來源、契約、權限與環境界線通過，才交實作 |
| [SKU-IMPLEMENT](web/tasks.html?task=SKU-IMPLEMENT) | Claude | 已核准契約與另行授權環境中的最小 DB／API；交 Codex |
| [SKU-VERIFY](web/tasks.html?task=SKU-VERIFY) | Codex | 獨立重現，固定新版本，明列 PASS／FAIL／NOT_RUN |
| [SKU-ACE-REVIEW](web/tasks.html?task=SKU-ACE-REVIEW) | Ace | 工程驗收 DB／API／權限及依賴，回報證據 |
| [SKU-OWNER-ACCEPT](web/tasks.html?task=SKU-OWNER-ACCEPT) | 我 | 頁面操作與資料意義驗收，不等於正式切換批准 |
| [SKU-NEXT-MODULE](web/tasks.html?task=SKU-NEXT-MODULE) | Ace | 依驗收結果選下一個獨立目標與責任，不開全系統任務 |

[ONE-C-20](web/tasks.html?task=ONE-C-20) 保留為整份權限草稿的業務核對；SKU-PERMISSION 只記本模組關卡，完整工作簿不另複製。舊 `ONE-J-01` 保留作 r3／會議歷史回報入口，新模組使用上表具名任務，不用 r3 表單冒充 SKU API 驗收。

## Ace 先回覆五題

1. 首輪查詢／新增／編輯包含哪些事件？刪除、匯入與其他副作用先禁用哪些？
2. 主檔／Regional 最小欄位、型別、業務鍵及 FK／唯一性，有哪些可從既有規格採用？
3. 本機 Supabase 容器環境或獨立雲端測試專案？環境與存取由誰提供？目前尚未建立。
4. 是否沿用 TypeScript／Node.js？如何固定 framework、版本與啟動方式？
5. Marketplace identity 同步、生命週期庫存副作用與角色／欄位範圍，本輪如何實作或禁用？

## 資料與權限邊界

- Live 欄位精簡：先記用途、讀寫者、替代來源、風險與回復，不直接刪欄或改表頭；Supabase 最小 schema 另設計。
- 優先定位 [DB 清單](DB-TAB-REVIEW.md) 的 `BST-096`／`BST-097`。舊 P1／P2／P3 是核對優先序，不是此 Roadmap 的 R1／R2／R3，也不是 Claude 的 P1／P2／P3 lane。
- 舊對照數 43／16 不是本次 Live 欄數；Regional staging 不等於 domain model 已完成。[r3](db-review/START-HERE.md) 仍凍結，M1–M4 未驗。
- 三家公司共用同一套規則，依站點／文件／倉庫歸屬及人員授權判斷；共用 SKU 主檔與 Regional 範圍權限分開。
- 稅務／定價不塞進 SKU 主檔；Marketplace identity 與庫存相關副作用有明確 adapter 或禁用，不靜默漏寫。
- [完整權限草稿](PERMISSIONS-REVIEW.md) 不是已核准權限；API 在伺服器端驗證動作、資料範圍與欄位，不能只藏按鈕。
- 本輪Owner已答：PM維護SKU Details，Regional識別欄沿用四角色、合規由PM／管理員；第二組尺寸保留顯示。見[最新決定](SKU-OWNER-DECISIONS-20261222.md)，不重問已答政策，也不直接改Live權限。

## 環境分工：固定基準，不先全面同步

**不把 Live／舊 GS Sandbox／Local Server 全部強制同步，當成新後端的啟動條件。** 要對齊的是具名版本、資料契約、授權政策與可重現環境，而不是讓所有程式與設定逐檔相同。

共用功能的HTML／CSS／JS以同一可追溯前端基準為目標，差異逐檔分類為「共同功能／環境設定／Dev新API」。新後端先在Local Server工作樹的獨立SKU模組打造，凍結phase2-local不改；Dev的API adapter與測試入口允許具名差異，不能為了字面全等覆蓋回Live。資料夾名稱不是已啟動Server的證明，環境仍待Ace確認。

| 環境 | 角色 | 現在做什麼／不做什麼 |
|---|---|---|
| Live／Production | 持續營運的現行前端、GS 與資料 | 固定可追溯基準；必要修補另排、另驗，不因MVP大量改動。不把「穩定維護」誤寫成實際已禁止所有變更 |
| Dev／Development | 本機前端＋後端API＋隔離測試DB；必要時用獨立遠端Dev服務 | 先合成資料，再經授權抽樣；可本機Supabase或獨立測試專案，登入／RLS／Supabase特有行為需在實際相容環境驗。Local Server分支／資料夾不等於已部署API |
| Staging／UAT | 上線前的獨立整合與業務驗收環境 | 驗證指定前後端版本、登入、權限、DB migration、資料對帳與回復；不能與Live共用可寫DB、金鑰或任意切writer |
| 舊 GS Sandbox | 現行GS流程的隔離副本與相容測試場 | 保留既有用途。只有確認前端、GS部署、DB、Drive、金鑰及身份配對後，才決定是否兼作新模組UAT；否則建立獨立Server Staging，不因名稱就當已隔離 |

新內容走 **Dev → Staging／UAT → Live 的逐模組切換**。不是最後把Server程式整份複製回GS；必要時保留相容adapter，分別切換前端API路由、身份／授權、資料權威與單一writer，並演練回退。沒有設計好的雙寫／同步方案就不讓新舊兩邊同時寫同一份業務資料。

Supabase 也區分本機開發、Staging 與 Production 的資料庫／migration；這裡只採其環境分離原則，未啟用文件中的自動發布。[官方環境管理說明](https://supabase.com/docs/guides/deployment/managing-environments)

若要用舊Sandbox重現某個Live問題，只針對該功能核對具名GS基準與必要依賴；環境ID、金鑰、輸出位置必須維持隔離，不能照抄Live設定。目前無法證明配對的部分保留UNKNOWN，不為追求全等而盲目覆蓋。

## 可以並行的前置作業

Owner 完成三項業務待辦與七大架構細節的同時，Claude 可先做 SKU 欄位字典、直接依賴、既有事件／handler／權限來源、API草稿與合成驗收案例。另附 `ENVIRONMENT-BASELINE.md`：從已授權本機證據記錄main／交接分支、前端、GS、表頭及部署的已知版本與UNKNOWN，提出Dev／UAT配對候選；不為填表而連雲端或讀真資料。

只有涉及未定業務意義的欄位與動作才等Owner；環境與API技術問題交Ace／Codex。待範圍、相關權限與環境授權確認後，才開始可執行API與DB候選，不等全部七大架構補完，也不先實作未知規則。

## 回覆在哪裡

Ace 規劃回覆先用 [SKU-PLAN-ACE Issue 草稿](https://github.com/Kitchen-Mama/KM-Operation-System/issues/new?title=%5BKM-ACE%5D%5BSKU-PLAN-ACE%5D%20SKU%20MVP%20scope&body=TASK%3ASKU-PLAN-ACE%0AREVIEW_SCOPE%3ASKU-MVP-PLAN%0ACHECKED_COMMIT%3A%0ACATALOG%3Aone-tasks-20261222-v28-items%0ARESULT%3A%20CONTINUE%20%2F%20FIX_THEN_CONTINUE%20%2F%20PAUSE%0A%0AEVENTS%3A%0ASCHEMA_AND_KEYS%3A%0AENVIRONMENT%3A%0ASERVER_AND_API%3A%0APERMISSIONS_AND_DEPENDENCIES%3A%0ANOT_RUN%3A%0ANEXT_OWNER%3A)，填五題、阻擋、實際審查 commit 與下一位 Owner，再手動送出。後續回報以對應 SKU 任務 ID 為標題，附新模組版本、範圍、重現、證據與未跑項。

這個草稿不會自動送出，GitHub 存取尚未驗證，也不會自動更新另一台電腦的勾選。無權限則將同樣格式文字／JSON 交 Owner 代轉，不提供 Token、憑證或真業務列。
