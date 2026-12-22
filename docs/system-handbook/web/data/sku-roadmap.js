(function(root){
  'use strict';
  function apply(c){
    const H=c.hierarchy,R={C:'role.claude',X:'role.codex',O:'role.owner',A:'role.ace'};
    const source='Owner 會後調整：SKU Details／SKU Regional Details 先行；既有前置成果保留';
    const doc={label:'SKU MVP Roadmap、契約與回報入口',path:'docs/system-handbook/SKU-MVP-ROADMAP.md'};
    const next={label:'Claude 第 q 輪覆核與下一輪指令',path:'docs/system-handbook/CLAUDE-Q-REVIEW-AND-NEXT.md'};
    const decisions={label:'Owner 最新 SKU／PM 權限與雙尺寸決定',path:'docs/system-handbook/SKU-OWNER-DECISIONS-20261222.md'};
    const permission={label:'權限完整整理與業務核對',path:'docs/system-handbook/PERMISSIONS-REVIEW.md'};
    const defs=[
      ['SKU-FRONTEND-BASELINE','I-SKU-SCOPE',R.X,'技術覆核','核對共用前端基準與 Dev 接線例外',[],['記錄HTML／CSS／JS共同來源版本與具名差異','區分共用功能、環境設定與SKU新API接線','提供可攜相容性與回復計畫，不先全面同步GS'],
        '新Server先在Local Server工作樹的獨立SKU模組開發；共用前端沿用已發布基準，Dev API接線允許具名差異，不覆寫Live／Sandbox設定。'],
      ['SKU-PLAN-ACE','I-SKU-SCOPE',R.A,'技術覆核','確認 SKU MVP 範圍與開發環境',[],['選定第一批查詢／新增／修改事件及禁用動作','確認直接依賴、Node／TypeScript與環境方案','回覆五題、列阻擋與下一位Owner'],
        '先確認兩表與API邊界、本機容器或獨立測試專案；本輪不建立環境、不要求全量r3驗收。'],
      ['SKU-COLUMNS','I-SKU-SCOPE',R.C,'工程實作','整理 SKU 欄位精簡與直接依賴候選',[],['重用 BST-096／097、既有規格與第p輪補證','逐欄列保留／映射合併／停用候選／待確認及讀寫者','附來源、未知、影響與回復方案'],
        '先離線整理；Live停用與Supabase目標schema分開，不刪Live欄、不掃全系統、不把未引用當停用。'],
      ['SKU-COLUMNS-REVIEW','I-SKU-SCOPE',R.X,'技術覆核','覆核 SKU 欄位、來源與相依證據',['SKU-COLUMNS'],['獨立抽查欄位字典與間接讀寫證據','核對同步、定價、稅務與庫存副作用','列可採用／需修正／工程待查，交Owner核對'],
        '不把舊欄位數當Live最新狀態；不從Supabase可存取推論業務語意正確。'],
      ['SKU-COLUMNS-OWNER','I-SKU-SCOPE',R.O,'業務定調','確認 SKU 欄位用途與精簡方案',['SKU-COLUMNS-REVIEW'],['確認業務用途、必留及可停用候選','回答有具體來源衝突的問題','記錄本模組同意範圍，不同意Live直接刪欄'],
        '只核對業務意義，不需要跑SQL或審程式；沒有證據的項目保持待確認。'],
      ['SKU-API-CONTRACT','I-SKU-CONTRACT',R.C,'工程實作','建立 SKU 事件 → API 契約候選',['SKU-PLAN-ACE','SKU-COLUMNS-OWNER'],['列主檔／Regional鍵、型別、欄位allowlist與錯誤','逐事件列角色、範圍、輸入輸出及重送／衝突','列Marketplace同步與庫存副作用的實作或禁用界線'],
        '只做SKU垂直切片；不擴成出貨／下單／全GS API化；正式環境仍預設拒絕。'],
      ['SKU-PERMISSION','I-SKU-CONTRACT',R.O,'業務定調','確認 SKU 模組的角色與欄位權限',[],['沿用現有完整權限工作簿與七題已答政策','核對共用SKU主檔與Regional站點欄位的差異','記錄接受／修訂與未知，不代簽工程接線'],
        'Owner已定：SKU Details由PM維護；Regional識別欄由營運專員／採購／船務／管理員，合規欄由PM／管理員；仍須範圍與欄位驗證，未配置Live權限。'],
      ['SKU-CONTRACT-REVIEW','I-SKU-CONTRACT',R.X,'技術覆核','覆核 SKU API、權限與驗收契約',['SKU-API-CONTRACT','SKU-PERMISSION'],['核對契約與來源、權限及欄位範圍','補跨站點、缺值、重複鍵、衝突及副作用負向案例','記錄實作入口與環境授權缺口，交Claude'],
        '此關只接受契約；沒有環境授權不連Supabase，沒有正式writer移交不雙寫。'],
      ['SKU-IMPLEMENT','I-SKU-BUILD',R.C,'工程實作','實作最小 SKU DB 與 API 候選',['SKU-CONTRACT-REVIEW'],['確認隔離環境授權與固定版本後建立模組migration','實作最小API、伺服器授權與欄位驗證','附合成fixtures、啟動／停止／回復及正反測試'],
        '環境尚未建立；不改凍結r3，不搬真資料，不在瀏覽器放管理金鑰；未支援事件明確禁用。'],
      ['SKU-VERIFY','I-SKU-ACCEPT',R.X,'技術覆核','獨立驗證 SKU MVP 與交付包',['SKU-IMPLEMENT'],['獨立重現migration、API及跨站點拒絕','核對資料對帳、同步契約與無意外副作用','固定新模組版本，列PASS／FAIL／NOT_RUN及交接入口'],
        '新模組固定版本另建，不借r3 digest或舊PG數字作新API驗收。'],
      ['SKU-ACE-REVIEW','I-SKU-ACCEPT',R.A,'技術驗收','驗收 SKU MVP 的 DB、API 與權限',['SKU-VERIFY'],['核對實際模組版本、啟動及回復步驟','按已核准契約核對DB／API／權限與直接依賴','回報可繼續／修正後繼續／暫停及未跑範圍'],
        '只驗收SKU模組，不先驗全系統；新包未產生前不得以r3或文件交接簽通過。'],
      ['SKU-OWNER-ACCEPT','I-SKU-ACCEPT',R.O,'業務定調','驗收 SKU 頁操作與資料意義',['SKU-ACE-REVIEW'],['操作已核准的SKU／Regional事件','確認欄位、資料與權限結果','記錄接受或修正，不代表同意Live切換'],
        '只核對這個模組；不需要判斷程式與SQL，也不代Ace技術驗收。'],
      ['SKU-NEXT-MODULE','I-SKU-ACCEPT',R.A,'技術覆核','確認下一模組與增量移植切片',['SKU-OWNER-ACCEPT'],['檢視SKU MVP回報與未解缺口','提出出貨、下單模組的獨立範圍與相依','記錄下一個單向目標與驗收責任'],
        '後續仍採Item／Subitem，不因SKU通過自動啟用出貨、下單或正式切換。'],
      ['FOLLOWUP-EVENT-DATE','Q-LIVE-FOLLOWUP',R.X,'技術覆核','保留 Normal Event 日期問題追蹤',[],['覆核第p輪DATE-only契約與合成反例','整理限定SKU唯讀查證範圍與缺少證據','另交修補／回歸與人工部署計畫'],
        '實際Normal Event尚未修好；不採猜UTC午夜；本任務不授權Live查詢、GS套用或部署。'],
      ['FOLLOWUP-C2-V3','Q-GS-PORT',R.X,'技術覆核','保存 C2 v3 候選與讀取層契約',[],['保留CR-C2-01與E1–E6的候選及未跑項','連結出貨／下單切片的採用條件','待該模組排程再決定落地及完整回歸'],
        '本輪不落地、不重建r4；三態數量及GS內部負數標記不可混用；未接線不是正式修復。']
    ];
    for(const i of H.items){i.queue=true;}
    H.items.find(i=>i.id==='I-REVIEW-PACK').title='前置成果：DB r3／GS 候選與證據';
    H.items.find(i=>i.id==='I-REVIEW-PACK').goal='保留既有前置成果；依SKU直接依賴選讀，不先審完61個P1或全量r3。';
    const newItems=[
      {id:'I-SKU-SCOPE',owner:R.A,title:'01 SKU 範圍與欄位精簡',goal:'只整理兩個SKU主檔及直接依賴，確認最小欄位與開發環境。',doneWhen:'Ace範圍、Codex證據覆核與Owner欄位用途確認齊備。',acceptance:[{subitem:'SKU-COLUMNS-OWNER',role:R.O,label:'我：欄位用途確認'}]},
      {id:'I-SKU-CONTRACT',owner:R.C,title:'02 SKU 事件、API 與權限',goal:'逐事件定義資料權威、角色、欄位、錯誤與副作用，形成可實作契約。',doneWhen:'Codex契約覆核與Owner本模組權限確認均完成。',acceptance:[{subitem:'SKU-PERMISSION',role:R.O,label:'我：SKU權限確認'},{subitem:'SKU-CONTRACT-REVIEW',role:R.X,label:'Codex：契約覆核'}]},
      {id:'I-SKU-BUILD',owner:R.C,title:'03 SKU 最小 DB／API 實作',goal:'在另行授權的隔離環境實作最小垂直切片，不擴成全系統移植。',doneWhen:'實作、合成測試與啟動／回復文件齊備，尚待獨立驗證。',acceptance:[]},
      {id:'I-SKU-ACCEPT',owner:R.X,title:'04 SKU 驗證、驗收與下一模組',goal:'獨立驗證、Ace工程驗收與Owner業務驗收分開，依結果決定下一切片。',doneWhen:'各關有明確版本與證據；未跑不當通過，不自動切換Live。',acceptance:[{subitem:'SKU-ACE-REVIEW',role:R.A,label:'Ace：工程驗收'},{subitem:'SKU-OWNER-ACCEPT',role:R.O,label:'我：業務驗收'}]}
    ];
    H.items.unshift(...newItems.map(i=>({queue:false,...i})));
    H.items.push({id:'Q-LIVE-FOLLOWUP',owner:R.X,title:'獨立追蹤：既有 Live 問題',queue:true,goal:'保留Normal Event等既有問題，另核查與排修，不混入SKU移植或宣稱已修。',doneWhen:'具名修補、回歸及另行授權的發布證據齊備。',acceptance:[]});
    for(const [id,item,executor,type,title,deps,checks,scope] of defs){
      c.tasks.push({id,title,owner:executor===R.O?'owner':'claude',phase:'server',status:deps.length?'blocked':'ready',priority:id.startsWith('FOLLOWUP')?'P2':'P1',description:scope,blocker:'',dependsOn:deps,source,steps:checks.map((text,n)=>({id:'check-'+(n+1),text,done:false}))});
      H.subitems[id]={item,executor,type,goal:title,action:checks[0],scope,doneWhen:checks.at(-1),reviewers:[R.C,R.X].filter(r=>r!==executor).slice(0,1),businessChecker:'',nextHandler:executor===R.C?R.X:executor===R.X?R.O:R.C,blocker:'',related:deps,links:[doc,next,decisions,...(id==='SKU-PERMISSION'?[permission]:[])],base:'SKU MVP尚未建立；r3僅為既有前置證據',report:'依SKU-MVP-ROADMAP的回報格式記錄版本、範圍與證據；不借用r3驗收',ownerAction:id==='SKU-PERMISSION'?'today':executor===R.O?'later':false,issue:false};
      H.added.push({id,item,reason:'會後改採SKU優先模組化移植；此項為單一執行Owner、獨立交付與驗收關卡，不以舊全量候選代替。'});
    }
    H.subitems['ONE-C-06'].ownerAction='later';
    H.subitems['ONE-C-06'].action='保留舊DB四表；本輪不以全量業務核對阻擋SKU候選整理';
    H.subitems['ONE-J-01'].action='先回覆SKU MVP範圍問題；完整r3審查依需要選讀，不要求全P1';
    H.subitems['ONE-J-01'].links.unshift(doc);
    H.subitems['ONE-C-20'].action='完成現有完整權限草稿的業務核對；SKU部分另由SKU-PERMISSION記錄，不重填、不代簽';
    H.subitems['ONE-C-20'].base='372個穩定ID，150業務動作、222工程組；完整整理仍待Owner驗收';
    H.subitems['ONE-C-20'].links.unshift(doc);
    const oldPermission=c.tasks.find(t=>t.id==='ONE-C-20');
    H.staleTitles['ONE-C-20']=[...(H.staleTitles['ONE-C-20']||[]),oldPermission.title];
    oldPermission.title='核對互動事件完整權限草稿';
    const nextOwners={'SKU-PERMISSION':R.X,'SKU-CONTRACT-REVIEW':R.C,'SKU-VERIFY':R.A,'SKU-ACE-REVIEW':R.O,'SKU-OWNER-ACCEPT':R.A};
    for(const [id,role]of Object.entries(nextOwners))H.subitems[id].nextHandler=role;
    for(const [id,,executor]of defs)H.subitems[id].reviewers=executor===R.C?[R.X]:executor===R.O?[]:executor===R.A?[R.X]:[R.A];
    const legacy={
      'ONE-C-03':['共用前端基準舊核對（已轉參考）','reference','原全量執行碼對齊不再是SKU前置；共用HTML／CSS／JS核對改由SKU-FRONTEND-BASELINE處理。'],
      'ONE-C-04':['舊 Sandbox 全量同步（已轉參考）','reference','不再要求Sandbox GS全面等同Live；只於具名舊功能驗證或UAT配對時核對必要依賴。'],
      'N-SYNC-APPLY':['舊三環境整包套用（已轉參考）','reference','原套用計畫保留，不照跑；依具名共同前端差異、Dev接線與環境隔離另列變更。'],
      'ONE-O-01':['舊 GS Sandbox 配對（需要時再核對）','deferred','若選舊Sandbox作UAT，才核對前端、GS、DB、Drive與身份配對；目前不阻擋離線SKU候選。'],
      'ONE-O-08':['驗收具名 Dev／UAT 配對與隔離','deferred','驗收指定模組的版本、資料與權限隔離，不要求三環境全量程式一致。'],
      'ONE-J-01':['DB r3 原 Ace 技術審查（前置參考）','reference','原r3審查與回報保留；新SKU規劃用SKU-PLAN-ACE，新模組驗收用SKU-ACE-REVIEW。'],
      'N-TASKS-HIERARCHY':['原 v27 任務改造（前置參考）','reference','原v27候選與測試保留；目前Roadmap由Codex維護，不要求Claude重做舊階層。']
    };
    for(const [id,[title,lifecycle,reason]]of Object.entries(legacy)){
      const t=c.tasks.find(t=>t.id===id),s=H.subitems[id];H.staleTitles[id]=[...(H.staleTitles[id]||[]),t.title];t.title=title;
      t.description=reason+' 歷史檢核與個人紀錄保留，轉參考不代表已完成。原說明（歷史）：'+t.description;
      Object.assign(s,{goal:title,action:reason,scope:reason,blocker:'',lifecycle,retirementReason:reason,ownerAction:false});s.links.unshift(doc);
    }
    H.items.find(i=>i.id==='I-SYNC').title='舊同步前置與具名環境配對';
    H.items.find(i=>i.id==='I-SYNC').goal='不再全面同步；共用前端先固定可追溯基準，Dev新API、GS、設定與資料維持分環境。';
    const columns=c.tasks.find(t=>t.id==='SKU-COLUMNS');columns.status='doing';columns.description+=' 第q輪候選已交；基準價四欄與第二組顯示尺寸需修正，尚未通過Codex／Owner驗收。';
    H.subitems['SKU-COLUMNS'].action='修正第q輪：主檔品牌基準價四欄保留、第二組尺寸保留顯示，再做Q1／Q2逐列對帳';
    H.subitems['SKU-COLUMNS-REVIEW'].action='第q輪覆核需修正：先核對品牌基準價、雙尺寸、既定baseline規則與事件欄位對帳';
    H.subitems['SKU-PERMISSION'].links.unshift(decisions);
    H.subitems['ONE-C-20'].links.unshift(decisions);
    c.version='one-tasks-20261222-v29-items';
    c.publishedMain='1ac3f6d3234fa4d1e5290160faf7bbdc23a24654';
    c.freeze='SKU模組優先，共用前端固定版本、Dev API具名差異，不要求三環境全面同步。本輪未push codex/local-server，不是main發布；正式系統仍需指定模組初驗通過前不發布的驗收與環境隔離，不因文件交接解除資料、權限或writer gate。';
    c.roadmap={version:1,current:'R1',title:'SKU 優先 · 模組化移植',source,doc:doc.path,stages:[
      {id:'R0',title:'既有前置',kind:'reference',owner:R.X,goal:'r3、欄位對照、事件與測試候選保留，不重做。',gate:'候選不等於Live移植或業務驗收。',tasks:c.tasks.filter(t=>!defs.some(d=>d[0]===t.id)).map(t=>t.id)},
      {id:'R1',title:'SKU 欄位精簡',kind:'current',owner:R.C,goal:'兩表＋直接依賴，列欄位用途、去留、來源與回復。',gate:'Codex覆核後，由Owner確認用途；不直接刪Live欄。',tasks:['SKU-COLUMNS','SKU-COLUMNS-REVIEW','SKU-COLUMNS-OWNER']},
      {id:'R2',title:'事件與 API 契約',kind:'current',owner:R.A,goal:'確認共同前端基準、Dev接線例外、環境、API與欄位權限。',gate:'契約覆核＋SKU權限明確；不以三環境全等作前提。',tasks:['SKU-FRONTEND-BASELINE','SKU-PLAN-ACE','SKU-API-CONTRACT','SKU-PERMISSION','SKU-CONTRACT-REVIEW','ONE-C-20']},
      {id:'R3',title:'SKU DB／API MVP',kind:'current',owner:R.C,goal:'隔離環境、模組migration、最小API及合成fixtures。',gate:'依已核准契約實作，無真資料搬遷與Live雙寫。',tasks:['SKU-IMPLEMENT']},
      {id:'R4',title:'工程與業務驗收',kind:'current',owner:R.X,goal:'Codex獨立驗證 → Ace工程驗收 → Owner業務驗收。',gate:'新模組固定版本與實際證據；未跑不當通過。',tasks:['SKU-VERIFY','SKU-ACE-REVIEW','SKU-OWNER-ACCEPT','SKU-NEXT-MODULE']},
      {id:'R5',title:'出貨模組',kind:'future',owner:R.C,goal:'獨立定義計畫、草稿、預留與Shipment切片，再移植。',gate:'SKU驗收後另定範圍；舊合成候選不當正式接線完成。',tasks:['P2-SHIP-CLIENT-CONTRACT','P2-SHIP-DRAFT','P2-SHIP-CANCEL-RECREATE','ONE-C-17']},
      {id:'R6',title:'下單／採購模組',kind:'future',owner:R.C,goal:'Order／PO、Ongoing、工廠收貨與文件逐切片驗證。',gate:'C2 v3／D-U24等候選依該切片採用，不先全量落地。',tasks:['FOLLOWUP-C2-V3','P2-PO-RECOVERY-POLICY','ONE-C-14','ONE-C-18']},
      {id:'R7',title:'正式切換與營運',kind:'future',owner:R.A,goal:'真資料對帳、備份回復、監控與單一writer切換。',gate:'逐模組驗收、資料授權與部署批准均不可省略。',tasks:['ONE-C-16','ONE-C-19','ONE-O-08','P2-AUTH-DATA-PROFILE']}
    ]};
    return c;
  }
  if(typeof module!=='undefined'&&module.exports)module.exports=apply;else root.KMSkuRoadmap=apply;
})(typeof globalThis!=='undefined'?globalThis:this);
