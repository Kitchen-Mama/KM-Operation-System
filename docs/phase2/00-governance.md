# 治理與文件標準

狀態：DRAFT，2026-11-27。

- Owner：業務規則與最終發布決策。
- Codex：架構、指令、安全邊界與獨立驗收；不代替 Owner 核准未決政策。
- Claude：按核准範圍實作、測試、提供可重現證據。
- 預設只 local commit；不 push／部署／寫正式資料。遵守根目錄 CLAUDE.md，私密設定與來源落後的 66_ 不讀、不複製、不部署。

規格固定欄位：ID、狀態、日期、Owner、scope、背景、規則／API 或資料契約、拒絕情境、驗收、依賴、supersedes、核准來源。狀態只有 DRAFT／REVIEW／APPROVED／SUPERSEDED，不能作者自行把待決提案標核准。

分清 SOURCE_IMPLEMENTED、LOCAL_TESTED、INDEPENDENT_REVIEWED、STAGING_VERIFIED、OWNER_UAT、PRODUCTION_VERIFIED；一欄通過不代表其他欄通過。

本地 Git 分支不保存正式營運資料；本地 secrets、DB volumes、真實 dump 不進 Git。`output/local-reference/` 歷史參考不能被當成自動啟用的新系統內容。
