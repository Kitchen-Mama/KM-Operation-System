'use strict';
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),assert=require('node:assert/strict');
const {test}=require('node:test'),file=path.join(__dirname,'daily-warehouse-workspace.test.cjs');
const source=fs.readFileSync(file,'utf8'),m=new Module(file,module);m.filename=file;m.paths=module.paths;
m._compile(source.slice(0,source.indexOf('\nconst w = world()'))+'\nmodule.exports={world,table};',file);
const {world,table}=m.exports;
const objects=t=>t.rows.map(r=>Object.fromEntries(t.headers.map((k,i)=>[k,r[i]])));
function three(){
 const w=world({stock:10001,equal:true});
 for(const name of ['marketplaceSkus','marketplaces','replenishmentDemandAllocationRules','fcRegularForecast']){
  const rows=objects(w.snapshots[name]);w.snapshots[name]=table(rows.concat(rows.filter(r=>r.marketplace==='Target').map(r=>({...r,marketplace:'KM Walmart',marketplace_id:'WALMART',allocation_rule_id:'WALMART',fulfillment_model:'self_fulfilled'}))));
 }
 return w;
}
test('all three self-fulfilled receivers are solved together regardless of selected marketplace',()=>{
 const w=three(),lines=['Shopify','Target','KM Walmart'].map(s=>w.handle(s));
 for(const l of lines){assert.equal(l.blocked,false,JSON.stringify(l));assert.equal(l.overseasAllocation.receiverCount,3);assert.equal(l.overseasAllocation.version,'WAREHOUSE_STOCK_18D_FC_V1');}
 const r=lines[0].overseasAllocation.reconciliation[0];
 assert.equal(r.perSite.length,3);assert(r.perSite.every(s=>Number.isSafeInteger(s.qty)&&s.qty>0));
 assert.equal(r.allocatedQty+r.unallocatedQty,10001);assert(r.allocatedQty<=10001);
 assert.equal(lines.reduce((n,l)=>n+l.currentStockQty,0),r.allocatedQty);
});
test('a participating site with missing FC has zero demand without blocking other mapped receivers',()=>{
 const w=three();w.snapshots.fcRegularForecast=table(objects(w.snapshots.fcRegularForecast).filter(r=>r.marketplace!=='KM Walmart'));
 const lines=['Shopify','Target','KM Walmart'].map(s=>w.handle(s));
 for(const l of lines)assert.equal(l.blocked,false,JSON.stringify(l));
 assert.equal(lines[2].currentStockQty,0);assert(lines[0].currentStockQty>0);assert(lines[1].currentStockQty>0);
 assert(lines.reduce((n,l)=>n+l.currentStockQty,0)<=10001);
});
test('an unmapped SKU is not an eligible receiver; an explicit self-fulfilled mapping joins the next fresh read',()=>{
 const w=three();w.snapshots.marketplaceSkus=table(objects(w.snapshots.marketplaceSkus).filter(r=>r.marketplace!=='Target'));
 const l=w.handle('Shopify');assert.equal(l.blocked,false);assert.equal(l.overseasAllocation.receiverCount,2);
 assert.equal(l.overseasAllocation.siteAllocations.some(s=>s.marketplace==='Target'),false);
});
