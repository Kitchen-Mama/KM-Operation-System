'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const H=require('./po-main-core-helpers.cjs'),D=require('../js/core/supply-planning-planning-demand.js');
const scope={company:'A',country:'CA',marketplace:'Amazon'},headers=['year','company','country','marketplace','sku','dec'];
const input=()=>({scope,sku:'S',skuMeta:{sku:'S'},calculationDate:'2026-12-12',fcRegularRows:[],fcTargetRuleRows:[],fcSpecialEventRows:[],missingForecastPolicy:'READY_MISSING_ZERO_V1',forecastReadContext:{readSucceeded:true,headers}});
const row=dec=>({...scope,sku:'S',year:2026,dec});
test('missing current year or blank cell has explicit policy provenance, not source zero; input stays unchanged',()=>{
 for(const [rows,p]of [[[],'DEFAULT_ZERO_MISSING_YEAR'],[[row('')],'DEFAULT_ZERO_BLANK_MONTH'],[[row(0)],'EXPLICIT_ZERO'],[[row(31)],'ACTUAL']]){
  const i={...input(),fcRegularRows:rows},before=JSON.stringify(i),r=D.currentMonthRemainingDemand(i);
  assert.equal(r.ready,true);assert.equal(r.forecast.provenance,p);assert.equal(r.demand,rows[0]?.dec===31?19:0);assert.equal(JSON.stringify(i),before);
 }
});
test('events survive missing regular FC; target applies only to valid regular forecast',()=>{
 const i=input();i.fcSpecialEventRows=[{...scope,sku:'S',event_start_date:'2026-12-20',fc_qty:50,status:'active'}];
 assert.equal(D.currentMonthRemainingDemand(i).demand,50);
 i.fcRegularRows=[row(310)];i.fcTargetRuleRows=[{...scope,year:2026,scope_type:'SKU',scope_id:'S',dec_pct:50}];
 assert.equal(D.currentMonthRemainingDemand(i).demand,145);
});
for(const [name,change]of [
 ['negative',i=>i.fcRegularRows=[row(-1)]],['boolean',i=>i.fcRegularRows=[row(true)]],['invalid',i=>i.fcRegularRows=[row('bad')]],
 ['conflict',i=>i.fcRegularRows=[row(1),row(2)]],['unattributable',i=>i.fcRegularRows=[{...row(1),company:''}]],
 ['failed read',i=>i.forecastReadContext.readSucceeded=false],['table missing',i=>i.forecastReadContext.tableMissing=true],
 ['month header missing',i=>i.forecastReadContext.headers=headers.filter(h=>h!=='dec')],['scope missing',i=>i.scope={country:'CA',marketplace:'Amazon'}],
 ['target conflict',i=>i.fcTargetRuleRows=[1,2].map(x=>({...scope,year:2026,scope_type:'SKU',scope_id:'S',dec_pct:x}))],
 ['invalid event',i=>i.fcSpecialEventRows=[{...scope,sku:'S',event_start_date:'bad',fc_qty:10,status:'active'}]]
])test('READY zero policy refuses '+name,()=>{const i=input();change(i);assert.equal(D.currentMonthRemainingDemand(i).ready,false);});
test('unrelated sites never leak into the zero policy and future missing months remain inadmissible',()=>{
 const i=input();i.fcRegularRows=[{...row(99),company:'B'}];assert.equal(D.currentMonthRemainingDemand(i).demand,0);
 assert.equal(D.currentMonthRemainingDemand({...i,missingForecastPolicy:null}).ready,false);
 assert.deepEqual(D.planningDemandByMonth({...i,months:['2027-01']}),{});
 for(const jan of [-1,true,'bad'])assert.deepEqual(D.planningDemandByMonth({...i,fcRegularRows:[{...row(0),year:2027,jan}],months:['2027-01']}),{});
});

const source=H.read('assets/tests/ongoing-workspace-20261212.test.cjs');
const world=new Function('loadBundle','loadGs','assert',source.slice(source.indexOf('function table('),source.indexOf("test('real monthly"))+';return world;')(H.loadBundle,H.loadGs,assert);
test('real platform and self-fulfilled handlers persist policy evidence; valid sources and source rows survive',()=>{
 for(const self of [false,true]){
  const w=world({self});w.rows.fcRegularForecast=w.rows.fcRegularForecast.filter(r=>r.company!=='KM'||r.year!==2026);const before=JSON.stringify(w.rows);
  const line=w.run('KM');assert.equal(line.blocked,false,line.blockedReason);assert.equal(line.gapEvidence.currentMonth.forecast.provenance,'DEFAULT_ZERO_MISSING_YEAR');assert.equal(line.gapEvidence.currentMonth.demandQty,0);assert.equal(JSON.stringify(w.rows),before);
  const scope={company:'KM',country:'US',marketplace:self?'Shopify':'KM Walmart'},r=H.plain(w.c.gapOpMapFromLines_([line],scope,'S','2026-12'));assert.equal(r.calculation_status,'READY');assert.match(r.note,/READY_MISSING_ZERO_V1/);
 }
});
test('invalid current month blocks the real monthly handler; missing future month does not upgrade BLOCKED',()=>{
 for(const future of [false,true]){const w=world();const r=w.rows.fcRegularForecast.find(r=>r.company==='KM'&&r.year===(future?2027:2026));r[future?'jan':'dec']=future?'':'bad';const line=w.run('KM');const mapped=w.c.gapOpMapFromLines_([line],{company:'KM',country:'US',marketplace:'KM Walmart'},'S','2026-12');assert.equal(mapped.calculation_status,'BLOCKED',String(future));}
});
test('new gap jobs stamp policy; checked state refuses an older completed calculation',()=>{
 const c=H.loadGs(H.loadGs(H.loadBundle(),'43_api_v1_gap_materialization'),'46_api_v1_gap_materialization_job');
 const s=c.gapJobNewState_('ORDER_PLANNING','R',{calculationMonth:'2026-12'},0,'now',1);assert.equal(s.currentMonthForecastPolicyVersion,'READY_MISSING_ZERO_V1');s.status='DONE';
 const env={props:{get:()=>JSON.stringify(s)}};assert.equal(c.gapJobReadStateChecked_(env,'ORDER_PLANNING').read,'OK');delete s.currentMonthForecastPolicyVersion;assert.equal(c.gapJobReadStateChecked_(env,'ORDER_PLANNING').code,'GAP_JOB_RULE_VERSION_MISMATCH');
});
