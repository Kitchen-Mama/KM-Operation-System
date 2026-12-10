'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),gs='assets/specs/active/apps-script/',read=p=>fs.readFileSync(path.join(root,p),'utf8').replace(/\r\n/g,'\n'),put=(p,s)=>fs.writeFileSync(path.join(root,p),s),sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const parent='57a36c04db26a8f217fb9ff8cf123d7d602208a95808bbfd4bc4f59298dff91e';
if(process.argv.includes('--prepare')){
 for(const file of ['01_router.gs','42_api_v1_recommendation_workspace.gs','43_api_v1_gap_materialization.gs','63_api_v1_system_health.gs']){const p=gs+file,s=read(p);assert(s.includes('STOCK18FC1'));put(p,s.replaceAll('STOCK18FC1','STOCK18FCZERO1'));}
 const wp=gs+'42_api_v1_recommendation_workspace.gs',ws=read(wp),anchor="horizonFormula: calc.siteInventoryDaily ? 'SITE_DAILY_V2' : null,";assert(ws.includes(anchor));put(wp,ws.replace(anchor,anchor+" missingForecastPolicy: calc.siteInventoryDaily ? 'ZERO_FOR_SITE_DAILY' : null,"));
 for(const p of ['assets/js/app.js','index.html','assets/tests/overseas-stock-view-live-20261210.test.cjs'])put(p,read(p).replaceAll('stock18fc-live-20261210','live-v7-20261210').replaceAll('horizonBasis.siteDaily.stock18fc.v1','horizonBasis.siteDaily.stock18fc.zero.v2'));
 put('assets/js/pages/inventory-replenishment.js',read('assets/js/pages/inventory-replenishment.js').replaceAll('horizonBasis.siteDaily.stock18fc.v1','horizonBasis.siteDaily.stock18fc.zero.v2'));
 const c={};vm.runInNewContext(read(gs+'01_router.gs'),c);const policy={...c.RTR_PRODUCTION_PROFILE_};assert.equal(policy.policy_sha256,parent);delete policy.policy_sha256;const hash=sha(JSON.stringify(policy));
 put(gs+'01_router.gs',read(gs+'01_router.gs').replace(parent,hash));put('production-config.js',read('production-config.js').replace(parent,hash));
 const p='assets/specs/active/po-main-release-policy.json',manifest=JSON.parse(read(p));assert.equal(manifest.policy_sha256,parent);manifest.policy_sha256=hash;manifest.fc_zero_release={parent_policy_sha256:parent,missing_forecast:'ZERO_FOR_SITE_DAILY',schema_changes:false,allowed_added:[]};put(p,JSON.stringify(manifest,null,2)+'\n');
 let g=read('production-guard.js');g=g.replace("    var preStockPolicy =", "    var preFcZeroPolicy = '"+parent+"';\n    var preFcZeroActions = Object.freeze("+JSON.stringify(policy.allowed)+");\n    var preStockPolicy =");
 g=g.replace('p.policy_sha256 !== C.policy_sha256 && p.policy_sha256 !== preStockPolicy','p.policy_sha256 !== C.policy_sha256 && p.policy_sha256 !== preFcZeroPolicy && p.policy_sha256 !== preStockPolicy');
 g=g.replace('G.identity.policy_sha256 === C.policy_sha256 && G.identity.order_planning_ai_plan_enabled === true','(G.identity.policy_sha256 === C.policy_sha256 || G.identity.policy_sha256 === preFcZeroPolicy) && G.identity.order_planning_ai_plan_enabled === true');
 const gate="        if (G.verdict === 'VERIFIED' && G.identity && (G.identity.policy_sha256 === preOrderAiPolicy";assert(g.includes(gate));g=g.replace(gate,"        if (G.verdict === 'VERIFIED' && G.identity && G.identity.policy_sha256 === preFcZeroPolicy) return preFcZeroActions.indexOf(a) >= 0;\n"+gate);put('production-guard.js',g);
 console.log(JSON.stringify({prepared:true,policy_sha256:hash}));
}else{
 const out=path.join(root,'output/live-v7-20261210/GS-UPDATE');assert(!fs.existsSync(out),'Refuse overwrite');
 const c={};vm.runInNewContext(read(gs+'01_router.gs'),c);const profile={...c.RTR_PRODUCTION_PROFILE_};delete profile.policy_sha256;assert.equal(sha(JSON.stringify(profile)),c.RTR_PRODUCTION_PROFILE_.policy_sha256);
 const files=['01_router.gs','13_procurement_handlers.gs','32_shipment_line_allocation_handlers.gs','34_shipment_final_output_handlers.gs','39_document_runtime_service.gs','42_api_v1_recommendation_workspace.gs','43_api_v1_gap_materialization.gs','63_api_v1_system_health.gs','89_api_v1_shipment_confirm_job.gs','90_generated_supply_planning_bundle.gs','94_live_confirm_install_schedule.gs','97_owner_readonly_shipment_automation_report.gs'];
 fs.mkdirSync(out,{recursive:true});const hashes={};for(const n of files){const s=read(gs+n);new vm.Script(s);fs.writeFileSync(path.join(out,n),s);hashes[n]=sha(s);}
 fs.copyFileSync(path.join(root,'docs/handoffs/LIVE_V7_20261210.md'),path.join(out,'INSTALL.md'));
 fs.writeFileSync(path.join(out,'MANIFEST.json'),JSON.stringify({release:'LIVE-20261210-V7',supersedes:'PO-STOCK-AUTOMATION-LIVE-20261210-V6',policy_sha256:c.RTR_PRODUCTION_PROFILE_.policy_sha256,files,sha256:hashes,cloud_deployed_by_agent:false,business_jobs_run_by_agent:0,db_schema_changes:false},null,2));
 const p='assets/tests/fixtures/shipment-progress-20261210.json',fixture=JSON.parse(read(p));fixture.release='LIVE-20261210-V7';for(const n of Object.keys(fixture.normalized_sha256))fixture.normalized_sha256[n]=sha(read(gs+n));put(p,JSON.stringify(fixture,null,2)+'\n');
 console.log(JSON.stringify({out,files:files.length,changed_since_v6:['01','39','42','43','63']}));
}
