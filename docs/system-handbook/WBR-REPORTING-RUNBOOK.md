# WBR 專案進度維護

## 最新發布約定（2026-12-30）

Owner 已在得知現有 repo 為 Public 後，明確要求本輪發布到 `codex/local-server`。本節取代下方「新版不推此 repo」的先前待確認狀態；不改 repo 可見性，不宣稱公司內限定。

任務更新流程固定為：A/B/C 交付 → Codex 核對並整合本地中央任務、3D 簡報與 Roadmap → 檢查差異及敏感資料 → 小批發布到 `codex/local-server` → 回讀遠端提交。保留未驗收標記及其他產品修改；不整包推髒工作樹。三房仍不自行發布；排程仍只更新指定 Monday 摘要，不自動 Git push。

固定檔案入口為 [簡報資料夾](https://github.com/Kitchen-Mama/KM-Operation-System/tree/codex/local-server/docs/system-handbook/web)；互動入口仍是其中的 `explore.html`、`tasks.html` 與 `project-roadmap.html`。GitHub 檔案頁不是可直接操作的網站。本輪僅發布來源檔，不部署 Pages、不更動 main / Live / DB / GS。`publication.roadmapUrl` 保留空值；實際提交與遠端核對記在發布收據，不把同一提交的自我雜湊硬寫入資料檔。

## 最新受眾要求（取代下文的工程式報告格式）

對象是營運同仁、CEO、COO。每週正文限六個重點：目前狀態、本週真正完成的成果、下一個可交付功能、卡關與處理人、需要的決策 / 協助、使用時程。用日常作業與效益描述，約 300–600 中文字內可讀完；不要把工程工作日誌貼上去。沒有本週新成果必須明示。

正文不放測試數字、表頭欄數、SHA、API / DB / OAuth / RLS、分支操作或拒絕碼。技術證據與詳細任務留在可另開的工程附件。未驗收就說「尚待試用 / 驗收」，不說「接線已過」；未定日期就說未定，不能虛報進度。

互動簡報入口沿用有3D架構圖的web/explore.html；同一套簡報的「專案進度」連到project-roadmap.html，任務仍在tasks.html。不要拿GitHub README或HTML程式碼頁當成可操作簡報。Monday同一專案項目只負責書面週報與連結；它不是互動3D簡報的替代品，也不是跨電腦即時雙向同步。

Owner明確指定僅公司內部可讀，並表示組織GitHub可存放簡報。Codex隨後實際讀取該repo主頁，KM-Operation-System明確標示Public；因此組織所屬不等於公司內限定，不能依此把內部簡報推到目前repo。不改可見性、不發布公開Pages、不自動push，也不逕自將整個現行系統repo轉私人而影響Live。可行的後續目標須另指定真正受限的repo及登入式網頁環境，才可發布並驗收匿名拒絕/公司角色可讀。已回讀的共享分支確實包含舊版3D簡報來源；新版互動Roadmap尚未發布，不提供假遠端網址。本機預覽已啟動127.0.0.1:8093，僅這台裝置可用。

## 已建立與已回讀

- Board：18438234734；執行中 group：new_group15149。
- Item：13890258503；Owner：VicZhou（22602386，Owner 已確認）；Status：Working on it。
- 書面 Roadmap：doc 52249892 / object 18445898873；附在 item 的既有 Files 欄，未新增整板欄位。
- 初次 Update：5840042072；2026-12-30，屬建檔基線，不是虛構星期二週報。
- 本機週報排程：b4e519b1-9643-4495-b177-0f039d7a2614；ACTIVE，每週二 09:00，沿用 Asia/Taipei。本機裝置 / App、資料與連線須可用；排程建立不是未來送達保證。沒有建立 Git 自動推送或 Monday 其他工作流程。
- Roadmap 誤被 Markdown 匯入器當成普通文字的表格列，已原位改為可閱讀的分段，不刪他人區塊。初次建立曾因必填 Owner 而拒絕，確認人選後才成功；沒有重複項目。

## 更新來源

唯一主管摘要資料：web/data/project-roadmap.js。這是 Codex 整理、可提交的專案事實快照，不讀取個人 localStorage，也不把個人勾選當作驗收。完整任務與房間證據仍在原位置。

確認節點後更新 asOf、成果、下一步、卡關及來源；執行 tools/wbr-report.cjs --write 產生 PROJECT-ROADMAP.md。每週報告前先讀最新中央狀態與已固定房間交接。未核定日期與未驗收項目不可補成完成；來源過期就保留最後日期並註明待同步。

## 每週書面更新

每週二 09:00（Asia/Taipei）在同一個項目新增一篇 Update：報告期間、目前階段、本週已證實成果、仍待驗收、阻擋及責任人、下一週優先事項、需主管決策、最後來源日期 / 版本。即使沒有新進度，也應寫明「沒有可驗證的新更新」，不得把上週成果寫成這週新增。

同步前讀取既有 Updates，以台北週二日期的週報識別碼防止重貼；讀取 Roadmap 文件現有區塊再修改，只維護自己管理的狀態摘要區塊，保留人工評論、歷史與其他人內容。同步後回讀確認，失敗回報而非宣稱已送。若連線或本機工作不可用，回來後補報，不保證離線時準時執行。

## Git 與存取

已覆核內容以小批人工發布到 codex/local-server；尚待覆核候選只能標示待審，不混入已驗收成果。發布前檢查差異、敏感資料與工程範圍；不整包提交 outputs、憑證、Dev 設定或髒工作樹。A/B/C 不改中央 Roadmap，仍交 Codex 整合。

GitHub branch 檔案連結提供最新版，commit 固定連結作為每期證據。必須已發布且回讀版本符合，才填入 publication.roadmapUrl / verifiedCommit；目前皆空，不能把尚不存在的 GitHub 頁面當完成品。GitHub HTML 原始碼不是已上線網頁，主管優先看 Markdown 或 Monday；私有 repo 的閱讀權限另由 Owner 確認，不為週報自動改成公開。

此週報排程只獲准在指定 Monday 項目 / 文件發布專案摘要；不是 Git 自動遠端寫入核准。不 fetch / merge / push / force / 部署，不改 main、Live、GS、DB / RLS 或正式排程，不讀取登入憑證或原始業務資料。未有新核准，不以「定時更新」擴大程式發布權限。
