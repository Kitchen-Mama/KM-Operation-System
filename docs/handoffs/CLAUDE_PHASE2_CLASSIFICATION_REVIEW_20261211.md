# Claude 下一步：分類證據補強與核心契約收斂

日期：2026-12-11，Asia/Taipei。
狀態：準備工作方向可繼續；不是分類最終核准、資料整併授權或 Server 實作授權。

## 工作範圍

只在既有 Local Server 的 `docs/phase2/preparation/` 更新準備文件；真實資料衍生物只進已確認 git-ignored 的工作目錄。不移動或改寫原始匯出檔、不改 Live/Sandbox/GS、不執行 SQL、不啟動 Server、不提交或 push。
維持既有受限模組清單：不開啟 `00_config`、`66_` 或其他受限檔案；依賴維持 UNKNOWN，不能猜內容。

## 1. 補版本證據，保留舊盤點

- 既有分類以 `2d65be43` 為來源，不刪除該次證據。補查公開原始碼到 `8a3542a51195ceac2a22223d1ad55f351ed25e3a` 的差異，逐項說明哪些盤點需更新。
- 該版本已發布 main，前端 Pages build 與變更資產已由 Codex 核對；這不證明 GS editor、Web App deployment、trigger 或 DB schema 同版。這些證據必須分列，無證據仍 UNKNOWN。
- 公開程式來源可從 `planning-campaign-tracking-20261211/operation-system` 隔離 worktree 的固定 Git 版本唯讀取得；不得用 Local Server 舊 checkout 當目前 Live 原始碼。
- 舊 xlsx 仍為 pre-V10、NON_ATOMIC_REFERENCE。新匯出前可做結構與契約分析，不能據它執行正式去重、整併、轉換或宣稱目前 Live 有相同缺陷。

## 2. 使用分類改成兩個維度

保留 A 使用中／B 未來使用／C 暫時用不到／D 待確認；另加依賴性與證據強度欄位：

- 依賴性：目前流程依賴、未來規格依賴、已替代、未知。
- 證據：實際執行紀錄、Owner 人工維護確認、程式讀寫依賴、文件引用、僅推論、未知；附固定版本／檔案／行號。
- 分別列 reader、writer、畫面／排程入口、空表時的行為、權威資料來源、確認人及待確認原因。
- 有近期 timestamp 不等於已驗證 Live writer；有程式路徑不等於近期實際執行。空表不等於未使用。
- 特別重查 `fc_target_rules`：目前程式明定缺少規則時 target 為 100%，不是 0 或任意未知。引用實際 fallback 與測試；可標為目前使用的選配設定、尚未填值。
- 空白價目資料代表成本未知，不能推成零價或無用表。空白 draft/confirmation 表要 trace 真正寫入入口，證據不足則保留 D。
- `pricing_change_log` 無近期列是稽核證據缺口候選，不是淘汰理由。區分系統寫入、匯入、人工編輯與來源匯出限制；不要直接判定 writer 故障。
- 所有 C／備份表仍只提出保留與退役建議，不得刪除。

## 3. 合併判斷拆成三種，不直接刪欄

- 共用主檔＋FK：只是共用身份，不是把不同實體或交易列合成一列。
- 現況 read model 的衍生欄位：可由 FK 產生，但要核對所有 reader/writer、空值語意及重建規則。
- 不可變歷史快照：交易當時的 condition、Site SKU、法人、匯率、單位、每箱數及價格等，不能被主檔後續異動覆寫。

特別補強 CF-02、CF-13、CF-28：FC／pricing 的現況鏡像與歷史證據分開；shipment warehouse 欄位在單次匯出相同不足以證明永遠可刪。證明不足即改為待確認，保留 staging 與歷史原值。listing condition 既定為固定屬性時，另寫拒絕變更或新建 listing 的契約，不默默移動舊資料。

## 4. 收斂粒度提案，不修改 Live schema

- listing 身份用穩定 ID；Site SKU 只是公司／國家／Marketplace 範圍內標籤，不是全域唯一鍵。
- regular FC：`year + listing_id`；event FC：campaign 與其 SKU line 身份，line 連到 listing，不以名稱或主 SKU 唯一。
- gap：計算 run／as-of + listing + window/tier；event、gap、planning 必須說明是否已切換該粒度，不能把提案寫成已實作。
- New 與 Like New 不合併需求或庫存；主 SKU 僅供產品／實體庫存對應。舊 FC 不複製到兩個 condition。
- 提比較方案：內部庫存單一 balance 模型＋movement ledger，外部 WMS/FBA snapshots 獨立事實表。不同倉庫、公司權屬、condition pool 不因此相加混用。
- 現有專用整新倉可由 warehouse purpose/condition 決定 pool；混合 condition 倉若為未來需求，另提明確鍵設計，不臆測 Live 已支援。
- 3PL/WMS 是否要串接、Amazon account 對公司映射、兩筆 RO 的業務／測試身份等均保留 Owner 決策，不能從名稱猜。

## 5. Confirm Shipment 先做設計驗收，不開始實作

同意把它保留為第一條候選垂直流程。17 張來源表不是 17 張目標表，也不是完整依賴證明。補流程依賴圖、拒絕條件、凍結輸入、數量守恆與狀態轉移表。

- 同一 transaction：檢查 actor/scope、狀態/version、精確 stock pool、PO allocation、idempotency/payload hash，寫 movement/balance/event/audit/receipt/outbox。
- 多 pool 鎖順序需固定；不能只寫「有 lock」就宣稱無競態。角色完整 UI 可後定，但身份、scope 與預設拒絕不可延後。
- outbox 允許至少一次投遞，外部 effect 必須可去重。只有可能已送達但無法確認的 timeout 才是 UNKNOWN；明確未送出或確定失敗須有不同證據與重試規則。
- 合成案例至少涵蓋：並發 Confirm、同 key 同 payload、同 key 異 payload、跨公司／condition 隔離、凍結接收站點不重新分配、rollback、worker 中斷、UNKNOWN reconciliation。
- 所有案例標「已設計、未執行」，不能用設計矩陣當驗收完成。不要使用真實待測出貨或其他真實業務資料當 fixture。

## 6. 交付與停止點

更新 00／05／06／09／11／12／13 中受影響的文字；新增 `14-codex-review-response.md`，逐條列：採納／修正／待 Owner 決策、證據、影響、下一個 gate。
原 232-table SQL 保持 historical draft，本輪不重寫 SQL、不把表數當收斂目標。保留修改前後分類統計與理由，不為了湊 A/B/C 數量硬分類。

新增匯出需求清單：Owner 匯出時間／時區、來源版本證據、檔案 hash、NON_ATOMIC 標記、V10 listing/condition 欄位是否齊全。先確認 raw/work 被 ignore 且未 tracked，再檢查新檔；不公開真實資料值。

完成後停在文件審核。Phase 1 完整驗收、三環境對齊、分類與契約核准都通過後，再由 Owner/Codex 明確授權第一條 Server 流程。缺少新匯出或 Owner 答案時，完成其餘可做的證據與合成案例設計，不自行放寬 gate。
