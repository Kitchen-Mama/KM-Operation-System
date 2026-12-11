'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const allocator=require('../js/core/supply-planning-daily-warehouse-allocation.js');
const key='km||us||shopify',other='km||us||target';
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function host(){const c=vm.createContext({escapeReplenHtml:esc,_irAppliedScopeKey_:()=>key,_irRecommendationWorkspaceEnabled:()=>true,_irResultMatchesAppliedScope_:()=>true,
  _irRecoState:{scope:{company:'KM',country:'US',marketplace:'Shopify'},status:'READY',linesBySku:{}}});
  const {extract}=require('./fixtures/po-main-frontend-extract.cjs');vm.runInContext('var _irSiteOverseasPhysical_={scope:null,bySku:{}};'+extract(fs.readFileSync('assets/js/pages/inventory-replenishment.js','utf8'),n=>n.startsWith('_irSiteOverseas'),()=>false).map(f=>f.text).join('\n'),c);return c;}
function summary(){return{conditionPolicy:'SKU_CONDITION_V1',version:'DAILY_3PL_V1',roundingPolicy:'FLOOR_PER_WAREHOUSE',calculationDate:'2026-12-10',receiverCount:2,openingQty:7,
  siteAllocations:[{siteKey:key,marketplace:'Shopify',openingQty:7},{siteKey:other,marketplace:'Target',openingQty:6}],
  warehouseQty:{A:107,B:0},reconciliation:[
    {lotId:'STOCK:A',warehouseId:'A',poolQty:10,allocatedQty:8,unallocatedQty:2,perSite:[{siteKey:key,qty:5},{siteKey:other,qty:3}]},
    {lotId:'STOCK:B',warehouseId:'B',poolQty:9,allocatedQty:5,unallocatedQty:4,perSite:[{siteKey:key,qty:2},{siteKey:other,qty:3}]},
    {lotId:'SHIP-100',warehouseId:'A',poolQty:100,allocatedQty:100,unallocatedQty:0,perSite:[{siteKey:key,qty:100}]}
  ]};}
