'use strict';
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
const {test}=require('node:test'),assert=require('node:assert/strict');
const file=path.join(__dirname,'live-confirm-main-20261208.test.cjs'),source=fs.readFileSync(file,'utf8'),m=new Module(file,module);
m.filename=file;m.paths=module.paths;m._compile(source.slice(0,source.indexOf("\ntest('actual main"))+'\nmodule.exports={world};',file);
const {world}=m.exports;
function failed(w){w.install();w.c.handleShipmentConfirmAccept_(w.request());const led=w.c.scjLedger_(w.ss);w.c.scjPatch_(led,2,{state:'NEEDS_MANUAL',stage:'DOCUMENTS',dispatch_outcome:'DISPATCHED',last_error_code:'SNAPSHOT_PREREQUISITE_INVALID'});return led;}
test('empty active queue reports latest unresolved document failure without retrying or dispatching',()=>{
 const w=world();failed(w);const r=w.c.scjRunWorker_({allowScan:false});
 assert.equal(r.pending,0);assert.equal(r.unresolved_documents.count,1);assert.equal(w.c.scjWorkerOutcome_(r),'DOCUMENT_REVIEW_REQUIRED');
 assert.equal(w.counts.dispatch,0);assert.equal(w.counts.docs,0);
 assert.equal(JSON.parse(w.props.get('SCJ_LAST_WORKER_V1')).unresolved_documents.count,1);
});
test('a newer recovery or completion replaces historical failures; foreign environments are excluded',()=>{
 const w=world(),led=failed(w),first=w.c.scjRows_(led)[0];
 function append(p){led.sheet.appendRow(led.head.map(h=>({...first,...p})[h]??''));}
 append({job_id:'OTHER',environment_id:'OTHER',shipment_id:'OTHER'});
 append({job_id:'RECOVERY',state:'DOCUMENTS_PENDING'});
 assert.equal(w.c.scjUnresolvedDocuments_(led,w.c.scjEnvironmentId_()).count,0);
 append({job_id:'DONE',state:'COMPLETED',stage:'DONE'});
 assert.equal(w.c.scjUnresolvedDocuments_(led,w.c.scjEnvironmentId_()).count,0);
});
test('same-day scan keeps original refusal evidence without resetting or repeating acceptance',()=>{
 const w=world(),last={run_key:'2026-12-08',scanned:9,accepted:0,skipped:9,finished_at:'done',items:[{shipment_id:'S',outcome:'SKIPPED',code:'SHIPMENT_PO_ALLOCATION_MISSING',reason:'missing lineage'}]};
 const r={success:true,ran:false,reason:'ALREADY_RAN',last_run:last};
 assert.equal(w.c.scjScanOutcome_(r),'ALREADY_RAN_BLOCKED_NO_JOBS_QUEUED');
 const summary=w.c.scjScanSummary_(r);assert.equal(summary.retained_previous_run,true);assert.equal(summary.scanned,9);
 assert.equal(summary.blockers.counts.SHIPMENT_PO_ALLOCATION_MISSING,1);assert.equal(summary.blockers.samples[0].reason,'missing lineage');
 assert.equal(w.counts.dispatch,0);
});
test('scan status remains read only and reports the deduplicated unresolved census',()=>{
 const w=world();failed(w);const before=w.log.length,r=w.c.handleShipmentConfirmScanStatus_({});
 assert.equal(r.read_only,true);assert.equal(r.unresolved_documents.count,1);assert.equal(w.log.length,before);
});
