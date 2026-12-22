'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright'),M=require('../web/task-model.js'),C=require('../web/data/tasks.js');
const base=pathToFileURL(path.resolve(__dirname,'../web/tasks.html')).href,out=process.env.TASK_ARTIFACTS;
if(!out)throw Error('TASK_ARTIFACTS required');fs.mkdirSync(out,{recursive:true});
async function run(width,query,check){
  const browser=await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE,headless:true});
  const context=await browser.newContext({viewport:{width,height:950}}),page=await context.newPage(),errors=[],requests=[];
  const state=M.initial(C);state.notes.push({id:'DEEPLINK-NOTE',taskId:'ONE-O-03',author:'我',text:'Keep original note',createdAt:'2026-12-22'});const raw=JSON.stringify(state);
  await page.addInitScript(({key,raw})=>{if(localStorage.getItem(key)===null)localStorage.setItem(key,raw);},{key:M.KEY,raw});
  page.on('pageerror',e=>errors.push(e.message));await page.route(/^https?:/,r=>{requests.push(r.request().url());return r.abort();});
  try{await page.goto(base+query);await page.locator('.task-row').first().waitFor();await check(page);assert.equal(await page.evaluate(k=>localStorage.getItem(k),M.KEY),raw);assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);}
  finally{await browser.close();}
}
for(const width of [1440,390,320])test('Ace task and draft dialog deep link is view-only at '+width,async()=>{
  await run(width,'?task=ONE-J-01&report=ace',async page=>{
    assert.equal(await page.locator('#task-detail').getAttribute('data-task'),'ONE-J-01');
    assert.match(await page.locator('#task-detail h2').innerText(),/Ace/);
    assert.equal(await page.locator('[data-owner=all]').getAttribute('aria-pressed'),'true');
    assert(await page.locator('#ace-dialog').isVisible());assert.equal(await page.locator('#ace-result').inputValue(),'');
    assert.equal(await page.locator('#ace-digest').inputValue(),C.reviewPack.digest);assert(await page.locator('#ace-link').isHidden());
    assert.equal(await page.locator('#ace-link').getAttribute('href'),null);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.screenshot({path:path.join(out,'ace-direct-'+width+'.png'),fullPage:true});
  });
});
test('task-only link selects the exact task without opening or submitting a report',()=>run(390,'?task=ONE-J-01',async page=>{assert.equal(await page.locator('#task-detail').getAttribute('data-task'),'ONE-J-01');assert(await page.locator('#ace-open').isVisible());assert(await page.locator('#ace-dialog').isHidden());}));
test('unknown, duplicate and unsafe task ids cannot open the report dialog',async()=>{
  for(const q of ['?task=NO-SUCH-TASK&report=ace','?task=ONE-J-01&task=ONE-C-20&report=ace','?task=%3Cimg%20src=x%20onerror=alert(1)%3E&report=ace'])await run(320,q,async page=>{assert(await page.locator('#ace-dialog').isHidden());assert.equal(await page.locator('#task-detail').getAttribute('data-task')==='ONE-J-01',false);assert.equal(await page.locator('#task-detail img').count(),0);});
});
test('Owner permission task never opens the engineering report via query parameters',()=>run(390,'?task=ONE-C-20&report=ace',async page=>{assert.equal(await page.locator('#task-detail').getAttribute('data-task'),'ONE-C-20');assert(await page.locator('#ace-dialog').isHidden());assert.equal(await page.locator('[data-step=owner-confirm]').isChecked(),false);}));
