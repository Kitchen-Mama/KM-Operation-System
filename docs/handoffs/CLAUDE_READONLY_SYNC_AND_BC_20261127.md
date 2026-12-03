# Claude 接手：唯讀同步、B/C 收尾與兩項窄修

日期：2026-11-27，Asia/Taipei。這是本次交接指令，不是已完成的實作報告。

> 同日最新指示：Owner 已要求 Claude 繼續 S1／S2 與 B/C，請以 [Codex 複核與下一輪指令](CLAUDE_BC_REVIEW_AND_NEXT_20261127.md) 為增補。Phase 2 仍先學習與規畫；預留分支已更名 `codex/local-server` 並建立 Local Server worktree，Main 仍在 main。舊上層資料未搬移、未建 DB、未部署，不可自行淘汰 Sandbox。

## 0. 角色與工作邊界

- Owner 是最高決策者；Codex 負責架構、任務指令及獨立驗收；Claude 負責實作與提供可重現證據。
- 舊交接中「Claude 主導／整合者」的角色安排被本次 Owner 指示取代；舊文件仍保留歷史證據價值。
- 先唯讀同步，再依核准政策做最小差異。新政策或尚未核准的業務選項必須列出決策題，不可自行補成事實。
- 遵守根目錄 `CLAUDE.md`：預設最多 local commit；不 push、不部署、不建立 PR、不寫正式資料。整合 Main 與遠端發版分開。
- 禁止讀取／輸出 private `00_config*`、`84_*`、`.env*`、本地 pins、session／token；不得操作 `C:/km-lb`。
- 不讀取或部署來源落後的本機 `66_` 來冒充 Production；需要此模組時先取得核准的最新公開來源與差異證據。
- 本輪不建 Server、不搬資料、不改認證、不新增平台串接。先把 B/C 與兩項窄修收斂。

## 1. 第一站：只讀同步，不要先修

讀取順序：

1. `CLAUDE.md`。
2. [Main／上線基準](MAIN_LIVE_BASELINE_20261127.md)，包括未驗證項目與 8 檔雜湊。
3. `docs/deploy/SHIPMENT_WORKSPACE_SCOPED_20261126.md`。
4. `docs/handoffs/SITE_INVENTORY_DAILY_3PL_20261125.md` 與 `INVENTORY_JOB_OBSERVER_20261125.md`。
5. `docs/handoffs/CLAUDE_AB_DECISIONS_APPROVED_20261113.md`；已核准決策不可因作者候選較舊而回退。
6. `docs/handoffs/ORDER_MAINLINE_PHASE1_20261123.txt`；狀態須結合之後的 commit，不把歷史缺陷自動視為今天仍存在。
7. 以下外部歷史包，只讀參考，不整包覆蓋或安裝：

```text
C:/Users/viczh/kmc/pkg/phase1-next-20261113/decisions/PHASE1_OPEN_TASK_REGISTER_CLAUDE_20261120.md
C:/Users/viczh/kmc/pkg/phase1-next-20261113/decisions/OWNER_DECISIONS_20261120.md
C:/Users/viczh/kmc/pkg/phase1-next-20261113/joint-r7-prep/DECISIONS_BC_R2.md
C:/Users/viczh/kmc/pkg/phase1-next-20261113/joint-b/b6/B6_REPORT.md
C:/Users/viczh/kmc/pkg/phase1-next-20261113/joint-c/v5/C_V5_REPORT.md
```

先執行唯讀 Git 檢查，記錄 HEAD、branch、dirty paths 與實際遠端 main。基準是 `939e6365e00a94f215014e8f061060f76a10c7fb`；若已有新 commit，按新基準重新對帳，不能 reset／checkout 覆蓋使用者修改。

第一份交付 `output/claude-bc-20261127/READONLY_RECONCILIATION.md`，此階段只可新增這份報告，不改 runtime：

| 欄位 | 要求 |
|---|---|
| 來源 | current HEAD、舊候選來源、目前函式／行號與相應測試 |
| 差集分類 | `PRESENT_REVALIDATE`／`SUPERSEDED`／`MISSING`／`OWNER_DECISION`／`LIVE_NOT_VERIFIED` |
| 驗證層級 | 本機實作、獨立複核、Sandbox 安裝／實機、Production 分開列，不互相推論 |
| B/C 清單 | 逐項保留舊 register ID，包括 B15／C10 的技術 MINOR，標明已修／仍缺／被新政策取代 |
| 已知失敗 | 原始失敗、現有基準失敗與本次引入的失敗分開；不得改 oracle 讓報告全綠 |
| 待決策 | 只問仍未被 Owner 決定、且真的阻擋下一步的問題，給推薦與風險 |
| 上線 | 能力／版本可唯讀核對；未能核對就寫 UNKNOWN，不操作正式資料 |

