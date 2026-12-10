'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),Module=require('node:module');
const {test}=require('node:test'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),fixtureFile=path.join(__dirname,'live-confirm-main-20261208.test.cjs');
const fixture=fs.readFileSync(fixtureFile,'utf8'),m=new Module(fixtureFile,module);m.filename=fixtureFile;m.paths=module.paths;
m._compile(fixture.slice(0,fixture.indexOf("\ntest('actual main"))+'\nmodule.exports={world};',fixtureFile);
const world=m.exports.world;
test('accepted manual work runs before a due scan',()=>{
 const w=world();w.install();w.c.handleShipmentConfirmAccept_(w.request());w.config('shipmentConfirmScan');
 let scans=0;w.c.scjScan_=()=>{scans++;w.now.value+=230000;return {ran:true};};
 const r=w.c.scjRunWorker_();assert.equal(w.counts.dispatch,1);assert.equal(scans,0);assert.equal(r.processed[0].outcome,'COMPLETED');
 const audit=JSON.parse(w.props.get('SCJ_LAST_WORKER_V1'));assert.equal(audit.completed,1);assert.equal(audit.business_outcome,'COMPLETED');
});
test('manual lease blocks a due scan without a one-second timer spin',()=>{
 const w=world();w.install();w.c.handleShipmentConfirmAccept_(w.request());w.config('shipmentConfirmScan');
 const led=w.c.scjLedger_(w.ss);w.c.scjPatch_(led,2,{state:'RUNNING',lease_until_ms:w.now.value+600000});
 let scans=0;w.c.scjScan_=()=>{scans++;return {};};w.c.scjRunWorker_();
 assert.equal(scans,0);assert.equal(w.counts.dispatch,0);assert(w.c.scjNextWake_(led)>=w.c.SCJ_LOCK_BACKOFF_MS_);
 assert.equal(JSON.parse(w.props.get('SCJ_LAST_WORKER_V1')).business_outcome,'PENDING');
});
test('manual priority and displayed queue position agree',()=>{
 const w=world();w.install();w.config('shipmentDocumentGeneration');w.c.handleShipmentConfirmAccept_(w.request());const led=w.c.scjLedger_(w.ss);
 const first=w.c.scjRows_(led)[0];w.c.scjPatch_(led,2,{source:'SCHEDULER'});
 const manual={...first,job_id:'MANUAL2',request_key:'SECOND',request_id:'REQ-SECOND',shipment_id:'S2',source:'MANUAL',next_eligible_ms:w.now.value};
 led.sheet.appendRow(led.head.map(h=>manual[h]??''));const rows=w.c.scjRows_(led);
 assert.equal(w.c.scjJobDto_(rows[1],rows).queue_position,1);assert.equal(w.c.scjClaim_(led,'OWNER',{},w.c.scjEnvironmentId_(),true).job.job_id,'MANUAL2');
});
test('short remaining budget checkpoints dispatch; continuation never dispatches again',()=>{
 const w=world();w.install();w.c.handleShipmentConfirmAccept_(w.request());
 const dispatch=w.c.handleConfirmShipmentAndDispatch_;w.c.handleConfirmShipmentAndDispatch_=(...a)=>{const r=dispatch(...a);w.now.value+=130000;return r;};
 assert.equal(w.c.scjRunWorker_().processed[0].outcome,'DOCUMENTS_WAITING');assert.equal(w.counts.docs,0);
 w.now.value+=w.c.SCJ_BUSY_WAIT_MS_+1;
 w.c.scjRunWorker_();assert.equal(w.counts.dispatch,1);assert.equal(w.counts.docs,1);
});
test('deferred document batch continues for free with bounded options',()=>{
 const w=world();w.install();w.c.handleShipmentConfirmAccept_(w.request());let calls=0;
 w.c.dgsGenerateShipmentDocuments_=(_,__,___,opts)=>{assert.equal(opts.max_new_documents,1);assert(opts.deadline_ms>w.now.value);calls++;return {ok:true,generated:1,results:[{status:'READY',class_key:'DETAIL'},...(calls===1?[{status:'DEFERRED',class_key:'BOOKING'}]:[])]};};
 w.c.scjRunWorker_();w.c.scjRunWorker_();const job=w.c.scjRows_(w.c.scjLedger_(w.ss))[0];
 assert.equal(job.state,'COMPLETED');assert.equal(job.attempts,1);assert.equal(w.counts.dispatch,1);assert.equal(calls,2);
});
test('repeated zero-progress document budget deferrals back off and become visible review, never an endless loop',()=>{
 const w=world();w.install();w.c.handleShipmentConfirmAccept_(w.request());
 w.c.dgsGenerateShipmentDocuments_=()=>({ok:true,generated:0,results:[{status:'READY',class_key:'DETAIL',reused:true},{status:'DEFERRED',class_key:'BOOKING'}]});
 for(let i=0;i<=w.c.SCJ_MAX_WAITS_;i++){w.c.scjRunWorker_();w.now.value+=w.c.SCJ_BUSY_WAIT_MS_+1;}
 const j=w.c.scjRows_(w.c.scjLedger_(w.ss))[0];assert.equal(j.state,'NEEDS_MANUAL');assert.equal(j.last_error_code,'DOCUMENT_BUDGET_WAIT_EXHAUSTED');assert.equal(w.counts.dispatch,1);
});
test('scan status is read-only and excludes manual jobs from scheduler results',()=>{
 const w=world();w.install();w.c.handleShipmentConfirmAccept_(w.request());w.c.scjRunWorker_();
 w.props.set(w.c.SCJ_SCAN_PROP_,JSON.stringify({run_key:'2026-12-08',scanned:0,accepted:0,finished_at:'2026-12-08 19:00:00'}));
 const before=w.log.length,r=w.c.handleShipmentConfirmScanStatus_({});assert.equal(w.log.length,before);assert.equal(r.jobs_of_last_run.completed,0);assert(r.last_worker_run);assert.equal(r.read_only,true);
});
test('scan audit distinguishes skipped from scanned zero candidates',()=>{
 const w=world();w.install();w.c.runDailyShipmentConfirmScan();assert.equal(w.props.has('SCJ_LAST_SCAN_V1'),false);
 w.config('shipmentConfirmScan');w.tables.shipments.data[1][1]='shipped';const r=w.c.runDailyShipmentConfirmScan();
 assert.equal(r.run.scanned,0);assert.equal(r.run.accepted,0);assert(r.run.finished_at);
});

