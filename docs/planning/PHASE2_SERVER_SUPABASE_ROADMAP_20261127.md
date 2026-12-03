# Phase 2：本地優先的 Server／Supabase 遷移路線

日期：2026-11-27，Asia/Taipei。狀態：Codex 的架構建議與核准門檻，供 Owner 決策；不是已核准建置／採購／雲端寫入命令。

配套：[Claude B/C 交接](../handoffs/CLAUDE_READONLY_SYNC_AND_BC_20261127.md)、[上線基準](../handoffs/MAIN_LIVE_BASELINE_20261127.md)。

新手先讀：[Owner Local→Live 學習指南](../learning/LOCAL_TO_LIVE_OWNER_GUIDE_20261127.md)。預留分支已改名 `codex/local-server`，獨立 Local Server worktree 已建立，但不是資料庫分支或永久分叉；Main 未切換、未建 Server，Phase 2 先學習再啟動。B/C 與 S1/S2 按同日新交接繼續。舊 GAS Sandbox 可在替代驗收就緒後分階段退場，不能只因有本地分支就直接取消隔離雲端驗收。

## 1. 先校正觀念

現在實際上已經有三層，只是後兩層使用 Google 產品：

```text
目前：Web 前端 -> Apps Script 後端 -> Google Sheets 資料
目標：現有 Web -> 自有 API Server -> PostgreSQL（雲端由 Supabase 代管）
                           |
                           +-> 背景 worker -> Google Drive／文件服務／外部 API
```

Sheet 是目前的資料儲存，不是 Server；Apps Script 才是後端執行程式。自己建 Server 不等於買一台主機，也不代表要自己維護雲端 PostgreSQL。

本地與雲端使用同一套版本化 schema／migration／後端程式；資料與秘密分開。Docker 是開發環境工具，不是要搬第二套永久正式資料庫。正式機不應依賴 Owner 的 Windows 電腦持續開機。

## 2. 一套預設方案，不同時開四條技術線

| 層級 | 建議 | 原因／邊界 |
|---|---|---|
| 前端 | 保留目前 HTML／CSS／JS，先改 API adapter | 不把 DB 遷移與 React／UI 重寫綁一起 |
| 後端 | TypeScript、Node.js、NestJS 模組化單體；先用預設 Express | 與既有 JS 較接近，方便分模組與測試；不是宣稱語言本身保證最快 |
| DB access | `pg`＋參數化 SQL＋版本化 SQL migrations | 明確掌控交易、row locks、約束與 scope；先不疊多個 ORM／migration authority |
| 本地 | Supabase CLI＋Docker；local Postgres／Auth／必要服務 | 提早測 Auth／RLS／migration，不只測單獨 SQL |
| 雲端資料庫 | Supabase managed PostgreSQL，獨立 staging／production | 避免自行維護正式 PG；region／plan／費用仍須 Owner 核准 |
| 非同步 | 同一 codebase 的獨立 worker，Postgres outbox＋成熟 durable queue | API 不等文件／匯入／平台慢請求；起步不加 Redis／Kafka／微服務 |
| 文件 | 先保留 Google Drive，DB 儲存文件 metadata／權限／狀態 | 不為搬核心資料同時更換所有文件模板與歷史連結 |
| 認證 | Supabase Auth＋Google 登入候選，API 驗證身份＋ERP ACL | 登入成功不代表有公司／倉庫操作權限 |
| 執行環境 | Docker 映像；Cloud Run API／Jobs 作為候選 | 待區域、網路、長任務與成本實測；不在本輪開帳單或選定主機 |

