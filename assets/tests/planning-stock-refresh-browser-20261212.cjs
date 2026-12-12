'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1130-87-0_26.1130.87.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright');
const {read,root}=require('./po-main-core-helpers.cjs'),{extract}=require('./fixtures/po-main-frontend-extract.cjs');
const functions=extract(read('assets/js/pages/request-order.js'),n=>['_roSiteInventoryCell_','_roRefreshSiteInventory_','_roOngoingCellHtml','_roFmt','_roEsc','_roOverseasCell_','_roOverseasReason_','_roReadOverseasAllocation_','_roAllocationPages_','_roApplyOngoingPlan_'].includes(n),()=>false).map(x=>x.text).join('\n');
const out=path.join(root,'output/planning-stock-refresh-20261212/verification');fs.mkdirSync(out,{recursive:true});
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try{for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:700}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>r.abort());
  await page.setContent('<meta name="viewport" content="width=device-width,initial-scale=1"><div class="ro-table"><div class="scroll-row"><div class="scroll-cell">CO1100-R</div><div class="scroll-cell" data-ro-site-stock="S"></div><div class="scroll-cell" id="ongoing"></div></div><input id="manual" value="123"></div>');
  for(const css of ['base.css','components.css','layout.css','pages/request-order.css'])await page.addStyleTag({path:path.join(root,'assets/css',css)});
  await page.addStyleTag({content:'.ro-table{margin:24px;overflow:auto}.ro-table .scroll-row{width:420px}.ro-table .scroll-cell{box-sizing:border-box;flex-shrink:0}'});
  await page.addScriptTag({content:'window.fixtureNow=1000;const RealDate=Date;window.Date=class extends RealDate{static now(){return fixtureNow;}};'});
  await page.addScriptTag({path:path.join(root,'assets/js/core/shipment-on-way-display.js')});
  await page.addScriptTag({content:functions});
  await page.evaluate(async()=>{
   window.item={company:'KM',country:'US',marketplace:'Amazon',sku:'S',siteStock:3901,ongoingPlanningState:'RECALCULATING'};
   window.requestOrderState={data:[item]};window._roFulfillment_=()=> 'platform_fulfilled';window._opGapIsLiveData_=()=>true;window._opNumOrNull=Number;
   window._opMatScopeKey_=()=> 'site';window._roOverseasKey_=()=> 'S';window.calls=0;window.settle=null;
   const tables=['shipments','shipment_lines','shipping_plans','shipping_plan_lines'];
   window.env={success:true,data:{shipments:[{shipmentId:'SH'}],shipment_lines:[{shipmentLineId:'L'}],shipping_plans:[],shipping_plan_lines:[],capped:Object.fromEntries(tables.map(t=>[t,false])),requestEcho:{only:tables,siteScope:item}}};
   const model={getShipments:[{...item,shipmentId:'SH',status:'shipped'}],getShipmentLines:[{shipmentId:'SH',shipmentLineId:'L',sku:'S',shipmentQty:10600,shipmentReceivedQty:0}],getShippingPlans:[],getShippingPlanLines:[]};
   window.reader=KM.shipmentOnWay.createReader({ttlMs:300000,keepLastReady:true,adapt:()=>model,api:{getWorkspace:()=>{calls++;return calls===1?Promise.resolve(env):new Promise(resolve=>{settle=resolve;});}}});
   window._roSiteReader_=()=>reader;await reader.read(item);
   window.paint=()=>{document.querySelector('[data-ro-site-stock]').innerHTML=_roSiteInventoryCell_(item);document.querySelector('#ongoing').innerHTML=_roOngoingCellHtml(item);};paint();
  });
  const cell=page.locator('[data-ro-site-stock]');assert.equal(await cell.textContent(),'14,501');
  await page.evaluate(()=>{fixtureNow+=300001;paint();});await page.waitForFunction(()=>calls===2);
  assert.match(await cell.textContent(),/14,501.*Updating/);assert.equal(await page.locator('#ongoing').textContent(),'Recalculating...');
  await page.evaluate(()=>{fixtureNow+=300001;paint();});assert.equal(await page.evaluate(()=>calls),2);
  const bounds=await cell.evaluate(e=>{const r=e.getBoundingClientRect(),s=e.querySelector('span').getBoundingClientRect();return {height:e.parentElement.getBoundingClientRect().height,inside:s.left>=r.left&&s.right<=r.right&&s.top>=r.top&&s.bottom<=r.bottom};});
  assert.equal(bounds.height,48);assert.equal(bounds.inside,true,'status must fit its fixed row at '+width);
  await cell.scrollIntoViewIfNeeded();await page.screenshot({path:path.join(out,'updating-'+width+'.png')});
  await page.evaluate(()=>settle(env));await page.waitForFunction(()=>document.querySelector('[data-ro-site-stock]').textContent==='14,501');
  assert.equal(await page.locator('#manual').inputValue(),'123');
  await page.evaluate(()=>{
   document.querySelector('.ro-table').setAttribute('data-rowkey','K');document.querySelector('.scroll-row').style.width='560px';
   document.querySelector('#ongoing').setAttribute('data-ongoing-allocation','');
   document.querySelector('.scroll-row').insertAdjacentHTML('beforeend','<div class="scroll-cell" data-overseas-allocation></div>');
   window._opRecoScopeFor=x=>x;window._roRowKey=()=> 'K';window._roOverseasKey_=()=> 'S';
   window._roOverseasReads_={S:{state:'READY',qty:320,incoming:80,at:Date.now()}};window._roOverseasScopes_={};window._roOverseasAllocationEpoch_=1;window._roOverseasQueue_=[];window._roDrainOverseasAllocation_=()=>{};
   window.reader={peek:()=>({state:'READY',totals:{s:10600}}),read:()=>Promise.resolve()};window.allocCalls=0;
   KM.api={getWorkspace:(_n,p)=>{allocCalls++;return Promise.resolve({success:true,meta:{readPurpose:p.readPurpose,warehouseAllocationVersion:'WAREHOUSE_STOCK_18D_FC_V1',calculationDate:'2026-12-12'},data:{scope:item,pagination:{page:1,total:1,totalPages:1},lines:[p.readPurpose==='ONGOING_DISPLAY'?{recommendationLineId:'O',sku:'S',ongoingAllocationVersion:'ONGOING_COMPANY_T2_V1',ongoingTimingSources:[{incomingId:'PO-T2',qty:5837,effectiveDate:'2027-02-01'}]}:{recommendationLineId:'L',sku:'S',overseasAllocation:{version:'WAREHOUSE_STOCK_18D_FC_V1',planningProduct:'ORDER_PLANNING',calculationDate:'2026-12-12',siteAllocations:[{...item,fulfillmentModel:'platform_fulfilled',openingQty:300,incomingQty:20}]}}]}});}};
   document.querySelector('[data-overseas-allocation]').innerHTML=_roOverseasCell_(item);
  });
  const overseas=page.locator('[data-overseas-allocation]');assert.equal(await overseas.textContent(),'400');
  await page.evaluate(async()=>{fixtureNow+=300001;_roReadOverseasAllocation_(item,true);await Promise.resolve();const j=_roOverseasQueue_.shift();await j.run();j.resolve();});
  assert.match(await page.locator('#ongoing').textContent(),/5,837/);assert.match(await overseas.textContent(),/400.*Updating/);assert.doesNotMatch(await overseas.textContent(),/Unallocated/);
  const fits=await overseas.evaluate(e=>{const r=e.getBoundingClientRect(),s=e.querySelector('span').getBoundingClientRect();return s.left>=r.left&&s.right<=r.right&&s.top>=r.top&&s.bottom<=r.bottom;});assert(fits);
  await overseas.scrollIntoViewIfNeeded();await page.screenshot({path:path.join(out,'overseas-updating-'+width+'.png')});
  await page.evaluate(async()=>{fixtureNow+=300001;_roReadOverseasAllocation_(item);if(_roOverseasQueue_.length!==1)throw Error('duplicate stock request');const j=_roOverseasQueue_.shift();await j.run();j.resolve();});
  assert.equal(await overseas.textContent(),'320');assert.equal(await page.evaluate(()=>allocCalls),2);assert.equal(await page.locator('#manual').inputValue(),'123');
  assert.deepEqual(errors,[]);await page.close();
 }}finally{await browser.close();}
 console.log('Stock and overseas refresh browser: 2 viewports passed; Ongoing completion, expired/in-flight/settled states, fixed row fit and manual quantity checked; network blocked.');
})().catch(e=>{console.error(e);process.exitCode=1;});
