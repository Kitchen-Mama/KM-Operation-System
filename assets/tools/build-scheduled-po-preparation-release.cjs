'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),vm=require('node:vm');
const root=path.resolve(__dirname,'../..'),out=path.join(root,'output/shipment-auto-po-20261210-v3/GS-UPDATE');
const files=['22_shipment_dispatch_handlers.gs','32_shipment_line_allocation_handlers.gs','89_api_v1_shipment_confirm_job.gs'];
const hashes={};fs.mkdirSync(out,{recursive:true});
for(const name of files){const text=fs.readFileSync(path.join(root,'assets/specs/active/apps-script',name),'utf8').replace(/\r\n/g,'\n');new vm.Script(text);
 hashes[name]=crypto.createHash('sha256').update(text).digest('hex');fs.writeFileSync(path.join(out,name),text);}
const fixture=path.join(root,'assets/tests/fixtures/shipment-progress-20261210.json'),manifest=JSON.parse(fs.readFileSync(fixture,'utf8'));
manifest.release='LIVE-SHIPMENT-PROGRESS-20261210-V3';Object.assign(manifest.normalized_sha256,hashes);fs.writeFileSync(fixture,JSON.stringify(manifest,null,2)+'\n');
fs.writeFileSync(path.join(out,'MANIFEST.json'),JSON.stringify({release:manifest.release,required_updates:files,sha256:hashes,cloud_writes_by_agent:0,schedules_changed:false,inventory_adjustments:0},null,2)+'\n');
fs.copyFileSync(path.join(root,'docs/handoffs/SHIPMENT_AUTO_PO_20261210.md'),path.join(out,'INSTALL.md'));
console.log(JSON.stringify({out,required_updates:files,cloud_writes:0}));
