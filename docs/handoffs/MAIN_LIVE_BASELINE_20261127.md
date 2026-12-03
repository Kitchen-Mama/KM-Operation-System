# Main 與上線基準核對

日期：2026-11-27，Asia/Taipei。用途：Claude 接手前的來源基準，不是正式營運驗收證明。

## 1. 已確認與未確認

| 項目 | 本次核對結果 | 證據邊界 |
|---|---|---|
| 本機分支 | `main` | 本次唯讀 Git 檢查 |
| 本機 HEAD | `939e6365e00a94f215014e8f061060f76a10c7fb` | 與本機 origin/main 相同 |
| 遠端 main | 同上 | `git ls-remote origin refs/heads/main`，不是只看可能過期的 remote-tracking ref |
| 已追蹤程式 | 本次盤點時沒有未提交差異 | 不表示所有未追蹤檔都已納入 Git |
| 公開 Pages | 抽查下列 8 檔，與本機正規化內容相同 | 不是整個 assets 逐檔比對，也不是業務流程 UAT |
| Pages workflow | `45808159803`，同一 commit，completed / success | 僅證明該次前端發版 |
| Apps Script Production | **未重新核對實際部署原始碼／版本** | Git push 不會自動同步 GS；禁止把前端一致推論成所有 GS 一致 |
| WRO5 出貨 | **LIVE_NOT_VERIFIED** | 沒有這票最終出貨與文件完整的正式讀回證據 |
| 採購／下單端到端 | **OWNER_UAT_NOT_RUN** | Owner 明確表示尚未測試 |

因此：這個 Main 的 `assets` 是目前遠端 Main 的已追蹤來源；但不能說它的每一個本地 GS 檔案都等於雲端最新版。尤其 `66_` 已有歷史來源落差紀錄，不能拿本機舊檔去覆蓋 Production。

本次開始時有兩個既存未追蹤文件，不能當成已發版內容或擅自刪除：

- `PHASE2_ENTERPRISE_ERP_ROADMAP_20261028.md`
- `docs/handoffs/CLAUDE_LEAD_TAKEOVER_20261113.md`

本次只新增交接／規畫文件，並在舊 Phase 2 加校正導覽；沒有改 runtime，沒有 commit、push、部署或正式資料寫入。

## 2. 公開前端抽查

觀測時間：`2026-11-27T03:02:52.518Z`，即台北 11:02:52。比較方式：UTF-8 移除 BOM、CRLF 正規化 LF 後計算 SHA-256。

| 路徑 | 正規化 SHA-256 | 結果 |
|---|---|---|
| `index.html` | `0d0510b9bbbd88bf592de3d47132e65f72c33678519f20eea5cf27af3fcb2dfd` | MATCH |
| `production-config.js` | `958b54e4552f5bf79379d6f0769ecf4962462f8325f5a5e06339dbcfb5dc7d43` | MATCH |
| `production-guard.js` | `6a6dd97a86e204b470865e8022ae8fa3d9ca29697162bfded4d558ffd2df9aad` | MATCH |
| `assets/js/api/operation-system-db-api.js` | `24f8f11856703dffd32f7b9dee3dd5a3e67dc5fd376f5ead5ed361a614e92308` | MATCH |
| `assets/js/pages/shipping-history.js` | `84ee686efe2c2b7844a9b0f5993ff08b65af5b4643591fb436f0f9a14aa10be7` | MATCH |
| `assets/js/pages/global-logistics-map.js` | `d3c4bc4fa1593616cd93eef728d452dc4c97761f19e667f5d90047a917705b69` | MATCH |
| `assets/js/pages/inventory-replenishment.js` | `c9c431034106035cc1e33d51e94c904288fe3521b87f1fb97c8fc1ea89c03809` | MATCH |
| `assets/js/core/supply-planning-daily-warehouse-allocation.js` | `0670372990dbebfc66c7c4472d5d4ccae8ae1f6fd6ee91e1b3b677514ae249e4` | MATCH |

這是時間點證據。Claude 開始實作前必須重查 HEAD／工作樹；若已前進，不得為了符合此表而回退 Main。

## 3. 最近變更，接手不得回退

| Commit／來源 | 目前必須保留的行為 |
|---|---|
| `939e6365`；`docs/deploy/SHIPMENT_WORKSPACE_SCOPED_20261126.md` | Workspace 只顯示 Draft／Ready to Ship；Overview 承接已出貨／後續狀態／Cancelled；View Documents 正確導向 Overview |
| 同上 | 針對單票查狀態可辨識已知其他票／限定純計算寫入；同票、未知、舊標記仍保守阻擋；不能清鎖、刪 marker 或自動重送 Confirm |
| `98636909` | 出貨證據讀回與產檔欄位診斷；診斷不是再次 Dispatch |
| `630eb869` | Owner 核准 PL 缺正式資料時，以 DE 相容申報單價、幣別、HS Code、產地；不跨用稅率、VAT、EORI；實體目的國仍 PL |
| `df452f4c` | 海外倉作為來源：完全不產文件，不查 Drive／模板，不走產檔畫面；工廠來源規則不變 |
| `bc040a8b` | Cancel 回退後 Rejected 可編修 SKU、Save、重新送審；保留取消歷史及有效關聯檢核 |
| `ff8785b0` | 無 Rate Card 本身不是出貨阻擋；費用待確認不等於 0，也不解除真正的資料／安全檢核 |
| `docs/handoffs/SITE_INVENTORY_DAILY_3PL_20261125.md` | 已核准的每日 90 天、共享 3PL、逐日優先權與 progressive filling 政策；只取代指定 Site Inventory 舊政策，不重寫 OP／B/C transfer legs |

最近 scoped-status 增量 GS 包是 `output/shipment-scoped-status-20261126/gs/` 的 `01_`、`22_`、`63_`，不是完整 Production 安裝包；依賴先前 `39_` 與 `34_` 修復仍在雲端。不要只靠這三個檔案重新建立整套部署。

此版本 policy SHA：`c90ab7ff3b0ab63f8e0630a529275fab4a7661cd120a2b564ea88b4a7313dfb5`；01／SYS／CSD 尾碼 `DSR1-DSR2`，39 的 DGS 尾碼仍 `EUT1-DSR1`。這是來源期望值，不是本次重新讀到的雲端證明。

## 4. Claude 的雲端唯讀核對邊界

先用現有、已登入且受允許的 health／capability／狀態讀取入口核對 build、policy、模組能力及必要的單票狀態。需要 Owner 在 Console 執行時，提供單一、可直接複製的唯讀檔案，不要求反覆手打長指令。

- 不讀取或回報私密設定、憑證、Properties 全量、使用者 token 或完整業務資料。
- 不執行 Confirm、Save、Calculation、Import、Retry documents、修復標記、重設快取來源狀態或 Drive 建檔。
- 不可存取雲端時寫 `LIVE_NOT_VERIFIED`，不能以本機測試補成 PASS。
- WRO5 的精確身份：`SH-F2D01718-5`／`FBA15MZFF9K5`；其他票的成功截圖不是它的驗收證據。
- 先前 Owner 忘記更新 `01_` 的載入錯誤已自行釐清，不得無證據重開成新缺陷。

下一份：[Claude 唯讀同步與 B/C 實作指令](CLAUDE_READONLY_SYNC_AND_BC_20261127.md)。
