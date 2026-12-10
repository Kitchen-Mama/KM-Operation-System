'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),A=require('../js/core/supply-planning-daily-warehouse-allocation');
const scope={company:'C',country:'US',sku:'S',calculationDate:'2026-12-10'};
const date=n=>new Date(Date.parse(scope.calculationDate+'T00:00:00Z')+n*864e5).toISOString().slice(0,10);
const site=(key,fc,daily=0,warehouses=['W'])=>({...scope,key,forecastQty:fc,priority:100,warehouseIds:warehouses,ownedOpeningQty:0,ownedIncoming:[],demand:Array.from({length:90},(_,i)=>({date:date(i+1),qty:daily}))});
const stock=(id,q)=>({...scope,id:'STOCK:'+id,warehouseId:id,qty:q,date:scope.calculationDate,opening:true});
const run=(receivers,lots)=>A.allocate({...scope,allocationPolicy:'STOCK_18D_THEN_FC',roundingPolicy:'FLOOR_PER_WAREHOUSE',receivers,lots});
test('a single receiver gets all physical stock even above 90-day demand, without duplicate coverage',()=>{
 const r=run([site('a',12,1)],[stock('W',272),stock('X',17)]);
 assert.equal(r.ready,true);assert.equal(r.bySite.a.openingQty,272);assert.equal(r.bySite.a.demandCoveredQty,90);assert.equal(r.bySite.a.surplusQty,182);
 assert.equal(r.reconciliation.find(x=>x.warehouseId==='X').unallocatedQty,17);
});
test('18-day demand is protected first; only residual stock follows FC weights',()=>{
 const r=run([site('a',1,1),site('b',3,2)],[stock('W',154)]);
 assert.equal(r.ready,true);assert.deepEqual([r.bySite.a.base18Qty,r.bySite.b.base18Qty],[18,36]);
 assert.deepEqual([r.bySite.a.openingQty,r.bySite.b.openingQty],[43,111]);
});
test('cross-warehouse survival demand is not funded twice, and floor is applied per warehouse',()=>{
 const r=run([site('a',1,1,['W','X']),site('b',1,1,['W','X'])],[stock('W',101),stock('X',100)]);
 assert.equal(r.ready,true);assert.deepEqual([r.bySite.a.base18Qty,r.bySite.b.base18Qty],[18,18]);
 assert.equal(r.bySite.a.openingQty+r.bySite.b.openingQty,200);
 assert.equal(r.reconciliation.reduce((n,l)=>n+l.unallocatedQty,0),1);
});
test('incoming is not opening stock, does not backfill earlier days, and does not duplicate covered demand',()=>{
 const a=site('a',1,1),incoming={...stock('W',100),id:'IN',opening:false,date:date(30)};
 let r=run([a],[stock('W',100),incoming]);assert.equal(r.bySite.a.openingQty,100);assert.equal(r.bySite.a.incoming.length,0);
 r=run([a],[incoming]);assert.equal(r.bySite.a.openingQty,0);assert(r.bySite.a.incoming.every(e=>e.eta===date(30)));
});
test('unknown forecast blocks; an explicit zero denominator retains stock with an explanation',()=>{
 const a=site('a',undefined);assert.equal(run([a],[stock('W',100)]).ready,false);
 const r=run([site('a',0)],[stock('W',100)]);assert.equal(r.ready,true);assert.equal(r.reconciliation[0].unallocatedReason,'ZERO_FORECAST_DENOMINATOR');
});
test('deterministic warehouse and site conservation across overlapping eligibility and fractional FC',()=>{
 for(let n=1;n<=100;n++){
  const receivers=[site('a',n/7,0.3,['W']),site('b',n/3,0.7,['W','X']),site('c',n/9,0.4,['X'])],lots=[stock('W',n*3),stock('X',n*2)];
  const before=JSON.stringify({receivers,lots}),r=run(receivers,lots);assert.equal(r.ready,true);
  assert.deepEqual(r,run(receivers.slice().reverse(),lots.slice().reverse()));assert.equal(JSON.stringify({receivers,lots}),before);
  for(const l of r.reconciliation){assert.equal(l.allocatedQty+l.unallocatedQty,l.poolQty);assert(l.allocatedQty<=l.poolQty);assert(l.perSite.every(x=>Number.isSafeInteger(x.qty)&&x.qty>=0));}
  for(const [key,s] of Object.entries(r.bySite)){assert.equal(s.openingQty,Object.values(s.warehouses).reduce((a,b)=>a+b,0));assert(s.base18Qty<=Math.floor(18*receivers.find(x=>x.key===key).demand[0].qty+1e-8));}
 }
});
