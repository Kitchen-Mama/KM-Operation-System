'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const H=require('./po-main-core-helpers.cjs'),{extract}=require('./fixtures/po-main-frontend-extract.cjs');
const fixtureCode=extract(H.read('assets/tests/ongoing-workspace-20261212.test.cjs'),n=>['world','table'].includes(n),()=>false).map(x=>x.text).join('\n');
const world=new Function('loadBundle','loadGs','assert',fixtureCode+';return world;')(H.loadBundle,H.loadGs,assert);
function table(rows){const headers=[...new Set(rows.flatMap(Object.keys))];return {headers,rows:rows.map(r=>headers.map(k=>r[k]??''))};}
function run(w,company,purpose,allowlist){const scope={company,country:company==='ResTW'?'CA':'US',marketplace:company==='KM'?'KM Walmart':'Amazon',sku:'S'};
 return w.c.handleRecommendationWorkspaceGet_({payload:{scope,planningProduct:'ORDER_PLANNING',readPurpose:purpose}},{now:()=>0,nextSeq:()=>1,openTarget:()=>w.ss,configMonth:()=> '2026-12',configDate:()=> '2026-12-12',skuAllowlist:allowlist,
 readCanonicalSnapshots:()=>({snapshots:Object.fromEntries(Object.entries(w.rows).filter(([k])=>k!=='purchase_orders').map(([k,r])=>[k,table(r)]))})});}
