'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),{test}=require('node:test');
const root=path.resolve(__dirname,'../..');
const runtime=path.resolve(root,process.env.SHIPMENT_ON_WAY_SOURCE||'assets/js/core/shipment-on-way-display.js');
const code=fs.readFileSync(runtime,'utf8');
const apiCode=fs.readFileSync(path.join(root,'assets/js/api/operation-system-db-api.js'),'utf8').replace(/\r\n/g,'\n');
const irCode=fs.readFileSync(path.join(root,'assets/js/pages/inventory-replenishment.js'),'utf8');
function part(source,name){const a=source.indexOf('function '+name+'('),b=source.indexOf('\nfunction ',a+10);assert(a>=0&&b>a,name);return source.slice(a,b);}
const adapter=/window\.KM\.DB\.adaptInventoryReplenishmentWorkspace = function\(data\) \{[\s\S]*?\n\};/.exec(apiCode);assert(adapter);
function context(){
  const c=vm.createContext({window:{KM:{DB:{}}},codeDisplay_:{shippingMethod:String,lastMileDelivery:String,customsType:String},console,Promise});
  for(const n of new Set(Array.from(adapter[0].matchAll(/\.map\((normalize\w+)\)/g),m=>m[1])))c[n]=()=>{throw Error('unexpected normalizer '+n);};
  for(const n of ['normalizeShipmentRecord','normalizeShipmentLineRecord','normalizeShippingPlanRecord','normalizeShippingPlanLineRecord'])vm.runInContext(part(apiCode,n),c);
  for(const n of ['_kmScNote13_','_kmScSource13_']){const m=new RegExp('^function '+n+'\\([^\\n]+','m').exec(apiCode);assert(m);vm.runInContext(m[0],c);}
  vm.runInContext(adapter[0],c);vm.runInContext(irCode.slice(0,irCode.indexOf('function openReplenAddSkuModal()')),c);vm.runInContext(code,c);return c;
}
const scope={company:'KM',country:'US',marketplace:'Amazon'},tables=['shipments','shipment_lines','shipping_plans','shipping_plan_lines'];
let seq=0;
function base(){return {shipments:[],shipment_lines:[],shipping_plans:[],shipping_plan_lines:[],capped:Object.fromEntries(tables.map(t=>[t,false])),requestEcho:{siteScope:{...scope},only:tables.slice()}};}
function add(d,{qty=10,received=0,company='KM',country='US',marketplace='Amazon',sku='SKU-A',status='shipped',eta='',mode,origin,plan}={}){
  const id='S'+(++seq),line='L'+seq;d.shipments.push({shipment_id:id,company,country,marketplace,status,eta,record_origin:origin||'',opening_supply_mode:mode||''});
  d.shipment_lines.push({shipment_line_id:line,shipment_id:id,sku,shipment_qty:qty,shipment_received_qty:received,shipping_plan_line_id:plan||''});return id;
}
function adapt(c,d){return c.window.KM.DB.adaptInventoryReplenishmentWorkspace(d);}
function parity(c,d,s=scope){
  const m=adapt(c,d),plans=new Map(m.getShippingPlans.map(p=>[p.shippingPlanId,p]));const receivers={};
  m.getShippingPlanLines.forEach(l=>{const p=plans.get(l.shippingPlanId)||{};receivers[l.shippingPlanLineId]={company:p.company,country:p.country,marketplace:p.marketplace};});
  const projected=c._irBuildShipmentDisplayByReceiver(m.getShipments,m.getShipmentLines,Date.UTC(2026,11,8),receivers);
  const totals={};for(const [k,v] of Object.entries(projected)){const fields=k.split('|');if(fields.slice(0,3).join('|')!==[s.company,s.country,s.marketplace].map(x=>x.trim().toLowerCase()).join('|'))continue;
    totals[fields[3]]=['overdue','d0_18','d19_30','d31_45','d45_plus','unknown'].reduce((n,b)=>n+v[b],0);}
  return totals;
}
function plain(x){return JSON.parse(JSON.stringify(x));}
test('real adapter getter contract and partial receipts; no plan requested quantity is added',()=>{
  const c=context(),d=base();add(d,{qty:12,received:4});d.shipping_plans.push({shipping_plan_id:'P',...scope});d.shipping_plan_lines.push({shipping_plan_line_id:'PL',shipping_plan_id:'P',sku:'SKU-A',requested_qty:9999});
  const m=adapt(c,d);assert(Array.isArray(m.getShipments));assert.equal(m.shipments,undefined);
  const r=c.window.KM.shipmentOnWay.project(m,scope);assert.equal(r.state,'READY');assert.equal(r.totals['sku-a'],8);
});
test('valid projection matches actual Site Inventory helpers across all ETA buckets and exact receiver scopes',()=>{
  const c=context(),d=base();for(const eta of ['2026-12-01','2026-12-10','2027-01-01','2027-01-15','2027-04-01',''])add(d,{eta,qty:10,received:2});
  add(d,{company:'OTHER',qty:999});add(d,{country:'UK',qty:999});add(d,{marketplace:'Target',qty:999});add(d,{sku:'SKU-B',qty:5});add(d,{sku:' sku-a ',qty:2});
  const r=c.window.KM.shipmentOnWay.project(adapt(c,d),scope);assert.equal(r.state,'READY');assert.deepEqual(plain(r.totals),parity(c,d));assert.equal(r.totals['sku-a'],50);
});
test('terminal statuses and over-received lines contribute nothing, never negative',()=>{
  const c=context(),d=base();for(const status of ['completed','received','closed','cancelled','canceled','delivered'])add(d,{status,qty:999});add(d,{qty:5,received:8});add(d,{qty:8,received:3});
  const r=c.window.KM.shipmentOnWay.project(adapt(c,d),scope);assert.deepEqual(plain(r.totals),parity(c,d));assert.equal(r.totals['sku-a'],5);
});
test('opening DISPLAY_ONLY/COUNTED and blank legacy included; PENDING/unknown excluded',()=>{
  const c=context(),d=base();for(const mode of ['DISPLAY_ONLY','COUNTED','','PENDING:X','UNRECOGNIZED'])add(d,{origin:'IMPORT_HISTORICAL',mode,qty:3});
  const r=c.window.KM.shipmentOnWay.project(adapt(c,d),scope);assert.deepEqual(plain(r.totals),parity(c,d));assert.equal(r.totals['sku-a'],9);
});
test('MULTI frozen lineage uses parent plan triple, never line marketplace/header/factory quantities',()=>{
  const c=context(),d=base();d.shipping_plans.push({shipping_plan_id:'P',...scope});d.shipping_plan_lines.push({shipping_plan_line_id:'PL',shipping_plan_id:'P',marketplace:'WRONG',requested_qty:9999});
  add(d,{company:'MIXED',country:'MULTI',marketplace:'MULTI',plan:'PL',qty:15,received:4});add(d,{marketplace:'MULTI',qty:999});
  const r=c.window.KM.shipmentOnWay.project(adapt(c,d),scope);assert.deepEqual(plain(r.totals),parity(c,d));assert.equal(r.totals['sku-a'],11);
});
test('present dangling lineage refuses UNKNOWN total, never falls back to matching header',()=>{
  const c=context(),d=base();add(d,{plan:'DANGLING'});const r=c.window.KM.shipmentOnWay.project(adapt(c,d),scope);
  assert.equal(r.state,'FAILED');assert.equal(r.code,'LINEAGE_UNRESOLVED');assert.equal(r.totals,undefined);
});
test('duplicate identities in any table fail instead of last-wins double counting',()=>{
  for(const t of tables){const c=context(),d=base();add(d);d.shipping_plans.push({shipping_plan_id:'P',...scope});d.shipping_plan_lines.push({shipping_plan_line_id:'PL',shipping_plan_id:'P'});d[t].push({...d[t][0]});
    assert.equal(c.window.KM.shipmentOnWay.project(adapt(c,d),scope).code,'IDENTITY_DUPLICATE');}
});
test('raw quantities cannot be normalized into fake zero; blank receipt alone is canonical zero',()=>{
  for(const qty of ['oops','10oops','',null,-1,Infinity,true]){const c=context(),d=base();add(d,{qty});assert.equal(c.window.KM.shipmentOnWay.project(adapt(c,d),scope).code,'QUANTITY_INVALID');}
  for(const received of ['',null,undefined]){const c=context(),d=base();add(d,{qty:'10',received});assert.equal(c.window.KM.shipmentOnWay.project(adapt(c,d),scope).totals['sku-a'],10);}
  const c=context(),d=base();add(d,{received:'2bad'});assert.equal(c.window.KM.shipmentOnWay.project(adapt(c,d),scope).code,'QUANTITY_INVALID');
});
test('complete empty arrays yield READY empty totals: absent SKU is a proven zero only in READY',()=>{
  const c=context(),r=c.window.KM.shipmentOnWay.project(adapt(c,base()),scope);assert.equal(r.state,'READY');assert.deepEqual(plain(r.totals),{});
});
test('reader validates exact payload, shares flight and caches once per logical scope without writes',async()=>{
  const c=context(),d=base();add(d);const calls=[];const reader=c.window.KM.shipmentOnWay.createReader({api:{getWorkspace:(n,p)=>{calls.push([n,plain(p)]);return Promise.resolve({success:true,data:d});},executeCommand:()=>{throw Error('WRITE');}},adapt:x=>adapt(c,x)});
  assert.equal(reader.peek(scope).state,'NOT_LOADED');const p=reader.read(scope);assert.equal(reader.peek(scope).state,'LOADING');assert.equal(reader.read(scope),p);const r=await p;
  assert.equal(r.state,'READY');assert.equal(reader.peek(scope),r);assert.equal(reader.read({...scope,company:' km '}),p);assert.equal(calls.length,1);
  assert.deepEqual(calls[0],['inventoryReplenishment',{only:tables,siteScope:scope,include:{summary:false}}]);
});
test('invalid/incomplete/non-specific scope makes zero API calls, including retry',async()=>{
  const c=context();let calls=0;const reader=c.window.KM.shipmentOnWay.createReader({api:{getWorkspace:()=>{calls++;}},adapt:x=>x});
  for(const scope of [null,{}, {company:'KM',country:'US',marketplace:''},{company:'KM',country:'US',marketplace:'MULTI'},{company:1,country:'US',marketplace:'Amazon'}]){
    assert.equal((await reader.read(scope)).state,'FAILED');assert.equal((await reader.retry(scope)).state,'FAILED');}assert.equal(calls,0);
});
test('missing scope echo, ignored only, any capped/missing array or flag fails closed',async()=>{
  const alterations=[d=>delete d.requestEcho,d=>delete d.requestEcho.siteScope,d=>d.requestEcho.siteScope.company='OTHER',d=>d.requestEcho.only.push('warehouses'),d=>d.requestEcho.only=['shipments'],d=>delete d.shipment_lines,d=>d.capped.shipment_lines=true,d=>delete d.capped.shipping_plans];
  for(const change of alterations){const c=context(),d=base();change(d);const r=c.window.KM.shipmentOnWay.createReader({api:{getWorkspace:async()=>({success:true,data:d})},adapt:x=>adapt(c,x)});assert.equal((await r.read(scope)).state,'FAILED');}
});
test('failure is cached, retry makes exactly one explicit new read; no automatic retry',async()=>{
  const c=context();let calls=0;const r=c.window.KM.shipmentOnWay.createReader({api:{getWorkspace:async()=>{calls++;if(calls===1)throw Error('offline');return {success:true,data:base()};}},adapt:x=>adapt(c,x)});
  assert.equal((await r.read(scope)).state,'FAILED');assert.equal((await r.read(scope)).state,'FAILED');assert.equal(calls,1);assert.equal((await r.retry(scope)).state,'READY');assert.equal(calls,2);
});
test('explicit retry fences old response and cannot overwrite newer cache',async()=>{
  const c=context(),pending=[];const r=c.window.KM.shipmentOnWay.createReader({api:{getWorkspace:()=>new Promise(resolve=>pending.push(resolve))},adapt:x=>adapt(c,x)});
  const old=r.read(scope);await Promise.resolve();const fresh=r.retry(scope);await Promise.resolve();const d2=base();add(d2,{qty:2});pending[1]({success:true,data:d2});assert.equal((await fresh).totals['sku-a'],2);
  const d1=base();add(d1,{qty:99});pending[0]({success:true,data:d1});assert.equal((await old).code,'READ_SUPERSEDED');assert.equal(r.peek(scope).totals['sku-a'],2);
});
test('adapter filtering broken identities cannot turn partial data into genuine empty/zero',async()=>{
  const c=context(),d=base();d.shipments.push({shipment_id:''});const r=c.window.KM.shipmentOnWay.createReader({api:{getWorkspace:async()=>({success:true,data:d})},adapt:x=>adapt(c,x)});
  assert.equal((await r.read(scope)).code,'ADAPTER_DATA_UNVERIFIED');
});
test('separate scopes have independent requests/cache and callback failures become FAILED',async()=>{
  const c=context();let calls=0;const r=c.window.KM.shipmentOnWay.createReader({api:{getWorkspace:async(n,p)=>{calls++;const d=base();d.requestEcho.siteScope=p.siteScope;return {success:true,data:d};}},adapt:x=>adapt(c,x)});
  await r.read(scope);await r.read({...scope,company:'OTHER'});assert.equal(calls,2);
  const bad=c.window.KM.shipmentOnWay.createReader({api:{getWorkspace:async()=>({success:true,data:base()})},adapt:()=>{throw Error('bad adapter');}});assert.equal((await bad.read(scope)).state,'FAILED');
});
