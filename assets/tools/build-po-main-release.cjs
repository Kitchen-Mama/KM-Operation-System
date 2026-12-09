'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),vm=require('node:vm');
const root=path.resolve(__dirname,'../..'),out=path.join(root,'output/po-main-release-20261209/GS-UPDATE');
const gs=path.join(root,'assets/specs/active/apps-script');
const added=['68_request_generation_lifecycle.gs','95_po_main_install.gs'];
const changed=['01_router.gs','13_procurement_handlers.gs','15_request_allocation_handlers.gs','24_recommendation_orchestrator.gs',
  '42_api_v1_recommendation_workspace.gs','43_api_v1_gap_materialization.gs','46_api_v1_gap_materialization_job.gs','47_api_v1_recommendation_generation.gs',
  '51_api_v1_request_order_workspace.gs','63_api_v1_system_health.gs','66_api_v1_request_order_send.gs','90_generated_supply_planning_bundle.gs'];
const reference=['02_core_sheet_db.gs','29_production_safety_adapter.gs','89_api_v1_shipment_confirm_job.gs','94_live_confirm_install_schedule.gs'];
const hashes={};
for(const [folder,names] of [['01-ADD-NEW',added],['02-REPLACE-EXISTING',changed],['03-REFERENCE-ONLY',reference]]){
  for(const name of names){
    const content=fs.readFileSync(path.join(gs,name));new vm.Script(content.toString(),{filename:name});
    const rel=folder+'/'+name,dest=path.join(out,rel);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,content);
    hashes[rel]=crypto.createHash('sha256').update(content).digest('hex');
  }
}
const policy=JSON.parse(fs.readFileSync(path.join(root,'assets/specs/active/po-main-release-policy.json'),'utf8'));
fs.writeFileSync(path.join(out,'MANIFEST.json'),JSON.stringify({release:policy.release,policy_sha256:policy.policy_sha256,
  new_files:added,replace_files:changed,reference_only:reference,live_deployed_by_agent:false,
  business_writes_executed:false,files_sha256:hashes},null,2)+'\n');
fs.copyFileSync(path.join(root,'assets/specs/active/PO-MAIN-20261209-INSTALL.md'),path.join(out,'INSTALL.md'));
console.log(JSON.stringify({directory:out,new_files:added,replace_files:changed,files:Object.keys(hashes).length},null,2));