報告交 Owner 與 Codex 看過後進入實作。不要重新部署整包十一月舊候選，也不要把七月 ROADMAP 的「spec-only」當成最新功能盤點。

## 2. 實作順序與隔離

建議單一整合分支 `codex/bc-closure-20261127`，或核准的隔離 worktree。不要在 Main 直接開發，也不要把既存未追蹤文件順手納入無關 commit。

1. 小任務 S1：Overview 六欄位補登，單獨 commit。
2. 小任務 S2：Tracking Identity，單獨 commit。
3. B：完成真正缺少且已有政策依據的計算／分配整合與測試。
4. C：完成真正缺少且已有政策依據的 SKU／匯入整合與測試。
5. B+C 交叉回歸、獨立複核、必要的隔離 Sandbox 與 Owner UAT。
6. 交付可整合 Main 的變更清單與操作單。Owner 核准後才整合；push／GS 發布仍由 Owner 分開執行。

兩個小任務可先完成，不必等仍需決策的 B/C 政策。遇到同一檔案則串行整合，禁止平行作者互蓋。

## 3. S1：Shipment Overview 補登物流資料

Owner 已核准可新增／編輯的欄位白名單只有：

```text
Tracking No  -> shipments.tracking_number
Booking No   -> shipments.booking_no
Container No -> shipments.container_no
BL No        -> shipments.bl_no
Invoice No   -> shipments.invoice_no
ETA          -> shipments.eta
```

定位起點：`assets/js/pages/shipping-history.js`、`assets/js/api/operation-system-db-api.js`，以及目前 `31_shipment_receipt_route_handlers.gs` 的 canonical ETA writer。先查現有 `updateShipment` 的狀態與欄位檢核，不可把 Draft 的整張 Execution Fields 直接解鎖。

必要合約：

- Overview 的已出貨、非終結物流中記錄提供明確 Edit／Save／Cancel。建議範圍為 `shipped`、`in_transit`、`arrived`、`partially_received`；實作前對照實際 enum。
- `cancelled` 不可改；`received`／`closed` 暫維持唯讀。若要更正已結案記錄，先由 Owner 核准，不順帶開放。
- 外部／內部 ID、Company、Carrier、Shipping Method、ETD、倉庫、customs、SKU／數量、狀態、成本與 Note 均不在本次白名單。
- 後端也驗證白名單、狀態、現有合法操作身份及 scope；不能只靠 disabled input。未知／禁止欄位明確拒絕且零寫入，不能偷偷忽略。
- 帶讀到的版本／`expected_updated_at`，在既有安全鎖內重新讀取比對；衝突時保留輸入、要求重新讀取，不蓋掉他人的更改。
- 只送實際 dirty 欄位。`undefined`／省略表示保留；清空須明確表達，不得因讀回不完整把其他值清掉。日期用有效 `YYYY-MM-DD`。
- ETA 必須共用既有 canonical 驗證／更新邏輯，正確更新相關 incoming／planning 讀模型與快取失效；不可另造第二個不同規則的 ETA writer，也不能直接改狀態／route／receipt。
- 六欄同一次 Save 的檢核應先全部完成。若目前多表架構無法保證原子，必須設計 truthful partial receipt 與安全讀回；不得一半成功卻回覆 Nothing was written。
- 成功後 targeted readback 再更新畫面。逾時只查結果，不自動重送；保留草稿及清楚錯誤／衝突狀態，按兩次不得重複送。
- 留 actor／前後值／時間／request identity 的既有審計證據。不能僅信任前端任意傳入的 actor 作為權限依據。
- 此任務不扣庫存、不改 PO／allocation／reservation、不重新 Dispatch、不重建 snapshot、不自動重產文件。既有已發行文件保持原版；最新物流欄位與文件快照不同時不可假裝文件已更新。

S1 必測：六欄成功；單欄變更不清其他值；非法日期／未知欄位／跨 scope／Cancelled／Closed 拒絕；並發 stale version；失去回應後讀回；重按 Save；ETA 對未收貨 incoming 的既有語意；庫存／PO／文件零副作用。

## 4. S2：Tracking Detail Identity

定位起點：`assets/js/pages/global-logistics-map.js` 的 Identity render／drawer-close binding；沿用 `KM.display.carrierDisplay` 及 carriers 主檔映射。

