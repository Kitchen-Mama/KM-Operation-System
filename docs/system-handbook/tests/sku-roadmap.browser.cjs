'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright'),C=require('../web/data/tasks.js'),M=require('../web/task-model.js');
const url=pathToFileURL(path.resolve(__dirname,'../web/tasks.html')).href,out=process.env.TASK_ARTIFACTS;
if(!out)throw Error('TASK_ARTIFACTS required');fs.mkdirSync(out,{recursive:true});
const noOverflow=page=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);
async function run(width,query,fn,seed){
  const browser=await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE,headless:true}),context=await browser.newContext({viewport:{width,height:1000}}),page=await context.newPage(),errors=[],requests=[];
  page.on('pageerror',e=>errors.push(e.message));await page.route(/^https?:/,r=>{requests.push(r.request().url());return r.abort();});
  if(seed)await page.addInitScript(({raw,key})=>{if(localStorage.getItem(key)===null)localStorage.setItem(key,raw);},{raw:seed,key:M.KEY});
  try{await page.goto(url+query);await page.locator('.roadmap-stage').first().waitFor();await fn(page);assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);assert(await noOverflow(page));}
  finally{await browser.close();}
}
for(const width of [1440,390,320])test('full eight-stage roadmap and scoped navigation at '+width,()=>run(width,'',async page=>{
  assert.equal(await page.locator('.roadmap-stage').count(),8);assert.equal(await page.locator('.roadmap-stage[data-kind=future]').count(),3);
  assert.equal(await page.locator('#show-backlog').isChecked(),false);assert.equal(await page.locator('#chapters .chapter:not(.queue)').count(),4);
  await page.screenshot({path:path.join(out,'sku-roadmap-'+width+'.png'),fullPage:true});
  await page.locator('[data-stage=R1]').click();assert.equal(await page.locator('.task-row').count(),3);
  assert.match(await page.locator('#overview-scope').innerText(),/R1/);assert.equal(await page.locator('#overview-subitems').innerText(),'0 / 3');assert.equal(await page.locator('#overview-items').innerText(),'0 / 1');
  for(const id of ['owner-count','claude-count','codex-count'])assert.equal(await page.locator('#'+id).innerText(),'1');assert.equal(await page.locator('#ace-count').innerText(),'0');
  assert.equal(await page.locator('#chapters .chapter').count(),1);assert.match(await page.locator('#chapters .chapter').innerText(),/0 \/ 3/);
  await page.screenshot({path:path.join(out,'sku-scope-r1-'+width+'.png'),fullPage:true});
  for(const id of ['SKU-COLUMNS','SKU-COLUMNS-REVIEW','SKU-COLUMNS-OWNER'])assert(await page.locator('button[data-task='+id+']').isVisible());
  await page.locator('button[data-task=SKU-COLUMNS]').click();assert.match(await page.locator('.responsibility').innerText(),/執行Owner（唯一）\s*Claude/);
  assert.match(await page.locator('.responsibility').innerText(),/不刪Live欄/);
  await page.locator('[data-stage=R2]').click();assert.equal(await page.locator('#overview-subitems').innerText(),'0 / 6');assert.equal(await page.locator('#overview-items').innerText(),'0 / 3');
  assert.equal(await page.locator('#codex-count').innerText(),'2');assert.equal(await page.locator('#today-count').innerText(),'2');
  await page.locator('#today-filter').click();assert.match(await page.locator('#overview-scope').innerText(),/R2/);assert.equal(await page.locator('.task-row').count(),2);
  await page.locator('[data-stage=R5]').click();assert.match(await page.locator('#roadmap-detail').innerText(),/SKU驗收後另定範圍/);assert(await page.locator('[data-task=P2-SHIP-CLIENT-CONTRACT]').isVisible());
  assert.equal(await page.locator('[data-stage=R5]').getAttribute('data-status'),'future');
  await page.locator('#roadmap-reset').click();assert.equal(await page.locator('.item-group.queue:not([data-item=I-PERMISSION])').count(),0);
  assert.equal(await page.locator('#overview-scope').innerText(),'全工作區');assert.match(await page.locator('#overview-subitems').innerText(),/\/ 80$/);
  await page.locator('#show-backlog').check();assert((await page.locator('.item-group.queue').count())>0);
  await page.locator('#search').fill('FOLLOWUP-EVENT-DATE');assert.equal(await page.locator('.task-row').count(),1);
  await page.locator('button[data-task=FOLLOWUP-EVENT-DATE]').click();assert.match(await page.locator('#task-detail').innerText(),/Normal Event尚未修好/);
}));
test('retired sync task remains readable but cannot be completed as a new requirement',()=>run(390,'?task=ONE-C-04',async page=>{
  assert.match(await page.locator('#task-detail .status-tag').innerText(),/前置參考/);
  assert.match(await page.locator('.responsibility').innerText(),/不再要求Sandbox GS全面等同Live/);
  assert.equal(await page.locator('#task-detail .step input:not(:disabled)').count(),0);
  assert.equal(await page.locator('#task-detail .detail-finish:not(:disabled)').count(),0);
}));
test('v27 migration retains notes, checks and backups, without approving a new gate',async()=>{
  const old=M.initial(C);old.catalogVersion='one-tasks-20261222-v27-items';old.tasks=old.tasks.filter(t=>!t.id.startsWith('SKU-')&&!t.id.startsWith('FOLLOWUP-'));
  old.notes.push({id:'SKU-KEEP',taskId:'ONE-C-20',author:'我',text:'原工作簿驗收筆記',createdAt:'2026-12-22'});
  old.audit.push({at:'2026-12-22',actor:'local-user',action:'勾選檢核',taskId:'ONE-C-20'});old.tasks.find(t=>t.id==='ONE-C-20').steps[0].done=true;
  const raw=JSON.stringify(old);
  await run(390,'',async page=>{
    const read=()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)),M.KEY),a=await read();assert.equal(a.catalogVersion,C.version);assert.equal(a.tasks.length,80);assert.deepEqual(a.notes,old.notes);
    assert(a.tasks.find(t=>t.id==='ONE-C-20').steps[0].done);assert(a.tasks.find(t=>t.id==='SKU-PERMISSION').steps.every(s=>!s.done));
    const backup=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),'km.one.tasks.before-catalog-refresh.'+C.version);assert.equal(backup.raw,raw);
    await page.reload();await page.locator('.roadmap-stage').first().waitFor();assert.deepEqual((await read()).tasks,a.tasks);
    page.once('dialog',d=>d.accept());await page.locator('#catalog-rollback').click();assert.equal((await read()).catalogVersion,old.catalogVersion);
    await page.locator('#catalog-sync').click();assert.equal((await read()).catalogVersion,C.version);assert.deepEqual((await read()).notes,old.notes);
  },raw);
});
test('stage and task direct links select exact scope without producing r3 acceptance',()=>run(390,'?stage=R2',async page=>{
  assert.equal(await page.locator('[data-stage=R2]').getAttribute('aria-pressed'),'true');assert(await page.locator('[data-task=SKU-PLAN-ACE]').isVisible());
  await page.locator('[data-task=SKU-PLAN-ACE]').click();assert.match(await page.locator('.responsibility').innerText(),/執行Owner（唯一）\s*Ace/);assert.equal(await page.locator('#ace-open').count(),0);
}));
