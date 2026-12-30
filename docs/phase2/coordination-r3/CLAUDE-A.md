# A：精簡欄位的讀寫影響查證

單一目標：依本層最新OWNER-DECISIONS.md四題原文，交下一版更精簡但不損功能的完整欄位候選，並補靜態讀寫影響。這取代本卡先前「等Owner、不改候選」的安排。

先讀Local Server/docs/phase2/GOALS-AND-OWNERSHIP.md及本層REVIEW-AND-NEXT.md。工作樹仍outputs/phase2-claude-worktrees/carrier，分支claude/p2-carrier-r1；先驗367db862與MANIFEST c28b659e75408360fe50322d31923af145e49bfb9c58cf2cef567dbb8c49beb5。不重設、不改舊證據。

## 輸入與邊界

具名唯讀本層inputs/SOURCE-INDEX.json與inputs/A/兩檔；來源為已發布固定commit，不是Live當前狀態，也不是最新MVP。只可複製允許檔案到本房sources並記雜湊，不廣搜、不讀金鑰、不繞過拒絕。

只寫本房docs/phase2/prep-r1/carrier/**及本房room-a.js，不改其他房、MVP、中央共用資料或試算表。

## 作業

逐欄列lead_time_basis、schedule_name、carrier_type、avg_days、calendar_type、source_type、departure_type、schedule_timezone：資料層級、固定來源檔/函式/行、舊欄到新欄的映射、讀/寫/顯示/身份/匯入的用途、移出後替代與未覆蓋範圍。字串未命中不等於無消費者，泛型表存取和範本匯入也要指出邊界。

OQ-1～4已由Owner明確回答，不重問：carrier_type無用途、avg_days為承運商報值、運輸時效一律日曆日、截貨一律台灣時間。保留avg_days；carrier_type列延後候選，calendar_type與schedule_timezone列固定規則不重存。若a6原兩個移出前提成立，新候選為89欄，不是88；前提不成立就列出應保留欄與實際數量。

對兩個移出欄列可機器驗證的遷移前提與反例：非出發日起算的報價、舊班次名藏船名、來源空白、一對多、歷史版本；沒真資料只做合成案例。缺少的真資料盤點續列EG，不自行讀取或開新領域。

## 交付

新增MINIMAL-CONSUMER-IMPACT.md/CSV與CARRIER-MINIMAL-PROPOSAL-A7.md/CSV，附五表完整新表頭、逐欄用途/型別/關聯/必填/預設、舊欄去向、Owner已定與工程前提；已有來源的Spec可引用但逐欄可對照。不要覆蓋a5 Spec/a6封存、改選價程式、建SQL或改雲端表。舊測試不刪，新候選另驗欄數/固定規則/avg保留與缺口；更新本房簡報，完成review，最終不簽。只本機commit，不push/merge/部署，回報測試/未跑後停止。
