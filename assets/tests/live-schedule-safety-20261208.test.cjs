'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{test}=require('node:test');
const root=path.resolve(__dirname,'../..');
const source=fs.readFileSync(path.resolve(root,process.env.LCM_SAFETY_SOURCE||'assets/specs/active/apps-script/94_live_confirm_install_schedule.gs'),'utf8').replace(/\r\n/g,'\n');
const KEY='KM_LIVE_CONFIRM_SCHEDULE_V1',SECRET='DO_NOT_LOG_PRIVATE_CREDENTIAL_123';
function world(options={}) {
  const props=new Map(),events=[],logs=[],triggers=[];let depth=0,attempted=false,reads=0;
  const initial={version:1,jobs:{shipmentConfirmScan:{enabled:false,frequency:'DAILY',hour:17,minute:45},shipmentDocumentGeneration:{enabled:false,frequency:'DAILY',hour:18,minute:30}}};
  props.set(KEY,JSON.stringify(initial));
  function trigger(name,id) {return {getHandlerFunction:()=>name,getUniqueId:()=>id};}
  const original=trigger('runDailyShipmentConfirmScan','OLD-PRIVATE-ID'),other=trigger('unrelatedHandler','OTHER-PRIVATE-ID');
  triggers.push(original,other);
  const store={getProperty:k=>{
    if(k===KEY){
      if(options.initialReadFail&&!attempted)throw Error(SECRET);
      if(attempted){reads++;if(options.readbackFail)throw Error(SECRET);}
    }
    return props.has(k)?props.get(k):null;
  },setProperty:(k,v)=>{
    events.push(['property',k]);assert.equal(k,KEY,'schedule update must not change activation/binding/other keys');
    attempted=true;
    if(options.setBeforeFail)throw Error(SECRET);
    if(!options.noCommit)props.set(k,options.otherCommit?JSON.stringify({version:1,jobs:{shipmentConfirmScan:{enabled:true,frequency:'DAILY',hour:9,minute:0}}}):v);
    if(options.setAfterFail)throw Error(SECRET);
  }};
  const api={getScriptId:()=> 'RAW_PRIVATE_SCRIPT_ID',getProjectTriggers:()=>{
    if(options.triggerReadFail||(options.postViewFail&&attempted))throw Error(SECRET);
    if(options.badTriggerList)return null;
    return triggers.slice();
  },newTrigger:handler=>{
    events.push(['create-attempt',handler]);const b={};
    for(const n of ['timeBased','inTimezone','everyDays','atHour','nearMinute'])b[n]=()=>b;
    b.create=()=>{
      if(options.createFail)throw Error(SECRET);
      const t=trigger(handler,'NEW-PRIVATE-ID');triggers.push(t);events.push(['create',handler]);return t;
    };return b;
  },deleteTrigger:t=>{
    assert.equal(t.getHandlerFunction(),'runDailyShipmentConfirmScan','never delete another handler');
    events.push(['delete-attempt',t.getUniqueId()]);
    if((options.oldDeleteFail&&t===original)||(options.newDeleteFail&&t!==original))throw Error(SECRET);
    triggers.splice(triggers.indexOf(t),1);events.push(['delete',t.getUniqueId()]);
  }};
  const ss={getId:()=> 'RAW_PRIVATE_DB_ID',getSheetByName:()=>{throw Error('unexpected business-table access');},insertSheet:()=>{throw Error('unexpected business write');}};
  const c=vm.createContext({Date,console:{log:s=>logs.push(s)},ScriptApp:api,PropertiesService:{getScriptProperties:()=>store},
    LockService:{getScriptLock:()=>({tryLock:()=>{events.push(['lock']);if(options.lockThrows)throw Error(SECRET);if(options.lockBusy)return false;assert.equal(depth,0);depth=1;return true;},releaseLock:()=>{assert.equal(depth,1);depth=0;events.push(['unlock']);}})},
    SpreadsheetApp:{getActiveSpreadsheet:()=>ss},scjSha_:s=>'hash-'+s,scjLedger_:()=>{if(options.ledgerReadFail)throw Error(SECRET);return options.noLedger?null:{};},
    scjStr_:v=>String(v??''),scjIso_:()=> '2026-12-08 18:00:00',RTR_PRODUCTION_PROFILE_:{},rtrProductionTargetCheck_:()=>options.wrongTarget?{code:'PRODUCTION_TARGET_MISMATCH'}:null,
    automationScheduleAuthority_:()=>({ok:!options.notAuthorized}),automationEnvelope_:(ok,data,errors)=>({success:ok,data:ok?data:null,errors:errors||[]}),
    handleAutomationScheduleGet_:()=>{
      if(options.legacyViewThrows)throw Error(SECRET);
      if(options.legacyViewFailed)return {success:false,data:null,errors:[{code:'LEGACY_GET_FAILED'}]};
      return {success:true,data:{jobs:[{key:'amazonImport',status:'ENABLED'}],warnings:[{code:'EXISTING_WARNING'}]}};
    }});
  vm.runInContext(source,c);
  props.set(c.LCM_ENABLED_,options.disabled?'DISABLED':'ENABLED');props.set(c.LCM_BINDING_,c.lcmBindingValue_());
  if(options.badBinding)props.set(c.LCM_BINDING_,'WRONG');
  const request={payload:{key:'shipmentConfirmScan',config:{enabled:true,frequency:'DAILY',hour:18,minute:0}}};
  return {c,props,events,logs,triggers,original,other,request,initial,update:()=>c.handleLiveConfirmScheduleUpdate_(request),
    readbacks:()=>reads,depth:()=>depth,config:()=>JSON.parse(props.get(KEY))};
}
function failure(w,code,saved) {
  const r=w.update();assert.equal(r.success,false);assert.equal(r.errors[0].code,code);assert.equal(r.configuration_saved,saved);
  assert.equal(r.errors[0].details.configuration_saved,saved);assert.equal(r.automatic_retry,false);assert.equal(r.retryable,false);
  assert.notEqual(r.zero_write,true);assert.equal(r.business_writes,0);assert(w.triggers.includes(w.other));assert.equal(w.depth(),0);
  assert(!JSON.stringify(r).includes(SECRET));return r;
}
test('source parses; V1 guard stamp preserved, V2 is a separate patch; load is zero-write',()=>{
  new vm.Script(source);const w=world();assert.equal(w.c.LCM_BUILD_,'LIVE-CONFIRM-MAIN-20261208-V1');
  assert.equal(w.c.LCM_SCHEDULE_PATCH_,'LIVE-SCHEDULE-SAFETY-20261208-V2');assert.equal(w.events.length,0);assert.equal(w.logs.length,0);
});
test('successful update reconciles only selected handler and reports configuration saved',()=>{
  const w=world(),r=w.update();assert.equal(r.success,true);assert.equal(r.configuration_saved,true);assert.equal(r.reconciliation_required,false);
  assert.equal(w.config().jobs.shipmentConfirmScan.enabled,true);assert.equal(w.triggers.filter(t=>t.getHandlerFunction()==='runDailyShipmentConfirmScan').length,1);
  assert(w.triggers.includes(w.other));assert(!w.triggers.includes(w.original));assert.equal(w.events.filter(e=>e[0]==='property').length,1);
});
test('property failure BEFORE commit removes only returned new trigger after proving original property remains',()=>{
  const w=world({setBeforeFail:true}),before=w.props.get(KEY),r=failure(w,'LIVE_SCHEDULE_UPDATE_FAILED',false);
  assert.equal(w.props.get(KEY),before);assert.equal(r.trigger_cleanup,'NEW_TRIGGER_REMOVED');assert.deepEqual(w.triggers,[w.original,w.other]);
  assert.equal(w.events.filter(e=>e[0]==='delete').length,1);assert.equal(w.readbacks(),1);
});
test('property failure AFTER commit reports saved and reconciliation required; old timers retained',()=>{
  const w=world({setAfterFail:true}),r=failure(w,'LIVE_SCHEDULE_RECONCILIATION_REQUIRED',true);
  assert.equal(r.reason,'SCHEDULE_CONFIG_WRITE_REPORTED_ERROR');assert.equal(w.config().jobs.shipmentConfirmScan.enabled,true);
  assert(w.triggers.includes(w.original));assert.equal(w.triggers.length,3);assert(!w.events.some(e=>e[0]==='delete'));
});
test('readback failure is unknown even when underlying property committed; keep all timers, never retry',()=>{
  const w=world({readbackFail:true}),r=failure(w,'LIVE_SCHEDULE_OUTCOME_UNKNOWN',null);
  assert.equal(r.reason,'SCHEDULE_CONFIG_READBACK_UNAVAILABLE');assert.equal(w.config().jobs.shipmentConfirmScan.enabled,true);
  assert.equal(w.triggers.length,3);assert.equal(w.readbacks(),1);assert(!w.events.some(e=>e[0]==='delete'));
});
test('different readback is unknown, not a proven unchanged config; no new or old timer cleanup',()=>{
  const w=world({otherCommit:true}),r=failure(w,'LIVE_SCHEDULE_OUTCOME_UNKNOWN',null);
  assert.equal(r.reason,'SCHEDULE_CONFIG_OUTCOME_UNKNOWN');assert.equal(w.triggers.length,3);assert(!w.events.some(e=>e[0]==='delete'));
});
test('silent uncommitted property is a clean proven failure; no second set or create',()=>{
  const w=world({noCommit:true}),r=failure(w,'LIVE_SCHEDULE_UPDATE_FAILED',false);
  assert.equal(r.trigger_cleanup,'NEW_TRIGGER_REMOVED');assert.equal(w.events.filter(e=>e[0]==='property').length,1);
  assert.equal(w.events.filter(e=>e[0]==='create-attempt').length,1);
});
test('new-trigger cleanup failure with proven old config has its own reconciliation code',()=>{
  const w=world({setBeforeFail:true,newDeleteFail:true}),r=failure(w,'LIVE_SCHEDULE_TRIGGER_RECONCILIATION_REQUIRED',false);
  assert.equal(r.reason,'SCHEDULE_NEW_TRIGGER_CLEANUP_FAILED');assert.equal(r.trigger_cleanup,'NEW_TRIGGER_RETAINED');assert.equal(w.triggers.length,3);
});
test('old trigger deletion failure never claims unsaved or zero-write',()=>{
  const w=world({oldDeleteFail:true}),r=failure(w,'LIVE_SCHEDULE_RECONCILIATION_REQUIRED',true);
  assert.equal(r.reason,'SCHEDULE_TRIGGER_CLEANUP_FAILED');assert.equal(w.triggers.length,3);assert(w.triggers.includes(w.original));
});
test('post-commit trigger-view failure returns saved reconciliation, not success or clean failure',()=>{
  const w=world({postViewFail:true}),r=failure(w,'LIVE_SCHEDULE_RECONCILIATION_REQUIRED',true);
  assert.equal(r.reason,'SCHEDULE_VIEW_READBACK_FAILED');assert(!w.triggers.includes(w.original));assert.equal(w.triggers.length,2);
});
test('post-commit legacy view throw/failure also retains truthful saved status',()=>{
  for(const options of [{legacyViewThrows:true},{legacyViewFailed:true}])failure(world(options),'LIVE_SCHEDULE_RECONCILIATION_REQUIRED',true);
});
test('trigger create failure is treated as unproven, without sweeping old/other timers',()=>{
  const w=world({createFail:true}),r=failure(w,'LIVE_SCHEDULE_TRIGGER_RECONCILIATION_REQUIRED',false);
  assert.equal(r.reason,'SCHEDULE_TRIGGER_CREATE_UNPROVEN');assert(!w.events.some(e=>e[0]==='delete'||e[0]==='property'));
});
test('initial property read failure reports CONFIG_READ reason, not lock failure',()=>{
  const w=world({initialReadFail:true}),r=failure(w,'LIVE_SCHEDULE_UPDATE_FAILED',false);
  assert.equal(r.reason,'LIVE_SCHEDULE_CONFIG_UNREADABLE');assert(!w.events.some(e=>e[0]==='create-attempt'));
});
test('invalid config shape is UNKNOWN, never fabricated DISABLED; legacy jobs/warnings preserved',()=>{
  for(const raw of ['{broken',JSON.stringify({version:1,jobs:'bad'}),JSON.stringify({version:1,jobs:{shipmentConfirmScan:null}})]){
    const w=world();w.props.set(KEY,raw);const legacy={success:true,data:{jobs:[{key:'amazonImport',status:'ENABLED'}],warnings:[{code:'KEEP'}]}};
    const r=w.c.lcmAugmentView_(legacy);assert.equal(r.success,true);assert.equal(r.data.jobs[0].key,'amazonImport');assert.equal(r.data.warnings[0].code,'KEEP');
    const owned=r.data.jobs.filter(j=>w.c.lcmJob_(j.key));assert.equal(owned.length,2);
    for(const j of owned){assert.equal(j.status,'UNKNOWN');assert.equal(j.enabled,null);assert.equal(j.available,false);assert.equal(j.hour,null);assert.equal(j.triggerCount,null);}
    assert.equal(r.data.liveSchedule.reason,'LIVE_SCHEDULE_CONFIG_INVALID');assert.equal(w.events.length,0);
  }
});
test('trigger-read failure or malformed list yields two UNKNOWN unavailable cards, not empty',()=>{
  for(const options of [{triggerReadFail:true},{badTriggerList:true}]){
    const w=world(options),r=w.c.lcmAugmentView_({success:true,data:{jobs:[],warnings:[]}});
    assert.equal(r.data.jobs.length,2);assert(r.data.jobs.every(j=>j.status==='UNKNOWN'));assert.equal(r.data.liveSchedule.reason,'LIVE_SCHEDULE_TRIGGER_READ_FAILED');
  }
});
test('augmentation replaces stale own cards, preserves an already failed legacy envelope',()=>{
  const w=world();w.props.set(KEY,'bad');const r=w.c.lcmAugmentView_({success:true,data:{jobs:[{key:'shipmentConfirmScan',status:'DISABLED'},{key:'legacy'}]}});
  assert.equal(r.data.jobs.length,3);assert.equal(r.data.jobs.filter(j=>j.key==='shipmentConfirmScan').length,1);
  const failed={success:false,data:null,errors:[{code:'ORIGINAL'}]};assert.equal(w.c.lcmAugmentView_(failed),failed);
});
test('readOnly logs safe JSON patch/times/actual counts, never raw IDs, bindings, error strings or secrets',()=>{
  const w=world(),r=w.c.kmLiveConfirmReadOnly20261208();assert.equal(w.events.length,0);assert.equal(w.logs.length,1);
  const log=JSON.parse(w.logs[0]);assert.equal(log.schedule_patch,w.c.LCM_SCHEDULE_PATCH_);assert.equal(log.jobs[0].enabled,false);
  assert.equal(log.jobs[0].hour,17);assert.equal(log.jobs[0].minute,45);assert.equal(log.jobs[0].triggerCount,1);
  assert.equal(log.actual_timer_count,1);assert.equal(r.schedule_consistent,false);assert.equal(log.schedule_consistent,false);
  for(const s of [SECRET,'PRIVATE_ID','PRIVATE-ID','KM_LIVE_CONFIRM_BINDING','hash-'])assert(!w.logs[0].includes(s),s);
});
test('readOnly invalid config can still report actual owned timer count; trigger unreadability remains null',()=>{
  const w=world();w.props.set(KEY,'broken');let r=w.c.kmLiveConfirmReadOnly20261208();
  assert.equal(r.ready,false);assert.equal(r.reason,'LIVE_SCHEDULE_CONFIG_INVALID');assert.equal(r.actual_timer_count,1);assert.equal(r.schedule_consistent,null);
  const bad=world({triggerReadFail:true});r=bad.c.kmLiveConfirmReadOnly20261208();assert.equal(r.actual_timer_count,null);
  assert.equal(r.timer_count_reason,'LIVE_SCHEDULE_TRIGGER_READ_FAILED');assert(!bad.logs[0].includes(SECRET));
});
test('readOnly ledger exception is typed and logged without throwing or exposing service error',()=>{
  const w=world({ledgerReadFail:true}),r=w.c.kmLiveConfirmReadOnly20261208();assert.equal(r.ready,false);assert.equal(r.ledger_available,null);
  assert.equal(r.reason,'CONFIRM_JOB_LEDGER_UNREADABLE');assert(!w.logs[0].includes(SECRET));assert.equal(w.events.length,0);
});
test('consistency flags enabled !=1/off !=0 without blocking Save repair',()=>{
  const w=world();let r=w.c.kmLiveConfirmReadOnly20261208();assert.equal(r.schedule_consistent,false);assert.equal(w.c.lcmGate_(),'');
  assert.equal(w.update().success,true);r=w.c.kmLiveConfirmReadOnly20261208();assert.equal(r.schedule_consistent,true);
});
test('scope, invalid time, authority, target, enabled flag and binding guards still refuse before mutations',()=>{
  const cases=[{disabled:true},{badBinding:true},{wrongTarget:true},{notAuthorized:true}];
  for(const options of cases){const w=world(options);assert.equal(w.update().success,false);assert.equal(w.events.length,0);}
  const invalid=world();invalid.request.payload.config.hour=24;assert.equal(invalid.update().success,false);assert.equal(invalid.events.length,0);
  const scope=world();scope.request.payload.key='amazonImport';assert.equal(scope.update().success,false);assert.equal(scope.events.length,0);
});
test('busy/throwing lock causes no property/trigger mutation and no unreleased hold',()=>{
  for(const options of [{lockBusy:true},{lockThrows:true}]){
    const w=world(options),r=w.update();assert.equal(r.success,false);assert.equal(w.depth(),0);assert(w.events.every(e=>e[0]==='lock'));
  }
});
test('guard, install/provision and document schedule policy remain unchanged; document runner has reviewed audit wrapper',()=>{
  const expected={lcmTarget_:'4221860c0877314246ab352c6ab750559b16d35214689fbed1dd1a23c3d5412d',lcmBindingValue_:'63e92826af136e9bf3eaa2554cd0517114648a40c5e2c92187afded8fa3df2b0',lcmGate_:'42b4305c22b4ac9db93b3f63077e5f390867de1a7180b99607b4856b4884c1e1',lcmConfig_:'32a8edd4ce332253ee745ecc623916eb56ead69022153cf6db792ea63254153a',lcmProvision_:'ac70c658b86c9624bc672882ec8fc365e4663bf7d8d7827b58ea9f08dda4f861',lcmSchemaCheck_:'0c2b7df3a433700dd07a979cb0022ce22b4380a382fe7ca5b346895511663fff',kmLiveConfirmPrepare20261208:'204d7843a16bcfabcdf1f6b6c0467f1f0da92ca56ac420e93b3b8274fd35ffe9',kmLiveConfirmInstall20261208:'0ac392d5c3bae41423bf4500dbb3588cf31395e8cd3be43293dcd46b299699f4',lcmDocumentDueInMs_:'afdd7377e66f7596fc3ecec7d757547bd28965c917f2c59151b76219fc5a9de9',runDailyShipmentDocumentGeneration:'0337bbb453fd0842687c2404e10fc3c0c0f6dde5d75fbb10ec327505b6f4b79c',lcmInvalidateDocuments_:'30ec6d2df264ad045008cbb7d8de73c4b63b92e42b4f8c21f1efd76c687f2573'};
  // V2 only changes the runner's scan option and audit; all target/install/schedule functions stay byte-identical.
  expected.runDailyShipmentDocumentGeneration = 'a3df64351b774598b71360bee4ce6bad312e6b4dd6ae803efec6c3cf8f379f80'; // V5 adds the read-only unresolved census to its audit only.
  const w=world();for(const [name,hash] of Object.entries(expected))assert.equal(crypto.createHash('sha256').update(w.c[name].toString()).digest('hex'),hash,name);
  w.c.lcmConfig_=()=>null;assert.equal(w.c.lcmDocumentDueInMs_({source:'MANUAL'}),0);assert.equal(w.c.lcmDocumentDueInMs_({source:'SCHEDULER'}),null);
});
