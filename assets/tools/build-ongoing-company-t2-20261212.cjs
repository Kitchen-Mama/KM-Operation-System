'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),gs='assets/specs/active/apps-script/',release='ongoing-company-t2-20261212-v1';
const parent='76a6acef00b154134b8c959db492b86231a7bfa6f9332020b054ecd75b7673a1';
const read=f=>fs.readFileSync(path.join(root,f),'utf8').replace(/\r\n?/g,'\n'),write=(f,s)=>fs.writeFileSync(path.join(root,f),s);
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const modules=[['13_procurement_handlers.gs','PROC_BUILD_VERSION_'],['42_api_v1_recommendation_workspace.gs','RECO_WS_BUILD_VERSION_'],['43_api_v1_gap_materialization.gs','GAP_MAT_BUILD_VERSION_'],['46_api_v1_gap_materialization_job.gs','GAP_JOB_BUILD_VERSION_']];
for(const [file,symbol]of modules){
 const source=read(gs+file),match=new RegExp('var '+symbol+' = ["\x27]([^"\x27]+)["\x27]').exec(source);assert(match,symbol);
 if(match[1].endsWith('-ONGOINGT21'))continue;
 const stamp=match[1]+'-ONGOINGT21';write(gs+file,source.replaceAll(match[1],stamp));
 for(const pin of ['01_router.gs','63_api_v1_system_health.gs']){const s=read(gs+pin);assert(s.includes(match[1]),pin);write(gs+pin,s.replaceAll(match[1],stamp));}
}
write(gs+'42_api_v1_recommendation_workspace.gs',read(gs+'42_api_v1_recommendation_workspace.gs').replace("RECO_WS_HANDLER_VERSION_ = 'platform-overseas-20261212'","RECO_WS_HANDLER_VERSION_ = 'ongoing-company-t2-20261212'"));
const r={};vm.runInNewContext(read(gs+'01_router.gs'),r);const profile={...r.RTR_PRODUCTION_PROFILE_};delete profile.policy_sha256;
const hash=sha(JSON.stringify(profile)),previous=r.RTR_PRODUCTION_PROFILE_.policy_sha256;assert(previous===parent||previous===hash,'unexpected parent policy');
for(const file of [gs+'01_router.gs','production-config.js'])write(file,read(file).replaceAll(previous,hash));
let guard=read('production-guard.js');
if(!guard.includes('var preOngoingCompanyPolicy')){
 guard=guard.replace('var prePlatformOverseasPolicy',"var preOngoingCompanyPolicy = '"+parent+"';\n    var prePlatformOverseasPolicy");
 guard=guard.replace('p.policy_sha256 !== C.policy_sha256 && p.policy_sha256 !== prePlatformOverseasPolicy','p.policy_sha256 !== C.policy_sha256 && p.policy_sha256 !== preOngoingCompanyPolicy && p.policy_sha256 !== prePlatformOverseasPolicy');
 guard=guard.replace('(G.identity.policy_sha256 === prePlatformOverseasPolicy ||','(G.identity.policy_sha256 === preOngoingCompanyPolicy || G.identity.policy_sha256 === prePlatformOverseasPolicy ||');
}
write('production-guard.js',guard);
let html=read('index.html');for(const file of ['production-config.js','production-guard.js','assets/js/api/km-api-foundation.js'])html=html.replace(new RegExp('('+file.replaceAll('.','\\.')+'\\?v=)[^"\\s]+'),'$1'+release);write('index.html',html);
const policyFile='assets/specs/active/po-main-release-policy.json',policy=JSON.parse(read(policyFile));policy.policy_sha256=hash;
policy.ongoing_company_release={release,parent_policy_sha256:parent,allowed_added:[],schema_changes:[],completion_availability:'NEXT_MONTH_T2_FLOOR',header_company:'FACTORY_OWNER',line_company:'DEMAND_RIGHTS',stock_writes:false,job_input_drift_guard:true};
write(policyFile,JSON.stringify(policy,null,2)+'\n');
const files=['01_router.gs',...modules.map(x=>x[0]),'63_api_v1_system_health.gs','90_generated_supply_planning_bundle.gs'];
const out=path.join(root,'output/ongoing-company-t2-20261212/GS-UPDATE'),hashes={};fs.mkdirSync(out,{recursive:true});
for(const file of files){const s=read(gs+file);new vm.Script(s,{filename:file});hashes[file]=sha(s);fs.writeFileSync(path.join(out,file),s);}
const fixtureFile='assets/tests/fixtures/shipment-progress-20261210.json',fixture=JSON.parse(read(fixtureFile));fixture.release=release;
for(const file of files)if(Object.hasOwn(fixture.normalized_sha256,file))fixture.normalized_sha256[file]=hashes[file];write(fixtureFile,JSON.stringify(fixture,null,2)+'\n');
fs.copyFileSync(path.join(root,'docs/handoffs/ONGOING_COMPANY_T2_20261212.md'),path.join(out,'INSTALL.md'));
fs.writeFileSync(path.join(out,'MANIFEST.json'),JSON.stringify({release,delta_from_platform_overseas:files,policy_sha256:hash,normalized_lf_sha256:hashes,bundle_rebuild_required:true,business_writes:0,cloud_deployed_by_agent:false},null,2)+'\n');
console.log(JSON.stringify({out,files,policy_sha256:hash}));
