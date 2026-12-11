'use strict';
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),vm=require('node:vm'),assert=require('node:assert/strict'),{test}=require('node:test');
const root=path.resolve(__dirname,'../..'),read=p=>fs.readFileSync(path.join(root,p),'utf8');
const fixture=path.join(__dirname,'daily-warehouse-workspace.test.cjs'),s=fs.readFileSync(fixture,'utf8'),m=new Module(fixture,module);
m.filename=fixture;m.paths=module.paths;m._compile(s.slice(0,s.indexOf('\nconst w = world()'))+'\nmodule.exports={world,table};',fixture);
const objects=t=>t.rows.map(r=>Object.fromEntries(t.headers.map((k,i)=>[k,r[i]])));
function dual(){
 const w=m.exports.world({stock:100,equal:true}),table=m.exports.table;
 w.snapshots.marketplaceSkus=table(objects(w.snapshots.marketplaceSkus).flatMap(r=>[
  {...r,marketplace_sku_id:r.marketplace+'-NEW',site_sku:'SKU',inventory_condition:'NEW'},
  {...r,marketplace_sku_id:r.marketplace+'-LIKE',site_sku:'SKU-USED',inventory_condition:'LIKE_NEW'}]));
 w.snapshots.skuDetails=table([{sku:'SKU',units_per_carton:10,inventory_condition:'LIKE_NEW'}]); // ignored global
 w.snapshots.warehouses=table(objects(w.snapshots.warehouses).concat({warehouse_id:'REF',company:'KM',country:'US',warehouse_type:'3PL',is_active:true,warehouse_purpose:'REFURBISH',is_replenishment_enabled:true}));
 w.snapshots.overseasInventorySnapshot=table(objects(w.snapshots.overseasInventorySnapshot).concat({warehouse_id:'REF',sku:'SKU',wh_available_stock:1000,snapshot_date:'2026-11-24'}));
 w.snapshots.fcRegularForecast=table(objects(w.snapshots.fcRegularForecast).flatMap(r=>[{...r,marketplace_sku_id:r.marketplace+'-NEW',inventory_condition:'NEW'},{...r,marketplace_sku_id:r.marketplace+'-LIKE',inventory_condition:'LIKE_NEW'}]));
 return w;
}
test('same site and master SKU: New plans against its pool; Like New remains stock-only',()=>{
 const w=dual(),before=JSON.stringify(w.snapshots);
 const n=w.handle('Shopify','NEW'),l=w.handle('Shopify','LIKE_NEW');
 assert.equal(n.blocked,false);assert.equal(l.skipped,true);assert.equal(l.blockedReason,'LIKE_NEW_NOT_PLANNED');
 assert.equal(n.siteSku,'SKU');assert.equal(l.siteSku,'SKU-USED');
 assert(n.overseasAllocation.reconciliation.every(r=>r.warehouseId==='WH'));
 assert.equal(n.overseasAllocation.reconciliation.reduce((a,r)=>a+r.poolQty,0),100);
 assert.equal(l.overseasAllocation,undefined);assert.equal(l.horizons,undefined);assert.equal(l.monthlyProjection,undefined);
 assert.equal(objects(w.snapshots.overseasInventorySnapshot).find(r=>r.warehouse_id==='REF').wh_available_stock,1000);
 assert.equal(JSON.stringify(w.snapshots),before);
});
test('cache query order cannot lend New stock to Like New or vice versa',()=>{
 const a=dual(),b=dual();
 const ln=a.handle('Shopify','LIKE_NEW'),nn=a.handle('Shopify','NEW');
 assert.equal(ln.currentStockQty,b.handle('Shopify','LIKE_NEW').currentStockQty);
 assert.equal(nn.currentStockQty,b.handle('Shopify','NEW').currentStockQty);
 assert(nn.currentStockQty+a.handle('Target','NEW').currentStockQty<=100);
 assert.equal(ln.skipped,true);assert.equal(a.handle('Target','LIKE_NEW').skipped,true);
});
test('Like New with missing FC is skipped and does not reuse the New listing demand',()=>{
 const w=dual();
 w.snapshots.fcRegularForecast=m.exports.table(objects(w.snapshots.fcRegularForecast).filter(r=>r.inventory_condition==='NEW'));
 const l=w.handle('Shopify','LIKE_NEW');
 assert.equal(l.skipped,true);assert.equal(l.blockedReason,'LIKE_NEW_NOT_PLANNED');
 assert.equal(l.horizons,undefined);assert.equal(l.overseasAllocation,undefined);
});
test('condition field exists only on the marketplace adapter and Add/Edit UI',()=>{
 const code=read('assets/js/api/operation-system-db-api.js');
 const cut=code.indexOf('function normalizeMarketplaceSkuRecord');
 assert(code.slice(cut,cut+1800).includes('inventoryCondition:'));
 assert(!code.slice(code.indexOf('function normalizeSkuDetailRecord'),cut).includes('inventoryCondition:'));
 const html=read('assets/html/pages/inventory-replenishment.html');
 for(const id of ['replenCondition','replen-add-condition','edit-sku-condition'])assert(html.includes('id="'+id+'"'));
 assert(!read('assets/js/pages/sku-details.js').includes("key: 'inventory_condition'"));
});
function importWorld(){
 const code=read('assets/specs/active/apps-script/04_marketplace_forecast_import.gs');
 const req=new Function('return '+/var requiredHeaders = (\{[\s\S]*?\n  \});/.exec(code)[1])();
 const headers={...req,sku_details:req.sku_details.concat('base_currency'),marketplace_skus:req.marketplace_skus.concat('inventory_condition','fulfillment_model'),marketplaces:['marketplace_id','company','country','marketplace','currency']};
 const data={},writes=[];
 for(const [n,h] of Object.entries(headers))data[n]=[h.slice()];
 function add(n,o){data[n].push(data[n][0].map(k=>o[k]===undefined?'':o[k]));}
 add('sku_details',{sku:'SKU',category:'Tools',series:'X',selling_price:10,minimum_price:5,msrp:15,base_currency:'USD'});
 add('marketplaces',{marketplace_id:'MP',company:'KM',country:'US',marketplace:'Shopify',currency:'USD'});
 add('marketplace_skus',{marketplace_sku_id:'NEW-ID',marketplace_id:'MP',sku:'SKU',company:'KM',country:'US',marketplace:'Shopify',site_sku:'SKU',inventory_condition:'NEW',currency:'USD'});
 const ss={getSheetByName(n){if(!data[n])return null;return{
  getDataRange:()=>({getValues:()=>data[n].map(r=>r.slice())}),
  appendRow:r=>{data[n].push(r.slice());writes.push(n);},getLastRow:()=>data[n].length,
  getRange:(r,c,nr=1,nc=1)=>({getValues:()=>data[n].slice(r-1,r-1+nr).map(x=>x.slice(c-1,c-1+nc)),setValue:v=>{data[n][r-1][c-1]=v;writes.push(n);},setValues:values=>{values.forEach((row,ix)=>{data[n][r-1+ix] ||= Array(data[n][0].length).fill('');row.forEach((v,j)=>data[n][r-1+ix][c-1+j]=v);});writes.push(n);}})
 };}};
 let serial=0,regional=0;
 const c=vm.createContext({jsonResponse_:x=>x,SpreadsheetApp:{getActiveSpreadsheet:()=>ss},LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock:()=>{}})},
 Utilities:{formatDate:()=> '2026-12-11',getUuid:()=> 'UUID'+(++serial)+'-12345678'},Session:{getScriptTimeZone:()=> 'Asia/Taipei'},
 skuRegionalLookup_:()=>({siteSku:'REGIONAL-NEW',marketplaceProductId:'NEW-PRODUCT'}),
 skuRegionalSyncIdentity_:()=>{regional++;}});
 vm.runInContext(code,c);
 return {c,data,writes,regional:()=>regional,rows:n=>data[n].slice(1).map(r=>Object.fromEntries(data[n][0].map((h,i)=>[h,r[i]])))};
}
const input={sku:'SKU',company:'KM',country:'US',marketplace:'Shopify',marketplace_id:'MP',site_sku:'SKU-USED',currency:'USD',inventory_condition:'LIKE_NEW'};
test('Add Like New keeps the New listing, creates distinct ID, and does not overwrite regional identity or FC',()=>{
 const w=importWorld(),original=JSON.stringify(w.rows('marketplace_skus')[0]);
 const r=w.c.handleImportMarketplaceSkusBatch_({rows:[input]});
 assert.equal(r.success,true,JSON.stringify(r));assert.equal(r.data.results[0].status,'created',JSON.stringify(r));
 const rows=w.rows('marketplace_skus');assert.equal(rows.length,2);
 assert.equal(JSON.stringify(rows[0]),original);
 assert.equal(rows[1].site_sku,'SKU-USED');assert.equal(rows[1].inventory_condition,'LIKE_NEW');
 assert.notEqual(rows[0].marketplace_sku_id,rows[1].marketplace_sku_id);
 assert.equal(w.rows('fc_regular_forecast').length,1);assert.equal(w.regional(),0);
 assert.equal(w.rows('fc_regular_forecast')[0].marketplace_sku_id,rows[1].marketplace_sku_id);
 assert.equal(w.rows('fc_regular_forecast')[0].inventory_condition,'LIKE_NEW');
});
test('duplicate Site SKU and invalid condition are rejected without writes',()=>{
 for(const change of [{site_sku:'SKU'},{inventory_condition:'USED-GUESS'}]){
  const w=importWorld(),r=w.c.handleImportMarketplaceSkusBatch_({rows:[{...input,...change}]});
  assert(r.success===false||r.data.results[0].status==='error');
  assert.equal(w.writes.length,0);
 }
});
test('global and listing condition update handlers reject invalid values before DB access',()=>{
 const c=vm.createContext({jsonResponse_:x=>x,SpreadsheetApp:{getActiveSpreadsheet:()=>{throw Error('DB opened');}}});
 vm.runInContext(read('assets/specs/active/apps-script/03_master_data_handlers.gs'),c);
 assert.equal(c.handleUpdateMarketplaceSkuModel_({marketplace_sku_id:'I',inventory_condition:'BAD'}).success,false);
 assert.equal(c.handleUpsertMarketplaceSku_({...input,inventory_condition:'BAD'}).success,false);
 assert.equal(c.handleUpsertSkuDetail_({sku:'SKU',inventory_condition:'NEW'}).error_code,'condition_belongs_to_marketplace_sku');
});

