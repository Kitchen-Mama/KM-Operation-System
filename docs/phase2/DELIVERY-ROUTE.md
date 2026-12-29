# 第二階段固定交付路線

Owner 最新定調：**Claude 各自工作分支 → Codex 覆核 → codex/local-server 整合 → 第二階段完成 → Sandbox 驗收 → 通過後才到 Live。**

- Claude 完成單一任務後只 push 自己分支，回報 commit、變更範圍、測試、未跑項與待決事項；任務狀態設待驗收，不代簽。
- 覆核通過的第二階段內容先整合到 `codex/local-server`。不得直接合併 `main`，也不得把 `main` 當第二階段整合分支。
- Ace 的 Server／前端／DB 架構審查包也放在 `codex/local-server`，不是 main。審查來源不等於已部署產品。
- 第二階段完整版本再固定來源與測試證據，交付 Sandbox 驗收。Sandbox 的實際目標、設定與版本另行核對，不預設某個分支名稱，也不自動複製 Local 設定或 DB 資料。
- Sandbox 經 Owner／工程驗收後，才準備最終 Live 發布；仍需確認前後端、DB schema／RLS、身分與版本配對。不得自動推進或自行部署。
- 整合只包含已覆核檔案／提交，不把整個髒工作樹、outputs、憑證、業務資料或環境紀錄整包推送；不 force、不覆寫其他修改。

此為發布順序與協作規範，不新增任何業務、角色或資料分配規則。既有凍結包與停止紀錄保留；最新路線取代舊訊息中不一致的分支目的地。
