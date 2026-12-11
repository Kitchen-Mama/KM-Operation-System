'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),{test}=require('node:test');
const read=p=>fs.readFileSync(p,'utf8'),parent='138c7528f8f8d44b079ab9139b28670c74f697373a3f0dc524d579aef57cd779';
function world(hash,changes={}){
 const c=vm.createContext({URL,console,navigator:{},document:{readyState:'loading',addEventListener(){},querySelectorAll:()=>[]},location:{href:'https://example.test/'},window:{}});
 vm.runInContext(read('production-config.js'),c);const C=c.window.KM_PRODUCTION_CONFIG_;
 c.window.fetch=async()=>({json:async()=>({success:true,production_gate:{environment:'KM_PRODUCTION',profile_id:C.profile_id,policy_sha256:hash||C.policy_sha256,db_fp:C.db_fp,bound_equals_constant:true,module_stamps_ok:true,flat_v2:true,administration_enabled:false,ai_plan_enabled:false,order_planning_ai_plan_enabled:true,...changes}})});
 vm.runInContext(read('production-guard.js'),c);return c.window.KM_PRODUCTION_GUARD_;
}
test('exact installed V10 and new candidate are readable without relaxing DB or unsafe flags',async()=>{
 for(const hash of [parent,null]){const g=world(hash);assert.equal(await g.ready(),true);assert(g.isActionAllowed('inventoryReplenishment.workspace.get'));assert(g.isActionAllowed('campaign.builder.get'));assert(!g.isActionAllowed('unknown.write'));assert(!g.isActionAllowed('installTriggers'));}
 for(const change of [{db_fp:'WRONG'},{policy_sha256:'f'.repeat(64)},{module_stamps_ok:false},{bound_equals_constant:false},{administration_enabled:true},{ai_plan_enabled:true}])await assert.rejects(world(parent,change).ready(),/PRODUCTION_IDENTITY_MISMATCH/);
});
test('published GS bundle accepts Promotion and retains every existing type',()=>{
 const core=require('../js/core/campaign-builder.js'),c={};vm.runInNewContext(read('assets/specs/active/apps-script/90_generated_supply_planning_bundle.gs'),c);
 assert.deepEqual(Array.from(c.KMCB.TYPES),Array.from(core.TYPES));assert(c.KMCB.TYPES.includes('Promotion'));
});
