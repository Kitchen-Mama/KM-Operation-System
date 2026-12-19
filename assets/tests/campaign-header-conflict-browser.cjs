'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {world}=require('./campaign-builder.test.cjs');
const C=require('../js/core/campaign-builder');
const {chromium}=require(require.resolve('playwright',{paths:[process.env.KM_NODE_MODULES||'C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1130-87-0_26.1130.87.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules']}));
const scope={marketplace_id:'CA-TEST',company:'ResTW',country:'CA',marketplace:'Amazon',promotion_type:'Best Deal',event_flag:'Normal',start_date:'2027-01-25',end_date:'2027-01-31'};
const oldSkus=['OLD-A','OLD-B','OLD-C','OLD-D','OLD-E'];
const newSkus=['NEW-Q','NEW-R','NEW-W','NEW-Z'];
function fixture(){
 const h=world(),skus=oldSkus.concat(newSkus),price=sku=>sku==='NEW-Q'?120:sku.startsWith('NEW-')?100:80;
 h.sheet('marketplaces',['marketplace_id','company','country','marketplace','status'],[{...scope,status:'active'}]);
 h.sheet('marketplace_skus',['marketplace_sku_id','company','country','marketplace','sku','marketplace_sku_status'],skus.map(sku=>({...scope,sku,marketplace_sku_id:'M-'+sku,marketplace_sku_status:'active'})));
 h.sheet('sku_details',['sku','series','category'],skus.map(sku=>({sku,series:sku.split('-')[0],category:'Synthetic category'})));
 h.sheet('pricing_list',['marketplace_sku_id','regular_price','resolvedRegularPrice','currency'],skus.map(sku=>({marketplace_sku_id:'M-'+sku,regular_price:price(sku),resolvedRegularPrice:price(sku),currency:'CAD'})));
 const old=h.c.Utilities.formatDate;h.c.Utilities.formatDate=(date,tz,p)=>p==='yyyy-MM-dd'?'2026-12-19':old(date,tz,p);
 const seed=()=>{const r=h.call({builder_version:C.VERSION,request_id:'SEED-EXISTING-HEADER',scope:{...scope,campaign_name:'Existing CA campaign'},lines:oldSkus.map(sku=>({sku,marketplace_sku_id:'M-'+sku,regular_price:price(sku),price_units:'CAD',promo_price:72,fc_qty:7}))});assert.equal(r.success,true,JSON.stringify(r));};
 return {h,seed};
}

