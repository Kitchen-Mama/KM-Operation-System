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
test('the original retry builder matches the full Confirm digest and still refuses a changed label',()=>{
 const h=world('no_battery'),c=h.c;
 function built(s){const label=c.sfoRateCardLabel_(h.ss,s);assert.equal(label.ok,true,JSON.stringify(label));return {ok:true,header:{shipment_id:'S',shipping_method_label:label.label,rate_card_version:label.version},lines:[],line_pos:[],readiness:Object.fromEntries(['shipping_detail','packing_list','commercial_invoice','booking','customs'].map(k=>[k,{status:'READY'}]))};}
 const digest=c.sfoSnapshotDigest_(built(h.rows('shipments')[0]),'S');
 h.sheet('shipments',[...h.tables.shipments.grid[0],'final_output_validated_digest'],[{...h.rows('shipments')[0],status:'shipped',final_output_validated_digest:digest}]);
 c.dgsFrozenValueGate_=()=>({ok:true,built:built(h.rows('shipments')[0])});c.sfoPrebuiltCheck_=(ss,sid,b)=>b;
 const before=h.writes(),result=c.sfoRetryBuild_(h.ss,'S');assert.equal(result.ok,true);assert.equal(result.proof,'VALIDATED_DIGEST_MATCH');
 c.shipServiceLabel_=()=> 'Changed service';const changed=c.sfoRetryBuild_(h.ss,'S');assert.equal(changed.ok,false);assert.equal(changed.error,'SNAPSHOT_RETRY_DIFFERS_FROM_VALIDATED');assert.equal(h.writes(),before);
});
