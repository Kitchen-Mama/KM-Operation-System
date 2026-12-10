'use strict';
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), crypto = require('node:crypto');
const assert = require('node:assert/strict'), { test } = require('node:test');
const root = path.resolve(__dirname, '../..');
const runtimeRoot = path.resolve(process.env.PO_RELEASE_ROOT || root);
const referenceRoot = path.resolve(process.env.BASE_MAIN_ROOT || root);
const reference = p => fs.existsSync(path.join(root,p)) ? path.join(root,p) : path.join(referenceRoot,p);
const source = reference('assets/specs/candidates/live-confirm-main-20261208');
const manifest = JSON.parse(fs.readFileSync(path.join(source, 'fixtures/main-contract.json')));
const progressFile = path.join(runtimeRoot, 'assets/tests/fixtures/shipment-progress-20261210.json');
const progress = fs.existsSync(progressFile) ? JSON.parse(fs.readFileSync(progressFile)) : null;
const packageRoot = process.env.LIVE_CONFIRM_TEST_PACKAGE ? path.resolve(root, process.env.LIVE_CONFIRM_TEST_PACKAGE) : null;
// Default: exercise the actual merged main files. Optional package mode is only for local pre-merge review.
const runtimeFile = p => { const local=path.join(runtimeRoot,p); return fs.existsSync(local) ? local : path.join(referenceRoot,p); };
const read = p => fs.readFileSync(packageRoot ? path.join(packageRoot,p) : runtimeFile(
  p.startsWith('apps-script/') ? 'assets/specs/active/' + p : p.replace(/^site\//,'')), 'utf8').replace(/\r\n/g,'\n');
const normal = s => s.replace(/\r\n/g, '\n');
const mainRead = p => fs.readFileSync(runtimeFile(p), 'utf8');
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const plain = x => JSON.parse(JSON.stringify(x));

function world(options = {}) {
  const props = new Map(), tables = {}, triggers = [], log = [], now = { value: Date.parse('2026-12-08T10:00:00Z') };
  let seq = 0, depth = 0, busy = false;
  class Clock extends Date { constructor(...a) { super(...(a.length ? a : [now.value])); } static now() { return now.value; } }
  const store = { getProperty: k => props.has(k) ? props.get(k) : null,
    setProperty: (k,v) => { log.push(['property', k]); props.set(k, String(v)); return store; },
    getProperties: () => Object.fromEntries(props), deleteProperty: k => { log.push(['delete-property', k]); props.delete(k); } };
  function sheet(name, rows) {
    const sh = { data: rows.map(r => r.slice()), getName: () => name, getMaxColumns: () => Math.max(26, sh.getLastColumn()),
      insertColumnsAfter: () => log.push(['columns', name]), getLastRow: () => sh.data.length,
      getLastColumn: () => Math.max(0, ...sh.data.map(r => r.length)),
      getDataRange: () => ({ getValues: () => sh.data.map(r => r.slice()) }),
      appendRow: row => { log.push(['append', name]); sh.data.push(Array.from(row)); },
      getRange: (r,c,n=1,m=1) => ({
        getValues: () => Array.from({length:n}, (_,i) => Array.from({length:m}, (_,j) => sh.data[r-1+i]?.[c-1+j] ?? '')),
        getValue: () => sh.data[r-1]?.[c-1] ?? '',
        setValues: values => { log.push(['range', name]); values.forEach((row,i) => row.forEach((v,j) => { (sh.data[r-1+i] ||= [])[c-1+j]=v; })); },
        setValue: value => { log.push(['cell', name]); (sh.data[r-1] ||= [])[c-1]=value; }
      }) };
    tables[name] = sh; return sh;
  }
  const ss = { getId: () => 'MOCK-LIVE-DB', getSheetByName: n => tables[n] || null,
    insertSheet: n => { log.push(['sheet', n]); return sheet(n, []); } };
  const lock = { tryLock: () => { log.push(['lock']); if (busy || depth) return false; depth++; return true; },
    releaseLock: () => { assert.equal(depth,1); depth--; log.push(['unlock']); } };
  const ScriptApp = { getScriptId: () => 'MOCK-SCRIPT', getProjectTriggers: () => triggers.slice(),
    deleteTrigger: t => { const at=triggers.indexOf(t); if(at>=0) triggers.splice(at,1); log.push(['delete-trigger',t.getHandlerFunction()]); },
    newTrigger: handler => {
      const descriptor={handler}; const b={};
      for(const method of ['timeBased','inTimezone','everyDays','atHour','nearMinute','after']) b[method]=value=>{ descriptor[method]=value; return b; };
      b.create=()=>{ if(options.triggerFails) throw Error('trigger create failed'); const id='T'+(++seq), t={ getHandlerFunction:()=>handler,getUniqueId:()=>id,descriptor }; triggers.push(t); log.push(['trigger',handler]); return t; }; return b;
    } };
  const c=vm.createContext({ Date: Clock, console:{error(){},log(){}}, SpreadsheetApp:{getActiveSpreadsheet:()=>ss,flush(){}},
    ScriptApp, PropertiesService:{getScriptProperties:()=>store}, LockService:{getScriptLock:()=>lock},
    Utilities:{ getUuid:()=> '00000000-0000-4000-8000-'+String(++seq).padStart(12,'0'),
      DigestAlgorithm:{SHA_256:1},Charset:{UTF_8:1}, computeDigest:(_,s)=>Array.from(crypto.createHash('sha256').update(s).digest()),
      sleep: ms=>{now.value+=ms;}, formatDate:(date,tz,pattern)=> {
        assert.equal(tz,'Asia/Taipei'); const s=new Date(+date+8*3600000).toISOString();
        if(pattern==='yyyy-MM-dd HH:mm:ss') return s.slice(0,19).replace('T',' ');
        return s.slice(0,10);
      } },
    jsonResponse_:x=>x, RTR_PRODUCTION_PROFILE_:{db_fp:'fake'}, rtrProductionTargetCheck_:()=>null,
    GENERATED_DOCUMENTS_HEADERS_:['document_id','status'], KM_SRC_REV_KEY_:'KM_SOURCE_REVISION',
    editTok_:v=>String(v??''),editTokSame_:(a,b)=>String(a??'')===String(b??'')?'SAME':'DIFFERENT',editP1Gate15f2_:()=>null,
    csdNum_:Number, csdCarrierToBeAssigned3_:()=>false, csdDestTypeGate22_:()=>null,csdLogicalPlatformGate22_:()=>null,
    csdIsDispatchedStatus_:s=>['shipped','in_transit','arrived','delivered'].includes(String(s).toLowerCase()),
    csdDispatchConsistency_:()=>({ok:true}),csdCountRowsFor_:()=>2,csdEventExists_:()=>true,csdMovementExists_:()=>true,
    csdResolveTemplate_:()=>({ok:true,templateId:'RT1'}),csdTemplateNodes_:()=>[{},{}],
    csdBindDestinationPlaceholder_:(_,__,nodes)=>({nodes}),csdDomesticTerminalCheck3_:()=>({ok:true}),
    CSD_MANUAL_ELIGIBLE_:{ROUTE_TEMPLATE_NOT_FOUND:1},csdManualRouteNodes3_:()=>({ok:true,templateId:'MANUAL',nodes:[{},{}]}),
    shipmentSourceDomain_:()=> 'FACTORY', CSD_OVERSEAS_NO_PO_LINEAGE_:true, slaPrepareExecution_:()=>({ok:true}),
    sc13One_:(rows,key,value)=>rows.filter(r=>r[key]===value)[0], sc13Read_:(_,n)=>({rows:objects(tables[n])}),
    sc13AssertReady_:()=>{},sc13LinkIds_:()=>[],sc13Verify_:()=>{},
    dgsShipmentReadiness_:()=>({ok:true}),dgsShipmentLeafPeek_:()=>({ok:true}),
    dgsGeneratedFor_:()=>[],dgsRetryable_:()=>true,
    automationScheduleAuthority_:()=>({ok:true}),automationEnvelope_:(ok,data,errors)=>({success:ok,data,errors:errors||[]}),
    handleAutomationScheduleGet_:()=>({success:true,data:{jobs:[{key:'amazonImport',enabled:true}]}}),
    shipmentReadSheet_:sh=>{const rows=sh.data.map(r=>r.slice()),headers=rows[0];return {rows,headers,col:n=>headers.indexOf(n)};}
  });
  function objects(sh) { if(!sh)return [];return sh.data.slice(1).map(row=>Object.fromEntries(sh.data[0].map((k,i)=>[k,row[i]??'']))); }
  vm.runInContext(read('apps-script/89_api_v1_shipment_confirm_job.gs'),c);
  vm.runInContext(read('apps-script/94_live_confirm_install_schedule.gs'),c);
  sheet('shipments', [['shipment_id','status','updated_at','external_shipment_id','reference_id','warehouse_code','carrier_id','shipping_method','etd','eta','shipment_total_qty','source_warehouse_id'],
    ['S1','ready_to_ship','R1','EXT1','REF1','WH1','C1','SEA','2026-12-09','2026-12-20',10,'FACTORY1']]);
  sheet('shipment_lines', [['shipment_id','shipment_line_id','sku','shipment_qty'],['S1','L1','SKU1',10]]);
  sheet('generated_documents',[['document_id','status']]);
  function install() { c.kmLiveConfirmPrepare20261208(); c.kmLiveConfirmInstall20261208(); }
  function config(key,enabled=true,hour=18,minute=0) { const cfg=c.lcmReadConfig_();cfg[key]={enabled,frequency:'DAILY',hour,minute};props.set(c.LCM_CONFIG_,JSON.stringify({version:1,jobs:cfg})); }
  const counts={dispatch:0,docs:0,otherWrite:0};
  c.kmSrcRevMark_=()=>{const k='KM_SRC_PEND_'+(++seq);props.set(k,String(now.value));return k;};
  c.kmSrcRevBump_=k=>{props.delete(k);props.set('KM_SOURCE_REVISION','R'+(++seq));};
  c.handleConfirmShipmentAndDispatch_=(body,internal)=>{
    assert.equal(depth,0,'queue must release ledger lock before calling real dispatch');
    assert.equal(internal.defer_documents,true);assert(Array.from(props.keys()).some(k=>k.startsWith('KM_SRC_PEND_')));
    counts.dispatch++;tables.shipments.data[1][1]='shipped';return {success:true};
  };
  c.dgsGenerateShipmentDocuments_=()=>{
    counts.docs++;assert.equal(depth,0,'document render has no outer script lock');
    assert(!Array.from(props.keys()).some(k=>k.startsWith('KM_SRC_PEND_')),'document render has no global source lease');
    assert(lock.tryLock(1),'unrelated Save/Submit can acquire the shared lock during rendering');
    const mark=c.kmSrcRevMark_('updateRequestOrderLineQty',{});counts.otherWrite++;c.kmSrcRevBump_(mark);lock.releaseLock();
    return {ok:true,results:[{class_key:'CI',status:'READY',document_id:'D1'}]};
  };
  const request=(sid='S1',id='REQ-000001')=>({shipment_id:sid,request_id:id,contract_version:c.SCJ_CONTRACT_,expected_updated_at:'R1'});
  return {c,props,tables,triggers,log,now,counts,ss,sheet,install,config,request,objects,store,
    busy: value=>{busy=value;},depth:()=>depth};
}

test('actual main parses, reviewed runtime hashes match and protected renderers remain unchanged',()=>{
  for(const name of ['01_router.gs','22_shipment_dispatch_handlers.gs','89_api_v1_shipment_confirm_job.gs','94_live_confirm_install_schedule.gs'])new vm.Script(read('apps-script/'+name));
  for(const rel of ['production-config.js','production-guard.js','assets/js/api/operation-system-db-api.js','assets/js/pages/shipping-history.js','assets/js/pages/automation-schedule.js'])new vm.Script(read('site/'+rel));
  for(const [name,hash] of Object.entries(manifest.runtime_sha256))assert.equal(sha(normal(read('apps-script/'+name))),!packageRoot&&progress ? progress.normalized_sha256[name] : hash,name);
  for(const [rel,hash] of Object.entries(manifest.protected_gs_normalized_sha256)){
    let code=normal(mainRead(rel));
    if(!packageRoot&&rel.endsWith('/34_shipment_final_output_handlers.gs')&&!(progress&&progress.normalized_sha256[path.basename(rel)])){
      const change="// Reconstruct the pre-Confirm label only for proof-bearing dispatched records. sfoRetryBuild_ still checks the complete digest.\nvar noRateInput = s;\nif (sfoIsDispatched_(s) && /^[0-9a-f]{32}$/.test(sfoStr_(s.final_output_validated_digest))) noRateInput = Object.assign({}, s, { status: 'ready_to_ship' });\nvar automatic = shipNoRatePolicy_(ss, noRateInput, shipRcLines_(ss, sfoStr_(s.shipment_id)), shipmentTimestamp_().slice(0, 10));";
      assert(code.includes(change),'Only the reviewed proof-guarded document label change may differ');
      code=code.replace(change,"var automatic = shipNoRatePolicy_(ss, s, shipRcLines_(ss, sfoStr_(s.shipment_id)), shipmentTimestamp_().slice(0, 10));");
    }
    assert.equal(sha(code),!packageRoot&&progress&&progress.normalized_sha256[path.basename(rel)] || hash,rel);
  }
  assert(!/kmSandbox|SCAN_TEST_SCOPE|SANDBOX/.test(read('apps-script/89_api_v1_shipment_confirm_job.gs')));
});
test('22 update is exactly private defer hook after unlocked transaction; body cannot defer rendering',()=>{
  const rel='assets/specs/active/apps-script/22_shipment_dispatch_handlers.gs';
  let s=read('apps-script/22_shipment_dispatch_handlers.gs');
  s=s.replace("var LCM_DISPATCH_HOOK_BUILD_ = 'LIVE-CONFIRM-MAIN-20261208-V1';\n",'');
  s=s.replace('function handleConfirmShipmentAndDispatch_(body, internal) {','function handleConfirmShipmentAndDispatch_(body) {');
  s=s.replace("if (internal && internal.defer_documents === true) return jsonResponse_({ success: true, data: { shipment_id: shipmentId, status: CSD_CONFIRMED_STATUS_, document_generation: { status: 'DEFERRED' } } });\n",'');
  const {extract}=require('./fixtures/po-main-frontend-extract.cjs');
  const resolver=extract(s,n=>n==='csdResolvedWarehouseCode_',()=>false)[0];
  if(resolver){s=s.slice(0,resolver.start)+s.slice(resolver.end);s=s.replace('// The canonical destination ID can predate the legacy code snapshot. Resolve, never guess or write it.\n','').replace(/\n\nfunction csdRouteDestination16_/, '\nfunction csdRouteDestination16_');
    s=s.replace("if (!sc('warehouse_code') && !csdResolvedWarehouseCode_(ss, sc)) missing.push('Warehouse Code');","if (!sc('warehouse_code')) missing.push('Warehouse Code');");}
  assert.equal(sha(s),manifest.original_dispatch_normalized_sha256);
  const modified=read('apps-script/22_shipment_dispatch_handlers.gs');
  const defer=modified.indexOf('if (internal && internal.defer_documents');
  assert(modified.lastIndexOf('lock.releaseLock();',defer)>modified.indexOf('var slaExec ='));
});
test('load, readOnly and disabled workers are zero-write and create no timers',()=>{
  const w=world();assert.equal(w.log.length,0);
  assert.equal(w.c.kmLiveConfirmReadOnly20261208().ready,false);
  assert.equal(w.c.scjCapability_().available,false);
  assert.equal(w.c.handleShipmentConfirmAccept_(w.request()).code,'LIVE_CONFIRM_DISABLED');
  assert.equal(w.c.continueShipmentConfirmJobs().stopped_reason,'LIVE_CONFIRM_DISABLED');
  assert.equal(w.c.runDailyShipmentConfirmScan().reason,'DISABLED');
  assert.equal(w.c.runDailyShipmentDocumentGeneration().ran,false);assert.equal(w.log.length,0);
});
test('fixed-key prepare is target guarded, no activation, no secret, no timer and no schema writes',()=>{
  const w=world();const result=w.c.kmLiveConfirmPrepare20261208();
  assert.equal(result.activated,false);assert.deepEqual(Array.from(w.props.keys()),['KM_LIVE_CONFIRM_INSTALL_ACK']);
  assert.deepEqual(w.log,[['property','KM_LIVE_CONFIRM_INSTALL_ACK']]);
  const bad=world();bad.c.rtrProductionTargetCheck_=()=>({code:'WRONG_TARGET'});
  assert.throws(()=>bad.c.kmLiveConfirmPrepare20261208(),/WRONG_TARGET/);assert.equal(bad.log.length,0);
});
test('installer needs prepare, provisions exact ledger and binding, leaves schedules/timers off; repeat is non-destructive',()=>{
  const w=world();assert.throws(()=>w.c.kmLiveConfirmInstall20261208(),/ACK_REQUIRED/);w.install();
  assert.deepEqual(w.tables.shipment_confirm_jobs.data[0],Array.from(w.c.SCJ_HEADERS_));
  assert.equal(w.c.scjCapability_().available,true);assert.equal(w.triggers.length,0);
  assert.equal(w.c.lcmReadConfig_().shipmentConfirmScan.enabled,false);assert.equal(w.c.lcmReadConfig_().shipmentDocumentGeneration.enabled,false);
  const data=JSON.stringify(w.tables.shipments.data);w.c.kmLiveConfirmInstall20261208();assert.equal(JSON.stringify(w.tables.shipments.data),data);
  assert(!w.log.some(x=>x[0]==='delete-property'||x[0]==='delete-trigger'));
  assert(!JSON.stringify(w.c.kmLiveConfirmReadOnly20261208()).includes('MOCK-LIVE-DB'));
});
test('schema and binding failures refuse activation, never repair existing business sheets or reset jobs',()=>{
  const w=world();w.c.kmLiveConfirmPrepare20261208();delete w.tables.generated_documents;
  assert.throws(()=>w.c.kmLiveConfirmInstall20261208(),/DEPENDENCY_SCHEMA_MISSING/);assert.equal(w.props.has('KM_LIVE_CONFIRM_ENABLED'),false);
  const b=world();b.props.set('KM_LIVE_CONFIRM_BINDING_V1','other');b.c.kmLiveConfirmPrepare20261208();
  assert.throws(()=>b.c.kmLiveConfirmInstall20261208(),/BINDING_MISMATCH/);assert.equal(b.tables.shipment_confirm_jobs,undefined);
  const s=world();s.sheet('shipment_confirm_jobs',[['bad']]);s.c.kmLiveConfirmPrepare20261208();
  assert.throws(()=>s.c.kmLiveConfirmInstall20261208(),/LEDGER_SCHEMA/);assert.deepEqual(s.tables.shipment_confirm_jobs.data,[['bad']]);
});
test('accept is lock-free, readback durable, idempotent and status read is zero-write',()=>{
  const w=world();w.install();w.log.length=0;w.busy(true);
  const a=w.c.handleShipmentConfirmAccept_(w.request());assert.equal(a.accepted,true);assert.equal(w.counts.dispatch,0);
  assert(!w.log.some(x=>x[0]==='lock'));assert.equal(w.tables.shipment_confirm_jobs.data.length,2);
  const duplicate=w.c.handleShipmentConfirmAccept_(w.request());assert.equal(duplicate.job.job_id,a.job.job_id);
  assert.equal(w.tables.shipment_confirm_jobs.data.length,2);w.log.length=0;
  const status=w.c.handleShipmentConfirmJobStatus_({request_id:'REQ-000001'});assert.equal(status.found,true);assert.equal(w.log.length,0);
});
test('canonical main route refusal preserves explicit manual-logistics choice before any acceptance',()=>{
  const w=world();w.install();w.c.csdResolveTemplate_=()=>({ok:false,code:'ROUTE_TEMPLATE_NOT_FOUND',error:'No route'});
  const refused=w.c.handleShipmentConfirmAccept_(w.request());
  assert.equal(refused.code,'ROUTE_TEMPLATE_NOT_FOUND_MANUAL_AVAILABLE');assert.equal(refused.zero_write,true);
  assert.equal(refused.manual_fallback.available,true);assert.equal(w.tables.shipment_confirm_jobs.data.length,1);
  const accepted=w.c.handleShipmentConfirmAccept_({...w.request(),route_mode:'MANUAL'});assert.equal(accepted.accepted,true);
});
test('lost append reply is UNKNOWN, recovered by same request id without another row',()=>{
  const w=world();w.install();const original=w.c.scjFind_;let fail=true;
  w.c.scjFind_=(...a)=>{if(fail){fail=false;throw Error('readback failed');}return original(...a);};
  const first=w.c.handleShipmentConfirmAccept_(w.request());assert.equal(first.code,'CONFIRM_JOB_OUTCOME_UNKNOWN');
  assert.equal(first.accepted,false);assert.equal(first.zero_write,null);
  const retry=w.c.handleShipmentConfirmAccept_(w.request());assert.equal(retry.accepted,true);assert.equal(w.tables.shipment_confirm_jobs.data.length,2);
});
test('trigger failure before enqueue is zero-write; no unproven job is presented as accepted',()=>{
  const w=world({triggerFails:true});w.install();const r=w.c.handleShipmentConfirmAccept_(w.request());
  assert.equal(r.code,'WORKER_UNSCHEDULABLE');assert.equal(w.tables.shipment_confirm_jobs.data.length,1);
});
test('manual worker releases script/global locks during original document pipeline and another Submit/Save succeeds',()=>{
  const w=world();w.install();w.c.handleShipmentConfirmAccept_(w.request());
  const result=w.c.continueShipmentConfirmJobs();assert.equal(result.processed[0].outcome,'COMPLETED');
  assert.deepEqual(w.counts,{dispatch:1,docs:1,otherWrite:1});assert.equal(w.depth(),0);
  assert.equal(w.c.handleShipmentConfirmJobStatus_({request_id:'REQ-000001'}).job.queue_state,'DONE');
  w.c.continueShipmentConfirmJobs();assert.equal(w.counts.dispatch,1);
});
test('real main 39 reserves classes under short locks, renders outside lock, has no global source lease',()=>{
  const original=normal(mainRead('assets/specs/active/apps-script/39_document_runtime_service.gs'));
  const a=original.indexOf('function dgsGenerateShipmentDocuments_('),b=original.indexOf('var DGS_PO_RESERVED_',a+10);
  const func=original.slice(a,b);
  assert(func.includes('var lk = dgsLocked_(lock, function () {'));
  assert(func.indexOf('if (!one) try { one = dgsRenderOne_')>func.indexOf("if (st !== 'OWN') return done"));
  assert(func.indexOf('var res, fin = dgsLocked_')>func.indexOf('one = dgsRenderOne_'));
  assert(!/kmSrcRevMark_|KM_SRC_PEND_/.test(func));
  assert(!read('apps-script/89_api_v1_shipment_confirm_job.gs').includes('try { mk = kmSrcRevMark_'));
});
test('execute unchanged main 39 orchestration: real reserve/finalize locks do not surround the render call',()=>{
  const w=world();w.install();const c=w.c;
  vm.runInContext(mainRead('assets/specs/active/apps-script/39_document_runtime_service.gs'),c);
  const registry=[],entry={template_id:'TPL1',template_key:'CI',template_version:'1',class_key:'CI',document_type:'commercial_invoice',render:'CI',template:{}};
  Object.assign(c,{
    SFO_DISPATCHED_STATUS_:{shipped:1},
    dgsShipmentContext_:()=>({ok:true,status:'shipped',ctx:{country:'US',marketplace:'Amazon'},shipped_at:'2026-12-08',external_shipment_id:'EXT1'}),
    sfoFinalizeWith_:()=>({getContent:()=>JSON.stringify({success:true})}),docReadSnapshot_:()=>({header:{snapshot_id:'SNAP1'}}),
    dgsShipmentManifest_:()=>({ok:true,entries:[entry]}),dgsTemplates_:()=>[],
    dofFolderIo_:()=>({}),dofResolveShipmentFolder_:()=>({ok:true,folder_id:'FOLDER1',destination_bucket:'US'}),dgsShipmentLeafOwnership_:()=>({ok:true}),
    prodRequireSheet_:()=>w.tables.generated_documents,dgsGeneratedFor_:()=>registry,dgsPlanBatch_:()=>({reuse:[],todo:[{entry}]}),
    shipmentTimestamp_:()=> '2026-12-08 18:00:00',dfoDefaultIo_:()=>({}),dgsNewDocId_:()=> 'DOC1',
    dtReadTable_:()=>registry,dgsLeafForeignRows_:()=>false,
    dgsWriteRegistry_:(_,row)=>{assert.equal(w.depth(),1);registry.push(plain(row));},
    dgsUpdateRegistry_:(_,id,patch)=>{assert.equal(w.depth(),1);Object.assign(registry.find(r=>r.document_id===id),patch);return 1;},
    docRenderByClass_:()=>({ok:true}),
    dgsRenderOne_:()=>{
      assert.equal(w.depth(),0);assert(!Array.from(w.props.keys()).some(k=>k.startsWith('KM_SRC_PEND_')));
      const lock=c.LockService.getScriptLock();assert(lock.tryLock(1));w.counts.otherWrite++;lock.releaseLock();
      return {ok:true,file:{file_id:'FILE1',file_name:'CI1',file_url:'https://local.invalid/FILE1'},payload:{source_checksum:'mock'}};
    }
  });
  const r=c.dgsGenerateShipmentDocuments_(w.ss,'S1','test',{});
  assert.equal(r.ok,true);assert.equal(r.generated,1);assert.equal(w.counts.otherWrite,1);assert.equal(w.depth(),0);
  assert.equal(registry[0].file_id,'FILE1');
});
test('changed accepted revision rejects before dispatch, same failed revision cannot silently restart',()=>{
  const w=world();w.install();w.c.handleShipmentConfirmAccept_(w.request());w.tables.shipments.data[1][2]='R2';
  w.c.continueShipmentConfirmJobs();assert.equal(w.counts.dispatch,0);
  assert.equal(w.c.handleShipmentConfirmJobStatus_({request_id:'REQ-000001'}).job.state,'REJECTED_STALE');
});
test('lease/generation fencing refuses stale checkpoints and racing twins dispatch only once',()=>{
  const w=world();w.install();w.c.handleShipmentConfirmAccept_(w.request());const led=w.c.scjLedger_(w.ss);
  const twin=w.tables.shipment_confirm_jobs.data[1].slice();twin[0]='TWIN';twin[2]='REQ-TWIN';w.tables.shipment_confirm_jobs.data.push(twin);
  w.c.continueShipmentConfirmJobs();assert.equal(w.counts.dispatch,1);
  assert.equal(w.objects(w.tables.shipment_confirm_jobs)[1].state,'SUPERSEDED');
  assert.equal(w.c.scjCommit_(led,{job:{job_id:'TWIN'},owner:'old',gen:1},{state:'COMPLETED'}),'FENCED');
});
test('dispatch uncertainty recovers from real dispatched rows without a second physical dispatch',()=>{
  const w=world();w.install();w.c.handleShipmentConfirmAccept_(w.request());const led=w.c.scjLedger_(w.ss);
  const claim=w.c.scjLocked_(()=>w.c.scjClaim_(led,'CRASH',{},w.c.scjEnvironmentId_(),true)).value;
  assert(claim.job);w.tables.shipments.data[1][1]='shipped';w.now.value+=12*60000;
  w.c.continueShipmentConfirmJobs();assert.equal(w.counts.dispatch,0);assert.equal(w.counts.docs,1);
});
test('daily scan defaults 18:00 Taipei, does nothing while disabled or early and runs once per day',()=>{
  const w=world();w.install();assert.equal(w.c.lcmReadConfig_().shipmentConfirmScan.hour,18);
  assert.equal(w.c.runDailyShipmentConfirmScan().reason,'DISABLED');w.config('shipmentConfirmScan');
  w.now.value=Date.parse('2026-12-08T09:59:00Z');assert.equal(w.c.runDailyShipmentConfirmScan().reason,'NOT_DUE');
  assert.equal(w.tables.shipment_confirm_jobs.data.length,1);w.now.value+=60000;
  const ran=w.c.runDailyShipmentConfirmScan();assert.equal(ran.ran,true);assert.equal(ran.run.accepted,1);
  assert.equal(w.c.runDailyShipmentConfirmScan().reason,'ALREADY_RAN');assert.equal(w.counts.dispatch,0);
});
test('scheduler documents wait independently, disabled creates no busy-loop, due timer completes them',()=>{
  const w=world();w.install();w.config('shipmentConfirmScan');w.c.runDailyShipmentConfirmScan();
  w.c.continueShipmentConfirmJobs();assert.equal(w.counts.dispatch,1);assert.equal(w.counts.docs,0);
  const job=w.objects(w.tables.shipment_confirm_jobs)[0];assert.equal(job.state,'DOCUMENTS_PENDING');
  assert.equal(w.c.scjNextWake_(w.c.scjLedger_(w.ss)),null);assert.equal(w.c.runDailyShipmentDocumentGeneration().ran,false);
  w.config('shipmentDocumentGeneration',true,18,30);w.now.value+=15*60000;w.c.runDailyShipmentDocumentGeneration();assert.equal(w.counts.docs,0);
  assert(w.c.scjNextWake_(w.c.scjLedger_(w.ss))>0);w.now.value+=15*60000;w.c.runDailyShipmentDocumentGeneration();assert.equal(w.counts.docs,1);
});
test('schedule updates validate, serialize, preserve unrelated settings, reconcile only own handler and use Taipei',()=>{
  const w=world();w.install();const other=w.c.ScriptApp.newTrigger('runAmazonSnapshotImports').timeBased().after(1).create();
  const invalid=w.c.handleLiveConfirmScheduleUpdate_({payload:{key:'shipmentConfirmScan',config:{enabled:true,frequency:'DAILY',hour:24,minute:0}}});assert.equal(invalid.success,false);
  assert.equal(w.c.handleLiveConfirmScheduleUpdate_({payload:{key:'amazonImport',config:{}}}).success,false);
  const p={payload:{key:'shipmentConfirmScan',config:{enabled:true,frequency:'DAILY',hour:18,minute:0}}};
  assert.equal(w.c.handleLiveConfirmScheduleUpdate_(p).success,true);assert.equal(w.c.handleLiveConfirmScheduleUpdate_(p).success,true);
  assert.equal(w.triggers.filter(t=>t.getHandlerFunction()==='runDailyShipmentConfirmScan').length,1);assert(w.triggers.includes(other));
  assert.equal(w.triggers.find(t=>t.getHandlerFunction()==='runDailyShipmentConfirmScan').descriptor.inTimezone,'Asia/Taipei');
  assert.equal(w.c.lcmReadConfig_().shipmentDocumentGeneration.enabled,false);
  p.payload.config.enabled=false;w.c.handleLiveConfirmScheduleUpdate_(p);assert.deepEqual(w.triggers,[other]);
});
test('failed timer creation leaves old timer/config intact, OFF runtime ignores stale triggers',()=>{
  const w=world();w.install();w.config('shipmentConfirmScan');const old=w.c.ScriptApp.newTrigger('runDailyShipmentConfirmScan').timeBased().after(1).create();
  const before=w.props.get(w.c.LCM_CONFIG_);w.c.ScriptApp.newTrigger=()=>{throw Error('no quota');};
  assert.equal(w.c.handleLiveConfirmScheduleUpdate_({payload:{key:'shipmentConfirmScan',config:{enabled:true,frequency:'DAILY',hour:19,minute:0}}}).success,false);
  assert.equal(w.props.get(w.c.LCM_CONFIG_),before);assert(w.triggers.includes(old));w.props.set(w.c.LCM_ENABLED_,'DISABLED');
  assert.equal(w.c.runDailyShipmentConfirmScan().reason,'DISABLED');assert.equal(w.counts.dispatch,0);
});

function browserWorld(options={}) {
  const storage=new Map(),events=[], db={envId:()=> 'PROD',getClientCapabilities:async()=>options.cap || {success:true,data:{}},
    confirmShipmentAndDispatch:async p=>{events.push('manual');return options.manualResult||{success:true,data:{status:'shipped'}};},
    acceptShipmentConfirm:async p=>{events.push('accept');return options.acceptResult||{success:true,accepted:true,job:{job_id:'J1'},can_leave:true};},
    getShipmentConfirmJob:async p=>{events.push('status');return options.statusResult||{success:true,found:false};}};
  const c=vm.createContext({Promise,Date,window:{KM:{DB:db},crypto:{randomUUID:()=> 'mock-uuid'},KM_PRODUCTION_GUARD_:{isActionAllowed:()=>true}},
    localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>{if(options.storageFails)throw Error('no storage');storage.set(k,v);},removeItem:k=>storage.delete(k)},
    _shNote_:(sid,msg)=>events.push(['note',msg]),_shDispatchHold14_:()=>events.push('release'),_shCloseConfirmModal:()=>events.push('close'),
    _shConfirmSaved_:{},_shLoadAndRender:()=>events.push('refresh'),confirm:()=>false});
  const actualPage=read('site/assets/js/pages/shipping-history.js'),start=actualPage.indexOf('// Appended to the existing Shipment page.');
  assert(start>=0,'actual main page must contain the reviewed async adapter');
  const mirror = !packageRoot && progress ? path.join(runtimeRoot,'assets/specs/candidates/shipment-progress-20261210/frontend/live-confirm-ui.js') : path.join(source,'frontend/live-confirm-ui.js');
  assert.equal(actualPage.slice(start),normal(fs.readFileSync(mirror,'utf8')));
  vm.runInContext(actualPage.slice(start),c);return {c,db,events,storage};
}
test('frontend-first: old capability or installed-but-disabled uses original manual Confirm and never accepts',async()=>{
  for(const cap of [{success:true,data:{}},{success:true,data:{shipmentConfirmAsync:{available:false,reason:'LIVE_CONFIRM_DISABLED'}}}]) {
    const w=browserWorld({cap});await w.c._shLiveDispatch_('S1',{shipment_id:'S1'});assert.deepEqual(w.events,['manual']);assert.equal(w.storage.size,0);
  }
});
test('unproven capability stops before dispatch; proven async uses accept and closes modal',async()=>{
  const bad=browserWorld({cap:{success:false}});assert.equal((await bad.c._shLiveDispatch_('S1',{})).zero_write,true);assert.equal(bad.events.length,0);
  const w=browserWorld({cap:{success:true,data:{shipmentConfirmAsync:{available:true,contract:'SHIP-CONFIRM-ASYNC-V1'}}}});
  const r=await w.c._shLiveDispatch_('S1',{});w.c._shLiveAccepted_('S1',r);assert(w.events.includes('accept'));assert(w.events.includes('close'));assert(!w.events.includes('manual'));
});
test('unknown accept never falls back or resends, including reload; storage failure sends nothing',async()=>{
  const w=browserWorld({acceptResult:{success:false,stage:'network'}});await w.c._shLiveSend_('S1',{});await w.c._shLiveSend_('S1',{});
  assert.deepEqual(w.events,['accept']);assert.equal(w.c._shLiveResume_('S1'),true);await Promise.resolve();assert.equal(w.events.filter(e=>e==='status').length,1);
  const durable=Array.from(w.storage.entries());w.c.SH_LIVE_PENDING_=Object.create(null);assert.equal(w.c._shLiveResume_('S1'),true);assert.deepEqual(Array.from(w.storage.entries()),durable);
  await w.c._shLiveDispatch_('S1',{});assert.equal(w.events.filter(e=>e==='manual').length,0,'backend downgrade cannot turn an unknown accept into manual dispatch');
  const b=browserWorld({storageFails:true});assert.equal((await b.c._shLiveSend_('S1',{})).zero_write,true);assert.equal(b.events.length,0);
});
test('manual legacy network recovery branch remains intact; new pending recovery is separate',()=>{
  const s=read('site/assets/js/pages/shipping-history.js');
  assert(s.includes("if (res && res.stage === 'network') { _shDispatchUnknown_(shipmentId, res, go, cancel, status); return; }"));
  assert(s.includes('if (_shLiveGet_(shipmentId)) { _shCloseConfirmModal(); _shLiveResume_(shipmentId); return; }'));
});

function guardWorld(code,config,policy) {
  const requests=[];
  const window={KM_PRODUCTION_CONFIG_:config,KM:{passwordAccess:{assertWriteAllowed(){}}},fetch:async(input,init)=>{
    requests.push({input,init});return {json:async()=>({success:true,data:{},production_gate:{environment:'KM_PRODUCTION',profile_id:config.profile_id,
      policy_sha256:policy,db_fp:config.db_fp,bound_equals_constant:true,module_stamps_ok:true,flat_v2:true,administration_enabled:false,ai_plan_enabled:false}})};
  }};
  const c=vm.createContext({window,URL,location:{href:'https://local.invalid/'},navigator:{},document:{readyState:'loading',addEventListener(){}},Promise,Object,JSON,Error});vm.runInContext(code,c);return {window,requests};
}
function configFrom(code) { const c=vm.createContext({window:{}});vm.runInContext(code,c);return c.window.KM_PRODUCTION_CONFIG_; }
function poRolloutExceptions(config, override) {
  const policyFile=path.join(runtimeRoot,'assets/specs/active/po-main-release-policy.json');
  const policy=override || (fs.existsSync(policyFile) ? JSON.parse(fs.readFileSync(policyFile,'utf8')) : null);
  if(!policy) return new Set();
  const accepted=require('./fixtures/po-main-live-regression-contract.json');
  assert.equal(policy.release,accepted.release,'Unreviewed PO policy release');
  assert.equal(policy.policy_sha256,config.policy_sha256,'Policy must match current config, not a frozen old hash');
  assert.equal(policy.parent_policy_sha256,manifest.policy_sha256,'PO rollout must retain preceding Live Confirm policy');
  assert.equal(policy.allowed_unchanged,true);assert.equal(policy.reads_unchanged,true);
  assert.deepEqual(policy.new_po_actions_require_updated_backend.slice().sort(),accepted.new_po_actions_require_updated_backend.slice().sort(),
    'PO exceptions must be the exact reviewed action list');
  for(const action of policy.new_po_actions_require_updated_backend) assert(Object.prototype.hasOwnProperty.call(manifest.old_action_decisions,action),action);
  return new Set(policy.new_po_actions_require_updated_backend);
}

test('frontend-first rollout preserves every legacy decision except explicit reviewed PO gates; new actions stay denied',async()=>{
  const config=configFrom(read('site/production-config.js'));
  const next=guardWorld(read('site/production-guard.js'),config,manifest.parent_policy_sha256);
  const poExceptions=poRolloutExceptions(config);
  await next.window.KM_PRODUCTION_GUARD_.ready();
  for(const [action,expected] of Object.entries(manifest.old_action_decisions))assert.equal(next.window.KM_PRODUCTION_GUARD_.isActionAllowed(action),poExceptions.has(action)?false:expected,action);
  for(const action of manifest.actions_added)assert.equal(next.window.KM_PRODUCTION_GUARD_.isActionAllowed(action),false,action);
  for(const action of ['confirmShipmentAndDispatch','updateShipment','updateRequestOrderLineQty','updateShippingPlanLineQty']) {
    if(poExceptions.has(action)) {
      const before=next.requests.length;
      await assert.rejects(next.window.fetch(config.endpoint,{method:'POST',body:JSON.stringify({action})}),/PRODUCTION_PO_BACKEND_UPDATE_REQUIRED/);
      assert.equal(next.requests.length,before,'Old-policy PO write must stop before dispatch: '+action);
      continue;
    }
    await next.window.fetch(config.endpoint,{method:'POST',body:JSON.stringify({action})});
    assert.equal(JSON.parse(next.requests.at(-1).init.body).action,action);
  }
});
test('PO exceptions cannot absorb unrelated Live actions or silently accept another release',()=>{
  const policyFile=path.join(runtimeRoot,'assets/specs/active/po-main-release-policy.json');
  if(!fs.existsSync(policyFile)) return;
  const policy=JSON.parse(fs.readFileSync(policyFile,'utf8')),config=configFrom(read('site/production-config.js'));
  assert.throws(()=>poRolloutExceptions(config,{...policy,new_po_actions_require_updated_backend:policy.new_po_actions_require_updated_backend.concat('updateShipment')}),/exact reviewed action list/);
  assert.throws(()=>poRolloutExceptions(config,{...policy,release:'UNREVIEWED'}),/Unreviewed PO policy release/);
});

test('router retains session and target gates, two-key schedule scope and strict new module stamps',()=>{
  const w=world();vm.runInContext(read('apps-script/01_router.gs'),w.c);
  const body={action:'shipment.confirm.accept',...w.request()};const event={postData:{contents:JSON.stringify(body)}};
  const noAuth=w.c.doPost(event);assert.equal(noAuth.code,'AUTH_MODULE_MISSING');
  w.c.paControl_=()=>null;w.c.paSessionCheck_=()=>({success:false,code:'AUTH_REQUIRED'});assert.equal(w.c.doPost(event).code,'AUTH_REQUIRED');
  assert.equal(w.c.rtrActionGate_('automationSchedule.update',{payload:{key:'amazonImport'}}).code,'PRODUCTION_LIVE_SCHEDULE_SCOPE_REFUSED');
  assert.equal(w.c.rtrActionGate_('automationSchedule.update',{payload:{key:'shipmentConfirmScan'}}),null);
  for(const symbol of ['SCJ_BUILD_VERSION_','LCM_BUILD_','LCM_DISPATCH_HOOK_BUILD_'])assert(w.c.RTR_PRODUCTION_PROFILE_.module_stamps.some(s=>s.symbol===symbol&&!s.optional));
});
test('historical reference hashes are provenance only; regression needs no old candidate source or external worktree',()=>{
  assert.equal(manifest.historical_89_90_r5_r6_r7_identical,true);
  const values=Object.entries(manifest.historical_references).filter(([key])=>/89_api/.test(key)).map(([,v])=>v);
  assert.equal(new Set(values).size,1);assert(values.every(v=>/^[a-f0-9]{64}$/.test(v)));
});
