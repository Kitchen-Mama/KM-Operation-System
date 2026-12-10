'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),Module=require('node:module'),{test}=require('node:test'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),file=path.join(__dirname,'live-confirm-main-20261208.test.cjs'),source=fs.readFileSync(file,'utf8'),m=new Module(file,module);m.filename=file;m.paths=module.paths;
m._compile(source.slice(0,source.indexOf("\ntest('actual main"))+'\nmodule.exports={world};',file);const world=m.exports.world;
const {extract}=require('./fixtures/po-main-frontend-extract.cjs');
const read=n=>fs.readFileSync(path.join(root,n),'utf8');
function load(w,n,names){for(const f of extract(read(n),x=>names.includes(x),()=>false))vm.runInContext(f.text,w.c);}
test('document retry reuses an active job and a documents-only retry never dispatches',()=>{
 const w=world();w.install();w.tables.shipments.data[1][1]='shipped';
 let r=w.c.scjQueueDocuments_(w.ss,'S1','operator');assert.equal(r.accepted,true);assert.equal(r.job.stage,'DOCUMENTS');
 const again=w.c.scjQueueDocuments_(w.ss,'S1','operator');assert.equal(again.existing,true);assert.equal(again.job.job_id,r.job.job_id);
 assert.equal(w.c.scjRows_(w.c.scjLedger_(w.ss)).length,1);w.c.scjRunWorker_();assert.equal(w.counts.dispatch,0);assert.equal(w.counts.docs,1);
 assert.equal(w.c.scjRows_(w.c.scjLedger_(w.ss))[0].state,'COMPLETED');
});
test('ready-to-ship and target failures cannot enqueue document jobs',()=>{
 const w=world();w.install();assert.equal(w.c.scjQueueDocuments_(w.ss,'S1','operator').code,'SHIPMENT_NOT_DISPATCHED');
 w.tables.shipments.data[1][1]='shipped';w.c.rtrProductionTargetCheck_=()=>({code:'WRONG_TARGET'});
 assert.equal(w.c.scjQueueDocuments_(w.ss,'S1','operator').code,'WRONG_TARGET');assert.equal(w.c.scjRows_(w.c.scjLedger_(w.ss)).length,0);
});
test('ledger checkpoint is one bounded batch and preserves untouched fields',()=>{
 const w=world();w.install();w.c.handleShipmentConfirmAccept_(w.request());const led=w.c.scjLedger_(w.ss),before=w.log.length,old=led.sheet.data[1].slice();
 w.c.scjPatch_(led,2,{state:'RUNNING',stage:'DOCUMENTS',updated_at:'NOW'});
 assert.deepEqual(w.log.slice(before).map(x=>x[0]),['range']);
 led.head.forEach((key,i)=>{if(!['state','stage','updated_at'].includes(key))assert.equal(led.sheet.data[1][i],old[i]);});
});
test('final snapshot generation skips redundant finalization; missing snapshot still uses canonical finalizer',()=>{
 for(const hasSnapshot of [true,false]){
  const w=world();let reads=0,finalized=0;const snap={header:{shipment_id:'S1',status:'final'}};
  Object.assign(w.c,{dgsStr_:v=>String(v??''),dgsLc_:v=>String(v??'').toLowerCase(),SFO_DISPATCHED_STATUS_:{shipped:1},
   dgsShipmentContext_:()=>({ok:true,status:'shipped',ctx:{country:'US'}}),docReadSnapshot_:()=>{reads++;return hasSnapshot||reads>1?snap:null;},
   sfoFinalizeWith_:()=>{finalized++;return {getContent:()=>JSON.stringify({success:true})};},
   dgsTemplates_:()=>[],dgsShipmentManifest_:()=>({ok:false,errors:[{reason:'STOP_AFTER_SNAPSHOT'}]})});
  load(w,'assets/specs/active/apps-script/39_document_runtime_service.gs',['dgsGenerateShipmentDocuments_']);
  assert.equal(w.c.dgsGenerateShipmentDocuments_(w.ss,'S1','operator',{}).reason,'STOP_AFTER_SNAPSHOT');assert.equal(finalized,hasSnapshot?0:1);
 }
});
test('pending queue without registry outputs is not falsely reported as document failure',()=>{
 const w=world();w.install();w.tables.shipments.data[1][1]='shipped';w.c.scjQueueDocuments_(w.ss,'S1','operator');
 Object.assign(w.c,{dgsStr_:v=>String(v??''),dgsLc_:v=>String(v??'').toLowerCase(),SFO_DISPATCHED_STATUS_:{shipped:1},
  dgsShipmentContext_:()=>({ok:true,ctx:{},row:{status:'shipped',final_output_validated_digest:'PROOF'}}),dgsGeneratedFor_:()=>[],dgsBatchState_:()=> 'NONE'});
 load(w,'assets/specs/active/apps-script/39_document_runtime_service.gs',['dgsEntityDocumentDtos_','dgsMissingShipmentDocuments_','dgsPendingShipmentDtos_','dgsFolderUrl_']);
 const dto=w.c.dgsEntityDocumentDtos_(w.ss,'shipment','S1',1);assert.equal(dto.documentGenerationStatus,'PENDING');assert.equal(dto.canRetryDocuments,false);assert.equal(dto.documentGenerationError,null);
});

