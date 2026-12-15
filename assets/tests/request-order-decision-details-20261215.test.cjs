'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {evidenceFixture,frontend}=require('./planning-gap-proof-20261212.test.cjs');
const src=fs.readFileSync('assets/js/pages/request-order-draft.js','utf8');
const hook=`window.__details={decisionTargets,decisionFacts,decisionGap,decisionEquations,decisionTable,loadDecisionDetails,renderCard,
 set(model,lines){_roReadModel=model;roLinesCache.R=lines;},bump(){++_roReadSeq;roDecisionReads={};}};`;
const testSource=src.replace(/\}\)\(\);\s*$/,hook+'})();');
function setup(){
 const c=vm.createContext({window:{KM:{DB:{}}},console,Promise,_opYmOf_:v=>String(v).slice(0,7)});
 vm.runInContext(frontend,c);vm.runInContext(testSource,c);return c;
}
const target={company:'ResUS',country:'US',marketplace:'Amazon',sku:'CO1100-R',months:['2027-01','2027-02','2027-03']};
const response=()=>({success:true,data:{gap_readiness:{ready:true,state:'READY'},rows:[evidenceFixture()]}});
test('latest calculation exposes separate opening, shipment, factory and Ongoing quantities',()=>{
 const c=setup(),f=c.window.__details.decisionFacts(target,response());
 assert.equal(f.opening,3901);assert.equal(f.way,10600);assert.equal(f.ongoing,5837);assert.equal(f.factory,1749);assert.equal(f.gap,20422);
 const html=c.window.__details.decisionEquations(f);assert.match(html,/8,189/);assert.match(html,/新製/);assert.match(html,/餘量/);
 assert(!html.includes('GAP_TRACE'));assert(!html.includes('SOURCE-'));
});
test('stale, failed, foreign, ambiguous, tampered and wrong-month rows never produce a numeric gap',()=>{
 const c=setup();
 for(const change of [r=>r.data.gap_readiness.ready=false,r=>r.success=false,r=>r.data.rows[0].company='Other',
  r=>r.data.rows.push(r.data.rows[0]),r=>r.data.rows[0].t1_gap_qty++,r=>r.data.rows[0].note='missing']){
  const r=response();change(r);const f=c.window.__details.decisionFacts(target,r);assert(f.reason);assert.equal(c.window.__details.decisionGap(f),'--');
 }
 assert.equal(c.window.__details.decisionFacts({...target,months:['2026-09']},response()).reason,'MONTH_MISMATCH');
});
test('partial incoming hides totals rather than inventing zero; unrelated fields remain available',()=>{
 const c=setup(),r=response(),row=r.data.rows[0];
 const note=row.note.split(' | '),ix=note.findIndex(s=>s.startsWith('GAP_TRACE_V1:')),p=JSON.parse(decodeURIComponent(note[ix].slice(13)));
 p.parts[0].omittedIncomingCount=1;note[ix]='GAP_TRACE_V1:'+encodeURIComponent(JSON.stringify(p));row.note=note.join(' | ');
 const f=c.window.__details.decisionFacts(target,r);assert.equal(f.way,null);assert.equal(f.ongoing,null);assert.equal(f.opening,3901);assert.equal(f.factory,1749);
});
test('site sources deduplicate periods, exclude other orders and never infer an unspecified site',()=>{
 const c=setup(),line={requestOrderLineId:'L',requestOrderId:'R',company:'ResUS',sku:'CO1100-R',requestMonth:'2027-01'};
 const source={requestOrderLineId:'L',requestOrderId:'R',...target,sourceMonth:'2027-01'};
 c.window.__details.set({lineSources:[source,source,{...source,sourceMonth:'2027-02'},{...source,requestOrderId:'OTHER'},{...source,country:''}]},[line]);
 const ts=c.window.__details.decisionTargets('R');assert.equal(ts.length,1);assert.equal(ts[0].months.length,2);
 c.window.__details.set({lineSources:[]},[line]);assert.equal(c.window.__details.decisionTargets('R').length,0);
});
test('expand reads each scope once and never writes; superseded replies do not overwrite the page',async()=>{
 const c=setup(),host={dataset:{},isConnected:true},card={querySelector:()=>host};c.document={getElementById:()=>card};
 const line={requestOrderLineId:'L',requestOrderId:'R',company:'ResUS',sku:'CO1100-R'};
 const source={requestOrderLineId:'L',requestOrderId:'R',...target,sourceMonth:'2027-01'};
 const second={...line,requestOrderLineId:'L2',sku:'SECOND'};
 c.window.__details.set({lineSources:[source,{...source,sourceMonth:'2027-02'},{...source,requestOrderLineId:'L2',sku:'SECOND'}]},[line,second]);
 let calls=0;c.window.KM.DB.getOrderPlanningGap=async()=>{calls++;return response();};
 await c.window.__details.loadDecisionDetails('R');await c.window.__details.loadDecisionDetails('R');assert.equal(calls,1);assert.match(host.innerHTML,/最新計算參考/);
 let now=Date.now()+61000;c.Date=class extends Date {static now(){return now;}};
 await c.window.__details.loadDecisionDetails('R');assert.equal(calls,2,'expired scope and host cache must reload');
 let release;c.window.KM.DB.getOrderPlanningGap=()=>new Promise(r=>{release=r;});
 const pending=c.window.__details.loadDecisionDetails('R',true);for(let i=0;i<5;i++)await Promise.resolve();
 c.window.__details.bump();host.innerHTML='newer page';release(response());await pending;assert.equal(host.innerHTML,'newer page');
});
test('a confirmed zero gap remains a clickable zero, not missing data',()=>{
 const c=setup(),f=c.window.__details.decisionFacts({...target,months:['2027-02']},response());
 assert.equal(f.gap,0);assert.match(c.window.__details.decisionGap(f,'zero-proof'),/>0<\/button>/);
});
test('untrusted labels are escaped and the source response is never modified',()=>{
 const c=setup(),r=response(),before=JSON.stringify(r),html=c.window.__details.decisionTable([{...target,sku:'<script>x</script>'}],[r]);
 assert(html.includes('&lt;script&gt;'));assert(!html.includes('<script>'));assert.equal(JSON.stringify(r),before);
});
module.exports={testSource,target,response,frontend};
