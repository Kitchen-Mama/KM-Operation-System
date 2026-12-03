# 上層工作區整理與 Local Server

日期：2026-11-27。狀態：**三根 VS Code 入口與新 Local Server 已建立；舊上層搬移尚未授權完成**。

## 已完成

- Main 實體路徑不變：`Operation System/Operation System`，仍在 `main`。
- 既有 Sandbox 實體路徑不變：`Operation System/wt-product-strategy-board-p0`。
- 新 Local Server：`Operation System/Local Server`，Git worktree 分支 `codex/local-server`；原預留名 `codex/phase2-local` 已更名。
- 三根入口定義於 Main 的 `Oeration.code-workspace`，名稱為 Operation System (Main)、Sandbox、Local Server。
- 新 Local Server 固定暫存基準 `939e6365`，放入新 Phase 2 規範入口與已整理的學習／Roadmap 文件；沒有 Server／DB／Docker，未進行正式資料遷移。
- Main 只改 workspace 入口及交接文件；沒有改 runtime、推送或部署。

## 上層搬移的阻擋

指定上層原有 31 個待搬移資料夾／檔案，包含 5 個 linked worktree。`wt-night-int-1027` 有 4 筆未提交變更。批次搬移與改寫 Git worktree 路徑可能中斷既有 workspace、腳本和工作中程序的絕對參照，安全審查因此拒絕。

**拒絕之後沒有以分批或其他方式繞過搬移。沒有舊項目被移走、刪除或改內容；可執行批次搬移腳本已移除。** 新增 Local worktree 與文件屬不搬舊資料的獨立安全工作，已分別獲准執行。

## 目標版面，尚非完成狀態

```text
Operation System/
  Operation System/              Main，不改實體路徑
  Sandbox/
    Product Strategy Draft/      現有 Sandbox，之後以 git worktree move 搬
    Legacy Worktrees/            舊 linked worktrees，含 dirty 變更完整保留
    Legacy Packages/             舊 KM-*、驗收證據原包
    Legacy Metadata/             census_writers.json 原檔
  Local Server/
    docs/phase2/                 新規範區，不改歷史原文
    output/local-reference/      舊 Week 2／舊上層 Phase 2 原檔，待搬
```

不會因名稱是 legacy 就混入新 Server 權威來源；先當參考，後續盤點再決定重用哪些東西。此範圍之外的外部 Claude 候選包、C:/km-lb、憑證資料夾都不搬。

Owner 需確認：是否允許搬移上述 31 項、包含正在使用的 Sandbox 與 4 筆 dirty 變更所在 worktree，接受原絕對路徑／終端需更新，且保留全部內容、不刪除？若不接受，保持實體位置，只用三根 workspace 入口即可。

確認後重新盤點狀態，產生逐項來源→目的清單與 pre/post git status／HEAD 驗證；Git worktree 使用正規 move，不用一般 Move-Item 冒充，任何目的已存在就停止。不得直接重跑先前已失效的方案。

## 如何在 VS Code 看到三根

開啟 Main 的 `Oeration.code-workspace`，若目前已開啟，先保存編輯，再重新開啟該工作區。Explorer 顯示三個命名根目錄；Source Control 在偵測到三個 Git 根後列出三個存放庫。這是 multi-root workspace＋worktree，不是單純在 main 上顯示所有 branch。

此文件未宣稱已操作 VS Code UI 或已截圖驗證三根；目前完成的是 workspace 檔與 Git／目錄核對。