test('snapshot refusal preserves the inner cause in the worker message without weakening failure classification',()=>{
 const w=world();w.c.dgsStr_=v=>String(v??'');
 load(w,'assets/specs/active/apps-script/39_document_runtime_service.gs',['dgsSnapshotRefusal_']);
 for(const code of ['SNAPSHOT_RETRY_VALUES_INVALID','SNAPSHOT_RETRY_DIFFERS_FROM_VALIDATED','SNAPSHOT_PREBUILT_STALE']){
  const r=w.c.dgsSnapshotRefusal_('S1',{error:code,stage:'aggregate',detail:{blockers:[{class_key:'CARRIER_BOOKING',reason:'DOCUMENT_FROZEN_VALUE_INVALID',problems:['SHIPPING_METHOD: DOCUMENT_FIELD_VALUE_MISSING:shipping_method_label']}]}});
  assert.equal(r.ok,false);assert.equal(r.reason,'SNAPSHOT_PREREQUISITE_INVALID');assert(r.message.includes(code));assert(r.message.includes('shipping_method_label'));assert(r.message.length<=500);
 }
 const r=w.c.dgsSnapshotRefusal_('S1',{});assert.equal(r.message,'SNAPSHOT_FINALIZATION_REFUSED');
});
test('progress stays in its shipment card and removes any legacy outside panel',()=>{
 const fn=extract(read('assets/js/pages/shipping-history.js'),n=>n==='_shLiveShowProgress_',()=>false)[0].text;
 let outsideRemoved=0,created=0,box=null;
 const old={id:'sh-live-progress-S',parentNode:{removeChild(){outsideRemoved++;}}},active={querySelectorAll:()=>box?[box,old]:[old]};
 const c=vm.createContext({SH_LIVE_PROGRESS_:{},SH_LIVE_CHECKS_:{},_shEsc:String,_shNote_:()=>{throw Error('outside fallback forbidden');},document:{querySelector:()=>active,createElement:()=>{created++;return {};}}});
 vm.runInContext(fn,c);c._shLiveShowProgress_('S',null,'Pending');assert.equal(outsideRemoved,1);assert.equal(created,0);
 let moved=0;box={id:'sh-exec-S',insertBefore(){moved++;}};old.querySelector=()=>null;c._shLiveShowProgress_('S',{},'Pending');assert.equal(moved,1);assert(old.innerHTML.includes('Pending'));
});
test('public retry can queue a missing snapshot only with persisted Confirm proof, never body proof',()=>{
 for(const proof of ['', 'VALIDATED']){
  const w=world();w.install();w.tables.shipments.data[1][1]='shipped';
  Object.assign(w.c,{dgsStr_:v=>String(v??''),dgsLc_:v=>String(v??'').toLowerCase(),dgsDb_:()=>w.ss,SFO_DISPATCHED_STATUS_:{shipped:1},
   dgsShipmentContext_:()=>({ok:true,status:'shipped',ctx:{},row:{final_output_validated_digest:proof}}),docReadSnapshot_:()=>null,
   dgsGenerateShipmentDocuments_:()=>{throw Error('synchronous generation forbidden');}});
  load(w,'assets/specs/active/apps-script/39_document_runtime_service.gs',['handleDocumentRetry_']);
  const r=w.c.handleDocumentRetry_({entity_type:'shipment',entity_id:'S1',final_output_validated_digest:'BODY_CANNOT_PROVE'});
  if(proof)assert.equal(r.accepted,true);else {assert.equal(r.code,'FROZEN_SNAPSHOT_REQUIRED');assert.equal(w.c.scjRows_(w.c.scjLedger_(w.ss)).length,0);}
  assert.equal(w.counts.dispatch,0);
 }
});
