(function(){
  'use strict';
  const M=window.KMTaskModel,C=window.KMTaskCatalog,H=C.hierarchy,$=id=>document.getElementById(id);
  const statusNames={ready:'待開始',doing:'進行中',review:'待確認',done:'已完成',blocked:'阻擋'};
  const ownerNames={owner:'我',claude:'Claude'},roleFilters=[['owner','role.owner'],['claude','role.claude'],['codex','role.codex'],['ace','role.ace']];
  const ACE_KEY='km.one.tasks.ace-reports.v1',repo={repository:(window.KMDelivery&&window.KMDelivery.repository)||''};
  let state=M.initial(C),baseRaw=null,memoryOnly=false,locked=false,selected=null,owner='owner',item='',query='',status='',archived=false,editId=null,formStart='',handoffStart='',incoming=null,incomingCatalog=false,toastTimer,attention='',spotlightTimer,refreshRecord=null,aceTask=null,aceStart='';
  const expanded=new Set(H.items.filter(i=>!i.queue).map(i=>i.id).concat(['I-PERMISSION','I-CUSTOM']));
  const refreshBackupKey='km.one.tasks.before-catalog-refresh.'+C.version;
  let roadmapStage='',showBacklog=false;
  function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;}
  function icon(name){const n=el('i');n.dataset.lucide=name;return n;}
  function icons(){window.lucide?.createIcons();}
  function button(label,name,action,cls='icon-button'){const n=el('button',cls,['icon-button','chapter','task-row','item-row'].includes(cls)?undefined:label);n.type='button';n.title=label;n.setAttribute('aria-label',label);if(name)n.prepend(icon(name));n.addEventListener('click',action);return n;}
  function toast(text){$('toast').textContent=text;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>{$('toast').hidden=true;},3800);}
  const errors={HANDOFF_REQUIRED:'Claude候選完成後請先交接給我確認。',HANDOFF_NOT_READY:'請先完成候選檢核、前置任務並清除阻擋。',HANDOFF_NOT_AVAILABLE:'這項任務目前無法交接。',DEPENDENCIES_NOT_DONE:'尚有依賴任務或阻擋原因未解除。',INCOMPLETE_CHECKLIST:'請先完成全部檢核項目。',DEPENDENCY_CYCLE:'依賴關係形成循環，未匯入。',UNKNOWN_DEPENDENCY:'缺少依賴任務，未匯入。',NOTE_CONFLICT:'備註ID內容衝突，未匯入。',IMPORT_SIZE:'檔案超過2MB。',INVALID_TEXT:'欄位空白或長度超出限制。',
    PACK_NOT_FROZEN:'驗收包digest尚未由整合者填入，暫不能產生回報；請先匯出JSON或等待固定版本。',VERSION_MISMATCH:'回報的digest與手冊目前候選不同；如確實審查了其他版本，請勾選「回報不同版本」。',INVALID_REPOSITORY:'回報目的地未設定或無效；請改用「匯出回報JSON」交給Codex。',INVALID_DIGEST:'digest需為64碼小寫十六進位。',INVALID_RESULT:'請選擇可繼續、修正後繼續或暫停。',ISSUE_TOO_LONG:'回報網址太長，請縮短文字或改匯出JSON。',INVALID_ISSUE_LINK:'只接受此repository的GitHub Issue網址。',NO_BACKUP:'沒有可回復的整理前備份。'};
  function message(e){return errors[e.message]||'操作未完成：'+e.message;}
  function warning(text){$('storage-warning').hidden=false;$('storage-warning').textContent=text;}
  const roleName=r=>M.roleName(C,r),sub=id=>H.subitems[id]||null,itemMeta=id=>H.items.find(i=>i.id===id)||{id:'I-CUSTOM',title:'自訂任務（未歸類）',queue:false,goal:'本機新增的個人任務；不屬於catalog的Item。',doneWhen:'由您自行管理。',acceptance:[]};
  const executor=t=>M.executorOf(C,t),itemId=t=>M.itemOf(C,t),title=t=>M.displayTitle(C,t);
  try{baseRaw=localStorage.getItem(M.KEY);if(baseRaw)state=M.parse(baseRaw);}
  catch(e){if(baseRaw!==null){locked=true;warning('本機任務資料無法解析，原資料未覆寫。請先匯出原始備份後檢查。');}else{memoryOnly=true;warning('瀏覽器未提供本機儲存；本次變更僅留在記憶體，離開前請匯出。');}}
  function saveRecord(){try{localStorage.setItem(refreshBackupKey,JSON.stringify(refreshRecord));return true;}catch(e){warning('整理紀錄未能更新；原始備份仍保留。');return false;}}
  function refreshCatalogOnce(force=false){
    if(locked||memoryOnly||!baseRaw||C.managedRefresh!=='owner-approved-20261221')return;
    const legacyChecklist=/^one-tasks-[a-f0-9]{7,40}-\d{8}(?:-v\d+)?$/.test(state.catalogVersion);
    const prior=legacyChecklist||/^one-tasks-(?:\d{8}(?:-v\d+)?(?:-items)?|v\d+)$/.test(state.catalogVersion);
    try{
      const saved=localStorage.getItem(refreshBackupKey);
      if(saved){const record=JSON.parse(saved);M.parse(record.raw);refreshRecord={...record,applied:record.applied||state.revision===record.targetRevision};if(record.rolledBack&&!force)return;if(refreshRecord.applied&&!force&&state.catalogVersion===C.version)return;}
      if((!prior&&!force)||state.catalogVersion===C.version)return;
      const result=M.migrate(state,C,crypto.randomUUID(),{legacyChecklist}),record={raw:baseRaw,target:C.version,targetRevision:result.state.revision,applied:false,updated:result.updated.length,added:result.added.length,kept:result.kept.length,stepsAdded:result.stepsAdded.length,stepsSkipped:result.stepsSkipped.map(s=>s.id),reviewed:false,rolledBack:false};
      if(localStorage.getItem(M.KEY)!==baseRaw){locked=true;warning('另一個視窗已更新任務，本次整理未套用。');return;}
      if(saved){const previous=JSON.parse(saved),historyKey=refreshBackupKey+'.history.'+(previous.targetRevision||crypto.randomUUID());if(localStorage.getItem(historyKey)===null)localStorage.setItem(historyKey,saved);if(localStorage.getItem(historyKey)!==saved)throw Error('BACKUP_VERIFY_FAILED');}
      const backup=JSON.stringify(record);localStorage.setItem(refreshBackupKey,backup);
      if(localStorage.getItem(refreshBackupKey)!==backup)throw Error('BACKUP_VERIFY_FAILED');
      if(localStorage.getItem(M.KEY)!==baseRaw){locked=true;warning('已保留整理前備份；另一個視窗剛更新任務，本次整理未套用。');return;}
      const raw=JSON.stringify(result.state);localStorage.setItem(M.KEY,raw);baseRaw=raw;state=result.state;record.applied=true;refreshRecord=record;
      try{localStorage.setItem(refreshBackupKey,JSON.stringify(refreshRecord));}catch(e){warning('任務已整理；備份完成標記未能更新，原始備份仍保留。');}
    }catch(e){warning('最新任務尚未套用；原資料與已有備份保留，請使用核對更新。');}
  }
  refreshCatalogOnce();
  function rollback(){
    if(!refreshRecord||locked||memoryOnly)return;if(!confirm('回復到本輪整理前的任務資料？目前資料會先另存一份備份。'))return;
    try{const raw=M.rollbackRaw(refreshRecord),current=localStorage.getItem(M.KEY);if(current!==baseRaw){lock();return;}
      const key='km.one.tasks.before-rollback.'+C.version+'.'+Date.now();localStorage.setItem(key,current);if(localStorage.getItem(key)!==current)throw Error('BACKUP_VERIFY_FAILED');
      localStorage.setItem(M.KEY,raw);baseRaw=raw;state=M.parse(raw);refreshRecord={...refreshRecord,rolledBack:true,rolledBackAt:new Date().toISOString(),rollbackBackup:key};saveRecord();render();toast('已回復整理前資料；按「同步最新進度」可再次升級');
    }catch(e){toast(message(e));}
  }
  function meta(action){return{revision:crypto.randomUUID(),at:new Date().toISOString(),actor:'local-user',action};}
  function persist(next){
    if(locked){toast('偵測到衝突或無法讀取的資料，請先匯出再重新載入。');return false;}
    try{M.validate(next);if(!memoryOnly){if(localStorage.getItem(M.KEY)!==baseRaw){lock();return false;}const raw=JSON.stringify(next);localStorage.setItem(M.KEY,raw);baseRaw=raw;}state=next;render();return true;}
    catch(e){toast(e.name==='QuotaExceededError'?'儲存空間不足，未套用變更；請先匯出備份。':message(e));return false;}
  }
  function lock(){locked=true;warning('另一個視窗已更新任務。此頁已暫停寫入；先匯出此頁，再重新載入並匯入核對。');render();}
  function change(fn){try{return persist(fn());}catch(e){toast(message(e));return false;}}
  window.addEventListener('storage',e=>{if(e.key===M.KEY&&e.newValue!==baseRaw)lock();});
  function hasDraft(){const t=state.tasks.find(t=>t.id===selected),radio=document.querySelector('.decision-form input:checked');return Boolean($('note-text')?.value.trim()||(radio&&radio.value!==t?.decision?.choice));}
  function leaveDraft(){return !hasDraft()||confirm('尚有未儲存的內容，確定離開？');}
  const ownerActionOf=t=>sub(t.id)?.ownerAction||false;
  function inRoadmapScope(t){return !roadmapStage||C.roadmap.stages.find(s=>s.id===roadmapStage)?.tasks.includes(t.id);}
  const todayTasks=()=>M.ownerPending(state,C,'today').filter(inRoadmapScope);
  function matchesOwner(t){if(owner==='all')return true;const role=roleFilters.find(r=>r[0]===owner)?.[1];return executor(t)===role;}
  function searchText(t){const s=sub(t.id)||{};return [title(t),t.title,t.id,t.source,t.description,t.handoff?.summary||'',s.goal||'',s.action||'',s.scope||'',itemId(t),...t.steps.map(x=>x.text)].join(' ').toLowerCase();}
  function filtered(){const stage=C.roadmap.stages.find(s=>s.id===roadmapStage);return state.tasks.filter(t=>Boolean(t.archived)===archived&&matchesOwner(t)&&(!stage||stage.tasks.includes(t.id))&&(state.catalogVersion!==C.version||stage||showBacklog||attention||query||ownerActionOf(t)==='today'||!itemMeta(itemId(t)).queue)&&(!attention||(attention==='decision'?M.decisions(state):attention==='today'?M.ownerPending(state,C,'today'):reviewTasks()).some(x=>x.id===t.id))&&(!item||itemId(t)===item)&&(!status||t.status===status)&&(!query||searchText(t).includes(query)));}
  function reviewTasks(){return state.tasks.filter(t=>inRoadmapScope(t)&&!t.archived&&t.owner==='owner'&&t.status==='review'&&!t.decision&&(ownerActionOf(t)==='today'||!itemMeta(itemId(t)).queue||!sub(t.id)));}
  function ownerNotifications(){return M.notifications(state).filter(t=>inRoadmapScope(t)&&(ownerActionOf(t)==='today'||!itemMeta(itemId(t)).queue||!sub(t.id)));}
  function spotlight(){const box=$('task-detail');clearTimeout(spotlightTimer);box.classList.remove('attention-target');void box.offsetWidth;box.classList.add('attention-target');box.tabIndex=-1;box.focus({preventScroll:true});box.scrollIntoView({behavior:'auto',block:'start'});spotlightTimer=setTimeout(()=>box.classList.remove('attention-target'),2200);}
  function openTask(id){if(!leaveDraft())return;if(roadmapStage&&!inRoadmapScope({id}))roadmapStage='';attention='';owner='all';item='';status='';query='';archived=false;$('search').value='';$('status').value='';const t=state.tasks.find(t=>t.id===id);if(t){expanded.add(itemId(t));if(itemMeta(itemId(t)).queue)showBacklog=true;}select(id);spotlight();}
  function focusAttention(kind){if(!leaveDraft())return;attention=attention===kind?'':kind;owner='owner';item='';status='';query='';archived=false;$('search').value='';$('status').value='';selected=null;render();$('task-list').scrollIntoView({behavior:'auto',block:'start'});}
  function select(id){if(id!==selected&&!leaveDraft())return;selected=id;render();if(innerWidth<=680)$('task-detail').scrollIntoView({behavior:'auto',block:'start'});}
  function tag(t){return sub(t.id)?.lifecycle==='reference'?el('span','status-tag reference','前置參考'):el('span','status-tag '+t.status,statusNames[t.status]);}
  function itemOrder(){const ids=H.items.map(i=>i.id);if(state.tasks.some(t=>itemId(t)==='I-CUSTOM'))ids.push('I-CUSTOM');return ids;}
  function selectStage(id){
    if(!leaveDraft())return;roadmapStage=id;owner='all';attention='';item='';status='';query='';archived=false;selected=null;
    $('search').value='';$('status').value='';
    const stage=C.roadmap.stages.find(s=>s.id===id);if(stage)stage.tasks.forEach(key=>{const t=state.tasks.find(x=>x.id===key);if(t)expanded.add(itemId(t));});
    render();
  }
  function renderRoadmap(){
    const names={reference:'前置保留',future:'後續階段',ready:'待開始',doing:'進行中',blocked:'待前關',done:'本機已完成'},box=$('roadmap-stages');box.replaceChildren();
    for(const [index,s] of C.roadmap.stages.entries()){
      const p=M.roadmapProgress(state,C,s.id),li=el('li'),b=button(s.title,null,()=>selectStage(s.id),'roadmap-stage');b.replaceChildren();b.dataset.stage=s.id;b.dataset.kind=s.kind;b.dataset.status=p.status;b.setAttribute('aria-pressed',String(roadmapStage===s.id));
      const meta=el('span','roadmap-meta');meta.append(el('span','',String(index).padStart(2,'0')),el('span','roadmap-status',names[p.status]));
      b.append(meta,el('strong','',s.title),el('span','roadmap-progress',s.kind==='current'?p.done+' / '+p.total+' · 主責 '+roleName(s.owner):s.kind==='reference'?'候選、規格與測試證據':'待前模組驗收後定範圍'));li.append(b);box.append(li);
    }
    const focus=C.roadmap.stages.find(s=>s.id===(roadmapStage||C.roadmap.current)),detail=$('roadmap-detail');detail.replaceChildren(el('strong','',focus.title+' · '+roleName(focus.owner)),el('p','',focus.goal+'　關卡：'+focus.gate));
    $('chapters').classList.toggle('show-backlog',showBacklog||Boolean(roadmapStage));$('show-backlog').checked=showBacklog;
  }
  function render(){
    renderRoadmap();
    $('save-state').textContent=locked?'寫入已暫停':memoryOnly?'僅此頁暫存':'本機紀錄';
    const outdated=state.catalogVersion!==C.version,keptReview=Boolean(refreshRecord&&refreshRecord.applied&&refreshRecord.kept>0&&!refreshRecord.reviewed&&!refreshRecord.rolledBack),rolled=Boolean(refreshRecord&&refreshRecord.rolledBack);
    $('catalog-update').hidden=!outdated;$('catalog-update').disabled=locked;
    $('catalog-notice').hidden=!(outdated||keptReview);$('catalog-preview').disabled=locked;
    $('catalog-notice-text').textContent=rolled?'已回復整理前資料；可再同步最新進度':keptReview?'有 '+refreshRecord.kept+' 項保留您的修改，可核對與最新內容的差異':'任務清單有更新';
    $('catalog-installed').textContent='工作區版本 '+state.catalogVersion+(outdated?' ／ 最新 '+C.version:'');
    $('catalog-sync').disabled=locked||memoryOnly;
    $('baseline-pin').textContent=C.pin.slice(0,8);$('published-main').textContent=C.publishedMain.slice(0,8);$('catalog-version').textContent=state.catalogVersion+(outdated?' ／ 最新 '+C.version:'');
    $('catalog-refresh-result').hidden=!refreshRecord;$('catalog-rollback').disabled=locked||memoryOnly||!refreshRecord||rolled;
    if(refreshRecord)$('catalog-refresh-summary').textContent=rolled?'已回復整理前資料（整理後版本另存備份）':refreshRecord.applied?'已整理新增 '+refreshRecord.added+' 項、更新 '+refreshRecord.updated+' 項'+(refreshRecord.stepsAdded?'、補入檢核 '+refreshRecord.stepsAdded+' 項':'')+(refreshRecord.kept?'；'+refreshRecord.kept+' 項個人修改保留':'；個人備註與原始備份保留'):'整理前備份已保留；上次更新未確認，請核對最新任務';
    const scope=M.scopeSummary(state,C,roadmapStage),scopeIds=roadmapStage?C.roadmap.stages.find(s=>s.id===roadmapStage).tasks:null;
    for(const[key,role]of roleFilters)$(key+'-count').textContent=scope.counts[role];
    const ov=scope.overview,today=todayTasks();
    $('overview-scope').textContent=roadmapStage?roadmapStage+' · '+C.roadmap.stages.find(s=>s.id===roadmapStage).title:'全工作區';
    $('overview-items').textContent=ov.items.complete+' / '+ov.items.total;$('overview-subitems').textContent=ov.subitems.done+' / '+ov.subitems.total;$('today-count').textContent=today.length;
    const pending=ownerNotifications(),inbox=$('handoff-inbox');inbox.hidden=!pending.length;inbox.replaceChildren();
    if(pending.length){const heading=el('div','inbox-heading');heading.append(icon('bell-ring'),el('strong','',pending.length+' 項候選待你確認'));inbox.append(heading);pending.forEach(t=>inbox.append(button(title(t),'arrow-right',()=>openTask(t.id),'inbox-task')));}
    const decisionCount=M.decisions(state).filter(inRoadmapScope).length,reviewCount=reviewTasks().length;
    $('attention-dock').hidden=!(decisionCount||reviewCount||today.length);$('decision-count').textContent=decisionCount;$('review-count').textContent=reviewCount;
    $('decision-filter').setAttribute('aria-pressed',String(attention==='decision'));$('review-filter').setAttribute('aria-pressed',String(attention==='review'));$('today-filter').setAttribute('aria-pressed',String(attention==='today'));
    $('next-attention').disabled=!(attention==='review'?reviewCount:attention==='today'?today.length:decisionCount||reviewCount||today.length);
    document.querySelectorAll('[data-owner]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.owner===owner)));
    $('archived').setAttribute('aria-pressed',String(archived));
    const chapters=$('chapters');chapters.replaceChildren();let queueLabel=false;
    for(const id of itemOrder()){if(roadmapStage&&!scope.tasks.some(t=>itemId(t)===id))continue;const meta=itemMeta(id),p=id==='I-CUSTOM'?{total:state.tasks.filter(t=>itemId(t)===id&&!t.archived).length,done:state.tasks.filter(t=>itemId(t)===id&&!t.archived&&t.status==='done').length,pendingAcceptance:[],complete:false}:M.itemProgress(state,C,id,scopeIds);
      if(meta.queue&&!queueLabel){queueLabel=true;chapters.append(el('span','queue-label','後續佇列（不屬今日交付）'));}
      const b=button(meta.title,null,()=>{if(!leaveDraft())return;item=item===id?'':id;expanded.add(id);render();},'chapter');b.dataset.item=id;b.setAttribute('aria-pressed',String(item===id));if(meta.queue)b.classList.add('queue');
      const copy=el('span','chapter-copy');copy.append(el('small','chapter-id',id),el('strong','',meta.title),el('small','',p.done+' / '+p.total+' Subitem '+(roadmapStage?'範圍內完成':'完成')+(p.complete?' · '+(roadmapStage?'範圍內完成':'Item 完成'):p.pendingAcceptance.length?' · 待'+p.pendingAcceptance.map(a=>roleName(a.role)).join('、')+'驗收':'')));
      const meter=el('progress','chapter-meter');meter.max=p.total||1;meter.value=p.done;meter.setAttribute('aria-label',meta.title+'完成數');copy.append(meter);b.append(copy);chapters.append(b);}
    const list=filtered();if(!list.some(t=>t.id===selected))selected=list[0]?.id||null;
    $('list-count').textContent=list.length+' 項Subitem'+(archived?' · 已封存':'');$('completion-count').textContent=list.filter(t=>t.status==='done'&&M.canFinish(state,t)).length+' 項完成';
    const box=$('task-list');box.replaceChildren();$('empty').hidden=Boolean(list.length);
    const forced=Boolean(query||status||attention||item||archived||roadmapStage||state.catalogVersion!==C.version);
    for(const id of itemOrder()){const kids=list.filter(t=>itemId(t)===id);if(!kids.length)continue;const meta=itemMeta(id),open=forced||expanded.has(id),group=el('section','item-group');group.dataset.item=id;if(meta.queue)group.classList.add('queue');
      const head=button(meta.title,null,()=>{if(expanded.has(id))expanded.delete(id);else expanded.add(id);render();},'item-row');head.setAttribute('aria-expanded',String(open));head.dataset.itemRow=id;
      const p=id==='I-CUSTOM'?null:M.itemProgress(state,C,id,scopeIds);head.append(icon(open?'chevron-down':'chevron-right'));const hc=el('span','item-copy');hc.append(el('span','item-title',meta.title),el('span','item-sub',id+(meta.queue?' · 後續佇列':'')+(p?' · '+p.done+'/'+p.total+(roadmapStage?' 範圍內完成':' 完成')+(p.complete?' · '+(roadmapStage?'範圍內完成':'Item完成'):p.pendingAcceptance.length?' · 待'+p.pendingAcceptance.map(a=>a.label).join('；'):''):'')));head.append(hc,el('span','item-count',String(kids.length)));group.append(head);
      if(open){const goal=el('p','item-goal',meta.goal);group.append(goal);kids.forEach((t,i)=>group.append(row(t,i)));}
      box.append(group);}
    renderDetail();$('add-task').disabled=locked;icons();
  }
  function row(t,i){const s=sub(t.id),r=button(title(t),null,()=>select(t.id),'task-row');r.dataset.task=t.id;r.setAttribute('aria-current',String(t.id===selected));
    if(t.decision&&!t.decision.choice&&t.owner==='owner'&&t.status!=='done'&&!t.archived){r.classList.add('needs-decision');r.dataset.attention='decision';}
    else if(s&&s.ownerAction==='today'&&t.status!=='done'&&!t.archived)r.dataset.attention='today';
    else if(t.owner==='owner'&&t.status==='review'&&!t.archived&&(!s||s.ownerAction))r.dataset.attention='review';
    const body=el('span'),line=el('span','task-meta');line.append(el('span','priority '+t.priority.toLowerCase(),t.priority),el('span','',t.id),el('span','role-chip','執行 '+roleName(executor(t))));if(s&&s.nextHandler)line.append(el('span','','下一位 '+roleName(s.nextHandler)));if(s)line.append(el('span','',s.type));
    body.append(el('span','task-title',title(t)),line);if(s&&t.status!=='done')body.append(el('span','task-next',s.action));
    const end=el('span','task-end');end.append(tag(t),el('span','task-fraction',t.steps.filter(x=>x.done).length+' / '+t.steps.length));r.append(el('span','task-number',String(i+1).padStart(2,'0')),body,end);return r;}
  function section(name){const n=el('section','detail-section');n.append(el('h3','',name));return n;}
  function hrefFor(path){const refs=window.KMDelivery?.references||{},target=refs[path]||'evidence/UNBUNDLED-REFERENCES.md';const [file,fragment]=target.split('#');return '../'+file.split('/').map(encodeURIComponent).join('/')+(fragment?'#'+fragment:'');}
  function renderResponsibility(t,s,box){
    const meta=itemMeta(s.item),r=section('責任與下一步');r.classList.add('responsibility');
    const dl=el('dl','duty');const pair=(k,v)=>{if(!v)return;dl.append(el('dt','',k),el('dd','',v));};
    pair('所屬Item',s.item+' · '+meta.title);pair('目標',s.goal);pair('範圍',s.scope);pair('完成條件',s.doneWhen);
    if(s.retirementReason)pair('目前定位',s.retirementReason+' 原紀錄保留，不以轉參考代表已完成。');
    pair('執行Owner（唯一）',roleName(s.executor));pair('覆核',s.reviewers.map(roleName).join('、'));pair('業務核對',s.businessChecker?roleName(s.businessChecker):'');pair('下一位接手',s.nextHandler?roleName(s.nextHandler):'');
    pair('下一步 Action Item',s.action);pair('動作類型',s.type);pair('真實阻擋',s.blocker);pair('相依／關聯',s.related.join('、'));pair('基準',s.base);pair('回報方式',s.report);
    if(s.ownerAction==='today')pair('您的待辦','今日需要您：'+s.type);else if(s.ownerAction==='later')pair('您的待辦','非今日；不列入今日待辦數');else if(s.executor!=='role.owner')pair('您的待辦','不需要您確認技術內容');
    r.append(dl);
    if(s.related.length){const rel=el('div','related');s.related.forEach(id=>{const x=state.tasks.find(y=>y.id===id);if(x)rel.append(button(id+' · '+title(x),'link-2',()=>openTask(id),'dependency'));});r.append(rel);}
    box.append(r);
    const links=s.links;if(links.length){const ls=section('實際檔案');ls.classList.add('subitem-links','handoff-links');for(const l of links){if(l.pending){const p=el('p','pending-link');p.append(icon('clock'),document.createTextNode(l.label+' — 尚未產出（'+l.path+'）'));ls.append(p);continue;}const a=el('a','dependency',l.label);a.prepend(icon(l.path.endsWith('/')?'folder':'file-text'));a.href=hrefFor(l.path);a.target='_blank';a.rel='noopener';a.dataset.path=l.path;ls.append(a);}box.append(ls);}
  }
  function aceStore(){try{return M.aceReports(localStorage.getItem(ACE_KEY));}catch(e){return null;}}
  function renderAce(t,s,box){
    const pack=C.reviewPack,frozen=M.packFrozen(pack),a=section('Ace 驗收回報（GitHub Issue 草稿）');a.classList.add('ace-report');
    a.append(el('p','source','驗收包：'+pack.version+' · digest '+(frozen?pack.digest.slice(0,16)+'…':'尚待整合者填入（未凍結，暫不能回報）')),el('p','source','Ace 的 GitHub 存取：'+(H.roles['role.ace'].githubAccess||'未驗證')+'。本手冊不保存Token、不自動建立Issue、不呼叫GitHub API。'),el('p','source sync-note',H.sync.text));
    const open=button('填寫Ace回報','clipboard-check',()=>openAce(t.id),'');open.id='ace-open';a.append(open);
    const store=aceStore(),mine=store?store.reports.filter(r=>r.subitemId===t.id):[];
    if(store===null)a.append(el('p','error','既有回報紀錄無法讀取，原資料保留。'));
    if(mine.length){const ul=el('ul','history ace-history');mine.slice(-5).reverse().forEach(r=>{const li=el('li','',new Date(r.at).toLocaleString('zh-TW')+' · '+M.ACE_RESULTS[r.result]+' · '+r.packVersion+' '+r.packDigest.slice(0,8)+(r.mismatch?' · 版本不符':'')+' · 手冊狀態：'+r.handbookStatus);if(r.issueLink){const l=el('a','',' Issue');l.href=r.issueLink;l.target='_blank';l.rel='noopener';li.append(l);}ul.append(li);});a.append(ul);}
    box.append(a);
  }
  function renderDetail(){
    const box=$('task-detail'),draft=box.dataset.task===selected?$('note-text')?.value||'':'';box.dataset.task=selected||'';box.replaceChildren();const t=state.tasks.find(t=>t.id===selected);if(!t){box.append(el('p','description','選擇任務'));return;}
    const s=sub(t.id),head=el('div','detail-top'),tools=el('div','detail-tools');
    tools.append(button('編輯任務','pencil',()=>openEdit(t)),button(t.archived?'還原任務':'封存任務',t.archived?'archive-restore':'archive',()=>{if(leaveDraft()&&confirm(t.archived?'還原這項任務？':'封存這項任務？'))change(()=>M.update(state,t.id,{archived:!t.archived,status:t.status==='done'?'review':t.status},meta(t.archived?'還原':'封存')));}));
    tools.querySelectorAll('button').forEach(b=>b.disabled=locked);head.append(tag(t),tools);box.append(head,el('div','detail-id',t.id+' · '+itemId(t)+' · 執行：'+roleName(executor(t))),el('h2','',title(t)));
    if(title(t)!==t.title)box.append(el('p','source','原名稱（歷史）：'+t.title));
    if(s?.retirementReason)box.append(el('p','description',s.retirementReason));
    if(t.description){if(s?.retirementReason)box.append(el('p','source','原說明（歷史，非目前執行指令）'));box.append(el('p','description',t.description));}
    if(s)renderResponsibility(t,s,box);
    if(t.nextAction){const next=section('歷史交接說明');next.classList.add('next-action','legacy-next');next.append(el('strong','',t.nextAction.type+' · '+t.nextAction.actor),el('p','description',t.nextAction.text));box.append(next);}
    if(t.technicalReview){const r=t.technicalReview,h=section('Codex 技術覆核'),names={passed:'技術通過',partial:'部分覆核',changes_requested:'退回補正'};h.classList.add('technical-review');h.append(el('strong','technical-verdict '+r.verdict,names[r.verdict]),el('p','description',r.scope),el('p','source',r.evidence),el('p','source',r.authority));box.append(h);}
    if(t.decision){const d=section('需要你定調'),form=el('form','decision-form'),fieldset=el('fieldset'),legend=el('legend','',t.decision.question);fieldset.append(legend);fieldset.disabled=locked||Boolean(t.archived)||t.owner!=='owner'||t.status==='done';t.decision.options.forEach(o=>{const label=el('label','decision-option'),input=el('input');input.type='radio';input.name='decision';input.value=o.id;input.checked=t.decision.choice===o.id;input.required=true;label.append(input,el('span','',o.label));fieldset.append(label);});const save=button('記錄決策','check',()=>{},'primary');save.type='submit';save.disabled=fieldset.disabled;form.append(fieldset,save);form.addEventListener('submit',e=>{e.preventDefault();const value=new FormData(form).get('decision');if(typeof value==='string'&&change(()=>M.decide(state,t.id,value,meta('記錄決策：'+value))))toast('已記錄決策，尚未套用業務系統');});d.append(form,el('p','source',t.decision.choice?'已記錄 · 尚未套用業務系統':'尚未選擇'));box.append(d);}
    if(t.decision&&t.status==='done'){const f=box.querySelector('.decision-form'),sec=f.closest('section');sec.querySelector('h3').textContent='已定調';f.querySelector('button').hidden=true;sec.querySelector('.source').textContent='決策已記錄 · 工程套用另列';f.querySelectorAll('.decision-option').forEach(label=>{label.hidden=!label.querySelector('input').checked;});}
    if(t.handoff){const h=section('Claude → 我（交接紀錄）'),received=button(t.handoff.acknowledged?'已讀':'標記已讀','mail-check',()=>change(()=>M.acknowledge(state,t.id,meta('交接通知已讀'))),'');received.disabled=locked||t.handoff.acknowledged||t.owner!=='owner'||Boolean(t.archived);h.append(el('p','description',t.handoff.summary),el('p','source',t.handoff.evidence),received);box.append(h);}
    const deps=M.blockers(state,t);if(t.blocker)box.append(el('div','blocked-reason',(s?.lifecycle==='reference'?'歷史阻擋：':'')+t.blocker));
    if(deps.length){const dep=section('前置任務');deps.forEach(id=>{const x=state.tasks.find(y=>y.id===id);dep.append(button(title(x),'corner-down-right',()=>openTask(id),'dependency'));});box.append(dep);}
    const reference=s?.lifecycle==='reference';
    const check=section(reference?'歷史檢核（前置參考）':'檢核項目');t.steps.forEach(st=>{const label=el('label','step'),input=el('input');input.type='checkbox';input.checked=st.done;input.disabled=locked||Boolean(t.archived)||reference;input.dataset.step=st.id;input.addEventListener('change',()=>{if(!change(()=>M.check(state,t.id,st.id,input.checked,meta(input.checked?'勾選檢核':'取消檢核'))))input.checked=st.done;});label.append(input,el('span','',st.text));check.append(label);});
    const finish=button(t.status==='done'?'已完成':'標記完成','check-check',()=>change(()=>M.update(state,t.id,{status:'done'},meta('標記完成'))),'primary detail-finish');finish.disabled=locked||t.status==='done'||!M.canFinish(state,t);finish.title=!M.canFinish(state,t)?'完成檢核、前置任務並清除阻擋後可標記完成':'標記完成';check.append(finish);box.append(check);
    if(t.owner==='claude'&&t.status!=='done'){finish.hidden=true;if(!t.archived){const send=button('交接給我確認','arrow-right-left',()=>{if(!leaveDraft())return;$('handoff-form').dataset.task=t.id;$('handoff-summary').value='';$('handoff-evidence').value=t.source;$('handoff-error').hidden=true;handoffStart=handoffValues();$('handoff-dialog').showModal();},'primary detail-finish');send.disabled=locked||!t.steps.filter(x=>x.id!==t.handoff?.reviewStepId).every(x=>x.done)||M.blockers(state,t).length>0||Boolean(t.blocker.trim());check.append(send);}}
    if(reference)check.querySelectorAll('button').forEach(b=>{b.disabled=true;});
    if(s&&s.issue)renderAce(t,s,box);
    const notes=section('備註');state.notes.filter(n=>n.taskId===t.id).forEach(n=>{const entry=el('article','note');entry.append(el('small','',n.author+' · '+new Date(n.createdAt).toLocaleString('zh-TW')),el('p','',n.text));notes.append(entry);});
    const form=el('form','note-form'),area=el('textarea');area.id='note-text';area.value=draft;area.maxLength=4000;area.placeholder='新增備註';area.setAttribute('aria-label','新增備註');area.required=true;
    const actions=el('div','note-actions'),who=el('select');who.setAttribute('aria-label','備註作者');for(const [value,name]of Object.entries(ownerNames)){const opt=el('option','',name);opt.value=value;who.append(opt);}who.value=t.owner;
    const save=button('新增備註','plus',()=>{},'');save.type='submit';save.disabled=locked||Boolean(t.archived);area.disabled=save.disabled;actions.append(who,save);form.append(area,actions);form.addEventListener('submit',e=>{e.preventDefault();if(!area.value.trim())return;const text=area.value.trim();area.value='';if(!change(()=>M.note(state,t.id,{id:'N-'+crypto.randomUUID(),author:ownerNames[who.value],text,createdAt:new Date().toISOString()},meta('新增備註'))))area.value=text;});notes.append(form);box.append(notes);
    const source=section('來源');source.append(el('p','source',t.source));box.append(source);
    const audit=state.audit.filter(a=>a.taskId===t.id).slice(-5).reverse();if(audit.length){const history=section('更新紀錄'),ul=el('ul','history');audit.forEach(a=>ul.append(el('li','',new Date(a.at).toLocaleString('zh-TW')+' · '+a.action)));history.append(ul);box.append(history);}
    document.dispatchEvent(new CustomEvent('km-task-selected',{detail:{id:t.id}}));
  }
  // ---- Ace report dialog: draft URL only; the user clicks the link and submits on GitHub ----
  function aceValues(){return JSON.stringify(['result','digest','scope','repro','evidence','gaps'].map(k=>$('ace-'+k).value).concat([$('ace-mismatch').checked]));}
  function openAce(id){aceTask=id;$('ace-form').reset();$('ace-task').value=id+' · '+(sub(id)?.item||'');$('ace-pack').value=C.reviewPack.version;$('ace-digest').value=M.packFrozen(C.reviewPack)?C.reviewPack.digest:'';$('ace-error').hidden=true;$('ace-link').hidden=true;$('ace-link').removeAttribute('href');$('ace-mismatch-row').hidden=true;$('ace-frozen').textContent=M.packFrozen(C.reviewPack)?'固定版本 '+C.reviewPack.digest:'驗收包digest尚待整合者填入；目前只能匯出JSON，不能產生Issue草稿。';aceStart=aceValues();$('ace-dialog').showModal();icons();}
  function aceRecord(){return{subitemId:aceTask,result:$('ace-result').value,packDigest:$('ace-digest').value.trim().toLowerCase(),scope:$('ace-scope').value.trim(),repro:$('ace-repro').value.trim(),evidence:$('ace-evidence').value.trim(),gaps:$('ace-gaps').value.trim(),allowMismatch:$('ace-mismatch').checked,ownerApproval:false};}
  function aceFail(e){$('ace-error').hidden=false;$('ace-error').textContent=message(e);if(e.message==='VERSION_MISMATCH')$('ace-mismatch-row').hidden=false;}
  $('ace-form').addEventListener('submit',e=>{e.preventDefault();$('ace-error').hidden=true;try{const r=aceRecord(),out=M.aceIssue(repo,C,r),link=$('ace-link');link.href=out.url;link.hidden=false;link.dataset.result=r.result;link.dataset.mismatch=String(out.mismatch);$('ace-status').textContent='草稿連結已產生。點選後在GitHub自行送出；是否建立成功以GitHub為準。手冊狀態：待覆核。';}catch(err){aceFail(err);}});
  $('ace-link').addEventListener('click',()=>{try{const r=aceRecord(),store=M.aceReports(localStorage.getItem(ACE_KEY));store.reports.push({id:'ACE-'+crypto.randomUUID(),subitemId:r.subitemId,result:r.result,packVersion:C.reviewPack.version,packDigest:r.packDigest,mismatch:$('ace-link').dataset.mismatch==='true',at:new Date().toISOString(),issueLink:'',handbookStatus:'待覆核'});const raw=JSON.stringify(store);localStorage.setItem(ACE_KEY,raw);if(localStorage.getItem(ACE_KEY)!==raw)throw Error('BACKUP_VERIFY_FAILED');renderDetail();icons();}catch(err){aceFail(err);}});
  $('ace-export').addEventListener('click',()=>{try{const r=aceRecord();M.aceRecord(C,{...r,packDigest:r.packDigest||'0'.repeat(64)});const data={format:'KM_ACE_REPORT_V1',...r,itemId:sub(aceTask).item,packVersion:C.reviewPack.version,packFrozen:M.packFrozen(C.reviewPack),handbookDigest:C.reviewPack.digest,catalogVersion:C.version,exportedAt:new Date().toISOString(),handbookStatus:'待覆核'};const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'})),a=el('a');a.href=url;a.download='km-ace-report-'+aceTask+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(err){aceFail(err);}});
  $('ace-record-link').addEventListener('click',()=>{try{const value=M.aceIssueLink(repo,$('ace-issue-url').value.trim()),store=M.aceReports(localStorage.getItem(ACE_KEY)),last=store.reports.filter(r=>r.subitemId===aceTask).at(-1);if(!last)throw Error('NO_REPORT');last.issueLink=value;localStorage.setItem(ACE_KEY,JSON.stringify(store));$('ace-status').textContent='已記錄Issue連結；手冊狀態仍為待覆核。';renderDetail();icons();}catch(err){aceFail(err);}});
  function formValues(){return JSON.stringify(['title','owner','participants','priority','phase','status','description','steps','blocker','source'].map(k=>$('edit-'+k).value));}
  function openEdit(t){
    if(!leaveDraft())return;editId=t?.id||null;$('task-dialog-title').textContent=t?'編輯任務':'新增任務';
    const defaults={title:'',owner:owner==='claude'?'claude':'owner',participants:owner==='claude'?'claude':'owner',priority:'P1',phase:'prepare',status:'ready',description:'',blocker:'',source:'Owner 本機新增'};
    for(const k of Object.keys(defaults))$('edit-'+k).value=t?(k==='participants'?t.participants||t.owner:t[k]):defaults[k];$('legacy-joint').hidden=!(t&&t.participants==='joint');$('edit-steps').value='';$('steps-label').firstChild.textContent=t?'追加檢核項目':'檢核項目（每行一項）';$('edit-error').hidden=true;formStart=formValues();$('task-dialog').showModal();icons();
  }
  $('task-form').addEventListener('submit',e=>{
    e.preventDefault();try{const patch={};for(const k of ['title','owner','participants','priority','phase','status','description','blocker','source'])patch[k]=$('edit-'+k).value.trim();
      const steps=$('edit-steps').value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean).map(text=>({id:'S-'+crypto.randomUUID(),text,done:false}));let next;
      if(editId){next=steps.length?M.appendSteps(state,editId,steps,meta('追加檢核')):state;next=M.update(next,editId,patch,meta('編輯任務'));}
      else{const id='TASK-'+crypto.randomUUID();next=M.add(state,{...patch,id,steps,dependsOn:[],archived:false},meta('新增任務'));selected=id;attention='';owner='all';item='';status='';query='';$('status').value='';$('search').value='';archived=false;}
      if(persist(next)){$('task-dialog').close();toast('任務已更新');}
    }catch(err){$('edit-error').hidden=false;$('edit-error').textContent=message(err);}
  });
  $('handoff-form').addEventListener('submit',e=>{e.preventDefault();try{const id=e.currentTarget.dataset.task,next=M.handoff(state,id,$('handoff-summary').value.trim(),$('handoff-evidence').value.trim(),meta('Claude候選交接給我'));if(persist(next)){$('handoff-dialog').close();openTask(id);toast('已移至我的任務，等待確認');}}catch(err){$('handoff-error').hidden=false;$('handoff-error').textContent=message(err);}});
  function handoffValues(){return JSON.stringify([$('handoff-summary').value,$('handoff-evidence').value]);}
  function closeDialog(d){if(((d.id==='task-dialog'&&formValues()!==formStart)||(d.id==='handoff-dialog'&&handoffValues()!==handoffStart)||(d.id==='ace-dialog'&&aceValues()!==aceStart))&&!confirm('尚有未儲存的內容，確定離開？'))return;d.close();}
  document.querySelectorAll('[data-close]').forEach(b=>b.addEventListener('click',()=>closeDialog($(b.dataset.close))));
  for(const id of ['task-dialog','handoff-dialog','ace-dialog'])$(id).addEventListener('cancel',e=>{e.preventDefault();closeDialog($(id));});
  document.querySelectorAll('[data-owner]').forEach(b=>b.addEventListener('click',()=>{if(!leaveDraft())return;attention='';owner=b.dataset.owner;render();}));
  $('decision-filter').addEventListener('click',()=>focusAttention('decision'));$('review-filter').addEventListener('click',()=>focusAttention('review'));$('today-filter').addEventListener('click',()=>focusAttention('today'));
  $('next-attention').addEventListener('click',()=>{const decisions=M.decisions(state).filter(inRoadmapScope),today=todayTasks(),list=attention==='review'?reviewTasks():attention==='today'?today:today.length?today:decisions.length?decisions:reviewTasks();if(!list.length)return;const index=list.findIndex(t=>t.id===selected);openTask(list[(index+1)%list.length].id);});
  $('search').addEventListener('input',()=>{query=$('search').value.trim().toLowerCase();render();});$('status').addEventListener('change',()=>{if(!leaveDraft())return;status=$('status').value;render();});
  $('archived').addEventListener('click',()=>{if(!leaveDraft())return;archived=!archived;render();});$('clear-filter').addEventListener('click',()=>{roadmapStage='';attention='';query='';status='';item='';$('search').value='';$('status').value='';render();});$('add-task').addEventListener('click',()=>openEdit(null));
  $('roadmap-reset').addEventListener('click',()=>{if(!leaveDraft())return;showBacklog=false;selectStage('');});
  $('show-backlog').addEventListener('change',()=>{if(!leaveDraft()){$('show-backlog').checked=showBacklog;return;}showBacklog=$('show-backlog').checked;roadmapStage='';item='';render();});
  $('expand-all').addEventListener('click',()=>{const all=itemOrder();if(all.every(id=>expanded.has(id)))all.forEach(id=>expanded.delete(id));else all.forEach(id=>expanded.add(id));render();});
  $('export').addEventListener('click',()=>{const raw=locked&&baseRaw!==null?baseRaw:JSON.stringify(state,null,2),url=URL.createObjectURL(new Blob([raw],{type:'application/json'})),a=el('a');a.href=url;a.download='kitchen-mama-one-tasks-'+new Date().toISOString().slice(0,10)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
  $('import').addEventListener('click',()=>{if(locked){toast('請先匯出並重新載入。');return;}if(leaveDraft())$('import-file').click();});
  function importIntoFreshWorkspace(raw){
    const fresh=state.revision==='initial'&&!state.notes.length&&!state.audit.length&&JSON.stringify(state.tasks)===JSON.stringify(M.initial(C).tasks);
    if(!fresh||locked||memoryOnly)return false;
    const original=M.parse(raw),next=M.migrate(original,C,crypto.randomUUID(),{legacyChecklist:true}).state;
    const key='km.one.tasks.before-workspace-migration.'+crypto.randomUUID(),backup=JSON.stringify({incoming:raw,before:baseRaw,target:C.version});
    localStorage.setItem(key,backup);if(localStorage.getItem(key)!==backup)throw Error('BACKUP_VERIFY_FAILED');
    if(persist(next))toast('工作區已移植；備註、個人操作及移植前備份保留');return true;
  }
  function showImport(){const rows=M.preview(state,incoming),box=$('import-preview');$('import-title').textContent=incomingCatalog?'核對最新任務':'匯入核對';box.replaceChildren(el('p','import-summary','新增 '+rows.filter(r=>r.kind==='new').length+' · 相同 '+rows.filter(r=>r.kind==='same').length+' · 衝突 '+rows.filter(r=>r.kind==='conflict').length));
    if(incoming.catalogVersion!==state.catalogVersion)box.append(el('p','error','任務版本不同：本機 '+state.catalogVersion+' ／ 來源 '+incoming.catalogVersion+'。'));
    rows.filter(r=>r.kind!=='same').forEach(r=>{const line=el('div','merge-row');line.append(el('span','',incoming.tasks.find(t=>t.id===r.id).title+' · '+r.id));if(r.kind==='conflict'){const choice=el('select');choice.dataset.merge=r.id;choice.setAttribute('aria-label',r.id+'衝突處理');for(const [value,text]of [['local','保留本機'],['incoming','採用匯入']]){const option=el('option','',text);option.value=value;choice.append(option);}line.append(choice);}else line.append(el('span','status-tag','新增'));box.append(line);});$('import-dialog').showModal();
  }
  $('import-file').addEventListener('change',async e=>{try{const file=e.target.files[0];if(!file)return;if(file.size>2000000)throw Error('IMPORT_SIZE');const raw=await file.text();incoming=M.parse(raw);if(importIntoFreshWorkspace(raw))return;incomingCatalog=false;showImport();}catch(err){toast(message(err));}finally{e.target.value='';}});
  $('catalog-update').addEventListener('click',()=>{if(!leaveDraft())return;incoming=M.initial(C);incomingCatalog=true;showImport();});
  $('catalog-preview').addEventListener('click',()=>$('catalog-update').click());
  $('catalog-sync').addEventListener('click',()=>{if(!leaveDraft())return;refreshCatalogOnce(true);render();});
  $('catalog-rollback').addEventListener('click',rollback);
  $('catalog-refresh-backup').addEventListener('click',()=>{if(!refreshRecord)return;const a=document.createElement('a'),url=URL.createObjectURL(new Blob([refreshRecord.raw],{type:'application/json'}));a.href=url;a.download='km-one-tasks-before-refresh-'+C.version+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
  $('confirm-import').addEventListener('click',()=>{const choices={};document.querySelectorAll('[data-merge]').forEach(n=>choices[n.dataset.merge]=n.value);if(change(()=>{const next=M.merge(state,incoming,choices,crypto.randomUUID());if(incomingCatalog)next.catalogVersion=C.version;return next;})){if(incomingCatalog&&refreshRecord&&refreshRecord.kept){refreshRecord={...refreshRecord,reviewed:true};saveRecord();render();}$('import-dialog').close();toast('任務已合併');}});
  window.addEventListener('beforeunload',e=>{if(hasDraft()||($('task-dialog').open&&formValues()!==formStart)||($('handoff-dialog').open&&handoffValues()!==handoffStart)||($('ace-dialog').open&&aceValues()!==aceStart)){e.preventDefault();e.returnValue='';}});
  render();
  const entryParams=new URLSearchParams(window.location.search),entryTasks=entryParams.getAll('task');
  if(entryTasks.length===0&&C.roadmap.stages.some(s=>s.id===entryParams.get('stage')))selectStage(entryParams.get('stage'));
  if(entryTasks.length===1&&/^[-A-Za-z0-9_]{1,90}$/.test(entryTasks[0])){
    const target=state.tasks.find(t=>t.id===entryTasks[0]&&!t.archived);
    if(target){openTask(target.id);if(entryParams.get('report')==='ace'&&sub(target.id)?.issue)openAce(target.id);}
    else toast('找不到指定任務；原工作區未變更。');
  }
})();
