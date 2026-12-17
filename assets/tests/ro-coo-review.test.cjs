'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = process.env.PO_RELEASE_ROOT || path.resolve(__dirname,'../..');
const base = process.env.BASE_MAIN_ROOT || root;
const read = p => fs.readFileSync(path.join(fs.existsSync(path.join(root,p)) ? root : base,p),'utf8');
const instrumented = read('assets/js/pages/request-order-draft.js').replace(/\}\)\(\);\s*$/, 'window.__ui={renderCard,recomputeCard,validateCard,loadDecisionDetails,decisionFacts,collectDraftLineEdits,_roDirtyRestore_,setModel:m=>_roReadModel=m};})();');
const fixture = {
 orders:[{requestOrderId:'R',requestOrderNo:'REQ-DEMO',status:'draft',company:'KM',createdAt:'2026-12-16'}],
 lines:[],lineSources:[],warehouses:[],skuDetails:[],supplierPriceList:[]
};
for (const [i,bucket] of ['T1','T2','T3'].entries()) for (const [j,country] of ['US','CA'].entries()) {
 const id = bucket+country;
 fixture.lines.push({requestOrderId:'R',requestOrderLineId:id,sku:'SKU-DEMO',company:'KM',requestBucket:bucket,requestMonth:'2027-0'+(i+1),requestedQty:40*(j+1),approvedQty:40*(j+1),unitsPerCarton:40,lineStatus:'draft'});
 fixture.lineSources.push({requestOrderId:'R',requestOrderLineId:id,sku:'SKU-DEMO',company:'KM',country,marketplace:'Amazon',requestMonth:'2027-0'+(i+1)});
}
async function setup(width) {
 const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
 const browser = await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE,headless:true});
 const page = await browser.newPage({viewport:{width,height:1000}});
 const requests=[],errors=[];
 await page.route('**/*',r=>{requests.push(r.request().url());return r.abort();});
 page.on('pageerror',e=>errors.push(e.message));
 await page.setContent('<!doctype html><html><body><section id="request-order-draft-section"><div id="ro-groups"></div></section></body></html>');
 for (const p of ['assets/css/base.css','assets/css/components.css','assets/css/pages/procurement.css']) await page.addStyleTag({content:read(p)});
 await page.evaluate(f=>{
  window.fixture=f;window.calls=0;window.writes=[];window.alert=()=>{};
  window.KM={DB:{getWarehouses:()=>[],getSkuDetails:()=>[],getRequestOrderLineSources:()=>f.lineSources,sourceWriteEpoch:()=>({planning:1}),
   updateRequestOrderLineQty:payload=>{window.writes.push(payload);return Promise.reject(new Error('Offline guard'));},
   getOrderPlanningGap:async scope=>{window.calls++;return {success:true,data:{gap_readiness:{ready:true},rows:[{...scope,sku:'SKU-DEMO',calculated_at:'2026-12-15T18:00:00Z'}]}};}}};
  window._roGapEvidence_=()=>({parts:[{openingQty:3202,openingSource:'platform stock: available + FC transfer + FC processing',calculationDate:'2026-12-15',incoming:[],omittedIncomingCount:0,currentMonth:{month:'2026-12',remainingDays:17,demandQty:4000,requiredByDate:'2026-12-31'},tiers:[1,2,3,4].map(i=>({tier:'T'+i,month:'2027-0'+i,demandQty:9813,coveredQty:0,destinationGapQty:9813,overseasCoveredQty:320,factoryCoveredQty:1630,newProductionNeedQty:7863,carryInQty:0,productionBatchQty:7880,periodUseQty:7863,carryOutQty:17,openingSupplyQty:0,incomingAddedQty:0,remainingSupplyQty:0,forecast:{regularBase:9000,targetPct:100,adjustedRegular:9000,special:813}}))}]});
 },fixture);
 await page.addScriptTag({content:instrumented});
 await page.evaluate(()=>{
  window.__ui.setModel(window.fixture);
  window.paint=()=>{document.getElementById('ro-groups').innerHTML=window.__ui.renderCard(window.fixture.orders[0],window.fixture.lines);window.__ui.recomputeCard('R');document.getElementById('ro-card-R').classList.add('is-expanded');};
  window.paint();
 });
 return {browser,page,requests,errors};
}

