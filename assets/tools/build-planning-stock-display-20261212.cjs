'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),gs='assets/specs/active/apps-script/',release='planning-stock-display-20261212-v1';
const parent='1dae4b8a91b0a65f7f976942b5d01ecebeec65d9c0396a18beee2d41006c51ac';
const read=f=>fs.readFileSync(path.join(root,f),'utf8').replace(/\r\n?/g,'\n'),write=(f,s)=>fs.writeFileSync(path.join(root,f),s),sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const file='42_api_v1_recommendation_workspace.gs',symbol='RECO_WS_BUILD_VERSION_',source=read(gs+file),match=new RegExp('var '+symbol+' = ["\x27]([^"\x27]+)["\x27]').exec(source);assert(match);
if(!match[1].endsWith('-STOCKDISPLAY1')){
 const next=match[1]+'-STOCKDISPLAY1';write(gs+file,source.replaceAll(match[1],next));
 for(const pin of ['01_router.gs','63_api_v1_system_health.gs']){const s=read(gs+pin);assert(s.includes(match[1]),pin);write(gs+pin,s.replaceAll(match[1],next));}
}
const r={};vm.runInNewContext(read(gs+'01_router.gs'),r);const profile={...r.RTR_PRODUCTION_PROFILE_};delete profile.policy_sha256;
const hash=sha(JSON.stringify(profile)),previous=r.RTR_PRODUCTION_PROFILE_.policy_sha256;assert(previous===parent||previous===hash,'unexpected parent policy');
for(const f of [gs+'01_router.gs','production-config.js'])write(f,read(f).replaceAll(previous,hash));
let guard=read('production-guard.js');if(!guard.includes('var preStockDisplayPolicy')){
 guard=guard.replace('var prePlanningReadPolicy',"var preStockDisplayPolicy = '"+parent+"';\n    var prePlanningReadPolicy");
 guard=guard.replace('p.policy_sha256 !== C.policy_sha256 &&','p.policy_sha256 !== C.policy_sha256 && p.policy_sha256 !== preStockDisplayPolicy &&');
 guard=guard.replace('(G.identity.policy_sha256 === prePlanningReadPolicy ||','(G.identity.policy_sha256 === preStockDisplayPolicy || G.identity.policy_sha256 === prePlanningReadPolicy ||');
}write('production-guard.js',guard);
let html=read('index.html');const frontend=['production-config.js','production-guard.js','assets/js/api/km-api-foundation.js','assets/js/core/shipment-on-way-display.js','assets/js/pages/request-order.js'];
for(const f of frontend)html=html.replace(new RegExp('('+f.replaceAll('.','\\.')+'\\?v=)[^"\\s]+'),'$1'+release);write('index.html',html);
const policyFile='assets/specs/active/po-main-release-policy.json',policy=JSON.parse(read(policyFile));policy.policy_sha256=hash;
policy.planning_stock_display_release={release,parent_policy_sha256:parent,read_purpose:'STOCK_DISPLAY',schema_changes:[],stock_writes:false,bundle_rebuild_required:false};write(policyFile,JSON.stringify(policy,null,2)+'\n');
const files=['01_router.gs',file,'63_api_v1_system_health.gs'],out=path.join(root,'output/planning-stock-display-20261212/GS-UPDATE'),hashes={};fs.mkdirSync(out,{recursive:true});
for(const f of files){const s=read(gs+f);new vm.Script(s,{filename:f});hashes[f]=sha(s);fs.writeFileSync(path.join(out,f),s);}
for(const f of frontend)new vm.Script(read(f),{filename:f});
const fixtureFile='assets/tests/fixtures/shipment-progress-20261210.json',fixture=JSON.parse(read(fixtureFile));fixture.release=release;
for(const f of files)if(Object.hasOwn(fixture.normalized_sha256,f))fixture.normalized_sha256[f]=hashes[f];write(fixtureFile,JSON.stringify(fixture,null,2)+'\n');
fs.copyFileSync(path.join(root,'docs/handoffs/PLANNING_STOCK_DISPLAY_20261212.md'),path.join(out,'INSTALL.md'));
fs.writeFileSync(path.join(out,'MANIFEST.json'),JSON.stringify({release,parent_commit:'229d4abe',delta_files:files,policy_sha256:hash,normalized_lf_sha256:hashes,bundle_rebuild_required:false,live_business_writes:0,cloud_deployed_by_agent:false},null,2)+'\n');
console.log(JSON.stringify({out,files,policy_sha256:hash}));