test('Regular FC binds both conditions independently, preserves other months and stable forecast IDs',()=>{
 const w=importWorld();w.c.handleImportMarketplaceSkusBatch_({rows:[input]});
 const like=w.rows('marketplace_skus')[1],year=2027;
 const payload=(id,jan,feb)=>({sku:'SKU',company:'KM',country:'US',marketplace:'Shopify',year,marketplace_sku_id:id,jan,feb});
 let r=w.c.handleImportFcRegularForecastBatch_({rows:[payload('NEW-ID',100,50),payload(like.marketplace_sku_id,7,3)]});
 assert.equal(r.success,true,JSON.stringify(r));assert.equal(r.data.summary.created,2);
 let fc=w.rows('fc_regular_forecast').filter(r=>Number(r.year)===year);
 assert.equal(fc.length,2);const originalNew=JSON.stringify(fc.find(r=>r.marketplace_sku_id==='NEW-ID'));
 const likeId=fc.find(r=>r.marketplace_sku_id===like.marketplace_sku_id).forecast_id;
 r=w.c.handleImportFcRegularForecastBatch_({rows:[payload(like.marketplace_sku_id,9,3)]});assert.equal(r.success,true,JSON.stringify(r));
 fc=w.rows('fc_regular_forecast').filter(r=>Number(r.year)===year);
 assert.equal(JSON.stringify(fc.find(r=>r.marketplace_sku_id==='NEW-ID')),originalNew);
 assert.equal(fc.find(r=>r.marketplace_sku_id===like.marketplace_sku_id).forecast_id,likeId);
 assert.equal(fc.find(r=>r.marketplace_sku_id===like.marketplace_sku_id).feb,3);
});

