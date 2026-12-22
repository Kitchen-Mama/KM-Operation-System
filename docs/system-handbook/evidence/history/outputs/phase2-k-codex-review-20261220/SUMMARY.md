# 第 k 輪 Codex 覆核與下一關

## 結論

**現在可以請工程師先做 DB 結構／migration／交易機制的限定覆核，據此判斷能否繼續本機開發。不能簽完整 DB、Supabase 或上線驗收。**

入口：[ENGINEER-DB-REVIEW.md](ENGINEER-DB-REVIEW.md)，附 [12 項簽核表](DB-REVIEW-SIGNOFF.csv)，結論欄全空。下一輪見 [CLAUDE-NEXT.md](../../../UNBUNDLED-REFERENCES.md#ref-608b5dce9203734b)。本機檢查包不代表已外傳或核准外傳。

## 實際證據

| 執行者／檢查 | 結果 | 限定範圍 |
|---|---|---|
| Claude 唯一完整回歸 | 105/106 PASS、0 FAIL、1 SKIP；56 套 PG 清理 PASS | M1–M4 UNRUN、READY NO |
| Codex 報告指標 | LATEST_VERIFIED | run 20261220-134205-9cdb1b，三份報告 hash 正確 |
| Codex audit_k.py | PASS | 345 程式快照、363 manifest 與工作樹吻合；159 工作表列、Owner 欄全空 |
| Codex P25 真 PG catalog | 24/24 步、14/14 情境 | 32 組 migration；catalog 與靜態結構 0 無法解釋差異 |
| Codex P35 真 PG gate | 32/32 步、20/20 情境 | 0033 升級／降版／再升級、歷史保留與拒絕不相容 D4 |
| Codex P34 真 HTTP＋PG | 54/54 步、14/14 情境 | 五條新 actor-bound 狀態查詢與版本讀取；不是全部路由已 actor-bound |
| Codex client／entry／readonly-static／promotion | 60/60 | 非 DB 子集，與上列分開計數 |

三個獨立 PG 套件都清理 PASS，自己的 PG／HTTP 已關閉，測試 root 空，鎖已釋放。未重跑全部 106 套，也未獨立重跑 KC 真 DOM；KC 凍結程式與報告證據已核對。

## 仍需修正，不能因綠燈放行

### P1：建立／取消草稿的 status 路由仍未 actor-bound

`phase2-local/e2e/src/adapter.ts:93`、`:96` 仍呼叫 `queryShipmentDraftCommandStatus`、`queryShipmentDraftCancelStatus`；`ship/src/query.ts:227`、`:254` 的收據條件沒有 actor_id。舊 `ship/src/confirm.ts:497` 的 `queryConfirmStatus` 也沒有 actor 綁定，但新 Confirm 路由已換綁定版。

因此「路由已改用綁定版」只適用新增五條，不適用七條全部。K11 只用五條結果查詢驗其他人，未把兩條舊草稿查詢納入同 actor 反例。這是本機候選缺口，不是已證明 Live 事故；列下一輪 P0，不需 Owner 再定業務規則。

### P1：operational planning 的來源可信度與正規化時序

0033 目前只排除 decisive ERROR cell，PLACEHOLDER 仍依文字判讀，可能把未知當可信空白再套 4B NEW。D1 NORMALIZE 直接正規化 staging 文字，未有對應落地／核准證據的 operational 使用界線。六欄仍 OPEN，不能用測試中的選項直接代替正式決策。

需新增工程 gate、明列 UNKNOWN／待處理原因，不默默把未知數量當 0，也不代 Owner 選 D1。舊 migration／歷史保留。

## 可由 Codex 技術確認的事項

- **卡 A 與卡 B 新增的五條查詢子步驟：限定技術通過。** observer 版本 stub 已移除；版本再驗、同 request 狀態恢復與拒絕回應有獨立真 PG 證據。整卡因兩條舊路由未修仍 doing。
- **0033 gate：限定技術通過。** 不相容 D4 操作入口拒絕、comparison／歷史保留；不是已批准六欄，也不是 DB role 邊界。`r-d2-technical-review` 整步仍未勾，新增較窄的已驗子步驟。
- **G06 新測試修正：可接受。** 7→10 加上 7 個缺來源列的包含斷言，保留零洩漏；另三列為 binding 不一致／未識別。程式未為湊測試改動，原失敗與 diff 保留。
- **B 舊期望／port：限定接受。** 新 status 路由取代舊「沒查詢」預期合理；loopback port 白名單增加指定測試區間，不是公開網路或取消 guard。
- **KC D01／D05b／DS3：限定接受測試設計修正。** 截字、完成順序與抵達順序、內部狀態與 request body 分別檢查；D04 截斷 body 與 pre-header drop 分開保留。真 DOM 本輪未獨立重跑，不新增整卡通過。
- **瀏覽器自動重送：** 只接受這個 harness／Chrome 下的觀察，不推廣成所有 POST 必然自動重送。Server 冪等不得依賴前端擋雙擊。
- **GS 統計裁定：** 原 379 是混合 ledger；其中 2 條 `shipment.externalOpsFact`、`pool.writerRegistry` 是 Server-only。新報表分成 GS 範圍 377＝7 可執行＋1 stub＋361 未移植＋8 restricted，Server-only 2 另列；原檔／ID 不刪改。783 函式的 84／4／3／682／10 是既有清冊，未在本輪逐函式重新驗證，不作完成率。

## 五線現況

| 主線 | 現況 |
|---|---|
| 同步 | Local Campaign 兩個 token 保留並納入 isolated entry；Sandbox／UAT12／前端配對未完成。控制 runtime 的既有阻擋未解除，本輪沒有雲端讀寫 |
| 資料夾 | 清冊與核准候選存在；完整 T3、逐項核准、搬移仍未完成，搬移 0 |
| 互動事件 | 159 列加註 13 列 harness 證據、18 列缺口；正式控制仍未實跑，295 UNKNOWN 不改標已驗，角色留 Owner |
| GS／Server | 授權版本讀取與狀態恢復已加，真 DOM 僅 harness；正式頁、Send PO／Drive／Gmail／收貨未完整移植 |
| DB | 2306 欄：463 core、1843 staging；32 組 migration、79 表／138 view。真資料 0、核准型別 0、RLS／policy 0、真正 Supabase 未驗 |

2306 是既有凍結表頭快照的覆蓋；本輪未重新核對現行 Live 表頭，不能擴張為最新雲端欄位完整性簽核。

## Owner 與工程師的工作分開

工程師現在可看本包並填限定結論；不需等 Owner 完整 RBAC。Owner 仍保留：X1–X6 範圍／來源／下載者／保留期限、六欄語意方案、角色範圍、外部分享與搬移核准。既有已定政策不重問。

X1–X6 只有 100 個來源表頭，覆蓋 18 個 core 欄；剩餘 445 個 core 欄不能假裝已驗。下一輪只為下一個主線切片準備最小追加申請，不把所有敏感欄位一口氣打包。

任務區更新 v17，仍 61 項；Owner 確認／已讀不代勾。新的 DB 工程師包放入原 ONE-C-06，不新增重複卡；草稿狀態 actor、PLACEHOLDER 與正式頁接線仍列未完成。本輪未 stage／commit／push／部署／讀業務列。

更新後：任務模型 30/30、簡報分層 10/10、瀏覽器 22/22（1440／390／320）全 PASS。新文件連結檢查 0 缺失，12 項工程師簽核均空白；技術準備沒有代替人工確認。細項見 [VERIFICATION.md](../../../UNBUNDLED-REFERENCES.md#ref-82fc103f3286346f)。

後續本機檔案／同步查證：見 [LOCAL-FILES-AND-SYNC.md](../../../UNBUNDLED-REFERENCES.md#ref-3053e47cb25cd483)。376 共用前端檔已吻合 main，index 5 個漏載引用與31個cache token已補，公開載入順序一致；不等於本機GS／環境或Sandbox全量完成。Claude續作使k快照的兩個Server入口檔發生漂移，未還原；舊k測試僅代表當時基準。
