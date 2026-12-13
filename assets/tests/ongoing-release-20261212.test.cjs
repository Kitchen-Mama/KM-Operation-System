'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),crypto=require('node:crypto');
const {read,loadBundle,loadGs,builder}=require('./po-main-core-helpers.cjs');
const gs='assets/specs/active/apps-script/',parent='76a6acef00b154134b8c959db492b86231a7bfa6f9332020b054ecd75b7673a1';
test('PO, recommendation, gap worker, generated bundle and frontend policy are one matched release',()=>{
 const r={};vm.runInNewContext(read(gs+'01_router.gs'),r);const p={...r.RTR_PRODUCTION_PROFILE_};delete p.policy_sha256;
 assert.equal(crypto.createHash('sha256').update(JSON.stringify(p)).digest('hex'),r.RTR_PRODUCTION_PROFILE_.policy_sha256);
 const health=JSON.parse(/var SYS_MODULE_BUILD_STAMPS_ = (\[[\s\S]*?\n\]);/.exec(read(gs+'63_api_v1_system_health.gs'))[1]);
 for(const [file,symbol]of [['13_procurement_handlers.gs','PROC_BUILD_VERSION_'],['42_api_v1_recommendation_workspace.gs','RECO_WS_BUILD_VERSION_'],['43_api_v1_gap_materialization.gs','GAP_MAT_BUILD_VERSION_'],['46_api_v1_gap_materialization_job.gs','GAP_JOB_BUILD_VERSION_']]){
  const stamp=new RegExp('var '+symbol+' = ["\x27]([^"\x27]+)["\x27]').exec(read(gs+file))[1];assert.match(stamp,/-ONGOINGT21(?:-READFIX1)?(?:-STOCKDISPLAY1)?(?:-ONGOINGPERF1)?(?:-GAPPROOF1)?(?:-READYFCZERO1)?(?:-CONDVIEWIDX1)?$/);
  assert.equal(p.module_stamps.find(s=>s.symbol===symbol).expected,stamp);assert.equal(health.find(s=>s.symbol===symbol).expected,stamp);
 }
 const bundle=builder().buildBundleFromDisk(require('node:path').resolve(__dirname,'../js/core'));
 assert.equal(loadBundle().KM_BUNDLE_CONTENT_HASH_,bundle.hash);
 assert.equal(p.module_stamps.find(s=>s.symbol==='KM_BUNDLE_CONTENT_HASH_').expected,bundle.hash);
 const frontend={window:{}};vm.runInNewContext(read('production-config.js'),frontend);assert.equal(frontend.window.KM_PRODUCTION_CONFIG_.policy_sha256,r.RTR_PRODUCTION_PROFILE_.policy_sha256);
 assert.equal(JSON.parse(read('assets/specs/active/po-main-release-policy.json')).ongoing_company_release.parent_policy_sha256,parent);
});
function guard(overrides={}){
 const window={KM:{passwordAccess:{assertWriteAllowed(){}}}},ctx=vm.createContext({window,URL,location:{href:'https://fixture.invalid/'},navigator:{},document:{readyState:'loading',addEventListener(){},querySelectorAll:()=>[]}});
 vm.runInContext(read('production-config.js'),ctx);const c=window.KM_PRODUCTION_CONFIG_;
 const gate={environment:'KM_PRODUCTION',profile_id:c.profile_id,policy_sha256:c.policy_sha256,db_fp:c.db_fp,bound_equals_constant:true,module_stamps_ok:true,flat_v2:true,administration_enabled:false,ai_plan_enabled:false,order_planning_ai_plan_enabled:true,...overrides};
 window.fetch=async()=>({json:async()=>({success:true,production_gate:gate})});vm.runInContext(read('production-guard.js'),ctx);return window.KM_PRODUCTION_GUARD_;
}
test('exact parent may read but AI requires the matched new deployment',async()=>{
 const old=guard({policy_sha256:parent});await old.ready();assert.equal(old.isActionAllowed('recommendation.workspace.get'),true);assert.equal(old.isActionAllowed('requestOrderDraft.job.start'),false);
 const current=guard();await current.ready();assert.equal(current.isActionAllowed('requestOrderDraft.job.start'),true);
 for(const delta of [{policy_sha256:parent+'x'},{module_stamps_ok:false},{bound_equals_constant:false},{db_fp:'wrong'}])await assert.rejects(guard(delta).ready(),/PRODUCTION_IDENTITY_MISMATCH/);
});
test('pre-upgrade DONE is incompatible; only a new-rule DONE can pass checked readiness',()=>{
 const c=loadGs(loadGs(loadBundle(),'46_api_v1_gap_materialization_job'),'47_api_v1_recommendation_generation');let state={status:'DONE',runId:'OLD',calculationMonth:'2026-12'};
 const env={props:{get:()=>JSON.stringify(state)}};
 c.gapJobDefaultEnv_=()=>env;
 assert.equal(c.gapJobReadStateChecked_(env,'ORDER_PLANNING').read,'INCOMPATIBLE');
 assert.equal(c.recGenReadGapReadiness_('ORDER_PLANNING').ready,false);
 state={...state,planningRuleVersion:'ONGOING_COMPANY_T2_V1'};assert.equal(c.gapJobReadStateChecked_(env,'ORDER_PLANNING').read,'INCOMPATIBLE');
 state.platformStockPolicyVersion='KM_WALMART_ZERO_PLATFORM_V1';assert.equal(c.gapJobReadStateChecked_(env,'ORDER_PLANNING').read,'INCOMPATIBLE');
 state.currentMonthForecastPolicyVersion='READY_MISSING_ZERO_V1';assert.equal(c.gapJobReadStateChecked_(env,'ORDER_PLANNING').read,'OK');
 assert.equal(c.recGenReadGapReadiness_('ORDER_PLANNING').ready,true);
 assert.equal(c.gapJobNewState_('ORDER_PLANNING','NEW',{},1,'',0).planningRuleVersion,'ONGOING_COMPANY_T2_V1');
});
test('old running partition cannot continue under the new quantity policy',()=>{
 const c=loadGs(loadBundle(),'46_api_v1_gap_materialization_job');let io;
 c.gapMaterializationDefaultIo_=()=>io={};c.gapOpReadSupplyPoolFacts_=()=>({});
 c.gapOpMapFromLines_=()=>({});
 c.gapProcessOrderPlanningScopeSlice_=()=>({fingerprint:io.expectedOngoingFingerprint});
 assert.throws(()=>c.gapJobProcessSlice_('ORDER_PLANNING',[],{},null,{factoryContention:{}}),/ONGOING_JOB_RESTART_REQUIRED/);
 assert.equal(c.gapJobProcessSlice_('ORDER_PLANNING',[],{},null,{factoryContention:{ongoingInputFingerprint:'SYNTHETIC',platformStockPolicyVersion:'KM_WALMART_ZERO_PLATFORM_V1'}}).fingerprint,'SYNTHETIC');
});
