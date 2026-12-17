'use strict';
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../..'),read=p=>fs.readFileSync(path.join(root,p),'utf8');
const source=read('assets/js/pages/request-order-draft.js').replace(/\}\)\(\);\s*$/,'window.__overview={decisionFacts,loadDecisionDetails,recomputeCard,set(m){_roReadModel=m;},renderCard};})();');
let browser;
before(async()=>{const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');browser=await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE,headless:true});});
after(async()=>{await browser.close();});
function fixture(){
 const tier=(i,demand,covered,factory,carry,batch,left)=>({tier:'T'+i,month:'2027-0'+i,demandQty:demand,coveredQty:covered,destinationGapQty:demand-covered,overseasCoveredQty:0,factoryCoveredQty:factory,newProductionNeedQty:demand-covered-factory,carryInQty:carry,productionBatchQty:batch,periodUseQty:demand-covered-factory,carryOutQty:left,openingSupplyQty:0,incomingAddedQty:0,remainingSupplyQty:0,forecast:{regularBase:demand,targetPct:100,adjustedRegular:demand,special:0}});
 const a={calculationDate:'2026-12-16',openingQty:1,openingSource:'platform stock: available + FC transfer + FC processing',omittedIncomingCount:0,incoming:[{source:'KM',date:'2026-12-20',qty:320}],currentMonth:{month:'2026-12',demandQty:103,remainingDays:16,requiredByDate:'2026-12-31'},tiers:[tier(1,100,100,0,0,0,0),tier(2,118,118,0,0,0,0),tier(3,194,0,35,0,160,1),tier(4,0,0,0,1,0,1)]};
 a.tiers[0].openingSupplyQty=218;a.tiers[0].remainingSupplyQty=118;a.tiers[1].openingSupplyQty=118;
 const b={...a,openingQty:0,incoming:[],currentMonth:{...a.currentMonth,demandQty:0},tiers:[tier(1,13,0,5,0,30,22),tier(2,0,0,0,22,0,22),tier(3,0,0,0,22,0,22),tier(4,0,0,0,22,0,22)]};
 const m={orders:[{requestOrderId:'R',requestOrderNo:'REQ-FIXTURE',status:'draft',company:'KM',createdAt:'2026-12-16'}],lines:[],lineSources:[],warehouses:[],skuDetails:[],supplierPriceList:[]};
 for(const [sku,bucket,qty] of [['SKU-A','T1',0],['SKU-A','T3',160],['SKU-B','T1',30]]){
  const id=sku+bucket,month='2027-0'+bucket.slice(1);
  m.lines.push({requestOrderId:'R',requestOrderLineId:id,sku,company:'KM',requestBucket:bucket,requestMonth:month,requestedQty:qty,approvedQty:qty,unitsPerCarton:sku==='SKU-A'?40:30,lineStatus:'draft'});
  m.lineSources.push({requestOrderId:'R',requestOrderLineId:id,sku,company:'KM',country:'US',marketplace:'Amazon',sourceMonth:month});
 }
 return {model:m,proofs:{'SKU-A':{parts:[a]},'SKU-B':{parts:[b]}}};
}
async function setup(t,width){
 const page=await browser.newPage({viewport:{width,height:1000}}),errors=[],network=[];
 t.after(async()=>{await page.close();assert.deepEqual(errors,[]);assert.deepEqual(network,[]);});
 page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>{network.push(r.request().url());return r.abort();});
 await page.setContent('<meta name="viewport" content="width=device-width, initial-scale=1"><section id="request-order-draft-section"><div id="ro-groups"></div></section>');
 for(const p of ['base.css','components.css','pages/procurement.css'])await page.addStyleTag({content:read('assets/css/'+p)});
 await page.addStyleTag({content:'body{margin:0;padding:16px;box-sizing:border-box}'});
 await page.evaluate(f=>{
  window.f=f;window.reads=0;window.writes=[];window.alert=()=>{};window.confirm=()=>true;
  window.KM={DB:{getWarehouses:()=>[],getSkuDetails:()=>[],sourceWriteEpoch:()=>({planning:1}),getOrderPlanningGap:async scope=>{reads++;return {success:true,data:{gap_readiness:{ready:true},rows:Object.keys(f.proofs).map(sku=>({...scope,sku,calculated_at:'2026-12-16',proof:f.proofs[sku]}))}};}}};
  window._roGapEvidence_=row=>row.proof;
 },fixture());
 await page.addScriptTag({content:source});
 await page.evaluate(()=>{__overview.set(f.model);document.getElementById('ro-groups').innerHTML=__overview.renderCard(f.model.orders[0],f.model.lines);});
 await page.getByRole('button',{name:'Expand',exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('.ro-details-content')._roDecisionData);
 return page;
}
test('period stock preserves the 1 + 320 + 35 sources and shows current-month consumption',async t=>{
 const page=await setup(t,1440);
 const values=await page.evaluate(()=>{
  const r={success:true,data:{gap_readiness:{ready:true},rows:[{company:'KM',country:'US',marketplace:'Amazon',sku:'SKU-A',proof:f.proofs['SKU-A']}]}};
  return __overview.decisionFacts({company:'KM',country:'US',marketplace:'Amazon',sku:'SKU-A',months:['2027-01','2027-03']},r);
 });
 assert.equal(values.overview.stock,356);assert.equal(values.overview.demand,515);assert.equal(values.overview.currentCovered,103);assert.equal(values.suggested,160);
 const rows=values.overview.months;assert.deepEqual(rows.map(m=>m.covered),[100,118,35]);
 assert.equal(356-103-rows.reduce((s,m)=>s+m.covered,0),0);
});
for(const width of [1440,1024,390,320])test('six-column compact overview and default-open drilldown at '+width,async t=>{
 const page=await setup(t,width),table=page.locator('.ro-overview-table');
 assert.equal(await page.locator('.ro-total-section').count(),1);
 assert.deepEqual(await table.locator('thead th').allTextContents(),['SKU','Company','總庫存','總需求','建議下單量','核准下單量']);
 assert.deepEqual(await table.locator('tbody tr').evaluateAll(xs=>xs.map(x=>x.cells.length)),[6,6]);
 assert.equal(await table.locator('.ro-decision-tile').count(),0);
 const row=table.locator('tbody tr').filter({hasText:'SKU-A'});
 assert.deepEqual(await row.locator('td').allTextContents(),['SKU-A','KM 160ResUS 0ResTW 0','356','515','160','160']);
 if(width>=1024)assert(await row.evaluate(el=>el.getBoundingClientRect().height)<=48);
 const sizes=await page.locator('.ro-tier[data-tier="T1"] .ro-add-sku,.ro-tier[data-tier="T1"] .ro-tier-note-btn').evaluateAll(xs=>xs.map(x=>{const r=x.getBoundingClientRect();return [r.width,r.height];}));
 assert.deepEqual(sizes,[[96,30],[96,30]]);
 await row.locator('td:first-child button').click();
 const popup=page.locator('#ro-decision-proof');
 assert.equal(await popup.locator('.ro-decision-tile[open]').count(),3);
 assert.deepEqual(await popup.locator('.ro-decision-tile summary strong').allTextContents(),['515','356','160']);
 assert.deepEqual(await popup.locator('.ro-decision-tile').nth(1).locator('.ro-tile-breakdown p b').allTextContents(),['1','320','0','35','0']);
 const visible=await popup.innerText();assert(!visible.includes('來源參考'));assert(!visible.includes('勿再相加'));assert(!visible.includes('本期可抵用量'));
 assert.equal(await popup.locator('.ro-site-summary tbody tr').count(),1);
 assert.equal(await popup.locator('.ro-site-review').count(),0);
 const ledger=await popup.locator('.ro-period-ledger tbody tr').allTextContents();
 assert(ledger[0].includes('本月剩餘 FC103103'));assert(ledger[3].includes('T3 · 2027-0319435160'));
 const bounds=await popup.evaluate(el=>{const b=el.querySelector('.pc-modal__body');return {width:el.getBoundingClientRect().width,viewport:innerWidth,scroll:b.scrollWidth,client:b.clientWidth};});
 assert(bounds.width<=bounds.viewport);assert(bounds.scroll<=bounds.client+1);
 assert.deepEqual(await popup.locator('.ro-period-ledger thead th').first().evaluate(el=>{const c=getComputedStyle(el);return [c.backgroundColor,c.color];}),['rgb(243, 244, 246)','rgb(75, 85, 99)']);
 if(process.env.RO_DISPLAY_ARTIFACTS){fs.mkdirSync(process.env.RO_DISPLAY_ARTIFACTS,{recursive:true});await page.screenshot({path:path.join(process.env.RO_DISPLAY_ARTIFACTS,'compact-popup-'+width+'.png')});}
 await popup.locator('.ro-site-summary button').click();
 assert.equal(await popup.locator('.ro-site-review').count(),1);assert.equal(await popup.locator('.ro-decision-tile[open]').count(),3);
 await popup.locator('.ro-site-review > .ro-details-gap').click();assert.equal(await popup.locator('.ro-review-period').count(),3);
 await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'Collapse',exact:true}).click();await page.getByRole('button',{name:'Expand',exact:true}).click();assert.equal(await page.evaluate(()=>reads),1);
 if(process.env.RO_DISPLAY_ARTIFACTS)await page.screenshot({path:path.join(process.env.RO_DISPLAY_ARTIFACTS,'compact-main-'+width+'.png'),fullPage:true});
});
test('approved edits never change recommendations and cancellation stays local until Save',async t=>{
 const page=await setup(t,1440),row=()=>page.locator('.ro-overview-table tbody tr').filter({hasText:'SKU-A'});
 await page.locator('.ro-tier[data-tier="T2T3"] .ro-summary-appr-input[data-sku="SKU-A"]').fill('200');
 assert.equal(await row().locator('td').nth(4).textContent(),'160');assert.equal(await row().locator('td').nth(5).textContent(),'200');
 assert.equal(await page.locator('#ro-total-appr-R').textContent(),'230');
 assert(await row().evaluate(el=>el.classList.contains('ro-summary-mismatch')));assert(await page.locator('.ro-save-btn').isDisabled());
 await page.locator('.ro-sku-cancel[data-sku="SKU-A"][data-bucket="T3"]').click();
 assert.equal(await row().locator('td').nth(4).textContent(),'0');
 assert.equal(await row().getAttribute('data-ro-selected-months'),'2027-01');
 assert.equal(await row().locator('td').nth(2).textContent(),'356');assert.equal(await row().locator('td').nth(3).textContent(),'515');
 assert.equal(await page.evaluate(()=>reads),1);assert.deepEqual(await page.evaluate(()=>writes),[]);
});
test('late arrivals stay visible without being applied early, and missing evidence stays unknown',async t=>{
 const page=await setup(t,1440);
 const result=await page.evaluate(()=>{
  const target={company:'KM',country:'US',marketplace:'Amazon',sku:'SKU-A',months:['2027-01']};
  const proof=structuredClone(f.proofs['SKU-A']);proof.parts[0].incoming.push({source:'KM',date:'2027-03-15',qty:100});
  const r={success:true,data:{gap_readiness:{ready:true},rows:[{...target,proof}]}};
  const before=JSON.stringify(r),late=__overview.decisionFacts(target,r),unchanged=before===JSON.stringify(r);proof.parts[0].omittedIncomingCount=1;
  const unknown=__overview.decisionFacts(target,r);
  proof.parts[0].omittedIncomingCount=0;proof.parts[0].openingSource='UNCONFIRMED';
  const unknownOpening=__overview.decisionFacts(target,r);
  return {late,unknown,unknownOpening,unchanged};
 });
 assert.equal(result.late.overview.stock,456);assert.equal(result.late.overview.demand,515);assert.equal(result.late.suggested,0);assert.equal(result.late.overview.months[0].covered,100);
 assert.equal(result.unknown.overview.stock,null);assert.equal(result.unknown.overview.demand,null);
 assert.equal(result.unknownOpening.overview.stock,null);assert.equal(result.unknownOpening.overview.available,null);assert.equal(result.unknownOpening.overview.overseas,null);
 assert.equal(result.unchanged,true);
});
test('allocated overseas opening is listed once under overseas stock, never relabelled as site stock',async t=>{
 const page=await setup(t,1440);
 const facts=await page.evaluate(()=>{
  const proof=structuredClone(f.proofs['SKU-A']);proof.parts[0].openingSource='allocated overseas warehouse stock (not the shared whole pool)';
  return __overview.decisionFacts({company:'KM',country:'US',marketplace:'Amazon',sku:'SKU-A',months:['2027-03']},{success:true,data:{gap_readiness:{ready:true},rows:[{company:'KM',country:'US',marketplace:'Amazon',sku:'SKU-A',proof}]}});
 });
 assert.equal(facts.overview.available,0);assert.equal(facts.overview.overseas,1);assert.equal(facts.overview.stock,356);
});
