'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {world}=require('./shipment-no-rate-policy.cjs');
const proof='a'.repeat(32);
for(const status of ['shipped','in_transit','received','completed'])test(status+' restores only the proof-bearing no-rate document label, with zero business writes',()=>{
 const h=world('no_battery'),before=h.writes(),pre=h.c.sfoRateCardLabel_(h.ss,h.rows('shipments')[0]);
 const saved={...h.rows('shipments')[0],status,final_output_validated_digest:proof},original=JSON.stringify(saved);
 const result=h.c.sfoRateCardLabel_(h.ss,saved);
 assert.equal(result.ok,true,JSON.stringify(result));assert.equal(result.label,pre.label);assert.equal(result.version,pre.version);
 assert.equal(result.rate_card_id,'');assert.equal(result.pricing_state,'COST_PENDING_AUTO');
 assert.equal(JSON.stringify(saved),original);assert.equal(h.writes(),before);
 assert.equal(h.c.shipNoRatePolicy_(h.ss,saved,h.lines,'2026-11-26').reason,'SHIPMENT_NOT_EDITABLE');
});
for(const value of ['', 'BODY_CANNOT_PROVE', 'a'.repeat(31)])test('a dispatched record without canonical proof stays blocked: '+(value||'blank'),()=>{
 const h=world('no_battery'),saved={...h.rows('shipments')[0],status:'shipped',final_output_validated_digest:value};
 assert.equal(h.c.sfoRateCardLabel_(h.ss,saved).ok,false);
});
for(const [name,changes] of [['cancelled',{status:'cancelled'}],['pending selection',{rate_card_version:'pending-unpriced'}],['saved cost',{estimated_total_cost:10}],['missing last mile',{last_mile_delivery:''}],['selected missing card',{rate_card_id:'MISSING'}]])test('document-only label cannot absorb '+name,()=>{
 const h=world('no_battery'),saved={...h.rows('shipments')[0],status:'shipped',final_output_validated_digest:proof,...changes};
 assert.equal(h.c.sfoRateCardLabel_(h.ss,saved).ok,false);assert.equal(saved.rate_card_id,changes.rate_card_id||'');
});
test('an applicable quote appearing later does not become an automatic no-rate recovery',()=>{
 const h=world('no_battery');h.sheet('carrier_rate_cards',h.c.CARRIER_RATE_CARDS_HEADERS_,[{rate_card_id:'RC',carrier_id:'CAR',origin_country:'CN',destination_country:'UK',shipping_method:'truck',last_mile_delivery:'parcel',status:'active',battery_type:'no_battery',effective_from:'2026-01-01'}]);
 assert.equal(h.c.sfoRateCardLabel_(h.ss,{...h.rows('shipments')[0],status:'shipped',final_output_validated_digest:proof}).ok,false);
});
test('the original retry builder restores label-only drift only when the complete Confirm digest matches',()=>{
 const h=world('no_battery'),c=h.c;
 function built(s){const label=c.sfoRateCardLabel_(h.ss,s);assert.equal(label.ok,true,JSON.stringify(label));return {ok:true,header:{shipment_id:'S',shipping_method_label:label.label,rate_card_version:label.version},lines:[],line_pos:[],readiness:Object.fromEntries(['shipping_detail','packing_list','commercial_invoice','booking','customs'].map(k=>[k,{status:'READY'}]))};}
 const digest=c.sfoSnapshotDigest_(built(h.rows('shipments')[0]),'S');
 h.sheet('shipments',[...h.tables.shipments.grid[0],'final_output_validated_digest'],[{...h.rows('shipments')[0],status:'shipped',final_output_validated_digest:digest}]);
 c.dgsFrozenValueGate_=()=>({ok:true,built:built(h.rows('shipments')[0])});c.sfoPrebuiltCheck_=(ss,sid,b)=>b;
 const before=h.writes(),result=c.sfoRetryBuild_(h.ss,'S');assert.equal(result.ok,true);assert.equal(result.proof,'VALIDATED_DIGEST_MATCH');
 c.shipServiceLabel_=()=> 'Changed service';const changed=c.sfoRetryBuild_(h.ss,'S');assert.equal(changed.ok,true);assert.equal(changed.header.shipping_method_label,'Truck');assert.equal(changed.recovery,'CONFIRM_NO_RATE_LABEL_DIGEST_MATCH');assert.equal(h.writes(),before);
 const gate=c.dgsFrozenValueGate_;c.dgsFrozenValueGate_=()=>{const g=gate();g.built.header.reference_id='CHANGED';return g;};
 const refused=c.sfoRetryBuild_(h.ss,'S');assert.equal(refused.ok,false);assert.equal(refused.error,'SNAPSHOT_RETRY_DIFFERS_FROM_VALIDATED');assert.equal(h.writes(),before);
});

