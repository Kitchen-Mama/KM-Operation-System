'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const read = n => fs.readFileSync('assets/specs/active/apps-script/' + n + '.gs', 'utf8');
function context() { const c = vm.createContext({}); vm.runInContext(read('43_api_v1_gap_materialization') + '\n' + read('46_api_v1_gap_materialization_job'), c); return c; }
function worker(c, result) {
  const state = c.gapJobNewState_('ORDER_PLANNING', 'RUN-1', {calculationDate:'2026-12-14',calculationMonth:'2026-12'}, 1, '2026-12-15 14:00:00', 0);
  state.phase = 'COMPANY_SLICES'; const props = new Map([['GAP_JOB_ORDER_PLANNING', JSON.stringify(state)]]);
  const env = {props:{get:k=>props.get(k),set:(k,v)=>props.set(k,v)},lock:{acquire:()=>true,release(){}},
    openTarget:()=>({}),requireResultSheet:()=>({}),enumerateScopes:()=>[{company:'A',country:'US',marketplace:'Amazon'}],
    timestamp:()=> '2026-12-15 14:00:01',nowMs:()=>0,clearContinuationTriggers(){},scheduleContinuation(){},
    processSlice:()=>{if (result instanceof Error) throw result; return result;}};
  return {env,props};
}
test('scope failures cannot finish DONE, including adapters that omit the error counter',()=>{
  for (const errors of [undefined, 0, 1]) {
    const c=context(),w=worker(c,{written:0,errors,scopeErrors:[{scope:'A||US||Amazon',code:'ONGOING_INPUT_DRIFT'}]});
    const s=c.gapJobContinue_('ORDER_PLANNING',w.env);
    assert.equal(s.status,'FAILED'); assert.equal(s.rowsProcessed,0);assert.equal(s.errorCount,1);
    assert.equal(s.scopeErrors[0].code,'ONGOING_INPUT_DRIFT');assert.equal(c.gapJobPublicState_(s).scopeErrors.length,1);
  }
});
test('a complete valid slice still finishes DONE; historical retry diagnostics do not block recovery',()=>{
  const c=context(),w=worker(c,{written:1,ready:1});
  let s=JSON.parse(w.props.get('GAP_JOB_ORDER_PLANNING'));s.scopeErrors=[{scope:'A||US||Amazon',code:'TEMPORARY'}];
  w.props.set('GAP_JOB_ORDER_PLANNING',JSON.stringify(s));
  assert.equal(c.gapJobContinue_('ORDER_PLANNING',w.env).status,'DONE');
});
test('factory invalidation rewrites cannot subtract away a scope failure',()=>{
  const c=context(),w=worker(c,{written:0,errors:1,scopeErrors:[{scope:'A||US||Amazon',code:'READ_FAILED'}],factoryXco:{rewrite:{rows:9,fromError:9}}});
  const s=c.gapJobContinue_('ORDER_PLANNING',w.env);assert.equal(s.status,'FAILED');assert.equal(s.scopeFailureCount,1);
});
test('an incomplete harvest stops before factory allocation or invalidation writes',()=>{
  const c=context();let allocations=0,writes=0;
  c.gapOpRequireMergedSchema_=()=>{};c.gapBatchTimestamp_=()=>'';
  c.gapOpHarvestReceivers_=()=>({receivers:[],envByScope:{'A||US||Amazon':{success:false,errors:[{code:'ONGOING_INPUT_DRIFT'}]}}});
  c.gapOpXcoGuardPersisted_=()=>{allocations++;};c.gapUpsertRowsByKey_=()=>{writes++;};
  assert.throws(()=>c.gapProcessOrderPlanningScopeSlice_([],{}, {},{}, {},()=>{},{}),/ONGOING_INPUT_DRIFT/);
  assert.equal(allocations,0);assert.equal(writes,0);
});
test('input drift survives harvest and immediately requires a new calculation without advancing',()=>{
  const c=context();const h=c.gapOpHarvestReceivers_([{company:'A',country:'US',marketplace:'Amazon'}],{workspaceGet(){throw Error('ONGOING_INPUT_DRIFT');}}, {}, {});
  assert.equal(h.envByScope['A||US||Amazon'].errors[0].code,'ONGOING_INPUT_DRIFT');
  let error;try{c.gapOpRequireCompleteHarvest_(h);}catch(e){error=e;}
  const native = new Error(error.message);native.scopeErrors=error.scopeErrors;
  const w=worker(c,native);let s;
  s=c.gapJobContinue_('ORDER_PLANNING',w.env);assert.equal(s.status,'FAILED');assert.equal(s.restartRequired,true);assert.equal(s.lastError,'GAP_INPUT_CHANGED_RECALCULATE');
  for(let i=0;i<5;i++){s=c.gapJobContinue_('ORDER_PLANNING',w.env);if(s.status==='FAILED')break;}
  assert.equal(s.status,'FAILED');assert.equal(s.scopeCursor,0);assert.equal(s.scopeErrors.length,1);
});
test('transient scope failures retry the same cursor and can recover without losing diagnostics',()=>{
  const c=context(),error=Error('GAP_SCOPE_CALCULATION_FAILED');error.scopeErrors=[{scope:'A||US||Amazon',code:'SCOPE_PAGE_FAILED'}];
  const w=worker(c,error),first=c.gapJobContinue_('ORDER_PLANNING',w.env);
  assert.equal(first.status,'RUNNING');assert.equal(first.scopeCursor,0);assert.equal(first.scopeErrors[0].code,'SCOPE_PAGE_FAILED');
  w.env.processSlice=()=>({written:1,ready:1});
  const last=c.gapJobContinue_('ORDER_PLANNING',w.env);assert.equal(last.status,'DONE');assert.equal(last.scopeErrors[0].code,'SCOPE_PAGE_FAILED');
  const w2=worker(c,error);let failed;for(let i=0;i<5;i++){failed=c.gapJobContinue_('ORDER_PLANNING',w2.env);if(failed.status==='FAILED')break;}
  assert.equal(failed.status,'FAILED');assert.equal(failed.scopeCursor,0);
});
test('diagnostics remain bounded and never copy exception bodies or unknown error text',()=>{
  const c=context(),s={};
  assert.equal(c.gapScopeException_(Error('private text and token')).errors[0].code,'SCOPE_CALCULATION_EXCEPTION');
  for(let i=0;i<100;i++)c.gapJobRecordScopeErrors_(s,[{scope:'A'+i,code:'READ_FAILED',token:'secret'}]);
  assert.equal(s.scopeErrors.length,24);assert(!JSON.stringify(s).includes('secret'));
  c.gapJobRecordScopeErrors_(s,[{scope:'A0',code:'READ_FAILED'}]);assert.equal(s.scopeErrors.length,24);
  const long={};for(let i=0;i<24;i++)c.gapJobRecordScopeErrors_(long,[{scope:'倉'.repeat(100)+i,code:'READ_FAILED'}]);
  assert(Buffer.byteLength(JSON.stringify(long.scopeErrors))<=1800);assert.equal(long.scopeErrorsTruncated,true);
});
