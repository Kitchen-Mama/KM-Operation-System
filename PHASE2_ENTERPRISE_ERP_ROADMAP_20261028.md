# Kitchen Mama 第二階段：企業級營運系統架構與遷移規畫

> 2026-11-27 校正導覽：本文件保留 10/28 原始規畫與當時價格／狀態，不代表今天的上線事實或最新報價。請先讀 [本地優先 Server／Supabase 修訂路線](docs/planning/PHASE2_SERVER_SUPABASE_ROADMAP_20261127.md) 及 [Claude 唯讀同步與 B/C 指令](docs/handoffs/CLAUDE_READONLY_SYNC_AND_BC_20261127.md)。角色、目前 Main、每日分配、海外出貨不產檔與驗收順序以新文件明示的來源和本次 Owner 決策核對；未核准的架構仍是提案，不能直接部署。

- 日期：2026-10-28，Asia/Taipei。
- 狀態：供 Owner 審閱的完整規畫草案，尚未核准建置、採購、建立雲端資源或資料遷移。
- 本次交付只有文件；不改第一階段 runtime、DB、manifest、權限、部署或固定候選包。
- 第二階段一律先在獨立 Sandbox 建立與驗收，通過後才另行核准正式切換。
- 價格均為查核日的美元公開價格或明示的工程估算；不含稅、匯率、人力、既有 Workspace、外部平台訂閱與實際物流費。

## 1. 給 Owner 的結論

1. Supabase 適合作為主要交易資料庫候選；它提供真正的 PostgreSQL，而非另一份試算表。
2. 頻繁搜尋不等於每查一次收一次資料列讀取費。主要看運算規格、資料量、網路流量、連線、備份與附加服務；錯誤的全表讀取仍會造成效能與成本問題。
3. 「自己打造 Server」是寫自己的後端程式；GCP 是可以代管這些程式的雲端平台，兩者不是同一個東西。
4. 建議起步為「Supabase + 自有容器化 API + 背景工作 + 私有檔案儲存」。先用模組化單體，不急著上 Kubernetes 或拆十幾個微服務。
5. GCP Cloud Run 是後端部署候選，不代表系統仍受 Apps Script 的執行模式約束；也不代表必須採 GCP。區域與供應商在中國工廠連線實測後定案。
6. 脫離 Sheets 全表讀取與 Apps Script 全域鎖，通常有明顯改善空間；但不承諾自動快十倍，必須以同資料、同權限、同負載量測。
7. 企業級不只等於換 DB。還包括身份、權限、交易一致性、備份還原、監控、可追溯、外部 API 故障處理與可控發版。
8. 本階段以供應鏈／營運 ERP 為定位，不自動宣稱已包含完整總帳、法定會計、薪資或各國稅務申報。

## 2. 第一階段結案與正式測試資料清理

### 2.1 第一階段不能只靠「刪掉測試單」結案

Owner 的期望為：沙盒驗收、正式同步、正式人工確認、清理測試產物、回報後結案。這個流程可以採用，但須同時保存測試證據、確認副作用已處理，不能直接把「刪掉表頭」視為還原。

| 測試狀態 | 建議清理方式 |
|---|---|
| 尚無副作用的測試草稿 | 由已核准的系統取消／刪除流程處理，先核對沒有子列、預留或關聯紀錄 |
| 已下單、已收貨、已出貨、已寫庫存或帳冊 | 不直接刪除；使用已實作且經核准的沖銷／取消流程，否則保留並列清理方案待核准 |
| 產出的測試工作簿、PDF、Office 檔 | 先核對確切測試檔案清單、文件登記與資料夾；不是依檔名包含 test 就批次刪除 |
| 外部平台已建立的入倉計畫或物流訂單 | 依外部平台可取消條件另行處理；刪本機單據不會取消外部承諾或費用 |
| 稽核、移動帳、去重鍵、失敗證據 | 保留可追溯鏈；不得為了清空畫面而刪除或重用編號 |

正式驗收先以唯讀及最小可逆動作為主。需要收貨／扣庫測試時，先核准隔離測試 SKU、數量、關聯單與預期回復方式。沒有安全沖銷流程時，不在正式庫隨意製造實物流轉。

第一階段結案條件：正式候選可辨識、必要安全決策已明列、主／支線驗收符合、庫存／預留／移動帳一致、測試資料清理已核對、回退資料可用、殘留限制經 Owner 確認。第二階段文件不會替第一階段消除既有匿名寫入風險，也不代表正式發布已獲核准。

### 2.2 五輪人工驗收建議

| 輪次 | 主題 | 至少保存的證據 |
|---|---|---|
| 1 | 基本採購鏈：RO → PO → 正式發出 → 收貨 | 狀態、數量、公司／工廠、文件、登記與資料夾、庫存前後值 |
| 2 | 出貨鏈：選卡 → 預檢 → Confirm → 文件 | 正確目的倉、運輸中文 label、快照、扣庫與預留、檔名與範本 |
| 3 | 部分收貨／多公司／多站點 | 未收量與已收庫存分離、分配守恆、未知資料具名、不重複計入 Incoming |
| 4 | 支線與讀取：Sales Outlook、活動、Ongoing | Regular／Event 分區、月份／站點、去年 FC、價格來源、BLOCKED 原因 |
| 5 | 重試／衝突／異常與回復 | 重送不重複扣庫／產單、舊版本拒絕、錯誤可追溯、既定回復流程 |

每輪記錄環境、release、build hash、案例、預期／實際、操作者、時間、關聯紀錄、文件類型／內容／資料夾，以及 PASS／FAIL／BLOCKED／NOT_RUN。尚未啟用的 Office 不得用 Google 開啟連結代替 PASS；首發範圍有調整須另行核准。

## 3. 第二階段範圍與不變原則

### 3.1 核心範圍

