'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),cp=require('node:child_process'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),base='68a210630302c23134b1675ef17fcb1d2e6ff47f';
const gs='assets/specs/active/apps-script/',files=['01_router.gs','42_api_v1_recommendation_workspace.gs','63_api_v1_system_health.gs'];
const norm=s=>s.replace(/^\uFEFF/,'').replace(/\r\n/g,'\n'),sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
const current={},old={};vm.runInNewContext(read(gs+files[0]),current);
vm.runInNewContext(cp.execFileSync('git',['show',base+':'+gs+files[0]],{cwd:root,encoding:'utf8',maxBuffer:4*1024*1024}),old);
const p=JSON.parse(JSON.stringify(current.RTR_PRODUCTION_PROFILE_)),prior=JSON.parse(JSON.stringify(old.RTR_PRODUCTION_PROFILE_));
const policy=p.policy_sha256;delete p.policy_sha256;assert.equal(sha(JSON.stringify(p)),policy);
for(const field of ['allowed','reads','blocked','import_scopes','environment','profile_id','db_fp','administration_enabled','ai_plan_enabled'])assert.deepEqual(p[field],prior[field],field);
assert.deepEqual(p.module_stamps,prior.module_stamps.map(m=>['RTR_BUILD_VERSION_','RECO_WS_BUILD_VERSION_','SYS_BUILD_VERSION_'].includes(m.symbol)?{...m,expected:m.expected+'-INVREV1'}:m));
const out=process.env.KM_RELEASE_OUTPUT;assert(out&&path.isAbsolute(out),'Set KM_RELEASE_OUTPUT');
assert(!path.resolve(out).startsWith(path.join(root,'assets')),'Cannot overwrite source');
fs.mkdirSync(out,{recursive:true});fs.mkdirSync(path.join(out,'baseline'),{recursive:true});
const manifest={release:'site-inventory-route-isolation-20261215-v5',status:'PREPARED_NOT_DEPLOYED',parent_commit:base,
  policy_sha256:policy,previous_policy_sha256:prior.policy_sha256,revision_contract:'INVENTORY_SOURCE_V1',
  independent_writer:'upsertShippingAllocationDraftAtomic',permissions_unchanged:true,bundle_unchanged:true,
  new_runtime_metadata:['KM_INVENTORY_SOURCE_REVISION'],schema_changes:[],business_writes_by_codex:0,files:[]};
for(const file of files){const text=read(gs+file);new vm.Script(text,{filename:file});
  fs.writeFileSync(path.join(out,file),text);
  const before=cp.execFileSync('git',['show',base+':'+gs+file],{cwd:root,encoding:'utf8',maxBuffer:4*1024*1024});
  fs.writeFileSync(path.join(out,'baseline',file),before);
  manifest.files.push({file,raw_sha256:sha(text),normalized_sha256:sha(norm(text)),baseline_normalized_sha256:sha(norm(before))});
}
for(const file of ['assets/js/pages/inventory-replenishment.js','assets/js/api/operation-system-db-api.js','assets/js/app.js','production-config.js'])new vm.Script(read(file),{filename:file});
fs.writeFileSync(path.join(out,'MANIFEST.json'),JSON.stringify(manifest,null,2)+'\n');console.log(JSON.stringify(manifest));
