# DEDUPE：去重候選與反例（候選，未核准不外傳）

> **沒有讀任何真資料，所以沒有做任何實際去重。** 本頁只說明「分類規則」與「合成測試證明了什麼」。沒有刪列、沒有合併、沒有選存活列；所有非唯一情況都 HOLD 並保留原值。

## 1. 四類分開（不可混為一談）

| 類別 | 定義（原文出處） | 處理 | 測試 |
|---|---|---|---|
| **相同來源**（SAME_SOURCE_DUPLICATE；批內 EXACT_DUPLICATE） | FC：同一來源列，或同一 forecast_id 版本（同 updated_at、同數量）出現在兩個快照 → 只算一次（`<LS>/phase2-local/fc/src/reconcile.ts:28-29`）。DB 批內：同 key、整列 byte 相同 → EXACT_DUPLICATE（`0006_dedupe_promotion.up.sql:2-3`） | FC：計一次；DB：`HELD_EXACT_DUPLICATE`，不升 core、不刪 | D11 34/34；P1 `t03_dedupe_promotion.sql` 32 assertions；P11 `REG C t03` 32 assertions |
| **修訂**（REVISION_REPLACEMENT；跨批 CHANGED_CANDIDATE） | FC：同 forecast_id 在兩個快照、呼叫序與 updated_at 同步嚴格遞增 → 後者取代前者（`reconcile.ts:30-31`）。DB 跨批：同 id 再出現、內容不同、參照乾淨 → CHANGED_CANDIDATE（`0013_import_classification.up.sql:329-330`） | FC：只在可證明時取代，否則 PAUSED；DB：`HELD_FOR_REVIEW`，core 從不被寫；解決規則 OPEN（0013:334） | D11；P11（`CASES reconcile_db_cases.sql` 78 assertions） |
| **可加總**（GENUINELY_ADDITIVE） | 兩列各綁不同 listing id、不同 forecast_id → 不同匯入寫入鍵，分開需求（`reconcile.ts:32-33`）。DB：同 parent＋SKU 的合法多明細「列出、不合併」（0006:6-7） | 只有證明分開才加總；never max／min／first／sum by default | D11；D12 6/6（無自動刪合併、無預設 max／sum） |
| **待審**（INSUFFICIENT_EVIDENCE／SUSPECTED_CONFLICT／KEY_VARIANT_SUSPECTED／CONFLICT／PK_BLANK） | FC：其他全部，例如未綁＋綁定配對數量不同（100＋80）、多於一列、listing 對應不唯一、不同快照（`reconcile.ts:40-41`）。DB 批內：同 key 不同內容、trim／lower 後才相等、主鍵空白（0006:3-5）；跨批：參照不乾淨或 key 不唯一（0013:331-333） | FC：`PAUSED_QUANTITY`；DB：`HELD_*`。**不是 0，也不是取一個** | D11；P1 t03；P11；D21 34/34（「dedupe classes report / hold only, no unique key that swallows history」） |

### Owner FC-A（已決，不再問）

一個需求鍵（year／company／site／SKU／NEW）上，恰好一列舊的未綁定列＋恰好一列綁定到唯一 New listing 的列，同一 FC 快照、十進位數量**完全相等** → 一個需求（100＋100 → 100；100 與 100.000 相等；原文保留）。規則名 `FC_A_UNIQUE_EQUAL_PAIR`（`reconcile.ts:34-39`，權威 `reconcile.ts:51`）。FC-A **不是**去重兩個不同 listing 的許可，也不套用在其他粒度（`reconcile.ts:43`）。

SQL 規劃物件回傳「列」不是「數量」：FC-A 配對在 SQL 是兩列、由 `fc/src/reconcile.ts` 計一次；**不要把這些列加總**（`0032_six_d4_4b_option.up.sql:39`、`:265`）。

## 2. 反例（合成）與它們證明什麼

| 反例 | 期望 | 測試 |
|---|---|---|
| FC-A 配對：未綁定 blank 100 ＋ BOUND New 100.000 | SQL 兩列、無數量欄；TS 計一次 = 100 | P32 S07（35/35、24/24）；P35 G08（33/33、20/20）；P38 SG03（FC-A pair 不變） |
| 未綁定＋綁定數量不同（100＋80） | `FC_A_PAIR_QUANTITY_DIFFERENT` → PAUSED，不取 max／min／sum | D11（`reconcile.ts:249` 的拒絕訊息） |
| 未綁定列對到多個 New listing | `UNBOUND_ROW_LISTING_MATCH_AMBIGUOUS` → PAUSED | D11（`reconcile.ts:236`） |
| listing 未標 BOUND | `FC_A_BOUND_ROW_NOT_MARKED_BOUND` → PAUSED | D11（`reconcile.ts:240`） |
| 主鍵或 po_no 只有空白字元 | 0013 G7 後 → `PK_BLANK`／`HELD_REQUIRED_BLANK`，不升級 | P11 `G7 cross-layer whitespace set`（SQL = ECMAScript trim = row_validate.ts） |
| 同 key 只差大小寫／前後空白 | `KEY_VARIANT_SUSPECTED` → HELD | P1 t03；P11 |
| 跨批同 id 內容改變 | `CHANGED_CANDIDATE` → `HELD_FOR_REVIEW`，core 不動 | P11 |

## 3. 涵蓋範圍（`evidence/DEDUPE-COVERAGE.csv`，P13 同一 run）

| 項目 | 值 |
|---|---:|
| sheet 總數 | 92 |
| 有 core 去重 view（0006 `staging.v_dedupe_<t>`） | 12 |
| 有通用 raw 報告（0013 `v_exact_duplicate_rows`、`v_id_candidate_columns`） | 92 |
| 業務鍵已決定 | **0**（92/92 OPEN） |

12 個 sheet 以外的 80 個 sheet 只有通用報告（完全相同列、id 候選欄），沒有分類到 core 的規則。

## 4. 工程師要看的

- 批內分類用整列 content hash（0006 `audit.km_sha256_hex(ROW(...)::text)`）：欄位順序與 NULL 表示是否穩定？
- 跨批分類依 `raw.import_batch.created_at` 再 `batch_id` 排序（0013:327）：真實匯入時序是否可靠？
- HOLD 的解決流程（accept／reject／merge）OPEN（0013:334），沒有表、沒有角色。
- 真實重複數、業務鍵、是否可合併：**需要真資料授權後另驗**（X1–X6，見 `KNOWN-GAPS.md`）。
