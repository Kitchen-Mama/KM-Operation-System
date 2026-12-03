# Owner 快速學習：Local、Live、Git、Server 與資料庫

日期：2026-11-27，Asia/Taipei。對象：不需要親自寫完程式，但要能決策、指揮 Claude 並驗收的 Owner。

同日更新：已建立獨立 Local Server worktree 並把預留分支改名為 `codex/local-server`，尚未建立 Server／DB／Docker 或部署。Owner 已另行要求 Claude 繼續 S1／S2 與 B/C，依新複核指令執行；Phase 2 仍先學習與規畫。舊上層搬移被安全審查拒絕，資料仍在原處，見 [整理狀態](../handoffs/FOLDER_LAYOUT_AND_LOCAL_SERVER_20261127.md)。

配套：[Server Roadmap](../planning/PHASE2_SERVER_SUPABASE_ROADMAP_20261127.md)、[Claude 交接](../handoffs/CLAUDE_READONLY_SYNC_AND_BC_20261127.md)。

## 0. 先讀這一頁

你的未來工作方式可以是：

```text
Local：自己電腦的開發與測試系統，使用假資料／核准去識別資料
  -> 程式測試與 Codex 複核
  -> 必要時獨立的雲端 Staging 驗收
  -> Owner 核准發版
Live：公司正式使用的系統，使用唯一正式營運資料
```

不是「Local 和 Live 同時各做一半正式出貨」，也不是「本機資料每天自動覆蓋正式資料」。你做產品開發／測試時主要用 Local；你與同事做真的下單／出貨時仍用 Live。

今天先記住五句話：

1. **Git 分支管理程式版本，不保管正式資料庫。**
2. **切分支不會自動切換 DB、API、Docker volume 或 Google Drive。**
3. **Local 過關不能證明雲端登入、權限、網路、備份與文件都正常。**
4. **發布程式與遷移資料庫是不同操作，都要驗收與回復策略。**
5. **同一共享庫存 pool 必須只有一套正式交易 writer。**

## 1. 今天建立的分支與邊界

| 項目 | 實際狀態 |
|---|---|
| 分支 | `codex/local-server`，原預留名 `codex/phase2-local` 已更名 |
| 起點 | `939e6365e00a94f215014e8f061060f76a10c7fb` |
| 目前開啟的分支 | 仍是 `main`，沒有切換 |
| 遠端 | 未 push，沒有新增遠端分支／PR／部署 |
| 獨立工作目錄 | 已建立上層 `Local Server` worktree；Main 工作目錄仍是 main |
| 本地 DB／Server | 尚未建立 |
| 本輪學習／交接文件 | 仍是工作目錄中的未提交文件，不是已存入新分支的 commit |

這是一個預留的「Phase 2 遷移開發分支」，不是永遠與 Main 分家的第二套產品，也不是資料庫 snapshot。

開始 Phase 2 前，Claude 必須重新核對 Main 與整合已驗收的 B/C／必要修復，再從正確基準開工。不要因分支今天先建立，就永遠停在今天的程式版本。

