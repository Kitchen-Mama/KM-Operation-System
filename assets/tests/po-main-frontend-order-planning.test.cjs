const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const path=require('node:path');
const root=path.resolve(__dirname,'../..');
const {extract}=require('./fixtures/po-main-frontend-extract.cjs');
const site=path.resolve(process.env.PO_RELEASE_ROOT||root);
const page=fs.readFileSync(path.join(site,'assets/js/pages/request-order.js'),'utf8');
function ctx(names,extra={}) {
 const asyncNames=[...page.matchAll(/^async function (\w+)/gm)].map(x=>x[1]);
 const code=extract(page.replace(/^async function /gm,'function '),n=>names.includes(n),()=>false).map(x=>asyncNames.includes(x.name)?'async '+x.text:x.text).join('\n');
 const c=vm.createContext({console,Promise,setTimeout,clearTimeout,window:{},document:{querySelectorAll:()=>[]},...extra});vm.runInContext(code,c);return c;
}
const key=r=>[r.company,r.country,r.marketplace,r.sku].join('|');
const item={company:'KM',country:'US',marketplace:'Shopify',sku:'S'};
test('submitted history is not shown as a permanent Submitted tag and next manual request is editable',()=>{
 const c=ctx(['_roDraftUiState_','_roAiPlanStatus_','_roCanonicalRowFor_','_roIsCanonicalDraftSku_'],{_roDraftKey_:key,_roCanonicalDraftBySku:{},_roIsSubmittedSku_:()=>true,_roDraftIsHistorical_:()=>false,_roNoDraftSkus:{},requestOrderState:{allocEdits:{}}});
 assert.equal(c._roDraftUiState_(item),'NO_SAVED_DRAFT');assert.equal(c._roAiPlanStatus_(item),'');
 c.requestOrderState.allocEdits[key(item)]={T2:{orderQty:40,uncommitted:true}};assert.equal(c._roAiPlanStatus_(item),'Pending');
 c._roCanonicalDraftBySku[key(item)]={draftId:'OLD',status:'submitted',lines:{T2:{order_qty:80}}};
 assert.equal(c._roCanonicalRowFor_(item,'T2'),null);assert.equal(c._roIsCanonicalDraftSku_(item),false);
});
test('terminal DTO is excluded from editable map without altering historical business data',()=>{
 const c=ctx(['_roApplyScopeReadbackData_'],{_roDraftKey_:key,_roScopeKey3_:s=>[s.company,s.country,s.marketplace].join('|'),_roV2IsFlatDraft_:()=>true,_roV2NormalizeFlatDraft_:d=>({sku:d.scope.sku,status:d.status}),_roDraftIsHistorical_:()=>false,_RO_KEY_AMBIGUOUS_:'!'});
 const d={},n={},s={};c._roApplyScopeReadbackData_(item,{drafts:[{scope:item,status:'submitted'}],submittedSkus:['S']},d,n,s);
 assert.equal(Object.keys(d).length,0);assert.equal(n[key(item)],true);assert.equal(s[key(item)],true);
});
test('Send clears only acknowledged quantities, never later typed values or other tiers',()=>{
 const k=key(item),edits={T1:{orderQty:20},T2:{orderQty:80,uncommitted:true},T3:{orderQty:120}};
 const c=ctx(['_roClearSentAllocationEdits_'],{_roDraftKey_:key,requestOrderState:{allocEdits:{[k]:edits}}});
 c._roClearSentAllocationEdits_([{...item,tiers:{T1:{order_qty:20},T2:{order_qty:40}}}]);
 assert.equal(edits.T1,undefined);assert.equal(edits.T2.orderQty,80);assert.equal(edits.T3.orderQty,120);
});
test('a read timeout retries the read once and never triggers a write',async()=>{
 let reads=0;const c=ctx(['_roReadRetryOnce5_'],{setTimeout:fn=>setTimeout(fn,0)});
 const r=await c._roReadRetryOnce5_(()=>Promise.resolve(++reads===1?{success:false,error:{code:'REQUEST_TIMEOUT_READ'}}:{success:true}),()=>true);
 assert.equal(reads,2);assert.equal(r.success,true);
});
test('incomplete multi-scope reply cannot be accepted as a full hydration',async()=>{
 const c=ctx(['_roReadActiveDraftsForScopes_'],{_RO_MAX_READBACK_SCOPES:25,_roHydrateReqCount:0,_roSendPlanningCycle_:()=> '2026-12',_roReadRetryOnce5_:fn=>fn(),_roScopeKey3_:s=>[s.company,s.country,s.marketplace].join('|'),window:{KM:{DB:{getActiveRequestOrderDraftsForScopes:async()=>({success:true,data:{results:[{scope:item}]}})}}}});
 const r=await c._roReadActiveDraftsForScopes_([item,{...item,marketplace:'Amazon'}]);assert.equal(r.error.code,'INCOMPLETE_SCOPE_READBACK');
});
test('duplicate hydration requests share a single flight and failures release it',async()=>{
 let calls=0,resolve;const c=ctx(['_roHydratePersistedDraftsForLoadedScopes_'],{_roHydrationFlight_:null,_roHydrationFlightKey_:'',_roSendPlanningCycle_:()=> '2026-12',_roScopesFromLoadedData_:()=>[item],_roScopeKey3_:key,_roHydratePersistedDraftsCore_:()=>{calls++;return new Promise(r=>resolve=r);}});
 const a=c._roHydratePersistedDraftsForLoadedScopes_(),b=c._roHydratePersistedDraftsForLoadedScopes_();assert.equal(a,b);assert.equal(calls,1);resolve({});await a;assert.equal(c._roHydrationFlight_,null);
});
test('read failure preserves previously loaded drafts and reports error rather than empty success',async()=>{
 const old={draftId:'RD',draftVersion:3},k=key(item);
 const c=ctx(['_roHydratePersistedDraftsCore_'],{_roScopesFromLoadedData_:()=>[item],_roScopeKey3_:key,_roHydrateSeq:0,_roDraftWriteRevisions_:{},_roDraftDtoCache:{},_roCanonicalDraftBySku:{[k]:old},_roNoDraftSkus:{},_roSubmittedSkus:{},requestOrderState:{data:[item],allocEdits:{}},_roReadActiveDraftsForScope_:async()=>null});
 assert.equal(await c._roHydratePersistedDraftsCore_(),null);assert.equal(c._roCanonicalDraftBySku[k],old);assert.equal(c._roHydrationStatus,'ERROR');
});
test('a delayed read cannot overwrite a newer confirmed save',async()=>{
 const k=key(item),c=ctx(['_roHydratePersistedDraftsCore_'],{_roScopesFromLoadedData_:()=>[item],_roScopeKey3_:key,_roHydrateSeq:0,_roDraftWriteRevisions_:{},_roDraftDtoCache:{},_roCanonicalDraftBySku:{},_roNoDraftSkus:{},_roSubmittedSkus:{},requestOrderState:{data:[item],allocEdits:{}}});
 c._roReadActiveDraftsForScope_=async(s,d)=>{d[k]={draftId:'RD',draftVersion:1,lines:{T2:{order_qty:0}}};c._roCanonicalDraftBySku[k]={draftId:'RD',draftVersion:2,lines:{T2:{order_qty:40}}};c._roDraftWriteRevisions_[k]=1;return {};};
 await c._roHydratePersistedDraftsCore_();assert.equal(c._roCanonicalDraftBySku[k].lines.T2.order_qty,40);
});
test('Send saves a typed quantity after its expanded row is closed, then awaits acknowledgement',async()=>{
 const k=key(item),writes=[],c=ctx(['_roDrainAllocationSaves_','_roTrackAllocationSave_'],{_roActiveAllocationSaves_:[],_roDraftKey_:key,_roFlushPendingAutosaveOnUnmount_:()=>{},_roAllocTierYm_:()=> '2027-02',requestOrderState:{data:[item],allocEdits:{[k]:{T2:{orderQty:40,uncommitted:true}}}}});
 c._roAllocEdit=input=>{delete c.requestOrderState.allocEdits[k].T2.uncommitted;return c._roTrackAllocationSave_(new Promise(r=>setTimeout(()=>{writes.push(input.value);r();},5)));};
 assert.equal(await c._roDrainAllocationSaves_(),true);assert.deepEqual(writes,['40']);
});
test('timed-out Send does one read-only status check, never repeats execute, and adopts a proven completed result',async()=>{
 let writes=0,reads=0;const result={status:'COMPLETED',verified_headers:4};
 const c=ctx(['_roSendRunToCompletion_'],{_roSetSendState_:()=>{},window:{KM:{DB:{sendRequestOrderOrchestration:async()=>{writes++;return {success:false,error:{code:'REQUEST_TIMEOUT_WRITE_INDETERMINATE'}};},getRequestOrderSendStatus:async()=>{reads++;return {success:true,data:{status:'COMPLETED',result}};}}}}});
 const r=await c._roSendRunToCompletion_({planning_cycle:'2026-12'},'checksum',{orchestration_key:'KEY'},1);
 assert.equal(writes,1);assert.equal(reads,1);assert.equal(r.done,true);assert.equal(r.data.verified_headers,4);
});
test('unknown timed-out Send remains unconfirmed and includes already observed outputs',async()=>{
 let writes=0;const c=ctx(['_roSendRunToCompletion_','_roSendWrittenSoFar_'],{_roSetSendState_:()=>{},window:{KM:{DB:{sendRequestOrderOrchestration:async()=>{writes++;return {success:false,error:{code:'REQUEST_TIMEOUT_WRITE_INDETERMINATE'}};},getRequestOrderSendStatus:async()=>({success:true,data:{status:'RUNNING',lease_held:true,request_orders:[{request_order_id:'RO1'}]}})}}}});
 const r=await c._roSendRunToCompletion_({},'checksum',{orchestration_key:'KEY'},1);assert.equal(writes,1);assert.equal(r.done,false);assert.equal(r.written.reused.length,1);
});
test('Send pins sorted unique positive draft generation IDs across preview and execute',()=>{
 const c=ctx(['_roBuildSendDraftIds_'],{_roDraftKey_:key,_roCanonicalDraftBySku:{[key(item)]:{draftId:'GEN-2',status:'draft'}}});
 const rows=[{item,lines:[{orderQty:40}]},{item,lines:[{orderQty:40}]},{item:{...item,sku:'ZERO'},lines:[]}];
 assert.deepEqual(Array.from(c._roBuildSendDraftIds_(rows)),['GEN-2']);c._roCanonicalDraftBySku[key(item)].status='submitted';assert.throws(()=>c._roBuildSendDraftIds_(rows),/IDENTITY_NOT_SAVED/);
});