test('Regular FC: ambiguous master SKU, wrong company, conflicting condition, and duplicate listing/year write nothing',()=>{
 for(const changes of [ [{sku:'SKU'}],[{marketplace_sku_id:'NEW-ID',company:'ResUS'}],[{marketplace_sku_id:'NEW-ID',inventory_condition:'LIKE_NEW'}],[{marketplace_sku_id:'NEW-ID'},{site_sku:'SKU'}] ]){
  const w=importWorld();w.c.handleImportMarketplaceSkusBatch_({rows:[input]});w.writes.length=0;
  const base={sku:'SKU',company:'KM',country:'US',marketplace:'Shopify',year:2027,jan:5};
  const r=w.c.handleImportFcRegularForecastBatch_({rows:changes.map(c=>({...base,...c}))});
  assert.equal(r.success,false,JSON.stringify(r));assert.equal(r.zero_write,true);assert.equal(w.writes.length,0);
 }
});

test('Regular FC: Site SKU-only import resolves master SKU and cannot cross conditions',()=>{
 const w=importWorld();w.c.handleImportMarketplaceSkusBatch_({rows:[input]});
 const r=w.c.handleImportFcRegularForecastBatch_({rows:[{site_sku:'SKU-USED',company:'KM',country:'US',marketplace:'Shopify',year:2027,jan:8}]});
 assert.equal(r.success,true,JSON.stringify(r));
 const fc=w.rows('fc_regular_forecast').find(r=>Number(r.year)===2027);assert.equal(fc.sku,'SKU');assert.equal(fc.inventory_condition,'LIKE_NEW');assert.equal(fc.jan,8);
});

