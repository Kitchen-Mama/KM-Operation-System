'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright');
const {PNG}=require('pngjs');
const root=path.resolve(__dirname,'..'),data=require('../web/data/project-roadmap.js'),{render}=require('../tools/wbr-report.cjs');
const output=path.resolve(process.env.KM_BRIEF_TEST_OUTPUT||path.join(root,'../../outputs/wbr-project-roadmap-1'));
assert.equal(data.milestones.length,7);assert.equal(data.milestones.filter(m=>m.state==='accepted').length,1);
assert.equal(data.publication.verifiedCommit,null);assert.equal(data.publication.roadmapUrl,null);
assert.equal(data.publication.status,'BRANCH_SOURCE');assert.ok(data.summary.includes('尚未完成營運同仁的實際操作驗收'));
assert.equal(data.publication.branch,'codex/local-server');assert.ok(data.publication.sourceUrl.includes('/tree/codex/local-server/'));const ids=new Set();for(const m of data.milestones){assert.ok(!ids.has(m.id));ids.add(m.id);for(const k of ['result','next','gate','target','source'])assert.ok(m[k]);assert.ok(fs.existsSync(path.resolve(root,'web',m.source)));}
const md=render(data);assert.ok(md.includes('下一個交付'));assert.ok(md.includes('卡關與處理'));assert.ok(md.includes('需要協助'));assert.ok(md.length<1200);assert.ok(!/38\/38|strict|RLS|API|PK\/FK|SQL|45\/21/.test(md));
(async()=>{fs.mkdirSync(output,{recursive:true});const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});const results=[];let network=0;
 try{for(const viewport of [{width:1440,height:1000},{width:390,height:844},{width:320,height:740}]){
 const context=await browser.newContext({viewport,serviceWorkers:'block'});await context.route(/^https?:/,route=>{network++;return route.abort();});const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(pathToFileURL(path.join(root,'web/explore.html')).href,{waitUntil:'load'});await page.waitForSelector('#universe-ready[data-ready="true"]');
 const canvas=page.locator('#universe-stage canvas'),bytes=Buffer.from(await canvas.evaluate(el=>el.toDataURL('image/png').split(',')[1]),'base64'),png=PNG.sync.read(bytes);let colored=0;for(let i=0;i<png.data.length;i+=4){if(Math.max(...png.data.subarray(i,i+3))-Math.min(...png.data.subarray(i,i+3))>30)colored++;}assert.ok(colored>25);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
 await page.screenshot({path:path.join(output,'3d-linked-'+viewport.width+'.png'),fullPage:false});await page.locator('#universe-rotate').click();const frame=Number(await page.locator('#universe-stage').getAttribute('data-frame'));await page.waitForFunction(f=>Number(document.getElementById('universe-stage').dataset.frame)>f+1,frame);const moved=Buffer.from(await canvas.evaluate(el=>el.toDataURL('image/png').split(',')[1]),'base64');assert.notDeepEqual(bytes,moved);await page.locator('#universe-rotate').click();
 await page.getByRole('link',{name:'專案進度',exact:true}).click();await page.locator('#journey-steps').waitFor();
 assert.equal(await page.locator('.journey-step').count(),4);assert.equal(await page.locator('.parallel-item').count(),2);assert.equal(await page.locator('.blocker').count(),3);assert.equal(await page.locator('#as-of').innerText(),data.asOf);
 assert.ok(await page.locator('.brand img').evaluate(el=>el.complete&&el.naturalWidth>0));
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
 for(let i=0;i<4;i++){await page.locator('.journey-step').nth(i).click();assert.equal(await page.locator('.journey-step[aria-selected=true]').count(),1);assert.equal(await page.locator('.journey-step').nth(i).getAttribute('aria-selected'),'true');assert.ok((await page.locator('#stage-detail').innerText()).includes('下一個交付'));}await page.locator('.journey-step').first().click();await page.locator('.journey-step').first().press('ArrowRight');assert.equal(await page.locator('.journey-step').nth(1).getAttribute('aria-selected'),'true');await page.locator('.journey-step').first().click();
 const downloadPromise=page.waitForEvent('download');await page.getByRole('button',{name:'下載本期摘要'}).click();const download=await downloadPromise;assert.equal(download.suggestedFilename(),'KM-WBR-'+data.asOf+'.md');const content=fs.readFileSync(await download.path(),'utf8');assert.ok(content.includes('需要協助'));assert.ok(content.includes('尚未承諾全面上線日期'));assert.ok(!/38\/38|strict|RLS|API|SQL/.test(content));assert.ok(!(await page.locator('details').getAttribute('open')));
 await page.screenshot({path:path.join(output,'roadmap-'+viewport.width+'.png'),fullPage:true});assert.deepEqual(errors,[]);results.push({viewport,visualJourney:true,keyboard:true,download:true,logo:true,linked3d:true,coloredPixels:colored,rotation:true,noOverflow:true,errors});await context.close();
 }
 }finally{await browser.close();}
 assert.equal(network,0);const report={total:results.length,passed:results.length,networkRequests:network,scope:'LOCAL_STATIC_ROADMAP_NOT_MVP_ACCEPTANCE',results};fs.writeFileSync(path.join(output,'checks.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
})().catch(e=>{console.error(e);process.exitCode=1;});
