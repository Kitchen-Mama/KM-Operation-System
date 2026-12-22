# START-HERE：DB 工程師檢查包 `km-db-candidate-r3`（第一批，只含 DB）

> **候選，未核准不外傳。** 本包是 **`km-db-candidate-r3`**（第 n 輪，2026-12-22；DB 結構與文字基準 = 第 m 輪凍結，run `20261221-095630-35e253`）本機候選。已發布的 `bb88d84a` 是較舊候選。Owner 已要求把限定候選推到 `codex/local-server`（由 Codex 覆核後執行）；上分支不是 Owner 核准，也不是驗收。分享範圍 = 本資料夾的實際內容（`COMBINED-MANIFEST.csv` ＋ `db-structure/PACK-MANIFEST.csv`，清單見 `FILE-LISTS.md`）。
>
> **絕對不要碰 Live。** 不連 Live／Sandbox／UAT、不對任何雲端或 Supabase 專案執行 SQL、不讀機密、不把真資料交給任何 AI。只在自己電腦的拋棄式 PostgreSQL、合成資料、127.0.0.1 上重現。

## 當前基準（先讀這一段）

| 項目 | 值 |
|---|---|
| 候選名稱 | **`km-db-candidate-r3`**（第 n 輪，2026-12-22 建）。取代 r2；r2 的檔案與紀錄保留不改 |
| 本包固定 digest | `COMBINED-MANIFEST.csv` 的 sha256，**由包外提供**（交付訊息／Codex 覆核紀錄）。原因：清單檔不能包含自己的 hash；`COMBINED-VERSION.json` 雖記錄同一個值，但包內的值不能自證，必須用包外的值比對：`node verify-combined.cjs --root . --expect-manifest-sha <包外提供的 64 位 hex>`，結果必須是 `COMBINED VERIFY PASS` |
| 可執行 DB 包 | `db-structure/`：116 檔，PACK-MANIFEST sha256 `6def3ebd4b8cba2957d819442d21b459c5c7d511ee3df18e1a70ca2f71982550`，migration 34 組（0001–0035，0019 空號），digest `139d6f8ae723b301778f0ef2c1841d408abef3c06dc3757497c04614f0161f24`（與 r2 相同） |
| 文字檢查包 | `lf-pack/`：第 m 輪刷新的文字（完整回歸 run `20261221-095630-35e253`，基準見 `lf-pack/BASELINE.md`）；與 r2 的 `lf-pack/` 相同（受控改寫 2 處，見 §8）。驗證時應印 `LF_BASELINE MATCH` |
| 上一版 | r2，COMBINED-MANIFEST `1b7d21c1ebbed9238264e6857922ba3f69b645d283550d09930fa67d82a0f4e6`（已被取代）。r3 的 digest 與 r2 不同，不可沿用 r2 的 digest 或驗證結果 |
| 證據 | 私有出處指標逐項判定（`EVIDENCE-TRIAGE.csv`）：r2 的 47 個 GAP 中，本批需要且已附 7（遮罩副本 4 份在 `shared-evidence/`，其餘是包內原有的相同副本）、不需要 36、需要但不可分享 4（各有負責人與下一步）。GAP 是缺少的出處檔，不是程式錯誤 |
| BC-11／12／21 | 已帶入 lane N2B 的工程結果（BC-11 CANDIDATE_PATCH_VALIDATED_NOT_LANDED、BC-12 CANDIDATE_PATCH_VALIDATED_NOT_LANDED、BC-13 PARTIAL、BC-21 CANDIDATE_PATCH_VALIDATED_NOT_LANDED），見 `BC-ENGINEERING-STATUS.md`；「候選修補已驗證、未落地」不算 PASS，凍結程式仍未實作；工程合成證據不是 Live 行為比較 |

**用途：** 讓工程師（Ace）用程式、SQL 與合成證據判斷「目前可執行的 DB 結構方向是否可繼續本機開發」，回覆「可繼續／修正後繼續／暫停」並寫限定範圍（`ACE-REPLY-FORM.md`）。

**限制：** 不是 DB 驗收、不是真資料搬移、不是上線許可、不是 M1–M4 簽核、不是 GS 移植驗收、不是 Owner 核准。上到 `codex/local-server` 分支也不等於核准或驗收。**本輪 DB 包未讀真資料**：所有 Live 資料欄寫 `UNRUN（未讀真資料）`；這句只限定本包，不代表整個專案從未讀過 Live。