test('budget-exhausted scan cannot report zero eligible and retains resumable scan evidence',()=>{
 const w=world();w.install();w.config('shipmentConfirmScan');
 w.c.scjScan_=()=>({success:true,ran:true,run:{run_key:'2026-12-08',scanned:8,accepted:0,existing:0,skipped:8,failed:0,stopped_reason:'SCAN_BUDGET_EXHAUSTED',finished_at:''}});
 w.c.scjRunWorker_();const a=JSON.parse(w.props.get('SCJ_LAST_WORKER_V1'));
 assert.equal(a.business_outcome,'SCAN_INCOMPLETE');assert.equal(a.scan.stopped_reason,'SCAN_BUDGET_EXHAUSTED');assert.equal(a.scan.scanned,8);assert.equal(a.scan.finished_at,'');
 assert.equal(w.counts.dispatch,0);assert.equal(w.counts.docs,0);
});

test('document entry skips opportunistic scan but default worker still scans and preserves scheduling',()=>{
 const w=world();w.install();w.config('shipmentConfirmScan');w.config('shipmentDocumentGeneration');let scans=0;
 w.c.scjScan_=()=>{scans++;return {success:true,run:{finished_at:'2026-12-08 18:00:00'}};};
 w.c.runDailyShipmentDocumentGeneration();assert.equal(scans,0);
 const a=JSON.parse(w.props.get('SCJ_LAST_DOCUMENT_V1'));assert.equal(a.business_outcome,'ZERO_QUEUED');assert.equal(a.pending,0);
 assert(w.triggers.some(t=>t.getHandlerFunction()==='continueShipmentConfirmJobs'));
 w.c.scjRunWorker_();assert.equal(scans,1);
});