test('Ongoing-only response preserves three-company dated allocation without an extra procurement projection',()=>{
 const w=world({mixed:true}),expected=['KM','ResUS','ResTW'].map(w.run),before=JSON.stringify(w.rows);
 const lines=['KM','ResUS','ResTW'].map((co,i)=>{const e=run(w,co,'ONGOING_DISPLAY');assert.equal(e.success,true,JSON.stringify(e));assert.equal(e.meta.readPurpose,'ONGOING_DISPLAY');
 const l=e.data.lines[0];assert.deepEqual(H.plain(l.ongoingTimingSources),H.plain(expected[i].ongoingTimingSources));assert.equal(l.monthlyProjection,undefined);assert.equal(l.recommendedQty,null);return l;});
 assert.equal(lines.flatMap(l=>l.ongoingTimingSources).reduce((n,e)=>n+e.qty,0),600);assert.equal(JSON.stringify(w.rows),before);
});
test('Ongoing internal forecast baselines do not compute unused clean-sales diagnostics',()=>{
 const w=world(),original=w.c.recoWsResolveSalesRate_;let publicCalls=0,baselineCalls=0;
 w.c.recoWsResolveSalesRate_=(read,...args)=>{if(read.__noOngoing)baselineCalls++;else publicCalls++;return original(read,...args);};
 const line=w.run('KM');assert.equal(line.blocked,false,line.blockedReason);assert(publicCalls>0);assert.equal(baselineCalls,0);assert(line.ongoingTimingSources.length>0);
});
test('Ongoing-only display still refuses incomplete PO dates and preserves unknown-owner donation protection',()=>{
 const w=world();w.rows.purchaseOrderLines[0].expected_completion_date='';w.rows.purchase_orders[0].expected_completion_date='';
 const e=run(w,'ResTW','ONGOING_DISPLAY');assert.equal(e.success,true);assert.equal(e.data.lines[0].blocked,true);assert.equal(e.data.lines[0].ongoingAdmission.complete,false);
 const u=world();u.rows.fcRegularForecast=u.rows.fcRegularForecast.filter(r=>r.company!=='ResTW'||r.year!==2027);
 assert.equal(run(u,'KM','ONGOING_DISPLAY').data.lines[0].ongoingTimingSources.length,0);
});
test('factory prepass internal SKU restriction reaches every pagination call without becoming client payload',()=>{
 const c=H.loadGs(H.loadBundle(),'43_api_v1_gap_materialization'),options={skuAllowlist:['S']},calls=[];
 const io={workspaceGet:(body,ss,opt)=>{calls.push({body,opt});const page=body.payload.pagination.page;return {success:true,meta:{},data:{scope:{},dataVersion:{},pagination:{page,size:1,total:2,totalPages:2},lines:[{recommendationLineId:'L'+page}]}};}};
 const e=c.gapWorkspaceGetAll_(io,{payload:{pagination:{page:1,size:1}}},{},options);assert.equal(e.success,true,JSON.stringify(e));assert.equal(calls.length,2);
 for(const call of calls){assert.equal(call.opt,options);assert.equal(call.body.payload.skuAllowlist,undefined);}
});
test('handler filters internal prepass candidates before SKU expansion, while ordinary calls retain all mappings',()=>{
 const w=world(),sc={company:'KM',country:'US',marketplace:'KM Walmart'};
 w.rows.marketplaceSkus.push({...w.rows.marketplaceSkus[0],sku:'OTHER',site_sku:'OTHER'});
 const original=w.c.recoWsExpandMarketplace_;w.c.recoWsExpandMarketplace_=(r,s,sku,...args)=>{assert.notEqual(sku,'OTHER','non-candidate was expanded');return original(r,s,sku,...args);};
 const io={now:()=>0,nextSeq:()=>1,openTarget:()=>w.ss,configMonth:()=> '2026-12',configDate:()=> '2026-12-12',skuAllowlist:['S'],readCanonicalSnapshots:()=>({snapshots:Object.fromEntries(Object.entries(w.rows).map(([k,r])=>[k,table(r)]))})};
 const e=w.c.handleRecommendationWorkspaceGet_({payload:{scope:sc}},io);assert.equal(e.success,true,JSON.stringify(e));assert.deepEqual(H.plain(e.data.lines.map(l=>l.sku)),['S']);
 delete io.skuAllowlist;const unfiltered=w.c.handleRecommendationWorkspaceGet_({payload:{scope:sc,skuAllowlist:['S']}},io);assert.equal(unfiltered.success,false);assert.match(unfiltered.errors[0].message,/non-candidate/);
});
test('real factory prepass harvests its complete competing set without expanding unrelated SKUs',()=>{
 const w=world({mixed:true});w.rows.factoryStock=[{warehouse_id:'F',sku:'S',fac_current_stock:60,fac_reserved_stock:0}];
 w.rows.marketplaceSkus.push({...w.rows.marketplaceSkus[0],sku:'OTHER',site_sku:'OTHER'});
 w.c.KMPS=Object.assign({},w.c.KMPS,{readCanonicalSnapshots:()=>({snapshots:Object.fromEntries(Object.entries(w.rows).map(([k,r])=>[k,table(r)]))})});
 w.c.recommendationWorkspaceDefaultIo_=()=>({now:()=>0,nextSeq:()=>1});
 const original=w.c.recoWsExpandMarketplace_;let expansions=0;
 w.c.recoWsExpandMarketplace_=(r,s,sku,...args)=>{assert.notEqual(sku,'OTHER');expansions++;return original(r,s,sku,...args);};
 const ctx={ok:true,jobType:'ORDER_PLANNING',calculationMonth:'2026-12',calculationDate:'2026-12-12'};
 const io=w.c.gapMaterializationDefaultIo_(ctx),pools=w.c.gapOpReadSupplyPoolFacts_(w.ss,'2026-12');
 const result=w.c.gapOpRunFactoryContentionPrepass_(io,w.ss,pools);
 assert.equal(result.candidateSkuCount,1);assert.equal(result.harvestedReceiverCount,3);assert(expansions>=3);
 assert.equal(Object.values(result.contention.partition).reduce((n,q)=>n+q,0),60,'one physical factory pool, not one copy per company');
});
test('performance release matches changed GS modules and fences the exact prior deployment from AI',async()=>{
 const vm=require('node:vm'),crypto=require('node:crypto'),r={};vm.runInNewContext(H.read('assets/specs/active/apps-script/01_router.gs'),r);
 const profile={...r.RTR_PRODUCTION_PROFILE_};delete profile.policy_sha256;
 assert.equal(crypto.createHash('sha256').update(JSON.stringify(profile)).digest('hex'),r.RTR_PRODUCTION_PROFILE_.policy_sha256);
 for(const symbol of ['RECO_WS_BUILD_VERSION_','GAP_MAT_BUILD_VERSION_'])assert.match(profile.module_stamps.find(s=>s.symbol===symbol).expected,/-ONGOINGPERF1(?:-GAPPROOF1)?$/);
 const window={KM:{passwordAccess:{assertWriteAllowed(){}}}},c=vm.createContext({window,URL,location:{href:'https://fixture.invalid/'},navigator:{},document:{readyState:'loading',addEventListener(){},querySelectorAll:()=>[]}});
 vm.runInContext(H.read('production-config.js'),c);const config=window.KM_PRODUCTION_CONFIG_;
 window.fetch=async()=>({json:async()=>({success:true,production_gate:{...config,environment:'KM_PRODUCTION',policy_sha256:'c6085bb436b34ca2795894a2f731c0c9d42e15bcbb86bd1456a4e263aad2e0a6',bound_equals_constant:true,module_stamps_ok:true,flat_v2:true,administration_enabled:false,ai_plan_enabled:false,order_planning_ai_plan_enabled:true}})});
 vm.runInContext(H.read('production-guard.js'),c);await window.KM_PRODUCTION_GUARD_.ready();assert.equal(window.KM_PRODUCTION_GUARD_.isActionAllowed('recommendation.workspace.get'),true);assert.equal(window.KM_PRODUCTION_GUARD_.isActionAllowed('requestOrderDraft.job.start'),false);
});
