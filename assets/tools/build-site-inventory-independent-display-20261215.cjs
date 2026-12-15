'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),cp=require('node:child_process'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),base='d37bf9d0a912c860056766089b7a784bc83715db';
const gs='assets/specs/active/apps-script/',files=['01_router.gs','42_api_v1_recommendation_workspace.gs','63_api_v1_system_health.gs'];
const norm=s=>s.replace(/^\uFEFF/,'').replace(/\r\n/g,'\n'),sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
function atBase(f){return cp.execFileSync('git',['show',base+':'+f],{cwd:root,encoding:'utf8',maxBuffer:4*1024*1024});}
const current={},old={};vm.runInNewContext(read(gs+files[0]),current);vm.runInNewContext(atBase(gs+files[0]),old);
const p=JSON.parse(JSON.stringify(current.RTR_PRODUCTION_PROFILE_)),prior=JSON.parse(JSON.stringify(old.RTR_PRODUCTION_PROFILE_));
const policy=p.policy_sha256,previous=prior.policy_sha256;delete p.policy_sha256;assert.equal(sha(JSON.stringify(p)),policy);
delete prior.policy_sha256;
assert.deepEqual(p,{...prior,module_stamps:prior.module_stamps.map(m=>['RECO_WS_BUILD_VERSION_','SYS_BUILD_VERSION_'].includes(m.symbol)?{...m,expected:m.expected+'-NETDISPLAY1'}:m)},'only the two module pins may change');
const out=process.env.KM_RELEASE_OUTPUT;assert(out&&path.isAbsolute(out),'Set KM_RELEASE_OUTPUT');
assert(!path.resolve(out).startsWith(path.join(root,'assets')),'Cannot overwrite source');
fs.mkdirSync(out,{recursive:true});fs.mkdirSync(path.join(out,'baseline'),{recursive:true});
const manifest={release:'site-inventory-independent-display-20261215-v6',status:'PREPARED_NOT_DEPLOYED',parent_commit:base,
policy_sha256:policy,previous_policy_sha256:previous,permissions_unchanged:true,bundle_unchanged:true,
schema_changes:[],runtime_property_changes:[],business_writes_by_codex:0,files:[]};
assert.equal(norm(read(gs+'90_generated_supply_planning_bundle.gs')),norm(atBase(gs+'90_generated_supply_planning_bundle.gs')));
for(const file of files){const text=read(gs+file),before=atBase(gs+file);new vm.Script(text,{filename:file});
 fs.writeFileSync(path.join(out,file),text);fs.writeFileSync(path.join(out,'baseline',file),before);
 manifest.files.push({file,raw_sha256:sha(text),normalized_sha256:sha(norm(text)),baseline_normalized_sha256:sha(norm(before))});}
for(const f of ['assets/js/pages/inventory-replenishment.js','assets/js/app.js','production-config.js'])new vm.Script(read(f),{filename:f});
fs.writeFileSync(path.join(out,'MANIFEST.json'),JSON.stringify(manifest,null,2)+'\n');console.log(JSON.stringify(manifest));