**分開未驗的範圍（各自獨立，不能互相代替）：** 核准型別（0）、真資料（0）、業務鍵與 core 之間的商業 FK（0 條）、RLS／policy（0）、Supabase（未驗）、正式角色（0）。「2,306 個來源欄都有去向」只表示結構上有落點，≠ 移植完成。

**兩種「六欄」不是同一件事：** 來源政策六欄 A-D1..A-D6 全部 OPEN（等 Owner 定來源政策，工具與工程師都不代選）；Owner 的權限六欄（角色、可做動作、公司／站點／倉庫範圍、可改欄位、核准、SoD）在另一份權限回填工作簿，不在本 DB 包，未填一律拒絕。

**入口：** Owner 看 `OWNER-START.md`（白話）與 `owner/` 四份表（UTF-8 BOM，Excel 直接開）；工程師從本檔 §3 閱讀順序開始，回覆用 `ACE-REPLY-FORM.md`／`ACE-REPLY.csv`。

路徑記號（可攜版）：本資料夾的根目錄 = 你解壓後含本檔與 `verify-combined.cjs` 的資料夾。**文字檢查包在 `lf-pack/`**：下文提到的 `BASELINE.md`、`KNOWN-GAPS.md`、`evidence/...` 等檔名一律指 `lf-pack/` 內的同名檔。**可執行 DB 包在 `db-structure/`**。文中出現的 `ROUND/...`、`<LS>/...`、`<MAIN>/...`、`<LF>/...` 是**出處指標**（原作者私有工作區），不在本資料夾；逐項對照見 `EVIDENCE-MAP.csv`（`IN_PACK` = 已附，相對路徑；`GAP` = 缺，標明原因）與 `EVIDENCE-TRIAGE.csv`（為什麼不附、誰負責）。你不需要、也不應猜測或索取這些私有路徑。

## 0. 這個資料夾的元件（不要混為一談）

| 元件 | 位置 | 性質 | 必要檔案 |
|---|---|---|---|
| LF 文字檢查包 | `lf-pack/`（＋本檔） | 只讀文件、CSV、已產生的證據（不可執行） | 22 檔 = `lf-pack/` 21 檔 ＋ 根目錄 `START-HERE.md`（取代原版） |
| 可執行 DB 包 | `db-structure/` | 可在拋棄式 PostgreSQL 重現結構的最小閉包 | 119 檔（`files/` 116 ＋ PACK-MANIFEST.csv／README-zh.md／VERSION.json） |
| Owner 業務核對表 | `owner/` ＋ 根目錄 `OWNER-START.md` | 四份表（UTF-8 BOM CSV），白話入口 | 4 檔 |
| 遮罩證據 | `shared-evidence/` | 本批需要的合成資料工程證據（只遮罩絕對路徑） | 17 檔 |
| 入口、回覆與驗證 | 根目錄 | `verify-combined.cjs`、`run-combined.cjs`、`COMBINED-MANIFEST.csv`、`COMBINED-VERSION.json`、`EVIDENCE-MAP.csv`、`EVIDENCE-TRIAGE.csv`、`FILE-LISTS.md`、`ACE-REPLY-FORM.md`、`ACE-REPLY.csv`、`BC-ENGINEERING-STATUS.md` | 12 檔（含本檔與 `OWNER-START.md`） |

文字包不能執行；DB 包不含說明性證據。合併只靠相對路徑與 hash，沒有私有路徑。

## 1. 目標

請工程師用程式、SQL 與可執行證據判斷：**目前可執行的 DB 結構（34 組 migration、79 表、138 view）方向是否可繼續本機開發**，並逐項列出要先修的問題。結論三選一：可繼續／修正後繼續／暫停，並寫限定範圍。

## 2. 非目標（本批不做、不要求）

- GS 原始碼與完整移植驗收：**另批**。本批不要求先看 GS；必要的來源規則只用已准許的追溯證據說明（例如 `ROUND/LB/DECISIVE-COLUMNS.md〔IN_PACK：`shared-evidence/LB-DECISIVE-COLUMNS.md`〕` 的 file:line）。
- 真資料品質、業務鍵、型別核准、六欄（A-D1..A-D6）選擇：都 OPEN，需 Owner／資料授權，見 `KNOWN-GAPS.md`。
- RLS／Supabase／正式角色／正式登入／Drive／Gmail：未設計或未驗證。
- 部署、writer 切換、刪列合併、匯入真資料：不在任何授權內。

