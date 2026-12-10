'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),gs='assets/specs/active/apps-script/',out=path.join(root,'output/po-stock-automation-live-20261210-v6/GS-UPDATE');
assert(!fs.existsSync(out),'Refuse overwrite');
const read=p=>fs.readFileSync(path.join(root,p),'utf8').replace(/\r\n/g,'\n'),sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const c={};vm.runInNewContext(read(gs+'01_router.gs'),c);const policy={...c.RTR_PRODUCTION_PROFILE_};delete policy.policy_sha256;
assert.equal(sha(JSON.stringify(policy)),c.RTR_PRODUCTION_PROFILE_.policy_sha256);
assert(read('production-config.js').includes(c.RTR_PRODUCTION_PROFILE_.policy_sha256));
const files=['01_router.gs','13_procurement_handlers.gs','32_shipment_line_allocation_handlers.gs','34_shipment_final_output_handlers.gs','39_document_runtime_service.gs','42_api_v1_recommendation_workspace.gs','43_api_v1_gap_materialization.gs','63_api_v1_system_health.gs','89_api_v1_shipment_confirm_job.gs','90_generated_supply_planning_bundle.gs','94_live_confirm_install_schedule.gs','97_owner_readonly_shipment_automation_report.gs'];
fs.mkdirSync(out,{recursive:true});const hashes={};
for(const n of files){const code=read(gs+n);new vm.Script(code);fs.writeFileSync(path.join(out,n),code);hashes[n]=sha(code);}
fs.copyFileSync(path.join(root,'docs/handoffs/PO_UNIT_LOCK_LIVE_V6_20261210.md'),path.join(out,'INSTALL.md'));
fs.writeFileSync(path.join(out,'MANIFEST.json'),JSON.stringify({release:'PO-STOCK-AUTOMATION-LIVE-20261210-V6',supersedes:'STOCK-AUTOMATION-LIVE-20261210-V5',policy_sha256:c.RTR_PRODUCTION_PROFILE_.policy_sha256,required_updates:files,sha256:hashes,cloud_deployed_by_agent:false,business_jobs_run_by_agent:0,db_schema_changes:false},null,2));
const f=path.join(root,'assets/tests/fixtures/shipment-progress-20261210.json'),fixture=JSON.parse(fs.readFileSync(f,'utf8'));
for(const n of ['13_procurement_handlers.gs','39_document_runtime_service.gs'])fixture.normalized_sha256[n]=hashes[n];
fs.writeFileSync(f,JSON.stringify(fixture,null,2)+'\n');
console.log(JSON.stringify({out,files:files.length,business_writes:0,policy_unchanged:true}));
