'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1130-87-0_26.1130.87.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright');
const {root}=require('./po-main-core-helpers.cjs'),{evidenceFixture,frontend}=require('./planning-gap-proof-20261212.test.cjs');
const out=process.env.KM_GAP_SCREENSHOT_DIR||path.join(root,'output/planning-gap-proof-20261212/verification');fs.mkdirSync(out,{recursive:true});
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try { for(const width of [1440,390]) {
  const page=await browser.newPage({viewport:{width,height:800}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>r.abort());
  await page.setContent('<meta name="viewport" content="width=device-width, initial-scale=1"><main style="padding:24px"><h2>Demand Summary</h2><div id="gaps"></div><input id="manual" value="17"><span id="factory"></span></main>');
  for(const css of ['base.css','components.css','pages/request-order.css'])await page.addStyleTag({path:path.join(root,'assets/css',css)});
  await page.addScriptTag({content:frontend});
  await page.evaluate(({row})=>{
   window.row=row;window.provisional=false;window.item={company:row.company,country:row.country,marketplace:row.marketplace,sku:row.sku};
   window._opYmOf_=v=>v?String(v).slice(0,7):null;window._opRecoExpandedItem=()=>item;window._opMatRowFor_=()=>row;window._opGapProvisionalFor_=()=>provisional;window._opMatRowIsCurrent_=r=>!!r&&r.calculation_month==='2026-12';
   document.querySelector('#gaps').innerHTML=['T1','T2','T3','T4'].map(t=>_roGapLink_(t,row[t.toLowerCase()+'_gap_qty'],false)).join(' / ');
   document.querySelector('#factory').textContent=_roFactoryAppliedText_(item);
  },{row:evidenceFixture()});
  assert.equal(await page.locator('#factory').textContent(),'1,749');
  await page.locator('[data-gap-proof="T1"]').click();
  const dialog=page.getByRole('dialog');await dialog.waitFor();assert.match(await dialog.textContent(),/8,189/);assert.match(await dialog.textContent(),/1,749/);assert.match(await dialog.textContent(),/9,677/);assert.match(await dialog.textContent(),/SOURCE-0/);
  const geometry=await dialog.evaluate(e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,view:innerWidth};});
  assert(geometry.left>=15&&geometry.right<=geometry.view-15&&geometry.top>=15&&geometry.bottom<=785,'dialog fits viewport '+width);
  assert.equal(await page.evaluate(()=>document.activeElement.textContent),'缺口怎麼算？');
  assert.equal(await dialog.locator('details[open]').count(),0);
  assert.equal(await dialog.getByText(/SOURCE-0/).isVisible(),false);
  assert.equal(await dialog.getByText(/計算批次：/).isVisible(),false);
  await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>document.activeElement.tagName),'SUMMARY');
  await dialog.evaluate(e=>e.scrollTop=0);await page.screenshot({path:path.join(out,'gap-proof-'+width+'.png')});
  await page.keyboard.press('Escape');assert.equal(await dialog.count(),0);assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('data-gap-proof')),'T1');
  await page.locator('[data-gap-proof="T2"]').click();assert.match(await dialog.textContent(),/本期沒有缺口/);assert.match(await dialog.textContent(),/缺口 0 件/);await page.getByRole('button',{name:'關閉',exact:true}).click();
  await page.evaluate(()=>{row.note='historical row';document.querySelector('#factory').textContent=_roFactoryAppliedText_(item);});
  assert.equal(await page.locator('#factory').textContent(),'Recalc needed');await page.locator('[data-gap-proof="T1"]').click();assert.match(await dialog.textContent(),/沒有可核對的原始計算明細/);await page.keyboard.press('Escape');
  await page.evaluate(()=>{provisional={text:'Calculating…'};document.querySelector('#factory').textContent=_roFactoryAppliedText_(item);});assert.equal(await page.locator('#factory').textContent(),'Calculating…');
  assert.equal(await page.locator('#manual').inputValue(),'17');assert.deepEqual(errors,[]);await page.close();
 }} finally {await browser.close();}
 console.log('Gap proof browser: desktop/mobile, zero/legacy/provisional states, source references, Escape, focus return and manual quantity passed; all network blocked.');
})().catch(e=>{console.error(e);process.exitCode=1;});
