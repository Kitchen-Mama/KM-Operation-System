# KM 營運系統｜任務簡報與專案進度

本次任務簡報來源發布：2026-12-30，分支 codex/local-server。下方舊版「未 Push」等文字屬歷史紀錄，以本段及目前狀態為準。

**平常使用的簡報仍是原本有 3D 圖的那一套，不是這份 Markdown。**

- [3D 架構簡報來源](web/explore.html)
- [任務工作區來源](web/tasks.html)
- [視覺 Roadmap 來源](web/project-roadmap.html)
- [本期六個重點](PROJECT-ROADMAP.md)
- [目前任務狀態](CURRENT-TASK-STATUS.md)

GitHub 的 HTML 檔案頁只能看來源，不能直接操作簡報；共享互動網頁尚未另行部署。整份專案在本機可由 Node 執行 tools/serve-brief.cjs 預覽。Roadmap 以營運同仁及主管為對象，工程附件另收合。

往後先在本地整合已確認的任務更新，再核對差異後小批發布到 codex/local-server；不把候選寫成已驗收，不連帶發布其他產品修改。這個 repo 目前公開，不宣稱僅公司內可讀；本次不改 main、Live 或網站部署。

---

## 以下為既有版本歷史

# 最新本機候選：v29 SKU Roadmap範圍統計

[任務介面](web/tasks.html)／[q輪覆核](CLAUDE-Q-REVIEW-AND-NEXT.md)／[Owner新答覆](SKU-OWNER-DECISIONS-20261222.md)。本輪未Push；以下舊版本說明按歷史閱讀。

# 目前主軸：SKU 優先模組化移植

[任務與完整Roadmap](web/tasks.html)／[SKU藍圖](SKU-MVP-ROADMAP.md)／[Claude下一輪](CLAUDE-P-REVIEW-AND-NEXT.md)。本機候選，尚未Push；舊前置保留，新MVP未實作或驗收。以下為歷史交接資料。

# 當前完整可攜候選：r3／GS審查／v27

[當前工程入口](ENGINEER-START-HERE.md)／[Owner](OWNER-REVIEW-START.md)／[權限來源初填](attachments/permissions-initial.xlsx)。READY NO；未驗收、不部署。當前DB只有r3；以下原手冊的時間線與舊測試數字皆按日期閱讀，不當作本輪實跑。

# Kitchen Mama ONE 企業架構與作業指南

最新本機 R26／任務 v26（61項）：[Owner核對入口](OWNER-REVIEW-START.md)。ONE-C-07限定靜態清冊已由Codex受託技術結案，角色回填仍在ONE-C-20；第m輪及DB／GS未代驗收。此更新尚未再次推Git，等Claude完成與Codex覆核後才發布下一候選。

最新 R25／任務 v25（61項）：Owner 已核准把可攜手冊與 DB 待驗收候選發布到 `codex/local-server`。正式交接入口將是 Local Server 的 `docs/system-handbook/web/tasks.html`，Main 原件保留。工程師透過 GitHub Issue 回報固定 commit、結果與證據；回報不是 Owner 核准。此例外不表示三環境同步、正式部署、真資料匯出或角色已通過。跨路徑的個人備註需先匯出再匯入，Git 不會同步瀏覽器儲存。

以下為歷史版本紀錄，不應用來取代本段現況。

