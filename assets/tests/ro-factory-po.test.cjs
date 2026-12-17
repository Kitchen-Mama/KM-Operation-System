'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {createWorld}=require('./helpers/order-mainline-world.cjs');
function pending(mode='SPLIT',buckets=['T1','T2','T3']){
 const h=createWorld(),r=h.c.handleCreateRequestOrderDraft_({company:'KM',warehouse_id:'FACTORY-A',supplier_id:'SUP-A',supplier_name:'Fixture Supplier',currency:'USD',lines:buckets.map(request_bucket=>({sku:'SKU-A',company:'KM',request_bucket,requested_qty:40,units_per_carton:10,unit_cost:2}))});
 assert.equal(r.success,true,JSON.stringify(r));const id=r.data.request_order_id;
 h.put('request_orders','request_order_id',id,'note','Owner text'+(mode==='MERGED'?'\nKM_PO_GROUPING_V1:{"mode":"MERGED"}':''));
 assert.equal(h.c.handleUpdateRequestOrderStatus_({request_order_id:id,transition:'submit'}).success,true);
 return {h,id,approve:factory_po_numbers=>h.c.handleUpdateRequestOrderStatus_({request_order_id:id,transition:'approve',factory_po_numbers}),convert:()=>h.c.handleCreatePurchaseOrderFromRequest_({request_order_id:id})};
}
for(const mode of ['SPLIT','MERGED'])test('Factory PO is saved with approval, used at creation and replayed without a second write: '+mode,()=>{
 const f=pending(mode),numbers=mode==='MERGED'?{MERGED:'F-001'}:{T1:'F-001',T2_T3:'F-002'};
 assert.equal(f.approve(numbers).success,true);assert.match(f.h.rows('request_orders')[0].note,/^Owner text/);
 assert.deepEqual(JSON.parse(JSON.stringify(f.h.c.roFactoryPoRead_(f.h.rows('request_orders')[0].note))),numbers);
 const r=f.convert();assert.equal(r.success,true,JSON.stringify(r));
 for(const po of f.h.rows('purchase_orders')){assert.equal(po.po_no,numbers[po.request_bucket]);assert(po.km_po_no);assert.notEqual(po.purchase_order_no,po.po_no);}
 const before=f.h.writes();assert.equal(f.convert().data.reused,true);assert.equal(f.h.writes(),before);
});
for(const numbers of [null,{},[],{T1:'X'},{T1:'X',T2_T3:''},{T1:'=SUM(1)',T2_T3:'Y'},{T1:'X\nY',T2_T3:'Y'},{T1:'X'.repeat(121),T2_T3:'Y'},{T1:123,T2_T3:'Y'},{T1:'X',T2_T3:'Y',OTHER:'Z'}])test('invalid factory numbers cannot partially approve '+JSON.stringify(numbers),()=>{
 const f=pending(),before=JSON.stringify([f.h.rows('request_orders'),f.h.rows('request_order_lines')]);const r=f.approve(numbers);
 assert.equal(r.success,false,JSON.stringify(r));assert.equal(r.zero_write,true);assert.equal(JSON.stringify([f.h.rows('request_orders'),f.h.rows('request_order_lines')]),before);
});
test('cancelled and nonpositive periods do not require a Factory PO',()=>{
 const f=pending();for(const l of f.h.rows('request_order_lines').filter(l=>l.request_bucket!=='T1'))f.h.put('request_order_lines','request_order_line_id',l.request_order_line_id,'line_status','cancelled');
 assert.equal(f.approve({T1:'ONLY-T1'}).success,true);assert.equal(f.convert().success,true);assert.equal(f.h.rows('purchase_orders').length,1);
});
test('conversion refuses malformed durable intent or changed grouping without creating PO',()=>{
 for(const note of ['KM_FACTORY_PO_V1:bad','KM_FACTORY_PO_V1:{"MERGED":"X"}','KM_FACTORY_PO_V1:{"T1":"X","T2_T3":"Y"}\nKM_FACTORY_PO_V1:{"T1":"A","T2_T3":"B"}']){
  const f=pending();assert.equal(f.approve(undefined).success,true);f.h.put('request_orders','request_order_id',f.id,'note',note);
  const before=f.h.writes();assert.equal(f.convert().success,false);assert.equal(f.h.writes(),before);assert.equal(f.h.rows('purchase_orders').length,0);
 }
});
test('recovery cannot silently overwrite a Factory PO subsequently changed in Workspace',()=>{
 const f=pending();assert.equal(f.approve({T1:'X',T2_T3:'Y'}).success,true);assert.equal(f.convert().success,true);
 const po=f.h.rows('purchase_orders')[0];f.h.put('purchase_orders','purchase_order_id',po.purchase_order_id,'po_no','EDITED');const before=f.h.writes();
 assert.equal(f.convert().code,'RO_FACTORY_PO_EXISTING_CONFLICT');assert.equal(f.h.writes(),before);assert.equal(f.h.rows('purchase_orders').length,2);
});
test('legacy approval without new payload remains compatible',()=>{const f=pending();assert.equal(f.approve(undefined).success,true);assert.equal(f.convert().success,true);});
for(const landed of [false,true])test('failed approval restores Factory PO intent and status together; landed='+landed,()=>{
 const f=pending(),sh=f.h.tables.request_orders,original=sh.getRange.bind(sh),status=sh.grid[0].indexOf('request_status')+1,before=JSON.stringify(f.h.rows('request_orders'));let once=false;
 sh.getRange=(...args)=>{const range=original(...args),set=range.setValue;range.setValue=function(value){if(!once&&args[0]===2&&args[1]===status&&value==='approved'){once=true;if(landed)set.call(this,value);throw Error('SYNTHETIC_APPROVAL_FAULT');}return set.call(this,value);};return range;};
 const r=f.approve({T1:'X',T2_T3:'Y'});assert.equal(r.success,false);assert.equal(r.rollback_verified,true,JSON.stringify(r));assert.equal(JSON.stringify(f.h.rows('request_orders')),before);
});