- 只留最上方 drawer header 的關閉 X，刪除 Identity 同列的 X；Esc、焦點恢復與 header close 仍正常。
- Identity 分組顯示且依序為 `External Shipment ID`、`Company`、`Carrier`。
- Carrier 優先顯示主檔 `carrier_name`，值仍用 `carrier_id` 關聯；不可硬編中文名稱。主檔缺失時用既有明確 fallback，不顯示錯公司的名稱。
- Shipment No／Internal ID 不放在這個 Identity 分組；內部 identity 仍保留於資料與操作 payload，不能改用外部 ID 當主鍵。
- 其他分組保留：Shipping Method、Origin／Destination、目的倉、ETD、Shipping Plan Created、Status、Route、Events／Receipt。這次「三欄」不是要求刪除整張 Details 的其他資料。
- 日期顯示仍只到年月日；不改底層 timestamp。不要做整張地圖或 Drawer 的設計重寫。

S2 必測：三欄正確、carrier_name／缺主檔 fallback、唯一可見關閉鈕、Esc、開關不同票不殘留資料、外部 ID 特殊字元安全轉義、1440／390 viewport 不重疊，地圖仍可選票、轉動、放大。

## 5. B：分配／計算工作流

**B 不是物流運輸方式的 Route B。** 它是歷史共同開發的 shared 3PL allocation、FBA leg 時點與 Order Planning company supply 工作流。

先核對 B6 與目前 Main 的語意差異，不能把舊 allocator 蓋回來。下表是執行邊界，不是宣稱所有列都未實作：

| 項目 | 指令／完成條件 |
|---|---|
| Site Inventory 新政策 | 以 11/25 已核准每日 90 天政策為準；站點當地 D，明日起逐日分配；較小 priority 先、同級按比例、重疊倉 progressive filling＋餘額匹配 |
| Scope | 公司＋國家＋master SKU＋明確啟用 3PL membership；不能跨公司借貨，inactive 不吃 pool；同一 connected component 必須一致計算 |
| 庫存與需求 | canonical KMHP demand、KMSP supply；平台可售與 3PL reserve 分開。已知 0 與未知不可混淆；physical pool 與 allocation 展示分開 |
| Incoming | 有 ownership lineage 就保留歸屬；無歸屬且合法的 incoming 在 ETA 進入 pool；只算未收餘量；不能倒補 ETA 前短缺 |
| 不得回退 | 不恢復 Site Inventory 的舊 18 天權重／手工 inventory_share／warehouse-ID 順序分配；舊 cache 不得冒充新政策結果 |
| FBA leg | 3PL reserve 不等於 FBA 即時可售；缺實際國內 transfer lead time／handling／sellable buffer，不可預設 0 或編造天數；只把未決 input 提給 Owner |
| OP company supply | company supply 只能計一次，不因多站點重複下單；OP 月別／factory allocation 與 Site Inventory daily 是不同 scope，不擅自互換 |
| Missing／hold | missing demand、unattributed incoming、goods rights、rounding residual 與 HOLD 粒度，逐項對照既有 D1-D8 與後續決策；未決部分列推薦，不猜規則 |
| 規模與 error | 檢查舊 B13 的 100 SKU／pagination 問題是否仍在；全部拒絕理由完整呈現，不只第一個 code；保留有意義的原始 oracle failures |
| 副作用 | 分配是 planning projection，不建立實體 movement／reservation；新建 transfer／採購必須由原本正式 workflow 承擔 |

重點回歸矩陣：多公司隔離、兩倉重疊與專用倉、同級分配守恆、不同日期先後、decimal priority、無 FC 的 Sales mode、inactive、未知庫存、partial receipts、ETA day19 不補 D18、相同 company supply 不重複轉成採購、站點單獨重算與全 pool 重算相容。

舊 register B-Q1～B-Q10 必須逐項做 supersession 判定；不是整批重新問 Owner。B15 的 MINOR 技術缺陷要逐條找目前程式／測試證明。

## 6. C：SKU 履約模式與匯入工作流

**C 不是物流 Route C。** 以 C v5 與 Owner 決策為歷史參考，實際修目前 Main 的差異。

