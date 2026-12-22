'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const C=require('../web/data/tasks.js'),M=require('../web/task-model.js');
const added=C.tasks.filter(t=>/^(SKU-|FOLLOWUP-)/.test(t.id));
test('SKU roadmap preserves all previous work and adds scoped, singly owned gates',()=>{
  M.validateHierarchy(C);M.validateRoadmap(C);
  assert.equal(C.tasks.length,80);assert.equal(added.length,15);assert.equal(added.filter(t=>t.id.startsWith('SKU-')).length,13);
  assert.equal(C.roadmap.stages.length,8);assert.deepEqual(C.roadmap.stages.map(s=>s.id),['R0','R1','R2','R3','R4','R5','R6','R7']);
  for(const t of added){assert(C.hierarchy.subitems[t.id].executor);assert(t.steps.every(s=>!s.done));assert.notEqual(t.status,'done');}
  assert.equal(C.tasks.find(t=>t.id==='ONE-O-09').status,'done');
  assert.equal(C.reviewPack.digest,'ce741bf2853baa4682fd4ddff931a6306fcaa95d61bbe0d2301e75818a8b56b5');
  assert(C.hierarchy.items.find(i=>i.id==='I-REVIEW-PACK').queue);
  for(const id of ['I-SKU-SCOPE','I-SKU-CONTRACT','I-SKU-BUILD','I-SKU-ACCEPT'])assert.equal(C.hierarchy.items.find(i=>i.id===id).queue,false);
});
test('old v27 completed tasks, audited checks and notes do not approve new SKU gates',()=>{
  const old=M.initial(C);old.catalogVersion='one-tasks-20261222-v27-items';old.tasks=old.tasks.filter(t=>!added.some(n=>n.id===t.id));
  old.notes.push({id:'KEEP-SKU',taskId:'ONE-C-20',author:'我',text:'原權限筆記',createdAt:'2026-12-22'});
  old.audit.push({at:'2026-12-22',actor:'local-user',action:'編輯任務',taskId:'ONE-C-20'});
  const personal=old.tasks.find(t=>t.id==='ONE-C-20');personal.title='我自己的權限核對標題';personal.steps[0].done=true;
  const done=old.tasks.find(t=>t.id==='ONE-O-09');assert.equal(done.status,'done');
  const before=JSON.stringify(old),a=M.migrate(old,C,'sku-migration');assert.equal(JSON.stringify(old),before);
  assert.equal(a.added.length,15);assert.deepEqual(a.state.notes,old.notes);assert.deepEqual(a.state.audit,old.audit);
  assert.equal(a.state.tasks.find(t=>t.id==='ONE-C-20').title,personal.title);assert.equal(a.state.tasks.find(t=>t.id==='ONE-C-20').steps[0].done,true);
  assert.equal(a.state.tasks.find(t=>t.id==='ONE-O-09').status,'done');
  for(const id of ['SKU-PERMISSION','SKU-ACE-REVIEW','SKU-OWNER-ACCEPT'])assert(a.state.tasks.find(t=>t.id===id).steps.every(s=>!s.done));
  assert.equal(M.roadmapProgress(a.state,C,'R4').complete,false);
  const b=M.migrate(a.state,C,'sku-again');assert.equal(b.added.length+b.updated.length+b.stepsAdded.length,0);assert.deepEqual(b.state.tasks,a.state.tasks);
  assert.equal(M.rollbackRaw({raw:before}),before);
});
test('future modules never become ready or accepted from old synthetic work',()=>{
  const s=M.initial(C);
  assert.equal(M.roadmapProgress(s,C,'R1').status,'doing');assert.equal(M.roadmapProgress(s,C,'R3').status,'blocked');
  assert.equal(M.roadmapProgress(s,C,'R0').status,'reference');
  for(const id of ['R5','R6','R7']){for(const key of C.roadmap.stages.find(r=>r.id===id).tasks){const t=s.tasks.find(t=>t.id===key);t.status='done';t.steps.forEach(x=>x.done=true);}const p=M.roadmapProgress(s,C,id);assert.equal(p.status,'future');assert.equal(p.complete,false);}
  assert(M.blockers(M.initial(C),C.tasks.find(t=>t.id==='SKU-IMPLEMENT')).includes('SKU-CONTRACT-REVIEW'));
  assert(!C.tasks.find(t=>t.id==='SKU-COLUMNS').dependsOn.includes('ONE-C-06'));
  assert.equal(C.hierarchy.subitems['SKU-PLAN-ACE'].issue,false,'MVP plan must not use frozen r3 report form');
});
test('invalid roadmap identity and missing dependencies are refused',()=>{
  const c=M.copy(C);c.roadmap.stages[1].id='R0';assert.throws(()=>M.validateRoadmap(c),/DUPLICATE_STAGE/);
  const missing=M.copy(C);missing.roadmap.stages[1].tasks.push('NO-SUCH-TASK');assert.throws(()=>M.validateRoadmap(missing),/INVALID_STAGE_TASKS/);
  assert.throws(()=>M.roadmapProgress(M.initial(C),C,'R404'),/UNKNOWN_STAGE/);
});
test('selected stage scopes totals, roles, Items and acceptance to its own tasks',()=>{
  const s=M.initial(C),r1=M.scopeSummary(s,C,'R1'),r2=M.scopeSummary(s,C,'R2');
  assert.deepEqual(r1.overview,{items:{total:1,complete:0},subitems:{total:3,done:0}});
  assert.deepEqual(r1.counts,{'role.claude':1,'role.codex':1,'role.owner':1,'role.ace':0});
  assert.equal(r2.overview.subitems.total,6);assert.equal(r2.overview.items.total,3);
  assert.deepEqual(r2.counts,{'role.claude':1,'role.codex':2,'role.owner':2,'role.ace':1});
  assert.equal(M.scopeSummary(s,C,'R3').overview.subitems.total,1);assert.equal(M.scopeSummary(s,C).overview.subitems.total,80);
  assert.equal(M.itemProgress(s,C,'I-SKU-SCOPE',r1.ids).total,3);
  assert.equal(M.itemProgress(s,C,'I-SKU-SCOPE',r2.ids).total,2);
  assert.equal(M.itemProgress(s,C,'I-SKU-SCOPE',r2.ids).pendingAcceptance.length,0,'outside-stage Owner acceptance is not shown as this slice gate');
  const before=JSON.stringify(s);M.scopeSummary(s,C,'R1');assert.equal(JSON.stringify(s),before);
  s.tasks.find(t=>t.id==='SKU-COLUMNS').archived=true;assert.equal(M.scopeSummary(s,C,'R1').overview.subitems.total,2);
  const gated=M.initial(C);for(const id of ['SKU-COLUMNS','SKU-COLUMNS-REVIEW']){const t=gated.tasks.find(t=>t.id===id);t.status='done';t.steps.forEach(x=>x.done=true);t.dependsOn=[];}
  gated.tasks.find(t=>t.id==='SKU-COLUMNS-OWNER').archived=true;
  assert.equal(M.scopeSummary(gated,C,'R1').overview.items.complete,0,'archiving a scoped Owner gate cannot approve the Item');
  assert.throws(()=>M.scopeSummary(s,C,'NO-STAGE'),/UNKNOWN_STAGE/);
});
test('retired full-sync mandates retain history without completion or new deployment authority',()=>{
  for(const id of ['ONE-C-03','ONE-C-04','N-SYNC-APPLY','ONE-J-01','N-TASKS-HIERARCHY']){
    assert.equal(C.hierarchy.subitems[id].lifecycle,'reference');assert(C.hierarchy.subitems[id].retirementReason);
    assert.equal(C.hierarchy.subitems[id].ownerAction,false);assert.notEqual(C.tasks.find(t=>t.id===id).status,'done');
  }
  assert(C.tasks.find(t=>t.id==='SKU-FRONTEND-BASELINE').steps.every(s=>!s.done));
  assert(!C.tasks.find(t=>t.id==='SKU-IMPLEMENT').dependsOn.includes('ONE-C-04'));
  assert.match(C.hierarchy.subitems['SKU-PERMISSION'].scope,/PM/);
  assert(C.hierarchy.subitems['SKU-PERMISSION'].links.some(l=>l.path.endsWith('SKU-OWNER-DECISIONS-20261222.md')));
});
test('v28 migration keeps personal full-sync history while the catalog moves its mandate to reference',()=>{
  const old=M.initial(C);old.catalogVersion='one-tasks-20261222-v28-items';old.tasks=old.tasks.filter(t=>t.id!=='SKU-FRONTEND-BASELINE');
  old.audit.push({at:'2026-12-22',actor:'local-user',action:'勾選檢核',taskId:'ONE-C-04'});old.notes.push({id:'KEEP-OLD-SYNC',taskId:'ONE-C-04',author:'我',text:'保留舊同步測試紀錄',createdAt:'2026-12-22'});
  const task=old.tasks.find(t=>t.id==='ONE-C-04');task.title='我的Sandbox舊紀錄';task.steps[0].done=true;
  const a=M.migrate(old,C,'v29-migrate');assert.deepEqual(a.added,['SKU-FRONTEND-BASELINE']);
  assert.equal(a.state.tasks.find(t=>t.id===task.id).title,task.title);assert.deepEqual(a.state.tasks.find(t=>t.id===task.id).steps,task.steps);assert.deepEqual(a.state.notes,old.notes);
  assert.equal(C.hierarchy.subitems[task.id].lifecycle,'reference');assert.notEqual(a.state.tasks.find(t=>t.id===task.id).status,'done');
});
