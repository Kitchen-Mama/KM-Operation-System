# Claude 第 q 輪覆核與下一步

**結論：可沿用盤點，但需修正後再進正式契約。** 本輪只有任務／UX／交接文件修訂，沒有同步應用程式、修改GS、建立後端或資料庫、讀Live資料、部署或Push。

## 覆核發現

| ID | 發現與證據 | 處置 |
|---|---|---|
| CR-Q-01 | Q1/SKU-COLUMNS.md §4B 明列「不納入SKU主檔」四個基準價格欄；§5 同時承認是品牌基準價。既有 SKU_MASTER_AND_REGIONAL_DETAILS_SPEC.md:18,39-46,65 明確 KEEP 三價＋base_currency，SKU_DETAILS_ADD_EDIT_SPEC.md:145 也保留基準價。Q2 C3 卻寫去留待Q1，未做逐列交叉核對 | **需修正。** 三價＋幣別保留在主檔候選；站點售價與稅務不放進主檔，不等於移除品牌基準價。更新字典、schema、API allowlist 與語意測試，不能只跑結構檢查 |
| CR-Q-02 | Owner本輪說明第二組尺寸用於2pcs不同尺寸顯示；Q1 §4A 以「沒有程式寫入」列停用顯示候選 | **需修正。** 保留欄位與顯示，不從未見程式寫入推論無人工／歷史資料用途，也不自行新增編輯授權 |
| CR-Q-03 | Q1／BLOCKERS 把 Running baseline 觸發器再問Owner；既有 SKU_DETAILS_ADD_EDIT_SPEC.md:313-327,414 已定為 lifecycle transition，且非重設現有庫存 | 不重問。當成工程契約一致性核對；Q2-E18 本身標 NOT_BOUND_ON_PAGE，不能把未綁頁面的函式當活躍使用者按鈕 |
| CR-Q-04 | Regional 空白公司在不同來源路徑行為不一；已定政策是由站點／公司關聯判斷，不相信瀏覽器自由指定 | 正式API從權威關聯推導／驗證；無法唯一判斷就拒絕或隔離。舊空白列另列資料品質，不自動補公司或刪列 |
| CR-Q-05 | 第q輪的PM未啟用、主檔僅管理員、Regional非價格欄待定，已被本輪Owner直接答覆補足 | 依 [最新Owner決定](SKU-OWNER-DECISIONS-20261222.md) 更新新候選；PM只授予指定SKU職責，不順帶開放全部功能；不配置Live權限 |
| CR-Q-06 | Q1 與 Q2 尚未逐列對帳；讀取／修改欄、價格來源、同步與版本憑據仍可能各說各話 | 做逐列 join：表欄→事件→API候選→角色／範圍→副作用→案例，未對上列缺口，不以總數完整代替語意正確 |

原規格的依據已於覆核時從允許的 `docs/planning` 文件閱讀；未讀取被拒的 `assets/specs` 路徑或繞 guard。原始 q 候選與工作簿不覆寫；版本差異寫在新候選中。

## 本輪獨立確認與未驗

- Q1 結構檢查實跑：91列、9個相依關係，PASS；9種合成壞列自測全攔下。
- Q2 自我一致性檢查實跑：896 PASS／0 FAIL，原清冊25個固定ID均覆蓋。
- 這些檢查**不證明CR-Q-01的語意正確**。25個業務驗收案例仍未執行，無Live表頭、真資料、PG、Supabase、GS平台或正式頁驗收。
- Q1記錄43／16為12/17表頭快照，不當現在Live欄數；Server MVP仍未建立。
- 無鎖／無版本、client actor、規劃快取失效等先列來源程式的候選工程問題；本輪未在Live重現，不能當已利用漏洞或正式修復。新API契約必須設計相應保護與負向測試。

## 事件ID補充，不改原372列

| q列 | 補充ID | 定位 |
|---|---|---|
| Q2-E01 | ACT-SKU-MVP-MASTER-LOAD | SKU Details 頁載入；唯讀workspace候選，不授予寫入 |
| Q2-E19 | ACT-SKU-MVP-REGIONAL-LOAD | Regional 頁載入；唯讀workspace候選，另驗站點／價格讀取範圍 |
| Q2-E18 | ENG-SKU-LEGACY-LIFECYCLE-UNBOUND | 工程追蹤ID，非活躍互動事件；保持未接線／不對外暴露，不編成已開放API |

