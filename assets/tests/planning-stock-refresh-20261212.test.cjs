'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const {read}=require('./po-main-core-helpers.cjs'),{extract}=require('./fixtures/po-main-frontend-extract.cjs');
const scope={company:'KM',country:'US',marketplace:'Amazon'},tables=['shipments','shipment_lines','shipping_plans','shipping_plan_lines'];
function fixture(){
 let now=1000,calls=0,reply=null;class Clock extends Date{static now(){return now;}}
 const c=vm.createContext({module:{exports:{}},Date:Clock,Promise});vm.runInContext(read('assets/js/core/shipment-on-way-display.js'),c);
 const env={success:true,data:{...Object.fromEntries(tables.map(t=>[t,[]])),capped:Object.fromEntries(tables.map(t=>[t,false])),requestEcho:{only:tables,siteScope:scope}}};
 const model=Object.fromEntries(['getShipments','getShipmentLines','getShippingPlans','getShippingPlanLines'].map(k=>[k,[]]));
 const reader=c.module.exports.createReader({ttlMs:300000,keepLastReady:true,adapt:()=>model,api:{getWorkspace:()=>{calls++;return reply?reply():Promise.resolve(env);}}});
 return {reader,env,advance:n=>{now+=n;},calls:()=>calls,respond:f=>{reply=f;}};
}
test('TTL expiry preserves a labelled last-confirmed snapshot; one refresh stays single-flight even past TTL',async()=>{
 const f=fixture();await f.reader.read(scope);f.advance(300001);
 const old=f.reader.peek(scope);assert.equal(old.state,'READY');assert.equal(old.stale,true);assert.equal(old.refreshing,false);
 let resolve;f.respond(()=>new Promise(r=>{resolve=r;}));const p=f.reader.read(scope);await Promise.resolve();
 assert.equal(f.reader.peek(scope).state,'READY');assert.equal(f.reader.peek(scope).refreshing,true);
 f.advance(300001);assert.equal(f.reader.read(scope),p);assert.equal(f.calls(),2);
 resolve(f.env);await p;assert.equal(f.reader.peek(scope).stale,undefined);
 f.advance(299999);assert.equal(f.reader.peek(scope).state,'READY');assert.equal(f.reader.peek(scope).stale,undefined);
});
test('a failed refresh retains stale known stock with its error; a first failed read invents no zero',async()=>{
 const f=fixture();await f.reader.read(scope);f.advance(300001);f.respond(()=>Promise.reject(Error('offline')));await f.reader.read(scope);
 const r=f.reader.peek(scope);assert.equal(r.state,'READY');assert.equal(r.stale,true);assert.equal(r.refreshError,'READ_FAILED');
 await f.reader.read(scope);assert.equal(f.calls(),2);
 const bad=fixture();bad.respond(()=>Promise.reject(Error('offline')));await bad.reader.read(scope);assert.equal(bad.reader.peek(scope).state,'FAILED');assert.equal(bad.reader.peek(scope).totals,undefined);
});
function page(names,host){const c=vm.createContext({Promise,Date,...host});vm.runInContext(extract(read('assets/js/pages/request-order.js'),n=>names.includes(n),()=>false).map(x=>x.text).join('\n'),c);return c;}
test('stock cell keeps the number and starts a background update rather than erasing it on expiry',()=>{
 let refresh=0;const result={state:'READY',stale:true,totals:{s:10600}},item={...scope,sku:'S',siteStock:3901};
 const c=page(['_roSiteInventoryCell_'],{_roFulfillment_:()=> 'platform_fulfilled',_opGapIsLiveData_:()=>true,_opNumOrNull:Number,_roFmt:String,_roEsc:String,
 _roSiteReader_:()=>({peek:()=>result}),_roRefreshSiteInventory_:()=>{refresh++;result.refreshing=true;}});
 const html=c._roSiteInventoryCell_(item);assert.match(html,/14501/);assert.match(html,/Updating/);assert.doesNotMatch(html,/Calculating/);assert.equal(refresh,1);
 c._roSiteInventoryCell_(item);assert.equal(refresh,1);
 result.refreshing=false;result.refreshError='READ_FAILED';const failed=c._roSiteInventoryCell_(item);assert.match(failed,/14501/);assert.match(failed,/READ_FAILED/);assert.match(failed,/Not refreshed/);assert.equal(refresh,1);
});
test('an unrelated overseas epoch change cannot suppress the independent on-way completion repaint',async()=>{
 let resolve;const pending=new Promise(r=>{resolve=r;}),reader={read:()=>pending},cell={getAttribute:()=> 'S',innerHTML:''},item={...scope,sku:'S'};
 const c=page(['_roRefreshSiteInventory_'],{_roSiteReader_:()=>reader,_opGapIsLiveData_:()=>true,_roFulfillment_:()=> 'platform_fulfilled',_opMatScopeKey_:()=> 'site',
 _roOverseasAllocationEpoch_:1,_roOverseasKey_:()=> 'S',requestOrderState:{data:[item]},document:{querySelectorAll:()=>[cell]},_roSiteInventoryCell_:()=> '14501'});
 c._roRefreshSiteInventory_([item]);c._roOverseasAllocationEpoch_++;resolve();await pending;await Promise.resolve();assert.equal(cell.innerHTML,'14501');
});
test('Search replacing the shipment reader fences an old response from repainting new rows',async()=>{
 let resolve;const pending=new Promise(r=>{resolve=r;}),old={read:()=>pending},cell={getAttribute:()=> 'S',innerHTML:'new search'},item={...scope,sku:'S'};
 let current=old;const c=page(['_roRefreshSiteInventory_'],{_roSiteReader_:()=>current,_opGapIsLiveData_:()=>true,_roFulfillment_:()=> 'platform_fulfilled',_opMatScopeKey_:()=> 'site',
 _roOverseasAllocationEpoch_:1,_roOverseasKey_:()=> 'S',requestOrderState:{data:[item]},document:{querySelectorAll:()=>[cell]},_roSiteInventoryCell_:()=> 'old'});
 c._roRefreshSiteInventory_([item]);current={};resolve();await pending;await Promise.resolve();assert.equal(cell.innerHTML,'new search');
});
