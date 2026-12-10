'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=process.env.PO_RELEASE_ROOT||path.resolve(__dirname,'../..');
const source=fs.readFileSync(path.join(root,'production-guard.js'),'utf8');
const configSource=fs.readFileSync(path.join(root,'production-config.js'),'utf8');
const policy=JSON.parse(fs.readFileSync(path.join(root,'assets/specs/active/po-main-release-policy.json'),'utf8'));
test('every PO release GS dependency is mandatory and pinned to its actual loaded version',()=>{
  const gs='assets/specs/active/apps-script/';
  const read=name=>fs.readFileSync(path.join(root,gs,name),'utf8');
  const profile=JSON.parse(/var RTR_PRODUCTION_PROFILE_ = (\{[\s\S]*?\n\});/.exec(read('01_router.gs'))[1]);
  const health=JSON.parse(/var SYS_MODULE_BUILD_STAMPS_ = (\[[\s\S]*?\n\]);/.exec(read('63_api_v1_system_health.gs'))[1]);
  const dependencies={'01_router.gs':'RTR_BUILD_VERSION_','13_procurement_handlers.gs':'PROC_BUILD_VERSION_',
    '15_request_allocation_handlers.gs':'RAEE_BUILD_VERSION_','24_recommendation_orchestrator.gs':'RPO_BUILD_VERSION_',
    '42_api_v1_recommendation_workspace.gs':'RECO_WS_BUILD_VERSION_','46_api_v1_gap_materialization_job.gs':'GAP_JOB_BUILD_VERSION_',
    '47_api_v1_recommendation_generation.gs':'RECGEN_BUILD_VERSION_','51_api_v1_request_order_workspace.gs':'RO_WS_BUILD_VERSION_',
    '63_api_v1_system_health.gs':'SYS_BUILD_VERSION_','66_api_v1_request_order_send.gs':'ROS_BUILD_VERSION_',
    '68_request_generation_lifecycle.gs':'RA10_BUILD_VERSION_','90_generated_supply_planning_bundle.gs':'KM_BUNDLE_CONTENT_HASH_',
    '95_po_main_install.gs':'PO_MAIN_INSTALL_BUILD_'};
  for(const [file,symbol] of Object.entries(dependencies)){
    const expected=new RegExp('var\\s+'+symbol+'\\s*=\\s*[\x27"]([^\x27"]+)[\x27"]').exec(read(file))[1];
    const pin=profile.module_stamps.find(p=>p.symbol===symbol);assert(pin,symbol);assert.equal(pin.optional,false);assert.equal(pin.expected,expected);
    assert.equal(health.find(p=>p.symbol===symbol).expected,expected);
  }
  assert.equal(profile.policy_sha256,policy.policy_sha256);
});
function host(kind='new',overrides={},capabilities){
  const calls=[],window={KM:{passwordAccess:{assertWriteAllowed(){}}}};
  const c=vm.createContext({window,URL,location:{href:'https://example.test/'},navigator:{},document:{readyState:'loading',addEventListener(){}}});vm.runInContext(configSource,c);
  const C=window.KM_PRODUCTION_CONFIG_;
  const gate={environment:'KM_PRODUCTION',profile_id:C.profile_id,policy_sha256:kind==='old'?policy.parent_policy_sha256:C.policy_sha256,
    db_fp:C.db_fp,bound_equals_constant:true,module_stamps_ok:true,flat_v2:true,administration_enabled:false,ai_plan_enabled:false,...overrides};
  window.fetch=async(url,init)=>{calls.push({url,init});return {json:async()=>String(url).includes('?action=getClientCapabilities')?(capabilities||{success:true,production_gate:gate}):{success:true}};};
  vm.runInContext(source,c);
  const post=(action,body={})=>window.fetch(C.endpoint,{method:'POST',body:JSON.stringify({action,...body})});
  return {window,C,calls,post};
}
test('old deployed policy stays readable but new PO writes stop before dispatch',async()=>{
  const h=host('old');await h.window.KM_PRODUCTION_GUARD_.ready();
  assert.equal(h.window.KM_PRODUCTION_GUARD_.isActionAllowed('getTable'),true);
  await assert.rejects(h.post('createPurchaseOrderFromRequest',{request_order_id:'R'}),/PRODUCTION_PO_BACKEND_UPDATE_REQUIRED/);
  assert.equal(h.calls.length,1);
});
test('previously deployed Live Confirm remains allowed during PO backend rollout',async()=>{
  const h=host('old');await h.post('shipment.confirm.accept',{shipment_id:'S',request_id:'R'});
  assert.equal(h.calls.length,2);
});
test('new complete deployment admits existing PO actions without changing access scope',async()=>{
  const h=host();await h.post('createPurchaseOrderFromRequest',{request_order_id:'R'});assert.equal(h.calls.length,2);
  assert.equal(policy.allowed_unchanged,true);assert.equal(policy.reads_unchanged,true);
  await assert.rejects(h.post('unknown.po.action'),/PRODUCTION_ACTION_NOT_ENABLED/);assert.equal(h.calls.length,2);
});
for(const overrides of [{module_stamps_ok:false},{bound_equals_constant:false},{db_fp:'wrong'},{flat_v2:false}])test('identity safeguards remain fail closed '+JSON.stringify(overrides),async()=>{
  const h=host('new',overrides);await assert.rejects(h.post('createPurchaseOrderFromRequest',{request_order_id:'R'}),/PRODUCTION_IDENTITY_MISMATCH/);assert.equal(h.calls.length,1);
});

