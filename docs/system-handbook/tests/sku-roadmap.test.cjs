'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const C=require('../web/data/tasks.js'),M=require('../web/task-model.js');
const added=C.tasks.filter(t=>/^(SKU-|FOLLOWUP-)/.test(t.id));
test('SKU roadmap preserves all previous work and adds scoped, singly owned gates',()=>{
  M.validateHierarchy(C);M.validateRoadmap(C);
  assert.equal(C.tasks.length,79);assert.equal(added.length,14);assert.equal(added.filter(t=>t.id.startsWith('SKU-')).length,12);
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
  assert.equal(a.added.length,14);assert.deepEqual(a.state.notes,old.notes);assert.deepEqual(a.state.audit,old.audit);
  assert.equal(a.state.tasks.find(t=>t.id==='ONE-C-20').title,personal.title);assert.equal(a.state.tasks.find(t=>t.id==='ONE-C-20').steps[0].done,true);
  assert.equal(a.state.tasks.find(t=>t.id==='ONE-O-09').status,'done');
  for(const id of ['SKU-PERMISSION','SKU-ACE-REVIEW','SKU-OWNER-ACCEPT'])assert(a.state.tasks.find(t=>t.id===id).steps.every(s=>!s.done));
  assert.equal(M.roadmapProgress(a.state,C,'R4').complete,false);
  const b=M.migrate(a.state,C,'sku-again');assert.equal(b.added.length+b.updated.length+b.stepsAdded.length,0);assert.deepEqual(b.state.tasks,a.state.tasks);
  assert.equal(M.rollbackRaw({raw:before}),before);
});
test('future modules never become ready or accepted from old synthetic work',()=>{
  const s=M.initial(C);
  assert.equal(M.roadmapProgress(s,C,'R1').status,'ready');assert.equal(M.roadmapProgress(s,C,'R3').status,'blocked');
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