test('a newly active ineligible rate card cannot replace the proven historical label or apply its price',()=>{
 const h=world('no_battery'),c=h.c,pre=c.sfoRateCardLabel_(h.ss,h.rows('shipments')[0]);
 function built(r){return {ok:true,header:{shipment_id:'S',shipping_method_label:r.label,rate_card_version:r.version},lines:[{shipment_line_id:'L',shipment_qty:40}],line_pos:[{shipment_line_allocation_id:'A',allocated_qty:40}],readiness:Object.fromEntries(['shipping_detail','packing_list','commercial_invoice','booking','customs'].map(k=>[k,{status:'READY'}]))};}
 const validated=c.sfoSnapshotDigest_(built(pre),'S');
 h.sheet('shipments',[...h.tables.shipments.grid[0],'final_output_validated_digest'],[{...h.rows('shipments')[0],status:'shipped',final_output_validated_digest:validated}]);
 h.sheet('carrier_rate_cards',c.CARRIER_RATE_CARDS_HEADERS_,[{rate_card_id:'NEW-LITHIUM',carrier_id:'CAR',origin_country:'CN',destination_country:'UK',shipping_method:'truck',last_mile_delivery:'parcel',shipping_method_label:'New label',status:'active',battery_type:'lithium_battery',unit_rate:9.13,currency:'USD'}]);
 const current=c.sfoRateCardLabel_(h.ss,h.rows('shipments')[0]);assert.equal(current.label,'New label');
 const after=built(current),saved=JSON.stringify(after),row=h.rows('shipments')[0],before=h.writes();
 const result=c.sfoRecoverNoRateLabel_(h.ss,row,after,validated);assert(result);assert.equal(result.header.shipping_method_label,'Truck');assert.equal(result.header.rate_card_version,pre.version);assert.equal(c.sfoSnapshotDigest_(result,'S'),validated);assert.equal(JSON.stringify(after),saved);assert.equal(h.writes(),before);assert.equal(row.rate_card_id,'');
 for(const change of [b=>b.lines[0].shipment_qty++,b=>b.line_pos[0].allocated_qty++,b=>b.header.company='OTHER',b=>b.header.rate_card_id='NEW-LITHIUM',b=>b.header.rate_card_version='bad']){
  const b=JSON.parse(saved);change(b);assert.equal(c.sfoRecoverNoRateLabel_(h.ss,row,b,validated),null);
 }
 for(const change of [{status:'cancelled'},{final_output_validated_digest:''},{rate_card_id:'NEW-LITHIUM'},{rate_card_version:'pending-unpriced'},{estimated_total_cost:100}]){
  const r={...row,...change};assert.equal(c.sfoRecoverNoRateLabel_(h.ss,r,after,r.final_output_validated_digest),null);
 }
});

test('a newly applicable quote still permits only the exact historical no-rate snapshot, not a new quote decision',()=>{
 const h=world('no_battery'),c=h.c,s=h.rows('shipments')[0],pre=c.sfoRateCardLabel_(h.ss,s);
 const old={ok:true,header:{shipment_id:'S',shipping_method_label:pre.label,rate_card_version:pre.version},lines:[{shipment_line_id:'L',shipment_qty:40}],line_pos:[],readiness:Object.fromEntries(['shipping_detail','packing_list','commercial_invoice','booking','customs'].map(k=>[k,{status:'READY'}]))};
 const digest=c.sfoSnapshotDigest_(old,'S'),row={...s,status:'shipped',final_output_validated_digest:digest};
 h.sheet('carrier_rate_cards',c.CARRIER_RATE_CARDS_HEADERS_,[{rate_card_id:'NEW',carrier_id:'CAR',origin_country:'CN',destination_country:'UK',shipping_method:'truck',last_mile_delivery:'parcel',shipping_method_label:'New service',status:'active',battery_type:'no_battery',unit_rate:9.13,currency:'USD'}]);
 assert.equal(c.sfoRateCardLabel_(h.ss,row).ok,false);
 const built={...old,header:{shipment_id:'S',shipping_method_label:'',rate_card_version:''}},before=h.writes(),original=JSON.stringify(built);
 const recovered=c.sfoRecoverNoRateLabel_(h.ss,row,built,digest);assert(recovered);assert.equal(c.sfoSnapshotDigest_(recovered,'S'),digest);assert.equal(recovered.header.shipping_method_label,'Truck');assert.equal(recovered.header.rate_card_version,pre.version);assert.equal(JSON.stringify(built),original);assert.equal(h.writes(),before);
 assert.equal(c.sfoRecoverNoRateLabel_(h.ss,{...row,rate_card_id:'NEW'},built,digest),null);
 assert.equal(c.sfoRecoverNoRateLabel_(h.ss,row,{...built,lines:[{shipment_line_id:'L',shipment_qty:41}]},digest),null);
});