test('FC annual-share diagnostics retain two listing numerators within the same site',()=>{
 const share=require('../js/core/supply-planning-forecast-share.js');
 const common={sku:'SKU',company:'KM',country:'US',marketplace:'Shopify',year:2027};
 const rows=[{...common,marketplace_sku_id:'NEW',jan:90},{...common,marketplace_sku_id:'LIKE',jan:10}];
 const p=share.projectAnnual({sku:'SKU',year:2027,forecastRows:rows,listingGrain:true});
 assert.equal(Object.keys(p.bySite).length,2);
 assert.equal(share.annualSiteShares(p,{...common,marketplaceSkuId:'NEW'}).companyAnnualShare,.9);
 assert.equal(share.annualSiteShares(p,{...common,marketplaceSkuId:'LIKE'}).companyAnnualShare,.1);
});

test('listing Condition edits refresh bound FC metadata but preserve quantities and forecast_id',()=>{
 const w=importWorld(),r=w.c.handleImportFcRegularForecastBatch_({rows:[{marketplace_sku_id:'NEW-ID',sku:'SKU',company:'KM',country:'US',marketplace:'Shopify',year:2027,jan:37}]});assert(r.success);
 const before=w.rows('fc_regular_forecast')[0];vm.runInContext(read('assets/specs/active/apps-script/03_master_data_handlers.gs'),w.c);
 const edit=w.c.handleUpdateMarketplaceSkuModel_({marketplace_sku_id:'NEW-ID',inventory_condition:'LIKE_NEW'});assert.equal(edit.success,true,JSON.stringify(edit));
 const after=w.rows('fc_regular_forecast')[0];assert.equal(after.inventory_condition,'LIKE_NEW');assert.equal(after.jan,37);assert.equal(after.forecast_id,before.forecast_id);
});

test('duplicate supplied listing IDs refuse an Add SKU batch before any mutation',()=>{
 const w=importWorld(),r=w.c.handleImportMarketplaceSkusBatch_({rows:[{...input,marketplace_sku_id:'SAME'},{...input,marketplace_sku_id:'SAME'}]});
 assert.equal(r.success,false);assert.equal(w.writes.length,0);
});

test('FC created by old GS during manual rollout is adopted only into its unique New listing',()=>{
 const w=importWorld(),h=w.data.fc_regular_forecast[0];
 w.data.fc_regular_forecast.push(h.map(k=>({forecast_id:'LEGACY-ID',year:2027,company:'KM',country:'US',marketplace:'Shopify',sku:'SKU',jan:22}[k] ?? '')));
 w.c.handleImportMarketplaceSkusBatch_({rows:[input]});
 const r=w.c.handleImportFcRegularForecastBatch_({rows:[{marketplace_sku_id:'NEW-ID',sku:'SKU',company:'KM',country:'US',marketplace:'Shopify',year:2027,jan:30}]});assert.equal(r.success,true,JSON.stringify(r));
 const rows=w.rows('fc_regular_forecast').filter(r=>Number(r.year)===2027);assert.equal(rows.length,1);assert.equal(rows[0].forecast_id,'LEGACY-ID');assert.equal(rows[0].marketplace_sku_id,'NEW-ID');assert.equal(rows[0].jan,30);
});
