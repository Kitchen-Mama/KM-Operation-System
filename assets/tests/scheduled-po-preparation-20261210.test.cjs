'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),Module=require('node:module');
const {test}=require('node:test'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),file=path.join(__dirname,'live-confirm-main-20261208.test.cjs');
const src=fs.readFileSync(file,'utf8'),m=new Module(file,module);m.filename=file;m.paths=module.paths;
m._compile(src.slice(0,src.indexOf("\ntest('actual main"))+'\nmodule.exports={world};',file);
const world=m.exports.world;
function setup(){
 const w=world();w.install();w.config('shipmentConfirmScan');let ready=false,calls=0;
 w.c.slaPrepareExecution_=()=>ready?{ok:true}:{ok:false,error:'SHIPMENT_PO_ALLOCATION_MISSING'};
 w.c.SLA_SCHEDULED_PREP_BUILD_='SCHEDULED-PO-PREP-20261210-V1';
 w.c.handleGenerateShipmentLineAllocations_=(body,fence)=>{calls++;assert.equal(fence.scheduler_prepare,true);assert.equal(body.shipment_id,'S1');ready=true;return {success:true};};
 return Object.assign(w,{calls:()=>calls,setReady:v=>ready=v});
}
test('scheduler prepares once, queues once, and the worker dispatches once',()=>{
 const w=setup(),body=w.request();const r=w.c.scjScheduledAccept_(body,'2026-12-08');
 assert.equal(r.accepted,true);assert.equal(r.po_preparation,'PREPARED');assert.equal(r.zero_write,false);
 assert.equal(w.calls(),1);assert.equal(w.counts.dispatch,0);
 assert.equal(w.c.scjScheduledAccept_(body,'2026-12-08').existing,true);assert.equal(w.calls(),1);
 w.c.scjRunWorker_();w.c.scjRunWorker_();assert.equal(w.counts.dispatch,1);
});
test('manual acceptance and body flags never opt into scheduler PO preparation',()=>{
 const w=setup();const r=w.c.handleShipmentConfirmAccept_({...w.request(),scheduler_prepare:true,source:'SCHEDULER'});
 assert.equal(r.code,'SHIPMENT_PO_ALLOCATION_MISSING');assert.equal(w.calls(),0);
});
test('document, route, missing fields, draft, stale and already dispatched failures prepare nothing',()=>{
 for(const change of [w=>w.tables.shipments.data[1][1]='draft',w=>w.tables.shipments.data[1][1]='shipped',
  w=>w.tables.shipments.data[1][2]='CHANGED',w=>w.tables.shipments.data[1][4]='',
  w=>w.c.dgsShipmentReadiness_=()=>({ok:false,blockers:[{code:'DOC_BLOCKED'}]}),
  w=>w.c.csdResolveTemplate_=()=>({ok:false,code:'ROUTE_TEMPLATE_NOT_FOUND'})]){
  const w=setup();change(w);assert.notEqual(w.c.scjScheduledAccept_(w.request(),'2026-12-08').accepted,true);assert.equal(w.calls(),0);
 }
});
test('capacity refusal and unknown preparation do not enqueue or dispatch',()=>{
 const w=setup();w.c.handleGenerateShipmentLineAllocations_=()=>({success:false,error:'PO_CAPACITY_SHORTAGE',zero_write:true});
 const r=w.c.scjScheduledAccept_(w.request(),'2026-12-08');assert.equal(r.code,'PO_CAPACITY_SHORTAGE');assert.equal(r.po_preparation,'BLOCKED_ZERO_WRITE');
 w.c.handleGenerateShipmentLineAllocations_=()=>{throw Error('write lost');};const unknown=w.c.scjScheduledAccept_(w.request(),'2026-12-08');
 assert.equal(unknown.code,'SCHEDULED_PO_PREP_OUTCOME_UNKNOWN');assert.equal(unknown.zero_write,null);
 assert.equal(w.c.scjRows_(w.c.scjLedger_(w.ss)).length,0);assert.equal(w.counts.dispatch,0);
});
test('mixed deployment and source revision marking failure cannot start the writer',()=>{
 const w=setup();w.c.SLA_SCHEDULED_PREP_BUILD_='OLD';assert.equal(w.c.scjScheduledAccept_(w.request(),'2026-12-08').code,'SCHEDULED_PO_PREP_UNAVAILABLE');
 w.c.SLA_SCHEDULED_PREP_BUILD_='SCHEDULED-PO-PREP-20261210-V1';w.c.kmSrcRevMark_=()=>{throw Error('unavailable');};
 w.c.scjScheduledAccept_(w.request(),'2026-12-08');assert.equal(w.calls(),0);
});
test('real FIFO entry rechecks scheduler revision, enabled state and active jobs under its lock',()=>{
 for(const kind of ['revision','disabled','active','foreign']){
  const w=setup();w.sheet('shipment_line_allocations',[['shipment_line_id','allocation_status']]);
  if(kind==='revision')w.tables.shipments.data[1][2]='CHANGED';
  if(kind==='disabled')w.config('shipmentConfirmScan',false);
  if(kind==='active'){w.setReady(true);assert.equal(w.c.handleShipmentConfirmAccept_(w.request()).accepted,true);}
  vm.runInContext(fs.readFileSync(path.join(root,'assets/specs/active/apps-script/32_shipment_line_allocation_handlers.gs'),'utf8'),w.c);
  const before=w.log.length;
  const r=w.c.handleGenerateShipmentLineAllocations_({shipment_id:'S1'},{scheduler_prepare:true,expected_updated_at:'R1',database_id:kind==='foreign'?'WRONG':'MOCK-LIVE-DB'});
  assert.equal(r.success,false);assert.equal(r.zero_write,true);assert.equal(w.depth(),0);
  assert.deepEqual(w.log.slice(before).map(x=>x[0]),['lock','unlock']);
 }
});
test('warehouse code resolves from exactly one saved destination; no code is invented or persisted',()=>{
 const {extract}=require('./fixtures/po-main-frontend-extract.cjs'),w=world();
 for(const [file,names] of [['22_shipment_dispatch_handlers.gs',['csdResolvedWarehouseCode_']],['12_shipment_handlers.gs',['shipRateDestination_']]]){
  const source=fs.readFileSync(path.join(root,'assets/specs/active/apps-script',file),'utf8');
  for(const fn of extract(source,n=>names.includes(n),()=>false))vm.runInContext(fn.text,w.c);
 }
 w.c.shipDestinationCountryOk_=(a,b)=>a===b;
 w.sheet('warehouses',[['warehouse_id','warehouse_code','country'],['DEST','XJE1','JP']]);
 const facts={destination_warehouse_id:'DEST',country:'JP'},sc=k=>facts[k]||'';const before=w.log.length;
 assert.equal(w.c.csdResolvedWarehouseCode_(w.ss,sc),'XJE1');assert(!w.c.csdMissingConfirmFields_(k=>k==='warehouse_code'?'':k==='country'?'JP':k==='destination_warehouse_id'?'DEST':'YES',{},w.ss).includes('Warehouse Code'));
 w.tables.warehouses.data.push(['DEST','OTHER','JP']);assert.equal(w.c.csdResolvedWarehouseCode_(w.ss,sc),'');
 w.tables.warehouses.data.pop();facts.country='US';assert.equal(w.c.csdResolvedWarehouseCode_(w.ss,sc),'');
 assert.equal(w.log.length,before);
});
test('scheduler integrates the actual canonical FIFO writer and execution-readiness check',()=>{
 for(const capacity of [30,5]){
  const w=world();w.install();w.config('shipmentConfirmScan');
  vm.runInContext(fs.readFileSync(path.join(root,'assets/specs/active/apps-script/32_shipment_line_allocation_handlers.gs'),'utf8'),w.c);
  w.tables.shipments.data[0].push('company');w.tables.shipments.data[1].push('KM');
  w.sheet('shipment_line_allocations',[Array.from(w.c.SHIPMENT_LINE_ALLOCATIONS_HEADERS_)]);
  w.sheet('purchase_orders',[['purchase_order_id','po_no','warehouse_id','company','order_date','order_status'],['P1','PO1','FACTORY1','KM','2026-12-01','in_production']]);
  w.sheet('purchase_order_lines',[['purchase_order_line_id','purchase_order_id','sku','completed_qty','shipped_qty','remaining_qty'],['PL1','P1','SKU1',capacity,0,capacity]]);
  w.c.procurementResolveWarehouse_=(_,id)=>({ok:true,warehouse_id:id});w.c.procurementFactoryMap_=()=>({});
  w.c.procurementResolveWarehouseIn_=(_,id)=>({ok:true,warehouse_id:id});w.c.f1cEvidenceSchemaGap_=()=>[];
  w.c.csdMovementExists_=()=>false;w.c.sc13LinkForPlan_=()=>null;w.c.procurementTimestamp_=()=> '2026-12-08 18:00:00';
  w.c.procurementAppendByHeader_=(sh,obj)=>sh.appendRow(sh.data[0].map(k=>obj[k]??''));
  const r=w.c.scjScheduledAccept_(w.request(),'2026-12-08');
  assert.equal(w.tables.purchase_order_lines.data[1][4],0,'preparation never marks stock shipped');
  assert.equal(w.counts.dispatch,0);
  if(capacity===30){assert.equal(r.accepted,true);assert.equal(w.tables.shipment_line_allocations.data.length,2);assert.equal(w.c.slaPrepareExecution_(w.ss,'S1').ok,true);}
  else {assert.equal(r.code,'PO_CAPACITY_INSUFFICIENT');assert.equal(w.tables.shipment_line_allocations.data.length,1);assert.equal(w.c.scjRows_(w.c.scjLedger_(w.ss)).length,0);}
 }
});
