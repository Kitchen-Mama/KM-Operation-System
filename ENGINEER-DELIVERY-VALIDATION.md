# Ace 會後 Summary：改採 SKU 模組 MVP

## v29 本輪本機修訂

- Roadmap所選階段同步限制Item／Subitem進度、角色數量、提醒與Item導覽。R1為3個Subitem／1個Item，R2為6個／3個；切回全工作區才顯示總數80。範圍內完成不等於整個跨階段Item驗收。
- 舊全面同步／整包套用／v27改造／r3舊審查轉前置參考；保留ID、個人筆記、原勾選與歷史阻擋，不把轉參考當完成，也不再以三環境全等阻擋SKU。新增SKU-FRONTEND-BASELINE核對共用HTML／CSS／JS基準及Dev例外，不實際套用應用程式。
- [Owner最新決定](docs/system-handbook/SKU-OWNER-DECISIONS-20261222.md)：PM維護SKU Details；Regional識別欄沿用四角色、合規由PM／管理員；第二組尺寸保留欄位與顯示，不新增未核准用途／權限。舊xlsx未覆寫、未代簽或配置Live RBAC，下一版工作簿由Claude交修訂候選。
- [q輪覆核與新指令](docs/system-handbook/CLAUDE-Q-REVIEW-AND-NEXT.md)：Q1結構及9種自測、Q2 896項一致性檢查重跑通過，但品牌基準價四欄的schema排除與既有規格相反，需退修；第二組尺寸、PM政策與Q1／Q2逐列對帳同步修訂。不把結構通過當業務／API驗收。
- 可攜候選120／120單元測試、20／20重點瀏覽器測試通過（1440／390／320）；344個payload、1037個本機連結、分享／連結掃描0問題；r3驗證PASS、LF_BASELINE MATCH。包含範圍統計、參考任務防誤完成、deep-link、備份失敗與v27/v28遷移保留測試；未跑全手冊瀏覽器、PG、Supabase或Live驗收。
- 前測曾因硬寫v28／79項與舊同步文案的斷言失敗，已改為驗證新範圍與參考語意；可攜初檢也攔下來源版政策文件的相對連結，已改為包內落點。原始q候選、工作簿與個人紀錄均未因此覆寫。
- 本輪不改Live／Sandbox／應用程式GS、不建立Server／DB，不讀真資料、不部署、不Push。原基準與凍結386檔未改；新Server擬在Local Server工作樹的獨立SKU模組打造，不改凍結phase2-local。

以下v28及更早內容為歷史版本；最新指令以前述v29入口為準。

**後續任務介面已整理為 v28 本機候選：** [八階段 Roadmap](docs/system-handbook/SKU-MVP-ROADMAP.md)／[Claude 第 p 輪覆核與新指令](docs/system-handbook/CLAUDE-P-REVIEW-AND-NEXT.md)。保留原65項，新增12個SKU單向任務及2個獨立追蹤。新規劃用SKU-PLAN-ACE；下方ONE-J-01與r3證據按原歷史範圍閱讀。

本輪補明Dev→Staging/UAT→Live逐模組切換，不以三環境全面全等當前置；舊GS Sandbox須先驗證配對才能作新模組UAT。Live穩定維護，沒有部署、真資料或writer切換授權。任務來源副本與Local Server文件已更新；本輪未Push。

可攜候選驗證：117／117手冊單元測試、19／19 Roadmap／deep-link／舊版刷新瀏覽器測試通過（1440／390／320）；342個payload、987個本機連結、分享掃描0問題；r3驗證與LF_BASELINE MATCH不變。新版手冊manifest：`58dd9559a1689a2abb7ff1f77ad15db843308b7376f0d31467382cef5a99af42`。未跑全手冊瀏覽器回歸、PG、Supabase或Live驗收。

修正了備份／工作區寫入失敗時舊任務被新主線篩選隱藏的問題；原資料保持不變並仍可查看。測試初次亦有兩處locator未限定button的錯誤，修正後重跑。第p輪獨立子集重跑與首次缺少P1_ADAPTER的設定失敗見覆核文件，不隱藏未跑或失敗前測。

## meeting-summary

**目前可供 Ace 討論範圍與技術設計，尚不是 Supabase 移植完成或上線驗收。** 本次只更新交接文件；保留既有前置成果，不重做 r3、不改 Live DB、不建立 Supabase 專案、不部署。

