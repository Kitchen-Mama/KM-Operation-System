'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),Module=require('node:module'),assert=require('node:assert/strict'),{test}=require('node:test');
const root=path.resolve(__dirname,'../..'),gs='assets/specs/active/apps-script/';
function prefix(file,stop,names){const p=path.join(__dirname,file),m=new Module(p,module);m.filename=p;m.paths=module.paths;const s=fs.readFileSync(p,'utf8');m._compile(s.slice(0,s.indexOf(stop))+'\nmodule.exports={'+names+'};',p);return m.exports;}
const poWorld=prefix('order-mainline-po-documents.cjs',"\ntest('actual Request",'world').world;
const warehouseWorld=prefix('daily-warehouse-workspace.test.cjs','\nconst w = world()','world,table');
const objects=t=>t.rows.map(r=>Object.fromEntries(t.headers.map((k,i)=>[k,r[i]])));
test('real PO prepare and Send resolve filename-only SERIES from the validated single-series PO',()=>{
 const w=poWorld();w.rows('document_templates');const sheet=w.tables.document_templates.grid;
 sheet[1][sheet[0].indexOf('file_name_rule')]='KitchenMama_{{PO_NO}}_{{KM_NO}}_{{SERIES}}_{{TOTAL_QTY}}_{{SHIP_MONTH}}';
 const extra=[['KM_NO','km_po_no','text'],['TOTAL_QTY','total_qty','#,##0'],['SHIP_MONTH','expected_ship_date','yyyy-MM']].map(([placeholder,field,format_rule],i)=>({field_id:'EXTRA-'+i,template_id:'PO-TEMPLATE',placeholder,field_type:'scalar',data_scope:'header',data_source_path:'purchase_orders.'+field,format_rule,is_active:true,required:true}));
 w.sheet('document_template_fields',w.c.DOCUMENT_TEMPLATE_FIELDS_HEADERS_,w.fields.concat(extra));
 const p=w.prepare();assert.equal(p.ok,true,JSON.stringify(p));assert.match(p.payload.file_name,/_SERIES-A_40_2026-12$/);assert.equal(w.files.length,0);
 const r=w.issue();assert.equal(r.success,true,JSON.stringify(r));assert.equal(w.po().order_status,'issued');assert.equal(w.rows('generated_documents').length,1);
});
test('filename series never replaces explicit template fields or accepts mixed, missing, or mismatched series',()=>{
 const c=poWorld().c;
 for(const [lines,header] of [[[{series:'A'},{series:'B'}],'A'],[[{series:''}],'A'],[[{series:'A'}],'B'],[[],'A']]){
  const values={};c.dgsPoFilenameSeries_({header:{series:header},lines},values,[]);assert.equal(values.SERIES,undefined);
 }
 const values={};c.dgsPoFilenameSeries_({header:{series:'A'},lines:[{series:'A'}]},values,[{placeholder:'SERIES'}]);assert.equal(values.SERIES,undefined);
 const mapped={SERIES:'configured'};c.dgsPoFilenameSeries_({header:{series:'A'},lines:[{series:'A'}]},mapped,[]);assert.equal(mapped.SERIES,'configured');
});
function documentWorld(){const c=vm.createContext({Date});for(const n of ['36_document_template_handlers.gs','39_document_runtime_service.gs'])vm.runInContext(fs.readFileSync(path.join(root,gs,n),'utf8'),c);return c;}
test('unexpired shipment reservations are generating; expired, malformed, and PO reservations are not hidden',()=>{
 const c=documentWorld(),row={related_entity_type:'shipment',status:'failed',note:c.dgsEncodeNote_('DOCUMENT_ATTEMPT_RESERVED',true,'Attempt reserved; Drive rendering in progress. DGS_LEASE='+(Date.now()+60000)+';')};
 assert.equal(c.dgsRowState_(row),'GENERATING');assert.equal(c.dgsDocumentDto_(row).reason,'');assert.equal(c.dgsDocumentDto_(row).retryable,false);
 for(const change of [{related_entity_type:'purchase_order'},{note:row.note.replace(/DGS_LEASE=\d+;/,'DGS_LEASE=1;')},{note:c.dgsEncodeNote_('DOCUMENT_ATTEMPT_RESERVED',true,'No lease')}])assert.equal(c.dgsRowState_({...row,...change}),'FAILED_RETRYABLE');
});
test('active document work projects retryable attempts as pending without masking terminal/configuration results',()=>{
 const c=documentWorld(),ready={status:'READY',file_url:'READY_URL'},failed={status:'FAILED_RETRYABLE',reason:'TEMPORARY',retryable:true};
 for(const state of ['RUNNING','DOCUMENTS_PENDING','RETRY_PENDING']){
  c.scjActiveDocumentJob_=()=>({state,stage:'DOCUMENTS'});const input=[ready,failed],before=JSON.stringify(input),r=c.dgsPendingShipmentDtos_({},'shipment','S',input,'');
  assert.equal(r.documentGenerationStatus,'GENERATING');assert.equal(r.canRetryDocuments,false);assert.equal(r.documentGenerationError,null);assert.equal(r.documents[0].file_url,'READY_URL');assert.equal(r.documents[1].status,'GENERATING');assert.equal(JSON.stringify(input),before);
  assert.equal(c.dgsPendingShipmentDtos_({},'shipment','S',[ready],'').documentGenerationStatus,'GENERATING');
 }
 for(const state of ['NEEDS_MANUAL','COMPLETED']){c.scjActiveDocumentJob_=()=>({state,stage:'DOCUMENTS'});assert.equal(c.dgsPendingShipmentDtos_({},'shipment','S',[failed],''),null);}
 c.scjActiveDocumentJob_=()=>({state:'RUNNING',stage:'DOCUMENTS'});
 for(const status of ['FAILED_TERMINAL','CONFIGURATION_REQUIRED'])assert.equal(c.dgsPendingShipmentDtos_({},'shipment','S',[{status}],''),null);
 assert.equal(c.dgsPendingShipmentDtos_({},'purchase_order','P',[failed],''),null);
 c.scjActiveDocumentJob_=()=>null;assert.equal(c.dgsPendingShipmentDtos_({},'shipment','S',[failed],''),null);
});
test('FC absence is zero across year boundary while invalid, negative, and conflicting FC remain blocked',()=>{
 for(const value of ['bad',-1,true]){const w=warehouseWorld.world(),rows=objects(w.snapshots.fcRegularForecast);rows[0].dec=value;w.snapshots.fcRegularForecast=warehouseWorld.table(rows);assert.match(w.handle('Shopify').blockedReason,/DEMAND_UNKNOWN/);}
 const w=warehouseWorld.world(),rows=objects(w.snapshots.fcRegularForecast);w.snapshots.fcRegularForecast=warehouseWorld.table(rows.concat({...rows[0],dec:999}));assert.match(w.handle('Shopify').blockedReason,/DEMAND_UNKNOWN/);
 const empty=warehouseWorld.world({missingForecast:true});for(const site of ['Shopify','Target']){const r=empty.handle(site);assert.equal(r.blocked,false);assert.equal(r.currentStockQty,0);assert(r.horizons.every(h=>h.demandQty===0));}
 const partial=warehouseWorld.world(),pr=objects(partial.snapshots.fcRegularForecast);pr.forEach(r=>{if(r.marketplace==='Target'){r.dec='';if(r.year===2027){r.jan='';r.feb='';}}});partial.snapshots.fcRegularForecast=warehouseWorld.table(pr);
 const target=partial.handle('Target'),shop=partial.handle('Shopify');assert.equal(target.blocked,false);assert(target.horizons[3].demandQty>0);assert(target.horizons[3].demandQty<shop.horizons[3].demandQty);assert(target.currentStockQty+shop.currentStockQty<=15);
});
test('missing FC does not erase special events or invent a missing sales-driven demand basis',()=>{
 const w=warehouseWorld.world({missingForecast:true});w.snapshots.fcSpecialEvents=warehouseWorld.table([{company:'KM',country:'US',marketplace:'Shopify',sku:'SKU',event_start_date:'2026-11-25',event_end_date:'2026-11-26',fc_qty:40}]);
 const r=w.handle('Shopify');assert.equal(r.blocked,false);assert.equal(r.horizons[0].demandQty,40);assert.equal(r.currentStockQty,15);
 const sales=warehouseWorld.world({missingForecast:true}),rows=objects(sales.snapshots.marketplaceSkus);rows[0].replenishment_model='sales_driven';sales.snapshots.marketplaceSkus=warehouseWorld.table(rows);assert.match(sales.handle('Shopify').blockedReason,/DEMAND_UNKNOWN/);
});
test('duplicate target rule identities still refuse even when regular FC is entirely absent',()=>{
 const w=warehouseWorld.world({missingForecast:true}),rule={year:2026,company:'KM',country:'US',marketplace:'Shopify',scope_type:'SKU',scope_id:'SKU',nov_pct:100,dec_pct:100};
 w.snapshots.fcTargetRules=warehouseWorld.table([rule,{...rule}]);assert.match(w.handle('Shopify').blockedReason,/DEMAND_UNKNOWN/);
});
