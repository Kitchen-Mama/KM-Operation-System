# Claude 第 p 輪覆核與新指令

## 結論

**需要重新下指令：保留第 p 輪成果，主軸轉為 SKU 模組；不要求重做舊前置，也不延續全量落地／r4／三環境套用。** 本輪只更新任務、Roadmap 與交接文件；沒有 Live 讀寫、PG、Supabase 或部署。

第 p 輪入口位於原工作區 `outputs/phase2-claude-tab-followup-20261222/START-HERE.md`。此私有證據資料夾沒有整包附進可攜手冊；下表清楚分開本輪獨立確認與 Claude 自報，不把可點的摘要當原始證據。

## Codex 本輪確認

| 子項 | 本輪獨立確認 | 處置與限制 |
|---|---|---|
| P1 C2 v3 | 重跑 requested_qty、e_guards、reader_adapter 三套合成測試，62／62 PASS；reader 明示未接線 | 保存到 [FOLLOWUP-C2-V3](web/tasks.html?task=FOLLOWUP-C2-V3)，待出貨／下單切片再審落地；未重跑完整回歸、PG、GS pin 對等或 1,632 矩陣，不升級為正式修復 |
| P2 日期契約 | 以獨立輸出位置重跑合成矩陣 4,769／4,769 PASS；Apps Script 是 Intl 模擬，不是真平台驗收 | [FOLLOWUP-EVENT-DATE](web/tasks.html?task=FOLLOWUP-EVENT-DATE) 保留獨立問題；不採猜 UTC 午夜；實際 Normal Event 尚未修好，也沒在本輪查 Live |
| P3 Tab 補證 | 結構核對 103 列、103 個唯一 BST、對原清單的 ID／tab 名稱 0 不符，11 個 r3 外表 | 103 列不是103表都新補證。BST-096／097 明示本輪未補證，不能當新 SKU 字典已完成；Owner／Ace 欄位不代填 |
| PC C1／C3 | 閱讀計畫與未解界線；本輪未重跑其同步／發布工具 | 不照跑 o／p 舊 apply、不決定全量發布。以目前實際基準重新做限定 SKU 切片 |

P3 所列 logistics_locations（BST-057）、supplier_price_list（BST-088）有程式使用證據仍不等於目前 Live 啟用已驗；保留原分類。11 個 r3 外表的6歷史／5未來是 Claude 建議，不自動採用。當它們不是 SKU 直接依賴時，先不要求 Owner 為了 MVP 審完整批。

重跑紀錄：第一次三套 P1 指令少設 `P1_ADAPTER`，41 項通過、adapter 啟動失敗；補齊原契約所需環境參數後，同三套重跑 62／62 PASS。這是執行設定缺漏，不隱藏也不算候選 Bug。日期矩陣輸出另存，不覆寫 Claude 證據。

## 可直接交給 Claude 的下一輪指令

> 主軸改為 SKU Details／SKU Regional Details 最小模組。依 SKU-MVP-ROADMAP 的 Item／Subitem 執行；保留舊任務與前置證據，每項只設一位執行 Owner，Action Item、來源、驗收及下一位接手明列。
>
> **先做 SKU-COLUMNS：** 重用原規格、BST-096／097 與第 p 輪補證。只盤兩個主檔及能證明的直接依賴。逐欄記原表／欄、業務用途、讀寫者、目標候選、保留／合併映射／停用候選／未知、來源位置、風險與回復方式。分清「Live 停用提案」與「Supabase 最小 schema」，不能直接刪 Live 欄。
>
> **先做可獨立的事件清單草稿：** 逐個 SKU／Regional 事件列現有 handler、動作、欄位與資料範圍、同步及庫存副作用。不猜完整 CRUD；稅務／定價保留既有資料權威。正式 SKU-API-CONTRACT 要等 Ace 範圍與欄位用途確認；沒有決策的 endpoint、型別或角色標待定，不宣稱已可實作。
>
> **環境基準候選：** 從已授權本機證據另附 ENVIRONMENT-BASELINE.md，列Live已知公開基準、舊GS Sandbox、Local Server工作樹／交接分支、新Dev與UAT的角色、已知版本、配對與UNKNOWN。不要先做全面同步或把Sandbox GS整包覆蓋Live版；不能為填基準而連雲端。新Server走Dev→隔離Staging/UAT→逐模組Live路由與writer切換；具體環境由Ace／Codex確認。
>
> **權限沿用，不重問已答政策：** 三家公司規則共用，依站點／倉庫歸屬及人員授權；主檔與 Regional 權限分開。引用完整工作簿與七題已答紀錄。沒有來源的判斷明示建議／待確認；工程 UNKNOWN 由 Codex／Ace 處理，不丟給 Owner 猜程式，不代勾驗收。
>
> **第 p 輪處置：** C2 v3／reader／D-U24 保留作後續出貨／下單候選，本輪不落地、不重建 r4。Normal Event 維持未修狀態，只保留日期契約、驗證設計及未跑項；不要擴查全部日期。P3 只沿用證據，不改原啟用／Owner／Ace 欄；SKU 兩表這輪仍需補證。
>
> **邊界：** 不動三工作樹的 app／GS／凍結 phase2-local／r3，不跑舊套用或同步腳本，不讀受限來源、不繞 guard、不連 Live／Sandbox／UAT／Supabase、不讀真資料、不建立環境、不安裝工具、不 commit／push／部署。只在新的具名 outputs 候選資料夾交文檔、CSV、契約候選與合成檢查；來源舊包不改。
>
> **交付：** 單一 START-HERE、SKU-COLUMNS 字典與相依表、事件→API 草稿、權限來源對照、環境基準候選、合成驗收案例、阻擋／待決清單。每份列實際基準 commit 與檔案／行號、推論標籤、未跑項、對應任務 ID；交 Codex 覆核，不把候選通過當 Owner／Ace 驗收。只有具體資料語意衝突才問 Owner。

## 下一位

Claude → [SKU-COLUMNS](web/tasks.html?task=SKU-COLUMNS)；Ace → [SKU-PLAN-ACE](web/tasks.html?task=SKU-PLAN-ACE)；Owner → [SKU-PERMISSION](web/tasks.html?task=SKU-PERMISSION)與既有 [ONE-C-20](web/tasks.html?task=ONE-C-20)。Codex 在各候選交付後依關卡覆核，不先代簽。
