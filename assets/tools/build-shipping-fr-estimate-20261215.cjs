'use strict';
// Pure packaging: never changes existing sources, guard, deployment or business data.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),gs='assets/specs/active/apps-script/';
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const c={};vm.runInNewContext(read(gs+'01_router.gs'),c);
const previous='c2eaf726c396630b0adb7f95382553164bd642be432d3b2f7ec9cf486a6a5db8',profile=JSON.parse(JSON.stringify(c.RTR_PRODUCTION_PROFILE_));delete profile.policy_sha256;
assert(profile.module_stamps.find(x=>x.symbol==='SP_BUILD_VERSION_').expected.endsWith('-DUTY2-FR1'));
const policy=sha(JSON.stringify(profile));
assert.equal(policy,'a7ada7f0073b8592da66551d4ad8ad00077c136b323a23e12f9fa7d3eb3f8c4d','Historical France package is frozen; use the current release packager');
assert([previous,policy].includes(c.RTR_PRODUCTION_PROFILE_.policy_sha256));
const out=process.env.KM_RELEASE_OUTPUT;
assert(out&&path.isAbsolute(out),'Set KM_RELEASE_OUTPUT to the approved artifact directory');
assert(!path.resolve(out).startsWith(path.join(root,'assets')),'Artifacts must not overwrite source');
fs.mkdirSync(out,{recursive:true});
const files=['01_router.gs','11_shipping_plan_handlers.gs','63_api_v1_system_health.gs'];
const manifest={release:'shipping-fr-estimate-20261215-v1',status:'PREPARED_NOT_DEPLOYED',policy_sha256:policy,previous_policy_sha256:previous,bundle_unchanged:true,guard_rollout_status:'RETIRED_AFTER_DEPLOYED_READBACK',live_business_writes:0,files:[]};
for(const file of files){let s=read(gs+file);if(file==='01_router.gs'){if(s.includes(previous))s=s.replace(previous,policy);else assert(s.includes(policy));}new vm.Script(s,{filename:file});fs.writeFileSync(path.join(out,file),s);manifest.files.push({file,sha256:sha(s),normalized_sha256:sha(s.replace(/^\uFEFF/,'').replace(/\r\n/g,'\n'))});}
const config=read('production-config.js');assert(config.includes(previous)||config.includes(policy));
fs.writeFileSync(path.join(out,'production-config.js.CANDIDATE'),config.replace(previous,policy));
fs.writeFileSync(path.join(out,'MANIFEST.json'),JSON.stringify(manifest,null,2)+'\n');
console.log(JSON.stringify({out,policy_sha256:policy,previous_policy_sha256:previous,files:manifest.files}));
