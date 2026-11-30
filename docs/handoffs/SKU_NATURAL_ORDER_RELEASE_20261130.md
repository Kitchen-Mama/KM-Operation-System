# Site Inventory / Order Planning SKU 自然排序

日期：2026-11-30，Asia/Taipei。基準 Main：`4c3a13e9`。
Owner 本輪明確授權此窄修正測試後正常 push；不包含其他候選或 GAS 部署。

## 修正範圍

- Site Inventory：依 SKU 自然字母數字升冪顯示，例如 `CO2`、`CO10`、`CO1100`、`CO1150`。
- Order Planning（實際頁面檔案 `request-order.js`）：同樣排序，且在分頁前完成全體結果排序，不只是每頁各自排序。
- 使用 repo 已有頁面採用的標準 `localeCompare('en', {numeric:true, sensitivity:'base'})`，不自行撰寫數字解析器。
- 只排序 display copy；不改來源 array、資料值、SKU 文字/大小寫/前導零、計算/分配規則、Send Request、寫入或匯出順序。
- 同 SKU 跨公司/國家/Marketplace 仍是分開列；相同自然排序鍵維持既有相對順序。
- 固定 SKU 欄與橫向數據欄使用相同排序結果，不錯配數量或 row identity。
- 更新 Site Inventory route、Order Planning script 及 app entry cache token：`sku-natural-order-20261130-v1`。Tracking 自己的 route token 保持原值。

## 本輪實跑

| 項目 | 結果 |
|---|---|
| 新 `sku-natural-order-browser.cjs`，1440/390 | 61 checks，exit 0 |
| 同 browser 用 `--baseline` 載入 Main 4c3a13e9 的頁面程式 | 如預期 exit 1，原始未排序結果被攔下 |
| `inventory-site-switch-cache-browser.cjs` | 34 checks，exit 0 |
| `category-bar-rebuild.test.js` | 35 checks，exit 0 |
| `ir-render-pass-scope-s8-b3-r3-cp2p-r2.test.js` | 53 checks，exit 0 |
| `ui-order-planning-explicit-search-gate-f1-7m-ux-r1.test.js` | 19 checks，exit 0 |
| `tracking-live-marketplace.test.cjs` | 21 checks，exit 0 |
| `po200-release-cache.test.cjs` | 3 tests，exit 0 |

新 browser 測試使用真實頁面/renderers/row builders，在讀取邊界注入合成資料；包含 43 列、9 頁、分類/搜尋/國家篩選、相同 SKU 多站、後綴、大小寫、前導零、大於 JS safe integer 的數字片段、數量對齊、展開、來源 frozen/不被修改。所有對外請求攔截，沒有 live 寫入；離線 harness 沒有載入不相關的 CDN sales chart，不宣稱圖表已驗收。

截圖位於 `output/sku-natural-order-20261130/`，1440/390 已檢視。這不是 Production read/write 或完整站台 Live 認證。

修改既有 assertions：兩套 cache tests 對應新的 app entry token；category A23 改為抽取實際 renderer，確認 category render 在 filter 前，保留同一語義並避免綁定括號數量。無 assertion 刪除。

`APPS_SCRIPT_SYNC_REQUIRED = NONE`
`BUNDLE_REBUILD_REQUIRED = NO`
`SCHEMA_CHANGE = NONE`

## 驗收與後續整合

Pages 發布後重新整理，進入 Site Inventory / Order Planning 並 Search；確認 `CO1100` 排在 `CO1150` 前。
Order Planning 換頁後仍須是全體自然排序。既有欄位與操作不變。

Claude 不要重做此項。B/C、F4 等候選也修改 `inventory-replenishment.js` / `app.js` / `index.html`：整合時須手動保留本次兩個 renderer 的 display-copy sort、Main 的 Tracking 修正及新的 cache chain，不能整份用舊分支覆蓋。整合後重跑本文件列出的測試。

其他日期、PO-A/B、Receipt、B/C、F4、Chat 均未納入本次窄修正發布。回復本修正只回復 display sort 與相關 cache/tests，不需修改任何資料表。