## 3. 閱讀順序

1. `BASELINE.md`：凍結版本（LS HEAD、manifest、run id、工具版本、表頭快照）。先確認你手上的檔案就是這一版。
2. `KNOWN-GAPS.md`：還沒做／沒驗的範圍。**先讀缺口，再看 PASS。**
3. `MIGRATIONS.md` ＋ `MIGRATIONS.csv`：34 組 up／down、sha256、用途；乾淨 DB 升級／降版／再升級指令。
4. `LINEAGE.md`：raw → staging → core 血緣，原值保存在哪裡。
5. `CROSSWALK.csv`：2,306 個來源欄逐欄去向（sheet 欄 → raw → staging → core）。
6. `DICTIONARY.md`（全文 `evidence/SCHEMA-DICTIONARY.md`）與 `ERD.md`：表、欄、約束、工程 FK。
7. `DESIGN-DIFF.md`：可執行結構 vs 歷史 vNext 設計。
8. `DEDUPE.md`：去重候選與反例（未讀真資料，沒有做實際去重）。
9. `TESTS.md`：真 PG 合成測試、首跑失敗、SKIP、UNRUN。
10. `AI-REVIEW.md`：若用 AI 輔助審查，先給它這份。
11. `ENGINEER-REPLY.csv`：空白回覆表，一列一個審查面向。

## 4. 工程師要回答的問題

| # | 問題 | 主要證據 |
|---|---|---|
| Q1 | 34 組 migration 能否在乾淨 PostgreSQL 17 依序升級、全降、再升級且結構相同？哪一組的 down 不可接受？ | `MIGRATIONS.md`、`TESTS.md` P40／P11 |
| Q2 | raw（`raw.source_cell` 逐格原值＋`cell_kind`）→ staging（92 個 `land_<sheet>` text view）→ core／ref（13 個 core 表＋`ref.document_templates` 有來源對應）的分層是否合理？原值與 lineage 保存是否足夠？ | `LINEAGE.md`、`ERD.md` |
| Q3 | 2,306 個來源欄的去向（core 433、ref 30、staging only 1,837、待決 6）有沒有錯配？哪些欄應該先升級到 core？ | `CROSSWALK.csv`、`evidence/ACCEPTANCE.md` |
| Q4 | core 商業欄全是 `text`、PK 是提議值、core 之間 0 條 FK：要補哪些業務鍵／FK／CHECK、需要什麼資料證據？ | `DICTIONARY.md`、`ERD.md`、`KNOWN-GAPS.md` |
| Q5 | 去重只分類不刪除（0006／0013／FC reconcile）：分類規則與 HOLD 設計是否可用？反例是否足夠？ | `DEDUPE.md` |
| Q6 | 交易／冪等／未知結果／權限拒絕（合成）設計是否可繼續？ | `TESTS.md` C 組 |
| Q7 | 0033／0034／0035 規劃 gate（不可信來源、缺格 HELD、NORMALIZE 只做比較）與 LB §7 六項工程預設是否可接受？ | `KNOWN-GAPS.md` G-09、`ROUND/LB/RESULT.md〔IN_PACK：`shared-evidence/LB-RESULT.md`〕` §7、`<MAIN>/outputs/phase2-calc-timing-20261221/MB/RESULT.md〔IN_PACK：`shared-evidence/MB-RESULT.md`〕` |
| Q8 | 權限邊界：0 角色、RLS 0、9 個 staging 函式 EXECUTE 給 PUBLIC。上 Supabase 前最少要做什麼？ | `KNOWN-GAPS.md` G-06／G-07 |
| Q9 | 可執行結構與歷史 vNext 設計的差距中，哪些是缺漏、哪些是刻意不做？ | `DESIGN-DIFF.md` |

每個回答請指到具體檔案＋行號或 `表.欄`，並寫重現方式（`ENGINEER-REPLY.csv`）。

## 5. 怎麼重現（最短路徑，單一入口）

