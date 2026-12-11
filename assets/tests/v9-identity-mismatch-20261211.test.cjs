'use strict';
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),vm=require('node:vm'),assert=require('node:assert/strict'),{test}=require('node:test');
const root=path.resolve(__dirname,'../..'),{build,v9,base}=require('../tools/build-v9-identity-hotfix-20261211.cjs');
const read=p=>cp.execFileSync('git',['show',base+':'+p],{cwd:root,encoding:'utf8'}).replace(/\r\n/g,'\n');
const old=read('production-guard.js'),index=read('index.html'),config=read('production-config.js');
const patched=build(old,index);
function world(source,changes){
 const c=vm.createContext({URL,console,navigator:{},document:{readyState:'loading',addEventListener(){},querySelectorAll:()=>[]},location:{href:'https://example.test/'}});
 c.window={};vm.runInContext(config,c);const C=c.window.KM_PRODUCTION_CONFIG_;
 const gate={environment:'KM_PRODUCTION',profile_id:C.profile_id,policy_sha256:v9,db_fp:C.db_fp,bound_equals_constant:true,module_stamps_ok:true,flat_v2:true,administration_enabled:false,ai_plan_enabled:false,order_planning_ai_plan_enabled:true,...changes};
 c.window.fetch=async()=>({json:async()=>({success:true,production_gate:gate})});vm.runInContext(source,c);return c.window.KM_PRODUCTION_GUARD_;
}
test('reproduces V8 frontend / installed V9 GS identity mismatch',async()=>{const g=world(old);await assert.rejects(g.ready(),/PRODUCTION_IDENTITY_MISMATCH/);assert.equal(g.verdict,'PRODUCTION_IDENTITY_MISMATCH');});
test('exact V9 hotfix restores identity using the unchanged existing allowlist',async()=>{const g=world(patched.guard);assert.equal(await g.ready(),true);assert.equal(g.verdict,'VERIFIED');assert.equal(g.isActionAllowed('inventoryReplenishment.workspace.get'),true);assert.equal(g.isActionAllowed('unknown.write'),false);assert.equal(g.isActionAllowed('installTriggers'),false);});
test('wrong DB, unknown hash, unsafe flags and module failures remain blocked',async()=>{
 for(const change of [{db_fp:'WRONG'},{policy_sha256:'f'.repeat(64)},{module_stamps_ok:false},{profile_id:'SANDBOX'},{bound_equals_constant:false},{administration_enabled:true},{ai_plan_enabled:true}])await assert.rejects(world(patched.guard,change).ready(),/PRODUCTION_IDENTITY_MISMATCH/);
});
test('hotfix changes only guard cache version in index; current guard retains exact V9 compatibility',async()=>{
 assert.equal(patched.index.replace('production-guard.js?v=live-v9-identity-20261211','production-guard.js?v=live-v8-20261211'),index);
 assert.equal(await world(fs.readFileSync(path.join(root,'production-guard.js'),'utf8')).ready(),true);
});
