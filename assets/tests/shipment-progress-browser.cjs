'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const runtime=process.env.KM_NODE_MODULES||'C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1130-87-0_26.1130.87.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules';
const {chromium}=require(require.resolve('playwright',{paths:[runtime]}));
const out=path.resolve('output/shipment-progress-20261210');fs.mkdirSync(out,{recursive:true});
const read=p=>fs.readFileSync(p,'utf8');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});let checks=0;
 const check=(v,label)=>{assert(v,label);checks++;};
 try {for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[],requests=[];
  page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>{requests.push(r.request().url());return r.abort();});
  await page.setContent('<main style="padding:12px;font-family:Arial"><section id="shippinghistory-section" class="active"><div id="cards"></div></section><section id="automation-schedule-section"><div id="auto-sched-cards"></div><div id="auto-sched-warnings"></div></section></main>');
  for(const f of ['assets/css/base.css','assets/css/pages/shipping-history.css','assets/css/responsive-foundation.css','assets/css/pages/automation-schedule.css'])await page.addStyleTag({content:read(f)});
  await page.evaluate(()=>{
   const saved=new Map();Object.defineProperty(window,'localStorage',{value:{getItem:k=>saved.get(k)||null,setItem:(k,v)=>saved.set(k,v),removeItem:k=>saved.delete(k)}});
   window.events=[];window.statusReply={success:true,found:true,job:{job_id:'SCJ-TEST',queue_state:'RUNNING',stage:'DOCUMENTS',dispatch_outcome:'DISPATCHED',accepted_at:'2026-12-10 09:15:27',updated_at:'2026-12-10 09:21:05',documents:[{status:'READY'},{status:'DEFERRED'}]}};
   window.KM={DB:{envId:()=> 'TEST',getShipmentRateCardOptions:()=>{events.push('quote');return Promise.resolve({success:true});},
    getShipmentConfirmJob:async()=>{events.push('status');return statusReply;},retryDocumentGeneration:()=>{events.push('retry');return Promise.resolve({success:false,outcome_unknown:true});},
    getAutomationSchedule:async()=>({success:true,data:{jobs:[{key:'shipmentConfirmScan',implemented:true,available:true,frequency:'DAILY',enabled:true,status:'ENABLED',hour:19,minute:0,triggerActive:true,triggerCount:1}]}}),
    getShipmentConfirmScanStatus:async()=>{events.push('scan-status');return {success:true,last_run:{started_at:'2026-12-09 19:07:41',finished_at:'2026-12-09 19:12:48',scanned:2,accepted:0,skipped:2,failed:0,items:[{shipment_id:'SHIP-A',outcome:'SKIPPED',code:'INPUT_NOT_READY'}]},jobs_of_last_run:{completed:0,running:0,failed:0}};}
   }};
  });
  await page.addScriptTag({content:read('assets/js/pages/shipping-history.js')});
  await page.evaluate(()=>{
   window._shGetWarehouses=()=>[];window._shTok_=()=> 'R1';
   window.ship={shipmentId:'SHIP-A',externalShipmentId:'FBA-TEST',company:'KM',country:'US',marketplace:'Amazon',status:'shipped',documentGenerationStatus:'READY',documents:[{document_id:'DOC',status:'READY',document_type:'SHIPMENT_DETAIL',file_name:'Shipment Detail',file_url:'https://example.invalid/doc'}]};
   document.getElementById('cards').innerHTML=_shRenderDbCard(ship,[],'overview');document.querySelector('.history-card-details').style.display='block';
   _shLiveShowProgress_('SHIP-A',statusReply.job,_shLiveStageText_(statusReply.job));
  });
  check(await page.getByText('Shipment confirmed. Preparing documents (1/2 ready).',{exact:true}).isVisible(),'document phase visible');
  check(await page.locator('.sh-doc-panel').getByRole('button',{name:'Check Status',exact:true}).isVisible(),'canonical document panel offers read-only refresh');
  check(await page.locator('[onclick^="shGenerateShipmentDoc"]').count()===0,'legacy Generate controls not shown alongside canonical READY outputs');
  check(!(await page.evaluate(()=>events)).includes('quote'),'Overview rendering causes no per-card quote API burst');
  await page.evaluate(()=>Promise.all([_shLiveCheck_('SHIP-A'),_shLiveCheck_('SHIP-A')]));
  check((await page.evaluate(()=>events.filter(x=>x==='status').length))===1,'concurrent checks are one read');
  check(await page.getByRole('button',{name:'Check Status',exact:true}).last().isEnabled(),'status button always releases');
  await page.screenshot({path:path.join(out,'progress-'+width+'.png'),fullPage:true});
  check(await page.locator('.sh-live-progress').evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&Array.from(el.querySelectorAll('button')).every(b=>b.getBoundingClientRect().right<=r.right+1);}), 'progress panel and controls fit viewport');
  await page.evaluate(async()=>{
   shRegisterDocumentRefresh('shipment',async()=>{events.push('document-read');});
   const b=document.createElement('button');b.id='retry';document.body.appendChild(b);
   await Promise.all([shRetryDocument('shipment','SHIP-A',b),shRetryDocument('shipment','SHIP-A',b)]);
   await shRetryDocument('shipment','SHIP-A',b);
  });
  check((await page.evaluate(()=>events.filter(x=>x==='retry').length))===1,'unknown generation outcome never replays');
  check((await page.evaluate(()=>events.filter(x=>x==='document-read').length))===1,'subsequent retry click only reads status');
  await page.addScriptTag({content:read('assets/js/pages/automation-schedule.js')});await page.evaluate(()=>initAutomationSchedulePage());
  await page.getByText('SHIP-A: SKIPPED INPUT_NOT_READY',{exact:true}).waitFor({state:'attached'});
  check(await page.getByText('Scheduled jobs: Completed 0 | Pending 0 | Failed 0',{exact:true}).isVisible(),'manual success is not displayed as automation business success');
  await page.screenshot({path:path.join(out,'automation-'+width+'.png'),fullPage:true});
  assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);await page.close();
 }
 console.log('PASS shipment progress: '+checks+' desktop/mobile checks, zero network/business writes');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