本資料夾 = 文字檢查包（`lf-pack/`，只讀）＋ 可執行 DB 包（`db-structure/`，116 檔，PACK-MANIFEST sha256 `6def3ebd4b8cba2957d819442d21b459c5c7d511ee3df18e1a70ca2f71982550`，migration 34 組，digest `139d6f8ae723b301778f0ef2c1841d408abef3c06dc3757497c04614f0161f24`）＋ Owner 表（`owner/`）＋ 遮罩證據（`shared-evidence/`）。必要檔案清單見 `FILE-LISTS.md`。需要：Node v24.14.0＋PostgreSQL 17.12 binaries（自備、已核准來源；本包不下載）。**不需要** `ROUND`、`LS`、`MAIN` 任何私有路徑。所有指令在本資料夾根目錄執行。

```powershell
# 1. 驗證整個資料夾（缺檔／多檔／hash 漂移／連結／私有內容掃描／證據對照／數字與說法一致），帶包外提供的 r3 digest。必須 COMBINED VERIFY PASS
node verify-combined.cjs --root . --expect-manifest-sha <r3 COMBINED-MANIFEST sha256（包外提供）>
# 2. 列出可跑的 suite（NOT_RUN 項目也會列出，不算 PASS）
node db-structure/files/phase2-local/tools/dbpkg/pack_runner.cjs --suite list
# 3. 依序跑全部 DB suite（一次一套；先驗證、失敗或清理失敗立即停止）。log-dir 必須在本資料夾外；pg-root 路徑須含 pg-test
node run-combined.cjs --pg-bin <abs pgsql/bin> --pg-root <abs .../pg-test> --log-dir <abs 本資料夾外> --expect-manifest-sha <同上>
```

`run-combined.cjs` 先跑同一個 verify，再逐一呼叫 `pack_runner.cjs`（PK1 會自動帶 `--expect-tables 79 --expect-views 138`）。只有 `PACK-RESULT ... status=PASS` 才算 PASS；SKIP／UNRUN 另列、不是 PASS。單獨跑某一套：`node run-combined.cjs ... --suites PK1,P25`。乾淨資料庫的手動升降版指令見 `db-structure/README-zh.md` §4 與 `lf-pack/MIGRATIONS.md`。全量重現（M1）需要完整工作樹，**不在本資料夾**（需要但不可分享，見 `EVIDENCE-TRIAGE.csv`）。

本版預期 `LF_BASELINE MATCH`（`lf-pack/BASELINE.md` 記的 DB 包 sha 與 `db-structure/` 相同）。若印出 `LF_BASELINE STALE`，表示兩者不是同一版：請停止，回報為「暫停」並附輸出。

## 6. 本包的限制

- 所有 PASS 都來自合成資料；**通過不是正確性證明**，也不是業務等價。「0 unmapped」只表示每個來源欄都有去向，不表示已完成業務遷移。
- 表頭快照是 2026-12-17 的凍結快照，本輪沒有重讀 Live 表頭（`BASELINE.md` §3）。
- 本包所有文字由 Claude 產生、尚未經 Codex 覆核；檔案清單與 sha256 見 `COMBINED-MANIFEST.csv`（根目錄、`lf-pack/`、`owner/`、`shared-evidence/`）與 `db-structure/PACK-MANIFEST.csv`；LF 原本的 `SHARE-LIST.csv` 不隨附（由 `COMBINED-MANIFEST.csv` 取代）。
- 文中 `ROUND/...`、`<LS>/...`、`<MAIN>/...` 的引用是**出處指標**（私有工作區）。r3 依 `EVIDENCE-TRIAGE.csv` 逐項判定：本批需要且可分享的已附（遮罩副本在 `shared-evidence/`，或包內原有的相同副本），在 `EVIDENCE-MAP.csv` 標 `IN_PACK`；其餘標 `GAP`＋原因，triage 表寫明「本批不需要」或「需要但不可分享（負責人＋下一步）」。不要自行索取整個 outputs 資料夾。
- LF 的 7 個重產腳本（`<LF>/tools/〔GAP：不在本資料夾〕`）**不在**可攜候選內（它們要讀私有凍結報告）：本資料夾的 CSV／字典／ERD／TESTS 是已產生好的成品，數字以 `verify-combined.cjs` 的 CLAIMS 由證據檔重算驗證。建包工具（第 n 輪 `build-r3.cjs`）也不隨包。

## 7. 數字與說法的唯一口徑（`verify-combined.cjs` 由證據檔重算並比對）

