# 現況、證據與限制

| 項目 | 本包能證明 | 尚不能聲稱 |
|---|---|---|
| Server 結構 | TypeScript API、principal／policy、Supabase 讀取 adapter 與前端外框有實碼 | 全系統已移植或已正式部署 |
| SKU Details／Handbook | 唯讀路由與投影已有候選，包含合成測試 | 本次已用真登入完成 DB 數據端到端驗收 |
| 寫入 | 記憶體 store／writer 模型存在，實際 read composition 未注入 write store | 正式 Supabase writer、交易與全部角色 RLS 已通過 |
| Google OAuth | 有過真實登入歷史；早期回應 NOT_PROVISIONED；Owner 後來回報 Dev 首位管理員後檢通過 | 最新外框的 OAuth → active principal → DB read → 權限完整鏈已驗收 |
| DB 定義 | 附具名 schema／RLS／RPC 候選原始碼 | 本次直接讀雲端證明逐字相符 |
| Live | 此包只在 codex/local-server 的審查目錄；完整版本先經 Sandbox | 這個 commit 把 Live 改成 Server 或觸發資料遷移 |

來源為固定的 Shell4 離線候選；原始176檔完整性已逐檔核對後才選取。舊報告的28新增／392回歸是歷史結果，不冒充本輪重跑；本輪選定測試另見 `CHECKS.json`。

保留原相對路徑／imports。環境參照、email、字面 GS／Sheet 網址去識別化，逐檔變化見 `SOURCE-MAP.json`。不是從正式環境匯出的資料包，不含 .env、使用者 session、API 金鑰、原始業務列、登入日誌、Runtime PID 或 Owner 圖片／工作簿。

五組測試的 principal、Supabase fetch、資料列均為替身或合成資料。SQL 只是文字檔；沒有送到 DB。未複製的一次性0007、seed／rollback、私密操作包、完整歷史測試與證據不屬於本次最小審查包。記憶體 writer 的來源有附，但需要私密／未納入 fixture 的原測試沒有改斷言或冒充已跑。

其他29個選單、Regional、價格、庫存、Shipment、Snapshot、正式排程等均不因本次公開而接線。環境啟動／登入／SQL／DB／GS／部署仍需另案處理。