test('selected-period tiles conserve supply and carry without deducting the physical stock twice',async()=>{
 const {browser,page}=await setup(1440);
 try{
  const facts=await page.evaluate(()=>{
   const original=window._roGapEvidence_;
   window._roGapEvidence_=()=>{const p=original();p.parts[0].tiers[2]={...p.parts[0].tiers[2],demandQty:200,coveredQty:50,overseasCoveredQty:20,factoryCoveredQty:30,newProductionNeedQty:100,carryInQty:25,productionBatchQty:80,periodUseQty:100,carryOutQty:5};return p;};
   return __ui.decisionFacts({company:'KM',country:'US',marketplace:'Amazon',sku:'SKU-DEMO',months:['2027-03']},{success:true,data:{gap_readiness:{ready:true},rows:[{company:'KM',country:'US',marketplace:'Amazon',sku:'SKU-DEMO'}]}});
  });
  assert.equal(facts.demand,200);assert.equal(facts.credited,125);assert.equal(facts.carryUsed,25);assert.equal(facts.suggested,80);assert.equal(facts.suggested-(facts.demand-facts.credited),5);assert.equal(facts.opening,3202);
 }finally{await browser.close();}
});

for(const width of [1440,390,320])test('Add SKU stages one manual SKU and tier, preserves edits, and makes no write at '+width,async()=>{
 const {browser,page,requests,errors}=await setup(width);
 try{
  await page.evaluate(()=>{fixture.skuDetails=[{sku:'SKU-NEW',unitsPerCarton:40,series:'DEMO',lifecycle:'Active'}];KM_PRODUCTION_GUARD_={canAddRequestSku:()=>true};__ui.setModel(fixture);paint();});
  await page.locator('.ro-tier[data-tier="T1"] .ro-add-sku').click();
  const modal=page.locator('#ro-add-sku-dialog');await modal.locator('[name=sku]').selectOption('SKU-NEW');await modal.locator('[name=KM]').fill('41');
  const size=await modal.evaluate(el=>({width:el.getBoundingClientRect().width,view:innerWidth,scroll:el.scrollWidth,client:el.clientWidth}));assert(size.width<=size.view);assert(size.scroll<=size.client+1);
  if(process.env.RO_DISPLAY_ARTIFACTS)await page.screenshot({path:path.join(process.env.RO_DISPLAY_ARTIFACTS,'add-sku-'+width+'.png')});
  await modal.locator('button[type=submit]').click();
  assert.equal(await modal.count(),0);assert.equal(await page.evaluate(()=>writes.length),0);
  const pending=await page.evaluate(()=>__ui.collectDraftLineEdits('R',true).filter(l=>l.manual_add_key));
  assert.equal(pending.length,1);assert.equal(pending[0].sku,'SKU-NEW');assert.equal(pending[0].request_bucket,'T1');assert.equal(pending[0].request_month,'2027-01');assert.equal(pending[0].approved_qty,41);assert(pending[0].manual_add_key);
  await page.evaluate(()=>{paint();__ui._roDirtyRestore_();});
  assert.equal(await page.locator('.ro-tier[data-tier="T1"] .ro-tier-summary [data-sku="SKU-NEW"]').first().count(),1);
  await page.locator('.ro-tier[data-tier="T1"] .ro-sku-cancel[data-sku="SKU-NEW"]').click();
  assert.equal(await page.locator('.ro-tier[data-tier="T1"] .ro-tier-summary [data-sku="SKU-NEW"]').count(),0);assert.equal(await page.evaluate(()=>writes.length),0);assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
 }finally{await browser.close();}
});