test('real Campaign dialog handles different names, races and unknown outcomes without production writes',async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  for(const width of [1440,390,320]){
   const {h,seed}=fixture();seed();let saves=0,reads=0,failRead=false,unknown=false,lastBody;
   const oldHeader=JSON.stringify(h.rows('campaigns')),oldEvents=JSON.stringify(h.rows('fc_special_events'));
   const page=await browser.newPage({viewport:{width,height:width===1440?1000:844}}),errors=[],dialogs=[];let accept=false;
   page.on('pageerror',e=>errors.push(e.message));page.on('dialog',async d=>{dialogs.push(d.message());await(accept?d.accept():d.dismiss());});
   await page.route('https://campaign.test/**',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><body style="font-family:Arial">'}));
   await page.goto('https://campaign.test/');await page.addStyleTag({content:fs.readFileSync('assets/css/pages/campaign-builder.css','utf8')});
   await page.exposeFunction('readFixture',s=>{reads++;return failRead?{success:false,error:'Read unavailable'}:JSON.parse(h.c.handleCampaignBuilderGet_({scope:s}).getContent());});
   await page.exposeFunction('saveFixture',b=>{saves++;lastBody=b;const r=h.call(b);return unknown?{success:false,error:{message:'Response lost'}}:r.success?r:{success:false,error:{message:r.error,details:{zero_write:r.writes_performed===0,issues:r.issues}}};});
   await page.exposeFunction('statusFixture',id=>JSON.parse(h.c.handleCampaignBuilderStatus_({request_id:id}).getContent()));
   await page.addScriptTag({content:fs.readFileSync('assets/js/core/campaign-builder.js','utf8')});
   await page.evaluate(()=>{KM.DB={getCampaignBuilder:readFixture,saveCampaignBundle:saveFixture,getCampaignBuilderStatus:statusFixture};});
   await page.addScriptTag({content:fs.readFileSync('assets/js/utils/campaign-builder.js','utf8')});
   const q=id=>page.locator('[data-cb="'+id+'"]');
   await page.evaluate(scope=>KM.campaignBuilder.open({origin:'promotion',scope,lockScope:true}),scope);
   await page.waitForFunction(()=>!document.querySelector('[data-cb="type"]').disabled);
   await q('name').fill('New series campaign');await q('type').selectOption('Best Deal');await q('start').fill(scope.start_date);await q('end').fill(scope.end_date);
   await page.locator('input[name="cb-mode"][value="batch"]').check();await q('series').selectOption('NEW');await q('build').click();
   await q('discount').fill('10');await q('discount-apply').click();
   for(const [i,qty]of [2,3,4,5].entries())await page.locator('[data-field="newFc"]').nth(i).fill(String(qty));
   failRead=true;await q('review').click();await page.waitForFunction(()=>document.querySelector('[data-cb="status"]').textContent.includes('Read unavailable'));
   assert.equal(await q('save').isVisible(),false);assert.equal(saves,0);assert.equal(await page.locator('[data-row]').count(),4);failRead=false;
   await q('review').click();await q('save').waitFor({state:'visible'});
   assert.match(await q('preview').innerText(),/existing campaign "Existing CA campaign"/);assert.match(await q('preview').innerText(),/4 SKUs \/ 14 FC/);
   assert.match(await q('preview').innerText(),/New series campaign.*will not create a separate campaign/);
   assert.equal(await q('country').isDisabled(),true);assert.equal(await q('site').isDisabled(),true);assert(reads>=3);
   await q('save').click();assert.equal(saves,0);assert.equal(h.rows('campaign_sku_lines').length,5);assert.match(dialogs[0],/Existing campaign name, dates and SKU rows stay unchanged/);
   const id=h.rows('campaigns')[0].campaign_id;h.put('campaigns','campaign_id',id,'campaign_name','Renamed concurrently');accept=true;
   await q('save').click();await page.waitForFunction(()=>document.querySelector('[data-cb="status"]').textContent.includes('Nothing was written'));
   assert.equal(saves,1);assert.equal(h.rows('campaign_sku_lines').length,5);assert.equal(await q('save').isVisible(),false);
   assert.equal(await page.locator('[data-field="newFc"]').first().inputValue(),'2');
   h.put('campaigns','campaign_id',id,'campaign_name','Existing CA campaign');
   await q('review').click();await q('save').waitFor({state:'visible'});await q('preview').scrollIntoViewIfNeeded();
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   assert.equal(await q('preview').evaluate(e=>e.scrollWidth<=e.clientWidth),true);
   assert.equal(await q('save').evaluate(e=>e.scrollWidth<=e.clientWidth),true);
   if(process.env.CAMPAIGN_ARTIFACTS){fs.mkdirSync(process.env.CAMPAIGN_ARTIFACTS,{recursive:true});await page.screenshot({path:path.join(process.env.CAMPAIGN_ARTIFACTS,'preview-'+width+'.png')});}
   unknown=true;await q('save').click();await page.waitForFunction(()=>document.querySelector('[data-cb="status"]').textContent.includes('Outcome unconfirmed'));
   assert.equal(saves,2);assert.equal(await q('save').isDisabled(),true);assert.equal(h.rows('campaigns').length,1);assert.equal(JSON.stringify(h.rows('campaigns')),oldHeader);
   assert.equal(JSON.stringify(h.rows('fc_special_events').slice(0,5)),oldEvents);assert.equal(h.rows('campaign_sku_lines').length,9);
   assert.equal(h.rows('fc_special_events').length,9);assert.equal(h.rows('fc_special_events').reduce((n,r)=>n+r.fc_qty,0),49);
   assert.equal(lastBody.scope.append_campaign_id,id);assert.equal(lastBody.scope.campaign_name,'Existing CA campaign');assert.deepEqual(lastBody.lines.map(r=>r.promo_price),[108,90,90,90]);
   await q('check').click();await page.waitForFunction(()=>document.querySelector('[data-cb="status"]').textContent.startsWith('Saved:'));assert.equal(saves,2);assert.equal(h.rows('fc_special_events').length,9);
   assert.deepEqual(errors,[]);await page.close();
  }
 }finally{await browser.close();}
});
