'use strict';
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict'),test=require('node:test');
const read=p=>fs.readFileSync(p,'utf8'),gs='assets/specs/active/apps-script/';
const router={};vm.runInNewContext(read(gs+'01_router.gs'),router);
const profile=router.RTR_PRODUCTION_PROFILE_,previous='94ae91bcf9074cd7bba7de7bb7e0f8493993b3bba2173efead76ef4cd2bb0a80';
test('router, health, workspace, frontend and release manifest match',()=>{
  const p={...profile};delete p.policy_sha256;
  assert.equal(crypto.createHash('sha256').update(JSON.stringify(p)).digest('hex'),profile.policy_sha256);
  const frontend={window:{}};vm.runInNewContext(read('production-config.js'),frontend);
  assert.equal(frontend.window.KM_PRODUCTION_CONFIG_.policy_sha256,profile.policy_sha256);
  const stamp=/var RECO_WS_BUILD_VERSION_ = "([^"]+)"/.exec(read(gs+'42_api_v1_recommendation_workspace.gs'))[1];
  assert.match(stamp,/-MONTHLY3PL1-PLATFORM3PL1(?:-ONGOINGT21)?(?:-READFIX1)?(?:-STOCKDISPLAY1)?(?:-ONGOINGPERF1)?(?:-GAPPROOF1)?$/);
  assert.equal(profile.module_stamps.find(s=>s.symbol==='RECO_WS_BUILD_VERSION_').expected,stamp);
  const health=JSON.parse(/var SYS_MODULE_BUILD_STAMPS_ = (\[[\s\S]*?\n\]);/.exec(read(gs+'63_api_v1_system_health.gs'))[1]);
  assert.equal(health.find(s=>s.symbol==='RECO_WS_BUILD_VERSION_').expected,stamp);
  assert.equal(JSON.parse(read('assets/specs/active/po-main-release-policy.json')).policy_sha256,profile.policy_sha256);
});
function guard(overrides={}) {
  const window={KM:{passwordAccess:{assertWriteAllowed(){}}}},calls=[];
  const c=vm.createContext({window,URL,location:{href:'https://fixture.invalid/'},navigator:{},document:{readyState:'loading',addEventListener(){},querySelectorAll:()=>[]}});
  vm.runInContext(read('production-config.js'),c);const config=window.KM_PRODUCTION_CONFIG_;
  const gate={environment:'KM_PRODUCTION',profile_id:config.profile_id,policy_sha256:config.policy_sha256,db_fp:config.db_fp,
    bound_equals_constant:true,module_stamps_ok:true,flat_v2:true,administration_enabled:false,ai_plan_enabled:false,order_planning_ai_plan_enabled:true,...overrides};
  window.fetch=async(url,init)=>{calls.push({url,init});return {json:async()=>({success:true,production_gate:gate})};};
  vm.runInContext(read('production-guard.js'),c);return {g:window.KM_PRODUCTION_GUARD_,calls};
}
test('exact prior deployment remains readable but AI waits for matched deployment',async()=>{
  const h=guard({policy_sha256:previous});await h.g.ready();assert.equal(h.g.isActionAllowed('recommendation.workspace.get'),true);
  assert.equal(h.g.isActionAllowed('orderPlanningGap.job.start'),true);assert.equal(h.g.isActionAllowed('requestOrderDraft.job.start'),false);
});
test('new matched deployment permits scoped AI plan',async()=>{const h=guard();await h.g.ready();assert.equal(h.g.isActionAllowed('requestOrderDraft.job.start'),true);});
test('unknown policy or failed target/module identity stays refused',async()=>{
  for(const change of [{policy_sha256:previous+'x'},{policy_sha256:previous,module_stamps_ok:false},{bound_equals_constant:false},{db_fp:'wrong'}]) {
    const h=guard(change);await assert.rejects(h.g.ready(),/PRODUCTION_IDENTITY_MISMATCH/);assert.equal(h.calls.length,1);
  }
});