| 說法 | 值 | 狀態 |
|---|---|---|
| 工程 FK（lineage、命令／收據、出貨工程表等） | **82** 條（lineage 14，其他 68） | 已重算（`lf-pack/evidence/KEYS-CONSTRAINTS.csv`） |
| core／ref 之間的**商業** FK | **0** 條 | 已重算；0 不代表關係已核准，只是尚未建立（G-03） |
| 表／view／migration | 79 / 138 / 34 組（0019 空號） | 已測（真 PG，合成資料） |
| 來源欄 | 2,306：core 433、ref 30、staging only 1,837、待決 6 | 已重算（`lf-pack/CROSSWALK.csv`）；「有去向」不是業務等價，也不是移植完成 |
| 歷史 vNext 設計「142 表／3,197 欄」 | **UNKNOWN**：找不到可解析的原檔，不重造數字 | 未驗證（G-17） |
| 核准型別、業務鍵、業務 CHECK、RLS／policy、Supabase、真資料、正式角色 | 皆 **0／未驗證**，各自獨立列在 `lf-pack/KNOWN-GAPS.md`（G-02、G-03、G-04、G-06、G-07、G-08） | 未驗證 |
| 六欄 A-D1..A-D6（來源政策） | 全部 OPEN；不由工程師或工具代選 | 待 Owner |
| Owner 權限六欄 | 不在本包（另一份權限回填工作簿）；與 A-D1..A-D6 無關 | 待 Owner 填；未填一律拒絕 |

## 8. r3 的說明（與 `lf-pack/` 原文、與 r2 的差異；以此為準）

- `lf-pack/` 是第 m 輪刷新的文字（基準見 `lf-pack/BASELINE.md` §0），bytes 與 r2 的 `lf-pack/` 相同；`db-structure/` 是 `COMBINED-VERSION.json` 所列的那一版 DB 包（與 r2 相同）。`verify-combined.cjs` 印 `LF_BASELINE MATCH` 表示兩者是同一版。
- `lf-pack/MIGRATIONS.md` 中的指令路徑（`files/phase2-local/...`）相對於 `db-structure/`（工作目錄 = `db-structure/`）。
- 本版 DB 包的 `pack_runner --suite PK1` 會自動帶 `--expect-tables 79 --expect-views 138`，不再因缺參考數而 SKIP。`lf-pack/TESTS.md` §E-2 的「PK1 經 pack_runner = SKIP」是舊包的歷史實跑紀錄，不是本版；請以你自己的 `run-combined.cjs` 結果為準。
- 文字包有 2 處受控改寫（私有路徑 → 相對路徑、PK1 說明），逐項 before／after sha256 在 `COMBINED-VERSION.json` 的 `lf.patched`；其他 `lf-pack/` 檔與建包輸入的文字包 bytes 相同（輸入 sha256 也記在 `lf.input_sha256`）。
- r3 新增：`OWNER-START.md`、`owner/` 四份表（UTF-8 BOM）、`shared-evidence/`（4 份遮罩副本＋BC 證據 13 份）、`EVIDENCE-TRIAGE.csv`、`ACE-REPLY-FORM.md`／`ACE-REPLY.csv`、`BC-ENGINEERING-STATUS.md`。`verify-combined.cjs` 是 r3 版（多 7 項說法檢查）。
- r3 沒有改 DB 包、migration 或任何測試數字，也沒有在建包時跑 PostgreSQL；r3 的真 PG 紀錄由整合者另外執行、另外記錄，不寫進本檔，避免拼接不同版本的 PASS。

## 9. 工程師回覆

- 結論三選一：**可繼續／修正後繼續／暫停**，並寫限定範圍、你驗證的候選名稱與 digest、具體檔案／表／欄、重現步驟、證據。格式見 `ACE-REPLY-FORM.md`，可直接填 `ACE-REPLY.csv`；逐題細節可另填 `lf-pack/ENGINEER-REPLY.csv`。
- 回報管道：GitHub Issue，標題帶任務 ID 與本包 digest。不要在 Issue、檔案或訊息中貼 token、密碼或真資料。你的 GitHub 存取權**尚未驗證**；若無法開 Issue，把填好的 CSV 交回 Owner。
- 回報不是自動通過：由 Codex 分流、Claude 修正。順序是 Owner 先核對業務，再由你做技術驗收。

## 10. 用 AI 輔助審查

先給 AI `lf-pack/AI-REVIEW.md` 與本檔。不要給 AI 任何真資料或憑證；AI 的結論要回到具體檔案／行號或 `表.欄`，並由你確認。
