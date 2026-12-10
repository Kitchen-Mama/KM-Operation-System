'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),out=path.join(root,'output/shipment-no-rate-snapshot-20261210-v1/GS-UPDATE');
assert(!fs.existsSync(out),'Refuse overwrite');const name='34_shipment_final_output_handlers.gs',code=fs.readFileSync(path.join(root,'assets/specs/active/apps-script',name),'utf8').replace(/\r\n/g,'\n');new vm.Script(code);
fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,name),code);
fs.writeFileSync(path.join(out,'MANIFEST.json'),JSON.stringify({release:'SHIPMENT-NO-RATE-SNAPSHOT-20261210-V1',requires:'existing Live V4',required_updates:[name],sha256:{[name]:crypto.createHash('sha256').update(code).digest('hex')},cloud_writes_by_agent:0,business_jobs_run:0},null,2));
fs.copyFileSync(path.join(root,'docs/handoffs/SHIPMENT_NO_RATE_SNAPSHOT_20261210.md'),path.join(out,'INSTALL.md'));
console.log(JSON.stringify({out,required_updates:[name],cloud_writes:0}));
