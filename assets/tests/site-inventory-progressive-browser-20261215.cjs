'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),H=require('./po-main-core-helpers.cjs');
const {chromium}=require(require.resolve('playwright',{paths:[process.env.KM_NODE_MODULES]}));
(async()=>{const browser=await chromium.launch({channel:'chrome',headless:true});let checks=0;
 try{for(const width of [1440,390]){const page=await browser.newPage({viewport:{width,height:900}});await page.route('**/*',r=>r.abort());
  await page.setContent('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><section id="ops-section"><div id="replen-detail-table"><div style="overflow:auto"><div id="replenScrollBody" style="min-width:560px"></div></div></div><label>Plan quantity <input id="draft-qty" value="123"></label></section>');
  await page.addStyleTag({content:'body{font:14px Arial;margin:16px}#ops-section{max-width:100%}.scroll-row{display:grid;grid-template-columns:100px 120px 120px 100px 100px;min-height:42px;align-items:center;border-bottom:1px solid #ddd}input{width:120px}'});
  await page.addScriptTag({content:H.read('assets/js/pages/inventory-replenishment.js')});
  const before=await page.evaluate(()=>{
   _irRecoSeq=7;_irAppliedScopeKey_=()=> 'US|A';_irResultMatchesAppliedScope_=s=>s.appliedScopeKey==='US|A';
   _irSearchApplied_=()=>true;_irRecommendationWorkspaceEnabled=()=>true;
   window.testEpoch={planning:1,exposure:1};window.KM=window.KM||{};window.KM.DB=window.KM.DB||{};
   window.KM.DB.sourceWriteEpoch=()=>({...window.testEpoch});window.KM.DB.probeSourceRevision=()=>Promise.resolve(null);
   _irRevFresh_=true;_irRevNow_='src2:G1';_irInvRevNow_='INV1:R1';
   const scope={company:'ResUS',country:'US',marketplace:'Amazon'};
   _irRecoState={..._irRecoBlank('LOADING'),scope,contextKey:'C',appliedScopeKey:'US|A'};
   document.getElementById('replenScrollBody').innerHTML=['S0','S1'].map(sku=>'<div class="scroll-row" data-sku="'+sku+'" data-rowkey="'+sku+'"><span>'+sku+'</span><div class="scroll-cell replen-site-overseas-cell">Calculating...</div><div class="scroll-cell replen-avg-cell">…</div><div class="scroll-cell replen-dos-cell">…</div><div class="replen-suggested-cell">999</div></div>').join('');
   getReplenishmentData=()=>['S0','S1'].map(sku=>{const b=_irCanonicalSalesBasis_(sku),s=_irAvgSalesCellState_(sku,b);return {sku,
    avgDailySales:b?b.avgSalesPerDay.toFixed(1):s.state==='PENDING'?'…':'--',daysOfSupply:b?(b.independentSalesDisplay?'--':'19'):s.state==='PENDING'?'…':'--',avgSalesCellState:s.state,avgSalesCellReason:s.reason,avgSalesCellDetail:s.detail};});
   const qty=document.getElementById('draft-qty');qty.focus();qty.setSelectionRange(1,2);window.testQtyNode=qty;
   _irPaintDisplayProgress_();return {cache:JSON.stringify(_irRecoCacheMem),scope};
  });
  const first=await page.evaluate(scope=>{
   const key='resus||us||amazon',summary={version:'WAREHOUSE_STOCK_18D_FC_V1',conditionPolicy:'MARKETPLACE_SKU_CONDITION_V2',roundingPolicy:'FLOOR_PER_WAREHOUSE',allocationPolicy:'STOCK_18D_THEN_FC',openingQty:320,receiverCount:1,
    siteAllocations:[{...scope,siteKey:key,openingQty:320}],reconciliation:[{lotId:'STOCK:W',warehouseId:'W',poolQty:320,allocatedQty:320,unallocatedQty:0,perSite:[{siteKey:key,qty:320}]}]};
   const env={success:true,meta:{horizonFormula:'SITE_DAILY_V2',sourceRevision:'INV1:R1',inventoryDisplayRevisionVersion:'INVENTORY_SOURCE_V1',calculationDate:'2026-12-15'},data:{lines:[{sku:'S0',recommendationLineId:'L0',overseasAllocation:summary,horizonBasis:{avgSalesPerDay:175.8}}]}};
   _irPublishDisplayBatch_(env,{loadedSkus:1,totalSkus:2},'C',scope,_irSourceStamp_(),7,'US|A');
   const row=document.querySelector('[data-sku="S0"]'),pending=document.querySelector('[data-sku="S1"]');
   return {stock:row.querySelector('.replen-site-overseas-cell').innerText,avg:row.querySelector('.replen-avg-cell').innerText,
    pending:pending.querySelector('.replen-site-overseas-cell').innerText,progress:document.getElementById('ir-display-progress').innerText,
    qty:document.getElementById('draft-qty').value,sameNode:window.testQtyNode===document.getElementById('draft-qty'),focused:document.activeElement.id,
    selection:[document.activeElement.selectionStart,document.activeElement.selectionEnd],suggested:row.querySelector('.replen-suggested-cell').innerText,
    loaded:_irRecoState.loadedOk,cache:JSON.stringify(_irRecoCacheMem),warmVelocity:!!(_irWarmCells&&_irWarmCells.hasVelocity),overflow:document.documentElement.scrollWidth>innerWidth};
  },before.scope);
  assert.equal(first.stock,'320');assert.match(first.avg,/175\.8/);assert.equal(first.pending,'Calculating...');assert.match(first.progress,/1 \/ 2/);checks+=4;
  assert.equal(first.loaded,false);assert.equal(first.cache,before.cache);assert.equal(first.warmVelocity,false);checks+=3;
  assert.equal(first.qty,'123');assert.equal(first.sameNode,true);assert.equal(first.focused,'draft-qty');assert.deepEqual(first.selection,[1,2]);assert.equal(first.suggested,'999');assert.equal(first.overflow,false);checks+=6;
  const route=await page.evaluate(()=>{
   window.testEpoch.exposure+=2;_irRevNow_=null;
   const verdict=_irSourceVerdict_(_irDisplayProgress_.source,'planning');
   _irPaintSiteOverseasAllocation_();_irRecoUpdateVelocityCells_();
   return {verdict:verdict.verdict,stock:document.querySelector('[data-sku="S0"] .replen-site-overseas-cell').innerText,
    avg:document.querySelector('[data-sku="S0"] .replen-avg-cell').innerText,qty:document.getElementById('draft-qty').value,
    sameNode:window.testQtyNode===document.getElementById('draft-qty'),focused:document.activeElement.id};
  });
  assert.equal(route.verdict,'SAME');assert.equal(route.stock,'320');assert.match(route.avg,/175\.8/);assert.equal(route.qty,'123');assert.equal(route.sameNode,true);assert.equal(route.focused,'draft-qty');checks+=6;
  const independent=await page.evaluate(scope=>{
   const summary=_irDisplayProgress_.linesBySku.S0[0].overseasAllocation;
   const env={success:true,meta:{horizonFormula:'SITE_DAILY_V2',sourceRevision:'INV1:R1',inventoryDisplayRevisionVersion:'INVENTORY_SOURCE_V1',calculationDate:'2026-12-15'},data:{lines:[{
    sku:'S1',recommendationLineId:'L1',recommendationMode:'MARKETPLACE_ORDER_NEED',blocked:true,blockedReason:'PLANNED_SHIPMENT_ETA_MISSING: SYNTHETIC',
    availableStockDisplay:{version:'NET_AVAILABLE_DISPLAY_V1',basis:'WH_AVAILABLE_STOCK_NET_OF_RESERVATIONS',excludedIncoming:'UNDATED_PRE_DISPATCH',recommendationBlocked:true,overseasAllocation:summary},
    horizonBasis:{avgSalesPerDay:10,independentSalesDisplay:true}}]}};
   _irPublishDisplayBatch_(env,{loadedSkus:2,totalSkus:2},'C',scope,_irSourceStamp_(),7,'US|A');
   const row=document.querySelector('[data-sku="S1"]');
   return {stock:row.querySelector('.replen-site-overseas-cell').innerText,avg:row.querySelector('.replen-avg-cell').innerText,
    dos:row.querySelector('.replen-dos-cell').innerText,blocked:_irDisplayProgress_.linesBySku.S1[0].blocked,
    suggested:row.querySelector('.replen-suggested-cell').innerText,sameNode:window.testQtyNode===document.getElementById('draft-qty'),focused:document.activeElement.id};
  },before.scope);
  assert.equal(independent.stock,'320');assert.match(independent.avg,/10\.0/);assert.equal(independent.dos,'--');assert.equal(independent.blocked,true);
  assert.equal(independent.suggested,'999');assert.equal(independent.sameNode,true);assert.equal(independent.focused,'draft-qty');checks+=7;
  const out=process.env.KM_TEST_OUTPUT||'output/site-inventory-progressive-20261215';fs.mkdirSync(out,{recursive:true});
  await page.screenshot({path:out+'/progressive-'+width+'.png',fullPage:true});
  const failed=await page.evaluate(scope=>{
   _irRecoApplyEnvelope({success:false,errors:[{code:'REQUEST_TIMEOUT',message:'synthetic timeout'}]},'C',scope);
   _irPaintSiteOverseasAllocation_();_irRecoRefreshVelocityCells_();
   return {stock:document.querySelector('[data-sku="S0"] .replen-site-overseas-cell').innerText,
    avg:document.querySelector('[data-sku="S0"] .replen-avg-cell').innerText,progress:document.getElementById('ir-display-progress').innerText,
    qty:document.getElementById('draft-qty').value,partial:_irDisplayProgress_};
  },before.scope);
  assert.equal(failed.stock,'Unavailable');assert.doesNotMatch(failed.avg,/175\.8/);assert.match(failed.avg,/read failed/);assert.equal(failed.progress,'');assert.equal(failed.qty,'123');assert.equal(failed.partial,null);checks+=6;
  await page.close();
 }}finally{await browser.close();}console.log('PROGRESSIVE_BROWSER_PASS '+checks+'; network blocked; business writes=0');
})().catch(e=>{console.error(e);process.exitCode=1;});
