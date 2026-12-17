'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const {test}=require('node:test');
const original=fs.readFileSync('assets/js/pages/purchase-order-overview.js','utf8');
const marker='    // Expose inline handlers.';
assert(original.includes(marker));
// Only the test's readback transport is replaced; command guards and handlers are real.
const source=original.replace(marker,"    loadAndRender=function(){window.testReads++;_poPendingRead=new Promise(function(resolve){window.endTestRead=resolve;});return _poPendingRead;};\n"+marker);
async function setup(t){
 const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
 const browser=await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE,headless:true});t.after(()=>browser.close());
 const page=await browser.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>r.abort());
 await page.setContent('<!doctype html><style>button{width:100px;height:32px}</style>'+['A','B'].map(id=>'<section id="po-card-SYN-'+id+'" data-status="draft"><button id="send-'+id+'" data-km-entity="po:SYN-'+id+'" data-km-cmd="issue" onclick="poSendPo(\'SYN-'+id+'\',this)">Send PO</button><button id="save-'+id+'" data-km-entity="po:SYN-'+id+'" data-km-cmd="edit">Save</button></section>').join(''));
 await page.evaluate(()=>{
  window.calls=[];window.testReads=0;window.alerts=[];window.confirm=()=>true;window.alert=message=>alerts.push(message);
  window.KM={DB:{updatePurchaseOrderStatus:p=>{calls.push(p);return calls.length===1?Promise.resolve({success:false,code:'PO_LOCK_UNAVAILABLE',stage:'lock',zero_write:true,retryable:true}):new Promise((resolve,reject)=>{window.endTestSave=resolve;window.failTestSave=reject;});}}};
 });
 await page.addScriptTag({content:source});return {page,errors};
}
test('same PO remains locked across bounded wait, retry and readback; another PO stays usable',async t=>{
 const {page,errors}=await setup(t),button=page.locator('#send-A'),width=await button.evaluate(b=>b.getBoundingClientRect().width);
 await button.click();await page.waitForFunction(()=>document.getElementById('send-A').textContent==='Waiting...');
 assert.equal(await button.isDisabled(),true);assert.equal(await page.locator('#save-A').isDisabled(),true);
 assert.equal(await page.locator('#send-B').isEnabled(),true);assert.equal(await button.evaluate(b=>b.getBoundingClientRect().width),width);
 await page.evaluate(()=>poSendPo('SYN-A',document.getElementById('send-A')));
 assert.equal(await page.evaluate(()=>calls.length),1);
 await page.waitForFunction(()=>calls.length===2);assert.equal(await button.isDisabled(),true);
 assert.deepEqual(await page.evaluate(()=>calls[0]),await page.evaluate(()=>calls[1]));
 await page.evaluate(()=>endTestSave({order_status:'issued'}));await page.waitForFunction(()=>testReads===1);
 assert.equal(await button.isDisabled(),true);
 await page.evaluate(()=>endTestRead(true));await page.waitForFunction(()=>!document.getElementById('send-A').disabled);
 assert.equal(await button.textContent(),'Send PO');assert.equal(await button.evaluate(b=>b.getBoundingClientRect().width),width);
 assert.deepEqual(errors,[]);
});
test('leaving the draft during the wait stops before another Send dispatch',async t=>{
 const {page,errors}=await setup(t);
 await page.locator('#send-A').click();await page.waitForFunction(()=>document.getElementById('send-A').textContent==='Waiting...');
 await page.evaluate(()=>document.getElementById('po-card-SYN-A').setAttribute('data-status','issued'));
 await page.waitForFunction(()=>!document.getElementById('send-A').disabled);
 assert.equal(await page.evaluate(()=>calls.length),1);assert.deepEqual(errors,[]);
});
