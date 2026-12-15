'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm'), cp = require('node:child_process');
const H = require('./po-main-core-helpers.cjs');
const {extract} = require('./fixtures/po-main-frontend-extract.cjs');
const router = H.read('assets/specs/active/apps-script/01_router.gs');
const page = H.read('assets/js/pages/inventory-replenishment.js');
const baseline = '68a210630302c23134b1675ef17fcb1d2e6ff47f';
function revisionWorld(source = router, target) {
  const props = {}, c = target || vm.createContext({}); let seq = 0, now = 1797310800000;
  const P = {getProperties: () => ({...props}), setProperty: (k,v) => {props[k] = String(v);},
    setProperties: o => Object.entries(o).forEach(([k,v]) => {props[k] = String(v);}), deleteProperty: k => {delete props[k];}};
  class Clock extends Date {static now() {return now;}}
  Object.assign(c, {PropertiesService:{getScriptProperties:()=>P}, Utilities:{getUuid:()=>String(++seq).padStart(8,'0')+'-TEST'}, Date:Clock});
  vm.runInContext(extract(source, n => /^kmSrc/.test(n) || n === 'handleSourceRevisionGet_', n => n === 'KM_SRC_REV_KEY_' || n === 'KM_INV_REV_KEY_').map(x=>x.text).join('\n'), c);
  return {c,props,P,advance:ms=>{now+=ms;}, bootstrap(){const m=c.kmSrcRevMark_('adjustOverseasInventory');c.kmSrcRevBump_(m);}};
}
test('reproduces the published defect: adding a route blocks the global read and changes its revision', () => {
  const old = cp.execFileSync('git',['show',baseline+':assets/specs/active/apps-script/01_router.gs'],{encoding:'utf8'});
  const w=revisionWorld(old), before=w.c.kmSrcRevGet_(), id=w.c.kmSrcRevMark_('upsertShippingAllocationDraftAtomic');
  assert.equal(w.c.kmSrcRevGet_(),false);w.c.kmSrcRevBump_(id);assert.notEqual(w.c.kmSrcRevGet_(),before);
});
test('route saves leave inventory stable while global/exposure invalidation remains intact', () => {
  const w=revisionWorld();w.bootstrap();const inv=w.c.kmSrcInventoryRevision_(), global=w.c.kmSrcRevGet_();
  for(let i=0;i<30;i++) {
    const id=w.c.kmSrcRevMark_('upsertShippingAllocationDraftAtomic',{intent:'CREATE_NEW_ROUTE'});
    assert.equal(w.c.kmSrcRevGet_(),false);assert.equal(w.c.kmSrcInventoryRevision_(),inv);
    const r=w.c.handleSourceRevisionGet_();assert.equal(r.success,false);assert.equal(r.code,'SOURCE_REVISION_PENDING');
    assert.equal(r.data.inventory_display_revision,inv);w.c.kmSrcRevBump_(id);assert.equal(w.c.kmSrcInventoryRevision_(),inv);
  }
  assert.notEqual(w.c.kmSrcRevGet_(),global);
});
test('all other writers, including unknown or scheduled writes, still fence inventory before and after mutation', () => {
  for(const action of ['adjustFactoryInventory','adjustOverseasInventory','upsertFcSpecialEvent','updateShipment','submitAllocationDraftsToShippingPlans','import.commit','',undefined,'NEW_UNKNOWN_WRITER']) {
    const w=revisionWorld();w.bootstrap();const before=w.c.kmSrcInventoryRevision_(),id=w.c.kmSrcRevMark_(action);
    assert.equal(w.c.kmSrcInventoryRevision_(),false,action);w.c.kmSrcRevBump_(id);assert.notEqual(w.c.kmSrcInventoryRevision_(),before,action);
  }
});
test('overlapping route saves cannot hide an inventory writer in either completion order', () => {
  for(const routeFirst of [true,false]) {
    const w=revisionWorld();w.bootstrap();const before=w.c.kmSrcInventoryRevision_();
    const a=w.c.kmSrcRevMark_('upsertShippingAllocationDraftAtomic'),b=w.c.kmSrcRevMark_('adjustOverseasInventory');
    w.c.kmSrcRevBump_(routeFirst?a:b);
    if(routeFirst)assert.equal(w.c.kmSrcInventoryRevision_(),false);
    if(!routeFirst)assert.notEqual(w.c.kmSrcInventoryRevision_(),before);
    w.c.kmSrcRevBump_(routeFirst?b:a);assert.notEqual(w.c.kmSrcInventoryRevision_(),before);
  }
});
test('legacy, malformed and expired writer evidence never becomes an independent route by inference', () => {
  for(const raw of ['', 'not json', '{"version":2,"action":"upsertShippingAllocationDraftAtomic"}', '{"version":1,"action":"import.commit"}']) {
    const w=revisionWorld();w.bootstrap();const id=w.c.kmSrcRevMark_('upsertShippingAllocationDraftAtomic');
    w.props['KM_SRC_CTX_'+id]=raw;assert.equal(w.c.kmSrcInventoryRevision_(),false);
    w.advance(600001);assert(w.c.kmSrcInventoryRevision_().includes(id));
  }
  const w=revisionWorld();w.props.KM_SRC_PEND_BAD='bad';assert.equal(w.c.kmSrcInventoryRevision_(),null);
});
test('legacy completions and unavailable properties remain unknown or changed, never current', () => {
  const w=revisionWorld();w.bootstrap();const before=w.c.kmSrcInventoryRevision_();
  w.props.KM_SOURCE_REVISION='legacy-completion';assert.notEqual(w.c.kmSrcInventoryRevision_(),before);
  w.P.getProperties=()=>{throw Error('unavailable');};assert.equal(w.c.kmSrcInventoryRevision_(),null);
});
function world(count=19) {
  const c=vm.createContext({H,plain:H.plain});
  vm.runInContext(extract(H.read('assets/tests/site-inventory-display-batches-20261214.test.cjs'),n=>['world','table'].includes(n),()=>false).map(x=>x.text).join('\n'),c);
  return c.world(count);
}
test('real backend and all client batches remain valid during repeated route saves without changing quantities', async () => {
  const w=world(98),r=revisionWorld(router,w.c);r.bootstrap();const full=w.run(),calls=[];
  const c=vm.createContext({Promise,Number,Error,window:{KM:{api:{getWorkspace(_n,p){
    const id=r.c.kmSrcRevMark_('upsertShippingAllocationDraftAtomic');calls.push(p.pagination.page);
    const e=w.run(p);assert.equal(e.success,true,JSON.stringify(e));r.c.kmSrcRevBump_(id);return e;
  }}}}});
  vm.runInContext(extract(page,n=>n==='_irReadDisplayPages_',()=>false).map(x=>x.text).join('\n'),c);
  const answer=await c._irReadDisplayPages_({scope:w.scope},{});
  assert.deepEqual(H.plain(answer.data.lines),full.data.lines);assert.equal(answer.meta.inventoryDisplayRevisionVersion,'INVENTORY_SOURCE_V1');
  assert.deepEqual(calls,Array.from({length:13},(_,i)=>i+1));assert.equal(answer.success,true);
});
test('real backend still refuses a physical-source write inside a batch', () => {
  const w=world(),r=revisionWorld(router,w.c);r.bootstrap();const original=w.c.recoWsExpandWarehouse_;let changed=false;
  w.c.recoWsExpandWarehouse_=function(...args){if(!changed){changed=true;const id=r.c.kmSrcRevMark_('adjustOverseasInventory');r.c.kmSrcRevBump_(id);}return original(...args);};
  const e=w.run({readPurpose:'SITE_INVENTORY_DISPLAY'});assert.equal(e.success,false);assert.equal(e.errors[0].code,'INVENTORY_DISPLAY_SOURCE_UNCONFIRMED');
});
test('held display uses its inventory revision; exposure and other planning readers still use global revision', () => {
  const c=vm.createContext({Date,window:{KM:{DB:{sourceWriteEpoch:()=>({planning:1,exposure:2}),probeSourceRevision:()=>{}}}},
    _irRevFresh_:true,_irRevNow_:null,_irInvRevNow_:'INV1:A'});
  vm.runInContext(extract(page,n=>['_irTaipeiDay_','_irSourceStamp_','_irSourceVerdict_','_irRevChannel_','_irStampEcho_'].includes(n),()=>false).map(x=>x.text).join('\n'),c);
  const s=c._irSourceStamp_();c._irStampEcho_(s,{inventoryDisplayRevisionVersion:'INVENTORY_SOURCE_V1',sourceRevision:'INV1:A'});
  assert.equal(c._irSourceVerdict_(s,'planning').verdict,'SAME');assert.equal(c._irSourceVerdict_(s,'exposure').verdict,'UNKNOWN');
  c._irInvRevNow_='INV1:B';assert.equal(c._irSourceVerdict_(s,'planning').verdict,'SUPERSEDED');
  c._irInvRevNow_=null;assert.equal(c._irSourceVerdict_(s,'planning').verdict,'UNKNOWN');
  const legacy={...s};delete legacy.inventoryDisplayRevisionVersion;assert.equal(c._irSourceVerdict_(legacy,'planning').verdict,'UNKNOWN');
});
test('real source probe preserves inventory evidence even when the global source has a pending route writer', async () => {
  const src=H.read('assets/js/api/operation-system-db-api.js');let answer;
  const c=vm.createContext({window:{KM:{DB:{getApiBaseUrl:()=> 'https://example.invalid'}}},Promise,Date,JSON,Object,
    isOperationDbApiConfigured:()=>true,_KM_GET_READ_ACTIONS_:{'system.sourceRevision':1},_kmNextReadRequestId_:()=> 'READ',
    _kmReadUrl_:()=> 'https://example.invalid',_kmFetchBounded_:async()=>({text:async()=>JSON.stringify(answer)}),
    _kmClassifyAnswer_:()=>({ok:true}),_kmIsUnknownActionResponse_:()=>false});
  const gapStart=src.indexOf('async function _kmGapRead_(');
  vm.runInContext(src.slice(gapStart,src.indexOf('window.KM.DB.getInventoryReplenishmentGap',gapStart)),c);
  const from=src.indexOf('window.KM.DB.probeSourceRevision = function ()');
  vm.runInContext(src.slice(from,src.indexOf('window.KM.DB.sourceWriteFamilies',from)),c);
  answer={success:false,code:'SOURCE_REVISION_PENDING',data:{source_revision:null,inventory_display_revision:'INV1:A',inventory_display_revision_version:'INVENTORY_SOURCE_V1'}};
  assert.equal(await c.window.KM.DB.probeSourceRevision(),null);
  assert.deepEqual(H.plain(await c.window.KM.DB.probeSourceRevisions()),{global:null,inventory:'INV1:A',inventoryVersion:'INVENTORY_SOURCE_V1'});
  for(const bad of [
    {...answer,code:'AUTH_REQUIRED'}, {...answer,code:'SOURCE_REVISION_UNAVAILABLE'},
    {...answer,data:{...answer.data,inventory_display_revision_version:'unknown'}}, {...answer,data:{...answer.data,inventory_display_revision:''}}
  ]){answer=bad;assert.equal((await c.window.KM.DB.probeSourceRevisions()).inventory,null);}
});
