# Tracking Marketplace / Live Attention 窄修正

日期：2026-11-30，Asia/Taipei。基準：`ec68cccd`。
Owner 本輪明確授權本修正 commit 並正常 push；不包含其他候選整合或 GAS 部署。

## 原因與修正

- Attention 不是固定數字：原始程式從 shipment、route、event 及 ETA 推導旗標。但統計使用全部 shipment，清單使用篩選後的 shipment，造成國家篩選後數字與點選結果不同。
- Marketplace 選單直接讀取 shipment normalizer 已有的 `marketplace`，與公司、國家、承運商、運送方式、搜尋及 ETA 條件交集。空白不猜成 Amazon；`MULTI` 保留為原值，不假造各通路歸屬。
- Attention 使用與清單相同的條件，只排除 Attention 自己的選取。各 Attention 類別可能重疊，不可將它們相加當作獨立 shipment 總數。
- Received Today 仍是唯讀收貨統計，使用相同條件；不讓完成收貨的 shipment 回到 active tracking 清單。
- Scoped workspace 成功讀取不依賴 broad cache 是否已初始化。讀取失敗顯示錯誤，不降級至 mock。
- Legacy kill-switch 路徑只接受 `google-sheet`，拒絕 mock、未知來源，以及 loader 吞掉錯誤後保留、標記 `_apiFailed` 的舊快取。強制重新整理失敗不把舊數字當成最新讀取結果。
- 修改 map route token 及 app entry token；其他頁面及 importer token 保留原值。

## 本輪驗證

| 實跑項目 | 結果 |
|---|---|
| `tracking-live-marketplace.test.cjs` | 21 checks，exit 0；含舊版確實出現 count/list 不同的對照 |
| `tracking-live-marketplace-browser.cjs` | 37 checks，exit 0；1440 / 390、篩選交集、tile/count/list、mock 阻擋及讀取失敗 |
| `map-country-amazon-receipt-browser.cjs` | 26 checks，exit 0；含收貨回歸 |
| `map-selection-scroll-browser.cjs` | 10 checks，exit 0；實際 app shell 與選取 |
| `global-logistics-map.test.js` | 22 checks，exit 0 |
| `po200-release-cache.test.cjs` | 3 tests，exit 0 |

桌機與手機實際 WebGL 截圖已檢視，canvas 像素檢查非空白、資產正常、可拖曳；filter 不重建 canvas。
證據：`output/tracking-live-marketplace-20261130/`。瀏覽器使用合成資料、外部網路請求為 0；不是正式資料數字認證，也沒有對正式資料寫入。

`APPS_SCRIPT_SYNC_REQUIRED = NONE`
`BUNDLE_REBUILD_REQUIRED = NO`
`SCHEMA_CHANGE = NONE`

## Owner 驗收

GitHub Pages 更新後重新整理 Tracking，展開 Map Controls，在 Company 下方選擇 Marketplace。
選擇國家與通路後，比較 Customs Clearance 數字與點選後清單筆數；使用 Clear Filters 可還原。
後端失敗應看到錯誤，而非一組備用數字。此發布不宣稱修正資料庫本身錯誤的 ETA、route 或 event。

## 給 Claude

不要重做這兩項，不要以舊版 `global-logistics-map.js`、`app.js` 或 `index.html` 覆蓋本修正。
日期、PO-A/B、B/C、Chat、F4 仍為獨立候選；本次窄修正沒有核准它們推送或部署。
後續整合 S1 / S2 時手動保留 Marketplace、同條件 KPI、live-only gate 及新的 cache chain，並重跑本文件的六套測試。
