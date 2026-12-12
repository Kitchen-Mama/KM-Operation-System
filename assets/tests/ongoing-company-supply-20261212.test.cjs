'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const O=require('../js/core/supply-planning-ongoing-order-projection.js');
const allocator=require('../js/core/supply-planning-allocations.js');
const policy=require('../js/core/supply-planning-factory-site-allocation.js');
const months=['2027-01','2027-02','2027-03','2027-04'];
test('mixed company rights split only unfinished quantity and retain physical lineage',()=>{
 const raw={purchase_order_line_id:'P1',purchase_order_id:'P',sku:'S',company:'ResTW',ordered_qty:100,completed_qty:20,shipped_qty:10,km_qty:30,resus_qty:20,restw_qty:50};
 const before=JSON.stringify(raw),r=O.splitCompanyPoLines([raw]);assert.equal(r.issues.length,0);
 assert.deepEqual(r.rows.map(x=>[x.company,x.ordered_qty-x.completed_qty]),[['KM',24],['ResUS',16],['ResTW',40]]);
 assert(r.rows.every(x=>x.__physicalLineId==='P1'));assert.equal(JSON.stringify(raw),before);
});
test('invalid company totals are refused rather than silently counted three times',()=>{
 const r=O.splitCompanyPoLines([{purchase_order_line_id:'P1',company:'ResTW',ordered_qty:100,completed_qty:0,km_qty:100,resus_qty:100,restw_qty:0}]);
 assert.equal(r.rows.length,0);assert.equal(r.issues[0].code,'ONGOING_COMPANY_SPLIT_MISMATCH');
});
test('completion timing has a T2 floor and never accelerates later completion',()=>{
 assert.equal(O.ongoingAvailableDate('2026-12-10',months),'2027-02-01');
 assert.equal(O.ongoingAvailableDate('2027-01-31',months),'2027-02-01');
 assert.equal(O.ongoingAvailableDate('2027-02-01',months),'2027-03-01');
 assert.equal(O.ongoingAvailableDate('2027-03-31',months),'2027-04-01');
 assert.equal(O.ongoingAvailableDate('2027-02-30',months),null);
});
function receiver(key,company,t2,t3){return {key,company,marketplace:key,priority:1,needs:[999,t2,t3,0]};}
function lot(id,company,qty,date='2027-02-01',country='CN'){return {id,company,qty,availableDate:date,warehouseId:'F',sourceCountry:country};}
function plan(lots,receivers,unknownCompanies=[]){return O.allocateDatedCompanySurplus({masterSku:'S',months,lots,receivers,unknownCompanies,allocator,sourcePolicy:policy});}
test('owned T2/T3 needs are protected before only the surplus crosses companies',()=>{
 const r=plan([lot('L','ResTW',100)],[receiver('OWN','ResTW',20,10),receiver('OTHER','ResUS',60,10)]);
 assert.equal(r.byReceiver.OWN.reduce((n,e)=>n+e.qty,0),30);assert.equal(r.byReceiver.OTHER.reduce((n,e)=>n+e.qty,0),70);
 assert(r.allocations.every(a=>a.tier!==0));assert.equal(r.totals.allocated,100);assert.equal(r.totals.unused,0);
});
test('later production cannot cover T2, and partial receipt is not future supply again',()=>{
 const r=plan([lot('L','ResTW',40,'2027-03-01')],[receiver('A','ResTW',50,10),receiver('B','ResUS',50,40)]);
 assert(r.allocations.every(a=>a.tier===2));assert.equal(r.totals.allocated,40);
});
test('later own demand uses later production, preserving early surplus for another company T2',()=>{
 const r=plan([lot('A-EARLY','ResTW',100),lot('Z-LATE','ResTW',100,'2027-03-01')],[receiver('OWN','ResTW',0,100),receiver('OTHER','ResUS',100,0)]);
 assert.equal(r.totals.allocated,200);assert.equal(r.byReceiver.OTHER[0].eta,'2027-02-01');
});
test('unknown owner demand freezes donation; source policy and repeatability hold',()=>{
 const lots=[lot('L','ResTW',100)],receivers=[receiver('B','ResUS',100,0)];
 assert.equal(plan(lots,receivers,['ResTW']).totals.allocated,0);
 assert.deepEqual(plan(lots,receivers),plan(lots.slice().reverse(),receivers.slice().reverse()));
 assert.equal(plan([lot('TW','ResUS',100,'2027-02-01','TW')],[receiver('KM','KM',100,0)]).totals.allocated,0);
});
