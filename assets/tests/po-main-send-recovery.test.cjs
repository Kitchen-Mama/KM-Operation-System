'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=process.env.PO_RELEASE_ROOT||path.resolve(__dirname,'../..');
const base=process.env.BASE_MAIN_ROOT||root;
const {extract}=require(path.join(base,'assets/tests/fixtures/po-main-frontend-extract.cjs'));
const source=fs.readFileSync(path.join(root,'assets/js/pages/request-order.js'),'utf8');
function host(){
  const names=['_roPrepareSendPlan_','_roSendResumeConfirmSummary_','_roSendRunToCompletion_','_roSendWrittenSoFar_'];
  const code=extract(source.replace(/^async function /gm,'function '),n=>names.includes(n),()=>false)
    .map(f=>/^_(roPrepareSendPlan|roSendRunToCompletion)_$/.test(f.name)?'async '+f.text:f.text).join('\n');
  const c=vm.createContext({window:{KM:{DB:{}}},console,_roSetSendState_(){}});vm.runInContext(code,c);return c;
}
const plain=v=>JSON.parse(JSON.stringify(v));
const payload={planning_cycle:'2026-12',tier_scope:'ALL',execution_planning_cycle:'2026',allocation_draft_ids:['SAME-GEN'],intents:[{sku:'S',tiers:{T2:{order_qty:40}}}]};
const blocked={success:false,error:{code:'SEND_EXECUTION_RECONCILIATION_REQUIRED'}};
const state=extra=>({status:'FAILED',orchestration_key:'SAME-KEY',workset_checksum:'FROZEN',planning_cycle:'2026-12',tier_scope:'ALL',
  counts:{positive_selected_tier_allocations:1,expected_request_order_headers:1,expected_request_order_lines:1,total_units:40},
  series_done:0,series_total:1,lease_held:false,cycle_owner:'SAME-KEY',resumable:true,request_orders:[],...extra});

test('fresh preview is unchanged and never reads status or executes',async()=>{
  const c=host(),calls=[],reply={success:true,data:{status:'PREVIEW'}};
  const result=await c._roPrepareSendPlan_({sendRequestOrderOrchestration:async p=>{calls.push(plain(p));return reply;},getRequestOrderSendStatus(){throw Error('not called');}},payload);
  assert.equal(result,reply);assert.deepEqual(calls,[{mode:'preview',...payload}]);
});
test('only the exact journal refusal starts a read, with the identical complete identity payload',async()=>{
  const c=host();let writes=0,reads=0;
  const db={sendRequestOrderOrchestration:async()=>{writes++;return blocked;},getRequestOrderSendStatus:async p=>{reads++;assert.deepEqual(plain(p),payload);return{success:true,data:state()};}};
  const r=await c._roPrepareSendPlan_(db,payload);assert.equal(writes,1);assert.equal(reads,1);assert.equal(r.success,true);
  assert.equal(r.data.confirm_with_checksum,'FROZEN');assert.equal(r.data.orchestration_key,'SAME-KEY');assert.equal(r.data.recovery,true);
  for(const code of ['SEND_EXECUTION_RECONCILIATION_REQUIRED_OTHER','SEND_WORKSET_DRIFT','REQUEST_TIMEOUT_WRITE_INDETERMINATE']){
    const refusal={success:false,error:{code}};assert.equal(await c._roPrepareSendPlan_({...db,sendRequestOrderOrchestration:async()=>refusal},payload),refusal);
  }assert.equal(reads,1);
});
for(const extra of [{lease_held:true},{cycle_owner:'FOREIGN'},{resumable:false},{status:'UNKNOWN'},{status:'NO_JOURNAL'},
  {planning_cycle:'2027-01'},{tier_scope:'T1'},{workset_checksum:''},{orchestration_key:''},{counts:null},
  {counts:{positive_selected_tier_allocations:'bad'}},{counts:{positive_selected_tier_allocations:0}}]){
  test('unproven/busy status refuses without another preview or execute '+JSON.stringify(extra),async()=>{
    const c=host();let calls=0;const r=await c._roPrepareSendPlan_({sendRequestOrderOrchestration:async()=>{calls++;return blocked;},
      getRequestOrderSendStatus:async()=>({success:true,data:state(extra)})},payload);
    assert.equal(calls,1);assert.equal(r.success,false);assert.equal(r.recoveryPending,true);
  });
}
test('missing, failed and throwing read transports stay unknown and never clear/recreate journals',async()=>{
  const c=host();for(const fn of [undefined,async()=>({success:false}),async()=>{throw Error('offline');}]){
    let calls=0;const r=await c._roPrepareSendPlan_({sendRequestOrderOrchestration:async()=>{calls++;return blocked;},getRequestOrderSendStatus:fn},payload);
    assert.equal(calls,1);assert.equal(r.success,false);assert.equal(r.recoveryPending,true);
  }
});
test('saved FAILED execution resumes using only original checksum/payload; previous outputs survive a later refusal',async()=>{
  const c=host();let writes=0;
  const plan=state({recovery:true,request_orders:[{request_order_id:'ALREADY-CREATED'}]});
  c.window.KM.DB.sendRequestOrderOrchestration=async p=>{writes++;assert.deepEqual(plain(p),{...payload,mode:'execute',confirmed_checksum:'FROZEN',continuation:0});return {success:false,error:{code:'SEND_WORKSET_DRIFT'}};};
  const r=await c._roSendRunToCompletion_(payload,'FROZEN',plan,1);assert.equal(writes,1);assert.equal(r.done,false);assert.equal(r.written.reused[0].request_order_id,'ALREADY-CREATED');
});
test('completed status requires a proven final result; result adoption dispatches zero writes',async()=>{
  const c=host(),result={status:'COMPLETED',verified_headers:1,verified_lines:1};let calls=0;
  const db={sendRequestOrderOrchestration:async()=>{calls++;return blocked;},getRequestOrderSendStatus:async()=>({success:true,data:state({status:'COMPLETED',result})})};
  const pv=await c._roPrepareSendPlan_(db,payload);assert.equal(pv.success,true);c.window.KM.DB.sendRequestOrderOrchestration=()=>{throw Error('Do not execute');};
  const done=await c._roSendRunToCompletion_(payload,'FROZEN',pv.data,1);assert.equal(done.done,true);assert.equal(done.confirmedByReadback,true);assert.equal(done.data,result);assert.equal(calls,1);
  db.getRequestOrderSendStatus=async()=>({success:true,data:state({status:'COMPLETED',result:{status:'PARTIAL'}})});
  assert.equal((await c._roPrepareSendPlan_(db,payload)).success,false);
});
test('recovery confirmation names frozen identity and reuse; actual flow checks status before the existing consent/execute',()=>{
  const c=host(),summary=c._roSendResumeConfirmSummary_(state(),'All Request');assert.match(summary,/SAME-KEY/);assert.match(summary,/FROZEN/);assert.match(summary,/reused, not recreated/);assert.doesNotMatch(summary,/undefined/);
  assert.match(source,/const pv = await _roPrepareSendPlan_\(DB, basePayload\)/);
  assert.match(source,/confirm\(plan\.recovery \? _roSendResumeConfirmSummary_/);
  assert.match(source,/recoveryPending \? 'recovery' : 'preview'/);
  const begin=source.indexOf('const pv = await _roPrepareSendPlan_');const end=source.indexOf('// ---- COMMIT.',begin);
  assert(!source.slice(begin,end).includes('mode: \'execute\''),'No execute before consent');
});