這是本專案的工程取捨，不是 NestJS 優於所有 Python／Go 的普遍結論。可重用已測試的 pure JS 計算函式，不能逐行保留 GAS 的全域鎖、Sheet row index 和跨表半寫入模式。[NestJS 官方文件](https://docs.nestjs.com/)支持 TypeScript 與模組化組織；[Supabase 本地開發文件](https://supabase.com/docs/guides/local-development)說明 CLI／Docker 本地服務。

queue 候選可用 [pg-boss](https://github.com/timgit/pg-boss)，先驗證版本、可用 PG 權限、transactional enqueue 及運維方式再固定。外部 API／Drive 副作用仍需應用層冪等，不能把 queue 的交付語意當成外部絕不重複的保證。

Cloud Run 若採用，API 與長任務分開；不能假設 HTTP 回覆後背景 thread 會一直可靠執行。批次可評估 [Cloud Run Jobs](https://docs.cloud.google.com/run/docs/create-jobs)；持續 worker 或低延遲佇列消費須另驗證執行模式、喚醒機制與費用。

## 3. 不做「為了壓縮而合併所有 Sheet Tabs」

Tabs 多只是表象。要先量測全表掃描、重複讀取、全域鎖、巨量 response、N+1 查詢與等待同步產檔的成本。SQL 資料表多，不等於每次必須讀全部表。

遷移輸出是「每張表的責任與關係」，不是一張巨大 JSON：

| 類型 | 例子／處理方式 |
|---|---|
| 主檔與身份 | 公司、站點、SKU、warehouse、carrier；保留穩定 ID，唯一約束與 FK |
| 交易表頭／明細 | PO／Shipment／Receipt，保留原 ID 與 lineage，不用列號當主鍵 |
| 庫存事實 | movement ledger、opening balance、reservation 各有 grain；不能與 planning allocation 合併成可任意覆寫的餘額 |
| 派生資料 | recommendation、summary、allocation read model；可重建，附 input version／policy identity |
| 設定與政策 | rate、tax／declaration、route template，保留有效日期與來源，不以 label 當 key |
| 外部／運維 | raw inbox、outbox、job、import receipt、audit、document metadata，與使用者交易分清 |

每張表須有：owner、主鍵／business key、scope、row count、資料型別、空值規則、讀寫端、公式、保留／封存政策、PK/FK 對帳、目標 table/view，以及已知壞資料處置。

注意事項：

- 金額／重量等按契約用 `numeric` 與明確 precision／rounding，不在 JS 浮點直接當財務真值。
- ETD／ETA 等純日期用 `date`；事件時間用 `timestamptz`；站點日曆另有 timezone，不能把 UTC 時刻直接截字串冒充站點日期。
- 0、blank、missing、unknown 分開；重複／歧義／孤兒列進 quarantine，不默默刪除或補 0。
- Sheets 公式先辨認 canonical 業務規則，才搬入 domain／SQL；不只匯入當下顯示值。
- 歷史 opening balance 與已發生 movements 對帳；不能把同一初始庫存當 receipt 再加一次。
- 小型表保留正常化結構，查詢靠正確 index、pagination、select fields、views/read models；不以減少 table 數當成功指標。

## 4. 三種環境，不共享正式寫入

| 環境 | 資料／目的 | 禁止事項 |
|---|---|---|
| Local | 合成 fixtures＋核准且去識別的 snapshot；Docker Supabase | 不預設連正式 Sheet／Drive／平台；dev 模式真連接器關閉 |
| Staging | 獨立雲端 project／API／測試帳戶與資料夾；端到端驗證 | 不共用正式 DB、trigger、OAuth token、stock pool |
| Production | 切換核准後的唯一寫入系統 | 不讓舊 GAS／試算表直改與新 Server 同時寫同一業務事實 |

純 Docker PostgreSQL 可用於 SQL 單元／整合測試，但不代表已測 Supabase Auth／RLS／Storage 相容。建議只用 Supabase CLI 的那一套 local PG 作主要開發 DB，不多開一個無法對帳的「另一套本地真資料」。[本地 migration 工作流](https://supabase.com/docs/guides/local-development/database-migrations)應與 code review 一起版本化；不在 Dashboard 手工改 schema 後忘了回存。

本地 stack 能驗證核心，不能證明中國／工廠網路、雲端延遲、OAuth redirect 或真實 Drive 權限可行；這些留給 staging 明確驗證。

## 5. 權限放在地基，不是最後才補

1. 每人獨立身份，禁用 shared login 作為長期方案；Google 登入只是身份來源，ERP user／membership／role／scope 另行管理。
2. 授權至少涵蓋公司、站點／國家、倉庫與 action，例如 read、plan-edit、approve、dispatch、receive、logistics-edit、admin；不同人可同公司不同權限。
3. API 驗證 token 簽章、issuer、audience、有效期，再做授權；不信任前端傳入 actor／company／role 就直接寫 DB。
4. 交易 API 由後端執行；不要把核心庫存／PO 改成瀏覽器直接寫資料表。DB 以 least-privilege app role、明確 RLS／schema grants／交易 scope 落實隔離；如設定 request claims，必須經 API 驗證並限於該 transaction，避免 pool 連線洩漏上下文。
5. 系統整合 service identity 與人員分開；superuser／migration role／service_role 不可作一般使用者所有請求的萬用 DB 身份。RLS 不能自動阻擋能 bypass 它的角色。
6. 負向測試必須涵蓋跨公司 ID 猜測、只讀人員呼叫寫 API、離職／撤權、過期 token、worker 取得不該有 scope。安全稽核保留 actor／前後值，不記錄 token／email 全文等秘密。

依據：[Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security)、[Postgres roles](https://supabase.com/docs/guides/database/postgres/roles)。service key 不進前端／Git；有 API guard 不代表可以省略 DB 授權設計。

可採 [Google social login](https://supabase.com/docs/guides/auth/social-login/auth-google)，但必須 allowlist／邀請制及 ERP membership；不是任何 Google 帳號登入就能看到公司資料。採 cookie session 時加 CSRF 防護；使用 bearer 時檢查 token 儲存與 XSS 風險，兩者不要混搭出未說明的安全模型。

## 6. 交易、鎖與文件：這次要從根本解決

核心 transaction 模式：

```text
驗證身份／scope／payload
 -> 開 DB transaction
 -> 鎖同一業務資源、比對 expected version
 -> 相同 idempotency key + 相同 payload hash 才可重用結果
 -> 寫庫存／reservation／PO allocation／Shipment 狀態與審計
 -> 同 transaction 寫 outbox event
 -> COMMIT，回傳持久化 receipt
 -> worker 消費 outbox，產檔／通知／對外同步
```

- 鎖依實際共享資源而定，例如 company＋warehouse＋SKU 的庫存列及來源 PO；固定鎖順序、唯一約束與合適隔離級別，不是只鎖不同 shipment 表頭就能避免搶同一庫存。
- Read Committed 的普通查詢不會自動防止所有競態；以交易設計及並發測試驗證 invariant，有限重試 deadlock／serialization，不重送未知結果的外部副作用。[PostgreSQL locking](https://www.postgresql.org/docs/current/explicit-locking.html)為基礎機制，具體鎖粒度由實作證明。
- Request 失去回應時查持久化 command receipt，不再靠全系統 marker 推猜「是否曾出貨」。不同 scope 的純讀不應被無關長任務全域阻塞。
- 文件工作失敗只修復該份文件，不再次 Dispatch／扣庫存／改 PO；job 重啟、重複 delivery、Drive timeout 都要可恢復，不留空資料夾就宣稱成功。
- 工廠來源：dispatch receipt 與 document job status 分開，前端可看進度、失敗原因、Open／Download，不假裝全完成。
- **海外倉來源：不建立文件 job，不建立 Drive 資料夾、不建立產檔 snapshot、不跳文件畫面。** 這是已核准規則，遷移不能回退。
- 文件列按 Carton Start No. 數值升冪、穩定 tie-break；保持箱號與 SKU／數量同列，不用字串排序 1、11、2。
- PL→DE 只承接已核准的申報欄位相容，不延伸為法律／稅務正確性保證；無 Rate Card 不等於 freight 0；Rejected 重送保留取消歷史與新 shipment identity。

## 7. Google Drive 可以沿用

第一版保留歷史 Drive 文件與 ID，Server/worker 透過明確身份與授權存取。優先驗證 Shared Drive 或核准 OAuth 身份的實際建立、複製、匯出、下載權限；不要假設任意 service account 都能寫既有個人 Drive。

- DB 保存 file ID、文件種類、shipment/snapshot ID、template version、checksum、job state、actor／時間；檔案本體仍可在 Drive。
- 前端先由 Server 確認 ERP scope，再受控下載／匯出或給已授權的 Drive 連結；不要因追求方便把全資料夾設成 anyone-with-link。
- Google native Sheets／Docs 的 export 與一般二進位下載不同，依 [Drive download/export API](https://developers.google.com/workspace/drive/api/guides/manage-downloads)實作；不能套用 S3 signed URL 的假設。
- 先保存目前模板合併／列展開／箱號／字型／公式／輸出格式的 fixture，再挑可在 Node 執行的 renderer。不能把複製模板檔當成產檔完成。
- 可評估獨立文件 adapter 過渡沿用現有 renderer，但不得讓庫存核心交易繼續依賴 GAS 全域鎖；過渡方案要有權限、timeout、冪等與移除計畫。
- DB 備份不包含 Drive 文件本體，文件備份／保留／還原也要規畫。將來要搬 Supabase Storage 可另做，不擋核心 Server 切換。

## 8. 執行路線與 Gate

不先承諾幾天全搬完。先完成 B/C 與兩窄修，然後按以下小步驟取得真證據；M0 盤點可與 Owner 尚在測下單時準備，正式交易切換不可略過 UAT。

| 階段 | 實作／交付 | 放行條件 |
|---|---|---|
| M0 凍結基準 | 全部 active handlers／jobs／triggers／表／API inventory；取得核准公開 GS 來源，標示 private 設定的介面而非內容；Source→Target mapping、性能 baseline | 無未知正式 writer；缺來源的 `66_` 不可猜寫；B/C 政策差集已結清或列明不遷移範圍 |
| M1 本地骨架 | local Supabase、NestJS API＋worker、migrations、合成 seed、Auth／scope、health、CI | 全新乾淨 DB 可一鍵重建；秘密不在 repo；跨公司負向測試通過；無正式連接器 |
| M2 snapshot／reconcile | 核准唯讀匯出、raw staging、清洗／quarantine、idempotent ETL、列數／金額／庫存／關聯／時間對帳 | 同一 snapshot 重跑不重複；可追溯拒絕列；每個差額有解釋，不是只比較總 row count |
| M3 第一條垂直切片 | Shipment Overview／Inventory 的 DB→API→現有前端唯讀鏈；indexed read model＋分頁；對照舊系統 shadow read | 同 scope／日期結果一致，權限正確，頁面與 API p95 達目標；影子程式沒有任何業務寫入 |
| M4 交易核心 | SKU/import、plan/approval、PO/receipt、stock/reservation、Shipment/receiving、daily planning；按相依圖一個 domain 一個 domain 搬；outbox／documents | 有真 Postgres integration／並發／故障測試；不可只有 mock 或 happy path；業務 invariant 與舊 canonical fixture 對得上 |
| M5 雲端 staging | 真實網路／Google auth／Drive／備份還原／權限／worker 失敗復原／Owner 流程 UAT；平台 connector 預設 disabled | 中國／工廠端測試、部署讀回、還原演練與 reconciliation 通過；採購端到端 UAT 有 Owner 確認 |
| M6 受控切換 | 核准窗口、凍結受影響 writers、排空舊工作、final delta import、重對帳、切 API adapter、逐步開放人員 | 核心共享庫存／PO pool 一次只有一個 writer；正式 secrets/監控／回復方案俱備；Owner 最終核准 |
| M7 觀察／退場 | 指標／拒絕率／庫存與 PO 每日對帳、支援操作手冊、舊 GAS／Sheet writer 停用與封存 | 無未解釋差額；保留歷史讀取，正式對帳完成後才退役舊 writer |

M4 不等於一次 Big Bang 重寫。先完成一條端到端 domain 與真 DB 測試再擴大。可影子讀、可在隔離 staging 測寫；**不對同一共享庫存 pool 同時開 GAS 和 Server 寫入**。Canary 可分使用者做唯讀觀察，不能把同一 stock pool 拆成兩套獨立交易真相。

若先完成部分 domain，要保持明確的唯一 owner／只讀介面；不得為了過渡省事而做無期限雙向同步與雙寫。

## 9. 效能與可靠性驗收

初步目標，M0 量測後由 Owner 接受或調整；不是目前已達成的 SLA：

- 常用帶權限的讀 API：p95 <= 500ms；常用頁面主要資料可用 p95 <= 2s。
- 一般交易 commit：p95 <= 1s，不包含產檔／第三方 API 的獨立 job 時間。
- 測 warm／cold、真實資料量與預期並發；回報 query plan、DB time、API time、網路時間及總頁面時間，不用十列假資料宣稱加速十倍。
- 並發情境至少含雙人搶同 SKU、重複 Confirm／Receipt、不同公司同 SKU、外部超時／429／5xx、worker crash、連線斷開、重送與 stale version。
- 具 request ID、結構化去識別日誌、query/queue latency、failed job／dead letter 告警、pool 連線限制；不能靠 Owner 一直開 Console。
- 確定 RPO／RTO、DB 備份/PITR 與文件備份能力後做還原演練；10/28 舊文的 15 分鐘／2 小時只是目標，不是已取得的保障。

M6 rollback 必須分兩段：新系統未產生交易前可退回原入口；新系統已有交易後，先 freeze、匯出新 delta、對帳及經核准的回放／前向修復。不能直接把 URL 指回舊 Sheet，造成新交易遺失或重複扣庫存。

## 10. 各站點訂單中台與 Gmail 的順序

這個中台不用另外發明第二套 ERP：在同一後端設 connectors／inbox／orders 模組，worker 承接平台 I/O。之後流量有證據需要時才拆服務。

建議順序：

1. M1 就做 Login／權限地基；不要等搬完庫存才補。
2. 核心交易 M4/M5 穩定後，挑一個 Owner 指定平台先做唯讀訂單 ingest；不是一次接所有 Amazon／Shopify／Walmart。
3. Webhook 驗證簽章與來源、durable inbox、external event/order key 去重；poll 用 cursor／watermark＋重疊窗口；處理限流、token refresh／revocation、mapping、補抓與人工 quarantine。
4. 原始事件與 canonical order 分開，保留來源修訂、取消／退款／時區／幣別；「收到訂單」不直接當成已出庫，也不自動回寫外部庫存。
5. 對外建單、庫存回寫等高風險能力另案核准，在唯讀對帳穩定後才開。
6. Gmail 另立 OAuth connector，先定義用途是寄信、讀指定通知還是解析附件，再選最小 scopes；單純 Google Login 不需要取得使用者信箱讀取權。

Gmail 涉及受限 scopes、儲存／傳輸內容時，可能有 verification／security assessment 要求及適用例外，需按帳戶／應用模型確認，不能承諾內部用就一定免審。[Gmail scopes](https://developers.google.com/workspace/gmail/api/auth/scopes)、[Restricted-scope verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification)。密鑰與 refresh token 放 secrets 管理，不放 Sheet／Git。

## 11. 舊 Phase 2 文件的校正表

原文保留於根目錄 `PHASE2_ENTERPRISE_ERP_ROADMAP_20261028.md`；本文件作為 11/27 的修訂提案。舊文已核准與否需保留原狀，不因新文件存在就宣稱全部核准。

| 舊內容／容易誤解處 | 本次校正 |
|---|---|
| Cloud／Sandbox 為主 | 明確 local Supabase Docker 起步，再獨立 cloud staging；本機 PASS 不替代雲端測試 |
| Claude lead／舊候選來源 | 依本次 Owner 角色安排與最新 Main 基準；不整包覆蓋舊 GS |
| 地圖／物流等未來清單 | 目前已有大量 runtime；遷移 inventory 重新盤點，不按舊 spec-only 重造 |
| 海外出貨文件 | 現已明確不需要任何文件；不得恢復 Shipment Detail／Drive dependency |
| 分配計算 | Site Inventory 以 11/25 daily 90 天新政策為準，OP／transfer scope 分開 |
| Server 語言未定 | 建議 TS/NestJS 模組化單體，保留前端；待 Owner 確認，不開多套重寫 |
| Login／權限／Gmail | Auth／ERP ACL 在 M1；Gmail 信箱授權另案、較後，不是同一個登入功能 |
| 費用與 SLA | 10/28 價格是歷史快照，這次不引用為新報價；region／備份／執行模式／成本重新估算；SLA 必須實測和演練 |
| 清理／壓縮 Sheets | 不先合併 tabs；先盤點 grain、主鍵、交易、派生／事實，壞資料隔離、歷史可追溯 |

## 12. Owner 決策清單與速度邊界

現在不需要你先選所有雲端參數。按 gate 到了才決策：

| 時點 | 推薦決策 |
|---|---|
| B/C 前 | 接受唯讀同步→窄修／政策差集→獨立驗收；未決 B/C 業務規則才集中詢問 |
| M1 前 | 確認 TS/NestJS＋local Supabase 方案；允許安裝 Docker／CLI 與新增後端目錄，但不接正式 secrets |
| M2 前 | 指定可用 snapshot／去識別範圍與資料負責人；不要求新手手工搬每張表 |
| M5 前 | 雲端費用上限、使用人數／工廠地區、region 實測、備份/RPO/RTO、staging／production 身份與網域 |
| M6 前 | 採購 UAT、最終對帳、操作訓練、維護窗口與回復負責人，Owner 親自核准正式切換 |
| 核心穩定後 | 第一個訂單平台／帳號／公司 scope、Gmail 的實際用途與允許權限 |

最快的安全路線是縮小 scope，不是跳過交易、權限、對帳與還原。B/C 收尾後暫停新 UI 主題、AI 擴張、完整會計、全平台同步、微服務與非必要報表；先把目前真的在用的流程搬到可靠、可量測、可授權的 Server。