test('the actual value gate and retry builder recover the reported missing-label blockers before rendering, while other required values still block',()=>{
 const fs=require('node:fs'),vm=require('node:vm'),{extract}=require('./fixtures/po-main-frontend-extract.cjs');
 const h=world('no_battery'),c=h.c,s=h.rows('shipments')[0],pre=c.sfoRateCardLabel_(h.ss,s);
 const old={ok:true,header:{shipment_id:'S',shipping_method_label:pre.label,rate_card_version:pre.version},lines:[{shipment_line_id:'L',shipment_qty:40}],line_pos:[],readiness:Object.fromEntries(['shipping_detail','packing_list','commercial_invoice','booking','customs'].map(k=>[k,{status:'READY'}]))};
 const digest=c.sfoSnapshotDigest_(old,'S');
 h.sheet('shipments',[...h.tables.shipments.grid[0],'final_output_validated_digest'],[{...s,status:'shipped',final_output_validated_digest:digest}]);
 const row=h.rows('shipments')[0];
 h.sheet('carrier_rate_cards',c.CARRIER_RATE_CARDS_HEADERS_,[{rate_card_id:'NEW',carrier_id:'CAR',origin_country:'CN',destination_country:'UK',shipping_method:'truck',last_mile_delivery:'parcel',shipping_method_label:'New service',status:'active',battery_type:'no_battery',unit_rate:9.13,currency:'USD'}]);
 vm.runInContext(extract(fs.readFileSync('assets/specs/active/apps-script/39_document_runtime_service.gs','utf8'),n=>n==='dgsFrozenValueGate_',()=>false)[0].text,c);
 c.dgsShipmentContext_=()=>({ok:true,status:row.status,ctx:{country:'UK'},row});c.dgsTemplates_=()=>[];
 c.dgsShipmentManifest_=()=>({entries:[{class_key:'SHIPMENT_DETAIL',render:'SHIPDETAIL'},{class_key:'CARRIER_BOOKING',render:'BOOK'}]});
 c.sfoBuildSnapshot_=()=>{const r=c.sfoRateCardLabel_(h.ss,row);return {...old,header:{...old.header,shipping_method_label:r.ok?r.label:'',rate_card_version:r.ok?r.version:''}};};
 const requireSheet=c.prodRequireSheet_;
 c.prodRequireSheet_=(ss,name,headers)=>{if(!name.startsWith('shipment_final_output_'))return requireSheet(ss,name,headers);const keys=[...new Set([...headers,...(name==='shipment_final_output_snapshots'?c.SFO_DB16_:[])])];return {getLastColumn:()=>keys.length,getRange:()=>({getValues:()=>[keys]})};};
 c.docRenderByClass_=(type,snap)=>({ok:true,header:snap.header});
 c.dgsResolvePayload_=(ss,args)=>args.model.header.shipping_method_label?{ok:true}:{ok:false,missing:[{placeholder:'SHIPPING_METHOD',problems:['DOCUMENT_FIELD_VALUE_MISSING:shipping_method_label']}]};
 const before=h.writes(),base=c.dgsFrozenValueGate_(h.ss,'S');assert.equal(base.ok,false);assert.equal(base.blockers.length,2);assert(base.blockers.every(x=>x.problems[0].includes('shipping_method_label')));
 const recovered=c.sfoRetryBuild_(h.ss,'S');assert.equal(recovered.ok,true,JSON.stringify(recovered));assert.equal(recovered.proof,'VALIDATED_DIGEST_MATCH');assert.equal(c.sfoSnapshotDigest_(recovered,'S'),digest);assert.equal(h.writes(),before);
 c.dgsResolvePayload_=()=>({ok:false,missing:[{placeholder:'OTHER',problems:['DOCUMENT_FIELD_VALUE_MISSING:declared_value']}]});
 const refused=c.sfoRetryBuild_(h.ss,'S');assert.equal(refused.ok,false);assert.equal(refused.error,'SNAPSHOT_RETRY_VALUES_INVALID');assert(refused.blockers[0].problems[0].includes('declared_value'));assert.equal(h.writes(),before);
});
