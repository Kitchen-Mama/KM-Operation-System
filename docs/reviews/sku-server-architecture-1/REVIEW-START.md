# Ace：SKU Server 架構審查入口

這是目前 Local SKU 候選的去識別化原始碼審查包，**不是正式功能上線，也不是請你執行 SQL 或啟動服務**。本目錄位於 `codex/local-server`；既有 Live 首頁、GS、DB、排程與部署設定都不會因此切換。

固定路線：[各自分支 → codex/local-server → Sandbox 驗收 → Live](../../phase2/DELIVERY-ROUTE.md)。第二階段不直接合併 main。

## 建議閱讀順序

1. [狀態與邊界](STATUS-AND-SCOPE.md)：先分清楚已接線、記憶體替身與尚未驗收。
2. [server/src/full-api-compose.ts](server/src/full-api-compose.ts)：實際讀取版如何組裝。
3. [server/src/app.ts](server/src/app.ts)：HTTP 路由、輸入限制、認證與權限閘門。
4. [server/src/principal-supabase.ts](server/src/principal-supabase.ts)、[policy.ts](server/src/policy.ts)：使用者身分與 capability。
5. [server/src/sku-source-supabase.ts](server/src/sku-source-supabase.ts)、[contract/projection.ts](server/src/contract/projection.ts)：DB RPC、欄位投影、分頁與 revision 一致性。
6. [前端 HTML](frontend/shell/live-shell.entry.html)、[session](frontend/km-sku-session.js)、[API adapter](frontend/km-sku-api-adapter.js)、[workspace](frontend/km-sku-workspace.js)、[UI](frontend/km-sku-workspace-ui.js)：沿一個 SKU 讀取流程看前後端分工。
7. [DB 定義與狀態](DB-STATUS.md)，最後依 [審查清單](REVIEW-CHECKLIST.md) 回報。

## 目前資料流

Google 登入由 Supabase Auth 處理；前端取得 session 後，以 Bearer token 呼叫同源 TypeScript API。API 透過 principal adapter／capability 確認使用者，再用使用者自己的 token 呼叫 Supabase RPC；資料讀取另檢查 RLS、欄位投影與 source_revision。不是前端拿 service-role key 直接改 DB。

目前實際讀取 composition 只有 SKU Details、SKU Handbook／Product Features。其他 Live 模組並未一起移植。`interactions-compose.ts` 與 `sku-store-memory.ts` 的寫入是合成記憶體模型；不能把它視為 Supabase 寫入已完成。

## 本次請你判斷

先看架構是否適合繼續：認證／權限信任邊界、API 與資料存取分層、RLS／欄位權限、跨頁一致性、前端耦合，以及將來真實 writer 的交易邊界。不要等全部 DB 精簡完成才開始看，也不必一次審完整個舊 Live 系統。

請先回報阻擋與風險，不直接改正式環境。Owner 與 Codex 是最終驗收者；本包不是任何人的代簽。

## 測試入口

使用 Node 24.14 以上，在本目錄執行：

```powershell
node --require ./tools/offline-guard.cjs ./tools/run-review-tests.cjs
```

只有五組合成單元／契約測試，不開埠、不連 DB、不跑 OAuth、不執行 SQL。這不是完整平台驗收。不要執行 `server/scripts/start*.ts`、任何 SQL、bootstrap 或 seed。TypeScript 的離線檢查結果見 `CHECKS.json`；不需要為了閱讀而安裝工具或提供任何金鑰。

來源固定、去識別化差異及完整檔案雜湊列於 `SOURCE-MAP.json`、`SANITIZATION.md` 與 `MANIFEST.json`。原 Local 候選未修改。
