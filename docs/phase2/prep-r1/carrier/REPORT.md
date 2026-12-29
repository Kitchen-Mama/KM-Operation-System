# Room A／Carrier 任務報告（P2A-CARRIER-FINAL）

> 狀態：**READY_FOR_OWNER_CODEX_REVIEW**。只是設計候選，沒有套用。Owner 與 Codex 的最終驗收**未勾選**。
> 主文件：[CARRIER-FINAL.md](CARRIER-FINAL.md)；逐欄：[TARGET-COLUMNS.csv](TARGET-COLUMNS.csv)；舊欄去向：[LEGACY-MAP.csv](LEGACY-MAP.csv)。

## 1. 單一目標結果

| 卡 | 目標 | 結果 |
|---|---|---|
| A1 | 五張表的最終建議 | 完成：5 張表、96 欄；104 個舊欄全有去向；舊 ID 保留或明確 1→n；具體例子（1 服務、3 班次、2 段費率＝2 列費率） |
| A2 | 驗證這個建議 | 完成：58 項合成檢查全過；16 個變異控制全部被抓到；未決規則一律回傳「待決」，不挑贏家 |

## 2. 分支與基準

- 分支：`claude/p2-carrier-r1`；基準 commit：`f99e251db414b1808746f37a2820ad33722b4d6d`（BRANCH-BASE 指定的 starter，不是 Local HEAD 或 main）。
- 工作樹：`Local Server/outputs/phase2-claude-worktrees/carrier`（新建，sparse：`/docs/system-handbook/web/`、`/docs/phase2/prep-r1/carrier/`）。
- 本分支只改兩處：`docs/phase2/prep-r1/carrier/**`、`docs/system-handbook/web/data/phase2-room-a.js`。
- commit 雜湊與遠端回讀結果寫在推送後的最終回報與本機回執檔（回執不進 Git，因為 commit 不能包含自己的雜湊）。

## 3. 數字與計算基準

| 項目 | 數字 | 計算基準 |
|---|---|---|
| 舊 Carrier 表頭 | 4 張表、104 欄（carriers 19、carrier_lead_times 22、carrier_service_schedules 23、carrier_rate_cards 40） | kickoff 包內 claude-2 LEGACY-DISPOSITION.csv 的 OWNER_CARRIER 列（歷史表頭，不是 Live） |
| claude-2 候選 | 5 張表、97 欄 | claude-2 FINAL-COLUMNS.csv 的 CARRIER 列 |
| 本候選 | 5 張表、96 欄：carriers 19、carrier_services 16、lead_times 14、slots 15、rate_cards 32 | design/model.cjs |
| 其中 Owner 方向已定的欄 | 90 | 欄位在 Owner 表頭內、五表方向已定 |
| 其中 D15 新增建議 | 6 | service_name、default_schedule_timezone、is_active、note、created_at、updated_at；未核准 |
| 規則狀態 | 已確認 13、工程建議 17、待決 29、無額外規則 37 | 逐欄 rule_state |
| 舊欄去向 | 原名保留 77、移入服務並由子表繼承 22、服務鍵 3、顯示文字 2、未對應 0 | LEGACY-MAP.csv |

與 claude-2 的差別只有一欄：費率表的 `origin_city` 改由服務繼承（tools/verify-inputs.cjs 以固定雜湊的輸入比對，見 evidence/inputs-verify.json）。

## 4. 已採用的 Owner 決定 vs 建議／推定

**已採用（Owner 已定）**：O02 五表三層；O03 固定星期班次；O04 班次共用時效與費率；O05 城市不同＝服務不同；Q1 起運國必填、起運地可選、先具體後國家；Q2 預設 USD、燃油為百分比、報關／文件按票、維持五表；Q3 時效起訖當天都算；Q4 不同城市可不同時效、使用者自行維護；Q12 不轉用 Snapshot 權限。

**建議（未核准）**：D15 六欄；NOT NULL／CHECK／技術時間戳預設；拆分後的新 ID 格式 `<舊ID>~<序號>`；顯示文字字典的位置。

**推定（只依欄名）**：carriers 多數欄與幾個值域未知的欄，用途標為 `NAME`；用途來源標為 `DOC` 的才有前包文件根據。

