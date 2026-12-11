'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm'), crypto = require('node:crypto');
const { loadBundle, loadGs, ledger, plain } = require('./po-main-core-helpers.cjs');
const { extract } = require('./fixtures/po-main-frontend-extract.cjs');
const gs = 'assets/specs/active/apps-script/';
const read = p => fs.readFileSync(p,'utf8');
const actions = ['requestOrderDraft.job.start','requestOrderDraft.job.continue','requestOrderDraft.job.cancel','requestOrderDraft.job.status'];
const scope = {company:'KM',country:'US',marketplace:'Amazon'};
const runId = 'ROD-KM-US-Amazon-1796860800000';
function browser(overrides = {}, writeAllowed = true) {
  const calls = [], buttons = {'#ro-ai-plan-btn':{style:{}},'#replen-ai-plan-btn':{style:{}}};
  const window = {KM:{passwordAccess:{assertWriteAllowed(){if (!writeAllowed) throw Error('WRITE_DENIED');}}}};
  const document = {readyState:'loading',addEventListener(){},querySelectorAll:key=>buttons[key]?[buttons[key]]:[]};
  const c = vm.createContext({window,document,navigator:{},URL,location:{href:'https://example.test/'}});
  vm.runInContext(read('production-config.js'), c);
  const C = window.KM_PRODUCTION_CONFIG_;
  const gate = {environment:'KM_PRODUCTION',profile_id:C.profile_id,policy_sha256:C.policy_sha256,db_fp:C.db_fp,
    bound_equals_constant:true,module_stamps_ok:true,flat_v2:true,administration_enabled:false,ai_plan_enabled:false,
    order_planning_ai_plan_enabled:true,...overrides};
  window.fetch = async (url,init) => {calls.push({url,init});return {json:async()=>({success:true,production_gate:gate})};};
  vm.runInContext(read('production-guard.js'),c);
  return {C,c,window,calls,buttons,post:(action,payload)=>window.fetch(C.endpoint,{method:'POST',body:JSON.stringify({action,payload})})};
}
test('only the four Order Planning job actions are added; inventory generation remains off', () => {
  const c = {}; vm.runInNewContext(read(gs+'01_router.gs'),c);
  const p = c.RTR_PRODUCTION_PROFILE_, copy = {...p}; delete copy.policy_sha256;
  assert.equal(p.policy_sha256,crypto.createHash('sha256').update(JSON.stringify(copy)).digest('hex'));
  for (const action of actions) assert(p.allowed.includes(action));
  assert(p.reads.includes('requestOrderDraft.job.status'));
  for (const action of actions.slice(0,3)) assert(!p.reads.includes(action));
  for (const a of ['weeklyAiPlan.generate','requestOrderDraft.generateFromGap','generateRecommendationDraftLocked']) assert(!p.allowed.includes(a));
  assert.equal(p.ai_plan_enabled,false); assert.equal(p.order_planning_ai_plan_enabled,true);
  const h = browser(); assert.equal(h.C.endpoint,p.endpoint);assert.deepEqual(plain(h.C.allowed),plain(p.allowed));
  assert.equal(h.C.policy_sha256,p.policy_sha256);
});
test('matched capability enables only Order Planning button and job writes; status is read-only',async()=>{
  const h=browser();await h.window.KM_PRODUCTION_GUARD_.ready();
  assert.equal(h.buttons['#ro-ai-plan-btn'].hidden,false);assert.equal(h.buttons['#replen-ai-plan-btn'].hidden,true);
  await h.post(actions[0],{scope});await h.post(actions[1],{runId});await h.post(actions[2],{runId});
  await h.post(actions[3],{runId:null});assert.equal(h.calls.length,5);
  const readOnly=browser({},false);await readOnly.post(actions[3],{runId:null});
  await assert.rejects(readOnly.post(actions[0],{scope}),/WRITE_DENIED/);assert.equal(readOnly.calls.length,2);
});