test('warehouse detail shows each STOCK allocation, not incoming-inclusive warehouseQty or raw pool',()=>{
  const c=host(),s=summary(),a=c._irSiteOverseasProject_(s,key,[{warehouseId:'A',warehouseName:'Alpha'},{warehouseId:'B',warehouseName:'Beta'}]);
  assert.equal(a.ok,true);assert.equal(a.qty,7);assert.equal(a.poolQty,19);assert.equal(a.unallocatedQty,6);
  assert.deepEqual(JSON.parse(JSON.stringify(a.rows.map(r=>[r.warehouseName,r.qty]))),[['Alpha',5],['Beta',2]]);
  const html=c._irSiteOverseasDetail_({audit:a});assert.match(html,/Alpha/);assert.match(html,/Beta/);assert.match(html,/Shopify/);assert.match(html,/Target/);
  assert(!html.includes('Allocated to this site'));assert(!html.includes('107'));assert(a.receiversComplete);
});
test('repeated full summaries are deduped; divergent lanes and stale scope never provide a total',()=>{
  const c=host(),s=summary();c._irRecoState.linesBySku.SKU=[{overseasAllocation:s},{overseasAllocation:JSON.parse(JSON.stringify(s))}];
  assert.equal(c._irSiteOverseasAllocation_('SKU').qty,7);
  c._irRecoState.linesBySku.SKU[1].overseasAllocation.openingQty=8;assert.equal(c._irSiteOverseasAllocation_('SKU').reason,'ALLOCATION_LINE_CONFLICT');
  c._irResultMatchesAppliedScope_=()=>false;assert.equal(c._irSiteOverseasAllocation_('SKU').qty,null);
});
test('missing demand names the receiver and preserves physical warehouse labels without inventing allocations',()=>{
  const c=host();c._irRecoState.linesBySku.SKU=[{blocked:true,blockedReason:'DAILY_ALLOCATION_DEMAND_UNKNOWN: '+other}];
  const v=c._irSiteOverseasAllocation_('SKU',{rows:[{warehouseId:'A',warehouseName:'Alpha',qty:100},{warehouseId:'B',warehouseName:'Beta',qty:200}]});
  assert.equal(v.qty,null);assert.equal(v.text,'Unallocated');assert.doesNotMatch(c._irSiteOverseasReason_(v.reason),/Missing Forecast|Shared stock remains/);const html=c._irSiteOverseasDetail_(v);
  assert.doesNotMatch(html,/Missing Forecast|sales demand basis|Shared stock remains|<table/);assert.match(html,/replen-tp-wh/);assert.match(html,/Alpha/);assert.match(html,/Beta/);assert(!html.includes('>0<'));
});
test('legacy Sandbox receiver scope triples normalize without guessing or mutating the response',()=>{
  const c=host(),s=summary();s.siteAllocations=[{company:'KM',country:'US',marketplace:'Shopify',openingQty:7},{company:'KM',country:'US',marketplace:'Target',openingQty:6}];
  const original=JSON.stringify(s);assert(c._irSiteOverseasProject_(s,key,[]).ok);assert.equal(JSON.stringify(s),original);
  s.siteAllocations[0].siteKey='FOREIGN';assert.equal(c._irSiteOverseasProject_(s,key,[]).ok,false);
});
test('zero allocations remain visible and unsafe or unreconciled quantities fail closed',()=>{
  const c=host();for(const mutate of [s=>s.roundingPolicy='BALANCED_REMAINDER',s=>s.reconciliation[0].perSite[0].qty=5.5,
    s=>s.reconciliation[0].unallocatedQty=99,s=>s.openingQty=8,s=>s.siteAllocations[1].openingQty=99,
    s=>s.reconciliation.push(s.reconciliation[0])]){const s=summary();mutate(s);assert.equal(c._irSiteOverseasProject_(s,key,[]).ok,false);}
  const s=summary();s.openingQty=5;s.siteAllocations[0].openingQty=5;s.siteAllocations[1].openingQty=8;
  s.reconciliation[1].perSite=[{siteKey:other,qty:5}];const a=c._irSiteOverseasProject_(s,key,[]);
  assert(a.ok);assert.equal(a.rows.find(r=>r.warehouseId==='B').qty,0);assert.match(c._irSiteOverseasDetail_({audit:a}),/>0<\/span>/);
});
test('real allocator per-warehouse flooring reconciles all sites, caps shared demand and leaves remainder',()=>{
  const input={roundingPolicy:'FLOOR_PER_WAREHOUSE',company:'KM',country:'US',sku:'SYNTHETIC',calculationDate:'2026-12-10',
    lots:[{id:'STOCK:A',warehouseId:'A',company:'KM',country:'US',sku:'SYNTHETIC',date:'2026-12-10',qty:17,opening:true},
      {id:'STOCK:B',warehouseId:'B',company:'KM',country:'US',sku:'SYNTHETIC',date:'2026-12-10',qty:17,opening:true}],
    receivers:[key,other].map(k=>({key:k,company:'KM',country:'US',sku:'SYNTHETIC',priority:90,warehouseIds:['A','B'],demand:[{date:'2026-12-11',qty:10}],ownedOpeningQty:0,ownedIncoming:[]}))};
  const r=allocator.allocate(input);assert(r.ready,JSON.stringify(r));
  for(const lot of r.reconciliation){assert.equal(lot.poolQty,lot.allocatedQty+lot.unallocatedQty);assert(lot.perSite.every(s=>Number.isInteger(s.qty)));}
  for(const site of Object.values(r.bySite))assert(site.openingQty<=10);
  const s={conditionPolicy:'SKU_CONDITION_V1',version:r.version,roundingPolicy:r.roundingPolicy,openingQty:r.bySite[key].openingQty,receiverCount:2,reconciliation:r.reconciliation,
    siteAllocations:[key,other].map(siteKey=>({siteKey,openingQty:r.bySite[siteKey].openingQty}))};
  assert(host()._irSiteOverseasProject_(s,key,[]).ok);
});

test('async stock repaint updates only the stock cell and stock detail, preserving an open reconciliation',()=>{
  const c=host(),cell={},audit={},body={innerHTML:'',getAttribute:()=> 'SKU',querySelector:s=>s.endsWith('[open]')?{}:audit};
  const row={getAttribute:()=> 'SKU',querySelector:()=>cell};
  c.document={querySelectorAll:s=>s.includes('.scroll-row')?[row]:[body]};
  c._irRecoState.linesBySku.SKU=[{overseasAllocation:summary()}];
  const {extract}=require('./fixtures/po-main-frontend-extract.cjs');
  vm.runInContext(extract(fs.readFileSync('assets/js/pages/inventory-replenishment.js','utf8'),n=>n==='_irPaintSiteOverseasAllocation_',()=>false)[0].text,c);
  c._irPaintSiteOverseasAllocation_();assert.equal(cell.textContent,'7');assert.match(body.innerHTML,/replen-tp-wh/);assert.doesNotMatch(body.innerHTML,/<table/);assert.equal(audit.open,true);
  c._irRecoState.status='LOADING';c._irPaintSiteOverseasAllocation_();assert.equal(cell.textContent,'Calculating...');
});

test('lazy loader and computation cache rotate together for the Live allocation policy',()=>{
 const page=fs.readFileSync('assets/js/pages/inventory-replenishment.js','utf8'),app=fs.readFileSync('assets/js/app.js','utf8'),index=fs.readFileSync('index.html','utf8');
 assert.match(app,/inventory-replenishment\.js\?v=live-v8-20261211/);
 assert.match(index,/assets\/js\/app\.js\?v=live-v8-20261211/);
 assert.match(page,/var _IR_RECO_CACHE_SHAPE = 'horizonBasis.siteDaily.refurb.v3'/);
 assert.match(page,/replen-site-overseas-cell/);assert.match(page,/data-site-overseas-sku/);
});
