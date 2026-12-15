'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),H=require('./po-main-core-helpers.cjs');
const {chromium}=require('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1130-87-0_26.1130.87.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright');
const {fixture}=require('./site-inventory-onway-destinations-20261215.test.cjs');
const out=process.env.KM_TEST_OUTPUT;if(!out)throw Error('Set KM_TEST_OUTPUT to a private output folder');fs.mkdirSync(out,{recursive:true});
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try{for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>r.abort());
  await page.setContent('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><section id="ops-section"><h2>Site Inventory</h2><div id="sample"></div><input id="unchanged-route" value="17" aria-label="Route quantity"></section>');
  for(const p of ['base.css','components.css','pages/inventory-replenishment.css'])await page.addStyleTag({content:H.read('assets/css/'+p)});
  await page.addStyleTag({content:'body{background:#fff;margin:0}#ops-section{display:block;padding:24px}#sample{max-width:900px}.demo-row{display:grid;grid-template-columns:1fr 1fr;align-items:center;border-block:1px solid #e2e8f0;padding:12px 0}#ops-section #sample .scroll-cell{display:flex;width:auto;min-width:0}'});
  await page.addScriptTag({content:H.read('assets/js/pages/inventory-replenishment.js')});
  const f=fixture();await page.evaluate(f=>{
   window.fixture=f;window.rowClicks=0;window.apiCalls=0;window.KM={api:{getWorkspace:()=>{apiCalls++;throw Error('no API allowed');}}};
   _irExposureStateForRender_=()=>fixture.entry.state;_irExposureActiveEntry_=()=>fixture.entry;_irExposureSite_=()=>fixture.scope;
   _irWsGet=()=>[{warehouseId:'W1',warehouseName:'Warehouse Alpha'},{warehouseId:'W2',warehouseName:'Warehouse Beta'}];
   _irRestoreWarmCells_=()=>{};_irCaptureWarmCells_=()=>{};
   const item={...f.scope,sku:'SKU-DEMO',fulfillmentModel:'self_fulfilled'};
   document.getElementById('sample').innerHTML='<div class="demo-row" onclick="rowClicks++"><strong>SKU-DEMO</strong>'+_irOnTheWayCellHtml_(item)+'</div>';
  },JSON.parse(JSON.stringify({entry:f.entry,scope:f.scope,key:f.key})));
  const link=page.locator('.ir-onway-link');assert.equal(await link.textContent(),'55');assert.doesNotMatch(await page.locator('#sample').innerText(),/平台|海外/);
  await link.click();const dialog=page.getByRole('dialog');await dialog.waitFor();assert.equal(await dialog.locator('tbody tr').count(),2);
  assert.deepEqual(await dialog.locator('tbody td:last-child').allTextContents(),['25','30']);assert.equal(await dialog.locator('tfoot td').textContent(),'55');assert.equal(await dialog.locator('img').count(),0);
  assert.equal(await page.evaluate(()=>rowClicks),0);assert.equal(await page.locator('#unchanged-route').inputValue(),'17');
  const b=await dialog.boundingBox();assert(b.x>=15&&b.x+b.width<=width-15&&b.y>=15&&b.y+b.height<=885);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.screenshot({path:path.join(out,'onway-detail-'+width+'.png')});
  await page.keyboard.press('Escape');assert.equal(await dialog.count(),0);assert(await link.evaluate(e=>document.activeElement===e));
  await link.click();await page.getByRole('button',{name:'關閉在途明細'}).click();assert.equal(await dialog.count(),0);
  await link.click();await page.mouse.click(2,2);assert.equal(await dialog.count(),0);
  await link.click();await page.evaluate(()=>{fixture.entry.state='LOADING';_irPaintOnTheWayCells_();});assert.equal(await dialog.count(),0);assert.equal(await link.count(),0);
  await page.evaluate(()=>{fixture.entry.state='READY';_irPaintOnTheWayCells_();});assert.equal(await link.textContent(),'55');assert.doesNotMatch(await page.locator('#sample').innerText(),/平台|海外/);
  await page.evaluate(()=>{_irWsGet=()=>[{warehouseId:'W1',warehouseName:'Warehouse Alpha <img src=x onerror=alert(1)>'}];});await link.click();assert.equal(await dialog.locator('img').count(),0);assert.match(await dialog.innerText(),/<img src=x/);await page.keyboard.press('Escape');
  await page.evaluate(()=>{fixture.entry.indexes.shipDisplayByReceiver[fixture.key].d0_18++;});await link.click();assert.match(await dialog.innerText(),/合計不符/);assert.equal(await dialog.locator('table').count(),0);await page.keyboard.press('Escape');
  await page.evaluate(()=>{fixture.entry.indexes.shipDisplayByReceiver[fixture.key].d0_18--;fixture.scope={...fixture.scope,company:'OTHER'};});await link.click();assert.match(await dialog.innerText(),/尚未確認/);assert.equal(await dialog.locator('table').count(),0);await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(()=>apiCalls),0);assert.equal(await page.locator('#unchanged-route').inputValue(),'17');assert.deepEqual(errors,[]);await page.close();
 }}finally{await browser.close();}
 console.log('ONWAY_DESTINATIONS_BROWSER_PASS: desktop/mobile, per-warehouse sum, escaped labels, close/Escape/backdrop/focus, stale scope/total guards, no row toggle or API call, route input unchanged.');
})().catch(e=>{console.error(e);process.exitCode=1;});
