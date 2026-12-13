'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const H=require('./po-main-core-helpers.cjs'),{extract}=require('./fixtures/po-main-frontend-extract.cjs');
const modal=require('../js/utils/scope-select-modal.js');
const A=modal.ALL_SCOPES;
const scopes=[{company:'CompanyA',country:'US',marketplace:'Amazon'},{company:'CompanyB',country:'US',marketplace:'Amazon'},{company:'CompanyB',country:'CA',marketplace:'Amazon'}];
const registry=scopes.map((s,i)=>({...s,marketplaceId:'M'+i,status:'active'}));
test('All is opt-in, company-safe and country-bounded; ambiguous or incomplete scopes refuse',()=>{
 assert.equal(modal.resolveSelection(registry,A,A,false),null);assert.equal(modal.resolveSelection(registry,'',A,true),null);
 assert.equal(modal.resolveSelection(registry,A,'M0',true),null);
 assert.equal(modal.resolveSelection(registry,A,A,true).scopes.length,3);
 assert.deepEqual(modal.resolveSelection(registry,'US',A,true).scopes.map(s=>s.company),['CompanyA','CompanyB']);
 assert.equal(modal.resolveSelection(registry,'CA','M0',true),null);
 assert.equal(modal.resolveSelection([...registry,{...registry[0],company:'Conflict'}],A,A,true),null);
 assert.equal(modal.resolveSelection([{marketplaceId:'bad',country:'US',marketplace:'Amazon'}],A,A,true),null);
});
const names=['_roAiPlanBatchRead_','_roRunAiPlanBatch_','_roRunAiPlanJob_','_roAiPlanDriveContinue_','_roAiPlanFinishDone_','_roAiPlanFinishCancelled_','handleCancelRequestOrderDraftJob','_roAiPlanStartDisposition_','_roAiPlanContinueDisposition_','_roAiPlanFailMsg_','_roAiPlanDelay_','_roAiPlanDoneMsg_','_roResumeAiPlanJobOnMount_','_opGapReadinessOf_','_opGapYm_'];
const pageSource=H.read('assets/js/pages/request-order.js');
const code=H.parser().parse(pageSource,{ecmaVersion:'latest',sourceType:'script'}).body.filter(n=>n.type==='FunctionDeclaration'&&names.includes(n.id.name)).map(n=>pageSource.slice(n.start,n.end)).join('\n');
const counts=changes=>Object.assign({created:1,reused:0,regenerated:0,needsConfirmation:0,blockedConflict:0,notReady:0,committedUnverified:0,failed:0},changes);
function fixture(opts={}){
 const events=[],notices=[],reads={},drafts={},runScopes={};let seq=0;
 const key=s=>[s.company,s.country,s.marketplace].join('|');
 const response=(s)=>{const ready=opts.empty===key(s)?0:1;return {success:true,data:{rows:ready?[{calculation_status:'READY',calculation_month:'2026-12'}]:[],gap_readiness:{contract:'GAP_READINESS_V1',product:'ORDER_PLANNING',state:'DONE',ready:true,run_id:'G',cycle_key:'2026-12',job_status:'DONE',lineage:{checked:ready,matching:ready,mismatched:0}}}};};
 const db={getOrderPlanningGap:async s=>{reads[key(s)]=(reads[key(s)]||0)+1;events.push('read:'+key(s));return opts.read?opts.read(s,reads[key(s)],response(s)):response(s);},
 startRequestOrderDraftJob:async s=>{events.push('start:'+key(s));const runId='R'+(++seq);runScopes[runId]=s;return opts.start?opts.start(s,runId):{success:true,data:{runId,status:'RUNNING',total:1}};},
 continueRequestOrderDraftJob:async id=>{events.push('continue:'+id);const s=runScopes[id];drafts[key(s)]=drafts[key(s)]||{id:'D'+id,manualQty:17};return {success:true,data:{status:opts.terminal||'DONE',cursor:1,total:1,counts:opts.counts||counts()}};},
 cancelRequestOrderDraftJob:async id=>{events.push('cancel:'+id);return {success:true};}};
 const c=vm.createContext({console,Promise,Number,window:{KM:{DB:db},confirm:()=>opts.confirm!==false},document:{},
 _roAiPlanBatch_:null,_roAiPlanBusy:false,_roAiPlanCancelRequested:false,_roAiPlanRunId:null,_roAiPlanTotal:0,_roAiPlanManualToken:0,
 _opGapRun_:{gen:1,phase:'IDLE'},_opGapRunAffects_:()=>true,_roScopeKey3_:key,
 RO_GAP_READINESS_CONTRACT_:'GAP_READINESS_V1',RO_GAP_KNOWN_STATES_:{DONE:1,IN_FLIGHT:1,PROVEN_ABSENT:1},RO_GAP_READY_STATES_:{DONE:1,PROVEN_ABSENT:1},_opMatRowCycle_:r=>r.calculation_month,
 _roClearAiPlanResult_(){},_roAiPlanSetProgress_(){},_roAiPlanResetUi_(){c._roAiPlanBusy=false;c._roAiPlanCancelRequested=false;c._roAiPlanRunId=null;},
 _roAiPlanShouldShowResult_:()=>false,_roNotify_:m=>notices.push(m),_roAiSupportNotice_:(...n)=>notices.push(n),_roAiPlanCancelBtn_:()=>null,_roCanonicalScope_:()=>scopes[0],
 _roLoadCanonicalDraftsForScope_:async s=>{events.push('readback:'+key(s));return opts.readback===undefined?{}:opts.readback;},
 _RO_AI_PLAN_BUSY_RETRY_MS:0,_RO_AI_PLAN_CONTINUE_DELAY_MS:0,setTimeout:fn=>Promise.resolve().then(fn)});
 vm.runInContext(code,c);return {c,events,notices,drafts,selection:{all:true,scopes},db};
}
test('All serializes concrete jobs and waits for each persisted readback; repeated runs preserve identities',async()=>{
 const w=fixture(),r=await w.c._roRunAiPlanBatch_(w.selection);assert.equal(r.action,'DONE');assert.equal(r.completed,3);
 for(let i=1;i<scopes.length;i++)assert(w.events.indexOf('readback:'+Object.values(scopes[i-1]).join('|'))<w.events.indexOf('start:'+Object.values(scopes[i]).join('|')));
 const before=JSON.stringify(w.drafts);await w.c._roRunAiPlanBatch_(w.selection);assert.equal(JSON.stringify(w.drafts),before);assert.equal(w.c._roAiPlanBatch_,null);
});
test('cancelled confirmation and preflight refusal never start a job',async()=>{
 const no=fixture({confirm:false});await no.c._roRunAiPlanBatch_(no.selection);assert.equal(no.events.length,0);
 const bad=fixture({read:(s,n,r)=>{if(s.company==='CompanyB'){r.data.gap_readiness.ready=false;r.data.gap_readiness.state='IN_FLIGHT';}return r;}});
 const r=await bad.c._roRunAiPlanBatch_(bad.selection);assert.equal(r.action,'STOPPED');assert(!bad.events.some(e=>e.startsWith('start:')));
});
test('proven zero-READY scopes are skipped; mixed run identities refuse before all writes',async()=>{
 const w=fixture({empty:Object.values(scopes[2]).join('|')});const r=await w.c._roRunAiPlanBatch_(w.selection);assert.equal(r.completed,2);assert.equal(r.skipped,1);
 const bad=fixture({read:(s,n,r)=>{if(s.country==='CA')r.data.gap_readiness.run_id='OTHER';return r;}});assert.equal((await bad.c._roRunAiPlanBatch_(bad.selection)).action,'STOPPED');assert(!bad.events.some(e=>e.startsWith('start:')));
});
test('changed calculation before a later write stops the remaining queue',async()=>{
 const w=fixture({read:(s,n,r)=>{if(s.company==='CompanyB'&&s.country==='US'&&n===2)r.data.gap_readiness.run_id='NEW';return r;}});
 const r=await w.c._roRunAiPlanBatch_(w.selection);assert.equal(r.completed,1);assert.equal(r.code,'GAP_GENERATION_CHANGED');assert.equal(w.events.filter(e=>e.startsWith('start:')).length,1);
});
for(const options of [{readback:null},{readback:{ok:false}},{terminal:'FAILED'},{counts:counts({needsConfirmation:1})},{counts:counts({committedUnverified:1})},{counts:{}}])test('unconfirmed outcome stops after one scope '+JSON.stringify(options),async()=>{
 const w=fixture(options),r=await w.c._roRunAiPlanBatch_(w.selection);assert.equal(r.action,'STOPPED');assert.equal(w.events.filter(e=>e.startsWith('start:')).length,1);
});
test('All refuses a running job instead of silently joining it',async()=>{
 const w=fixture({start:(s,id)=>({success:true,data:{runId:id,status:'RUNNING',total:1,alreadyRunning:true,sameScope:true}})});
 assert.equal((await w.c._roRunAiPlanBatch_(w.selection)).action,'STOPPED');assert(!w.events.some(e=>e.startsWith('continue:')));
});
test('cancel while start is pending cancels the returned run ID and never starts another site',async()=>{
 let release,started;const ready=new Promise(r=>started=r),gate=new Promise(r=>release=r);
 const w=fixture({start:async(s,id)=>{started();await gate;return {success:true,data:{runId:id,status:'RUNNING',total:1}};}});
 const job=w.c._roRunAiPlanBatch_(w.selection);await ready;w.c.handleCancelRequestOrderDraftJob();release();const r=await job;
 assert.equal(r.action,'STOPPED');assert(w.events.includes('cancel:R1'));assert.equal(w.events.filter(e=>e.startsWith('start:')).length,1);assert(!w.events.some(e=>e.startsWith('continue:')));
});
test('cancel during preflight performs no backend cancellation and no draft start',async()=>{
 let release,entered;const ready=new Promise(r=>entered=r),gate=new Promise(r=>release=r);
 const w=fixture({read:async(s,n,r)=>{entered();await gate;return r;}});const job=w.c._roRunAiPlanBatch_(w.selection);await ready;w.c.handleCancelRequestOrderDraftJob();release();
 assert.equal((await job).action,'STOPPED');assert(!w.events.some(e=>/^(start|cancel):/.test(e)));
});

test('batch preflight excludes direct single jobs and mount resume, including late status replies',async()=>{
 const w=fixture();let release,calls=0;
 w.db.getRequestOrderDraftJobStatus=()=>{calls++;return new Promise(r=>release=r);};
 const pending=w.c._roResumeAiPlanJobOnMount_();
 w.c._roAiPlanBatch_={cancelled:false};
 await w.c._roResumeAiPlanJobOnMount_();
 assert.equal(await w.c._roRunAiPlanJob_(scopes[0]),null);
 release({success:true,data:{status:'RUNNING',runId:'existing',scope:scopes[0]}});await pending;
 assert.equal(calls,1);assert.equal(w.c._roAiPlanBusy,false);assert.equal(w.events.length,0);
});

test('single manual run retains popup authority; batch subjobs explicitly suppress it',async()=>{
 let w,observed=[];
 w=fixture({start:(s,id)=>{observed.push(w.c._roRunAiPlanJob_._context.manual);return {success:true,data:{runId:id,status:'RUNNING',total:1}};}});
 await w.c._roRunAiPlanJob_(scopes[0]);await w.c._roRunAiPlanBatch_(w.selection);
 assert.deepEqual(observed,[true,false,false,false]);
});