test('document entry continues accepted manual work without replay or scan',()=>{
 const w=world();w.install();w.config('shipmentConfirmScan');w.config('shipmentDocumentGeneration');w.c.handleShipmentConfirmAccept_(w.request());
 w.c.scjScan_=()=>{throw Error('must not scan');};w.c.runDailyShipmentDocumentGeneration();w.c.runDailyShipmentDocumentGeneration();
 assert.equal(w.counts.dispatch,1);assert.equal(w.counts.docs,1);
});

test('worker audit does not label failed or incomplete scans as successful completed runs',()=>{
 const w=world();
 for(const [result,outcome] of [[{scan:{success:false}},'SCAN_FAILED'],[{scan:{run:{finished_at:'done',failed:1}}},'PARTIAL_FAILURE'],
  [{scan:{run:{finished_at:'done'}},pending:1},'PENDING'],[{processed:[{outcome:'DOCUMENTS_PENDING'}]},'UNVERIFIED'],
  [{scan:{run:{finished_at:'done'}}},'SCAN_COMPLETE']])assert.equal(w.c.scjWorkerOutcome_(result),outcome);
});
function browser(){
 const events=[],storage=new Map(),timers=new Map();let seq=0,response={success:true,found:true,job:{queue_state:'RUNNING',stage:'DISPATCH'}};
 const db={envId:()=> 'LIVE',getShipmentConfirmJob:async q=>{events.push(['status',q]);return response;},acceptShipmentConfirm:()=>{throw Error('WRITE FORBIDDEN');}};
 const c=vm.createContext({window:{KM:{DB:db}},Promise,localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
 document:{hidden:false,getElementById:()=>null,querySelector:()=>null,querySelectorAll:()=>[]},setTimeout:fn=>{const id=++seq;timers.set(id,fn);return id;},clearTimeout:id=>timers.delete(id),
 _shNote_:(...v)=>events.push(['note',...v]),_shDispatchHold14_:()=>{},_shConfirmSaved_:{},_shCloseConfirmModal:()=>{},_shReadbackOne_:async()=>events.push(['readback'])});
 const src=fs.readFileSync(path.join(root,'assets/js/pages/shipping-history.js'),'utf8');vm.runInContext(src.slice(src.indexOf('// Appended to the existing Shipment page.')),c);
 return {c,events,storage,timers,set:r=>response=r};
}
test('polls are deduplicated reads; unknown outcomes retain the durable request without replay',async()=>{
 const w=browser();w.c._shLivePut_('S',{request_id:'R',sent_at:Date.now()});
 await Promise.all([w.c._shLiveCheck_('S'),w.c._shLiveCheck_('S')]);assert.equal(w.events.filter(x=>x[0]==='status').length,1);assert.equal(w.timers.size,1);
 w.set({success:false});await w.c._shLiveCheck_('S');assert.equal(w.storage.size,1);assert.match(w.c.SH_LIVE_PROGRESS_.S.text,/Nothing was resent/);
 w.set({success:true,found:true,job:{queue_state:'DONE',stage:'DONE'}});await w.c._shLiveCheck_('S');await Promise.resolve();assert.equal(w.storage.size,0);assert.equal(w.timers.size,0);assert.equal(w.events.filter(x=>x[0]==='readback').length,1);
});
test('failed status stops polling and keeps recovery until acknowledgement',async()=>{
 const w=browser();w.c._shLivePut_('S',{request_id:'R',sent_at:Date.now()});w.c._shLiveSchedule_('S',w.c._shLiveGet_('S'));
 w.set({success:true,found:true,job:{queue_state:'FAILED',state:'NEEDS_MANUAL',last_error:{code:'CHECK_INPUT'}}});
 await w.c._shLiveCheck_('S');assert.equal(w.storage.size,1);assert.equal(w.timers.size,0);w.c._shLiveAcknowledge_('S');assert.equal(w.storage.size,0);
});
