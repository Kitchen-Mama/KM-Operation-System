'use strict';
const test=require('node:test'), assert=require('node:assert/strict'), vm=require('node:vm'), cp=require('node:child_process');
const H=require('./po-main-core-helpers.cjs');
function profile(source) { const c=vm.createContext({});vm.runInContext(source,c);return H.plain(c.RTR_PRODUCTION_PROFILE_); }
const current=profile(H.read('assets/specs/active/apps-script/01_router.gs'));
const previous=profile(cp.execFileSync('git',['show','7b74abb2ee83acf32836759dc32f5b72fc1749db:assets/specs/active/apps-script/01_router.gs'],{encoding:'utf8'}));
function guard(policy=current, authorized=true) {
  const sent=[];
  const w={KM:{passwordAccess:{assertWriteAllowed(){if(!authorized)throw Error('AUTH_REQUIRED');}}},fetch:async (url,init)=>{
    sent.push({url,init});return {json:async()=>url.includes('getClientCapabilities')?{success:true,production_gate:{...policy,bound_equals_constant:true,module_stamps_ok:true,flat_v2:true}}:{success:true}};
  }};
  vm.runInNewContext(H.read('production-config.js'),{window:w});
  vm.runInNewContext(H.read('production-guard.js'),{window:w,document:{readyState:'loading',addEventListener(){},querySelectorAll:()=>[]},location:{href:'https://example.invalid'},URL,navigator:{},MutationObserver:class{}});
  return {w,sent};
}
const payload={action:'adjustFactoryInventory',warehouse_id:'FACTORY',sku:'S',new_available:0,note:'synthetic',reference_id:'TEST'};
test('only the explicitly authorized action is opened, with a matching policy hash and unchanged module requirements',()=>{
  assert.deepEqual(current.allowed.filter(x=>!previous.allowed.includes(x)),['adjustFactoryInventory']);
  assert.deepEqual(current.blocked,previous.blocked.filter(x=>x!=='adjustFactoryInventory'));
  assert.deepEqual(current.reads,previous.reads);
  assert.deepEqual(current.module_stamps,previous.module_stamps.map(m=>m.symbol==='RECO_WS_BUILD_VERSION_'?{...m,expected:m.expected+'-SITEDISPLAY1-INVREV1-NETDISPLAY1'}:m.symbol==='SP_BUILD_VERSION_'?{...m,expected:m.expected+'-FR1'}:m.symbol==='SYS_BUILD_VERSION_'?{...m,expected:m.expected+'-INVREV1-NETDISPLAY1'}:m.symbol==='RTR_BUILD_VERSION_'?{...m,expected:m.expected+'-INVREV1'}:m));
  const p={...current};delete p.policy_sha256;assert.equal(current.policy_sha256,H.sha(JSON.stringify(p)));
  const {w}=guard();assert.equal(w.KM_PRODUCTION_CONFIG_.policy_sha256,current.policy_sha256);
});
test('new policy allows the existing handler only after authentication and identity checks',async()=>{
  const g=guard();await g.w.fetch(current.endpoint,{method:'POST',body:JSON.stringify(payload)});assert.equal(g.sent.length,2);
  const denied=guard(current,false);await assert.rejects(denied.w.fetch(current.endpoint,{method:'POST',body:JSON.stringify(payload)}),/AUTH_REQUIRED/);assert.equal(denied.sent.length,0);
});
test('old, unknown, wrong-target and partial deployments cannot dispatch an adjustment',async()=>{
  for(const policy of [previous,{...current,policy_sha256:'unknown'},{...current,db_fp:'wrong'}]) {
    const g=guard(policy);await assert.rejects(g.w.fetch(current.endpoint,{method:'POST',body:JSON.stringify(payload)}),/IDENTITY_MISMATCH|BACKEND_UPDATE_REQUIRED/);assert.equal(g.sent.length,1);
  }
});
