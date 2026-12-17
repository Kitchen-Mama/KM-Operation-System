'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=process.env.PO_RELEASE_ROOT||path.resolve(__dirname,'../..'),base=process.env.BASE_MAIN_ROOT||root;
const read=p=>fs.readFileSync(path.join(fs.existsSync(path.join(root,p))?root:base,p),'utf8');
const instrumented=read('assets/js/pages/request-order-draft.js').replace(/\}\)\(\);\s*$/,'window.__ui={decisionFacts,decisionTable};})();');
const tier=i=>({tier:'T'+i,month:'2027-0'+i,demandQty:100,coveredQty:20,destinationGapQty:80,overseasCoveredQty:10,factoryCoveredQty:5,newProductionNeedQty:65,carryInQty:0,productionBatchQty:80,periodUseQty:65,carryOutQty:15,openingSupplyQty:20,incomingAddedQty:0,remainingSupplyQty:0});
const makeProof=incoming=>({parts:[{calculationDate:'2026-12-16',openingQty:50,openingSource:'platform stock: available + FC transfer + FC processing',incoming,omittedIncomingCount:0,tiers:[1,2,3,4].map(tier)}]});
const target=(country='US')=>({company:'KM',country,marketplace:'AMAZON_US',sku:'SKU-DEMO',months:['2027-01','2027-03']});
function response(country,proof){return {success:true,data:{gap_readiness:{ready:true},rows:[{company:'KM',country,marketplace:'AMAZON_US',sku:'SKU-DEMO',calculated_at:'2026-12-16',proof}]}};}
function runtime(){const window={KM:{DB:{}}};vm.runInNewContext(instrumented,{window,document:{addEventListener(){}},console,_roGapEvidence_:r=>r.proof});return window.__ui;}
const event=(source,qty,date='2027-01-01',id=source)=>({source,qty,date,id});
test('real qualified-incoming owner emits KM; stored event is displayed without changing allocation',()=>{
 const R=require(path.join(base,'assets/js/core/supply-planning-destination-runtime.js'));
 const A=require(path.join(base,'assets/js/core/supply-planning-demand-allocation.js'));
 const marketplaces=[{marketplace_id:'MP-DEMO',company:'KM',country:'US',marketplace:'AMAZON_US',status:'active',marketplace_display_name:'Amazon US'}];
 const scope=A.normalizeRecommendationDestination({destinationType:'MARKETPLACE',company:'KM',country:'US',marketplace:'AMAZON_US'},{marketplaces}).destination;
 const result=R.resolveMarketplaceQualifiedIncoming({candidates:[{ref:'SYNTHETIC',company:'KM',country:'US',marketplace:'AMAZON_US',sku:'SKU-DEMO',status:'shipped',eta:'2026-12-20',quantity:60}],marketplaces,scope,requiredByDate:'2027-01-01'});
 assert.equal(result.qualifiedEvents.length,1);assert.equal(result.qualifiedEvents[0].sourceType,'KM');
 const incoming=result.qualifiedEvents.map(e=>({id:e.incomingId,date:e.eta,qty:e.eligibleQty,source:e.sourceType}));
 const p=makeProof(incoming.concat(event('ONGOING_ORDER',25,'2027-02-01'))),r=response('US',p),before=JSON.stringify(r);
 const f=runtime().decisionFacts(target(),r);
 assert.equal(f.way,60);assert.equal(f.ongoing,25);assert.equal(JSON.stringify(r),before);
});
test('known shipment sources count once each; Ongoing stays separate and cutoff unchanged',()=>{
 const incoming=['KM','KM_SHIPMENT_LINE','SHIPMENT','PLANNED_SHIPMENT','UNATTRIBUTED_SHIPMENT','SHIPPED_IN_TRANSIT'].map((s,i)=>event(s,i+1));
 incoming.push(event('ONGOING_ORDER',40,'2027-03-01'),event('ONGOING_PO',5,'2027-03-01'),event('KM',999,'2027-03-02'));
 const f=runtime().decisionFacts(target(),response('US',makeProof(incoming)));
 assert.equal(f.way,21);assert.equal(f.ongoing,45);
});
test('unknown source, omitted events and absent proof never turn into zero',()=>{
 const ui=runtime();
 for(const p of [makeProof([event('UNKNOWN',50)]),{parts:[{...makeProof([]).parts[0],omittedIncomingCount:1}]}]){
  const f=ui.decisionFacts(target(),response('US',p));assert.equal(f.way,null);assert.equal(f.ongoing,null);
 }
 assert.equal(ui.decisionFacts(target(),response('US',null)).reason,'DETAILS_UNAVAILABLE');
 const zero=ui.decisionFacts(target(),response('US',makeProof([])));assert.equal(zero.way,0);assert.equal(zero.ongoing,0);
});
test('stored per-part allocated quantities add without collapsing shared physical identity',()=>{
 const p=makeProof([event('KM',20,'2027-01-01','SAME')]);p.parts.push({...p.parts[0],incoming:[event('KM',30,'2027-01-01','SAME')]});
 assert.equal(runtime().decisionFacts(target(),response('US',p)).way,50);
});
test('foreign scope, stale run and unknown constituent prevent a false cross-site total',()=>{
 const ui=runtime(),p=makeProof([event('KM',60)]);
 assert.equal(ui.decisionFacts(target('CA'),response('US',p)).reason,'DETAILS_UNAVAILABLE');
 const stale=response('US',p);stale.data.gap_readiness={ready:false,state:'STALE_RUN'};
 assert.equal(ui.decisionFacts(target(),stale).reason,'STALE_RUN');
 const html=ui.decisionTable([target(),target('CA')],[response('US',p),response('CA',makeProof([event('UNKNOWN',10)]))],'R');
 assert.match(html.split('<template')[0],/2 站點/);assert.match(html.split('<template')[0],/<small>本期可抵用<\/small><strong>--<\/strong>/);
});
for(const width of [1440,1024,390,320])test('SKU totals and each site match, with no popup horizontal scroll at '+width,async()=>{
 const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
 const browser=await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE,headless:true});
 try{
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[],requests=[];
  page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>{requests.push(r.request().url());return r.abort();});
  await page.setContent('<!doctype html><html><body><div id="host"></div></body></html>');
  for(const p of ['assets/css/base.css','assets/css/components.css','assets/css/pages/procurement.css'])await page.addStyleTag({content:read(p)});
  await page.evaluate(()=>{window.KM={DB:{}};window._roGapEvidence_=r=>r.proof;});await page.addScriptTag({content:instrumented});
  const ts=[target(),target('CA')],rs=[response('US',makeProof([event('KM',60),event('ONGOING_ORDER',25,'2027-02-01')])),response('CA',makeProof([event('KM',40),event('ONGOING_ORDER',15,'2027-02-01')]))];
  await page.evaluate(({ts,rs})=>document.getElementById('host').innerHTML=window.__ui.decisionTable(ts,rs,'R'),{ts,rs});
  const row=page.locator('.ro-details-table > tbody > tr');
  assert.equal(await row.count(),1);
  const displayed=await row.locator('td').allTextContents();
  assert.deepEqual(displayed.slice(0,2),['SKU-DEMO','2 站點']);
  assert.deepEqual(await row.locator('.ro-decision-tile summary strong').allTextContents(),['400','140','320']);
  const sources=await row.locator('.ro-decision-tile').nth(1).locator('.ro-tile-breakdown p b').allTextContents();
  assert.deepEqual(sources,['0','100','100','40','20','40']);
  assert.equal(await row.getAttribute('data-ro-selected-gap'),'320');
  assert.match(displayed[2],/申請月份：2027-01、2027-03/,'selected-period totals are not labelled as a full horizon');
  await row.locator('button').click();
  const popup=page.locator('#ro-decision-proof');assert.equal(await popup.locator('.ro-site-review').count(),2);
  const values=await popup.locator('.ro-site-review').evaluateAll(xs=>xs.map(el=>[...el.querySelectorAll('.ro-decision-tile:nth-child(2) .ro-tile-breakdown p b')].map(e=>e.textContent)));
  assert.deepEqual(values,[['0','50','60','20','10','25'],['0','50','40','20','10','15']]);
  const size=await popup.evaluate(el=>{const b=el.querySelector('.pc-modal__body');return {right:el.getBoundingClientRect().right,width:innerWidth,scroll:b.scrollWidth,client:b.clientWidth};});
  assert(size.right<=size.width);assert(size.scroll<=size.client+1);
  if(process.env.RO_DISPLAY_ARTIFACTS){fs.mkdirSync(process.env.RO_DISPLAY_ARTIFACTS,{recursive:true});await page.screenshot({path:path.join(process.env.RO_DISPLAY_ARTIFACTS,'incoming-'+width+'.png')});}
  assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
 }finally{await browser.close();}
});
