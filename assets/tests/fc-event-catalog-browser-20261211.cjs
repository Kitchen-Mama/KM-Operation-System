'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),{world,body,row}=require('./campaign-builder.test.cjs');
const runtime=process.env.KM_NODE_MODULES;
const {chromium}=require(require.resolve('playwright',{paths:runtime?[runtime]:[]}));
const out='output/planning-campaign-tracking-20261211';let checks=0;
function ok(v,label){assert(v,label);checks++;console.log('PASS '+label);}
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});fs.mkdirSync(out,{recursive:true});
 try{for(const width of [1440,390]){
  const h=world(),b=body();b.scope={...b.scope,campaign_name:'Custom saved event',event_flag:'Spring Deal',start_date:'2027-03-22',end_date:'2027-03-26'};b.lines=[row('A')];assert(h.call(b).success);
  const cid=h.rows('campaigns')[0].campaign_id;
  h.put('campaigns','campaign_id',cid,'promotion_type','Spring Deal');
  const beforeA=JSON.stringify(h.rows('fc_special_events')),beforeLine=JSON.stringify(h.rows('campaign_sku_lines'));
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[],writes=[];
  page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>r.abort());
  await page.exposeFunction('catalogRead',s=>JSON.parse(h.c.handleCampaignBuilderGet_({scope:s}).getContent()));
  await page.exposeFunction('canonicalSave',p=>{writes.push({name:'campaign.builder.save',p});return h.call(p);});
  await page.exposeFunction('fixtureWrite',(name,p)=>{writes.push({name,p});const result=JSON.parse(h.c[name](p).getContent());if(!result.success)throw Error(JSON.stringify(result));return name==='handleImportFcSpecialEventsBatch_'?result:result.data;});
  await page.setContent('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">'+fs.readFileSync('assets/html/pages/fc-summary.html','utf8'));
  for(const p of ['assets/css/base.css','assets/css/components.css','assets/css/layout.css','assets/css/responsive-foundation.css','assets/css/pages/fc-overview.css'])await page.addStyleTag({content:fs.readFileSync(p,'utf8')});
  await page.addStyleTag({content:'*{box-sizing:border-box}body{margin:0;font:14px Arial}'});
  await page.evaluate(()=>{window.KM={lifecycle:{register(){}},DemoData:{isEnabled:()=>false}};window.alerts=[];window.alert=s=>alerts.push(s);window.confirm=()=>true;});
  await page.addScriptTag({content:fs.readFileSync('assets/js/api/operation-system-db-api.js','utf8')});
  await page.addScriptTag({content:fs.readFileSync('assets/js/core/campaign-builder.js','utf8')});
  await page.addScriptTag({content:fs.readFileSync('assets/js/pages/fc-summary.js','utf8')});
  const raw={};for(const n of ['marketplaces','marketplace_skus','sku_details','pricing_list','campaigns','campaign_sku_lines','fc_special_events'])raw[n]=h.rows(n);
  await page.evaluate(raw=>{
   window._opDbCache=normalizeOperationDb(raw);
   _fcWorkspaceMode_=()=>false;_fcEffectiveWorkspace=()=>false;_fcUseDb=()=>true;_fcPrereqNeeded_=()=>false;
   _fcActiveSkuCatalog_.data={marketplaces:_opDbCache.marketplaces,rows:_opDbCache.marketplaceSkus};
   // Deliberately simulate the report's unrelated SKU/year slice. The picker must not use it.
   _fcReadModel={fcSpecialEvents:[]};_fcHas_=k=>k==='fcSpecialEvents';
   KM.DB.getCampaignBuilder=catalogRead;
   KM.DB.envId=()=> 'isolated-fixture';KM.DB.saveCampaignBundle=canonicalSave;
   KM.DB.upsertCampaign=p=>fixtureWrite('handleUpsertCampaign_',p);
   KM.DB.upsertCampaignSkuLines=p=>fixtureWrite('handleUpsertCampaignSkuLines_',p);
   KM.DB.importFcSpecialEventsBatch=(rows,options)=>fixtureWrite('handleImportFcSpecialEventsBatch_',Object.assign({rows},options));
   _fcReceipt_=()=>{};_fcAfterWriteScoped_=()=>{window.saved=true;};_fcBuilderFailure_=e=>{window.failure=e.message;};
   document.getElementById('fc-summary-section').classList.add('active');
   fcTargetYear=2026;_evtOpenLegacyModal_();
  },raw);
  await page.waitForFunction(()=>_evtCatalog_.state==='READY');
  ok(await page.locator('#event-existing-select option').count()===2,width+' saved event appears despite empty report slice and different target year');
  await page.evaluate(()=>{var c=_evtCatalog_.data.campaigns[0];_evtCatalog_.data.campaigns.push(Object.assign({},c,{campaignId:'EMPTY',raw:Object.assign({},c.raw,{campaign_id:'EMPTY',campaign_name:'No forecast yet'})}));_evtPopulateExistingSelect();});
  ok(await page.locator('#event-existing-select option[value="EMPTY"]').count()===1,width+' saved header with no FC rows is selectable');
  await page.evaluate(()=>{_evtCatalog_.data.campaigns.pop();_evtPopulateExistingSelect();});
  ok(writes.length===0,width+' opening and catalogue reads have zero business writes');
  await page.locator('#event-existing-select').selectOption(cid);
  ok(await page.locator('#event-target-year').inputValue()==='2027',width+' selecting an event loads its actual year');
  ok(await page.locator('#event-sku-rows .evt-sku').inputValue()==='A',width+' stored SKU hydrated');
  ok(await page.locator('#event-promotion-type').inputValue()==='Spring Deal',width+' historical promotion type retained');
  await page.locator('#event-append-skus-btn').click();
  await page.locator('#event-sku-rows .evt-sku').fill('B');await page.locator('#event-sku-rows .evt-sku').dispatchEvent('change');
  await page.locator('#event-sku-rows .evt-deal').fill('80');await page.locator('#event-sku-rows .evt-fc').fill('75');
  ok(await page.locator('#event-sku-rows .evt-fc').evaluate(n=>n.getBoundingClientRect().width>=70)&&await page.locator('#event-window-confirm-row').isHidden(),width+' readable forecast input and immutable append-only period');
  await page.screenshot({path:out+'/event-append-'+width+'.png',fullPage:true});
  await page.evaluate(()=>saveEventUpdate());
  ok(await page.evaluate(()=>!!window.saved),width+' append succeeds through actual page and GS handlers: '+await page.evaluate(()=>JSON.stringify({alerts,failure:window.failure})));
  ok(h.rows('campaigns').length===1&&h.rows('campaigns')[0].campaign_id===cid&&h.rows('campaigns')[0].campaign_name==='Custom saved event',width+' original campaign identity and name remain');
  ok(h.rows('campaign_sku_lines').length===2&&h.rows('fc_special_events').length===2,width+' new SKU and linked FC created');
  ok(JSON.stringify([h.rows('fc_special_events')[0]])===beforeA&&JSON.stringify([h.rows('campaign_sku_lines')[0]])===beforeLine,width+' existing SKU price and forecast unchanged');
  ok(writes.length===1&&writes[0].name==='campaign.builder.save',width+' append is one journaled command, not three staged writes');
  await page.evaluate(()=>{window.saved=false;});await page.evaluate(()=>saveEventUpdate());
  // The backend also refuses stale duplicate appends; no duplicate graph can appear.
  ok(h.rows('campaign_sku_lines').length===2&&h.rows('fc_special_events').length===2,width+' repeat append cannot duplicate the graph');
  await page.evaluate(async()=>{KM.DB.getCampaignBuilder=async()=>{throw Error('Fixture read unavailable');};await _evtRefreshCatalog_();});
  ok(await page.locator('#event-existing-select').isDisabled()&&await page.locator('#event-catalog-retry').isVisible(),width+' failed catalogue read is unavailable with Retry, never false empty');
  ok(!errors.length,width+' no browser errors '+JSON.stringify(errors));
  await page.close();
 }}finally{await browser.close();}
 console.log('FC_EVENT_CATALOG_BROWSER_PASS '+checks+' live_business_writes=0');
})().catch(e=>{console.error(e);process.exitCode=1;});
