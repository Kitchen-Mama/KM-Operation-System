'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const H=require('./po-main-core-helpers.cjs'),{extract}=require('./fixtures/po-main-frontend-extract.cjs');
const source=H.read('assets/js/pages/inventory-replenishment.js');
const names=['_irShipmentEtaBucket','_irRemainingIncoming','_irEtaMs','_irIsSpecificReceiver','_irReceiverKey','_irShipLineFacts_','_irShipmentDisplayReconcile','_irShip3plState_','_irBuildShipmentDisplayByReceiver','_irOnTheWayKey_','_irOnTheWayCellInner_','_irOnTheWayCellHtml_','_irOnWayDestinationRows_'];
function fixture(){
 const c=vm.createContext({console,Date,Math,Number,JSON,window:{KM:{siteCalendar:{localDate:()=> '2026-12-15'}}},_irEsc_:x=>String(x).replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x])),IR_EXPOSURE_STATES_:{READY:'READY',FAILED:'FAILED',LOADING:'LOADING',NOT_LOADED:'NOT_LOADED'}});
 vm.runInContext(extract(source,n=>names.includes(n),n=>n==='_IR_TERMINAL_SHIPMENT_STATUS').map(x=>x.text).join('\n'),c);
 const scope={company:'DEMO',country:'US',marketplace:'Shopify'},today=Date.UTC(2026,11,15),key=c._irReceiverKey(scope.company,scope.country,scope.marketplace,'SKU-DEMO');
 const shipments=[{...scope,shipmentId:'S1',destinationWarehouseId:'W1',status:'shipped',eta:'2026-12-20'},
 {...scope,shipmentId:'S2',destinationWarehouseId:'W2',status:'shipped',eta:'2027-02-20'},
 {...scope,shipmentId:'S3',destinationWarehouseId:'W1',status:'shipped',eta:''},
 {...scope,shipmentId:'MERGED',marketplace:'MULTI',destinationWarehouseId:'W2',status:'shipped',eta:'2026-12-19'}];
 const lines=[{shipmentId:'S1',shipmentLineId:'L1',sku:'SKU-DEMO',shipmentQty:30,shipmentReceivedQty:10},
 {shipmentId:'S2',shipmentLineId:'L2',sku:'SKU-DEMO',shipmentQty:20,shipmentReceivedQty:0},
 {shipmentId:'S3',shipmentLineId:'L3',sku:'SKU-DEMO',shipmentQty:5,shipmentReceivedQty:0},
 {shipmentId:'MERGED',shipmentLineId:'L4',shippingPlanLineId:'PLAN1',sku:'SKU-DEMO',shipmentQty:10,shipmentReceivedQty:0}];
 const indexes={builtForDayMs:today,builtAtInstantMs:today,lineReceiverById:{PLAN1:scope}};
 const model={getShipments:shipments,getShipmentLines:lines};
 indexes.shipDisplayByReceiver=c._irBuildShipmentDisplayByReceiver(shipments,lines,today,indexes.lineReceiverById,{W1:'3PL',W2:'3PL'},today);
 const entry={state:'READY',model,indexes};c._irExposureStateForRender_=()=>entry.state;c._irExposureActiveEntry_=()=>entry;
 return {c,scope,key,entry,model,indexes,shipments,lines};
}
test('self fulfilled shows one numeric link, platform and unresolved models retain the existing split',()=>{
 const f=fixture(),item={...f.scope,sku:'SKU-DEMO',fulfillmentModel:'self_fulfilled'};
 const self=f.c._irOnTheWayCellHtml_(item);assert.match(self,/>55<\/button>/);assert.match(self,/aria-haspopup="dialog"/);assert.doesNotMatch(self,/平台|海外|data-ow-part/);
 for(const model of ['platform_fulfilled','hybrid','']){const html=f.c._irOnTheWayCellHtml_({...item,fulfillmentModel:model});assert.match(html,/平台 0/);assert.match(html,/海外 55/);}
});
test('detail groups by exact destination ID, nets received units and reconciles to the displayed receiver total',()=>{
 const f=fixture(),before=JSON.stringify(f.model),r=f.c._irOnWayDestinationRows_(f.model,f.indexes,f.key);
 assert.deepEqual(H.plain(r),{total:55,rows:[{warehouseId:'W1',qty:25},{warehouseId:'W2',qty:30}]});assert.equal(JSON.stringify(f.model),before);
});
test('terminal, received, unfinished import, foreign receiver and unresolved lineage never leak into detail',()=>{
 const f=fixture();
 for(const [i,change] of [{status:'cancelled'},{status:'received'},{recordOrigin:'IMPORT_HISTORICAL',openingSupplyMode:'PENDING:B'},{company:'OTHER'}].entries()){
  f.shipments.push({...f.shipments[0],...change,shipmentId:'EXCLUDED'+i});f.lines.push({...f.lines[0],shipmentId:'EXCLUDED'+i,shipmentLineId:'X'+i});
 }
 f.lines.push({...f.lines[0],shipmentLineId:'BAD-LINEAGE',shippingPlanLineId:'MISSING'});
 assert.equal(f.c._irOnWayDestinationRows_(f.model,f.indexes,f.key).total,55);
});
test('missing and same-named destinations stay separate, display-only and overdue remain disclosed',()=>{
 const f=fixture();f.shipments[0].destinationWarehouseId='';f.shipments[0].recordOrigin='IMPORT_HISTORICAL';f.shipments[0].openingSupplyMode='DISPLAY_ONLY';f.shipments[0].eta='2026-12-01';
 const r=f.c._irOnWayDestinationRows_(f.model,f.indexes,f.key);assert.equal(r.total,55);
 assert.deepEqual(H.plain(r.rows),[{warehouseId:'',qty:20},{warehouseId:'W1',qty:5},{warehouseId:'W2',qty:30}]);
});
test('pending and failed reads never present confirmed zero or a detail link; verified zero is plain zero',()=>{
 const f=fixture(),item={...f.scope,sku:'SKU-DEMO',fulfillmentModel:'self_fulfilled'};
 for(const state of ['LOADING','NOT_LOADED','FAILED']){f.entry.state=state;const html=f.c._irOnTheWayCellHtml_(item);assert.doesNotMatch(html,/ir-onway-link|>0</);}
 f.entry.state='READY';f.entry.indexes.shipDisplayByReceiver={};assert.equal(f.c._irOnTheWayCellInner_(f.key,item).html,'0');
});
test('fractional and unsafe totals are not rounded into a confirmed self-fulfilled quantity',()=>{
 const f=fixture(),item={...f.scope,sku:'SKU-DEMO',fulfillmentModel:'self_fulfilled'};
 for(const qty of [0.5,-100,Number.MAX_SAFE_INTEGER]){
  f.entry.indexes.shipDisplayByReceiver[f.key].d0_18=qty;
  assert.equal(f.c._irOnTheWayCellInner_(f.key,item).html,'--');
 }
});
module.exports={fixture};