| 項目 | 指令／完成條件 |
|---|---|
| enum | Site 的 hybrid 與 SKU 的 fulfillment enum 分清；SKU 只能用該 API 正式允許值，不把 hybrid 當有效 SKU 值 |
| blank | 既存 blank 按已核准的 preserve 規則，不趁匯入回填；新 SKU 的缺履約資料若尚未核准預設，建議拒絕且零寫入，先取得 Owner 決策 |
| 身份 | existing marketplace_sku_id 必須與儲存中的 company／country／marketplace／SKU、提供的 marketplace_id 一致，否則拒絕，不可搬到另一站點 |
| UI／API 一致 | 直接 API 的 enum、scope、blank company 與 stored identity 檢核不可比 UI 寬鬆；不能靠前端驗證保證安全 |
| Excel | 保留已核准 exact-case upload 規則；Excel 下拉對大小寫的行為不能當成 server 驗證。實際 ExcelJS 產出與讀回，必要時 Excel 開啟驗證 |
| Validate／Commit | Commit 在鎖內重新驗證，重現 refused row 的 row＋code＋field；不能把手動 Edit SKU 的錯誤包成不相干的 file import 文案 |
| 重複／中斷 | ScriptLock 不是 transaction。SKU 成功但 pricing／FC 尚缺的狀況要可診斷；補缺只能冪等新增缺列，不能覆蓋已存在資料；若需新 schema，先提案 |
| 大批量 | chunk／resume 須有穩定 batch/row identity、版本、truthful receipts；不能為加速移除鎖後產生重複，也不能將部分成功回報整批原子成功 |
| 舊技術缺口 | C10 每個 MINOR 對照目前 code／test；sample CSV 的示範列不可被當正式資料寫入 |

必測：new／existing、platform／self／hybrid context、blank／invalid／大小寫、跨公司身份錯配、同檔重複、並發匯入、mixed valid-invalid、失去回應後重查、已建 SKU 缺 downstream rows 的復原、Rejected Edit SKU Save／Submit、取消後重新審核建立新的 shipment identity。

不要為了結案而在正式 DB 批次修舊資料；先做有界、去識別的唯讀 census，與程式修復分案。

## 7. 驗收與交付門檻

| Gate | 證據／放行條件 |
|---|---|
| G0 唯讀同步 | 本機、遠端、前端與 GAS 分開記錄；舊候選對目前 Main 的 delta 完整；待決政策集中 |
| G1 本機 | 窄修／B／C 各自測試；現有 allocation、shipment、import 回歸；瀏覽器桌面／手機截圖與無越界請求 |
| G2 非作者複核 | Codex 對 diff、schema/API、零寫入拒絕、並發、已知失敗與測試證據做 review；修完不能自行宣告等同獨立複核 |
| G3 隔離 Sandbox | 涉及 GS 寫入的更動，在正確隔離資料副本安裝最小增量並讀回；synthetic browser tests 不是 GAS 實機證據 |
| G4 Owner UAT | Owner 實際確認 S1/S2、B/C 關鍵流程；採購下單測試目前 NOT_RUN，不能先蓋章採購全通 |
| G5 Main／發版 | 提供可重現 release manifest、精確 hash、受影響檔、GS 依賴／部署順序／回復策略；Owner 核准整合 Main 後，push 和 GAS 發布各自執行 |

受影響流程若觸及採購／company supply／PO allocation，採購 UAT 是必要 gate；純 S2 顯示修正可單獨審核，不必因此重測全部採購。

可從以下現有測試開始，不代表這幾個足夠覆蓋所有 B/C；找出並加入真正受影響的 import／SKU／OP suites：

```text
assets/tests/daily-warehouse-allocation.test.cjs
assets/tests/daily-warehouse-workspace.test.cjs
assets/tests/site-inventory-daily-formula.test.cjs
assets/tests/manual-allocation-production.cjs
assets/tests/shipment-dispatch-status.cjs
assets/tests/shipment-dispatch-status-browser.cjs
assets/tests/shipment-workspace-active-browser.cjs
assets/tests/shipment-overview-logistics.cjs
assets/tests/shipment-overview-logistics-browser.cjs
assets/tests/global-logistics-map.test.js
assets/tests/overseas-no-documents-browser.cjs
assets/tests/eu-document-customs-scope.cjs
```

每份 Completion Report 必須包含：baseline→candidate commit、逐項狀態、實際執行命令／結果／證據位置、未執行與既有失敗、`APPS_SCRIPT_SYNC_REQUIRED`、`BUNDLE_REBUILD_REQUIRED`、受影響表與讀寫副作用、Owner 待操作。生成 bundle 要驗證語意／發布內容一致，不靠手改 build stamp 過 gate。

本機 green 不等於 Production green；不得自動同步 Main／遠端。若 GAS 舊模組來源仍不一致，先阻擋該模組部署，不要連帶回退最近出貨修復。

## 8. B/C 收尾後交棒

按 [Phase 2 Server Roadmap](../planning/PHASE2_SERVER_SUPABASE_ROADMAP_20261127.md) 執行 M0/M1；先回報盤點與 Owner 決策，不立刻建立付費資源。停止加入非必要新功能；前端保留，優先搬交易邊界、權限與效能。
