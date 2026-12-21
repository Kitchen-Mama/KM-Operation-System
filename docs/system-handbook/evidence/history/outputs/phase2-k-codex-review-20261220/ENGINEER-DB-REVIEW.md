# DB 工程師檢查包：能否繼續開發

這份包現在可以用於 Owner 指定工程師的本機技術檢查。**不是 DB 全面驗收、不是上線許可、不是週一正式交付。** 工程師可回覆「可繼續」、「修正後繼續」或「暫停」，並列出範圍與阻擋。

本文件不外傳、不寄送、不讀新資料。若要交外部工程師，仍須核准分享範圍並製作白名單封裝；不要傳整個 repository、私有 outputs 或登入設定。

## 一、這一版是什麼

- Claude 第 k 輪 run：`20261220-134205-9cdb1b`。完整回歸 105/106 PASS、0 FAIL、1 SKIP；M1–M4 UNRUN、READY NO。
- manifest：363 檔，SHA-256 `4f8e5991158f5024962c47b7be8e82524a0b33d71c69fe5cf7c67273aebb1bc0`。Codex 獨立逐檔吻合，345 份程式快照吻合。
- 工作樹包含未 commit 的 Phase 2 檔。**只 clone 或看 HEAD 不能重現這一版。** 清單見 [REPRO-MANIFEST.csv](../../../UNBUNDLED-REFERENCES.md#ref-5eea97d3408e00ad)。
- **後續續作提醒：** Codex 再查時兩個 Server 入口檔已在 Claude 續修中，k 清單不再與整個目前工作樹吻合。本文的 catalog／SQL 證據仍是 k 凍結基準；要重現整套必須取得該版凍結檔或等下一輪 manifest，不可用舊報告替新程式背書。見 [本機查證註記](../../../UNBUNDLED-REFERENCES.md#ref-a1a8c334b85e1713)。
- 使用本機 PostgreSQL 17.12、合成資料；沒有 Supabase 專案或真業務資料。
- 2306 欄來自既有凍結表頭快照，本輪未重新讀 Live 表頭。可驗的是「快照各欄都有處置」，不是「12/20 現行 Live 每欄已重新核對」。
- 目前實際是 32 組 migration（0001–0033，0019 空號），79 張表、138 個 view，涵蓋 raw／staging／core／jobs／outbox／audit 及出貨工程表。不是以前 142 表設計稿的全量落地。

## 二、先看這五份

| 內容 | 入口 | 工程師應核對 |
|---|---|---|
| 真 PG 與 SQL 靜態模型比對 | [CATALOG-VS-STATIC.md](../../../UNBUNDLED-REFERENCES.md#ref-d05aa7dc1a625df5) | 32 組 migration 都套入、0 無法解釋差異；工程約束不能冒充已驗業務約束 |
| 來源欄位去向 | [COVERAGE-SOURCE-COLUMNS.csv](../../../UNBUNDLED-REFERENCES.md#ref-22e2634fc36b087e) | 2306 欄逐列有去向，463 核心／1843 staging；不是每欄都已完成轉型或精簡 |
| 目標欄位與約束 | [COVERAGE-SCHEMA-COLUMNS.csv](../../../UNBUNDLED-REFERENCES.md#ref-fc03db3b6fb96515)、[KEYS-CONSTRAINTS.csv](../../../UNBUNDLED-REFERENCES.md#ref-289fa2d96ac9873e) | 欄位、來源與 system 欄區分；PK／FK／CHECK 的用途、哪些是工程不變式、哪些還缺業務資料證明 |
| 4B／六欄 gate | [KD 相容矩陣](../../../UNBUNDLED-REFERENCES.md#ref-fd9eee5cbc7a0226)、[0033 migration](../../../UNBUNDLED-REFERENCES.md#ref-54fac959904e38d7) | 歷史保留、舊不相容 D4 操作入口拒絕、六欄仍 OPEN、PLACEHOLDER 與 D1 NORMALIZE 殘餘缺口 |
| 逐項結論 | [DB-REVIEW-SIGNOFF.csv](DB-REVIEW-SIGNOFF.csv) | 結論／工程師／日期／證據全部由人填，不預先核准 |

## 三、現在可以確認的範圍

1. **結構可重現：** migration 依序建置、局部撤回與重建；來源原值、表頭版本、batch、lineage 保留。撤回測試只在合成拋棄式 DB，不是正式資料回復演練。
2. **欄位覆蓋：** 每個來源表頭有紀錄；staging 保留不等於完成業務正規化。core 商業欄多為 text 候選，型別核准仍 0。
3. **交易機制：** 合成出貨的預留、取消釋放、Confirm 扣帳、收據與 outbox 交易；冪等、版本衝突與未知結果，不等於 Drive／Gmail 跨系統 ACID。
4. **規劃防護：** 0033 拒絕已知不相容 D4 選項，保留歷史。只是操作入口防護，comparison 函式的 COMMENT 不是 DB 權限邊界。
5. **去重機制：** 只能審分類／HOLD／歷史保存設計；真實重複數、業務鍵與是否可合併尚未驗，沒有刪除重複列。

Codex 本輪獨立檢查：catalog 14/14 情境、0033 gate 20/20、授權讀取 14/14，三套 PG 清理 PASS；非 DB 契約與 promotion 測試 60/60。與 Claude 的完整回歸分開計數。

## 四、必須保留的限制

- **權限 P1：** 建立與取消草稿的 status HTTP 路由仍呼叫未綁定 actor 的舊查詢；舊 Confirm 函式也待收斂。不能簽整條 Server 安全就緒，不阻止先做 SQL 結構覆核。
- **來源可信度 P1：** decisive 欄位的 PLACEHOLDER 尚未阻止規劃；D1 NORMALIZE 在儲存正規化／決策核准前的 operational 使用時點未封好。不能把 staging 比較結果當正式需求數。
- **真資料驗收：** 0 業務列、0 核准語意型別，六欄 OPEN。業務 FK／唯一鍵／數量精度與既有資料相容性沒有資料證明。
- **Supabase：** RLS 表與 policy 都是 0。這是目前候選模型，不是已經做了存取隔離；不能開放瀏覽器或匿名 API 直接連這個 DB。
- **環境／UI：** Sandbox、UAT12 與三目錄未完成對齊；真 DOM 是合成 harness，正式頁面未接線。

## 五、同一電腦上重現

在 Main 根目錄執行，一次一套；先確認沒有其他 Phase 2 DB 測試。這個 wrapper 使用與本輪共用的 PG lock，只碰新建合成 DB，開始前 root 必須空；有鎖或清理不明就停止，不刪鎖或強殺程序。

```powershell
node outputs/phase2-k-codex-review-20261220/run_pg_review.cjs catalog
node outputs/phase2-k-codex-review-20261220/run_pg_review.cjs gate
node outputs/phase2-k-codex-review-20261220/run_pg_review.cjs readonly
```

這會在 `engineer-reruns/` 的新目錄新增測試 log，不覆蓋本次 Codex 結果。仍建議先以 manifest 核對後使用獨立審查工作樹。不要同時執行，不改測試期望以湊 PASS。

完整重現／另一台電腦：依 [M1–M4 指令](../../../UNBUNDLED-REFERENCES.md#ref-e07c01399362c505)取得明列檔案和核准工具。該文件有歷史骨架文字，以最末「整合者填入第 k 輪」及本文件明確限制為準；正式外部封裝尚未完成，缺工具或存取就記 UNRUN。

## 六、如何判斷是否繼續

- **可先繼續：** 工程師認同 raw／staging／core 分層、欄位可追溯及 migration／交易方向，並已列清剩餘阻擋，可讓 Claude 修工程問題、補主線與準備資料驗收。
- **不可因此繼續：** 不可部署、匯入真資料、執行 writer 切換、刪列／合併、批准六欄、開正式角色或把這包暴露成正式 Supabase API。
- **真資料下一關：** Owner 另行核准 [X1–X6 匯出範圍](../../../UNBUNDLED-REFERENCES.md#ref-1c1a170c3826bc24)、來源、下載者、保留期限。這 100 個表頭只涵蓋 18 個 core 欄；其餘 445 個 core 欄仍需獨立最小授權申請，不可說 X1–X6 等於全部 DB 已驗。

工程師最後請寫：`可繼續／修正後繼續／暫停 | 限定範圍 | 阻擋 | 證據 | 姓名與日期`。Owner 的業務選項與資料／分享授權另外處理。