for(const code of ['PRODUCTION_PO_BACKEND_UPDATE_REQUIRED','PRODUCTION_ACTION_NOT_ENABLED','PRODUCTION_MODULE_MISMATCH','PRODUCTION_PO_BACKEND_UPDATE_REQUIRED_UNPROVEN']) {
 test('ensureAndEdit pre-dispatch classification is exact: '+code,async()=>{
  let reads=0,retries=0;const states=[];
  const known=['PRODUCTION_PO_BACKEND_UPDATE_REQUIRED','PRODUCTION_ACTION_NOT_ENABLED'].includes(code);
  const c=ctx(['_roCreateCanonicalDraftFromEdit_','_roSaveFailTitle_'],{
   _roLastAutosaveOutcome:'',_roDraftSku_:r=>r.sku,_roFindRowForRef_:()=>item,
   _roAllocationWriteReady_:()=>true,_roOpCycle_:()=>({cycle:'2026-12'}),_roDraftKey_:key,
   _roCreationBaseBySku_:{},_roCanonicalDraftBySku:{},_roCanonicalDraftBySku_:{},
   _roSetFieldState_:(input,state,title)=>states.push({state,title}),
   _roArmSaveRetryOnLeave_:()=>retries++,
   _roLoadCanonicalDraftsForScope_:()=>{reads++;return Promise.resolve(null);},
   window:{KM:{DB:{ensureAndEditAllocationDraft:async()=>({success:false,error:{code:'HTTP_TRANSPORT_ERROR',message:'Network error: '+code}})}}}
  });
  const result=await c._roCreateCanonicalDraftFromEdit_(item,'T2',40,{}, {isConnected:true},()=>true);
  assert.equal(reads,known?0:1);assert.equal(retries,known?1:0);
  if(known){assert.equal(result.reason,code);assert.equal(result.unknown,undefined);assert.match(states.at(-1).title,/Production backend update required; nothing was sent or written/);}
  else assert.equal(result.unknown,true);
 });
}




