# 03 資料契約與整合

<a id="dc-ongoing-timing-20261221"></a>
**12-21 Owner更新：** 一條龍整合前，Ongoing原公司與跨公司均本月完工T2、下月完工T3、之後逐月順延，取代舊D-U07「原公司下月T2」。完整來源、公式與影響範圍見[本輪計算規則](CALCULATION-RULES-20261221.md#owner-calculations-20261221)。簡報已更新；22主節與引擎同步交Claude另卡處理，未宣稱已部署，舊證據不得覆蓋新決定。

> **內容初稿，非全部已驗證。** 整理：Claude，2026-12-16（Asia/Taipei）；Codex 於 2026-12-17 追加 §9：七大分類共同使用的資料、互動與 Agent 邊界，不改本檔各歷史證據的層級。
> 來源時間：Owner 決策到 2026-12-16；程式靜態證據最近 pin `49821f46`（2026-12-15，引用 Codex 紀錄）；分類清冊各有自己的 pin，維持 PROVISIONAL。
> 本檔只**摘要與引用**；規則權威在 22 與 [06 領域契約](evidence/UNBUNDLED-REFERENCES.md#ref-32ed0e7c5e46168b)。狀態標記同 [01](01-blueprint-and-responsibility.md)。

<a id="dc-three-layers"></a>
## 1. 三種東西，不要混在一起

| 層 | 是什麼 | 能證明什麼 | 不能證明什麼 |
|---|---|---|---|
| 既有系統 | GS（Apps Script）＋ Google Sheets，Live 正在使用 | 現在的行為 | 行為一定正確（D-U05） |
| 準備清冊 | [05 GS 分類](evidence/UNBUNDLED-REFERENCES.md#ref-db9b4ec411815e9e)（373 列，PROVISIONAL）、[11 分頁用途](evidence/UNBUNDLED-REFERENCES.md#ref-c4f018f4da1afcef)（103 tabs）、[12 欄位整合](evidence/UNBUNDLED-REFERENCES.md#ref-c5d5545526dda48b)（51 項判斷）、[13 整合審查](evidence/UNBUNDLED-REFERENCES.md#ref-67d417b71b87bf62) | 舊匯出與各自 pin 下的分類 | 今日 Live 狀態；去重已執行 |
| 未來 Server／DB | 設計文件、合成 fixtures、結構測試 | 模型契約的形狀 | 真實 DB、交易、Live 已驗證 |

[07 的 232 表](evidence/UNBUNDLED-REFERENCES.md#ref-9574c13b2f39c627)是**歷史草稿**，不是建置清單；去重沒有對 Live 執行。

<a id="dc-concepts"></a>
## 2. 核心概念與鍵

| 概念 | 鍵（概念層） | 公司與 scope | 狀態 |
|---|---|---|---|
| 公司 | company | — | 【已定】KM、ResUS、ResTW、KT（KT 不自動進三家公司操作範圍） |
| 站點 | 公司＋國家／規劃區域＋marketplace | 屬一家公司 | 【靜態，舊匯出】12-16 的逐列對照未取得；12-17 新主檔核對見 [§9.2](#dc-master-network-review)，不代表所有服務關係都已核實 |
| 倉 | warehouse_id（邏輯倉） | 綁一家公司（D-U01）；工廠屬 ResTW | 【已定】倉名依 Live DB，名稱不是所有權主鍵 |
| 主 SKU | master SKU | New 與 Like New 共用 | 【已定 22 §0.13】 |
| 庫存池 | 倉＋主 SKU | 池的公司＝倉的公司 | 【已定 22 §0.13；D-1】 |
| 異動 | 每筆分記需求公司與庫存所有公司 | — | 【已定 D-1】 |
| condition | Listing condition、倉用途 | — | 【已定】不從 SKU 字尾或倉名猜；Listing condition 用過後能否改【待 Owner D-3】 |
| 缺口結果 | run × cycle ×（站點 × 主 SKU） | — | 【現況】；之後粒度改 run × listing × window？【待 Owner P-14／PD-08】 |
| 草稿 | 帶缺口 run／cycle 身分 | 由站點決定公司 | 【現況】 |

<a id="dc-authority"></a>
## 3. 資料權威與來源世代

- 庫存權威依履約方式／倉型【已定 D-2】，細節見 [01 §3.1](01-blueprint-and-responsibility.md#bp-fulfilment)。未串接的來源是**未知**，不是 0。
- 異動紀錄與匯入報表快照**分開保存**；差異處理與工廠盤點來源仍待定【已定 A3 的範圍；其餘待】。
- 同一次計算要用同一來源世代才能比較；今天是分段讀取＋漂移偵測，偵測不等於快照【現況；PD-09 待 Owner】。
- 平台報表與系統數不一致時：列出待查，不互相覆蓋【已定 D-2】。

<a id="dc-writers"></a>
## 4. Writer 與寫入結果

| 主題 | 內容 | 狀態 |
|---|---|---|
| 單一入口 | 前端經 `doPost` 呼叫 GS handler | 【現況】 |
| 寫入結果分類 | 已證實保存但讀回失敗／有證據的寫入前拒絕／有證據的提交或回滾／**未知**；未知不重送、不清理 | 【已定 E1、E2 的範圍；設計】 |
| 草稿寫入順序 | 草稿 setValues → 同表內 flush 與讀回 id、cycle → journal；flush 呼叫本身不是成功證明 | 【靜態 pin `49821f46`，主 MD §13／23 §14】 |
| 身分預留 | 下單生成的身分預留可能是本次新寫或沿用舊值；拒絕不等於全域零副作用 | 【靜態】 |
| 日誌 | 失敗有遮罩日誌；成功沒有結構化紀錄；重建 Error 會遺失原始 cause／stack | 【靜態】；改善為【未來】提案 |
| 受限模組 | `00_config`、`66_`、`84_` 不讀內容；其 writer 盤點（G-6）【未取得】 | — |

<a id="dc-read-integrity"></a>
## 5. 讀取完整性

- 讀取不完整、來源不明、關聯缺漏 → 停在「未知」，不推論零寫入或可重送【已定 E1／E2 的範圍】。
- `NO_ACTIVE_DRAFT`、無 ERROR 日誌、DONE、`lastError=null`、餘額不變，都**不能單獨**證明零寫入。
- 合成證據（C-RB 回滾、C-AR 權威完整讀取）只證明模型契約，不證明真實 DB／Live。

<a id="dc-state-contracts"></a>
## 6. 狀態契約

| 契約 | 摘要 | 出處 |
|---|---|---|
| 結果封包、命令收據、outbox、scope 檢查 | 跨鏈慣例，提案（DRAFT） | [06 §0](evidence/UNBUNDLED-REFERENCES.md#ref-32ed0e7c5e46168b) |
| Confirm Shipment（SH-C11） | 第一條垂直流程；CS 案例 | [20](evidence/UNBUNDLED-REFERENCES.md#ref-73f2a6c4c73aeaee)、[21](evidence/UNBUNDLED-REFERENCES.md#ref-e8126f5a5c0b7191) |
| AI Plan 單站工作 | START／CONTINUE／STATUS／DONE；STATUS 純讀取 | 主 MD [§16](evidence/canonical/PHASE2_ENTERPRISE_ERP_ROADMAP_20261028.md#ai-plan-status-20261216) |
| 全有或全無 | Shipping Plan 批次提交、Request 建立【已定政策】。現況：Request Send 按 Series 分段寫入並有持久紀錄，可停在部分完成、再以原 key／checksum 續完——不是跨 Series 單一交易，政策與現況有差距【現況】 | 22 §0.8；主 MD [§20](evidence/canonical/PHASE2_ENTERPRISE_ERP_ROADMAP_20261028.md#all-send-update-20261216) |
| PO 分組設定（D-U08） | 存在既有 `request_orders.note` 的唯一一行 `KM_PO_GROUPING_V1:` 版本化 JSON（mode SPLIT／MERGED；缺少＝SPLIT；格式錯或重複就拒絕）。**不新增欄位，不是新 DB schema**；MERGED 表頭不合併公司庫存權利，明細保留分期與公司；不把 Send 改成資料庫交易，上一列的政策與現況差距仍在【已定 D-U08；程式在 Git `3bfe4fe6`，GS 未部署】 | 22 [D-U08](evidence/canonical/docs/phase2/preparation/22-owner-decision-pack.md#du-08)；主 MD [§25](evidence/canonical/PHASE2_ENTERPRISE_ERP_ROADMAP_20261028.md#release-request-draft-20261217) |
| 結果未知 | 傳輸失敗（例如 Failed to fetch）不等於零寫入；先讀原紀錄，再決定續完或拒絕，不盲目重送 | 主 MD §13、§20 |
| 拒絕後重新驗證 | D-4：不符就拒絕，修正後重驗；無強行核准 | 22 §0.6 |

<a id="dc-environments"></a>
## 7. 環境隔離

| 環境 | 用途 | 資料 | 規則 |
|---|---|---|---|
| Live | 正式作業 | 正式 Sheets | 正式憑證、Sheet／Script／部署 ID、Properties、trigger、webhook、收件人不複製到測試，也不寫進文件 |
| Sandbox | 測試 | 合成或經核准的去識別 snapshot | 啟動時要 fail-closed 擋正式 writer 與外部通知（驗證清單見主 MD §18 後續） |
| Local Server | Phase 2 準備 | 合成 fixtures | WP-1a 前沒有 Server／DB，不連任何正式資源 |

「同步」＝共同程式／契約基準一致；設定與資料刻意不同。目前三環境**不一致**（主 MD [§18](evidence/canonical/PHASE2_ENTERPRISE_ERP_ROADMAP_20261028.md#three-env-inventory-20261216)）。

資料面分五種，各自處理：schema／必要主檔／合成 fixtures／去識別 snapshot／交易歷史。清理資料夾不是 Live 去重或刪列授權；FK、稽核歷史、idempotency、對帳資料不可刪。

<a id="dc-integrations"></a>
## 8. 外部整合

| 來源 | 狀態 |
|---|---|
| Amazon 報表 | 【現況】平台倉權威 |
| Walmart 報表 | 【未來】計畫中；未接通＝未知 |
| 3PL／WMS | 【待 Owner P-13】 |
| Amazon 帳號 → 公司對照 | 【待 Owner】22 §2 #15 |
| 匯出與日期欄位的時區 | 【待 Owner】22 §2 #17 |
| 保存期限（歷史、稽核） | 【待 Owner P-10】 |

<a id="dc-enterprise-experience"></a>
## 9. 一個企業系統，多種閱讀與操作入口

Owner 新方向見 [D-U09～D-U12](evidence/canonical/docs/phase2/preparation/22-owner-decision-pack.md#owner-blueprint-20261217)。以下是工程整理／未來契約，不是新的 DB 建置清單或已部署功能。

### 9.1 七大原則共用資料與規則，不各造引擎

`權威來源 → 既有業務規則／領域契約 → 帶 scope／版本的讀取結果 → 地圖、站點工作區、報表、知識入口與 Agent`

- 地圖／3D 不保存另一份可任意變動的庫存；SKU 頁、站點頁、日報與 Agent 不各寫一套成本／缺口算法。
- 地圖節點、工作流節點、品牌分類、交易實體與 DB 表不是一對一關係；七大分類不直接生成七個資料庫或七個微服務。
- 未來 Supabase 方向來自 Excel B1；整合仍從現有主檔／關係與契約出發。舊 232 表不因新藍圖變成建置清單；不為減欄位而丟稽核、來源或公司權利。
- 新前端框架、地理套件、即時推播、任務引擎與 Agent 服務仍未選定。不將附件的 React／Cesium／Realtime 清單寫成實作承諾。

<a id="dc-master-network-review"></a>
### 9.2 本輪主檔對照：能證明什麼

| 來源 | 本輪讀取的最小內容 | 可支持的關係 | 不能推論 |
|---|---|---|---|
| `marketplaces` | ID、公司、國家／區域、站點名、幣別、履約、優先權、狀態 | 站點識別與本輪登記狀態 | active＝已有可規劃 SKU／今日 API 已接通 |
| `marketplace_skus` | marketplace_id、主 SKU、公司／國家／站點、狀態、補貨模型、履約、condition | Listing → Marketplace，逐列 scope 與條件 | 缺 SKU＝站點永久不存在；同 SKU＝同一筆 Listing；LIKE_NEW＝可做 New 規劃 |
| `warehouses` | 穩定 ID、代碼／名稱、類型、公司、marketplace、工廠／啟用、國家／區域、用途旗標 | 邏輯倉的主檔身分與分類證據 | 同代碼＝同一筆帳；同國家＝站點成員；FBA 類型碼＝必定 Amazon |

本輪查詢沒有讀地址、聯絡人、Email、價格、庫存或交易數量。相同檔案 modified time 與有限範圍內的對照一致，只能記錄這次觀察，**不能證明多次讀取是原子快照**，也不是 E1 已在整個 Live 實作／通過。

明確核對發現：

- 本輪範圍的 Listing 皆能用 marketplace_id 對到站點，公司／國家／站點冗餘欄位一致；只證明這條關聯，不代替權限驗證。
- hybrid 要往下看 Listing 的履約；平台報表與 3PL 的權威不能只依站點標籤一次選定。
- warehouse_id 是身分鍵；代碼跨公司重複須保留。`warehouse_type=FBA` 裡也有 Walmart／KM Walmart 紀錄，暫以「平台倉」視圖呈現；將來是否拆標準類型與平台屬性另審，不本輪改名／去重。
- REFURBISH 用途與 replenishment 旗標同時存在時，旗標不能單獨決定可用性；仍須核對 Listing condition、倉用途及既有資格規則。
- 三張來源不能完整證明 Listing ↔ warehouse_id 的服務／可用庫存成員關係；缺明確映射時顯示待確認，不用名稱、公司／國家或國家地圖位置替代正式關聯。
- 具名清單、列號、最小讀取範圍與匯總放在 Git 忽略的[私有對照](evidence/UNBUNDLED-REFERENCES.md#ref-93d182152a0d5a3e)；不複製整份 DB 到簡報、Sandbox 或 Local Server。

<a id="dc-visual-experience"></a>
### 9.3 2D／2.5D／3D 的分工

以下是文件中的工程提案，尚未將現有網頁改成新監控介面。

| 入口 | 建議形式 | 點入後 | 必須維持的邊界 |
|---|---|---|---|
| 全球監控 | 2.5D 平面世界地圖優先；3D 地球選配 | 公司／市場 → Marketplace → 站點工作區 | 不讓背面地球遮掉必要站點；未定位僅顯示區域級示意，不偽造精確位置 |
| 站點營運 | 平面地圖＋站點卡＋2D 工作區 | 庫存、銷售、廣告、上架／維護、補貨、日報與任務 | 公司／Marketplace／condition、資料截至日、來源狀態不能因縮放而消失 |
| 工廠／供應網絡 | 3D／2.5D 關聯圖 | 產品線、工廠、供應商、物流商及其文件／單據 | 線代表哪種關係要明示；架構排版不是實際貨物流向或所有權轉移 |
| Workflow | 2.5D 流程圖＋清楚狀態 | 前置條件、責任、審批、輸入／輸出、例外 | 動畫／亮燈不是後端成功收據；尚未接通不能標綠 |
| ERP 精準作業 | 2D 表格／表單／審核摘要 | Request、Shipment、FC、費用與資料維護 | 重要動作仍有驗證、鎖、確認、讀回與未知處理；不靠拖 3D 物件就扣庫存 |
| 知識／資源／note | 可搜尋目錄＋關聯閱讀 | 用途 → 已定內容 → 流程／來源 → 狀態 → 問題 | 草案、已採用建議與正式決策分層；保留筆記原 nodeId，不以改分類刪筆記 |

點選可平滑縮放／聚焦，右欄列子項目與說明，再往下鑽；浮動看板可補節點圖像，但關鍵資訊也要可用鍵盤／點擊取得。減少動畫、低效能／無 WebGL 的 2D fallback 與返回父層路徑都保留。色碼、字型、H1～H6、標籤與間距沿用同一套待核准 token，不讓每個場景自訂一套規範。

### 9.4 日報、成本與任務的共同證據

- **每日卡片：** 記站點／公司／範圍、統計期間／時區、資料截至日、來源／讀取狀態、異常與待辦。沒數據、讀取失敗、過期與零值分開，不先產生任意健康分數。
- **成本與獲利：** 每項費用保留來源、期間、幣別／匯率口徑、預估／實際及分攤證據；連回 Campaign 或單據，不把缺費用當零。公式、認列、分攤及歸因尚待確認，詳見 [02 §9.6](02-business-rules-and-workflows.md#wf-sku-profitability)。
- **任務：** 有提出者／負責人／期限／狀態、對應實體／流程步驟與成果證據。通知成功、任務完成、業務命令完成分開；取消任務不自動取消 PO 或回滾庫存。
- **Agent：** 分清讀取／建議／草稿／待核准／已執行／未知。需要操作時透過正式命令與權限、預期版本／冪等與收據；未知結果先核對，不由模型自行重送或清理。這是設計邊界，不表示完整 Agent API 已建立。
- **模擬：** 假設、資料版本、影響範圍與正式資料分離；情境結果不是正式 FC／訂單。採用方案仍需權威規則與受控命令，不把模擬寫回當一般儲存。

### 9.5 文件與討論的變更閉環

`note／提案 → Owner 確認來源 → 唯一決策主節 → 大全摘要與來源索引 → 工程變更／測試 → 受控發布 → Live 驗收 → 更新現況標記`

本輪只更新 MD，保留既有 34 個 nodeId 與筆記；網頁仍是四大分類本機原型（*12-17 更正：* 本機網頁 `one-preview-1` 已改為七大核心原則，原 34 個 nodeId 與筆記保存 key 不變；這句是當時敘述）。後續把七大分類接到視圖時，先建舊節點 → 新閱讀分類的映射與相容測試，不把「改分類」當刪 ID／重建 note 的理由。瀏覽器 localStorage 仍不是多人協作資料庫。

<a id="dc-backend-stack-20261218"></a>
## 10. Server 語言建議與週一本機工程檢查點

**2026-12-18 工程建議，供工程師確認；不是已部署或已完成遷移。** Owner指定這兩天以Claude本機實作為主，優先三目錄收斂、共同程式基準對齊、DB Supabase化與GS邏輯移植。Owner可回覆小範圍決策，但整包角色／RBAC定調不作為離線實作前提。

| 層 | 建議 | 分工與理由 |
|---|---|---|
| 主後端語言 | **TypeScript，啟用strict** | 延續現有JavaScript／GS純核心及對等測試，明確定義命令、結果、狀態與adapter型別；不是把.gs副檔名改掉便算移植 |
| 執行環境 | **Node.js受支援LTS，鎖定一個主版本與依賴** | 延續既有Node測試工具鏈；不為追新版先全面升級，不選Current／Alpha作正式基準 |
| 資料庫 | **Supabase／PostgreSQL，SQL migrations** | 用交易、唯一鍵及版本控制保護核心資料；複雜業務命令由Server協調，不讓前端任意直接改業務表 |
| 離線工具 | Python | 保留已有欄位對照、資料品質與遷移驗證器；不再另造一套Python業務後端 |
| 外部I/O | 可替換adapter與背景工作 | registry／lease／outbox與Drive／寄送分開；跨DB與外部服務不宣稱單一ACID交易 |

這是根據目前GS／JavaScript資產與既有測試的工程選擇，不代表其他語言不能使用。TypeScript的型別主要在編譯時檢查，仍需執行期輸入驗證、伺服器身分及RBAC，不能以型別取代授權。

### 10.1 這兩天可先做與不可代定的邊界

- 可先完成本機候選模組、實際SQL migration、合成資料測試、隔離adapter、欄位追溯與去重分類報告；未知原值留在staging，不猜型別、不刪來源。
- 角色尚未定調時，用合成人員與可注入政策測試，正式權限預設拒絕；不能以Owner不在場為由暫時全部放行。
- 真實資料列讀取、既有DB修改、移除檔案、雲端GS部署與Live改動仍須各自符合授權。三環境對齊是共同程式一致且設定／資料隔離，不是複製正式設定。
- DB的142表／3,197欄與其約束仍是設計基線；不能將1,441條提議約束全部直接執行。先建可追溯staging及已定主線，再輸出未實作／待裁定項。
- 12/18本機PATH僅確認Node／npm等可用，未找到tsc、docker、psql或Supabase CLI；不代表整機未安裝。先盤點已安裝的具名工具；工具缺少時標為BLOCKED_TOOLING，不把靜態檢查當真Postgres／Supabase驗證。

### 10.2 12/21（一）工程師協助確認

週一不是正式交付、移交或Server完工日。請工程師協助確認「這份本機工程是否可繼續」：

1. 三目錄用途、來源pin、已合併與未合併差異，以及Sandbox v77專屬差異都有證據。
2. DB migrations可重建至哪個層級、來源欄位是否有遺漏、哪些型別／去重結果仍未驗證。
3. GS清冊每個功能有對應的TypeScript實作、相容層或明確未移植原因；PO文件fake通過不等於Send PO已移植。
4. 本機啟動、測試、故障注入與回復可重現；M7存活、跨request重複文件、真renderer與持久化缺口未補完前，維持待確認。

官方依據：[TypeScript Handbook](https://www.typescriptlang.org/docs/handbook/intro.html)、[型別擦除與strict檢查](https://www.typescriptlang.org/docs/handbook/2/basic-types.html)、[Node.js LTS政策](https://nodejs.org/en/about/previous-releases)、[Supabase的PostgreSQL資料庫](https://supabase.com/docs/guides/database/overview)。查核日期2026-12-18。框架、部署主機與登入供應商不在本節擅自定案。

<a id="dc-owner-decisions-20261218"></a>
## 11. Owner四項定調：1A／2A／3A／4B

Owner已明確回答，不再是未答候選；[原文與完整邊界](evidence/UNBUNDLED-REFERENCES.md#ref-71dcb31de9ab70e3)作為此次決策證據。Round-e已核對Claude追加至22唯一Owner主節D-U14～D-U17；下表工程狀態為當時紀錄，現已部分實作，仍待缺口修正與驗收。本節只摘要，不另造規則。

| 項目 | 已定政策 | 工程／執行狀態 |
|---|---|---|
| 草稿取消（1A） | 限未Confirm／Dispatch且未開始外部作業；釋放未耗用預留，原計畫未改且核准有效可用新草稿ID重建，歷史保留 | 待實作與交易／冪等驗證；不開放取消角色 |
| 文件沿用（2A） | 同PO同內容已有可驗證成功文件則沿用；刻意重產獨立命令 | 待套用已定政策；不自動寄信或發行PO |
| 未知／HOLD（3A） | 先查原請求與收據，由有權人員具名處理，不盲目換ID重產 | 人工處理的身份／權限仍須實作，未完成預設拒絕 |
| 未綁定空白FC（4B） | 沿用Live空白視為新品的有效值；原空白與推定來源保留，不補造listing | 待新Server相容實作，不改Live；來源失敗／缺欄與REVIEW_REQUIRED不因此放行 |

四張決策卡完成不代表三張Claude工程卡完成，更不代表部署或業務驗收。既有RC-5、公司綁倉、來源可信度與其他資格檢查不因本輪定調取消。

<a id="dc-warehouse-flags-20261218"></a>
## 12. 倉庫停用與停止補貨分開控制

Owner本輪兩題皆選A，[完整決策與邊界](evidence/UNBUNDLED-REFERENCES.md#ref-2563382c3385997e)已記錄。Round-f已追加22 D-U18／D-U19並接入0023本機合成旗標；下表待工程欄保留當時需求，不代表尚無接線，正式來源仍未驗。

| 開關 | 已定政策 | 尚待工程 |
|---|---|---|
| `is_active=false` | 即使計畫已核准，仍拒絕新建Shipment Draft；先恢復啟用並重驗來源 | 可信主資料、提交前版本重驗及競態測試 |
| `is_active=true`、`is_replenishment_enabled=false` | 只排除自動補貨／規劃，已核准出貨照常檢查後可繼續 | 不可將規劃排除條件誤套成所有出貨禁令 |

停用不刪庫存、不自動取消舊草稿，也不阻止查詢或授權後受控釋放。缺欄／讀取失敗／來源不可信不可當啟用。這不是RBAC、預留writer切換或部署核准；工程完成仍需另驗。既有庫存池與condition政策不重問、不覆寫。

<a id="dc-pool-writer-fc-quantity-20261218"></a>
## 13. 逐池單writer與FC數量唯一配對

Owner已明確選C／A，[完整來源與邊界](evidence/UNBUNDLED-REFERENCES.md#ref-a60840ca030b3a8e)已記錄，待Claude追加22唯一主節及實作；以下不另造政策。

| 決策 | 已定內容 | 尚未核准／完成 |
|---|---|---|
| 預留writer：C | 倉庫＋主SKU逐池切換，每池同時只有GS或Server其中一方新增／釋放預留 | 切換時間、順序、舊預留／在途草稿對帳及回復方案另行核准；現在不執行切換 |
| FC數量：A | 同年／公司／站點／主SKU，只有一列舊未綁定和一列BOUND NEW，唯一NEW listing且等量才計一份；100＋100計100 | 異量、多配對、來源或修訂不明維持暫停待審，不取max/min、不當0；工程未接入 |

保留兩列raw與lineage，不刪、不合併、不補造綁定；4B的condition政策不改。兩個不同listing的需求不因本決策自動去重。任務決策卡done不是工程done、正式RBAC或部署通過。

Round-f獨立校驗228檔manifest／210快照，中文根P16、P17、P19整套與清理通過；P9、人工M1–M4、真資料品質與三環境對齊仍未完成。主後端仍採§10的TypeScript strict／Node／PostgreSQL方向，沒有改成另一套語言。

Round-g更正：RW-C與FC-A已追加22 D-U20／D-U21並有本機程式，並非實際切換。獨立覆核新增交回GS的餘額對帳、Confirm後連續作業、FC報告／batch來源綁定缺口；既定政策不變，工程整卡未通過。P9中文路徑已修，但其固定pin讀取方式仍待補。

<a id="dc-ready-cancel-20261218"></a>
## 14. ready_to_ship取消的外部作業證據

Owner明確選C，[完整問答邊界](evidence/UNBUNDLED-REFERENCES.md#ref-2a8613c337a83ac1)已記錄，待Claude追加22唯一主節及實作。

- ready_to_ship尚未Confirm，只有Server可確認外部物流作業未開始時才可取消；STARTED或UNKNOWN拒絕並轉具名處理。
- 取消、未耗用預留釋放、歷史、收據與outbox必須原子且冪等；已shipped的耗用不以此取消回滾。
- 前端勾選／note、自報actor、僅狀態名稱不是可信證據；需Server來源版本／CAS與外部開始、Confirm競態驗證。
- 未接可信外部資料或正式角色時，實際入口仍拒絕，可用合成可信adapter驗本機路徑。不解除PO allocation HELD，不開角色或部署。

決策卡完成不是工程完成；目前本機仍只允許原draft取消。完整Approve／Confirm、目的倉入帳／在途、真實資料、Supabase RLS與三環境對齊不可混作一個完成狀態。

Round-h更正：0029已在可信合成來源上實作ready取消C，獨立P28Z 12/12；真正外部來源與角色未接，實際入口仍拒絕，不是正式取消已開放。

<a id="dc-stock-correction-20261219"></a>
## 15. Server持有庫存池的盤點修正採A

Owner本輪明確選A，[完整來源](evidence/UNBUNDLED-REFERENCES.md#ref-6181f7078645bf56)已記錄，待Claude追加22唯一主節及實作。

- 真實盤點修正由經核准的Server庫存調整命令入帳，保留原值、delta、理由、證據與稽核。
- GS是證據／觀測，不直接重設opening，不因晚到舊匯出恢復已出貨量；重新開帳另案核准。
- 本次只定方向，不開正式角色、不執行庫存調整、不授權真資料列或GS／Live寫入。未核實差異仍HELD。

Round-h三個P1在本機核心有修復證據；真GS receiver／freeze／routing、跨程序FC信任、舊池opening、PO allocation與正式外部來源另列缺口。四項Codex技術通過詳見[確認清單](evidence/UNBUNDLED-REFERENCES.md#ref-7c4dd51c7e5a7aaa)，不是Supabase或整體Server驗收。

當前DB是2,306既有表頭快照的結構落地：463來源core欄為text候選、1,843 staging；沒有真資料品質／型別核准或正式去重。主後端仍沿用§10的TypeScript strict／Node／PostgreSQL，資料品質工具保留Python。
