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
const names=['_roInspectAiPlanJob_','_roShowExistingAiPlan_','_roResumeExistingAiPlan_','_roAiPlanScopeMatches_','_roAiPlanBatchRead_','_roRunAiPlanBatch_','_roRunAiPlanJob_','_roAiPlanDriveContinue_','_roAiPlanFinishDone_','_roAiPlanFinishCancelled_','handleCancelRequestOrderDraftJob','_roAiPlanStartDisposition_','_roAiPlanContinueDisposition_','_roAiPlanFailMsg_','_roAiPlanDelay_','_roAiPlanDoneMsg_','_roResumeAiPlanJobOnMount_','_opGapReadinessOf_','_opGapYm_'];
names.push('_roAiPlanPreservedSubmitted_');
const pageSource=H.read('assets/js/pages/request-order.js');
const extractCode=source=>H.parser().parse(source,{ecmaVersion:'latest',sourceType:'script'}).body.filter(n=>n.type==='FunctionDeclaration'&&names.includes(n.id.name)).map(n=>source.slice(n.start,n.end)).join('\n');
const code=extractCode(pageSource);
const counts=changes=>Object.assign({created:1,reused:0,regenerated:0,needsConfirmation:0,blockedConflict:0,notReady:0,committedUnverified:0,failed:0},changes);
function fixture(opts={}){
 const events=[],notices=[],reads={},drafts={},runScopes={};let seq=0;
 const key=s=>[s.company,s.country,s.marketplace].join('|');
 const response=(s)=>{const ready=opts.empty===key(s)?0:1;return {success:true,data:{rows:ready?[{calculation_status:'READY',calculation_month:'2026-12'}]:[],gap_readiness:{contract:'GAP_READINESS_V1',product:'ORDER_PLANNING',state:'DONE',ready:true,run_id:'G',cycle_key:'2026-12',job_status:'DONE',lineage:{checked:ready,matching:ready,mismatched:0}}}};};
 const db={getRequestOrderDraftJobStatus:async id=>opts.status?opts.status(id):{success:true,data:{status:'NONE'}},getOrderPlanningGap:async s=>{reads[key(s)]=(reads[key(s)]||0)+1;events.push('read:'+key(s));return opts.read?opts.read(s,reads[key(s)],response(s)):response(s);},
 startRequestOrderDraftJob:async s=>{events.push('start:'+key(s));const runId='R'+(++seq);runScopes[runId]=s;return opts.start?opts.start(s,runId):{success:true,data:{runId,status:'RUNNING',total:1}};},
 continueRequestOrderDraftJob:async id=>{events.push('continue:'+id);if(opts.continue)return opts.continue(id);const s=runScopes[id];drafts[key(s)]=drafts[key(s)]||{id:'D'+id,manualQty:17};return {success:true,data:{status:opts.terminal||'DONE',cursor:1,total:1,counts:opts.counts||counts(),reasonCounts:opts.reasonCounts}};},
 cancelRequestOrderDraftJob:async id=>{events.push('cancel:'+id);return {success:true};}};
 const c=vm.createContext({console,Promise,Number,window:{KM:{DB:db},confirm:()=>opts.confirm!==false},document:{},
 _roExistingAiPlan_:null,_roAiPlanBatch_:null,_roAiPlanBusy:false,_roAiPlanCancelRequested:false,_roAiPlanRunId:null,_roAiPlanTotal:0,_roAiPlanManualToken:0,
 _opGapRun_:{gen:1,phase:'IDLE'},_opGapRunAffects_:()=>true,_roScopeKey3_:key,
 RO_GAP_READINESS_CONTRACT_:'GAP_READINESS_V1',RO_GAP_KNOWN_STATES_:{DONE:1,IN_FLIGHT:1,PROVEN_ABSENT:1},RO_GAP_READY_STATES_:{DONE:1,PROVEN_ABSENT:1},_opMatRowCycle_:r=>r.calculation_month,
 _roClearAiPlanResult_(){},_roAiPlanSetProgress_(){},_roAiPlanResetUi_(){c._roAiPlanBusy=false;c._roAiPlanCancelRequested=false;c._roAiPlanRunId=null;},
 _roAiPlanShouldShowResult_:()=>false,_roNotify_:m=>notices.push(m),_roAiSupportNotice_:(...n)=>notices.push(n),_roAiPlanCancelBtn_:()=>null,_roCanonicalScope_:()=>scopes[0],
 _roLoadCanonicalDraftsForScope_:async s=>{events.push('readback:'+key(s));return typeof opts.readback==='function'?opts.readback(s):opts.readback===undefined?{}:opts.readback;},
 _RO_AI_PLAN_BUSY_RETRY_MS:0,_RO_AI_PLAN_CONTINUE_DELAY_MS:0,setTimeout:fn=>Promise.resolve().then(fn)});
 vm.runInContext(opts.pageCode||code,c);return {c,events,notices,drafts,selection:{all:true,scopes},db};
}
test('All serializes concrete jobs and waits for each persisted readback; repeated runs preserve identities',async()=>{
 const w=fixture(),r=await w.c._roRunAiPlanBatch_(w.selection);assert.equal(r.action,'DONE');assert.equal(r.completed,3);
 for(let i=1;i<scopes.length;i++)assert(w.events.indexOf('readback:'+Object.values(scopes[i-1]).join('|'))<w.events.indexOf('start:'+Object.values(scopes[i]).join('|')));
 const before=JSON.stringify(w.drafts);await w.c._roRunAiPlanBatch_(w.selection);assert.equal(JSON.stringify(w.drafts),before);assert.equal(w.c._roAiPlanBatch_,null);
});

