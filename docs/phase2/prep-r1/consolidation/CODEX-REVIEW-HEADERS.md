# 新PO表頭評估覆核

5c57f81f / 32183f4d，86成員相符；新表頭評估隔離30/30，guard0。原45/21不能直接採用，九舊表現在均不刪；未重跑所有r6/歷史套件，不冒稱全設計通過。

Owner新答：purchase_order_no專指工廠號碼，不另增po_no；實收形成工廠庫存後進既有分配；不同批次/月不同PO。不可維持舊推薦的收貨先永久拆站，也不再問13/7。所有舊號碼保留語意對照。

另有試轉金額非有限/負數仍OK兩項離線邊界缺口，非已證實Live缺陷；部分作廢不能僅靠closure_reason承接。

下一步：[B兩張依序單目標卡](../../coordination-r3/CLAUDE-B.md)；[Owner原文](../../coordination-r3/OWNER-DECISIONS.md)；[完整覆核](../../coordination-r3/REVIEW-AND-NEXT.md)。新任務待開始，不改原Spec或r6，不簽驗收，不push/SQL/Live。