test('stock rollout retains exact previous actions but does not enable AI on the previous GS policy',async()=>{
  const h=browser({policy_sha256:'0a3428b3c4bf6e1a74ebc5315e95aba7d91a62f6554c48591595b3c11e426161'});
  await h.window.KM_PRODUCTION_GUARD_.ready();
  assert.equal(h.window.KM_PRODUCTION_GUARD_.isActionAllowed('updatePurchaseOrderHeader'),true);
  assert.equal(h.window.KM_PRODUCTION_GUARD_.isActionAllowed('shipment.confirm.accept'),true);
  assert.equal(h.window.KM_PRODUCTION_GUARD_.isActionAllowed('requestOrderDraft.job.start'),false);
  assert.equal(h.buttons['#ro-ai-plan-btn'].hidden,true);
  await assert.rejects(h.post('requestOrderDraft.job.start',{scope}),/PRODUCTION/);
});
test('missing scoped capability never exposes or dispatches AI job',async()=>{
  for(const capability of [false,undefined]){
    const h=browser({order_planning_ai_plan_enabled:capability});await h.window.KM_PRODUCTION_GUARD_.ready();
    assert.equal(h.buttons['#ro-ai-plan-btn'].hidden,true);
    await assert.rejects(h.post(actions[0],{scope}),/PRODUCTION_ORDER_AI_BACKEND_UPDATE_REQUIRED/);assert.equal(h.calls.length,1);
  }
});

test('monthly supply rollout preserves exact V8 actions without weakening its identity guard',async()=>{
  const parent='94592c516978c4725464d7995135ce007fa1d70dc42488712ac2fcabc2d2bba6';
  const h=browser({policy_sha256:parent});await h.window.KM_PRODUCTION_GUARD_.ready();
  for(const a of h.C.allowed) assert.equal(h.window.KM_PRODUCTION_GUARD_.isActionAllowed(a),!actions.includes(a),a);
  assert.equal(h.window.KM_PRODUCTION_GUARD_.isActionAllowed('unknown.action'),false);
  for(const bad of [{db_fp:'WRONG'},{module_stamps_ok:false},{bound_equals_constant:false}]){
    const b=browser({policy_sha256:parent,...bad});
    await assert.rejects(b.post('getTable',{table:'request_orders'}),/PRODUCTION_IDENTITY_MISMATCH/);
  }
  const ro=browser({policy_sha256:parent},false);
  await assert.rejects(ro.post('updatePurchaseOrderHeader',{}),/WRITE_DENIED/);
});

test('exact pre-quantity policy retains non-AI actions but cannot start an uncorrected AI job',async()=>{
  const previous='186439b66a4a43b7d0a4a991f1410426b8c868f350a977e55445d9bef6698487';
  const h=browser({policy_sha256:previous});await h.window.KM_PRODUCTION_GUARD_.ready();
  for(const a of h.C.allowed) assert.equal(h.window.KM_PRODUCTION_GUARD_.isActionAllowed(a),!actions.includes(a),a);
  await assert.rejects(h.post(actions[0],{scope}),/PRODUCTION_ORDER_AI_BACKEND_UPDATE_REQUIRED/);
  assert.equal(h.buttons['#ro-ai-plan-btn'].hidden,true);
  for(const bad of [{db_fp:'WRONG'},{module_stamps_ok:false},{bound_equals_constant:false},{flat_v2:false}]) {
    const b=browser({policy_sha256:previous,...bad});
    await assert.rejects(b.post('getTable',{table:'request_orders'}),/PRODUCTION_IDENTITY_MISMATCH/);
  }
});
test('exact pre-New-only backend retains non-AI actions without identity mismatch',async()=>{
  const previous='1e2012c92c42746ca4047eee3eee1c6e4c465c26e3cee03adb088b7d3b599f8f';
  const h=browser({policy_sha256:previous});await h.window.KM_PRODUCTION_GUARD_.ready();
  for(const a of h.C.allowed) assert.equal(h.window.KM_PRODUCTION_GUARD_.isActionAllowed(a),!actions.includes(a),a);
  await assert.rejects(h.post(actions[0],{scope}),/PRODUCTION_ORDER_AI_BACKEND_UPDATE_REQUIRED/);
  assert.equal(h.buttons['#ro-ai-plan-btn'].hidden,true);
  for(const bad of [{db_fp:'WRONG'},{module_stamps_ok:false},{bound_equals_constant:false},{flat_v2:false},{administration_enabled:true}]) {
    await assert.rejects(browser({policy_sha256:previous,...bad}).window.KM_PRODUCTION_GUARD_.ready(),/PRODUCTION_IDENTITY_MISMATCH/);
  }
});