test('REPRO published baseline: a superseded CA readback reports DONE as the stop reason',async()=>{
 const baseline=require('node:child_process').execFileSync('git',['show','7869db29:assets/js/pages/request-order.js'],{cwd:H.root,encoding:'utf8',maxBuffer:4000000});
 const w=fixture({pageCode:extractCode(baseline),readback:s=>s.country==='CA'?null:{}});w.selection.scopes=[scopes[0],scopes[2]];
 const r=await w.c._roRunAiPlanBatch_(w.selection);assert.equal(r.completed,1);assert.equal(r.code,'DONE');assert.equal(w.events.filter(e=>e.startsWith('start:')).length,2);
});

test('one fresh readback recovers a superseded CA response without repeating START or CONTINUE',async()=>{
 let ca=0;
 const w=fixture({readback:s=>s.country==='CA'&&++ca===1?null:{}});w.selection.scopes=[scopes[0],scopes[2]];
 const r=await w.c._roRunAiPlanBatch_(w.selection);assert.equal(r.action,'DONE');assert.equal(r.completed,2);assert.equal(ca,2);
 assert.equal(w.events.filter(e=>e.startsWith('start:')).length,2);assert.equal(w.events.filter(e=>e.startsWith('continue:')).length,2);
 assert.equal(w.c._roAiPlanFinishDone_.lastReadback.attempts,2);assert.equal(w.c._roAiPlanFinishDone_.lastReadback.code,null);
 assert.equal(w.c._roAiPlanFinishDone_.lastReadback.reads[0].code,'DRAFT_READBACK_SUPERSEDED');
});

test('real canonical sequence fence still discards a superseded map; a new read can safely adopt',async()=>{
 const w=fixture();w.c._roHydrateSeq=0;w.c._roCanonicalDraftBySku={'OTHER|SCOPE|KEEP|SKU':{manualQty:19}};w.c._roNoDraftSkus={};w.c._roSubmittedSkus={};
 let ca=0;
 w.c._roReadActiveDraftsForScope_=async(s,drafts)=>{drafts[Object.values(s).join('|')+'|SKU']={manualQty:17};if(s.country==='CA'&&++ca===1)w.c._roHydrateSeq++;return {};};
 vm.runInContext(extract(pageSource,n=>n==='_roLoadCanonicalDraftsForScope_',()=>false).map(x=>x.text).join('\n'),w.c);
 const r=await w.c._roRunAiPlanBatch_(w.selection);assert.equal(r.action,'DONE');assert.equal(ca,2);assert.equal(w.c._roCanonicalDraftBySku['OTHER|SCOPE|KEEP|SKU'].manualQty,19);
 assert.equal(w.events.filter(e=>e.startsWith('start:')).length,3);assert.equal(w.events.filter(e=>e.startsWith('continue:')).length,3);
});

