'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),gs='assets/specs/active/apps-script/',release='planning-gap-proof-20261212-v1';
const parent='5d3ce0bd3191f0580e4ea695972ca6389147b83aeb75272167b82c66d11b5b24';
const read=f=>fs.readFileSync(path.join(root,f),'utf8').replace(/\r\n?/g,'\n'),write=(f,s)=>fs.writeFileSync(path.join(root,f),s),sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const r={};vm.runInNewContext(read(gs+'01_router.gs'),r);
const oldBundle=r.RTR_PRODUCTION_PROFILE_.module_stamps.find(s=>s.symbol==='KM_BUNDLE_CONTENT_HASH_').expected;
const built=require('./build-apps-script-bundle.js').buildBundleFromDisk(path.join(root,'assets/js/core'));
require('node:child_process').execFileSync(process.execPath,[path.join(__dirname,'build-published-supply-bundle.cjs')],{cwd:root,stdio:'inherit'});
for(const pin of ['01_router.gs','63_api_v1_system_health.gs'])write(gs+pin,read(gs+pin).replaceAll(oldBundle,built.hash));
const modules=[['42_api_v1_recommendation_workspace.gs','RECO_WS_BUILD_VERSION_'],['43_api_v1_gap_materialization.gs','GAP_MAT_BUILD_VERSION_']];
for(const[file,symbol]of modules){const source=read(gs+file),match=new RegExp('var '+symbol+' = ["\x27]([^"\x27]+)["\x27]').exec(source);assert(match);
 if(!match[1].endsWith('-GAPPROOF1')){const next=match[1]+'-GAPPROOF1';write(gs+file,source.replaceAll(match[1],next));for(const pin of ['01_router.gs','63_api_v1_system_health.gs']){const s=read(gs+pin);assert(s.includes(match[1]),pin);write(gs+pin,s.replaceAll(match[1],next));}}
}
const updated={};vm.runInNewContext(read(gs+'01_router.gs'),updated);const profile={...updated.RTR_PRODUCTION_PROFILE_};delete profile.policy_sha256;
const hash=sha(JSON.stringify(profile)),previous=updated.RTR_PRODUCTION_PROFILE_.policy_sha256,existingPolicy=JSON.parse(read('assets/specs/active/po-main-release-policy.json'));
assert(previous===parent||previous===hash||(existingPolicy.policy_sha256===previous&&existingPolicy.gap_proof_release&&existingPolicy.gap_proof_release.release===release),'unexpected parent policy');
for(const f of [gs+'01_router.gs','production-config.js'])write(f,read(f).replaceAll(previous,hash));
let guard=read('production-guard.js');if(!guard.includes('var preGapProofPolicy')){
 guard=guard.replace('var preOngoingPerformancePolicy',"var preGapProofPolicy = '"+parent+"';\n    var preOngoingPerformancePolicy");
 guard=guard.replace('p.policy_sha256 !== C.policy_sha256 &&','p.policy_sha256 !== C.policy_sha256 && p.policy_sha256 !== preGapProofPolicy &&');
 guard=guard.replace('(G.identity.policy_sha256 === preOngoingPerformancePolicy ||','(G.identity.policy_sha256 === preGapProofPolicy || G.identity.policy_sha256 === preOngoingPerformancePolicy ||');
}write('production-guard.js',guard);
const frontend=['production-config.js','production-guard.js','assets/js/pages/request-order.js','assets/css/pages/request-order.css'];
let html=read('index.html');for(const f of frontend)html=html.replace(new RegExp('('+f.replaceAll('.','\\.')+'\\?v=)[^"\\s]+'),'$1'+release);write('index.html',html);
const policyFile='assets/specs/active/po-main-release-policy.json',policy=JSON.parse(read(policyFile));policy.policy_sha256=hash;
policy.gap_proof_release={release,parent_commit:'f60835f2',parent_policy_sha256:parent,evidence_contract:'GAP_TRACE_V1',schema_changes:[],bundle_rebuild_required:true,zero_refresh:'existing fresh NO_ACTION only; preserve manual and terminal tiers',factory_display:'same-run consumed credit, never forecast-weighted pool share'};write(policyFile,JSON.stringify(policy,null,2)+'\n');
const files=['01_router.gs',...modules.map(x=>x[0]),'63_api_v1_system_health.gs','90_generated_supply_planning_bundle.gs'],out=path.join(root,'output/planning-gap-proof-20261212/GS-UPDATE'),hashes={};fs.mkdirSync(out,{recursive:true});
for(const f of files){const s=read(gs+f);new vm.Script(s,{filename:f});hashes[f]=sha(s);fs.writeFileSync(path.join(out,f),s);}
for(const f of frontend.filter(f=>f.endsWith('.js')))new vm.Script(read(f),{filename:f});
const fixtureFile='assets/tests/fixtures/shipment-progress-20261210.json',fixture=JSON.parse(read(fixtureFile));fixture.release=release;
for(const f of files)if(Object.hasOwn(fixture.normalized_sha256,f))fixture.normalized_sha256[f]=hashes[f];write(fixtureFile,JSON.stringify(fixture,null,2)+'\n');
fs.copyFileSync(path.join(root,'docs/handoffs/PLANNING_GAP_PROOF_20261212.md'),path.join(out,'INSTALL.md'));
fs.writeFileSync(path.join(out,'MANIFEST.json'),JSON.stringify({release,parent_commit:'f60835f2',delta_files:files,policy_sha256:hash,bundle_content_hash:built.hash,bundle_modules:built.manifest.length,normalized_lf_sha256:hashes,bundle_rebuild_required:true,live_business_writes:0,cloud_deployed_by_agent:false},null,2)+'\n');
console.log(JSON.stringify({out,files,policy_sha256:hash,bundle_hash:built.hash,modules:built.manifest.length}));
