'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),gs='assets/specs/active/apps-script/',out=path.join(root,'output/stock-automation-live-20261210-v5/GS-UPDATE');
assert(!fs.existsSync(out),'Refuse overwrite');
const read=p=>fs.readFileSync(path.join(root,p),'utf8'),put=(p,s)=>fs.writeFileSync(path.join(root,p),s),sha=s=>crypto.createHash('sha256').update(s).digest('hex');
let router=read(gs+'01_router.gs'),c={};vm.runInNewContext(router,c);
const p=JSON.parse(JSON.stringify(c.RTR_PRODUCTION_PROFILE_)),old=p.policy_sha256,body={...p};delete body.policy_sha256;
const hash=sha(JSON.stringify(body));assert.notEqual(hash,old);assert.equal(old,'0a3428b3c4bf6e1a74ebc5315e95aba7d91a62f6554c48591595b3c11e426161');
// Existing compatibility actions are exactly the prior action set minus the guarded AI job actions.
const guardSource=read('production-guard.js'),frozen=JSON.parse(/var preOrderAiActions = Object.freeze\((\[[^\n]+\])\)/.exec(guardSource)[1]);
assert.deepEqual([...frozen].sort(),p.allowed.filter(a=>!a.startsWith('requestOrderDraft.job.')).sort());
router=router.replace(old,hash);put(gs+'01_router.gs',router);
put('production-config.js',read('production-config.js').replace(old,hash));
const policy=JSON.parse(read('assets/specs/active/po-main-release-policy.json'));assert.equal(policy.policy_sha256,old);policy.policy_sha256=hash;
policy.stock_allocation_release={version:'WAREHOUSE_STOCK_18D_FC_V1',parent_policy_sha256:old,allowed_added:[],reads_added:[],schema_changes:false};
put('assets/specs/active/po-main-release-policy.json',JSON.stringify(policy,null,2)+'\n');
let g=guardSource;const before='p.policy_sha256 !== C.policy_sha256 && p.policy_sha256 !== preOrderAiPolicy';assert(g.includes(before));g=g.replace(before,'p.policy_sha256 !== C.policy_sha256 && p.policy_sha256 !== preStockPolicy && p.policy_sha256 !== preOrderAiPolicy');put('production-guard.js',g);
let html=read('index.html');html=html.replace(/((?:production-config|production-guard)\.js)\?v=[^"'\s]+/g,'$1?v=stock18fc-live-20261210');put('index.html',html);
const fixture=JSON.parse(read('assets/tests/fixtures/shipment-progress-20261210.json'));fixture.release='LIVE-SHIPMENT-PROGRESS-20261210-V5';
for(const name of Object.keys(fixture.normalized_sha256))fixture.normalized_sha256[name]=sha(read(gs+name).replace(/\r\n/g,'\n'));
put('assets/tests/fixtures/shipment-progress-20261210.json',JSON.stringify(fixture,null,2)+'\n');
const files=['01_router.gs','32_shipment_line_allocation_handlers.gs','34_shipment_final_output_handlers.gs','39_document_runtime_service.gs','42_api_v1_recommendation_workspace.gs','43_api_v1_gap_materialization.gs','63_api_v1_system_health.gs','89_api_v1_shipment_confirm_job.gs','90_generated_supply_planning_bundle.gs','94_live_confirm_install_schedule.gs','97_owner_readonly_shipment_automation_report.gs'];
fs.mkdirSync(out,{recursive:true});const hashes={};for(const name of files){const code=read(gs+name).replace(/\r\n/g,'\n');new vm.Script(code);fs.writeFileSync(path.join(out,name),code);hashes[name]=sha(code);}
fs.copyFileSync(path.join(root,'docs/handoffs/STOCK_AUTOMATION_LIVE_V5_20261210.md'),path.join(out,'INSTALL.md'));
fs.writeFileSync(path.join(out,'MANIFEST.json'),JSON.stringify({release:'STOCK-AUTOMATION-LIVE-20261210-V5',policy_sha256:hash,required_updates:files,sha256:hashes,cloud_deployed_by_agent:false,business_jobs_run_by_agent:0,db_schema_changes:false},null,2));
console.log(JSON.stringify({out,policy_sha256:hash,files:files.length}));