## 5. 待決題（只列真正未定的 6 題）

| # | 題目 | 具體例子 | 未答前的做法 |
|---|---|---|---|
| QA-1 | 起運地層級與比較範圍 | (a) 選「深圳」，沒有深圳報價，但有「廣東」報價和「中國」報價：用廣東、用中國，還是兩個都列出讓人選？(b) 城市欄出現港口名稱（如鹽田）：算城市還是另一種地點？(c) A 承運商有深圳報價、B 承運商只有中國報價：「先具體」只在同一承運商（＋運輸方式）內比，還是 B 的中國報價就不列？ | 區域報價標「待決：地理層級」；港口不改判；只在呼叫端給的候選內判斷 |
| QA-2 | 費用與幣別 | (a) 燃油 8% 存 `8` 還是 `0.08`？(b) 基數是運費小計（單價×計費量，套用最低收費後），還是含報關／文件費的小計？(c) 「一票」是一筆出貨、一份報關單，還是一張提單？一筆出貨分兩份報關單時收 1 次還 2 次？(d) 報關費以 CNY 報、運費以 USD 報：五張表只有一個幣別欄，要分兩列費率，還是先換成同一幣別再輸入？(e) 舊資料幣別空白要不要視為 USD？ | 燃油與按票費用不進報價計算；舊空白幣別不補 USD |
| QA-3 | 目的地條件 | (a) 目的地城市／郵遞區號／倉庫空白＝「任何」還是「沒填」？(b) 美國 `90001–90299` 與英國 `SW1A 1AA` 這類長度不同、含字母的郵遞區號怎麼比（D12）？(c) 兩筆都符合，一筆限 `900xx`、一筆不限時，誰優先（D13）？ | 空白標「待決」；不做區間比較；同分不挑 |
| QA-4 | 日期、星期與時效起算 | (a) 費率 A 迄 2026-07-01、B 起 2026-07-01：7/1 用哪一筆？截止日當天算不算有效？(b) 截止日空白＝長期有效還是未知？(c) 星期數字是 1＝週一…7＝週日，還是 0＝週日…6＝週六？(d) 時效從截貨、開船還是到港起算（D6）？算日曆日還是工作日？(e) 夏令時間切換那週的截貨時間怎麼算？ | 相接標「端點待決」；空白標待決；星期存原始數字、不轉名稱；舊天數不重算 |
| QA-5 | D15：服務表要不要加 6 欄 | service_name、default_schedule_timezone、is_active、note、created_at、updated_at | 列為建議；不加約束、不設預設 |
| QA-6 | 承運商主檔 | (a) `company_name` 是法定公司名嗎（D1）？(b) `carrier_code` 全系統唯一，還是某範圍內唯一（D2）？(c) `last_mile_delivery` 是文字還是是／否（D7；建議先盤點現有值再問） | 不加 UNIQUE；值域留空 |

D4（舊 service_id 在三張子表是否同義）由第 6 節唯讀盤點回答，不問 Owner。

## 6. 遷移前的唯讀盤點（未執行，需另外核准）

只要彙總數字與不同值清單，不匯出資料列：

| # | 盤點 | 用途 |
|---|---|---|
| P1 | 四張舊表的 Live 表頭（claude-2 已備唯讀核對卡，未執行） | 確認歷史表頭＝現況 |
| P2 | 每張子表的 service_id 不同值數，以及同一 ID 是否跨表出現 | D4 |
| P3 | 每個舊 service_id 底下 origin_city 的不同值（含空白）組數 | 算出要拆分的服務數 |
| P4 | 同一服務內 carrier_id／國家／運輸方式／尾程是否一致 | 衝突清單 |
| P5 | origin_city、origin_region 的不同值清單 | 人工分類城市／區域／港口（QA-1） |
| P6 | 幣別空白數；三個費用欄空白數與 0 的數量；燃油值的範圍 | QA-2；範圍只當線索，不當決定 |
| P7 | 郵遞區號的長度分布、前導 0、含字母的數量 | D12／QA-3 |
| P8 | 星期欄的原始值分布（0–7） | QA-4 |
| P9 | 同服務＋同計價條件的生效期間：重疊與相接數 | D13／QA-4 |
| P10 | 參照舊 service_id／rate_card_id 的其他表（路線範本、出貨）數量 | 拆分影響（Room B／出貨範圍） |
| P11 | 兩個 label 欄能否由字典逐列重現 | 顯示文字退役條件 |

