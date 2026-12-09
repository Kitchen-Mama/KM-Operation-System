'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=process.env.PO_RELEASE_ROOT||path.resolve(__dirname,'../..');
const source=fs.readFileSync(path.join(root,'assets/js/api/operation-system-db-api.js'),'utf8');
function api(){
  const c=vm.createContext({console,URL,setTimeout,clearTimeout,AbortController,window:{KM_PRODUCTION_CONFIG_:{endpoint:'https://script.google.com/macros/s/UNIT_TEST_ONLY/exec'},KM:{}},
    document:{querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){}},fetch(){throw Error('Unexpected network');}});
  vm.runInContext(source,c);
  c._kmWriterPostWrite_=async()=>{};
  return c;
}
test('request line normalizer preserves supplier promised date and legacy KM PO number fallback',()=>{
  const c=api();assert.equal(c.normalizeRequestOrderLineRecord({supplier_expected_ready_date:'2027-01-01'}).supplierExpectedReadyDate,'2027-01-01');
  assert.equal(c.normalizePurchaseOrderRecord({km_purchase_order_no:'KM22612001'}).kmPoNo,'KM22612001');
});
test('multi-scope request read forwards explicit planning cycle without changing scope',async()=>{
  const c=api();let args;c._kmGapRead_=(...a)=>{args=a;return Promise.resolve({success:true});};
  await c.window.KM.DB.getActiveRequestOrderDraftsForScopes([{company:'KM'}],'2026-12');
  assert.equal(args[0],'requestOrderDraft.getActive');assert.equal(args[1].payload.planningCycle,'2026-12');
  assert.equal(args[1].payload.scopes[0].company,'KM');
});
for(const [method,action] of [['createRequestOrderDraft','createRequestOrderDraft'],['updateRequestOrderStatus','updateRequestOrderStatus']]) {
  test(method+' uses bounded write transport and exposes explicit zero-write refusals',async()=>{
    const c=api();let calls=0;c._kmFetchBounded_=async(url,init,kind,name)=>{
      calls++;assert.equal(kind,'write');assert.equal(name,action);assert.equal(JSON.parse(init.body).action,action);
      return {ok:true,json:async()=>({success:false,error:'Refused',code:'TEST_REFUSAL',zero_write:true})};};
    await assert.rejects(c.window.KM.DB[method]({request_order_id:'R',transition:'approve'}),e=>e.kmServerAnswered===true&&e.code==='TEST_REFUSAL'&&e.zero_write===true);
    assert.equal(calls,1);
  });
}
test('already-live async Confirm exports remain available and never auto-replay',async()=>{
  const c=api();let calls=0;c._kmFetchBounded_=async(url,init)=>{calls++;const b=JSON.parse(init.body);assert.equal(b.action,'shipment.confirm.accept');assert.equal(b.request_id,'SAME');throw Error('offline');};
  const r=await c.window.KM.DB.acceptShipmentConfirm({request_id:'SAME'});assert.equal(r.code,'OUTCOME_UNKNOWN');assert.equal(calls,1);
  assert.equal(typeof c.window.KM.DB.getShipmentConfirmJob,'function');
});
