'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const H=require('./po-main-core-helpers.cjs'),{extract}=require('./fixtures/po-main-frontend-extract.cjs');
const source=H.read('assets/js/pages/inventory-replenishment.js');
const names=['_irShipmentEtaBucket','_irRemainingIncoming','_irEtaMs','_irIsSpecificReceiver','_irReceiverKey','_irShipLineFacts_','_irShipmentDisplayReconcile','_irShip3plState_','_irBuildShipmentDisplayByReceiver',
 '_irOnTheWayCellInner_','_irOverdueValue_','_irOnWayBucketRows_','_irTpOnWayHtml_','_irShipCardInnerHtml_'];
function context() {
 const c=vm.createContext({console,Date,Math,Number,JSON,window:{KM:{siteCalendar:{localDate:()=> '2026-12-14'}}},
  escapeReplenHtml:s=>String(s).replaceAll('<','&lt;'),_irExposureStateOf_:d=>d.exposureState||'READY',_irExposureStateForRender_:()=> 'LEGACY',
  IR_EXPOSURE_STATES_:{READY:'READY',LOADING:'LOADING',NOT_LOADED:'NOT_LOADED',FAILED:'FAILED'},_irEsc_:s=>s});
 vm.runInContext(extract(source,n=>names.includes(n),n=>['_IR_TERMINAL_SHIPMENT_STATUS','IR_ROW30_LABEL_','IR_ROW45_LABEL_'].includes(n)).map(x=>x.text).join('\n'),c);
 return c;
}
function fixture(c, country='EU', marketplace='Amazon', dest='FBA') {
 const scope={company:'SYNTHETIC',country,marketplace},today=Date.UTC(2026,11,14);
 const shipments=[{...scope,shipmentId:'S1',eta:'2026-12-23',status:'in_transit',destinationWarehouseId:'W'},
  {...scope,shipmentId:'S2',eta:'2027-01-19',status:'shipped',destinationWarehouseId:'W'}];
 const lines=[{shipmentLineId:'L1',shipmentId:'S1',sku:'TEST',shipmentQty:40,shipmentReceivedQty:0},
  {shipmentLineId:'L2',shipmentId:'S2',sku:'TEST',shipmentQty:60,shipmentReceivedQty:0}];
 const map=c._irBuildShipmentDisplayByReceiver(shipments,lines,today,{}, {W:dest},today);
 const sd=map[c._irReceiverKey(scope.company,country,marketplace,'TEST')];
 return {scope,shipments,lines,today,sd};
}
test('40 in D18 plus 60 in D31-45 equals the first layer 100; no shipment or supply facts change',()=>{
 const c=context(),f=fixture(c),data={shipDisplay:f.sd,exposureState:'READY'},before=JSON.stringify(f);
 const top=c._irOnTheWayCellInner_('unused',data),card=c._irShipCardInnerHtml_('TEST',data);
 assert.match(top.html,/平台 100/);assert.match(card,/Within 18 days[^]*?>40</);
 assert.match(card,/31\u201345 days[^]*?>60</);assert.match(card,/Total[^]*?>100</);
 assert.doesNotMatch(card,/Within (30|45) days/);
 assert.equal(f.sd.plat.d19_30,0);assert.equal(JSON.stringify(f),before);
});
test('same projection is disclosed for EU, UK, JP, CA, US and overseas fulfillment',()=>{
 for(const country of ['EU','UK','JP','CA','US'])for(const dest of ['FBA','3PL']){
  const c=context(),f=fixture(c,country,'Marketplace',dest),d={shipDisplay:f.sd,exposureState:'READY'};
  const html=dest==='FBA'?c._irShipCardInnerHtml_('TEST',d):c._irTpOnWayHtml_('TEST',d);
  assert.match(html,/31\u201345 days/);assert.match(html,/>60</);assert.match(html,/Total[^]*?>100</);
 }
});
test('ETA buckets remain exclusive at 18/19/30/31/45/46 and disclose overdue, long ETA and unknown ETA',()=>{
 const c=context();assert.deepEqual(H.plain([-1,18,19,30,31,45,46].map(d=>c._irShipmentEtaBucket(d))),['overdue','d0_18','d19_30','d19_30','d31_45','d31_45','d45_plus']);
 const g={overdue:5,d0_18:10,d19_30:20,d31_45:30,d45_plus:40,unknown:50};
 const html=c._irOnWayBucketRows_(g,(l,v)=>'<r>'+l+':'+v+'</r>');
 assert.match(html,/Overdue:5/);assert.match(html,/45\+ days:40/);assert.match(html,/ETA 未提供:50/);assert.match(html,/Total:155/);
});
test('unloaded and failed reads do not fabricate a 45-day zero',()=>{
 const c=context();
 for(const state of ['LOADING','NOT_LOADED'])for(const fn of ['_irShipCardInnerHtml_','_irTpOnWayHtml_']){
  const html=c[fn]('TEST',{exposureState:state});assert.match(html,/31\u201345 days/);assert.match(html,/&hellip;/);assert.doesNotMatch(html,/>0</);
 }
 c._irExposureActiveEntry_=()=>({error:{message:'Synthetic failed read'}});
 for(const fn of ['_irShipCardInnerHtml_','_irTpOnWayHtml_'])assert.doesNotMatch(c[fn]('TEST',{exposureState:'FAILED'}),/>0</);
});
