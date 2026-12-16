'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=process.env.PO_RELEASE_ROOT||path.resolve(__dirname,'../..');
const base=process.env.BASE_MAIN_ROOT||root;
const api=fs.readFileSync(path.join(root,'assets/js/api/operation-system-db-api.js'),'utf8');
const page=fs.readFileSync(path.join(root,'assets/js/pages/request-order-draft.js'),'utf8');
const {extract}=require(path.join(base,'assets/tests/fixtures/po-main-frontend-extract.cjs'));
const statement=extract(api.replace('window.KM.DB.cancelRequestOrderTier =','var cancelApi ='),()=>false,n=>n==='cancelApi')[0].text;
function apiHost(answer){
 const calls=[],window={KM:{DB:{}}};let reconciles=0;
 const c=vm.createContext({window,console,isOperationDbApiConfigured:()=>true,OP_DB_API_BASE_URL:'synthetic://endpoint',
  _kmFetchBounded_:async(url,opts,kind,action)=>{calls.push({url,opts,kind,action});if(answer instanceof Error)throw answer;return {ok:true,json:async()=>answer};},
  _kmWriterPostWrite_:async()=>{reconciles++;},fetch:()=>{throw Error('Unbounded fetch is forbidden');}});
 vm.runInContext(statement,c);return {call:p=>c.cancelApi(p),calls,get reconciles(){return reconciles;}};
}
test('cancel API preserves typed server lock proof and uses bounded write transport',async()=>{
 const h=apiHost({success:false,code:'PO_LOCK_UNAVAILABLE',stage:'lock',zero_write:true,error:'Could not acquire lock; please retry.'});
 await assert.rejects(h.call({request_order_line_ids:['L']}),e=>e.code==='PO_LOCK_UNAVAILABLE'&&e.stage==='lock'&&e.zero_write===true&&e.kmServerAnswered===true);
 assert.equal(h.calls.length,1);assert.equal(h.calls[0].kind,'write');assert.equal(h.calls[0].action,'cancelRequestOrderTier');assert.equal(h.reconciles,0);
 assert.deepEqual(JSON.parse(h.calls[0].opts.body),{action:'cancelRequestOrderTier',request_order_line_ids:['L']});
});
test('an old prose-only lock refusal is not promoted to zero-write proof',async()=>{
 const h=apiHost({success:false,error:'Could not acquire lock; please retry.'});
 await assert.rejects(h.call({}),e=>e.kmServerAnswered===true&&e.zero_write===false&&!e.code&&!e.stage);
});
test('transport failure remains unknown and successful response keeps the existing post-write seam',async()=>{
 const error=new TypeError('Failed to fetch'),h=apiHost(error);
 await assert.rejects(h.call({}),e=>e===error&&!e.kmServerAnswered&&!e.zero_write);assert.equal(h.reconciles,0);
 const result={cancelled_lines:2,skipped:0},ok=apiHost({success:true,data:result});assert.deepEqual(await ok.call({}),result);assert.equal(ok.reconciles,1);
});
function retryHost(writer){
 const window={KM:{DB:{cancelRequestOrderTier:writer}}},delays=[];
 const src=page.replace(/\}\)\(\);\s*$/,'window.__retry=cancelSkuWrite;})();');
 vm.runInNewContext(src,{window,document:{addEventListener(){},getElementById:()=>null},console,setTimeout(fn,ms){delays.push(ms);fn();}});
 return {call:p=>window.__retry('R',p,0),delays};
}
const busy=()=>Object.assign(new Error('busy'),{code:'PO_LOCK_UNAVAILABLE',stage:'lock',zero_write:true,kmServerAnswered:true});
test('exact server pre-lock refusal retries once with the identical selected lines',async()=>{
 const sent=[];const h=retryHost(async p=>{sent.push(p);if(sent.length===1)throw busy();return {cancelled_lines:1};});
 const payload={request_order_line_ids:['L2','L1'],actor:'synthetic'};assert.deepEqual(await h.call(payload),{cancelled_lines:1});
 assert.equal(sent.length,2);assert.equal(sent[0],payload);assert.equal(sent[1],payload);assert.deepEqual(h.delays,[1000]);
});
test('persistent lock contention is bounded at two physical write attempts',async()=>{
 let calls=0;const h=retryHost(async()=>{calls++;throw busy();});await assert.rejects(h.call({}),e=>e.code==='PO_LOCK_UNAVAILABLE');assert.equal(calls,2);assert.deepEqual(h.delays,[1000]);
});
for(const missing of ['code','stage','zero_write','kmServerAnswered'])test('missing '+missing+' proof never triggers an automatic retry',async()=>{
 const e=busy();delete e[missing];let calls=0;const h=retryHost(async()=>{calls++;throw e;});await assert.rejects(h.call({}));assert.equal(calls,1);assert.deepEqual(h.delays,[]);
});
test('other zero-write refusals and timeouts do not replay cancellation',async()=>{
 for(const e of [Object.assign(busy(),{code:'REQUEST_MUTATION_PRECHECK_FAILED'}),Object.assign(new Error('timeout'),{kmTimeout:true}),new TypeError('Failed to fetch')]){
  let calls=0;const h=retryHost(async()=>{calls++;throw e;});await assert.rejects(h.call({}));assert.equal(calls,1);assert.deepEqual(h.delays,[]);
 }
});

test('published procurement lock refusal occurs before the mutation callback and carries structured zero-write proof',()=>{
 const gs=fs.readFileSync(path.join(base,'assets/specs/active/apps-script/13_procurement_handlers.gs'),'utf8');
 const code=extract(gs,n=>['procTakeLock_','procLocked_'].includes(n),n=>n==='PROC_LOCK_BUSY_').map(x=>x.text).join('\n');
 let work=0;const waits=[];
 const c=vm.createContext({LockService:{getScriptLock:()=>({tryLock:ms=>{waits.push(ms);return false;}})},jsonResponse_:x=>x});
 vm.runInContext(code,c);const r=c.procLocked_(()=>{work++;});
 assert.equal(work,0);assert.deepEqual(waits,[30000]);assert.equal(r.code,'PO_LOCK_UNAVAILABLE');assert.equal(r.stage,'lock');assert.equal(r.zero_write,true);
});
