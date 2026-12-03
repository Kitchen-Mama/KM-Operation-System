# Codex 複核與 Claude 下一輪指令

日期：2026-11-27。角色：Owner 決策，Codex 架構／獨立複核，Claude 實作。

Owner 已要求繼續 S1／S2 與 B/C，Phase 2 Server 暫不實作。先前「先學習，全部待啟動」只保留於 Phase 2；不再阻止本文件明確放行的第一階段窄修。

## 1. 複核範圍與結論

報告來源：`output/claude-bc-20261127/READONLY_RECONCILIATION.md`，基準 `939e6365`。Codex 已讀全文並獨立抽查下列實際程式，不是只根據作者的文字簽收：

| 發現 | 抽查來源 | 結論 |
|---|---|---|
| 匯入空白 model 變 sales_driven | `inventory-replenishment.js` 的 rows.push；`04_marketplace_forecast_import.gs` 既存列更新 | 確認缺陷 |
| 提供 marketplace_sku_id 可命中非原 scope | `04_` existing selection／update | 確認缺少該位置的完整 stored identity 比對，須連同前置流程與直接 API 測試閉環 |
| 單筆更新先寫入後驗 status | `03_master_data_handlers.gs` 更新 allowed fields | 確認可能部分寫入卻拒絕，須先驗證全部欄位 |
| 分頁僅讀第一頁 | `43_api_v1_gap_materialization.gs` gapProcessScopeSlice_ | 確認 size=5000 請求但只消費 env.data.lines，須重現超過 100 SKU 並檢查另外兩入口 |
| 非字串 code.split | `42_api_v1_recommendation_workspace.gs` siteBlocked_ | 確認不安全型別假設；修正須保留完整原因，不掩蓋真異常 |
| 已出貨整張 frozen | `12_shipment_handlers.gs` f1Disp_/f1Ev_ 分支 | 確認六欄補登需要獨立狹窄後端合約，不可直接解鎖 Draft 全欄 |
| ETA writer 缺狀態限制 | `31_shipment_receipt_route_handlers.gs` handleUpdateShipmentEta_ | 抽查確認；S1 必須核對整個函式與所有 caller，再共享限制 |
| Identity 重複 X／原欄位 | `global-logistics-map.js` drawer render | 確認符合 S2 報告，需新增 DOM／瀏覽器測試 |

作者本輪 8 套測試通過是作者證據；Codex 本次沒有重跑，不能把它寫成非作者重新測試 PASS。報告可作實作基礎，但以下設計尚不能直接放行。

## 2. 必須修正的推論

1. **同一商品供給必須守恆，不等於每個畫面算出相同數字。** Site Inventory 的每日 90 天與 OP 月別採購不是同一時間模型；「共用算法」必須共享有 lot／owner／ETA 的供給事實和 policy identity，而非直接拿一個 90 天總量抵掉月別工廠需求。
2. **平台 receiver 可能已吃到 daily allocation。** Q-B1 若又把它當 free remainder 分一次，可能重複計算。要列清 self／platform reserve／unallocated／owned incoming，各自在當日與後續月份如何只計一次；FBA leg UNKNOWN 不能當即時可售。
3. **50 列不是可靠性的證明。** 前端 batch ID 沒有伺服器持久 receipt，就不能靠重讀 existing key 證明「已寫的是原請求、沒有別人修改、可安全續傳」。未知結果重送可能覆蓋資料，不接受這種 resumability 宣稱。
4. **新列拒絕不代表自動核准整檔部分成功。** Q-C1 的「8 成功／2 拒絕」只是作者例子，並非 Owner 對 atomicity 的決策。先描述目前匯入契約，再明確規畫 validate／commit／partial receipt 的真實語意。
5. 報告的 `SUPERSEDED` 有些是「舊候選測試不適用」，不表示原風險已消失。需要把現行等價 invariant 轉成新測試；不能為了分類而刪掉 coverage。
6. 「S1/S2 沒有 coverage」指本次新需求未覆蓋，不是現有 map／Overview suites 完全不存在。既有測試須保留並新增窄修案例。

## 3. 現在可做的實作，逐塊交件

先讀 `CLAUDE.md` 與原交接；Main 維持可發布基準。Claude 在隔離 feature branch／worktree 實作，不直接在 Main 寫 runtime，不使用 Local Server 的 Phase 2 分支承接 B/C。

### S1：六欄物流補登

沿用原交接完整白名單／版本／scope／日期／讀回要求。非終結已出貨狀態可補登；cancelled／received／closed 保持唯讀，實際 enum 先核對。禁止改 Carrier／ETD／數量／ID／倉庫／狀態／文件快照。

先提交短設計：六欄 Save 怎麼與 canonical ETA 共用鎖／驗證、如何避免寫五欄後 ETA 失敗造成假零寫入。不得把兩個彼此獨立 API 串起來就宣稱原子成功；若無法保證，需 truthful partial receipt 與有界恢復設計。未知結果只查結果，不重送。