只補充新模組清冊命名，不重編原ACT／CTLGRP，也不把工程追蹤ID當新的授權。

## 可直接交給 Claude 的指令

> 第q輪候選保留，請另建新一輪具名outputs資料夾修訂，依本頁CR-Q-01～06及SKU-OWNER-DECISIONS-20261222執行，不重做整套前置。
>
> **Q1修訂：** SKU主檔保留minimum_price／msrp／selling_price／base_currency；與pricing_list站點價、tax_referral_rates稅務分開。item_length_2／item_width_2／item_height_2保留原值與2pcs第二組尺寸顯示，不列停用顯示候選，不新增未核准的編輯／計算用途。Live停用提案與Supabase schema仍分欄，沒有新的Live刪欄授權。
>
> **Q2修訂：** 新增Owner來源：SKU Details由PM維護；Regional新增與識別欄由營運專員／採購／船務／管理員；Regional合規由PM／管理員。PM在這些指定職責不再列「未啟用所以拒絕」，但身份綁定與API授權仍待技術實作。管理員特權另按既有政策，不開放未明列角色／批次匯入／刪除。舊工作簿保留，交新版工作簿修訂候選或逐格diff；O/P驗收不代填。
>
> **既定規則：** 正式Regional公司從站點權威推導／驗證，空白或不明就拒絕／隔離；不要再問Owner是否可任意空白。Running baseline沿用lifecycle transition的冪等ensure，不重設既有庫存；未接線舊函式列工程一致性問題，不重問觸發器。參照本頁的三個補充ID，保留原25個固定ID與372列不變。
>
> **做Q1／Q2逐列交叉核對：** 表欄→事件→候選API→角色／範圍→同步／庫存副作用→案例。補反例：品牌基準價不丟失、第二組尺寸可顯示、PM主檔維護、Regional識別與合規欄分權、client actor／company不可冒用、舊版本拒絕、同步收據與快取失效。只有規格／檢查器就標NOT_RUN，不冒稱API驗收。
>
> **前端與環境：** 整理共同HTML／CSS／JS基準、環境設定、Dev新API接線三類清單，交SKU-FRONTEND-BASELINE。新Server的獨立SKU模組擬在Local Server工作樹開發，保留phase2-local凍結碼；不要求Live／Sandbox／Dev全部JS完全相同。先列計畫，不實際複製、同步或建立環境。無法證明的雲端部署與Sandbox配對保留UNKNOWN。
>
> **界線不變：** 只在新的候選outputs寫文件、CSV、diff及離線合成檢查；不動三工作樹app／GS／手冊／phase2-local／r3／舊包，不跑舊apply或sync，不連Live／Sandbox／UAT／Supabase、不讀真資料、不安裝工具、不commit／push／部署。不繞guard。
>
> **交付：** 單一START-HERE、修訂字典／相依表、Q1-Q2交叉表、事件與權限diff、工作簿候選或逐格diff、共用前端／Dev差異基準候選、合成測試與未跑／阻擋清單。每份標來源commit、檔案行號、對應任務、推論與下一位Owner。正式API契約仍等Ace五題；無須等待所有七大項補完才做這批修訂。

## 任務處置

[SKU-COLUMNS](web/tasks.html?task=SKU-COLUMNS) 維持修訂中，不標完成；[SKU-COLUMNS-REVIEW](web/tasks.html?task=SKU-COLUMNS-REVIEW) 尚未通過；[SKU-PERMISSION](web/tasks.html?task=SKU-PERMISSION) 新答覆已記錄但未逐格驗收；[SKU-PLAN-ACE](web/tasks.html?task=SKU-PLAN-ACE) 仍等技術範圍與環境決策。

舊全面同步任務轉前置參考，不刪個人紀錄、不當完成。[SKU-FRONTEND-BASELINE](web/tasks.html?task=SKU-FRONTEND-BASELINE) 是具名共用前端／Dev差異核對，不是另一個全面同步工程。
