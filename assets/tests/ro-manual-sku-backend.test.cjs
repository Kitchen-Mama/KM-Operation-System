const test=require('node:test'),assert=require('node:assert/strict');
const {createWorld}=require('./helpers/order-mainline-world.cjs');
function setup(){const h=createWorld(),id=h.seedRequest();h.sheet('sku_details',['sku','series','units_per_carton','lifecycle'],[{sku:'MANUAL-A',series:'DEMO',units_per_carton:40,lifecycle:'Active'}]);return {h,id};}
function payload(id,key='ADD_SYNTHETIC_123456789_KM'){return {new_line:true,request_order_id:id,sku:'MANUAL-A',company:'KM',request_bucket:'T2',request_month:'2027-02',units_per_carton:40,approved_qty:41,manual_add_key:key};}
test('real manual new-line writer preserves units, month and manual lineage; exact replay cannot append twice',()=>{
 const {h,id}=setup(),p=payload(id),before=h.rows('request_order_lines').length;
 for(let i=0;i<2;i++) {const r=h.c.handleUpdateRequestOrderLineQty_({lines:[p]});assert.equal(r.success,true,JSON.stringify(r));assert.equal(r.data.updated,1);assert.equal(h.rows('request_order_lines').length,before+1);}
 const line=h.rows('request_order_lines').find(l=>l.sku==='MANUAL-A');assert.equal(line.approved_qty,41);assert.equal(line.carton_qty,2);assert.equal(line.request_month,'2027-02');
 const source=h.rows('request_order_line_sources').find(s=>s.request_order_line_id===line.request_order_line_id);assert.equal(source.source_type,'manual_sku_add');assert.equal(source.country,'');assert.equal(source.marketplace,'');
});
for(const kind of ['quantity','boolean','company','month','upc','duplicateKey','terminal','schema','conflict','sourceIncomplete'])test('manual addition rejects '+kind+' before business mutation',()=>{
 const {h,id}=setup(),p=payload(id);let lines=[p];
 if(kind==='quantity')p.approved_qty=1.5;
 if(kind==='boolean')p.approved_qty=true;
 if(kind==='company')p.company='GUESS';
 if(kind==='month')p.request_month='2027-99';
 if(kind==='upc')p.units_per_carton=30;
 if(kind==='duplicateKey')lines=[p,{...p}];
 if(kind==='terminal')h.tables.sku_details.grid[1][3]='discontinued';
 if(kind==='schema')h.tables.request_order_lines.grid[0][h.tables.request_order_lines.grid[0].indexOf('note')]='missing_note';
 if(kind==='conflict'){assert.equal(h.c.handleUpdateRequestOrderLineQty_({lines:[p]}).success,true);p.approved_qty=42;}
 if(kind==='sourceIncomplete'){assert.equal(h.c.handleUpdateRequestOrderLineQty_({lines:[p]}).success,true);h.tables.request_order_line_sources.grid.splice(1);}
 const before=JSON.stringify(['request_orders','request_order_lines','request_order_line_sources'].map(n=>h.tables[n].grid));
 const r=h.c.handleUpdateRequestOrderLineQty_({lines});assert.equal(r.success,false,JSON.stringify(r));assert.equal(r.zero_write,true);assert.equal(JSON.stringify(['request_orders','request_order_lines','request_order_line_sources'].map(n=>h.tables[n].grid)),before);
});

test('multi-company manual quantity is conserved and an invalid mixed edit is refused before any line changes',()=>{
 const {h,id}=setup();const first=h.rows('request_order_lines')[0],before=JSON.stringify(h.tables.request_order_lines.grid);
 const invalid=h.c.handleUpdateRequestOrderLineQty_({lines:[{request_order_line_id:first.request_order_line_id,approved_qty:17},{...payload(id),request_month:'bad'}]});assert.equal(invalid.success,false);assert.equal(JSON.stringify(h.tables.request_order_lines.grid),before);
 const lines=['KM','ResUS','ResTW'].map((company,i)=>({...payload(id,'ADD_SYNTHETIC_MULTI_'+company),company,approved_qty:[41,30,20][i]}));
 for(let i=0;i<2;i++){const r=h.c.handleUpdateRequestOrderLineQty_({lines});assert.equal(r.success,true,JSON.stringify(r));assert.equal(r.data.updated,3);}
 const made=h.rows('request_order_lines').filter(l=>l.sku==='MANUAL-A');assert.equal(made.length,3);assert.equal(made.reduce((n,l)=>n+l.approved_qty,0),91);assert.deepEqual(made.map(l=>l.company),['KM','ResUS','ResTW']);
});
