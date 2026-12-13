'use strict';
// Read-only offline audit. Input and output paths are explicit; no production API is used.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const H=require('./po-main-core-helpers.cjs');
const input=JSON.parse(fs.readFileSync(process.argv[2],'utf8')),out=process.argv[3];
const objects=t=>t.rows.map(r=>Object.fromEntries(t.headers.map((h,i)=>[h,r[i]??''])));
const iso=v=>new Date(Math.round((v-25569)*86400000)).toISOString().slice(0,10);
const normalize=(h,v)=>typeof v==='number'&&v>20000&&(/(?:_date|_at|_eta|_as_of|_month)$/.test(h)||['eta','etd'].includes(h))?iso(v):v;
const tables=Object.fromEntries(Object.entries(input.sources).map(([k,t])=>[k,{headers:t.headers,rows:t.rows.map(r=>r.map((v,i)=>normalize(t.headers[i],v)))}]));
const rows=input.gap.values.slice(1).filter(r=>r.some(v=>v!=='')).map(r=>Object.fromEntries(input.gap.values[0].map((h,i)=>[h,normalize(h,r[i]??'')])));
const traces=rows.map(r=>{const s=String(r.note).split(' | ').find(s=>s.startsWith('GAP_TRACE_V1:'));return {row:r,p:s?JSON.parse(decodeURIComponent(s.slice(13))):null};});
const issues=[],checks={},siteStats={};
function check(row,kind,actual,expected){checks[kind]=(checks[kind]||0)+1;if(JSON.stringify(actual)!==JSON.stringify(expected))issues.push({scope:[row.company,row.country,row.marketplace].join('/'),sku:row.sku,kind,actual,expected});}
const n=v=>Math.round(v*1e8)/1e8;
const keys=new Set(),runs=new Set();
for(const r of rows){const key=[r.company,r.country,r.marketplace,r.sku].join('|');check(r,'unique-row-key',keys.has(key),false);keys.add(key);runs.add(String(r.note).match(/RUN=([^ ]+)/)?.[1]);}
check(rows[0],'single-run',runs.size,1);
for(const {row:r,p} of traces){
 const sk=[r.company,r.country,r.marketplace].join('/'),s=siteStats[sk]??={rows:0,READY:0,BLOCKED:0,SKIPPED:0,traceParts:0,tiers:0,suggested:0};s.rows++;s[r.calculation_status]++;
 if(r.calculation_status!=='READY')continue;
 check(r,'trace-present',!!p,true);if(!p)continue;s.traceParts+=p.parts.length;
 const totals={};for(const part of p.parts){
  check(r,'incoming-complete',part.omittedIncomingCount,0);
  let balance=part.openingQty,carry=0,prevMonth=p.calculationMonth;
  const incoming=part.incoming.map(e=>({...e,left:e.qty}));
  const consume=(due,demand)=>{let supply=balance;incoming.forEach(e=>{if(e.date<=due){supply+=e.left;e.left=0;}});const covered=Math.min(supply,demand);balance=n(supply-covered);return covered;};
  if(part.currentMonth)consume(part.currentMonth.requiredByDate,part.currentMonth.demandQty);
  else consume(p.calculationMonth+'-31',0);
  for(const t of part.tiers){s.tiers++;
   check(r,t.tier+'-opening',t.openingSupplyQty,balance);
   const due=t.month+'-01',covered=consume(due,t.demandQty);
   check(r,t.tier+'-dated-covered',t.coveredQty,covered);
   const end=new Date(Date.UTC(Number(t.month.slice(0,4)),Number(t.month.slice(5)),0)).toISOString().slice(0,10);
   // Add the remainder of this month's arrivals after its first-day demand event.
   incoming.forEach(e=>{if(e.date<=end){balance+=e.left;e.left=0;}});
   const monthIncoming=part.incoming.filter(e=>e.date>prevMonth+'-31'&&e.date<=end).reduce((a,e)=>a+e.qty,0);
   check(r,t.tier+'-month-incoming',t.incomingAddedQty,monthIncoming);
   check(r,t.tier+'-ending',t.remainingSupplyQty,n(balance));
   check(r,t.tier+'-gap',t.destinationGapQty,Math.max(0,t.demandQty-covered));
   check(r,t.tier+'-net',t.newProductionNeedQty,Math.max(0,t.destinationGapQty-t.overseasCoveredQty-t.factoryCoveredQty));
   check(r,t.tier+'-carry-in',t.carryInQty,carry);
   const batch=t.productionUnitsPerCarton?Math.ceil(Math.max(0,t.newProductionNeedQty-carry)/t.productionUnitsPerCarton)*t.productionUnitsPerCarton:0;
   check(r,t.tier+'-carton',t.productionBatchQty,batch);
   carry=n(carry+batch-t.newProductionNeedQty);check(r,t.tier+'-carry-out',t.carryOutQty,carry);
   if(t.forecast){const f=t.forecast;check(r,t.tier+'-forecast-arithmetic',t.demandQty,Math.round(f.regularBase*f.targetPct/100)+f.special);}
   for(const [a,b] of [['demandQty','demand_qty'],['remainingGapQty','gap_qty'],['newProductionNeedQty','new_production_need_qty'],['productionBatchQty','suggested_qty'],['periodUseQty','period_use_qty'],['carryOutQty','carry_out_qty']])totals[t.tier.toLowerCase()+'_'+b]=(totals[t.tier.toLowerCase()+'_'+b]||0)+t[a];
   prevMonth=t.month;
  }
 }
 Object.entries(totals).forEach(([k,v])=>check(r,'stored-'+k,Number(r[k]),v));s.suggested+=Number(r.t1_suggested_qty)+Number(r.t2_suggested_qty)+Number(r.t3_suggested_qty);
}
const names={marketplace_skus:'marketplaceSkus',sku_details:'skuDetails',fc_regular_forecast:'fcRegularForecast',fc_target_rules:'fcTargetRules',fc_special_events:'fcSpecialEvents',amazon_inventory_snapshot:'amazonInventorySnapshot',overseas_inventory_snapshot:'overseasInventorySnapshot',factory_stock:'factoryStock',purchase_order_lines:'purchaseOrderLines',request_order_line_sources:'requestOrderLineSources',shipment_lines:'shipmentLines',shipping_plans:'shippingPlans',shipping_plan_lines:'shippingPlanLines',shipment_plan_links:'shipmentPlanLinks'};
const snapshots=Object.fromEntries(Object.entries(tables).filter(([k])=>k!=='purchase_orders').map(([k,t])=>[names[k]||k,t]));
for(const k of ['amazonDailySalesSnapshot','amazonWeeklySalesSnapshot','replenishmentDemandAllocationRules'])snapshots[k]={headers:[],rows:[]};
const ss={getSpreadsheetTimeZone:()=> 'Asia/Taipei',getSheetByName(name){const t=tables[name];if(!t)return null;const vals=[t.headers,...t.rows];return {getLastRow:()=>vals.length,getLastColumn:()=>t.headers.length,getDataRange:()=>({getValues:()=>vals}),getRange:(r,c,nr,nc)=>({getValues:()=>vals.slice(r-1,r-1+nr).map(x=>x.slice(c-1,c-1+nc))})};}};
const c=H.loadGs(H.loadGs(H.loadBundle(),'42_api_v1_recommendation_workspace'),'43_api_v1_gap_materialization');
c.LockService={getScriptLock:()=>({hasLock:()=>true,tryLock:()=>true,releaseLock(){}})};
c.KMPS=Object.assign({},c.KMPS,{readCanonicalSnapshots:()=>({snapshots})});c.recommendationWorkspaceDefaultIo_=()=>({now:()=>0,nextSeq:()=>1});
const makeIo=()=>c.gapMaterializationDefaultIo_({ok:true,jobType:'ORDER_PLANNING',calculationMonth:'2026-12',calculationDate:'2026-12-12'});
const readFor={snapshots},fc=objects(tables.fc_regular_forecast),ev=c.recoWsEventRowsYmd_(objects(tables.fc_special_events)),stock=objects(tables.amazon_inventory_snapshot),details=objects(tables.sku_details),mappings=objects(tables.marketplace_skus),markets=objects(tables.marketplaces);
const shipmentUsage={},poUsage={},factoryUsage={},overseasUsage={};
for(const {row:r,p} of traces){if(!p)continue;
 const sc={company:r.company,country:r.country,marketplace:r.marketplace},meta=details.find(x=>x.sku===r.sku)||{};
 const pd=c.KMPD.planningDemandByMonth({fcRegularRows:fc,fcTargetRuleRows:[],fcSpecialEventRows:ev.filter(x=>!x.company||x.company===r.company),scope:sc,sku:r.sku,skuMeta:meta,months:p.parts[0].tiers.map(t=>t.month)});
 const cm=c.KMPD.currentMonthRemainingDemand({calculationDate:p.parts[0].calculationDate,fcRegularRows:fc,fcTargetRuleRows:[],fcSpecialEventRows:ev.filter(x=>!x.company||x.company===r.company),scope:sc,sku:r.sku,skuMeta:meta,missingForecastPolicy:'READY_MISSING_ZERO_V1',forecastReadContext:{readSucceeded:true,headers:tables.fc_regular_forecast.headers,schemaValid:tables.fc_regular_forecast.headers.includes(['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'][Number(p.parts[0].calculationDate.slice(5,7))-1])}});
 const market=markets.find(x=>x.company===r.company&&x.country===r.country&&x.marketplace===r.marketplace),mapping=mappings.find(x=>x.company===r.company&&x.country===r.country&&x.marketplace===r.marketplace&&x.sku===r.sku);
 const model=market?.fulfillment_model==='hybrid'?mapping?.fulfillment_model:market?.fulfillment_model;
 const ovKey=[r.company,r.country==='UK'?'GB':r.country,r.sku].join('|');
 for(const part of p.parts){
  check(r,'source-current-month-ready',cm?.ready===true,true);
  if(cm?.ready)check(r,'source-current-month',part.currentMonth?.demandQty,Math.round(cm.demand));
  if(cm?.forecast&&/^DEFAULT_ZERO_/.test(cm.forecast.provenance))check(r,'source-current-month-zero-policy',part.currentMonth?.forecast,cm.forecast);
  if(model==='platform_fulfilled'){const s=c.KMDR.resolveMarketplaceCurrentStock({rows:stock,scope:{...sc,sku:r.sku}});check(r,'source-platform-opening',part.openingQty,s.ready?s.qty:null);}
  for(const t of part.tiers){check(r,t.tier+'-source-demand',t.demandQty,pd[t.month]?.demand);if(t.productionUnitsPerCarton)check(r,t.tier+'-source-carton',t.productionUnitsPerCarton,Number(meta.units_per_carton));factoryUsage[r.sku]=(factoryUsage[r.sku]||0)+t.factoryCoveredQty;}
  overseasUsage[ovKey]=(overseasUsage[ovKey]||0)+(model==='self_fulfilled'?part.openingQty:part.tiers.reduce((a,t)=>a+t.overseasCoveredQty,0));
  for(const e of part.incoming){
   if(e.id.startsWith('shipment:')){const id=e.id.split(':').slice(2).join(':');shipmentUsage[id]=(shipmentUsage[id]||0)+e.qty;const l=objects(tables.shipment_lines).find(x=>x.shipment_line_id===id);check(r,'shipment-source-exists',!!l,true);if(l)check(r,'shipment-source-sku',l.sku,r.sku);}
   else if(e.source==='ONGOING_ORDER'){const id=e.id.split('||')[0];poUsage[id]=(poUsage[id]||0)+e.qty;}
  }
 }
}
const generic={company:'ALL',country:'ALL',marketplace:'ALL',sku:''};
for(const [id,used]of Object.entries(shipmentUsage)){const l=objects(tables.shipment_lines).find(x=>x.shipment_line_id===id);check({...generic,sku:l?.sku},'shipment-global-cap:'+id,used<=Math.max(0,Number(l?.shipment_qty)-Number(l?.shipment_received_qty)),true);}
for(const [id,used]of Object.entries(poUsage)){const l=objects(tables.purchase_order_lines).find(x=>x.purchase_order_line_id===id);check({...generic,sku:l?.sku},'po-global-cap:'+id,!!l&&used<=Math.max(0,Number(l.ordered_qty)-Number(l.completed_qty)),true);}
for(const [sku,used]of Object.entries(factoryUsage)){const available=objects(tables.factory_stock).filter(x=>x.sku===sku).reduce((a,x)=>a+Math.max(0,Number(x.fac_current_stock)-Number(x.fac_reserved_stock)),0);check({...generic,sku},'factory-global-cap',used<=available,true);}
for(const [key,used]of Object.entries(overseasUsage)){
 const [company,country,sku]=key.split('|'),wh=objects(tables.warehouses).filter(w=>w.company===company&&(w.country==='UK'?'GB':w.country)===country&&String(w.warehouse_type).toUpperCase()==='3PL'&&/^(true|1|yes)$/i.test(String(w.is_active)));
 const ids=new Set(wh.map(w=>w.warehouse_id)),available=objects(tables.overseas_inventory_snapshot).filter(x=>x.sku===sku&&ids.has(x.warehouse_id)).reduce((a,x)=>a+Math.max(0,Number(x.wh_available_stock)),0);
 check({company,country,marketplace:'ALL',sku},'overseas-global-opening-and-credit-cap',used<=available,true);
}
const traceCheckCount=Object.values(checks).reduce((a,v)=>a+v,0),traceIssueCount=issues.length;
// Optional reconstruction uses *recorded* holds, not an independently exported configuration.
// Keep this result separate from the source-only replay; never call it independent acceptance.
if(process.argv.includes('--recorded-holds')){
 const holds={};for(const {row:r}of traces){for(const m of String(r.note).matchAll(/(WH-[A-Za-z0-9-]+)=SHARED_WITH_SELF_FULFILLED/g))holds[m[1]+'|'+r.sku]=true;}
 const original=c.gapOpSelfLinkFor_;c.gapOpSelfLinkFor_=(sl,wh,sku)=>holds[wh+'|'+sku]?{sites:['RECORDED_HOLD'],reason:'SHARED_WITH_SELF_FULFILLED'}:original(sl,wh,sku);
}
const scopes=Object.keys(siteStats).map(k=>{const [company,country,marketplace]=k.split('/');return {company,country,marketplace};});
const replay={};
if(!process.argv.includes('--trace-only')){
 try{
 const pools=c.gapOpReadSupplyPoolFacts_(ss,'2026-12');console.log('Factory prepass');const pre=c.gapOpRunFactoryContentionPrepass_(makeIo(),ss,pools);replay.prepass=H.plain(pre);
 for(const company of [...new Set(scopes.map(s=>s.company))]){
  const group=scopes.filter(s=>s.company===company),io=makeIo();console.log('Harvest '+company);
  const harvested=c.gapOpHarvestReceivers_(group,io,ss,pools),contention=c.gapOpXcoGuardPersisted_(pre.contention,ss,pools,harvested.receivers,'2026-12-12',group);
  const alloc=c.gapOpBuildSupplyAllocation_(harvested.receivers,pools,contention);
  c.gapOpApplyFactorySurplusReallocation_(alloc.byReceiverKey,harvested.receivers,pools,'2026-12-01',contention.contendedSkus||{});
  for(const scope of group){console.log('Replay '+Object.values(scope).join('/'));
   const env=c.gapWorkspaceGetAll_(io,{payload:{scope,pagination:{page:1,size:500},supplyAllocationByReceiver:alloc.byReceiverKey}},ss);
   if(!env?.success){replay[Object.values(scope).join('/')]=H.plain(env);continue;}
   const bySku={};env.data.lines.forEach(l=>(bySku[l.sku]??=[]).push(l));
   const replayRows=[];
   for(const [sku,lines] of Object.entries(bySku)){
    const mapped=H.plain(c.gapOpMapFromLines_(lines,scope,sku,'2026-12'));replayRows.push(mapped);
    const stored=rows.find(r=>r.company===scope.company&&r.country===scope.country&&r.marketplace===scope.marketplace&&r.sku===sku);
    if(stored?.calculation_status==='READY')for(let t=1;t<=4;t++)for(const f of ['demand_qty','gap_qty','suggested_qty','new_production_need_qty','period_use_qty','carry_out_qty'])check(stored,'replay-t'+t+'_'+f,mapped['t'+t+'_'+f],Number(stored['t'+t+'_'+f]));
   }replay[Object.values(scope).join('/')]=replayRows;
  }
 }
 }catch(e){replay.error=e.stack;console.error(e.stack);}
}
fs.mkdirSync(out,{recursive:true});
const result={run:String(rows[0].note).match(/RUN=([^ ]+)/)?.[1],inputHash:crypto.createHash('sha256').update(fs.readFileSync(process.argv[2])).digest('hex'),configurationMode:process.argv.includes('--recorded-holds')?'RECORDED_HOLDS_NOT_INDEPENDENT':'SCRIPT_PROPERTIES_NOT_CAPTURED',traceCheckCount,traceIssueCount,siteStats,checks,issues,replay};
const file=process.argv.includes('--recorded-holds')?'new-run-recorded-holds-reconstruction.json':'new-run-audit-results.json';
fs.writeFileSync(path.join(out,file),JSON.stringify(result,null,2));
const columns=['company','country','marketplace','sku','calculation_status',...Array.from({length:4},(_,i)=>['month','demand_qty','gap_qty','new_production_need_qty','suggested_qty','carry_out_qty'].map(f=>'t'+(i+1)+'_'+f)).flat()];
const csv=v=>'"'+String(v??'').replaceAll('"','""')+'"';fs.writeFileSync(path.join(out,'new-run-all-rows.csv'),'\ufeff'+[columns,...rows.map(r=>columns.map(k=>r[k]))].map(r=>r.map(csv).join(',')).join('\r\n'));
console.log(JSON.stringify({sites:siteStats,checks:Object.values(checks).reduce((a,n)=>a+n,0),issues:issues.length,firstIssues:issues.slice(0,10),replayError:replay.error},null,2));
process.exitCode=issues.length||replay.error?2:0;
