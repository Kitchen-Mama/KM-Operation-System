'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const gs = fs.readFileSync('assets/specs/active/apps-script/43_api_v1_gap_materialization.gs','utf8');
const ir = fs.readFileSync('assets/js/pages/inventory-replenishment.js','utf8');
function sheet(headers, rows) {
  const data = [headers,...rows].map(r=>r.slice()), calls = {reads:0,writes:0};
  return {data,calls,getLastColumn:()=>headers.length,getLastRow:()=>data.length,
    getRange(r,c,n,w) { return {getValues() {calls.reads++;return data.slice(r-1,r-1+n).map(x=>x.slice(c-1,c-1+w));},
      setValues(values) {calls.writes++; assert.equal(values.length,n);values.forEach((v,i)=>{assert.equal(v.length,w);data[r-1+i] ||= [];v.forEach((x,j)=>data[r-1+i][c-1+j]=x);});}};},
    appendRow(row){calls.writes++;data.push(row.slice());}};
}
function context() {return vm.createContext({});}
test('593 result rows: one indexed read and two owned-column blocks, not 593 full-table rereads',()=>{
  const c=context();vm.runInContext(gs,c);
  const h=['company','country','marketplace','sku','custom_formula','calculation_status','d90_gap_qty'];
  const s=sheet(h,Array.from({length:593},(_,i)=>['KM','US','Target Plus','SKU'+i,'=1+2','READY',99]));
  const rows=Array.from({length:593},(_,i)=>({company:'KM',country:'US',marketplace:'Target Plus',sku:'SKU'+i,calculation_status:'READY',d90_gap_qty:i?0:57}));
  c.gapUpsertRowsByKey_(s,rows);assert.deepEqual(s.calls,{reads:2,writes:2});
  assert.equal(s.data[1][6],57);assert.equal(s.data[2][6],0);assert(s.data.slice(1).every(r=>r[4]==='=1+2'));
  c.gapUpsertRowsByKey_(s,rows);assert.equal(s.data.length,594,'retry is idempotent');
});
test('new rows and BLOCKED clears preserve other scopes and custom columns',()=>{
  const c=context();vm.runInContext(gs,c);
  const s=sheet(['company','country','marketplace','sku','calculation_status','d90_gap_qty','manual'],[['KM','US','Target Plus','A','READY',57,'keep'],['KM','US','Shopify','A','READY',19,'other']]);
  c.gapUpsertRowsByKey_(s,[{company:'KM',country:'US',marketplace:'Target Plus',sku:'A',calculation_status:'BLOCKED',d90_gap_qty:null},
    {company:'KM',country:'US',marketplace:'Target Plus',sku:'B',calculation_status:'READY',d90_gap_qty:0}]);
  assert.deepEqual(s.data[1],['KM','US','Target Plus','A','BLOCKED','','keep']);assert.equal(s.data[2][5],19);assert.equal(s.data[3][5],0);
});
test('duplicate result identity and incomplete merged schema refuse all writes',()=>{
  const c=context();vm.runInContext(gs,c);
  const h=['company','country','marketplace','sku','production_basis'];
  const s=sheet(h,[['KM','US','A','X',''],['KM','US','A','X','']]);
  assert.throws(()=>c.gapUpsertRowsByKey_(s,[{company:'KM',country:'US',marketplace:'A',sku:'X'}]),/GAP_RESULT_KEY_DUPLICATE/);assert.equal(s.calls.writes,0);
  const s2=sheet(h,[]);assert.throws(()=>c.gapUpsertRowsByKey_(s2,[{company:'KM',country:'US',marketplace:'A',sku:'X',production_basis:'MERGED_BATCH_V1'}]));assert.equal(s2.calls.writes,0);
});
test('derived-result cache expires even when the inventory source revision does not change',()=>{
  const c=context();vm.runInContext(ir.match(/function _irMatCacheFresh_\(entry\) \{[\s\S]*?\n\}/)[0],c);
  assert.equal(c._irMatCacheFresh_({appliedAt:Date.now()}),true);
  assert.equal(c._irMatCacheFresh_({appliedAt:Date.now()-60001}),false);assert.equal(c._irMatCacheFresh_({}),false);
  assert.match(ir,/_irMatInvalidateForRecalc_\(\);\s*_irMatState.loadedOk = false; _irMatState.scopeKey = null; _irMatState.status = 'IDLE';/);
});
test('CALC identity accepts the writer policy suffix without inventing a CALC warning',()=>{
  const c=context();vm.runInContext(ir.match(/var _IR_NOTE_CALC_RX_ = .*;/)[0]+ir.match(/function _irNoteParse_\(note\) \{[\s\S]*?\n\}/)[0],c);
  const note='Replenishment required | CALC D=2026-12-10 AT=2026-12-11T13:41:19 TZ=Asia/Taipei RUN=INV-1 FORMULA=SITE_DAILY_V2 SITE_TZ=America/Los_Angeles ALLOC=WAREHOUSE_STOCK_18D_FC_V1 FC_MISSING=ZERO CONDITION=MPSKU_V2';
  const parsed=c._irNoteParse_(note);assert.equal(parsed.identity.run,'INV-1');assert.equal(parsed.segs.length,0);
  assert.equal(c._irNoteParse_(note+' FORGED=1').identity,null);assert.equal(c._irNoteParse_(note.replace('MPSKU_V2','SKU_V1')).identity.run,'INV-1');
});
test('Target Plus current-policy stored zeroes and 57/80 display verbatim; old-policy rows stay withheld',()=>{
  const c=vm.createContext({_irMatNum:v=>v==null||v===''?null:Number(v)});
  for(const name of ['_irMatFormulaCurrent_','_irMatToLine'])vm.runInContext(ir.match(new RegExp('function '+name+'\\(row\\) \\{[\\s\\S]*?\\n\\}'))[0],c);
  const row={calculation_status:'READY',note:'FORMULA=SITE_DAILY_V2 ALLOC=WAREHOUSE_STOCK_18D_FC_V1 FC_MISSING=ZERO CONDITION=MPSKU_V2',d18_gap_qty:0,d18_suggested_qty:0,d90_gap_qty:57,d90_suggested_qty:80};
  const line=c._irMatToLine(row);assert.equal(line.horizons[0].gapQty,0);assert.equal(line.horizons[3].gapQty,57);assert.equal(line.horizons[3].suggestedOrderQty,80);
  assert.equal(c._irMatToLine({...row,note:row.note.replace('MPSKU_V2','SKU_V1')}).horizons[3].gapQty,null);
});
function workerEnv(c, onProcess) {
  const props = new Map(), scopes = [{company:'A',country:'US',marketplace:'X'},{company:'A',country:'CA',marketplace:'Y'},{company:'B',country:'US',marketplace:'Z'}];
  const state = c.gapJobNewState_('ORDER_PLANNING','RUN-1',{calculationDate:'2026-12-10',calculationMonth:'2026-12',planningCycle:'RECO-2026-12'},3,'2026-12-11 14:00:00',0);
  state.phase='COMPANY_SLICES'; props.set('GAP_JOB_ORDER_PLANNING',JSON.stringify(state));
  const calls=[];
  const env={props:{get:k=>props.get(k),set:(k,v)=>props.set(k,v)},lock:{acquire:()=>true,release(){}},
    openTarget:()=>({}),requireResultSheet:()=>({}),enumerateScopes:()=>scopes,
    nowMs:()=>0,timestamp:()=> '2026-12-11 14:00:01',clearContinuationTriggers(){},scheduleContinuation(){},
    processSlice(p,ss){calls.push(ss);if(onProcess)onProcess(props);return {written:ss.length,ready:ss.length};}};
  return {env,props,calls};
}
test('Order Planning checkpoints a complete company, yields, resumes same run to DONE',()=>{
  const c=context();vm.runInContext(gs+'\n'+fs.readFileSync('assets/specs/active/apps-script/46_api_v1_gap_materialization_job.gs','utf8'),c);
  const w=workerEnv(c); const first=c.gapJobContinue_('ORDER_PLANNING',w.env);
  assert.equal(first.scopeCursor,2);assert.equal(first.status,'RUNNING');assert.equal(w.calls.length,1);assert.equal(w.calls[0].length,2);
  const last=c.gapJobContinue_('ORDER_PLANNING',w.env);assert.equal(last.scopeCursor,3);assert.equal(last.status,'DONE');assert.equal(last.runId,'RUN-1');
  assert.equal(last.rowsProcessed,3);
});
test('cancel arriving while a slice fails stays terminal without resurrecting its checkpoint',()=>{
  const c=context();vm.runInContext(gs+'\n'+fs.readFileSync('assets/specs/active/apps-script/46_api_v1_gap_materialization_job.gs','utf8'),c);
  const w=workerEnv(c,props=>{const s=JSON.parse(props.get('GAP_JOB_ORDER_PLANNING'));s.status='CANCELLED';props.set('GAP_JOB_ORDER_PLANNING',JSON.stringify(s));throw Error('GAP_JOB_WRITE_CANCELLED');});
  assert.equal(c.gapJobContinue_('ORDER_PLANNING',w.env).status,'CANCELLED');
  const state=JSON.parse(w.props.get('GAP_JOB_ORDER_PLANNING'));assert.equal(state.status,'CANCELLED');assert.equal(state.scopeCursor,0);
});
