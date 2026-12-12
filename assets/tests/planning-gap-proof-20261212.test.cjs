'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm');
const {read, loadBundle, loadGs, plain} = require('./po-main-core-helpers.cjs');
const {extract} = require('./fixtures/po-main-frontend-extract.cjs');
const P = require('../js/core/supply-planning-request-draft-v2-persistence.js');
const V = require('../js/core/supply-planning-request-draft-v2.js');
const R = require('../js/core/supply-planning-persistence-repository.js');
function draftFixture() {
  const sheets = R.createSheetSet(); sheets.request_order_allocation_drafts.headers = V.V2_HEADERS.slice(); sheets.recommendation_calculation_runs.headers = R.RUN_JOURNAL_HEADERS.slice();
  const command = {recommendationType:'MONTHLY_ORDER', planningCycle:'2026-12', mode:'ai_plan', businessScope:{company:'ResTW',country:'CA',marketplace:'Amazon',sku:'S',draft_purpose:'regular'}, recommendation:{action:'NEW_ORDER'},now:'2026-12-12'};
  const facts = {ready:true, unitsPerCarton:40, tiers:Object.fromEntries(['T1','T2','T3'].map((t,i)=>[t,{month:'2027-0'+(i+1),recommendedQty:i===2?40:0}]))};
  const deps = {loadActiveContext:q=>P.loadActiveFlat(sheets,q),computeFacts:()=>facts,lockedApply:(plan,token,opts)=>P.applyFlat(sheets,plan,token,opts)};
  const row=()=>P.loadActiveFlat(sheets,{recommendationType:'MONTHLY_ORDER',planningCycle:command.planningCycle,businessScope:command.businessScope}).draft;
  return {sheets,command,facts,deps,row};
}
test('NO_ACTION refreshes existing system suggestion to zero, is non-additive and creates no zero draft',()=>{
  const f=draftFixture(); P.generateMonthlyFlat(f.command,f.deps); const id=f.row().request_allocation_draft_id;
  f.command.recommendation.action='NO_ACTION'; Object.values(f.facts.tiers).forEach(t=>t.recommendedQty=0);
  for(let i=0;i<2;i++){assert.equal(P.generateMonthlyFlat(f.command,f.deps).wrote,true);assert.equal(f.row().t3_order_qty,0);assert.equal(f.row().t3_recommended_qty,0);assert.equal(f.row().request_allocation_draft_id,id);}
  assert.equal(f.sheets.request_order_allocation_drafts.rows.length,1);
  const z=draftFixture();z.command.recommendation.action='NO_ACTION';Object.values(z.facts.tiers).forEach(t=>t.recommendedQty=0);
  assert.equal(P.generateMonthlyFlat(z.command,z.deps).wrote,false);assert.equal(z.sheets.request_order_allocation_drafts.rows.length,0);
});
test('zero refresh preserves edited quantities/notes and terminal tiers even with explicit overwrite flag',()=>{
  const f=draftFixture();f.facts.tiers.T2.recommendedQty=40;P.generateMonthlyFlat(f.command,f.deps);
  let row=V.applyTierEdit(f.row(),'T3',{order_qty:17,note:'keep this'},'owner','E').row;
  row=V.applySubmit(row,['T2'],'owner','S').row;
  assert.equal(row.t2_status,'submitted');
  f.sheets.request_order_allocation_drafts.rows[0]=V.V2_HEADERS.map(h=>row[h]===undefined?'':row[h]);
  f.command.recommendation.action='NO_ACTION';f.command.confirmRegenerateOverUserEdits=true;Object.values(f.facts.tiers).forEach(t=>t.recommendedQty=0);
  assert.equal(P.generateMonthlyFlat(f.command,f.deps).wrote,true);
  assert.equal(f.row().t3_recommended_qty,0);assert.equal(f.row().t3_order_qty,17);assert.equal(f.row().t3_note,'keep this');assert.equal(f.row().t2_status,row.t2_status);
  assert.equal(f.row().t2_order_qty,40);assert.equal(f.row().t2_recommended_qty,40);
});
test('NO_ACTION refuses incomplete, nonzero, stale or mismatched facts; other actions still do not write',()=>{
  for(const change of [f=>delete f.facts.tiers.T2,f=>f.facts.tiers.T2.recommendedQty=null,f=>f.facts.tiers.T1.recommendedQty=1,f=>f.facts.tiers.T1.month='2027-02',f=>f.command.recommendation.stale=true,f=>f.command.recommendation.action='REALLOCATE',f=>f.command.recommendation.action='MANUAL_REVIEW',f=>f.facts.ready=undefined,f=>f.deps.computeFacts=()=>undefined]) {
    const f=draftFixture();P.generateMonthlyFlat(f.command,f.deps);f.command.recommendation.action='NO_ACTION';Object.values(f.facts.tiers).forEach(t=>t.recommendedQty=0);change(f);
    assert.equal(P.generateMonthlyFlat(f.command,f.deps).wrote,false);assert.equal(f.row().t3_order_qty,40);
  }
});
test('zero refresh still refuses duplicate active drafts and optimistic-token races',()=>{
  const d=draftFixture();P.generateMonthlyFlat(d.command,d.deps);d.sheets.request_order_allocation_drafts.rows.push(d.sheets.request_order_allocation_drafts.rows[0].slice());
  d.command.recommendation.action='NO_ACTION';Object.values(d.facts.tiers).forEach(t=>t.recommendedQty=0);
  assert.equal(P.generateMonthlyFlat(d.command,d.deps).error,'BLOCKED_CONFLICT');
  const r=draftFixture();P.generateMonthlyFlat(r.command,r.deps);r.command.recommendation.action='NO_ACTION';Object.values(r.facts.tiers).forEach(t=>t.recommendedQty=0);
  r.deps.lockedApply=(plan,token,opts)=>{
    const edited=V.applyTierEdit(r.row(),'T3',{order_qty:77},'owner','RACE').row;
    r.sheets.request_order_allocation_drafts.rows[0]=V.V2_HEADERS.map(h=>edited[h]===undefined?'':edited[h]);
    return P.applyFlat(r.sheets,plan,token,opts);
  };
  assert.equal(P.generateMonthlyFlat(r.command,r.deps).wrote,false);assert.equal(r.row().t3_order_qty,77);
});
function evidenceFixture(company='ResUS') {
  const ctx=loadBundle();loadGs(ctx,'42_api_v1_recommendation_workspace');loadGs(ctx,'43_api_v1_gap_materialization');
  const scope={company,country:company==='ResUS'?'US':'CA',marketplace:'Amazon'},months=['2027-01','2027-02','2027-03','2027-04'];
  const us=company==='ResUS',opening=us?3901:718,pre=us?9677:885;
  const incoming=(us?[[7400,'2026-12-25'],[3200,'2027-01-20'],[5400,'2027-02-01'],[437,'2027-03-01']]:[[1597,'2026-12-25']]).map(([qty,eta],i)=>({qty,eta,incomingId:'SOURCE-'+i,sourceType:i<2?'SHIPMENT':'ONGOING_PO'}));
  const demands=Object.fromEntries(months.map((m,i)=>[m,(us?[9813,8600,12670,0]:[729,343,343,0])[i]]));
  const projection=ctx.recoWsBuildMonthlyProjection_(months,opening,demands,incoming,40,null,pre,'2026-12-31',us?320:0,us?1749:0);
  const pdm=Object.fromEntries(months.map(m=>[m,{regularBase:demands[m],targetPct:100,adjustedRegular:demands[m],special:0}]));
  const evidence=ctx.recoWsGapEvidence_(projection,opening,{ready:true,ym:'2026-12',remainingDays:20,requiredByDate:'2026-12-31',demand:pre},incoming,pdm,'2026-12-11',us?'platform stock':'allocated overseas stock');
  const row=plain(ctx.gapOpMapFromLines_([{monthlyProjection:projection,gapEvidence:evidence}],scope,'CO1100-R','2026-12'));
  row.note=ctx.gapNoteFinalize_(row.note,ctx.gapNoteIdentity_('2026-12-11','2026-12-12 16:00:00','RUN-A','Asia/Taipei'),false);return row;
}
const frontendNames=['_roGapEvidence_','_roGapLink_','_roFactoryAppliedText_','roOpenGapProof','_roOpenModal','_roCloseModal','_opNoteParse_','_roEsc','_opNumOrNull','_opRecoFmtQty'];
const frontend=extract(read('assets/js/pages/request-order.js'),n=>frontendNames.includes(n),n=>n==='_OP_NOTE_CALC_RX_').map(x=>x.text).join('\n');
function reader(){const c=vm.createContext({console,window:{},_opYmOf_:v=>String(v).slice(0,7)});vm.runInContext(frontend,c);return c;}
test('same-run US and CA evidence reconciles, including December, arrival timing and factory credit',()=>{
  const c=reader(),us=evidenceFixture(),ca=evidenceFixture('ResTW');assert(c._roGapEvidence_(us));assert(c._roGapEvidence_(ca));
  assert.deepEqual([us.t1_gap_qty,us.t2_gap_qty,us.t3_gap_qty],[8189,0,12233]);
  assert.deepEqual([us.t1_suggested_qty,us.t2_suggested_qty,us.t3_suggested_qty],[6120,0,12240]);
  assert.deepEqual([ca.t1_gap_qty,ca.t2_gap_qty,ca.t3_gap_qty],[0,0,0]);
  const p=c._roGapEvidence_(us);assert.equal(p.parts[0].tiers.reduce((n,t)=>n+t.factoryCoveredQty,0),1749);
  assert.equal(p.parts[0].tiers[0].incomingAddedQty,3200);assert.equal(p.parts[0].tiers[0].coveredQty,1624,'January arrivals after Jan 1 cannot cover T1');
});
test('evidence fails closed for historical, tampered, foreign-scope, partial, duplicated and blocked rows',()=>{
  const c=reader();for(const change of [r=>r.note='No trace',r=>r.company='Other',r=>r.t1_gap_qty++,r=>r.calculation_month='2026-11',r=>r.calculation_status='BLOCKED',r=>r.note=r.note.replace('GAP_TRACE_V1:','GAP_TRACE_V1:%'),r=>r.note+=' | '+r.note.split(' | ').find(s=>s.startsWith('GAP_TRACE_V1:')),r=>r.note=r.note.replace('CALC D=2026-12-11','CALC D=2026-12-10')]){const row=evidenceFixture();change(row);assert.equal(c._roGapEvidence_(row),null);}
  assert.match(c._roGapLink_('T1',0,false),/button.*>0<\/button>/);assert.doesNotMatch(c._roGapLink_('T1',null,true),/button/);
});
module.exports={evidenceFixture,frontend};
test('real platform and overseas-fulfilled handlers persist readable evidence without changing source data',()=>{
  const fixtureCode=extract(read('assets/tests/ongoing-workspace-20261212.test.cjs'),n=>['world','table'].includes(n),()=>false).map(x=>x.text).join('\n');
  const world=new Function('loadBundle','loadGs','assert',fixtureCode+';return world;')(loadBundle,loadGs,assert),c=reader();
  for(const self of [false,true]) {
    const w=world({mixed:true,self}),before=JSON.stringify(w.rows);
    for(const company of ['ResUS','ResTW','KM']) {
      const line=w.run(company);assert(line.gapEvidence,'handler must capture evidence, not just the projection test helper');
      const scope={company,country:company==='ResTW'?'CA':'US',marketplace:company==='KM'?(self?'Shopify':'KM Walmart'):'Amazon'};
      const row=plain(w.c.gapOpMapFromLines_([line],scope,'S','2026-12'));
      row.note=w.c.gapNoteFinalize_(row.note,w.c.gapNoteIdentity_('2026-12-12','2026-12-12 16:00:00','RUN-REAL','Asia/Taipei'),false);
      assert(c._roGapEvidence_(row),JSON.stringify(row));
    }
    assert.equal(JSON.stringify(w.rows),before);
  }
});
test('evidence finalization preserves warning budget and final identity, omitting oversize proof atomically',()=>{
  const c=loadGs(loadBundle(),'43_api_v1_gap_materialization'),id=c.gapNoteIdentity_('2026-12-12','2026-12-12 16:00:00','R','Asia/Taipei');
  const warning='No order need | WAREHOUSE_SHARE_UNKNOWN: WH=SHARE_MISSING';
  const ordinary=c.gapNoteFinalize_(warning,id,false),proof='GAP_TRACE_V1:'+encodeURIComponent(JSON.stringify({padding:'X'.repeat(5000)}));
  const saved=c.gapNoteFinalize_(warning+' | '+proof,id,false);assert(saved.includes(proof));assert.equal(saved.replace(' | '+proof,''),ordinary);assert(saved.endsWith(' | '+id));assert(saved.length<45000);
  assert.equal(c.gapNoteFinalize_(warning+' | GAP_TRACE_V1:'+'X'.repeat(40000),id,false),ordinary);
  assert.doesNotThrow(()=>c.gapNoteFinalize_('GAP_TRACE_V1:invalid reason',id,true));
});
test('exact pre-proof deployment remains read-only for AI until the matched five-file release is installed',async()=>{
  const guardCode=extract(read('assets/tests/ongoing-release-20261212.test.cjs'),n=>n==='guard',()=>false).map(x=>x.text).join('\n');
  const guard=new Function('read','vm',guardCode+';return guard;')(read,vm);
  const prior=guard({policy_sha256:'5d3ce0bd3191f0580e4ea695972ca6389147b83aeb75272167b82c66d11b5b24'});await prior.ready();
  assert.equal(prior.isActionAllowed('recommendation.workspace.get'),true);assert.equal(prior.isActionAllowed('requestOrderDraft.job.start'),false);
  const current=guard();await current.ready();assert.equal(current.isActionAllowed('requestOrderDraft.job.start'),true);
});
