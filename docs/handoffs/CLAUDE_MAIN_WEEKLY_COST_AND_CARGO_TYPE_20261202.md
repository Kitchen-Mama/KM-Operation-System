# Main 更新：Weekly 稅處理快照與報價貨物類型

日期：2026-12-02，Asia/Taipei。這是 Owner 本輪明確要求修復並 push Main 的獨立更新，不是 R14 全包釋出，也不包含 Google 資料或 GS 部署。

## 調查結論

1. Owner 指定的 UK／EU計畫選 `formal_customs`，但最初讀到相關UK／DE報價是 `third_party_customs`，顯示label卻為「正式報關」。匹配以code為準，不能把兩種報關方式當相同。公開交接不收錄正式計畫ID或商業報價明細。
2. 相關報價的 `import_duty_treatment` 已有 `excluded_in_rate`，所以兩張plan空白不等於報價缺稅處理；匹配不到quote會令成本欄空白。
3. Owner已確認這個資料問題並自行修改UK／DE／FR報價。Codex唯讀重查 `carrier_rate_cards` 的AC226:AE259，34列已是 `formal_customs`／`excluded_in_rate`；這項重查不代表已完整核實所有FR報價或歷史資料。Codex沒有寫入Sheet、改狀態、取消／送審／Approve或觸發重算。
4. EU是planning set。現有 `spRcServices15_` 對尚無實際目的國／倉的EU計畫會回 `NOT_PRICED_UNTIL_WAREHOUSE`，不應直接套德國／法國某一倉價格。保留此規則，不新設EU通用價或任選第一張報價。
5. 額外確認真程式缺口：11_的rate-card Save及customs/service Save會保存quote金額，但漏存／漏驗 `import_duty_treatment`。既有其他建立／SKU重計價路徑有保存此欄，解釋為何有些plan有值、有些沒有；blank不是關稅0或包稅的證明。

## 本次修補

- 11_兩條Save路徑同步保存selected card的稅處理，納入read-back驗證與response；沒有可用quote時清除舊值，缺欄在首筆寫入前拒絕。保留lock、版本衝突、Draft-only及PENDING寫入協議。
- Shipping Plan未定價說明分辨：未選service、已選service但無saved quote，以及planning set尚無實際目的國／倉。不假造成本或自動回填歷史plan。
- Carrier Rate Card快速價格維護新增「貨物類型」欄；主列表既有battery欄也用同一顯示。`no_battery`／No batteries顯示「普貨」，已知電池類型顯示「帶電」，blank「未設定」、未知code「未識別」。hover保留原code；新增報價下拉保留原enum value，顯示普貨／帶電與電池細類。
- 此為display grouping，不把lithium／alkaline等原enum合併；matcher、service identity、rate id、報價排序與price-update payload不改。測試確認只更新帶電列價格，不會改到普貨列或送出新的battery_type。
- 不更改計算core、90_ bundle、schema、受限模組或任何Live商業資料；JP預留事件維持暫停。

## Cache／Stamp／部署邊界

| 項目 | 更新 |
| --- | --- |
| SP owner declaration | 原11_ stamp追加 `-DUTY2` |
| 01_／63_ | 只同步SP_BUILD_VERSION_那一列expected，不改其他模組或bundle pins |
| carrier-rate-card.js route token | `carrier-cargo-type-20261202-v1`，在app.js lazy-loader註冊 |
| app.js entry token | `carrier-cargo-type-20261202-v1` |
| shipping-plan.js token | `weekly-quote-duty-20261202-v1` |
| APPS_SCRIPT_SYNC_REQUIRED | `11_shipping_plan_handlers.gs`；`01_router.gs`／`63_api_v1_system_health.gs`的SP stamp expectation需配套 |
| BUNDLE_REBUILD_REQUIRED | NO |
| SCHEMA_CHANGE | NO |

Git push不會同步GAS。未核對目標的雲端source、health及部署身份前，不把本機01_/63_整份覆寫不同候選或Production；應在目標目前版本套用同一SP stamp配套，保留其其他已核准內容。真實GS sync仍需獨立的目標／範圍核准與驗證。

## 測試與證據

- 新snapshot suite在舊source完成harness接線後為4 pass／10 fail；失敗為漏存、stale treatment未清、缺欄照寫、read-back未驗證。修補後原14項全過，另加SP stamp一致性case。
- `weekly-duty-treatment-snapshot.test.cjs`：15/15。真11_/12_/17_與in-memory Sheet；tax authority及fixture battery enum adapter為替身，不是實際國別稅額或native GAS驗證。
- `operations-cost-display.test.cjs`：3/3，含pending原因、split currencies與原有mixed-carton display。
- `carrier-cargo-type-browser.cjs`：舊版cargo欄assertion先red，修補後24項通過；Chrome1440／390、零外連，僅fake DB writer。
- `carrier-rate-maintenance.test.cjs`：18項通過；`carrier-rate-card.test.js`：41項通過。
- `shipping-plan-review-browser.cjs`：153項通過；`sku-natural-order-browser.cjs`：61項通過。
- Tracking unit21、Tracking browser37、PO200 cache3/3通過。只有新app entry的literal cache pin跟著更新，Tracking／PO200／SKU排序行為不改。
- 手機cargo維護畫面已視覺檢查；screenshots在git-ignored `output/carrier-cost-20261202/`。未執行全量sweep、native GAS或正式quote Save／Send。

## Claude 接續整合要求

從Main取得這個更新，不要重做或把舊app token／11_存值邏輯蓋回去。可用本文件所在commit識別這個獨立hotfix，再將Main合入既有integration，不reset工作樹、不重複cherry-pick。

衝突要同時保留：

1. integration的R14/R13計算、readiness、F4、batch／Use／Carry及bundle hash，不用Main舊bundle pins覆蓋。
2. Main的Carrier貨物類型、Weekly快照修補與SP-DUTY2 stamp。
3. 兩邊的app.js lazy-loader修改，並給合併後index app一個新token；request-order.js／inventory-replenishment.js仍用各自正確版本，不回退。

合併後重跑上述targeted suites及R14核心集，literal token只因刻意cache更新才調整。這次Main push不是R14候選、Chat、14欄schema或原生Sandbox已獲批准的證明。

## 後續原生驗收

在對應GS修補部署後，用合法Draft流程重新選取／Save quote，核對plan的稅處理與當次selected card一致，無quote時清空、pending_approval不可直接修改。修改rate-card本身不會自動重新定價所有已送審plan；不可為回填成本擅自Reject／取消／重送Owner的正式計畫。

UK仍需核對tier、weight、battery、destination及稅資料是否完整；EU未知實際國／倉時Cost pending仍合法，實際Shipment指定目的倉後再驗exact quote。這些native步驟尚未執行。

此交接檔隨hotfix提交到Main，供Claude讀取。它不是已透過外部Claude聊天API成功送訊的宣稱。
