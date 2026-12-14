'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const H=require('./po-main-core-helpers.cjs');
const {chromium}=require(require.resolve('playwright',{paths:[process.env.KM_NODE_MODULES]}));
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});let checks=0;
 try{for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:950}});
  await page.route('**/*',r=>r.abort());
  await page.setContent(H.read('assets/html/pages/fc-summary.html'));
  for(const p of ['assets/css/base.css','assets/css/components.css','assets/css/layout.css','assets/css/responsive-foundation.css','assets/css/pages/fc-overview.css'])await page.addStyleTag({content:H.read(p)});
  await page.addScriptTag({content:H.read('assets/js/core/campaign-builder.js')});
  const source=H.read('assets/js/pages/fc-summary.js'), fn=H.parser().parse(source,{ecmaVersion:2022}).body.find(n=>n.type==='FunctionDeclaration'&&n.id.name==='saveEventUpdate');
  await page.addScriptTag({content:source.slice(fn.start,fn.end)});
  await page.evaluate(()=>{
   window.alerts=[];window.alert=s=>alerts.push(s);
   window._evtSelectedSite=()=>({company:'KM',country:'US',marketplace:'Target Plus'});
   window._fcResolveMarketplaceKey=s=>s;window._evtComposePeriod=()=>'';window._evtEventMonthIdx=()=>0;
   window._evtMode=()=> 'single';window._evtEditingActive_=()=>false;window._evtShowPeriodError=()=>{};
   window.savedCore=KM.campaignBuilderCore;
   document.getElementById('fc-summary-section').style.display='block';
   const m=document.getElementById('fc-add-event-modal');m.style.display='flex';m.classList.add('active');
  });
  const select=page.locator('#event-promotion-type');
  for(const value of ['Promotion','Best Deal','Lightning Deal','Coupon','Price Discount','Prime Exclusive Discount']){
   await select.selectOption(value);await page.evaluate(()=>{alerts=[];return saveEventUpdate();});
   assert.equal(await page.evaluate(()=>alerts[0]),'Event Start Date and Event End Date are required.');checks++;
  }
  await select.selectOption('Promotion');
  await page.evaluate(()=>{alerts=[];KM.campaignBuilderCore={...savedCore,TYPES:savedCore.TYPES.filter(x=>x!=='Promotion')};return saveEventUpdate();});
  assert.match(await page.evaluate(()=>alerts[0]),/not supported by the loaded campaign module/);checks++;
  await page.evaluate(()=>{alerts=[];delete KM.campaignBuilderCore;return saveEventUpdate();});
  assert.match(await page.evaluate(()=>alerts[0]),/options could not be loaded/);checks++;
  await select.selectOption('');await page.evaluate(()=>{alerts=[];return saveEventUpdate();});
  assert.equal(await page.evaluate(()=>alerts[0]),'Promotion Type is required.');checks++;
  await page.evaluate(()=>{KM.campaignBuilderCore=savedCore;});await select.selectOption('Promotion');
  const out=process.env.KM_TEST_OUTPUT || 'output/factory-promotion-targetplus-20261214';
  fs.mkdirSync(out,{recursive:true});
  await page.screenshot({path:out+'/promotion-'+width+'.png',fullPage:true});
  await page.close();
 }}finally{await browser.close();}
 console.log('PROMOTION_LABEL_BROWSER_PASS '+checks+'; network blocked; writes=0');
})().catch(e=>{console.error(e);process.exitCode=1;});
