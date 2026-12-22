# Ace 工程師逐步交接入口

**v29目前入口：[依階段統計的Roadmap與過期任務處置](SKU-MVP-ROADMAP.md)／[q輪覆核與新指令](CLAUDE-Q-REVIEW-AND-NEXT.md)／[Owner最新PM分工](SKU-OWNER-DECISIONS-20261222.md)。先修候選與核對共用前端基準，不做三環境全面同步。**

**任務 v28 已改為 SKU 模組主軸：[完整 Roadmap 與本輪回報](SKU-MVP-ROADMAP.md)。新規劃用 SKU-PLAN-ACE，新模組驗收不使用 r3 digest；原 ONE-J-01 保留作歷史入口。**

**會後優先順序已更新：先看 [現況 Summary／SKU MVP 與本輪回覆入口](https://github.com/Kitchen-Mama/KM-Operation-System/blob/codex/local-server/ENGINEER-DELIVERY-VALIDATION.md#meeting-summary)。離線版請開 repository 根目錄的 ENGINEER-DELIVERY-VALIDATION.md。先回覆五題，範圍標 SKU-MVP-PLAN，不需先審完整份 r3 或 61 個 P1。**

以下保留原 **DB r3 候選技術審查**步驟作證據參考，依 SKU 模組需要選讀；不是本輪全部必做。GS 只看盤點與下一切片。不是 Live 真資料移植或正式上線驗收。本次不連 Live、雲端 Sandbox、UAT、Supabase，不匯入真資料、不部署；後續隔離 MVP 環境另確認與授權。Owner 業務核對與最後技術驗收分開記錄。

## 快速連結

| 現在要做什麼 | 直接開這裡 |
|---|---|
| 看自己的任務與交付條件 | [ONE-J-01 任務卡](#one-j-01) |
| 確認哪些 DB tab 要核對、哪些尚未確認啟用 | [DB tab 清單與回填說明](DB-TAB-REVIEW.md)／[103-tab CSV](DB-TABS.csv) |
| 查看最新角色／站點／倉庫權限整理 | [權限整理與分工](PERMISSIONS-REVIEW.md)／[新版工作簿](attachments/permissions-expanded.xlsx) |
| 不下載，先在線上回報 DB 審查 | [DB 專用 Issue 草稿](https://github.com/Kitchen-Mama/KM-Operation-System/issues/new?title=%5BKM-ACE%5D%5BONE-J-01%5D%5BDB%5D%20Candidate%20review&body=TASK%3AONE-J-01%0AITEM%3AI-REVIEW-PACK%0APACK%3Akm-db-candidate-r3%0ADB_DIGEST%3Ace741bf2853baa4682fd4ddff931a6306fcaa95d61bbe0d2301e75818a8b56b5%0AGS_MANIFEST%3Adb3b480c7124c6633a4dcc9cda3773685cdf0f04c7cc6f3e27c4294f629d04ff%0ASOURCE_COMMIT%3Aa94eab41ad9721aa4be49c65ab1a306d2515bd8a%0AREVIEW_SCOPE%3ADB%0ACHECKED_COMMIT%3A%20%28git%20rev-parse%20HEAD%29%0A%0A%23%23%20Result%0AChoose%20ONE%3A%20CONTINUE%20%2F%20FIX_THEN_CONTINUE%20%2F%20PAUSE%0A%0A%23%23%20Check%20Results%0ADB-01%3A%0ADB-02%3A%0ADB-03%3A%0ADB-04%3A%0ADB-05%3A%0ADB-06%3A%0AGS-01%20%28optional%29%3A%0A%0A%23%23%20Findings%0A-%20File%20%2F%20table.column%20%2F%20line%3A%0A-%20Expected%20vs%20observed%3A%0A-%20Reproduction%3A%0A-%20Evidence%20%28no%20secrets%20or%20real%20business%20rows%29%3A%0A-%20Severity%20%2F%20proposed%20next%20owner%3A%0A%0A%23%23%20Not%20Run%20%2F%20Blockers%0AMissing%20tools%2C%20permissions%20and%20unverified%20scope.%20NOT_RUN%20is%20not%20PASS.%0A%0A%23%23%20Boundary%0ACandidate%20review%20only%3B%20not%20Owner%20approval%2C%20final%20migration%20acceptance%20or%20deployment.%20No%20Live%20writes.%20No%20credentials%2C%20personal%20absolute%20paths%20or%20business%20records.) |
| 另回報 GS 盤點意見（選做） | [GS 專用 Issue 草稿](https://github.com/Kitchen-Mama/KM-Operation-System/issues/new?title=%5BKM-ACE%5D%5BONE-J-01%5D%5BGS-REVIEW-ONLY%5D%20Candidate%20review&body=TASK%3AONE-J-01%0AITEM%3AI-REVIEW-PACK%0APACK%3Akm-db-candidate-r3%0ADB_DIGEST%3Ace741bf2853baa4682fd4ddff931a6306fcaa95d61bbe0d2301e75818a8b56b5%0AGS_MANIFEST%3Adb3b480c7124c6633a4dcc9cda3773685cdf0f04c7cc6f3e27c4294f629d04ff%0ASOURCE_COMMIT%3Aa94eab41ad9721aa4be49c65ab1a306d2515bd8a%0AREVIEW_SCOPE%3AGS-REVIEW-ONLY%0ACHECKED_COMMIT%3A%20%28git%20rev-parse%20HEAD%29%0A%0A%23%23%20Result%0AChoose%20ONE%3A%20CONTINUE%20%2F%20FIX_THEN_CONTINUE%20%2F%20PAUSE%0A%0A%23%23%20Check%20Results%0ADB-01%3A%0ADB-02%3A%0ADB-03%3A%0ADB-04%3A%0ADB-05%3A%0ADB-06%3A%0AGS-01%20%28optional%29%3A%0A%0A%23%23%20Findings%0A-%20File%20%2F%20table.column%20%2F%20line%3A%0A-%20Expected%20vs%20observed%3A%0A-%20Reproduction%3A%0A-%20Evidence%20%28no%20secrets%20or%20real%20business%20rows%29%3A%0A-%20Severity%20%2F%20proposed%20next%20owner%3A%0A%0A%23%23%20Not%20Run%20%2F%20Blockers%0AMissing%20tools%2C%20permissions%20and%20unverified%20scope.%20NOT_RUN%20is%20not%20PASS.%0A%0A%23%23%20Boundary%0ACandidate%20review%20only%3B%20not%20Owner%20approval%2C%20final%20migration%20acceptance%20or%20deployment.%20No%20Live%20writes.%20No%20credentials%2C%20personal%20absolute%20paths%20or%20business%20records.) |
| 看這項任務已有人回覆的結果 | [ONE-J-01 的 GitHub Issues](https://github.com/Kitchen-Mama/KM-Operation-System/issues?q=is%3Aissue%20%22TASK%3AONE-J-01%22) |
| 下載後直接打開指定互動任務 | [任務 ONE-J-01](web/tasks.html?task=ONE-J-01) |
| 下載後直接打開 Ace 回報表單 | [填寫 Ace 回報](web/tasks.html?task=ONE-J-01&report=ace) |

**GitHub 網頁不會執行本機 HTML。** 前四個連結可在線上使用；互動任務／表單要下載或 clone 分支後從檔案管理員開啟。你能看見發布的清單，不能自動看見 Owner 電腦尚未匯出的個人備註／勾選；跨電腦正式回報以 GitHub Issue 為準。

## Step 1

### 確認版本與存取權

- 分支：`codex/local-server`。乾淨資料夾可用 `git clone --branch codex/local-server --single-branch https://github.com/Kitchen-Mama/KM-Operation-System.git`；若已有修改，先保留，不要直接 reset 或覆蓋。
- 執行 `git rev-parse HEAD`，填入 Issue 的 CHECKED_COMMIT。
- DB 結構與證據基準：`a94eab41ad9721aa4be49c65ab1a306d2515bd8a`；後續交接入口修訂不表示 DB r3 換版。
- DB 固定 digest：`ce741bf2853baa4682fd4ddff931a6306fcaa95d61bbe0d2301e75818a8b56b5`。
- GS 審查 manifest：`db3b480c7124c6633a4dcc9cda3773685cdf0f04c7cc6f3e27c4294f629d04ff`。
- 無 repository 讀取或建 Issue 權限，請 Owner 開權限；不要提供或借用 Token。已下載但不能建 Issue可用 Step 5 的檔案備援。

r3 內部保留建包當時文字。Codex 已做的檔案／說法／手冊檢查，見[已發布基準驗證紀錄](REVIEW-BASELINE-A94EAB41.md)；不代表每個業務設計已簽核。

## ONE-J-01

**任務名稱：Ace 技術驗收：DB 候選固定版本審查與回報**

| 欄位 | 內容 |
|---|---|
| Item | I-REVIEW-PACK：DB 候選及 GS 盤點供工程師審查 |
| 唯一執行 Owner | Ace |
| 協作 | Ace 提技術結果；Codex 分類覆核；Claude 修程式／文件；Owner 決定業務規則 |
| Action Item | 本輪先回覆會後 Summary 的五題、範圍 SKU-MVP-PLAN；DB-01～DB-06 依 SKU 相依選讀，未跑項列 NOT_RUN，不當全量通過 |
| 本輪交付條件 | Issue 有實際 commit、固定 digest、每項結論或 NOT_RUN、具體缺口與證據；不因送出 Issue 自動標任務完成 |
| 不需要你做 | 猜 Owner 權限、替來源政策六欄代選、搬 Live 資料、接手全部未移植功能、部署 |

## Step 2

### 先看界線，再看 PASS

1. [DB r3 總說明](db-review/START-HERE.md)：只認 r3，不把歷史 l／r2 當現行版本。
2. [已知缺口](db-review/lf-pack/KNOWN-GAPS.md)：真資料、業務鍵／FK、型別、RLS、Supabase、正式角色等未驗範圍。
3. [BC 工程狀態](db-review/BC-ENGINEERING-STATUS.md)：BC-11／12／21 候選未落地，BC-13 部分，不當已完成。
4. [Ace 回覆格式](db-review/ACE-REPLY-FORM.md)：實際建議交到上面的 Issue 草稿。

## Step 3

### 逐項確認 DB

**DB-02 先從 [DB tab 核對清單](DB-TAB-REVIEW.md)定位 BST-096 sku_details、BST-097 sku_regional_details 及直接依賴。** 103 是舊來源盤點、92 是 r3 有欄位對照的表數，都不是已啟用表數。61 個 P1 是舊全系統優先候選，不是本輪必須逐欄審完；Owner 填是否啟用與用途，Ace 填依賴、映射與證據。回報用原任務 `ONE-J-01 / DB-02` 加固定 `BST-xxx`，不要另造任務或把空白預設成核准。模組規劃回報改用 Summary 的 SKU-MVP-PLAN 草稿，不把下方 r3 專用草稿當新 MVP 已完成。

每項寫「可繼續／修正後繼續／暫停／NOT_RUN」。第一輪不用補完所有功能，請指出阻擋與優先順序。

| 子檢查 | 直接檔案連結 | 請 Ace 回答 |
|---|---|---|
| DB-01 表與欄位設計 | [ERD](db-review/lf-pack/ERD.md)、[字典](db-review/lf-pack/DICTIONARY.md)、[約束全文](db-review/lf-pack/evidence/SCHEMA-DICTIONARY.md) | 分層是否合理？商業欄型別、PK、業務 FK／CHECK 缺哪些？工程 FK 不當成業務關聯已驗。 |
| DB-02 舊表到新表 | [2,306 欄對照](db-review/lf-pack/CROSSWALK.csv)、[血緣](db-review/lf-pack/LINEAGE.md)、[設計差異](db-review/lf-pack/DESIGN-DIFF.md) | 抽查來源欄是否落到正確表欄、原值能否追溯；有落點不等於業務等價。工程 UNKNOWN 不轉給 Owner 猜程式。 |
| DB-03 migration | [34 組 migration 索引](db-review/lf-pack/MIGRATIONS.md)、[DB 重現說明](db-review/db-structure/README-zh.md) | up／down／再 up 是否合理？有獨立 PG 才做隔離重放，沒有則填缺環境與 NOT_RUN。 |
| DB-04 來源與 actor gate | [0034 up](db-review/db-structure/files/phase2-local/persist/migrations/0034_planning_source_gate.up.sql)、[0034 down](db-review/db-structure/files/phase2-local/persist/migrations/0034_planning_source_gate.down.sql)、[0035 up](db-review/db-structure/files/phase2-local/persist/migrations/0035_actor_receipt_cell_presence.up.sql)、[來源預設證據](db-review/shared-evidence/LB-RESULT.md) | 缺來源、缺格、型別異常是否拒絕／HELD，而非需求0？收據、重送 actor 隔離與可信度設計有無漏洞？ |
| DB-05 冪等、去重與案例 | [去重設計](db-review/lf-pack/DEDUPE.md)、[測試索引](db-review/lf-pack/TESTS.md)、[32 業務案例](db-review/owner/BUSINESS-CASES.csv)、[52 列差異](db-review/owner/DIFF-TABLE.csv) | 是否缺反例、誤報 PASS 或有守恆問題？PO 表頭空公司／跨 PO 日期不得未查證就信任；列後續工程問題，不改凍結 r3。 |
| DB-06 下一階段 | [已知缺口](db-review/lf-pack/KNOWN-GAPS.md)、[原工程回覆 CSV](db-review/lf-pack/ENGINEER-REPLY.csv) | 給必修項、可延後項、建議順序。RLS／Supabase 是未驗，請提計畫，不連正式專案測試。 |

## Step 4

### 本機重現，不需要 Live

在 repository 根目錄先做唯讀完整性檢查：

```powershell
node docs/system-handbook/db-review/verify-combined.cjs --root docs/system-handbook/db-review --expect-manifest-sha ce741bf2853baa4682fd4ddff931a6306fcaa95d61bbe0d2301e75818a8b56b5
```

預期 `COMBINED VERIFY PASS`、`LF_BASELINE MATCH`；不符就停，附錯誤回報「暫停」，不要重做匯入或連 Live。

有 Node 與拋棄式 PostgreSQL 時，再照 [r3 重現指令](db-review/START-HERE.md#5-怎麼重現最短路徑單一入口)與[DB 工具需求](db-review/db-structure/README-zh.md)跑 suite。僅 127.0.0.1、合成資料、一次一套；缺工具或權限填 NOT_RUN。M1–M4 全量人工驗收不在此包，不需要找私有資料夾。

### GS-01：選做，不阻擋 DB

讀 [GS 審查入口](gs-review/GS-REVIEW-START.md)、[377 清冊](gs-review/GS-LEDGER-377.csv)、[20 規則覆蓋](gs-review/CALC-COVERAGE-20.csv)、[Ongoing 差異](gs-review/DU24-CONSUMERS.csv)。

請確認下一切片範圍、TS／GS 差異及測試計畫是否合理。377項＝7可執行／1stub／361未移植／8受限，另2個Server-only；不是完整GS，也不要求找受限檔。結果用GS專用Issue，不填成DB的PASS。

## Step 5

### 在哪裡回報

**直接開 [DB Issue 草稿](https://github.com/Kitchen-Mama/KM-Operation-System/issues/new?title=%5BKM-ACE%5D%5BONE-J-01%5D%5BDB%5D%20Candidate%20review&body=TASK%3AONE-J-01%0AITEM%3AI-REVIEW-PACK%0APACK%3Akm-db-candidate-r3%0ADB_DIGEST%3Ace741bf2853baa4682fd4ddff931a6306fcaa95d61bbe0d2301e75818a8b56b5%0AGS_MANIFEST%3Adb3b480c7124c6633a4dcc9cda3773685cdf0f04c7cc6f3e27c4294f629d04ff%0ASOURCE_COMMIT%3Aa94eab41ad9721aa4be49c65ab1a306d2515bd8a%0AREVIEW_SCOPE%3ADB%0ACHECKED_COMMIT%3A%20%28git%20rev-parse%20HEAD%29%0A%0A%23%23%20Result%0AChoose%20ONE%3A%20CONTINUE%20%2F%20FIX_THEN_CONTINUE%20%2F%20PAUSE%0A%0A%23%23%20Check%20Results%0ADB-01%3A%0ADB-02%3A%0ADB-03%3A%0ADB-04%3A%0ADB-05%3A%0ADB-06%3A%0AGS-01%20%28optional%29%3A%0A%0A%23%23%20Findings%0A-%20File%20%2F%20table.column%20%2F%20line%3A%0A-%20Expected%20vs%20observed%3A%0A-%20Reproduction%3A%0A-%20Evidence%20%28no%20secrets%20or%20real%20business%20rows%29%3A%0A-%20Severity%20%2F%20proposed%20next%20owner%3A%0A%0A%23%23%20Not%20Run%20%2F%20Blockers%0AMissing%20tools%2C%20permissions%20and%20unverified%20scope.%20NOT_RUN%20is%20not%20PASS.%0A%0A%23%23%20Boundary%0ACandidate%20review%20only%3B%20not%20Owner%20approval%2C%20final%20migration%20acceptance%20or%20deployment.%20No%20Live%20writes.%20No%20credentials%2C%20personal%20absolute%20paths%20or%20business%20records.) 或 [GS Issue 草稿](https://github.com/Kitchen-Mama/KM-Operation-System/issues/new?title=%5BKM-ACE%5D%5BONE-J-01%5D%5BGS-REVIEW-ONLY%5D%20Candidate%20review&body=TASK%3AONE-J-01%0AITEM%3AI-REVIEW-PACK%0APACK%3Akm-db-candidate-r3%0ADB_DIGEST%3Ace741bf2853baa4682fd4ddff931a6306fcaa95d61bbe0d2301e75818a8b56b5%0AGS_MANIFEST%3Adb3b480c7124c6633a4dcc9cda3773685cdf0f04c7cc6f3e27c4294f629d04ff%0ASOURCE_COMMIT%3Aa94eab41ad9721aa4be49c65ab1a306d2515bd8a%0AREVIEW_SCOPE%3AGS-REVIEW-ONLY%0ACHECKED_COMMIT%3A%20%28git%20rev-parse%20HEAD%29%0A%0A%23%23%20Result%0AChoose%20ONE%3A%20CONTINUE%20%2F%20FIX_THEN_CONTINUE%20%2F%20PAUSE%0A%0A%23%23%20Check%20Results%0ADB-01%3A%0ADB-02%3A%0ADB-03%3A%0ADB-04%3A%0ADB-05%3A%0ADB-06%3A%0AGS-01%20%28optional%29%3A%0A%0A%23%23%20Findings%0A-%20File%20%2F%20table.column%20%2F%20line%3A%0A-%20Expected%20vs%20observed%3A%0A-%20Reproduction%3A%0A-%20Evidence%20%28no%20secrets%20or%20real%20business%20rows%29%3A%0A-%20Severity%20%2F%20proposed%20next%20owner%3A%0A%0A%23%23%20Not%20Run%20%2F%20Blockers%0AMissing%20tools%2C%20permissions%20and%20unverified%20scope.%20NOT_RUN%20is%20not%20PASS.%0A%0A%23%23%20Boundary%0ACandidate%20review%20only%3B%20not%20Owner%20approval%2C%20final%20migration%20acceptance%20or%20deployment.%20No%20Live%20writes.%20No%20credentials%2C%20personal%20absolute%20paths%20or%20business%20records.)。** 任務、Item、digest 與問題欄已帶入；請填結果、實際 commit、重現及證據，再手動按 GitHub 的 Submit new issue。開草稿不等於已送出。

GS 草稿請只填 GS-01，DB-01～DB-06 可填 N/A；不要把 GS 盤點意見當 DB 通過。

已下載手冊也可以：

1. 點[直接開 Ace 回報表單](web/tasks.html?task=ONE-J-01&report=ace)。
2. 確認任務 `ONE-J-01`、包 `km-db-candidate-r3`、固定 digest。
3. 填「工程結論、限定範圍、重現步驟、證據、缺口／未驗範圍」。
4. 按「產生Issue草稿連結」→「開啟 GitHub Issue 草稿（由您送出）」→ 在 GitHub 手動送出。
5. 可把網址貼回「送出後記錄Issue網址」並按「記錄Issue連結」。本機仍是待覆核；Codex 分類、Claude 修正後才交下一版。

無法用 GitHub，按「匯出回報JSON」交 Owner／Codex，或填 [ACE-REPLY.csv](db-review/ACE-REPLY.csv)。不要提供 Token、真資料或個人完整路徑。只在本機打勾／寫備註不會讓另一台電腦自動看見。

## Step 6

### 什麼算交接完成

每個問題至少含：DB-xx／GS-01、檔案行號或表.欄、預期／實際、重現、證據、影響與建議下一位。缺環境寫 NOT_RUN，不替未跑測試簽 PASS。

結論只選一個：**可繼續／修正後繼續／暫停**，並限定範圍。最後貼出 [ONE-J-01 Issue 連結](https://github.com/Kitchen-Mama/KM-Operation-System/issues?q=is%3Aissue%20%22TASK%3AONE-J-01%22)給 Owner。這表示本輪技術意見已交付，不是 Live 資料移植、Owner 業務核准或正式上線完成。

