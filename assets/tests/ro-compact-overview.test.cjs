'use strict';
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../..'),read=p=>fs.readFileSync(path.join(root,p),'utf8');
const source=read('assets/js/pages/request-order-draft.js').replace(/\}\)\(\);\s*$/,'window.__overview={decisionFacts,decisionTargets,loadDecisionDetails,recomputeCard,approve,saveTierNote,setLoad(fn){loadAndRender=fn;},set(m){_roReadModel=m;},renderCard};})();');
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
 await page.waitForFunction(()=>document.querySelector('.ro-details-content').dataset.loading==='false');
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

test('Taipei month-start timestamps resolve to the correct tier without changing persisted values',async t=>{
 const page=await setup(t,1440);
 const r=await page.evaluate(async()=>{
  const line=f.model.lines.find(l=>l.sku==='SKU-B'),source=f.model.lineSources.find(s=>s.requestOrderLineId===line.requestOrderLineId);
  line.requestMonth='2026-12-31T16:00:00.000Z';source.sourceMonth=line.requestMonth;
  const before=JSON.stringify(f.model);await __overview.loadDecisionDetails('R',true);
  return {target:__overview.decisionTargets('R').find(t=>t.sku==='SKU-B'),unchanged:before===JSON.stringify(f.model)};
 });
 assert.deepEqual(r.target.months,['2027-01']);assert.equal(r.unchanged,true);
 const row=page.locator('.ro-overview-table tbody tr').filter({hasText:'SKU-B'});
 assert.deepEqual(await row.locator('td').allTextContents(),['SKU-B','5','13','30','30']);
 await row.locator('button').click();assert.deepEqual(await page.locator('#ro-decision-proof .ro-decision-tile summary strong').allTextContents(),['13','5','30']);
 assert.deepEqual(await page.evaluate(()=>writes),[]);
});

