'use strict';
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),assert=require('node:assert/strict'),{test}=require('node:test');
const p=path.join(__dirname,'live-confirm-main-20261208.test.cjs'),s=fs.readFileSync(p,'utf8'),m=new Module(p,module);m.filename=p;m.paths=module.paths;m._compile(s.slice(0,s.indexOf("\ntest('actual main"))+'\nmodule.exports={world};',p);
test('early scan follow-up advances a later watchdog instead of silently accepting its late wake',()=>{
 const w=m.exports.world();w.install();w.c.scjReplaceWorkerTrigger_(660000);const old=w.triggers[0].getUniqueId();
 const r=w.c.scjEnsureWorkerTrigger_(60000);assert.equal(r.ok,true);const wake=JSON.parse(w.props.get(w.c.SCJ_WAKE_PROP_));
 assert(wake.due_ms<=w.now.value+60000);assert.notEqual(wake.id,old);assert.equal(w.triggers.length,1);assert.equal(w.counts.dispatch,0);
});
test('new manual acceptance adds an earlier wake without deleting another execution watchdog',()=>{
 const w=m.exports.world();w.install();w.c.scjReplaceWorkerTrigger_(660000);const first=w.triggers[0];
 assert.equal(w.c.scjEnsureWakeNoLock_().ok,true);const wake=JSON.parse(w.props.get(w.c.SCJ_WAKE_PROP_));
 assert(wake.due_ms<=w.now.value+w.c.SCJ_CONTINUE_DELAY_MS_);assert(w.triggers.includes(first));assert.equal(w.triggers.length,2);assert.equal(w.counts.dispatch,0);
});
test('an existing earlier wake is retained and failed replacement preserves its old timer',()=>{
 const w=m.exports.world();w.install();w.c.scjReplaceWorkerTrigger_(60000);const before=w.triggers[0];
 w.c.scjEnsureWorkerTrigger_(120000);assert.equal(w.triggers.length,1);assert.equal(w.triggers[0],before);
 w.c.ScriptApp.newTrigger=()=>{throw Error('cannot create');};assert.equal(w.c.scjEnsureWorkerTrigger_(1000).value,false);assert(w.triggers.includes(before));
});
test('reported morning legacy scan cannot suppress 19:15 schedule; 19:11 is early and leaves a wake',()=>{
 const w=m.exports.world();w.install();w.config('shipmentConfirmScan',true,19,15);
 const last={run_key:'2026-12-10',trigger:'SCHEDULE',started_at:'2026-12-10 13:14:36',started_ms:Date.parse('2026-12-10T05:14:36Z'),finished_at:'2026-12-10 13:15:59',scanned:9,skipped:9,items:[]};w.props.set(w.c.SCJ_SCAN_PROP_,JSON.stringify(last));
 w.now.value=Date.parse('2026-12-10T11:11:04Z');const early=w.c.runDailyShipmentConfirmScan();assert.equal(early.reason,'NOT_DUE');assert.equal(early.due_evaluation.scheduled_at,'2026-12-10 19:15');assert.equal(early.due_evaluation.last_run_counts_for_window,false);assert(w.c.scjScanDueInMs_()>0);
 w.now.value=Date.parse('2026-12-10T11:15:00Z');assert.equal(w.c.scjScanDueInMs_(),0);const run=w.c.runDailyShipmentConfirmScan();assert.equal(run.ran,true);assert.equal(run.run.accepted,1);assert.equal(run.run.resumed,false);assert.equal(run.run.schedule_window,'2026-12-10 19:15');
 assert.equal(w.c.runDailyShipmentConfirmScan().reason,'ALREADY_RAN');assert.equal(w.c.scjScanDueInMs_(),null);assert.equal(w.counts.dispatch,0);
});
test('scan END records its actual pre-scan due evaluation instead of the marker it just wrote',()=>{
 const w=m.exports.world();w.install();w.config('shipmentConfirmScan',true,19,15);w.now.value=Date.parse('2026-12-10T11:15:00Z');w.c.runDailyShipmentConfirmScan();
 const end=JSON.parse(w.props.get('SCJ_LAST_SCAN_V1'));assert.equal(end.due_evaluation.reason,'DUE');assert.equal(end.due_evaluation.scheduled_at,'2026-12-10 19:15');assert.equal(end.business_outcome,'QUEUED_CHECK_JOB_STATUS');
});
test('read-only due evaluation preserves markers, disabled behavior, and unfinished scan fencing',()=>{
 const w=m.exports.world();w.install();w.config('shipmentConfirmScan',true,19,15);w.now.value=Date.parse('2026-12-10T11:16:00Z');
 const last={run_key:'2026-12-10',started_at:'2026-12-10 19:15:30',started_ms:w.now.value-30000,finished_at:'',items:[]};w.props.set(w.c.SCJ_SCAN_PROP_,JSON.stringify(last));const before=w.log.length;
 const e=w.c.scjReadDueEvaluation_();assert.equal(e.reason,'IN_PROGRESS_OR_RESUMABLE');assert.equal(w.log.length,before);assert.equal(w.c.runDailyShipmentConfirmScan().reason,'IN_PROGRESS');
 w.config('shipmentConfirmScan',false,19,15);assert.equal(w.c.runDailyShipmentConfirmScan().reason,'DISABLED');assert.equal(w.c.scjScanDueInMs_(),null);assert.equal(w.counts.dispatch,0);
});
test('lock contention on an early scan arms an add-only follow-up and never dispatches before due',()=>{
 const w=m.exports.world();w.install();w.config('shipmentConfirmScan',true,19,15);w.now.value=Date.parse('2026-12-10T11:11:04Z');w.busy(true);
 assert.equal(w.c.runDailyShipmentConfirmScan().reason,'NOT_DUE');assert(w.triggers.some(t=>t.getHandlerFunction()===w.c.SCJ_WORKER_HANDLER_));assert.equal(w.counts.dispatch,0);
});
