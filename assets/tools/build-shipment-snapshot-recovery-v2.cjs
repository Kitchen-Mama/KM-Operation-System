'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),out=path.join(root,'output/shipment-no-rate-snapshot-20261210-v2/GS-UPDATE');
assert(!fs.existsSync(out),'Refuse overwrite');const files=['34_shipment_final_output_handlers.gs','39_document_runtime_service.gs'],hashes={};
fs.mkdirSync(out,{recursive:true});
for(const name of files){const code=fs.readFileSync(path.join(root,'assets/specs/active/apps-script',name),'utf8').replace(/\r\n/g,'\n');new vm.Script(code);fs.writeFileSync(path.join(out,name),code);hashes[name]=crypto.createHash('sha256').update(code).digest('hex');}
fs.writeFileSync(path.join(out,'MANIFEST.json'),JSON.stringify({release:'SHIPMENT-NO-RATE-SNAPSHOT-20261210-V2',requires:'existing Live V4',required_updates:files,sha256:hashes,cloud_writes_by_agent:0,business_jobs_run:0},null,2));
const fixture=path.join(root,'assets/tests/fixtures/shipment-progress-20261210.json'),manifest=JSON.parse(fs.readFileSync(fixture,'utf8'));Object.assign(manifest.normalized_sha256,hashes);fs.writeFileSync(fixture,JSON.stringify(manifest,null,2)+'\n');
fs.copyFileSync(path.join(root,'docs/handoffs/SHIPMENT_SNAPSHOT_RECOVERY_V2_20261210.md'),path.join(out,'INSTALL.md'));
const diagnostic=path.join(out,'READ-ONLY-DIAGNOSTIC');fs.mkdirSync(diagnostic);fs.copyFileSync(path.join(root,'assets/tools/apps-script-diagnostics/TEMP_SHIPMENT_SNAPSHOT_AUDIT_20261210.gs'),path.join(diagnostic,'TEMP_SHIPMENT_SNAPSHOT_AUDIT_20261210.gs'));
console.log(JSON.stringify({out,required_updates:files,cloud_writes:0}));
