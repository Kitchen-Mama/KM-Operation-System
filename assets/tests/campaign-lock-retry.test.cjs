'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {makeClient,read,parts}=require('./helpers/write-command-flight-world.cjs');
const {world,body,row}=require('./campaign-builder.test.cjs');
const lock=()=>({success:false,code:'LOCK_UNAVAILABLE',error:'another write is in progress; nothing was written - retry',retryable:true,writes_performed:0});
function client(respond) {
  const h=makeClient(),calls=[],waits=[];
  h.sb.setTimeout=(fn,ms)=>{if(ms===1200){waits.push(ms);return setTimeout(fn,0);}return setTimeout(fn,ms);};
  h.sb.fetch=async(url,options)=>{
    const payload=JSON.parse(options.body);calls.push(payload);
    const answer=await respond(payload,calls.length);
    if(answer instanceof Error)throw answer;
    return {ok:true,status:200,headers:{get:()=> 'application/json'},text:async()=>JSON.stringify(answer)};
  };
  return Object.assign(h,{calls,waits});
}
test('full adapter preserves explicit refusal metadata and retries one identical request',async()=>{
  const h=client((p,n)=>n===1?lock():{success:true,data:{readback_verified:true}}),p=body(),phases=[];
  const result=await h.DB.saveCampaignBundle(p,{onProgress:phase=>{phases.push(phase);p.lines[0].fc_qty=999;}});
  assert.equal(result.success,true);assert.equal(h.calls.length,2);
  assert.deepEqual(h.calls[0],h.calls[1]);assert.equal(h.calls[1].lines[0].fc_qty,100);
  assert.deepEqual(h.waits,[1200]);assert.deepEqual(phases,['WAITING_LOCK','RETRYING']);
});
test('persistent lock ends after two attempts, retains typed zero-write result',async()=>{
  const h=client(lock),r=await h.DB.saveCampaignBundle(body());
  assert.equal(h.calls.length,2);assert.equal(r.error.code,'LOCK_UNAVAILABLE');
  assert.equal(r.error.details.zero_write,true);assert.equal(r.error.details.writes_performed,0);assert.equal(r.error.details.retryable,true);
});
for(const [name,answer] of [
  ['missing write count',{...lock(),writes_performed:undefined}],
  ['nonzero write count',{...lock(),writes_performed:1}],
  ['string write count',{...lock(),writes_performed:'0'}],
  ['missing retry permission',{...lock(),retryable:undefined}],
  ['different code',{...lock(),code:'IMPORT_OUTCOME_UNKNOWN'}],
  ['rollback',{...lock(),code:'IMPORT_FAILED_ROLLED_BACK'}],
  ['transport error',new Error('socket lost')],
  ['unknown response',{success:false,error:'not confirmed'}]
])test('never auto-retries '+name,async()=>{
  const h=client(()=>answer);await h.DB.saveCampaignBundle(body());assert.equal(h.calls.length,1);assert.equal(h.waits.length,0);
});
test('no retry without a stable receipt key; progress exceptions do not lose acknowledgement',async()=>{
  let h=client(lock);await h.DB.saveCampaignBundle({...body(),request_id:''});assert.equal(h.calls.length,1);
  h=client((p,n)=>n===1?lock():{success:true,data:{readback_verified:true}});
  assert.equal((await h.DB.saveCampaignBundle(body(),{onProgress(){throw Error('UI failure');}})).success,true);
});
test('production permission is checked again before the second attempt',async()=>{
  const h=client(lock);let checks=0;
  h.sb.window.KM_PRODUCTION_GUARD_={environmentKey:()=> 'FIXTURE',ready:async()=>{},isActionAllowed:()=>++checks===1};
  const r=await h.DB.saveCampaignBundle(body());assert.equal(h.calls.length,1);assert.equal(checks,2);assert.equal(r.success,false);
});
test('concurrent identical clicks share the bounded save flight',async()=>{
  const h=client((p,n)=>n===1?lock():{success:true,data:{readback_verified:true}});
  await Promise.all([h.DB.saveCampaignBundle(body()),h.DB.saveCampaignBundle(body())]);assert.equal(h.calls.length,2);
});
test('actual GS AU Boxing Day append after a refused lock preserves old header and FC',async()=>{
  const gs=world(),first=body();
  gs.put('marketplaces','marketplace_id','SITE1','country','AU');
  for(const sku of ['A','B']){gs.put('marketplace_skus','marketplace_sku_id','M'+sku,'country','AU');gs.put('pricing_list','marketplace_sku_id','M'+sku,'currency','AUD');}
  first.scope={...first.scope,country:'AU',campaign_name:'Boxing Day',start_date:'2026-12-26',end_date:'2026-12-26'};
  first.lines=[{...row('A'),price_units:'AUD'}];assert.equal(gs.call(first).success,true);
  const oldHeader=JSON.stringify(gs.rows('campaigns')),oldFC=JSON.stringify(gs.rows('fc_special_events')[0]);
  const p={...body(),request_id:'LOCK-APPEND-TEST',scope:{...first.scope,append_campaign_id:gs.rows('campaigns')[0].campaign_id},lines:[{...row('B'),price_units:'AUD'}]};
  const h=client((dto,n)=>{
    gs.c.LockService.getScriptLock=()=>({tryLock:()=>n!==1,releaseLock(){}});
    const r=gs.call(dto);
    if(n===1){assert.equal(r.writes_performed,0);assert.equal(gs.rows('campaign_sku_lines').length,1);}
    return r;
  });
  const r=await h.DB.saveCampaignBundle(p);assert.equal(r.success,true,JSON.stringify(r));
  assert.equal(gs.rows('campaign_sku_lines').length,2);assert.equal(gs.rows('fc_special_events').length,2);
  assert.equal(JSON.stringify(gs.rows('campaigns')),oldHeader);assert.equal(JSON.stringify(gs.rows('fc_special_events')[0]),oldFC);
  assert.equal(gs.call(p).replayed,true);assert.equal(gs.rows('fc_special_events').length,2);
});
function form(answer) {
  const button={disabled:false,textContent:'Save'},entries=[{sku:'A',fcQty:15}],store={},alerts=[];let saves=0,checks=0,closed=0;
  const c={window:{KM:{campaignBuilderCore:{VERSION:'CAMPAIGN_BUILDER_V1'},DB:{envId:()=> 'FIXTURE',saveCampaignBundle:async(p,o)=>{saves++;o.onProgress('WAITING_LOCK');assert.equal(button.textContent,'Waiting for write lock...');return answer;},getCampaignBuilderStatus:async()=>{checks++;return {success:true,data:{receipt:{status:'PENDING'}}};}}},crypto:{getRandomValues:a=>a.fill(1)}},
    document:{getElementById:()=>button},sessionStorage:{getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=v;},removeItem:k=>{delete store[k];}},
    FC_WRITE_:{UNKNOWN:'UNKNOWN',REFUSAL:'REFUSAL',SUCCESS:'SUCCESS'},_fcWriteBegin_:()=>true,_fcWriteEnd_:(key,outcome)=>{c.outcome=outcome;},_evtAssistMethod:()=> 'manual',closeFcModal:()=>{closed++;},alert:m=>alerts.push(m)};
  const source=read('assets/js/pages/fc-summary.js').replace(/^async function _evtCanonicalCreate_/m,'function _evtCanonicalCreate_');
  const extracted=parts(source,['_evtCanonicalCreate_'],['_evtCanonicalPending_']).replace(/^function _evtCanonicalCreate_/m,'async function _evtCanonicalCreate_');
  assert.match(extracted,/async function _evtCanonicalCreate_/);
  vm.createContext(c);vm.runInContext(extracted,c);
  return {c,button,entries,store,alerts,get saves(){return saves;},get checks(){return checks;},get closed(){return closed;}};
}
test('FC existing-event form retains entries and unlocks Save after confirmed refusal',async()=>{
  const f=form({success:false,error:{code:'LOCK_UNAVAILABLE',details:{zero_write:true,writes_performed:0,retryable:true}}});
  const before=JSON.stringify(f.entries);await f.c._evtCanonicalCreate_({country:'AU',append_campaign_id:'BOXING-DAY'},f.entries);
  assert.equal(JSON.stringify(f.entries),before);assert.equal(f.button.textContent,'Save');assert.equal(f.button.disabled,false);
  assert.equal(f.closed,0);assert.deepEqual(f.store,{});assert.match(f.alerts[0],/Your entries are kept/);assert.equal(f.c.outcome,'REFUSAL');
});
test('FC unknown result retains receipt and next click checks status without a second save',async()=>{
  const f=form({success:false,error:{code:'OUTCOME_UNKNOWN',message:'connection lost'}});
  await f.c._evtCanonicalCreate_({country:'AU',append_campaign_id:'BOXING-DAY'},f.entries);
  assert.equal(f.button.textContent,'Check Save Status');assert.equal(Object.keys(f.store).length,1);
  await f.c._evtCanonicalCreate_({country:'AU'},f.entries);
  assert.equal(f.saves,1);assert.equal(f.checks,1);assert.equal(f.closed,0);assert.equal(f.c.outcome,'UNKNOWN');
});
