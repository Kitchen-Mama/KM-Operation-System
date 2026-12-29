(function(r){'use strict';r.KMPhase2Rooms=r.KMPhase2Rooms||{};r.KMPhase2Rooms.b={revision:'b4',tasks:[
 {id:'P2B-ROUTES',status:'review',workComplete:true,summary:'五張表都保留，畫面併成範本頁與出貨路線頁。舊欄 128/128 有去向；最終候選 119 欄，含 3 個未准提案欄。已確認路線只限 Admin、COO 修改。待覆核，未套用。',evidence:'docs/phase2/prep-r1/consolidation/ROUTES.md'},
 {id:'P2B-JOBS-DOCS',status:'review',workComplete:true,summary:'最終留工作與文件兩張表，共 47 欄，零新增；兩張舊表 60 欄唯讀保留，其中 16 欄在新表頭沒有對應。接受、出貨承諾、文件成功三件事分開。實際表名與狀態值待工程回答。',evidence:'docs/phase2/prep-r1/consolidation/JOBS-DOCUMENTS.md'},
 {id:'P2B-PROCUREMENT',status:'review',workComplete:true,summary:'需求單與 PO 共用一筆主檔與系統 ID；日常 10 張表變 8 張，2 張舊需求表轉唯讀歷史。舊欄 359/359 有去向，站點來源不刪。全站重新分配只寫契約，未接線。進位多出 18 件等 4 題待 Owner 決定。',evidence:'docs/phase2/prep-r1/consolidation/PROCUREMENT.md'},
 {id:'P2B-PACKING',status:'review',workComplete:true,summary:'人工裝箱分草稿、檢查、確認三步，由 Shipping Plan Review 開始，草稿不動庫存。現在不新增表；箱子與箱內容兩表只列選項。沒有規則的 SKU 配對只標示，不自動允許或禁止。',evidence:'docs/phase2/prep-r1/consolidation/PACKING.md'},
 {id:'P2B-REGIONAL-TAX',status:'ready',workComplete:false,summary:'Keep Regional on marketplace_skus and separate tax components from daily currency conversion.',evidence:'docs/phase2/prep-r1/consolidation/REGIONAL-TAX.md'}
]};})(typeof globalThis!=='undefined'?globalThis:this);
