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
  const api={FORMAT,KEY,statuses,owners,participants,phases,copy,validate,initial,blockers,canFinish,update,check,note,add,appendSteps,handoff,acknowledge,notifications,decisions,decide,parse,preview,merge,refreshUntouched};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.KMTaskModel=api;
})(typeof globalThis!=='undefined'?globalThis:this);
