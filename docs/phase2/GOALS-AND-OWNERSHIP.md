# 第二階段唯一主線：四個目標與分工

最新發布約定（2026-12-30）：Owner 本輪明確要求把核對完成的中央任務、3D 簡報與 Roadmap 發布到 codex/local-server。先本地整合再小批發布；三房不自行 push，週報排程不自動 Git push。下文歷史收件狀態以 CURRENT-TASK-STATUS 及 coordination-r3 最新節點為準；不是額外產品或部署核准。

來源：Owner本輪確認。這是工作範圍與協作定調，不是新增業務規則、權限或環境操作授權。

## 四個目標與完成標準

| 順序 | 目標 | 完成標準 | 不代表／不做 |
|---|---|---|---|
| 短期、最高優先 | SKU Details、Product Features、SKU Regional Details三模組MVP | 畫面→Server API→DB讀取/允許的新增修改；資料持久化、關聯、必要欄位、既有核准權限與錯誤/版本/重送驗證；工程與Owner具名驗收 | 假資料展示不算DB接通；合成通過不算真OAuth/RLS；不順便實作出貨/下單 |
| 中期、可並行 | 所有DB欄位架構精簡定調 | 表/欄Spec、用途、型別、PK/FK、必填/預設、唯一性、舊欄去向及匯入對照；每項區分已定/提案/待來源 | 不要求全DB審完才做三模組；不直接刪Live表頭、建表或搬資料 |
| 中期、可並行 | 全部互動事件定調 | 角色、動作、作用域、可改欄、審批、職務分離六欄，對上狀態、按鈕/API、內部步驟與正負驗收案例 | 候選不等於授權已部署；工程控制不硬填業務權限 |
| 長期、有門檻 | 工程審查後逐模組實作 | Ace先審MVP架構與相關定調契約，再以出貨/下單等單目標卡逐一實作/驗收；每模組做必要相容檢查，最後全流程整合驗收 | 不等最後才首次做相容；不全系統一次移植，不跳過Sandbox/Live核准 |

Regional是功能/畫面名稱，資料權威為marketplace_skus，不另建sku_regional_details。Product Features/Handbook沿用既有product_features與product_series關聯，不另造重複主檔。

## 唯一執行人與互不干擾

| 人／房間 | 本輪唯一責任 | 可寫範圍 | 不可做 |
|---|---|---|---|
| Codex | 三模組MVP產品接線優先；來源固定、整合、獨立覆核；同步中央簡報 | Local新MVP候選、自己覆核包、中央協調/簡報檔 | 不把Claude自測當獨立覆核；不部署或擅改Live |
| Claude A | Carrier主檔/服務/時效/班次/費率五表契約；A5交接完整性。通過後再另卡擴主檔/字典範圍 | carrier工作樹的docs/phase2/prep-r1/carrier/**與本房room-a.js | 不擴報價引擎、不實作MVP、不改B/C或中央共用資料 |
| Claude B | 業務DB精簡：路線、工作/文件、採購、裝箱、Regional/稅務相依；跨表/舊欄/實作影響契約 | consolidation工作樹的docs/phase2/prep-r1/consolidation/**與room-b.js | 不改MVP API/UI，不自選通知或舊狀態，不把554未判引用算完成 |
| Claude C | 專職全部互動事件與六欄定調；員工作業視角、條件/欄位/狀態/事件→API與驗收表 | events工作樹的docs/phase2/prep-r1/events/**與room-c.js | 不改DB欄位、Server或他房模型；不因缺版本證據就新增44個DB欄 |
| Owner | 業務規則/待決事項與最終業務驗收 | 具名決策、驗收回報 | 不被要求代做工程來源查證 |
| Ace | 技術架構、資料一致性/權限與實作前工程審查 | 審查回報；實作授權另定 | 工程審查包不是部署核准 |

A/B後續要涵蓋尚未分派的DB領域，先由Codex列具名表與單目標卡再指派；目前不因「所有DB」授權廣搜、全面重設計或兩房同時改同一張表。

## 合作與交接

1. A/B維護各自欄位Spec與DB契約；C只引用已固定版本做事件映射，不直接改A/B。MVP相關缺口優先單獨列給Codex，不等整包DB定案。
2. 相依以交接表列來源commit/MANIFEST、表/欄或事件ID、確定度、影響、需要哪一房；跨房透過Codex固定副本。未定就具名拒絕/待決，不默補欄位、角色、狀態或規則。
3. 每卡只有一個目標，依序執行；新確定節點即更新自己的room檔，不到整輪結束才一次補。三房不寫中央共用檔；Codex覆核後同步。
4. 候選交付設review；尚未完成的必做項blocked。Owner/Codex/Ace驗收不代勾，測試/未跑/來源缺口分開記，不以檔數或表數冒充完成率。
5. 每房只本機commit。push須當輪另行明確核准且依倉庫治理交由Owner執行；不把歷史push指令當核准。整合路線：自身分支→Codex覆核→codex/local-server→第二階段完成→Sandbox驗收→Live。

## 共通停止邊界

第一階段Snapshot已測試通過、暫時封包，不改其GS/表/排程。第二階段本輪不讀寫Live、正式函式/排程、SQL/DDL/RLS/回填或通知外發，不啟動會連雲端的舊入口，不讀憑證。真DB/登入/驗收環境另具名核對授權；沒有未核准的自動push、部署或跨環境升級。

中央唯一進度入口：[Local任務簡報](../system-handbook/web/tasks.html)。歷史MVP/快照優先文案保留為歷史，以本文件與CURRENT-TASK-STATUS最新節點為準；保留原任務ID與個人筆記/勾選，不清空localStorage。

主管另看[專案 Roadmap](../system-handbook/web/project-roadmap.html)與 Monday WBR 書面摘要。各房仍只更新本房簡報與具名交接，Codex 據證據更新中央主管摘要；不讓三房互寫 Roadmap。週報列本期成果、待驗收、阻擋 / 責任人、下一步及待決，來源時間明示，不把候選數量當完成率。定時週報僅是指定 Monday 專案進度發佈，不是 Git 自動發布核准；已覆核內容才交 Owner 人工推 codex/local-server。詳[維護規則](../system-handbook/WBR-REPORTING-RUNBOOK.md)。

## 最新收件，不等於通過

- A5：Owner回報12885382、MANIFEST191533f24cc4531507af80e1c92c0526b4870848a18cea49493f2f0401cacc33；自報152/85/12/9，待Codex獨立覆核。
- B r6：829cc400dc612d2ca10adc47fc9f250a09b1d5eb、MANIFEST583adb56caeb5eadb09c0a22732b9811e813d2732489d840e7561eb6f13d9243；自報162/51/53/11/96/9，待獨立覆核。
- C R6：051b081613fbf54c2651249819eca638af41d168、MANIFESTb9ba61539e38aed2595e4032a13281f4c6dfe55f19c2ed5f2c4702168b871b57；自報98/299/9，待獨立覆核。Owner本輪已答N7案例「甲、乙都可以」，取代只認最後送出者的候選；可信送出紀錄仍待工程證據，詳coordination-r1/OWNER-N7-RESOLUTION.md。

完整房間補充指令：[A](coordination-r1/CLAUDE-A.md)、[B](coordination-r1/CLAUDE-B.md)、[C](coordination-r1/CLAUDE-C.md)。它們收斂現有工作，不要求三房重做所有舊卡。
