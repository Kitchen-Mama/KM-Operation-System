'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {loadBundle,loadGs,plain}=require('./po-main-core-helpers.cjs');
function table(rows){const headers=[...new Set(rows.flatMap(Object.keys))];return {headers,rows:rows.map(r=>headers.map(k=>r[k]??''))};}
function world({mixed=false,completion='2026-12-10',stock=0,self=false}={}){
 const c=loadGs(loadGs(loadBundle(),'42_api_v1_recommendation_workspace'),'43_api_v1_gap_materialization');
 const scopes=['KM','ResUS','ResTW'].map(company=>({company,country:company==='ResTW'?'CA':'US',marketplace:company==='KM'?(self?'Shopify':'KM Walmart'):'Amazon'}));
 const rows={marketplaceSkus:scopes.map(sc=>({...sc,sku:'S',site_sku:'S',inventory_condition:'NEW',marketplace_sku_status:'Active',replenishment_model:'forecast_driven',fulfillment_model:sc.marketplace==='Shopify'?'self_fulfilled':'platform_fulfilled'})),
 marketplaces:scopes.map(sc=>({...sc,marketplace_id:sc.company,fulfillment_model:sc.marketplace==='Shopify'?'self_fulfilled':'platform_fulfilled',status:'active',allocation_priority:1})),
 warehouses:[{warehouse_id:'F',company:'ResTW',country:'CN',is_factory_warehouse:true,is_active:true,warehouse_type:'FACTORY'},
 {warehouse_id:'WH',company:'KM',country:'US',is_factory_warehouse:false,is_active:true,warehouse_type:'3PL'}],
 overseasInventorySnapshot:[{warehouse_id:'WH',sku:'S',wh_available_stock:0}],
 amazonInventorySnapshot:scopes.filter(sc=>sc.marketplace!=='Shopify').map(sc=>({...sc,sku:'S',available_qty:sc.company==='ResTW'?stock:0})),
 fcRegularForecast:scopes.flatMap(sc=>[{...sc,sku:'S',year:2026,dec:0},{...sc,sku:'S',year:2027,jan:100,feb:100,mar:100,apr:0}]),
 purchaseOrderLines:[{purchase_order_line_id:'L',purchase_order_id:'P',sku:'S',company:'ResTW',ordered_qty:600,completed_qty:0,shipped_qty:0,requested_qty:600,
 supplier_warehouse_id:'F',km_qty:mixed?200:0,resus_qty:mixed?200:0,restw_qty:mixed?200:600,expected_completion_date:completion}],
 purchase_orders:[{purchase_order_id:'P',company:'ResTW',warehouse_id:'F',order_status:'issued',expected_completion_date:completion}],
 skuDetails:[{sku:'S',units_per_carton:10}],factoryStock:[],fcTargetRules:[],fcSpecialEvents:[],amazonDailySalesSnapshot:[],replenishmentDemandAllocationRules:[],shipments:[],shipmentLines:[],requestOrderLineSources:[]};
 const names={marketplaceSkus:'marketplace_skus',marketplaces:'marketplaces',warehouses:'warehouses',overseasInventorySnapshot:'overseas_inventory_snapshot',factoryStock:'factory_stock',purchaseOrderLines:'purchase_order_lines',purchase_orders:'purchase_orders',fcRegularForecast:'fc_regular_forecast',replenishmentDemandAllocationRules:'replenishment_demand_allocation_rules'};
 const ss={getSpreadsheetTimeZone:()=> 'Asia/Taipei',getSheetByName(name){const key=Object.keys(names).find(k=>names[k]===name);if(!key)return null;const values=()=>{const t=table(rows[key]);return [t.headers,...t.rows];};return {getLastRow:()=>values().length,getLastColumn:()=>values()[0].length,getDataRange:()=>({getValues:values}),getRange:(r,col,nr,nc)=>({getValues:()=>values().slice(r-1,r-1+nr).map(x=>x.slice(col-1,col-1+nc))})};}};
 c.LockService={getScriptLock:()=>({hasLock:()=>true,tryLock:()=>true,releaseLock(){}})};
 const cache={};
 function run(company){const scope=scopes.find(sc=>sc.company===company),io={now:()=>0,nextSeq:()=>1,openTarget:()=>ss,configMonth:()=> '2026-12',configDate:()=> '2026-12-12',readCanonicalSnapshots:()=>({snapshots:Object.fromEntries(Object.entries(rows).filter(([k])=>k!=='purchase_orders').map(([k,r])=>[k,table(r)])),__poCache:cache})};
 const env=c.handleRecommendationWorkspaceGet_({payload:{scope,pagination:{page:1,size:100}}},io);assert.equal(env.success,true,JSON.stringify(env));return env.data.lines[0];}
 return {c,rows,run,ss};
}
test('real monthly handler consumes all three company rights at T2, never T1',()=>{
 const w=world({mixed:true}),before=JSON.stringify(w.rows),lines=['KM','ResUS','ResTW'].map(w.run);
 for(const l of lines){assert.equal(l.blocked,false,l.blockedReason);assert.deepEqual(plain(l.monthlyProjection.map(p=>p.remainingGapQty)),[100,0,0,0]);}
 assert.equal(lines.flatMap(l=>l.ongoingTimingSources||[]).reduce((n,e)=>n+e.qty,0),600);assert.equal(JSON.stringify(w.rows),before);
});
test('ResTW-only opening import releases only surplus to other companies without multiplying supply',()=>{
 const w=world(),lines=['ResUS','KM','ResTW'].map(w.run);
 for(const l of lines){assert.equal(l.blocked,false,l.blockedReason);assert.equal(l.monthlyProjection[0].remainingGapQty,100);}
 assert.equal(lines.flatMap(l=>l.ongoingTimingSources||[]).reduce((n,e)=>n+e.qty,0),600);
 assert(lines.flatMap(l=>l.ongoingTimingSources||[]).some(e=>e.allocationMode==='SURPLUS_TRANSFER'));
 const row=w.c.gapOpMapFromLines_([lines[0]],{company:'ResUS',country:'US',marketplace:'Amazon'},'S','2026-12');
 assert.match(row.note,/ONGOING_COMPANY_SURPLUS: ResTW->ResUS:/);
});
test('self-fulfilled Shopify receives the same dated PO cover',()=>{
 const l=world({self:true,mixed:true}).run('KM');assert.equal(l.blocked,false,l.blockedReason);
 assert.deepEqual(plain(l.monthlyProjection.map(p=>p.remainingGapQty)),[100,0,0,0]);
});
test('February completion cannot fund February T2',()=>{
 const lines=['KM','ResUS','ResTW'].map(world({mixed:true,completion:'2027-02-12'}).run);
 for(const l of lines){assert.equal(l.blocked,false,l.blockedReason);assert.deepEqual(plain(l.monthlyProjection.map(p=>p.remainingGapQty)),[100,100,0,0]);}
});