最新R24／任務v24（61項）：[任務工作區](web/tasks.html)／[23項舊任務修復說明](TASK-WORKSPACE-RECOVERY-20261221.md)／[Claude加速續作指令](evidence/UNBUNDLED-REFERENCES.md#ref-e7e5b33b8150a2e5)。本輪修正截圖中的one-tasks-dc5d7afd-20261217-v1未被識別，以及舊模板sN檢核被誤判為自訂的問題；有備份才同步，備註／明確個人操作保留，不需逐項合併。第l輪交接已整理，雲端／Supabase／正式角色／工程師驗收仍未通過。以下R23為品牌與組織那一輪的紀錄。

最新任務／發布關卡（2026-12-21）：[三環境 Gate](evidence/UNBUNDLED-REFERENCES.md#ref-d70bf8dff68a8acb)／[Codex 代理初驗案例](evidence/UNBUNDLED-REFERENCES.md#ref-a43b889fe46d9fb4)。任務種子 v23（61項）；先對齊、再初驗、後發布。現況 BLOCKED，不宣稱三環境同步或初驗已通過。

最新手冊R23：[品牌理念與公司組織架構](web/explore.html?node=organization&mode=directory)／[品牌來源與組織讀取邊界](BRAND-AND-ORGANIZATION-20261221.md)。品牌區分Statement、Story、雙語Playbook；公司區列四家公司及部門。五個HTML入口都顯示R23版本，回到分頁時唯讀檢查本機版本，有新版才提示載入，不自動清除或打斷個人工作。index.html是畫布，explore.html是架構，tasks.html是任務，並非互相替代的新舊檔。首次使用新增提醒前的舊分頁仍需重新載入一次。

最新介面：[Global Marketplace & Warehouse · 離線2.5D地圖](web/network.html)／[新層級與讀取邊界](HANDBOOK-STRUCTURE-20261221.md#hierarchy-20261221)。站點分類只列「地圖／Operation User Guide」兩入口；第六項改為「產品與供應管理」，下分Factory、Outsourcing Supplier、Product Management。原69個內容ID保留，本輪品牌／公司六節點加入後共102個內容節點；3D全貌只先顯示根及七大項，不平鋪所有內容。右側資料、任務詳情與地圖清單可拖寬，手機改上下排列；來源與歷史收合，規則重點優先。

本輪簡報：[實際站點／海外倉／工廠名單](LIVE-NETWORK-20261221.md)／[六種公式及Owner最新月份定調](CALCULATION-RULES-20261221.md)。分類、3D、畫布共用資料已更新至12-21。16個站點按Marketplace display name顯示；12海外倉、2工廠按Warehouse name顯示，425筆FBA只排除名單展示。原公司與跨公司Ongoing均本月T2、下月T3；引擎尚待Claude對齊，不以簡報更新冒充實作通過。

Owner授權整理舊任務：v22已修正早期無-v日期版、one-tasks-vN及先前失敗備份會被漏掉的問題，備份按目標版本分開保留；失敗後可重試，明確按「同步最新進度」也能處理其他合法匯入版本。先保存完整原始JSON，重試前保留前次備份歷史；備註、自訂卡、個人操作／已讀／不同決策不靜默覆寫。頂部直接顯示目前／最新任務數與版本，資源附版本標記。這不代表已讀到使用者Chrome實際儲存內容；新程式需在頁面重新載入後執行，不需Console，不清除localStorage。

最新分工：[協作與 DB 優先工程檢查約定](WORKING-AGREEMENT.md)／[Claude 單項續作補充](evidence/UNBUNDLED-REFERENCES.md#ref-fb8cb37befd06cb8)。Claude 主責本機實作，Codex 主責同步／GS／任務與覆核，Owner 定角色權限。發布至同一 Operation System repo 的 `codex/local-server`；DB 先交工程師確認，GS 另批。逐頁互動已有靜態交接，未知接線留給工程端，不代填角色。

前輪工程資料（2026-12-20）：[第 k 輪 Summary](evidence/history/outputs/phase2-k-codex-review-20261220/SUMMARY.md)／[本機實檔與同步現況](evidence/UNBUNDLED-REFERENCES.md#ref-1173bec24c3d63e0)／[DB 工程師檢查包](evidence/history/outputs/phase2-k-codex-review-20261220/ENGINEER-DB-REVIEW.md)／[第 l 輪 Claude 指令](evidence/UNBUNDLED-REFERENCES.md#ref-b51ba17fdf4a07da)。以下過往日期與測試數字保留為歷史，不代表最新完成度。

狀態：2026-12-17 本機預覽 `one-preview-1`，暫用 Kitchen Mama ONE（可再改）。七大核心原則、完整流程與來源索引已同步到 3D／分類／畫布。不是 Live 操作介面或正式設計系統。簡報本輪未 commit、未 push；Live 修正 `0ad6125d` 的發布另行記錄，不與簡報混用。

## 入口

- [Kitchen Mama ONE · 3D 全貌與分類探索](web/explore.html)：七大原則、逐層子項目與流程關聯，原畫布及筆記保留。
- [Global Marketplace & Warehouse](web/network.html)：真實國家／州省底圖與主檔卡片；國家層級市場不假造州省歸屬，不接Live寫入。
- [開啟架構畫布](web/index.html)：不需要安裝、建置或啟動 Server，直接開啟 HTML。
- [任務工作區](web/tasks.html)：我的任務／Claude任務／共同任務，獨立目標、目前Owner、檢核、備註與候選交接紀錄。
- [版式標準 v1](web/standards.html)：H1–H6、副標題、內文與 Tag 的本機工程展示基準，尚非全系統已核准標準。
- [01 系統藍圖與組織責任](01-blueprint-and-responsibility.md)
- [02 業務規則與流程](02-business-rules-and-workflows.md)
- [03 資料契約與整合](03-data-contracts-and-integrations.md)
- [跨公司過剩配給定調 V1](02-business-rules-and-workflows.md#wf-surplus-resolution-20261216)：設計已定，尚未改引擎；畫布／3D 的規劃、缺口、採購、工廠節點均附來源。
- [Owner 規則唯一主節](evidence/UNBUNDLED-REFERENCES.md#ref-65f88c08d1ee8fbe)
- [訪談與進度入口](evidence/UNBUNDLED-REFERENCES.md#ref-85c70ef44f49d45a)

## 分工與內容

### 任務工作區（2026-12-17）

2026-12-19 round-h進度覆核：種子v14共61項（Owner37／Claude24）。[五線進度與加速安排](evidence/UNBUNDLED-REFERENCES.md#ref-744233a696ff158e)明示：三環境未對齊、實際搬移0、全頁事件未完成；134動作／186出貨控制是候選，不混算。新增[134動作角色待填CSV](evidence/UNBUNDLED-REFERENCES.md#ref-cbd5f6a27cf30032)，可先審但不是全頁交付。Codex獨立21套PASS（8套真PG清理全過），驗證299檔／281快照；依本輪授權新增四項限定技術通過：DB覆蓋分類、Plan→Draft交易切片、4B核心、可重現檢查準備；[範圍與原因](evidence/UNBUNDLED-REFERENCES.md#ref-af9179f468cbea2f)不含真資料／完整GS／RBAC／M1–M4。Owner已選盤點修正A；新增明確的最小資料匯出授權待確認卡，不讀業務列。Sandbox執行責任Codex、不再要求Owner重指定；Claude下一輪優先隔離入口、全頁事件與三目錄核准包。舊瀏覽器仍須預覽合併，保留原筆記／決策。

以下v13等為歷史，不能當本輪未解數或現況。

2026-12-18 round-g覆核：種子v13共57項（Owner34／Claude23）。Owner已定ready_to_ship取消採C：Server能確認外部作業未開始才可取消，未知拒絕；工程未因此開放。Codex驗證264檔manifest與246快照，獨立選跑14套全PASS，含中文根4套真PG與清理。仍新增兩個P1缺口：C14未校對扣貨餘額即可交回GS；FC report可搭不相符batch仍回QUANTITY（已重現）。Confirm後同池連續出貨也尚未閉環，新增Claude P0任務。P9中文路徑已有證據，但其GS來源未走pin；不整卡通過。詳見[覆核／下一輪指令](evidence/UNBUNDLED-REFERENCES.md#ref-6a7340ec2eae0de6)、[ready取消§14](03-data-contracts-and-integrations.md#dc-ready-cancel-20261218)。舊瀏覽器以核對最新任務預覽合併，保留原筆記。

以下v12等為歷史，不代表現在的待答或實作狀態。

2026-12-18 round-f覆核：種子v12共55項（Owner33／Claude22）。Owner已選C逐池單一預留writer，以及A唯一配對等量FC只算一份；兩張決策卡完成、工程未因此完成。Codex驗證228檔manifest與210檔快照；獨立子集15 PASS／U10 SKIP，含中文根P16 26/26、P17 13/13、P19 10/10與清理全過，上一輪對應失敗已修。仍缺P9中文根、store真DB變異、正式Approve／Confirm、真資料品質與三環境對齊。未新增整卡通過。詳見[覆核／指令](evidence/UNBUNDLED-REFERENCES.md#ref-60d437b3af310078)、[新決策§13](03-data-contracts-and-integrations.md#dc-pool-writer-fc-quantity-20261218)。原任務與筆記須預覽合併，不自動覆蓋。

以下v11等更新為歷史；當時的失敗與待決保留，不代表目前仍未回答。

2026-12-18 round-e覆核：種子v11共53項。Owner新增兩項倉庫決策：停用拒絕新建草稿；只停止補貨但仍啟用，不攔核准出貨。決策卡完成，工程仍待接線。1A／2A／3A／4B已有本機實作，三張工程卡仍doing；新增FC數量重疊對帳，未擅改數量政策。Codex驗證213檔manifest及195檔前後一致；獨立非DB子集13套PASS、U10 SKIP，但真PG的P16／P17兩套因中文路徑清理失敗皆FAIL，業務情境16/16與13/13通過不抵銷清理失敗。自建實例已停止，證據目錄保留。重新核准重建、提交失敗測試及文件仍有缺口，未新增整卡技術通過。詳見[覆核與下一輪指令](evidence/UNBUNDLED-REFERENCES.md#ref-427ca0911f9d4730)、[倉庫決策§12](03-data-contracts-and-integrations.md#dc-warehouse-flags-20261218)。舊瀏覽器先核對最新任務、預覽合併，不覆寫筆記或已定決策。

歷史v10：2026-12-18 Owner四題已定：1A／2A／3A／4B，當時50項。四張Owner決策卡完成、無待選項；新增三張Claude工程卡：草稿取消／釋放／重建、PO文件沿用與未知結果恢復、空白FC新品相容。第4題採B，不採先前推薦A；原值與推定來源保留，不改Live、不補造listing。[資料契約§11](03-data-contracts-and-integrations.md#dc-owner-decisions-20261218)及私有phase2-owner-decisions-20261218/DECISIONS.md記錄完整邊界。角色與部署沒有因此放行。

歷史v9（已被上方v10更新）：2026-12-18 Owner授權技術覆核，當時47項。ONE-C-02／12／13依限定範圍由Codex技術通過；P2-LOCAL-REPLAY因最新入口與過期敘述退回Claude。新增獨立的Codex技術覆核欄，與Owner決策分開；第二批五項只標部分覆核。GS實跑checksum106／preview149／identity130、DB01 23/23；續修中的至少23檔已不同於舊165檔清單，舊33/33只作歷史，不能當當前新程式全過。當時四題Owner選項仍空白，原始題目見私有phase2-delegated-review-20261218/OWNER-QUESTIONS.md；現已回答1A／2A／3A／4B。M1–M4與部署仍未代核准。

2026-12-18 出貨切片覆核：種子v8共47項，新增固定提醒列「待我決策／待我覆核」、下一項定位與短暫高亮，遵從減少動態效果設定。決策無預設選項，需明確記錄；已讀不等於核准，記錄不套用業務系統。4項待決：取消／釋放／重建，以及原J6／HOLD／空白FC。另2張庫存卡引用22 §0.6／0.8／0.13既有定調，不重問：池為倉庫紀錄＋主SKU，condition由可信Listing與倉庫用途檢查、工廠只出New。出貨／DB工程候選轉Owner待覆核，service仍doing；新增PG清理安全、庫存來源橋接、前端命令契約。Codex核對LATEST三hash、165檔hash及15套獨立子集；Claude33套／13套真PG分開引用，人工4項UNRUN。詳見私有phase2-ship-review-20261218；舊瀏覽器先以可見的「核對更新」預覽合併，不自動覆寫筆記或決策。

以下v7／v5／v4為歷史紀錄，不代表現行待辦數。

2026-12-18 續輪整合覆核：種子v7共38項。三項P2-LOCAL整合步驟已有證據，交接給Owner待確認，不是業務核准。新增Claude三項P0：service原子授權綁定、DB覆蓋／安全分類校正、已核准合成計畫到Shipment Draft與庫存預留的交易切片。Codex驗證LATEST與128檔hash，獨立重跑14套；Claude全24套及6套真Postgres證據分開列，人工4項仍UNRUN、READY仍NO。0011新增72欄尚未納入F覆蓋分類，不能把舊391／1909當最新總數。詳見私有phase2-integration-review-20261218；原筆記與勾選仍需預覽合併，不自動覆蓋。

2026-12-18 本機工程優先更新：種子v5共35項，新增P2-LOCAL-DB／TS／REPLAY，Owner整包角色／RBAC／七大架構定調這兩天不作為離線實作前提，真正的業務歧義仍拆小題詢問。技術方向已放入「Server與資料層」與[資料契約§10](03-data-contracts-and-integrations.md#dc-backend-stack-20261218)：工程建議TypeScript strict／Node.js LTS／Supabase PostgreSQL，Python保留作資料驗收工具。週一由工程師協助確認能否繼續，不是正式交付。前輪50項任務候選尚未整批套用，需以當下種子去重目標與追溯ID。

2026-12-18 更新：種子 v4 共32項任務，分工類型與目前Owner分開。補入資料遷移／切換、驗收案例、外部服務、運維要求、全頁互動事件、七大架構定調與估期依據。12/21（一）是工程師協助驗收確認的檢查點，不是交付；Owner目標12/23（三）前完成業務定調。

Claude完成候選檢核與前置條件後，可用「交接給我確認」附摘要／證據，任務Owner切成我、狀態待確認，新增尚未勾選的Owner確認步驟；分工類型保留。通知可標記已讀，但不等於核准或任務完成。這是本機任務紀錄，不是登入／RBAC，也不會執行業務操作。Claude背景工作不會自動推送到此頁；須由Codex整合結果，或匯入符合模型的候選備份。

既有瀏覽器資料不自動覆蓋。重新載入後以「核對最新任務」預覽新版；衝突預設保留本機，僅明確選擇的項目採用新版，備註仍保留。新版種子中的交接通知只有採用該項更新後才會出現。

初版含24個有來源的任務，現行總數以頁尾catalog version及上方最新更新為準。分為環境整備、動作與契約、Server遷移三章；可新增與編輯、勾選檢核、寫備註、封存／還原及匯入／匯出JSON。完成需要檢核全數通過、前置任務完成且阻擋原因清空；有決策欄的任務還需明確記錄選項。實際部署／資料異動仍需各自具名授權，不由打勾觸發。Claude區是分工紀錄，不會遠端啟動Claude；Sandbox改由Codex接手，該任務內明示執行責任。

資料使用獨立localStorage key `km.one.tasks.workspace.v1`，不改原畫布筆記。只在同一瀏覽器／開啟路徑保存，並非多人即時同步；換裝置、清除瀏覽資料或移動HTML可能取不到原紀錄。使用匯出備份，JSON可能含內部內容，勿加入公開Git。匯入上限2MB、500任務，先預覽衝突，預設保留本機；跨分頁變更會阻止舊頁覆寫。無法儲存時明示僅在記憶體，不宣稱成功持久化。

任務來源為Claude `dc5d7afd` 結案與Owner補充。Codex已取得Live 97張業務表第1列表頭，6張備份只取metadata；尚非資料內容、去重或Supabase驗收。真正Sandbox已確認，限定文件包更新為第77版：13／39／63與唯讀98，原router閘門保留。原生唯讀檢查32個啟用範本、2個獨立輸出根目錄，觸發器0。Owner同意共用原範本，禁止改原件，產出留Sandbox。全量schema／runtime／前端仍未完成，不能把77版當成整包追平。完整識別、DB與部署證據只存私有outputs。

catalog v2加入共用範本決策與77版狀態；已保存的舊任務不靜默覆寫。出現「核對最新任務」時可預覽合併，衝突預設保留本機，筆記與勾選保留。

驗證：`node --test docs/system-handbook/tests/tasks.test.cjs`；瀏覽器測試 `tests/tasks.browser.cjs` 需指定 `PLAYWRIGHT_MODULE`、`CHROME_EXECUTABLE`、私有 `TASK_ARTIFACTS`。不需要安裝或啟動Server，直接開啟HTML。任務資料與原架構索引分離，69節點、34原ID與44格來源索引不變。

Claude 負責三份大全的內容整合：系統藍圖與組織責任、業務規則與流程、資料契約與整合。正式內容仍在既有主節，尚未另建重複規則副本。Codex 負責畫布程式、互動、保存與測試。

三份內容初稿已由 Claude 建立，尚非全部已驗證。分類預覽、3D 與畫布共用節點 ID；原 34 個 ID 不刪不改，新增分支並重新歸類為七大原則。69 個節點分開呈現用途、已定內容、藍圖規則／流程、落地狀態與待確認；文化原文、物流商／供應商完整對照、EU 規劃粒度及 KT 銷售站點不代填。具名工廠／3PL 仍在私有附錄，不公開真實資料或推測完整服務映射。

## 3D 全貌

同一個 explore.html 頂部有「分類探索／3D 全貌」切換。3D 可滑鼠拖曳、觸控旋轉／縮放、方向鍵轉動、選取節點、篩選分類、開關自動旋轉與回到全貌。右側選單提供不依賴滑鼠的完整節點入口；點節點會高亮直接關聯，規則與筆記仍回到原本的 MD／畫布，不建立另一份筆記保存。

3D 位置是架構排版，不是倉庫的地理位置、物流即時狀態或庫存數量。缺名單仍維持未知。圖檔下載只含 3D 場景，不含 DOM 文字標籤；完整會議摘要仍使用原畫布的報告。WebGL 不可用時可切回分類探索。套件已本機化；直接開 HTML 不需 Server。

`web/data/architecture.js` 是去識別的節點與來源索引，不取代 MD；`web/` 是檢視器；`private/` 留給內部附件，已列入 Git ignore。不移動現有 Phase2 文件，原錨點仍有效。

畫布可展開分支、檢視流程、搜尋、篩選、拖移、縮放、鎖定／重設版面、編輯／封存／還原筆記、核對匯入衝突及列印摘要。分支、所選節點與圖位置可重開還原。鍵盤可透過系統目錄選節點，畫布方向鍵可平移，Enter 可展開分支。

## 筆記與資料邊界

- 不使用任何 Live API、正式 writer、GS、DB 或帳號。CSP 禁止網路連線；執行套件已固定版本並本機化。
- 筆記存於目前瀏覽器的 localStorage；瀏覽器清理、不同裝置、不同開啟路徑可能看不到同一份暫存。需要持久備份時使用匯出 JSON；它也不是雙人即時同步。
- 匯入先預覽新增／相同／衝突；衝突預設保留本機，不靜默覆蓋。版面另行勾選套用。跨分頁偵測到修改會阻止覆蓋，需匯出後重新載入合併。
- 封存是可還原的 tombstone，會保留在備份。筆記「已採用」必須附決策來源，但不會自動變成正式 Owner 規則或修改程式。
- 單份檔案上限 1 MB、500 筆；來源索引版本與匯入版本不同會提示。未知節點／不支援格式不靜默丟棄。
- JSON 與會議 PDF 可能含內部筆記，勿放公開 Pages 或加入 Git。分享與多人儲存另行設計。

## 維護與驗證

`node --test docs/system-handbook/tests/model.test.cjs` 執行模型與來源檢查。套件固定在 package-lock.json；維護者需要重新產生離線套件時，安裝 dependencies 後執行 `node docs/system-handbook/tools/vendor.cjs`，並核對 vendor/manifest.json 與授權。

3D 使用固定 Three.js 0.180.0，由 esbuild 0.25.11 打包成一般本機 script；執行 `npm run build:3d` 重建，核對 vendor/universe-manifest.json 的雜湊與 three-LICENSE。測試另包含 `tests/universe.test.cjs`；瀏覽器測試需明示本機 Playwright／Chrome 路徑與輸出目錄，結果不可放公開 Git。

不將本機 UI／合成測試當成 Live、DB 或 Server 已驗收。三環境同步、資料去重、部署、WP-1a／G-3 另行處理。

## 2026-12-20：第 i 輪進度與互動交接

[最新 Summary 與覆核](evidence/UNBUNDLED-REFERENCES.md#ref-344e01b082d58481)／[Claude 第 j 輪指令](evidence/UNBUNDLED-REFERENCES.md#ref-be64edf09d11842a)。任務種子 v15，仍61項（Owner38／Claude23），ONE-C-20 已交給 Owner、待確認、未讀；不替使用者合併或覆寫既有瀏覽器筆記。互動清冊是33頁面入口＋17共用元件、1,551控制項／150動作的靜態版，295接線仍未知。最新已查main是098404fb；舊GS pin仍dc5d7afd，不代表三環境已同步。三目錄核准／搬移0；DB真資料／核准型別0；GS仍有682函式列未移植。本機引擎測試不是正式Supabase或業務驗收。

## 2026-12-16 互動與內容增量

版本 `canvas-3d-4`：Universal KM 中心改為可點選銀河；點節點平滑聚焦，右欄分開子項目、父層與工作流關聯，可持續往下選。減少動畫模式立即聚焦，選取不因縮放視窗或切換介面而丟失。原畫布的筆記保存契約不變。

三個入口共用一句話用途、已定內容、藍圖規則／流程、落地狀態及待確認的展示分層。工作簿「流程架構」A1:E14 的敘述附儲存格來源，但不冒充已驗證 Live；已確認政策仍回到 22。C5 的原公司完工時點與 D-U07 差異保留，不用附件覆蓋定調，也不宣稱跨公司過剩引擎已實作。

原畫布的「會議摘要」與列印內容同步列出有來源的已定內容與藍圖流程，放在待確認問題前；不只呈報說明與問題。

本輪離線檢查：架構／來源／展示模型 36/36，3D Chrome 12/12；包含 1440／390／320 px 畫布像素、聚焦動畫、銀河點選、減少動畫、匯出與 WebGL fallback。這是本機原型，未 commit 到正式前端發布包、未 push、未部署。

## 2026-12-17：七大核心原則入口

**用途：** 同時作為企業藍圖、User Manual／SOP、資源中心與討論入口。每項先看已定／明述內容，再看實作證據與問題；不是只有介紹文字。七項是閱讀原則，不限制系統功能數量，也不另拆七份重複 MD。

| 分類 | 開啟 |
|---|---|
| 1 品牌文化、公司組織與責任 | [組織與責任](01-blueprint-and-responsibility.md#bp-core-governance) |
| 2 商業規則與供應鏈計算 | [規則與計算](01-blueprint-and-responsibility.md#bp-core-rules) |
| 3 系統、資料與統一視覺準則 | [系統準則](01-blueprint-and-responsibility.md#bp-core-standards) |
| 4 營運工作流、審批與任務 | [Workflow](01-blueprint-and-responsibility.md#bp-core-workflows) |
| 5 全球站點、海外倉與市場營運 | [全球營運](01-blueprint-and-responsibility.md#bp-core-global) |
| 6 產品線、工廠與供應網絡 | [供應網絡](01-blueprint-and-responsibility.md#bp-core-supply) |
| 7 營運洞察、風險預警與 AI 協作 | [洞察與協作](01-blueprint-and-responsibility.md#bp-core-intelligence) |

- [核心願景與 All-in-One 定位](01-blueprint-and-responsibility.md#bp-enterprise-vision)
- [完整出貨／補貨路徑](02-business-rules-and-workflows.md#wf-shipment-playbook)／[下單與 PO 路徑](02-business-rules-and-workflows.md#wf-purchase-playbook)
- [SKU 各站點常態／促銷成本與獲利](02-business-rules-and-workflows.md#wf-sku-profitability)
- [日／週／每月 5 日節奏](02-business-rules-and-workflows.md#wf-shipment-followup)／[員工任務與 AI 指令](02-business-rules-and-workflows.md#wf-task-collaboration)
- [流程架構 44 個非空儲存格的完整去向](01-blueprint-and-responsibility.md#bp-source-coverage)
- [Live 站點主檔與 Listing／倉庫的核對邊界](01-blueprint-and-responsibility.md#bp-live-network-20261217)／[私有具名對照](evidence/UNBUNDLED-REFERENCES.md#ref-0475964851ffe2ed)
- [2.5D 地圖／3D 探索／2D 作業分工](03-data-contracts-and-integrations.md#dc-visual-experience)
- [品牌命名歷史與暫用選擇](01-blueprint-and-responsibility.md#bp-working-name)：Owner 暫用 Kitchen Mama ONE，可再改；不變更 repo、API、schema、nodeId 或筆記保存 key。

Owner 本輪直接要求在 [22 D-U09～D-U12](evidence/UNBUNDLED-REFERENCES.md#ref-b2e137cf0554d725)；其他 AI 的附件僅作參考。3D 圖、表格、日報與 Agent 都應引用同一套業務規則與資料契約，而非各建一套計算與權限。

## ONE 頁面驗收入口

- 七大分類可直接展開；主要 Workflow 集中在「營運工作流、審批與任務」，公式在「商業規則與供應鏈計算」，兩者透過跨域關聯互相連結（*12-17 更正：* 關聯目前只有兩個端點、名稱待補，不是「具名關聯」）。*12-17 c9884669 輪本機預覽：* 既有 38 條關聯各加一個閱讀用名稱（第三元素，例如 `['eta','shipment','在途顯示']`），分類探索「項目關聯」、3D 側欄「規則／資料關聯」與 WebGL 不可用時的側欄顯示同一名稱；名稱只說明既有連結，不是新增依賴、簽核或庫存政策，也沒有新增或刪除任何關聯。
- 出貨頁保留十段交接（含有／無 API 兩條路徑），採購頁保留七段交接；四種補貨情境、平台／自配送下單、公司／海外倉配給有獨立分支。原表角色用途另列，不當作新 RBAC。
- 「系統、資料與統一視覺準則 → 流程架構完整來源索引」列出全部 44 個非空格；3D 側欄可逐組跳到對應節點，分類探索與畫布目前只列文字（*12-17 更正*）。44 格索引只表示每格都有去向；原工作簿本輪未重讀，不等於原文已完整收錄。D3 是表頭，D 欄沒有逐列規範正文。內容以摘要、可展開細項與既有 MD 全文連結呈現，不把原表任何異文默改成已部署政策。
- 三家公司站點分支引用 12-17 已有唯讀快照；不是重新連 Live，也不是所有 Listing、履約或倉庫服務資格已驗收。
- 原筆記匯出／匯入契約不變。改分類不刪筆記；不同架構版本仍提示，舊版面可先匯出再由使用者選擇重設。

本輪本機驗證：模型／來源／筆記 37/37，Chrome 14/14；包含桌機、390／320 px、canvas 像素、旋轉／聚焦、減少動畫、WebGL fallback、完整來源跳轉與八段 2D 工作流。指南連結 310 個、錯誤 0。這些不是業務端到端或 Gate 驗收，簡報仍未 push。