- Supabase PostgreSQL 成為主要交易資料來源，Sheets 改成匯入／匯出或過渡介面。
- 自有後端接替 Apps Script 的 API、排程、業務交易、文件與整合作業。
- Auth、公司／角色／站點／工廠授權、稽核與金鑰管理。
- 中國工廠可用的供應商入口，不依賴工廠直接使用 Google。
- 全球站點監控中心：營運狀態、庫存風險、在途、活動、資料新鮮度與整合健康。
- 非 Amazon 平台 API，先唯讀，再視需求與權限開啟寫回。
- Amazon 資料讀取與 FBA 入倉計畫整合，逐步朝系統內一條龍出貨。

### 3.2 不藉遷移改業務規則

沿用當次核准的計算權威、取整、公司／站點分配、CN／TW 來源限制、庫存預留時點、收貨／扣庫、快照與文件語義。不為了 SQL 好寫而重定義 Ongoing、Incoming、Target%、幣別或宣告價值。

遷移保留 Analysis → Decision → Execution → Settlement 的權威界線；Shipping 與 Procurement 仍是平行業務鏈，在工廠庫存交會。文件是衍生產物，不是庫存權威。

## 4. 名詞與推薦架構

| 名詞 | 在本系統的角色 |
|---|---|
| Supabase | 託管 PostgreSQL，以及可選的 Auth、Storage 等能力，不是所有業務邏輯的替代品 |
| 自有 Server／Backend | 我們維護的 API、驗證、授權、交易、排程及整合程式 |
| GCP | Google Cloud 雲端供應商，與 Google Sheets／Apps Script 是不同產品層次 |
| Cloud Run | GCP 的容器運行服務候選，不需自己日常管理 VM 作業系統 |
| Worker／Job | 耗時匯入、重算、文件生成、外部同步，不阻塞使用者按鈕等待 |
| Object Storage | 私有儲存 PDF／xlsx／docx／匯入原件，DB 保存索引與雜湊，不放大型檔案本體 |
| Queue／Outbox | 把已承諾的工作可靠交給背景處理；重送容許但業務效果必須去重 |

建議架構：

```text
內部 ERP 前端 ── 身份／公司／角色驗證 ── 自有 API
                                              │
中國工廠 Portal ── 工廠範圍身份與授權 ───────────┤
                                              │
                           Domain Services + Transaction Boundary
                              │               │
                              ▼               ▼
                      Supabase PostgreSQL   Transactional Outbox
                       唯一交易資料權威          │
                              ▲               ▼
                     Read Models / Views   Worker / Job / Queue
                              │               │
                       Dashboard / 搜尋     ├─ 文件／Office／PDF
                                              ├─ Amazon SP-API
                                              ├─ 非 Amazon 平台
                                              └─ 物流／通知

私有檔案儲存、稽核、監控、Secrets、備份還原與各環境隔離貫穿以上各層。
```

### 4.1 技術選擇建議

- Backend：TypeScript／Node.js 候選，延續現有 JavaScript 的純計算模組；HTTP 框架在 PoC 後選定，不預先重寫前端。
- API 與 Worker 共用 domain 模組，可不同程序部署；起步一份程式庫、清楚模組邊界。
- PostgreSQL migrations、明確 SQL／repository、schema validation；選成熟套件處理身份驗證、格式與 OOXML，不手寫密碼學。
- Queue 先選一個受控方案，避免同時引入多套。雲端 queue 與 PostgreSQL queue 在持久性、重試與成本 PoC 後決策。
- 快取先用程序內有限 TTL 與資料庫彙總；未證明需要前，不先採購 Redis。
- 後端與 DB 儘量選接近的區域；Supabase 與 Cloud Run 不同供應商，不能假設同城即免費內網或同一個 VPC。
- Singapore 等區域只列候選，須確認當時可用規格、跨雲延遲及中國工廠實測後定案。

