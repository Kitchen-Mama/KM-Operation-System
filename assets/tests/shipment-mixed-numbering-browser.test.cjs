'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=process.env.SHIPMENT_NUMBERING_ROOT||path.resolve(__dirname,'../..');
const base=process.env.SHIPMENT_BASE_ROOT||root;
const {extract}=require(path.join(base,'assets/tests/ad4/extract.cjs'));
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const shipping=read('assets/js/pages/shipping-history.js');
const names=['_shSkuOrder_','_shPackingNumberingReady_','_shPackingRows_','shPackingNumberInput','_shPackingNumberPairs_','_shValidateCartons','_shClearCartonError','_shCollectExec','_shCartonLinesCp2_','_shFieldKey_','_shCardFields_','_shRenderedBaseline_','_shExecDirty','_shRememberSaved_','shSaveExecution'];
const script=extract(shipping,n=>names.includes(n),()=>false).map(p=>p.text).join('\n');
async function setup(t,width=1440){
 const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
 const browser=await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE,headless:true});t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width,height:900}}),errors=[],network=[];
 page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>{network.push(r.request().url());return r.abort();});
 await page.setContent('<!doctype html><html><head><style>body{margin:16px;font:14px Arial;color:#20323d}main{max-width:100%;overflow:auto}table{border-collapse:collapse;width:100%}td,th{padding:8px;border:1px solid #dce5e9}input{box-sizing:border-box}</style></head><body><h1>Shipment Draft</h1><main id="sh-lines-S"><table><thead><tr><th>SKU</th><th>Qty</th><th>Cartons</th><th>CBM</th><th>Gross</th><th>Net</th><th>No. Start</th><th>No. End</th></tr></thead><tbody></tbody></table></main><p id="sh-lines-err-S" role="status"></p><button id="save" onclick="shSaveExecution(\'S\')">Save</button></body></html>');
 await page.addScriptTag({content:read('assets/js/core/mixed-carton-packing.js')});
 await page.evaluate(()=>{
  const core=KM.mixedCartons;
  const packed=core.annotate(['A','B','C'].map(id=>({id,sku:'SKU-'+id,quantity:id==='C'?80:40,unitsPerCarton:40,itemKg:.2,series:'SERIES',box:{length:50,width:40,height:30,unit:'cm',grossKg:10},note:'Keep original note '+id})),[{id:'MIX-1',representativeId:'A',members:[{lineId:'A',quantity:20},{lineId:'B',quantity:40}]}]);
  window.uiLines=packed.map(l=>({shipmentId:'S',shipmentLineId:'SL-'+l.id,sku:l.sku,qty:l.quantity,cartonQty:l.ownedCartons,shipmentCartonCbm:l.cbm,grossWeight:l.grossKg,netWeight:l.netKg,note:l.note}));
  window.writes=[];window.alerts=[];window.reads=0;window.SH_SAVED_={};window.capable=true;
  window.alert=s=>alerts.push(s);
  window._shEsc=v=>String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
  window._shGetShipmentLines=()=>uiLines;window._shTok_=()=> '2026-12-16 17:00:00';window._shTokReady_=()=>true;window._shHeldDestination_=()=>false;
  window._shFindShipment_=()=>({shipmentId:'S',status:'draft'});window._shAdoptTok_=()=>{};
  window._shUpd_=async(_sid,payload)=>{
   writes.push(payload);
   if(payload.packing_carton_numbers){
    const records=core.renumber(core.uiRecords(uiLines,'shipment'),payload.packing_carton_numbers);
    uiLines=uiLines.map(l=>({...l,note:records.find(r=>r.id===l.shipmentLineId).note}));
   }
   return {success:true};
  };
  window._shReadbackOne_=async()=>{reads++;paint();};
 });
 await page.addScriptTag({content:script});
 await page.evaluate(()=>{window.paint=editable=>{document.querySelector('tbody').innerHTML=_shPackingRows_(uiLines,editable!==false,'S');};paint();});
 return {page,errors,network};
}
for(const width of [1440,1024,390,320])test('mixed No. 16 is editable and saved once at '+width,async t=>{
 const {page,errors,network}=await setup(t,width);
 const input=page.locator('[data-packing-start][data-packing-block="MIX-1"]');
 assert.equal(await input.count(),1,'One input per physical mixed carton, not per SKU');
 assert.equal(await page.locator('input[data-packing-start]').count(),3);
 const before=await page.evaluate(()=>JSON.stringify(uiLines.map(l=>[l.qty,l.cartonQty,l.shipmentCartonCbm,l.grossWeight,l.netWeight])));
 await input.fill('16');
 assert.equal(await input.locator('xpath=ancestor::tr').locator('[data-packing-end]').inputValue(),'16');
 assert.equal(await page.evaluate(()=>writes.length),0);
 const verdict=await page.evaluate(()=>_shValidateCartons('S',true));assert.equal(verdict.ok,true,JSON.stringify(verdict));
 assert((await page.evaluate(()=>_shExecDirty('S'))).includes('packing_carton_numbers'));
 const key=await input.evaluate(el=>_shFieldKey_(el));assert(key.includes('MIX-1'));
 if(process.env.SHIPMENT_NUMBERING_ARTIFACTS){fs.mkdirSync(process.env.SHIPMENT_NUMBERING_ARTIFACTS,{recursive:true});await page.screenshot({path:path.join(process.env.SHIPMENT_NUMBERING_ARTIFACTS,'mixed-number-'+width+'.png'),fullPage:true});}
 await page.locator('#save').click();await page.waitForFunction(()=>reads===1);
 const result=await page.evaluate(()=>({writes,alerts,metrics:JSON.stringify(uiLines.map(l=>[l.qty,l.cartonQty,l.shipmentCartonCbm,l.grossWeight,l.netWeight]))}));
 assert.equal(result.writes.length,1);assert.equal(result.writes[0].expected_updated_at,'2026-12-16 17:00:00');
 assert.equal(result.writes[0].lines,undefined);assert.equal(result.writes[0].packing_carton_numbers.length,3);
 assert.equal(result.metrics,before);assert.deepEqual(result.alerts,['Draft saved.']);
 assert.equal(await input.inputValue(),'16');assert.deepEqual(await page.evaluate(()=>_shExecDirty('S')),[]);
 assert.deepEqual(errors,[]);assert.deepEqual(network,[]);
});
test('invalid, overlapping, blank and unsafe mixed numbers never write',async t=>{
 const {page}=await setup(t);
 for(const value of ['0','-1','1.5','','2','9007199254740992']){
  await page.locator('[data-packing-start][data-packing-block="MIX-1"]').fill(value);
  await page.locator('#save').click();
  assert.equal(await page.evaluate(()=>writes.length),0,value);
  assert.equal(await page.evaluate(()=>_shValidateCartons('S',true).ok),false,value);
 }
 await page.locator('[data-packing-start][data-packing-block="MIX-1"]').fill('16');
 assert.equal(await page.evaluate(()=>_shValidateCartons('S',true).ok),true);
});
test('overview stays read-only; old or missing production capability cannot unlock numbering',async t=>{
 const {page}=await setup(t);
 await page.evaluate(()=>paint(false));assert.equal(await page.locator('input').count(),0);
 await page.evaluate(()=>{window.KM_PRODUCTION_CONFIG_={};window.KM_PRODUCTION_GUARD_={canEditMixedCartonNumbers:()=>false};paint();});
 assert.equal(await page.locator('input').count(),0);
 await page.evaluate(()=>{window.KM_PRODUCTION_GUARD_.canEditMixedCartonNumbers=()=>true;paint();});assert.equal(await page.locator('input').count(),6);
 await page.evaluate(()=>{window.KM_PRODUCTION_GUARD_.canEditMixedCartonNumbers=()=>false;});
 await page.locator('[data-packing-start][data-packing-block="MIX-1"]').fill('16');await page.locator('#save').click();
 assert.equal(await page.evaluate(()=>writes.length),0);
});
test('unchanged numbering sends no numbering payload and the source identity is part of dirty recovery',async t=>{
 const {page}=await setup(t);
 const result=await page.evaluate(()=>{
  const input=document.querySelector('[data-packing-start][data-packing-block="MIX-1"]'),first=_shFieldKey_(input);
  input.dataset.packingSource='changed-group';
  return {payload:_shCollectExec('S'),first,changed:_shFieldKey_(input)};
 });
 assert.equal(result.payload.packing_carton_numbers,undefined);assert.notEqual(result.first,result.changed);
});

