'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync('assets/js/pages/request-order-draft.js','utf8');
function host(){
 const cells=[{value:'520',getAttribute:k=>({'data-line-id':'L','data-company':'ResTW'})[k]}];
 const card={querySelectorAll:selector=>selector==='.ro-co-input'?cells:[]};
 const window={KM:{DB:{}}}, c=vm.createContext({window,document:{getElementById:()=>card,addEventListener(){}},Promise,Error,console,
 setTimeout:fn=>fn(),clearTimeout(){}});
 const hooks='window.test={collectDraftLineEdits,_roSubmitWrite_,roLinesCache};';
 vm.runInContext(src.replace(/\}\)\(\);\s*$/,hooks+'\n})();'),c);
 window.test.roLinesCache.RO=[{requestOrderLineId:'L',approvedQty:520}];
 return {c,h:window.test,cells};
}
test('rejected unchanged resubmit does not save again; edited quantity and new company lines still save',()=>{
 const {h,cells}=host();assert.equal(h.collectDraftLineEdits('RO',true).length,0);
 assert.equal(h.collectDraftLineEdits('RO').length,1,'explicit Save remains available');
 cells[0].value='521';assert.equal(h.collectDraftLineEdits('RO',true)[0].approved_qty,521);
});
test('typed zero-write lock refusal retries under the same command, bounded to three attempts',async()=>{
 const {h}=host(),labels=[];let calls=0;
 const busy=()=>Promise.reject(Object.assign(new Error('busy'),{code:'PO_LOCK_UNAVAILABLE',zero_write:true,kmServerAnswered:true}));
 await assert.rejects(h._roSubmitWrite_(()=>{calls++;return busy();},{},{setLabel:s=>labels.push(s)},0),/busy/);
 assert.equal(calls,3);assert.equal(labels.filter(s=>s==='Waiting for lock...').length,2);
 calls=0;const result=await h._roSubmitWrite_(()=>++calls===1?busy():Promise.resolve('ACK'),{},{setLabel(){}},0);
 assert.equal(result,'ACK');assert.equal(calls,2);
});
test('unknown timeouts, untyped old errors, rollbacks and business refusals are never automatically replayed',async()=>{
 for(const fields of [{kmTimeout:true},{kmServerAnswered:true},{code:'PO_LOCK_UNAVAILABLE'},{code:'REQUEST_MUTATION_ROLLED_BACK',zero_write:true},
  {code:'REQUEST_STATUS_INVALID',zero_write:true}]){
   const {h}=host();let calls=0;
   await assert.rejects(h._roSubmitWrite_(()=>{calls++;return Promise.reject(Object.assign(new Error('refused'),fields));},{},{setLabel(){}},0));
   assert.equal(calls,1);
 }
});
