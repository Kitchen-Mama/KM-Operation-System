'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),cp=require('node:child_process');
const H=require('./po-main-core-helpers.cjs');
const prior='c2eaf726c396630b0adb7f95382553164bd642be432d3b2f7ec9cf486a6a5db8';
const until=Date.parse('2026-12-16T04:32:14Z');
function profile(s){const c={};vm.runInNewContext(s,c);return H.plain(c.RTR_PRODUCTION_PROFILE_);}
const current=profile(H.read('assets/specs/active/apps-script/01_router.gs'));
const next=current.policy_sha256;
function guard(overrides={},now=until-1000,configPolicy=next){
 const sent=[],p={...current,bound_equals_constant:true,module_stamps_ok:true,flat_v2:true,...overrides};
 const w={KM:{passwordAccess:{assertWriteAllowed(){}}},fetch:async(url,init)=>{sent.push({url,init});return{json:async()=>({success:true,production_gate:p})};}};
 vm.runInNewContext(H.read('production-config.js'),{window:w});w.KM_PRODUCTION_CONFIG_={...w.KM_PRODUCTION_CONFIG_,policy_sha256:configPolicy};
 class Clock extends Date{static now(){return now;}}
 vm.runInNewContext(H.read('production-guard.js'),{window:w,Date:Clock,document:{readyState:'loading',addEventListener(){},querySelectorAll:()=>[]},location:{href:'https://example.invalid'},URL,navigator:{},MutationObserver:class{}});
 return {w,sent,ready:()=>w.KM_PRODUCTION_GUARD_.ready()};
}
test('new hash, computed source profile and frontend config agree',()=>{const p={...current};delete p.policy_sha256;assert.equal(H.sha(JSON.stringify(p)),next);assert.equal(current.policy_sha256,next);assert.equal(guard().w.KM_PRODUCTION_CONFIG_.policy_sha256,next);});
test('only Shipping module pin changes from the prior release; permissions and security flags are identical',()=>{
 const old=profile(cp.execFileSync('git',['show','7e815432798c0a9394f35e7fd330bf06252d5a04:assets/specs/active/apps-script/01_router.gs'],{encoding:'utf8'}));
 const france=profile(cp.execFileSync('git',['show','c3d604a6fbe497e63da13d3543ffa4b07002730b:assets/specs/active/apps-script/01_router.gs'],{encoding:'utf8'}));
 const normalized={...france,policy_sha256:old.policy_sha256,module_stamps:france.module_stamps.map(x=>x.symbol==='SP_BUILD_VERSION_'?{...x,expected:x.expected.replace(/-FR1$/,'')}:x)};
 assert.deepEqual(normalized,old);
});
test('exact new policy is verified before and after the manual window',async()=>{for(const t of [until-1,until+1]){const g=guard({},t);await g.ready();assert.equal(g.w.KM_PRODUCTION_GUARD_.identity.policy_sha256,next);}});
test('verified deployment retires the exact prior policy without granting any write permissions',async()=>{const g=guard({policy_sha256:prior});await assert.rejects(g.ready(),/IDENTITY_MISMATCH/);assert.equal(g.w.KM_PRODUCTION_GUARD_.identity,null);assert.equal(g.w.KM_PRODUCTION_GUARD_.isActionAllowed('adjustFactoryInventory'),false);assert.equal(g.w.KM_PRODUCTION_GUARD_.isActionAllowed('requestOrderDraft.job.start'),false);});
test('prior policy is refused on either side of the retired rollout window',async()=>{for(const g of [guard({policy_sha256:prior},until-1),guard({policy_sha256:prior},until),guard({policy_sha256:prior},until-1,'unrelated')])await assert.rejects(g.ready(),/IDENTITY_MISMATCH/);});
test('current policy still refuses wrong target, profile, module or security flags',async()=>{
 for(const change of [{db_fp:'wrong'},{profile_id:'wrong'},{environment:'wrong'},{bound_equals_constant:false},{module_stamps_ok:false},{flat_v2:false},{administration_enabled:true},{ai_plan_enabled:true}]){
 const g=guard(change);await assert.rejects(g.ready(),/IDENTITY_MISMATCH/);assert.equal(g.sent.length,1);
 }
});
test('unrecognized policy never gets the temporary exception',async()=>{await assert.rejects(guard({policy_sha256:'unknown'}).ready(),/IDENTITY_MISMATCH/);});
