(function (root) {
  'use strict';
  const delivery = typeof module!=='undefined'&&module.exports?require('./delivery-config.js'):root.KMDelivery;
  const base = delivery?.serverRoot || '../evidence/canonical/';
  const decision = base + 'docs/phase2/preparation/22-owner-decision-pack.md';
  const roadmap = base + 'PHASE2_ENTERPRISE_ERP_ROADMAP_20261028.md';
  const sources = {
    scope: {label: 'D-U05 · 以 Live 為基礎補全', href: decision + '#du-05', excerpt: '補全正在使用的 Live 系統，不另建一套規則；未來擴充與已驗證現況分開。'},
    warehouse: {label: 'D-U01 · 公司綁倉', href: decision + '#du-01', excerpt: '同一實體倉可有分公司的庫存帳；倉名暫依 Live DB，不立即合併或改名。'},
    roles: {label: 'D-U02 · 同一職能跨公司', href: decision + '#du-02', excerpt: '職能角色與業務公司分開；公司依站點、Plan、Shipment 等權威實體判斷。'},
    eta: {label: 'D-U03 · 在途 60 天', href: decision + '#du-03', excerpt: '顯示分段為 ≤18、19–30、31–45、46–60 天，彼此互斥；不自動改缺口公式。'},
    design: {label: 'D-U04 · UI／UX 品質', href: decision + '#du-04', excerpt: '專業、品牌一致、實用與互動兼顧；元件與色碼仍屬工程設計。'},
    kt: {label: 'D-U06 · KT 公司與庫存', href: decision + '#du-06', excerpt: 'KT 是 KM 美國公司的台灣子公司，有獨立庫存；交易與開帳僅記為可能需求。'},
    sites: {label: '主 MD §14.2 · 站點與履約', href: roadmap + '#site-fulfilment-draft', excerpt: '逐項核對公司、站點、國家／規劃區域、履約與倉庫；舊匯出不等於今日 Live 盤點。'},
    live: {label: '主 MD · 工程現況', href: roadmap + '#universal-km-interview', excerpt: 'Live 已存在或部分存在的功能，與本輪文件整理、尚待驗證及未來方向分層記錄。'},
    ai: {label: '主 MD §16 · AI Plan 查核', href: roadmap + '#ai-plan-status-20261216', excerpt: '單站工作與 All 全站完成分開；DONE 仍需核對計數、來源批次與草稿讀回。'},
    canvas: {label: '主 MD §17 · 討論畫布', href: roadmap + '#km-canvas-proposal', excerpt: '畫布引用文件，筆記不直接改規則；第一版單機保存，不宣稱多人即時同步。'},
    env: {label: '主 MD §18 · 三環境盤點', href: roadmap + '#three-env-inventory-20261216', excerpt: '目標：共同程式基準一致、環境設定與資料隔離；現況三環境不一致。不直接鏡像覆蓋或複製正式憑證。'}
  };
  const nodes = [
    {id: 'km', label: 'Universal KM', subtitle: '公司、供應鏈與資料的全貌', status: 'current', parent: null, branch: '全貌', description: '以正在使用的 KM 作業系統為基礎，連接公司、站點、庫存、規劃、下單與出貨。完整閉環是整理目標，不代表每段已完成驗收。', sourceIds: ['scope', 'live'], facts: ['現況與目標分開', '每條規則保留來源', '未知不當成零']},
    {id: 'organization', label: '公司與責任', subtitle: '營運主體 · 角色 · 授權', status: 'confirmed', parent: 'km', branch: '公司與責任', description: '公司決定庫存與交易歸屬；職能角色決定可執行的動作。兩者不是同一個維度。', sourceIds: ['roles', 'kt'], facts: ['職能角色不因公司複製', '未開放的動作仍拒絕', '不自動擴大 KT 權限']},
    {id: 'sites', label: '站點與履約', subtitle: '銷售範圍 · 平台／自配送', status: 'pending', parent: 'km', branch: '站點與履約', description: '對照公司、銷售站點、國家／規劃區域與履約方式，不從名稱猜資料歸屬。', sourceIds: ['sites'], facts: ['平台倉與海外倉分開', '站點映射仍待逐列核對']},
    {id: 'inventory', label: '倉庫與庫存', subtitle: '所有權 · 可用量 · 預留', status: 'confirmed', parent: 'km', branch: '倉庫與庫存', description: '分清實體倉、公司庫存帳、主 SKU、condition 與數量權威。共用地點不等於可以合併數量。', sourceIds: ['warehouse', 'sites'], facts: ['倉名暫依 Live DB', '預留與可用量分開', '未知來源不當零']},
    {id: 'planning', label: '規劃與採購', subtitle: '需求 · 缺口 · 草稿 · 下單', status: 'current', parent: 'km', branch: '規劃與採購', description: 'Calculate 產生缺口，AI Plan 依已存結果產生草稿；Send 是獨立業務動作。', sourceIds: ['ai', 'live'], facts: ['Calculate 不等於 AI Plan', 'AI Plan 不等於 Send', '人工數量與終態受保護']},
    {id: 'shipping', label: '出貨與履約', subtitle: '路線 · 費用 · 出貨 · 到貨', status: 'current', parent: 'km', branch: '出貨與履約', description: '從配置草稿到 Shipping Plan、Shipment 與在途，再連回收貨與可用庫存；各階段的證據不可混用。', sourceIds: ['live', 'eta'], facts: ['草稿不等於已出貨', '未知 ETA 不猜日期', '保存、提交與出貨分開']},
    {id: 'governance', label: '平台與治理', subtitle: '資料契約 · 環境 · 品牌', status: 'future', parent: 'km', branch: '平台與治理', description: '整理既有前端、Apps Script 與 Sheets 的契約，再逐步設計 Server。分類與文件不是已完成資料遷移的證據。', sourceIds: ['env', 'design'], facts: ['Live／Sandbox／Local Server 隔離', '資料權威與讀寫邊界明確', '共用品牌與互動規範']},
    {id: 'companies', label: 'KM · ResUS · ResTW', subtitle: '現有三家公司操作範圍', status: 'confirmed', parent: 'organization', branch: '公司與責任', description: '相同職能可處理三家公司；Request 公司從業務情境與權威實體決定，不用操作人的僱用公司代替。', sourceIds: ['roles'], facts: ['公司內移轉與公司間交易分開', '跨公司結算細節另行設計']},
    {id: 'kt', label: 'KT 台灣公司', subtitle: '獨立庫存 · 銷售站點待答', status: 'confirmed', parent: 'organization', branch: '公司與責任', description: 'KT 是獨立公司，有樣品等庫存。這不取代 ResTW 的台灣工廠庫存歸屬，也不自動擴為四家公司全部授權。', sourceIds: ['kt'], facts: ['母子公司庫存不合併', '交易開帳僅為可能需求'], question: 'KT 有自己的銷售站點嗎？若有，哪些站點屬於 KT？'},
    {id: 'roles', label: '角色與動作', subtitle: '職能授權 · 公司範圍 · 稽核', status: 'confirmed', parent: 'organization', branch: '公司與責任', description: '角色決定可以做什麼，公司與實體範圍決定可以對哪些資料操作。不能只相信前端 company。', sourceIds: ['roles'], facts: ['保留未開放動作的拒絕', '正式登入與 RBAC 仍須獨立驗證']},
    {id: 'eu', label: 'EU 規劃範圍', subtitle: '整體規劃／分國規劃待答', status: 'pending', parent: 'sites', branch: '站點與履約', description: '現有規劃曾以 EU 範圍執行。規劃範圍、銷售報表粒度及實際送達國家／倉庫分開討論；法國費用初估不是此決策。', sourceIds: ['sites'], facts: ['統一規劃不等於無條件合併庫存', '公司與 condition 邊界不變'], question: 'EU 維持一個規劃站點，還是需要按國家分別規劃？'},
    {id: 'platform', label: '平台倉履約', subtitle: 'Amazon／Walmart 資料權威', status: 'current', parent: 'sites', branch: '站點與履約', description: '平台庫存依對應平台的權威資料；報表沒有接通不能直接當 0。特定已核准例外須限定範圍。', sourceIds: ['sites'], facts: ['Amazon 與 Walmart 分別核對', '適用例外須保留出處']},
    {id: 'self', label: '海外倉自配送', subtitle: '同公司 · 同國家 · 合格倉', status: 'current', parent: 'sites', branch: '站點與履約', description: '自配送的供應來源看系統海外倉庫存，不能誤當存在另一個平台庫存池。倉庫資格與實際庫存仍須核對。', sourceIds: ['sites', 'warehouse'], facts: ['海外倉與站點對應獨立記錄', '數量明細保留送達倉與歸屬']},
    {id: 'warehouse-account', label: '公司綁倉', subtitle: '同實體位置 · 分開庫存帳', status: 'confirmed', parent: 'inventory', branch: '倉庫與庫存', description: '每個邏輯倉庫紀錄綁定公司。名稱可以維持使用習慣，但不能當成公司所有權主鍵。', sourceIds: ['warehouse'], facts: ['不立即改名或遷移', '共用地點不跨公司任意扣帳']},
    {id: 'condition', label: 'New／Like New', subtitle: '同主 SKU · 分倉 · 分用途', status: 'confirmed', parent: 'inventory', branch: '倉庫與庫存', description: 'New 與 Like New 可共用主 SKU，但從不同資格的倉庫出貨。condition 來源與倉庫資格須可信；工廠只出 New。', sourceIds: ['live'], facts: ['不從 SKU 字尾或倉名猜 condition', 'Like New 不借用 New 的需求計畫']},
    {id: 'reservation', label: '現有、預留與可用', subtitle: '庫存權利與日期證據分開', status: 'current', parent: 'inventory', branch: '倉庫與庫存', description: '已預留的供應不能重複拿來用；未定日期與庫存可用量不是同一問題。畫面不應因不相干的規劃阻擋而遮掉可信原始欄位。', sourceIds: ['live', 'warehouse'], facts: ['不解除預留來補畫面', '缺 ETA 不猜日期或回補供應池']},
    {id: 'returns', label: '退貨與整新', subtitle: '站點 → Like New 倉 → 再販售', status: 'pending', parent: 'inventory', branch: '倉庫與庫存', description: 'Like New 來自站點退貨至海外整新倉，再販售到有對應 Listing 的站點。何時可售、損耗與入帳時點仍待流程設計。', sourceIds: ['live'], facts: ['工廠沒有 Like New 來源', '完整整新狀態流程尚未定案']},
    {id: 'demand', label: '需求與預測', subtitle: '站點 · condition · 規劃週期', status: 'current', parent: 'planning', branch: '規劃與採購', description: '需求與預測必須歸屬到正確公司、站點、condition 與週期。銷售平均不應因出貨草稿缺日期而一同消失。', sourceIds: ['live', 'sites'], facts: ['同來源世代才能比較', '原始欄位與規劃阻擋分層']},
    {id: 'gap', label: 'Calculate 缺口', subtitle: '同批次結果 · readiness', status: 'current', parent: 'planning', branch: '規劃與採購', description: '缺口結果需要符合 run、cycle 與來源。工作 DONE 不能取代每列來源一致性；blocked 不能猜成可下單量。', sourceIds: ['ai'], facts: ['檢查 lineage 與來源批次', '缺口計算不修改人工 Order Qty']},
    {id: 'ai-plan', label: 'AI Plan 草稿', subtitle: '單站工作 · All 協調 · 讀回', status: 'current', parent: 'planning', branch: '規劃與採購', description: '依已存缺口分段產生草稿。單站完成須確認計數與讀回；All 全站完成是另一層證據。', sourceIds: ['ai'], facts: ['NO_ACTION 不等於失敗', '未知寫入不盲目重送', '目前 All 進度跨刷新有保存限制']},
    {id: 'request-po', label: 'Request 與採購', subtitle: '人工核對 · Send · PO · Ongoing', status: 'current', parent: 'planning', branch: '規劃與採購', description: '草稿生成不等於送出。Request、採購訂單、未完成下單與收貨各有不同狀態與核對範圍。', sourceIds: ['live', 'ai'], facts: ['Send 保留既有前置檢查', '人工數量與已送出項目不自動覆寫']},
    {id: 'route', label: '配置與路線', subtitle: '來源倉 · 目的倉 · 所屬公司', status: 'current', parent: 'shipping', branch: '出貨與履約', description: 'Route 保存與庫存顯示使用不同的來源範圍；真正影響供應的提交仍須讓相關資料失效並重新確認。', sourceIds: ['live', 'warehouse'], facts: ['保留來源版本隔離', '不能因讀取衝突降低正確性檢查']},
    {id: 'pricing', label: 'Shipping Plan 與報價', subtitle: '目的地 · 服務 · 報關方式', status: 'current', parent: 'shipping', branch: '出貨與履約', description: '報價依服務、路線、目的地與報關方式配對。初估與已保存費用要分開，不替使用者選未知的實際目的倉。', sourceIds: ['live'], facts: ['唯讀報價不等於已保存費用', '待審狀態沿用既有編輯限制']},
    {id: 'shipment', label: 'Shipment 與在途', subtitle: '草稿 · 出貨 · ETA · 收貨', status: 'current', parent: 'shipping', branch: '出貨與履約', description: 'Shipment 草稿、已出貨、在途與已收貨不是同一狀態；日期與 lineage 必須可追溯。', sourceIds: ['eta', 'live'], facts: ['缺 ETA 不當 0', '60 天顯示不改補貨公式']},
    {id: 'eta', label: '在途時間分段', subtitle: '≤18 · 19–30 · 31–45 · 46–60', status: 'confirmed', parent: 'shipping', branch: '出貨與履約', description: '四段互斥，不累計。逾期、超過 60 天與 ETA 未提供不能靜默丟棄；Total 與缺口範圍未因此改算法。', sourceIds: ['eta'], facts: ['顯示政策已答', '具體工程與其他列另行核對']},
    {id: 'data-contract', label: '權威、紀錄與快照', subtitle: '來源證據 · 世代 · 完整讀取', status: 'confirmed', parent: 'governance', branch: '平台與治理', description: '異動紀錄與快照分開保存；資料權威按倉型判定。模型的完整讀取、回滾證據與合成身分設計不等於 Live 已驗證。', sourceIds: ['live', 'scope'], facts: ['來源不明保留未知', '餘額不變不是零寫入證據']},
    {id: 'environments', label: 'Live／Sandbox／Local Server', subtitle: '共同基準 · 分離設定與資料', status: 'pending', parent: 'governance', branch: '平台與治理', description: '三份工作根目前不一致。先盤點依賴、保存未提交成果與備份，再整合共同基準；正式 credentials 與交易資料不直接帶入測試。', sourceIds: ['env'], facts: ['不整目錄覆蓋', '不以清理名義刪除稽核資料', '部署與環境驗收另記']},
    {id: 'server', label: 'Server 與資料層', subtitle: 'TypeScript · Node.js LTS · PostgreSQL', status: 'future', parent: 'governance', branch: '平台與治理', description: '工程建議以TypeScript／Node.js LTS打造主後端，資料庫採Supabase／PostgreSQL；Python保留作驗收工具。這兩天Claude優先完成本機工程，週一由工程師協助確認能否繼續，不是正式交付或移植完成。', sourceIds: ['env', 'scope'], facts: ['工程建議，不是已部署技術棧', '歷史 schema 草稿不是建置清單']},
    {id: 'brand', label: '品牌與作業體驗', subtitle: '一致元件 · 狀態 · 資訊層級', status: 'confirmed', parent: 'governance', branch: '平台與治理', description: '以專業作業效率為基礎，統一文字、色彩與互動品質。這個畫布是本機討論工具，不是正式系統 UI 全面改版。', sourceIds: ['design', 'canvas'], facts: ['鍵盤與窄螢幕可用', '錯誤、未知與保存狀態可辨識']}
  ];
  sources.blueprint = {label:'大全 01 · 公司、站點與倉庫',href:'../01-blueprint-and-responsibility.md#bp-overview',excerpt:'內容初稿；規則權威仍是 Owner 決策主節。'};
  sources.workflow = {label:'大全 02 · 業務閉環',href:'../02-business-rules-and-workflows.md#wf-loop',excerpt:'依規劃、下單、出貨、收貨與退貨整理；未設計的銜接仍是缺口。'};
  sources.contract = {label:'大全 03 · 資料契約',href:'../03-data-contracts-and-integrations.md#dc-concepts',excerpt:'業務概念、來源權威、讀取與寫入結果分層。'};
  sources.condition = {label:'22 §0.13 · condition 與來源資格',href:decision+'#r38-correction',excerpt:'同一主 SKU 分倉；condition 以可信 Listing 判定，不從名稱或字尾推測。'};
  sources.aiUpdate = {label:'主 MD §19.1 · AI Plan 分層更新',href:roadmap+'#ai-plan-update-20261216',excerpt:'保留歷史結果；單站、All 與 Send 分開驗證。更新結果仍以後續證據為準。'};
  sources.envUpdate = {label:'主 MD §19.3 · 三環境整合計畫',href:roadmap+'#env-d3-d5-20261216',excerpt:'D2 部分防護、D3 清單、D4 計畫及 D5 未執行隔離測試，不代表三環境已一致。'};
  nodes.push(
    {id:'supply-chain',label:'供應鏈',subtitle:'需求 · 工廠下單 · 出貨 · 收貨',status:'current',parent:'km',branch:'供應鏈',description:'需求、工廠供給、採購與出貨以來源關係銜接；閉環目標不等於每段已實作。',sourceIds:['workflow','live'],facts:['工廠下單與出貨狀態分開','保留跨流程來源關係']},
    {id:'owned-sites',label:'我們的銷售站點',subtitle:'公司 × 國家／規劃區域 × 站點',status:'pending',parent:'sites',branch:'站點與海外倉',description:'已有出處的站點列為對照草稿，不把歷史匯出當成今日 Live 主檔。',sourceIds:['sites','blueprint'],facts:['ResUS：US Amazon、US Walmart','ResTW：CA Amazon、EU Amazon','KM：US KM Walmart、US Shopify、US Target、US Target Plus','其他站點與完整公司對照待核對']},
    {id:'overseas-warehouses',label:'海外倉名單與服務範圍',subtitle:'公司庫存帳 · 一般倉 · Like New 倉',status:'pending',parent:'sites',branch:'站點與海外倉',description:'同一實體地點可以有不同公司的庫存帳。具名倉庫、啟用狀態及站點對應仍需依 Live DB 逐項核對，這裡不自行命名。',sourceIds:['warehouse','sites','blueprint'],facts:['一般倉與整新倉分開','實體共用不等於可合併庫存','沿用 Live DB 倉名，未進行遷移']},
    {id:'receiving',label:'收貨與入庫',subtitle:'在途 → 收貨 → 可用庫存',status:'pending',parent:'shipping',branch:'供應鏈',description:'收貨的完整狀態、差異、庫存入帳與上下游銜接仍是待補全的流程缺口，不能把預留解除當成完成收貨。',sourceIds:['workflow'],facts:['收貨流程待逐項訪談','不自動宣稱閉環完成']},
    {id:'factory-stock',label:'工廠庫存',subtitle:'ResTW 所有權 · 分公司使用',status:'confirmed',parent:'inventory',branch:'站點與海外倉',description:'工廠庫存歸 ResTW，可供各公司使用；跨公司使用與移動事實需分開保留。工廠只出 New。',sourceIds:['blueprint','warehouse'],facts:['不把本站配給當全工廠總庫存','跨公司結算是後續工作']}
  );
  nodes.find(n=>n.id==='sites').label='站點與海外倉';
  nodes.find(n=>n.id==='sites').subtitle='銷售站點 · 海外倉 · 履約關係';
  nodes.find(n=>n.id==='inventory').parent='sites';
  nodes.find(n=>n.id==='planning').parent='supply-chain';
  nodes.find(n=>n.id==='shipping').parent='supply-chain';
  nodes.find(n=>n.id==='governance').label='系統治理與規範';
  nodes.find(n=>n.id==='eta').description='四段互斥，不累計；不自動修改 Total 或缺口公式。逾期、超過 60 天與缺 ETA 的額外顯示仍是工程建議，未當成 Owner 已定政策。';
  nodes.find(n=>n.id==='ai-plan').facts.push('單站完成、All 結束與可送出是不同驗證層');
  ['condition','returns'].forEach(id=>nodes.find(n=>n.id===id).sourceIds.push('condition'));
  nodes.find(n=>n.id==='ai-plan').sourceIds.push('aiUpdate');
  nodes.find(n=>n.id==='environments').sourceIds.push('envUpdate');
  nodes.forEach(n=>{
    const sourceId=['organization','companies','kt','roles','sites','inventory','warehouse-account','condition','platform','self'].includes(n.id)?'blueprint':['planning','shipping','demand','gap','ai-plan','request-po','route','pricing','shipment','eta','returns'].includes(n.id)?'workflow':'contract';
    if(!n.sourceIds.includes(sourceId)) n.sourceIds.push(sourceId);
  });
  sources.ownerPolicy={label:'22 · Already decided／D-1／D-2／D-4／角色',href:decision+'#already-decided-not-asked-again',excerpt:'Owner 已定政策，不等於所有 Live 路徑已實作或驗收。'};
  sources.a3={label:'22 · A3 紀錄與快照',href:decision+'#wp1-a3',excerpt:'異動紀錄與匯入快照分開保存（Owner 已定）；差異處理與工廠倉數量來源仍待 Owner 決定。'};
  sources.allSend={label:'主 MD §20 · All／Send 分層',href:roadmap+'#all-send-update-20261216',excerpt:'All 到摘要終點不等於全站驗收；Send 恢復完成不等於已下 PO。發布狀態依後續發布證據更正。'};
  sources.release21={label:'主 MD §21 · 前一包發布與 3D 原型',href:roadmap+'#release-3d-update-20261216',excerpt:'29e9e380 已發布，四檔一致；3D 為未發布的本機原型，不是 Live 驗收。'};
  sources.cooRelease={label:'大全 02 · 最新 COO 審核發布',href:'../02-business-rules-and-workflows.md#wf-coo-release-20261216',excerpt:'最新前端 c1c630fd 已發布，三檔一致；未改 GS，Owner Live 操作驗收待，不代表配給時點定調已實作。'};
  sources.surplusTiming={label:'大全 02 §8.2 · 跨公司過剩定調 V1',href:'../02-business-rules-and-workflows.md#wf-surplus-resolution-20261216',excerpt:'設計定調、尚未實作：原公司 Ongoing 時點不變；跨公司剩餘本月預計完工最早 T2、下月預計完工最早 T3。現貨另循現貨規則；From 必須有逐月證據。'};
  const updates={
    roles:{facts:['主管角色開放前，營運長或管理員一層核准','正式 RBAC 不因角色概括授權特殊寫入；此界線不否定 Live 已發布的 Draft 子 SKU 分期軟取消'],sources:['ownerPolicy']},
    'request-po':{facts:['Owner 政策：Request 建立全有或全無','現況：Send 依 Series 分段寫入，可由原紀錄續完；不是跨 Series 單一交易','Send 完成不等於下 PO；Submit、核准與轉 PO 另做'],sources:['ownerPolicy','allSend','release21','cooRelease']},
    pricing:{facts:['Owner 政策：Shipping Plan 批次提交全有或全無','現況仍須區分送出後的輸出檢查失敗；不宣稱所有錯誤都能回滾'],sources:['ownerPolicy']},
    shipment:{facts:['出貨與計畫不符就拒絕，修正後重驗；沒有強行核准'],sources:['ownerPolicy']},
    'data-contract':{facts:[],sources:['ownerPolicy','a3']},
    platform:{facts:['報表未接通是未知，不是 0'],sources:['ownerPolicy']},
    'owned-sites':{facts:['履約方式逐列未取得，不從站名推測','KT 是否有銷售站點待 Owner 回答'],sources:['ownerPolicy']},
    'overseas-warehouses':{facts:[],sources:['condition']},
    'factory-stock':{facts:['Owner 已定：TW 工廠可供所有公司','現況：已發布分配仍 CN 共用、TW 只給 ResUS；已決定、待實作'],sources:['ownerPolicy','condition']},
    'ai-plan':{facts:['All 略過站點與待覆核項目不會自動跟進'],sources:['allSend']}
  };
  Object.entries(updates).forEach(([id,change])=>{const node=nodes.find(n=>n.id===id);node.facts.push(...change.facts);node.sourceIds=[...new Set([...node.sourceIds,...change.sources])];});
  nodes.find(n=>n.id==='factory-stock').sourceIds=nodes.find(n=>n.id==='factory-stock').sourceIds.filter(id=>id!=='warehouse');
  nodes.find(n=>n.id==='factory-stock').description='工廠不是海外倉；此處集中整理庫存權利，工廠供給與下單另見供應鏈。'+nodes.find(n=>n.id==='factory-stock').description;
  ['planning','gap','request-po','factory-stock'].forEach(id=>nodes.find(n=>n.id===id).sourceIds.push('surplusTiming'));
  nodes.find(n=>n.id==='request-po').facts.push('設計定調待實作：跨公司 Ongoing 剩餘本月完工最早 T2、下月完工最早 T3；不自動重跑或改單');
  nodes.find(n=>n.id==='factory-stock').facts.push('工廠現貨不套 Ongoing 延後、不重複抵用；逐月 From 來源呈報待實作');
  nodes.find(n=>n.id==='owned-sites').description+='逐列出處見主 MD §14.2 與 22 Already decided。';
  nodes.find(n=>n.id==='receiving').description='收貨紀錄、部分收貨與差異處理仍待補全；預留解除、在途減少或餘額變化都不能當成已完成收貨。';
  nodes.find(n=>n.id==='governance').status='current';
  const roots=['organization','sites','supply-chain','governance'];
  nodes.forEach(node=>{if(node.id==='km')return;let parent=node;while(parent&&!roots.includes(parent.id))parent=nodes.find(n=>n.id===parent.parent);if(parent)node.branch=parent.label;});
  Object.assign(sources, {
    workbook: {label:'流程架構 A1:E14 · 藍圖定位（D-U05）', href:decision+'#du-05', excerpt:'各項附分頁儲存格；這是 Owner 對 Live 的延伸說明，逐項待核對，並非新核准或發布證據。'},
    timing: {label:'22 · D-U07 跨公司過剩', href:decision+'#du-07', excerpt:'Owner 委託定調，尚未實作。原公司與跨公司剩餘分別計算最早抵用月。'},
    authorRead: {label:'22 · E1 權威完整讀取', href:decision+'#wp1-e1', excerpt:'已採用九欄位推導，真 DB 讀取證據尚未實作。'},
    rollback: {label:'22 · E2 回滾證據', href:decision+'#wp1-e2', excerpt:'已採用五項條件；未知不宣稱零寫入、不重送。'},
    identity: {label:'22 · E6 合成人員', href:decision+'#wp1-e6', excerpt:'離線模型只測角色與範圍，不測真實登入。'},
    etaOpen: {label:'22 · ETA-1／ETA-2', href:decision+'#eta-extra-rows', excerpt:'額外列與 Total 不隨四段顯示自動定案。'},
    release23: {label:'主 MD §23.1 · 前端發布證據', href:roadmap+'#release-37f6661f-20261216', excerpt:'12-16 當時：37f6661f 有 Pages 證據，7168d8ae 為未發布候選（歷史紀錄）。12-17 已整合為 68880d65、隨 3bfe4fe6 發布，見主 MD §25。Owner 新版操作驗收待。'}
  });
  sources.serverStack={label:'12-18 · Server技術建議與本機工程優先序',href:'../03-data-contracts-and-integrations.md#dc-backend-stack-20261218',excerpt:'工程建議TypeScript／Node.js LTS與Supabase／PostgreSQL；Owner指定Claude優先本機實作。週一為工程師協助確認，不是交付或正式移植驗收。'};
  const item = (sourceId, text) => ({text, sourceId});
  const stateLabels = {
    blueprint: 'Owner 藍圖說明／待與 Live 核對',
    observed: '已記錄的現況證據',
    limit: '目前界線',
    future: '未來方向'
  };
  const state = (kind, sourceId, text) => ({...item(sourceId, text), kind, label: stateLabels[kind]});
  const wb = (cells, text) => state('blueprint', 'workbook', `流程架構 ${cells}：${text}`);
  const observed = (sourceId, text) => state('observed', sourceId, text);
  const limit = (sourceId, text) => state('limit', sourceId, text);
  const future = (sourceId, text) => state('future', sourceId, text);
  const sections = (overview, decisions, state, questions) => ({overview, decisions, state, questions});
  const presentation = {
    km: sections('把銷售、補貨、採購、出貨與庫存串起來的營運系統。', [
      item('scope', '以正在使用的 Live 為基礎補全架構；不是另建一套規則。')
    ], [
      wb('B1', '目標是整合式企業 ERP 與知識庫，做到庫存準確、採購交期與航運週期相互銜接；核心穩定後才導入 AI Agent。先定整體架構，再以既有資料設計將來的 DB。'),
      limit('live', '架構圖不是 Live 介面，也不是完整閉環的驗收證明。')
    ], []),
    organization: sections('分開看「是誰的業務」和「哪個角色能操作」。', [
      item('roles', '同一職能角色適用現有三家公司；交易公司由站點、Plan、Shipment 等權威實體決定。'),
      item('kt', 'KT 是 KM 美國公司的台灣子公司，有獨立庫存，母子公司庫存不得合併。')
    ], [wb('B2、B14', '描述跨公司職能及業務歸屬；General 的公司站點、倉庫、組織角色、工廠／供應商與開帳財務是未來範圍。')], []),
    sites: sections('看每個銷售站點屬誰、在哪裡賣、由哪種倉庫履約。', [
      item('ownerPolicy', '依實際履約選庫存來源：Amazon／Walmart 平台倉用各自報表；海外倉自配送用系統 3PL。')
    ], [limit('sites', '站點、規劃區域、實際送達國與目的倉是不同欄位；歷史對照不等於今日 Live 全表。'),
      wb('B9', 'Site Inventory 可新增或編輯站點 SKU 與 Marketplace；實際寫入範圍與權限仍待核對。')
    ], [item('sites', '哪些未對照的站點、履約方式與目的倉可從同一批主檔核實？')]),
    inventory: sections('看貨在哪個倉、屬於哪家公司，還有多少可用。', [
      item('warehouse', '同一實體倉可共用，但庫存帳按公司分開；倉名暫依 Live DB，不改名、不拆併、不遷移。'),
      item('a3', '異動紀錄與匯入快照分開保存，二者不是同一種數量證據。')
    ], [wb('B8', '查詢工廠／海外倉庫存。'), limit('calculations', '可分配量怎麼算只在「海外倉供給配給」與「公司與工廠供給配給」維護；配給不等於倉庫總數或所有權。')],
    [item('a3', '差異怎麼處理？工廠倉的數量以哪個來源為準？')]),
    planning: sections('先算缺口，再做採購建議；真的送出要另走下單流程。', [
      item('ownerPolicy', 'Order Planning 的 READY 結果，缺 FC 的月份（含當月）按 0；不適用 BLOCKED、SKIPPED、庫存或無效來源。'),
      item('timing', '先保護原公司需求、預留與已配權利，再釋出真正的跨公司過剩；未知不當零。')
    ], [observed('ai', 'Calculate、AI Plan、Send 分別產生缺口、草稿與 Request，不是同一個完成狀態。'),
      wb('B5', '每日定時計算、每月 5 號定時產出 AI 下單建議都是未來方向，不能據此宣稱已排程。')
    ], []),
    shipping: sections('把站點要的貨配到路線、送審，再跟到出貨與收貨。', [
      item('ownerPolicy', 'Shipping Plan 批次提交全有或全無；出貨超核准量或 condition 不符時通知並拒絕，修正後再驗。')
    ], [wb('B4', 'Site Inventory → Shipping Route／草稿 → Shipping Plan 送審；退回時修正重送或取消，核准後才到 Shipment Draft。平台／倉庫 API 建單、標籤、自動產檔和 Email 屬未來整合。'),
      limit('workflow', '路線草稿、已核准計畫、實際出貨與收貨要各自核對。')
    ], [item('scope', '拼箱、借貨與異常補貨要如何納入出貨時效閉環？')]),
    governance: sections('整理共用規格、系統環境、資料權威和操作品質。', [
      item('design', '全系統須兼顧專業、品牌一致、互動與實用，統一文字、按鈕與色調。')
    ], [wb('B12:B14', '管理介面供管理員使用；學習中心涵蓋 SKU、供應鏈、公司；General 管理資訊與財務留作未來。'),
      limit('env', '三環境現況不一致；流程圖與資料分類不等於已同步或已遷移。')
    ], []),
    companies: sections('KM、ResUS、ResTW 共用操作職能，但每筆交易仍有自己的歸屬。', [
      item('roles', '操作人的僱用公司不是交易公司；同公司 Transfer 與跨公司交易依業務雙方的歸屬分開。')
    ], [limit('roles', '跨公司移轉時點、價格、發票與結算未決；不自動產生財務動作。')], []),
    kt: sections('KT 是 KM 美國公司在台灣的子公司，不只是服務部門。', [
      item('kt', 'KT 有自己的庫存，例如樣品；台灣工廠庫存仍屬 ResTW。')
    ], [limit('kt', 'KT 並未因此自動納入既有三公司授權；交易開帳只是可能需求。')],
    [item('sites', 'KT 有自己的銷售站點嗎？若有，是哪些站點？')]),
    roles: sections('決定誰能編輯、送審、核准或確認出貨。', [
      item('roles', '一人一職能角色、未開放預設拒絕、保留個別帳號與操作紀錄。'),
      item('ownerPolicy', '船務可 Confirm。營運採購主管開放前，營運長或管理員一層核准；正式 RBAC 不因此泛化授權自批、撤銷核准、取消已核准單據等特殊寫入。'),
      item('identity', 'E6：離線只用合成人員檢查角色與業務範圍，不接真實登入。')
    ], [observed('release23', 'Live 前端已發布 Draft 子 SKU 分期軟取消。這是特定草稿流程，與已核准單據能否取消是兩回事。'),
      observed('draftRelease', '12-17：同卡多選批次取消已隨 3bfe4fe6 發布前端；仍是 Draft 流程，不等於已核准單據可取消；GS 同步與 Live 操作驗收分開記錄。'),
      wb('E4:E5', '出貨偏營運與船務編修／提交，下單偏採購編修／提交；讀取、編輯、提交與核准不是同一權限。表格不取代船務 Confirm 的明確決策，也不改 RBAC。'),
      limit('identity', '正式登入與完整 RBAC 未以離線模型驗證。')
    ], []),
    eu: sections('EU 的規劃層級，不一定和賣貨或送達國家的層級相同。', [],
      [limit('sites', '曾出現 EU 整體規劃；法國試算不是分國規劃決策，也不能據此合併國別庫存。')],
      [item('sites', 'EU 維持單一規劃範圍，還是按國家規劃？')]),
    platform: sections('由 Amazon 或 Walmart 的平台倉負責出貨。', [
      item('ownerPolicy', '以各自的平台報表為準；未接通是未知，不當 0。KM／US／KM Walmart 的 0 平台庫存是指定例外，不擴到其他站。')
    ], [limit('calculations', '本頁只說明平台倉履約與資料權威；結餘與供需計算只在「出貨補貨計算」維護（原表 C4 原句已移到該節點）。')],
    [item('ownerPolicy', 'Walmart 平台報表接通前，有沒有可信的替代來源？')]),
    self: sections('由公司配給的海外倉庫存供應站點，自行履約。', [
      item('ownerPolicy', '實際由海外倉出貨的站點用系統 3PL；不能另造平台庫存池。KM US Target Plus 可用 KM US 海外 3PL，不擴至 ResUS 或其他國。')
    ], [limit('calculations', '本頁只說明海外倉自配送的供應來源；結餘與供需計算只在「出貨補貨計算」維護（原表 C4 原句已移到該節點）。')], []),
    'warehouse-account': sections('同一地址可以是多本分公司庫存帳。', [
      item('warehouse', '每個倉庫紀錄綁定一家公司；同地可保留不同顯示名稱，現在沿用 Live DB 倉名。')
    ], [limit('warehouse', '穩定 ID、主檔關係與遷移方式未定，不能按倉名或前綴猜所有權。')], []),
    condition: sections('同一個主 SKU，可以有 New 和 Like New，但兩種貨分開管理。', [
      item('condition', 'New 與 Like New 同主 SKU、分倉；以可信 Listing 判斷 condition，New 從一般倉、Like New 從整新倉，工廠只出 New。'),
      item('ownerPolicy', 'Like New 不納入規劃，不與 New 混用。')
    ], [limit('condition', '不能從 SKU 字尾或倉名推定 condition；有歷史情境不等於現行庫存列已完整對照。')], []),
    reservation: sections('已預留的貨，即使還在帳上，也不能拿來再分配一次。', [
      item('timing', '釋出跨公司過剩前，先保護有效預留及已分配權利；來源、日期或需求不完整時不自動釋出。')
    ], [limit('live', '庫存權利與日期是兩種證據；缺 ETA 不代表可用，也不是解除預留的理由。')], []),
    returns: sections('站點退回的貨走整新倉，再回有 Like New Listing 的站點銷售。', [
      item('condition', 'Like New 來源是站點退往海外整新倉，不是工廠；New 與 Like New 同主 SKU 但分倉。')
    ], [limit('workflow', '何時可售、整新完成、損耗與入帳尚未定案。')],
    [item('condition', '進行整新流程設計時，哪些事件才算整新完成、可售與入帳？')]),
    demand: sections('用銷售與預測估出每個站點、SKU 和週期要多少貨。', [
      item('ownerPolicy', '缺 FC 當 0 只適用有效的 Order Planning READY 結果，不推到其他庫存或規劃卡片。')
    ], [wb('C4:C5', 'Avg Sales 取過去 30 天的非活動日，按站點 SKU 排除已知活動日期；適用月份有 Target Rule % 時套用該月設定。'),
      limit('supportingDoc', '活動建立與監控在「活動建立、監控與 Review」維護（原表 B5:B6 原句已移到該節點）；本節點只看需求與預測。')
    ], [item('scope', '活動跨日、缺報表與真零如何區分？日均的分母與時區要以哪份 Live 證據核對？')]),
    gap: sections('在不同期限估出供給能不能覆蓋需求。', [
      item('eta', '在途顯示延伸到 60 天，不因此修改 18／30／45／90 天缺口視窗、Total 或補貨公式。'),
      item('timing', 'D-U07 固定用同批計算月份；跨公司剩餘的最早抵用月是規劃緩衝，不是 ETA。')
    ], [wb('C4', '缺口看 18／30／45／90 天，計入各視窗內到貨；在途顯示到 18／30／45／60 天是另一組視窗。'),
      wb('C5', '採購結餘：平台＝站點現貨＋站點在途＋海外倉已配＋海外在途＋工廠已配＋Ongoing 已配，扣當月日 FC × 剩餘天數、未來三月 FC 與同期活動。自配送同式，但不再加站點現貨及站點在途。'),
      limit('ai', '缺口結果須核對 run、cycle 與來源；blocked 不是可下單量，也不覆寫人工 Order Qty。')
    ], [item('scope', '各視窗邊界、結餘與正值缺口的符號，以及自配送去除重複供給，要怎麼用同批案例核對？')]),
    'ai-plan': sections('用已存的缺口結果產出可人工核對的草稿。', [], [
      observed('aiUpdate', '單站 DONE 要核對計數、來源及草稿讀回；All 到摘要終點不等於全站通過，也不是 Send。'),
      limit('allSend', '略過或待覆核項目不會自動跟進；未知寫入不能盲目重送。'),
      wb('B4:B5', '每日計算、AI 補貨路線建議與每月 5 日下單建議是未來安排，不是自動送審或已執行的排程。')
    ], []),
    'request-po': sections('建 Request 並核准後，才進到採購訂單與工廠收貨。', [
      item('ownerPolicy', 'Request Order 建立全有或全無；任何一條有錯，整張不建立。'),
    ], [observed('allSend', '現行 Send 依 Series 分段，可從原紀錄續完，不是跨 Series 單一交易；Send 完成也不是 PO 已下。'),
      observed('release23', '12-16 歷史紀錄：37f6661f 已有前端發布證據（含前一個子 SKU 分期軟取消的變更）；當時 7168d8ae 為未發布候選，不升級 Owner 驗收。'),
      observed('release25', '12-17 更正：7168d8ae 已整合為 68880d65、批次取消整合為 8ea7a351，隨 3bfe4fe6 發布 Git／Pages，已不是候選版本。新版 Live 操作驗收仍待 Owner。'),
      observed('draftRelease', 'Request Draft 審核發布內容（期間淨缺口、合併 PO 選項、標記取消）及各自「不是什麼」見大全 02 §8.4。'),
      observed('release26','之後正式前端再推進：§26 記錄 0ad6125d；§27 記錄 c7c2755a；之後最新已發布的 app 前端為 5c541d60（見下方）。前端發布不等於 GS 同步或 Live 業務驗收。'),
      observed('release27','12-17 晚（歷史）：正式前端 c7c2755a（含 11132fd2）已推 main、Pages 八檔一致；本包沒有 GS、bundle 或 policy 變更。不是 Live 業務驗收。'),
      observed('release28','12-17 最新：正式 app 前端 5c541d60（前一基準 c7c2755a）已推 main，Pages 執行成功，四個變更前端檔 raw bytes 一致；這是 Codex 本機發布紀錄，本頁未獨立重驗遠端。Factory PO 要等 GS 01_router／13_procurement_handlers 手動同步並更新既有 Web App，雲端部署未確認；不是 Live 業務驗收，Kitchen Mama ONE 簡報也不在此發布內。'),
      limit('du08','D-U08 合併 PO 選項（每張預設 SPLIT、可選 MERGED）：0ad6125d 輪 Owner 同步 GS 後回傳身分 VERIFIED，只證明前後端身分一致，不是 GS 全文比對；實際 MERGED 轉 PO 未做業務驗收。'),
      wb('B5', '規劃 → Send Request → Draft Submit／核准 → PO → Send PO；接收 PO 進工廠庫存，出貨依 FIFO 匹配 Shipment SKU 的 PO ID 是設計敘述，不是 Live 已接通。'),
      limit('calculations', '本流程只管 Request、審批、PO 與收貨把關；月份、配給、D-U07 與原表 C5 的差異只在「下單、整箱與跨月餘量」維護，跨公司剩餘見「跨公司剩餘供給與 From」。')
    ], []),
    route: sections('決定從哪個倉發貨、送去哪個站點或倉庫。', [], [
      wb('B4', '先做 Route 草稿再提交計畫。'),
      limit('calculations', '海外倉配給算法只在「海外倉供給配給」維護（原表 B4、C4 原句已移到該節點）；本流程只管草稿、提交與把關。'),
      limit('live', '草稿保存與影響供給的提交須分開核對；不能因讀取衝突放鬆來源版本檢查。')
    ], [item('sites', '配給不足的優先順序、0／缺 FC 與取整餘量，和既有 Live 行為是否一致？')]),
    pricing: sections('核對出貨計畫與承運費用，再送審。', [
      item('ownerPolicy', 'Shipping Plan 批次提交全有或全無；主管開放前，營運長或管理員一層核准。')
    ], [wb('B11', 'Rate Card 供 Shipping Draft／Shipment Draft 估算運費，與實際費用分開；海外倉庫內操作另有流程。'),
      limit('live', '唯讀初估不是已保存費用；不替使用者猜實際目的倉。送出後輸出檢查失敗也不能一律宣稱已回滾。')
    ], []),
    shipment: sections('確認真的出貨了哪些貨、何時到，以及收了多少。', [
      item('ownerPolicy', '船務可 Confirm；超核准量、來源與 Listing condition 不符時通知並拒絕，修正重驗，不可強行核准。'),
      item('eta', '在途按互斥四段呈現，最長 60 天；未知 ETA 不當 0。')
    ], [wb('B4、B7', 'Shipment Draft 先補箱號、Shipment／Reference ID、ETD、ETA、倉庫；可查追蹤、收貨與歷史。Carrier、平台或海外倉 API 即時更新是未來方向。'),
      limit('workflow', '草稿、已出貨、在途及收貨各需自己的證據。')
    ], []),
    eta: sections('把在途貨按預計到貨時間分組，一批只算一段。', [
      item('eta', '≤18、19–30、31–45、46–60 天四段互斥，不累計；延至 60 天不改缺口或 Total 算法。')
    ], [wb('C4', '工作簿列 18／30／45／60 天到貨顯示；已採用的互斥解讀以 D-U03 為準。'),
      limit('etaOpen', '逾期、超過 60 天及缺 ETA 不能當零；額外列的顯示方式及 Total 仍未定。')
    ], [item('etaOpen', '哪些額外列要顯示？Total 是否維持原範圍？')]),
    'data-contract': sections('一筆數字要能說清楚從哪來、讀全了沒有、是否真的寫入。', [
      item('a3', '異動紀錄和匯入的報表快照分開保存，不互相冒充數量權威。'),
      item('authorRead', 'E1：用來源、讀取狀態、環境、範圍、世代、比較視點、應讀／實讀頁數與錯誤數推導完整性；缺資料不算未提交。'),
      item('rollback', 'E2：具名種類、同交易同嘗試、可信伺服器來源、成功讀取、同環境都符合才算回滾；未知不宣稱零寫入、不重送。')
    ], [limit('contract', 'Master SKU／Regional SKU 主檔內容在「SKU 主檔與區域版本」維護（原表 B10 原句已移到該節點）；本節點只管來源權威、完整讀取與寫入證據。'),
      limit('contract', '真 DB 的完整讀取與回滾證據未驗；餘額不變不是零寫入證明。')
    ], [item('a3', '不同來源對不上時如何處理差異？')]),
    environments: sections('把 Live、Sandbox、Local Server 的程式基準和資料隔離分開核對。', [], [
      observed('envUpdate', '三份工作根尚不一致；D3 清單和 D4 計畫不是 D5 隔離驗證。'),
      limit('env', '正式憑證與交易資料不複製到測試，不鏡像覆蓋，也不刪除稽核資料。')
    ], []),
    server: sections('工程建議：TypeScript主後端、Node.js LTS、Supabase／PostgreSQL；Python保留作離線驗收工具。', [
      item('scope', '以既有 Live 為基準逐項補全，不把分析草稿當成新規則。')
    ], [wb('B1', '先完成整體架構，再參考現有 DB 設計未來 Supabase；避免重複欄位是方向，不是去重或建表授權。'),
      future('serverStack', '先延續GS／JavaScript純核心與對等測試，再加入strict型別、執行期驗證、交易及可替換adapter。這是工程建議，不是已採用的業務政策或已完成移植。'),
      observed('serverStack', '12-18 Owner調整：這兩天Claude先做三目錄、共同版本基準、DB與GS本機工程；不等整包RBAC定調。需要小範圍決策仍請Owner確認。'),
      limit('serverStack', '週一12/21是工程師協助確認能否繼續，不是正式交付。staging保留原值，不執行猜測去重；本機工具缺少要列阻擋，不把fake或靜態測試當真資料庫驗證。'),
      limit('envUpdate', '清冊和草稿不等於 DB 已建立；WP-1a／G-3 與真資料另有授權。')
    ], []),
    brand: sections('讓日常操作的文字、按鈕與狀態一致又好辨認。', [
      item('design', '全系統以專業、有品牌感、美觀、互動和實用為標準；統一文字、按鈕和色調。')
    ], [limit('design', '色碼、字型與元件庫未選；這個本機畫布不是正式 UI 改版。')], []),
    'supply-chain': sections('產品從哪來、由誰供應與運送：產品線、工廠、供應商與物流商。需求到收貨的流程放在「營運工作流、審批與任務」。', [
      item('scope', '用既有 Live 流程補全閉環，不用工作簿重寫既有規則。')
    ], [wb('B1、B4:B5', '依銷售與交期給週補貨／月採購建議，將出貨、下單與庫存串起來；自動建單、通知及緊急補貨屬未來方向。'),
      limit('workflow', '各環節有不同的業務證據，不能用上游成功替代下游驗收。')
    ], []),
    'owned-sites': sections('逐一核對每個站點的公司、地區與履約方式。', [
      item('ownerPolicy', 'US Target Plus 屬 KM，可共用 KM US 海外 3PL；沿用配給公式，不設固定比例或擴到其他公司、國家。')
    ], [limit('sites', '12-17 主檔核對之前的歷史對照（已由上方 12-17 快照補充）：ResUS 有 US Amazon、US Walmart；ResTW 有 CA Amazon、EU Amazon；KM 有 US KM Walmart、US Shopify、US Target、US Target Plus。不是完整 Live 名單。')],
    [item('sites', '哪些尚未核對的站點仍有效，實際履約與倉庫是哪一個？')]),
    'overseas-warehouses': sections('查海外倉能服務哪些公司與站點，並分清一般倉與整新倉。', [
      item('warehouse', '同地各公司分帳；現用倉名以 Live DB 為準，不變更主檔。'),
      item('condition', 'New 走一般倉，Like New 走整新倉。')
    ], [limit('sites', '具名倉庫、啟用狀態及站點資格待逐項核對，不從編碼或站名推測。')], []),
    receiving: sections('核對實收的貨，保留短收或分批收貨，再確認何時入庫。', [], [
      wb('B7', 'Shipment 可記接收量，自動回填要等平台／海外倉 API。'),
      limit('purchasePlaybook', '工廠端 PO Receive（原表 B5、C5：增加工廠庫存，已收部分不再列 Ongoing）在「PO、生產與工廠收貨」維護；本節點只看 Shipment 到目的倉的實收、短收與入帳。'),
      limit('workflow', '收貨紀錄、部分收貨與差異流程仍需補全；預留解除、在途下降或餘額變化都不能單獨證明已收貨。')
    ], [item('workflow', '部分收貨、短少、更正或重送時，應保留哪些入帳與來源證據？')]),
    'factory-stock': sections('工廠現貨是已入庫的貨，與未完工的 PO 分開。', [
      item('ownerPolicy', 'CN、TW 工廠庫存屬 ResTW 且可供各公司使用；保留需求與所有公司，不等於已結算。'),
      item('condition', '工廠只出 New。'),
      item('timing', '可信完工入帳的現貨走現貨規則，不套 Ongoing 延後或重複算；跨公司 From 要有逐月來源與數量證據。')
    ], [observed('ownerPolicy', '【靜態 pin 證據，不是今日 Live 重驗】已記錄部署的分配仍是 CN 共用、TW 只給 ResUS；TW 供各公司是已定但未實作。D-U07 的跨公司時點也尚未實作。'),
      wb('B8', '工廠庫存供查詢及站點配給。'),
      limit('calculations', '公司間 FC 比例的可配量計算只在「公司與工廠供給配給」維護（原表 B8:C8 原句已移到該節點）。')
    ], [item('a3', '工廠倉數量來源還需哪份可信紀錄確認？')])
  };
  // Seven reading principles share the original IDs and notes; they are not seven independent systems.
  const domainIds = ['organization','rules','governance','workflows','sites','supply-chain','intelligence'];
  Object.assign(sources, {
    workingName:{label:'Owner 2026-12-17 · 暫用名稱',href:'../01-blueprint-and-responsibility.md#bp-working-name',excerpt:'暫用 Kitchen Mama ONE，可再更改；不改 repo、API、資料表、節點 ID 或筆記格式。'},
    visionDoc:{label:'大全 01 · 核心願景',href:'../01-blueprint-and-responsibility.md#bp-enterprise-vision',excerpt:'企業藍圖、作業指南、資源中心、任務與 AI 協作的共同入口；不是全部已實作。'},
    coverageDoc:{label:'大全 01 · 流程架構完整索引',href:'../01-blueprint-and-responsibility.md#bp-source-coverage',excerpt:'44 個非空格均有去向；D 欄只有規範表頭，不虛構正文。'},
    liveNetwork:{label:'大全 01 · 12-17 主檔核對',href:'../01-blueprint-and-responsibility.md#bp-live-network-20261217',excerpt:'既有唯讀核對記錄；站點存在不等於 Listing 啟用、倉庫服務映射或即時數量已驗證。'},
    calculations:{label:'大全 02 · 計算規則索引',href:'../02-business-rules-and-workflows.md#wf-blueprint-calculations',excerpt:'原表計算敘述、已定政策與實作差異分開；不是另一套公式。'},
    shipmentPlaybook:{label:'大全 02 · 出貨補貨完整路徑',href:'../02-business-rules-and-workflows.md#wf-shipment-playbook',excerpt:'庫存／銷售／預測 → 建議 → 配置 → Plan → Shipment → 追蹤與收貨。'},
    purchasePlaybook:{label:'大全 02 · 下單與工廠收貨',href:'../02-business-rules-and-workflows.md#wf-purchase-playbook',excerpt:'需求與缺口 → Request → 審批 → PO → 生產／完工 → 工廠收貨；各步單獨有證據。'},
    followupDoc:{label:'大全 02 · 每日每週每月節奏',href:'../02-business-rules-and-workflows.md#wf-shipment-followup',excerpt:'每日追蹤、每週建議、每月 5 日建議草稿是藍圖；非已啟動排程。'},
    supportingDoc:{label:'大全 02 · 活動／主檔／物流／訓練',href:'../02-business-rules-and-workflows.md#wf-supporting-playbook',excerpt:'流程架構 B6、B8:B14 的用途與後續銜接。'},
    taskDoc:{label:'大全 02 · 任務與 Agent 交接',href:'../02-business-rules-and-workflows.md#wf-task-collaboration',excerpt:'問題 → 負責人 → 審批 → 受控執行 → 成果核對；任務完成不是業務完成。'},
    profitDoc:{label:'大全 02 · SKU 站點成本獲利',href:'../02-business-rules-and-workflows.md#wf-sku-profitability',excerpt:'常態與活動後分開，預估與實際分開；成本、匯率與分攤仍須確認。'},
    roleMap:{label:'大全 02 · 原表角色索引',href:'../02-business-rules-and-workflows.md#wf-blueprint-role-map',excerpt:'原表 E 欄完整保留；不是已部署的 RBAC 或例外寫入授權。'},
    ownerVision:{label:'22 · D-U09 All-in-One 與 AI',href:decision+'#du-09',excerpt:'Owner 提出企業內部 Agent、ERP、知識與任務方向；執行仍受權限與審批約束。'},
    ownerProfit:{label:'22 · D-U11 SKU 成本與獲利',href:decision+'#du-11',excerpt:'常態與促銷後成本／獲利監控是已提出的未來需求，不是已接通報表。'},
    visualDoc:{label:'大全 03 · 2D／2.5D／3D',href:'../03-data-contracts-and-integrations.md#dc-visual-experience',excerpt:'3D 用於探索，地圖用於站點監控，表格用於精確審核；同一套資料與規則。'},
    draftRelease:{label:'大全 02 · 3bfe4fe6 發布分層',href:'../02-business-rules-and-workflows.md#wf-request-draft-review-20261217',excerpt:'批次取消與審核前端已有發布記錄；GS 同步、PO 合併與 Live 操作驗收仍須分開。'},
    release25:{label:'主 MD §25 · Request Draft 發布分層',href:roadmap+'#release-request-draft-20261217',excerpt:'68880d65（原 7168d8ae）與 8ea7a351（原 772a7954，批次取消）整合後隨 3bfe4fe6 推上 Git／Pages；當輪 GS 未部署，Live 操作驗收另記。'},
    release26:{label:'主 MD §26 · 正式前端 0ad6125d',href:roadmap+'#one-prep-0ad6125d-20261217',excerpt:'正式前端推進到 0ad6125d、Pages 一致；GS 由 Owner 部署並核對身分。不是新功能的 Live 業務驗收。'},
    release27:{label:'主 MD §27 · 正式前端 c7c2755a',href:roadmap+'#release-c7c2755a-20261217',excerpt:'c7c2755a（含 11132fd2）推上 Git／Pages，八檔 raw bytes 一致；無 GS／bundle／policy 變更；不是 Live 業務驗收。'},
    du10:{label:'22 · D-U10 七大項是閱讀分類',href:decision+'#du-10',excerpt:'七大核心原則是閱讀與索引分類，不代表系統只能有七個模組；標題可調整。'},
    du12:{label:'22 · D-U12 全球／站點監控入口',href:decision+'#du-12',excerpt:'Owner 直接要求站點導向的全球監控；2.5D／3D／2D 分工是工程方案，仍為未來體驗藍圖。'},
    du08:{label:'22 · D-U08 T1 與 T2/T3 合併 PO 選項',href:decision+'#du-08',excerpt:'每張預設 SPLIT、可選 MERGED；前後端身分 VERIFIED 不是 GS 全文比對，MERGED 轉 PO 仍未業務驗收。'},
    release28:{label:'主 MD · 正式 app 前端 5c541d60',href:roadmap+'#release-5c541d60-20261217',excerpt:'Codex 本機發布紀錄：5c541d60（前一基準 c7c2755a）推上 main、Pages 成功、四個前端檔 raw bytes 一致；Factory PO 待手動同步 GS 01／13 並更新既有 Web App；不是 Live 業務驗收。'}
  });
  const newNode = (id,label,parent,overview,stateEntries,decisions=[],status='future') => {
    nodes.push({id,label,parent,subtitle:overview,status,branch:'',description:overview,sourceIds:[],facts:[]});
    presentation[id]=sections(overview,decisions,stateEntries,[]);
  };
  newNode('rules','商業規則與供應鏈計算','km','統一收納需求、庫存、配給與月份算法。',[limit('calculations','公式只維護一處；藍圖原文、已定政策與引擎差異保留。')],[], 'current');
  newNode('workflows','營運工作流、審批與任務','km','從工作起點走到核對成果，每個交接都有證據。',[limit('workflow','主要 Workflow 放在此分類；計算與權限透過關聯回到各自唯一來源。'),limit('visionDoc','2D 八段流程只畫到「收貨與可用庫存」，畫布再以「閉環目標」虛線回到需求；大全 01 §8.1 主線另有審批、銷售／廣告／獲利與下一輪建議，尚未畫進流程線。')],[], 'current');
  newNode('intelligence','營運洞察、風險預警與 AI 協作','km','把站點狀況、成本、異常與下一步交給人快速審核。',[future('visionDoc','監控、報告與 Agent 引用同一套業務資料；不以 3D 動畫冒充即時狀態。')],[item('ownerVision','方向是企業內部 AI Agent 與 ERP 的共同入口；具體能力依流程分段實作。')]);
  newNode('brand-culture','品牌文化與共同原則','organization','說清楚 Kitchen Mama 的品牌文化與工作方式。',[future('supportingDoc','公司介紹、品牌文化與訓練連到知識中心；正式文化原文待 Owner 提供，不代寫價值觀。')]);
  newNode('training','訓練、SOP 與資源中心','organization','讓同事從產品認識找到對應的標準作業。',[wb('A13:B13、E13','Training 涵蓋 SKU、供應鏈與公司；保留原表角色索引，逐步補 SOP 與資源連結。')]);
  newNode('administration','管理與制度維護','governance','維護組織、角色與主檔制度，不繞過業務保護。',[wb('A12:B12、E12','Administration 是管理員管理入口；最高權限不等於可繞過數量、來源或未知結果。'),wb('A14:B14、E14','General 包含公司站倉、組織角色、工廠供應商與未來財務；細項仍須定調。')]);
  newNode('shipping-calculations','出貨補貨計算','rules','區分銷售驅動、預測驅動及不同履約情境。',[wb('C4','出貨建議按銷售、FC、交期及可用供給計算；四種情境的完整原文與差異見計算索引。'),limit('calculations','不把藍圖摘要直接套成新公式；缺來源、日期或站點映射時保留未知。'),wb('C4','（原列於「平台倉履約」）平台的兩種結餘都從站點庫存加海外倉已配量與合格 Shipment 在途；Sales Driven 扣日均銷售 × 天數及活動 FC，Forecast Driven 則扣日 FC × 天數及活動 FC。'),wb('C4','（原列於「海外倉自配送」）自配送兩式都以已分配的站點庫存加合格 Shipment 在途；Sales Driven 扣日均銷售 × 天數及活動 FC，Forecast Driven 扣日 FC × 天數及活動 FC，不再加一份海外倉庫存。')]);
  newNode('order-calculations','下單、整箱與跨月餘量','rules','需求扣合格供給，區分新製、整箱及後期餘量。',[wb('C5','下單、FIFO、供給配給與完工月份的原文留在計算索引；與 D-U07 不一致處列為差異。'),limit('timing','月份定調以 D-U07 為準；前端摘要不是引擎已實作的證據。'),wb('C5','（原列於「Request 與採購」）未改未收按原單配給；改量未收先依公司配給，再按公司內 FC 比例分到站點。部分接收時，未收仍為 Ongoing；已收移出 Ongoing、進 Factory Stock。原文把原公司本月完工列 T2、下月完工列 T3，和 D-U07 的原公司下月 T2 不同。保留差異，不覆蓋 D-U07。'),limit('timing','Owner 未明確修訂前，以 D-U07 為準：下月完工，原公司 T2、跨公司剩餘 T3。定調未改引擎，不重問已定規則。')],[item('timing','D-U07：M＝同批計算月，C＝可信預計完工月。原公司最早 max(M+2, C+1)；跨公司剩餘最早 max(M+2, C+2)。本月完工兩者 T2；下月完工原公司 T2、跨公司 T3。')]);
  newNode('surplus-allocation','跨公司剩餘供給與 From','rules','先保護來源公司，再談其他站點可用的剩餘。',[limit('timing','跨公司月份與逐月 From 尚待引擎實作；共用實體倉不等於共用庫存帳。')],[item('timing','原公司 max(M+2,C+1)，跨公司剩餘 max(M+2,C+2)；可信工廠現貨另走現貨規則。')]);
  newNode('approvals','審核、權限與例外處理','workflows','誰提出、誰核准、哪些情況必須停下來。',[wb('E4:E5','原表的營運、主管與船務角色完整引用；不取代既有船務 Confirm、主管未開放時的一層核准政策。'),limit('roleMap','角色索引不是已實作的 RBAC；Submit、Approve、Confirm、Send 各自有前置條件。')]);
  newNode('tasks','任務與跨部門交接','workflows','把問題、負責人、期限與核對結果接成可追蹤任務。',[future('taskDoc','問題／指令 → 來源與範圍 → 負責人／期限 → 審批 → 執行 → 成果核對；任務完成不自動改庫存。')],[item('ownerVision','Owner 已提出員工派任務與 Agent 協作需求；尚未建立正式任務引擎。')]);
  newNode('campaign','活動建立、監控與 Review','workflows','活動計畫、活動後分析與常態績效分開看。',[wb('A6:B6、E6','Campaign 建立與監控，後續接站點資料做 Review；角色與常態／活動結果保留來源。'),wb('B5:B6','（原列於「需求與預測」）查詢或維護一般與活動 FC，新增／監控 Campaign；站點 API 與活動成效分析是後續方向。')],[], 'pending');
  newNode('followup','出貨追蹤與營運節奏','shipping','每日追蹤貨況，按週與每月節點提出建議。',[wb('A7:B7、E7','追蹤位置、ETA、實收、歷史與文件；收貨回填仍依 API 與可信紀錄。'),future('followupDoc','每日報告、每週補貨建議、每月 5 日採購建議是藍圖，不宣稱正式排程已啟用。')]);
  newNode('site-operations','站點日常營運','owned-sites','按站點串起上架、補貨、廣告、維護與分析。',[wb('A9:B9、E9','Site Inventory 可維護站點 SKU 與 Marketplace；主檔編輯不等於庫存調整。'),future('visionDoc','站點卡連到每日營運、貨運與銷售狀況；實際資料連接與健康指標待設計。'),future('du12','站點日報、上架與維護入口屬 D-U12 全球／站點監控的未來藍圖；版型與套件未經 Owner 核准。')]);
  newNode('sku-management','SKU 主檔與區域版本','supply-chain','分清主 SKU、各站 Listing 與地區版本。',[wb('A10:B10、E10','Master SKU 與 Regional SKU 分開維護，角色索引保留；condition 不靠字尾猜。'),wb('B10','（原列於「權威、紀錄與快照」）Master SKU 與各國各站點的 Regional SKU 資料分開看；不是認定現有重複欄位可合併。'),limit('liveNetwork','12-17 唯讀核對只讀站點、站點 SKU 與倉庫主檔的識別欄；Master／Regional SKU 主檔的維護畫面與寫入路徑沒有現況證據，故標待核對，不代表功能不存在。')],[], 'pending');
  newNode('product-lines','產品線布局','supply-chain','把產品、SKU 與供應網絡的關係整理清楚。',[future('visionDoc','沿用已知主檔，逐步補產品線與工廠／供應商關係；未取得的歸屬不猜。')]);
  newNode('suppliers','工廠與供應商網絡','supply-chain','分開供應商、實體工廠與庫存所有公司。',[wb('B14','General 包含工廠／供應商；公司、資格與供應關係仍須逐項核對。'),limit('warehouse','工廠不是海外倉；共用出貨來源不代表庫存權利合併。')]);
  newNode('logistics-partners','物流商與倉內服務','supply-chain','把運輸服務、倉內服務與報價版本連回單據。',[wb('A11:B11、E11','維護 Carrier、運輸方式與倉內服務；Draft 的預估與實際費用分開，不混成已結算成本。')],[], 'pending');
  newNode('production','PO、生產與工廠收貨','supply-chain','由已核准採購追到完工與實際入帳。',[wb('B5','PO 完工與 Receive 增加工廠庫存；已收部分不再列 Ongoing，實收不能只憑餘額變化推定。'),limit('purchasePlaybook','有 PO、預計完工與已收貨是不同證據；不自動替使用者核准或收貨。')],[], 'pending');
  newNode('profitability','SKU 站點成本與獲利','intelligence','分清常態、活動後、預估與實際的成本獲利。',[future('profitDoc','按公司、站點、SKU、condition、期間與幣別比較；成本來源、匯率、分攤與利潤扣項仍待定調。')],[item('ownerProfit','新增各站點 SKU 的常態與促銷活動後成本獲利監控。方向已明述，報表未接通。')]);
  newNode('global-monitor','全球站點監控與每日報告','intelligence','由全球站點入口看到貨運、銷售與待辦。',[future('visualDoc','全球地圖／2.5D 作監控入口，3D 作架構探索，2D 表格作精確審核；不是目前 3D 已接 Live。'),future('du12','D-U12：地理位置、航線、日報與健康狀態都要有來源、時點與範圍；未取得座標不偽造位置，模型動畫不是即時追蹤。本輪沒有新監控頁。')],[item('du12','Owner 直接要求以站點導向的全球地圖看每日報告，再往下看庫存、貨運、銷售、廣告、補貨預警與營運任務；方向明述，仍是未來藍圖。')]);
  newNode('risk-monitor','交期風險與異常升級','intelligence','從需求日回推每段必要時點，缺證據就指出風險。',[future('followupDoc','連接入倉、清關、航運、完工與最晚下單時點；門檻、通知與緊急權限待確認，不自動寄信或建急單。')]);
  newNode('ai-agent','企業 AI Agent','intelligence','先查權威資料與規則，再提出計畫與受控動作。',[future('taskDoc','找資料 → 解釋 → 建議或草稿 → 必要審批 → 既有命令 → 收據核對；不知道就說未知。'),wb('B1','核心穩定後才導入 AI Agent；先完成整體架構、規則與資料，再受控擴充 Agent。'),wb('B4','Agent 導入後，利用各站點／SKU 的歷史銷售推估未來 90 天出貨需求；這是後續預測能力的未來方向，不替換現在的 FC、不代表已選定模型或保證準確，也不自動放行出貨。')],[item('ownerVision','系統可呼叫 Agent 協助做事、找內容；不因此跳過公司範圍、權限、審批或讀回。')]);
  newNode('source-coverage','流程架構完整來源索引','governance','逐列看原表已整理到哪個分支與 MD。',[limit('coverageDoc','44 個非空格全數對應；D 欄只有 D3 表頭，沒有規範正文。索引完整不代表 Live 完整實作。')],[], 'current');
  const change = (id,fields) => Object.assign(nodes.find(n=>n.id===id),fields);
  change('km',{label:'Kitchen Mama ONE',subtitle:'企業營運、知識與 AI 的共同入口'});
  presentation.km.overview='連接人、知識、資料與工作流的 Kitchen Mama ONE；目前為可調整的工作名稱。';
  presentation.km.decisions.push(item('workingName','Owner 暫時採用 Kitchen Mama ONE 作代稱，可以再改；不是永久定名或商標結論。'));
  presentation.km.decisions.push(item('du10','七大項是閱讀分類，不代表系統只能有七個模組、服務或資料庫；標題與分支可再調整。'));
  change('organization',{label:'品牌文化、公司組織與責任'});
  change('governance',{label:'系統、資料與統一視覺準則'});
  change('sites',{label:'全球站點、海外倉與市場營運'});
  change('supply-chain',{label:'產品線、工廠與供應網絡',subtitle:'產品線 · 工廠 · 供應商 · 物流商'});
  change('planning',{label:'需求與缺口計算',subtitle:'需求 · 缺口 · 月份'});
  change('planning',{parent:'rules'}); change('eta',{parent:'rules'});
  ['shipping','ai-plan','request-po'].forEach(id=>change(id,{parent:'workflows'}));
  change('factory-stock',{parent:'supply-chain'});change('receiving',{parent:'shipping'});
  const coverage = [
    {cells:['A1','B1'],nodes:['km','ai-agent'],summary:'企業定位、閉環與 Agent／DB 方向'},
    {cells:['A2','B2'],nodes:['organization','roles'],summary:'單一職能角色與公司歸屬'},
    {cells:['B3','C3','D3','E3'],nodes:['source-coverage'],summary:'Workflow／Logic／規範／角色的表頭結構'},
    {cells:['A4','B4','C4','E4'],nodes:['shipping','shipping-calculations','approvals'],summary:'出貨、四種補貨情境、計算與角色'},
    {cells:['A5','B5','C5','E5'],nodes:['request-po','production','order-calculations','receiving'],summary:'下單、PO、收貨、FIFO、配給與月份'},
    {cells:['A6','B6','E6'],nodes:['campaign'],summary:'活動建立、監控與 Review'},
    {cells:['A7','B7','E7'],nodes:['followup','shipment'],summary:'Tracking、ETA、實收、歷史與文件'},
    {cells:['A8','B8','C8','E8'],nodes:['factory-stock','overseas-warehouses','surplus-allocation'],summary:'工廠與海外庫存、比例與供給權利'},
    {cells:['A9','B9','E9'],nodes:['site-operations'],summary:'Site Inventory 與 Marketplace 維護'},
    {cells:['A10','B10','E10'],nodes:['sku-management','profitability'],summary:'SKU 主檔、區域版本與成本擴充'},
    {cells:['A11','B11','E11'],nodes:['logistics-partners','pricing'],summary:'報價、倉內服務、預估與實際'},
    {cells:['A12','B12','E12'],nodes:['administration'],summary:'Administration'},
    {cells:['A13','B13','E13'],nodes:['training'],summary:'Training 與公司／產品／供應鏈知識'},
    {cells:['A14','B14','E14'],nodes:['administration','suppliers'],summary:'General、公司站倉、組織、供應商與未來財務'}
  ];
  presentation['source-coverage'].state.push(...coverage.map(row=>wb(row.cells.join('、'),row.summary)));
  [
    ['platform-sales','平台履約 × 銷售驅動','站點庫存＋本站獲配海外倉＋合格在途；對照未來各期間平均日銷需求＋活動 FC。'],
    ['platform-forecast','平台履約 × 預測驅動','供給同平台履約；需求按各月份日 FC／Target＋活動 FC。','工程解讀（大全 02 §9.2，不是原表原文）：跨月份不用同一日 FC／Target 乘整段 90 天。'],
    ['self-sales','自配送 × 銷售驅動','本站獲配庫存＋合格在途，對照平均日銷＋活動 FC；不再加一份平台倉或整個海外倉。'],
    ['self-forecast','自配送 × 預測驅動','本站獲配庫存＋合格在途，對照各月份日 FC／Target＋活動 FC；來源資格與期間必須匹配。']
  ].forEach(([id,label,text,note])=>newNode(id,label,'shipping-calculations','先辨識履約方式與需求模式，再比較供需。',[wb('C4',text),state('blueprint','calculations','平均日銷取過去 30 天非活動日，排除已知活動日期。'),limit('calculations','工程界線（大全 02 §9.2，不是原表原文）：活動銷量不重複計入；資料或可用天數不足時依權威規則核對，不自行補零。'),...(note?[limit('calculations',note)]:[])],[], 'pending'));
  newNode('overseas-allocation','海外倉供給配給','rules','只分配合格、未被占用的供給。',[state('blueprint','calculations','先以日 FC 滿足 18 天最低需求；不足按站點優先權逐日配，足夠再依 FC 比例。總量不超過 100%，整數捨去，不強制分光尾數。'),limit('calculations','同分優先權、零分母與來源不完整的邊界仍依權威規則核對，不另造平均分配。'),wb('B4、C4','（原列於「配置與路線」）先做 Route 草稿再提交計畫。海外倉按日 FC 先滿足 18 天最低需求；不夠依站點優先權逐日配，足夠後按 FC 比例配，取整捨去、合計不超過 100%；有月 Target Rule % 時套當月。')],[], 'pending');
  newNode('factory-allocation','公司與工廠供給配給','rules','公司層與站點層各自有分母，現貨與 PO 分開。',[wb('B5、C8','按公司間 FC、公司內站點 FC 分層分配；總比例不超過 100%，整數捨去。工廠現貨與未收 PO 分開，已收量不得再算 Ongoing。'),limit('ownerPolicy','TW 供所有公司是既定方向，但既有部署限制與實作差異仍保留。'),wb('B8:C8','（原列於「倉庫與庫存」）查詢工廠／海外倉庫存；可分配量按 FC 分配到站點，工廠庫存先看公司間 FC 比例。配給不等於倉庫總數或所有權。'),wb('B8:C8','（原列於「工廠庫存」）工廠庫存供查詢及站點配給；藍圖按公司間 FC 比例計算可配量。')],[], 'pending');
  newNode('order-platform','平台履約下單','order-calculations','先列規劃期間與可抵用供給，再提出仍缺的量。',[wb('C5','需求是本月日 FC × 剩餘天數＋未來三個月 FC＋對應活動；供給含站點庫存／在途、獲配海外倉／其在途、獲配工廠現貨與 Ongoing。'),limit('calculations','每項供給須符合時點與權利；在途總量不能直接全扣，缺口不能把已抵用庫存扣第二次。')],[], 'pending');
  newNode('order-self','自配送下單','order-calculations','同一需求期間，不虛構另一份平台庫存。',[wb('C5','需求同平台下單；供給為獲配海外倉／其在途、獲配工廠現貨與 Ongoing，不再加平台倉。'),limit('purchasePlaybook','工程呈報建議（大全 02 §9.4，不是原表原文）：MOQ／整箱及前期新製餘量造成的差異，在月份缺口明細交代；不另起一套計算。')],[], 'pending');
  const details = (id,sourceId,texts) => presentation[id].state.push(...texts.map(text=>state('blueprint',sourceId,text)));
  details('shipping','shipmentPlaybook',[
    '1 · Site Inventory → 缺口／Route 建議 → Draft Plan：來源、可用時間、庫存權利都合格，建議才可供審核。',
    '2 · 編輯／審查 Route → Submit Route → Shipping Plan：保留來源倉、目的站點、SKU、數量與批次；拼箱不混公司帳。',
    '3 · Shipping Plan Review 編輯 Carrier／Note／SKU → Submit：保留批次檢查；通知本身不是核准。',
    '4 · 核准或退回：依既定角色；退回後修正重送或取消，不繞過拒絕。',
    '5 · 核准後建立 Shipment Draft：要有正式 Plan 關聯與完成收據，不只看 UI 卡片。',
    '6A · API 已接通且核准時，才自動建外部 Shipment 或回填箱號、IDs、ETD／ETA、目的倉；不假設所有平台都有 API。',
    '6B · 無 API 時由使用者在外部建單，再回填箱號、Reference、ETD／ETA、目的倉並 Save；驗證規則與 API 路徑一致。',
    '7 · ready to ship → Confirm：來源、數量與角色均需檢查；未知先對帳，不重扣庫存或重送。',
    '8 · 產 Shipment／Carrier 文件，標籤按串接能力處理；Confirm、文件與寄送各有結果。',
    '9 · 依核准流程交付工廠／Carrier，更新 Overview／Tracking；Email／Chat 自動化尚需收件人與失敗恢復設計。'
  ]);
  details('request-po','purchasePlaybook',[
    '1 · 維護 Regular／Special Event → Calculate：同批需求、供給與時點完整，不等於 Request 已建立。',
    '2 · AI Plan → Order Draft Plan → 人工編輯／審核 → Send Request：保護人工數量，未知與中斷先核對。',
    '3 · Request Draft → Submit → 核准／退回：退回後修正或取消；通知不是核准，Excel 職稱不自動開權限。',
    '4 · 進 PO Workspace：預設分 T1／T2T3；D-U08 可逐張選擇合併表頭，仍保留公司、分期與日期。',
    '5 · 補 Factory PO ID 與時點 → Send PO／文件 → 交付工廠 → Overview：核准、建 PO、正式下 PO、文件與寄信分開核對。',
    '6 · 完工後依實際 Receive PO 入 Factory Stock：部分已收與未收分離；預計日期不是已完工。',
    '7 · Shipment SKU 連回 PO 來源的 FIFO 藍圖：排序基準、部分收／出與舊單缺資料逐項核對，不從 PO 字串猜 FIFO。'
  ]);
  details('order-calculations','calculations',[
    '未改量、未收貨的 PO，按原訂單公司／站點分配；改量未收貨時先公司配額，再公司內 FC。',
    '部分收貨後，未收餘量留在 Ongoing，已收量入工廠現貨；不把兩者重複抵用。',
    '原表 C4／C5 以供給減需求描述餘缺；正餘量不是缺口。呈報期間、需求、可抵供給、仍缺量，符號與保存契約不靠畫面暗改。'
  ]);
  details('roles','roleMap',[
    'E4 · 出貨：營運專員／船務／營運採購主管 Edit／Submit；其餘列出的職能 Read；管理員另有匯入等管理用途。',
    'E5 · 下單：營運採購主管／採購 Edit／Submit；PM Add／Edit；其餘列出職能 Read；不改已定誰可以核准。',
    'E6 · 營運專員／船務／營運採購主管可 Add Campaign；未明列 Edit 不自行補授權。',
    'E7／E8 · 船務／營運採購主管 Edit Tracking 與倉儲；不跳過受控異動或對帳。',
    'E9 · 營運專員／船務／營運採購主管 Edit／Add 站點主檔，另列管理員；不擴到未列職能。',
    'E10／E11 · PM Add／Edit SKU；船務／營運採購主管 Add／Edit 報價；其餘按原表 Read。',
    'E12／E13 · Administration 僅管理員；Training 由營運採購主管 Add／Edit，其餘列出職能 Read。',
    'E14 · 營運採購主管／財務／CEO／CFO／COO／PM Add／Edit General；營運專員／船務／採購 Read。未開角色仍只是藍圖。'
  ]);
  change('owned-sites',{status:'current',description:'既有 2026-12-17 唯讀快照核對 16 個站點；站點存在不代表 Listing 啟用、履約資格或即時庫存已驗證。'});
  presentation['owned-sites'].overview='以公司為入口看已核對的站點，再補各站的營運與倉庫服務資格。';
  presentation['owned-sites'].state.unshift(observed('liveNetwork','2026-12-17 主檔核對：KM 8、ResUS 3、ResTW 5；KT 沒出現在該份站點表，不等於被禁止或永遠沒有銷售站。'));
  presentation['owned-sites'].questions=[item('liveNetwork','各站點的履約與海外倉服務映射仍需工程核對，不能由名稱猜。')];
  for(const [id,label,text] of [
    ['sites-km','KM · 8 個站點','US：Shopify、KM Amazon、KM Walmart、Wayfair、Target、Newegg、Target Plus；CA：KM Amazon。'],
    ['sites-resus','ResUS · 3 個站點','US：Amazon、EBay、Walmart。'],
    ['sites-restw','ResTW · 5 個站點','UK、EU、CA、JP、AU：Amazon；EU 的規劃粒度仍待 Owner 確認。']
  ])newNode(id,label,'owned-sites','來自 2026-12-17 主檔唯讀快照，不是即時營運健康狀態。',[observed('liveNetwork',text),limit('liveNetwork','Listing、履約與服務倉的資格分開核對，不合併不同公司或 condition 的庫存。')],[], 'current');
  sources.liveNetworkNow={label:'12-21 · Live站點與非FBA倉庫主檔',href:'../LIVE-NETWORK-20261221.md#live-network-20261221',excerpt:'Owner指定名稱欄唯讀核對：16站點、12海外倉、2工廠；依warehouse_type排除425筆FBA，不讀庫存或聯絡資料。'};
  sources.ownerCalculations={label:'12-21 · Owner計算規則與新月份定調',href:'../CALCULATION-RULES-20261221.md#owner-calculations-20261221',excerpt:'兩種下單、四種出貨、Target／ETA／配給與PO規則；原公司及跨公司本月完工T2、下月T3，取代舊月份差異。簡報收錄不等於引擎已驗。'};
  change('owned-sites',{description:'2026-12-21唯讀核對16個站點；顯示Marketplace display name，以公司／國家區分同名，不等於即時營運或庫存已驗。'});
  presentation['owned-sites'].state.unshift(observed('liveNetworkNow','最新主檔：16個站點，KM 8、ResUS 3、ResTW 5；僅顯示Marketplace display name，未以名稱合併站點。'));
  for(const[id,text]of [
    ['sites-km','US：Shopify、KM Amazon、KM Walmart、Wayfair、Target、Newegg、Target Plus；CA：KM Amazon。'],
    ['sites-resus','US：Amazon、EBay、Walmart。'],
    ['sites-restw','UK：Amazon；EU：Amazon；CA：Amazon；JP：Amazon；AU：Amazon。']
  ]){change(id,{subtitle:'2026-12-21 Live主檔名稱；非即時營運健康狀態'});presentation[id].state.unshift(observed('liveNetworkNow',text));}
  change('overseas-warehouses',{status:'current',description:'2026-12-21依warehouse_name展示12個3PL海外倉；依warehouse_type排除FBA，不刪來源紀錄，不合併不同公司帳。'});
  presentation['overseas-warehouses'].overview='實際海外倉12個，以Warehouse name顯示；FBA不列為自有／合作海外倉。';
  presentation['overseas-warehouses'].state.unshift(
    observed('liveNetworkNow','ResUS：WINIT US、AMZLG&S INC、AMZLG&S_Like New、WINIT US USWC。'),
    observed('liveNetworkNow','KM：KM AMZLG&S_Like New、KM AMZLG&S INC、KM WINIT、KM WINIT USWC。'),
    observed('liveNetworkNow','ResTW：WINIT CA、WINIT UK、WINIT DE、WINIT AU。'),
    limit('liveNetworkNow','439筆倉庫主檔排除425筆warehouse_type=FBA；保留12個3PL與2個FACTORY。排除只影響名單，不移除平台履約公式的站點庫存。')
  );
  presentation['suppliers'].state.unshift(observed('liveNetworkNow','工廠Warehouse name：CN侑鑫、TW勝一；公司均為ResTW，type為FACTORY且factory flag為TRUE。供應商資格、聯絡資料與實際供給量未讀。'));
  const latestFormula=(id,text)=>presentation[id].state.unshift(state('blueprint','ownerCalculations',text));
  [
    ['order-platform','Platform Fulfilled＝站點庫存＋站點On the way＋分配好的海外倉庫存＋海外倉On the way＋分配好的工廠庫存＋分配好的Ongoing Order－當月日FC×剩餘天數－未來三個月FC－未來三個月Special Event。'],
    ['order-self','Self Fulfilled＝分配好的海外倉庫存＋海外倉On the way＋分配好的工廠庫存＋分配好的Ongoing Order－當月日FC×剩餘天數－未來三個月FC－未來三個月Special Event。'],
    ['platform-sales','Platform Fulfilled × Sales Driven＝站點庫存－未來90天×Avg Sales－未來90天內Special Event FC＋分配好的海外倉庫存＋Shipment On the Way。'],
    ['platform-forecast','Platform Fulfilled × Forecast Driven＝站點庫存－未來90天日FC需求－未來90天內Special Event FC＋分配好的海外倉庫存＋Shipment On the Way；跨月逐月套FC及Target rule %。'],
    ['self-sales','Self Fulfilled × Sales Driven＝分配好的站點庫存－未來90天×Avg Sales－未來90天內Special Event FC＋Shipment On the Way。'],
    ['self-forecast','Self Fulfilled × Forecast Driven＝分配好的站點庫存－未來90天日FC需求－未來90天內Special Event FC＋Shipment On the Way；不再加一份平台或海外倉庫存。']
  ].forEach(([id,text])=>latestFormula(id,text));
  latestFormula('shipping-calculations','Avg Sales取過去30天非活動日平均，各站點SKU排除所有系統已知活動日期；缺口18／30／45／90天依ETA Income分期抵用，不把全部在途視為今天可用。');
  latestFormula('shipping-calculations','FC按各覆蓋月份套Target rule %，明確0%不當未設定；Shipment On the Way顯示≤18、19–30、31–45、46–60天互斥四段。');
  latestFormula('overseas-allocation','以日FC先滿足18天最低需求；不足時依站點優先權從今天逐日平均分配，足夠後依Forecast比例繼續。總比例≤100%，數量無條件捨去為整數。');
  latestFormula('order-calculations','PO未改未收沿原單公司／站點配給；改量未收先公司配額、再公司內FC比例；部分接收的未收量留Ongoing、已收量入Factory Stock，不重計。');
  latestFormula('order-calculations','安全剩餘先保護來源需求、預留與權利；工廠剩餘維持工廠分類，Ongoing剩餘依新月份規則，本月T2、下月T3，保留From來源。');
  presentation['order-calculations'].decisions.find(e=>e.sourceId==='timing').text='歷史D-U07（本項月份已由12-21新決定取代）：下月完工原公司T2、跨公司T3；不再作現行計算依據，保留原文件與證據。';
  presentation['order-calculations'].decisions.unshift(item('ownerCalculations','Owner 12-21已定：一條龍整合前，原公司與跨公司同規則；本月完工從T2、下月完工從T3、後續逐月順延。1日／31日差異暫時接受；尚未宣稱引擎已更新。'));
  presentation['order-calculations'].state=presentation['order-calculations'].state.map(e=>e.sourceId==='timing'?{...e,text:'歷史差異（新規則已明確取代）：'+e.text}:e);
  sources.timing.label='歷史D-U07 · 已有12-21月份更新';
  presentation['surplus-allocation'].decisions=presentation['surplus-allocation'].decisions.map(e=>e.sourceId==='timing'?{...e,text:'歷史D-U07（已被12-21更新取代）：'+e.text}:e);
  presentation['surplus-allocation'].decisions.unshift(item('ownerCalculations','Owner 12-21：跨公司剩餘與原公司Ongoing同時點，本月完工T2、下月T3，之後逐月順延；工廠現貨仍另分類，不套未完工延後。'));
  presentation['order-calculations'].state.push(limit('ownerCalculations','本輪只更新規則與簡報；Claude仍須同步權威決策主節、引擎與月份回歸。舊公式不得拿來覆蓋Owner新定調。'));
  presentation['shipping-calculations'].state.push(future('ownerCalculations','供給不足時自動提出Order Planning Request並送審；未開放自動正式寫入，不跳過角色或審核。'));
  sources.hierarchyNow={label:'12-21 · Owner簡化分類與產品主檔',href:'../HANDBOOK-STRUCTURE-20261221.md#hierarchy-20261221',excerpt:'站點兩入口、產品供應三入口；原節點只移動分類、不刪規則。類別讀category原值，供應商名稱由Owner提供。'};
  const network=typeof module!=='undefined'&&module.exports?require('./network.js'):root.KMNetwork;
  newNode('global-marketplace-warehouse','Global Marketplace & Warehouse','sites','從國家／公司看站點，依真實州省範圍查看海外倉與履約模式。',[observed('hierarchyNow','16個站點、12個海外倉與2個工廠的國家／州省展示；FBA不列海外倉。市場站點只有國家資料，不偽造州省或街道座標。')],[], 'current');
  newNode('operation-user-guide','Operation User Guide','sites','先學基礎，再看健康、技能與常見問題。',[state('blueprint','hierarchyNow','基礎認知、站點健康度、通用Skill技能包與常見問題四條閱讀路徑。')],[], 'current');
  newNode('guide-basics','基本基礎認知','operation-user-guide','履約、公司庫存帳與供給口徑集中在同一處。',[state('blueprint','hierarchyNow','平台／自配送、公司綁倉、現有／預留／可用、New／Like New、退貨整新、EU範圍與工廠現貨概念。')],[], 'current');
  newNode('guide-health','站點健康度檢查','operation-user-guide','先核對資料與口徑，再判斷缺口和補貨風險。',[state('blueprint','hierarchyNow','逐站核對資料日期、Listing與履約、FC／Target、庫存／預留、ETA視窗與未知來源；未接即時資料，不顯示假健康分數。')],[], 'pending');
  newNode('guide-skills','通用Skill技能包','operation-user-guide','把可重用的查詢、核對與交接步驟集中成作業知識。',[state('blueprint','hierarchyNow','共用步驟：辨識範圍 → 查權威來源 → 核對時點與數量 → 解釋差異 → 準備候選 → 具名審核 → 查回收據。這是作業指引，不是已開放的自動執行權限。')],[], 'pending');
  newNode('guide-faq','常見問題','operation-user-guide','先說明為什麼，再指出安全的下一步。',[state('blueprint','hierarchyNow','查不到資料不等於庫存為0；逾時不等於未寫入，用同一request_id查詢；FBA不列海外倉，但平台履約仍計平台庫存；同名倉庫不合併公司帳。')],[], 'current');
  for(const id of ['owned-sites','overseas-warehouses'])change(id,{parent:'global-marketplace-warehouse'});
  for(const id of ['inventory','eu','platform','self','factory-stock'])change(id,{parent:'guide-basics'});
  change('site-operations',{parent:'guide-health'});
  for(const id of ['logistics-partners','production'])change(id,{parent:'guide-skills'});
  change('supply-chain',{label:'產品與供應管理',subtitle:'Factory · Outsourcing Supplier · Product Management'});
  presentation['supply-chain'].overview='工廠、委外供應商與產品管理，三個入口分開看。';
  change('suppliers',{label:'Factory',subtitle:'CN侑鑫 · TW勝一'});
  presentation['suppliers'].overview='先選工廠，再看該工廠的來源與供應關係。';
  for(const [id,name]of [['factory-youxin','CN侑鑫'],['factory-shengyi','TW勝一']])newNode(id,name,'suppliers','依Live warehouse_name顯示的工廠。',[observed('liveNetworkNow',name+'：ResTW工廠主檔；不推定產能、交期、聯絡或地址。'),limit('condition','工廠只出New；庫存所有權與跨公司供給仍依已定規則，不由名稱判斷。')],[], 'current');
  newNode('outsourcing-suppliers','Outsourcing Supplier','supply-chain','委外合作夥伴名單與待補的服務範圍。',[observed('hierarchyNow','名稱由Owner本輪提供；未查供應商主檔或推定產能、服務品項與聯絡資料。')],[], 'current');
  for(const[id,name]of [['supplier-dragon','Dragon佛山道格'],['supplier-starllen','Starllen星輪'],['supplier-daye','台州大葉']])newNode(id,name,'outsourcing-suppliers','Owner提供的委外供應商名稱。',[observed('hierarchyNow','已收錄名稱；服務品項、資格、合作流程與交期仍待Owner／工程資料補充，不自行填造。')],[], 'pending');
  newNode('product-management','Product Management','supply-chain','KM產品線與KM藍圖分開閱讀。',[state('blueprint','hierarchyNow','產品線沿用SKU主檔category原值；產品方向、版本、成本與產品藍圖由正式定義補充。')],[], 'current');
  change('product-lines',{label:'KM產品線',parent:'product-management',subtitle:'SKU主檔category · 13個已出現類別',status:'current'});
  presentation['product-lines'].overview='依SKU主檔category整理的產品分類，不代表每類都仍在銷售或已核准為未來方向。';
  presentation['product-lines'].state.unshift(observed('hierarchyNow','2026-12-21唯讀category欄，193筆非空輸入出現13個不同類別；沒有讀價格、成本或產品聯絡資料。'));
  newNode('km-product-blueprint','KM藍圖','product-management','承接產品方向、SKU版本與後續產品規劃。',[state('blueprint','hierarchyNow','產品願景、開發／汰換節奏、優先序與產品責任待Owner補充；不從現有category推定上市計畫。')],[], 'pending');
  change('sku-management',{parent:'km-product-blueprint'});
  for(const name of network?.categories||[]){const id='category-'+name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');newNode(id,name,'product-lines','SKU主檔category顯示名稱。',[observed('hierarchyNow','category原值：'+name+'。這是已出現在主檔的分類，不等於已核准開發或啟用銷售。')],[], 'current');}
  sources.brandNow={label:'12-21 · Owner品牌原文與附件Playbook',href:'../BRAND-AND-ORGANIZATION-20261221.md#brand-source',excerpt:'Brand Statement、Story與雙語Playbook由Owner提供；英文版本差異保留，不默改或視為外部研究已核驗。'};
  sources.organizationNow={label:'12-21 · 公司部門架構唯讀核對',href:'../BRAND-AND-ORGANIZATION-20261221.md#organization-source',excerpt:'四份指定公司分頁的公司、部門與代碼；不推定人員、上下級匯報關係或正式RBAC。'};
  const brandContent=typeof module!=='undefined'&&module.exports?require('./brand.js'):root.KMBrand;
  const companyContent=typeof module!=='undefined'&&module.exports?require('./organization.js'):root.KMOrganization;
  change('organization',{label:'品牌文化與公司組織架構',subtitle:'品牌理念 · 公司與部門'});
  presentation.organization.overview='先理解Kitchen Mama的品牌理念，再查四家公司的組織與部門；組織編制不等於系統授權。';
  change('brand-culture',{label:'品牌理念',subtitle:'Brand Statement · Brand Story · Brand Playbook',status:'current'});
  presentation['brand-culture'].overview='YES YOU CAN · Open the good time · Healthy & Delicious, Defined by You';
  presentation['brand-culture'].state=[observed('brandNow','Owner提供的品牌原文與雙語Playbook已收錄；品牌主張、故事與實作原則分開閱讀，不再標成尚未提供。')];
  for(const[id,label,overview]of [
    ['brand-statement','Brand Statement','品牌宣言、價值主張、Mission與Vision；中英文分開閱讀並保留版本差異。'],
    ['brand-story','Brand Story','從享受料理、友善工具與餐桌分享開始的Kitchen Mama故事。'],
    ['brand-playbook','Kitchen Mama Brand Playbook','核心價值、產品與內容原則、語氣、Copy Bank與對齊快問。']
  ]){newNode(id,label,'brand-culture',overview,[observed('brandNow','Owner原文／附件內容；這是品牌閱讀資料，不會開放業務角色或權限。')],[], 'current');nodes.find(n=>n.id===id).brandDocument=brandContent?.documents[id];}
  nodes.find(n=>n.id==='brand-statement').editorialNotes=['英文Standard貼文為「more painful」，附件為「less painful」；主閱讀明示採附件，貼文版本保留於文末，待您確認。'];
  change('companies',{label:'公司組織架構',subtitle:'Kitchen Mama · Responsible US · Responsible TW · 美商駿旺'});
  presentation.companies.overview='依四份公司分頁整理公司與部門層級，保留來源代碼；不把組織表上的市場名稱當成現行站點主檔。';
  presentation.companies.state.unshift(observed('organizationNow','唯讀核對四份公司組織表；Responsible US來源公司碼RU、Responsible TW來源公司碼RT，不改寫系統既有ResUS／ResTW識別。'));
  change('kt',{label:'美商駿旺有限公司',subtitle:'來源分頁：美商駿旺台灣辦事處組織架構',parent:'companies'});
  for(const[id,name]of [['company-km','Kitchen Mama'],['company-responsible-us','Responsible US'],['company-responsible-tw','Responsible TW']])newNode(id,name,'companies','依指定組織表閱讀部門層級與來源代碼。',[observed('organizationNow','來源為公司部門編碼表，並非員工名冊、即時站點表或已生效的角色授權。')],[], 'current');
  for(const company of companyContent?.companies||[])nodes.find(n=>n.id===company.id).companyOrganization=company;
  nodes.find(n=>n.id==='kt').editorialNotes=['展示名稱依您指定為「美商駿旺有限公司」；來源分頁名為「美商駿旺台灣辦事處組織架構」，公司值為KM TW／KT。法律名稱、子公司與辦事處形式尚未由本表核實，不因展示合併歷史定調或變更權限。'];
  change('roles',{parent:'administration'});
  change('training',{parent:'brand-playbook'});
  function before(id,target){const index=nodes.findIndex(n=>n.id===id),node=nodes.splice(index,1)[0];nodes.splice(nodes.findIndex(n=>n.id===target),0,node);}
  before('brand-culture','companies');
  for(const id of ['company-km','company-responsible-us','company-responsible-tw'])before(id,'kt');
  const domainMap=new Map(nodes.map(n=>[n.id,n]));
  nodes.forEach(node=>{if(node.id==='km')return;let p=node;while(p&&!domainIds.includes(p.id))p=domainMap.get(p.parent);node.branch=p.label;});
  nodes.forEach(node => {
    node.presentation = presentation[node.id];
    const {decisions, state, questions} = node.presentation;
    node.sourceIds = [...new Set([...node.sourceIds, ...[...decisions, ...state, ...questions].map(entry => entry.sourceId)])];
  });
  const data = {
    schema: 'UNIVERSAL_KM_ARCHITECTURE_V1', version: '2026-12-21.one-brand-4',
    title: 'Kitchen Mama ONE', workingName:true, updatedAt: '2026-12-21', rootId: 'km', sources, nodes, domainIds, coverage,
    flow: ['demand', 'gap', 'ai-plan', 'request-po', 'production', 'factory-stock', 'shipment', 'receiving'],
    flowLabels: ['需求與預測', '缺口計算', 'AI Plan 草稿', 'Request／採購', '生產與工廠收貨', '工廠可用庫存', '出貨與在途', '收貨與可用庫存'],
    relationships:[['rules','shipping','出貨規則'],['rules','request-po','下單規則'],['roles','approvals','角色權限'],['profitability','sku-management','SKU 主檔參照'],['profitability','campaign','活動獲利檢視'],['ai-agent','tasks','AI 協作任務'],['global-monitor','owned-sites','站點監控'],['logistics-partners','pricing','物流報價'],['receiving','inventory','入庫後庫存'],['surplus-allocation','factory-stock','剩餘供給來源'],['supply-chain','workflows','供應網絡流程'],['platform','shipping-calculations','平台倉補貨計算'],['self','shipping-calculations','自配送補貨計算'],['inventory','overseas-allocation','海外倉配給來源'],['inventory','factory-allocation','供給配給來源'],['factory-stock','factory-allocation','工廠庫存配給'],['route','overseas-allocation','路線與配給'],['request-po','order-calculations','下單數量計算'],['request-po','surplus-allocation','剩餘供給 From'],['demand','campaign','活動需求'],['production','receiving','收貨分工'],['returns','receiving','退貨收貨'],['returns','workflows','退貨流程'],['profitability','rules','SKU 成本公式'],['profitability','site-operations','站點成本結果'],['data-contract','sku-management','主檔權威'],['followup','ai-plan','營運節奏'],['shipping-calculations','route','補貨路線'],['factory-allocation','request-po','配給與下單'],['eta','shipment','在途顯示'],['approvals','shipping','出貨審核'],['approvals','request-po','採購審核'],['suppliers','production','工廠生產'],['product-lines','sku-management','產品線 SKU'],['risk-monitor','followup','異常追蹤'],['risk-monitor','eta','交期風險'],['training','brand-culture','共同原則訓練'],['administration','roles','角色維護']]
  };
  const portableSourceLinks={};
  for(const [id,href] of Object.entries(portableSourceLinks))sources[id].href=href;
  if (typeof module !== 'undefined' && module.exports) module.exports = data;
  else root.KMArchitecture = data;
})(typeof globalThis !== 'undefined' ? globalThis : this);