for(const [value,code] of [[null,'DRAFT_READBACK_SUPERSEDED'],[{ok:false},'DRAFT_READBACK_FAILED']])test('persistent unreadable drafts stop with a named code after two reads: '+code,async()=>{
 const w=fixture({readback:value}),r=await w.c._roRunAiPlanBatch_(w.selection);
 assert.equal(r.code,code);assert.equal(r.completed,0);assert.equal(w.events.filter(e=>e.startsWith('readback:')).length,2);assert.equal(w.events.filter(e=>e.startsWith('start:')).length,1);
 assert.match(w.notices.at(-1)[2],/工作已完成/);assert.match(w.notices.at(-1)[2],/未重送 AI Plan/);
});

test('one transient read exception retries only the read; a single manual run does not opt in',async()=>{
 let reads=0;const w=fixture({readback:()=>{if(++reads===1)throw Error('synthetic read');return {};}});
 assert.equal((await w.c._roRunAiPlanBatch_(w.selection)).action,'DONE');assert.equal(reads,4);assert.equal(w.events.filter(e=>e.startsWith('continue:')).length,3);
 const single=fixture({readback:null});const r=await single.c._roRunAiPlanJob_(scopes[0]);assert.equal(r.readback,false);assert.equal(single.events.filter(e=>e.startsWith('readback:')).length,1);
});

