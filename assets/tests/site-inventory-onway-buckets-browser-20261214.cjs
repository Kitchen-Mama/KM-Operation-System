'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),H=require('./po-main-core-helpers.cjs');
const {chromium}=require(require.resolve('playwright',{paths:[process.env.KM_NODE_MODULES]}));
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});let checks=0;
 try{for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:900}});await page.route('**/*',r=>r.abort());
  await page.setContent('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><section id="ops-section"></section>');
  for(const p of ['assets/css/base.css','assets/css/components.css','assets/css/pages/inventory-replenishment.css'])await page.addStyleTag({content:H.read(p)});
  await page.addStyleTag({content:'body{margin:0;background:white}#ops-section{display:block;padding:16px}.replen-card{width:100%;max-width:420px;box-sizing:border-box;margin:0 0 16px}'});
  await page.addScriptTag({content:H.read('assets/js/pages/inventory-replenishment.js')});
  const result=await page.evaluate(()=>{
   const b={overdue:0,d0_18:40,d19_30:0,d31_45:60,d45_plus:0,unknown:0};
   const sd={...b,plat:{...b},ovs:{...b}};
   _irExposureStateOf_=()=> 'READY';_irExposureStateForRender_=()=> 'LEGACY';
   const item={shipDisplay:sd,exposureState:'READY'};
   const top=_irOnTheWayCellInner_('unused',item);
   document.getElementById('ops-section').innerHTML='<h3>EU Amazon</h3><div>'+top.html+'</div><article class="replen-card replen-card--shipping">'+_irShipCardInnerHtml_('TEST',item)+'</article><article class="replen-card">'+_irTpOnWayHtml_('TEST',item)+'</article>';
   return {text:document.getElementById('ops-section').innerText,overflow:document.documentElement.scrollWidth>innerWidth};
  });
  assert.match(result.text,/平台 100/);checks++;
  assert.equal((result.text.match(/31\u201345 days/g)||[]).length,2);checks++;
  assert.equal((result.text.match(/Total\s+100/g)||[]).length,2);checks++;
  assert.equal(result.overflow,false);checks++;
  const out=process.env.KM_TEST_OUTPUT||'output/factory-promotion-targetplus-20261214';fs.mkdirSync(out,{recursive:true});
  await page.screenshot({path:out+'/onway-'+width+'.png',fullPage:true});await page.close();
 }}finally{await browser.close();}
 console.log('ONWAY_BUCKET_BROWSER_PASS '+checks+'; network blocked; writes=0');
})().catch(e=>{console.error(e);process.exitCode=1;});
