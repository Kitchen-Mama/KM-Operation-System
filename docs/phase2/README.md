# Phase 2 規範入口

日期：2026-11-27。狀態：**DRAFT／待 Owner 核准**。本輪只建立標準區，不實作新後端、不宣告所有既有規格失效。

| 文件 | 責任 |
|---|---|
| [00-governance.md](00-governance.md) | 角色、核准權限、規範狀態、交付流程 |
| [01-baseline.md](01-baseline.md) | Phase 1 暫存基準與最終凍結條件 |
| [02-architecture.md](02-architecture.md) | 目標 Web／Server／DB／worker 邊界 |
| [03-data-and-migration.md](03-data-and-migration.md) | Sheets／GAS 移轉、資料與單一 writer |
| [04-auth-and-security.md](04-auth-and-security.md) | Login、ERP scope、秘密與外部授權 |
| [05-acceptance.md](05-acceptance.md) | 測試、對帳、效能、還原與切換 Gate |
| [decisions/README.md](decisions/README.md) | ADR 的固定格式與決策索引 |

## 來源優先序

Owner 明確核准的最新業務決策 > 相同 scope 的已核准規範 > 該版本的實作與測試證據 > 歷史候選／作者提案。不同 scope 不互相覆蓋；實作與規範衝突要回報，不默默選方便的一個。

舊 `docs/`、specs 與根目錄 MD 先視為歷史／現行來源，按主題整理 supersession map；不是把整個 repo MD 清空再重寫。後續每條新規格都要列來源、scope、取代哪些舊條文、Owner 核准紀錄、驗收。

已有完整 Roadmap 與學習資料從 Main 複製到本 worktree，保留來源。若 Main 之後更動，它們不會自動同步；更新必須帶 source hash／日期，不能把兩份各改各的規格當成同一真相。

目前只開放文件學習與設計。下一步需 Owner 啟動 M0；M1 的安裝／後端建置另行核准。
