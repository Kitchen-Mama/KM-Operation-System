# 協作、同步與工程師檢查約定

更新：2026-12-21。依 Owner 最新要求；本文件不表示部署、搬移、資料匯出或驗收已獲核准。

## 發布位置

2026-12-21 最新核准例外：18:00 前先把可攜手冊、DB 待驗收候選與逐頁事件清冊白名單發布到 `codex/local-server`，即使三環境仍 BLOCKED。不得把這次文件候選發布宣稱為系統同步或正式上線；不包含 Live 設定、真資料、GS 受限模組與未審工作樹。以下原先的系統發布 gate 對正式系統依然有效。

工程師回報採 GitHub Issue，由任務開啟預填草稿，最後由回報人送出。手冊不存 Token、不自動送出、不上傳個人任務與備註、不替 Owner 核准。若無 repo 的 Issue 權限，可先匯出回報 JSON；本次不更改存取權。

已唯讀確認 Main 與 Local Server 共用 Git common directory 及 origin，是同一個 Operation System repository 的工作樹。

- `Local Server` 是工作樹名稱，工程師檢查版發布分支為 `codex/local-server`。
- `Operation System (Main)` 是工作區標籤，不代表目前 checkout 的 branch 一定叫 `main`。
- 本次不發布到 `main`，也不因推 Git 而部署 Live／Sandbox。
- 先完成共用碼／契約對齊及環境隔離查證，再由 Codex 初驗、修正與回歸，最後製作白名單提交。
- 發布時附固定 commit SHA、來源基準、manifest、執行版本、測試紀錄與已知缺口。只 clone 目前分支，仍拿不到未提交的 Phase 2 程式。
- 不使用 `git add .`；不包含憑證、環境設定、真資料、私有輸出、下載工具及 node_modules。發布前再次檢查分享內容與 repo 存取權。

## 責任與交接

| 工作 | 執行責任 | 覆核／決策 |
|---|---|---|
| 本機 DB、TypeScript、出貨命令與回歸 | Claude | Codex 初查；工程師技術覆核 |
| 本機同步候選、三方差異、可重現包 | Claude 準備；Codex 核對 | 基準及差異都有證據才通過 |
| Sandbox GS／UAT／Drive／部署與隔離查證 | Codex | 只在已授權 Sandbox 範圍執行；不改 Live |
| 三目錄引用與搬移核准包 | Claude 準備；Codex 引用覆核 | Owner 逐項核准後才可搬移；未知保留 |
| 簡報／手冊任務、通知與技術覆核紀錄 | Codex | 不覆蓋 Owner 決策、筆記與已讀狀態 |
| 每頁互動事件、API／命令與證據清冊 | Claude 整理；Codex 去重覆核及交接 | Owner 接續填角色、動作與資料範圍 |
| 新業務政策、角色與 RBAC、資料匯出、外傳 | Owner | 不以技術通過代選或代核准 |
| DB 第一批工程檢查 | 工程師，可輔以 AI | 結論為可繼續／修正後繼續／暫停，不是正式上線 |
| GS 第二批工程檢查 | 工程師 | 與 DB 分批，保留相同固定來源與追溯 |

任務工作區的「目前 Owner」代表下一個接棒者，不等同於程式實作者。為保留既有匯入與筆記相容，暫不新增第四種 Owner；Codex 執行的共同卡在標題／說明明列責任。不能把共同卡顯示在 Claude 區理解成 Claude 可以改雲端。

Claude 完成候選後，附摘要、證據及未完成清單，由 Codex 覆核並交接給 Owner；Owner 變成「我」、狀態 review、未讀提醒、確認步驟未勾。已讀不等於核准；已定問題不重問。只有限定技術證據足夠且已獲委託的項目，由 Codex 記錄範圍與原因後通過。

## 單項任務格式

每個任務只有一個可驗證的主要目標，不以「整個後端完成」作一張卡。

```text
任務 ID／主要目標：
執行者／目前 Owner／覆核者：
輸入基準與依賴：固定 pin、檔案清單、環境
允許範圍／禁止事項：
Checklist：實作、正反例、失敗恢復、證據、覆核，分開勾選
完成條件：可觀察結果，不只「已產生報告」
證據：commit 或工作樹 manifest、測試 run、hash、重現指令
剩餘缺口／待決事項：工程問題與 Owner 決策分開
交接：摘要、下一個 Owner、待確認步驟與通知
```

一檔一位 writer；共用 migration 序號由整合者分配；不與另一個 agent 同時改相同檔案。可並行獨立準備，依賴未通過就不套用後續變更。遇到真正的 guard 拒絕停止該路線，記錄原因，不換工具或改寫等價指令重做。

