'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const {read}=require('./po-main-core-helpers.cjs'),{extract}=require('./fixtures/po-main-frontend-extract.cjs');
const source=read('assets/js/pages/request-order.js');
const names=['_roFactoryStockText_','_opNumOrNull','_roOverseasKey_','_roReadOverseasAllocation_','_roDrainOverseasAllocation_','_roAutoOverseasAllocation_','_roAllocationPages_','_roApplyOngoingPlan_'];
function fixture({count=25,sites=1,pageSize=100,failStock=false,failOngoing=false,mutateResponse}={}){
 const scopes=Array.from({length:sites},(_,i)=>({company:i===0?'ResUS':'KM',country:'US',marketplace:'SITE-'+i}));
 const items=scopes.flatMap(s=>Array.from({length:count},(_,i)=>({...s,sku:'S'+i,orderQty:17,factoryStock:100+i})));
 const calls=[];let active=0,maxActive=0;
 const c=vm.createContext({Promise,Date,console,requestOrderState:{data:items,searched:true},_roOverseasReads_:{},_roOverseasScopes_:{},_roOverseasQueue_:[],_roOverseasActive_:0,_roOverseasActiveOngoing_:0,_roOverseasAllocationEpoch_:1,
  _opRecoScopeFor:x=>x,_opMatScopeKey_:s=>JSON.stringify([s.company,s.country,s.marketplace]),_roUseDb:()=>true,_roRefreshSiteInventory_:()=>{},document:{querySelectorAll:()=>[]},window:{KM:{api:{getWorkspace:async(name,p)=>{
   assert.equal(name,'recommendation');assert.equal(p.scope.sku,undefined);calls.push(p);active++;maxActive=Math.max(active,maxActive);await Promise.resolve();active--;
   if(p.readPurpose==='STOCK_DISPLAY'?failStock:failOngoing)return {success:false,errors:[{code:'READ_FAILED'}]};
   const mine=items.filter(x=>x.company===p.scope.company&&x.marketplace===p.scope.marketplace);
   const selected=mine.slice((p.pagination.page-1)*pageSize,p.pagination.page*pageSize);
   const response={success:true,meta:{readPurpose:p.readPurpose,warehouseAllocationVersion:'WAREHOUSE_STOCK_18D_FC_V1',calculationDate:'2026-12-15'},data:{scope:p.scope,dataVersion:'V1',pagination:{page:p.pagination.page,total:mine.length,totalPages:Math.ceil(mine.length/pageSize)},lines:selected.map((item)=>{
    const n=Number(item.sku.slice(1));return p.readPurpose==='STOCK_DISPLAY'?{sku:item.sku,recommendationLineId:'STOCK:'+item.sku,overseasAllocation:{version:'WAREHOUSE_STOCK_18D_FC_V1',planningProduct:'ORDER_PLANNING',calculationDate:'2026-12-15',siteAllocations:[{...item,fulfillmentModel:'self_fulfilled',openingQty:n+10,incomingQty:2}]}}:
     {sku:item.sku,recommendationLineId:'ONGOING:'+item.sku,ongoingAllocationVersion:'ONGOING_COMPANY_T2_V1',ongoingTimingSources:[{incomingId:'PO:'+item.sku,qty:n+20,effectiveDate:'2027-02-01'}]};
   })}};if(mutateResponse)mutateResponse(response,p);return response;
  }}}}});
 vm.runInContext(extract(source,n=>names.includes(n),()=>false).map(x=>x.text).join('\n'),c);
 return {c,items,calls,get maxActive(){return maxActive;},async run(){c._roAutoOverseasAllocation_(items);await Promise.all(Object.values(c._roOverseasScopes_).map(r=>r.promise));}};
}
test('25 SKUs at each of two sites require four reads, not 100; per-SKU results remain distinct',async()=>{
 const f=fixture({sites:2});await f.run();assert.equal(f.calls.length,4);assert(f.maxActive<=2);
 for(const item of f.items){const n=Number(item.sku.slice(1)),stock=f.c._roOverseasReads_[f.c._roOverseasKey_(item)];assert.equal(stock.qty,n+10);assert.equal(item.totalOngoingOrders,n+20);assert.equal(item.orderQty,17);}
 await f.run();assert.equal(f.calls.length,4,'fresh results and scope promises are reused');
});
test('all pages are verified and accumulated before scope adoption',async()=>{
 const f=fixture({count:5,pageSize:2});await f.run();assert.equal(f.calls.length,6);
 assert(f.items.every(i=>i.ongoingPlanningState==='READY'));assert.equal(Object.keys(f.c._roOverseasReads_).length,5);
});

