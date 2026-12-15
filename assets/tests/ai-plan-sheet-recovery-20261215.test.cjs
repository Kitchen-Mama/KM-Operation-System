const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const dir = path.join(__dirname, '../specs/active/apps-script');
function context() {
  const logs = [], calls = {read: 0, prepare: 0, apply: 0, write: 0, release: 0};
  const ctx = {Logger: {log: s => logs.push(JSON.parse(s))},
    KMRDV2P: {HEADER_TABLE: 'drafts', applyFlat() {calls.apply++; return {wrote:true, runStatus:'COMPLETED'};}},
    KMPR: {RUN_JOURNAL_TABLE:'journal'},
    LockService: {getScriptLock: () => ({tryLock:()=>true, releaseLock:()=>calls.release++})},
    rprBuildSheetSet_() {calls.read++; return {set:{drafts:{rows:[]},journal:{rows:[]}},meta:{}};},
    ra10PreparePlan_() {calls.prepare++;},
  };
  vm.createContext(ctx);
  for (const file of ['24_recommendation_orchestrator.gs','47_api_v1_recommendation_generation.gs','48_api_v1_request_order_draft_job.gs']) vm.runInContext(fs.readFileSync(path.join(dir,file),'utf8'),ctx);
  ctx.rpoKeyedDeltaWrite_ = () => {calls.write++; return {verified:true};};
  return {ctx,calls,logs};
}
const transient = () => new Error('Service Spreadsheets failed while accessing document PRIVATE_RESOURCE_ID_1234567890');
test('one retry of a pure transient read, never of the writer', () => {
  const {ctx,calls}=context(); const read=ctx.rprBuildSheetSet_; let first=true;
  ctx.rprBuildSheetSet_=()=>{if(first){first=false;calls.read++;throw transient();}return read();};
  const r=ctx.rpoFlatLockedApply_({}, {draftId:'D1'}, {}, {generationReadRecovery:true});
  assert.equal(r.writeOutcome,'WRITE_COMMITTED_VERIFIED');
  assert.deepEqual(calls,{read:2,prepare:1,apply:1,write:1,release:1});
});
test('exhausted read is explicitly before any reservation or row write', () => {
  const {ctx,calls}=context();ctx.rprBuildSheetSet_=()=>{calls.read++;throw transient();};
  const r=ctx.rpoFlatLockedApply_({}, {draftId:'D1'}, {}, {generationReadRecovery:true});
  assert.equal(r.writeOutcome,'WRITE_NOT_STARTED');assert.equal(r.reason,'DRAFT_READ_UNAVAILABLE');
  assert.equal(r.stage,'LOCKED_SNAPSHOT');assert.equal(calls.read,2);assert.equal(calls.prepare,0);assert.equal(calls.write,0);
});
test('permission errors are not retried', () => {
  const {ctx,calls}=context();ctx.rprBuildSheetSet_=()=>{calls.read++;throw new Error('Permission denied');};
  const r=ctx.rpoFlatLockedApply_({}, {draftId:'D1'}, {}, {generationReadRecovery:true});
  assert.equal(r.writeOutcome,'WRITE_NOT_STARTED');assert.equal(calls.read,1);
});
for (const stage of ['PREPARE','APPLY','WRITE']) test(stage+' exception is uncertain and never retries mutation', () => {
  const {ctx,calls}=context();
  if(stage==='PREPARE')ctx.ra10PreparePlan_=()=>{calls.prepare++;throw transient();};
  if(stage==='APPLY')ctx.KMRDV2P.applyFlat=()=>{calls.apply++;throw transient();};
  if(stage==='WRITE')ctx.rpoKeyedDeltaWrite_=()=>{calls.write++;throw transient();};
  const r=ctx.rpoFlatLockedApply_({}, {draftId:'D1'}, {}, {generationReadRecovery:true});
  assert.equal(r.writeOutcome,'WRITE_OUTCOME_UNKNOWN');assert.equal(r.requiresReconciliation,true);
  assert.equal(r.candidateDraftId,'D1');assert.equal(calls.prepare,1);assert.ok(calls.apply<=1);assert.ok(calls.write<=1);
  assert.equal(calls.release,1);
});
test('edit and Send adapters retain their previous exception behavior', () => {
  const {ctx}=context();ctx.ra10PreparePlan_=()=>{throw transient();};
  assert.throws(()=>ctx.rpoFlatLockedApply_({}, {draftId:'D1'}, {}, {}));
});
test('pure reader tags active-context failures without inventing a commit', () => {
  const {ctx}=context();let n=0;
  assert.throws(()=>ctx.rpoGenerationRead_('ACTIVE_CONTEXT',()=>{n++;throw transient();}),e=>e.code==='DRAFT_READ_UNAVAILABLE'&&e.stage==='ACTIVE_CONTEXT'&&e.writeOutcome==='WRITE_NOT_STARTED');
  assert.equal(n,2);
});
test('summarizer never reports uncertain writes as CREATED or zero-write', () => {
  const {ctx}=context();
  const r=ctx.recGenSummarizeDraftResult_('SKU',{data:{resultShape:'FLAT_V2',wrote:false,draftId:'D1',result:{writeOutcome:'WRITE_OUTCOME_UNKNOWN',stage:'KEYED_WRITE',candidateDraftId:'D1'}}});
  assert.equal(r.status,'FAILED');assert.equal(r.code,'WRITE_OUTCOME_UNKNOWN');assert.equal(r.requiresReconciliation,true);assert.equal(r.stage,'KEYED_WRITE');
});
test('typed pre-write failures retain their stable code through summarizer', () => {
  const {ctx}=context();const r=ctx.recGenSummarizeDraftResult_('SKU',{success:false,data:{resultShape:'FLAT_V2',wrote:false,result:{writeOutcome:'WRITE_NOT_STARTED',reason:'DRAFT_READ_UNAVAILABLE',stage:'LOCKED_SNAPSHOT'}}});
  assert.equal(r.code,'DRAFT_READ_UNAVAILABLE');assert.equal(r.writeOutcome,'WRITE_NOT_STARTED');
});
test('failure log is bounded, correlated, redacted and cannot throw', () => {
  const {ctx,logs}=context();ctx.reqDraftJobLogFailure_({runId:'RUN',scope:{company:'C',country:'US',marketplace:'A'}},'SKU',transient());
  assert.equal(logs[0].sku,'SKU');assert.equal(logs[0].runId,'RUN');assert.ok(!JSON.stringify(logs).includes('PRIVATE_RESOURCE_ID_1234567890'));
  ctx.Logger.log=()=>{throw Error('logging unavailable');};assert.doesNotThrow(()=>ctx.reqDraftJobLogFailure_({},'SKU',transient()));
});
