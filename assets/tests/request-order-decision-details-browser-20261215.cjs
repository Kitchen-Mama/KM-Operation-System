'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1130-87-0_26.1130.87.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright');
const {testSource,target,response,frontend}=require('./request-order-decision-details-20261215.test.cjs');
const out=process.env.KM_DETAILS_SCREENSHOT_DIR;if(!out)throw Error('Set KM_DETAILS_SCREENSHOT_DIR to a private output directory');fs.mkdirSync(out,{recursive:true});
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try{for(const width of [1280,1440,1920,390]){
  const page=await browser.newPage({viewport:{width,height:1100}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>r.abort());
  await page.setContent('<meta name="viewport" content="width=device-width,initial-scale=1"><style>main{padding:16px;max-width:1600px;width:calc(100% - 240px);margin-left:240px;box-sizing:border-box}@media(max-width:700px){main{width:100%;margin-left:0}}</style><main><h2>Request Order Draft</h2><section id="request-order-draft-section"><div id="ro-groups"></div></section></main>');
  for(const css of ['base.css','components.css','pages/procurement.css'])await page.addStyleTag({path:path.resolve('assets/css',css)});
  await page.addScriptTag({content:frontend});
  const answer=response(),original=answer.data.rows[0];
  answer.data.rows=Array.from({length:5},(_,i)=>{
   const row=structuredClone(original),segments=row.note.split(' | '),ix=segments.findIndex(s=>s.startsWith('GAP_TRACE_V1:'));
   const proof=JSON.parse(decodeURIComponent(segments[ix].slice(13))),factor=i+1;
   function scale(o){for(const key of Object.keys(o)){if(o[key]&&typeof o[key]==='object')scale(o[key]);else if(typeof o[key]==='number'&&(/Qty$|_qty$/.test(key)||['qty','regularBase','adjustedRegular','special'].includes(key)))o[key]*=factor;}}
   scale(row);scale(proof);row.sku=proof.sku='SKU-DEMO-'+factor;segments[ix]='GAP_TRACE_V1:'+encodeURIComponent(JSON.stringify(proof));row.note=segments.join(' | ');return row;
  });
  await page.evaluate(r=>{window._opYmOf_=v=>String(v).slice(0,7);window.response=r;window.reads=0;window.KM={DB:{getOrderPlanningGap:async()=>{window.reads++;return structuredClone(response);}}};},answer);
  await page.addScriptTag({content:testSource});
  await page.evaluate(t=>{
   const lines=Array.from({length:5},(_,n)=>['T1','T2','T3'].map((tier,i)=>({requestOrderId:'R',requestOrderLineId:'L'+n+'-'+i,sku:'SKU-DEMO-'+(n+1),company:'ResUS',series:'Series A',requestBucket:tier,requestMonth:'2027-0'+(i+1),requestedQty:(n+1)*(i===0?600:80),approvedQty:(n+1)*(i===0?600:80),unitsPerCarton:40}))).flat();
   const order={requestOrderId:'R',requestOrderNo:'RO-DEMO',company:'ResUS',status:'draft',createdAt:'2026-12-15'};
   const sources=lines.map(l=>({...t,sku:l.sku,requestOrderId:'R',requestOrderLineId:l.requestOrderLineId,sourceMonth:l.requestMonth}));
   __details.set({orders:[order],lines,lineSources:sources,warehouses:[],skuDetails:[],supplierPriceList:[]},lines);
   document.querySelector('#ro-groups').innerHTML=__details.renderCard(order,lines);
  },target);
  await page.getByRole('button',{name:'Expand',exact:true}).click();await page.getByText('最新計算參考 · 非申請快照',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.reads),1);assert.equal(await page.locator('.ro-details-gap').count(),5);
  assert.equal(await page.locator('.ro-details-table tbody tr').count(),5);
  assert.equal(await page.locator('.ro-total-section tbody tr').count(),5);
  assert.deepEqual(await page.locator('.ro-total-section tbody tr').evaluateAll(es=>es.map(e=>e.cells.length)),[7,7,7,7,7]);
  assert.equal(await page.locator('#ro-total-appr-R').textContent(),'11,400');assert.equal(await page.locator('#ro-total-ctn2-R').textContent(),'285');
  const quantities=await page.locator('.ro-appr-input').evaluateAll(es=>es.map(e=>e.value));
  const tableHeight=await page.locator('.ro-details-table').evaluate(e=>e.getBoundingClientRect().height);
  for(const index of [2,0,4]){
   const button=page.locator('.ro-details-gap').nth(index);await button.click();
   const dialog=page.getByRole('dialog');await dialog.waitFor();const text=await dialog.textContent();assert(text.includes('SKU-DEMO-'+(index+1)));
   for(let j=0;j<5;j++)if(j!==index)assert(!text.includes('SKU-DEMO-'+(j+1)),'popup must contain only the clicked SKU');
   assert(text.includes((8189*(index+1)).toLocaleString()));
   assert.equal(await page.locator('.ro-details-table').evaluate(e=>e.getBoundingClientRect().height),tableHeight);
   const bounds=await dialog.boundingBox();assert(bounds.x>=15&&bounds.x+bounds.width<=width-15&&bounds.y>=15&&bounds.y+bounds.height<=1085);
   await page.screenshot({path:path.join(out,'popup-'+width+'.png')});await page.keyboard.press('Escape');assert.equal(await dialog.count(),0);
   assert.equal(await button.evaluate(e=>document.activeElement===e),true);
  }
  assert.deepEqual(await page.locator('.ro-appr-input').evaluateAll(es=>es.map(e=>e.value)),quantities);
  await page.locator('.ro-details-gap').first().click();
  await page.getByRole('button',{name:'關閉缺口計算',exact:true}).click();assert.equal(await page.getByRole('dialog').count(),0);
  assert.equal(await page.locator('.ro-details-gap').first().evaluate(e=>document.activeElement===e),true);
  await page.locator('.ro-details-gap').first().click();await page.mouse.click(2,2);assert.equal(await page.getByRole('dialog').count(),0);
  const fit=await page.evaluate(()=>({view:innerWidth,page:document.documentElement.scrollWidth,details:document.querySelector('.ro-decision-details').getBoundingClientRect().toJSON(),grid:document.querySelector('.ro-decision-grid').getBoundingClientRect().toJSON()}));
  assert(fit.page<=fit.view+1,'no page-level horizontal overflow at '+width);assert(fit.details.right<=fit.view&&fit.details.left>=0);
  if(width>=1280){
   const sections=await page.locator('.ro-total-section,.ro-tier').evaluateAll(es=>es.map(e=>{const r=e.getBoundingClientRect();return {top:r.top,left:r.left,right:r.right};}));
   assert(sections.every(s=>Math.abs(s.top-sections[0].top)<1),'all three sections share a desktop row');assert(sections[0].right<=sections[1].left&&sections[1].right<=sections[2].left);
   const overflow=await page.locator('.ro-total-section .procurement-table-wrap,.ro-tier .procurement-table-wrap').evaluateAll(es=>es.map(e=>e.scrollWidth-e.clientWidth));
   assert(overflow.every(n=>n<=1),'compact desktop tables need no horizontal scroll: '+overflow);
  }
  await page.screenshot({path:path.join(out,'details-'+width+'.png'),fullPage:true});
  await page.evaluate(()=>{window.response.data.gap_readiness={ready:false,state:'STALE_RUN'};});
  await page.getByRole('button',{name:'重新讀取計算參考',exact:true}).click();await page.getByText('待重算',{exact:true}).first().waitFor();
  assert.equal(await page.locator('.ro-details-gap').count(),0);assert.deepEqual(await page.locator('.ro-appr-input').evaluateAll(es=>es.map(e=>e.value)),quantities);
  assert.deepEqual(errors,[]);await page.close();
 }}finally{await browser.close();}
 console.log('Request Order Draft: five-SKU Series, desktop 1280/1440/1920 three sections in one row, mobile 390, isolated SKU dialogs, Escape/focus return, unchanged table height/edits, one scoped read and no page overflow passed. All network blocked.');
})().catch(e=>{console.error(e);process.exitCode=1;});
