# C：三模組可讀與可寫欄位契約補齊

唯一目標：用Codex新固定的Server參考來源，補齊三模組欄位/版本/敏感投影與事件映射，特別是產品特色；不實作產品、不重做全事件。

另讀本層OWNER-DECISIONS.md：PO工廠號碼/收貨/批次月份已答，僅作相依註記，不直接把尚待B出稿的PO新表頭寫進事件。不要重問A/B已答內容；不因PO另卡延誤三模組欄位契約。

先讀Local Server/docs/phase2/GOALS-AND-OWNERSHIP.md、本層REVIEW-AND-NEXT.md。工作樹events、claude/p2-events-review-r1；先驗010376083f8de402009710731da22975c8c47020與MANIFEST73cfadd5e48d00354644af7d2f3d3720d75a475d8ce963dec2a78018e771af92。不重設舊證據。

只寫本房docs/phase2/prep-r1/events/**與room-c.js。具名唯讀本層inputs/SOURCE-INDEX.json與inputs/C列出的8個檔案，不讀MVP或其他房的可變工作樹。可固定副本到本房sources並記雜湊。

## 核對口徑

- H1–H4不重問。SKU主檔包含既定價格欄只有PM維護；管理員也不藉匯入/手冊繞過。產品特色PM與管理員維護、全部角色可讀。H3僅四個已答屬性，不把狀態欄當任意停用權。H4曾實際送出的甲乙可取消，角色/退回/可信歷史條件保留。
- 新來源是sku-three-module-mvp-1的固定參考，非已安裝Server或完整真DB writer。其舊policy含PM/admin共用SKU寫權，與最新H2不同，不能覆蓋Owner答覆。sku-store-memory是合成交易，不是真DB。GET拒寫入口不代表未來核准的寫入永遠不能做。
- Product Features已有sku-writer.ts中的欄位與series/language/expected_updated_at等契約可查；不因舊GS沒寫入函式、372事件沒舊ID，就把新增Server功能當不可設計。逐欄區分來源確定、Owner角色確定、新Server候選、實際持久化尚未完成。新事件ID僅提案，原372不改。

## 交付

1. 先列三模組Read實際投影及敏感欄對照；Regional仍有站點作用域，不因「全部可讀」就讀全部站點/原始資料。列出三模組共用來源版本的相依，不另外定義一套ID。
2. 補產品特色新增/修改欄位、父層series、語言唯一性、版本衝突、防重與拒絕跨表欄；已有來源的欄不再空白標SOURCE_REQUIRED。若來源不涵蓋手冊摘要的人工修改，繼續獨立待定，不假造欄位。
3. 對H3狀態欄與各寫入列出「欄位允許」以外的值驗證缺口：日期/URL/金額/狀態枚舉與停用衝突。沒有來源不宣稱已可套用，不把只檢查key的試算寫成完整驗證。
4. 更新MVP-CONTRACT-MAP、事件索引/員工驗收表及測試；原案例保留，調整期望逐筆記Owner/來源依據。可信送出歷史、稅務、B通知契約仍另列依賴，不擴成全系統補件。

每個確認節點更新本房簡報，完成review；最終不代簽。不改Server/DB/RLS/其他房/中央Roadmap，不讀Live或執行SQL；只本機commit，不push/merge/部署。回報可實作/仍待來源/未跑範圍後停止。
