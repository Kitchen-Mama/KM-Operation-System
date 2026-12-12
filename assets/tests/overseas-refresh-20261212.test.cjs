'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const {read}=require('./po-main-core-helpers.cjs'),{extract}=require('./fixtures/po-main-frontend-extract.cjs');
function fixture(){
 let now=1000;class Clock extends Date{static now(){return now;}}
 const scope={company:'ResUS',country:'US',marketplace:'Amazon'},item={...scope,sku:'S',orderQty:123},queue=[],calls=[],cell={innerHTML:''};
 const wrapper={getAttribute:()=> 'K',querySelector:s=>s==='[data-overseas-allocation]'?cell:null};
 const host={Promise,Date:Clock,requestOrderState:{data:[item]},_roOverseasReads_:{K:{state:'READY',qty:320,incoming:80,at:now,calculationDate:'2026-12-12'}},
 _roOverseasScopes_:{},_roOverseasAllocationEpoch_:1,_roOverseasQueue_:queue,_roDrainOverseasAllocation_:()=>{},
 _opGapIsLiveData_:()=>true,_opRecoScopeFor:x=>x,_roOverseasKey_:()=> 'K',_roRowKey:()=> 'K',_roEsc:String,_roFmt:String,
 document:{querySelectorAll:s=>s==='[data-rowkey]'?[wrapper]:[]},window:{KM:{api:{getWorkspace:(_name,p)=>{calls.push(p);return host.answer(p);}}}}};
 const stockLine={recommendationLineId:'L',sku:'S',overseasAllocation:{version:'WAREHOUSE_STOCK_18D_FC_V1',planningProduct:'ORDER_PLANNING',calculationDate:'2026-12-12',siteAllocations:[{...scope,sku:'S',fulfillmentModel:'platform_fulfilled',openingQty:300,incomingQty:20}]}};
 host.answer=p=>Promise.resolve({success:true,meta:{readPurpose:p.readPurpose,warehouseAllocationVersion:'WAREHOUSE_STOCK_18D_FC_V1',calculationDate:'2026-12-12'},data:{scope,pagination:{page:1,total:1,totalPages:1},lines:[p.readPurpose==='ONGOING_DISPLAY'?{recommendationLineId:'O',sku:'S',ongoingAllocationVersion:'ONGOING_COMPANY_T2_V1',ongoingTimingSources:[{incomingId:'PO-T2',qty:5837,effectiveDate:'2027-02-01'}]}:stockLine]}});
 const c=vm.createContext(host);vm.runInContext(extract(read('assets/js/pages/request-order.js'),n=>['_roOverseasCell_','_roOverseasDetailHtml_','_roOverseasReason_','_roReadOverseasAllocation_','_roAllocationPages_','_roApplyOngoingPlan_'].includes(n),()=>false).map(x=>x.text).join('\n'),c);
 return {c,item,queue,calls,cell,stockLine,advance:n=>{now+=n;},answer:f=>{host.answer=f;},async finish(){const job=queue.shift();assert(job);await job.run();job.resolve();await Promise.resolve();}};
}
test('Ongoing completion cannot turn an expired confirmed overseas allocation into Unallocated',async()=>{
 const f=fixture();assert.match(f.c._roOverseasCell_(f.item),/>400</);f.advance(300001);
 f.c._roReadOverseasAllocation_(f.item,true);await Promise.resolve();await f.finish();
 assert.equal(f.item.totalOngoingOrders,5837);assert.match(f.cell.innerHTML,/400/);assert.match(f.cell.innerHTML,/Updating/);assert.doesNotMatch(f.cell.innerHTML,/Unallocated/);
 assert.equal(f.item.orderQty,123);assert.equal(f.queue.length,1);
 await f.finish();assert.match(f.c._roOverseasCell_(f.item),/>320</);assert.doesNotMatch(f.cell.innerHTML,/Updating|Unallocated/);
});
test('slow stock refresh remains single-flight past its TTL and freshness begins at completion',async()=>{
 const f=fixture();f.advance(300001);f.c._roOverseasCell_(f.item);await Promise.resolve();assert.equal(f.queue.length,1);
 f.advance(300001);f.c._roReadOverseasAllocation_(f.item);assert.equal(f.queue.length,1);
 await f.finish();f.advance(299999);assert.doesNotMatch(f.c._roOverseasCell_(f.item),/Updating|Unallocated/);
});
test('refresh failure retains labelled prior allocation and detail; no failed first read becomes zero',async()=>{
 const f=fixture();f.advance(300001);f.answer(()=>Promise.resolve({success:false,errors:[{code:'REQUEST_TIMEOUT'}]}));
 f.c._roOverseasCell_(f.item);await Promise.resolve();await f.finish();
 const html=f.c._roOverseasCell_(f.item);assert.match(html,/400/);assert.match(html,/Not refreshed/);assert.match(html,/REQUEST_TIMEOUT/);assert.doesNotMatch(html,/Unallocated/);
 assert.match(f.c._roOverseasDetailHtml_(f.item),/Last confirmed/);
 f.c._roOverseasCell_(f.item);await Promise.resolve();assert.equal(f.queue.length,0);
 delete f.c._roOverseasReads_.K;f.c._roOverseasScopes_={};f.c._roReadOverseasAllocation_(f.item);await f.finish();assert.match(f.c._roOverseasCell_(f.item),/Unallocated/);assert.equal(f.c._roOverseasReads_.K.qty,undefined);
});
test('verified EMPTY replaces prior nonzero stock; a malformed allocation cannot retain a fresh confirmation',async()=>{
 const f=fixture();f.advance(300001);delete f.stockLine.overseasAllocation;f.stockLine.recommendationMode='STOCK_DISPLAY';f.stockLine.platformOverseasStatus={state:'EMPTY'};
 f.c._roOverseasCell_(f.item);await Promise.resolve();await f.finish();assert.match(f.c._roOverseasCell_(f.item),/>0</);assert.doesNotMatch(f.cell.innerHTML,/Updating/);
 const bad=fixture();bad.advance(300001);bad.stockLine.overseasAllocation.planningProduct='INVENTORY';bad.c._roOverseasCell_(bad.item);await Promise.resolve();await bad.finish();
 assert.match(bad.c._roOverseasCell_(bad.item),/400/);assert.match(bad.c._roOverseasCell_(bad.item),/Not refreshed/);assert.match(bad.c._roOverseasCell_(bad.item),/data-ro-stock-stale/);
});
test('an epoch superseded by Search cannot adopt a response or schedule an old background refresh',async()=>{
 const f=fixture();f.advance(300001);f.c._roOverseasCell_(f.item);f.c._roOverseasAllocationEpoch_++;f.c._roOverseasReads_={};await Promise.resolve();assert.equal(f.queue.length,0);
 const g=fixture();g.c._roOverseasReads_={};g.c._roReadOverseasAllocation_(g.item);g.c._roOverseasAllocationEpoch_++;await g.finish();assert.equal(g.c._roOverseasReads_.K.state,'LOADING');
});
