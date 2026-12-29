# 公開副本與原候選的差異

目標 repository 為公開 repo；`codex/local-server` 分支也不是私密分享。此包只含允許公開的程式碼與合成測試，不含正式業務資料、帳密或真實登入紀錄。

- 固定 Dev 專案參照改成合成 review 參照，沒有公開原目標設定。
- email 字面值改成穩定的合成身分；相同輸入跨檔案使用相同對應，不改角色或 capability 規則。
- 若有字面 GS／Sheet 網址，改成 example.invalid；不提供可操作的正式端點。
- 原始 Local 候選與其176檔封存不變。`SOURCE-MAP.json` 列出納入來源的原始／公開副本雜湊，以及哪些檔案經上述轉換。
- 未附 .env、runtime、node_modules、PID、raw API／OAuth／AX／稽核日誌、Owner圖檔或0007。第三方 SDK 與授權文字一併保留，SDK 檔未改。

安全掃描的 JWT／key 命中只允許已逐項確認的合成負向／遮罩測試：principal adapter 的固定 SYN token、config 的 S01／S02 遮罩測試 token，以及明確假 secret-key 反例。它們不是可使用的 session／金鑰；不使用整個 test 目錄放行規則。初次掃描的兩項遮罩案例命中與精確分類紀錄保留在 Local 私有證據中，沒有放寬其他命中。

本輪重新跑五組合成測試76/76、TypeScript strict與相對 import 完整性。第一次檢查器將 CommonJS 的合法頂層 return 當成 Script 語法錯誤；已改為 CommonJS 包裝檢查，未改產品或測試斷言，前次紀錄保留。這不是 OAuth、實際 Supabase、完整舊回歸或正式環境驗收。
