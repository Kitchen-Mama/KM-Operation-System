'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1130-87-0_26.1130.87.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright');
const {testSource,target,response,frontend}=require('./request-order-decision-details-20261215.test.cjs');
const out=process.env.KM_DETAILS_SCREENSHOT_DIR;if(!out)throw Error('Set KM_DETAILS_SCREENSHOT_DIR to a private output directory');fs.mkdirSync(out,{recursive:true});
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try{for(const width of [1440,1920,390]){
  const page=await browser.newPage({viewport:{width,height:1100}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>r.abort());
  await page.setContent('<meta name="viewport" content="width=device-width,initial-scale=1"><style>main{padding:16px;max-width:1600px;width:calc(100% - 240px);margin-left:240px;box-sizing:border-box}@media(max-width:700px){main{width:100%;margin-left:0}}</style><main><h2>Request Order Draft</h2><section id="request-order-draft-section"><div id="ro-groups"></div></section></main>');
  for(const css of ['base.css','components.css','pages/procurement.css'])await page.addStyleTag({path:path.resolve('assets/css',css)});
  await page.addScriptTag({content:frontend});
  await page.evaluate(r=>{window._opYmOf_=v=>String(v).slice(0,7);window.response=r;window.reads=0;window.KM={DB:{getOrderPlanningGap:async()=>{window.reads++;return structuredClone(response);}}};},response());
  await page.addScriptTag({content:testSource});
  await page.evaluate(t=>{
   const lines=['T1','T2','T3'].map((tier,i)=>({requestOrderId:'R',requestOrderLineId:'L'+i,sku:t.sku,company:'ResUS',series:'Series A',requestBucket:tier,requestMonth:'2027-0'+(i+1),requestedQty:i===0?600:80,approvedQty:i===0?600:80,unitsPerCarton:40}));
   const order={requestOrderId:'R',requestOrderNo:'RO-DEMO',company:'ResUS',status:'draft',createdAt:'2026-12-15'};
   const sources=lines.map((l,i)=>({...t,requestOrderId:'R',requestOrderLineId:l.requestOrderLineId,sourceMonth:'2027-0'+(i+1)}));
   __details.set({orders:[order],lines,lineSources:sources,warehouses:[],skuDetails:[],supplierPriceList:[]},lines);
   document.querySelector('#ro-groups').innerHTML=__details.renderCard(order,lines);
  },target);
  await page.getByRole('button',{name:'Expand',exact:true}).click();await page.getByText('最新計算參考 · 非申請快照',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.reads),1);assert.equal(await page.locator('.ro-details-gap').textContent(),'20,422');
  const quantities=await page.locator('.ro-appr-input').evaluateAll(es=>es.map(e=>e.value));
  await page.locator('.ro-details-gap').click();assert.match(await page.locator('.ro-details-equations').textContent(),/需求 9,813 − 可抵 1,624 = 缺口 8,189/);
  assert.deepEqual(await page.locator('.ro-appr-input').evaluateAll(es=>es.map(e=>e.value)),quantities);
  const fit=await page.evaluate(()=>({view:innerWidth,page:document.documentElement.scrollWidth,details:document.querySelector('.ro-decision-details').getBoundingClientRect().toJSON(),grid:document.querySelector('.ro-decision-grid').getBoundingClientRect().toJSON()}));
  assert(fit.page<=fit.view+1,'no page-level horizontal overflow at '+width);assert(fit.details.right<=fit.view&&fit.details.left>=0);
  await page.screenshot({path:path.join(out,'details-'+width+'.png'),fullPage:true});
  await page.evaluate(()=>{window.response.data.gap_readiness={ready:false,state:'STALE_RUN'};});
  await page.getByRole('button',{name:'重新讀取計算參考',exact:true}).click();await page.getByText('待重算',{exact:true}).waitFor();
  assert.equal(await page.locator('.ro-details-gap').count(),0);assert.deepEqual(await page.locator('.ro-appr-input').evaluateAll(es=>es.map(e=>e.value)),quantities);
  assert.deepEqual(errors,[]);await page.close();
 }}finally{await browser.close();}
 console.log('Request Order Draft: desktop 1440/1920 and mobile 390, real expanded cards, one scoped read, numeric proof, stale state, unchanged edits and no page overflow passed. All network blocked.');
})().catch(e=>{console.error(e);process.exitCode=1;});