test('a genuine month mismatch is still refused instead of shifted to fit a tier',async t=>{
 const page=await setup(t,1440);
 await page.evaluate(async()=>{f.model.lineSources.find(s=>s.sku==='SKU-B').sourceMonth='2026-12';await __overview.loadDecisionDetails('R',true);});
 const row=page.locator('.ro-overview-table tbody tr').filter({hasText:'SKU-B'});
 assert.match(await row.innerText(),/計算未確認/);assert.equal(await row.locator('td').nth(3).textContent(),'--');
 await row.locator('button').click();await page.locator('#ro-decision-proof .ro-site-summary button').click();assert.match(await page.locator('#ro-decision-proof').innerText(),/月份不符/);
 assert.deepEqual(await page.evaluate(()=>writes),[]);
});
for(const width of [1440,1024,390,320])test('five-column compact overview and default-open drilldown at '+width,async t=>{
 const page=await setup(t,width),table=page.locator('.ro-overview-table');
 assert.equal(await page.locator('.ro-total-section').count(),1);
 assert.deepEqual(await table.locator('thead th').allTextContents(),['SKU','總庫存','總需求','建議下單量','核准下單量']);
 assert.deepEqual(await table.locator('tbody tr').evaluateAll(xs=>xs.map(x=>x.cells.length)),[5,5]);
 assert.equal(await table.locator('.ro-decision-tile').count(),0);
 const row=table.locator('tbody tr').filter({hasText:'SKU-A'});
 assert.deepEqual(await row.locator('td').allTextContents(),['SKU-A','356','515','160','160']);
 if(width>1100){const tops=await page.locator('.ro-decision-grid > .sp-section').evaluateAll(xs=>xs.map(x=>Math.round(x.getBoundingClientRect().top)));assert.equal(new Set(tops).size,1);}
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
 assert.equal(await row().locator('td').nth(3).textContent(),'160');assert.equal(await row().locator('td').nth(4).textContent(),'200');
 assert.equal(await page.locator('#ro-total-appr-R').textContent(),'230');
 assert(await row().evaluate(el=>el.classList.contains('ro-summary-mismatch')));assert(await page.locator('.ro-save-btn').isDisabled());
 await page.locator('.ro-sku-cancel[data-sku="SKU-A"][data-bucket="T3"]').click();
 assert.equal(await row().locator('td').nth(3).textContent(),'0');
 assert.equal(await row().getAttribute('data-ro-selected-months'),'2027-01');
 assert.equal(await row().locator('td').nth(1).textContent(),'356');assert.equal(await row().locator('td').nth(2).textContent(),'515');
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

test('two scoped reads at a time publish completed SKU evidence before a slow site finishes',async t=>{
 const page=await setup(t,1440);
 await page.evaluate(()=>{
  f.model.lineSources.forEach((s,i)=>{s.country=['US','UK','CA'][i];});
  window.waiting={};window.activeReads=0;window.maxReads=0;
  KM.DB.getOrderPlanningGap=scope=>new Promise(resolve=>{activeReads++;maxReads=Math.max(maxReads,activeReads);waiting[scope.country]=()=>{activeReads--;resolve({success:true,data:{gap_readiness:{ready:true},rows:Object.keys(f.proofs).map(sku=>({...scope,sku,proof:f.proofs[sku]}))}});};});
  window.readFlight=__overview.loadDecisionDetails('R',true);
 });
 await page.waitForFunction(()=>waiting.US&&waiting.UK);assert.equal(await page.evaluate(()=>activeReads),2);
 await page.locator('.ro-tier[data-tier="T1"] .ro-summary-appr-input[data-sku="SKU-B"]').fill('50');
 await page.evaluate(()=>waiting.US());await page.waitForFunction(()=>waiting.CA);await page.evaluate(()=>waiting.CA());
 const row=page.locator('.ro-overview-table tbody tr').filter({hasText:'SKU-B'});
 await page.waitForFunction(()=>document.querySelector('[data-ro-sku="SKU-B"] td:nth-child(2)').textContent==='5');
 assert.deepEqual(await row.locator('td').allTextContents(),['SKU-B','5','13','30','50']);
 assert(await page.evaluate(()=>document.activeElement.matches('.ro-summary-appr-input[data-sku="SKU-B"]')&&document.activeElement.value==='50'));
 assert.equal(await page.evaluate(()=>document.querySelector('[data-ro-details]').dataset.loading),'true');
 await page.evaluate(async()=>{waiting.UK();await readFlight;});assert.equal(await page.evaluate(()=>maxReads),2);
});

test('saved tier Note is visible and manual-add marker is preserved without exposing HTML',async t=>{
 const page=await setup(t,1440);
 await page.evaluate(()=>{
  f.model.lines.find(l=>l.sku==='SKU-B').note='[RO_MANUAL_ADD_V1:SAFE_MARKER_123456]\nEarlier note';
  function paint(){__overview.set(f.model);document.getElementById('ro-groups').innerHTML=__overview.renderCard(f.model.orders[0],f.model.lines);}
  __overview.setLoad(async()=>{paint();return true;});paint();
  KM.DB.updateRequestOrderLineQty=async p=>{writes.push(p);p.lines.forEach(e=>{f.model.lines.find(l=>l.requestOrderLineId===e.request_order_line_id).note=e.note;});return {};};
 });
 assert.match(await page.locator('.ro-saved-note').innerText(),/Earlier note/);
 await page.getByRole('button',{name:'Expand',exact:true}).click();
 await page.evaluate(()=>roAddNote('R','T1'));
 await page.locator('#ro-note-box-R-T1 textarea').fill('COO note <script>bad()</script>');
 await page.getByRole('button',{name:'Save Note',exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('.ro-saved-note').textContent.includes('COO note'));
 assert.equal(await page.locator('.ro-saved-note script').count(),0);
 assert(!((await page.locator('.ro-saved-note').allTextContents()).join('')).includes('RO_MANUAL_ADD_V1'));
 assert.match(await page.evaluate(()=>f.model.lines.find(l=>l.sku==='SKU-B').note),/^\[RO_MANUAL_ADD_V1:SAFE_MARKER_123456\]/);
});

for(const width of [1440,320])test('Factory PO modal precedes approval; cancel is zero-write and confirm converts once at '+width,async t=>{
 const page=await setup(t,width);
 await page.evaluate(()=>{
  f.model.orders[0].status='pending_approval';
  __overview.setLoad(async()=>true);
  KM.DB.updateRequestOrderStatus=async p=>{writes.push({action:'approve',...p});return {};};
  KM.DB.createPurchaseOrderFromRequest=async p=>{writes.push({action:'convert',...p});return {purchase_orders:[{request_bucket:'T1',po_no:'F-1'},{request_bucket:'T2_T3',po_no:'F-2'}]};};
  __overview.approve('R');
 });
 const modal=page.locator('#ro-factory-po-dialog');await modal.waitFor();
 assert.equal(await modal.locator('input').count(),2);assert.deepEqual(await page.evaluate(()=>writes),[]);
 assert(await modal.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().width<=innerWidth));
 assert(await modal.evaluate(el=>{const r=el.getBoundingClientRect();return Math.abs(r.x+r.width/2-innerWidth/2)<=2&&Math.abs(r.y+r.height/2-innerHeight/2)<=2;}));
 if(process.env.RO_DISPLAY_ARTIFACTS)await page.screenshot({path:path.join(process.env.RO_DISPLAY_ARTIFACTS,'factory-po-'+width+'.png')});
 await modal.getByRole('button',{name:'Cancel',exact:true}).click();assert.deepEqual(await page.evaluate(()=>writes),[]);
 await page.evaluate(()=>{window.approveFlight=__overview.approve('R');});
 await modal.locator('[data-group="T1"]').fill('F-1');await modal.locator('[data-group="T2_T3"]').fill('F-2');
 await modal.getByRole('button',{name:'Approve & Create PO',exact:true}).click();await page.evaluate(()=>approveFlight);
 const writes=await page.evaluate(()=>window.writes);assert.deepEqual(writes.map(x=>x.action),['approve','convert']);assert.deepEqual(writes[0].factory_po_numbers,{T1:'F-1',T2_T3:'F-2'});
});

test('old backend blocks Factory PO approval without posting or showing a form',async t=>{
 const page=await setup(t,1440);
 await page.evaluate(()=>{KM_PRODUCTION_GUARD_={canSetRequestFactoryPo:()=>false};__overview.approve('R');});
 assert.equal(await page.locator('#ro-factory-po-dialog').count(),0);assert.deepEqual(await page.evaluate(()=>writes),[]);
});

test('merged Request asks for one Factory PO and an unknown approval never dispatches conversion',async t=>{
 const page=await setup(t,1440);
 await page.evaluate(()=>{
  f.model.orders[0].poGroupingMode='MERGED';window.KM_PRODUCTION_GUARD_={canSetRequestFactoryPo:()=>true,canMergeRequestTiers:()=>true};
  __overview.setLoad(async()=>true);
  KM.DB.updateRequestOrderStatus=async p=>{writes.push({action:'approve',...p});throw new TypeError('Failed to fetch');};
  KM.DB.createPurchaseOrderFromRequest=async p=>{writes.push({action:'convert',...p});return {};};
  window.approveFlight=__overview.approve('R');
 });
 const modal=page.locator('#ro-factory-po-dialog');assert.equal(await modal.locator('input').count(),1);
 await modal.locator('[data-group="MERGED"]').fill('F-MERGED');await modal.getByRole('button',{name:'Approve & Create PO',exact:true}).click();await page.evaluate(()=>approveFlight);
 assert.deepEqual((await page.evaluate(()=>writes)).map(p=>p.action),['approve']);
 await page.evaluate(()=>__overview.approve('R'));assert.deepEqual((await page.evaluate(()=>writes)).map(p=>p.action),['approve']);assert.equal(await modal.count(),0);
});
