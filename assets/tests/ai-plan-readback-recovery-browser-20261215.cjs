'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),H=require('./po-main-core-helpers.cjs');
const {extract}=require('./fixtures/po-main-frontend-extract.cjs');
const {chromium}=require('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1130-87-0_26.1130.87.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright');
const out=process.env.KM_TEST_OUTPUT;if(!out)throw Error('Set KM_TEST_OUTPUT to a private output directory');fs.mkdirSync(out,{recursive:true});
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try{for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>r.abort());
  await page.setContent('<meta name="viewport" content="width=device-width,initial-scale=1"><h2>Order Planning</h2><input id="manual" value="17" aria-label="Manual quantity">');
  for(const p of ['base.css','components.css','pages/request-order.css'])await page.addStyleTag({content:H.read('assets/css/'+p)});
  const names=['_roAiSupportNoticeEl_','_roAiSupportNotice_','_roClearAiSupportNotice_','_roAiPlanFailMsg_'];
  await page.addScriptTag({content:extract(H.read('assets/js/pages/request-order.js'),n=>names.includes(n),()=>false).map(x=>x.text).join('\n')});
  await page.evaluate(()=>_roAiSupportNotice_('warn','All AI Plan 已停止','已確認 1 個站點；Demo / CA / Marketplace：DRAFT_READBACK_SUPERSEDED。'+_roAiPlanFailMsg_('DRAFT_READBACK_SUPERSEDED')+' 後續站點未執行；未執行 Send。'));
  const notice=page.locator('#ro-ai-support-notice');assert(await notice.isVisible());assert.match(await notice.innerText(),/草稿保留/);assert.match(await notice.innerText(),/未重送 AI Plan/);
  const fit=await notice.evaluate(e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,overflow:e.scrollWidth>e.clientWidth};});
  assert(fit.left>=0&&fit.right<=width&&fit.top>=0&&fit.bottom<=900&&!fit.overflow);assert.equal(await page.locator('#manual').inputValue(),'17');
  await page.screenshot({path:path.join(out,'readback-notice-'+width+'.png')});await notice.getByRole('button',{name:'Close',exact:true}).click();assert(!(await notice.isVisible()));assert.deepEqual(errors,[]);await page.close();
 }}finally{await browser.close();}
 console.log('READBACK_RECOVERY_BROWSER_PASS: desktop/mobile notice fits, clear stop reason, dismissible, editable value unchanged; all network blocked.');
})().catch(e=>{console.error(e);process.exitCode=1;});