目前已使用 worktree：Main 的工作目錄維持原狀，Phase 2 用上層的 Local Server，避免同一個資料夾反覆切版本。Git worktree 讓同一 repo 擁有不同分支的工作目錄，但**不是安全沙盒**；env、DB、Docker project／volume、port 和 credentials 還要另外隔離。[官方 worktree 說明](https://git-scm.com/docs/git-worktree)。

## 2. 四種東西不能混成一種

| 名詞 | 是什麼 | 在我們系統的例子 |
|---|---|---|
| Repository | 程式版本紀錄的集合 | 目前 Operation System Git repo |
| Branch | 指向某個 commit 的可移動名稱 | main／codex/phase2-local |
| Working Tree | 你正在讀寫的檔案目錄 | 現在的 Operation System 資料夾 |
| Environment | 正在運作的程式＋設定＋資料＋外部連線 | Local／Staging／Live |

例如：同一個 Main commit 可在本機用假資料跑，也可在 Live 用正式資料跑；同一條開發分支若錯接正式 DB，一樣能破壞正式資料。

因此不是「main = Live、另一個 branch = Local」的硬規則，而是：Main 保存可發布程式，功能分支開發變更，部署設定決定實際接哪個環境。正式發版必須記錄精確 commit，不只是說「部署 main」。

[Git 分支入門](https://git-scm.com/book/en/v2/Git-Branching-Branches-in-a-Nutshell)只需先理解 branch、commit、HEAD，暫時不學 rebase 技巧。

## 3. Server 到底做什麼

現在與未來的對照：

```text
現在：瀏覽器 -> Apps Script 程式 -> Google Sheets
未來：瀏覽器 -> NestJS API 程式 -> PostgreSQL
                         |
                         +-> Worker -> Drive／通知／平台 API
```

| 元件 | 責任 | 不該負責 |
|---|---|---|
| Web 前端 | 顯示、輸入、送出操作、呈現結果 | 決定使用者能改哪家公司資料、保存秘密 DB key |
| API Server | 驗證身份與權限、檢查業務規則、交易、查詢 | 只照單全收前端傳來的 status／actor／company |
| DB | 持久保存資料、約束、交易與索引 | 當作隨便覆寫的巨型 Excel |
| Worker | 文件、長批次、對外 API、重試與恢復 | 再執行一次已完成的出貨扣庫存 |
| Supabase | 我們使用的 PostgreSQL／Auth 等服務平台 | 自動幫你決定 ERP 權限及所有業務規則 |
| Docker | 把程式與依賴放入可重建環境 | 自動備份、代管你的正式營運、替代 Git |

點一次 Save 的基本旅程：瀏覽器送 HTTP request，Server 先驗證、再保存，回傳 response。這與選 NestJS 或其他語言無關。[MDN Client／Server 入門](https://developer.mozilla.org/en-US/docs/Learn_web_development/Extensions/Server-side/First_steps/Client-Server_overview)。

不要期待把語言換成 Go／Python 就自動變快；我們先改全表讀取、全域鎖、重複查詢與同步等待產檔等設計。

## 4. Git 應該放哪些東西

| 可以納入版本控制 | 不可當一般 repo 內容提交 |
|---|---|
| 前後端程式、測試、文件 | 正式客戶／訂單／庫存 DB dump |
| migrations：資料庫結構變更檔 | `.env` 真實秘密、DB 密碼、OAuth refresh token |
| 合成 seed／fixtures | Docker DB data directory／volume 內容 |
| 不含秘密的設定範本 | 真實使用者登入 session、私密 Drive 檔案 |
| dependency lockfile、建置描述 | 未去識別的正式錯誤 log／原始附件 |

`seed` 是讓測試環境可重建的小型已知資料，不是正式資料全量備份。DB backup 是另一套受控儲存與權限。

`.gitignore` 不是萬能：已追蹤的檔案不會因補上 ignore 就自動消失，也不能撤回已洩漏的秘密。新架構開工時，先建立 env／dump／local data 的明確 ignore 與檢查；**目前不能假定 repo 的既有 ignore 已完整保護未來後端所有秘密**。

環境值不要寫死在前端程式：前端只能取得可公開設定；資料庫密碼、特權 key、平台 token 只在 Server／worker。Local 不自動載入 Production credentials。

## 5. Sandbox 能不能退場

可以退的是**舊的 GAS Sandbox 實作**，不能退的是「不傷正式資料的驗收能力」。

| 階段 | Local | 舊 GAS Sandbox | 新 Server Staging | Live |
|---|---|---|---|---|
| 現在 B/C 收尾 | 程式／假資料測試 | 仍是涉及 GS 寫入的隔離實機驗證位置 | 尚未建立 | 正式仍在 GAS／Sheets |
| 開發新後端 | 新 API＋local DB | 只承擔仍需維護的 GAS 回歸，不再加新產品 scope | 發版驗證時建立 | 舊正式繼續營運 |
| 新架構待切換 | 主要開發場 | 保留必要回復／調查能力 | 驗 OAuth／Drive／雲端權限／還原 | 尚未核准不得切 |
| 正式遷移驗收後 | 日常開發測試 | 停寫、停排程並封存後退場 | 按需用；是否常駐由費用／頻率決定 | 新架構正式運作 |

日常可以只有 Local＋Live 常用；正式變更前仍必須有獨立驗收階段。Staging 可按需啟用，但需真實隔離 DB、測試帳戶、callback、檔案目錄與外部連接器，不是指向正式 DB 的另一個網址。

退場 checklist：

- 已盤點該 Sandbox 的程式、部署、排程／trigger、測試身份與連接器；沒有正式流程仍依賴它。
- B/C 以及仍會發布的 GAS 修復已有替代驗證路徑，不能尚在改 GS 就拆唯一隔離實機環境。
- 新 Staging 能驗雲端連線、登入 callback、Drive 權限、worker 與備份還原；「本機很順」不能替代。
- 已完成正式切換／對帳，留下核准的回復與歷史讀取方案。
- Owner 明確核准退場；先停寫與封存，保存必要來源與證據，不一開始刪 DB／Drive／帳號。

本次不刪除、停用或建立任何環境。

## 6. 最重要的資料庫觀念

### 6.1 Table、Key、Relationship

Table 類似有固定欄位規則的資料集合，但不靠人工列號代表身份。Shipment 用內部 `shipment_id` 當穩定 identity，外部 FBA 編號是另一欄；明細靠外鍵指回表頭。

唯一約束可避免相同 business identity 建兩次，外鍵避免明細指向不存在表頭。多表不代表慢；要看查詢、索引與資料量，不先把所有表壓成一張。

### 6.2 Schema 與 Migration

Schema 是表、欄位、型別、約束與索引的結構；migration 是可審查、按順序演進結構的檔案。例如「新增 booking_no 欄」是 migration；「這一票 booking_no = ABC」是資料寫入。

Git 合併 migration 檔不代表雲端已執行，也不代表正式資料會被複製。每個環境各自套用、讀回、檢查相容。新版本程式與 schema 要能安全協調部署，不能先刪舊欄位讓尚未更新的 Server 全壞。[Supabase migrations](https://supabase.com/docs/guides/local-development/database-migrations)。

### 6.3 Transaction

出貨可能同時改庫存、預留、PO allocation 與 shipment status。這些核心 DB 步驟必須在成功／失敗時一致，不能半筆完成。transaction 提供把多個 DB 步驟包在一起提交／回復的能力。[PostgreSQL transaction 入門](https://www.postgresql.org/docs/current/tutorial-transactions.html)。

但 transaction 不會自動把 Google Drive 或外部平台一起 rollback，也不代表所有並發問題自然消失；鎖、版本檢查、約束與實作測試仍必要。

### 6.4 Idempotency 與結果未知

同一個出貨請求因網路重送，不能扣兩次。系統要保存穩定 command key、payload hash 與結果；相同 key 但內容不同不可當成相同成功。

「沒有收到 response」不等於「Server 沒有執行」。所以未知結果先查 command receipt，不盲按第二次。這是先前 Awaiting status 問題要在新架構徹底處理的原因。

### 6.5 Outbox 與 Job

核心交易成功時，同一 DB transaction 記錄「需要產檔」事件。worker 再執行，失敗可只重試文件。出貨成功／文件失敗是兩個明確狀態，不混成再次出貨。

海外來源不產文件的既有政策保留；不能因新架構統一使用 worker，就給每票都建立文件工作。

## 7. Docker／Supabase 的入門重點

你先理解四個詞，不急著記所有指令：

| 名詞 | 白話意義 | 注意 |
|---|---|---|
| Image | 某個版本的程式執行模板 | 不是 DB 備份 |
| Container | 用該模板啟動的程式實例 | 可停止／重建，狀態可能消失 |
| Volume | 另外保存的持久資料空間 | 刪除 volume 可能刪掉本地 DB，重開 container 不會神奇還原 |
| Port | 程式對外提供連線的編號 | localhost 的前端、API、DB 通常各有位置；換 port 不等於權限隔離 |

停止 container 與刪除 volume 不同。切 Git branch 與切 volume 也不同。本地 DB 也應有可重建 seed 與必要備份，不用「壞了就刪」處理仍需追查的測試結果。

[Docker 官方新手路徑](https://docs.docker.com/learn/paths/get-started-with-docker-containers/)先看觀念；初讀不執行教學中的 push、公開 port、刪 volume 或清理命令。Docker Desktop 的商業使用資格／費用需按公司情況確認，不假定全部免費。[Desktop 授權條款](https://docs.docker.com/subscription-billing/desktop-license/)。

我們預計用 Supabase CLI 啟動本地 PostgreSQL／Auth 等服務，不再同時維護第二套獨立 PG 當另一個真實來源。Local 只綁受控本地介面、不開放公網；本機服務不等於正式安全部署。[Supabase local development](https://supabase.com/docs/guides/local-development)。

## 8. Login、權限、Gmail 是三件事

| 問題 | 對應設計 |
|---|---|
| 你是誰？ | Authentication，例如 Google Login／Supabase Auth |
| 你可以做什麼、看哪間公司？ | Authorization，ERP role＋company／site／warehouse scope |
| 系統可不可以讀你的 Gmail？ | 獨立 Gmail OAuth 授權與用途，不是登入附送權限 |

例子：採購人員能建立採購草稿，但不一定能審核；物流人員能補 Tracking／ETA，不一定能改數量或公司。把前端按鈕隱藏不算完成權限，直接打 API 也要被拒絕。

RLS 是 PostgreSQL 的資料列存取政策，可協助公司隔離；不是開了選項就保證全部安全。特權角色可 bypass，Server 身份／DB grants／政策及負向測試都必須配合。[Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security)。

## 9. 發版與資料遷移不是一個按鈕

每次有變更，依序問：

1. 目前目錄、branch、commit 是什麼？工作樹是否乾淨，是否有人同時修改？
2. 這次動到前端、API、schema、資料、worker、權限或外部 API 的哪幾層？
3. 有沒有自己建立的假資料測試、真 DB 測試、並發與失敗案例？
4. Codex 的非作者 review 是否完成？哪些既有失敗／未測試仍存在？
5. 是否涉及雲端驗證？Staging 與 Owner UAT 是否完成？
6. migration／code／job 的發布順序、資料備份與回復方式是什麼？
7. Owner 是否批准這一次的遠端推送與部署？
8. 發布後實際 commit、DB migration version 與關鍵流程讀回是否符合？

合併 Git 不會同步 Local DB 到 Live。資料更新只能透過已核准 migration／ETL／業務 API。

新 Server 尚未有任何正式交易時，回退相對簡單；已有新出貨／收貨後，直接把網址指回舊 Sheet 會丟失新狀態或重複執行。這時需要 freeze、對帳與經核准的 delta／前向修復，不是 git revert 就能還原營運。

## 10. 你的快速學習順序

以下時間是閱讀安排，不是開發工期或能力保證。第一輪不用安裝、不碰正式系統。

| 課次 | 建議投入 | 讀什麼／自己能解釋什麼 |
|---|---|---|
| 1 系統全貌 | 20 分鐘 | 本文 0～3；畫出 Web→Server→DB，說明 Apps Script 現在的角色 |
| 2 Git 與環境 | 25 分鐘 | 本文 1～5＋Git 入門；解釋 branch 為何不能替代 Sandbox／DB 隔離 |
| 3 DB 與交易 | 35 分鐘 | 本文 6；分清 schema／資料、transaction／外部副作用、idempotency |
| 4 本地執行 | 25 分鐘 | 本文 7＋Docker／Supabase 官方入門的概念；解釋 container／volume |
| 5 權限與發版 | 25 分鐘 | 本文 8～9；說明登入≠ERP 權限≠Gmail 授權，發版為何要對帳 |
| 6 套回本專案 | 30 分鐘 | Server Roadmap 的 M0～M7；把每一步的 Owner 決策與驗收證據列出 |

約 2～3 小時可先完成一輪觀念閱讀，不要求一次全懂。外部完整文件與實作練習另計；先看指定章節，不需要先讀完 Git／PostgreSQL 全書。

### 第一輪不要學什麼

暫時不學 Kubernetes、微服務、Redis cluster、進階 SQL 調校、rebase 重寫歷史、完整雲端網路、全平台 API。也不用為了遷移去學第二套前端框架。這些不應成為你能做決策的前置條件。

### Owner 到 Claude 的教學要求

```text
我現在先學習，不授權實作或部署。
請用本專案的出貨／庫存例子解釋概念，每次只講一個主題。
每個命令都先說明作用範圍、是否寫入、會不會連外與如何驗證。
不要讓我在正式 Console／DB 貼寫入指令當練習。
先讓我用自己的話回答，再補我不懂的地方。
```

## 11. 紙上練習，不需要操作系統

### 練習 A：兩個同事同時出貨

可用庫存 100，甲想出 80、乙想出 50。兩人同時讀到 100。

正確驗收不是兩人畫面都成功，而是 Server／DB 在並發下阻止超賣；交易、鎖／約束或適當隔離與重試要一起證明。不同 shipment ID 不代表沒有共享庫存衝突。

### 練習 B：出貨成功，Drive 產檔失敗

出貨核心交易已提交。正確做法是保留 shipped，重試該文件工作；不是再次 Confirm。判斷是否為海外來源，若是就根本不應有文件 job。

### 練習 C：本機看得到 PL 倉庫，雲端沒有

先比較版本、scope、主檔及 API 環境，而不是直接複製本機 DB 覆蓋正式 DB。程式版本相同也可能資料／權限不同。

### 練習 D：Main 加了一個新欄位

Git 有 migration 檔不表示 Live 已執行。要知道新舊程式如何共存、何時套 schema、怎麼讀回、如果失敗是否可回復。不要先刪欄再問為何舊 Server 壞了。

## 12. 自我驗收題與答案

先不看答案，口頭回答這十題；你能講清楚，就可以開始參與 M0/M1，不必先變成工程師。

1. Git push 會把本地 PostgreSQL 資料搬到正式 Supabase 嗎？
2. 切到 phase2 分支，API 就不會連正式 DB 了嗎？
3. 已在 Local 測試，為何還需 Staging？
4. Commit、push、deploy、migration 有何不同？
5. Docker container 壞了，刪 volume 是不是無害？
6. 出貨 response 沒收到，能不能再按一次？
7. Google Login 成功代表能看所有公司或讀 Gmail 嗎？
8. Drive 失敗，DB transaction 能幫它一起 rollback 嗎？
9. 為何不能讓 GAS 和新 Server 同時管理同一庫存 pool？
10. 舊 Sandbox 現在能不能直接刪除？

答案：

1. 不會。Git 傳程式紀錄，DB 資料另有受控流程。
2. 不會。要另驗 env、DB endpoint、credentials、Docker project／volume 與外部 adapter。
3. Local 無法充分證明雲端網路、OAuth callback、真實 Drive 權限與部署／還原正常。
4. Commit 保存本地版本；push 傳 Git 紀錄；deploy 啟用程式版本；migration 演進 DB 結構／必要轉換。四者不是同一件事。
5. 不是。volume 可能就是資料，刪除前需確認及備份。
6. 先查 command receipt；未知結果不自動重送，重複操作要有冪等保護。
7. 都不代表。身份、ERP 授權、Gmail 授權分開。
8. 不會。外部副作用用 outbox／job／冪等及補償／恢復策略。
9. 會產生兩個不一致的交易真相，可能重複扣庫存、超賣、漏單或錯配 PO。
10. 不行。先有替代驗證與回復方案、完成對帳並由 Owner 核准退場。

## 13. 學完之後的下一步

Owner 明確說「開始 M0」後，才由 Claude 盤點現有來源／API／表／writer 與量測性能，交 Codex 複核；這一步仍不是正式資料搬家。

Owner 再核准 M1 時，才在已建立的 Local Server worktree 補後端安全 ignore、選定版本與 runtime、建立 local Supabase／API／合成資料。安裝前檢查公司授權、Windows／Docker 前置條件、port／磁碟與資源，不要求 Owner 盲貼一整串命令。

Owner 不需手工搬每張 Sheet。Claude 寫可重跑的工具，Codex 查驗對帳與安全性，你決定業務規則、可接受差異、測試結果與正式切換。

Phase 2 目前停在學習與規畫階段。B/C 與兩項窄修依 Owner 同日後續要求與 Codex 新複核指令繼續，發版仍按各自 Gate，不因建立分支而自動獲准。
