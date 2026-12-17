'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {test}=require('node:test');
const {parts,read}=require('./helpers/write-command-flight-world.cjs');
const source=read('assets/js/pages/fc-summary.js').replace(/^async function (saveEventUpdate|_evtCanonicalCreate_)/gm,'function $1');
const script=parts(source,['_evtCanonicalCreate_','saveEventUpdate'],['_evtCanonicalPending_']).replace(/^function (saveEventUpdate|_evtCanonicalCreate_)/gm,'async function $1');
for(const width of [1440,390])test('real FC Save entry recovers only after explicit confirmation at '+width,async t=>{
 const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
 const browser=await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE,headless:true});t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width,height:844}}),errors=[],network=[];
 page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>{network.push(r.request().url());return r.abort();});
 await page.setContent('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:14px Arial;margin:20px;color:#252c35}form{max-width:560px}input,button{box-sizing:border-box;max-width:100%;min-height:32px}button{background:#344358;color:white;border:0;padding:6px 12px;border-radius:4px}</style><form onsubmit="return false"><h2>Boxing Day · AU</h2><label>SKU B Forecast Qty <input id="qty" type="number" value="999"></label><p><button id="fc-event-builder-save-btn" type="button" onclick="saveEventUpdate()">Check Save Status</button></p></form>');
 await page.evaluate(()=>{
  const pending={request_id:'SYNTHETIC-CB-REQUEST',scope:{marketplace_id:'SITE',company:'KM',country:'AU',marketplace:'Amazon',campaign_name:'Boxing Day',append_campaign_id:'EVENT'},lines:[{marketplace_sku_id:'MB',sku:'B',regular_price:100,price_units:'AUD',promo_price:80,fc_qty:15}]};
  const key='km.fc.event.pending.v1:FIXTURE',store={[key]:JSON.stringify(pending)};
  Object.defineProperty(window,'sessionStorage',{value:{getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=v;},removeItem:k=>{delete store[k];}}});
  window.saves=[];window.checks=0;window.formClosedCounter=0;window.committed=false;
  window.demoOn=false;window.FC_WRITE_={UNKNOWN:'UNKNOWN',REFUSAL:'REFUSAL',SUCCESS:'SUCCESS'};window.FC_SLICE_={EVENTS:'EVENTS'};
  window._evtSelectedSite=()=>{throw Error('A held request must not validate newer form edits');};
  window._fcWriteBegin_=()=>true;window._fcWriteEnd_=()=>{};window._fcAfterWriteScoped_=(_slice,done)=>done();window.closeFcModal=()=>{formClosedCounter++;};
  window.KM={campaignBuilderCore:{VERSION:'CAMPAIGN_BUILDER_V1'},DB:{envId:()=> 'FIXTURE',
   getCampaignBuilderStatus:async()=>{checks++;return {success:false,code:'IMPORT_BATCH_NOT_FOUND',error:{code:'IMPORT_BATCH_NOT_FOUND',message:'no batch'}};},
   saveCampaignBundle:async p=>{saves.push(p);committed=true;return {success:true,data:{readback_verified:true,campaign_id:'EVENT',sku_count:2,fc_count:2}};},
   getCampaignBuilder:async()=>({success:true,data:{campaigns:[{campaign_id:'EVENT'}],campaignSkuLines:[{campaign_id:'EVENT',campaign_sku_line_id:'LA',marketplace_sku_id:'MA',sku:'A'},{campaign_id:'EVENT',campaign_sku_line_id:'LB',marketplace_sku_id:'MB',sku:'B'}],fcSpecialEvents:[{campaign_id:'EVENT',campaign_sku_line_id:'LA',fc_qty:3},{campaign_id:'EVENT',campaign_sku_line_id:'LB',fc_qty:15}]}})}};
 });
 await page.addScriptTag({content:script});
 let accept=false,confirmations=0;
 page.on('dialog',async dialog=>{if(dialog.type()==='confirm'){confirmations++;assert.match(dialog.message(),/B: 15/);if(!accept){await dialog.dismiss();return;}}await dialog.accept();});
 const button=page.locator('#fc-event-builder-save-btn');
 await button.click();await page.waitForFunction(()=>document.querySelector('button').textContent==='Retry Previous Save');
 assert.equal(await page.evaluate(()=>saves.length),0);
 await button.click();assert.equal(await page.evaluate(()=>saves.length),0);assert.equal(confirmations,1);
 if(process.env.CAMPAIGN_RECOVERY_ARTIFACTS){fs.mkdirSync(process.env.CAMPAIGN_RECOVERY_ARTIFACTS,{recursive:true});await page.screenshot({path:path.join(process.env.CAMPAIGN_RECOVERY_ARTIFACTS,'receipt-recovery-'+width+'.png'),fullPage:true});}
 accept=true;await button.click();await page.waitForFunction(()=>document.querySelector('button').textContent==='Save');
 assert.equal(await page.evaluate(()=>saves.length),1);assert.equal(await page.evaluate(()=>checks),3);
 assert.equal(await page.evaluate(()=>saves[0].request_id),'SYNTHETIC-CB-REQUEST');
 assert.equal(await page.evaluate(()=>saves[0].lines[0].fc_qty),15);assert.equal(await page.locator('#qty').inputValue(),'999');
 assert.equal(await page.evaluate(()=>formClosedCounter),0);assert.equal(await button.isEnabled(),true);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 assert.deepEqual(errors,[]);assert.deepEqual(network,[]);
});
