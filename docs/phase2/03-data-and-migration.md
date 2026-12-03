# 資料與遷移契約

狀態：DRAFT；未授權讀寫正式資料。

先盤點現有 Apps Script handlers／triggers／jobs／Sheets table grain／公式與讀寫權威，再做 source→target mapping。沒有完整核准來源的模組先標 gap，不猜實作。不要以減少 tabs 為目標合併不同資料事實。

保留穩定 ID／lineage；FK／unique／numeric／date／timestamptz 有明確規則。stock ledger、reservation、planning allocation、read model、opening balance 分開；未知不補 0。壞資料 quarantine，不默默刪除。

採用版本化 migration、可重跑 ETL、合成 seed。正式 snapshot 需核准並去識別；DB、文件與 secrets 的備份各有權限，不進 Git。

核心交易：驗權限→transaction→鎖共享資源／版本→stock/PO/shipment/audit→同 transaction outbox→commit。文件失敗只重試文件。持久 command receipt＋payload hash 防重，逾時先查，不靠全域 marker 猜。

路線：M0 盤點→M1 local／Auth→M2 snapshot 對帳→M3 shadow read→M4 交易／worker→M5 staging/UAT/restore→M6 freeze/final delta/cutover→M7 觀察退場。正式庫存 pool 不雙寫；已有新交易後不能直接切回舊 Sheet 而不處理 delta。

OP 是否改讀 daily allocation 是待決設計，不因 Phase 2 文件統一就視為已核准。需保留 lot／owner／ETA、月別與 horizon、公司隔離及守恆證明。
