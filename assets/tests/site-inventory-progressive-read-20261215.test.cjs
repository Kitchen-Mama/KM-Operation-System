'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const H=require('./po-main-core-helpers.cjs');
const {extract}=require('./fixtures/po-main-frontend-extract.cjs');
const source=H.read('assets/js/pages/inventory-replenishment.js');
const scope={company:'ResUS',country:'US',marketplace:'Amazon'};
function functions(names){return extract(source,n=>names.includes(n),()=>false).map(x=>x.text).join('\n');}
function env(page,total=32){return {success:true,data:{scope,lines:Array.from({length:Math.min(8,total-(page-1)*8)},(_,i)=>{
 const sku='S'+((page-1)*8+i);return {sku,recommendationLineId:'L'+sku,horizonBasis:{avgSalesPerDay:10}};
}),pagination:{page,size:8,total,totalPages:Math.ceil(total/8),unit:'SKU'}},meta:{readPurpose:'SITE_INVENTORY_DISPLAY',
 siteInventoryDisplayVersion:'site-inventory-display-batches-20261214-v1',horizonFormula:'SITE_DAILY_V2',sourceRevision:'R1',
 calculationDate:'2026-12-15',calculationMonth:'2026-12',planningCycle:'RECO-2026-12',siteTimeZone:'America/Los_Angeles',recommendationWorkspaceHandlerVersion:'V1'}};}
const tick=()=>new Promise(setImmediate);
function scheduler(){const pending=new Map(),calls=[];let active=0,peak=0;
 const c=vm.createContext({Promise,Number,Error,window:{KM:{api:{getWorkspace(_n,p){calls.push(p.pagination.page);active++;peak=Math.max(peak,active);
  return new Promise(resolve=>pending.set(p.pagination.page,answer=>{active--;resolve(answer);}));}}}}});
 vm.runInContext(functions(['_irReadDisplayPages_']),c);
 return {read:c._irReadDisplayPages_,calls,answer:(p,e=env(p))=>{assert(pending.has(p));pending.get(p)(e);pending.delete(p);},peak:()=>peak};}