test('a manual addition observed after a lost reply keeps the same key without double-counting or inventing site evidence',async()=>{
 const {browser,page}=await setup(1440);
 try{
  await page.evaluate(()=>{fixture.skuDetails=[{sku:'SKU-NEW',unitsPerCarton:40,series:'DEMO'}];KM_PRODUCTION_GUARD_={canAddRequestSku:()=>true};__ui.setModel(fixture);paint();});
  await page.locator('.ro-tier[data-tier="T2T3"] .ro-add-sku').click();const modal=page.locator('#ro-add-sku-dialog');await modal.locator('[name=sku]').selectOption('SKU-NEW');await modal.locator('[name=bucket]').selectOption('T3');await modal.locator('[name=ResUS]').fill('41');await modal.locator('button[type=submit]').click();
  const edits=await page.evaluate(()=>__ui.collectDraftLineEdits('R',true).filter(l=>l.manual_add_key));assert.equal(edits.length,1);assert.equal(edits[0].request_bucket,'T3');assert.equal(edits[0].request_month,'2027-03');
  await page.evaluate(p=>{fixture.lines.push({requestOrderId:'R',requestOrderLineId:'CONFIRMED-MANUAL',sku:p.sku,company:p.company,requestBucket:p.request_bucket,requestMonth:p.request_month,unitsPerCarton:p.units_per_carton,approvedQty:p.approved_qty,requestedQty:0,lineStatus:'draft',note:'[RO_MANUAL_ADD_V1:'+p.manual_add_key+']'});paint();__ui._roDirtyRestore_();},edits[0]);
  const replay=await page.evaluate(()=>__ui.collectDraftLineEdits('R',true).filter(l=>l.manual_add_key));assert.equal(replay.length,1);assert.equal(replay[0].manual_add_key,edits[0].manual_add_key);assert.equal(replay[0].approved_qty,41);
  assert.equal(await page.locator('.ro-tier[data-tier="T2T3"] .ro-summary-appr-input[data-sku="SKU-NEW"]').inputValue(),'41');assert.equal(await page.evaluate(()=>writes.length),0);
 }finally{await browser.close();}
});
test('horizon includes current remaining FC and every preceding month, independently of selected request months',async()=>{
 const {browser,page}=await setup(1440);
 try {
  const values=await page.evaluate(()=>{
   const response={success:true,data:{gap_readiness:{ready:true},rows:[{company:'KM',country:'US',marketplace:'Amazon',sku:'SKU-DEMO'}]}};
   return [['2027-01','2027-03'],['2027-03'],['2027-02']].map(months=>window.__ui.decisionFacts({company:'KM',country:'US',marketplace:'Amazon',sku:'SKU-DEMO',months},response));
  });
  assert.equal(values[0].horizonDemand,33439);assert.equal(values[0].horizonGap,30237);
  assert.equal(values[0].period,'2026-12-15 至 2027-03-31');assert.equal(values[0].gap,19626);
  assert.equal(values[1].horizonGap,30237);assert.equal(values[1].gap,9813);
  assert.equal(values[2].horizonGap,20424);assert.equal(values[2].period,'2026-12-15 至 2027-02-28');
 }finally{await browser.close();}
});
test('a missing current-month record or omitted incoming stays unknown, never substitutes selected-month gap',async()=>{
 const {browser,page}=await setup(1440);
 try {
  const values=await page.evaluate(()=>{
   const original=window._roGapEvidence_;
   const response={success:true,data:{gap_readiness:{ready:true},rows:[{company:'KM',country:'US',marketplace:'Amazon',sku:'SKU-DEMO'}]}};
   return ['current','incoming','deadline','invalidDeadline'].map(type=>{window._roGapEvidence_=()=>{const p=original();if(type==='current')delete p.parts[0].currentMonth;else if(type==='incoming')p.parts[0].omittedIncomingCount=1;else if(type==='deadline')delete p.parts[0].currentMonth.requiredByDate;else p.parts[0].currentMonth.requiredByDate='2026-12-32';return p;};return window.__ui.decisionFacts({company:'KM',country:'US',marketplace:'Amazon',sku:'SKU-DEMO',months:['2027-03']},response);});
  });
  for(const value of values){assert.equal(value.horizonGap,null);assert.equal(value.horizonDemand,null);assert.equal(value.gap,9813);}
 }finally{await browser.close();}
});
for (const width of [1440,1024,390,320]) test('COO review is complete without sideways scroll at '+width,async()=>{
 const {browser,page,requests,errors}=await setup(width);
 try {
  await page.evaluate(()=>window.__ui.loadDecisionDetails('R'));
  await page.locator('.ro-overview-table tbody td:first-child .ro-details-gap').first().click();
  assert.equal(await page.locator('#ro-decision-proof .ro-site-summary tbody tr').count(),2);
  assert.equal(await page.locator('#ro-decision-proof .ro-site-review').count(),0);
  assert.equal(await page.locator('#ro-decision-proof .ro-decision-tile[open]').count(),3);
  const dimensions=await page.locator('#ro-decision-proof').evaluate(el=>({width:el.getBoundingClientRect().width,scroll:el.scrollWidth,client:el.clientWidth,body:el.querySelector('.pc-modal__body').scrollWidth,bodyClient:el.querySelector('.pc-modal__body').clientWidth}));
  assert(dimensions.width<=width);assert(dimensions.scroll<=dimensions.client+1);assert(dimensions.body<=dimensions.bodyClient+1);
  if(process.env.RO_DISPLAY_ARTIFACTS){fs.mkdirSync(process.env.RO_DISPLAY_ARTIFACTS,{recursive:true});await page.screenshot({path:path.join(process.env.RO_DISPLAY_ARTIFACTS,'sites-'+width+'.png')});}
  await page.locator('#ro-decision-proof .ro-site-summary .ro-details-gap').first().click();
  await page.locator('#ro-decision-proof .ro-site-review > .ro-details-gap').click();
  assert.equal(await page.locator('#ro-decision-proof .ro-review-period').count(),3);
  assert.equal(await page.locator('.ro-review-technical').getAttribute('open'),null);
  const visible=await page.locator('#ro-decision-proof').innerText();
  assert(visible.includes('本期仍需新製 7,863；建議下單 7,880'));
  assert(visible.includes('一般銷售 9,000 ＋ 活動 813'));assert(!visible.includes('本月抵用 3,202'));
  if(process.env.RO_DISPLAY_ARTIFACTS) await page.screenshot({path:path.join(process.env.RO_DISPLAY_ARTIFACTS,'coo-'+width+'.png')});
  await page.locator('.ro-review-technical summary').click();
  assert((await page.locator('#ro-decision-proof').innerText()).includes('本月抵用 3,202'));
  assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);assert.equal(await page.evaluate(()=>window.writes.length),0);
 } finally {await browser.close();}
});
test('aggregate approval never auto-distributes; mismatch blocks both handlers and survives rerender',async()=>{
 const {browser,page}=await setup(1440);
 try {
  const summary=page.locator('.ro-tier[data-tier="T2T3"] .ro-summary-appr-input');
  assert.equal(await summary.inputValue(),'240');
  await summary.fill('300');
  assert.equal(await page.locator('.ro-save-btn').isDisabled(),true);
  assert.equal(await page.locator('.ro-submit-btn').isDisabled(),true);
  assert.equal(await summary.getAttribute('aria-invalid'),'true');
  assert.deepEqual(await page.locator('.ro-tier[data-tier="T2T3"] .ro-co-input[data-company="KM"]').evaluateAll(xs=>xs.map(x=>x.value)),['40','80','40','80']);
  await page.evaluate(()=>{roSaveDraft('R');roSubmit('R');});
  assert.equal(await page.evaluate(()=>window.writes.length),0);
  await page.evaluate(()=>{window.paint();window.__ui._roDirtyRestore_();});
  assert.equal(await summary.inputValue(),'300');assert.equal(await page.locator('.ro-save-btn').isDisabled(),true);
  await page.locator('.ro-tier[data-tier="T2T3"] .ro-tier-summary button[data-sku]').first().click();
  const dialog=page.locator('.ro-tier[data-tier="T2T3"] dialog');
  const input=dialog.locator('.ro-co-input[data-company="KM"]').first();
  assert.equal(await input.getAttribute('readonly'),null);
  await input.fill('100');
  assert.equal(await summary.inputValue(),'300');
  assert.equal(await page.locator('.ro-save-btn').isDisabled(),false);
  assert.equal(await page.locator('.ro-submit-btn').isDisabled(),false);
  assert.equal(await dialog.locator('.ro-appr-input').first().inputValue(),'100');
  assert.equal(await dialog.locator('.ro-co-input[data-line-id="T2CA"]').inputValue(),'80');
  const edits=await page.evaluate(()=>window.__ui.collectDraftLineEdits('R'));
  assert.equal(edits.length,6);assert(edits.every(x=>!x.new_line));
  assert.deepEqual(edits.map(x=>[x.request_order_line_id,x.approved_qty]).sort(),[['T1CA',80],['T1US',40],['T2CA',80],['T2US',100],['T3CA',80],['T3US',40]]);
  await page.evaluate(()=>{window.paint();window.__ui._roDirtyRestore_();});
  assert.equal(await summary.inputValue(),'300');
  assert.equal(await page.locator('.ro-save-btn').isDisabled(),false);
  for (const value of ['','-1','0.5','9007199254740992']) {
   await summary.fill(value);assert.equal(await summary.getAttribute('aria-invalid'),'true');assert.equal(await page.locator('.ro-save-btn').isDisabled(),true);
  }
  await summary.fill('300');
  await page.evaluate(()=>{const b=document.querySelector('.ro-save-btn');b.dataset.kmBusy='1';b.disabled=true;window.__ui.validateCard('R');});
  assert.equal(await page.locator('.ro-save-btn').isDisabled(),true);
  assert.equal(await page.locator('.ro-save-btn').getAttribute('data-km-prev-disabled'),'0');
 } finally {await browser.close();}
});
test('summary targets are discarded with a changed source-line identity, never transferred to new lines',async()=>{
 const {browser,page}=await setup(1024);
 try{
  await page.locator('.ro-tier[data-tier="T1"] .ro-summary-appr-input').fill('200');
  await page.evaluate(()=>{window.fixture.lines[0].requestOrderLineId='REPLACED';window.paint();window.__ui._roDirtyRestore_();});
  assert.equal(await page.locator('.ro-tier[data-tier="T1"] .ro-summary-appr-input').inputValue(),'120');
  assert((await page.locator('.ro-dirty-dropped').innerText()).includes('Approved value'));
  await page.evaluate(()=>{window.fixture.orders[0].status='pending_approval';window.paint();window.__ui._roDirtyRestore_();});
  assert.equal(await page.locator('.ro-summary-appr-input').count(),0);
 }finally{await browser.close();}
});
