'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright'),M=require('../web/task-model.js'),C=require('../web/data/tasks.js');
const url=pathToFileURL(path.resolve(__dirname,'../web/tasks.html')).href,backupKey='km.one.tasks.before-catalog-refresh.'+C.version,out=process.env.TASK_ARTIFACTS;
if(!out)throw Error('TASK_ARTIFACTS required');fs.mkdirSync(out,{recursive:true});
function legacy(){const s=M.initial(C);s.catalogVersion='one-tasks-20261217-v2';s.tasks=s.tasks.slice(0,23);s.tasks.forEach(t=>{t.dependsOn=t.dependsOn.filter(id=>s.tasks.some(n=>n.id===id));});s.tasks.find(t=>t.id==='ONE-C-06').title='舊DB檢查';return M.validate(s);}
async function launch(width,old,setup){const browser=await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE,headless:true}),context=await browser.newContext({viewport:{width,height:950},acceptDownloads:true}),page=await context.newPage(),errors=[],external=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/^https?:/.test(r.url()))external.push(r.url());});await page.addInitScript(({key,raw})=>{if(localStorage.getItem(key)===null)localStorage.setItem(key,raw);},{key:M.KEY,raw:JSON.stringify(old)});if(setup)await setup(page);await page.goto(url);await page.locator('.task-row').first().waitFor();return{browser,page,errors,external};}
for(const width of [1440,390,320])test('authorized real legacy catalog refresh backs up and updates at '+width,async()=>{
 const old=legacy(),raw=JSON.stringify(old),{browser,page,errors,external}=await launch(width,old);
 try{
  const record=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),backupKey);assert.equal(record.raw,raw);assert.equal(record.added,C.tasks.length-23);assert.equal(record.kept,0);
  const current=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),M.KEY);assert.equal(current.tasks.length,C.tasks.length);assert.equal(current.catalogVersion,C.version);assert.equal(current.tasks.find(t=>t.id==='ONE-C-06').title,C.tasks.find(t=>t.id==='ONE-C-06').title);
  assert(await page.locator('#catalog-refresh-result').isVisible());assert(await page.locator('#catalog-notice').isHidden());assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.screenshot({path:path.join(out,'tasks-refreshed-'+width+'.png'),fullPage:true});
  const before=JSON.stringify(record);await page.reload();assert.equal(await page.evaluate(key=>localStorage.getItem(key),backupKey),before);
  const download=page.waitForEvent('download');await page.locator('#catalog-refresh-backup').click();const file=await download;assert.equal(fs.readFileSync(await file.path(),'utf8'),raw);assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 }finally{await browser.close();}
});
test('personal checklist and notes survive refresh and keep explicit conflict review available',async()=>{
 let old=legacy();old=M.check(old,'ONE-O-03','s1',true,{revision:'user-revision',at:'2026-12-21T00:00:00Z',actor:'local-user',action:'勾選檢核'});old.tasks.find(t=>t.id==='ONE-O-03').title='我的個人任務';old.notes.push({id:'KEEP-MY-NOTE',taskId:'ONE-O-03',author:'我',text:'不要清除我的備註',createdAt:'2026-12-21T00:00:00Z'});
 const{browser,page,errors}=await launch(390,old);try{const current=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),M.KEY);assert.equal(current.tasks.length,C.tasks.length);assert.equal(current.tasks.find(t=>t.id==='ONE-O-03').title,'我的個人任務');assert.equal(current.notes[0].text,'不要清除我的備註');assert(await page.locator('#catalog-notice').isVisible());assert.match(await page.locator('#catalog-refresh-summary').innerText(),/1 項個人修改保留/);await page.locator('#catalog-preview').click();assert.equal(await page.locator('[data-merge=ONE-O-03]').inputValue(),'local');assert.deepEqual(errors,[]);}finally{await browser.close();}
});
test('backup storage failure prevents refresh without changing original workspace',async()=>{
 const old=legacy(),{browser,page}=await launch(390,old,async p=>p.addInitScript(key=>{const set=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k===key)throw new DOMException('full','QuotaExceededError');return set.call(this,k,v);};},backupKey));try{assert.equal(await page.evaluate(key=>localStorage.getItem(key),M.KEY),JSON.stringify(old));assert.match(await page.locator('#storage-warning').innerText(),/原資料.*保留/);assert(await page.locator('#catalog-notice').isVisible());}finally{await browser.close();}
});
test('concurrent update during backup is not overwritten by managed refresh',async()=>{
 const old=legacy(),other=M.copy(old);other.revision='other-window';const{browser,page}=await launch(390,old,async p=>p.addInitScript(({backup,key,raw})=>{const set=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){set.call(this,k,v);if(k===backup)set.call(this,key,raw);};},{backup:backupKey,key:M.KEY,raw:JSON.stringify(other)}));try{assert.equal(await page.evaluate(key=>localStorage.getItem(key),M.KEY),JSON.stringify(other));assert.equal(await page.locator('#save-state').innerText(),'寫入已暫停');assert(await page.locator('#storage-warning').isVisible());}finally{await browser.close();}
});
test('workspace write failure after backup never claims refresh succeeded on reload',async()=>{
 const old=legacy(),raw=JSON.stringify(old),{browser,page}=await launch(390,old,async p=>p.addInitScript(({key,backup})=>{const set=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k===key&&this.getItem(backup))throw new DOMException('full','QuotaExceededError');return set.call(this,k,v);};},{key:M.KEY,backup:backupKey}));
 try{assert.equal(await page.evaluate(key=>localStorage.getItem(key),M.KEY),raw);await page.reload();assert.equal(await page.evaluate(key=>localStorage.getItem(key),M.KEY),raw);assert.match(await page.locator('#catalog-refresh-summary').innerText(),/上次更新未確認/);assert(await page.locator('#catalog-notice').isVisible());assert.equal(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).raw,backupKey),raw);}finally{await browser.close();}
});
test('fresh release URL retains the same file workspace and notes',async()=>{
 const old=M.initial(C);old.notes.push({id:'FILE-URL-NOTE',taskId:'ONE-O-03',author:'我',text:'同一檔案的備註',createdAt:'2026-12-21'});const{browser,page}=await launch(390,old);try{const raw=await page.evaluate(key=>localStorage.getItem(key),M.KEY);await page.goto(url+'?release=20261221-v22');assert.equal(await page.evaluate(key=>localStorage.getItem(key),M.KEY),raw);assert.equal(await page.locator('#catalog-version').innerText(),C.version);}finally{await browser.close();}
});
