'use strict';
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto'),assert=require('node:assert/strict'),vm=require('node:vm');
const root=path.resolve(__dirname,'../..'),out=process.env.KM_TEST_OUTPUT;
assert.ok(out,'KM_TEST_OUTPUT required');fs.mkdirSync(out,{recursive:true});
const files=['01_router.gs','24_recommendation_orchestrator.gs','47_api_v1_recommendation_generation.gs','48_api_v1_request_order_draft_job.gs','63_api_v1_system_health.gs'];
const sha=s=>crypto.createHash('sha256').update(s.replace(/\r\n/g,'\n')).digest('hex');
const manifest={base:'c391976ceedffd4ea4596a0a12fc8e5d488e7573',files:{},businessWrites:0};
for(const dir of ['before','GS-UPDATE'])fs.mkdirSync(path.join(out,dir),{recursive:true});
for(const name of files){const rel='assets/specs/active/apps-script/'+name;
 const before=cp.execFileSync('git',['show',manifest.base+':'+rel],{cwd:root,encoding:'utf8',maxBuffer:3e6}),after=fs.readFileSync(path.join(root,rel),'utf8');
 new vm.Script(after,{filename:name});fs.writeFileSync(path.join(out,'before',name),before);fs.writeFileSync(path.join(out,'GS-UPDATE',name),after);
 manifest.files[name]={before:sha(before),after:sha(after)};
}
const router={};vm.runInNewContext(fs.readFileSync(path.join(root,'assets/specs/active/apps-script/01_router.gs'),'utf8'),router);
const prior={};vm.runInNewContext(fs.readFileSync(path.join(out,'before/01_router.gs'),'utf8'),prior);
const profile=JSON.parse(JSON.stringify(router.RTR_PRODUCTION_PROFILE_));const digest=profile.policy_sha256;delete profile.policy_sha256;
assert.equal(crypto.createHash('sha256').update(JSON.stringify(profile)).digest('hex'),digest);
for(const key of Object.keys(prior.RTR_PRODUCTION_PROFILE_).filter(k=>!['policy_sha256','module_stamps'].includes(k)))assert.equal(JSON.stringify(profile[key]),JSON.stringify(prior.RTR_PRODUCTION_PROFILE_[key]),key);
const health={};vm.runInNewContext(fs.readFileSync(path.join(root,'assets/specs/active/apps-script/63_api_v1_system_health.gs'),'utf8'),health);
for(const symbol of ['RPO_BUILD_VERSION_','RECGEN_BUILD_VERSION_','REQ_DRAFT_JOB_BUILD_VERSION_']){const stamp=profile.module_stamps.find(s=>s.symbol===symbol),h=health.SYS_MODULE_BUILD_STAMPS_.find(s=>s.symbol===symbol);assert.equal(h?.expected,stamp.expected,symbol);}
manifest.policy=digest;fs.writeFileSync(path.join(out,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
console.log(JSON.stringify({policy:digest,gsFiles:files,securityPolicyUnchanged:true,out}));
