# 站點與倉庫主檔

<a id="live-network-20261221"></a>
## 本輪唯讀核對

2026-12-21 依 Owner 指定的兩個分頁讀取。名稱顯示採 `marketplace_display_name` 與 `warehouse_name`；不以 ID 或代碼作顯示名，不以名稱猜測庫存所有權或服務範圍。

來源：[站點主檔](https://docs.google.com/spreadsheets/d/1EMe9l6ow0-OZkNY9ZP6IxHk84YGs5bqD5nVKHOPt-Kk/edit?gid=1761449746#gid=1761449746)、[倉庫主檔](https://docs.google.com/spreadsheets/d/1EMe9l6ow0-OZkNY9ZP6IxHk84YGs5bqD5nVKHOPt-Kk/edit?gid=1849599074#gid=1849599074)。活頁簿回報 modified_time `2026-12-21T03:23:39.093Z`，這不是逐列修改時間或交易快照證明。

## 實際站點：16個

同名跨國／跨公司仍分列，不做去重；以公司與國家作上下文，名稱欄保持主檔原值。

| 公司 | 國家／區域 | Marketplace display name |
|---|---|---|
| ResUS | US | Amazon |
| ResUS | US | EBay |
| ResUS | US | Walmart |
| KM | US | Shopify |
| KM | US | KM Amazon |
| KM | CA | KM Amazon |
| KM | US | KM Walmart |
| KM | US | Wayfair |
| KM | US | Target |
| KM | US | Newegg |
| ResTW | UK | Amazon |
| ResTW | EU | Amazon |
| ResTW | CA | Amazon |
| ResTW | JP | Amazon |
| ResTW | AU | Amazon |
| KM | US | Target Plus |

KM 8、ResUS 3、ResTW 5。KT 沒有出現在本次站點表，不推定永遠沒有站點。EU 是主檔原值，不由本輪拆國。站點存在不等於已驗證 Listing、啟用資格、履約／倉庫映射或即時庫存。

## 海外倉：12個

| 公司 | Warehouse name |
|---|---|
| ResUS | WINIT US |
| ResUS | AMZLG&S INC |
| ResUS | AMZLG&S_Like New |
| ResUS | WINIT US USWC |
| KM | KM AMZLG&S_Like New |
| KM | KM AMZLG&S INC |
| KM | KM WINIT |
| KM | KM WINIT USWC |
| ResTW | WINIT CA |
| ResTW | WINIT UK |
| ResTW | WINIT DE |
| ResTW | WINIT AU |

以上主檔 `warehouse_type = 3PL`；不把相似名稱合併成一個庫存帳，也不從 Like New 字樣代替倉庫用途契約。

## 工廠：2個

| 公司 | Warehouse name |
|---|---|
| ResTW | CN侑鑫 |
| ResTW | TW勝一 |

兩者 `warehouse_type = FACTORY` 且 `is_factory_warehouse = TRUE`。上述14個非FBA紀錄的 `is_active` 均為 TRUE；本輪未測實際出貨／收貨資格。

## 排除與讀取邊界

- 倉庫名稱欄讀回439個非空紀錄，按 `warehouse_type` 排除425筆FBA，保留12個3PL與2個FACTORY。依欄位值排除，不以名稱含 Amazon／Walmart 推斷。
- 沒有刪除或隱藏 Live DB 的任何紀錄。FBA 排除只適用此名單展示；平台倉庫存仍是 Platform Fulfilled 計算的一部分。
- 讀取範圍：兩表 metadata／row1；`marketplaces!B2:E200`、`warehouses!C2:E982`、`warehouses!H2:I982`。沒有讀庫存數量、地址、聯絡人、Email、電話、密鑰或其他業務表資料列。
- 本次名稱欄讀取授權不延伸成 X1–X6 或全庫資料匯出授權。未改Google Sheet、未改分享、未外傳、未 commit／push。
- 本地簡報含具名工廠／合作倉庫；將來發布工程師版或外傳前須依分享白名單再審，不把這份名單默認公開。
