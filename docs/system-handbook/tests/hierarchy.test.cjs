'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),d=require('../web/data/architecture.js'),n=require('../web/data/network.js'),M=require('../web/network-model.js');
const children=id=>d.nodes.filter(n=>n.parent===id).map(n=>n.id);
test('two global branches and three product branches replace the flat catalogue without deleting known identities',()=>{
 assert.deepEqual(children('sites'),['global-marketplace-warehouse','operation-user-guide']);
 assert.deepEqual(children('operation-user-guide'),['guide-basics','guide-health','guide-skills','guide-faq']);
 assert.deepEqual(children('supply-chain'),['suppliers','outsourcing-suppliers','product-management']);
 assert.deepEqual(children('suppliers'),['factory-youxin','factory-shengyi']);assert.equal(children('outsourcing-suppliers').length,3);
 assert.deepEqual(children('product-management'),['product-lines','km-product-blueprint']);assert.equal(children('product-lines').length,13);
 for(const id of ['inventory','warehouse-account','reservation','returns','eu','platform','self','factory-stock','production','sku-management'])assert(d.nodes.some(n=>n.id===id));
});
test('network model retains real names, excludes FBA and does not invent state affiliation for market sites',()=>{
 assert.equal(n.sites.length,16);assert.equal(n.warehouses.length,14);assert.equal(n.categories.length,13);
 const c=M.counts(M.entities(n));assert.deepEqual(c,{site:16,warehouse:12,factory:2});
 const ca=M.filter(n,{country:'US',subdivision:'US-CA',company:'KM'});assert.equal(ca.filter(e=>e.kind==='site').length,7);assert.equal(ca.filter(e=>e.kind==='warehouse').length,3);
 assert(ca.filter(e=>e.kind==='site').every(e=>e.scope==='country'&&!e.subdivision));
 assert.equal(M.fulfillment(n.sites.find(e=>e.company==='KM'&&e.name==='KM Walmart').fulfillment),'Hybrid');
 assert.equal(M.filter(n,{country:'EU',kind:'site'}).length,1);
 for(const e of n.warehouses)assert(!('postal' in e)&&!('address' in e)&&!('contact_email' in e));
});
test('every registered facility has a matching sourced administrative polygon',()=>{const geo=require('../web/data/geography.json'),codes=new Set(geo.regions.features.map(f=>f.properties.code));for(const w of n.warehouses)assert(codes.has(w.subdivision),w.name+' '+w.subdivision);assert.equal(geo.regions.features.filter(f=>f.properties.country==='UK').length,4);assert.equal(d.nodes.length,102);});
