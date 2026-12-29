# DB 原始碼閱讀範圍

**只讀程式碼，不執行。** Supabase Tables 截圖只能輔助辨識，請以以下定義檢查關聯、RLS、欄位權限與 RPC。

| 檔案 | 要看什麼 | 狀態 |
|---|---|---|
| [0001](db/0001_sku_six_tables.CANDIDATE.sql) | 六張 SKU／法人／市場／系列／特色表的欄位、PK/FK、型別 | 固定候選定義；本輪未讀雲端比對 |
| [0002 v4](db/0002_access_control.v4.CANDIDATE.sql) | 使用者、角色、站點授權、邀請、稽核、km_my_access／兌換與 session 判定 | 固定候選定義；不能以本人登入推論全角色通過 |
| [0004](db/0004_sku_read_policies.CANDIDATE.sql) | SKU 一般讀取 policy／欄位 grants | 候選；需核對 API capability 與投影 |
| [0005](db/0005_sku_consistent_read.CANDIDATE.sql) | revision 與一致性分頁 RPC、權限與失敗分類 | 候選；本輪僅合成 RPC 模型驗證 |
| [0101](db/proposals/0101_marketplaces_drop_fulfillment_model.PROPOSAL.sql) | marketplace／listing 模型調整 | 提案，不是已採用／已執行 |
| [0201](db/proposals/0201_sku_writer.PROPOSAL.sql) | 未來 writer 與交易介面 | 提案，不是真實 writer 已接線 |

Owner 曾回報 Dev0007單次首位管理員提交及後檢10/10；這不是要求重跑，也不代表以上全部雲端定義已由本輪重新驗證。0007與seed未納入此審查包，請勿自行補執行。Live 仍沿用既有 GS／Sheet，與這裡的 DB 候選分開。

階段二 Regional 已併入 marketplace_skus，不另建 sku_regional_details；兩張稅務表與精簡 Snapshot15欄屬後續設計，不在目前真實 read composition 中。請勿把尚未串接的目標設計當成已實作 schema。