test('exact pre-PO-timing backend stays readable but AI requires the corrected date resolver',async()=>{
  const previous='382060cf58d776bbc11450fb42d04631bda78f7168389d2992ad4da00fbc7dc3';
  const h=browser({policy_sha256:previous});await h.window.KM_PRODUCTION_GUARD_.ready();
  for(const a of h.C.allowed) assert.equal(h.window.KM_PRODUCTION_GUARD_.isActionAllowed(a),!actions.includes(a),a);
  await assert.rejects(h.post(actions[0],{scope}),/PRODUCTION_ORDER_AI_BACKEND_UPDATE_REQUIRED/);
  for(const bad of [{db_fp:'WRONG'},{module_stamps_ok:false},{bound_equals_constant:false},{flat_v2:false},{ai_plan_enabled:true}]) {
    await assert.rejects(browser({policy_sha256:previous,...bad}).window.KM_PRODUCTION_GUARD_.ready(),/PRODUCTION_IDENTITY_MISMATCH/);
  }
});

test('owner-approved exact parent preserves only its frozen existing actions; AI still requires new GS',async()=>{
  const h=browser({policy_sha256:'a258fd47865482ba1a197a759ed3bd4d9012c7e1d32ca6eedad219f518c5b7a5'});
  await h.window.KM_PRODUCTION_GUARD_.ready();
  const previous=JSON.parse(/var preOrderAiActions = Object.freeze\((\[[^\n]+\])\);/.exec(read('production-guard.js'))[1]);
  assert.deepEqual(plain(h.C.allowed.filter(a=>!previous.includes(a)).sort()),actions.slice().sort());
  for(const action of previous) assert.equal(h.window.KM_PRODUCTION_GUARD_.isActionAllowed(action),true,action);
  for(const [a,p] of [[actions[0],{scope}],[actions[1],{runId}],[actions[2],{runId}],[actions[3],{runId:null}]])
    await assert.rejects(h.post(a,p),/PRODUCTION_ORDER_AI_BACKEND_UPDATE_REQUIRED/);
  assert.equal(h.calls.length,1);assert.equal(h.buttons['#ro-ai-plan-btn'].hidden,true);
  await h.post('getTable',{table:'request_orders'});await h.post('updatePurchaseOrderHeader',{purchase_order_id:'OFFLINE'});
  assert.equal(h.calls.length,3);assert.equal(h.window.KM_PRODUCTION_GUARD_.isActionAllowed('unknown.action'),false);
});
test('parent compatibility never bypasses target, module, unknown-policy or write authorization checks',async()=>{
  const old='a258fd47865482ba1a197a759ed3bd4d9012c7e1d32ca6eedad219f518c5b7a5';
  for(const bad of [{db_fp:'WRONG'},{module_stamps_ok:false},{bound_equals_constant:false},{flat_v2:false},{policy_sha256:'UNRECOGNIZED'}]){
    const h=browser({policy_sha256:old,...bad});await assert.rejects(h.post('getTable',{table:'request_orders'}),/PRODUCTION_IDENTITY_MISMATCH/);assert.equal(h.calls.length,1);
  }
  const h=browser({policy_sha256:old},false);await assert.rejects(h.post('updatePurchaseOrderHeader',{}),/WRITE_DENIED/);assert.equal(h.calls.length,0);
});
test('browser and router reject all-scope, overwrite and cycle overrides, missing/wrong runIds',async()=>{
  const c={};vm.runInNewContext(read(gs+'01_router.gs'),c);
  const invalid=[
    [actions[0],{scope:{...scope,country:'All'}}], [actions[0],{scope:{...scope,company:''}}],
    [actions[0],{scope:{...scope,sku:'SKU'}}], [actions[0],{scope,confirmRegenerateOverUserEdits:true}],
    [actions[0],{scope,planningCycle:'2026-01'}], [actions[0],{scope,mode:'AUTO'}],
    [actions[1],{runId:null}], [actions[2],{}], [actions[2],{runId:'OTHER'}], [actions[3],{runId:'OTHER'}]
  ];
  for(const [a,p] of invalid){
    assert.equal(c.rtrActionGate_(a,{payload:p}).code,'PRODUCTION_ORDER_AI_SCOPE_REFUSED');
    const h=browser();await assert.rejects(h.post(a,p),/PRODUCTION_ORDER_AI_SCOPE_REFUSED/);assert.equal(h.calls.length,0);
  }
  for(const [a,p] of [[actions[0],{scope}],[actions[1],{runId}],[actions[2],{runId}],[actions[3],{runId:null}]]) assert.equal(c.rtrActionGate_(a,{payload:p}),null);
});
function jobEnv(c, rows, opts={}) {
  const store=new Map(), saved=new Map();let serial=0, held=false;
  const env={props:{get:k=>store.get(k),set:(k,v)=>store.set(k,v)},lock:{acquire(){if(held)return false;held=true;return true;},release(){held=false;}},
    timestamp:()=> '2026-12-10 13:00:00',nowMs:()=>1796860800000,token:()=> 'T'+(++serial),newRunId:()=>runId,
    envelope:(success,data,code)=>({success,data,code}),readGapBinding:()=>({jobRunId:'GAP-CURRENT',jobStatus:opts.gapStatus||'DONE'}),
    enumerateEligible:()=>({skuList:Object.keys(rows),planningCycle:'2026-12'}),readGapRowsMap:()=>rows,readUpcMap:()=>Object.fromEntries(Object.keys(rows).map(k=>[k,40])),
    maxSkusPerContinue:1,generateOneSku(s,sku,row,upc,jobOpts){
      assert.equal(held,false,'SKU writer must not inherit job lock');assert.equal(jobOpts.confirmRegenerateOverUserEdits,false);
      if(opts.editedSku===sku)return{sku,status:'REGENERATE_NEEDS_CONFIRMATION',code:'REGENERATE_NEEDS_CONFIRMATION'};
      const result=c.recGenMapGapRowToFacts_(row,upc);
      if(!result.ready)return{sku,status:'NOT_READY',code:result.reason};
      saved.set(sku,plain(result.lines));return{sku,status:'CREATED',draftId:'D-'+sku};
    }};
  return {env,store,saved};
}
test('real gap projection -> persisted materialized facts -> bounded draft job uses T1-T3 batches only',()=>{
  const c=loadGs(loadGs(loadGs(loadGs(loadBundle(),'42_api_v1_recommendation_workspace'),'43_api_v1_gap_materialization'),'47_api_v1_recommendation_generation'),'48_api_v1_request_order_draft_job');
  const projected=c.recoWsBuildMonthlyProjection_(['2027-01','2027-02','2027-03','2027-04'],0,{'2027-01':10,'2027-02':10,'2027-03':10,'2027-04':1000},[],40,null);
  const row=c.gapOpMapFromLines_([{monthlyProjection:projected}],scope,'SKU-A','2026-12');row.calculated_at='2026-12-10 13:00:00';
  const other={...row,sku:'SKU-B'}, h=jobEnv(c,{'SKU-A':row,'SKU-B':other},{editedSku:'SKU-B'});
  const start=c.reqDraftJobStart_(h.env,scope,{});assert.equal(start.success,true);assert.equal(h.saved.size,0);
  let result=c.reqDraftJobContinue_(h.env,runId);assert.equal(result.data.hasMore,true);
  result=c.reqDraftJobContinue_(h.env,runId);assert.equal(result.data.status,'DONE');
  const lines=h.saved.get('SKU-A');assert.deepEqual(lines.map(l=>l.request_bucket),['T1','T2','T3']);
  assert.deepEqual(lines.map(l=>l.recommendedQty),[40,0,0]);assert.equal(lines.reduce((n,l)=>n+l.recommendedQty,0),40);
  assert.equal(row.t4_demand_qty,1000);assert.equal(result.data.counts.needsConfirmation,1);assert.equal(h.saved.has('SKU-B'),false);
  const size=h.store.size;c.reqDraftJobContinue_(h.env,runId);assert.equal(h.saved.size,1);assert.equal(h.store.size,size);
});
test('running gap and yesterday legacy READY ledger do not fabricate draft quantities',()=>{
  const c=loadGs(loadGs(loadBundle(),'47_api_v1_recommendation_generation'),'48_api_v1_request_order_draft_job');
  const row=ledger(c), legacy={...row};for(const k of Object.keys(legacy))if(k.includes('production')||k.includes('period_use')||k.includes('carry_out'))delete legacy[k];
  const busy=jobEnv(c,{SKU:row},{gapStatus:'RUNNING'});assert.equal(c.reqDraftJobStart_(busy.env,scope,{}).code,'ORDER_PLANNING_GAP_NOT_READY');assert.equal(busy.store.size,0);
  const h=jobEnv(c,{SKU:legacy});c.reqDraftJobStart_(h.env,scope,{});const r=c.reqDraftJobContinue_(h.env,runId);
  assert.equal(h.saved.size,0);assert.equal(r.data.counts.notReady,1);assert.equal(r.data.counts.created,0);
});
test('readback failure does not report a confirmed Order Allocation',()=>{
  const source=read('assets/js/pages/request-order.js'), ctx=vm.createContext({});
  vm.runInContext(extract(source,n=>n==='_roAiPlanOverall_',()=>false).map(p=>p.text).join('\n'),ctx);
  assert.equal(ctx._roAiPlanOverall_({kind:'DONE',readback:'FAILED'}),'DRAFTS_UNCONFIRMED');
});
