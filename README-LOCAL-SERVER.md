# Local Server

這是第二階段的獨立 Git worktree，分支 `codex/local-server`。它與 Main 共用 Git 歷史，但檔案目錄獨立；不共用未提交修改或本地 DB。

## 目前狀態

- 基準是 Main `939e6365e00a94f215014e8f061060f76a10c7fb`，不是 B/C 完成後的最終結案包。
- 只建立目錄、文件與 Git worktree，尚未建立 Server、DB、Docker 或任何正式連接器。
- 本 worktree 帶有舊程式的已追蹤公開設定，**不能直接啟動當成本地隔離環境**。先完成 Phase 2 M0／M1 的設定與 endpoint 防護；不要開舊 HTML 就假設它不會連 Live。
- B/C 和兩個窄修由 Claude 在另外 feature branch 完成，不在這裡開發。
- `output/local-reference/` 是不進 Git 的歷史參考，不是正式營運資料夾。實際 DB、密鑰與備份須在核准的獨立儲存與權限下管理。
- 舊資料／worktree 的上層搬移尚未執行：安全審查拒絕批次搬移，需 Owner 另外確認帶未提交變更的 worktree 搬移風險。現有資料仍在原處，沒有被自動匯入或合併。

## 先從這裡讀

1. `docs/phase2/README.md`：新規範入口與狀態。
2. `docs/learning/LOCAL_TO_LIVE_OWNER_GUIDE_20261127.md`：Owner 學習資料。
3. `docs/planning/PHASE2_SERVER_SUPABASE_ROADMAP_20261127.md`：完整遷移提案。
4. `output/local-server-setup-20261127/folder-organization.json`：本次上層搬移對照與驗證。

原有 MD 與程式保留，不刪除歷史。Phase 2 的有效規範逐項審查、核准後才成立，不因文件搬到這裡就全部變成已核准。

Main／Sandbox／Local Server 的 VS Code 入口仍使用 Main 目錄的 `Oeration.code-workspace`；更新後重新開啟該工作區即可看到三根。不要使用歷史候選內舊 workspace 檔當入口。
