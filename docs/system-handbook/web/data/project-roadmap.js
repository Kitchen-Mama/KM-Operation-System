(function(root){'use strict';const data={
  version:'wbr-20261230-r3-branch',asOf:'2026-12-30',timezone:'Asia/Taipei',
  project:'KM 營運系統',phase:'第二階段：優先完成商品管理',health:'建置中，商品管理尚待實際操作驗收',
  owner:'Vic Zhou',cadence:'每週二 09:00（台北）',
  monday:{boardId:'18438234734',itemId:'13890258503',itemUrl:'https://kitchenmama.monday.com/boards/18438234734/pulses/13890258503',docId:'52249892',docUrl:'https://kitchenmama.monday.com/docs/18445898873'},
  publication:{status:'BRANCH_SOURCE',branch:'codex/local-server',verifiedCommit:null,roadmapUrl:null,sourceUrl:'https://github.com/Kitchen-Mama/KM-Operation-System/tree/codex/local-server/docs/system-handbook/web',label:'任務簡報檔案統一由 GitHub 更新；共享互動網頁尚未部署。週報摘要可從 Monday 查看。'},
  summary:'配給庫存功能已由專案負責人回報測試通過，暫時維持現行版本。接下來優先整合產品基本資料、產品特色及各站商品資料，減少重複維護。商品管理仍在建置，尚未完成營運同仁的實際操作驗收。',
  weekly:{
    overall:'目前先做商品管理；出貨、採購等功能將分批完成，不會一次全面切換。',
    done:['配給庫存功能已回報測試通過，現行營運維持使用。','物流及採購初稿已完成本輪檢查；本輪作業規則已由 Vic 確認，團隊將據此修訂。'],
    next:'先讓同仁能在同一處查看、新增及修改產品基本資料、特色與各站商品資料，再安排實際操作驗收。',
    blockers:'商品管理的資料保存與畫面操作仍待完成；物流及採購方案需依已確認的作業方式修訂，由專案團隊接續處理。',
    help:'本輪待決已回覆；接下來由專案團隊完成整理與功能驗證，暫不需同仁切換作業方式。',
    timing:'尚未承諾全面上線日期；每一批通過驗收後才安排使用。'
  },
  milestones:[
    {id:'P1',name:'配給庫存',state:'accepted',owner:'Vic / 專案團隊',result:'已回報測試通過，維持現行使用。',next:'有新問題再另行處理，不擴大改動。',gate:'維持日常營運，後續排程仍持續觀察。',target:'本階段暫告一段落',source:'../SNAPSHOT-OWNER-ACCEPTANCE-20261229.md'},
    {id:'M1',name:'商品管理',state:'doing',owner:'系統建置團隊',result:'產品基本資料、特色與各站資料的整合作業進行中。',next:'完成查看、新增、修改與保存，再交同仁試用。',gate:'資料保存正確、各角色只能做允許的操作，並經實際驗收。',target:'日期待驗收安排',source:'../CURRENT-TASK-STATUS.md'},
    {id:'M2',name:'資料精簡整理',state:'doing',owner:'資料設計團隊 / Vic',result:'物流報價及採購資料已有整理方案，尚待確認。',next:'去除可避免的重複，同時保留日常作業需要的資訊。',gate:'舊資料有去處，歷史紀錄可查，不因精簡而少掉功能。',target:'與商品管理並行',source:'../../phase2/coordination-r3/CLAUDE-B.md'},
    {id:'M3',name:'操作流程與權限',state:'doing',owner:'流程審核團隊 / Vic',result:'正在逐項確認誰可以看、修改、送出及核准。',next:'先核對商品管理，再接續其餘作業流程。',gate:'日常作業可完成，不會誤改別人的資料或跳過核准。',target:'與資料整理並行',source:'../../phase2/coordination-r3/CLAUDE-C.md'},
    {id:'M4',name:'工程師檢查',state:'planned',owner:'Ace / 專案團隊',result:'待首批商品管理功能具備完整驗收內容。',next:'交工程師確認可靠性與後續維護方式。',gate:'問題修正並確認後，再擴大功能。',target:'依首批驗收結果安排',source:'../../phase2/GOALS-AND-OWNERSHIP.md'},
    {id:'M5',name:'出貨、採購等功能',state:'planned',owner:'專案團隊 / 營運同仁',result:'將依作業模組逐批建置，不一次全面切換。',next:'每批先確認範圍，再開發及安排同仁驗收。',gate:'各項功能及前後作業都能順利銜接。',target:'逐批另定',source:'../../phase2/GOALS-AND-OWNERSHIP.md'},
    {id:'M6',name:'試用與正式使用',state:'planned',owner:'Vic / 工程 / 營運同仁',result:'第二階段尚未進入全面試用或正式切換。',next:'先在測試環境驗收，再安排正式使用。',gate:'負責人確認可用且有異常處理方案，才進行切換。',target:'驗收後另定',source:'../../phase2/DELIVERY-ROUTE.md'}
  ],
  blockers:[
    {id:'B1',owner:'系統建置團隊',text:'商品管理的畫面操作與資料保存仍待完成。',next:'優先完成能實際查看與修改的版本，再安排驗收。'},
    {id:'B2',owner:'資料與流程團隊',text:'本輪物流及採購規則已由 Vic 確認，方案仍待修訂。',next:'依新答覆整理，完成後再核對，不影響商品管理優先建置。'},
    {id:'B3',owner:'Vic / 專案團隊',text:'簡報檔案已統一由 GitHub 分享，共享互動網頁仍待安排。',next:'週會先看 Monday 摘要；互動簡報暫由專案團隊展示。'}
  ],
  evidence:[
    {label:'四目標與分工',path:'../../phase2/GOALS-AND-OWNERSHIP.md'},
    {label:'最新 Owner 決策',path:'../../phase2/coordination-r3/OWNER-DECISIONS.md'},
    {label:'MVP 已完成與未完成範圍',path:'../CURRENT-TASK-STATUS.md'}
  ],
  changes:[
    '配給庫存功能已回報測試通過，維持現行營運。',
    '商品管理優先建置，尚未完成實際操作驗收。',
    '物流報價、採購資料與操作權限同步整理中，尚未直接套用。',
    '本輪物流與採購待決已回覆，團隊接續修訂；全面上線日期尚未承諾。'
  ]
};if(typeof module==='object'&&module.exports)module.exports=data;else root.KM_PROJECT_ROADMAP=data;})(typeof window==='object'?window:globalThis);