test('actual guard and transport retain module names without dispatching or retrying business requests',async()=>{
  const transport=require('../js/api/km-transport.js');
  const h=host('new',{}, {success:false,code:'PRODUCTION_MODULE_MISMATCH',modules:['KM_BUNDLE_CONTENT_HASH_','RA10_BUILD_VERSION_','<script>','https://private.invalid/']});
  const t=transport.create({baseUrl:h.C.endpoint,fetch:h.window.fetch,sleep:async()=>{throw Error('must not retry');}});
  const r=await t.request({action:'getTable',body:{table:'request_orders'},kind:'read',maxRetries:2});
  assert.equal(r.code,'PRODUCTION_MODULE_MISMATCH');assert.equal(r.details.zero_write,true);assert.equal(r.details.retryable,false);
  assert.deepEqual(Array.from(r.details.modules),['KM_BUNDLE_CONTENT_HASH_','RA10_BUILD_VERSION_']);
  assert.match(r.message,/RA10_BUILD_VERSION_/);assert.doesNotMatch(r.message,/<script>|private.invalid|could not reach/);
  assert.equal(h.calls.length,1);assert.equal(h.window.KM_PRODUCTION_GUARD_.identity,null);
});

test('message-only lookalike remains a network error, never a trusted module refusal',async()=>{
  const transport=require('../js/api/km-transport.js');
  const t=transport.create({baseUrl:'https://script.google.com/macros/s/'+'A'.repeat(40)+'/exec',fetch:async()=>{throw Error('PRODUCTION_MODULE_MISMATCH');}});
  const r=await t.request({action:'getTable',kind:'write'});assert.equal(r.code,'HTTP_TRANSPORT_ERROR');assert.equal(r.details.zero_write,false);
});

test('owner module audit is read-only and explicitly distinguishes editor source from deployment',()=>{
  const c=vm.createContext({RTR_PRODUCTION_PROFILE_:{module_stamps:[{symbol:'OLD',expected:'NEW'},{symbol:'ABSENT',expected:'X'},{symbol:'OPT',expected:'Y',optional:true}]},
    SYS_MODULE_BUILD_STAMPS_:[{symbol:'OLD',file:'68_request_generation_lifecycle.gs'}],sysGlobalValue_:name=>name==='OLD'?'OLD':undefined,console:{log(){}}});
  vm.runInContext(fs.readFileSync(path.join(root,'assets/specs/active/apps-script/96_owner_readonly_module_report.gs'),'utf8'),c);
  const r=c.kmReadOnlyModuleReport20261210();assert.equal(r.business_writes,0);assert.equal(r.scope,'EDITOR_HEAD_SOURCE_NOT_DEPLOYMENT');
  assert.equal(r.mismatches.length,2);assert.equal(r.mismatches[0].file,'68_request_generation_lifecycle.gs');assert.equal(r.modules[2].matches,true);
});
