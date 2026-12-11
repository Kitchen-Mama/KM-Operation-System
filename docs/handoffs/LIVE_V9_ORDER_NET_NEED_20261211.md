# Live V9：Order Planning 淨需求

日期：2026-12-11，Asia/Taipei。Source/local tested；未部署、未執行正式重新計算、未代 Owner 下單。以 V8 commit 24d144da 為基準；本輪不授權 push/deploy。

## Root Cause

1. 42_ 以 T1 第一日作 scalar Qualified Incoming 截止日，再錯用同一組供給作完整 T1-T4 monthly projection。T1 月中及之後月份的已知到貨全被漏掉，而非在 ETA 以後抵扣。
2. 歷史匯入 IMPORT_HISTORICAL / DISPLAY_ONLY 在途已顯示於 Site Inventory，但舊 Order Planning 沒有啟用同樣的唯讀候選，兩個面板的供給口徑不一致。依 Owner 2026-12-11 本次庫存抵扣要求，只在平台採購投影啟用此供給；不改通用候選的預設，也不改匯入、庫存／收貨／預留與 physical pool。
3. 頂層 Site Inventory 是即時 opening + 未收貨在途總量；建議是已存的、有日期門檻及本月消耗的投影，不能不看 as-of 就直接拿兩者相減。工廠頂層現況也不等於前次 run 的已分配量。

## Fix

- 月度供給用既有 KMQI 身分／狀態／lineage／剩量檢查資格至 T4 結束；逐筆保留 ETA，KMTPP 按原日期消耗，不提前到貨。
- 平台 Order Planning 唯讀納入已完成匯入的 DISPLAY_ONLY 歷史在途剩量；PENDING、已收貨、取消、別公司／別站點仍排除或依原規則阻擋。
- 本月剩餘需求仍先消耗供給；海外倉／工廠資格、跨公司 donor 保護、FIFO、整箱 batch/use/carry 不變。
- 不加入 Amazon inbound 聚合值，避免與 shipment line 重複；同 lineage 重複列只計一次。
- 42_ build suffix 為 OPMONTHLY1；01/63 同步 pin；policy action/read allowlist 不擴大。90_ 無內容變更，不需 rebuild。

本修正針對 Order Planning monthly 與其派生 gap／draft，不把所有庫存欄位都改成可用供給，也不把 missing/unknown 一律設0。既有 SHIP-OPEN 的「不影響 procurement」限制，僅由本次具名平台唯讀投影取代；physical／交易寫入限制仍保留。

## 對帳示例

使用 Owner 提供的 DB 匯出，先固定舊計算日 2026-12-09 與舊 run 已分配工廠量574，隔離本輪改動，不冒充最新 Live 全站重算。

- T1-T3 demand：9,813 / 8,600 / 12,670，含活動。
- Opening：3,446；歷史在途12月到貨7,400；原生出貨1月到貨1,200 + 2,000。
- 本月剩餘需求10,645，先耗用12月底前供給後，201留給T1。
- 舊 batch：9,240 / 8,600 / 12,680，總30,520。
- 修正後同輸入：9,040 / 5,400 / 12,680，總27,120；carry12，逐項守恆。

這不是最新建議量承諾：正式重算須更新計算日、庫存、預留及所有 competing sites 的 factory allocation；不能把今日主表工廠數字全給這個站。若仍有 donor/ETA/identity 問題，保持具名拒絕／unknown，不以供給總和硬減。

## 安裝與驗收

必須先發布本輪前端 production-config/guard/index（依 repo 治理由 Owner push），再更新 GS；避免舊 client 不認新 policy。新前端可保留對 exact V8 的既有相同 allowlist 相容，不代表 V8 已具備新計算。

已完整更新 V8：本次只換 01 / 42 / 63 三個 GS。未完整安裝 V8：使用本包13個 GS，同 V8 全套名單。97 為診斷；90 原樣包入，不重建。

更新原有 Web App deployment 的版本；僅儲存 editor 不是更新部署。核對 health/policy/module stamps、42_ OPMONTHLY1，再刷新頁面，在 Order Planning 執行 Recalculate All Sites 並等 job 完成。查看新的 calculated_at/run，再核對 T1-T3。不要以舊 materialized READY row 代替新計算驗收。

不重新 Confirm、Send PO、清除排程 marker、重新安裝 trigger 或手改實體庫存。WI54610026 仍留給 Owner。

APPS_SCRIPT_SYNC_REQUIRED: 01_router.gs, 42_api_v1_recommendation_workspace.gs, 63_api_v1_system_health.gs

BUNDLE_REBUILD_REQUIRED: false

DB_SCHEMA_CHANGE_REQUIRED: false

## 測試

- 新增 order-planning-monthly-incoming-20261211.test.cjs：14案例；修正前第一個日期情境已重現失敗，修正後通過。
- 相關 time-phased projection、surplus／preallocated reallocation、self-fulfilled opening、Order Planning AI、本次整新及 materialized lifecycle suites 通過。
- 四個歷史套件在未修改 V8 同樣失敗：order-planning-supply-allocation-f1-4b-fm5r2b（舊 allocation fixture）、order-planning-monthly-projection-consumer-f1-4b-fm3d（9舊UI斷言）、gap-materialization-f1-4b-fm5（2舊 source scan）、factory-contention-prepass-f1-4b-fm7r2gb（舊 policy fixture）；未削弱斷言，不宣稱全 repo green。
- 擴大檢查再確認四個基準既有失敗：po-main-core-materialization／po-main-core-bundle 的舊 build suffix 斷言、factory-source-grain-reallocation-f1-7n-fa-3b3b、factory-reallocation-persistence-transport-f1-7n-fa-3b4-r1；在未修改 V8 重跑取得相同失敗。合計8個歷史 suite 未通過，不能稱完整回歸已全綠。
- po-main-core-engine、po-main-core-gs、po-main-frontend-order-planning、po-main-rollout-policy、shipment-progress-20261210、live-po-progress-fc-zero-20261210 另行通過；V8 精確相容與錯誤 DB／module／write guard 負向案例通過。
- 未進行 Live 重算或雲端端到端驗收；本包不能視為 Phase 1 驗收已完成。
