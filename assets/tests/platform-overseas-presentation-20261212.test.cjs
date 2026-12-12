'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const {extract}=require('./fixtures/po-main-frontend-extract.cjs');
const page=fs.readFileSync('assets/js/pages/request-order.js','utf8'),ir=fs.readFileSync('assets/js/pages/inventory-replenishment.js','utf8');
function functions(source,names,context){const c=vm.createContext(context);vm.runInContext(extract(source,n=>names.includes(n),()=>false).map(x=>x.text).join('\n'),c);return c;}
test('Owner column split: platform Site Inventory excludes allocated overseas physical stock',()=>{
 const item={sku:'SKU',siteStock:3901};const c=functions(page,['_roSiteInventoryCell_'],{
  _opGapIsLiveData_:()=>true,_roFulfillment_:()=> 'platform_fulfilled',_opNumOrNull:Number,_roSiteReader_:()=>({peek:()=>({state:'READY',totals:{sku:10600}})}),
  _roEsc:s=>s,_roFmt:n=>n.toLocaleString('en-US'),_roOverseasKey_:()=> 'K',_roOverseasReads_:{K:{state:'READY',qty:320,incoming:123,at:Date.now()}}});
 const html=c._roSiteInventoryCell_(item);assert.match(html,/>14,501</);assert.match(html,/3901.*10600/);assert.doesNotMatch(html,/>14,821</);
});
test('unknown overseas allocation does not block independent platform stock and incoming',()=>{
 const c=functions(page,['_roSiteInventoryCell_'],{_opGapIsLiveData_:()=>true,_roFulfillment_:()=> 'platform_fulfilled',_opNumOrNull:Number,
  _roSiteReader_:()=>({peek:()=>({state:'READY',totals:{sku:10600}})}),_roEsc:s=>s,_roFmt:String,_roOverseasKey_:()=> 'K',_roOverseasReads_:{K:{state:'ERROR'}}});
 assert.equal(c._roSiteInventoryCell_({sku:'SKU',siteStock:3901}).includes('14501'),true);
});

test('warehouse-fulfilled Site Inventory is explicitly zero, not unavailable or its overseas allocation',()=>{
 const c=functions(page,['_roSiteInventoryCell_'],{_roFulfillment_:()=> 'self_fulfilled'});
 assert.equal(c._roSiteInventoryCell_({siteStock:null}), '0');assert.equal(c._roSiteInventoryCell_({siteStock:500}), '0');
});
test('overseas column uses only the allocated physical and incoming share for this exact site',()=>{
 const c=functions(page,['_roOverseasCell_'],{_opGapIsLiveData_:()=>true,_roEsc:String,_roFmt:String,_roOverseasKey_:x=>x.marketplace,
 _roOverseasReads_:{Amazon:{state:'READY',qty:320,incoming:80,at:Date.now()},Shopify:{state:'READY',qty:100,incoming:20,at:Date.now()}}});
 assert.match(c._roOverseasCell_({marketplace:'Amazon'}),/>400</);assert.match(c._roOverseasCell_({marketplace:'Shopify'}),/>120</);
});
function irHost(line){return functions(ir,['_irSiteOverseasAllocation_'],{
 _irSiteOverseasPhysical_:{scope:'S',bySku:{}},_irAppliedScopeKey_:()=> 'S',_irRecommendationWorkspaceEnabled:()=>true,_irResultMatchesAppliedScope_:()=>true,
 _irRecoState:{status:'READY',scope:{company:'ResUS',country:'US',marketplace:'Amazon'},linesBySku:{SKU:[line]}},_irSiteOverseasProject_:()=>({ok:true,qty:320})});}
test('Site Inventory shows a canonical platform reserve instead of the old zero fallback',()=>{
 const c=irHost({recommendationMode:'MARKETPLACE_ORDER_NEED',overseasAllocation:{version:'WAREHOUSE_STOCK_18D_FC_V1'}});
 assert.equal(c._irSiteOverseasAllocation_('SKU').qty,320);
});
test('only explicit no-pool evidence permits a zero platform reserve',()=>{
 const missing=irHost({recommendationMode:'MARKETPLACE_ORDER_NEED'});assert.equal(missing._irSiteOverseasAllocation_('SKU').qty,null);
 const empty=irHost({recommendationMode:'MARKETPLACE_ORDER_NEED',platformOverseasStatus:{state:'EMPTY'}});assert.equal(empty._irSiteOverseasAllocation_('SKU').qty,0);
 const failed=irHost({recommendationMode:'MARKETPLACE_ORDER_NEED',platformOverseasStatus:{state:'UNAVAILABLE',reason:'STOCK_UNKNOWN'}});assert.equal(failed._irSiteOverseasAllocation_('SKU').qty,null);
});
