'use strict';
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),vm=require('node:vm'),assert=require('node:assert/strict'),{test}=require('node:test');
const root=path.resolve(__dirname,'../..'),gs='assets/specs/active/apps-script/',{IRWarehouse}=require('../js/utils/inventory-compat.js');
const p=path.join(__dirname,'daily-warehouse-workspace.test.cjs'),s=fs.readFileSync(p,'utf8'),m=new Module(p,module);m.filename=p;m.paths=module.paths;m._compile(s.slice(0,s.indexOf('\nconst w = world()'))+'\nmodule.exports={world,table};',p);
const objects=t=>t.rows.map(r=>Object.fromEntries(t.headers.map((k,i)=>[k,r[i]])));
function world(condition){
 const w=m.exports.world({stock:100,equal:true});
 w.snapshots.skuDetails=m.exports.table([{sku:'SKU',units_per_carton:10,inventory_condition:'IGNORED_MASTER_VALUE'}]);
 w.snapshots.marketplaceSkus=m.exports.table(objects(w.snapshots.marketplaceSkus).map(r=>({...r,inventory_condition:condition})));
 w.snapshots.fcRegularForecast=m.exports.table(objects(w.snapshots.fcRegularForecast).map(r=>({...r,inventory_condition:condition})));
 w.snapshots.warehouses=m.exports.table(objects(w.snapshots.warehouses).concat({warehouse_id:'REF',company:'KM',country:'US',warehouse_type:'3PL',is_active:true,warehouse_purpose:'REFURBISH',is_replenishment_enabled:true}));
 w.snapshots.overseasInventorySnapshot=m.exports.table(objects(w.snapshots.overseasInventorySnapshot).concat({warehouse_id:'REF',sku:'SKU',wh_available_stock:1000,snapshot_date:'2026-11-24'}));
 const handle=w.handle;w.handle=mp=>handle(mp,condition==='LIKE_NEW'?'LIKE_NEW':'NEW');return w;
}
test('new and blank-condition SKUs allocate only general stock; like-new allocates only refurbishment stock',()=>{
 for(const [condition,pool] of [['NEW',100],['',100],['LIKE_NEW',1000]]){const w=world(condition),a=w.handle('Shopify'),b=w.handle('Target');assert.equal(a.blocked,false,JSON.stringify(a));assert.equal(b.blocked,false);assert(a.currentStockQty+b.currentStockQty<=pool);assert.equal(a.overseasAllocation.reconciliation.reduce((n,r)=>n+r.poolQty,0),pool);assert(a.overseasAllocation.reconciliation.every(r=>r.warehouseId===(condition==='LIKE_NEW'?'REF':'WH')));}
});
test('disabled refurbishment warehouses, unknown condition, and missing exact SKU never borrow normal stock',()=>{
 for(const mode of ['disabled','unknown','different-sku']){const w=world(mode==='unknown'?'UNKNOWN':'LIKE_NEW');if(mode==='disabled'){const rows=objects(w.snapshots.warehouses);rows[1].is_replenishment_enabled=false;w.snapshots.warehouses=m.exports.table(rows);}if(mode==='different-sku'){const rows=objects(w.snapshots.overseasInventorySnapshot);rows[1].sku='OTHER';w.snapshots.overseasInventorySnapshot=m.exports.table(rows);}assert.equal(w.handle('Shopify').blocked,true,mode);}
});
test('frontend and backend agree on condition and purpose; names and SKU suffixes have no authority',()=>{
 const c=vm.createContext({});vm.runInContext(fs.readFileSync(path.join(root,gs,'42_api_v1_recommendation_workspace.gs'),'utf8'),c);
 for(const condition of ['NEW','LIKE_NEW','UNKNOWN'])for(const purpose of ['GENERAL','REFURBISH','UNKNOWN',''])for(const enabled of [true,false,'',null,'FALSE']){const raw={warehouse_purpose:purpose,is_replenishment_enabled:enabled,warehouse_name:'Like New'};assert.equal(IRWarehouse.conditionEligible({raw},{inventoryCondition:condition}),c.recoWsWarehouseConditionEligible_(raw,condition),JSON.stringify({condition,purpose,enabled}));}
 const wh=[{warehouseId:'GENERAL',warehouseType:'3PL',isActive:true,company:'KM',country:'US',warehouseName:'Like New'},{warehouseId:'REF',warehouseType:'3PL',isActive:true,company:'KM',country:'US',warehousePurpose:'REFURBISH',warehouseName:'Normal'}];
 for(const condition of ['NEW','LIKE_NEW'])assert.deepEqual(IRWarehouse.buildCandidates(wh,{company:'KM',country:'US',marketplace:'Shopify',inventoryCondition:condition}).to.map(w=>w.warehouseId),[condition==='NEW'?'GENERAL':'REF']);
});
test('global SKU condition writes are refused before opening or editing the database',()=>{
 const c=vm.createContext({jsonResponse_:x=>x,SpreadsheetApp:{getActiveSpreadsheet(){throw Error('must not open DB');}}});vm.runInContext(fs.readFileSync(path.join(root,gs,'03_master_data_handlers.gs'),'utf8'),c);assert.equal(c.handleUpsertSkuDetail_({sku:'SKU',inventory_condition:'LIKE_NEW'}).error_code,'condition_belongs_to_marketplace_sku');
});
test('listing editor persists condition while preserving omitted listing fields',()=>{
 const grid=[['marketplace_sku_id','company','country','marketplace','sku','inventory_condition','updated_at'],['LISTING','KM','US','Shopify','SKU','','OLD']],writes=[];
 const sh={getDataRange:()=>({getValues:()=>grid.map(r=>r.slice())}),getRange:(r,c)=>({setValue(v){writes.push([r,c,v]);grid[r-1][c-1]=v;}})};
 const c=vm.createContext({jsonResponse_:x=>x,SpreadsheetApp:{getActiveSpreadsheet:()=>({getSheetByName:()=>sh})},Utilities:{formatDate:()=> 'NOW'},Session:{getScriptTimeZone:()=> 'Asia/Taipei'},sheetEnsureColumns_(){}});
 vm.runInContext(fs.readFileSync(path.join(root,gs,'03_master_data_handlers.gs'),'utf8'),c);assert.equal(c.handleUpdateMarketplaceSkuModel_({marketplace_sku_id:'LISTING',inventory_condition:'like_new'}).success,true);assert.equal(grid[1][5],'LIKE_NEW');assert.equal(grid[1][1],'KM');assert.deepEqual(writes,[[2,6,'LIKE_NEW'],[2,7,'NOW']]);
});
