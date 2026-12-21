# L-BASELINE：凍結同一份可重現本機基準（第 l 輪，2026-12-21）

候選，未核准不外傳。路徑相對於 `outputs/phase2-ship-actor-source-gate-20261221/`（下稱 ROUND）。

| 欄位 | 內容 |
|---|---|
| 任務 ID／主要目標 | L-BASELINE：同一份本機基準可以重現，數字只屬於這份基準 |
| 執行者／目前 Owner／覆核者 | Claude（整合者）／下一棒 Codex／Codex 獨立覆核 |
| 輸入基準與依賴 | LS HEAD `4f6b2bf1`＋工作樹 manifest 387 列 `5a4d1a5926fbb8ea62d52e9bb159935c80e8a191fd40bdf969e3a118e4e6d864`；GS 對等 pin `dc5d7afd`；公開前端對照 main `098404fb`；PostgreSQL 17.12、Node 24.14.0、TypeScript 5.9.3 |
| 允許範圍／禁止事項 | 本機、合成資料。不 stage／commit／push、不部署、不連雲端、不讀資料列、不改環境綁定 |
| 完成條件 | 同一 run 的四種判定分開記；重跑前後 hash 相同；k 輪缺口逐條對照本輪證據；交 Codex 覆核 |

## Checklist

| 項目 | 狀態 | 證據 |
|---|---|---|
| 保留 Codex 的公開資產／index 同步，不改環境綁定 | 已實作 | `integrator/CODEX-PUBLIC-SYNC-NOTE.md`、`codex-index-sync.diff`（67 行全是公開 tag） |
| 最後重產 isolated-entry | 已實作 | 既有 `build-entry.cjs`；`ls.html` 只多那 67 行（`entry-ls.diff`）；`pin.html`／`rel.html` 不變 |
| 最後重產 manifest、LATEST | 已實作 | `integrator/manifest/REPRO-MANIFEST.csv`；`integrator/LATEST.json` → run `20261221-043745-234169` |
| 工具與測試指令 | 已實作 | `G/M1-M4-INSTRUCTIONS.md`（凍結值在最上方，不再有「待填」）；`integrator/tools/run_final.sh`、`run_halt.sh` |
| 重跑前後 hash 相同 | 已測 | `prefinal` = `post` = `close`：369 檔；manifest 對工作樹 387 match、0 diff |
| k 輪缺口與本輪逐條對照 | 已實作 | 下表 |
| 自動／PG 清理／人工／READY 分開 | 已測 | 下方「判定」 |
| 保留首跑與修正紀錄 | 已實作 | `LA/logs/`、`LB/runs/`、`LC/logs/`（含修前重現與第一次錯誤期望）；`integrator/REFUSALS.md` |
| 交 Codex 範圍明確的獨立覆核 | 待技術覆核 | 下方「請 Codex 覆核」 |
| 發布 Git／宣稱三環境對齊 | 未執行 | 不在本卡範圍；三環境 gate 未通過 |

## 判定（同一個 run，四項分開，不合併）

| 判定 | 值 |
|---|---|
| AUTOMATED | 116/117 PASS，FAIL 0，SKIP 1（U10：Windows 不允許 symlink，`BLOCKED_TOOLING`） |
| PG CLEANUP | PASS（64 套 DB） |
| MANUAL | M1–M4 UNRUN（工程師） |
| READY | NO |
| 停跑測試（單獨） | ASCII 23/23、中文 24/24；程式 hash 與完整重跑相同 |
| DB 包內重跑（整合者） | verify PASS；mig_cycle 兩根 17/17；P1、P25、P35、P32 PASS |

本輪只有這一次完整重跑；k 輪的 105/106 是另一份程式的結果，不套用到本輪。

## k 輪缺口 → 第 l 輪（逐條）

| k 輪記載的缺口 | 第 l 輪狀態 | 證據 | 仍缺 |
|---|---|---|---|
| 草稿建立／取消的狀態查詢未綁 actor | 已修、已測 | 修前重現 7 項失敗；P37／P37Z；變異 10/10（`LA/RESULT.md` §1–§7） | 兩個 session 同時搶鎖未實跑 |
| 舊 `queryConfirmStatus` 未綁 actor、仍可呼叫 | 已修、已測 | 改為轉接綁定版；P34 K11 期望改 NOT_AVAILABLE（待技術覆核） | — |
| k 輪寫「路由已改用綁定版」過寬 | 已更正 | 勘誤附在 k 輪 8 個檔案文末（`integrator/ERRATA-K-SHA256.txt`） | — |
| （k 輪未發現）command 路由重送可拿到他人結果 | 已修、已測 | 修前重現；P37 L12–L13；變異 11/11（`LA/RESULT.md` §8） | 被佔用的 request_id 可分辨「拒絕／已執行」 |
| decisive 欄 PLACEHOLDER 未擋於 operational 規劃 | 已修、已測 | migration 0034；修前重現 16 項失敗；P38／P38Z；變異 12/12 | 6 項工程預設待覆核；無 DB 角色／RLS |
| D1 NORMALIZE 的 operational 時序未封 | 已修、已測 | operational 拒絕 `SIX_D1_NORMALIZE_NOT_STORED`，comparison 保留 | 六欄仍 OPEN |
| 正式頁沒有接線（只有合成 harness） | 部分 | 一個正式控制在隔離複本試點：P39／P39Z、D29；變異 7/7 | 方案列表／狀態／明細沒有 Server 讀取；其他控制未接 |
| 讀取權限沿用 SHIP.DRAFT | 未變 | — | 獨立讀角色屬 Owner 權限工作表 |
| A／B／C 沒有變異測試 | 部分 | 本輪 A、A2、B、C 試點都有變異測試 | k 輪合成 harness（P36）本身仍沒有 |
| 已移植 9 或 7（Codex 決定） | 已依裁定 | GS 377＝7＋1＋361＋8，Server-only 2 另列（`LE/GS-ACTION-LEDGER-l.md`） | 函式 783 未重新驗證 |
| S12 首跑原始碼無法還原 | 未變 | 已在 j 輪附勘誤 | 不重造 |
| Chrome 在無回應時自行重送 POST | 仍是觀察 | 伺服器冪等現在同時檢查 actor | 不推廣為所有瀏覽器行為 |
| PO allocation HELD | 未變 | — | 需原規則與一致性證據 |
| FC 真 key 保管、effect journal 持久回查 | 未變 | — | 獨立待辦 |

## 請 Codex 覆核（範圍）

1. **manifest 與工作樹：** `integrator/manifest/REPRO-MANIFEST.csv` 對 LS 工作樹逐檔吻合；`close-phase2-local-sha256.txt` 369 檔。
2. **報告指標：** `integrator/LATEST.json`、`final/run-all-report.json`／`.txt`／`.manifest.json` 三份的 hash。
3. **真 PG 獨立重跑（建議）：** P37（actor 綁定與重送）、P38（0034 gate）、P39（正式控制試點，需要 Chrome）、P40（升降版循環）。以上各自的 run-all 參數見 `--list-suites`，請一次只跑一套。
4. **改過的期望值：** P34 K11、LA L03／L13、LC 第一次到第二次的 5 處修正；失敗紀錄都在 lane 資料夾。
5. **隔離入口：** `entry-ls.diff` 只有 Codex 的公開 tag。

不在覆核範圍：Git 發布、三環境對齊、Sandbox／UAT、工程師驗收、Owner 代理初驗。