本輪方向：**欄位精簡盤點 → SKU Details／SKU Regional Details 小模組 → 事件對應 API → 隔離測試與回報 → 業務驗收 → 再擴充出貨／下單。** 不再以全系統一次轉換或全量審完為 SKU MVP 的前提。欄位／權限盤點可並行，但寫入 API 啟用前須完成該動作的權限確認。

### 目前保留什麼

| 成果 | 現況與入口 | 不代表什麼 |
|---|---|---|
| DB 候選 r3 | [結構與重現入口](docs/system-handbook/db-review/START-HERE.md)，固定 digest `ce741bf2853baa4682fd4ddff931a6306fcaa95d61bbe0d2301e75818a8b56b5`；既有結構、對照、合成測試可重用 | 不是已完成 Live 資料搬遷；不是 SKU 模組已在 Supabase 運作 |
| DB tab 盤點 | [103-tab 清單](docs/system-handbook/DB-TAB-REVIEW.md)／[CSV](docs/system-handbook/DB-TABS.csv)；r3 有 92 tabs／2,306 欄對照 | 舊分類、隱藏狀態、程式引用皆不是目前啟用證明 |
| 互動事件與角色草稿 | [權限說明](docs/system-handbook/PERMISSIONS-REVIEW.md)／[完整工作簿](docs/system-handbook/attachments/permissions-expanded.xlsx)；372 個固定 ID，含 150 業務動作、222 工程控制組；七題業務答覆已記錄 | 整理填入不等於 Owner 已逐格驗收，也不等於 Live RBAC 已實作；工程待查不是獨立授權 |
| 任務與回報 | 沿用 `ONE-J-01`（Ace 技術回報）、`ONE-C-20`（Owner 權限確認）；[逐步入口](docs/system-handbook/ACE-HANDOFF.md#one-j-01) | 不刪改既有任務 ID、不代簽完成；本機備註不會自動跨電腦同步 |
| GS／Server 前置 | [GS 盤點與下一切片](docs/system-handbook/gs-review/GS-REVIEW-START.md)，既有 TS／SQL 與測試作參考 | GS 377 項清冊不是 377 個已可用 API；全量移植未完成 |

**既有全系統狀態仍是 READY NO、M1–M4 UNRUN。** 這些是原候選包狀態，不拿來宣告新的 SKU MVP 已完成，也不要求先做完整個舊範圍才開始模組設計。

### 待辦 1：Live DB 欄位精簡化

先做「保留／合併映射／停用候選／待確認」清單，記錄欄位用途、讀寫者、相依 API、替代來源及回復方式。**Live 欄位停用與 Supabase 目標 schema 精簡是兩件事**：先設計 SKU 目標最小欄位集，不直接刪除或改名 Live 表頭；沒引用不能直接推論沒在用。

本輪優先核對 [DB-TABS.csv](docs/system-handbook/DB-TABS.csv) 的 `BST-096 sku_details`、`BST-097 sku_regional_details` 及其直接依賴。舊 P1／P2／P3 是全系統優先序，不是移植階段；**不用先逐欄審完 61 個 P1**。其他表暫只確認是否阻擋此模組；P3 不做逐欄深驗，仍不得逕行刪除。

舊盤點中 `sku_details` 有 43 欄對照且部分狀態待決；`sku_regional_details` 有 16 欄、仍為 `STAGING_ONLY_NOT_PORTED`。這是候選映射數，**不是本次查過 Live 的欄位數**；不能把 staging 落點當完整 typed domain model。

### 待辦 2：SKU 模組 Supabase／API MVP

建議先做**模組化單體後端**，把 SKU domain、API 契約與資料存取分開；不需現在拆成多個獨立部署的微服務。沿用現有 TypeScript／Node.js 候選經驗較省轉換成本，但框架、版本與啟動方式由 Ace 先確認，再交 Claude 實作候選、Codex 覆核。

| 首輪範圍 | Ace 需先確認的邊界 |
|---|---|
| SKU 主檔、Regional 主檔的查詢與最小新增／編輯動作 | 先列明哪些事件進首輪，逐項對應 API、輸入／輸出、必填、錯誤、權限與測試；不將所有按鈕直接變成無限制 CRUD |
| SKU identity 與 Regional 業務鍵 | 依既有規格確認 `sku`、`sku + company + country + marketplace` 的唯一性、FK、正規化與衝突規則；不能只沿用全部 text 欄 |
| 公司／站點／倉庫範圍 | 三家公司共用規則，依已建置的站點／倉庫歸屬與人員授權判斷，不複製三套角色、不硬寫某公司例外；共用 SKU 主檔與 Regional 範圍權限分開 |
| Marketplace SKU identity 同步 | `site_sku`／`marketplace_product_id` 與 `marketplace_skus` 有既有同步契約；選擇本輪實作 adapter，或先拒絕涉及同步的編輯並明列未驗項，不能靜默漏寫 |
| 稅務、定價與庫存副作用 | `tax_referral_rates`、`pricing_list` 不併入 SKU 主檔；生命週期轉入 Running 與庫存 baseline、Marketplace 新增與海外倉 context 需核對實際 handler。未支援動作先禁用，不假裝兩表完全無相依 |
| 測試與資料來源 | 先合成資料及隔離 DB；真資料抽樣另確認範圍、授權、遮罩與匯入方式。Live 仍維持既有 writer，不雙寫、不切換 |

直接規格：[主檔與 Regional 資料權威](docs/planning/SKU_MASTER_AND_REGIONAL_DETAILS_SPEC.md)、[SKU Add/Edit](docs/planning/SKU_DETAILS_ADD_EDIT_SPEC.md)、[Regional UI 與欄位](docs/planning/SKU_REGIONAL_DETAILS_UI_UX_SPEC.md)、[庫存關聯](docs/planning/INVENTORY_TABLE_MAPPING_SPEC.md)。規格含歷史修訂與 spec-only 段落，需對照實際 handler，不把文字當已實作證據。

API 最小驗收須涵蓋：查詢、允許的新增／修改、重複鍵、缺欄／非法值、越權／跨站點、未帶欄位保持原值、衝突／重送處理、已選同步契約及無意外庫存／定價寫入。伺服器執行授權與欄位 allowlist；瀏覽器不得持有 Supabase 管理金鑰。刪除、批次匯入、出貨、下單、AI 計算先不納入，除非另開明確子任務。

### 待辦 3：互動事件角色確認

沿用現有 [工作簿](docs/system-handbook/attachments/permissions-expanded.xlsx)，不重填整份。Owner 核對來源與接受／修正；Ace 優先核對 SKU 模組涉及的動作、可改欄位與實際 API gate；其他工程控制組留作後續模組資料。Marketplace SKU 維護的答覆不等於所有 Regional 欄位或共用 SKU 主檔都開放。

### 單向任務與分工

以下是本輪規劃子項，**不是已建新任務卡或已完成狀態**。沿用 Item／Subitem、每項一位執行 Owner；協助者不取代驗收者。

| 順序／子項 | 唯一執行 Owner | Action Item／交付物 | 狀態與下一關 |
|---|---|---|---|
| 1. MVP 邊界與環境決策 | Ace | 確認本摘要五項技術問題、API 動作清單、兩表依賴與環境 | 待 Ace 回覆；回到 `ONE-J-01` |
| 2. 欄位／事件／schema 候選 | Claude | 重用現有對照與規格，產出最小欄位字典、去留理由、型別／鍵、事件→API 契約、測試案例；來源與推論分開 | 待第 1 項；先文件候選，不刪 Live 欄 |
| 3. 候選獨立覆核 | Codex | 查來源、跨模組副作用、權限及可重現性，列可落地項／阻擋項 | 待第 2 項；不擅自擴成全量移植 |
| 4. 業務規則與權限核對 | 我（Owner） | 確認欄位去留、業務意義、首輪事件與角色；只回答尚未有來源的問題 | 可先核對現有工作簿；未核准不可當已授權 |
| 5. SKU MVP 實作候選 | Claude | 依已核准契約做獨立 migration、最小 API、合成 fixtures 與測試，不改凍結 r3 | 待 1–4 的相關範圍確認與環境授權 |
| 6. 整合覆核與交付 | Codex | 獨立測試、固定版本、清楚啟動／回復／驗收步驟，依授權發布交接分支 | 待第 5 項；失敗不標 PASS |
| 7. 工程驗收與回報 | Ace | 核對 SKU DB、API、權限與相依契約，回報可繼續／修正後繼續／暫停及證據 | 待第 6 項；不是驗收全系統 |
| 8. 業務功能驗收 | 我（Owner） | 確認 SKU 頁操作結果及資料意義，決定是否擴充下一模組 | 待第 7 項；不等於同意 Live 切換 |

### Ace 現在先回答五題

1. 同意兩個 SKU 主檔作第一個模組？首輪允許哪些查詢／新增／修改，哪些依賴操作先禁用？
2. 兩表的最小欄位、型別、業務鍵與跨表約束，哪些可從既有規格採用、哪些需補證據？
3. MVP 採本機 Supabase CLI／Docker 相容環境，還是獨立雲端測試專案？由誰提供與管理環境／權限？本輪尚未建立或連線。
4. 是否沿用 TypeScript／Node.js；API framework、版本、驗證與一鍵啟動方式如何固定？
5. 新 SKU 事件 API 的角色／欄位權限與同步、庫存副作用邊界，是否足以開始文件候選？還缺哪些具體資訊？

### 回覆位置

沿用 `ONE-J-01`，這次請標 **`REVIEW_SCOPE: SKU-MVP-PLAN`**，不要填成 DB r3 全量 PASS。可[直接開本輪 Issue 草稿](https://github.com/Kitchen-Mama/KM-Operation-System/issues/new?title=%5BKM-ACE%5D%5BONE-J-01%5D%5BSKU-MVP-PLAN%5D%20Scope%20review&body=TASK%3AONE-J-01%0AREVIEW_SCOPE%3ASKU-MVP-PLAN%0ACHECKED_COMMIT%3A%20%28git%20rev-parse%20HEAD%29%0ARESULT%3A%20CONTINUE%20%2F%20FIX_THEN_CONTINUE%20%2F%20PAUSE%0A%0ASCOPE_AND_EVENTS%3A%0ASCHEMA_AND_KEYS%3A%0AENVIRONMENT_AND_DOCKER%3A%0ASERVER_AND_API%3A%0APERMISSIONS_AND_DEPENDENCIES%3A%0ABLOCKERS_AND_NEXT_OWNER%3A%0ANOT_RUN%3A%0A%0ANo%20Live%20data%2C%20credentials%20or%20deployment%20approval.)，填實際 commit、上述五題、阻擋與下一位 Owner，再手動送出。沒有 GitHub 權限時，把同樣內容交 Owner 代轉；不提供 Token，不上傳真資料。[查看本任務回報](https://github.com/Kitchen-Mama/KM-Operation-System/issues?q=is%3Aissue%20%22TASK%3AONE-J-01%22)。

### Docker 白話說明

Docker 是把程式、執行環境及相依服務包成可重現容器的工具，**不是後端語言，也不是資料庫**。[Docker 官方說明](https://docs.docker.com/learn/content/what-is-a-container/)

目前交付候選的[工具與啟動證據](docs/system-handbook/db-review/db-structure/README-zh.md#2-需要的工具本包不下載任何東西)是 Node.js 24.14.0 加本機 PostgreSQL 17.12 binaries／拋棄式測試 DB；根目錄未提供 Dockerfile／Compose／Supabase config 啟動檔。**不能說目前已 Docker 化，也不能由此斷言電腦現在沒安裝 Docker。** 本輪沒啟動或檢查任何使用者容器。

Ace 問這題，通常是在確認「他拿到程式後能否用一致環境啟動」。若選 Windows 上的 Supabase CLI `supabase start`，官方流程需要 Docker API 相容的容器環境；與使用雲端 Supabase 測試專案不同，不能將原生 PostgreSQL 測試當 Supabase Auth／RLS／API 已驗。[Supabase 本機開發說明](https://supabase.com/docs/guides/local-development)

可直接回覆 Ace：「目前前置候選是 Node.js／TypeScript＋本機 PostgreSQL 測試，尚未交付 Docker 啟動環境。接下來先做 SKU／Regional 的 Supabase＋API MVP，請你先確認本機容器或獨立雲端測試環境，再固定啟動與驗收流程。」

### 本次文件修訂驗證範圍

本次實跑：手冊單元測試 113／113 PASS；337 個 payload 完整性核對（只改交接頁，其他 336 個不變）；手冊 920 個與根入口／Summary 39 個本機連結檢查通過；分享掃描 0 問題；r3 獨立驗證 PASS、LF_BASELINE MATCH。更新後手冊 manifest：`fd8dcbd75396c6847496c68dd65d27fe76a546028b8ad384585e1afbef7d0dc0`。

本次僅交接 Summary、入口與交付清單；不重跑或冒稱完整 PG／瀏覽器／Supabase／Live 驗收。下方測試數字、manifest 與 NOT PUSHED 字樣均屬各歷史版本快照，不是本次發布結果。最新文件發布以本分支 commit 為準，舊 r3 digest 不變。

## 歷史前置成果與驗證紀錄

# Permissions And Review Scope Revision

- Entry: [latest permissions review](docs/system-handbook/PERMISSIONS-REVIEW.md), task ONE-C-20.
- Owner policy: seven direct answers recorded; 150 business actions and 222 engineering groups, 372 stable IDs.
- Workbook: 2232 documented cells; zero Owner acceptance cells auto-filled. Engineering inheritance is not an independent grant.
- Original workbooks, r3 and GS package bytes unchanged. No Live roles, database data or deployment changed.
- Ace DB scope: P1 61 in-depth; P2 23 scope/use review; P3 19 defer/retention check only, not deletion permission.
- Package: 337 payload files, 920 local links, privacy/link issues 0.
- Manifest: `77513c536e49dd624b8b447a5d229698342ef76bf0d4633e124f276b509560f2`.
- Local Server keeps its equivalent, locally reserialized DB-TABS.csv; 103 rows and field values were verified identical, and the file is not overwritten.
- Full Live/PG/browser acceptance is not inferred; see the scoped test evidence below.

## Scoped Verification

- Installed handbook unit tests: 113/113 PASS.
- Task/report/permission entry browser tests: 9/9 PASS at desktop and mobile widths; no inferred Owner acceptance.
- Saved XLSX formula/style/worksheet order and source-preservation checks PASS; 56 source positions checked.
- Native Excel interaction, full browser regression, PG regression and Live RBAC acceptance were NOT_RUN.

## Prior Revision Evidence (Historical)

# DB Tab Handoff Revision

Local candidate only; NOT PUSHED. Prior published branch baseline: 87f3918a.

- Entry: [DB tab review](docs/system-handbook/DB-TAB-REVIEW.md), task ONE-J-01 / DB-02.
- 103 historical source tabs: 59 A, 11 B, 8 C, 25 D; none is automatically confirmed active.
- 49 static-reference tabs; 92 r3 crosswalk tabs / 2306 columns; 61 review-priority candidates.
- Owner activation and Ace result fields remain blank. No Live metadata or business rows were read.
- 906 local links checked; share scan 0 findings. DB/GS package bytes and frozen 386 Phase 2 files unchanged.
- Current navigation/CSV revision did not rerun the full browser suite or PG regression.
- Manifest: `9fcb1756d38c8a417eb78669bf0d04525f25ba9314975e8b147a0d55bb709e1d`.

## Prior Published Validation (Historical)

# Ace Handoff Navigation Revision

Current portable manifest: `7432320ccb2959820c0e20cfd6db9f1110ed12896f28133ab8c86350cdb3dd70`.

- Start at [Ace step-by-step handoff](docs/system-handbook/ACE-HANDOFF.md#one-j-01). It identifies ONE-J-01, six DB checks, an optional GS check, exact evidence files and separate DB/GS Issue draft links.
- GitHub renders the MD guide, not the interactive HTML. Downloaded task links select ONE-J-01 and can open its blank Ace report dialog; they never submit an Issue or preselect acceptance.
- The old generated entry wrongly redirected actual task/DB/GS links to gap notices. Its source-path rewrite is fixed and now checked semantically, not merely for reachable destinations. Query parameters are preserved.
- This revision: 113/113 installed handbook unit tests; 31/31 installed browser checks for direct task/report links, tasks, report/version guards, legacy migration and refresh; 3/3 focused entry/Issue-link checks. Zero FAIL/SKIP. Desktop/mobile 1440/390/320; no external requests or original workspace mutations in direct-link tests.
- 331 payload files, 892 checked local links, zero link/share-scan problems. All installed payload hashes match the candidate. No new full 90-test 3D/brand browser run is claimed for this navigation-only revision; the prior complete run is archived below.
- DB and GS files are byte-identical to a94eab41. DB r3 digest remains `ce741bf2853baa4682fd4ddff931a6306fcaa95d61bbe0d2301e75818a8b56b5`; 55+116 file checks, 25 claims, share scan 0 and LF_BASELINE MATCH pass. No new PG full regression, Live read, deployment, Issue submission or permission grant.
- READY NO; M1-M4 UNRUN. Candidate review does not mean Owner approval or final migration acceptance. GitHub access remains unverified; manual Issue submission and JSON fallback remain required.

## Archived a94eab41 Validation

The following describes the previously published baseline, not the newer navigation revision.

# Engineer Candidate Validation: r3 / GS Review / Task v27

Limited candidate on codex/local-server. Owner business review precedes Ace technical acceptance. READY NO; M1-M4 UNRUN.

## Exact Versions

- Portable delivery manifest SHA-256: ef14f2d8995281f78fa1a4bbb00b5cb114af6d1234d12bbedc8c5415b95fb1bc.
- DB r3 combined manifest SHA-256: ce741bf2853baa4682fd4ddff931a6306fcaa95d61bbe0d2301e75818a8b56b5.
- 328 payload files plus DELIVERY-MANIFEST.json; 65 stable task entries in Item/Subitem groups.
- Public main baseline used by N1: bafa38b1. Later event-display release: 1ac3f6d3. This docs-only candidate does not merge all public application code or establish Sandbox/cloud parity.

## Codex Independent Checks

- Actual isolated publication installation: one final complete run, 113/113 unit and 90/90 browser tests PASS, zero FAIL/SKIP. All 19 suite files returned exit 0.
- Desktop/mobile widths 1440, 390, 320; file-only requests; task migration, rollback, notes, imports, Issue draft/version guards and 3D canvas/interaction checks.
- All 328 installed payload hashes unchanged after tests. Portable task release gate PASS.
- 853 local links resolve; no missing-link or share-scan findings. 92 unavailable original source/locator references explicitly route to the unbundled-evidence ledger. A reachable gap notice is not verified source evidence.
- Both allowlisted permission xlsx containers scanned, no macros, active objects or external relationships. Initial draft: 57 actions / 171 source-backed cells, 372 stable IDs; 222 engineering groups blank. Every draft cell remains unapproved by Owner. Blank template retained.
- r3 verifier: 55 outer + 116 DB files match, 25 claims PASS, share scan 0, LF_BASELINE MATCH. r3 source bytes and its digest are unchanged.

## Not This Acceptance

No new full PostgreSQL regression was run by Codex in this publication. Package PG results are Claude's round-n evidence; round-m 125 PASS / 1 SKIP is not relabeled as a new run.

No Live migration samples, business-key/FK correctness, real-data reconciliation, RLS, Supabase differences, formal roles, writer cutover or cloud deployment are accepted. Six unresolved source fields remain separate from six Owner permission columns. BC-11/12/21 remain unlanded candidates; BC-13 partial. The header-company trust edge needs engineering review before landing.

GS is a review inventory/next-slice package, not a full port: 377 GS actions = 7 executable synthetic TS + 1 stub + 361 not ported + 8 restricted; 2 Server-only actions separate. The DB pack does not include GS parity sources. External links and Ace's real GitHub permissions remain unverified.

## Reporting and Failures

Open [tasks](docs/system-handbook/web/tasks.html), select the Ace subitem, create a version-pinned GitHub Issue draft, then submit manually. No token is stored and an Issue does not automatically update or approve local tasks across computers. JSON export remains available. No Issue was submitted by Codex.

Failed preflights were preserved privately: two source-root path assertions and one old blank-workbook wording assertion failed in the initial portable tests. That failed run was stopped. A subsequent complete preflight had three failures because one historical test assumed exactly three handoff links, before the draft workbook and summary added two. Tests now verify portable mapping, the actual delivery link list and both workbook entries without dropping the original blank template or Owner non-approval assertions. No failed preflight is combined with the final complete run above.

Byte-pinned source SQL/TS/generated text retains original line endings. Git whitespace findings, if present, are not treated as test passes and source hashes are not changed to hide them.
