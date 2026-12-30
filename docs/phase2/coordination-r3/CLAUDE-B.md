# B：PO表頭評估後續，兩張依序單目標卡

先讀Local Server/docs/phase2/GOALS-AND-OWNERSHIP.md及本層REVIEW-AND-NEXT.md。工作樹仍consolidation、claude/p2-db-prep-r1；先驗5c57f81f012538a4aceebe9cb5e4ff6b2fbc7b20與MANIFEST32183f4df873613d20e86644433ae8548b9fd91d663b337326402ceb51653525。不改寫r6、舊封存或Owner原表頭。

只寫本房docs/phase2/prep-r1/consolidation/**及room-b.js。具名唯讀本層inputs/SOURCE-INDEX.json、inputs/B的8個固定程式；都是靜態歷史來源，不是Live資料。不得讀其他工作樹、執行GS、SQL或外發通知。輸入副本可保存本房sources並記雜湊。

## B1：試轉金額輸入驗證

單一目標：修正表頭評估trial/owner-header.cjs的money邊界，不改既有r6產品規則。Codex新探針在Local Server/outputs/phase2-abc-r3-codex-review-1/NEW-PROBES.json；Infinity與-1會回OK。加正常/零/未知/非有限值/負數/字串/溢位案例；空白仍未知、0仍0。非有限金額不得OK，負數沒有明確折讓流程就待處理，不發明折讓業務。原30項保留，期望變更逐筆說明；先過此卡再下一卡。

## B2：工廠收貨與各站需求的資料邊界

最新OWNER-DECISIONS.md已答三題，優先於下方原先待答情境：purchase_order_no專指工廠號碼，不另加po_no；收貨形成工廠庫存後走既有分配邏輯，不先永久拆站；不同批次/月份為不同PO。你需依此提出修正版，不重問、不照舊推薦收貨一站一行。兩案原文件保持歷史；另交新候選及完整表頭/逐欄Spec，是否正式採用仍待Codex/Owner。

單一目標：用新固定來源補足兩案的功能承接與後續選型依據，不採用任一新表頭。

1. 明確拆開「採購當時各站需求/核准數」「工廠實際收貨」「每日按FC重算的展示配給」。不能拿每日配給改寫歷史PO需求或已收量，不能只為維持3張表就推薦收貨先拆站。
2. 用相同合成資料驗證修正版：一SKU兩站需求但收貨進共用工廠池、跨公司、部分收貨後改量、分批出貨、不同月份/批次拆不同PO、重分配與歷史查詢。不默套13/7，不因少一張表丟來源明細；歷史跨月PO列待人工，不自動拆已核准單。Owner問題集中給Codex，已答的不重問。
3. 用inputs/B逐一補已知計算工作/防重/發布、PO文件、AI供給讀者等來源。沒表頭/真資料/開關現值的E缺口保留，不由程式預設猜現場值。主檔買方/工廠倉所屬/明細需求公司分開，不硬填ResTW。
4. closure_reason不足以單獨承接已與工廠確認的部分作廢：列明哪行幾件、證據、權限、版本與對供給/結案的影響還缺哪個契約；無來源先拒絕，不自行加欄/事件。不把未收到與已收未出兩種餘量混用。
5. 修正下一份評估中「最少補這些就夠」的語氣：這是已辨識缺口，不是所有功能已驗收。舊九張表現在均不刪，歷史及技術工作另列。

## 交付

先交B1修訂及測試，再交PO-RECEIPT-BOUNDARY.md/CSV、修正版完整表頭/逐欄Spec與來源影響清單。purchase_order_no新語義與舊號碼必須有對照；主檔月份/批次能否讓日期回主檔，要依唯一粒度查證，不為精簡再丟需求來源。新候選另存，不覆蓋舊DB-FIELD-SPEC或r6模型。每卡節點更新本房簡報，review不簽最終，只本機commit，無push/merge/SQL/部署。
