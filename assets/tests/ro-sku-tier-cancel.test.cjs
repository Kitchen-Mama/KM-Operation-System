'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=process.env.PO_RELEASE_ROOT||path.resolve(__dirname,'../..'),base=process.env.BASE_MAIN_ROOT||root;
const read=p=>fs.readFileSync(path.join(fs.existsSync(path.join(root,p))?root:base,p),'utf8');
const source=read('assets/js/pages/request-order-draft.js').replace(/\}\)\(\);\s*$/,'window.__ui={recomputeCard,validateCard,decisionTargets,get locks(){return Object.keys(_roLocks);},get needsReadback(){return Object.keys(_roNeedsReadback);}};})();');
function fixture(){
 const f={orders:[{requestOrderId:'R',requestOrderNo:'REQ-DEMO',company:'KM',status:'draft',createdAt:'2026-12-16'},{requestOrderId:'OTHER',requestOrderNo:'REQ-OTHER',company:'KM',status:'draft',createdAt:'2026-12-16'}],lines:[],lineSources:[],warehouses:[],skuDetails:[],supplierPriceList:[]};
 for(const sku of ['SKU-A','SKU-B'])for(const [i,bucket]of ['T1','T2','T3'].entries())for(const country of ['US','CA']){
  const id=sku+'-'+bucket+'-'+country;
  f.lines.push({requestOrderId:'R',requestOrderLineId:id,sku,series:'SERIES',company:'KM',requestBucket:bucket,requestMonth:'2027-0'+(i+1),requestedQty:40,approvedQty:40,unitsPerCarton:40,lineStatus:'draft'});
  f.lineSources.push({requestOrderId:'R',requestOrderLineId:id,sku,company:'KM',country,marketplace:'Amazon',requestMonth:'2027-0'+(i+1)});
 }
 f.lines.push({...f.lines[0],requestOrderId:'OTHER',requestOrderLineId:'OTHER-L'});
 f.lineSources.push({...f.lineSources[0],requestOrderId:'OTHER',requestOrderLineId:'OTHER-L'});
 return f;
}
async function setup(width=1440){
 const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
 const browser=await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE,headless:true});
 const page=await browser.newPage({viewport:{width,height:1000}}),errors=[],network=[];
 page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>{network.push(r.request().url());return r.abort();});
 await page.setContent('<!doctype html><html><body><section id="request-order-draft-section"><div id="ro-groups"></div></section></body></html>');
 for(const p of ['assets/css/base.css','assets/css/components.css','assets/css/pages/procurement.css'])await page.addStyleTag({content:read(p)});
 await page.evaluate(f=>{
  window.fixture=f;window.calls=[];window.confirms=[];window.alerts=[];window.reads=0;window.otherWrites=[];window.epoch=1;window.requests=[];window.gapResolvers=[];window.environment='SYNTHETIC';
  window.alert=s=>window.alerts.push(s);window.confirm=s=>{window.confirms.push(s);return !window.decline;};
  window.KM={api:{workspaceApiActive:()=>true,getWorkspace:async(_name,params,opts)=>{
   window.requests.push({params,hasSignal:!!(opts&&opts.signal)});
   window.reads++;if(window.failRead)return {success:false,errors:[{code:'OFFLINE',message:'Synthetic read failure'}]};
   const data=structuredClone(window.fixture),id=params&&params.filters&&params.filters.requestOrderId;
   if(id){data.orders=data.orders.filter(o=>o.requestOrderId===id);data.lines=data.lines.filter(l=>l.requestOrderId===id);
    data.requestOrders=data.orders.map(o=>({...o,lineCount:data.lines.length}));data.detailsByRequestOrderId={[id]:{lines:data.lines}};
    data.pagination={pageNumber:1,pageSize:1,totalItems:data.orders.length,totalPages:data.orders.length};
    if(window.corruptTarget==='pagination')data.pagination.totalItems=2;
    if(window.corruptTarget==='missingLine')data.requestOrders[0].lineCount++;
    if(window.corruptTarget==='foreignHeader')data.requestOrders[0].requestOrderId='OTHER';
    if(window.corruptTarget==='foreignLine')data.lines[0].requestOrderId='OTHER';
    if(window.corruptTarget==='duplicateLine'){data.lines.push({...data.lines[0]});data.requestOrders[0].lineCount++;}
    if(window.corruptTarget==='epoch')window.epoch++;
    if(window.corruptTarget==='environment')window.environment='CHANGED';}
   return {success:true,data};
  }},DB:{
   isScopedReadEligible:()=>true,getRequestOrders:()=>window.fixture.orders,getRequestOrderLines:()=>window.fixture.lines,getRequestOrderLineSources:()=>window.fixture.lineSources,adaptRequestOrderWorkspace:d=>d,sourceWriteEpoch:()=>({planning:window.epoch}),envId:()=>window.environment,
   getOrderPlanningGap:async scope=>{const result={success:true,data:{gap_readiness:{ready:true},rows:['SKU-A','SKU-B'].map(sku=>({...scope,sku,calculated_at:'2026-12-16'}))}};if(window.holdGap)await new Promise(resolve=>window.gapResolvers.push(resolve));return result;},
   cancelRequestOrderTier:async payload=>{
    window.calls.push(payload);if(window.hold)await new Promise(r=>window.release=r);
    if(window.rejectWrite){const e=new Error('Synthetic refusal');e.kmServerAnswered=true;throw e;}
    let cancelled=0;
    window.fixture.lines.forEach(l=>{if(payload.request_order_line_ids.includes(l.requestOrderLineId)&&(!window.partial||cancelled===0)){l.lineStatus='cancelled';cancelled++;}});
    window.fixture.orders.forEach(o=>{if(!window.fixture.lines.some(l=>l.requestOrderId===o.requestOrderId&&l.lineStatus!=='cancelled'))o.status='cancelled';});
    window.epoch++;
    if(window.transportFailure)throw new TypeError('Failed to fetch');
    if(window.afterAckReadFailure)window.failRead=true;
    return {cancelled_lines:cancelled,skipped:0,cancelled_requests:window.fixture.orders.filter(o=>o.status==='cancelled').map(o=>o.requestOrderId)};
   },updateRequestOrderLineQty:p=>window.otherWrites.push(p),updateRequestOrderStatus:p=>window.otherWrites.push(p)
  }};
  window._roGapEvidence_=()=>({parts:[{openingQty:0,openingSource:'platform stock: available + FC transfer + FC processing',calculationDate:'2026-12-16',incoming:[],omittedIncomingCount:0,tiers:[1,2,3,4].map(i=>({tier:'T'+i,month:'2027-0'+i,demandQty:40,coveredQty:0,destinationGapQty:40,overseasCoveredQty:0,factoryCoveredQty:0,newProductionNeedQty:40,carryInQty:0,productionBatchQty:40,periodUseQty:40,carryOutQty:0,openingSupplyQty:0,incomingAddedQty:0,remainingSupplyQty:0}))}]});
 },fixture());
 await page.addScriptTag({content:source});
 await page.evaluate(async()=>{await initRequestOrderDraftPage();roToggleCard('R');});
 await page.waitForSelector('#ro-card-R [data-ro-details] .ro-details-table');
 return {browser,page,errors,network};
}
const cancel=(page,bucket,sku='SKU-A')=>page.locator('#ro-card-R .ro-sku-cancel[data-bucket="'+bucket+'"][data-sku="'+sku+'"]');
async function settled(page,n){await page.waitForFunction(n=>window.calls.length===n&&window.__ui.locks.length===0,n);}
for(const width of [1440,1024,390,320])test('SKU cancellation controls fit and retain T2/T3 distinction at '+width,async()=>{
 const {browser,page,errors,network}=await setup(width);
 try{
  assert.equal(await page.locator('#ro-card-R .ro-sku-cancel').count(),6);
  const bounds=await page.locator('#ro-card-R .ro-sku-cancel').evaluateAll(xs=>xs.map(el=>{const r=el.getBoundingClientRect(),td=el.closest('td').getBoundingClientRect();return {width:r.width,height:r.height,left:r.left,right:r.right,cellLeft:td.left,cellRight:td.right};}));
  for(const r of bounds){assert(r.height>=28);assert(r.width>=38);assert(r.left>=r.cellLeft-1);assert(r.right<=r.cellRight+1);}
  if(process.env.RO_DISPLAY_ARTIFACTS){fs.mkdirSync(process.env.RO_DISPLAY_ARTIFACTS,{recursive:true});await page.screenshot({path:path.join(process.env.RO_DISPLAY_ARTIFACTS,'sku-actions-'+width+'.png'),fullPage:true});}
  assert.deepEqual(errors,[]);assert.deepEqual(network,[]);assert.equal(await page.evaluate(()=>window.calls.length),0);
 }finally{await browser.close();}
});
for(const bucket of ['T1','T2','T3'])test('cancel '+bucket+' affects only the selected SKU and refreshes Details/months/totals',async()=>{
 const {browser,page,errors}=await setup();
 try{
  await cancel(page,bucket).click();await settled(page,1);
  assert.deepEqual(await page.evaluate(()=>window.calls[0].request_order_line_ids.slice().sort()),['SKU-A-'+bucket+'-CA','SKU-A-'+bucket+'-US']);
  assert.equal(await cancel(page,bucket).count(),0);
  assert.equal(await page.locator('#ro-total-qty-R').textContent(),'400');assert.equal(await page.locator('#ro-total-ctn-R').textContent(),'10');
  const targets=await page.evaluate(()=>window.__ui.decisionTargets('R').filter(t=>t.sku==='SKU-A'));
  assert.equal(targets.length,2);assert(targets.every(t=>t.months.length===2&&!t.months.includes('2027-0'+bucket.slice(1))));
  assert.equal(await page.locator('#ro-card-OTHER .ro-sku-cancel[data-bucket="T1"]').count(),0); // Other card remains collapsed, not recomputed.
  assert.equal(await page.evaluate(()=>window.fixture.lines.find(l=>l.requestOrderLineId==='OTHER-L').lineStatus),'draft');
  assert.equal(await page.locator('#ro-card-R').evaluate(el=>el.classList.contains('is-expanded')),true);
  await page.waitForSelector('#ro-card-R [data-ro-details] .ro-details-table');
  const table=page.locator('#ro-card-R [data-ro-details] .ro-details-table');
  assert.equal(await table.locator('tbody > tr').count(),2);
  const alpha=table.locator('tbody > tr').filter({hasText:'SKU-A'});
  assert.equal(await alpha.locator('td').last().textContent(),'160'); // Two sites x two remaining months x demand 40.
  assert.deepEqual(await page.evaluate(()=>window.otherWrites),[]);assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});
test('removing all months removes only that SKU from Details; last line cancels parent but retains history',async()=>{
 const {browser,page}=await setup();
 try{
  let n=0;
  for(const sku of ['SKU-A','SKU-B'])for(const bucket of ['T1','T2','T3']){
   await cancel(page,bucket,sku).click();await settled(page,++n);
   if(sku==='SKU-A'&&bucket==='T3'){
    await page.waitForSelector('#ro-card-R [data-ro-details] .ro-details-table');
    assert.equal(await page.locator('#ro-card-R [data-ro-details] tbody > tr').filter({hasText:'SKU-A'}).count(),0);
    assert.equal(await page.locator('#ro-card-R [data-ro-details] tbody > tr').filter({hasText:'SKU-B'}).count(),1);
   }
  }
  assert.equal(await page.locator('#ro-card-R').count(),0);
  assert.equal(await page.evaluate(()=>window.fixture.orders[0].status),'cancelled');
  assert.equal(await page.evaluate(()=>window.fixture.lines.filter(l=>l.requestOrderId==='R').length),12);
  assert.equal(await page.evaluate(()=>window.fixture.lines.filter(l=>l.requestOrderId==='R'&&l.lineStatus!=='cancelled').length),0);
  assert.equal(await page.evaluate(()=>window.fixture.lines.find(l=>l.requestOrderLineId==='OTHER-L').lineStatus),'draft');
  assert.equal(await page.locator('#ro-card-OTHER').count(),1);
 }finally{await browser.close();}
});
test('decline, foreign state and duplicate identities dispatch no cancellation',async()=>{
 const {browser,page}=await setup();
 try{
  await page.evaluate(()=>window.decline=true);await cancel(page,'T1').click();assert.equal(await page.evaluate(()=>window.calls.length),0);
  await page.evaluate(()=>{window.decline=false;window.savedButton=document.querySelector('#ro-card-R .ro-sku-cancel');document.getElementById('ro-card-R').dataset.status='pending_approval';});
  await page.evaluate(()=>roCancelSkuTier(window.savedButton));assert.equal(await page.evaluate(()=>window.calls.length),0);
  await page.evaluate(async()=>{document.getElementById('ro-card-R').dataset.status='draft';window.fixture.lines.push({...window.fixture.lines[0]});await initRequestOrderDraftPage();roToggleCard('R');});
  await cancel(page,'T1').click();assert.equal(await page.evaluate(()=>window.calls.length),0);
 }finally{await browser.close();}
});
for(const mode of ['partial','transportFailure','afterAckReadFailure','rejectWrite'])test(mode+' does not optimistically erase or auto-retry',async()=>{
 const {browser,page}=await setup();
 try{
  await page.evaluate(mode=>{window[mode]=true;window.savedButton=document.querySelector('#ro-card-R .ro-sku-cancel[data-sku="SKU-A"][data-bucket="T1"]');},mode);
  await page.evaluate(()=>roCancelSkuTier(window.savedButton));await settled(page,1);
  assert.equal(await page.evaluate(()=>window.calls.length),1);
  assert((await page.evaluate(()=>window.alerts)).length>0);
  if(mode!=='rejectWrite'){
   assert.deepEqual(await page.evaluate(()=>window.__ui.needsReadback),['ro:R']);
   await page.evaluate(()=>{window.failRead=false;return roCancelSkuTier(window.savedButton);});
   await page.waitForFunction(()=>window.__ui.locks.length===0);
   assert.equal(await page.evaluate(()=>window.calls.length),1);
  }
 }finally{await browser.close();}
});
test('command lock survives re-render and unrelated unsaved allocations survive cancellation',async()=>{
 const {browser,page}=await setup();
 try{
  await page.evaluate(()=>window.hold=true);await cancel(page,'T1').click();await page.waitForFunction(()=>window.calls.length===1);
  await page.evaluate(()=>{window.__ui.recomputeCard('R');roCancelSkuTier(document.querySelector('#ro-card-R .ro-sku-cancel[data-bucket="T2"]'));});
  assert.equal(await page.evaluate(()=>window.calls.length),1);
  assert.equal(await cancel(page,'T2').isDisabled(),true);
  await page.evaluate(()=>{window.hold=false;window.release();});await settled(page,1);
  await page.evaluate(()=>{
   const row=[...document.querySelectorAll('#ro-card-R tr[data-rk]')].find(r=>r.dataset.sku==='SKU-B'&&r.dataset.bucket==='T2');
   const a=row.querySelector('.ro-appr-input'),c=row.querySelector('.ro-co-input[data-company="KM"]');
   a.value='77';a.dispatchEvent(new Event('input',{bubbles:true}));c.value='77';c.dispatchEvent(new Event('input',{bubbles:true}));
  });
  await cancel(page,'T2').click();await settled(page,2);
  assert.equal(await page.locator('#ro-card-R .ro-co-input[data-line-id="SKU-B-T2-US"]').inputValue(),'77');
  assert.deepEqual(await page.evaluate(()=>window.otherWrites),[]);
 }finally{await browser.close();}
});

test('verified cancellation reads one Request and releases its lock before slow gap references',async()=>{
 const {browser,page}=await setup();
 try{
  await page.evaluate(()=>window.holdGap=true);
  await cancel(page,'T1').click();await settled(page,1);
  const requests=await page.evaluate(()=>window.requests);
  assert.equal(requests.length,2);assert.deepEqual(requests[1].params.filters,{requestOrderId:'R'});
  assert.deepEqual(requests[1].params.page,{number:1,size:1});assert.equal(requests[1].hasSignal,true);
  assert.equal(await cancel(page,'T1').count(),0);assert.equal(await cancel(page,'T2').isDisabled(),false);
  assert.equal(await page.locator('#ro-total-qty-R').textContent(),'400');
  assert.deepEqual(await page.evaluate(()=>window.__ui.needsReadback),[]);
  await page.waitForFunction(()=>window.gapResolvers.length>0);
  assert.deepEqual(await page.evaluate(()=>window.__ui.locks),[]);
 }finally{await browser.close();}
});
for(const mode of ['pagination','missingLine','foreignHeader','foreignLine','duplicateLine','epoch','environment'])test('targeted read rejects '+mode+' without declaring cancellation verified or replaying',async()=>{
 const {browser,page}=await setup();
 try{
  await page.evaluate(mode=>window.corruptTarget=mode,mode);
  await cancel(page,'T1').click();await settled(page,1);
  assert.deepEqual(await page.evaluate(()=>window.__ui.needsReadback),['ro:R']);
  assert.equal(await cancel(page,'T1').count(),1);assert.equal(await page.evaluate(()=>window.calls.length),1);
  assert((await page.evaluate(()=>window.alerts)).some(s=>s.includes('尚未完整確認')));
 }finally{await browser.close();}
});
test('legacy mode retains its existing authoritative read path',async()=>{
 const {browser,page}=await setup();
 try{
  await page.evaluate(()=>window.KM.api.workspaceApiActive=()=>false);
  await cancel(page,'T1').click();await settled(page,1);
  assert.equal(await cancel(page,'T1').count(),0);assert.equal(await page.locator('#ro-total-qty-R').textContent(),'400');
  assert.deepEqual(await page.evaluate(()=>window.__ui.needsReadback),[]);
 }finally{await browser.close();}
});
test('overlapping card readbacks settle through a full authoritative read without losing either card',async()=>{
 const {browser,page}=await setup();
 try{
  await page.evaluate(()=>{
   roToggleCard('OTHER');const original=window.KM.api.getWorkspace;
   window.KM.api.getWorkspace=async(...args)=>{const result=await original(...args);if(args[1]?.filters?.requestOrderId==='R')return new Promise(resolve=>window.releaseTarget=()=>resolve(result));return result;};
  });
  await cancel(page,'T1').click();await page.waitForFunction(()=>!!window.releaseTarget);
  await page.locator('#ro-card-OTHER .ro-sku-cancel[data-bucket="T1"]').click();
  await page.waitForFunction(()=>window.calls.length===2&&document.getElementById('ro-card-OTHER')===null);
  await page.evaluate(()=>window.releaseTarget());await settled(page,2);
  assert.equal(await cancel(page,'T1').count(),0);assert.equal(await page.locator('#ro-card-OTHER').count(),0);
  assert.deepEqual(await page.evaluate(()=>window.__ui.needsReadback),[]);
 }finally{await browser.close();}
});
