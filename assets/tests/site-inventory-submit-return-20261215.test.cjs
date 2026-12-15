'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const H = require('./po-main-core-helpers.cjs');
const {extract} = require('./fixtures/po-main-frontend-extract.cjs');
const source = H.read('assets/js/pages/inventory-replenishment.js');

function world() {
  const callbacks = [], calls = {reads:0,stockPaints:0,decisions:[]};
  const scope = {company:'FixtureCo',country:'US',marketplace:'Shopify'};
  const c = vm.createContext({Promise,Date,JSON,Object,AbortController,
    window:{KM:{api:{getWorkspace(){}}}}, _irMountGen:3, _irRecoSeq:2, _irRecoAbort:null, _irDisplayProgress_:null,
    _irSearch:{seq:9}, _irRecoState:{status:'READY',loadedOk:true,contextKey:JSON.stringify(scope),source:{}},
    scope, applied:'US|SHOP', needsProbe:true,
    _irRecommendationWorkspaceEnabled:()=>true,
    _irRecoScopeRequest:()=>c.scope,
    _irAppliedScopeKey_:()=>c.applied,
    _irNeedsProbe_:()=>c.needsProbe,
    _irAfterRevisionProbe_:fn=>{callbacks.push(fn);return null;},
    _irSourceVerdict_:()=>({verdict:'SUPERSEDED'}),
    _irSourceStamp_:()=>({planning:52,exposure:150}),
    _irResultMatchesAppliedScope_:()=>true,
    _irRecoCacheKey:()=> 'CACHE', _irRecoCacheLoad:()=>({}), _irRecoCacheGet:()=>null,
    _irSiteCalculationDateCurrent_:()=>true,
    _irPaintDisplayProgress_:()=>{}, _irRecoRerenderSummaries:()=>{},
    _irRecoPaintReadStateCells_:()=>{}, _irPaintSiteOverseasAllocation_:()=>{calls.stockPaints++;},
    _IR_RECO_DIAG_:{marks:{},timing:{}}, _irRecoNowMs_:()=>1,
    _irReadDisplayStable_:()=>{calls.reads++;return new Promise(()=>{});}
  });
  const names = ['_irRecoBlank','_irRecoCancelInFlight_','_irRecoEnsureForRestoredScope_',
    'loadRecommendationWorkspace_','_irRecoReadFence_','_irRecoReadFenceCurrent_'];
  vm.runInContext(extract(source,n=>names.includes(n),()=>false).map(x=>x.text).join('\n'),c);
  return {c,calls,flush(){c.needsProbe=false;callbacks.splice(0).forEach(fn=>fn());}};
}

for (const entry of ['loadRecommendationWorkspace_','_irRecoEnsureForRestoredScope_']) {
  for (const change of ['unmount','new-search','new-scope','cancel']) {
    test(`${entry}: a delayed revision decision cannot read after ${change}`,()=>{
      const w=world();
      w.c[entry](d=>w.calls.decisions.push(d));
      assert.equal(w.calls.reads,0);
      if(change==='unmount') {w.c._irMountGen++;w.c._irRecoCancelInFlight_('DISABLED');}
      if(change==='new-search') w.c._irSearch.seq++;
      if(change==='new-scope') {w.c.applied='CA|OTHER';w.c.scope={...w.c.scope,country:'CA'};}
      if(change==='cancel') w.c._irRecoCancelInFlight_('DISABLED');
      w.flush();
      assert.equal(w.calls.reads,0,'old revision callback dispatched a workspace read');
      assert.equal(w.calls.stockPaints,0,'old callback repainted another lifecycle');
    });
  }
  test(`${entry}: a current revision decision still starts the canonical read once`,()=>{
    const w=world();w.c[entry]();w.flush();
    assert.equal(w.calls.reads,1);
    assert.equal(w.c._irRecoState.status,'LOADING');
    assert.equal(w.c._irRecoState.loadedOk,false);
    assert.equal(w.calls.stockPaints,1,'loading must replace an old Unavailable stock marker');
  });
}

test('diagnostic identifies the lifecycle and does not erase the previous failed read on unmount',()=>{
  const w=world();
  w.c._irRecoState={status:'API_ERROR',loadedOk:false,scope:w.c.scope,
    errors:[{code:'INVENTORY_DISPLAY_SOURCE_UNCONFIRMED',message:'private details not retained'}]};
  w.c._irRecoCancelInFlight_('DISABLED');
  assert.equal(w.c._irRecoState.status,'DISABLED');
  assert.equal(w.c._irRecoLastReadFailure_.code,'INVENTORY_DISPLAY_SOURCE_UNCONFIRMED');
  assert.equal(w.c._irRecoLastReadFailure_.status,'API_ERROR');
  assert.equal(w.c._irRecoLastReadFailure_.message,undefined);
});