test('first verified batch appears before completion; only two subsequent requests run together and final order is deterministic',async()=>{
 const s=scheduler(),progress=[];const result=s.read({scope},{onBatch:(e,i)=>progress.push({page:e.data.pagination.page,count:i.loadedSkus})});
 assert.deepEqual(s.calls,[1]);s.answer(1);await tick();assert.deepEqual(s.calls,[1,2,3]);assert.deepEqual(progress,[{page:1,count:8}]);
 s.answer(3);await tick();assert.deepEqual(s.calls,[1,2,3,4]);s.answer(4);await tick();s.answer(2);
 const e=await result;assert.equal(e.success,true);assert.equal(s.peak(),2);
 assert.deepEqual(H.plain(e.data.lines.map(l=>l.sku)),Array.from({length:32},(_,i)=>'S'+i));
 assert.deepEqual(progress.map(p=>p.count),[8,16,24,32]);assert.equal(e.meta.atomicSnapshot,false);
});
test('a failed batch settles immediately, stops new work and ignores an already-running late response',async()=>{
 const s=scheduler(),progress=[];const result=s.read({scope},{onBatch:e=>progress.push(e.data.pagination.page)});
 s.answer(1);await tick();s.answer(2,{success:false,errors:[{code:'REQUEST_TIMEOUT'}]});
 const e=await result;assert.equal(e.success,false);assert.equal(e.errors[0].code,'REQUEST_TIMEOUT');
 assert.deepEqual(s.calls,[1,2,3]);s.answer(3);await tick();assert.deepEqual(progress,[1]);assert.equal(e.data,undefined);
});
test('out-of-order source changes reject and late answers cannot publish another batch',async()=>{
 const s=scheduler(),progress=[];const result=s.read({scope},{onBatch:e=>progress.push(e.data.pagination.page)});
 s.answer(1);await tick();const bad=env(3);bad.meta.sourceRevision='R2';s.answer(3,bad);
 await assert.rejects(result,/sources changed/);s.answer(2);await tick();assert.deepEqual(progress,[1]);assert.deepEqual(s.calls,[1,2,3]);
});
test('aborted reads never dispatch more pages or publish late batches',async()=>{
 const s=scheduler(),progress=[],signal={aborted:false};const result=s.read({scope},{signal,onBatch:e=>progress.push(e.data.pagination.page)});
 s.answer(1);await tick();signal.aborted=true;s.answer(2);s.answer(3);
 await assert.rejects(result,/superseded/);assert.deepEqual(progress,[1]);assert.deepEqual(s.calls,[1,2,3]);
});
function display(){const c=vm.createContext({window:{},Promise,Number,Date,Error,Object,_irRecoSeq:7,_irDisplayProgress_:null,_irRecoAbort:null,
 _irAppliedScopeKey_:()=> 'US|A',_irResultMatchesAppliedScope_:s=>s.appliedScopeKey==='US|A',_irSourceVerdict_:()=>({verdict:'SAME'}),
 _irStampEcho_:(s,m)=>{s.server=m.sourceRevision;},_irRecoMapLine:l=>l,_irPaintDisplayProgress_:()=>{},_irPaintSiteOverseasAllocation_:()=>{},
 _irRecoUpdateVelocityCells_:()=>{},_irRecoIsConfigCode:()=>false,_irRecommendationWorkspaceEnabled:()=>true,
 _irRecoStateIsForAnotherScope_:s=>s.appliedScopeKey!=='US|A'});
 vm.runInContext(functions(['_irRecoBlank','_irDisplayStateForSku_','_irPublishDisplayBatch_','_irCanonicalSalesBasis_',
 '_irAvgSalesCellState_','_irRecoApplyEnvelope','_irRecoLinesForSku','_irRecoInvalidate','_irRecoCancelInFlight_']),c);
 c._irRecoState={...c._irRecoBlank('LOADING'),scope,contextKey:'C',appliedScopeKey:'US|A'};
 c.publish=()=>c._irPublishDisplayBatch_(env(1),{loadedSkus:8,totalSkus:32},'C',scope,{planning:1},7,'US|A');return c;}
test('partial stock/sales state stays isolated from planning lines, loadedOk and complete-result acceptance',()=>{
 const c=display();c.publish();assert.equal(c._irCanonicalSalesBasis_('S0').avgSalesPerDay,10);
 assert.equal(c._irAvgSalesCellState_('S0').state,'READY');assert.equal(c._irAvgSalesCellState_('S8').state,'PENDING');
 assert.equal(c._irRecoState.loadedOk,false);assert.equal(c._irDisplayProgress_.loadedOk,false);
 assert.equal(c._irRecoState.status,'LOADING');assert.deepEqual(H.plain(c._irRecoLinesForSku({sku:'S0'})),[]);
});
test('a subsequent failure withdraws progressive values and exposes read failure instead of zero',()=>{
 const c=display();c.publish();c._irRecoApplyEnvelope({success:false,errors:[{code:'REQUEST_TIMEOUT'}]},'C',scope);
 assert.equal(c._irDisplayProgress_,null);assert.equal(c._irCanonicalSalesBasis_('S0'),null);
 assert.equal(c._irAvgSalesCellState_('S0').state,'READ_FAILED');assert.equal(c._irRecoState.loadedOk,false);
});
test('scope, source epoch, sequence, cancellation and navigation prevent partial-state reuse',()=>{
 for(const mutate of [c=>{c._irSourceVerdict_=()=>({verdict:'CHANGED'});},c=>{c._irAppliedScopeKey_=()=> 'CA|A';c._irResultMatchesAppliedScope_=()=>false;},
  c=>{c._irRecoSeq++;},c=>{c._irRecoInvalidate('DISABLED');},c=>{c._irRecoCancelInFlight_('DISABLED');}]){
  const c=display();c.publish();mutate(c);assert.equal(c._irCanonicalSalesBasis_('S0'),null);
 }
});

