'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),gs='assets/specs/active/apps-script/';
const read=p=>fs.readFileSync(path.join(root,p),'utf8').replace(/\r\n/g,'\n');
const put=(p,s)=>fs.writeFileSync(path.join(root,p),s),sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const parent='94592c516978c4725464d7995135ce007fa1d70dc42488712ac2fcabc2d2bba6';
if(process.argv.includes('--prepare')){
  const c={};vm.runInNewContext(read(gs+'01_router.gs'),c);
  const profile=JSON.parse(JSON.stringify(c.RTR_PRODUCTION_PROFILE_));
  assert.equal(profile.policy_sha256,parent,'One-shot preparation requires exact V8');
  const stamp=profile.module_stamps.find(x=>x.symbol==='RECO_WS_BUILD_VERSION_');assert(stamp);
  const old=stamp.expected;stamp.expected=old+'-OPMONTHLY1';
  assert(read(gs+'42_api_v1_recommendation_workspace.gs').includes(old));
  put(gs+'42_api_v1_recommendation_workspace.gs',read(gs+'42_api_v1_recommendation_workspace.gs').replace(old,stamp.expected));
  const health=read(gs+'63_api_v1_system_health.gs');assert(health.includes(old));
  put(gs+'63_api_v1_system_health.gs',health.replaceAll(old,stamp.expected));
  delete profile.policy_sha256;const hash=sha(JSON.stringify(profile));profile.policy_sha256=hash;
  put(gs+'01_router.gs',read(gs+'01_router.gs').replace(/var RTR_PRODUCTION_PROFILE_ = \{[\s\S]*?\n\};/,'var RTR_PRODUCTION_PROFILE_ = '+JSON.stringify(profile,null,2)+';'));
  put('production-config.js',read('production-config.js').replace(parent,hash));
  const p='assets/specs/active/po-main-release-policy.json',policy=JSON.parse(read(p));
  assert.equal(policy.policy_sha256,parent);policy.policy_sha256=hash;
  policy.monthly_supply_release={parent_policy_sha256:parent,allowed_added:[],reads_added:[],schema_changes:[],build:stamp.expected};
  put(p,JSON.stringify(policy,null,2)+'\n');
  let guard=read('production-guard.js');
  guard=guard.replace('    var preRefurbPolicy =',"    var preMonthlySupplyPolicy = '"+parent+"';\n    var preRefurbPolicy =");
  guard=guard.replaceAll('p.policy_sha256 !== C.policy_sha256 && p.policy_sha256 !== preRefurbPolicy','p.policy_sha256 !== C.policy_sha256 && p.policy_sha256 !== preMonthlySupplyPolicy && p.policy_sha256 !== preRefurbPolicy');
  guard=guard.replaceAll('G.identity.policy_sha256 === preRefurbPolicy','(G.identity.policy_sha256 === preRefurbPolicy || G.identity.policy_sha256 === preMonthlySupplyPolicy)');
  put('production-guard.js',guard);
  let index=read('index.html');
  for(const file of ['production-config.js','production-guard.js'])index=index.replace(file+'?v=live-v8-20261211',file+'?v=live-v9-20261211');
  put('index.html',index);
  console.log(JSON.stringify({prepared:true,policy_sha256:hash,build:stamp.expected}));
}else{
  const out=path.join(root,'output/live-v9-20261211/GS-UPDATE');assert(!fs.existsSync(out),'Refuse overwrite');
  const c={};vm.runInNewContext(read(gs+'01_router.gs'),c);
  const profile={...c.RTR_PRODUCTION_PROFILE_};delete profile.policy_sha256;
  assert.equal(sha(JSON.stringify(profile)),c.RTR_PRODUCTION_PROFILE_.policy_sha256);
  const files=['01_router.gs','03_master_data_handlers.gs','13_procurement_handlers.gs','32_shipment_line_allocation_handlers.gs','34_shipment_final_output_handlers.gs','39_document_runtime_service.gs','42_api_v1_recommendation_workspace.gs','43_api_v1_gap_materialization.gs','63_api_v1_system_health.gs','89_api_v1_shipment_confirm_job.gs','90_generated_supply_planning_bundle.gs','94_live_confirm_install_schedule.gs','97_owner_readonly_shipment_automation_report.gs'];
  fs.mkdirSync(out,{recursive:true});const hashes={};
  for(const n of files){const s=read(gs+n);new vm.Script(s);fs.writeFileSync(path.join(out,n),s);hashes[n]=sha(s);}
  fs.copyFileSync(path.join(root,'docs/handoffs/LIVE_V9_ORDER_NET_NEED_20261211.md'),path.join(out,'INSTALL.md'));
  const manifest={release:'LIVE-20261211-V9',parent:'LIVE-20261211-V8',policy_sha256:c.RTR_PRODUCTION_PROFILE_.policy_sha256,files,changed_since_v8:['01_router.gs','42_api_v1_recommendation_workspace.gs','63_api_v1_system_health.gs'],sha256:hashes,bundle_rebuilt:false,cloud_deployed_by_agent:false,business_writes:0};
  fs.writeFileSync(path.join(out,'MANIFEST.json'),JSON.stringify(manifest,null,2));
  const p='assets/tests/fixtures/shipment-progress-20261210.json',fixture=JSON.parse(read(p));
  fixture.release=manifest.release;
  for(const n of Object.keys(fixture.normalized_sha256))fixture.normalized_sha256[n]=sha(read(gs+n));
  put(p,JSON.stringify(fixture,null,2)+'\n');
  console.log(JSON.stringify({out,files:files.length,policy_sha256:manifest.policy_sha256}));
}