for(const width of [1440,390])test('editing End shifts Start and persists the same physical box count at '+width,async t=>{
 const {page,errors,network}=await setup(t,width);
 // Resolve the two-carton standard block by its count rather than an implementation-owned id.
 const standard=page.locator('input[data-packing-end][data-packing-cartons="2"]');
 await standard.fill('20');
 const row=standard.locator('xpath=ancestor::tr');
 assert.equal(await row.locator('[data-packing-start]').inputValue(),'19');
 const keys=await row.locator('input').evaluateAll(nodes=>nodes.map(n=>_shFieldKey_(n)));
 assert.equal(new Set(keys).size,2,'Start and End have distinct repaint recovery keys');
 assert.equal(await page.evaluate(()=>_shValidateCartons('S',true).ok),true);
 assert.deepEqual(await page.evaluate(()=>_shExecDirty('S')),['packing_carton_numbers']);
 await page.locator('#save').click();await page.waitForFunction(()=>reads===1);
 const pairs=await page.evaluate(()=>writes[0].packing_carton_numbers);
 assert(pairs.some(p=>p.start===19&&p.end===20));
 assert.equal(await standard.inputValue(),'20');
 assert.deepEqual(errors,[]);assert.deepEqual(network,[]);
});

test('mixed End moves the shared box and invalid End cannot write',async t=>{
 const {page}=await setup(t);
 const end=page.locator('[data-packing-end][data-packing-block="MIX-1"]');
 for(const value of ['0','-1','1.5','','2','9007199254740992']){
  await end.fill(value);await page.locator('#save').click();
  assert.equal(await page.evaluate(()=>writes.length),0,value);
 }
 await end.fill('16');
 assert.equal(await page.locator('[data-packing-start][data-packing-block="MIX-1"]').inputValue(),'16');
 await page.locator('#save').click();await page.waitForFunction(()=>reads===1);
 assert.equal(await end.inputValue(),'16');
});

test('Save validates both actual input bounds instead of reconstructing End silently',async t=>{
 const {page}=await setup(t);
 await page.locator('[data-packing-start][data-packing-block="MIX-1"]').fill('16');
 await page.locator('[data-packing-end][data-packing-block="MIX-1"]').evaluate(el=>{el.value='17';});
 await page.locator('#save').click();
 assert.equal(await page.evaluate(()=>writes.length),0);
});
test('ambiguous packing writes remain line writes for the existing unknown-outcome hold',()=>{
 assert.match(shipping,/lines:\s*!!\(payload && \(payload\.lines \|\| payload\.packing_carton_numbers\)\)/);
 assert.match(shipping,/rows=_shPackingRows_\(planLines,fieldsEditable,sid\)/);
});
