(function(root){
  'use strict';
  const FORMAT='KM_ONE_TASKS_V1',KEY='km.one.tasks.workspace.v1';
  const statuses=['ready','doing','review','done','blocked'],owners=['owner','claude'],participants=['owner','claude','joint'],phases=['prepare','contract','server'];
  const copy=value=>JSON.parse(JSON.stringify(value));
  function need(ok,code){if(!ok)throw Error(code);}
  function text(value,max,empty=true){need(typeof value==='string'&&value.length<=max&&(empty||value.trim().length>0),'INVALID_TEXT');return value;}
  function id(value){text(value,90,false);need(/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(value),'INVALID_ID');return value;}
  function validateTask(t){
    need(t&&typeof t==='object'&&!Array.isArray(t),'INVALID_TASK');id(t.id);text(t.title,180,false);
    need(owners.includes(t.owner)&&phases.includes(t.phase)&&statuses.includes(t.status)&&['P0','P1','P2'].includes(t.priority),'INVALID_ENUM');
    need(t.participants===undefined||participants.includes(t.participants),'INVALID_PARTICIPANTS');
    if(t.nextAction!==undefined){const a=t.nextAction;need(a&&typeof a==='object','INVALID_NEXT_ACTION');text(a.actor,120,false);text(a.type,120,false);text(a.text,1500,false);}
    if(t.technicalReview!==undefined){const r=t.technicalReview;need(r&&r.reviewer==='Codex'&&['passed','partial','changes_requested'].includes(r.verdict),'INVALID_TECHNICAL_REVIEW');text(r.at,40,false);text(r.scope,2000,false);text(r.evidence,2000,false);text(r.authority,1000,false);}
    if(t.decision!==undefined){const d=t.decision;need(d&&typeof d==='object'&&!Array.isArray(d),'INVALID_DECISION');text(d.question,1000,false);need(Array.isArray(d.options)&&d.options.length>=2&&d.options.length<=6,'INVALID_DECISION');const keys=new Set();d.options.forEach(o=>{id(o.id);need(!keys.has(o.id),'INVALID_DECISION');keys.add(o.id);text(o.label,300,false);});need(d.choice===''||keys.has(d.choice),'INVALID_DECISION');}
    text(t.description,4000);text(t.blocker,1000);text(t.source,1000);need(typeof t.archived==='boolean'||t.archived===undefined,'INVALID_ARCHIVE');
    need(Array.isArray(t.steps)&&t.steps.length>0&&t.steps.length<=40,'INVALID_STEPS');
    const seen=new Set();t.steps.forEach(s=>{id(s.id);need(!seen.has(s.id),'DUPLICATE_STEP');seen.add(s.id);text(s.text,300,false);need(typeof s.done==='boolean','INVALID_STEP');});
    need(Array.isArray(t.dependsOn)&&t.dependsOn.length<=20&&new Set(t.dependsOn).size===t.dependsOn.length,'INVALID_DEPENDENCIES');t.dependsOn.forEach(id);
    need(t.status!=='done'||t.steps.every(s=>s.done),'INCOMPLETE_CHECKLIST');
    need(t.status!=='done'||!t.decision||t.decision.choice!=='','DECISION_REQUIRED');
    if(t.handoff!==undefined){const h=t.handoff;need(h&&h.from==='claude'&&h.to==='owner'&&typeof h.acknowledged==='boolean','INVALID_HANDOFF');text(h.at,40,false);text(h.summary,1000,false);text(h.evidence,2000,false);id(h.reviewStepId);need(t.steps.some(s=>s.id===h.reviewStepId),'UNKNOWN_REVIEW_STEP');}
    return t;
  }
  function validate(state){
    need(state&&state.format===FORMAT,'UNSUPPORTED_FORMAT');text(state.catalogVersion,120,false);text(state.revision,160,false);
    need(Array.isArray(state.tasks)&&state.tasks.length<=500,'TASK_LIMIT');
    const map=new Map();state.tasks.forEach(t=>{validateTask(t);need(!map.has(t.id),'DUPLICATE_TASK');map.set(t.id,t);});
    const visiting=new Set(),done=new Set();
    function visit(t){need(!visiting.has(t.id),'DEPENDENCY_CYCLE');if(done.has(t.id))return;visiting.add(t.id);t.dependsOn.forEach(key=>{need(map.has(key),'UNKNOWN_DEPENDENCY');visit(map.get(key));});visiting.delete(t.id);done.add(t.id);}
    state.tasks.forEach(visit);
    need(Array.isArray(state.notes)&&state.notes.length<=1000,'NOTE_LIMIT');const notes=new Set();
    state.notes.forEach(n=>{id(n.id);need(!notes.has(n.id),'DUPLICATE_NOTE');notes.add(n.id);need(map.has(n.taskId),'UNKNOWN_NOTE_TASK');text(n.author,80,false);text(n.text,4000,false);text(n.createdAt,40,false);});
    need(Array.isArray(state.audit)&&state.audit.length<=2000,'AUDIT_LIMIT');state.audit.forEach(a=>{text(a.at,40,false);text(a.actor,80,false);text(a.action,100,false);id(a.taskId);});
    return state;
  }
  function initial(catalog){return validate({format:FORMAT,catalogVersion:catalog.version,revision:'initial',tasks:copy(catalog.tasks),notes:[],audit:[]});}
  function blockers(state,task){return task.dependsOn.filter(key=>!state.tasks.some(t=>t.id===key&&t.status==='done'&&!t.archived));}
  function canFinish(state,task){return task.steps.every(s=>s.done)&&blockers(state,task).length===0&&!task.blocker.trim()&&!task.archived&&(!task.decision||task.decision.choice!=='');}
  function mutate(state,taskId,change,meta){
    validate(state);const next=copy(state),task=next.tasks.find(t=>t.id===taskId);need(task,'TASK_NOT_FOUND');
    change(task,next);if(task.status==='done'){need(task.steps.every(s=>s.done),'INCOMPLETE_CHECKLIST');need(canFinish(next,task),'DEPENDENCIES_NOT_DONE');}
    next.revision=text(meta.revision,160,false);next.audit.push({at:text(meta.at,40,false),actor:text(meta.actor,80,false),action:text(meta.action,100,false),taskId});
    need(next.audit.length<=2000,'AUDIT_LIMIT');return validate(next);
  }
  function update(state,taskId,patch,meta){
    const allowed=['title','owner','participants','phase','status','priority','description','blocker','source','archived'];need(Object.keys(patch).every(k=>allowed.includes(k)),'FIELD_NOT_EDITABLE');
    return mutate(state,taskId,t=>{need(!(patch.status==='done'&&t.status!=='done'&&(patch.owner||t.owner)==='claude'),'HANDOFF_REQUIRED');Object.assign(t,copy(patch));},meta);
  }
  function check(state,taskId,stepId,value,meta){
    need(typeof value==='boolean','INVALID_STEP');return mutate(state,taskId,t=>{const s=t.steps.find(s=>s.id===stepId);need(s,'STEP_NOT_FOUND');s.done=value;if((t.status==='done'||t.status==='review')&&!value)t.status='doing';if(t.status==='ready'&&value)t.status='doing';},meta);
  }
  function note(state,taskId,entry,meta){return mutate(state,taskId,(_t,next)=>next.notes.push({...copy(entry),taskId}),meta);}
  function add(state,task,meta){
    const next=copy(state);need(!next.tasks.some(t=>t.id===task.id),'DUPLICATE_TASK');next.tasks.push(copy(task));
    return mutate(next,task.id,()=>{},meta);
  }
  function appendSteps(state,taskId,steps,meta){return mutate(state,taskId,t=>{t.steps.push(...copy(steps));if(t.status==='done')t.status='doing';},meta);}
  function handoff(state,taskId,summary,evidence,meta){return mutate(state,taskId,(t,next)=>{
    need(t.owner==='claude'&&!t.archived&&t.status!=='done','HANDOFF_NOT_AVAILABLE');
    const oldReview=t.handoff?.reviewStepId;
    need(t.steps.filter(s=>s.id!==oldReview).every(s=>s.done)&&blockers(next,t).length===0&&!t.blocker.trim(),'HANDOFF_NOT_READY');
    const reviewStepId=oldReview||'HANDOFF-REVIEW';
    if(!oldReview){need(!t.steps.some(s=>s.id===reviewStepId),'DUPLICATE_STEP');t.steps.push({id:reviewStepId,text:'我已檢視候選、補充定調並確認本項結果',done:false});}
    else t.steps.find(s=>s.id===reviewStepId).done=false;
    t.participants=t.participants||'claude';t.owner='owner';t.status='review';
    t.handoff={from:'claude',to:'owner',at:meta.at,summary:text(summary,1000,false),evidence:text(evidence,2000,false),acknowledged:false,reviewStepId};
  },meta);}
  function acknowledge(state,taskId,meta){return mutate(state,taskId,t=>{need(t.owner==='owner'&&t.handoff,'HANDOFF_NOT_AVAILABLE');t.handoff.acknowledged=true;},meta);}
  function notifications(state){return state.tasks.filter(t=>!t.archived&&t.owner==='owner'&&t.status==='review'&&t.handoff&&!t.handoff.acknowledged);}
  function decisions(state){return state.tasks.filter(t=>!t.archived&&t.owner==='owner'&&t.status!=='done'&&t.decision&&t.decision.choice==='');}
  function decide(state,taskId,choice,meta){return mutate(state,taskId,t=>{need(t.owner==='owner'&&!t.archived&&t.status!=='done'&&t.decision,'DECISION_NOT_AVAILABLE');need(t.decision.options.some(o=>o.id===choice),'INVALID_DECISION');t.decision.choice=choice;},meta);}
  function parse(raw){need(typeof raw==='string'&&new TextEncoder().encode(raw).length<=2000000,'IMPORT_SIZE');return validate(JSON.parse(raw));}
  function preview(local,incoming){
    validate(local);validate(incoming);const map=new Map(local.tasks.map(t=>[t.id,t]));
    return incoming.tasks.map(task=>({id:task.id,kind:!map.has(task.id)?'new':JSON.stringify(map.get(task.id))===JSON.stringify(task)?'same':'conflict'}));
  }
  function merge(local,incoming,choices,revision){
    const rows=preview(local,incoming),next=copy(local);
    rows.forEach(row=>{if(row.kind==='same')return;const t=incoming.tasks.find(t=>t.id===row.id),index=next.tasks.findIndex(t=>t.id===row.id);
      if(row.kind==='new')next.tasks.push(copy(t));else if(choices[row.id]==='incoming')next.tasks[index]=copy(t);
    });
    incoming.notes.forEach(n=>{const old=next.notes.find(x=>x.id===n.id);if(!old)next.notes.push(copy(n));else need(JSON.stringify(old)===JSON.stringify(n),'NOTE_CONFLICT');});
    const history=new Set(next.audit.map(a=>JSON.stringify(a)));incoming.audit.forEach(a=>{if(!history.has(JSON.stringify(a))){next.audit.push(copy(a));history.add(JSON.stringify(a));}});
    next.revision=revision;return validate(next);
  }
  function refreshUntouched(local,catalog,revision,options={}){
    validate(local);const incoming=initial(catalog),next=copy(local),kept=[],updated=[],added=[];
    const touched=new Set(local.audit.filter(a=>a.action!=='新增備註').map(a=>a.taskId));
    for(const t of incoming.tasks){
      const index=next.tasks.findIndex(x=>x.id===t.id),old=next.tasks[index];
      if(!old){next.tasks.push(copy(t));added.push(t.id);continue;}
      if(JSON.stringify(old)===JSON.stringify(t))continue;
      const personal=Boolean(old.archived)||touched.has(t.id)||Boolean(old.decision?.choice&&old.decision.choice!==t.decision?.choice)||Boolean(old.handoff?.acknowledged)||old.steps.some(s=>!t.steps.some(n=>n.id===s.id)&&(!options.legacyChecklist||!/^s[1-9]\d*$/.test(s.id)));
      if(personal){kept.push(t.id);continue;}
      next.tasks[index]=copy(t);updated.push(t.id);
    }
    if(!kept.length||options.legacyChecklist)next.catalogVersion=catalog.version;
    next.revision=text(revision,160,false);
    return{state:validate(next),kept,updated,added};
  }
  // ---- v27 Item / Subitem layer (round n, 2026-12-22). Catalog-only metadata: never stored in the user workspace,
  // so v26 pages sharing the same file:// storage can still read every saved workspace. ----
  const ROLE_IDS=['role.claude','role.codex','role.owner','role.ace'],ACTION_TYPES=['工程實作','技術覆核','業務定調','文件檢閱','技術驗收'],OWNER_ACTIONS=[false,'today','later'];
  const CUSTOM_ITEM='I-CUSTOM',PRIOR_VERSION=/^one-tasks-(?:\d{8}(?:-v\d+)?(?:-items)?|v\d+)$/;
  function validateHierarchy(catalog){
    const h=catalog&&catalog.hierarchy;need(h&&typeof h==='object','NO_HIERARCHY');
    for(const r of ROLE_IDS)need(h.roles&&h.roles[r]&&typeof h.roles[r].name==='string','INVALID_ROLE');
    need(Array.isArray(h.items)&&h.items.length>0,'INVALID_ITEMS');const items=new Set();
    for(const i of h.items){id(i.id);need(!items.has(i.id)&&i.id!==CUSTOM_ITEM,'DUPLICATE_ITEM');items.add(i.id);text(i.title,120,false);text(i.goal,600,false);text(i.doneWhen,600,false);need(ROLE_IDS.includes(i.owner),'INVALID_ITEM_OWNER');need(typeof i.queue==='boolean','INVALID_ITEM_QUEUE');for(const a of i.acceptance||[]){need(catalog.tasks.some(t=>t.id===a.subitem)&&ROLE_IDS.includes(a.role),'INVALID_ACCEPTANCE');text(a.label,120,false);}}
    const ids=new Set(catalog.tasks.map(t=>t.id));
    for(const t of catalog.tasks)need(h.subitems[t.id],'SUBITEM_WITHOUT_ITEM:'+t.id);
    for(const[key,s]of Object.entries(h.subitems)){
      need(ids.has(key),'SUBITEM_WITHOUT_TASK:'+key);need(items.has(s.item),'UNKNOWN_ITEM:'+key);
      need(typeof s.executor==='string'&&ROLE_IDS.includes(s.executor),'SINGLE_EXECUTOR_REQUIRED:'+key);
      need(ACTION_TYPES.includes(s.type),'INVALID_ACTION_TYPE:'+key);need(OWNER_ACTIONS.includes(s.ownerAction),'INVALID_OWNER_ACTION:'+key);
      need(s.ownerAction===false||s.executor==='role.owner','OWNER_ACTION_NOT_OWNER:'+key);
      text(s.goal,300,false);text(s.action,300,false);text(s.scope,600);text(s.doneWhen,600);text(s.blocker,600);text(s.base,300);text(s.report,300);
      need(Array.isArray(s.reviewers)&&s.reviewers.every(r=>ROLE_IDS.includes(r)&&r!==s.executor),'INVALID_REVIEWERS:'+key);
      need(s.nextHandler===''||ROLE_IDS.includes(s.nextHandler),'INVALID_NEXT_HANDLER:'+key);need(s.businessChecker===''||ROLE_IDS.includes(s.businessChecker),'INVALID_BUSINESS_CHECKER:'+key);
      need(Array.isArray(s.related)&&s.related.every(r=>ids.has(r)&&r!==key),'INVALID_RELATED:'+key);
      need(Array.isArray(s.links)&&s.links.every(l=>typeof l.label==='string'&&typeof l.path==='string'&&!/^[a-z]+:/i.test(l.path)&&!l.path.includes('..')),'INVALID_LINK:'+key);
    }
    return true;
  }
  const sub=(catalog,taskId)=>catalog&&catalog.hierarchy&&catalog.hierarchy.subitems[taskId]||null;
  function executorOf(catalog,task){const s=sub(catalog,task.id);return s?s.executor:task.owner==='owner'?'role.owner':'role.claude';}
  function itemOf(catalog,task){const s=sub(catalog,task.id);return s?s.item:CUSTOM_ITEM;}
  function roleName(catalog,role){return catalog.hierarchy.roles[role]?.name||role;}
  function displayTitle(catalog,task){const stale=catalog.hierarchy&&catalog.hierarchy.staleTitles&&catalog.hierarchy.staleTitles[task.id];const current=catalog.tasks.find(t=>t.id===task.id);return stale&&current&&stale.includes(task.title)?current.title:task.title;}
  function finished(state,t){return t.status==='done'&&canFinish(state,t);}
  function itemProgress(state,catalog,itemId,scopeIds=null){
    const ids=scopeIds?new Set(scopeIds):null;
    const item=catalog.hierarchy.items.find(i=>i.id===itemId),kids=state.tasks.filter(t=>itemOf(catalog,t)===itemId&&(!ids||ids.has(t.id))),active=kids.filter(t=>!t.archived),done=active.filter(t=>finished(state,t));
    const pendingAcceptance=(item&&item.acceptance||[]).filter(a=>(!ids||ids.has(a.subitem))).filter(a=>{const t=state.tasks.find(x=>x.id===a.subitem);return !t||t.archived||!finished(state,t);});
    return{item:itemId,total:active.length,done:done.length,archived:kids.length-active.length,pendingAcceptance,complete:active.length>0&&done.length===active.length&&pendingAcceptance.length===0};
  }
  function overview(state,catalog){
    const items=catalog.hierarchy.items.map(i=>itemProgress(state,catalog,i.id)),active=state.tasks.filter(t=>!t.archived);
    return{items:{total:items.length,complete:items.filter(p=>p.complete).length},subitems:{total:active.length,done:active.filter(t=>finished(state,t)).length}};
  }
  function ownerPending(state,catalog,scope='today'){return state.tasks.filter(t=>{const s=sub(catalog,t.id);return s&&!t.archived&&t.status!=='done'&&(scope==='any'?Boolean(s.ownerAction):s.ownerAction===scope);});}
  function scopeSummary(state,catalog,stageId=''){
    const stage=stageId?catalog.roadmap.stages.find(s=>s.id===stageId):null;need(!stageId||stage,'UNKNOWN_STAGE');
    const ids=stage?new Set(stage.tasks):null,tasks=state.tasks.filter(t=>!t.archived&&(!ids||ids.has(t.id)));
    const itemIds=[...new Set(tasks.map(t=>itemOf(catalog,t)))],items=itemIds.filter(id=>id!==CUSTOM_ITEM).map(id=>itemProgress(state,catalog,id,stage?stage.tasks:null));
    const counts=Object.fromEntries(ROLE_IDS.map(role=>[role,tasks.filter(t=>executorOf(catalog,t)===role).length]));
    return{tasks,ids:tasks.map(t=>t.id),counts,overview:stage?{items:{total:itemIds.length,complete:items.filter(i=>i.complete).length},subitems:{total:tasks.length,done:tasks.filter(t=>finished(state,t)).length}}:overview(state,catalog)};
  }
  function migrate(local,catalog,revision,options={}){
    const base=refreshUntouched(local,catalog,revision,options),next=copy(base.state),stepsAdded=[],stepsSkipped=[];
    for(const keptId of base.kept){
      const t=next.tasks.find(x=>x.id===keptId),seed=catalog.tasks.find(x=>x.id===keptId);if(!t||!seed)continue;
      const missing=seed.steps.filter(s=>!t.steps.some(x=>x.id===s.id));if(!missing.length)continue;
      if(t.steps.length+missing.length>40||(t.status==='done'&&missing.some(s=>!s.done))){stepsSkipped.push({id:keptId,steps:missing.map(s=>s.id)});continue;}
      t.steps.push(...copy(missing));stepsAdded.push({id:keptId,steps:missing.map(s=>s.id)});
    }
    next.catalogVersion=catalog.version;next.revision=text(revision,160,false);
    return{state:validate(next),kept:base.kept,updated:base.updated,added:base.added,stepsAdded,stepsSkipped};
  }
  function packFrozen(pack){return Boolean(pack&&/^[a-f0-9]{64}$/.test(pack.digest||''));}
  const ACE_RESULTS={CONTINUE:'可繼續',FIX_THEN_CONTINUE:'修正後繼續',PAUSE:'暫停'},ACE_KEY='km.one.tasks.ace-reports.v1',REPO=/^[A-Za-z0-9][A-Za-z0-9_.-]*\/[A-Za-z0-9][A-Za-z0-9_.-]*$/;
  function aceRecord(catalog,r){
    need(r&&typeof r==='object','INVALID_REPORT');id(r.subitemId);need(sub(catalog,r.subitemId)&&catalog.hierarchy.subitems[r.subitemId].issue===true,'REPORT_NOT_AVAILABLE');
    need(Object.keys(ACE_RESULTS).includes(r.result),'INVALID_RESULT');need(/^[a-f0-9]{64}$/.test(r.packDigest||''),'INVALID_DIGEST');
    text(r.scope,500,false);text(r.repro,1500,false);text(r.evidence,1500,false);text(r.gaps||'',800);need(r.ownerApproval===false,'NOT_OWNER_APPROVAL');return r;
  }
  function aceIssue(config,catalog,r){
    const pack=catalog.reviewPack;need(packFrozen(pack),'PACK_NOT_FROZEN');need(REPO.test(config&&config.repository||''),'INVALID_REPOSITORY');aceRecord(catalog,r);
    const mismatch=r.packDigest!==pack.digest;need(!mismatch||r.allowMismatch===true,'VERSION_MISMATCH');
    const s=catalog.hierarchy.subitems[r.subitemId],title='[KM-ACE]['+r.subitemId+'] '+r.result+(mismatch?' [VERSION-MISMATCH]':'');
    const body=['TASK:'+r.subitemId,'ITEM:'+s.item,'PACK:'+pack.version,'DIGEST:'+r.packDigest,'HANDBOOK_CATALOG:'+catalog.version,'RESULT:'+r.result+' ('+ACE_RESULTS[r.result]+')',
      mismatch?'VERSION-MISMATCH: handbook candidate digest is '+pack.digest+'; this report reviewed a different pack.':'VERSION: matches the handbook candidate digest.','',
      '## Scope',r.scope,'','## Reproduction',r.repro,'','## Evidence (files / tables / columns / test runs)',r.evidence,'','## Gaps / not verified',r.gaps||'(none listed)','',
      '## Boundaries','Engineering report only: not Owner approval, not acceptance by itself, not a deployment, data-export approval or writer cutover. Codex triages; Claude fixes.',
      'No credentials, personal paths, real business rows or customer data in this issue.'].join('\n');
    const url='https://github.com/'+config.repository+'/issues/new?'+new URLSearchParams({title,body}).toString();need(url.length<=7500,'ISSUE_TOO_LONG');
    return{url,title,body,mismatch};
  }
  function aceIssueLink(config,value){need(typeof value==='string'&&value.length<=300,'INVALID_ISSUE_LINK');const m=/^https:\/\/github\.com\/([A-Za-z0-9][A-Za-z0-9_.-]*\/[A-Za-z0-9][A-Za-z0-9_.-]*)\/issues\/(\d{1,9})$/.exec(value);need(m&&m[1]===config.repository,'INVALID_ISSUE_LINK');return value;}
  function aceReports(raw){
    if(raw===null||raw===undefined||raw==='')return{format:'KM_ACE_REPORTS_V1',reports:[]};
    const s=JSON.parse(raw);need(s&&s.format==='KM_ACE_REPORTS_V1'&&Array.isArray(s.reports)&&s.reports.length<=500,'INVALID_REPORT_STORE');
    for(const r of s.reports){id(r.id);id(r.subitemId);need(Object.keys(ACE_RESULTS).includes(r.result)&&/^[a-f0-9]{64}$/.test(r.packDigest)&&typeof r.mismatch==='boolean','INVALID_REPORT_STORE');text(r.at,40,false);text(r.packVersion,80,false);text(r.issueLink||'',300);need(r.handbookStatus==='待覆核','INVALID_REPORT_STORE');}
    return s;
  }
  function rollbackRaw(record){need(record&&typeof record.raw==='string','NO_BACKUP');parse(record.raw);return record.raw;}
  function validateRoadmap(catalog){
    const r=catalog.roadmap;need(r&&r.version===1&&Array.isArray(r.stages)&&r.stages.length>0,'INVALID_ROADMAP');
    const ids=new Set(),known=new Set(catalog.tasks.map(t=>t.id));
    for(const s of r.stages){id(s.id);need(!ids.has(s.id),'DUPLICATE_STAGE');ids.add(s.id);text(s.title,120,false);text(s.goal,600,false);text(s.gate,600,false);need(ROLE_IDS.includes(s.owner),'INVALID_STAGE_OWNER');need(['reference','current','future'].includes(s.kind),'INVALID_STAGE_KIND');need(s.tasks.length>0&&new Set(s.tasks).size===s.tasks.length&&s.tasks.every(t=>known.has(t)),'INVALID_STAGE_TASKS');}
    need(ids.has(r.current),'UNKNOWN_CURRENT_STAGE');return true;
  }
  function roadmapProgress(state,catalog,stageId){
    const stage=catalog.roadmap.stages.find(s=>s.id===stageId);need(stage,'UNKNOWN_STAGE');
    const tasks=stage.tasks.map(id=>state.tasks.find(t=>t.id===id)),active=tasks.filter(t=>t&&!t.archived),done=active.filter(t=>finished(state,t));
    const available=active.filter(t=>!finished(state,t)&&!t.blocker.trim()&&blockers(state,t).length===0);
    const complete=tasks.length===active.length&&active.length>0&&done.length===active.length;
    const status=stage.kind==='reference'?'reference':stage.kind==='future'?'future':complete?'done':available.some(t=>['doing','review'].includes(t.status))?'doing':available.length?'ready':'blocked';
    return{stage:stageId,total:tasks.length,done:done.length,status,complete:stage.kind==='current'&&complete};
  }
  const api={FORMAT,KEY,statuses,owners,participants,phases,copy,validate,initial,blockers,canFinish,update,check,note,add,appendSteps,handoff,acknowledge,notifications,decisions,decide,parse,preview,merge,refreshUntouched,ROLE_IDS,ACTION_TYPES,CUSTOM_ITEM,PRIOR_VERSION,validateHierarchy,executorOf,itemOf,roleName,displayTitle,itemProgress,overview,ownerPending,migrate,packFrozen,ACE_RESULTS,ACE_KEY,aceRecord,aceIssue,aceIssueLink,aceReports,rollbackRaw};
  Object.assign(api,{validateRoadmap,roadmapProgress,scopeSummary});
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.KMTaskModel=api;
})(typeof globalThis!=='undefined'?globalThis:this);