S1 單獨 commit，交 backend 拒絕／並發／讀回測試及 desktop/mobile UI 證據；庫存、PO、reservation、dispatch、既有文件零副作用。

### S2：Tracking Identity

只留 drawer header X。Identity 顯示 External Shipment ID／Company／Carrier 名稱，維持真實內部 ID 作關聯。其他分組與 ETD／plan-created 日期不刪。新增 DOM／browser assertions 與 1440／390 證據，header close／Esc／焦點恢復正常。

### B 技術缺陷

- 修 B13 全分頁讀取與另外兩個同類入口；固定相同 scope／calculation identity，不能在不同頁重算後拼成不同版本。測 0／100／101／250 SKU、重複頁、缺頁／失敗／版本漂移、inactive、多倉多列。不可悄悄只保存部分結果卻標 scope DONE。
- 修 B15-M1 完整原因與 B15-M2 型別正規化；保留可辨識原錯誤和 scope，不以 catch 後 READY 掩蓋錯誤。
- 不移植舊 B6／B7 引擎，不回退 DAILY_3PL_V1，不把 42_ 新政策擴到 OP 當成小修。

### C 已核准規則

- 修既有 SKU blank model preserve、stored identity、enum／company／site scope 檢核、全部驗證先於寫入、03_/04_ 鎖／重複 identity、明確 SAMPLE guard、UI 與 API 一致。
- 保留已核准 exact-case upload 與既有資料不自動回填。新 hybrid blank 的規則依 Owner 回答，在決策正式記錄前不能自行選定。
- XLSX 及必要 ExcelJS 往返驗證依舊 C 核准範圍執行，保留實際 row／code／field；不要順便改其他匯入入口文案／行為。
- 下游 pricing／FC 缺列復原先交設計與 synthetic case；不在正式 DB 做回填。
- chunk／resume 本輪先做設計，不放行「50 列＋重查 key 即安全」的原方案。可先修現有批次的 validation／identity／鎖，不在同一 patch 偷加新的半完成狀態。

## 4. OP／chunk 的設計交付

OP 設計至少包含：allocation snapshot 的 scope／day／policy／source version、lot ownership、self／platform／remainder 恆等式、ETA 時點、超出 90 天月份、未知 lead time／blocked 時 fallback、跨站只算一次、月末與時區。用數字 fixture 證明不超賣、不重複抵需求，再交 Owner 決策與 Codex 複核。

chunk 設計至少包含：row identity＋payload hash、expected stored version、持久 receipt 的位置與保留、missing／partial／unknown 的回應、跨瀏覽器是否支援、重查結果 API、衝突而非覆寫的案例、GAS 執行時間與鎖時間實測。若需 schema 先提案；50 只能是待量測參數，不是既定安全上限。

目前不把「先設計」當成已核准變更 OP 政策、加 schema 或做 partial commit。

## 5. 安裝與交件

- 主工作區入口現在使用 `Oeration.code-workspace` 的 Main／Sandbox／Local Server 三根；Main 與既有 Sandbox 的實體位置不變。批次搬移因涉及未提交 worktree 被安全審查拒絕，舊 worktree／包尚未搬移；目前仍沿用原絕對路徑。不要執行任何舊搬移腳本。
- 瀏覽器 synthetic tests 可以在被允許的 output 目錄寫截圖／JSON，不因它們寫證據就永遠 NOT_RUN；必須封鎖正式 outbound 寫入。
- 每塊：base/candidate、diff、測試、未測、既有失敗、零寫入或 partial 邊界、精確 GS／bundle 依賴、回復方案。Codex review 通過後才由 Owner 核准 Main 整合。
- `DEPLOYMENT_RELEASE_LOG.md` 可補來源及「deployment UNKNOWN」紀錄，但不能憑來源包存在就偽造已部署日期／UAT。
- 不 push／clasp／操作正式 DB／刪 marker；不讀 private 設定與落後 `66_`；採購端到端仍 OWNER_UAT_NOT_RUN，WRO5 最終狀態仍 LIVE_NOT_VERIFIED。
- B/C 全部驗收後，另做最終 Phase 1 freeze manifest，再同步到 Local Server 作 Phase 2 正式起點。今天的 Local Server 只是 `939e6365` 暫存基準，不能標 Phase 1 全部結案。

## 6. 給 Claude 的短訊息

```text
請先讀 docs/handoffs/CLAUDE_BC_REVIEW_AND_NEXT_20261127.md。
Codex 已接收並抽查唯讀報告。先交 S1 的六欄／ETA 寫入設計，再依序做 S1、S2、B13/B15 及已有 Owner 規則的 C 修復。
OP 政策與 chunk/resume 先設計，不直接照報告的 90 天抵扣或 50 列重讀方案實作。
在隔離 feature branch/worktree 開發；不要改 Main runtime，不用 Local Server 分支開發 B/C。
每塊交測試與精確差異給 Codex 複核；不 push、不部署、不操作正式資料。
```