test('partial, duplicate, wrong-scope and mixed-version stock pages never publish partial results',async()=>{
 const mutations=[
  r=>{r.data.lines.pop();},
  r=>{r.data.lines[0].recommendationLineId='STOCK:S0';},
  r=>{r.data.dataVersion='V2';},
  r=>{r.data.scope={...r.data.scope,company:'OTHER'};}
 ];
 for(const mutate of mutations){
  const f=fixture({count:5,pageSize:2,mutateResponse:(r,p)=>{if(p.readPurpose==='STOCK_DISPLAY'&&p.pagination.page===2)mutate(r);}});
  await f.run();assert(f.items.every(i=>i.ongoingPlanningState==='READY'));
  assert.equal(Object.values(f.c._roOverseasReads_).filter(r=>r.state==='READY').length,0);
  assert(Object.values(f.c._roOverseasReads_).every(r=>r.state==='ERROR'));
 }
});
test('stock and Ongoing remain independent on a failed read',async()=>{
 const a=fixture({failStock:true});await a.run();assert(a.items.every(i=>i.ongoingPlanningState==='READY'));assert(Object.values(a.c._roOverseasReads_).every(r=>r.state==='ERROR'));
 const b=fixture({failOngoing:true});await b.run();assert(b.items.every(i=>i.ongoingPlanningState==='ERROR'));assert(Object.values(b.c._roOverseasReads_).every(r=>r.state==='READY'));
});
test('a fresh first SKU cannot hide a missing second SKU from the scope read',async()=>{
 const f=fixture({count:2}),first=f.items[0];f.c._roOverseasReads_[f.c._roOverseasKey_(first)]={state:'READY',qty:10,incoming:2,at:Date.now()};
 await f.run();assert.equal(f.calls.length,2);assert.equal(f.c._roOverseasReads_[f.c._roOverseasKey_(f.items[1])].qty,11);
});

test('new rows joining a cached failed scope receive an error, not endless loading',async()=>{
 const f=fixture({count:2,failStock:true});await f.run();
 const extra={...f.items[0],sku:'EXTRA'};f.items.push(extra);await f.c._roReadOverseasAllocation_(extra);
 assert.equal(f.c._roOverseasReads_[f.c._roOverseasKey_(extra)].state,'ERROR');assert.equal(f.calls.length,2);
});

test('missing API and active recalculation mark every row in the scope',async()=>{
 const f=fixture({count:5});f.c.window.KM.api=null;await f.run();
 assert(f.items.every(i=>i.ongoingPlanningState==='ERROR'));assert(Object.values(f.c._roOverseasReads_).every(r=>r.state==='ERROR'));
 assert.equal(Object.keys(f.c._roOverseasReads_).length,5);
 const g=fixture({count:5});g.c._opGapRun_={phase:'RUNNING'};await g.c._roReadOverseasAllocation_(g.items[0],true);
 assert(g.items.every(i=>i.ongoingPlanningState==='RECALCULATING'));assert.equal(g.calls.length,0);
});
test('a superseded scope cannot adopt old queued responses',async()=>{
 const f=fixture({sites:3});f.c._roAutoOverseasAllocation_(f.items);f.c._roOverseasAllocationEpoch_++;
 await Promise.all(Object.values(f.c._roOverseasScopes_).map(r=>r.promise));assert(Object.values(f.c._roOverseasReads_).every(r=>r.state!=='READY'));
});
test('Factory Stock displays the canonical site allocation, independently of stale gap credit',()=>{
 const f=fixture();f.c._opGapProvisionalFor_=()=>{throw Error('must not couple reference stock to gap readiness');};
 assert.equal(f.c._roFactoryStockText_({factoryStock:2445}),'2,445');assert.equal(f.c._roFactoryStockText_({factoryStock:0}),'0');
 for(const v of [null,undefined,'','   ',true,false,{},[],-1,'unknown'])assert.equal(f.c._roFactoryStockText_({factoryStock:v}),'Unavailable');
 assert.match(source,/data-ro-factory-stock[^\n]+_roFactoryStockText_\(item\)/);assert.match(source,/factory\.textContent = _roFactoryStockText_\(it\)/);
});