## DB 優先的工程師包

Owner 先提供 Live DB 與本機整理版作比較；GS 原始邏輯第二批才交工程師。可以先閱讀現有結構資料，但 Git 檢查版仍須通過前述發布 gate。

第一批要自足，不能只丟一份 `0005_core_mainline.up.sql`，也不能把整個私有 outputs 外傳。Claude 收斂、Codex 覆核以下交付物：

- `START-HERE.md`：目標、非目標、閱讀順序、工程師要回答的問題及禁止觸碰 Live 的提醒。
- `BASELINE.md`：固定 Git SHA／工作樹 manifest、來源表頭快照時間、實際重跑 run ID、工具版本；歷史設計與可執行 schema 分開。
- 完整 migration 有序清單與 up／down，附乾淨資料庫升級、降版、再升級指令；不能只審單一建表檔。
- Sheet 欄位到 raw／staging／core 的逐欄 crosswalk、字典、資料血緣與 ERD；保留原值，未升級核心的欄位不得寫成已完成業務遷移。
- 目前結構與歷史 vNext 設計差異；六欄 OPEN、未核准型別／業務鍵／FK、RLS、Supabase 差異各自列出。
- 去重候選與反例：相同來源、修訂、可加總、待審分開；未讀真資料時不得稱「實際去重完成」。
- 真 PostgreSQL 合成測試、交易／冪等／未知結果／權限拒絕案例與失敗紀錄；通過、SKIP、人工 UNRUN 分列。
- `KNOWN-GAPS.md`：未完成的真資料品質、正式身分、RLS、Supabase、外部服務等，不藏在 PASS 摘要下。
- 空白工程師回覆／簽核表：每條有檔案、行號或表／欄、重現、影響、嚴重度、建議；填可繼續／修正後繼續／暫停及範圍。
- `AI-REVIEW.md`：要求先讀基準與缺口，以程式／SQL／可執行證據判斷，不把本報告當作正確性的證明；不自行執行 Live SQL、不讀取機密或把真資料上傳 AI。

現有第 k 輪包是歷史可讀入口：[DB 工程師檢查包](evidence/history/outputs/phase2-k-codex-review-20261220/ENGINEER-DB-REVIEW.md)、[簽核表](evidence/history/outputs/phase2-k-codex-review-20261220/DB-REVIEW-SIGNOFF.csv)。Claude 第 l 輪仍續作；待新 manifest 與結案完成後重產新包，不用 k 的 PASS 替新程式背書。

Owner 將 Live 工作表分享給工程師，不等於授權 agent 下載全部資料或交給外部 AI。X1–X6 的來源、欄位、下載執行人與保留期限仍待核准；本輪不讀第 2 列之後。

## 互動事件交給 Owner

不是尚未開始：既有靜態清冊為 33 頁面入口＋17 共用元件、1,551 控制項、150 動作。出貨優先工作表 159 列，包含 150 動作及 9 個 Campaign 差異；合成 harness 證據不是正式頁已接線的證據。

目前可填：[逐動作權限工作表](evidence/history/outputs/phase2-ship-readonly-gate-20261220/G/OWNER-WORKSHEET-SHIPMENT-FIRST-k.csv)。後續由 Claude 保留原 ID，按頁面補可讀名稱、觸發條件、Load／Save／Submit／Create／純 UI、API、Server 命令、讀寫實體、狀態轉移、副作用與證據，再交 Codex 覆核。

Owner 填：角色、可做動作、公司／站點／倉庫範圍、可改欄位、核准及職責分離。295 個接線 UNKNOWN 和工程缺口由 Claude／Codex 處理，不要求 Owner 替未證明的技術行為簽認。權限未定一律拒絕；actor 必須由 Server 可信身分推導，不接受前端自填。

## 現況與下一關

- 共用前端 376 檔及 112 公開引用已核對；不是 Local 全部 GS／環境綁定已對齊。
- Live／UAT 各 13 張表頭已重查；UAT 尚缺 12 必要欄，另有 `link_status`／`line_status` 相容差異，未執行補欄。
- 瀏覽器控制 runtime 仍無法啟動；未取得當前雲端 GS／部署／trigger 證據。Sandbox 最後已知 v77 是限定包，不是全量對齊。
- Claude 持續本機單項實作；Codex 持續可做的離線同步審核、任務與交接更新。工具阻擋不以繞過安全防護解決。
- Phase 2 本機工程已在進行，不必重開一次專案；正式接線、真資料與切換按各自 gate 推進，不宣稱已上線。

詳細阻擋：[三環境 Gate](evidence/UNBUNDLED-REFERENCES.md#ref-20efc4bac4745201)。本文件沒有解除它。