test('known zero owner need may release all rights; unknown owner FC cannot donate',()=>{
 const w=world();w.rows.fcRegularForecast.filter(r=>r.company==='ResTW'&&r.year===2027).forEach(r=>{r.jan=r.feb=r.mar=0;});
 const lines=['KM','ResUS','ResTW'].map(w.run);assert.equal(lines.flatMap(l=>l.ongoingTimingSources||[]).reduce((n,e)=>n+e.qty,0),400);
 assert(lines.every(l=>!l.ongoingAdmission||l.ongoingAdmission.complete));
 const bad=world();bad.rows.fcRegularForecast=bad.rows.fcRegularForecast.filter(r=>r.company!=='ResTW'||r.year!==2027);
 assert.equal((bad.run('KM').ongoingTimingSources||[]).length,0);
});

test('no active New listing for the owner is not an invented owner forecast',()=>{
 const w=world();w.rows.marketplaceSkus=w.rows.marketplaceSkus.filter(r=>r.company!=='ResTW');
 assert.equal(['KM','ResUS'].map(w.run).flatMap(l=>l.ongoingTimingSources||[]).reduce((n,e)=>n+e.qty,0),400);
});

test('partial receipt and shipment are not counted again; no PO or stock row is modified',()=>{
 const w=world({mixed:true});w.rows.purchaseOrderLines[0].completed_qty=300;w.rows.purchaseOrderLines[0].shipped_qty=200;
 const before=JSON.stringify(w.rows),lines=['KM','ResUS','ResTW'].map(w.run);
 assert.equal(lines.flatMap(l=>l.ongoingTimingSources||[]).reduce((n,e)=>n+e.qty,0),300);assert.equal(JSON.stringify(w.rows),before);
});

