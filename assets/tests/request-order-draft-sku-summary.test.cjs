'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const root=process.env.PO_RELEASE_ROOT||path.resolve(__dirname,'../..');
const candidate=fs.existsSync(path.join(__dirname,'candidate'));
const source=fs.readFileSync(candidate?path.join(__dirname,'candidate/request-order-draft.js'):path.join(root,'assets/js/pages/request-order-draft.js'),'utf8');
const send=fs.readFileSync(candidate?path.join(__dirname,'candidate/request-order.js'):path.join(root,'assets/js/pages/request-order.js'),'utf8');
const {extract}=require(path.join(root,'assets/tests/fixtures/po-main-frontend-extract.cjs'));
const instrument=source.replace(/\}\)\(\);\s*$/, 'window.__ui={renderCard,renderTierBlock,decisionTargets,decisionDate,decisionFacts,decisionEquations,decisionTable,loadDecisionDetails,recomputeCard,refreshTierSummaries,openTierSku,setModel:function(m){_roReadModel=m;},setLines:function(id,ls){roLinesCache[id]=ls;}};})();');
function host(extra={}) {
 const window={KM:{DB:{}}},document={addEventListener(){}};
 vm.runInNewContext(instrument,{window,document,console,...extra});
 return {window,document,ui:window.__ui};
}
function tier(month='2027-01',name='T1') {return {month,tier:name,demandQty:9813,coveredQty:0,destinationGapQty:9813,overseasCoveredQty:320,factoryCoveredQty:1630,newProductionNeedQty:7863,carryInQty:0,productionBatchQty:7880,periodUseQty:7863,carryOutQty:17,openingSupplyQty:0,incomingAddedQty:0,remainingSupplyQty:0,forecast:{regularBase:9000,targetPct:100,adjustedRegular:9000,special:813}};}
function proof() {return {parts:[{calculationDate:'2026-12-15',openingQty:3202,openingSource:'platform stock: available + FC transfer + FC processing',incoming:[],omittedIncomingCount:0,currentMonth:{month:'2026-12',remainingDays:17,demandQty:4000,requiredByDate:'2026-12-31'},tiers:[tier()]}]};}
function response(sku='S',country='US') {return {success:true,data:{gap_readiness:{ready:true},rows:[{company:'KM',country,marketplace:'Amazon',sku,calculated_at:'2026-12-15T18:00:00Z'}]}};}
const target=(country='US')=>({company:'KM',country,marketplace:'Amazon',sku:'S',months:['2027-01']});
test('date is Taipei calendar only; malformed values remain unknown',()=>{
 const {ui}=host();
 assert.equal(ui.decisionDate('2026-12-15T18:00:00Z'),'2026-12-16');
 assert.equal(ui.decisionDate('2026-12-15'),'2026-12-15');
 assert.equal(ui.decisionDate('not a date'),'--');
});
test('same-run proof explains demand, site opening, prior use and overseas without changing quantities',()=>{
 const {ui}=host({_roGapEvidence_:()=>proof()});const r=response();const before=JSON.stringify(r);
 const facts=ui.decisionFacts(target(),r),html=ui.decisionEquations(facts);
 for(const text of ['9,000','813','9,813','站點庫存 3,202','本月抵用 3,202','留到 T1 0','海外倉 320','工廠 1,630']) assert(html.includes(text),text);
 assert.equal(JSON.stringify(r),before);
});
test('missing forecast decomposition is explicit, never fabricated',()=>{
 const p=proof();delete p.parts[0].tiers[0].forecast;
 const {ui}=host({_roGapEvidence_:()=>p});
 assert(ui.decisionEquations(ui.decisionFacts(target(),response())).includes('未保存預測拆分'));
});
test('Details has one visible SKU row; per-site proof stays inside templates; unknown is not zero',()=>{
 const {ui}=host({_roGapEvidence_:()=>proof()});
 const html=ui.decisionTable([target(),target('CA')],[response(),response('S','CA')],'R');
 const visible=html.split('<template')[0];
 assert.equal((visible.match(/<button/g)||[]).length,1);
 assert(visible.includes('2 站點'));assert(html.includes('KM / CA / Amazon'));
 assert(!html.includes('2026-12-15T18:00:00Z'));
 const unknown=ui.decisionTable([target(),target('CA')],[response(),null],'R').split('<template')[0];
 assert(unknown.includes('>--</td>'));assert(!unknown.includes('>0</td>'));
});
test('tier editor retains each original row and line identity inside a single dialog',()=>{
 const {ui}=host();const rows=[1,2].map((n)=>({sku:'S',bucket:'T'+n,requested:40,upc:40,cells:{KM:{approved:40,requested:40,lineId:'L'+n}}}));
 const html=ui.renderTierBlock({requestOrderId:'R',status:'draft'},'T2T3','T2 + T3',rows,['KM','ResUS','ResTW'],true,[]);
 assert.equal((html.match(/class="procurement-table-wrap ro-tier-summary"/g)||[]).length,1);
 assert.equal((html.match(/<dialog /g)||[]).length,1);
 assert(html.includes('data-line-id="L1"'));assert(html.includes('data-line-id="L2"'));
 assert.equal((html.match(/<tr data-rk=/g)||[]).length,2);
});
test('tier popup gaps select only that tier months, not all requested months',()=>{
 const {ui}=host();
 const lines=[1,2,3].map(i=>({requestOrderLineId:'L'+i,sku:'S',company:'KM',requestMonth:'2027-0'+i,requestBucket:'T'+i,lineStatus:'draft'}));
 ui.setLines('R',lines);ui.setModel({lineSources:lines.map(l=>({requestOrderId:'R',requestOrderLineId:l.requestOrderLineId,sku:'S',company:'KM',country:'US',marketplace:'Amazon'}))});
 assert.deepEqual(Array.from(ui.decisionTargets('R','T1')[0].months),['2027-01']);
 assert.deepEqual(Array.from(ui.decisionTargets('R','T2T3')[0].months),['2027-02','2027-03']);
});
test('successful Details stays cached beyond a minute, invalidates on source change and force refresh',async()=>{
 let calls=0,epoch={planning:1,exposure:1};const hostEl={dataset:{},isConnected:true,innerHTML:'',textContent:''};
 const document={addEventListener(){},getElementById:id=>id==='ro-card-R'?{querySelector:()=>hostEl}:null};
 const {ui,window}=host({document,_roGapEvidence_:()=>proof()});
 ui.setModel({lineSources:[{requestOrderId:'R',requestOrderLineId:'L',country:'US',marketplace:'Amazon',company:'KM',sku:'S',requestMonth:'2027-01'}]});
 ui.setLines('R',[{requestOrderLineId:'L',sku:'S',company:'KM',requestMonth:'2027-01',lineStatus:'draft'}]);
 window.KM.DB={sourceWriteEpoch:()=>epoch,getOrderPlanningGap:async()=>{calls++;return response();}};
 await ui.loadDecisionDetails('R');assert.equal(calls,1);
 hostEl.dataset.loadedAt='0';await ui.loadDecisionDetails('R');assert.equal(calls,1);
 epoch={planning:2,exposure:1};await ui.loadDecisionDetails('R');assert.equal(calls,2);
 await ui.loadDecisionDetails('R',true);assert.equal(calls,3);
});
test('failed Details is retryable on next expansion',async()=>{
 let calls=0;const hostEl={dataset:{},isConnected:true,innerHTML:'',textContent:''};
 const document={addEventListener(){},getElementById:()=>({querySelector:()=>hostEl})};
 const {ui,window}=host({document,_roGapEvidence_:()=>proof()});
 ui.setModel({lineSources:[{requestOrderId:'R',requestOrderLineId:'L',country:'US',marketplace:'Amazon',company:'KM',sku:'S',requestMonth:'2027-01'}]});
 ui.setLines('R',[{requestOrderLineId:'L',sku:'S',company:'KM',requestMonth:'2027-01',lineStatus:'draft'}]);
 window.KM.DB={getOrderPlanningGap:async()=>{calls++;return null;}};
 await ui.loadDecisionDetails('R');await ui.loadDecisionDetails('R');assert.equal(calls,2);assert(!hostEl.dataset.loaded);
});
test('Send counts a created-and-readback order once, including mixed ID/number shapes',()=>{
 const names=['_roSendWrittenSoFar_','_roSendOrchestrationErrorMessage_'];
 const code=extract(send,n=>names.includes(n),()=>false).map(x=>x.text).join('\n');
 const c=vm.createContext({window:{KM:{DB:{envId:()=>''}}}});vm.runInContext(code,c);
 let acc=c._roSendWrittenSoFar_(null,{request_orders_created:[{request_order_id:'R1',request_order_no:'N1'}]});
 acc=c._roSendWrittenSoFar_(acc,{request_orders_reused:[{request_order_id:'R1',request_order_no:'N1'}]});
 assert.equal(acc.created.length+acc.reused.length,1);
 acc=c._roSendWrittenSoFar_(acc,{request_orders_reused:['N1']});assert.equal(acc.created.length+acc.reused.length,1);
 const text=c._roSendOrchestrationErrorMessage_({success:false,error:{code:'HTTP_TRANSPORT_ERROR',message:'offline'}},false,'execute',acc);
 assert(text.includes('1 Request Order(s)'));assert(!text.includes('2 Request Order(s)'));
 let mixed=c._roSendWrittenSoFar_(null,{request_orders_created:['N1']});
 mixed=c._roSendWrittenSoFar_(mixed,{request_orders_reused:[{request_order_id:'R1',request_order_no:'N1'}]});
 mixed=c._roSendWrittenSoFar_(mixed,{request_orders_reused:['R1']});
 assert.equal(mixed.created.length+mixed.reused.length,1);
});
test('source change during pending Details read cannot paint stale successful figures',async()=>{
 let resolveRead,epoch={planning:1};const hostEl={dataset:{},isConnected:true,innerHTML:'',textContent:''};
 const document={addEventListener(){},getElementById:()=>({querySelector:()=>hostEl})};
 const {ui,window}=host({document,_roGapEvidence_:()=>proof()});
 ui.setModel({lineSources:[{requestOrderId:'R',requestOrderLineId:'L',country:'US',marketplace:'Amazon',company:'KM',sku:'S',requestMonth:'2027-01'}]});
 ui.setLines('R',[{requestOrderLineId:'L',sku:'S',company:'KM',requestMonth:'2027-01',lineStatus:'draft'}]);
 window.KM.DB={sourceWriteEpoch:()=>epoch,getOrderPlanningGap:()=>new Promise(resolve=>{resolveRead=resolve;})};
 const loading=ui.loadDecisionDetails('R');await new Promise(resolve=>setImmediate(resolve));
 epoch={planning:2};resolveRead(response());await loading;
 assert.equal(hostEl.textContent,'來源已更新，請重新讀取');assert(!hostEl.dataset.loaded);assert.equal(hostEl.innerHTML,'');
});
test('two SKUs in one scope share a single read, including explicit refresh',async()=>{
 let calls=0;const hostEl={dataset:{},isConnected:true,innerHTML:'',textContent:''};
 const document={addEventListener(){},getElementById:()=>({querySelector:()=>hostEl})};
 const {ui,window}=host({document,_roGapEvidence_:()=>proof()});
 const skus=['S','S2'];ui.setModel({lineSources:skus.map(sku=>({requestOrderId:'R',requestOrderLineId:sku,country:'US',marketplace:'Amazon',company:'KM',sku,requestMonth:'2027-01'}))});
 ui.setLines('R',skus.map(sku=>({requestOrderLineId:sku,sku,company:'KM',requestMonth:'2027-01',lineStatus:'draft'})));
 window.KM.DB={getOrderPlanningGap:async()=>{calls++;const r=response();r.data.rows.push({...r.data.rows[0],sku:'S2'});return r;}};
 await ui.loadDecisionDetails('R');assert.equal(calls,1);await ui.loadDecisionDetails('R',true);assert.equal(calls,2);
});
