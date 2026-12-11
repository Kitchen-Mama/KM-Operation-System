'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),gs='assets/specs/active/apps-script/';
const read=p=>fs.readFileSync(path.join(root,p),'utf8').replace(/\r\n/g,'\n');
const put=(p,s)=>fs.writeFileSync(path.join(root,p),s),sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const parent='e981ba275eb714616423d8648e03208f63c33039c9eee5642ff7b48962087a1f';
const changes={SKU_CONDITION_BUILD_:'03_master_data_handlers.gs',FCREG_BUILD_VERSION_:'04_marketplace_forecast_import.gs',PROC_BUILD_VERSION_:'13_procurement_handlers.gs',RECO_WS_BUILD_VERSION_:'42_api_v1_recommendation_workspace.gs',GAP_MAT_BUILD_VERSION_:'43_api_v1_gap_materialization.gs',APL_BUILD_VERSION_:'56_api_v1_ai_plan_first_layer.gs',WAP_BUILD_VERSION_:'61_api_v1_weekly_ai_plan.gs'};
if(process.argv.includes('--refresh')){
 const c={};vm.runInNewContext(read(gs+'01_router.gs'),c);const profile=JSON.parse(JSON.stringify(c.RTR_PRODUCTION_PROFILE_));const old=profile.policy_sha256;delete profile.policy_sha256;profile.policy_sha256=sha(JSON.stringify(profile));
 put(gs+'01_router.gs',read(gs+'01_router.gs').replace(/var RTR_PRODUCTION_PROFILE_ = \{[\s\S]*?\n\};/,'var RTR_PRODUCTION_PROFILE_ = '+JSON.stringify(profile,null,2)+';'));
 put('production-config.js',read('production-config.js').replace(old,profile.policy_sha256));
 const p='assets/specs/active/po-main-release-policy.json',policy=JSON.parse(read(p));assert.equal(policy.policy_sha256,old);policy.policy_sha256=profile.policy_sha256;put(p,JSON.stringify(policy,null,2)+'\n');console.log('POLICY_REFRESHED '+profile.policy_sha256);
}else if(process.argv.includes('--prepare')){
 const c={};vm.runInNewContext(read(gs+'01_router.gs'),c);const profile=JSON.parse(JSON.stringify(c.RTR_PRODUCTION_PROFILE_));
 assert.equal(profile.policy_sha256,parent,'One-shot preparation requires exact V9');
 const health={};vm.runInNewContext(read(gs+'63_api_v1_system_health.gs'),health);
 for(const [symbol,file] of Object.entries(changes)){
  const pin=profile.module_stamps.find(x=>x.symbol===symbol);assert(pin,symbol);
  const next=symbol==='SKU_CONDITION_BUILD_'?'MARKETPLACE-SKU-CONDITION-20261211-V2':symbol==='FCREG_BUILD_VERSION_'?'F1-7N-FC-1B-E3-R4-A2-R1-R6-R7-R73':pin.expected+'-LISTINGFC2';
  const pattern=new RegExp('(var '+symbol+' = [\"\x27])[^\"\x27]+([\"\x27];)');
  const source=read(gs+file);assert(pattern.test(source),file);put(gs+file,source.replace(pattern,'$1'+next+'$2'));pin.expected=next;
  const hp=health.SYS_MODULE_BUILD_STAMPS_.find(x=>x.symbol===symbol);assert(hp,symbol);hp.expected=next;
 }
 profile.module_stamps.push({symbol:'FCR_LISTING_BUILD_',expected:'FC-RAW-NEW-LISTING-20261211-V2',optional:false});
 health.SYS_MODULE_BUILD_STAMPS_.push({file:'53_api_v1_fc_summary_raw_owner.gs',symbol:'FCR_LISTING_BUILD_',expected:'FC-RAW-NEW-LISTING-20261211-V2',owns:'Listing-bound FC: New-only ordinary procurement raw demand'});
 put(gs+'63_api_v1_system_health.gs',read(gs+'63_api_v1_system_health.gs').replace(/var SYS_MODULE_BUILD_STAMPS_ = \[[\s\S]*?\n\];/,'var SYS_MODULE_BUILD_STAMPS_ = '+JSON.stringify(health.SYS_MODULE_BUILD_STAMPS_,null,2)+';'));
 for(const file of [gs+'42_api_v1_recommendation_workspace.gs',gs+'43_api_v1_gap_materialization.gs','assets/js/pages/inventory-replenishment.js'])put(file,read(file).replaceAll('SKU_CONDITION_V1','MARKETPLACE_SKU_CONDITION_V2').replaceAll('CONDITION=SKU_V1','CONDITION=MPSKU_V2').replaceAll('horizonBasis.siteDaily.refurb.v3','horizonBasis.siteDaily.listing.v4'));
 delete profile.policy_sha256;const hash=sha(JSON.stringify(profile));profile.policy_sha256=hash;
 put(gs+'01_router.gs',read(gs+'01_router.gs').replace(/var RTR_PRODUCTION_PROFILE_ = \{[\s\S]*?\n\};/,'var RTR_PRODUCTION_PROFILE_ = '+JSON.stringify(profile,null,2)+';'));
 put('production-config.js',read('production-config.js').replace(parent,hash));
 const policy=JSON.parse(read('assets/specs/active/po-main-release-policy.json'));assert.equal(policy.policy_sha256,parent);policy.policy_sha256=hash;
 policy.listing_fc_release={parent_policy_sha256:parent,allowed_added:[],reads_added:[],binding_key:['year','marketplace_sku_id'],schema_changes:['marketplace_skus.inventory_condition','sku_details.legacy_inventory_condition (retired, hidden)','fc_regular_forecast.marketplace_sku_id/site_sku/inventory_condition/forecast_binding_status'],like_new_planning_writes_enabled:false};
 put('assets/specs/active/po-main-release-policy.json',JSON.stringify(policy,null,2)+'\n');
 let guard=read('production-guard.js').replace('    var preMonthlySupplyPolicy =',"    var preListingFcPolicy = '"+parent+"';\n    var preMonthlySupplyPolicy =");
 guard=guard.replaceAll('p.policy_sha256 !== C.policy_sha256 &&','p.policy_sha256 !== C.policy_sha256 && p.policy_sha256 !== preListingFcPolicy &&').replaceAll('G.identity.policy_sha256 === preMonthlySupplyPolicy','(G.identity.policy_sha256 === preMonthlySupplyPolicy || G.identity.policy_sha256 === preListingFcPolicy)');put('production-guard.js',guard);
 let index=read('index.html');for(const file of ['production-config.js','production-guard.js','assets/js/api/operation-system-db-api.js','assets/js/utils/inventory-compat.js','assets/js/pages/sku-details.js','assets/js/pages/request-order.js','assets/js/pages/fc-summary.js','assets/js/app.js']){const re=new RegExp(file.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\?v=[^\"]+','g');index=index.replace(re,file+'?v=live-v10-20261211');}put('index.html',index);
 put('assets/js/app.js',read('assets/js/app.js').replace('inventory-replenishment.js?v=live-v8-20261211','inventory-replenishment.js?v=live-v10-20261211').replaceAll('assets/html/pages/inventory-replenishment.html\x27','assets/html/pages/inventory-replenishment.html?v=live-v10-20261211\x27'));
 put('assets/js/pages/inventory-replenishment.js',read('assets/js/pages/inventory-replenishment.js').replaceAll('assets/html/pages/inventory-replenishment.html\x27','assets/html/pages/inventory-replenishment.html?v=live-v10-20261211\x27'));
 console.log(JSON.stringify({prepared:true,policy_sha256:hash}));
}else{
 const out=path.join(root,'output/live-v10-20261211/GS-UPDATE');assert(!fs.existsSync(out)||process.argv.includes('--refresh-package'),'Refuse overwrite without --refresh-package');
 const c={};vm.runInNewContext(read(gs+'01_router.gs'),c);const profile={...c.RTR_PRODUCTION_PROFILE_};delete profile.policy_sha256;assert.equal(sha(JSON.stringify(profile)),c.RTR_PRODUCTION_PROFILE_.policy_sha256);
 const files=['01_router.gs','03_master_data_handlers.gs','04_marketplace_forecast_import.gs','13_procurement_handlers.gs','32_shipment_line_allocation_handlers.gs','34_shipment_final_output_handlers.gs','39_document_runtime_service.gs','42_api_v1_recommendation_workspace.gs','43_api_v1_gap_materialization.gs','46_api_v1_gap_materialization_job.gs','53_api_v1_fc_summary_raw_owner.gs','56_api_v1_ai_plan_first_layer.gs','61_api_v1_weekly_ai_plan.gs','63_api_v1_system_health.gs','89_api_v1_shipment_confirm_job.gs','90_generated_supply_planning_bundle.gs','94_live_confirm_install_schedule.gs','97_owner_readonly_shipment_automation_report.gs'];
 fs.mkdirSync(out,{recursive:true});const hashes={};for(const n of files){const s=read(gs+n);new vm.Script(s);fs.writeFileSync(path.join(out,n),s);hashes[n]=sha(s);}
 fs.copyFileSync(path.join(root,'docs/handoffs/LIVE_V10_LISTING_FC_20261211.md'),path.join(out,'INSTALL.md'));
 const manifest={release:'LIVE-20261211-V10',parent:'LIVE-20261211-V9',policy_sha256:c.RTR_PRODUCTION_PROFILE_.policy_sha256,files,sha256:hashes,bundle_rebuilt:true,cloud_deployed_by_agent:false,business_writes:0,schema_migration:{bound:1115,review_required:6,original_fc_cells_changed:0}};
 fs.writeFileSync(path.join(out,'MANIFEST.json'),JSON.stringify(manifest,null,2));
 const p='assets/tests/fixtures/shipment-progress-20261210.json',fixture=JSON.parse(read(p));fixture.release=manifest.release;for(const n of Object.keys(fixture.normalized_sha256))fixture.normalized_sha256[n]=sha(read(gs+n));put(p,JSON.stringify(fixture,null,2)+'\n');console.log(JSON.stringify({out,files:files.length,policy_sha256:manifest.policy_sha256}));
}