Cloud Run 是託管服務，不是「完全不用維運」；仍須管理程式、依賴、權限、資料、成本與故障。[Cloud Run 官方說明](https://docs.cloud.google.com/run/docs/overview/what-is-cloud-run)。

## 5. Supabase 搜尋費用與容量規畫

### 5.1 頻繁查詢會不會非常貴

不是按 SQL SELECT 次數或讀取資料列數逐筆收費的模型；公開方案列有不限 API 請求，但 CPU、RAM、連線與流量仍有實際容量限制。大量慢查詢會逼近較高 compute 規格，而非變成「免費且無限快」。[價格](https://supabase.com/pricing)、[計費原則](https://supabase.com/docs/guides/platform/billing-on-supabase)。

正式與 Sandbox 應獨立 project、憑證、資料庫、檔案與工作佇列，不能只靠 table 名加上 test。Pro 訂閱以 organization 計費，每個 project 的 compute 另計，compute credit 不會每個 project 各送一份。

### 5.2 已查核的基礎單價

| 項目 | 公開價格／用法摘要 |
|---|---|
| Pro 訂閱 | USD 25／月起；含每月 USD 10 compute credit |
| Micro compute | 約 USD 10／project／月，依小時計費 |
| Small compute | 約 USD 15／project／月 |
| Medium compute | 約 USD 60／project／月 |
| Pro DB disk | 每 project 含 8 GB，超出部分 USD 0.125／GB／月 |
| 非快取對外流量 | Pro organization 含 250 GB，超出 USD 0.09／GB |
| PITR | 公開起價 USD 100／月；實際保留期、compute 前提與 project 條件須再核對 |

來源：[Compute](https://supabase.com/docs/guides/platform/manage-your-usage/compute)、[Egress](https://supabase.com/docs/guides/platform/manage-your-usage/egress)、[Pricing](https://supabase.com/pricing)。API、Auth、Storage、pooler 等流量須合併盤點；快取與非快取配額不可混為單一免費池。

### 5.3 「正式＋Sandbox」DB 固定費試算

以下假設同一個 Pro organization、整月運行、沒有其他 project 或超額使用：

| 組合 | 計算 | DB 基礎月費 |
|---|---|---:|
| 正式 Micro + Sandbox Micro | 25 + 10 + 10 - 10 credit | 約 USD 35 |
| 正式 Small + Sandbox Micro | 25 + 15 + 10 - 10 | 約 USD 40 |
| 正式 Medium + Sandbox Micro | 25 + 60 + 10 - 10 | 約 USD 85 |

這不是「所有服務只要35元」。後端、文件、檔案、監控、郵件、額外流量與備份另計。Free 適合可丟棄 PoC，不拿會暫停的 Free project 作正式 ERP 基礎。

### 5.4 以搜尋量估算流量

採十進位 KB／GB，僅作敏感度分析，不代表現場實測。假設每次 API 對應一次指定大小的 Supabase 出站資料，不含其他用途：

| 情境 | 每月請求假設 | 平均資料量 | 推估出站量 | 只計此項的非快取超額費 |
|---|---:|---:|---:|---:|
| 小團隊 | 20人 × 每日100次 × 30日 = 60,000 | 40 KB | 2.4 GB | 配額內 |
| 持續操作 | 100人 × 每日400次 × 30日 = 1,200,000 | 50 KB | 60 GB | 配額內 |
| 高負載且回傳偏大 | 300人 × 每日1,000次 × 30日 = 9,000,000 | 100 KB | 900 GB | (900-250) × 0.09 = USD 58.50 |

最後一列不表示900萬次查詢總共只花58.50元；尚有 compute、Cloud Run、其他服務、DB 與索引容量，以及實際資料庫查詢結果大小。Backend 對使用者的出站費也可能另計，不能把跨雲資料搬運當零成本。

### 5.5 後端運行與整體預算

Cloud Run 依區域、請求／instance 計費模式、CPU、RAM、運行時間與網路計費，不能只用 request 數估。官方 request-based 以 us-central1 基準列出每月180,000 vCPU秒、360,000 GiB秒、200萬請求的免費額度；不同區域與帳戶共用量會影響實際帳單。[官方價格](https://cloud.google.com/run/pricing)。

工程預算草案，非供應商報價：

| 階段 | DB 預算假設 | API／Worker／文件 | 儲存、備份、監控、郵件等預留 | 合計規畫範圍 |
|---|---:|---:|---:|---:|
| 內部初期、流量小 | 35-40 | 10-40 | 15-40 | 約 USD 60-120／月 |
| 穩定營運、較多工作 | 85 | 50-150 | 45-115 | 約 USD 180-350／月 |
| 加強還原需求 | 前述組合 | 前述組合 | PITR 起價另加100，另核實備份／compute條件 | 不假設包含在前述範圍 |

未納入：中國境內節點／跨境專線、複雜 CDN／WAF、Amazon 或其他平台帳戶費、物流／入倉費、AI 模型、工程人力及24小時值班。第二區域常駐與高可用另報價。

### 5.6 控費措施與替代方案

- 頁面分頁、必要欄位、適當索引、搜尋 debounce、有限查詢範圍；不在每次進頁載入全部歷史資料。
- Dashboard、Sales Outlook 用已核對的彙總 read model，不讓每次點擊觸發全站重算。
- 快取鍵含公司、站點、權限版本、資料版本；不能為省錢快取跨公司資料。
- Worker 增量同步、checkpoint、單一排程權威；避免全站每幾秒輪詢，也不為每一資料列建立 Realtime 訂閱。
- 敏感交易寫入、Confirm 與庫存判定直接讀交易權威，不相信過期快取。
- 量測慢查詢、資料庫回傳 bytes、API response bytes、連線與工作分鐘數；先診斷再升級。
- Owner 核准月預算，50%／75%／90% 通知；超額先暫停非必要匯出／重算，不直接切斷核心交易。
- Supabase spend cap 不涵蓋所有費用；GCP budget alert 也不是絕對停扣硬上限。搭配限流、max instances、排程配額及告警，但不得宣稱可保證不超支。

| 方案 | 適用條件 | 代價 |
|---|---|---|
| Supabase 託管 PostgreSQL，推薦起步 | 團隊優先減少 DB 維運 | 跨雲流量、供應商限制、升級費用 |
| 同供應商託管 PostgreSQL + API | DB/API 網路或合規要求優先 | Auth、儲存、維運功能需另外整合；依區域實際詢價 |
| 自管 PostgreSQL 或 self-host Supabase | 有明確資料落地／成本動機及 DB 維運人力 | 自行負責修補、監控、HA、備份與還原，軟體免費不等於總成本較低 |
| 保留 Sheets 為核心 | 只適合過渡／極低負載 | 無法根本解決全表掃描、交易與並行限制，不是此案長期推薦 |

Supabase 有官方 self-host 選項，但不是第一步就採用的省錢捷徑。[Self-hosting](https://supabase.com/docs/guides/self-hosting)。

## 6. 交易資料模型與正確性

### 6.1 資料域

| 資料域 | 遷移重點 |
|---|---|
| 公司／市場／站點／倉／工廠 | 穩定 ID、別名映射、有效期間、不能依顯示名稱猜關聯 |
| SKU／Series／Category／區域 SKU | 唯一鍵與缺值隔離，不能把空公司當萬用列 |
| FC／活動／價格／Target | Regular 與 Event 分開、日期時區、價格有效期／覆寫狀態、計算版本 |
| RO／PO／來源列 | 決定量與站點需求量不混用、狀態准入、部分收貨、來源可追溯 |
| 工廠／海外庫存 | balance、reservation、movement 相互核對，不憑畫面總數搬資料 |
| Shipping Plan／Shipment／出入庫 | 狀態機、去重、外部 ID、運費卡版本、凍結事實 |
| 文件 | 模板版本、輸出政策、Registry、物件 hash、entity／folder 關聯與重試 |
| 整合 | seller/store 授權、同步 run、watermark、raw／canonical、問題隔離 |
| 身份／稽核 | 使用者穩定 subject、公司 membership、資料 scope、操作者與事件鏈 |

### 6.2 必守契約

- 用外鍵、唯一鍵、NOT NULL／CHECK 與應用層驗證共同保護；schema 在盤點與資料清理後才定版。
- 數量依現有單位精度定義；金額用精確 decimal／numeric，不用二進位浮點直接累計貨幣。
- business date 與 timestamp 分離。系統事件存 UTC timestamp，顯示使用站點／市場時區；活動起訖日不可因時區轉換移到前月。
- 保留既有編號並建立 legacy ID mapping；不靠試算表行號當永久主鍵。
- 出貨時凍結原產地、幣別、價格來源、稅則、目的倉、外部 Shipment ID、運費卡 label／版本等，重試不重新讀主檔改寫歷史。
- 每次狀態轉移與庫存變動在單一 DB transaction 內處理，使用 row version／鎖與唯一去重鍵。
- 實體扣庫、預留、movement 與事件須具同一交易承諾；不得先扣成功後補寫紀錄卻無恢復機制。
- 外部 API／Drive 呼叫不放在長時間 DB transaction 裡。以 transaction 寫 outbox，Worker 處理外部效果並回報。
- 外部超時不是「沒有成功」。先查詢與對帳，結果不明列 UNKNOWN，不自動再建另一張計畫。
- 不宣稱網路可做到端到端 exactly-once；採至少一次投遞、冪等業務效果與人工對帳。
- 已知零、缺資料、讀取失敗、不完整小計與完整資料分開；保留 BLOCKED／incomplete 下游准入。

### 6.3 連線與鎖

Cloud Run 擴展不能無限制吃滿 DB 連線；設定 connection pool、查詢 timeout、交易 timeout、適當併發與 max instances。serverless 短請求可評估 transaction pooler，但 prepared statements、session 狀態與 advisory lock 行為須配合選用 driver 實測。[Supabase 連線模式](https://supabase.com/docs/guides/database/connecting-to-postgres)、[Pooling](https://supabase.com/docs/guides/database/connecting-to-postgres/pooling-and-limits)。

庫存鎖與版本檢查移到資料庫交易，不再靠單一 Apps Script 全域 script lock 保護所有站點。這是實作變更，需以並行、死鎖、回滾與故障注入驗證，不能只換一個函式名稱。

## 7. Auth、權限與安全

### 7.1 身份方案

- 內部員工：Google Workspace 登入候選，伺服器驗證 issuer、audience、有效期等，再依穩定 subject 查 membership。
- 中國工廠：獨立工廠帳號登入入口，可先評估受邀 email／密碼 + TOTP；不得強迫依賴 Google 登入或 Gmail 收信。實際郵件、captcha、MFA 與登入域名均須從工廠網路驗收。
- 同一個人多種登入方式須經明確帳號連結流程，不能只憑相同 email 自動繼承 Admin 權限。
- 員工登入、工廠登入、連接 Gmail、Google Drive 文件權限、Amazon API 授權是不同授權，不混為一次 consent。
- Google social OAuth 與 SAML／Supabase 管理後台 SSO 不同。不要為了 ERP Google 登入就直接認定必須買 Team 方案；依產品實際登入方式再選。[Auth](https://supabase.com/docs/guides/auth)、[Project SAML](https://supabase.com/docs/guides/auth/enterprise-sso/auth-sso-saml)。

### 7.2 授權模型

| 身份 | 可見範圍例子 | 高風險限制 |
|---|---|---|
| 系統 Admin | 經授權的多公司管理 | MFA、權限變更稽核，不等於可任意刪帳 |
| 公司營運 | 自己公司＋被授權市場／倉 | 跨公司拒絕、量價敏感欄分權 |
| 採購／倉管 | 指定 PO／工廠／倉與動作 | 發單、收貨、庫存調整分權 |
| 工廠聯絡人 | 只屬於自己工廠的受允許 PO／進度／檔案 | 看不到其他工廠、全球庫存、全站售價或其他公司敏感資訊 |
| 財務／稽核 | 經授權的歷史與報表 | 原則唯讀，修正走沖銷流程 |
| Integration worker | 專用 service identity 與最小 scope | 不使用人員登入 token，也不共用管理員帳密 |

- 後端每個 action 檢查權限；隱藏按鈕不是安全控制。
- 多公司與工廠 RLS／DB role 作第二道隔離；測試 view／function／管理連線是否繞過 RLS。
- 交易 API 若使用高權限 server credential，不能宣稱 RLS 自動涵蓋。優先用最小權限執行角色，並實測各角色讀寫。
- 禁止在瀏覽器、repo、Google Sheet、下載連結或日誌放 service／secret key、refresh token、DB 密碼。
- 建議同源 BFF／安全 session cookie，設定 HttpOnly、Secure、SameSite 與 CSRF 保護；若採 bearer 模型，另定 XSS／儲存／撤銷策略。
- 併行 token／row version 與使用者登入是兩種獨立防線。
- 帳號停權、離職撤權、工廠合約到期、密碼恢復、session撤銷、下載授權均有案例。
- 敏感寫入與外部費用確認要求重新確認／雙人審批的門檻由 Owner 定案。

Supabase 明確警告高權限 secret／service role 可能繞過 RLS，不得交給客戶端。[RLS](https://supabase.com/docs/guides/database/postgres/row-level-security)。

## 8. 中國工廠入口

### 8.1 不是只換一個網址

工廠瀏覽器不可依賴 Google Sheets、Drive、Google Login、Google Fonts、Maps、reCAPTCHA、Gmail 或不可用的公共 CDN 才能完成任務。套件／字型隨入口發布；文件透過獲授權的私有物件下載。

推薦先做一個範圍小的 Factory Portal：受邀登入 → 自己工廠 PO → 回報進度／預計完成日 → 上傳文件 → 檢視核准的備貨／交貨資訊。收貨、扣庫、公司分配仍由正式業務權威決定，工廠不能直接修改全域庫存。

### 8.2 地區方案與決策門檻

| 方案 | 使用方式 | 放行條件 |
|---|---|---|
| 海外單一交易權威 + 工廠入口 | 先評估香港／新加坡等可達入口，後端代為連接 Supabase | 工廠實地登入、查單、上傳、下載與跨境 API 延遲符合門檻 |
| 另設工廠區域入口／中介服務 | Portal 與有限緩存靠近工廠，主交易權威仍只有一處 | 最小資料同步、斷線語義、冪等與衝突處理清楚；不可緩存未授權全公司資料 |
| 中國境內主機／服務 | 第一方案實測不合格，或法規／合約要求時評估 | 供應商、ICP／域名／實名／資料落地與跨境要求由法遵確認，成本另核准 |

香港／海外主機不保證每家工廠隨時連得上；GCP／Supabase 的海外服務也不能預先保證在中國境內可用。不得把 VPN 當標準需求，也不設計規避法規的方案。

依阿里雲官方說明，中國境內主機與香港／海外主機的 ICP 前提不同；此處只作架構注意事項，不取代法務對實際內部入口／資料類型的判定。[ICP 流程](https://help.aliyun.com/en/icp-filing/basic-icp-service/user-guide/icp-filing-application-overview)。

### 8.3 工廠網路 PoC

- 至少選實際使用的兩家工廠、不同網路／電信環境；連續三個工作日分時段量測。
- 測 DNS、TLS、登入、MFA／復原、PO列表、詳情、上傳、xlsx／docx／PDF下載。
- 斷線或不確定的提交顯示待確認；重新連線後先查結果，不重複建立單據。
- 未經核准不離線保存客戶／價格資料；若需離線草稿，另定加密、有效期與重送去重。
- 入口不可達是獨立 release blocker，不能用台灣辦公室 PASS 代替。

## 9. 全球站點監控中心與 Sales Outlook

### 9.1 核心視圖

- 公司／Country／Marketplace／站點／Series／Category／SKU 多維篩選；預設只載必要資料。
- 庫存、可用／預留、在途、Ongoing／Incoming、缺貨風險、PO進度、出貨延誤、活動與待處理異常。
- Sales Outlook：原始 FC 與套 Target% 兩個 tab；Regular 與 Special Event 分區，保留已核准跨月分攤與去年同期 FC 比較規則。
- 幣別分列，未核准 FX 規則前不把 USD、EUR、JPY 直接加總。
- 權限內的告警工作台、原因、責任人、確認／解除、處理時限與連結，不只展示紅點。
- 在途地圖是輔助視圖；狀態、ETA、事件與來源的可核對性優先於地圖動畫。

### 9.2 資料可信度

每個指標顯示來源、source time、last successful sync、計算版本、完整度與延遲。來源失敗不能回報0；跨站彙總有缺漏時是可計算小計。即時表示刷新政策，不代表上游平台零延遲。

採用 read model／materialized aggregate；較重的歷史分析可另評估現有 BigQuery，不讓報表搶走庫存交易資源。即時事件通知之後再讀 authoritative state，不能把 WebSocket 訊息當持久資料權威。

## 10. 非 Amazon 平台 API

### 10.1 先盤點，不預設平台

Owner 提供實際平台與 store 清單後，逐個記錄帳戶歸屬、公司、Country／Marketplace、資料類型、授權角色、API方案、sandbox、費用／配額、歷史可讀期間與 webhook 支援。

Shopify 只是實例，不代表已決定採用。若列入，優先研究官方 GraphQL Admin API 與正式 webhook；不能沿用舊 REST 整合設計為新案預設。[官方 APIs](https://shopify.dev/docs/apps/build/apis)、[配額](https://shopify.dev/docs/api/usage/limits)。其他平台依各自官方文件，不套用同一配額或狀態定義。

### 10.2 共通 Connector 契約

1. API／Webhook → raw landing → schema驗證 → identity mapping → 隔離問題 → canonical snapshot／event。
2. 保留 source account、platform、store、external ID、source updated time、ingestion time、run ID 與 payload hash。
3. 外部 SKU 與公司／市場／內部 SKU 映射必須唯一；不靠大小寫或空白公司猜配。
4. Webhook 驗簽、防重放、事件去重；先落地接收再異步處理，並以定期拉取補漏。
5. 游標分頁、水位、重疊回補窗、backoff+jitter、429／5xx、憑證過期、dead-letter queue 與人工重放均有測試。
6. 外部庫存快照不直接覆寫工廠庫存帳；同一筆銷售／退貨不因 report＋webhook 同時進來而扣兩次。
7. 先唯讀庫存／銷售／訂單／履約，再獨立核准改價／回寫庫存／出貨等有業務效果的操作。
8. 先避免讀取不必要的買家個資；涉及地址／姓名再做最小化、保留期限與角色授權。

## 11. Amazon SP-API 與 FBA 一條龍

### 11.1 可行性結論與界限

官方 Fulfillment Inbound API 可建立與更新入倉計畫；查核時現行版本列為 v2024-03-20，sandbox 為 Static。因此目標可分階段實現，但 static sandbox 不會完整模擬真實賣家庫存、分倉方案、物流費或接收狀態。[官方 API 概覽](https://developer-docs.amazon/sp-api/docs/fulfillment-inbound-api)。

優先盤點是否用 private seller application，只供本公司自用；需完成開發者／賣家帳戶資格、角色與授權。不能直接沿用另一家公司或其他 marketplace 的授權。[註冊說明](https://developer-docs.amazon.com/sp-api/lang-en_EN/docs/sp-api-registration-overview)。

### 11.2 建議逐步開通

| 步驟 | 系統能力 | 實際放行條件 |
|---|---|---|
| AMZ-1 | 唯讀：庫存、銷售／報表、既有shipment與狀態 | seller／region／store 映射正確、資料新鮮度與對帳符合 |
| AMZ-2 | 內部 Shipping Plan 對應 Amazon inbound plan 的預覽 | SKU、數量、來源地址、箱規、標籤／預處理角色完整，不做外部承諾 |
| AMZ-3 | 建立候選 plan，取得／展示 packing 與 placement 選項 | 單一受控賣家／市場，外部寫入單獨核准，操作狀態可恢復 |
| AMZ-4 | 顯示費用／分倉／承運／日期選項，人工確認 | 顯示總費用、幣別、有效期、可取消條件，確認前不得默選費用方案 |
| AMZ-5 | 取得正確shipment／箱標、傳送tracking、追蹤接收 | API回傳ID與內部entity明確映射、標籤逐箱核對、少收／異常可追蹤 |

API 操作不是一個「建立出貨」按鈕就全部完成。依官方流程需處理 packing、box contents、placement、transportation 等，且有箱級資訊已知／未知的不同順序；由 adapter 狀態機決定合法步驟，不能寫死單一路徑。[官方遷移／流程說明](https://developer-docs.amazon/sp-api/lang-zh_CN/docs/migrating-fulfillment-inbound-workflows)。

### 11.3 特別風險

- createInboundPlan 回應的 asynchronous operation 要查到終態再往下；HTTP 202 不等於計畫已完成。
- Timeout／連線失敗後先查現有 operation／plan 狀態，不能直接重建第二份。
- API inboundPlanId、shipmentId、shipmentConfirmationId／FBA顯示號與內部 Shipment ID 各自保存，不視為同一 ID。
- 現有文件 CARTON_REFERENCE 的文字格式是業務呈現規則，不能拿來假造 Amazon 官方箱標 ID 或條碼。
- inbound plan 不等於工廠已出貨；Amazon狀態不直接觸發內部扣庫，須經本系統核准狀態機。
- API 靜態 sandbox、內部fixture、受控真實seller測試分開報告。
- 角色、支援國家／承運商、prep／hazmat／特殊品、報表延遲、受限資料都逐項驗證。
- 不承諾每個市場、每種配送或全部 Seller Central 操作都能透過相同 API 完成；保留人工接手入口。
- Amazon API 費用與公開／private app 條件，須以開通時官方帳戶／合約確認。本次未取得能確認此公司實際計費的證據，不宣稱永遠免費，也不把網路轉述的年費當既定帳單。
- placement、transportation、prep／label、FBA實際物流費與基礎雲費不同，分別顯示與核准。

配額依 operation／account／application／region 有不同限制；採 per-account queue 與官方回應資訊節流，不用固定全站每秒數字硬套。[官方配額](https://developer-docs.amazon/sp-api/lang-en_en/docs/usage-plans-and-rate-limits)。

## 12. 文件與下載，不再要求工廠開 Google

- 雲端保留 Google 原生文件可作過渡；下載契約維持 Google Sheets → xlsx、Google Docs → docx，PDF另列。
- 文件模型、模板版本、資料快照與輸出政策先穩定，再換 renderer；不可一邊換 DB 一邊無證據改商業文件版面。
- 過渡期可由伺服器專用身份經核准的 Google API處理文件；使用者下載不必登入 Google。但 Google權限、匯出限制與內容都須實測。
- 長期評估 xlsx／docx 原生範本及 PDF renderer，把 Google 文件依賴降為選用；使用成熟函式庫，逐份範本驗收合併格、公式、驗證、字型、分頁、中文與條碼。
- metadata 在 DB，檔案在私有 storage；下載前檢查 entity／公司／角色，短效簽名 URL 也要防過度分享與記錄外洩。
- 產檔是異步 saga：QUEUED／GENERATING／READY／FAILED／UNKNOWN；重試不重複建Registry、不改歷史快照。
- 舊版文件標為歷史；輸出政策改變遵守模板版本前進與不可默默覆用的既定契約。
- 中國工廠實際開啟 xlsx／docx／PDF 驗收；生成Office成功與使用者可正確開啟是不同證據。

## 13. Sandbox 到正式的遷移策略

### 13.1 不採用大爆炸式重寫

先建立相同業務規則的新資料層／API，以 adapter 逐模組替換；前端可保持既有流程。每個模組同時只有一個正式寫入權威，不允許 Sheets 與 PostgreSQL 各寫一份再期待永遠一致。

### 13.2 執行階段

| 階段 | 動作 | Gate |
|---|---|---|
| M0 | 盤點實際表、writer、trigger、API與檔案，列資料Owner與計算權威 | 不是只讀舊spec推定現況；與正式release對齊 |
| M1 | 本機schema／migration／去敏資料測試，建立重複／缺值隔離報告 | 不為匯入成功而猜鍵或把空白變0 |
| M2 | 獨立Sandbox DB、API、Auth、storage與測試身份 | 不持有正式寫入credential，權限負向測試通過 |
| M3 | 一次性快照匯入及受控增量同步，保留legacy mapping | 筆數、typed hash、關聯、金額與數量守恆 |
| M4 | Shadow read／calculation comparison，只讀比較 | 不發真實PO、不扣庫、不建立外部入倉計畫 |
| M5 | Sandbox完整交易、文件、並行、長跑、還原 | 全鏈及異常恢復符合，資料／檔案備份真正可還原 |
| M6 | 一家公司／一個流程canary，明確凍結舊writer | Owner核准；其他範圍仍在舊權威，不得共享庫存卻各自扣 |
| M7 | 維護窗凍結所有受影響舊寫入，最終增量、對帳、切路由 | 差異0或經核准逐項解釋、舊trigger／入口不可寫 |
| M8 | 正式觀察與五輪人工驗收，分批開放 | 錯誤率／延遲／對帳／成本達標，回退或前向修復決策明確 |

共享工廠庫存跨公司使用時，不能只按公司分拆而讓同一庫存池有兩個writer。Canary 邊界要沿真正的交易／庫存池邊界切，或完整切換該池。

### 13.3 對帳清單

- 各表筆數、主鍵／唯一鍵、空白／重複、外鍵、typed value、日期與decimal。
- 每公司／工廠／倉／SKU的current、reserved、available、movement與開帳基準。
- PO訂購量、已收量、未收量；來源分配與已知floor餘數；Ongoing／Incoming不重複。
- Shipment草稿／可出貨／已出貨／取消狀態與庫存效果。
- FC／活動／價格／Target與Sales Outlook手算案例。
- 快照、產檔登記、實際物件、folder／entity／template version與下載權限。
- 有歷史帳冊缺漏時，以核准的期初餘額與來源佐證遷移，不偽造歷史movement來湊平。

### 13.4 回退不是只切舊網址

- 新系統尚無新交易時，可回到凍結舊系統，但仍核對資料與路由。
- 新系統已有收貨、扣庫、PO或外部承諾後，不能直接切回舊DB丟掉新交易。先停止新寫入，保存outbox與外部操作，對帳後決定前向修復或已演練的反向資料搬移。
- 真正外部副作用不能靠DB restore撤回；外部取消／沖銷需獨立狀態與權限。
- 每階段核准、檔案／schema hash、寫入journal、讀回與證據分開保存，不把方向同意當作正式遷移授權。

## 14. 效能、穩定性、還原與疲勞測試

以下是 PoC 後可調整的目標，不是已通過的結果：

| 指標 | 初始目標／驗法 |
|---|---|
| 常用索引查詢 API | 同區熱路徑 p95 ≤ 500ms，明列資料量與權限條件 |
| 一般頁面資料就緒 | 目標 p95 ≤ 2秒；cold start、網路與外部來源另外標示 |
| 庫存／狀態交易 | 不含外部產檔的交易目標 p95 ≤ 1秒；正確性優先，不以拆開交易換速度 |
| 文件／重算 | 異步回 job ID，顯示進度；逐類型訂完成時限，不承諾所有PDF都數秒 |
| 中國工廠 | 按第8節實地量測，另訂登入／列表／上傳下載門檻 |
| 交易完整性 | 重送／衝突／重啟後無重複扣庫、重複movement或遺失已確認交易 |
| 建議RPO／RTO | 先以RPO 15分鐘、RTO 2小時評估；需可達的PITR／備份架構與演練，未達不得宣稱 |
| 可用性 | 內部初始SLO候選99.9%；不是供應商合約SLA或已實測承諾 |

測試分層：純計算手算／特徵化 → SQL約束與交易 → Auth／RLS／跨公司 → API接線 → 真實整頁 → 文件內容 → 真實Sandbox E2E → 並行 → 故障／還原 → 受控疲勞。

疲勞測試至少包含：8-12小時混合讀寫、預估峰值與3倍尖峰、同SKU並行收貨／扣庫、token過期、Job重送、Worker重啟、429／5xx／網路不明結果、DB連線耗盡、物件儲存失敗，以及結尾完整對帳。強度與成本先核准，不對Amazon真實寫入做高頻壓測。

本機fixture長跑、真實Sandbox長跑、正式canary與Amazon static sandbox分別列結果；一次本機P1不能代替以上全部。人工五輪與疲勞測試互補，不能互相取代。

備份範圍包含：DB、Storage實際檔案、templates、schema/migrations、身份設定、權限、Secret版本索引、環境設定與外部操作對帳資料。Supabase DB備份只含Storage metadata，不含已上傳物件本體，必須另做檔案保護。[官方備份說明](https://supabase.com/docs/guides/platform/backups)。

## 15. 可觀測性與日常營運

- 全鏈 correlation ID：使用者動作 → API → transaction → outbox → worker → 外部operation → 文件。
- 監控p50／p95／p99、錯誤率、DB負載／連線／慢查詢、queue lag、同步延遲、重試率、外部quota、缺資料、失衡與雲費。
- 警報依公司／角色與值班責任路由，不硬寫單一收件email；有確認／解除／升級／關閉循環。
- log不含token、個資、完整商業文件或買家地址；raw payload與稽核有獨立權限與保留期。
- 備份成功不等於可還原，定期在獨立環境演練並保留RPO／RTO實測。
- release有schema相容期、API版本、feature flag、回退文件與審批；不是把所有人直接指到未測main。
- runbook涵蓋庫存衝突、重複外部計畫、OAuth撤銷、connector停擺、下載越權、工廠無法登入與成本異常。

## 16. 建議 Roadmap、交付與時程

相對時程以第一階段結案、需求／人力確認後為起點。以下是小型團隊的初步估算，不是承諾交期；若主要由單人兼營運執行，可能更久。Amazon審批、平台合作與中國合規時間不受程式開發控制。

| 波次 | 重點 | 交付物／完成條件 | 初估 |
|---|---|---|---|
| P2-0 | 現況盤點與架構決策 | 表／writer／流量基準、成本表、region與China PoC、ADR | 1-2週 |
| P2-1 | Auth與平台底座 | Sandbox API、DB、session、RBAC／scope、Secrets、CI與監控、負向測試 | 2-3週 |
| P2-2 | 主檔／FC／價格唯讀遷移 | Sales Outlook／監控中心資料對帳，shadow讀取與效能測試 | 1-2週 |
| P2-3 | 交易與文件遷移 | PO、收貨、庫存、出貨、預留、文件saga、回復演練 | 3-5週 |
| P2-4 | 工廠Portal／站點整合 | 工廠實地可用；先一個非Amazon站、再依價值擴展；可與前段部分並行 | 2-4週起 |
| P2-5 | Amazon讀取與FBA受控操作 | 角色／授權、靜態sandbox、單seller受控寫入、人工確認費用 | 3-6週起，含外部依賴 |
| P2-6 | 灰度與切換 | 實機疲勞、還原、五輪人工、canary與正式觀察 | 1-2週 |

核心後端／DB／Auth遷移初估約8-12週；包含工廠、首批外部平台與FBA完整目標，整體先以12-20週規畫，待PoC後重估，不能把每一列機械相加或承諾全部一個夜間完成。

每個波次均採：本機候選 → 版本固定 → 測試 → 精確Sandbox核准 → Sandbox驗收 → Owner核准 → 正式canary。第一階段夜間任務不會因本文件而自動變成第二階段建置。

## 17. 開工前 Owner 決策清單

| 決策 | 建議起點 | 尚需資料 |
|---|---|---|
| 預算 | 初期先以USD120／月作規畫上限候選，另列PITR與外部費用 | 可接受月費、RPO／RTO、是否24小時營運 |
| 使用規模 | 先量測一週再選compute | 人數、尖峰同時使用、工廠數、站點數、資料保存期 |
| 雲端／region | Supabase +容器化API，區域PoC後選 | 工廠網路、資料落地、現有GCP／AWS帳務 |
| 身份 | 員工Workspace；工廠獨立受邀身份 | 人員、公司membership、廠商帳號與停權責任 |
| 非Amazon優先序 | 先一個高價值且API成熟的平台 | 真實平台／store清單與帳戶擁有人 |
| Amazon | 自用private app優先研究，不預設核准 | seller帳戶、regions、市場、角色、商品類型、費用確認人 |
| 文件權威 | 先保留已核准範本語義，逐份遷移 | 原生Google保留期、PDF／Office範本與版面核對人 |
| 營運責任 | 指定release／backup／incident Owner | 維運人力、值班時段、故障通報與審批人 |

本文件只提出建議，不替Owner選購方案或接受資料風險。後續每一項花費、憑證、雲端寫入、資料遷移與正式部署均須單獨授權。

## 18. 與現有文件的關係及閱讀順序

本文件是新的第二階段規畫入口，不覆蓋既有業務權威，也不把舊文件的歷史「未實作」直接當成2026-10現況。開工必須盤點當時真正release與runtime；第一階段候選仍以它自己的證據與Owner核准為準。

| 現有文件 | 本規畫使用方式 |
|---|---|
| [架構原則](docs/planning/SUPPLY_CHAIN_ARCHITECTURE_PRINCIPLES.md) | 沿用權威、決策／執行／結算分層 |
| [Runtime架構](docs/planning/SYSTEM_RUNTIME_ARCHITECTURE.md) | 盤點服務、writer、排程與生命周期，不直接照抄歷史狀態 |
| [現有Roadmap](assets/specs/active/SYSTEM_ROADMAP.md) | 對照舊Phase2範圍；本文件不偷偷修改Phase1放行條件 |
| [身份與權限研究](docs/planning/IDENTITY_AND_ACCESS_ARCHITECTURE_SEC_A0.md) | 保留既有Auth發現與scope邊界；候選方案重新決策，不直接復活舊gateway |

建議下一個獨立任務為「P2-0盤點與PoC計畫」，先產出ADR、現場量測方案與成本工作表，不直接開始搬DB。正式規格再拆成 DB mapping、API contract、Auth scope matrix、migration runbook、connector contract 與驗收矩陣。

## 19. 查核來源與限制

以下為2026-10-28查閱的官方來源；公開單價／產品能力仍須在採購或開工時重核。成本情境、SLO、工作順序與時程是本案工程推估，不是供應商承諾。

- [Supabase Pricing](https://supabase.com/pricing)
- [Supabase Billing](https://supabase.com/docs/guides/platform/billing-on-supabase)
- [Supabase Compute](https://supabase.com/docs/guides/platform/manage-your-usage/compute)
- [Supabase Egress](https://supabase.com/docs/guides/platform/manage-your-usage/egress)
- [Supabase DB／連線](https://supabase.com/docs/guides/database/connecting-to-postgres)
- [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security)
- [Supabase Auth](https://supabase.com/docs/guides/auth)
- [Supabase Project SAML](https://supabase.com/docs/guides/auth/enterprise-sso/auth-sso-saml)
- [Supabase Backups](https://supabase.com/docs/guides/platform/backups)
- [Supabase Regions](https://supabase.com/docs/guides/platform/regions)
- [Supabase Self-hosting](https://supabase.com/docs/guides/self-hosting)
- [Cloud Run Overview](https://docs.cloud.google.com/run/docs/overview/what-is-cloud-run)
- [Cloud Run Pricing](https://cloud.google.com/run/pricing)
- [Amazon SP-API Registration](https://developer-docs.amazon.com/sp-api/lang-en_EN/docs/sp-api-registration-overview)
- [Amazon Fulfillment Inbound](https://developer-docs.amazon/sp-api/docs/fulfillment-inbound-api)
- [Amazon Inbound Workflow Migration](https://developer-docs.amazon/sp-api/lang-zh_CN/docs/migrating-fulfillment-inbound-workflows)
- [Amazon Usage Plans](https://developer-docs.amazon/sp-api/lang-en_en/docs/usage-plans-and-rate-limits)
- [Shopify APIs](https://shopify.dev/docs/apps/build/apis)
- [Shopify Limits](https://shopify.dev/docs/api/usage/limits)
- [Alibaba Cloud ICP前提](https://help.aliyun.com/en/icp-filing/basic-icp-service/user-guide/icp-filing-application-overview)

未完成的研究：現場實際資料量／QPS、真實帳單、供應商region可用規格、工廠網路可達性、平台帳戶角色、此公司Amazon費用條件、中國資料跨境法遵及每份文件renderer相容性。以上不因文件寫好就算PASS。
