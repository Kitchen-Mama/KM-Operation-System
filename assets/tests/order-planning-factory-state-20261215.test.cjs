'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),cp=require('node:child_process');
const H=require('./po-main-core-helpers.cjs'),{extract}=require('./fixtures/po-main-frontend-extract.cjs');
function load(source=H.read('assets/js/pages/request-order.js')){
 const c=vm.createContext({Promise,Object});
 vm.runInContext(extract(source,n=>['handleRequestOrderSearch','_roFactoryAppliedText_','_opInvalidateL2Scopes_','_opMatReadScope_'].includes(n),()=>false).map(x=>x.text).join('\n'),c);
 return c;
}
function searchWorld(c){
 c._opMatCache={key:'scope',bySku:{S:{old:true}}};c._opL2Epoch_=4;c._opMatByScope_={SCOPE:{old:true}};
 c._opMatInFlight_={SCOPE:Promise.resolve()};c._opGapReadiness_={SCOPE:{g:{state:'IN_FLIGHT',ready:false}}};
 c._roSiteOnWayReader_={old:true};c._roOverseasAllocationEpoch_=2;c._roOverseasReads_={};c._roOverseasScopes_={};
 c.document={querySelector:()=>({value:'S'})};c.requestOrderState={searched:true,data:[{sku:'S'}],filters:{},page:2};
 c._roUseDb=()=>true;c.renderRequestOrderTable=()=>{};c._roBaseDataStatus='LOADED';
 let refreshed=false;c._opPrefetchL2ForCurrentScopes_=()=>{refreshed=Object.keys(c._opMatByScope_).length===0&&Object.keys(c._opGapReadiness_).length===0;};
 return ()=>refreshed;
}
test('published baseline keeps an in-flight scope cached after Search and hides its reason behind a dash',()=>{
 const old=cp.execFileSync('git',['show','55887d44:assets/js/pages/request-order.js'],{encoding:'utf8',maxBuffer:4*1024*1024}),c=load(old),refreshed=searchWorld(c);
 c.handleRequestOrderSearch();assert.equal(refreshed(),false);assert.equal(c._opL2Epoch_,4);
 c._opMatRowFor_=()=>({});c._opGapProvisionalFor_=()=>({text:'Calculating…'});c._opMatRowIsCurrent_=()=>true;
 assert.equal(c._roFactoryAppliedText_({sku:'S'}),'--');
});
test('explicit Search refreshes scope evidence without changing run fences or operator inputs',()=>{
 const c=load(),refreshed=searchWorld(c),draft={qty:17,note:'keep'},run={phase:'FAILED',runId:'R',gen:7};
 c.draft=draft;c._opGapRun_=run;c.handleRequestOrderSearch();
 assert.equal(refreshed(),true);assert.equal(c._opL2Epoch_,5);assert.equal(c._opMatCache.key,null);
 assert.equal(c.draft,draft);assert.equal(c._opGapRun_,run);assert.equal(c._opGapRun_.phase,'FAILED');
});
test('factory cell distinguishes running, unconfirmed, stale, missing-proof and valid-zero results',()=>{
 const c=load();let provisional={text:'Calculating…'},current=true,proof=null;
 c._opMatRowFor_=()=>({});c._opGapProvisionalFor_=()=>provisional;c._opMatRowIsCurrent_=()=>current;c._roGapEvidence_=()=>proof;
 assert.equal(c._roFactoryAppliedText_({}),'Calculating…');provisional={text:'Not confirmed'};assert.equal(c._roFactoryAppliedText_({}),'Not confirmed');
 provisional=null;current=false;assert.equal(c._roFactoryAppliedText_({}),'--');current=true;assert.equal(c._roFactoryAppliedText_({}),'Recalc needed');
 proof={parts:[{tiers:[{factoryCoveredQty:0},{factoryCoveredQty:0}]}]};assert.equal(c._roFactoryAppliedText_({}),'0');
 proof.parts[0].tiers[1].factoryCoveredQty=1626;assert.equal(c._roFactoryAppliedText_({}),'1,626');
});
test('a late pre-Search materialized read cannot overwrite the refreshed scope',async()=>{
 const c=load(),refreshed=searchWorld(c);let finish,records=0;
 c._opGapRun_={gen:1};c._opGapReadSeq_=0;c._roScopeKey3_=()=> 'SCOPE';
 c._opMatByScope_={};c._opMatInFlight_={};c.window={KM:{DB:{getOrderPlanningGap:()=>new Promise(r=>{finish=r;})}}};
 c._opGapReadinessRecord_=()=>{records++;return true;};
 const pending=c._opMatReadScope_({company:'C',country:'US',marketplace:'A'});
 c.handleRequestOrderSearch();assert.equal(refreshed(),true);
 finish({success:true,data:{rows:[{sku:'S',old:true}]}});await pending;
 assert.equal(records,0);assert.equal(c._opMatByScope_.SCOPE,undefined);
});
test('Search reloads each site once, not each SKU; ordinary rendering still reuses the new result',async()=>{
 const c=load();searchWorld(c);let requests=0,flight;
 vm.runInContext(extract(H.read('assets/js/pages/request-order.js'),n=>n==='_opPrefetchL2ForCurrentScopes_',()=>false).map(x=>x.text).join('\n'),c);
 const prepare=c._opPrefetchL2ForCurrentScopes_,scopes=[{company:'A',country:'US',marketplace:'Amazon'},{company:'B',country:'CA',marketplace:'Amazon'}];
 c._opPrefetchL2ForCurrentScopes_=()=>{flight=prepare();return flight;};
 c._opGapRun_={gen:1};c._opGapReadSeq_=0;c._roScopeKey3_=s=>[s.company,s.country,s.marketplace].join('|');
 c._roScopesFromLoadedData_=()=>scopes;c._roEnsureL2Tables=()=>Promise.resolve();c._opMatWidth_=()=>2;
 c._opRepaintExpandedPanel_=()=>{};c._opRepaintSuggestOrderCells_=()=>{};
 c._opGapReadinessRecord_=(scope,res,gen,seq,epoch,rows)=>{c._opGapReadiness_[c._roScopeKey3_(scope)]={g:{state:'DONE',ready:true},rows};return true;};
 c.window={KM:{DB:{getOrderPlanningGap:async()=>{requests++;return {success:true,data:{rows:[{sku:'S',calculation_status:'READY'}]}};}}}};
 c.handleRequestOrderSearch();await flight;assert.equal(requests,2);assert.equal(Object.keys(c._opMatByScope_).length,2);
 await prepare();assert.equal(requests,2,'not repeated by a render');
 c.handleRequestOrderSearch();await flight;assert.equal(requests,4,'a new explicit Search gets fresh evidence');
});
