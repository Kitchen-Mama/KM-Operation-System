'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8').replace(/\r\n/g,'\n');
const page=read('assets/js/pages/shipping-history.js'), marker='// Appended to the existing Shipment page. Reuses its Save, allocation and route-refusal flow.';
const start=page.indexOf(marker);if(start<0)throw Error('Confirm adapter missing');
const ui='assets/specs/candidates/shipment-progress-20261210/frontend/live-confirm-ui.js';
fs.mkdirSync(path.dirname(path.join(root,ui)),{recursive:true});fs.writeFileSync(path.join(root,ui),page.slice(start));
const files=['39_document_runtime_service.gs','89_api_v1_shipment_confirm_job.gs','94_live_confirm_install_schedule.gs'];
const hashes=Object.fromEntries(files.map(f=>[f,crypto.createHash('sha256').update(read('assets/specs/active/apps-script/'+f)).digest('hex')]));
fs.writeFileSync(path.join(root,'assets/tests/fixtures/shipment-progress-20261210.json'),JSON.stringify({release:'LIVE-SHIPMENT-PROGRESS-20261210-V2',baseline:'81d4821c5ac605b807e739a2382f63a73ee8dec8',
cloud_baseline_normalized_fnv1a:{'39_document_runtime_service.gs':'0ffeff02','89_api_v1_shipment_confirm_job.gs':'aa629e73','94_live_confirm_install_schedule.gs':'9e77a484'},
normalized_sha256:hashes,cloud_installation:'OWNER_MANUAL_PENDING',security_policy_unchanged:true},null,2)+'\n');
console.log('Built adapter mirror and three-file hash manifest. No cloud writes.');
const output=path.join(root,'output/shipment-progress-20261210-v2/GS-UPDATE');
fs.mkdirSync(output,{recursive:true});
const ownerFiles=['89_api_v1_shipment_confirm_job.gs','94_live_confirm_install_schedule.gs','96_owner_readonly_module_report.gs'];
const ownerHashes={};
for(const name of ownerFiles){const text=read('assets/specs/active/apps-script/'+name);ownerHashes[name]=crypto.createHash('sha256').update(text).digest('hex');fs.writeFileSync(path.join(output,name),text);}
fs.writeFileSync(path.join(output,'MANIFEST.json'),JSON.stringify({release:'LIVE-SHIPMENT-PROGRESS-20261210-V2',files:ownerHashes,
  required_updates:ownerFiles.slice(0,2),optional_editor_diagnostic:ownerFiles[2],cloud_writes_by_agent:0,schedules_changed:false,wait_for_current_job:true},null,2)+'\n');
fs.writeFileSync(path.join(output,'INSTALL.md'),read('docs/handoffs/MODULE_READ_RECOVERY_20261210.md').replaceAll('../../assets/specs/active/apps-script/','./'));
console.log('Built owner-only V2 GS package. Do not deploy while the current job is running.');