## 7. 合成測試

| 測試 | 結果 | 證據 |
|---|---|---|
| 合成檢查（formal-1） | **58/58 通過**，guard 事件 0 | evidence/checks-formal-1.json |
| 變異控制（formal-1） | **16/16 被抓到**，未變異的對照組 58/58 通過 | evidence/mutants-formal-1.json |
| 輸入比對 | 3 個固定雜湊相符；104 個舊欄名稱與順序一致 | evidence/inputs-verify.json |
| 任務簡報安裝檢查（更新 room-a 後） | **9/9 通過**，guard 事件 0（更新前基準也是 9/9） | evidence/brief-check.json（kickoff 包的 tools/check-installed-brief.cjs） |
| 本房任務列檢查 | **12/12 通過**：review、工作步驟完成、最終驗收未勾、交接未確認、其他房仍 ready | evidence/brief-row-formal-1.json（tests/brief-row.cjs） |

合成檢查分組：結構 13、起運地 12、郵遞區號 5、幣別 4、費用 4、0 與未知 3、班次 4、例子 3、生效期間 4、遷移拆分 6。卡片要求的項目都有：城市具體／國家回退（G01–G03）、同分（G04、G05）、缺起運國（G09–G11）、前導 0 郵遞區號（P01、P02、P04）、USD 預設與明確幣別（C01–C03）、缺費用基數（F01）、0 與未知（Z01–Z03）、星期班次（W01–W04）、生效期間重疊（D01–D03）。

開發期的 dev-1／dev-2 紀錄一併保留。

**NOT_RUN**：SQL／DDL、RLS、遷移、種子資料、真實報價計算、Live／Sandbox／DB 讀取、P1–P11 唯讀盤點、伺服器、瀏覽器、Supabase。

## 8. 來源與 guard 偏差

1. 建立 sparse 工作樹時，Git Bash 把 `/docs/...` 轉成 Windows 路徑，第一次設定沒有取出任何檔案。只在自己新建的工作樹內，用關閉路徑轉換的方式重設 sparse 樣式；沒有動其他工作樹。
2. 預檢時 KM hook 拒絕兩個指令：`git cat-file`（可能輸出整棵樹）與 `git show-ref`（被當成 `git show`）。我沒有換寫法去讀被擋的內容；改用 `git rev-parse --verify` 只確認 commit 存在、分支不存在。這不讀任何檔案內容，但仍請 Codex 判斷是否可接受。
3. 沒有讀 Codex 附件、Main 工作樹、其他房工作樹、環境檔或憑證。輸入只用卡列的 Local 檔案，並先核對 kickoff MANIFEST（62/62）與 claude-2 MANIFEST（23/23）。
4. 原始輸入、角色圖片、工作簿都沒有複製進分支；分支只含舊欄名稱（設計去向需要）與彙總數字。

## 9. 任務摘要狀態

`docs/system-handbook/web/data/phase2-room-a.js`：P2A-CARRIER-FINAL 改為 `review`、`workComplete: true`，revision `a0 → a1`，證據指向本檔。沒有設定 ownerAccepted、codexAccepted 或 technicalReview；Owner／Codex 最終驗收那一步維持未勾選。推送分支不會自動更新中央 Local 頁面，整合由 Codex 覆核後處理。

## 10. 可重跑的指令

在本目錄（`docs/phase2/prep-r1/carrier`），使用 SOURCE-LOCK 指定的 Node 與 no-io guard：

```
node --require <no-io-guard.cjs> tools/render.cjs
node --require <no-io-guard.cjs> tests/carrier-checks.cjs <label>
node --require <no-io-guard.cjs> tests/mutants.cjs <label>
node --require <no-io-guard.cjs> tests/brief-row.cjs <label>
node --require <no-io-guard.cjs> tools/verify-inputs.cjs <kickoff 包路徑>   # 需要本機輸入，分支內沒有
```

`MANIFEST.json` 由 `tools/seal.cjs` 產生，列出本目錄所有檔案的大小與 SHA256（LF 位元組）。
