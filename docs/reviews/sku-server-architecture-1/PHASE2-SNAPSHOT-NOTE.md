# 階段二 Snapshot 目標，非本次 SKU Server 已實作

Owner 提出的配給結果明細方向為15欄：

`allocation_snapshot_id, generation_id, marketplace_id, sku_id, warehouse_id, fc_all_sites_share, fc_company_share, allocation_pool, allocated_qty, allocation_status, allocation_reason, source_revision, formula_version, calculation_date, calculated_at`

可作為精簡結果表的方向，但不是目前26欄已無損遷移或平台驗收通過。批次發布完整性、用途、月份與品況需有明確後端／批次來源；兩個share欄的分子分母與單位也需固定。完整工廠池事實、海外不同數量基礎與畫面其他資料由獨立讀取契約供應，不硬塞成單一allocated_qty。Avg Sales仍獨立。

Live此時維持26欄；這個SKU Server審查包沒有Snapshot API／migration，不應因為此文件就建立、刪除或改動任何表。allocation_reason最多短代碼，無需保存或顯示長篇技術說明；真實讀取失敗不可當作0。
