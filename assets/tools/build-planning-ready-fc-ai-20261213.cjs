'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),gs='assets/specs/active/apps-script/',release='planning-ready-fc-ai-20261213-v1';
const parent='e08697948189d6b6d75a5361841cfd978c0ccff527b1790aa87cf0693b47586a';
const read=f=>fs.readFileSync(path.join(root,f),'utf8').replace(/\r\n?/g,'\n'),write=(f,s)=>fs.writeFileSync(path.join(root,f),s),sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const old={};vm.runInNewContext(read(gs+'01_router.gs'),old);
const built=require('./build-apps-script-bundle.js').buildBundleFromDisk(path.join(root,'assets/js/core'));
require('node:child_process').execFileSync(process.execPath,[path.join(__dirname,'build-published-supply-bundle.cjs')],{cwd:root,stdio:'inherit'});
for(const [file,symbol] of [['42_api_v1_recommendation_workspace.gs','RECO_WS_BUILD_VERSION_'],['46_api_v1_gap_materialization_job.gs','GAP_JOB_BUILD_VERSION_']]){
 const source=read(gs+file),m=new RegExp('var '+symbol+' = ["\x27]([^"\x27]+)["\x27]').exec(source);assert(m);
 if(!m[1].endsWith('-READYFCZERO1')){const next=m[1]+'-READYFCZERO1';write(gs+file,source.replaceAll(m[1],next));for(const pin of ['01_router.gs','63_api_v1_system_health.gs']){const s=read(gs+pin);assert(s.includes(m[1]),pin);write(gs+pin,s.replaceAll(m[1],next));}}
}
const updated={};vm.runInNewContext(read(gs+'01_router.gs'),updated);const profile={...updated.RTR_PRODUCTION_PROFILE_};delete profile.policy_sha256;
const hash=sha(JSON.stringify(profile)),previous=old.RTR_PRODUCTION_PROFILE_.policy_sha256,existing=JSON.parse(read('assets/specs/active/po-main-release-policy.json'));assert(previous===parent||previous===hash||(existing.policy_sha256===previous&&existing.ready_fc_ai_release&&existing.ready_fc_ai_release.release===release),'unexpected parent policy');
for(const f of [gs+'01_router.gs','production-config.js'])write(f,read(f).replaceAll(previous,hash));
let guard=read('production-guard.js');if(!guard.includes('var preReadyFcPolicy')){
 guard=guard.replace('var preGapProofPolicy',"var preReadyFcPolicy = '"+parent+"';\n    var preGapProofPolicy");
 guard=guard.replace('p.policy_sha256 !== C.policy_sha256 &&','p.policy_sha256 !== C.policy_sha256 && p.policy_sha256 !== preReadyFcPolicy &&');
 guard=guard.replace('(G.identity.policy_sha256 === preGapProofPolicy ||','(G.identity.policy_sha256 === preReadyFcPolicy || G.identity.policy_sha256 === preGapProofPolicy ||');
}write('production-guard.js',guard);
let html=read('index.html');if(!html.includes('core/supply-planning-forecast-normalization.js'))html=html.replace('    <script src="assets/js/core/supply-planning-planning-demand.js','    <script src="assets/js/core/supply-planning-forecast-normalization.js?v='+release+'" defer></script>\n    <script src="assets/js/core/supply-planning-planning-demand.js');
for(const f of ['production-config.js','production-guard.js','assets/js/pages/request-order.js','assets/js/core/supply-planning-planning-demand.js'])html=html.replace(new RegExp('('+f.replaceAll('.','\\.')+'\\?v=)[^"\\s]+'),'$1'+release);write('index.html',html);
const policy=JSON.parse(read('assets/specs/active/po-main-release-policy.json'));policy.policy_sha256=hash;policy.ready_fc_ai_release={release,parent_commit:'d6022414',parent_policy_sha256:parent,current_month_policy:'READY_MISSING_ZERO_V1',future_missing_months:'existing blocked admission remains unchanged',schema_changes:[],live_business_writes:0};write('assets/specs/active/po-main-release-policy.json',JSON.stringify(policy,null,2)+'\n');
const files=['01_router.gs','42_api_v1_recommendation_workspace.gs','46_api_v1_gap_materialization_job.gs','63_api_v1_system_health.gs','90_generated_supply_planning_bundle.gs'],out=path.join(root,'output/planning-ready-fc-ai-20261213/GS-UPDATE'),hashes={};fs.mkdirSync(out,{recursive:true});
for(const f of files){const s=read(gs+f);new vm.Script(s,{filename:f});hashes[f]=sha(s);fs.writeFileSync(path.join(out,f),s);}
const fixtureFile='assets/tests/fixtures/shipment-progress-20261210.json',fixture=JSON.parse(read(fixtureFile));fixture.release=release;for(const f of files)if(Object.hasOwn(fixture.normalized_sha256,f))fixture.normalized_sha256[f]=hashes[f];write(fixtureFile,JSON.stringify(fixture,null,2)+'\n');
fs.copyFileSync(path.join(root,'docs/handoffs/planning-ready-fc-ai-20261213.md'),path.join(out,'INSTALL.md'));
fs.writeFileSync(path.join(out,'MANIFEST.json'),JSON.stringify({release,parent_commit:'d6022414',delta_files:files,policy_sha256:hash,bundle_content_hash:built.hash,normalized_lf_sha256:hashes,bundle_rebuild_required:true,cloud_deployed_by_agent:false,live_business_writes:0},null,2)+'\n');
console.log(JSON.stringify({out,files,policy_sha256:hash,bundle_hash:built.hash}));
