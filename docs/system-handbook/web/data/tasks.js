(function(root){
  'use strict';
  const source='Claude dc5d7afd 結案／Owner 2026-12-17';
  function task(id,owner,phase,title,status,steps,extra={}){
    return {id,owner,phase,title,status,priority:'P1',description:'',blocker:'',dependsOn:[],source,
      steps:steps.map((text,i)=>({id:'s'+(i+1),text,done:status==='done'})),...extra};
  }
  const tasks=[
    task('ONE-O-01','owner','prepare','確認 Sandbox 的剩餘配對與隔離','doing',['確認 Apps Script 專案與既有部署','指定配對前端資料夾','確認獨立 DB、Drive 與環境指紋'],{priority:'P0',description:'Codex已確認KM Sandbox與獨立UAT DB，文件修正包已部署第77版。原生唯讀驗證32個啟用範本、2個獨立輸出根目錄，觸發器0；共用原範本由Owner同意且不得修改。前端配對尚未完成，歷史59511–59514埠目前未監聽。',steps:[{id:'s1',text:'確認 Apps Script 專案與既有部署',done:true},{id:'s2',text:'指定配對前端資料夾',done:false},{id:'s3',text:'確認獨立 DB、Drive 與環境指紋',done:true}],source:'Owner定調／Codex原生唯讀驗證與Sandbox第77版；私有phase2-sandbox-update-20261217證據'}),
    task('ONE-O-02','owner','prepare','指定現行 DB 表頭唯讀範圍','done',['提供目前 Google Sheet 的精確來源','確認只讀 metadata 與業務表表頭','記錄取得日期與排除範圍'],{priority:'P0',description:'Owner已提供精確來源。Codex取得103張表中繼資料、97張業務表第1列表頭；6張備份表未讀內容。未讀資料列，不能宣稱型別或去重已驗收。',source:'Owner提供連結／Codex connector唯讀快照；outputs/phase2-alignment-dc5d7afd-20261217/LIVE-HEADERS.json'}),
    task('ONE-O-03','owner','prepare','審核 Python 工具的具名修復範圍','ready',['閱讀被拒事件與最小修復提案','確認允許的檔案及測試','記錄具名核准或維持阻擋'],{priority:'P0',description:'本機勾選僅為任務紀錄，不會解除 guard。工具仍拒絕時必須停止。'}),
    task('ONE-O-04','owner','contract','定調採購、出貨與庫存動作範圍','ready',['審閱動作清冊初稿','確認第一批主線與延後 Add-on','確認動作前置狀態與失敗處理'],{dependsOn:['ONE-C-07']}),
    task('ONE-O-05','owner','contract','定調角色責任與資料範圍','ready',['確認申請、核准、執行與稽核責任','確認公司、站點與倉庫範圍','確認不能兼任或自行核准的操作'],{dependsOn:['ONE-C-08']}),
    task('ONE-O-06','owner','contract','決定歧義 marker 的新命令政策','ready',['確認歷史 note 原始內容保留','檢視案例24的候選差異','記錄人工審核或其他明確裁定'],{description:'不透過文件整理改寫現行 Approve 規則。'}),
    task('ONE-O-07','owner','prepare','審核工程師分享包','ready',['確認對象與可分享資訊','逐檔確認內容審查範圍','記錄分享核准或待補事項'],{description:'分享包仍未核准外傳。勾選不會寄信或上傳。'}),
    task('ONE-O-08','owner','server','驗收環境對齊與隔離證據','blocked',['核對前後端來源版本','核對 Sandbox 與正式環境分離','接受驗證結果或列出缺口'],{dependsOn:['ONE-C-03','ONE-C-04'],blocker:'等待環境同步與隔離證據，不可只看資料夾名稱。'}),
    task('ONE-O-09','owner','prepare','定調共用範本與獨立輸出界線','done',['同意Sandbox共用既有原範本','所有Sandbox產出留在獨立測試Drive','禁止修改共用原範本'],{description:'Owner已明確同意共用範本，不另建或搬移範本。Codex原生唯讀驗證32個啟用範本可存取、2個輸出根目錄位於Sandbox，renderer先makeCopy再修改複本；沒有實際產檔。',source:'Owner本輪明確定調／SANDBOX_ALIGNMENT_READONLY_V1／Sandbox第77版'}),
    task('ONE-C-01','claude','prepare','完成舊快照的逐欄分類','done',['103個來源分頁／2,535欄分類','保留未定型別與無表頭欄','保留來源到目標的追溯'],{description:'1,413歷史推定對應、888型別未知、229僅存檔、5無表頭；不是現行Live驗收。'}),
    task('ONE-C-02','claude','prepare','核對目前 Google Sheet 表頭差異','doing',['取得具名表頭快照','更新逐表逐欄 crosswalk','輸出新增、缺漏、改名與待定清單'],{priority:'P0',dependsOn:['ONE-O-02'],description:'Codex已對照現行2,306個表頭，2,300個有舊設計映射，6個待補映射／改名確認。Claude需整合工程師簽核，不得把表頭一致當作型別、去重或資料品質已通過。',steps:[{id:'s1',text:'取得具名表頭快照',done:true},{id:'s2',text:'更新逐表逐欄 crosswalk',done:false},{id:'s3',text:'輸出新增、缺漏、改名與待定清單',done:false}]}),
    task('ONE-C-03','claude','prepare','對齊 Local Server 執行碼基準','blocked',['完成公開runtime三方差異表','保留工具、文件與本機修改','驗證來源版本與可重現讀回'],{priority:'P0',dependsOn:['ONE-O-03'],description:'Local Server已收到dc5d7afd獨立incoming包：443檔／96個公開GS，逐檔SHA-256相同。尚未合併、未啟動，不能當成已對齊。',blocker:'Python reader仍blocked；Local Server並非最新pin，不能整包覆蓋。'}),
    task('ONE-C-04','claude','prepare','完成 Sandbox 的全量相容性對齊','doing',['確認目標不是Production','記錄備份、變更清單與回滾','發布已驗證的文件修正與Drive稽核','完成其餘runtime、schema與前端配對'],{priority:'P0',dependsOn:['ONE-O-01'],description:'Sandbox確認、更新及Drive驗證由Codex負責；Claude僅支援離線差異整理。Codex已備份87個公開模組，13／39／63及限定唯讀98已發布第77版；PO彙總、檔名、資產ID與preflight零寫入修正已上Sandbox。此為限定文件更新，不是全量追平dc5d7afd，也不是業務驗收。',blocker:'全量仍有UAT少16欄、98欄位置差異、缺少模組及前端配對待核對；本輪未整包覆蓋。',steps:[{id:'s1',text:'確認目標不是Production',done:true},{id:'s2',text:'記錄備份、變更清單與回滾',done:true},{id:'s3',text:'發布已驗證的文件修正與Drive稽核',done:true},{id:'s4',text:'完成其餘runtime、schema與前端配對',done:false}],source:'Codex執行／Sandbox第77版／原生Drive稽核32範本與2根目錄／私有部署證據'}),
    task('ONE-C-05','claude','prepare','修復乾跑工具直接啟動程序的問題','done',['移除直接subprocess呼叫','保留既有guard斷言','改為只產生計畫'],{description:'Claude回報本輪guard已無FAIL，單一symlink測試未執行；依賴Python reader的打包仍未解封。'}),
    task('ONE-C-06','claude','contract','準備 DB vNext 工程師逐項驗收','review',['保留142表／3,197欄的設計來源','分開確認、提議與待資料約束','提交結構、資料品質、執行時三層簽核表'],{description:'目前僅設計稿：21條確認、1,441提議、505待資料；不是DDL已執行。',steps:[{id:'s1',text:'保留142表／3,197欄的設計來源',done:true},{id:'s2',text:'分開確認、提議與待資料約束',done:true},{id:'s3',text:'提交結構、資料品質、執行時三層簽核表',done:true}]}),
    task('ONE-C-07','claude','contract','建立主線互動動作清冊','ready',['盤點Save、Submit、Approve、Cancel、Reload與Retry','區分查詢、命令、工作與外部副作用','每個動作附狀態、輸入、結果與失敗契約'],{description:'一個按鈕可對應多個動作；名稱像讀取不代表零寫入。'}),
    task('ONE-C-08','claude','contract','起草動作層級 RBAC 矩陣','ready',['列角色候選與最小權限','動作綁定公司、站點、倉庫範圍','列伺服器拒絕與跨公司負向案例'],{description:'角色候選不是已核准政策；隱藏按鈕不等於授權控制。'}),
    task('ONE-C-09','claude','contract','串接 Workflow、動作與資料權威','ready',['沿用既有出貨／採購／庫存Workflow','逐節點連結動作與資料異動','列權限、前置條件與尚未取得證據'],{description:'高層Workflow已有，不代表每個動作與權限都已定調。'}),
    task('ONE-C-10','claude','prepare','完成三目錄導覽與保留清單','done',['建立兩份導覽與36個有效連結','識別舊功能工作樹非Sandbox','保留29列搬移提案與保護狀態'],{description:'實際搬移0：8保護、2阻擋、17未知保留、2根目錄保留。不是清理完成。'}),
    task('ONE-C-11','claude','server','驗證 PO 文件模型的離線預覽','done',['對照dc5d7afd的GS39模型','記錄149個對等測試','標明11個stub與未移植邊界'],{description:'單號身分、join、範本選擇、registry、鎖、Drive與gate等仍未移植；不是Send PO已遷移。'}),
    task('ONE-C-12','claude','server','移植單號身分、join與範本選擇','ready',['固定公開來源與輸入契約','替換三項stub並保留權利來源','加入真實pin對等與負向驗證'],{dependsOn:['ONE-C-11'],description:'僅離線合成實作；不連Live DB、Drive或真正寄送流程。'}),
    task('ONE-C-13','claude','prepare','修正舊pin的checksum對等測試','ready',['確認新pin相關函式與位置','讓測試對準當輪來源','重跑並分列PASS與NOT_APPLICABLE'],{description:'目前105個對等案例仍鎖舊pin，新pin有101項不適用，不能當成已驗過。'}),
    task('ONE-C-14','claude','contract','整合七大架構的參考與任務入口','ready',['保留69節點、原34 ID與44格索引','標示現況、核准、候選與未來方向','把任務與唯一Workflow／規則來源連結'],{description:'七項是閱讀分類，不是模組上限；原工作簿完整性仍需原件比對。'}),
    task('ONE-C-15','claude','prepare','更新工程師會議包的一致狀態','ready',['同步guard已修與Python仍blocked','修正把PO前端鎖等待寫進GS39的舊描述','分開原始碼、雲端部署與業務驗收'],{description:'BACKLOG與STATUS-MATRIX若矛盾，保留差異並核對來源，不默改為全數完成。'})
  ];
  const decisionSource='Owner 2026-12-18 定調：週一為工程師協助驗收檢查點，非交付；候選完成後交接給我確認';
  const candidateSource='Claude phase2-headers-tasks-dc5d7afd-20261217／Codex 2026-12-18 文件與結構檢查';
  const reviewed={
    'ONE-C-02':['DB01：2,306個現行表頭處置與六個未映射欄位已整理；型別、資料品質與工程師簽核仍未完成。','DB01/LIVE-COLUMN-DISPOSITION.csv；DB01/SIX-UNMAPPED.md；Codex重跑23/23'],
    'ONE-C-06':['DB vNext結構候選可供工程師協助確認，不代表資料庫已完成遷移或DDL已執行。','既有vNext候選及DB01處置表；工程師簽核仍空白'],
    'ONE-C-07':['採購／出貨／庫存範圍已有134項動作候選；全部頁面與HTML控制仍待ONE-C-20補齊。請先確認第一批出貨主線範圍。','ACT01/ACTIONS.csv；WORKFLOW-TRACE.md；Codex清冊檢查PASS'],
    'ONE-C-08':['134項RBAC候選與負向案例已提出，尚無已核准寫入權限。你可接續補角色、頁面與動作權限；伺服器身分驗證仍未實作。','RBAC01/RBAC-MATRIX.csv；GAPS.md；Codex重跑24/24'],
    'ONE-C-09':['既有Workflow已連結動作與資料權威候選；未實作、UNKNOWN及跨線依賴保留，不是已驗收Server工作流。','ACT01/WORKFLOW-TRACE.md；ACTIONS.md'],
    'ONE-C-12':['單號身分、join、範本選擇已有離線候選。Claude回報130/130；Codex本輪未重跑。X1特殊ID安全拒絕為明列差異，不是所有輸入完全等價。','GS01/README.md；test_gs_po_identity_join_template.cjs'],
    'ONE-C-13':['checksum對等測試已更新dc5d7afd；Claude回報106/106，本輪Codex未重跑。舊portable suite的46項不適用另列。','GS01/README.md；test_gs_portable_checksum_parity.cjs'],
    'ONE-C-15':['工程師報告v3與34項任務候選已提出；不是週一正式交付。需依最新Owner定調與目前任務種子再整合。','DOC01/STATUS-MATRIX-v3.md；TASKS-CANDIDATE.json；Codex重跑428/428']
  };
  for(const [id,[summary,evidence]] of Object.entries(reviewed)){
    const t=tasks.find(t=>t.id===id);t.owner='owner';t.participants='joint';t.status='review';t.description=summary;t.source=candidateSource;
    t.steps.forEach(s=>s.done=true);t.steps.push({id:'owner-confirm',text:'我已檢視候選並補充意見，確認本項結果或列明退回原因',done:false});
    t.handoff={from:'claude',to:'owner',at:'2026-12-18T00:00:00+08:00',summary,evidence,acknowledged:false,reviewStepId:'owner-confirm'};
  }
  tasks.find(t=>t.id==='ONE-C-11').description='PO模型離線預覽149案例為前輪證據；後續identity／join／template已有另列候選。registry、鎖、Drive、狀態gate等仍未完成，不是Send PO已遷移。';
  tasks.find(t=>t.id==='ONE-C-04').blocker='UAT16個缺欄已分12必要、3選用、1公開程式未引用；98個位置差異不搬欄。其餘模組及前端配對待核對，不能整包覆蓋。';
  tasks.push(
    task('ONE-C-16','claude','contract','提出資料遷移、切換與回復候選','ready',['列歷史資料保留與遷移範圍','列對帳、停止寫入與切換條件','提出失敗回復及Owner待決清單'],{participants:'joint',priority:'P0',source:decisionSource,description:'先用合成資料制定候選；真實資料列讀取、DDL與切換均需另行具名核准。候選完成後交接給我定調。'}),
    task('ONE-C-17','claude','contract','提出出貨主線驗收案例候選','ready',['列正常、拒絕、取消與重送案例','涵蓋併發、部分成功與未知結果','串接庫存預留、扣減、釋放與PO來源對帳'],{participants:'joint',priority:'P0',source:decisionSource,description:'出貨先行，但必要庫存與下單來源相依不能全留stub便宣稱完成。我接手確認預期結果。'}),
    task('ONE-C-18','claude','contract','提出外部服務首版範圍候選','ready',['盤點文件、Email、平台與物流服務','區分首版必要、人工替代與延後項','列失敗重試、費用與寄送授權待決事項'],{participants:'joint',source:decisionSource,description:'只整理候選，不串接、不寄信、不建立外部資料。完成後由我選定首版範圍。'}),
    task('ONE-C-19','claude','contract','提出Server運維與非功能要求候選','ready',['列登入、稽核與權限管理需求','提出備份還原、監控告警與維護責任','提出效能、可用性與驗證方式供工程師確認'],{participants:'joint',source:decisionSource,description:'數值與維護分工先標候選，由我及工程師協助確認；不是已承諾SLA。'}),
    task('ONE-C-20','claude','contract','補齊每一頁互動事件並交我補權限','ready',['列所有頁面與實際控制並追溯程式來源','區分Load查詢、Save命令、Submit狀態、Create及純前端互動','提供逐頁逐動作的角色、範圍與RBAC待填欄'],{participants:'joint',priority:'P0',source:decisionSource,description:'既有134項清冊限採購／出貨／庫存等範圍；本項補全其他頁面與HTML控制。Claude交候選後Owner切成我，由我接續補充角色與頁面／動作權限，不由Claude代定。'}),
    task('ONE-O-10','owner','contract','補充七大架構的業務定義','ready',['確認Workflow與公司組織責任','確認站點、海外倉與資料權威','確認計算邏輯、例外與待決事項'],{participants:'joint',source:decisionSource,description:'目標12/23（三）前完成Owner定調。Claude可先整理候選、缺口與引用；由我確認，不改既有69節點及來源ID。'}),
    task('ONE-J-01','owner','prepare','安排週一工程師協助驗收檢查點','ready',['確認三目錄用途、版本對齊與隔離證據','請工程師協助檢查DB與GS候選邏輯','記錄可繼續項目、問題與後續負責人'],{participants:'joint',priority:'P0',source:decisionSource,description:'12/21（一）是請工程師幫忙驗收確認，讓Owner繼續推進；不是正式交付、移交工程師或Phase2結案。未完成項照實列缺口，不以日期代替驗收。'}),
    task('ONE-J-02','claude','server','整理Server分階段估期依據','ready',['整合第一批主線與跨線相依','彙整已定／未定契約、驗收與工程風險','提出分階段工作量與估期假設供我確認'],{participants:'joint',source:decisionSource,dependsOn:['ONE-O-04','ONE-O-05','ONE-O-10','ONE-C-16','ONE-C-17','ONE-C-18','ONE-C-19'],description:'Owner完成定調、工程師協助確認後才形成交期。不是週一交付承諾；尚未確認的假設需明列。'})
  );
  const engineeringSource='Owner 2026-12-18：這兩天以Claude本機實作為主；Codex工程建議TypeScript／Node.js LTS／Supabase PostgreSQL';
  for(const id of ['ONE-O-04','ONE-O-05','ONE-O-10']){const t=tasks.find(t=>t.id===id);t.priority='P2';t.description+=' 12/18調整：這兩天不要求Owner完成整包定調；Claude先完成可獨立的本機候選，需要決策仍拆小題詢問，不代填核准。';}
  const local=tasks.find(t=>t.id==='ONE-C-03');
  local.description='共同執行碼以dc5d7afd為基準。第一包443檔／96個公開GS已staged，原始來源複本hash與pin正規化比較分開。Codex已補29個HTML片段第二包（7變更），放在phase2-weekend-engineering-20261218/incoming-html。尚未合併、啟動或對齊完成。';
  local.blocker='第二包已準備，待Claude核對並產生完整合併結果；Python reader仍blocked，不得換路讀取。index.html本機綁定與Sandbox全量合併仍需安全核對。';
  tasks.find(t=>t.id==='ONE-C-20').priority='P2';
  tasks.find(t=>t.id==='ONE-C-20').description+=' 這兩天先讓位給三目錄、版本、DB與GS本機實作；完成主要工程後再補全頁互動，Owner之後接續定義角色權限。';
  const estimate=tasks.find(t=>t.id==='ONE-J-02');estimate.dependsOn=[];estimate.description='現在即可整理工作量、風險與待決假設，不以Owner完成整包RBAC作為開始前提。正式Server交期仍待業務定調與工程師協助確認，不是週一交付承諾。';
  tasks.push(
    task('P2-LOCAL-DB','claude','server','建立Supabase相容的本機DB遷移實作','ready',['保留全部來源欄位與原值追溯的staging','產出可執行SQL migrations與主線合成fixtures','在新建且可丟棄的隔離Postgres驗證或明列工具阻擋'],{participants:'joint',priority:'P0',source:engineeringSource,description:'以真實SQL實作取代只有註解的schema候選。未知888欄與六欄待決不猜值；去重先分類、保留來源，不刪業務資料。不得連雲端、既有DB或讀真實資料列；未取得真Postgres驗證不能標完成遷移。'}),
    task('P2-LOCAL-TS','claude','server','建立TypeScript本機PO遷移切片','ready',['移植已驗證核心與adapter型別並啟用strict','補M7轉移防護測試及跨request文件復用／拒絕候選','保留相容對照並提供可執行本機測試入口'],{participants:'joint',priority:'P0',source:engineeringSource,description:'工程建議TypeScript／Node.js LTS，不只是改副檔名或as any包裝。補來源強指紋、lease與未知結果恢復測試；renderer／DB若仍fake要明列。登入與RBAC未定時預設拒絕正式動作，不暫時全開。'}),
    task('P2-LOCAL-REPLAY','claude','prepare','準備週一可重現的本機工程檢查','ready',['記錄三目錄角色、共同版本與環境例外','提供啟動、測試、資料對帳與失敗重現命令','分列工程師可確認事項、未移植與需要Owner的小決策'],{participants:'joint',priority:'P0',source:engineeringSource,description:'12/21由工程師協助確認能否繼續，不是正式交付。不等Owner整包定調才準備；套件、Postgres、Docker或tsc缺少須明列BLOCKED_TOOLING，不把假資料測試當實際DB或雲端驗收。'})
  );
  const localReviewSource='Claude phase2-local-eng-20261218；Codex phase2-local-review-20261218獨立覆核11套、116檔hash與合成快照探針';
  const mergeTask=tasks.find(t=>t.id==='ONE-C-03');mergeTask.status='doing';mergeTask.steps[0].done=true;mergeTask.steps[1].done=true;
  mergeTask.description='Local Server已合併94個公開runtime檔案（81修改／13新增），另22個只驗證。Codex獨立核對116個目的hash與B紀錄一致；不代表獨立重算Git blob或三環境相容。尚未stage／commit／啟動正式前端。';
  mergeTask.blocker='index.html仍是合併基準版，不能啟動為隔離前端；設定與受限GS不覆蓋，Sandbox仍須以v77另作三方合併。';mergeTask.source=localReviewSource;
  for(const id of ['P2-LOCAL-DB','P2-LOCAL-TS','P2-LOCAL-REPLAY']){const t=tasks.find(t=>t.id===id);t.status='doing';t.source=localReviewSource;t.steps.forEach(s=>s.done=true);}
  const dbTask=tasks.find(t=>t.id==='P2-LOCAL-DB');dbTask.steps.push({id:'integration-source',text:'統一attempt契約並讓完整PO來源使用同一DB快照',done:false});dbTask.description='已有8組up/down SQL、92個staging view、12核心表及0009持久化增量；真PG185斷言與13故障情境為Claude證據，本輪Codex未重跑。1,909欄僅raw/staging、391為core text、六欄OPEN，非真資料型別或去重驗收。';dbTask.blocker='Codex合成探針重現表頭／明細／倉庫混代；SKU／範本仍有static grids，來源版本及attempt語意待整合。';
  const tsTask=tasks.find(t=>t.id==='P2-LOCAL-TS');tsTask.steps.push({id:'integration-contract',text:'對齊TS／cjs／SQL／持久化的公開查詢、收據與來源版本契約',done:false});tsTask.description='TypeScript strict及持久化typecheck由Codex重跑通過；原指紋漏鍵已不再重現。783函式清冊僅71 TS實作，其餘含adapter／相容層／未知與686未移植。J6只在持久化層有候選模式；Send PO／Drive／Gmail未移植。';tsTask.blocker='query ctx仍可省略；UNKNOWN attempt及REUSED收據語意跨層不一致，outbox尚無投遞worker。';
  const replayTask=tasks.find(t=>t.id==='P2-LOCAL-REPLAY');replayTask.steps.push({id:'report-integrity',text:'修正人工UNRUN總結與mask_check落盤，整理未追蹤工程的可重現manifest',done:false});replayTask.description='單一入口已有17套分類與loopback只讀demo。Claude全17套PASS，Codex獨立選11套PASS、刻意略過6套；人工M1–M4未執行。不是正式交付或移植完工，舊index仍不可當隔離前端啟動。';replayTask.blocker='完整性摘要忽略人工UNRUN，mask_check在JSON寫出後才設定；需補真正可重現的工程檔案入口。';
  const integrationReviewSource='Claude phase2-integration-20261218；Codex phase2-integration-review-20261218：LATEST hash／128檔hash／14套獨立子集';
  const delivered={
    'P2-LOCAL-DB':['契約V2、同一唯讀快照、DB SKU／範本來源及真DB整合候選已交付。6套真PG是Claude證據，本輪Codex未重跑；欄位報告仍漏計0011的72個增量，另列後續修正。','phase2-local/persist/migrations/0010–0012；persist/src/db_source.ts；integrator/final的P3–P6'],
    'P2-LOCAL-TS':['TS／cjs／adapter已統一UNKNOWN attempt與public_outcome，公開service預設拒絕；strict及本機測試由Codex子集重跑通過。SQL靠真DB測試，不是所有跨層差異都由typecheck保證。公開service競態另列P2-SVC-ATOMIC-GATE。','phase2-local/contract/CONTRACT.md；persist/src/service.ts；codex-subset/report.json'],
    'P2-LOCAL-REPLAY':['報告已分AUTOMATED、MANUAL、READY；mask_check已落盤、LATEST驗hash通過，128個重現檔hash一致。24套為Claude全跑；Codex獨立14套，人工M1–M4仍UNRUN。','phase2-integration-20261218/E/LATEST.json；REPRO-MANIFEST.csv；integrator/final/run-all-report.json']
  };
  for(const [id,[summary,evidence]] of Object.entries(delivered)){
    const t=tasks.find(t=>t.id===id);t.steps.forEach(s=>s.done=true);t.steps.push({id:'owner-integration-review',text:'我已查看本機工程候選與剩餘缺口，記錄確認意見（不代表業務驗收）',done:false});
    t.owner='owner';t.participants='joint';t.status='review';t.blocker='';t.description=summary;t.source=integrationReviewSource;
    t.handoff={from:'claude',to:'owner',at:'2026-12-18T03:34:47.581Z',summary,evidence,acknowledged:false,reviewStepId:'owner-integration-review'};
  }
  tasks.push(
    task('P2-SVC-ATOMIC-GATE','claude','server','封住request與授權資源綁定的競態','ready',['以barrier及兩連線重現跨PO搶用request ID','統一驗權及不可變資源綁定邊界','驗證拒絕不洩漏指紋、收據、文件或attempt'],{participants:'joint',priority:'P0',source:integrationReviewSource,description:'目前僅本機library，不是Live漏洞。HTTP接線前必修；其他內部交易與fixture可平行，不等Owner整包RBAC。'}),
    task('P2-DB-RECONCILE','claude','server','讓DB覆蓋與匯入分類對齊實際migration','ready',['把0011新增72欄納入統一來源映射','區分跨batch未變、變更候選及衝突，保留原值','補必填空白檢查與工廠彙總的來源line追溯'],{participants:'joint',priority:'P0',source:integrationReviewSource,description:'現有391／1909是舊基線，不能當最新實體覆蓋。新增text欄不等於語意型別或真資料去重通過，不刪來源、不自動覆寫core。'}),
    task('P2-SHIP-DRAFT','claude','server','完成已核准計畫到出貨草稿與預留的交易切片','ready',['追溯公開GS規則並建立已核准的合成計畫','同交易驗狀態／版本並建立草稿、明細、連結與預留','測重送、併發搶庫存、來源漂移及失敗全回滾','提供可重現的本機入口與原24套回歸'],{participants:'joint',priority:'P0',source:integrationReviewSource,description:'承接測試fixture已核准狀態，不新增正式Approve角色或重寫公式。只用一次性loopback真DB；沒有真出貨、Confirm完成、Drive或Email副作用。HTTP接線需先封住service競態，但內部交易可先開發。'})
  );
  const shipReviewSource='Claude phase2-ship-slice-20261218；Codex phase2-ship-review-20261218：LATEST三hash、165檔hash、15套獨立子集；真PG未重跑';
  for(const id of ['P2-DB-RECONCILE','P2-SHIP-DRAFT']){
    const t=tasks.find(t=>t.id===id);t.steps.forEach(s=>s.done=true);t.steps.push({id:'owner-ship-review',text:'我已查看本機候選與差異，記錄確認意見（不是Live驗收）',done:false});t.owner='owner';t.status='review';t.source=shipReviewSource;
    const summary=id==='P2-DB-RECONCILE'?'DB覆蓋已納入0011：2,306來源欄／463實體欄（core433、ref30），promotion391、語意型別與真資料已驗均0。跨batch分類、空白必填與顯示追溯已有合成候選；業務鍵仍OPEN。':'已核准合成Plan到Draft、明細、預留、收據與outbox已有同交易候選。不是正式Approve／取消／Confirm／Dispatch；庫存仍fixture，不是真實庫存來源介接。';
    t.description=summary;t.handoff={from:'claude',to:'owner',at:'2026-12-18T05:57:01.275Z',summary,evidence:'phase2-ship-slice-20261218/integrator/FINAL-RESULT.md；G/CHECKLIST.md',acknowledged:false,reviewStepId:'owner-ship-review'};
  }
  const svc=tasks.find(t=>t.id==='P2-SVC-ATOMIC-GATE');svc.steps.forEach(s=>s.done=true);svc.steps.push({id:'effect-truth',text:'修正gate／machine後拒絕仍回writes:0及render_called:false的不實保證',done:false});svc.status='doing';svc.source=shipReviewSource;svc.description='request／PO不可變綁定與白名單投影已有真DB證據；仍須修正後驗權失敗的副作用回報，不能把回應DENY當成已回滾。接寫入HTTP前必修。';
  const decisions=[
    ['P2-DEC-STOCK-OWNER','確認共享工廠庫存的公司粒度','庫存池是否需要按庫存所有公司區分？',[['WAREHOUSE_SKU','倉＋SKU，不按公司分池'],['WAREHOUSE_SKU_OWNER','倉＋SKU＋庫存所有公司分池']],'只記錄候選政策；需求公司與庫存所有公司仍分開保留。多所有者歧義在未定前HOLD，不代選。','P0'],
    ['P2-DEC-STOCK-CONDITION','確認預留是否區分庫存狀況','預留時是否必須符合New／Like New等庫存狀況？',[['MATCH_CONDITION','必須符合庫存狀況'],['NO_STOCK_CONDITION','庫存側不按狀況分池']],'目前GS缺少這個庫存維度；不能用listing狀況冒充庫存原始資料，也不能暗自把缺值當New。','P0'],
    ['P2-DEC-DRAFT-CANCEL','確認取消後釋放與重建草稿規則','取消草稿後，預留是否退回，且同計畫能否重建？',[['RELEASE_RECREATE','釋放預留，允許建立新草稿'],['RELEASE_NO_RECREATE','釋放預留，不允許直接重建'],['HOLD_MANUAL','先保留待人工處理，不自動釋放或重建']],'只適用未Confirm／Dispatch草稿；已出貨的逆向扣帳不是本題。其他組合可先寫備註，不必勉強選。','P0'],
    ['P2-DEC-PO-REUSE','確認同PO同內容的新請求','同PO同內容的新request是否沿用既有文件？',[['REUSE_EXISTING','沿用既有文件；刻意重產走獨立命令'],['REFUSE_DUPLICATE','拒絕新請求重複產生']],'J6兩模式都保持可測；本機選擇不會重產文件或改Live。','P1'],
    ['P2-DEC-PO-HOLD','確認拒絕或HOLD後的重試政策','既有文件請求被拒絕或HOLD後，新請求可否自動重試？',[['MANUAL_RESOLVE','不盲目重產，須具名人工處理'],['RETRY_CANDIDATE','允許受控重試，細節待工程契約確認']],'保留查詢及找回既有收據；即使選受控重試，也不允許忽略未知副作用直接再產一份。','P1'],
    ['P2-DEC-BLANK-FC','確認空白且未綁定FC的處置','庫存條件空白且未綁到listing的FC如何處理？',[['HOLD_FOR_REVIEW','保留原值並待審'],['LEGACY_NEW','沿用Live現行空白視為新品的行為']],'僅新Server規劃候選；不修改Live，不補寫或刪除來源資料。','P1']
  ];
  for(const [id,title,question,options,description,priority] of decisions)tasks.push(task(id,'owner','contract',title,'ready',['閱讀問題與候選差異','記錄選擇；若需其他方案先寫備註'],{participants:'joint',priority,source:shipReviewSource,description,decision:{question,options:options.map(([id,label])=>({id,label})),choice:''}}));
  const existingOwnerSource='既有Owner決策：Local Server/docs/phase2/preparation/22-owner-decision-pack.md §0.6 D-1、§0.8、§0.13（第38／40輪更正）；不是本輪新核准';
  const poolDecision=tasks.find(t=>t.id==='P2-DEC-STOCK-OWNER');poolDecision.title='既有定調：庫存池為倉庫紀錄加主SKU';poolDecision.description='TW／CN工廠庫存屬ResTW、可供所有公司；海外同實體倉依公司拆成不同倉庫紀錄。池鍵warehouse_id＋主SKU，不另加貨主維度；異動仍分別保存需求公司與庫存所有公司。權威倉庫主檔不可靠時拒絕。既有政策已定，程式仍待對齊。';poolDecision.decision.choice='WAREHOUSE_SKU';poolDecision.status='done';poolDecision.steps.forEach(s=>s.done=true);poolDecision.source=existingOwnerSource;
  const conditionDecision=tasks.find(t=>t.id==='P2-DEC-STOCK-CONDITION');conditionDecision.title='既有定調：Listing與倉庫用途檢查狀況';conditionDecision.description='New／Like New同一主SKU、分開倉庫；受信Listing condition＋倉庫用途決定資格，不把condition加進庫存池鍵，不看倉名或SKU字尾。讀到欄位空白依既有預設，但主檔未讀到／失敗／不可信一律未知並拒絕；工廠只出New。政策已定，工程仍待對齊。';conditionDecision.decision.options.push({id:'WAREHOUSE_LISTING_ELIGIBILITY',label:'沿用已定RC-5：可信Listing＋倉庫用途資格，庫存池仍倉庫＋主SKU'});conditionDecision.decision.choice='WAREHOUSE_LISTING_ELIGIBILITY';conditionDecision.status='done';conditionDecision.steps.forEach(s=>s.done=true);conditionDecision.source=existingOwnerSource;
  tasks.push(
    task('P2-PG-SAFETY','claude','prepare','強化一次性PG停止與清理的路徑驗證','ready',['檢查run絕對路徑、root界線、marker及data一致性','pg_ctl停止失敗或PID仍存活時禁止刪除','用外部路徑、偽marker、reparse反例測安全拒絕'],{participants:'joint',priority:'P0',source:shipReviewSource,description:'Codex發現stop目前只驗marker存在便可能遞迴刪run；先以合成暫存目錄測防護，安全後再跑真DB。不得對既有資料夾清理或調整guard。'}),
    task('P2-STOCK-BRIDGE','claude','server','建立可追溯的庫存來源介接候選','ready',['從已取得公開schema追溯真實庫存帳與預留來源','對齊已定倉庫加SKU池及RC-5可信來源資格','以合成匯出測對帳及未知規則拒絕，不連真資料'],{participants:'joint',priority:'P0',source:shipReviewSource,description:'Owner早已決定倉庫＋主SKU池、公司綁倉、New／Like New分倉與工廠只出New；依22 §0.6／0.8／0.13對齊，不重問、不延續condition／owner作額外池鍵。來源缺失不得套欄位空白預設，也不把fixture升格成正式庫存權威。'}),
    task('P2-SHIP-CLIENT-CONTRACT','claude','server','建立出貨命令前端契約與隔離驗收入口','ready',['定義query回傳版本／digest與命令request／receipt','測stale version、結果未知查詢及同ID重送','只用獨立synthetic本機入口，不啟動Live綁定index'],{participants:'joint',priority:'P1',source:shipReviewSource,description:'先做framework無關client契約及合成測試；安全gate與副作用契約未修好前不接寫入HTTP，也不改真正頁面API綁定。'})
  );
  const delegatedAuthority='Owner本輪同意：Codex先覆核第一批四項，符合才通過，不代核准業務政策；第二批先做缺口審查。';
  const delegatedEvidence='outputs/phase2-delegated-review-20261218/REVIEW.md；parity/report.json；scope-check-final.json';
  const reviewAt='2026-12-18T07:47:11Z';
  const technicalPasses={
    'ONE-C-02':'表頭清冊技術通過：23/23及獨立multiset核對2,306欄，無漏列／重列；六欄OPEN與888型別未知保留。只驗本機既有表頭快照，不含語意映射、真資料或工程師簽核。',
    'ONE-C-12':'限定純核心技術通過：dc5d7afd下身分／join／範本130/130，另預覽149/149。X1安全拒絕為明列差異；F1/F2/F4仍待工程師檢視，schema guard／Drive／寄送不是本次通過範圍。',
    'ONE-C-13':'checksum相容測試技術通過：正確pin下106/106、零SKIP。僅相容既有canonical與32-bit checksum，不把它當密碼學安全指紋或整個來源checksum已移植。'
  };
  for(const [id,scope] of Object.entries(technicalPasses)){const t=tasks.find(t=>t.id===id),s=t.steps.find(s=>s.id===t.handoff.reviewStepId);s.text='Codex已依Owner本輪授權完成本項限定技術覆核（不是Owner業務核准）';s.done=true;t.status='done';t.description=scope;t.source=delegatedEvidence;t.technicalReview={reviewer:'Codex',verdict:'passed',at:reviewAt,scope,evidence:delegatedEvidence,authority:delegatedAuthority};}
  const replayReturn=tasks.find(t=>t.id==='P2-LOCAL-REPLAY');replayReturn.owner='claude';replayReturn.status='doing';replayReturn.steps.push({id:'latest-entry-correction',text:'更新README的最新指標與過期worker／validator敘述，最後同一基準重產重現清單',done:false});replayReturn.description='Codex本輪不通過：README最新指標仍指舊24套輪次，且仍寫沒有outbox worker／未逐欄驗證。舊33套報告hash有效，但165檔中23檔已由Claude續修，不能證明當前新程式全過；保留舊證據，不覆寫。';replayReturn.source=delegatedEvidence;replayReturn.technicalReview={reviewer:'Codex',verdict:'changes_requested',at:reviewAt,scope:replayReturn.description,evidence:delegatedEvidence,authority:delegatedAuthority};
  const partialReviews={
    'ONE-C-06':'已抽核既有設計與空白工程師簽核欄；142表vNext設計、當前執行schema及來源處置須補同一版對照，不核准全部DDL或約束。',
    'ONE-C-07':'134動作與最新186出貨控制列不是同一計數單位；需合併穩定ID、40個清冊內COMMAND缺口及2個清冊外動態控制，不能宣稱全頁完整。',
    'ONE-C-09':'追溯表可讀；已有Owner庫存池與RC-5定調必須接回動作／來源契約。未實作與UNKNOWN保留，暫不核准全線Workflow。',
    'ONE-C-15':'任務引用的v3仍寫MERGED0及舊進度；應把歷史與最新入口分開，與v9任務／當前續修結果一致後再覆核，不把舊文件刪掉。',
    'P2-DB-RECONCILE':'生成報告一致性獨立檢查PASS：baseline56752d96、2306來源／463實體／0異常；真DB產生器與跨batch交易本輪未重跑，當前程式持續變更，僅部分覆核，不整卡通過。'
  };
  for(const [id,scope] of Object.entries(partialReviews))tasks.find(t=>t.id===id).technicalReview={reviewer:'Codex',verdict:'partial',at:reviewAt,scope,evidence:delegatedEvidence,authority:delegatedAuthority};
  const ownerQuestions={
    'P2-DEC-DRAFT-CANCEL':['僅未Confirm／Dispatch草稿：取消時釋放尚未耗用預留？計畫內容未改且仍有效核准時，可否用新草稿ID重建？','推薦釋放＋可重建；保留舊取消紀錄與原始收據，新建草稿用新ID。同request重送不能重複釋放。已扣帳／外部作業不在本題，先拒絕另案。權限與誰能取消仍需既有gate，不因本選擇自動開放。'],
    'P2-DEC-PO-REUSE':['同PO同內容已有成功文件，新request是沿用文件還是拒絕重複？','推薦沿用既有成功文件，刻意重產走獨立命令；只談文件產物，不表示重寄Email、重發PO或跳過權限／版本檢查。內容改變不算同內容。'],
    'P2-DEC-PO-HOLD':['結果未知或HOLD時，是否禁止新request盲目重產，先查原request並交有權者處理？','推薦先查狀態／收據，不自動換ID重產。有權者核對既有文件、來源與嘗試後再處理。系統須區分已知成功、已證明未執行與未知，不能用假writes:0當重試依據。'],
    'P2-DEC-BLANK-FC':['FC列condition空白且沒有可信listing綁定，新Server應保留待審，還是沿用Live空白視為新品？','推薦原值保留、待審並排除自動規劃，補可信綁定後重新驗證；不補造listing。此題限未綁定FC，不改已定RC-5對可信Listing空白的預設，也不修改Live。']
  };
  for(const [id,[question,description]] of Object.entries(ownerQuestions)){const t=tasks.find(t=>t.id===id);t.decision.question=question;t.description=description;t.source='outputs/phase2-delegated-review-20261218/OWNER-QUESTIONS.md；未代填Owner選項';}
  const ownerDecisionSource='Owner明確回覆：1.A／2.A／3.A／4.B；記錄於2026-12-18T08:02:34Z；outputs/phase2-owner-decisions-20261218/DECISIONS.md';
  const adoptedDecisions={
    'P2-DEC-DRAFT-CANCEL':['RELEASE_RECREATE','Owner已定1A：僅未Confirm／Dispatch、未開始外部物流作業的草稿，取消時釋放尚未耗用預留；原計畫內容未改且核准仍有效，可用新草稿ID重建。舊紀錄與收據保留，同request不得重複釋放。不自動開放取消權限；程式尚待實作驗證。'],
    'P2-DEC-PO-REUSE':['REUSE_EXISTING','Owner已定2A：同PO同內容已有成功文件時沿用；刻意重產另走獨立命令並重新驗權。只談文件產物，不代表重寄Email、重發PO或略過來源版本檢查。程式尚待套用已定模式。'],
    'P2-DEC-PO-HOLD':['MANUAL_RESOLVE','Owner已定3A：結果未知／HOLD先查原request與收據，由有權人員具名處理，不換新ID盲目重產。已知成功、已證明未執行、未知分開。不得以假writes:0誘導重試；正式角色未因本題開放。'],
    'P2-DEC-BLANK-FC':['LEGACY_NEW','Owner已定4B：新Server沿用Live現行空白且未綁定FC視為新品的行為；保留原值、標記推定與來源，不補造listing。不改Live、不覆蓋已定RC-5、不把來源缺失／讀取失敗當空白，也不取消REVIEW_REQUIRED的排除規則。程式尚待實作驗證。']
  };
  for(const [id,[choice,description]] of Object.entries(adoptedDecisions)){const t=tasks.find(t=>t.id===id);t.decision.choice=choice;t.status='done';t.steps.forEach(s=>s.done=true);t.steps[1].text='已依Owner明確回覆記錄本題定調（不代表程式已套用或部署）';t.description=description;t.source=ownerDecisionSource;}
  tasks.push(
    task('P2-SHIP-CANCEL-RECREATE','claude','server','落實草稿取消釋放與新ID重建','ready',['按1A限定草稿狀態與有效核准，保留舊草稿','同交易取消、釋放尚未耗用預留、保存收據與outbox','測重送不重釋放、取消與建立併發、失敗回滾及新ID重建'],{participants:'joint',priority:'P0',source:ownerDecisionSource,dependsOn:['P2-DEC-DRAFT-CANCEL'],description:'只做本機合成候選，未Confirm／Dispatch且無外部作業才可取消。不得刪歷史、重用已取消草稿ID、重複釋放，亦不因此開放任何角色的取消權限。'}),
    task('P2-PO-RECOVERY-POLICY','claude','server','落實已定PO文件沿用與未知結果恢復政策','ready',['按2A沿用同PO同內容的成功文件，不自動寄信或發行','按3A未知／HOLD查原請求並進具名處理，不盲目重產','測同ID異內容、跨公司拒絕、回應遺失及重產獨立命令'],{participants:'joint',priority:'P0',source:ownerDecisionSource,dependsOn:['P2-DEC-PO-REUSE','P2-DEC-PO-HOLD'],description:'不把Owner決策當正式RBAC或Drive串接授權。保留替代模式的負向／相容測試，但本機已定政策必須明確走REUSE_EXISTING與MANUAL_RESOLVE，不再列成Owner未答。'}),
    task('P2-FC-LEGACY-NEW','claude','server','落實未綁定空白FC的新品相容規則','ready',['按4B在新Server保留空白FC的新品有效值與來源標記','原值與有效值分開，不補造listing或改寫Live','測可信空白、明示Like New、來源失敗及REVIEW_REQUIRED各自處理'],{participants:'joint',priority:'P0',source:ownerDecisionSource,dependsOn:['P2-DEC-BLANK-FC'],description:'必須採Owner選的B，不沿用先前推薦的HOLD_FOR_REVIEW作預設。只有condition這一層相容，不略過其他資格、型別、數量、綁定審查或資料可信度檢查。'})
  );
  const roundEReview='outputs/phase2-owner-impl-review-20261218/REVIEW.md；evidence-check.json；codex-subset/report.json；codex-pg/report.json';
  const cancelImpl=tasks.find(t=>t.id==='P2-SHIP-CANCEL-RECREATE');cancelImpl.status='doing';cancelImpl.steps.forEach(s=>s.done=true);cancelImpl.steps.push({id:'reapproved-plan',text:'以當次有效核准版本建立新草稿，不被舊ENDED歷史版本永久鎖死',done:false});cancelImpl.source=roundEReview;cancelImpl.description='1A本機交易已實作。Codex真PG的16/16情境通過，但P16整套因中文資料路徑停止失敗而FAIL，不能算PASS。0021與create仍拒絕同Plan內容改變再核准後重建；Confirm只是替身、有PO allocation的取消仍HELD。';
  const recoveryImpl=tasks.find(t=>t.id==='P2-PO-RECOVERY-POLICY');recoveryImpl.status='doing';recoveryImpl.steps[0].done=true;recoveryImpl.steps[1].done=true;recoveryImpl.steps.push({id:'gate-commit-fault',text:'補GATE_COMMIT_FAILED故障注入與逐項跨公司／重放／重產證據',done:false});recoveryImpl.source=roundEReview;recoveryImpl.description='2A／3A已套入候選。Codex真PG的13/13情境通過，但P17整套清理FAIL；不與Claude45/46混算。具名人工入口仍預設拒絕；提交失敗副作用路徑尚缺注入，整卡不通過。';
  const fcImpl=tasks.find(t=>t.id==='P2-FC-LEGACY-NEW');fcImpl.status='doing';fcImpl.steps.forEach(s=>s.done=true);fcImpl.steps.push({id:'planning-collision',text:'規劃接線前保留4B並識別綁定／未綁定重疊，不默默雙算或刪列',done:false});fcImpl.source=roundEReview;fcImpl.description='4B純模組已實作，Codex獨立41＋7＋3項PASS；舊Live對照是手移植，不是實跑GS。尚無planning consumer，已重現同站點年份SKU兩列均可規劃的風險；變異仍工具阻擋，未整卡通過。';
  const pgSafety=tasks.find(t=>t.id==='P2-PG-SAFETY');pgSafety.status='doing';pgSafety.steps[0].done=true;pgSafety.steps[1].done=true;pgSafety.steps.push({id:'unicode-stop',text:'修復中文資料根目錄的PIDFILE_DATA_MISMATCH與停止殘留，保留安全拒絕',done:false});pgSafety.source=roundEReview;pgSafety.description='Codex U10為69 PASS／1 SKIP，U11為16 PASS；獨立P16／P17在中文路徑拒絕停止，留下兩實例，故整套FAIL。已核對marker／PID／OS命令列後只停止Codex自建實例，目錄保留。不可關掉路徑檢查或換ASCII路徑就宣稱修好。';
  const stockBridge=tasks.find(t=>t.id==='P2-STOCK-BRIDGE');stockBridge.status='doing';stockBridge.steps[0].done=true;stockBridge.steps[1].done=true;stockBridge.steps.push({id:'warehouse-flags',text:'接入已定is_active與補貨旗標，來源版本改變時提交前重驗',done:false});stockBridge.source=roundEReview;stockBridge.description='倉庫＋主SKU與RC-5已入本機來源adapter，仍只用合成資料。Owner本輪已定：停用不得新建草稿；停補貨但仍啟用不攔已核准出貨。尚未接旗標，預留單一writer／切換epoch先做工程候選，不執行Live切換。';
  const clientContract=tasks.find(t=>t.id==='P2-SHIP-CLIENT-CONTRACT');clientContract.status='doing';clientContract.steps[0].done=true;clientContract.steps[1].done=true;clientContract.steps.push({id:'cancel-query-codec',text:'補取消查詢cancelPolicy接線、重新核准與取消原因碼的codec端到端驗證',done:false});clientContract.source=roundEReview;clientContract.description='framework無關client已有Codex獨立13＋4項PASS；未接正式前端或HTTP。取消狀態查詢／新原因碼與重新核准路徑仍須整合；不把actor前端欄位當可信身分。';
  const svcReview=tasks.find(t=>t.id==='P2-SVC-ATOMIC-GATE');svcReview.steps.find(s=>s.id==='effect-truth').done=true;svcReview.steps.push({id:'commit-outcome-fault',text:'對gate提交回應遺失及提交失敗實測，不以中性DENY掩蓋未知副作用',done:false});svcReview.source=roundEReview;svcReview.description='舊假writes:0回應已改NOT_DISCLOSED，內部效果紀錄與輸入凍結已加入；提交失敗的故障注入仍缺，狀態doing。不能以沒有明顯外洩就宣稱全路徑正確。';
  const replayReview=tasks.find(t=>t.id==='P2-LOCAL-REPLAY');replayReview.description='README最新指標與§3.E已更新；§6仍有J6 OPEN／candidate過期文字，FINAL-RESULT的「原41套全PASS」也未排除U10 SKIP。Claude45/46為其環境證據；Codex中文根目錄P16／P17清理FAIL，待修後重跑，不沿用舊通過。';replayReview.source=roundEReview;
  for(const [id,scope] of Object.entries({
    'P2-SHIP-DRAFT':'草稿切片已被0017來源橋接及0021取消歷史改動；原交接為歷史證據。目前需補重新核准銜接與Owner已定倉庫旗標，不把早期全過當現行已驗收。',
    'P2-LOCAL-DB':'本機SQL已擴充至0021候選。round-e生成報告一致性通過：baseline874da742，2306來源／463實體／0異常；真資料與語意型別未驗。中文路徑下真PG測試清理FAIL，整體DB工程仍不整卡通過。',
    'P2-LOCAL-TS':'2A／3A／4B已有本機實作及獨立strict／單元證據，但提交失敗注入、取消重新核准與FC需求重疊仍有缺口；不是Send PO／正式登入／完整Server已移植。'
  })){
    const t=tasks.find(t=>t.id===id);t.description=scope;t.source=roundEReview;t.technicalReview={reviewer:'Codex',verdict:'partial',at:'2026-12-18T10:22:08Z',scope,evidence:roundEReview,authority:delegatedAuthority};
  }
  const warehouseDecisionSource='Owner本輪明確回答兩題皆A；記錄時間2026-12-18T10:22:08Z；outputs/phase2-owner-impl-review-20261218/WAREHOUSE-DECISIONS.md';
  tasks.push(
    task('P2-DEC-WH-INACTIVE','owner','contract','已定調：停用倉庫不得新建出貨草稿','done',['已取得Owner明確答覆','已記錄政策與既有資料保留邊界'],{participants:'joint',priority:'P0',source:warehouseDecisionSource,description:'is_active=false即使已有核准計畫也拒絕新建草稿；先恢復啟用並重驗。不刪庫存、不自動取消既有草稿，不阻止查詢或受控釋放預留。工程旗標接線仍待實作。',decision:{question:'停用倉庫是否仍可供已核准計畫新建Shipment Draft？',options:[{id:'REFUSE_NEW_DRAFT',label:'拒絕新建，恢復啟用後重驗（Owner已選）'},{id:'ALLOW_APPROVED_ONLY',label:'已有核准計畫仍可新建，其他檢查照常'}],choice:'REFUSE_NEW_DRAFT'}}),
    task('P2-DEC-WH-REPLENISH-OFF','owner','contract','已定調：停補貨不等於停用出貨倉','done',['已取得Owner明確答覆','已記錄規劃與已核准出貨的不同邊界'],{participants:'joint',priority:'P0',source:warehouseDecisionSource,description:'is_active=true而is_replenishment_enabled=false，只排除自動補貨／規劃；已核准出貨仍可繼續，來源、版本、庫存與權限照常驗。不代表停用倉也可出貨，工程仍待接線。',decision:{question:'仍啟用但停止自動補貨的倉庫，可否供已核准計畫建立草稿？',options:[{id:'PLANNING_ONLY',label:'只排除自動規劃，已核准出貨可繼續（Owner已選）'},{id:'BLOCK_NEW_DRAFT',label:'連已核准計畫也禁止新建草稿'}],choice:'PLANNING_ONLY'}}),
    task('P2-FC-DEMAND-RECONCILE','claude','server','識別FC需求重疊並建立規劃對帳入口','ready',['保留4B分類與各列來源，偵測同年站點SKU的綁定／未綁定重疊','產出不刪列、不猜綁定的碰撞對帳與局部阻擋候選','測單純空白FC仍可依4B處理，歧義需求不默默相加或選一筆'],{participants:'joint',priority:'P0',source:roundEReview,dependsOn:['P2-DEC-BLANK-FC'],description:'Codex已重現兩列100均plannable、key不同，下游直接sum會200。只重現風險，不表示已確認兩列是同一需求；不能擅自改100、200或全未綁定REVIEW_REQUIRED。數量語意無證據時列出最小案例再問Owner。'})
  );
  const roundFReview='outputs/phase2-ship-closure-review-20261218/REVIEW.md；evidence-check.json；codex-subset/report.json';
  const fStep=(id,stepId,text,done)=>{const t=tasks.find(t=>t.id===id),s=t.steps.find(s=>s.id===stepId);if(s){s.done=done;}else{t.steps.push({id:stepId,text,done});}};
  for(const[id,stepId]of [['P2-PG-SAFETY','unicode-stop'],['P2-SHIP-CANCEL-RECREATE','reapproved-plan'],['P2-STOCK-BRIDGE','warehouse-flags'],['P2-SHIP-CLIENT-CONTRACT','cancel-query-codec'],['P2-SVC-ATOMIC-GATE','commit-outcome-fault'],['P2-PO-RECOVERY-POLICY','gate-commit-fault'],['P2-FC-LEGACY-NEW','planning-collision']])fStep(id,stepId,'',true);
  fStep('P2-PG-SAFETY','p9-unicode','修復P9出貨重現的中文路徑檢查，維持安全拒絕及清理gate',false);
  fStep('P2-SHIP-CANCEL-RECREATE','confirm-cancel-race','接入可信Approve／Confirm命令並驗證取消競態，不以fixture冒充完整流程',false);
  fStep('P2-STOCK-BRIDGE','writer-register','按Owner已定C建立逐池單一writer與opening預留對帳候選，不執行切換',false);
  fStep('P2-SVC-ATOMIC-GATE','pg-store-real-db-mutants','在獨占測試時窗驗證pg_store的提交結果與來源binding變異',false);
  fStep('P2-PO-RECOVERY-POLICY','durable-audit','驗證提交不確定與audit不可用時的保證邊界，不宣稱每筆必定留存',false);
  fStep('P2-FC-LEGACY-NEW','planner-boundary','保留4B，規劃consumer採已定數量對帳契約，非直接加總各列',false);
  fStep('P2-LOCAL-REPLAY','latest-entry-correction','',true);
  fStep('P2-LOCAL-REPLAY','p9-unicode','P9中文路徑與完整重跑證據仍須完成，M1至M4不代簽',false);
  const fDescriptions={
    'P2-PG-SAFETY':'round-f已修嚴格UTF-8／ACP路徑解碼與OS身分核對，清理失敗會停止後續DB套件。Codex獨立中文根目錄P16／P17／P19整套與清理皆PASS。U10為97 PASS／1 SKIP；P9仍僅ASCII，不能宣稱所有路徑完成。舊失敗證據保留。',
    'P2-SHIP-CANCEL-RECREATE':'0022的Server核准epoch已解除同Plan重新核准後永久鎖死；Codex中文根P16為26/26且清理PASS。核准仍由fixture狀態轉換觸發，正式Approve／Confirm命令未做；有PO allocation的取消仍HELD，不整卡通過。',
    'P2-STOCK-BRIDGE':'0023已接Owner倉庫兩開關，來源版本與DB有守門，Codex P16含W01至W04通過。來源主檔仍合成；空白is_active的GS規則依路徑不同，不能套單一全域預設。Owner已選C逐池單writer，對帳與切換尚未執行。',
    'P2-SHIP-CLIENT-CONTRACT':'Codex獨立client20＋static5通過，已含取消與狀態codec、新核准與倉庫原因碼；仍是fake transport，不是正式前端／HTTP已接通，不以client actor作可信身分。',
    'P2-SVC-ATOMIC-GATE':'Codex中文根P19為10/10且清理PASS。GC01及GC05提交前已驗ABORTED；GC05提交瞬間未必觀察到兩種排程結果。store真DB變異尚未跑；audit為best-effort，不保證故障時每筆都持久化。',
    'P2-PO-RECOVERY-POLICY':'2A／3A本機已套用；Codex中文根P17為13/13、P19為10/10且清理PASS。相同request_id恢復，不自動換ID；正式身分、人工處理角色及外部副作用仍未開放，提交稽核故障邊界待補。',
    'P2-FC-LEGACY-NEW':'4B保持不變；Codex獨立FC51既有＋27對帳測試PASS。新reconcile不寫資料、含糊數量不當0；未接planner。Owner另選唯一配對等量只算一份，尚待數量政策實作。',
    'P2-LOCAL-REPLAY':'已更正README J6及舊41套全PASS措辭。228檔manifest與210檔快照核對正確；Codex本輪選16套，15 PASS／U10 SKIP，含3套中文根真PG清理PASS。P9中文根與M1至M4仍未完成，未整卡核准。'
  };
  for(const[id,description]of Object.entries(fDescriptions)){const t=tasks.find(t=>t.id===id);t.description=description;t.source=roundFReview;}
  tasks.find(t=>t.id==='P2-DEC-WH-INACTIVE').description+=' round-f更正：0023已接本機合成旗標檢查，正式來源資料尚未驗。';
  tasks.find(t=>t.id==='P2-DEC-WH-REPLENISH-OFF').description+=' round-f更正：0023已接本機合成旗標檢查，正式來源資料尚未驗。';
  const fcReconcile=tasks.find(t=>t.id==='P2-FC-DEMAND-RECONCILE');fcReconcile.status='doing';fcReconcile.steps.forEach(s=>s.done=true);fcReconcile.source=roundFReview;fcReconcile.description='四類數量對帳純模組已有27項獨立PASS；Owner已定A，唯一NEW listing下只有一列未綁定與一列BOUND且等量，只計一份。多配對／異量待審，原列不刪不補綁；政策及planner尚未接線。';fcReconcile.dependsOn.push('P2-DEC-FC-QUANTITY');
  fStep('P2-FC-DEMAND-RECONCILE','quantity-policy','實作Owner已定的唯一配對等量計一份，異量與多配對維持暫停',false);
  fStep('P2-FC-DEMAND-RECONCILE','planner-wiring','讓規劃consumer拒絕未知／暫停數量，不將缺資料當0',false);
  for(const id of ['P2-LOCAL-DB','P2-LOCAL-TS','P2-SHIP-DRAFT']){const t=tasks.find(t=>t.id===id);t.source=roundFReview;t.technicalReview={reviewer:'Codex',verdict:'partial',at:'2026-12-18T11:49:55Z',scope:'round-f證據228檔與210快照符合；獨立strict／FC／client與3套中文根真PG通過。未驗真資料／正式Approve／Confirm／RBAC，不整卡通過。',evidence:roundFReview,authority:delegatedAuthority};t.description='round-f本機候選已擴充0022核准epoch與0023倉庫開關，Codex子集通過；'+(id==='P2-LOCAL-DB'?'型別、真實資料品質與Supabase RLS仍未驗。':id==='P2-LOCAL-TS'?'仍不是Send PO、完整GS或正式身分已移植。':'Approve／Confirm命令仍未完成，取消競態仍非完整流程。');}
  const replayF=tasks.find(t=>t.id==='P2-LOCAL-REPLAY');replayF.technicalReview={reviewer:'Codex',verdict:'changes_requested',at:'2026-12-18T11:49:55Z',scope:'舊指標／README問題已修；P9中文資料根仍未支援，保留明確未完成檢核，不代簽M1至M4。',evidence:roundFReview,authority:delegatedAuthority};
  const fOwnerSource='Owner本輪明確選C／A；outputs/phase2-ship-closure-review-20261218/OWNER-DECISIONS.md';
  tasks.push(
    task('P2-DEC-RESERVATION-WRITER','owner','contract','已定調：逐池切換且每池單一預留writer','done',['Owner已選C逐池切換','已記錄時間／順序／舊預留對帳另行核准'],{participants:'joint',priority:'P0',source:fOwnerSource,description:'池為倉庫＋主SKU，同時只能GS或Server其中一方新增／釋放預留。非同時雙寫；本輪不執行切換，不先指定日期與順序。',decision:{question:'預留權威如何切換？',options:[{id:'PER_POOL_SINGLE_WRITER',label:'C：逐池切換，每池單一writer（Owner已選）'},{id:'ALL_AT_ONCE_SERVER',label:'A：所有池同時切換Server'}],choice:'PER_POOL_SINGLE_WRITER'}}),
    task('P2-DEC-FC-QUANTITY','owner','contract','已定調：唯一配對且等量的FC只算一份','done',['Owner已選A唯一配對等量只計一次','已記錄異量／多配對待審與原列保留邊界'],{participants:'joint',priority:'P0',source:fOwnerSource,description:'同年／公司／站點／主SKU，只有一列舊未綁定FC和一列BOUND NEW且唯一NEW listing、數量相同才算一份；100＋100算100。數量不同或配對不唯一暫停待審；不刪列、不合併、不補綁定，4B不變。工程仍待接線。',decision:{question:'唯一NEW listing下，舊未綁定與BOUND NEW FC等量時如何計量？',options:[{id:'ONE_IF_UNIQUE_EQUAL',label:'A：唯一且等量算一份，其餘待審（Owner已選）'},{id:'ADDITIVE',label:'B：視為兩份獨立需求相加'}],choice:'ONE_IF_UNIQUE_EQUAL'}})
  );
  const roundGReview='outputs/phase2-ca-commands-review-20261218/REVIEW.md；evidence-check.json；fc-snapshot-probe.json；codex-subset/report.json';
  for(const[id,stepId]of [['P2-PG-SAFETY','p9-unicode'],['P2-LOCAL-REPLAY','p9-unicode'],['P2-STOCK-BRIDGE','writer-register'],['P2-SHIP-CANCEL-RECREATE','confirm-cancel-race'],['P2-FC-DEMAND-RECONCILE','quantity-policy'],['P2-FC-DEMAND-RECONCILE','planner-wiring'],['P2-FC-LEGACY-NEW','planner-boundary']])fStep(id,stepId,'',true);
  fStep('P2-LOCAL-REPLAY','pinned-gs-source','P9／P9Z對等讀取改走具名allowlist與固定pin，不直接讀Main工作樹',false);
  fStep('P2-SHIP-CANCEL-RECREATE','ready-to-ship-cancel-policy','實作Owner已選C：ready_to_ship須有可信未開始外部作業證據才可取消',false);
  fStep('P2-STOCK-BRIDGE','stock-authority-cycle','修復Confirm後同池連續建立與交回GS前餘額對帳，不回填舊GS值',false);
  fStep('P2-FC-DEMAND-RECONCILE','report-snapshot-binding','綁定FC report與可信batch／listing來源，拒絕舊報告搭不相符新snapshot',false);
  fStep('P2-FC-LEGACY-NEW','consumer-provenance','規劃讀取的來源版本對應須經驗證，不只檢查snapshot非空',false);
  fStep('P2-SVC-ATOMIC-GATE','audit-hook-bound','為不結束的audit adapter加有界等待與明確告警，不改業務結果',false);
  const gDescriptions={
    'P2-PG-SAFETY':'round-g統一textsend精確bytes路徑比對，P9中文根已有Claude完整重跑證據；264檔manifest／246快照一致。符號連結T31仍SKIP，不代表已測；舊round-f只含pg-test的檢查已被更正。',
    'P2-LOCAL-REPLAY':'round-g完整重跑68/69、U10 SKIP、人工4項UNRUN分開記。P9中文根已修，但GS對等仍直接讀Main兩個工作樹檔，未走固定pin，待補；不代簽M1至M4。',
    'P2-STOCK-BRIDGE':'0024已有逐池writer候選與0025／0026命令；沒有切換。REGISTERED_ONLY是本機相容預設，正式必須ENFORCE_ALL且具名核准。Confirm後Server與舊GS讀值不一致，交回GS未校對餘額，新增P0工程卡處理。',
    'P2-SHIP-CANCEL-RECREATE':'round-g已有真Approve／Mark-ready／Confirm與取消競態。Owner本輪選C：ready_to_ship只有Server確認外部作業尚未開始才可取消；工程未接此政策。有PO分配仍HELD，不開新角色。',
    'P2-FC-DEMAND-RECONCILE':'FC-A已實作：唯一配對精確等量只算一份，讀取邊界不把未知當0。Codex已重現舊報告可被標成不相符新batch仍回100；尚未接真正planner，需補版本／來源綁定，不能整卡通過。',
    'P2-FC-LEGACY-NEW':'4B與FC-A已有本機condition／reconcile／demand-read；真正planner仍未接。報告與batch的snapshot未驗證一致，Codex合成反例已重現，新增來源驗證檢核；不因此推翻既定政策。',
    'P2-SVC-ATOMIC-GATE':'round-g補deterministic提交矩陣與audit告警hook。store真DB變異11項有2項存活（R4狀態讀例外、B3非零xid epoch），不能勾全過；audit仍best-effort且不結束的adapter可拖住回應。'
  };
  for(const[id,description]of Object.entries(gDescriptions)){const t=tasks.find(t=>t.id===id);t.description=description;t.source=roundGReview;}
  const replayG=tasks.find(t=>t.id==='P2-LOCAL-REPLAY');replayG.technicalReview={reviewer:'Codex',verdict:'changes_requested',at:'2026-12-18T14:29:58Z',scope:'PG中文根與精確比對已修；P9／P9Z GS對等仍未走固定pin，人工M1至M4不代簽。',evidence:roundGReview,authority:delegatedAuthority};
  for(const id of ['P2-LOCAL-DB','P2-LOCAL-TS','P2-SHIP-DRAFT']){const t=tasks.find(t=>t.id===id);t.source=roundGReview;t.description='round-g已加入0024逐池writer、0025 Approve及0026 Confirm本機候選。'+(id==='P2-LOCAL-DB'?'463來源core／1843staging僅靜態；真catalog差異、型別、真資料與RLS仍未驗。':id==='P2-LOCAL-TS'?'尚缺庫存連續作業權威、FC來源綁定及完整GS功能清冊更新。':'本機真命令已有證據，但Confirm後連續出貨與安全交回GS仍未完成。');t.technicalReview={reviewer:'Codex',verdict:'partial',at:'2026-12-18T14:29:58Z',scope:t.description,evidence:roundGReview,authority:delegatedAuthority};}
  tasks.find(t=>t.id==='P2-DEC-FC-QUANTITY').description+=' round-g更正：本機FC-A及讀取邊界已接線，來源snapshot綁定仍待補。';
  tasks.find(t=>t.id==='P2-DEC-RESERVATION-WRITER').description+=' round-g更正：已有0024本機登記候選，餘額銜接與實際切換尚未完成。';
  tasks.push(
    task('P2-DEC-READY-CANCEL','owner','contract','已定調：ready_to_ship僅未開始外部作業可取消','done',['Owner已明確選C','已記錄未知拒絕與原子釋放、歷史保留邊界'],{participants:'joint',priority:'P0',source:'Owner本輪明確選C；outputs/phase2-ca-commands-review-20261218/OWNER-DECISIONS.md',description:'Server須能確認尚未開始外部物流作業才可取消；已開始或未知則拒絕並轉具名處理。不以ready_to_ship名稱或client勾選當證據；不開角色，有PO分配仍HELD。',decision:{question:'ready_to_ship尚未Confirm的出貨能否取消？',options:[{id:'ONLY_PROVEN_NOT_STARTED',label:'C：有可信未開始外部作業證據才可取消（Owner已選）'},{id:'ALWAYS_ALLOW',label:'A：一律比照draft取消'},{id:'ALWAYS_REFUSE',label:'B：一律不得取消'}],choice:'ONLY_PROVEN_NOT_STARTED'}}),
    task('P2-STOCK-AUTHORITY-CYCLE','claude','server','修復Confirm後庫存權威與安全交回的閉環','ready',['保留Server持有期間的權威餘額與movement watermark，第二張草稿不依賴改寫GS','交回GS前驗證扣貨後餘額、舊預留及投影ACK，不只檢查open_qty為0','測重送、遺失ACK、晚到舊epoch、外部來源異動與不足額，失敗不開writer'],{participants:'joint',priority:'P0',source:roundGReview,description:'C14讓本機庫存4／6、舊GS仍10／10時APPLIED交回；Server下一張則因來源漂移HELD。這是候選安全缺口，不是Live事故。不可用回寫舊值、無條件清零或停用drift檢查修復；不授權GS實際寫入。'})
  );
  const roundHReview='outputs/phase2-h-progress-review-20261219/REVIEW.md；APPROVALS.md；evidence-check.json；codex-subset/report.json';
  const roundHAuthority='Owner本輪授權Codex可確認有完整工程證據的項目；只作限定本機技術覆核，不代核准業務、真資料、正式角色、部署或人工M1至M4。';
  const hAt='2026-12-19T01:35:04Z';
  for(const[id,stepId]of [['P2-STOCK-AUTHORITY-CYCLE','s1'],['P2-STOCK-AUTHORITY-CYCLE','s2'],['P2-STOCK-AUTHORITY-CYCLE','s3'],['P2-STOCK-BRIDGE','stock-authority-cycle'],['P2-SHIP-CANCEL-RECREATE','ready-to-ship-cancel-policy'],['P2-FC-DEMAND-RECONCILE','report-snapshot-binding'],['P2-FC-LEGACY-NEW','consumer-provenance'],['P2-LOCAL-REPLAY','pinned-gs-source'],['P2-SVC-ATOMIC-GATE','pg-store-real-db-mutants'],['P2-SVC-ATOMIC-GATE','audit-hook-bound'],['P2-PO-RECOVERY-POLICY','durable-audit']])fStep(id,stepId,'',true);
  fStep('P2-STOCK-AUTHORITY-CYCLE','real-gs-receiver','真GS receiver／freeze／路由與端點身分仍未建立，不宣稱跨系統防雙寫',false);
  fStep('P2-STOCK-AUTHORITY-CYCLE','opening-bootstrap','為0027以前的池準備可追溯opening遷移候選，不自動補數',false);
  fStep('P2-FC-DEMAND-RECONCILE','cross-process-provenance','跨程序／持久化重讀的FC來源證明仍需Server端可信重建或儲存',false);
  fStep('P2-SHIP-CANCEL-RECREATE','real-external-adapter','真外部物流來源與正式角色未接；實際取消入口維持拒絕',false);
  fStep('P2-SVC-ATOMIC-GATE','effect-journal-bound','為0018 effect journal寫入加有界等待與未知結果處理，不假稱沒寫入',false);
  fStep('P2-SVC-ATOMIC-GATE','real-epoch-cluster','真epoch大於0叢集案例仍UNRUN；不擅用特殊重置工具',false);
  const hDescriptions={
    'P2-STOCK-AUTHORITY-CYCLE':'0027已讓Server持有期間連續兩次Confirm；0028先對平handover packet與fake receiver ACK，C14未對平改為拒絕。仍只有本機fake GS，真freeze／路由未接；舊池沒有opening先拒絕。',
    'P2-STOCK-BRIDGE':'Server ledger權威與握手已在本機候選成立，真資料／既有預留匯出與實際GS凍結未驗；不存在實際writer切換。',
    'P2-SHIP-CANCEL-RECREATE':'0029已實作ready取消C，可信合成NOT_STARTED事實、STARTED／UNKNOWN拒絕及取消／Confirm競態已有證據。真外部來源／角色未接，有PO分配仍HELD，不是正式取消已開放。',
    'P2-FC-DEMAND-RECONCILE':'299檔基準中FC report與batch／listing／scope已在同一程序綁定，原snapshot反例改UNKNOWN；跨程序儲存後讀回會拒絕，持久化驗證尚未做，完整planner未接。',
    'P2-SVC-ATOMIC-GATE':'提交結果例外與xid換算反例已補，audit有5秒上限並告警、仍best-effort；0018 effect journal無界等待另列未完成，正式身分與RLS未開放。',
    'P2-PO-RECOVERY-POLICY':'已確認提交不確定及audit不可用的保證邊界，不承諾每筆都持久化；公開人工恢復與完整Send PO／Drive仍未開放，整卡不通過。',
    'P2-LOCAL-DB':'0001至0029真catalog與靜態結構對照已有本機證據；2306欄為463 core／1843 staging，來源core仍text候選。真資料去重、型別、業務鍵、RLS及Supabase差異仍未驗。',
    'P2-LOCAL-TS':'本機TypeScript核心及出貨閉環已有證據；GS動作仍361 NOT_PORTED，不能宣稱全部GS移植或Send PO／收貨完成。'
  };
  for(const[id,description]of Object.entries(hDescriptions)){const t=tasks.find(t=>t.id===id);t.description=description;t.source=roundHReview;if(t.status==='ready')t.status='doing';}
  const hPasses={
    'P2-DB-RECONCILE':'技術通過：現行migration結構與2306欄分類，跨batch未變／變更／衝突、空白及來源line追溯；Codex真PG P11與P25Z。僅結構與合成分類，不是實際去重、語意型別或Supabase正式驗收。',
    'P2-SHIP-DRAFT':'技術通過：已核准合成Plan到Draft／明細／預留／收據／outbox同交易，冪等、併發與失敗回滾；Codex P8Z及目前快照證據。真資料、正式RBAC、完整出貨／GS接收端另列未完成。',
    'P2-FC-LEGACY-NEW':'技術通過：4B空白FC新品有效值、原值保留、Like New／REVIEW_REQUIRED／來源失敗隔離，以及FC-A與同程序來源邊界；Codex FC條件／對帳／provenance子集。跨程序與完整planner不在本卡通過範圍。',
    'P2-LOCAL-REPLAY':'技術通過：本機重跑入口、LATEST與299檔manifest／281快照、固定pin GS重現、AUTOMATED／MANUAL／READY及清理分層報告。U10 T31仍SKIP，M1至M4仍人工UNRUN，這不是整體READY或週一驗收完成。'
  };
  for(const[id,scope]of Object.entries(hPasses)){
    const t=tasks.find(t=>t.id===id);t.steps.forEach(s=>s.done=true);
    if(!t.handoff){const reviewStepId='codex-limited-review';t.steps.push({id:reviewStepId,text:'Codex已依本輪授權完成限定技術覆核（非Owner業務核准）',done:true});t.handoff={from:'claude',to:'owner',at:hAt,summary:scope,evidence:roundHReview,acknowledged:false,reviewStepId};}
    else{const s=t.steps.find(s=>s.id===t.handoff.reviewStepId);s.text='Codex已依本輪授權完成限定技術覆核（不代人工或業務驗收）';s.done=true;t.handoff={...t.handoff,at:hAt,summary:scope,evidence:roundHReview};}
    t.owner='owner';t.participants='joint';t.status='done';t.blocker='';t.source=roundHReview;t.description=scope;t.technicalReview={reviewer:'Codex',verdict:'passed',at:hAt,scope,evidence:roundHReview,authority:roundHAuthority};
  }
  for(const id of ['P2-LOCAL-DB','P2-LOCAL-TS']){const t=tasks.find(t=>t.id===id);t.technicalReview={reviewer:'Codex',verdict:'partial',at:hAt,scope:t.description,evidence:roundHReview,authority:roundHAuthority};}
  const everyPage=tasks.find(t=>t.id==='ONE-C-20');everyPage.status='doing';everyPage.priority='P0';everyPage.source='outputs/phase2-h-progress-review-20261219/PROGRESS.md；ACTION-OWNER-REVIEW.csv；action-review-summary.json';everyPage.description='已取得134動作與186出貨控制列作輸入，本輪提供134動作角色／範圍待填CSV；不是全頁完成，UNKNOWN12及動態binding尚需追溯。下一輪優先整理每頁每控制穩定ID與Server契約，再交接Owner，不把整包整理丟給Owner。';
  const actions=tasks.find(t=>t.id==='ONE-C-07');actions.source=everyPage.source;actions.description='可先審134動作候選（PO38／SHIP59／INV15／其他22），ACTION-OWNER-REVIEW.csv保留UI、API、寫表與待填權限。全頁清冊ONE-C-20未完成，不能把此候選的交接當作每頁已完成。';
  const folders=tasks.find(t=>t.id==='ONE-C-10');folders.title='完成三目錄導覽與保留清單（非實際整理）';folders.description='導覽清冊已交付，實際搬移／刪除與核准仍0；不是三大資料夾整理完成，另列可執行核准包。';
  const sandboxPair=tasks.find(t=>t.id==='ONE-O-01');sandboxPair.owner='claude';sandboxPair.participants='joint';sandboxPair.title='核對Sandbox剩餘配對與隔離（Codex執行）';sandboxPair.description='實際雲端查證責任是Codex，Claude只提供離線差異包。本輪未連雲端，最後已知v77限定包；Sandbox已指定不重問，尚欠前端配對及完整runtime／UAT對齊，不需Owner重新猜路徑。';
  const sync=tasks.find(t=>t.id==='ONE-C-03');sync.priority='P0';sync.description='歷史94檔合併＋22相等檔不是現行三方全量同步；下一輪核對凍結基準與fresh manifest，做預設mock的隔離本機入口，不連Production。Main HEAD／本機origin快取／LS工作樹證據分層，不把HEAD差異當內容已同步。';
  fStep('ONE-C-03','isolated-entry','交付可執行的本機隔離入口與凍結公開碼差異manifest，Production預設拒絕',false);
  const sb=tasks.find(t=>t.id==='ONE-C-04');sb.priority='P0';sb.description='Codex負責實際Sandbox查證／更新；Claude只製作固定pin白名單三方合併包、排除設定／排程／受限來源。最後已知v77非全量對齊，UAT12與前端配對仍待具名審查。';
  const stockCorrectionChoice='SERVER_ADJUSTMENT';
  tasks.push(
    task('P2-ROOTS-EXECUTION-PACK','claude','prepare','把三目錄清冊收斂成可執行核准包','ready',['核對12候選reference、活躍worktree與保護邊界，未知8項保留','逐項列精確來源／目的、hash、回復方式與核准欄，不只複製舊清冊','與Codex同步清單／環境隔離工作分工，沒有核准不搬刪'],{participants:'joint',priority:'P0',source:'outputs/phase2-stock-authority-20261219/F/three-roots/THREE-ROOTS-ONE-PAGE.md；PROGRESS.md',description:'目前是16保留／12候選／8未知／1非Sandbox／3環境項，搬移0、核准0。週末優先把技術查證與核准輸入做完，不新增重複歸檔根目錄，不動tmp整根。'}),
    task('P2-DEC-STOCK-CORRECTION','owner','contract','定調Server持有池時的真實盤點修正','ready',['確認Server調整命令或具名重新開帳的差異','明確記錄選項，不自動執行或開放權限'],{participants:'joint',priority:'P0',source:'outputs/phase2-h-progress-review-20261219/OWNER-PENDING.md；phase2-stock-authority-20261219/AB/OWNER-QUESTION.md',description:'建議A：另行核准的Server庫存調整命令，GS只作觀測，不以舊匯出重設opening。B為核實GS數字後的具名rebaseline。未答時差異維持HELD，其他整備不等待。',decision:{question:'Server已持有庫存池時，真實盤點修正如何正式入帳？',options:[{id:'SERVER_ADJUSTMENT',label:'A：經核准的Server庫存調整命令（建議）'},{id:'NAMED_REBASELINE',label:'B：具名核准後用核實GS數字重新開帳'}],choice:stockCorrectionChoice}}),
    task('P2-STOCK-CORRECTION-COMMAND','claude','server','建立已核准盤點修正的本機入帳候選','blocked',['依Owner定調建立獨立命令／狀態與稽核契約，不直接吸收GS差異','測修正前後庫存與預留守恆、重送、超量／負數及來源證據','未知或未核准保持拒絕，真角色／真資料與切換不開放'],{participants:'joint',priority:'P1',source:'outputs/phase2-h-progress-review-20261219/OWNER-PENDING.md',dependsOn:['P2-DEC-STOCK-CORRECTION'],blocker:'等待Owner選A或B；可先做不執行的契約候選，不阻擋其他lane。',description:'盤點來源、原因、delta、原值與批准證據須保留；晚到舊匯出不能還原已出貨量。只做本機合成，正式調整另需授權。'})
  );
  const stockCorrection=tasks.find(t=>t.id==='P2-DEC-STOCK-CORRECTION');stockCorrection.status='done';stockCorrection.steps.forEach(s=>s.done=true);stockCorrection.source='Owner本輪明確選A；outputs/phase2-h-progress-review-20261219/OWNER-DECISIONS.md';stockCorrection.description='Owner已選A：另行核准的Server庫存調整命令，保留原因／證據／原值／稽核；GS只作觀測，不直接重設opening。這不開角色、不執行調整；重新開帳另案核准。';
  const correctionCommand=tasks.find(t=>t.id==='P2-STOCK-CORRECTION-COMMAND');correctionCommand.status='ready';correctionCommand.blocker='';correctionCommand.source=stockCorrection.source;correctionCommand.description='A已定，下一輪做獨立的Server庫存調整命令候選及負向測試；不改opening、不自動吸收GS差異，不開正式權限。';
  tasks.push(task('P2-AUTH-DATA-PROFILE','owner','prepare','核准DB最小真資料匯出範圍與保留政策','review',[],{participants:'joint',priority:'P0',source:'outputs/phase2-ca-commands-20261218/E/EXPORT-AUTH-REQUEST.md；outputs/phase2-h-progress-review-20261219/OWNER-PENDING.md',description:'X1至X6具名表／欄申請已備，尚未讀業務列。需Owner明確決定是否同意、Live或Sandbox來源、下載人及保留期限；既有授權只有metadata／表頭，Codex不能代擴張。勾選／已讀不會匯出，不等於正式資料讀取命令。',steps:[{id:'request-prepared',text:'已提供X1至X6精確表欄、用途與只報統計的處理界線',done:true},{id:'owner-data-authorization',text:'Owner明確記錄範圍、來源、下載責任與保留期限（未答不讀資料）',done:false}],handoff:{from:'claude',to:'owner',at:hAt,summary:'最小具名匯出申請已備，這是DB真資料驗收必要授權，不能由技術通過代替。',evidence:'outputs/phase2-ca-commands-20261218/E/EXPORT-AUTH-REQUEST.md',acknowledged:false,reviewStepId:'owner-data-authorization'}}));
  const iRound='outputs/phase2-readiness-handoff-20261219',iReview='outputs/phase2-i-codex-review-20261220/SUMMARY.md';
  const iAt='2026-12-20T18:19:27+08:00';
  for(const [id,step,text] of [
    ['ONE-C-03','isolated-entry','交付可執行的本機隔離入口與凍結公開碼差異manifest，Production預設拒絕'],
    ['ONE-C-03','s3','核對舊pin的公開碼讀回與差異（不是最新三環境對齊）'],
    ['P2-ROOTS-EXECUTION-PACK','s2','逐項列精確來源／目的、hash、回復方式與核准欄，不只複製舊清冊'],
    ['P2-ROOTS-EXECUTION-PACK','s3','與Codex同步清單／環境隔離工作分工，沒有核准不搬刪'],
    ['P2-SVC-ATOMIC-GATE','effect-journal-bound','effect journal有界等待與未知結果處理，不假稱沒寫入'],
    ['P2-FC-DEMAND-RECONCILE','cross-process-provenance','合成資料的跨程序FC來源驗證已測；正式key與持久head另列'],
    ['P2-STOCK-AUTHORITY-CYCLE','opening-bootstrap','0027以前池的可追溯opening候選已測，不自動補數'],
    ['P2-STOCK-CORRECTION-COMMAND','s1','依Owner定調建立獨立命令／狀態與稽核契約，不直接吸收GS差異'],
    ['P2-STOCK-CORRECTION-COMMAND','s2','測修正前後庫存與預留守恆、重送、超量／負數及來源證據'],
    ['P2-STOCK-CORRECTION-COMMAND','s3','未知或未核准保持拒絕，真角色／真資料與切換不開放']
  ]){fStep(id,step,text,true);tasks.find(t=>t.id===id).steps.find(s=>s.id===step).text=text;}
  for(const [id,step,text] of [
    ['P2-ROOTS-EXECUTION-PACK','reference-full-check','補足12候選的引用檢查；32具名檔不足以核准搬移'],
    ['P2-FC-DEMAND-RECONCILE','fc-key-storage','正式金鑰保管／輪替與DB端head仍未建立'],
    ['P2-SVC-ATOMIC-GATE','effect-journal-durable-recheck','逾時後持久回查／重試與告警收斂尚未完成'],
    ['ONE-C-16','a-d4-option-text','新migration修正0007選項／view與4B不相容，不改舊migration或代選六欄'],
    ['ONE-C-04','sandbox-binding-layer','保留Sandbox專屬綁定層，不能以共用pin覆寫環境設定'],
    ['ONE-C-03','main-098404fb-delta','納入最新main 098404fb的Campaign前端差異並重做隔離驗證'],
    ['P2-STOCK-CORRECTION-COMMAND','codex-local-review','完成本機調整命令的獨立契約／反例覆核，正式權限另案']
  ])fStep(id,step,text,false);
  const iEvents=tasks.find(t=>t.id==='ONE-C-20');
  iEvents.owner='owner';iEvents.participants='joint';iEvents.status='review';iEvents.dependsOn=[];iEvents.blocker='';
  iEvents.description='靜態交接已備：50清冊分組＝33頁面入口＋17共用元件；47組有控制項，共1,551個唯一控制ID、150個動作、142 API與11個Server候選命令。295個接線仍UNKNOWN；不是每一條互動都已實跑。來源pin dc5d7afd，最新main 098404fb的Campaign差異另待補盤點。Owner可逐動作填角色／公司站點倉庫範圍／欄位／SoD，不需本週末完成整包RBAC。';
  iEvents.source=iRound+'/C/INTERACTION-HANDOFF.md；'+iRound+'/C/PAGE-INDEX.md；'+iRound+'/C/ACTIONS-HANDOFF.csv；'+iRound+'/C/OWNER-QUESTION.md';
  iEvents.steps=[{id:'s1',text:'靜態列出頁面／共用元件控制項並保留來源追溯',done:true},{id:'s2',text:'區分Load／Save／Submit／Create及純UI，UNKNOWN明確保留',done:true},{id:'s3',text:'提供逐動作角色、範圍、欄位與SoD待填清冊',done:true},{id:'owner-confirm',text:'我已檢視清冊並補充權限或記錄退回原因（未讀不代答）',done:false}];
  iEvents.handoff={from:'claude',to:'owner',at:iAt,summary:'互動清冊靜態版已交接；請先看出貨主線與C-1至C-6。角色欄仍空白，未確認不開權限；UNKNOWN與新版Campaign盤點仍由Claude補。',evidence:iRound+'/C/CONTROLS.csv；'+iRound+'/C/ACTIONS-HANDOFF.csv；'+iReview,acknowledged:false,reviewStepId:'owner-confirm'};
  iEvents.technicalReview={reviewer:'Codex',verdict:'partial',at:iAt,scope:'已核對1,551／150唯一ID與Owner欄全空、310快照及328重現檔一致；僅確認可交付的靜態清冊，不代表295接線、RBAC或業務流程驗收。',evidence:iReview,authority:'Owner持續要求更新任務與技術覆核；不代Owner核准權限、匯出或搬移。'};
  const iSync=tasks.find(t=>t.id==='ONE-C-03');iSync.description='隔離入口26/26已由Codex重跑；僅mock頁殼，API回ADAPTER_NOT_WIRED，尚未接真資料或出貨命令。舊pin比較不是最新同步：遠端main已為098404fb，需獨立增量重核。Sandbox v77／UAT12／前端配對仍未完成。';iSync.source=iReview;
  const iRoots=tasks.find(t=>t.id==='P2-ROOTS-EXECUTION-PACK');iRoots.status='doing';iRoots.description='40項：12候選、8未知、20不動；核准0、搬移0。Codex核准工具自測18/18；T3完整引用檢查及Owner逐項核准仍缺。技術檢查不等於搬移授權。';iRoots.source=iRound+'/B/OWNER-APPROVAL-LIST.md；'+iRound+'/B/CODEX-CHECK-LIST.md';
  const iCorrection=tasks.find(t=>t.id==='P2-STOCK-CORRECTION-COMMAND');iCorrection.status='doing';iCorrection.description='0031合成本機調整命令已做，Claude P31／P31Z各7/7；Codex本輪核對證據檔一致，尚未獨立重跑此PG套件。正式角色、真資料與writer切換均未開放。';iCorrection.source=iReview;
  const iDb=tasks.find(t=>t.id==='ONE-C-16');iDb.status='doing';iDb.description='2,306欄＝463核心結構＋1,843暫存，0未映射不等於業務等價。Codex升級規劃34/34；真資料剖析0、核准型別0。0007選項與4B不相容需新migration；X1至X6只涵蓋18個核心欄，其他445欄仍需另案證據。';iDb.source=iReview;
  const iExport=tasks.find(t=>t.id==='P2-AUTH-DATA-PROFILE');iExport.source=iRound+'/D/X1-X6-EXPORT-REQUEST-ONE-PAGE.md';iExport.handoff={...iExport.handoff,evidence:iExport.source};
  const iActions=tasks.find(t=>t.id==='ONE-C-07');iActions.description='舊134動作為歷史起點；逐頁靜態交接已更新至150動作，見ONE-C-20。新清冊仍有295接線UNKNOWN，不把它們改標純前端或已驗證。';iActions.source=iEvents.source;
  const jRound='outputs/phase2-baseline-db-ship-20261220',jReview='outputs/phase2-j-codex-review-20261220/SUMMARY.md';
  const jAt='2026-12-20T12:30:00Z';
  for(const[id,step,text]of [
    ['ONE-C-03','main-098404fb-delta','三個Campaign資產與098404fb相同；隔離入口自測通過，不代表三環境同步'],
    ['ONE-C-03','index-token-hunks','Codex僅補兩個Campaign JS快取版本號，保留原環境綁定'],
    ['ONE-C-16','a-d4-option-text','0032新增4B相容選項與查詢；舊migration未改，六欄仍OPEN'],
    ['P2-SHIP-CLIENT-CONTRACT','s3','合成client到loopback HTTP及真PG已測；無真DOM，版本仍observer stub'],
    ['ONE-C-17','s1','本機合成正常、拒絕、取消、重送案例已有可重現證據'],
    ['ONE-C-17','s2','本機合成併發、部分成功、未知結果已有可重現證據']
  ]){fStep(id,step,text,true);tasks.find(t=>t.id===id).steps.find(s=>s.id===step).text=text;}
  for(const[id,step,text]of [
    ['P2-SHIP-CLIENT-CONTRACT','authorised-version-read','以授權唯讀shipment版本查詢取代observer SQL stub'],
    ['P2-SHIP-CLIENT-CONTRACT','step-status-queries','補Approve／Mark-ready／外部作業事實／ready取消四個唯讀狀態查詢'],
    ['P2-SHIP-CLIENT-CONTRACT','unknown-295-runtime','實跑優先出貨控制項並保留其餘295項UNKNOWN，不用靜態映射冒充DOM接線'],
    ['ONE-C-16','r-d2-technical-review','收斂D1／D4／D5相容性gate與S12更正說明；保留六欄OPEN']
  ])fStep(id,step,text,false);
  const jSync=tasks.find(t=>t.id==='ONE-C-03');jSync.description='遠端main已核對098404fb；Local三個Campaign資產相同，Codex補兩個JS快取版本號且僅此兩行。隔離入口26/26，但不是完整環境綁定／三方同步。Sandbox工具重開機後仍啟動失敗，最後已知v77、UAT12待處理。';jSync.source=jReview;
  const jSandbox=tasks.find(t=>t.id==='ONE-C-04');jSandbox.blocker='重開機後瀏覽器控制程序仍無法啟動；本輪未讀寫雲端，不能宣稱已更新。';jSandbox.source=jReview;
  const jDb=tasks.find(t=>t.id==='ONE-C-16');jDb.description='0032由Codex在真PG獨立重跑23/23情境，升降版及原值保存通過。舊不相容選項仍可選、D1／D5語意待工程收斂；S12首跑不只是計數錯誤，需補正歷史說明。2306欄＝463核心／1843暫存；型別核准、真資料剖析與Supabase驗證仍0。';jDb.source=jReview;
  const jClient=tasks.find(t=>t.id==='P2-SHIP-CLIENT-CONTRACT');jClient.description='Codex獨立真HTTP＋PG的13/13情境通過、42張收據，client與入口32/32。E02未知結果修正符合契約。仍無真DOM、版本來源stub、四命令以同body重送代替唯讀查詢；正式身分／角色及PO allocation仍未完成，不整卡通過。';jClient.source=jReview;
  const jAcceptance=tasks.find(t=>t.id==='ONE-C-17');jAcceptance.status='doing';jAcceptance.description='出貨合成本機接線已有真HTTP／PG證據，含未知、重送、取消／Confirm競態；不含真DOM、正式RBAC、PO分配與真資料。M1至M4仍UNRUN，整體READY仍NO。';jAcceptance.source=jReview;
  iEvents.description='靜態交接已更新：33頁面入口＋17共用元件，1551原控制ID保留；Owner工作表159列＝150動作＋9個新版Campaign控制差異。150動作中8已測、107靜態、35未知；另295控制接線待實跑。角色／範圍欄全空，Owner可先填出貨主線，不要求一次完成全部RBAC。';
  iEvents.source=jRound+'/JD/OWNER-WORKSHEET-SHIPMENT-FIRST.csv；'+jRound+'/JD/RESULT.md；'+jReview;
  iEvents.handoff={...iEvents.handoff,at:jAt,summary:'出貨優先權限工作表更新為159列（150動作＋9個Campaign控制差異）；請填角色／範圍，295接線待工程驗證。這是靜態交接，不是全頁實跑完成。',evidence:iEvents.source};
  iEvents.technicalReview={...iEvents.technicalReview,at:jAt,evidence:jReview,scope:'核對329快照、347重現檔及159工作表列；150動作ID唯一、Owner欄全空。可交付靜態候選，不代核准角色或295未知接線。'};
  const kRound='outputs/phase2-ship-readonly-gate-20261220',kReview='outputs/phase2-k-codex-review-20261220/SUMMARY.md',kAt='2026-12-20T15:01:48Z';
  for(const[id,step,text]of [
    ['P2-SHIP-CLIENT-CONTRACT','s3','真HTTP與真DOM合成harness已有證據；非正式頁，版本observer stub已移除'],
    ['P2-SHIP-CLIENT-CONTRACT','authorised-version-read','Codex真PG覆核授權shipment版本查詢，送出仍驗版本'],
    ['P2-SHIP-CLIENT-CONTRACT','step-status-queries','四條新狀態查詢及新版Confirm已綁actor；兩條舊草稿路由另列待修'],
    ['P2-SHIP-CLIENT-CONTRACT','real-dom-synthetic-harness','凍結證據支持合成harness真點擊；正式頁未接，Codex未獨立重跑DOM'],
    ['ONE-C-16','r-d2-0033-gate','0033相容gate及升降版由Codex真PG20/20覆核；六欄仍OPEN']
  ]){fStep(id,step,text,true);tasks.find(t=>t.id===id).steps.find(s=>s.id===step).text=text;}
  for(const[id,step,text]of [
    ['P2-SHIP-CLIENT-CONTRACT','formal-page-wiring','正式頁控制仍未接線；下一輪只做隔離複本的最窄試點'],
    ['P2-SHIP-CLIENT-CONTRACT','draft-status-actor-bound','修草稿建立／取消兩條仍可抵達的status路由與舊Confirm函式actor綁定'],
    ['P2-SHIP-CLIENT-CONTRACT','read-grant-policy','記錄目前沿用SHIP.DRAFT讀取gate；正式獨立讀角色仍由Owner定'],
    ['ONE-C-16','placeholder-cells','將decisive PLACEHOLDER／未知來源與D1 NORMALIZE未核准時序擋在operational規劃外']
  ])fStep(id,step,text,false);
  jClient.description='Codex真HTTP＋PG唯讀14/14通過，版本stub已移除；真DOM為合成harness，正式頁未接。五條新status已綁actor，但adapter仍路由到兩條未綁actor的草稿查詢，列P0待修，不能宣稱七條全安全。正式角色與PO分配仍未完成。';jClient.source=kReview;
  jDb.description='Codex獨立0033 gate20/20與catalog14/14，32組migration、79表／138view；2306欄＝463core／1843staging。歷史保留、六欄OPEN。PLACEHOLDER與D1 operational時序仍待修，整步r-d2技術覆核不勾；真資料、核准型別及Supabase仍未驗。';jDb.source=kReview;
  const kDbPack=tasks.find(t=>t.id==='ONE-C-06');kDbPack.priority='P0';kDbPack.description='現在可交工程師先審DB結構、migration與交易機制，結論為可繼續／修正後繼續／暫停。新包有欄位CSV、catalog報告與12項空白簽核；不是完整資料／Supabase驗收。142表為歷史設計，目前可執行模型79表／138view，真資料與語意型別仍0。';kDbPack.source='outputs/phase2-k-codex-review-20261220/ENGINEER-DB-REVIEW.md；outputs/phase2-k-codex-review-20261220/DB-REVIEW-SIGNOFF.csv';kDbPack.handoff={...kDbPack.handoff,at:kAt,summary:'DB工程師檢查包已就緒，可先在本機審結構與交易方向；請轉工程師填限定結論，六欄、資料授權與正式驗收不代核准。',evidence:kDbPack.source};
  const kLocalDb=tasks.find(t=>t.id==='P2-LOCAL-DB');kLocalDb.description='本機32組migration與真catalog已核對，來源2306欄分層保留，79表／138view。現在可請工程師做限定結構／交易覆核；不是142表全移植或去重瘦身完成。真資料0、核准語意型別0、RLS／policy0、Supabase未驗，Owner確認保持未勾。';kLocalDb.source=kReview;
  iEvents.description='靜態交接：33頁面入口＋17共用元件，1551原控制ID；工作表159列＝150動作＋9個Campaign差異，本輪13列加harness證據、18列缺口。原150動作8已測／107靜態／35未知不改標；295接線仍待驗，正式頁未接。角色／範圍由Owner分批填，不把合成harness當正式頁已驗。';
  iEvents.source=kRound+'/G/OWNER-WORKSHEET-SHIPMENT-FIRST-k.csv；'+kReview;
  iEvents.handoff={...iEvents.handoff,at:kAt,summary:'159列權限工作表已加合成harness證據及缺口；正式頁和295未知仍由工程補，請只填角色／範圍，不需替工程證據背書。',evidence:iEvents.source};
  iEvents.technicalReview={...iEvents.technicalReview,at:kAt,evidence:kReview,scope:'345快照與363manifest吻合；159工作表Owner欄全空。13列harness註記不是13個正式頁控制已測，不代Owner核准權限。'};
  const kTs=tasks.find(t=>t.id==='P2-LOCAL-TS');kTs.description='本機TS核心與出貨合成切片持續實作。統計更正：原379為混合ledger；GS-only377＝7可執行／1stub／361未移植／8restricted，Server-only2另列。正式頁／完整GS功能／Send PO／Drive／Gmail未完成，不用計數作完成率。';kTs.source=kReview;
  const publicSync='outputs/phase2-k-codex-review-20261220/LOCAL-FILES-AND-SYNC.md';
  fStep('ONE-C-03','public-frontend-assets','376個共用前端檔與main098404fb吻合（含CRLF差異），未覆寫額外本機檔',true);
  fStep('ONE-C-03','public-entry-references','補index五個漏載引用與31個token，112公開引用順序／版本吻合，mock三寬啟動通過',true);
  fStep('ONE-C-03','local-gs-and-binding','本機GS副本與環境綁定仍待全量查證，不把前端完成當三環境完成',false);
  fStep('ONE-C-03','regenerate-isolated-entry','Claude在本輪整合重產isolated-entry及新manifest／LATEST，不還原Codex公開引用',false);
  jSync.description='共用前端376檔已與main098404fb吻合，index補5引用＋31token，112個公開載入路徑／順序／版本一致；非資源行未動。這不是本機GS／環境或Sandbox全量完成。Claude續修兩個Server入口檔，舊k完整回歸不代表目前新程式；下輪需重產凍結證據。';jSync.source=publicSync;
  const ownerGate='outputs/phase2-owner-proxy-gate-20261221/GATE-REPORT.md';
  fStep('ONE-C-04','header-reread-13','唯讀重查Live／UAT各13張row1，Live符合既有快照，明列UAT缺12必要欄及link欄名差異',true);
  fStep('ONE-C-04','uat-required12','確認執行環境隔離後審核並處理UAT必要12欄，不搬欄或直接改名',false);
  fStep('ONE-C-04','uat-link-status-compatibility','查證UAT line_status與Live link_status的相容策略，不直接改名或用新空欄遮蔽舊值',false);
  fStep('ONE-C-17','three-env-before-precheck','先通過共用碼／契約對齊及環境隔離Gate，再作本輪代理業務初驗',false);
  fStep('ONE-C-17','owner-proxy-precheck','Codex依已定規則與Live可驗邏輯完成16項初驗、缺口及回歸；不是代選新政策',false);
  jSandbox.blocker='瀏覽器控制啟動仍失敗，Live／Sandbox GS來源與部署未取得；只完成Sheets metadata／13張表頭唯讀，未改雲端。';jSandbox.description='三環境Gate BLOCKED：UAT仍缺12必要欄，另有選用欄及line_status／link_status差異。Live13張關鍵表頭符合舊快照，但不是所有表／雲端GS版本已驗。需保留Sandbox專屬DB／Drive／綁定，現況不發布、不部署。';jSandbox.source=ownerGate;
  jAcceptance.description='Owner要求三環境對齊後，由Codex先作DB／GS出貨業務代理初驗，再發布codex/local-server工程師版。16項案例已備，Gate未通過、Claude仍續修，故未初驗結案；歷史k測試不代表目前新程式。';jAcceptance.source=ownerGate+'；outputs/phase2-owner-proxy-gate-20261221/OWNER-PROXY-PRECHECK.md';
  const workflowAgreement='docs/system-handbook/WORKING-AGREEMENT.md';
  jSync.description+=' 分工：Claude主責本機整合與凍結候選，Codex核對共同基準及後續同步；發布目標是同一Operation System repo的codex/local-server，不是main。';
  jSandbox.title='完成 Sandbox 相容性對齊（Codex執行）';
  jSandbox.description+=' 執行責任：Codex；Claude只交離線差異與相容測試，沒有雲端執行權。';
  kDbPack.title='DB優先：準備工程師逐項檢查與回覆包';
  kDbPack.description+=' 新分工：Claude收斂固定基準、完整migration、字典／ERD／crosswalk、AI閱讀指引與已知缺口；Codex覆核後，Owner先交Live DB與整理版DB給工程師，GS另批。發布仍須先通過三環境Gate及代理初驗。';
  kDbPack.source+='；'+workflowAgreement;
  kDbPack.handoff={...kDbPack.handoff,summary:'DB優先、GS另批：既有包可先閱讀；Claude新基準收斂後由Codex覆核，再依Gate發布codex/local-server工程師版。請保留工程師限定回覆，不是正式資料／Supabase驗收。',evidence:kDbPack.source};
  iEvents.description+=' Claude維護逐頁清冊與UNKNOWN追查，Codex覆核交接；Owner只需分批填角色、動作與公司／站點／倉庫範圍，不代工程驗接線。';
  const deckTask=tasks.find(t=>t.id==='ONE-C-14');deckTask.status='doing';deckTask.priority='P0';deckTask.description='Codex整理本地七大架構：12-21唯讀核對16站點、12個非FBA海外倉與2工廠，顯示主檔名稱；六種計算公式及Owner新月份規則已收錄。尚未執行全引擎對等驗收，不宣稱GS／DB同步完成。';deckTask.source='docs/system-handbook/LIVE-NETWORK-20261221.md；docs/system-handbook/CALCULATION-RULES-20261221.md';
  fStep('ONE-C-14','live-network-names','主檔顯示名稱已核對；依warehouse_type排除FBA，不讀庫存或聯絡資料',true);
  fStep('ONE-C-14','six-formulas','兩種下單、四種出貨及配給／Target／ETA／PO規則已逐項放入簡報',true);
  fStep('ONE-C-14','timing-engine-parity','Claude同步Owner新定調至決策主節與引擎：原公司／跨公司本月T2、下月T3，完成差異回歸',false);
  const ownerBlueprint=tasks.find(t=>t.id==='ONE-O-10');ownerBlueprint.description+=' 12-21已定：Ongoing原公司與跨公司，本月完工T2、下月T3，依序順延；本項不再重問月份。名稱與計算索引已由Codex整理，其他角色／七大定義仍由Owner核對。';ownerBlueprint.source='docs/system-handbook/CALCULATION-RULES-20261221.md；docs/system-handbook/LIVE-NETWORK-20261221.md';
  fStep('ONE-O-10','owner-ongoing-timing','Owner已明確更新：原公司與跨公司本月完工T2、下月T3，取代舊原公司下月T2',true);
  deckTask.description+=' 本輪收斂站點為地圖／操作指南兩入口，供應端改產品與供應管理三入口；保留原ID與規則，不把所有小項平鋪。離線2.5D行政區主檔視圖及可調閱讀區不代表Live即時功能。';deckTask.source+='；docs/system-handbook/HANDBOOK-STRUCTURE-20261221.md';
  fStep('ONE-C-14','hierarchy-structure','依Owner指定層級重整兩大分類，保留原節點與規則',true);
  fStep('ONE-C-14','atlas-offline','離線2.5D國家／州省地圖、真實履約卡片及缺定位保護完成瀏覽器驗證',true);
  fStep('ONE-C-14','reading-pane','3D與任務詳情可拉寬，手機不溢出，重點／來源層級完成驗證',true);
  fStep('ONE-C-14','task-upgrade','重現早期版本、既有失敗備份及個人修改後，驗證可安全升級61任務',true);
  deckTask.description+=' 本輪收錄Owner品牌宣言、Story與雙語Playbook，依四份公司表整理部門；文案more／less painful及駿旺法律名稱保留待覆核。';
  fStep('ONE-C-14','brand-content','品牌原文、雙語Playbook與三個品牌閱讀入口已整理',true);
  fStep('ONE-C-14','company-structure','四家公司與部門來源代碼已唯讀整理，不據此開啟RBAC',true);
  fStep('ONE-O-10','brand-copy-review','核對貼文more painful與附件less painful的文案版本，未擅自定案',false);
  fStep('ONE-O-10','company-legal-name','核對美商駿旺有限公司與來源台灣辦事處的名稱／法律形式差異',false);
  const lRound='outputs/phase2-ship-actor-source-gate-20261221';
  fStep('P2-SHIP-CLIENT-CONTRACT','draft-status-actor-bound','Claude第l輪已交付七條status與舊Confirm的actor綁定；Codex尚未獨立重跑PG',true);
  fStep('P2-SHIP-CLIENT-CONTRACT','command-replay-actor-bound','Claude已交付七條command同request_id重送的actor隔離；仍待雙真連線競態與中性回應覆核',true);
  fStep('P2-SHIP-CLIENT-CONTRACT','formal-control-pilot','一個正式Retry Shipment Draft控制在隔離複本已實測；不代表整頁或正式環境接線',true);
  fStep('P2-SHIP-CLIENT-CONTRACT','plan-card-read-route','補齊正式控制試點方案列表／狀態／明細的授權零寫入讀取，去掉stub',false);
  fStep('ONE-C-16','placeholder-cells','Claude已交付0034來源gate及合成PG測試；六項工程預設待覆核，六欄仍OPEN',true);
  fStep('ONE-C-16','source-gate-tech-review','覆核0034六項預設，特別區分缺格／截斷與可信空白，不擴張4B',false);
  fStep('ONE-C-16','db-only-engineer-pack','DB-only候選包與檢查文件已產出；尚未核准分享，不代表Supabase或真資料驗收',true);
  fStep('ONE-C-03','regenerate-isolated-entry','Claude第l輪重產isolated-entry／manifest／LATEST並保留Codex公開引用；雲端仍未對齊',true);
  const lOldEventSource=iEvents.source;
  Object.assign(iEvents,{"id":"ONE-C-20","owner":"owner","phase":"contract","title":"補齊每一頁互動事件並交我補權限","status":"review","priority":"P0","description":"靜態交接：33頁面入口＋17共用元件，1551原控制ID；工作表159列＝150動作＋9個Campaign差異，本輪13列加harness證據、18列缺口。原150動作8已測／107靜態／35未知不改標；295接線仍待驗，正式頁未接。角色／範圍由Owner分批填，不把合成harness當正式頁已驗。 Claude維護逐頁清冊與UNKNOWN追查，Codex覆核交接；Owner只需分批填角色、動作與公司／站點／倉庫範圍，不代工程驗接線。 第l輪LG：沿用33頁面入口＋17共用元件、1551控制ID、150動作，逐頁列出可讀動作名稱、Load／Save／Submit／Create／純UI、API／Server命令、讀寫實體、狀態與副作用（372列：150動作列＋222個未對到動作的控制分組）；正式按鈕實點只有CTL-851cf630d2一個（隔離opt-in本機副本，不是正式頁），22個出貨寫入UNKNOWN排在工程追查清單最前，295個UNKNOWN全部保留給Claude／Codex／工程師。Owner六欄（角色、可做動作、範圍、可改欄位、核准、SoD）全部空白，未定新角色、未放行。","blocker":"","dependsOn":[],"source":"outputs/phase2-ship-actor-source-gate-20261221/LG/EVENTS-BY-PAGE.md；outputs/phase2-ship-actor-source-gate-20261221/LG/EVENTS-BY-PAGE.csv；outputs/phase2-ship-actor-source-gate-20261221/LG/UNKNOWN-295-ENGINEERING.csv；outputs/phase2-ship-actor-source-gate-20261221/LG/ID-CROSSWALK.csv","steps":[{"id":"s1","text":"靜態列出頁面／共用元件控制項並保留來源追溯","done":true},{"id":"s2","text":"區分Load／Save／Submit／Create及純UI，UNKNOWN明確保留","done":true},{"id":"s3","text":"提供逐動作角色、範圍、欄位與SoD待填清冊","done":true},{"id":"owner-confirm","text":"我已檢視清冊並補充權限或記錄退回原因（未讀不代答）","done":false}],"participants":"joint","handoff":{"from":"claude","to":"owner","at":"2026-12-21T07:00:00Z","summary":"逐頁互動事件候選已依頁面整理（50節），每列保留原頁面／控制／動作ID並列出類型、API／Server命令與副作用；請只填六欄權限。295個接線UNKNOWN由工程追查，不需判斷接線；合成harness與隔離副本實點都不是正式頁已接線。","evidence":"outputs/phase2-ship-actor-source-gate-20261221/LG/EVENTS-BY-PAGE.csv（372列，Owner欄0格已填）；outputs/phase2-ship-actor-source-gate-20261221/LG/UNKNOWN-295-ENGINEERING.csv（295列）；outputs/phase2-ship-actor-source-gate-20261221/LG/ID-CROSSWALK.csv（改名0、Campaign差異9）；outputs/phase2-ship-actor-source-gate-20261221/LG/COUNTS.json；靜態pin證據為主，runtime僅CTL-851cf630d2於隔離副本","acknowledged":false,"reviewStepId":"owner-confirm"}});iEvents.source+='；'+lOldEventSource;
  iEvents.technicalReview={reviewer:'Codex',verdict:'partial',at:'2026-12-21',scope:'已覆讀第l輪交接與CSV／雜湊；372列事件、295接線待查，並非正式頁接線或角色已核准。',evidence:'outputs/phase2-task-repair-l-review-20261221/SUMMARY.md',authority:'Owner授權整合最新任務；不代選角色、核准分享或驗收業務。'};
  kDbPack.description+=' 第l輪DB候選：79表、138view、33組migration。R25將檢查文件與114檔可執行DB包一併封裝；Owner已核准限定手冊與DB候選發布到codex/local-server，不再等待重複的分享決定。Codex負責封裝、檔案／可攜驗證與限定發布；工程師接續做技術驗收並以GitHub Issue回報。Owner確認步驟尚未代勾，三環境仍BLOCKED。';kDbPack.source+='；'+lRound+'/LF/pack/START-HERE.md；'+lRound+'/integrator/L-BASELINE.md';
  jSync.description='第l輪凍結387檔／369個phase2-local檔案候選；Claude回報116 PASS、1 SKIP、PG清理64套PASS，M1–M4未跑、READY NO。公開前端376檔及112引用先前對齊，並不代表Local GS／綁定／Sandbox已對齊。';
  const lShip=tasks.find(t=>t.id==='P2-SHIP-CLIENT-CONTRACT');lShip.description+=' 第l輪修復與單一正式控制試點由Claude實跑；Codex尚未重跑PG。列表仍stub，actor存在性回應與同ID雙連線競態仍開放。';lShip.source=lRound+'/LA/RESULT.md；'+lRound+'/LC/RESULT.md';
  const lDb=tasks.find(t=>t.id==='ONE-C-16');lDb.source=lRound+'/LB/RESULT.md；'+lRound+'/LF/pack/START-HERE.md';
  fStep('ONE-C-17','l-sync-full-coverage','Claude補齊376檔共同碼覆蓋及納入k／l新增檔的T3引用檢查；目前離線同步仍是候選',false);
  deckTask.source+='；docs/system-handbook/BRAND-AND-ORGANIZATION-20261221.md';
  ownerBlueprint.description+=' 品牌與公司來源已整理；文案more／less painful及駿旺有限公司／辦事處名稱仍留本卡核對，不代選。';
  jSync.description+=' 分工仍為Claude主責本機實作、Codex覆核與雲端同步；舊k完整回歸不代表目前新程式。';
  iEvents.description='最新第l輪逐頁交接：33頁面入口＋17共用元件，1551控制ID、150動作；目前清冊372列（150動作＋222控制分組）。295項接線UNKNOWN由Claude／Codex／工程師追查，不代工程驗接線，也不交給Owner猜。正式控制實點只有隔離複本中的Retry Shipment Draft一個，其餘不當成正式頁已接Server。Owner只需分批填角色、動作權限、範圍、可改欄位、核准、SoD六欄；目前全空，未讀未核准。歷史k工作表159列保留為沿革，不是目前交接清冊。';
  kDbPack.handoff={...kDbPack.handoff,summary:'Owner已授權限定候選交接，無需重複核准分享。Codex完成可攜驗證後發布；請轉工程師讀DB檢查入口，以固定commit回報可繼續／修正後繼續／暫停。這是工程技術驗收，Owner不需替工程師簽認SQL；不是完整資料、Supabase或正式上線驗收。',evidence:kDbPack.source,acknowledged:false};
  const delegatedActions=tasks.find(t=>t.id==='ONE-C-07');
  Object.assign(delegatedActions,{owner:'claude',participants:'claude',status:'done',source:iEvents.source,description:'Claude已交付主線與逐頁靜態動作清冊，Codex獨立核對372列、150動作、1551控制ID與原始hash後受託技術結案。只代表靜態清冊已交付，不代表295項UNKNOWN已接線或角色已核准。您要填六欄權限請接續ONE-C-20；第一批業務範圍仍在ONE-O-04定調。'});
  delegatedActions.steps.find(s=>s.id==='owner-confirm').text='Codex受託完成靜態清冊技術覆核；不是Owner權限或業務驗收';
  delegatedActions.steps.find(s=>s.id==='owner-confirm').done=true;
  delegatedActions.handoff={...delegatedActions.handoff,summary:'靜態清冊已交付並由Codex受託核對結案；Owner權限回填另列ONE-C-20，295項UNKNOWN由工程處理。',evidence:iEvents.source,acknowledged:false};
  delegatedActions.technicalReview={reviewer:'Codex',verdict:'passed',at:'2026-12-21',scope:'限定靜態清冊交付：372列、150動作、1551唯一控制ID、原始hash一致；295項UNKNOWN保留，Owner六欄0格已填。不是正式接線或業務驗收。',evidence:'outputs/phase2-delegated-tasks-20261221/EVENTS-AUDIT.json',authority:'Owner本輪同意由Codex確認有完整技術證據的任務；不代定角色、資料範圍、業務政策或人工驗收。'};
  delegatedActions.nextAction={actor:'無；本卡已技術結案',type:'靜態交付完成',text:'實作者Claude，技術覆核Codex。您的權限回填在ONE-C-20；工程接線不在此卡冒稱完成。'};
  for(const id of ['s1','s2','s3'])deckTask.steps.find(s=>s.id===id).done=true;
  deckTask.steps.find(s=>s.id==='s1').text='保留原34 ID、44格索引與目前102節點，通過離線測試';
  deckTask.nextAction={actor:'Claude → Codex',type:'待第m輪凍結覆核',text:'七大架構整理的三項檢核已由Codex補核；月份引擎仍待第m輪完整回歸與獨立覆核，不請Owner重答T2／T3。'};
  const currentMeeting=tasks.find(t=>t.id==='ONE-C-15');currentMeeting.owner='claude';currentMeeting.participants='claude';currentMeeting.status='doing';
  currentMeeting.description='舊v3會議包保留為歷史；新版需由Claude整合第m輪最終結果，再由Codex核對同一基準、缺口與Owner先看順序。目前不要求Owner替文件一致性作技術簽認。';
  currentMeeting.steps.find(s=>s.id==='owner-confirm').text='Codex核對新版會議包、固定基準與待Owner項目；待第m輪收尾';
  currentMeeting.nextAction={actor:'Claude → Codex',type:'工程文件待整合',text:'等待完整回歸、最終DB包與一致的最新入口；Owner此刻不需確認這張技術整理卡。'};
  kDbPack.nextAction={actor:'Claude → Codex → 您',type:'待新版DB核對包',text:'先完成第m輪並凍結，Codex覆核後再推限定候選；先交您Live／移植欄位、案例及差異表，您確認可轉交後才給工程師。不要求您讀SQL代做技術驗收。'};
  kDbPack.description+=' 最新交接順序已改為Owner先核對，再交工程師；目前第m輪仍在跑，既有包只代表第l輪候選，尚無Live業務列實際對帳。';
  kDbPack.handoff.summary='請先看Owner核對指南。新版第m輪待Claude完成與Codex覆核後，先由您檢閱業務對照及差異，再轉工程師；既有包不是Live資料驗收。';
  iEvents.nextAction={actor:'您',type:'角色／權限回填',text:'已交付372列逐頁清冊。只填角色、可做動作、公司／站點／倉庫範圍、可改欄位、核准、SoD六欄；295項接線UNKNOWN交工程，不需要您判斷程式。'};
  tasks.find(t=>t.id==='ONE-C-08').nextAction={actor:'您',type:'業務權限定調',text:'只決定誰能看／改／核准哪些範圍，以及不可兼任規則；未答維持拒絕，不由Codex代選。可從ONE-C-20逐頁分批填。'};
  // ===================== v27（第n輪 2026-12-22）：第m輪14處候選差異，依穩定ID整合（非整檔覆蓋、不回退v25、不代勾Owner／Ace確認） =====================
  const roundMSource='第m輪候選 outputs/phase2-calc-timing-20261221/G/TASKS-next-candidate.json（sha256 5b4ffdc5…；14處依穩定ID整合）';
  const addStep=(taskId,step)=>{const t=tasks.find(t=>t.id===taskId);if(!t.steps.some(s=>s.id===step.id))t.steps.push(step);};
  addStep('ONE-C-14',{id:'calc-timing-ts-authority',text:'CALC-TIMING-01：本機TS單一權威earliestOngoingPeriod依D-U24（max(M+2,C+2)，原公司＝跨公司）；未知／不可信完工月UNKNOWN不猜；舊D-U07 consumer清單（G1–G7）已列；GS未改',done:true});
  addStep('ONE-C-14',{id:'calc-coverage-regressions',text:'CALC-COVERAGE-01回歸：逐月Target%明確0%不當未設定（KMPD移植，1206對等案例）；部分收貨＋D-U24分期、出貨剩餘、tier分組回歸',done:true});
  addStep('ONE-C-14',{id:'calc-coverage-table-review',text:'CALC-COVERAGE-01覆蓋表20列待技術覆核：已實作(TS)4／Live相容(GS pin only)10／Owner已定但未實作5／未知1；列出公式不等於引擎完成；工程缺口ENG-G7、C02、C05、C10、C11a、C11b、C12、C14、C15、C17',done:false});
  addStep('ONE-C-14',{id:'calc-timing-gs-candidate',text:'GS 90_／42_／43_／46_的D-U24候選改動G1–G6（+2月與版本／註記token）未執行；需技術覆核後由發布Owner決定，不自動寫回GS',done:false});
  tasks.find(t=>t.id==='P2-SHIP-CLIENT-CONTRACT').steps.find(s=>s.id==='plan-card-read-route').done=true;
  addStep('P2-SHIP-CLIENT-CONTRACT',{id:'actor-race-two-connections',text:'兩條真連線、不同actor同時搶同request_id（同body／異body／交易未提交／提交後重送），七條命令都不回他人收據或識別碼、不替peer寫入；0035收據鍵改為(command_type, actor_id, idempotency_key)',done:true});
  addStep('P2-SHIP-CLIENT-CONTRACT',{id:'neutral-existence-contract',text:'他人重用request_id得到與從未用過的id相同的回應（公開中性契約）；原actor的status查詢與冪等重送照常恢復；L08／L12／L13期望變更待技術覆核',done:true});
  addStep('P2-SHIP-CLIENT-CONTRACT',{id:'timing-side-channel',text:'時間側通道未消除：每request的advisory lock仍以裸request_id為鍵，peer可量到owner進行中的交易；只記錄，不宣稱已關閉',done:false});
  addStep('P2-SHIP-CLIENT-CONTRACT',{id:'unwired-formal-buttons-visible',text:'讀回真狀態後，複本中草稿／待核准卡片的其他正式按鈕可見但回ADAPTER_NOT_WIRED；只接CTL-851cf630d2，其他控制仍未接線',done:false});
  addStep('ONE-C-16',{id:'source-gate-defaults-evidence',text:'0034六項工程預設逐項正反例；0035：表頭存在但無cell列→FC_CELL_MISSING／LISTING_CELL_MISSING持有為UNKNOWN，只有完整紀錄中明確BLANK格才是可信空白，不擴大4B；原值與來源保留、六欄OPEN',done:true});
  addStep('ONE-C-16',{id:'portable-combined-pack',text:'DB候選包可攜化：LF文字包22檔與114檔DB包分列，單一入口verify-combined／run-combined，只用相對路徑；證據指標46個＝IN_PACK 9＋GAP 37；仍是候選，最終包由整合者依最終manifest重建',done:true});
  addStep('ONE-C-17',{id:'l-sync-t3-klm',text:'T3引用檢查納入k／l／m輪manifest與本輪實際改檔：409檔、12個候選字面0命中、0缺檔；115個worktree全保護、搬移0（T3-2..T3-6、T4、T5、T7未做）',done:true});
  addStep('ONE-C-17',{id:'fe-376-list-missing',text:'376檔逐檔共同碼核對未執行：Codex的路徑清單不存在（只有計數149 EXACT＋227 CRLF_ONLY）；157檔子集與112引用已核對，不代表376完整',done:false});
  addStep('ONE-C-04',{id:'link-status-offline-alias',text:'line_status／link_status consumer清單17列（欄名或位置讀、舊字彙、衝突反例）與離線alias方案；未接runtime，DB ACTIVE/ENDED字彙對映UNKNOWN，不新增空欄、不rename、不回填UAT',done:false});
  tasks.find(t=>t.id==='P2-SHIP-CLIENT-CONTRACT').description+=' 第m輪更正：方案列表讀取已去stub（P39），雙真連線同ID競態（P41）與中性存在性回應已有證據；時間側通道與其他正式按鈕未接線仍開放。';
  tasks.find(t=>t.id==='ONE-C-03').description+=' 第m輪：manifest 404檔、run-all 126套（125 PASS／1 SKIP）；第n輪改以已發布main bafa38b1為公開共用來源（見N1），不以本機分支名稱猜版本。';
  // 過時「週一」名稱改為實際目標；歷史日期留在說明。
  const ace=tasks.find(t=>t.id==='ONE-J-01');ace.title='Ace技術驗收：DB候選固定版本審查與回報';ace.description+=' 12-22更名：原「安排週一工程師協助驗收檢查點」（12/21）只是歷史日期；現在的目標是Ace以固定版本r3回報可繼續／修正後繼續／暫停，日期不代替驗收。';
  const dbCheck=tasks.find(t=>t.id==='ONE-C-06');dbCheck.title='核對DB業務案例與四表，同意轉交Ace或填意見';
  const replayTitle=tasks.find(t=>t.id==='P2-LOCAL-REPLAY');replayTitle.title='準備可重現的本機工程檢查（DB候選審查用）';
  // 新增Subitem（只在既有61項沒有對應目標時新增；對照與原因見hierarchy.added）。
  tasks.push(
    task('N-SYNC-APPLY','claude','prepare','套用核准的公開共用差異並逐目標重測','ready',[],{priority:'P0',dependsOn:['ONE-C-03'],source:'Owner 2026-12-22 N1；outputs/phase2-today-handoff-20261222/CLAUDE-NEXT.md',description:'只套能證明安全的公開共用差異；衝突保留原檔並列缺口。不覆蓋版本、DB、Drive ID、端點、GS manifest，不回退Codex快取token、FC／Tier函式與phase2-local。',steps:[{id:'apply-plan-reviewed',text:'Codex覆核N1核准套用清單與回復命令',done:false},{id:'backup-before-apply',text:'套用前備份目標檔並記錄hash',done:false},{id:'apply-approved-only',text:'只套核准且可證明安全的差異；衝突保留原檔與缺口',done:false},{id:'target-tests',text:'逐目標驗證載入、資料邊界與無外部請求',done:false},{id:'result-and-rollback',text:'回報每項結果、保留例外與回復方式',done:false}]}),
    task('N-GS-REVIEW-PACK','claude','contract','準備GS審查子包與下一個可執行切片','ready',[],{priority:'P1',source:'Owner 2026-12-22 N2-6；outputs/phase2-today-handoff-20261222/CLAUDE-NEXT.md',description:'GS另交審查子包：377清冊及7／1／361／8現況、Server-only 2另列、20項規則覆蓋、D-U24差異、下一切片與驗收案例。不宣稱GS已完成移植；不阻擋DB候選先交。',steps:[{id:'gs-inventory',text:'377清冊與7可執行／1 stub／361未移植／8受限，Server-only 2另列',done:false},{id:'rule-coverage-20',text:'20項規則覆蓋與D-U24差異',done:false},{id:'next-slice',text:'下一切片：consumer、來源、反例、未移植與候選改法',done:false},{id:'acceptance-cases',text:'驗收案例，並寫明不是GS全部完成',done:false},{id:'codex-review',text:'Codex技術覆核（不代Ace驗收）',done:false}]}),
    task('N-PUBLISH-CANDIDATE','claude','contract','限定發布候選到codex/local-server（Codex執行）','ready',[],{priority:'P0',dependsOn:['ONE-C-15'],source:'Owner 2026-12-22 N4；outputs/phase2-today-handoff-20261222/CLAUDE-NEXT.md',description:'Codex核對同一固定版本、分享內容、連結、可攜手冊、DB包與回報入口後限定push到codex/local-server。不動main、不部署雲端；候選上分支不是Owner核准，也不是驗收完成。',steps:[{id:'same-pin-check',text:'核對同一固定版本、分享白名單、連結與回報入口',done:false},{id:'scope-boundary',text:'不含真資料、帳號、密鑰、環境綁定、受限GS、node_modules',done:false},{id:'readback',text:'推送後讀回內容與digest一致',done:false},{id:'task-status',text:'任務顯示「已發布候選」，不寫成已驗收',done:false}]}),
    task('N-TASKS-HIERARCHY','claude','prepare','任務Item／Subitem、單一責任與Ace回報入口（v27）','doing',[],{priority:'P0',source:'Owner 2026-12-22 N3；outputs/phase2-today-handoff-20261222/TASK-HIERARCHY-SPEC.md；outputs/phase2-today-n-20261222/N3/RESULT.md',description:'61個穩定ID逐一歸入唯一主要Item，另立後續佇列；每個Subitem一位執行Owner、覆核／接手另欄；Ace以GitHub Issue草稿回報（不存Token、不自動建立）；v26工作區可重入、可回復遷移。',steps:[{id:'hier-map',text:'61個穩定ID逐一歸入唯一主要Item；新增Subitem附對照與原因',done:true},{id:'round-m-diffs',text:'整合第m輪14處候選差異（依穩定ID；不回退v25；不代勾確認）',done:true},{id:'roles',text:'Claude／Codex／我／Ace四個顯示名與單一執行Owner；移除「共同」執行責任',done:true},{id:'migration',text:'v26→v27可重入、可回復遷移，個人欄位保留並有測試',done:true},{id:'ace-issue',text:'Ace Issue草稿帶任務ID與驗收包digest；GitHub存取未驗證；JSON備援',done:true},{id:'layout-tests',text:'桌面1440／390／320排版與完整手冊回歸',done:true},{id:'codex-integration',text:'Codex覆核並整合可攜手冊（不覆蓋LS受控manifest）',done:false}]})
  );
  // ===================== INTEGRATOR FILL（N3 → 整合者）=====================
  // 唯一待填常數：N2凍結r3後，把digest換成COMBINED-MANIFEST的sha256（64碼小寫hex），四表產出後把pending改false。
  // `node docs/system-handbook/tests/task-release-gate.cjs --release` 在未填前一律失敗，不能帶著佔位值發布。
  const INTEGRATOR_FILL_REVIEW_PACK={version:'km-db-candidate-r3',path:'outputs/phase2-today-n-20261222/N2/km-db-candidate-r3',startHere:'outputs/phase2-today-n-20261222/N2/km-db-candidate-r3/START-HERE.md',digest:'ce741bf2853baa4682fd4ddff931a6306fcaa95d61bbe0d2301e75818a8b56b5',ownerTables:'outputs/phase2-today-n-20261222/N2/km-db-candidate-r3/owner/',ownerStart:'outputs/phase2-today-n-20261222/N2/km-db-candidate-r3/OWNER-START.md',pending:false};
  // ===================== Item / Subitem 階層（只放在catalog，不寫入使用者工作區） =====================
  const R={C:'role.claude',X:'role.codex',O:'role.owner',A:'role.ace'};
  const BASE={main:'已發布main bafa38b13f3dd000ecbe209389709b1bb6e1b951（公開共用來源）',ls:'LS phase2-local凍結386檔：outputs/phase2-today-n-20261222/N0/phase2-local-sha256.txt',r2:'第m輪r2 COMBINED-MANIFEST 1b7d21c1ebbed9238264e6857922ba3f69b645d283550d09930fa67d82a0f4e6（歷史，不改）',r3:'第n輪r3 COMBINED-MANIFEST ce741bf2853baa4682fd4ddff931a6306fcaa95d61bbe0d2301e75818a8b56b5（包內5套PG PASS）',pin:'GS固定pin dc5d7afd',run:'第m輪回歸run 20261221-095630-35e253：126套／125 PASS／1 SKIP',tasks:'任務catalog one-tasks-20261222-v27-items'};
  const L=(label,path,extra={})=>({label,path,...extra});
  const LINK={
    spec:L('任務階層規格','outputs/phase2-today-handoff-20261222/TASK-HIERARCHY-SPEC.md'),next:L('本輪指示 N0–N4','outputs/phase2-today-handoff-20261222/CLAUDE-NEXT.md'),codex:L('Codex覆核紀錄','outputs/phase2-today-handoff-20261222/CODEX-REVIEW.md'),
    n0:L('N0三基準','outputs/phase2-today-n-20261222/N0/BASELINE.md'),n1:L('N1三方差異資料夾','outputs/phase2-today-n-20261222/N1/'),n2:L('N2 DB候選資料夾','outputs/phase2-today-n-20261222/N2/'),n2b:L('N2B BC工程補充資料夾','outputs/phase2-today-n-20261222/N2B/'),gsPack:L('GS審查子包入口 GS-REVIEW-START','outputs/phase2-today-n-20261222/N2/km-gs-review-pack/GS-REVIEW-START.md'),n3:L('N3結果','outputs/phase2-today-n-20261222/N3/RESULT.md'),
    workbook:L('中文權限回填工作簿（372列、六欄空白）','outputs/phase2-owner-events-workbook-20261222/互動事件_角色權限回填_中文修正版.xlsx',{noStat:true}),
    events:L('逐頁互動事件','outputs/phase2-ship-actor-source-gate-20261221/LG/EVENTS-BY-PAGE.md'),unknown:L('295項工程接線待查','outputs/phase2-ship-actor-source-gate-20261221/LG/UNKNOWN-295-ENGINEERING.csv'),
    ownerStartR3:L('Owner白話入口 OWNER-START（r3包內）',INTEGRATOR_FILL_REVIEW_PACK.ownerStart,{pending:INTEGRATOR_FILL_REVIEW_PACK.pending}),ownerTables:L('Owner DB四表（BOM CSV，r3包內owner/）',INTEGRATOR_FILL_REVIEW_PACK.ownerTables,{pending:INTEGRATOR_FILL_REVIEW_PACK.pending}),r3:L('DB候選r3入口 START-HERE',INTEGRATOR_FILL_REVIEW_PACK.startHere,{pending:INTEGRATOR_FILL_REVIEW_PACK.pending}),
    ownerStart:L('Owner核對入口','docs/system-handbook/OWNER-REVIEW-START.md'),r2:L('r2入口（歷史）','outputs/phase2-calc-timing-20261221/S3/km-db-candidate-r2/START-HERE.md'),facts:L('第m輪最終事實','outputs/phase2-calc-timing-20261221/integrator/FINAL-FACTS.md'),
    fe376:L('376檔核對缺口','outputs/phase2-calc-timing-20261221/MC1/FE-376-COMPARE.md'),alias:L('link_status離線alias方案','outputs/phase2-calc-timing-20261221/MC1/LINK-STATUS-ALIAS-PLAN.md'),t3:L('T3引用檢查','outputs/phase2-calc-timing-20261221/MC1/T3-REFCHECK.md'),
    ma:L('D-U24／覆蓋表結果','outputs/phase2-calc-timing-20261221/MA/RESULT.md'),coverage:L('CALC-COVERAGE-01覆蓋表','outputs/phase2-calc-timing-20261221/MA/COVERAGE.md'),consumers:L('D-U24 consumer與G1–G6','outputs/phase2-calc-timing-20261221/MA/CONSUMERS.md'),
    mb:L('第m輪出貨契約結果','outputs/phase2-calc-timing-20261221/MB/RESULT.md'),mc2:L('可攜DB包結果','outputs/phase2-calc-timing-20261221/MC2/RESULT.md'),gate:L('三環境Gate','outputs/phase2-owner-proxy-gate-20261221/GATE-REPORT.md'),candidate:L('第m輪任務候選','outputs/phase2-calc-timing-20261221/G/TASKS-next-candidate.md')
  };
  const S=(item,executor,type,goal,action,extra={})=>({item,executor,type,goal,action,scope:'',doneWhen:'',reviewers:[],businessChecker:'',nextHandler:'',blocker:'',related:[],links:[],base:'',report:'',ownerAction:false,issue:false,...extra});
  const DONE={doneWhen:'已完成；保留為歷史紀錄，新的工作另立Subitem',report:'歷史紀錄；無須再回報'};
  const DEC=(goal)=>S('Q-P2-WIRING',R.O,'業務定調',goal,'無；已定調，不重問',{...DONE,scope:'已定政策；程式套用另列工程Subitem',base:'Owner已定1A 2A 3A 4B、WH-1/2、RW-C、FC-A、ready-cancel C、盤點修正A'});
  const hierarchy={
    format:'KM_TASK_HIERARCHY_V1',
    roles:{'role.claude':{name:'Claude',kind:'agent'},'role.codex':{name:'Codex',kind:'agent'},'role.owner':{name:'我',kind:'owner'},'role.ace':{name:'Ace',kind:'engineer',githubAccess:'未驗證'}},
    sync:{crossComputer:false,text:'沒有跨電腦自動同步：勾選與備註只存在這台電腦的瀏覽器。Issue是可追蹤的回報；送出後手冊狀態維持「待覆核」，由Codex分流後才更新任務。'},
    items:[
      {id:'I-SYNC',queue:false,owner:R.C,title:'三專案公開共用基準對齊',goal:'以已發布main bafa38b1為公開共用來源，逐檔分類Main／Local Server／Sandbox差異並套用已核准項目。',doneWhen:'來源commit明確、逐檔分類、核准差異已套用與測試、環境例外保留；不是把DB／Drive ID複製成一樣。',acceptance:[{subitem:'ONE-O-08',role:R.X,label:'Codex：環境對齊與隔離證據核對'}]},
      {id:'I-PERMISSION',queue:false,owner:R.O,title:'逐頁權限回填與交接',goal:'在既有中文工作簿回填可判定的角色權限；未知工程項目具名交回工程。',doneWhen:'已能判定的業務操作有回覆；空白不當同意；Claude檢查結構、Codex檢查不越權。',acceptance:[{subitem:'ONE-C-20',role:R.O,label:'我：六欄權限回填'}]},
      {id:'I-REVIEW-PACK',queue:false,owner:R.C,title:'DB候選及GS盤點供工程師審查',goal:'唯一可攜入口、版本與證據可重現、缺口及回報方式齊備；Codex覆核後限定發布。',doneWhen:'r3固定digest、Owner四表、Ace入口與回報格式齊備；Owner先核對業務，Ace最後技術驗收。',acceptance:[{subitem:'ONE-C-06',role:R.O,label:'我：DB業務案例核對'},{subitem:'ONE-J-01',role:R.A,label:'Ace：固定版本技術驗收'}]},
      {id:'I-TASKS',queue:false,owner:R.C,title:'任務責任與驗收回報清楚化',goal:'Item／Subitem、單一Owner、下一步、檔案及回報可用，既有使用者資料不遺失。',doneWhen:'v27可攜候選經Codex覆核整合；遷移與回復測試通過；不代勾任何確認。',acceptance:[]},
      {id:'Q-GS-PORT',queue:true,owner:R.C,title:'後續佇列：尚未移植的GS與計算引擎',goal:'GS 377項中361未移植；D-U24的GS候選G1–G6未執行。今日交接不自動完成這些工作。',doneWhen:'逐切片移植並由Ace技術驗收；不以文件交接代替。',acceptance:[]},
      {id:'Q-P2-WIRING',queue:true,owner:R.C,title:'後續佇列：階段2正式頁接線與Server工程',goal:'一條流程、一組角色／範圍、一組讀寫契約、一組正反案例；未填權限仍拒絕。',doneWhen:'技術驗收通過後才進下一個正式頁接線切片，不整包開放。',acceptance:[]},
      {id:'Q-BUSINESS',queue:true,owner:R.O,title:'後續佇列：非今日的業務定調',goal:'首版範圍、外部服務、運維、真資料匯出等後續決策；今日不列入您的待辦數。',doneWhen:'各卡由您明確記錄；未答維持拒絕或不執行。',acceptance:[]}
    ],
    staleTitles:{'ONE-J-01':['安排週一工程師協助驗收檢查點'],'ONE-C-06':['DB優先：準備工程師逐項檢查與回覆包','準備 DB vNext 工程師逐項驗收'],'P2-LOCAL-REPLAY':['準備週一可重現的本機工程檢查']},
    added:[
      {id:'N-SYNC-APPLY',item:'I-SYNC',reason:'ONE-C-03是三方差異與分類；套用核准差異與逐目標重測是另一個可驗收交付物（規格責任鏈第2列），原61項沒有對應卡。'},
      {id:'N-GS-REVIEW-PACK',item:'I-REVIEW-PACK',reason:'GS審查子包（377清冊、20規則、D-U24差異、下一切片）在原61項沒有目標卡；P2-LOCAL-TS是TS切片，不是審查包。'},
      {id:'N-PUBLISH-CANDIDATE',item:'I-REVIEW-PACK',reason:'Codex限定發布到codex/local-server需要唯一執行Owner；原卡把發布寫在ONE-C-06說明內，與Owner業務核對混在一起。'},
      {id:'N-TASKS-HIERARCHY',item:'I-TASKS',reason:'本輪任務工作區改造本身的交付物；原61項沒有I-TASKS的卡。'}
    ],
    notAdded:[
      {id:'CALC-TIMING-01',coveredBy:'ONE-C-14',steps:['calc-timing-ts-authority','calc-timing-gs-candidate','timing-engine-parity'],reason:'已由ONE-C-14子步驟涵蓋，不另建卡。'},
      {id:'CALC-COVERAGE-01',coveredBy:'ONE-C-14',steps:['calc-coverage-regressions','calc-coverage-table-review'],reason:'已由ONE-C-14子步驟涵蓋，不另建卡。'}
    ],
    subitems:{
      // I-SYNC
      'ONE-C-03':S('I-SYNC',R.C,'工程實作','產生Main／LS／Sandbox公開共用三方差異與逐檔分類','提交來源清單、三方hash、環境例外與套用候選（N1）',{scope:'公開共用層；GS受限模組、環境綁定、DB／Drive ID／端點不複製',doneWhen:'完整差異CSV逐檔分類；原219項UNKNOWN逐項有結論或具名工程阻擋；Codex覆核',reviewers:[R.X],nextHandler:R.X,related:['N-SYNC-APPLY','ONE-C-17'],links:[LINK.n0,LINK.n1,LINK.fe376],base:BASE.main,report:'RESULT.md＋差異CSV交Codex覆核',issue:true}),
      'N-SYNC-APPLY':S('I-SYNC',R.C,'工程實作','套用已核准且可證明安全的公開共用差異，逐目標重測','依核准清單套用並回報每項結果與回復命令',{scope:'只套核准的公開共用差異；不回退FC／Tier、快取token、手冊或phase2-local',doneWhen:'每個目標的載入、資料邊界與無外部請求有證據；衝突保留原檔並列缺口',reviewers:[R.X],nextHandler:R.X,blocker:'待N1差異表與Codex核准清單；套用在覆核後執行',related:['ONE-C-03'],links:[LINK.n1,LINK.next],base:BASE.main,report:'套用結果表＋回復命令交Codex驗證',issue:true}),
      'ONE-C-04':S('I-SYNC',R.X,'工程實作','Sandbox相容性對齊（雲端查證由Codex）','依N1離線差異與link_status alias候選，在授權範圍查證UAT必要欄與相容策略',{scope:'只在已授權Sandbox範圍；不改Live；不新增空欄、不rename、不回填UAT',doneWhen:'UAT必要12欄與line_status／link_status相容策略有證據與回復方式',reviewers:[R.C],nextHandler:R.A,related:['ONE-O-01','ONE-C-03'],links:[LINK.alias,LINK.gate],base:BASE.main,report:'Codex核對紀錄；Claude只交離線差異'}),
      'ONE-O-01':S('I-SYNC',R.X,'技術覆核','查證Sandbox前端配對與隔離（剩餘s2）','以IDE工作區配對與隔離證據核對雲端Sandbox v77；不覆蓋環境設定',{scope:'Sandbox已指定，不重問Owner路徑；配對未證明前不宣稱對齊',doneWhen:'前端資料夾與雲端Sandbox的配對有證據，或具名工程阻擋',reviewers:[R.C],nextHandler:R.A,related:['ONE-C-04'],links:[LINK.n0,LINK.n1],base:BASE.main,report:'Codex核對紀錄'}),
      'ONE-O-08':S('I-SYNC',R.X,'技術覆核','核對三環境對齊與隔離證據（技術）','以同一固定版本核對前後端來源與Sandbox／正式環境分離',{scope:'技術證據；您不需簽技術正確性',doneWhen:'版本、隔離與缺口有可重現證據；Ace最後技術驗收',reviewers:[R.C],nextHandler:R.A,blocker:'等待N1差異與環境隔離證據；不可只看資料夾名稱',related:['ONE-C-03','ONE-C-04'],links:[LINK.gate,LINK.n0],base:BASE.main,report:'Codex核對紀錄'}),
      'ONE-O-09':S('I-SYNC',R.O,'業務定調','共用範本與獨立輸出界線','無；已定調',{...DONE}),
      'ONE-C-10':S('I-SYNC',R.C,'工程實作','三目錄導覽與保留清單','無；已交付',{...DONE}),
      'P2-ROOTS-EXECUTION-PACK':S('I-SYNC',R.C,'工程實作','三目錄清冊收斂成可執行核准包','補齊12候選引用檢查與回復方式，再交您逐項核准搬移',{scope:'核准0、搬移0；技術檢查不等於搬移授權',doneWhen:'每項有引用證據、回復方式與核准欄；未知8項保留',reviewers:[R.X],nextHandler:R.O,related:['ONE-C-17'],links:[LINK.t3],base:BASE.main,report:'核准包交Codex覆核後再請您逐項核准'}),
      'ONE-O-03':S('I-SYNC',R.O,'業務定調','決定是否核准Python工具具名修復範圍','閱讀被拒事件與最小修復提案後記錄核准或維持阻擋',{ownerAction:'later',scope:'勾選不會解除guard；未答維持阻擋',doneWhen:'您明確記錄核准範圍或維持阻擋',nextHandler:R.C,report:'在本卡記錄決定'}),
      'ONE-C-05':S('I-SYNC',R.C,'工程實作','乾跑工具不直接啟動程序','無；已交付',{...DONE}),
      // I-PERMISSION
      'ONE-C-20':S('I-PERMISSION',R.O,'業務定調','在既有中文工作簿回填逐頁角色權限六欄','回傳中文修正版xlsx的六欄回填（角色、可做動作、範圍、可改欄位、核准、SoD）',{ownerAction:'today',scope:'372列、穩定ID；295項接線UNKNOWN屬工程，不需您判斷程式；與DB業務核對分開',doneWhen:'已能判定的列有回覆；不確定列留空並註明；空白不視為同意',reviewers:[R.C,R.X],nextHandler:R.C,related:['ONE-C-08','ONE-O-05','ONE-C-07'],links:[LINK.workbook,LINK.events,LINK.unknown],base:'372列逐頁清冊（第l輪）；工作簿六欄全空',report:'回傳同一份中文xlsx；Claude檢查結構，Codex檢查不越權；回填內容只由您提供'}),
      'ONE-C-08':S('I-PERMISSION',R.O,'業務定調','動作層級RBAC定調（經由ONE-C-20工作簿一併回覆）','在ONE-C-20工作簿回填後，記錄不可兼任與核准規則的確認',{ownerAction:'later',scope:'不另算待辦；未答維持拒絕，不由Codex代選',doneWhen:'ONE-C-20回填後確認或退回',nextHandler:R.C,related:['ONE-C-20'],links:[LINK.workbook],report:'與ONE-C-20同一份工作簿'}),
      'ONE-O-05':S('I-PERMISSION',R.O,'業務定調','角色責任與資料範圍（經由ONE-C-20工作簿一併回覆）','回填後確認申請、核准、執行與稽核責任',{ownerAction:'later',scope:'不另算待辦；與ONE-C-20同一份回填',doneWhen:'ONE-C-20回填後確認或列出待補',nextHandler:R.C,related:['ONE-C-20','ONE-C-08'],links:[LINK.workbook],report:'與ONE-C-20同一份工作簿'}),
      'ONE-C-07':S('I-PERMISSION',R.C,'工程實作','主線與逐頁靜態動作清冊','無；已技術結案',{...DONE,links:[LINK.events]}),
      // I-REVIEW-PACK
      'ONE-C-15':S('I-REVIEW-PACK',R.C,'工程實作','建立DB候選r3：修正入口過時說法並產生新固定digest','修正產生工具固定說法、重建r3、只讀驗證後交Codex',{scope:'不改r2歷史；START-HERE §5／§8、BASELINE-FIXED與命令範例以當前版為主；本輪DB包未讀真資料',doneWhen:'r3有新COMBINED-MANIFEST digest、分享白名單重掃0、說法一致',reviewers:[R.X],nextHandler:R.X,related:['ONE-C-06','ONE-J-01','N-PUBLISH-CANDIDATE'],links:[LINK.r3,LINK.n2,LINK.r2,LINK.codex],base:BASE.r2+' → '+BASE.r3,report:'N2 RESULT.md＋固定digest交Codex覆核',issue:true}),
      'ONE-C-06':S('I-REVIEW-PACK',R.O,'文件檢閱','核對DB業務案例與四表（白話），同意轉交Ace或填意見','開啟Owner四表與業務案例，逐表記錄「同意轉交」或具體意見',{ownerAction:'today',scope:'只核對業務對照與差異；不要求執行SQL或簽技術正確性；與權限回填分開',doneWhen:'每表有同意轉交或意見；未讀不代答；本卡的確認步驟只由您勾選',nextHandler:R.A,related:['ONE-C-15','ONE-J-01'],links:[LINK.ownerStartR3,LINK.ownerTables,LINK.ownerStart,LINK.r3],base:BASE.r3,report:'在本卡記錄意見並勾選您的確認步驟'}),
      'ONE-J-01':S('I-REVIEW-PACK',R.A,'技術驗收','以固定版本審查DB候選r3並回報可繼續／修正後繼續／暫停','下載固定版本r3，依START-HERE審查並以GitHub Issue草稿回報',{scope:'DB結構、migration、交易機制與合成測試；不含真資料、Live、Supabase、RLS；GS另批',doneWhen:'Issue附範圍、版本digest、檔案／表欄、重現與證據；Codex分流、Claude修正；回報不是自動通過',reviewers:[R.X],nextHandler:R.X,blocker:'GitHub實際存取權未驗證；r3 digest填入前不可回報；先等您完成ONE-C-06業務核對',related:['ONE-C-06','ONE-C-15'],links:[LINK.r3,LINK.n2],base:BASE.r3,report:'GitHub Issue（手冊產生預填草稿，由Ace自行送出）；JSON匯出備援',issue:true}),
      'N-PUBLISH-CANDIDATE':S('I-REVIEW-PACK',R.X,'技術覆核','限定發布候選到codex/local-server','核對同一固定版本與白名單後限定push，並讀回驗證',{scope:'不動main、不部署雲端；真資料／受限內容不在授權內',doneWhen:'讀回內容與digest一致；任務顯示「已發布候選」而非已驗收',reviewers:[R.C],nextHandler:R.O,related:['ONE-C-15','N-TASKS-HIERARCHY','ONE-C-06'],links:[LINK.next,LINK.codex],base:BASE.r3,report:'Codex發布紀錄（commit、白名單、讀回）'}),
      'N-GS-REVIEW-PACK':S('I-REVIEW-PACK',R.C,'工程實作','準備GS審查子包與下一個可執行切片','列consumer、來源、反例、未移植與候選改法，交Codex覆核',{scope:'377清冊及7／1／361／8、Server-only 2、20項規則、D-U24差異；不宣稱GS全部完成',doneWhen:'子包可重現並列明未移植；不阻擋DB候選先交',reviewers:[R.X],nextHandler:R.X,related:['P2-LOCAL-TS','ONE-C-14'],links:[LINK.gsPack,LINK.n2b,LINK.consumers],base:BASE.pin,report:'N2B RESULT.md交Codex覆核',issue:true}),
      'ONE-C-16':S('I-REVIEW-PACK',R.C,'工程實作','資料遷移、切換與回復候選','補完歷史保留／對帳／切換條件，並交Codex覆核0034預設與r-d2',{scope:'六欄A-D1..A-D6為來源政策待決，不是Owner權限六欄；真資料、核准型別及Supabase未驗',doneWhen:'遷移、對帳、回復候選與待決清單齊備；技術覆核步驟由Codex勾',reviewers:[R.X],nextHandler:R.X,related:['ONE-C-15'],links:[LINK.mb,LINK.mc2],base:BASE.run,report:'證據交Codex覆核',issue:true}),
      'P2-LOCAL-DB':S('I-REVIEW-PACK',R.C,'工程實作','Supabase相容的本機DB遷移實作（結構候選）','以r3固定版本交Ace技術審查；舊「我已查看」步驟為選擇性閱讀',{scope:'真資料0、核准語意型別0、RLS／policy 0、Supabase未驗',doneWhen:'Ace技術驗收結論回報；不需您簽技術正確性',reviewers:[R.X],nextHandler:R.A,related:['ONE-J-01'],links:[LINK.r3],base:BASE.r3,report:'經ONE-J-01的Issue回報',issue:true}),
      'P2-LOCAL-TS':S('I-REVIEW-PACK',R.C,'工程實作','TypeScript本機PO遷移切片（GS統計基準）','以GS-only 377統計支援GS審查子包；舊「我已查看」步驟為選擇性閱讀',{scope:'正式頁／完整GS／Send PO／Drive／Gmail未完成；計數不是完成率',doneWhen:'GS審查子包引用一致；Ace技術驗收另批',reviewers:[R.X],nextHandler:R.X,related:['N-GS-REVIEW-PACK'],links:[LINK.n2b],base:BASE.pin,report:'經N-GS-REVIEW-PACK交Codex',issue:true}),
      'P2-LOCAL-REPLAY':S('I-REVIEW-PACK',R.C,'工程實作','可重現的本機工程檢查','無；已技術通過（M1–M4仍人工UNRUN）',{...DONE}),
      'P2-DB-RECONCILE':S('I-REVIEW-PACK',R.C,'工程實作','DB覆蓋與匯入分類對齊實際migration','無；已技術通過',{...DONE}),
      'P2-PG-SAFETY':S('I-REVIEW-PACK',R.C,'工程實作','一次性PG停止與清理的路徑驗證','補外部路徑、偽marker、reparse反例並交Codex',{scope:'只在可丟棄的本機PG；T31符號連結仍SKIP',doneWhen:'s3反例有證據；SKIP照實列出',reviewers:[R.X],nextHandler:R.X,links:[LINK.facts],base:BASE.run,report:'測試證據交Codex',issue:true}),
      'ONE-C-01':S('I-REVIEW-PACK',R.C,'工程實作','舊快照逐欄分類','無；已交付',{...DONE}),
      'ONE-C-02':S('I-REVIEW-PACK',R.C,'工程實作','目前Google Sheet表頭差異','無；已技術通過',{...DONE}),
      'ONE-O-02':S('I-REVIEW-PACK',R.O,'業務定調','現行DB表頭唯讀範圍','無；已定調',{...DONE}),
      'ONE-O-07':S('I-REVIEW-PACK',R.O,'業務定調','記錄工程師分享範圍','12-21／12-22已授權限定候選發布；如需在本卡留紀錄請自行勾選',{ownerAction:'later',scope:'真資料、受限GS與環境設定不在授權內；Claude不代勾',doneWhen:'您自行記錄分享範圍或待補事項',nextHandler:R.X,related:['N-PUBLISH-CANDIDATE'],report:'在本卡記錄'}),
      // I-TASKS
      'N-TASKS-HIERARCHY':S('I-TASKS',R.C,'工程實作','任務Item／Subitem、單一責任與Ace回報入口（v27）','交v27實檔、遷移與回復測試、可攜更新給Codex覆核整合',{scope:'只改手冊任務檔；不新造任務資料庫；不覆蓋LS受控manifest',doneWhen:'v26→v27遷移重入／回復通過；完整手冊回歸通過；Codex整合',reviewers:[R.X],nextHandler:R.X,related:['N-PUBLISH-CANDIDATE'],links:[LINK.spec,LINK.n3,LINK.candidate],base:BASE.tasks,report:'N3 RESULT.md交Codex覆核'}),
      // Q-GS-PORT
      'ONE-C-11':S('Q-GS-PORT',R.C,'工程實作','PO文件模型離線預覽','無；前輪證據',{...DONE}),
      'ONE-C-12':S('Q-GS-PORT',R.C,'工程實作','單號身分、join與範本選擇','無；限定純核心技術通過',{...DONE}),
      'ONE-C-13':S('Q-GS-PORT',R.C,'工程實作','舊pin checksum對等測試','無；已技術通過',{...DONE}),
      'ONE-C-14':S('Q-GS-PORT',R.C,'工程實作','計算引擎對等與D-U24的GS候選（CALC-TIMING-01／CALC-COVERAGE-01）','交Codex覆核20列覆蓋表；GS G1–G6候選改動待技術覆核後由發布Owner決定',{scope:'TS已依D-U24；GS未改；不請您重答T2／T3',doneWhen:'覆蓋表技術覆核、全引擎對等回歸；GS改動另經發布決定',reviewers:[R.X],nextHandler:R.X,related:['N-GS-REVIEW-PACK'],links:[LINK.ma,LINK.coverage,LINK.consumers],base:BASE.run,report:'證據交Codex覆核',issue:true}),
      // Q-P2-WIRING
      'ONE-C-09':S('Q-P2-WIRING',R.C,'工程實作','Workflow、動作與資料權威串接','正式頁接線切片時逐節點補證據；舊「我已檢視」步驟為選擇性閱讀',{scope:'未實作、UNKNOWN及跨線依賴保留',doneWhen:'接線切片有正反案例並經Ace技術驗收',reviewers:[R.X],nextHandler:R.X,related:['ONE-C-20'],links:[LINK.events],base:BASE.run}),
      'ONE-C-17':S('Q-P2-WIRING',R.C,'工程實作','出貨主線驗收案例候選','三環境Gate通過後交Codex做16項代理初驗',{scope:'376檔逐檔核對由N1補；歷史k測試不代表目前程式',doneWhen:'Gate通過、Codex初驗缺口與回歸列出',reviewers:[R.X],nextHandler:R.X,blocker:'三環境Gate BLOCKED；376檔逐檔核對待N1',related:['ONE-C-03','N-SYNC-APPLY'],links:[LINK.fe376,LINK.t3,LINK.gate],base:BASE.main}),
      'P2-SVC-ATOMIC-GATE':S('Q-P2-WIRING',R.C,'工程實作','request與授權資源綁定的競態','補真epoch叢集案例與effect journal持久回查',{reviewers:[R.X],nextHandler:R.X,base:BASE.run}),
      'P2-SHIP-DRAFT':S('Q-P2-WIRING',R.C,'工程實作','已核准計畫到出貨草稿與預留的交易切片','無；已技術通過',{...DONE}),
      'P2-SHIP-CLIENT-CONTRACT':S('Q-P2-WIRING',R.C,'工程實作','出貨命令前端契約與隔離驗收入口','下一個正式頁接線切片：一條流程、一組角色、一組讀寫契約與正反案例',{scope:'只接CTL-851cf630d2；其他正式按鈕未接線；時間側通道開放',doneWhen:'切片經Ace技術驗收；未填權限仍拒絕',reviewers:[R.X],nextHandler:R.X,related:['ONE-C-20'],links:[LINK.mb],base:BASE.run}),
      'P2-SHIP-CANCEL-RECREATE':S('Q-P2-WIRING',R.C,'工程實作','草稿取消釋放與新ID重建','真外部物流來源與正式角色接線前維持拒絕',{reviewers:[R.X],nextHandler:R.X,base:BASE.run}),
      'P2-PO-RECOVERY-POLICY':S('Q-P2-WIRING',R.C,'工程實作','PO文件沿用與未知結果恢復政策','補同ID異內容、跨公司拒絕與回應遺失反例',{reviewers:[R.X],nextHandler:R.X,base:BASE.run}),
      'P2-FC-LEGACY-NEW':S('Q-P2-WIRING',R.C,'工程實作','未綁定空白FC的新品相容規則','無；已技術通過',{...DONE}),
      'P2-FC-DEMAND-RECONCILE':S('Q-P2-WIRING',R.C,'工程實作','FC需求重疊與規劃對帳入口','建立正式金鑰保管／輪替與DB端head',{reviewers:[R.X],nextHandler:R.X,base:BASE.run}),
      'P2-STOCK-BRIDGE':S('Q-P2-WIRING',R.C,'工程實作','可追溯的庫存來源介接候選','以合成匯出測對帳及未知規則拒絕',{reviewers:[R.X],nextHandler:R.X,base:BASE.run}),
      'P2-STOCK-AUTHORITY-CYCLE':S('Q-P2-WIRING',R.C,'工程實作','Confirm後庫存權威與安全交回閉環','真GS receiver／freeze／路由建立前不宣稱跨系統防雙寫',{reviewers:[R.X],nextHandler:R.X,base:BASE.run}),
      'P2-STOCK-CORRECTION-COMMAND':S('Q-P2-WIRING',R.C,'工程實作','已核准盤點修正的本機入帳候選','交Codex做獨立契約／反例覆核',{reviewers:[R.X],nextHandler:R.X,base:BASE.run}),
      'P2-DEC-STOCK-OWNER':DEC('庫存池為倉庫紀錄加主SKU'),'P2-DEC-STOCK-CONDITION':DEC('Listing與倉庫用途檢查狀況'),'P2-DEC-DRAFT-CANCEL':DEC('取消後釋放與重建草稿（1A）'),'P2-DEC-PO-REUSE':DEC('同PO同內容沿用成功文件（2A）'),
      'P2-DEC-PO-HOLD':DEC('拒絕或HOLD後的重試（3A）'),'P2-DEC-BLANK-FC':DEC('空白且未綁定FC（4B）'),'P2-DEC-WH-INACTIVE':DEC('停用倉庫不得新建出貨草稿'),'P2-DEC-WH-REPLENISH-OFF':DEC('停補貨不等於停用出貨倉'),
      'P2-DEC-RESERVATION-WRITER':DEC('逐池切換且每池單一預留writer（C）'),'P2-DEC-FC-QUANTITY':DEC('唯一配對且等量的FC只算一份（A）'),'P2-DEC-READY-CANCEL':DEC('ready_to_ship僅未開始外部作業可取消（C）'),'P2-DEC-STOCK-CORRECTION':DEC('Server持有池時的真實盤點修正（A）'),
      // Q-BUSINESS
      'ONE-O-04':S('Q-BUSINESS',R.O,'業務定調','第一批採購、出貨與庫存動作範圍','下一個正式頁接線切片前選定第一批主線範圍',{ownerAction:'later',doneWhen:'您明確記錄第一批與延後項',nextHandler:R.C,related:['ONE-C-07']}),
      'ONE-O-06':S('Q-BUSINESS',R.O,'業務定調','歧義marker的新命令政策','檢視案例24候選差異後記錄裁定',{ownerAction:'later',doneWhen:'您記錄人工審核或其他明確裁定',nextHandler:R.C}),
      'ONE-O-10':S('Q-BUSINESS',R.O,'業務定調','七大架構業務定義、品牌文案與公司名稱','核對文案版本與駿旺名稱差異；Ongoing月份已定不重問',{ownerAction:'later',doneWhen:'您確認或列明待補',nextHandler:R.C}),
      'ONE-C-18':S('Q-BUSINESS',R.C,'工程實作','外部服務首版範圍候選','盤點文件、Email、平台與物流服務候選後交您選首版',{reviewers:[R.X],nextHandler:R.O}),
      'ONE-C-19':S('Q-BUSINESS',R.C,'工程實作','Server運維與非功能要求候選','提出登入、稽核、備份、監控與效能候選',{reviewers:[R.X],nextHandler:R.A}),
      'ONE-J-02':S('Q-BUSINESS',R.C,'工程實作','Server分階段估期依據','整合相依、風險與工作量假設後交您與Ace確認',{reviewers:[R.X],nextHandler:R.O}),
      'P2-AUTH-DATA-PROFILE':S('Q-BUSINESS',R.O,'業務定調','DB最小真資料匯出範圍與保留政策','決定X1–X6是否同意、來源、下載人與保留期限',{ownerAction:'later',scope:'未答不讀真資料；技術通過不能代替',doneWhen:'您明確記錄範圍、來源、下載責任與保留期限',nextHandler:R.X,report:'在本卡記錄'})
    }
  };
  tasks.find(t=>t.id==='N-TASKS-HIERARCHY').source+='；'+roundMSource;
  const data={version:'one-tasks-20261222-v27-items',managedRefresh:'owner-approved-20261221',pin:'dc5d7afdf1b96180936d798138df97d494b55373',publishedMain:'bafa38b13f3dd000ecbe209389709b1bb6e1b951',previousPublishedMain:'098404fb81786ffe1ce60230101f124aaf08b4bf',freeze:'12-22第n輪：DB候選r3與手冊v27經Codex覆核後才限定推codex/local-server；上分支不是Owner核准，也不是驗收完成。Owner於12-21授權先發布限定手冊＋DB待驗收候選至codex/local-server；三環境與Codex代理初驗通過前不發布正式系統。不是main，不部署Live，不解除資料／權限／writer gate。第m輪完成並覆核後再推下一版；DB先Owner核對，再交工程師。',tasks,hierarchy,reviewPack:INTEGRATOR_FILL_REVIEW_PACK};
  // Source-prefilled permissions remain a draft; no Owner confirmation is inferred.
  const permissionDraftLinks=[L('最新權限完整整理（150業務動作；222工程組由Ace核對）','outputs/phase2-permissions-expanded-20261222/互動事件_角色權限_完整整理待驗收.xlsx',{noStat:true}),L('權限整理與七題已答分工','docs/system-handbook/PERMISSIONS-REVIEW.md'),L('原來源初填版備查（57列171格）','outputs/phase2-normal-event-20261222/permissions/互動事件_角色權限_來源初填待驗收.xlsx',{noStat:true}),L('原初填摘要備查','outputs/phase2-normal-event-20261222/permissions/初填摘要.md')];
  const permissionItem=hierarchy.subitems['ONE-C-20'];
  permissionItem.links=[...permissionDraftLinks,...permissionItem.links];
  permissionItem.action='核對150個業務動作的完整整理；七題角色缺口已答，藍色工程欄由Ace查證；未驗收不開權限';
  permissionItem.base='372列逐頁清冊；57列171格來源初填草稿全部待Owner確認；原空白版保留';
  permissionItem.scope+='；372穩定ID及2232格逐格來源保留，222工程組只整理父動作繼承且標藍交Ace，不視為獨立授權；原空白及初填版作備援';
  permissionItem.report='回傳完整整理待驗收xlsx，於逐格來源與驗收O/P欄記錄採用或修訂；整理不是已核准，工程待查與Owner政策答覆分開，不自動配置權限';
  const applySkuRoadmap=typeof module!=='undefined'&&module.exports?require('./sku-roadmap.js'):root.KMSkuRoadmap;
  applySkuRoadmap(data);
  delegatedActions.technicalReview.evidence='docs/system-handbook/DELEGATED-REVIEW-EVIDENCE.json';
  const delivery=typeof module!=='undefined'&&module.exports?require('./delivery-config.js'):root.KMDelivery;
  if(delivery?.references){const replace=value=>Object.entries(delivery.references).sort((a,b)=>b[0].length-a[0].length).reduce((text,[from,to])=>text.split(from).join(to),value);for(const t of tasks){t.source=replace(t.source);if(t.handoff)t.handoff.evidence=replace(t.handoff.evidence);if(t.technicalReview)t.technicalReview.evidence=replace(t.technicalReview.evidence);}}
  if(typeof module!=='undefined'&&module.exports)module.exports=data;else root.KMTaskCatalog=data;
})(typeof globalThis!=='undefined'?globalThis:this);
