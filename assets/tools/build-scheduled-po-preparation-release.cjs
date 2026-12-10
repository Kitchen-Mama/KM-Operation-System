'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),vm=require('node:vm');
const root=path.resolve(__dirname,'../..'),out=path.join(root,'output/shipment-auto-po-20261210-v4/GS-UPDATE');
const files=['01_router.gs','22_shipment_dispatch_handlers.gs','32_shipment_line_allocation_handlers.gs','39_document_runtime_service.gs','48_api_v1_request_order_draft_job.gs','63_api_v1_system_health.gs','89_api_v1_shipment_confirm_job.gs'];
const hashes={};fs.mkdirSync(out,{recursive:true});
for(const name of files){const text=fs.readFileSync(path.join(root,'assets/specs/active/apps-script',name),'utf8').replace(/\r\n/g,'\n');new vm.Script(text);
 hashes[name]=crypto.createHash('sha256').update(text).digest('hex');fs.writeFileSync(path.join(out,name),text);}
const fixture=path.join(root,'assets/tests/fixtures/shipment-progress-20261210.json'),manifest=JSON.parse(fs.readFileSync(fixture,'utf8'));
manifest.release='LIVE-SHIPMENT-PROGRESS-20261210-V4';Object.assign(manifest.normalized_sha256,hashes);fs.writeFileSync(fixture,JSON.stringify(manifest,null,2)+'\n');
fs.writeFileSync(path.join(out,'MANIFEST.json'),JSON.stringify({release:manifest.release,required_updates:files,sha256:hashes,cloud_writes_by_agent:0,schedules_changed:false,inventory_adjustments:0},null,2)+'\n');
fs.copyFileSync(path.join(root,'docs/handoffs/SHIPMENT_AUTO_PO_20261210.md'),path.join(out,'INSTALL.md'));
const page=fs.readFileSync(path.join(root,'assets/js/pages/shipping-history.js'),'utf8').replace(/\r\n/g,'\n'),marker='// Appended to the existing Shipment page. Reuses its Save, allocation and route-refusal flow.';
if(page.indexOf(marker)<0)throw Error('Confirm adapter missing');
fs.writeFileSync(path.join(root,'assets/specs/candidates/shipment-progress-20261210/frontend/live-confirm-ui.js'),page.slice(page.indexOf(marker)));
console.log(JSON.stringify({out,required_updates:files,cloud_writes:0}));