for(const mode of ['cancelled','replaced','generation'])test('no recovery read after context is '+mode,async()=>{
 let w;w=fixture({readback:()=>{if(mode==='cancelled')w.c._roAiPlanBatch_.cancelled=true;else if(mode==='replaced')w.c._roRunAiPlanJob_._context={};else w.c._opGapRun_.gen++;return null;}});
 const r=await w.c._roRunAiPlanBatch_(w.selection);assert.equal(r.action,'STOPPED');assert.equal(w.events.filter(e=>e.startsWith('readback:')).length,1);assert.equal(w.events.filter(e=>e.startsWith('start:')).length,1);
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

test('a persisted running CA job stops All before any start and offers its exact identity',async()=>{
 const job={status:'RUNNING',runId:'OLD-CA',scope:scopes[2],cursor:12,total:37,counts:counts({created:3,regenerated:2,notReady:7})};
 const w=fixture({status:()=>({success:true,data:job})}),r=await w.c._roRunAiPlanBatch_(w.selection);
 assert.equal(r.code,'ANOTHER_JOB_RUNNING');assert.equal(w.c._roExistingAiPlan_.runId,'OLD-CA');assert.equal(w.events.length,0);assert.match(w.notices[0][2],/12 \/ 37/);
});

test('explicit resume rechecks exact run and continues without START',async()=>{
 const job={status:'RUNNING',runId:'OLD-CA',scope:scopes[2],cursor:12,total:37};
 const w=fixture({status:()=>({success:true,data:job}),continue:id=>({success:true,data:{status:'DONE',cursor:37,total:37,counts:counts({created:3,regenerated:2,notReady:32})}})});
 w.c._roExistingAiPlan_=job;assert.equal((await w.c._roResumeExistingAiPlan_()).action,'DONE');assert.deepEqual(w.events,['continue:OLD-CA','readback:'+Object.values(scopes[2]).join('|')]);
});

test('NO_ACTION-only scopes complete All; unaccounted NOT_READY still stops',async()=>{
 const w=fixture({counts:counts({created:0,notReady:1}),reasonCounts:{NO_ACTION:1}});assert.equal((await w.c._roRunAiPlanBatch_(w.selection)).completed,3);
 const bad=fixture({counts:counts({created:0,notReady:1}),reasonCounts:{MISSING_FACTS:1}});assert.equal((await bad.c._roRunAiPlanBatch_(bad.selection)).code,'REVIEW_REQUIRED');
});

test('reallocation-only is a non-purchasing outcome, not an All failure',async()=>{
 const w=fixture({counts:counts({created:0,notReady:1}),reasonCounts:{REALLOCATE:1}});
 const r=await w.c._roRunAiPlanBatch_(w.selection);
 assert.equal(r.action,'DONE');assert.equal(r.completed,3);
 assert.equal(w.events.filter(e=>e.startsWith('start:')).length,3);
 assert(!w.events.some(e=>/^(send|transfer|cancel):/.test(e)));
 assert.match(w.c._roAiPlanDoneMsg_(r.counts,{REALLOCATE:3}),/未建立調撥單/);
});

test('EU incident: 8 created + 30 NO_ACTION + 1 REALLOCATE advances only after readback',async()=>{
 const w=fixture({counts:counts({created:8,notReady:31}),reasonCounts:{NO_ACTION:30,REALLOCATE:1},
  continue:()=>({success:true,data:{status:'DONE',cursor:39,total:39,counts:counts({created:8,notReady:31}),reasonCounts:{NO_ACTION:30,REALLOCATE:1}}})});
 const r=await w.c._roRunAiPlanBatch_(w.selection);
 assert.equal(r.action,'DONE');assert.equal(r.completed,3);
 assert.equal(r.counts.created,24);assert.equal(r.counts.notReady,93);
 for(let i=1;i<scopes.length;i++)assert(w.events.indexOf('readback:'+Object.values(scopes[i-1]).join('|'))<w.events.indexOf('start:'+Object.values(scopes[i]).join('|')));
 const msg=w.notices.at(-1)[2];assert.match(msg,/僅需庫存調撥/);assert(!msg.includes('not ready'));assert(!msg.includes('with issues'));
});

test('REPRO published a91908c2: the same confirmed EU outcome wrongly stops the queue',async()=>{
 const source=require('node:child_process').execFileSync('git',['-c','safe.directory='+H.root,'show','a91908c22eba16e232eeea2371a9fc351cb5d7d5:assets/js/pages/request-order.js'],{cwd:H.root,encoding:'utf8'});
 const w=fixture({pageCode:extractCode(source),continue:()=>({success:true,data:{status:'DONE',cursor:39,total:39,
  counts:counts({created:8,notReady:31}),reasonCounts:{NO_ACTION:30,REALLOCATE:1}}})});
 const r=await w.c._roRunAiPlanBatch_(w.selection);
 assert.equal(r.action,'STOPPED');assert.equal(r.code,'REVIEW_REQUIRED');
 assert.equal(w.events.filter(e=>e.startsWith('start:')).length,1);
});

test('the recommendation owner defines REALLOCATE as no new purchase; the writer stays non-writing',()=>{
 const c=H.loadBundle(),row=H.ledger(c,[0,0,0,0],40);row.reallocation_in_qty_snapshot=20;
 const recommendation=H.plain(c.KMREC.generateOrderPlanningRecommendation(row,{unitsPerCarton:40}));
 assert.equal(recommendation.recommendationAction,'REALLOCATE');assert.equal(recommendation.totalRecommendedQty,0);
 const P=require('../js/core/supply-planning-request-draft-v2-persistence.js');let writes=0;
 const out=P.generateMonthlyFlat({recommendationType:'MONTHLY_ORDER',planningCycle:'2026-12',
  businessScope:{...scopes[0],sku:'SYN-SKU'},recommendation:{action:recommendation.recommendationAction}},
 {loadActiveContext:()=>({status:'CREATE'}),computeFacts:()=>({ready:true}),lockedApply:()=>{writes++;}});
 assert.equal(out.outcome,'NOT_ELIGIBLE');assert.equal(out.detail,'REALLOCATE');assert.equal(writes,0);
});

for(const reasons of [{NO_ACTION:29,REALLOCATE:1},{NO_ACTION:30,REALLOCATE:2},{NO_ACTION:30,REALLOCATE:-1},
 {NO_ACTION:30,REALLOCATE:'1'},{NO_ACTION:30,REALLOCATE:0.5},{NO_ACTION:30,MANUAL_REVIEW:1},
 {NO_ACTION:30,RECOMMENDATION_STALE:1},{NO_ACTION:30,REALLOCATE_AND_NEW_ORDER:1},{NO_ACTION:30,UNKNOWN_REASON:1}])test('non-order exceptions remain fail-closed '+JSON.stringify(reasons),async()=>{
 const w=fixture({continue:()=>({success:true,data:{status:'DONE',cursor:39,total:39,counts:counts({created:8,notReady:31}),reasonCounts:reasons}})});
 const r=await w.c._roRunAiPlanBatch_(w.selection);
 assert.equal(r.action,'STOPPED');assert.equal(r.code,'REVIEW_REQUIRED');
 assert.equal(w.events.filter(e=>e.startsWith('start:')).length,1);
 assert.match(w.notices.at(-1)[2],/8 created/);
});

test('REALLOCATE never bypasses readback failure',async()=>{
 const noReadback=fixture({readback:null,counts:counts({created:0,notReady:1}),reasonCounts:{REALLOCATE:1}});
 assert.equal((await noReadback.c._roRunAiPlanBatch_(noReadback.selection)).action,'STOPPED');
});

function submittedFixture(change=()=>{}){
 const canonical={success:true,data:{status:'SCOPE_READBACK',scope:scopes[0],total:0,drafts:[],conflicts:[],submittedSkus:['SP5020-M'],historicalSubmittedSkus:['SP5020-M'],
  gap_readiness:{contract:'GAP_READINESS_V1',product:'ORDER_PLANNING',state:'DONE',ready:true,run_id:'G',cycle_key:'2026-12',job_status:'DONE',lineage:{checked:26,matching:26,mismatched:0}}}};
 const result={status:'DONE',cursor:26,total:26,counts:counts({created:6,blockedConflict:1,notReady:19}),reasonCounts:{NO_ACTION:18,REALLOCATE:1,EXPLICIT_NEW_REQUEST_REQUIRED:1},reasonSamples:{EXPLICIT_NEW_REQUEST_REQUIRED:['SP5020-M']}};
 change(canonical,result);
 const w=fixture({continue:id=>({success:true,data:id==='R1'?result:{status:'DONE',cursor:1,total:1,counts:counts(),reasonCounts:{}}})});
 w.db.getActiveRequestOrderDrafts=async s=>{w.events.push('protected-readback:'+Object.values(s).join('|'));return canonical;};
 return w;
}
test('JP: verified submitted history is preserved without overwrite or successor and other sites continue',async()=>{
 const w=submittedFixture(),r=await w.c._roRunAiPlanBatch_(w.selection);
 assert.equal(r.action,'DONE');assert.equal(r.completed,3);assert.equal(r.preservedSubmitted,1);assert.equal(r.requiresReview,true);
 assert.equal(r.counts.blockedConflict,1);assert.equal(w.notices.at(-1)[0],'warn');assert.match(w.notices.at(-1)[2],/未建立後續 Request/);
 assert(w.events.findIndex(e=>e.startsWith('protected-readback:'))<w.events.indexOf('start:'+Object.values(scopes[1]).join('|')));
 assert(!w.events.some(e=>/^(send|submit|ensure|edit|cancel):/.test(e)));
});
for(const [label,mutate] of [
 ['generic BLOCKED_CONFLICT',(r,o)=>{o.reasonCounts={NO_ACTION:18,REALLOCATE:1,BLOCKED_CONFLICT:1};}],
 ['missing submitted history',r=>{r.data.historicalSubmittedSkus=[];}],
 ['wrong scope',r=>{r.data.scope=scopes[1];}],
 ['wrong cycle',r=>{r.data.gap_readiness.cycle_key='2027-01';}],
 ['wrong run',r=>{r.data.gap_readiness.run_id='OTHER';}],
 ['incomplete lineage',r=>{r.data.gap_readiness.lineage.matching=25;}],
 ['duplicate active draft',r=>{r.data.conflicts=[{sku:'OTHER'}];}],
 ['new active same SKU',r=>{r.data.total=1;r.data.drafts=[{scope:{...scopes[0],sku:'SP5020-M'},planningCycle:'2026-12'}];}],
 ['missing samples',(r,o)=>{o.reasonSamples={};}],
 ['truncated samples',(r,o)=>{o.counts.blockedConflict=2;o.reasonCounts.EXPLICIT_NEW_REQUEST_REQUIRED=2;o.total=27;o.cursor=27;}],
 ['extra failure',(r,o)=>{o.counts.failed=1;o.total=27;o.cursor=27;}],
 ['unknown extra reason',(r,o)=>{o.reasonCounts.UNKNOWN_REASON=1;}],
 ['read failure',r=>{r.success=false;}]
])test('submitted preservation fails closed: '+label,async()=>{
 const w=submittedFixture(mutate),r=await w.c._roRunAiPlanBatch_(w.selection);
 assert.equal(r.action,'STOPPED');assert.equal(w.events.filter(e=>e.startsWith('start:')).length,1);
});
test('submitted proof rejection stops; cancellation during proof never starts another site',async()=>{
 let release,entered;const ready=new Promise(r=>entered=r),gate=new Promise(r=>release=r);const w=submittedFixture();
 w.db.getActiveRequestOrderDrafts=async()=>{entered();await gate;return {success:false};};
 const pending=w.c._roRunAiPlanBatch_(w.selection);await ready;w.c.handleCancelRequestOrderDraftJob();release();
 assert.equal((await pending).action,'STOPPED');assert.equal(w.events.filter(e=>e.startsWith('start:')).length,1);
 const bad=submittedFixture();bad.db.getActiveRequestOrderDrafts=async()=>{throw Error('offline');};
 assert.equal((await bad.c._roRunAiPlanBatch_(bad.selection)).action,'STOPPED');
});
for(const field of ['blockedConflict','failed','needsConfirmation','committedUnverified'])test('REALLOCATE never bypasses '+field,async()=>{
 const conflict=fixture({continue:()=>({success:true,data:{status:'DONE',cursor:2,total:2,
  counts:counts({created:0,notReady:1,[field]:1}),reasonCounts:{REALLOCATE:1,REVIEW_NEEDED:1}}})});
 assert.equal((await conflict.c._roRunAiPlanBatch_(conflict.selection)).code,'REVIEW_REQUIRED');
 assert.equal(conflict.events.filter(e=>e.startsWith('start:')).length,1);
});

test('empty ACK and malformed DONE never become a successful zero result',async()=>{
 const w=fixture();for(const data of [{},{committed:true},{status:'RUNNING'},{status:'DONE',cursor:0,total:37,counts:counts({created:0})},{status:'DONE',cursor:1,total:1,counts:counts({created:0})}])assert.equal(w.c._roAiPlanContinueDisposition_({success:true,data}).code,'AI_PLAN_RESULT_UNCONFIRMED');
});

test('a malformed successful continuation is reconciled read-only before deciding whether to continue',async()=>{
 let n=0,probes=0;
 const w=fixture({continue:()=>++n===1?{success:true,data:{committed:true}}:{success:true,data:{status:'DONE',cursor:1,total:1,counts:counts()}},status:id=>{probes++;return {success:true,data:{runId:id,scope:scopes[0],status:'RUNNING',cursor:0,total:1}};}});
 assert.equal((await w.c._roRunAiPlanJob_(scopes[0])).action,'DONE');assert.equal(probes,1);assert.equal(n,2);
});

test('real 48 job drives two slices and returns the persisted nonzero counters, not a synthesized zero',async()=>{
 const c=H.loadGs(vm.createContext({console}),'48_api_v1_request_order_draft_job');let state,clock=1;
 const env={props:{get:()=>state,set:(k,v)=>state=v},lock:{acquire:()=>true,release(){}},nowMs:()=>clock++,timestamp:()=> '2026-12-13 12:00:00',newRunId:()=> 'ROD-SYNTHETIC-1',token:()=> 'token',
  envelope:(success,data)=>({success,data}),readGapBinding:()=>({jobRunId:'G',jobStatus:'DONE'}),enumerateEligible:()=>({skuList:Array.from({length:37},(_,i)=>'S'+i),planningCycle:'2026-12'}),readGapRowsMap:()=>({}),readUpcMap:()=>({}),
  generateOneSku:(scope,sku)=>({sku,status:Number(sku.slice(1))<3?'CREATED':Number(sku.slice(1))<5?'REGENERATED':'NOT_READY',code:'NO_ACTION'})};
 const w=fixture();w.db.startRequestOrderDraftJob=scope=>H.plain(c.reqDraftJobStart_(env,scope,{}));w.db.continueRequestOrderDraftJob=id=>{w.events.push('continue:'+id);return H.plain(c.reqDraftJobContinue_(env,id));};
 const r=await w.c._roRunAiPlanJob_(scopes[0]);assert.equal(r.action,'DONE');assert.equal(r.counts.created,3);assert.equal(r.counts.regenerated,2);assert.equal(r.counts.notReady,32);assert.equal(JSON.parse(state).cursor,37);assert.equal(w.events.filter(e=>e.startsWith('continue:')).length,2);
});

test('read-only status inspection reveals the old job without driving or starting it',async()=>{
 const job={status:'RUNNING',runId:'OLD',scope:scopes[2],cursor:12,total:37},w=fixture({status:()=>({success:true,data:job})});
 await w.c._roInspectAiPlanJob_();assert.equal(w.c._roExistingAiPlan_.runId,'OLD');assert.equal(w.events.length,0);
});

test('NO_ACTION completion is not advertised as an error; unknown counts are not zero',()=>{
 const w=fixture();assert.match(w.c._roAiPlanDoneMsg_(counts({created:0,notReady:1}),{NO_ACTION:1}),/No new draft was needed/);
 assert.match(w.c._roAiPlanDoneMsg_(null),/不是 0 筆/);
});
