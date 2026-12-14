'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),H=require('./po-main-core-helpers.cjs');
const {chromium}=require('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1130-87-0_26.1130.87.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright');
const names=['_roAiSupportNoticeEl_','_roAiSupportNotice_','_roShowExistingAiPlan_','_roResumeExistingAiPlan_','_roSetAiPlanResult_','_roAiPlanNum_','_roAiPlanScopeKey_','_roAiPlanResultVisibleFor_','_roAiPlanResultEl_','_roRenderAiPlanResult_','_roAiPlanSeverity_'];
const source=H.read('assets/js/pages/request-order.js'),code=H.parser().parse(source,{ecmaVersion:'latest',sourceType:'script'}).body.filter(n=>n.type==='FunctionDeclaration'&&names.includes(n.id.name)).map(n=>source.slice(n.start,n.end)).join('\n');
const out=process.env.KM_AI_RESULT_SPLIT_SCREENSHOT_DIR||path.join(H.root,'output/ai-plan-zero-refresh-20261213/browser');fs.mkdirSync(out,{recursive:true});
(async()=>{const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});try{for(const width of [1440,390]){
 const page=await browser.newPage({viewport:{width,height:850}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>r.abort());
 await page.setContent('<meta name="viewport" content="width=device-width,initial-scale=1">');await page.addStyleTag({path:path.join(H.root,'assets/css/components.css')});await page.addStyleTag({path:path.join(H.root,'assets/css/pages/request-order.css')});
 await page.addScriptTag({content:`var _roAiPlanBusy=false,_roAiPlanBatch_=null,_roExistingAiPlan_=null,_roAiPlanResult=null,_roAiPlanKeydownBound=false;var selected={company:'CO-A',country:'CA',marketplace:'MKT-1'};var calls=[];function _roCanonicalScope_(){return selected;}function _roAiPlanReasonLabel_(){return null;}function _roRunAiPlanJob_(s,o){calls.push({s,o});}window.confirm=()=>true;`+code});
 // Case 1: NO_ACTION only -> counted under 不需新增訂單, Not ready = 0, primary is the no-order message, not "not ready".
 await page.evaluate(()=>_roSetAiPlanResult_('DONE',{done:45,total:45,counts:{created:0,reused:0,regenerated:15,needsConfirmation:0,blockedConflict:0,notReady:30,committedUnverified:0,failed:0},reasonCounts:{NO_ACTION:30}},selected));
 let t=await page.locator('#ro-ai-plan-result').innerText();
 assert(t.includes('30 個 SKU 不需新增訂單'),t);assert(!t.includes('were not ready'),t);
 let kv=await page.locator('#ro-ai-plan-result .ro-ai-plan-result__grid span').allTextContents();
 const val=(k)=>kv[kv.indexOf(k)+1];assert.equal(val('Not ready'),'0');assert.equal(val('不需新增訂單'),'30');
 await page.screenshot({path:path.join(out,'no-action-'+width+'.png')});
 // Case 2: a genuine not-ready row stays a not-ready message even when NO_ACTION rows exist.
 await page.evaluate(()=>_roSetAiPlanResult_('DONE',{done:45,total:45,counts:{created:0,reused:0,regenerated:13,needsConfirmation:0,blockedConflict:0,notReady:32,committedUnverified:0,failed:0},reasonCounts:{NO_ACTION:30,GAP_NOT_READY:2}},selected));
 t=await page.locator('#ro-ai-plan-result').innerText();kv=await page.locator('#ro-ai-plan-result .ro-ai-plan-result__grid span').allTextContents();
 assert(t.includes('2 SKU(s) were not ready'),t);assert.equal(val('Not ready'),'2');assert.equal(val('不需新增訂單'),'30');
 // EU: non-purchasing reallocation is separate from both NO_ACTION and genuine Not ready.
 await page.evaluate(()=>_roSetAiPlanResult_('DONE',{done:39,total:39,counts:{created:8,reused:0,regenerated:0,needsConfirmation:0,blockedConflict:0,notReady:31,committedUnverified:0,failed:0},reasonCounts:{NO_ACTION:30,REALLOCATE:1}},selected));
 t=await page.locator('#ro-ai-plan-result').innerText();kv=await page.locator('#ro-ai-plan-result .ro-ai-plan-result__grid span').allTextContents();
 assert.equal(val('Not ready'),'0');assert.equal(val('不需新增訂單'),'30');assert.equal(val('僅需庫存調撥'),'1');
 assert(t.includes('本次未建立調撥單'),t);assert(!t.includes('were not ready'),t);
 await page.screenshot({path:path.join(out,'reallocate-'+width+'.png')});
 // Case 3: unknown counts are never shown as 0 in either row.
 await page.evaluate(()=>_roSetAiPlanResult_('FAILED',{code:'AI_PLAN_CONTINUE_UNCONFIRMED'},selected));
 kv=await page.locator('#ro-ai-plan-result .ro-ai-plan-result__grid span').allTextContents();assert.equal(val('Not ready'),'待確認');assert.equal(val('不需新增訂單'),'待確認');
 // Case 4: unconfirmed continue -> resume hint for the exact run, at the confirmed cursor, no overlap with the result panel's viewport.
 await page.evaluate(()=>_roShowExistingAiPlan_({runId:'RUN-SYN-2',scope:selected,cursor:25,total:45}));
 assert((await page.locator('#ro-ai-support-notice').innerText()).includes('25 / 45'));
 assert.equal(await page.locator('#ro-ai-support-notice button[data-ai-plan-hint-run]').getAttribute('data-ai-plan-hint-run'),'RUN-SYN-2');
 const b=await page.locator('#ro-ai-support-notice').evaluate(e=>{const r=e.getBoundingClientRect();return {l:r.left,r:r.right,w:innerWidth};});assert(b.l>=0&&b.r<=b.w+1,JSON.stringify(b));
 const p=await page.locator('#ro-ai-plan-result').evaluate(e=>{const r=e.getBoundingClientRect();return {l:r.left,r:r.right,w:innerWidth};});assert(p.l>=0&&p.r<=p.w+1,JSON.stringify(p));
 await page.screenshot({path:path.join(out,'unconfirmed-resume-'+width+'.png')});assert.deepEqual(errors,[]);await page.close();
}}finally{await browser.close();}console.log('AI Plan result split browser PASS 1440/390: NO_ACTION apart from Not ready, unknown not 0, exact resume run, no network');})().catch(e=>{console.error(e);process.exitCode=1;});