test('unresolved whole units of a mixed-company receipt block rather than silently cause extra ordering',()=>{
 const w=world({mixed:true});w.rows.purchaseOrderLines[0].completed_qty=1;
 const l=w.run('KM'),row=w.c.gapOpMapFromLines_([l],{company:'KM',country:'US',marketplace:'KM Walmart'},'S','2026-12');
 assert.equal(row.calculation_status,'BLOCKED');assert.match(row.note,/ONGOING_COMPANY_RECEIPT_SPLIT_UNRESOLVED/);
});

test('existing owner site stock makes the PO surplus available to other companies only from T2',()=>{
 const w=world({stock:1000}),owner=w.run('ResTW'),others=['KM','ResUS'].map(w.run);
 assert.equal(owner.ongoingTimingSources.length,0);
 assert.equal(others.flatMap(l=>l.ongoingTimingSources).reduce((n,e)=>n+e.qty,0),400);
 assert(others.every(l=>l.monthlyProjection[0].remainingGapQty===100));
});

test('a verified factory-owner header can lend its date to a different demand company',()=>{
 const w=world({mixed:true});w.rows.purchaseOrderLines[0].company='KM';w.rows.purchaseOrderLines[0].expected_completion_date='';
 const l=w.run('KM');assert.equal(l.ongoingTimingSources[0].dateSource,'PO_HEADER');assert.equal(l.ongoingTimingSources[0].effectiveDate,'2027-02-01');
 const row=w.c.gapOpMapFromLines_([l],{company:'KM',country:'US',marketplace:'KM Walmart'},'S','2026-12');
 assert.equal(row.calculation_status,'READY');assert.match(row.note,/ONGOING_T2_FLOOR/);
});

test('source fingerprint detects changed company rights between job slices',()=>{
 const w=world({mixed:true}),crypto=require('node:crypto');
 w.c.Utilities={DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},computeDigest:(_alg,text)=>Array.from(crypto.createHash('sha256').update(text).digest())};
 const ctx={ok:true,jobType:'ORDER_PLANNING',calculationDate:'2026-12-12',calculationMonth:'2026-12',planningCycle:'RECO-2026-12'};
 const first=w.c.gapMaterializationDefaultIo_(ctx),fingerprint=first.ongoingFingerprint(w.ss);
 w.rows.purchaseOrderLines[0].km_qty=250;w.rows.purchaseOrderLines[0].restw_qty=150;
 const second=w.c.gapMaterializationDefaultIo_(ctx);second.expectedOngoingFingerprint=fingerprint;
 assert.throws(()=>second.workspaceGet({payload:{scope:{company:'KM',country:'US',marketplace:'KM Walmart'}}},w.ss),/ONGOING_INPUT_DRIFT/);
});

test('explicit Order Planning uses the server monthly context, not the default daily inventory context',()=>{
 const w=world({mixed:true});
 w.c.recommendationWorkspaceDefaultIo_=()=>({now:()=>0,nextSeq:()=>1,openTarget:()=>w.ss,configMonth:()=> '2026-11',configDate:()=> '2026-11-24',inventoryContextForScope:()=>({calculationDate:'2026-11-24',calculationMonth:'2026-11',timezone:'UTC'}),
 readCanonicalSnapshots:()=>({snapshots:Object.fromEntries(Object.entries(w.rows).filter(([k])=>k!=='purchase_orders').map(([k,r])=>[k,table(r)]))})});
 w.c.gapCalcResolveContext_=()=>({ok:true,calculationMonth:'2026-12',calculationDate:'2026-12-12'});
 const result=w.c.handleRecommendationWorkspaceGet_({payload:{scope:{company:'KM',country:'US',marketplace:'KM Walmart'},planningProduct:'ORDER_PLANNING'} });
 assert.equal(result.success,true,JSON.stringify(result));assert.equal(result.meta.calculationMonth,'2026-12');
 assert.equal(result.data.lines[0].ongoingAllocationVersion,'ONGOING_COMPANY_T2_V1');assert.equal(result.data.lines[0].monthlyProjection[0].month,'2027-01');
});
test('KM Walmart without a platform row starts from Owner-approved zero and retains dated PO cover',()=>{
 const w=world({mixed:true});w.rows.amazonInventorySnapshot=w.rows.amazonInventorySnapshot.filter(r=>r.company!=='KM');
 const l=w.run('KM');assert.equal(l.blocked,false,l.blockedReason);assert.equal(l.currentStockQty,0);
 assert.equal(l.platformStockPolicy,'KM_WALMART_ZERO_PLATFORM_V1');assert.equal(l.monthlyProjection[0].remainingGapQty,100);
 assert.equal(l.monthlyProjection[1].remainingGapQty,0);
});
