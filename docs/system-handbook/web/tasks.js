(function(){
  'use strict';
  const M=window.KMTaskModel,C=window.KMTaskCatalog,$=id=>document.getElementById(id);
  const statusNames={ready:'待開始',doing:'進行中',review:'待確認',done:'已完成',blocked:'阻擋'};
  const ownerNames={owner:'我',claude:'Claude'},participantNames={...ownerNames,joint:'共同'},phaseNames={prepare:'環境整備',contract:'動作與契約',server:'Server 遷移'};
  const phases=['prepare','contract','server'],phaseIcons=['compass','list-checks','rocket'];
  let state=M.initial(C),baseRaw=null,memoryOnly=false,locked=false,selected=null,owner='owner',phase='',query='',status='',archived=false,editId=null,formStart='',handoffStart='',incoming=null,incomingCatalog=false,toastTimer,attention='',spotlightTimer,refreshRecord=null;
  const refreshBackupKey='km.one.tasks.before-catalog-refresh.'+C.version;
  function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;}
  function icon(name){const n=el('i');n.dataset.lucide=name;return n;}
  function icons(){window.lucide?.createIcons();}
  function button(label,name,action,cls='icon-button'){const n=el('button',cls,['icon-button','chapter','task-row'].includes(cls)?undefined:label);n.type='button';n.title=label;n.setAttribute('aria-label',label);if(name)n.prepend(icon(name));n.addEventListener('click',action);return n;}
  function toast(text){$('toast').textContent=text;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>{$('toast').hidden=true;},3800);}
  const errors={HANDOFF_REQUIRED:'Claude候選完成後請先交接給我確認。',HANDOFF_NOT_READY:'請先完成候選檢核、前置任務並清除阻擋。',HANDOFF_NOT_AVAILABLE:'這項任務目前無法交接。',DEPENDENCIES_NOT_DONE:'尚有依賴任務或阻擋原因未解除。',INCOMPLETE_CHECKLIST:'請先完成全部檢核項目。',DEPENDENCY_CYCLE:'依賴關係形成循環，未匯入。',UNKNOWN_DEPENDENCY:'缺少依賴任務，未匯入。',NOTE_CONFLICT:'備註ID內容衝突，未匯入。',IMPORT_SIZE:'檔案超過2MB。',INVALID_TEXT:'欄位空白或長度超出限制。'};
  function message(e){return errors[e.message]||'操作未完成：'+e.message;}
  function warning(text){$('storage-warning').hidden=false;$('storage-warning').textContent=text;}
  try{baseRaw=localStorage.getItem(M.KEY);if(baseRaw)state=M.parse(baseRaw);}
  catch(e){if(baseRaw!==null){locked=true;warning('本機任務資料無法解析，原資料未覆寫。請先匯出原始備份後檢查。');}else{memoryOnly=true;warning('瀏覽器未提供本機儲存；本次變更僅留在記憶體，離開前請匯出。');}}
  function refreshCatalogOnce(force=false){
    if(locked||memoryOnly||!baseRaw||C.managedRefresh!=='owner-approved-20261221')return;
    const legacyChecklist=/^one-tasks-[a-f0-9]{7,40}-\d{8}(?:-v\d+)?$/.test(state.catalogVersion);
    const prior=legacyChecklist||/^one-tasks-(?:\d{8}(?:-v\d+)?|v\d+)$/.test(state.catalogVersion);
    try{
      const saved=localStorage.getItem(refreshBackupKey);
      if(saved){const record=JSON.parse(saved);M.parse(record.raw);refreshRecord={...record,applied:record.applied||state.revision===record.targetRevision};if(refreshRecord.applied&&!force&&state.catalogVersion===C.version)return;}
      if((!prior&&!force)||state.catalogVersion===C.version)return;
      const result=M.refreshUntouched(state,C,crypto.randomUUID(),{legacyChecklist}),record={raw:baseRaw,target:C.version,targetRevision:result.state.revision,applied:false,updated:result.updated.length,added:result.added.length,kept:result.kept.length};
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
  function filtered(){return state.tasks.filter(t=>Boolean(t.archived)===archived&&(owner==='all'||(owner==='joint'?(t.participants||t.owner)==='joint':t.owner===owner))&&(!attention||(attention==='decision'?M.decisions(state):reviewTasks()).some(x=>x.id===t.id))&&(!phase||t.phase===phase)&&(!status||t.status===status)&&(!query||[t.title,t.id,t.source,t.description,t.handoff?.summary||'',...t.steps.map(s=>s.text)].join(' ').toLowerCase().includes(query)));}
  function reviewTasks(){return state.tasks.filter(t=>!t.archived&&t.owner==='owner'&&t.status==='review'&&!t.decision);}
  function spotlight(){const box=$('task-detail');clearTimeout(spotlightTimer);box.classList.remove('attention-target');void box.offsetWidth;box.classList.add('attention-target');box.tabIndex=-1;box.focus({preventScroll:true});box.scrollIntoView({behavior:'auto',block:'start'});spotlightTimer=setTimeout(()=>box.classList.remove('attention-target'),2200);}
  function openTask(id){if(!leaveDraft())return;attention='';owner='owner';phase='';status='';query='';archived=false;$('search').value='';$('status').value='';select(id);spotlight();}
  function focusAttention(kind){if(!leaveDraft())return;attention=attention===kind?'':kind;owner='owner';phase='';status='';query='';archived=false;$('search').value='';$('status').value='';selected=null;render();$('task-list').scrollIntoView({behavior:'auto',block:'start'});}
  function select(id){if(id!==selected&&!leaveDraft())return;selected=id;render();if(innerWidth<=680)$('task-detail').scrollIntoView({behavior:'auto',block:'start'});}
  function tag(t){return el('span','status-tag '+t.status,statusNames[t.status]);}
  function render(){
    $('save-state').textContent=locked?'寫入已暫停':memoryOnly?'僅此頁暫存':'本機紀錄';
    $('catalog-update').hidden=state.catalogVersion===C.version;$('catalog-update').disabled=locked;
    $('catalog-notice').hidden=state.catalogVersion===C.version;$('catalog-preview').disabled=locked;
    $('catalog-installed').textContent='目前 '+state.tasks.length+' 項 · '+state.catalogVersion+' ／ 最新 '+C.tasks.length+' 項 · '+C.version;
    $('catalog-sync').disabled=locked||memoryOnly;
    $('baseline-pin').textContent=C.pin.slice(0,8);$('catalog-version').textContent=state.catalogVersion+(state.catalogVersion!==C.version?' ／ 最新 '+C.version:'');
    $('catalog-refresh-result').hidden=!refreshRecord;
    if(refreshRecord)$('catalog-refresh-summary').textContent=refreshRecord.applied?'已整理新增 '+refreshRecord.added+' 項、更新 '+refreshRecord.updated+' 項'+(refreshRecord.kept?'；'+refreshRecord.kept+' 項個人修改保留':'；個人備註與原始備份保留'):'整理前備份已保留；上次更新未確認，請核對最新任務';
    for(const key of ['owner','claude'])$(key+'-count').textContent=state.tasks.filter(t=>!t.archived&&t.owner===key).length;
    $('joint-count').textContent=state.tasks.filter(t=>!t.archived&&(t.participants||t.owner)==='joint').length;
    const pending=M.notifications(state),inbox=$('handoff-inbox');inbox.hidden=!pending.length;inbox.replaceChildren();
    if(pending.length){const heading=el('div','inbox-heading');heading.append(icon('bell-ring'),el('strong','',pending.length+' 項候選待你確認'));inbox.append(heading);pending.forEach(t=>inbox.append(button(t.title,'arrow-right',()=>openTask(t.id),'inbox-task')));}
    const decisionCount=M.decisions(state).length,reviewCount=reviewTasks().length;
    $('attention-dock').hidden=!(decisionCount||reviewCount);$('decision-count').textContent=decisionCount;$('review-count').textContent=reviewCount;
    $('decision-filter').setAttribute('aria-pressed',String(attention==='decision'));$('review-filter').setAttribute('aria-pressed',String(attention==='review'));
    $('next-attention').disabled=!(attention==='review'?reviewCount:decisionCount||reviewCount);
    document.querySelectorAll('[data-owner]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.owner===owner)));
    $('archived').setAttribute('aria-pressed',String(archived));
    const chapters=$('chapters');chapters.replaceChildren();
    phases.forEach((p,i)=>{const list=state.tasks.filter(t=>!t.archived&&t.phase===p),done=list.filter(t=>t.status==='done'&&M.canFinish(state,t)).length;
      const b=button(phaseNames[p],null,()=>{if(!leaveDraft())return;phase=phase===p?'':p;render();},'chapter');b.setAttribute('aria-pressed',String(phase===p));
      const emblem=el('span','chapter-emblem');emblem.dataset.number=String(i+1).padStart(2,'0');emblem.append(icon(phaseIcons[i]));
      const copy=el('span','chapter-copy');copy.append(el('strong','',phaseNames[p]),el('small','',done+' / '+list.length+' 已完成'));
      const meter=el('progress','chapter-meter');meter.max=list.length||1;meter.value=done;meter.setAttribute('aria-label',phaseNames[p]+'完成數');copy.append(meter);b.append(emblem,copy);chapters.append(b);
    });
    const list=filtered();if(!list.some(t=>t.id===selected))selected=list[0]?.id||null;
    $('list-count').textContent=list.length+' 項任務'+(archived?' · 已封存':'');$('completion-count').textContent=list.filter(t=>t.status==='done'&&M.canFinish(state,t)).length+' 項完成';
    $('task-list').replaceChildren();$('empty').hidden=Boolean(list.length);
    list.forEach((t,i)=>{const row=button(t.title,null,()=>select(t.id),'task-row');row.dataset.task=t.id;row.setAttribute('aria-current',String(t.id===selected));
      if(t.decision&&!t.decision.choice&&t.owner==='owner'&&t.status!=='done'&&!t.archived){row.classList.add('needs-decision');row.dataset.attention='decision';}
      else if(t.owner==='owner'&&t.status==='review'&&!t.archived)row.dataset.attention='review';
      const body=el('span'),metaLine=el('span','task-meta');metaLine.append(el('span','priority '+t.priority.toLowerCase(),t.priority),el('span','',t.id),el('span','',participantNames[t.participants||t.owner]),el('span','', 'Owner: '+ownerNames[t.owner]));body.append(el('span','task-title',t.title),metaLine);
      const end=el('span','task-end');end.append(tag(t),el('span','task-fraction',t.steps.filter(s=>s.done).length+' / '+t.steps.length));row.append(el('span','task-number',String(i+1).padStart(2,'0')),body,end);$('task-list').append(row);
    });
    renderDetail();$('add-task').disabled=locked;icons();
  }
  function section(title){const n=el('section','detail-section');n.append(el('h3','',title));return n;}
  function renderDetail(){
    const box=$('task-detail'),draft=box.dataset.task===selected?$('note-text')?.value||'':'';box.dataset.task=selected||'';box.replaceChildren();const t=state.tasks.find(t=>t.id===selected);if(!t){box.append(el('p','description','選擇任務'));return;}
    const head=el('div','detail-top'),tools=el('div','detail-tools');
    tools.append(button('編輯任務','pencil',()=>openEdit(t)),button(t.archived?'還原任務':'封存任務',t.archived?'archive-restore':'archive',()=>{if(leaveDraft()&&confirm(t.archived?'還原這項任務？':'封存這項任務？'))change(()=>M.update(state,t.id,{archived:!t.archived,status:t.status==='done'?'review':t.status},meta(t.archived?'還原':'封存')));}));
    tools.querySelectorAll('button').forEach(b=>b.disabled=locked);head.append(tag(t),tools);box.append(head,el('div','detail-id',t.id+' · '+participantNames[t.participants||t.owner]+' · Owner: '+ownerNames[t.owner]),el('h2','',t.title));
    if(t.description)box.append(el('p','description',t.description));
    const handoffFiles={
      'ONE-C-20':[['逐頁互動事件','LG/EVENTS-BY-PAGE.md'],['角色權限工作表 CSV','LG/EVENTS-BY-PAGE.csv'],['工程接線待查清單','LG/UNKNOWN-295-ENGINEERING.csv']],
      'ONE-C-06':[['DB檢查包入口','LF/pack/START-HERE.md'],['工程師回覆表','LF/pack/ENGINEER-REPLY.csv']]
    };
    if(handoffFiles[t.id]){const links=section('交接檔案');links.classList.add('handoff-links');for(const[label,path]of handoffFiles[t.id]){const a=el('a','dependency',label);a.prepend(icon('file-text'));a.href=(window.KMDelivery?.evidenceRoot||'../../../outputs/phase2-ship-actor-source-gate-20261221/')+path;a.target='_blank';a.rel='noopener';links.append(a);}box.append(links);}
    if(t.technicalReview){const r=t.technicalReview,h=section('Codex 技術覆核'),names={passed:'技術通過',partial:'部分覆核',changes_requested:'退回補正'};h.classList.add('technical-review');h.append(el('strong','technical-verdict '+r.verdict,names[r.verdict]),el('p','description',r.scope),el('p','source',r.evidence),el('p','source',r.authority));box.append(h);}
    if(t.decision){const d=section('需要你定調'),form=el('form','decision-form'),fieldset=el('fieldset'),legend=el('legend','',t.decision.question);fieldset.append(legend);fieldset.disabled=locked||Boolean(t.archived)||t.owner!=='owner'||t.status==='done';t.decision.options.forEach(o=>{const label=el('label','decision-option'),input=el('input');input.type='radio';input.name='decision';input.value=o.id;input.checked=t.decision.choice===o.id;input.required=true;label.append(input,el('span','',o.label));fieldset.append(label);});const save=button('記錄決策','check',()=>{},'primary');save.type='submit';save.disabled=fieldset.disabled;form.append(fieldset,save);form.addEventListener('submit',e=>{e.preventDefault();const value=new FormData(form).get('decision');if(typeof value==='string'&&change(()=>M.decide(state,t.id,value,meta('記錄決策：'+value))))toast('已記錄決策，尚未套用業務系統');});d.append(form,el('p','source',t.decision.choice?'已記錄 · 尚未套用業務系統':'尚未選擇'));box.append(d);}
    if(t.decision&&t.status==='done'){const f=box.querySelector('.decision-form'),s=f.closest('section');s.querySelector('h3').textContent='已定調';f.querySelector('button').hidden=true;s.querySelector('.source').textContent='決策已記錄 · 工程套用另列';f.querySelectorAll('.decision-option').forEach(label=>{label.hidden=!label.querySelector('input').checked;});}
    if(t.handoff){const h=section('Claude → 我'),received=button(t.handoff.acknowledged?'已讀':'標記已讀','mail-check',()=>change(()=>M.acknowledge(state,t.id,meta('交接通知已讀'))),'');received.disabled=locked||t.handoff.acknowledged||t.owner!=='owner'||Boolean(t.archived);h.append(el('p','description',t.handoff.summary),el('p','source',t.handoff.evidence),received);box.append(h);}
    const deps=M.blockers(state,t);if(t.blocker)box.append(el('div','blocked-reason',t.blocker));
    if(deps.length){const dep=section('前置任務');deps.forEach(id=>{const item=state.tasks.find(x=>x.id===id);dep.append(button(item.title,'corner-down-right',()=>{if(!leaveDraft())return;owner='all';phase='';status='';query='';$('search').value='';$('status').value='';archived=Boolean(item.archived);select(id);},'dependency'));});box.append(dep);}
    const check=section('檢核項目');t.steps.forEach(s=>{const label=el('label','step'),input=el('input');input.type='checkbox';input.checked=s.done;input.disabled=locked||Boolean(t.archived);input.dataset.step=s.id;input.addEventListener('change',()=>{if(!change(()=>M.check(state,t.id,s.id,input.checked,meta(input.checked?'勾選檢核':'取消檢核'))))input.checked=s.done;});label.append(input,el('span','',s.text));check.append(label);});
    const finish=button(t.status==='done'?'已完成':'標記完成','check-check',()=>change(()=>M.update(state,t.id,{status:'done'},meta('標記完成'))),'primary detail-finish');finish.disabled=locked||t.status==='done'||!M.canFinish(state,t);finish.title=!M.canFinish(state,t)?'完成檢核、前置任務並清除阻擋後可標記完成':'標記完成';check.append(finish);box.append(check);
    if(t.owner==='claude'&&t.status!=='done'){finish.hidden=true;if(!t.archived){const send=button('交接給我確認','arrow-right-left',()=>{if(!leaveDraft())return;$('handoff-form').dataset.task=t.id;$('handoff-summary').value='';$('handoff-evidence').value=t.source;$('handoff-error').hidden=true;handoffStart=handoffValues();$('handoff-dialog').showModal();},'primary detail-finish');send.disabled=locked||!t.steps.filter(s=>s.id!==t.handoff?.reviewStepId).every(s=>s.done)||M.blockers(state,t).length>0||Boolean(t.blocker.trim());check.append(send);}}
    const notes=section('備註');state.notes.filter(n=>n.taskId===t.id).forEach(n=>{const entry=el('article','note');entry.append(el('small','',n.author+' · '+new Date(n.createdAt).toLocaleString('zh-TW')),el('p','',n.text));notes.append(entry);});
    const form=el('form','note-form'),area=el('textarea');area.id='note-text';area.value=draft;area.maxLength=4000;area.placeholder='新增備註';area.setAttribute('aria-label','新增備註');area.required=true;
    const actions=el('div','note-actions'),who=el('select');who.setAttribute('aria-label','備註作者');for(const [value,name]of Object.entries(ownerNames)){const opt=el('option','',name);opt.value=value;who.append(opt);}who.value=t.owner;
    const save=button('新增備註','plus',()=>{},'');save.type='submit';save.disabled=locked||Boolean(t.archived);area.disabled=save.disabled;actions.append(who,save);form.append(area,actions);form.addEventListener('submit',e=>{e.preventDefault();if(!area.value.trim())return;const text=area.value.trim();area.value='';if(!change(()=>M.note(state,t.id,{id:'N-'+crypto.randomUUID(),author:ownerNames[who.value],text,createdAt:new Date().toISOString()},meta('新增備註'))))area.value=text;});notes.append(form);box.append(notes);
    const source=section('來源');source.append(el('p','source',t.source));box.append(source);
    const audit=state.audit.filter(a=>a.taskId===t.id).slice(-5).reverse();if(audit.length){const history=section('更新紀錄'),ul=el('ul','history');audit.forEach(a=>ul.append(el('li','',new Date(a.at).toLocaleString('zh-TW')+' · '+a.action)));history.append(ul);box.append(history);}
    document.dispatchEvent(new CustomEvent('km-task-selected',{detail:{id:t.id}}));
  }
  function formValues(){return JSON.stringify(['title','owner','participants','priority','phase','status','description','steps','blocker','source'].map(k=>$('edit-'+k).value));}
  function openEdit(t){
    if(!leaveDraft())return;editId=t?.id||null;$('task-dialog-title').textContent=t?'編輯任務':'新增任務';
    const defaults={title:'',owner:owner==='claude'?'claude':'owner',participants:owner==='all'?'owner':owner,priority:'P1',phase:phase||'prepare',status:'ready',description:'',blocker:'',source:'Owner 本機新增'};
    for(const k of Object.keys(defaults))$('edit-'+k).value=t?(k==='participants'?t.participants||t.owner:t[k]):defaults[k];$('edit-steps').value='';$('steps-label').firstChild.textContent=t?'追加檢核項目':'檢核項目（每行一項）';$('edit-error').hidden=true;formStart=formValues();$('task-dialog').showModal();icons();
  }
  $('task-form').addEventListener('submit',e=>{
    e.preventDefault();try{const patch={};for(const k of ['title','owner','participants','priority','phase','status','description','blocker','source'])patch[k]=$('edit-'+k).value.trim();
      const steps=$('edit-steps').value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean).map(text=>({id:'S-'+crypto.randomUUID(),text,done:false}));let next;
      if(editId){next=steps.length?M.appendSteps(state,editId,steps,meta('追加檢核')):state;next=M.update(next,editId,patch,meta('編輯任務'));}
      else{const id='TASK-'+crypto.randomUUID();next=M.add(state,{...patch,id,steps,dependsOn:[],archived:false},meta('新增任務'));selected=id;attention='';owner=patch.owner;phase='';status='';query='';$('status').value='';$('search').value='';archived=false;}
      if(persist(next)){$('task-dialog').close();toast('任務已更新');}
    }catch(err){$('edit-error').hidden=false;$('edit-error').textContent=message(err);}
  });
  $('handoff-form').addEventListener('submit',e=>{e.preventDefault();try{const id=e.currentTarget.dataset.task,next=M.handoff(state,id,$('handoff-summary').value.trim(),$('handoff-evidence').value.trim(),meta('Claude候選交接給我'));if(persist(next)){$('handoff-dialog').close();openTask(id);toast('已移至我的任務，等待確認');}}catch(err){$('handoff-error').hidden=false;$('handoff-error').textContent=message(err);}});
  function handoffValues(){return JSON.stringify([$('handoff-summary').value,$('handoff-evidence').value]);}
  function closeDialog(d){if(((d.id==='task-dialog'&&formValues()!==formStart)||(d.id==='handoff-dialog'&&handoffValues()!==handoffStart))&&!confirm('尚有未儲存的任務內容，確定離開？'))return;d.close();}
  document.querySelectorAll('[data-close]').forEach(b=>b.addEventListener('click',()=>closeDialog($(b.dataset.close))));
  $('task-dialog').addEventListener('cancel',e=>{e.preventDefault();closeDialog($('task-dialog'));});
  $('handoff-dialog').addEventListener('cancel',e=>{e.preventDefault();closeDialog($('handoff-dialog'));});
  document.querySelectorAll('[data-owner]').forEach(b=>b.addEventListener('click',()=>{if(!leaveDraft())return;attention='';owner=b.dataset.owner;render();}));
  $('decision-filter').addEventListener('click',()=>focusAttention('decision'));$('review-filter').addEventListener('click',()=>focusAttention('review'));
  $('next-attention').addEventListener('click',()=>{const list=attention==='review'?reviewTasks():M.decisions(state).length?M.decisions(state):reviewTasks();if(!list.length)return;const index=list.findIndex(t=>t.id===selected);openTask(list[(index+1)%list.length].id);});
  $('search').addEventListener('input',()=>{query=$('search').value.trim().toLowerCase();render();});$('status').addEventListener('change',()=>{if(!leaveDraft())return;status=$('status').value;render();});
  $('archived').addEventListener('click',()=>{if(!leaveDraft())return;archived=!archived;render();});$('clear-filter').addEventListener('click',()=>{attention='';query='';status='';phase='';$('search').value='';$('status').value='';render();});$('add-task').addEventListener('click',()=>openEdit(null));
  $('export').addEventListener('click',()=>{const raw=locked&&baseRaw!==null?baseRaw:JSON.stringify(state,null,2),url=URL.createObjectURL(new Blob([raw],{type:'application/json'})),a=el('a');a.href=url;a.download='kitchen-mama-one-tasks-'+new Date().toISOString().slice(0,10)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
  $('import').addEventListener('click',()=>{if(locked){toast('請先匯出並重新載入。');return;}if(leaveDraft())$('import-file').click();});
  function importIntoFreshWorkspace(raw){
    const fresh=state.revision==='initial'&&!state.notes.length&&!state.audit.length&&JSON.stringify(state.tasks)===JSON.stringify(M.initial(C).tasks);
    if(!fresh||locked||memoryOnly)return false;
    const original=M.parse(raw),next=M.refreshUntouched(original,C,crypto.randomUUID(),{legacyChecklist:true}).state;
    const key='km.one.tasks.before-workspace-migration.'+crypto.randomUUID(),backup=JSON.stringify({incoming:raw,before:baseRaw,target:C.version});
    localStorage.setItem(key,backup);if(localStorage.getItem(key)!==backup)throw Error('BACKUP_VERIFY_FAILED');
    if(persist(next))toast('工作區已移植；備註、個人操作及移植前備份保留');return true;
  }
  function showImport(){const rows=M.preview(state,incoming),box=$('import-preview');$('import-title').textContent=incomingCatalog?'核對最新任務':'匯入核對';box.replaceChildren(el('p','import-summary','新增 '+rows.filter(r=>r.kind==='new').length+' · 相同 '+rows.filter(r=>r.kind==='same').length+' · 衝突 '+rows.filter(r=>r.kind==='conflict').length));
    if(incoming.catalogVersion!==state.catalogVersion)box.append(el('p','error','任務版本不同：本機 '+state.catalogVersion+' ／ 來源 '+incoming.catalogVersion+'。'));
    rows.filter(r=>r.kind!=='same').forEach(r=>{const row=el('div','merge-row');row.append(el('span','',incoming.tasks.find(t=>t.id===r.id).title+' · '+r.id));if(r.kind==='conflict'){const choice=el('select');choice.dataset.merge=r.id;choice.setAttribute('aria-label',r.id+'衝突處理');for(const [value,text]of [['local','保留本機'],['incoming','採用匯入']]){const option=el('option','',text);option.value=value;choice.append(option);}row.append(choice);}else row.append(el('span','status-tag','新增'));box.append(row);});$('import-dialog').showModal();
  }
  $('import-file').addEventListener('change',async e=>{try{const file=e.target.files[0];if(!file)return;if(file.size>2000000)throw Error('IMPORT_SIZE');const raw=await file.text();incoming=M.parse(raw);if(importIntoFreshWorkspace(raw))return;incomingCatalog=false;showImport();}catch(err){toast(message(err));}finally{e.target.value='';}});
  $('catalog-update').addEventListener('click',()=>{if(!leaveDraft())return;incoming=M.initial(C);incomingCatalog=true;showImport();});
  $('catalog-preview').addEventListener('click',()=>$('catalog-update').click());
  $('catalog-sync').addEventListener('click',()=>{if(!leaveDraft())return;refreshCatalogOnce(true);render();});
  $('catalog-refresh-backup').addEventListener('click',()=>{if(!refreshRecord)return;const a=document.createElement('a'),url=URL.createObjectURL(new Blob([refreshRecord.raw],{type:'application/json'}));a.href=url;a.download='km-one-tasks-before-refresh-20261221.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
  $('confirm-import').addEventListener('click',()=>{const choices={};document.querySelectorAll('[data-merge]').forEach(n=>choices[n.dataset.merge]=n.value);if(change(()=>{const next=M.merge(state,incoming,choices,crypto.randomUUID());if(incomingCatalog)next.catalogVersion=C.version;return next;})){$('import-dialog').close();toast('任務已合併');}});
  window.addEventListener('beforeunload',e=>{if(hasDraft()||($('task-dialog').open&&formValues()!==formStart)||($('handoff-dialog').open&&handoffValues()!==handoffStart)){e.preventDefault();e.returnValue='';}});
  render();
})();
