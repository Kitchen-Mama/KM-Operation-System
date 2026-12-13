'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),H=require('./po-main-core-helpers.cjs');
const {chromium}=require('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1130-87-0_26.1130.87.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright');
const names=['_roAiSupportNoticeEl_','_roAiSupportNotice_','_roShowExistingAiPlan_','_roResumeExistingAiPlan_','_roSetAiPlanResult_','_roAiPlanNum_','_roAiPlanScopeKey_','_roAiPlanResultVisibleFor_','_roAiPlanResultEl_','_roRenderAiPlanResult_','_roAiPlanSeverity_'];
const source=H.read('assets/js/pages/request-order.js'),code=H.parser().parse(source,{ecmaVersion:'latest',sourceType:'script'}).body.filter(n=>n.type==='FunctionDeclaration'&&names.includes(n.id.name)).map(n=>source.slice(n.start,n.end)).join('\n');
const out=process.env.KM_AI_RECOVERY_SCREENSHOT_DIR||path.join(H.root,'output/planning-ai-recovery-20261213');fs.mkdirSync(out,{recursive:true});
(async()=>{const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});try{for(const width of [1440,390]){
 const page=await browser.newPage({viewport:{width,height:850}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>r.abort());
 await page.setContent('<meta name="viewport" content="width=device-width,initial-scale=1">');await page.addStyleTag({path:path.join(H.root,'assets/css/components.css')});await page.addStyleTag({path:path.join(H.root,'assets/css/pages/request-order.css')});
 await page.addScriptTag({content:`var _roAiPlanBusy=false,_roAiPlanBatch_=null,_roExistingAiPlan_=null,_roAiPlanResult=null,_roAiPlanKeydownBound=false;var selected={company:'CompanyA',country:'CA',marketplace:'Amazon'};var calls=[];function _roCanonicalScope_(){return selected;}function _roAiPlanReasonLabel_(){return null;}function _roRunAiPlanJob_(s,o){calls.push({s,o});}window.confirm=()=>true;`+code});
 await page.evaluate(()=>_roSetAiPlanResult_('FAILED',{code:'AI_PLAN_RESULT_UNCONFIRMED'},selected));assert((await page.locator('#ro-ai-plan-result').innerText()).includes('不代表 0 筆'));assert((await page.locator('#ro-ai-plan-result .v').allTextContents()).every(t=>t==='待確認'));
 await page.screenshot({path:path.join(out,'unconfirmed-'+width+'.png')});
 await page.evaluate(()=>{document.querySelector('#ro-ai-plan-result').hidden=true;_roShowExistingAiPlan_({runId:'ROD-SYNTHETIC-1',scope:selected,cursor:12,total:37});});
 assert((await page.locator('#ro-ai-support-notice').innerText()).includes('12 / 37'));await page.getByRole('button',{name:'續跑既有 AI Plan'}).click();assert.deepEqual(await page.evaluate(()=>calls),[{s:{company:'CompanyA',country:'CA',marketplace:'Amazon'},o:{resumeRunId:'ROD-SYNTHETIC-1'}}]);
 const bounds=await page.locator('#ro-ai-support-notice').evaluate(e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,bottom:r.bottom,w:innerWidth,h:innerHeight};});assert(bounds.left>=0&&bounds.right<=bounds.w&&bounds.bottom<=bounds.h);
 await page.screenshot({path:path.join(out,'resume-'+width+'.png')});assert.deepEqual(errors,[]);await page.close();
}}finally{await browser.close();}console.log('AI recovery browser PASS desktop/mobile, unknown is not zero, exact resume target, no network');})().catch(e=>{console.error(e);process.exitCode=1;});