function cache(){let persisted=0;const store={},decisions=[];
 const c=vm.createContext({window:{},Number,Date,Error,Object,store,
  _irRecoCacheLoad:()=>store,_irRecoCachePersist:()=>{persisted++;},_irRecoCacheDecision_:(a,b)=>decisions.push([a,b]),
  _irSiteCalculationDateCurrent_:()=>true,_irSourceVerdict_:()=>({verdict:'SAME'}),_irRecoCacheMem:null});
 const names=['_irRecoCacheKey','_irRecoHandlerOk_','_irRecoEnvHandler_','_irDisplayCacheComplete_',
  '_irRecoCacheSet','_irRecoCacheGet','_irRecoRevisionFromEnv_','_irRecoRevisionComplete_'];
 vm.runInContext(extract(source,n=>names.includes(n),n=>['_IR_RECO_CACHE_SHAPE','_IR_RECO_CACHE_HANDLERS','_IR_RECO_REVISION_FIELDS'].includes(n)).map(x=>x.text).join('\n'),c);
 return {c,store,decisions,persisted:()=>persisted};}
function complete(){const e=env(1,8);e.meta.recommendationWorkspaceHandlerVersion='planning-stock-display-20261212-v1';
 e.meta.displayBatchCount=1;e.meta.displayBatches=[{requestId:'P1'}];
 e.data.dataVersion={formulaVersion:'SYNTHETIC',sourceDataAsOf:'2026-12-15'};return e;}
test('current deployed handler complete results can be cached and restored; partial or unknown results cannot',()=>{
 const a=cache(),e=complete(),stamp={planning:1,exposure:1,day:'2026-12-15',server:'R1'};
 a.c._irRecoCacheSet(scope,e,stamp);const hit=a.c._irRecoCacheGet(scope);
 assert(hit,'verified current handler must not silently disable the session cache');assert.deepEqual(H.plain(hit.envelopeData.lines),e.data.lines);
 assert.equal(a.c._irRecoCacheGet({...scope,company:'Other'}),null);
 assert.equal(a.c._irRecoCacheGet({...scope,inventoryCondition:'LIKE_NEW'}),null);
 const condition=cache();condition.c._irRecoCacheSet({...scope,inventoryCondition:'LIKE_NEW'},e,stamp);assert.equal(Object.keys(condition.store).length,0);
 for(const mutate of [e=>{delete e.meta.displayBatchCount;},e=>{e.data.pagination.total=16;},e=>{e.data.lines.pop();},
  e=>{e.meta.recommendationWorkspaceHandlerVersion='dc2-r2-f7';},e=>{e.meta.recommendationWorkspaceHandlerVersion='UNKNOWN';},
  e=>{e.success=false;},e=>{e.meta.readPurpose='STOCK_DISPLAY';},e=>{e.meta.siteInventoryDisplayVersion='UNKNOWN';}]){
  const b=cache(),bad=complete();mutate(bad);b.c._irRecoCacheSet(scope,bad,stamp);assert.equal(Object.keys(b.store).length,0);
 }
});
test('cached complete results still require the same source epoch/revision and site day',()=>{
 for(const mutate of [c=>{c._irSourceVerdict_=()=>({verdict:'SUPERSEDED',reason:'SOURCE_WRITTEN_SINCE'});},
  c=>{c._irSourceVerdict_=()=>({verdict:'UNKNOWN',reason:'SOURCE_REVISION_UNAVAILABLE'});},c=>{c._irSiteCalculationDateCurrent_=()=>false;}]){
  const a=cache();a.c._irRecoCacheSet(scope,complete(),{planning:1,exposure:1,day:'2026-12-15',server:'R1'});
  assert(a.c._irRecoCacheGet(scope));mutate(a.c);assert.equal(a.c._irRecoCacheGet(scope),null);
 }
});
