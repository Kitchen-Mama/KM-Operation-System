# 驗收標準

狀態：DRAFT；以下目標待 Owner 核准，沒有宣稱已達成。

- 乾淨環境可重建 schema／合成 seed，與實作 commit 有對應 migration version。
- 真 DB integration、跨公司拒絕、並發搶同一庫存、stale version、重複 command、DB／worker／Drive 失敗與恢復均需測。
- 純 browser mock 不替代 GAS／雲端實機；作者測試不替代非作者 review；正式 UAT 不從本機推論。
- 同 scope／資料量／日期比較舊新結果；對帳 PK/FK、庫存／預留／PO／數量／金額／時間，不只 row count。
- 讀 API p95 <=500ms、主要資料可用 <=2s、一般 DB transaction <=1s 為初步目標；M0 量測與 Owner 接受後定版，不含外部文件 job。
- staging 驗 OAuth redirect、工廠網路、Drive 權限、worker、備份還原及 alert。RPO/RTO 要有業務決策與實測，DB backup 不等於 Drive backup。
- Live 只有一個 writer；正式切換有 maintenance window、final delta、對帳與回復責任人。Sandbox 可封存退場但不可取消隔離驗收能力。
- 任何人工發版需 Owner 當次核准，分開 Git push／Server deploy／DB migration／GAS 同步；發布後做版本與業務讀回。
