'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),{parts}=require('./helpers/write-command-flight-world.cjs');
const {chromium}=require(require.resolve('playwright',{paths:[process.env.KM_NODE_MODULES]}));
const fixture=new Function('MKT_ID','MKT2_ID','skuOf',parts(fs.readFileSync('assets/tests/_cp2s-r2-inplace-dom-runner.js','utf8'),['fixtureWorkspace','recoLines'])+';return {fixtureWorkspace,recoLines};')('US-A','OTHER',i=>'SKU-'+i);
const raw=fixture.fixtureWorkspace(2,false);
raw.marketplace_skus.forEach(r=>{r.replenishment_model='forecast_driven';});
for(const rows of Object.values(raw)) for(const r of rows) for(const k of Object.keys(r)) if(r[k]==='Amazon')r[k]='Target Plus';
const c=vm.createContext({});vm.runInContext(fs.readFileSync('assets/specs/active/apps-script/60_api_v1_inventory_replenishment_workspace.gs','utf8'),c);
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});fs.mkdirSync('output/live-v10-20261211/screenshots',{recursive:true});let checks=0;
 try{for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>r.abort());
  await page.setContent('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">'+fs.readFileSync('assets/html/pages/inventory-replenishment.html','utf8'));
  for(const css of ['base.css','components.css','layout.css','responsive-foundation.css','pages/inventory-replenishment.css'])await page.addStyleTag({content:fs.readFileSync('assets/css/'+css,'utf8')});
  await page.addStyleTag({content:'body{margin:0;background:white}.module-section{display:block}#ops-section{padding:12px}'});
  await page.exposeFunction('sourceWorkspace',p=>JSON.parse(JSON.stringify(c.sirWorkspaceBuild_(raw,p))));
  await page.evaluate(()=>{window.KM_PRODUCTION_CONFIG_={endpoint:'https://script.google.com/macros/s/FIXTURE/exec'};window.KM={lifecycle:{register(){}}};window.calls=[];window.revision='same-source';window.epoch={planning:0,exposure:0};window.gap=57;window.qty=80;});
  for(const file of ['assets/js/utils/inventory-compat.js','assets/js/core/supply-planning-planning-demand.js','assets/js/core/supply-planning-site-calendar.js','assets/js/core/supply-planning-active-route-classification.js','assets/js/api/operation-system-db-api.js','assets/js/pages/inventory-replenishment.js'])await page.addScriptTag({content:fs.readFileSync(file,'utf8')});
  await page.evaluate(({raw,lines})=>{
   KM.DB.envId=()=> 'fixture';KM.DB.sourceWriteEpoch=()=>epoch;KM.DB.probeSourceRevision=async()=>revision;
   KM.DB.getInventoryReplenishmentGap=async scope=>{calls.push('gap');return {success:true,data:{rows:[{...scope,sku:'SKU-0',calculation_status:'READY',calculation_date:KM.siteCalendar.localDate(Date.now(),'US'),d18_gap_qty:0,d18_suggested_qty:0,d30_gap_qty:0,d30_suggested_qty:0,d45_gap_qty:0,d45_suggested_qty:0,d90_gap_qty:gap,d90_suggested_qty:qty,note:'Replenishment required | CALC D=2026-12-10 AT=2026-12-11T13:41:19 TZ=Asia/Taipei RUN=INV-1 FORMULA=SITE_DAILY_V2 SITE_TZ=America/Los_Angeles ALLOC=WAREHOUSE_STOCK_18D_FC_V1 FC_MISSING=ZERO CONDITION=MPSKU_V2',calculated_at:'2026-12-11 13:41:19'}]},envelope:{meta:{sourceRevision:revision,gapMaterializationHandlerVersion:'dc2-r2-d4'}}};};
   KM.api={workspaceApiActive:()=>true,getWorkspace:async(name,p)=>({success:true,data:name==='recommendation'?{lines}:await sourceWorkspace(p),meta:{sourceRevision:revision,recommendationWorkspaceHandlerVersion:'dc2-r2-f7',horizonFormula:'SITE_DAILY_V2',calculationDate:KM.siteCalendar.localDate(Date.now(),'US'),calculationMonth:'2026-12',planningCycle:'RECO-2026-12'}})};
   _irRegistry={status:'READY',model:_irAdaptScopeRegistry_({marketplaces:raw.marketplaces,countries:['US']}),error:null,seq:1};
   _irReadModel=KM.DB.adaptInventoryReplenishmentWorkspace(raw);_irReadModelAt=Date.now();_irReadModelSource={..._irSourceStamp_(),server:revision};
   _irEffectiveWorkspace=()=>true;_replenDemoOn=()=>false;_irLoadCarrierPlanning_=()=>Promise.resolve();_irBootstrap={mode:'COALESCED'};
   _irSetSelectors_({country:'US',marketplaceId:'US-A'});searchReplenishment();
  },{raw,lines:fixture.recoLines(2,7)});
  await page.waitForFunction(()=>_irSearch.applied?.country==='US'&&_irMatState.loadedOk&&_irRecoState.loadedOk);
  await page.evaluate(()=>toggleReplenRow('SKU-0'));
  await page.waitForFunction(()=>document.querySelector('[data-ir-gap-window="D90"]')?.textContent==='57');
  assert.equal(await page.locator('[data-ir-gap-window="D18"]').innerText(),'0');assert.equal(await page.locator('[data-ir-suggested-window="D90"]').innerText(),'80');checks+=2;
  await page.evaluate(()=>{window.before=calls.length;window.gap=101;window.qty=120;searchReplenishment();});
  await page.waitForFunction(()=>calls.length>before&&_irMatState.loadedOk&&_irMatState.bySku['SKU-0']?.d90_gap_qty===101);
  await page.evaluate(()=>{if(!document.querySelector('[data-ir-gap-window="D90"]'))toggleReplenRow('SKU-0');});
  await page.waitForFunction(()=>document.querySelector('[data-ir-gap-window="D90"]')?.textContent==='101');
  assert.equal(await page.locator('[data-ir-suggested-window="D90"]').innerText(),'120');checks++;
  assert(!((await page.locator('#ops-section').innerText()).includes('Other warning: CALC')));assert.deepEqual(errors,[]);checks+=2;
  await page.screenshot({path:'output/live-v10-20261211/screenshots/target-gap-'+width+'.png',fullPage:true});await page.close();
 }}finally{await browser.close();}
 console.log('TARGET_GAP_BROWSER_PASS '+checks+' checks; network_requests=0 business_writes=0');
})().catch(e=>{console.error(e);process.exitCode=1;});
