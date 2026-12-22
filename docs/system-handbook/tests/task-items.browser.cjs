'use strict';
// v27 Item / Subitem workspace in a real browser: file:// page only, every http(s) request is recorded and must stay empty.
const{test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
const{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright'),M=require('../web/task-model.js'),C=require('../web/data/tasks.js');
const url=pathToFileURL(path.resolve(__dirname,'../web/tasks.html')).href,out=process.env.TASK_ARTIFACTS,backupKey='km.one.tasks.before-catalog-refresh.'+C.version;
if(!out)throw Error('TASK_ARTIFACTS required');fs.mkdirSync(out,{recursive:true});
const v26raw=fs.readFileSync(path.join(__dirname,'task-v26-sample.json'),'utf8');
async function launch(width,seed,setup){const browser=await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE,headless:true}),context=await browser.newContext({viewport:{width,height:950},acceptDownloads:true}),page=await context.newPage(),errors=[],external=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/^https?:/.test(r.url()))external.push(r.url());});
  if(seed)await page.addInitScript(({key,raw})=>{if(localStorage.getItem(key)===null)localStorage.setItem(key,raw);},{key:M.KEY,raw:seed});
  if(setup)await setup(page);await page.goto(url);await page.locator('.task-row').first().waitFor();return{browser,page,errors,external};}
const stored=(page,key)=>page.evaluate(k=>localStorage.getItem(k),key);
const noOverflow=page=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);

for(const width of [1440,390,320])test('v26 workspace opens as a compact Item tree with one executing Owner at '+width,async()=>{
  const{browser,page,errors,external}=await launch(width,v26raw);try{
    const s=JSON.parse(await stored(page,M.KEY));assert.equal(s.catalogVersion,C.version);assert.equal(new Set(s.tasks.map(t=>t.id)).size,s.tasks.length);assert.equal(s.notes[0].text,'權限先看出貨頁；這是v26個人備註');
    assert.equal(await page.locator('#today-count').innerText(),'2');assert.equal(await page.locator('[data-owner=owner]').getAttribute('aria-pressed'),'true');
    assert.equal(await page.locator('.task-row[data-attention=today]').count(),2);assert.equal(await page.locator('[data-item-row=Q-P2-WIRING]').getAttribute('aria-expanded'),'false');
    assert.equal(await page.locator('.item-group[data-item=Q-P2-WIRING] .task-row').count(),0);assert.match(await page.locator('#overview-subitems').innerText(),/\d+ \/ \d+/);
    assert.equal(await page.locator('text=共同').count(),0);assert(await noOverflow(page));
    await page.screenshot({path:path.join(out,'items-owner-'+width+'.png'),fullPage:true});
    await page.locator('button[data-task=ONE-C-20]').click();const duty=await page.locator('.responsibility').innerText();
    for(const re of [/執行Owner（唯一）\s*我/,/下一位接手\s*Claude/,/覆核\s*Claude、Codex/,/業務定調/,/來源初填草稿/])assert.match(duty,re);
    const wb=page.locator('.subitem-links a[data-path$=".xlsx"]');assert.equal(await wb.count(),2);
    for(const name of ['互動事件_角色權限回填_中文修正版.xlsx','互動事件_角色權限_來源初填待驗收.xlsx']){
      const found=await wb.evaluateAll((nodes,name)=>{const a=nodes.find(n=>n.dataset.path.endsWith(name));if(!a)return null;const refs=window.KMDelivery?.references||{},target=refs[a.dataset.path];return{href:decodeURIComponent(a.getAttribute('href')),expected:target?'../'+target:'../../../'+a.dataset.path};},name);
      assert(found);assert.equal(found.href,found.expected);
    }
    assert.match(await page.locator('.note').first().innerText(),/v26個人備註/);assert(await noOverflow(page));
    await page.screenshot({path:path.join(out,'items-permission-detail-'+width+'.png'),fullPage:true});
    await page.locator('[data-owner=all]').click();await page.locator('#expand-all').click();assert((await page.locator('.item-group[data-item=Q-P2-WIRING] .task-row').count())>20);
    await page.locator('button[data-task=ONE-J-01]').click();const ace=await page.locator('.ace-report').innerText();assert.match(ace,/未驗證/);assert.match(ace,/km-db-candidate-r3 · digest ce741bf2853baa46/);assert.doesNotMatch(ace,/尚待整合者填入/);assert.match(ace,/沒有跨電腦自動同步/);
    assert.match(await page.locator('.responsibility').innerText(),/執行Owner（唯一）\s*Ace/);assert(await noOverflow(page));
    await page.screenshot({path:path.join(out,'items-ace-detail-'+width+'.png'),fullPage:true});
    assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  }finally{await browser.close();}
});
test('migration is re-entrant on reload and rollback restores the exact v26 workspace until sync is pressed',async()=>{
  const{browser,page,errors,external}=await launch(390,v26raw);try{
    const record=JSON.parse(await stored(page,backupKey));assert.equal(record.raw,v26raw);assert.equal(record.kept,6);assert.equal(record.stepsAdded,2);assert.equal(record.added,4);
    const after=await stored(page,M.KEY),keysBefore=await page.evaluate(()=>Object.keys(localStorage).sort());
    await page.reload();await page.locator('.task-row').first().waitFor();assert.equal(await stored(page,M.KEY),after);assert.deepEqual(await page.evaluate(()=>Object.keys(localStorage).sort()),keysBefore);
    assert(await page.locator('#catalog-notice').isVisible());assert.match(await page.locator('#catalog-notice-text').innerText(),/6 項保留您的修改/);
    page.once('dialog',d=>d.accept());await page.locator('#catalog-rollback').click();assert.equal(await stored(page,M.KEY),v26raw);
    assert(await page.evaluate(prefix=>Object.keys(localStorage).some(k=>k.startsWith(prefix)),'km.one.tasks.before-rollback.'));
    await page.reload();await page.locator('.task-row').first().waitFor();assert.equal(await stored(page,M.KEY),v26raw);assert.match(await page.locator('#catalog-notice-text').innerText(),/已回復整理前資料/);
    await page.screenshot({path:path.join(out,'items-rolled-back-390.png'),fullPage:false});
    await page.locator('#catalog-sync').click();const again=JSON.parse(await stored(page,M.KEY));assert.equal(again.catalogVersion,C.version);assert.equal(again.notes.length,1);
    assert(await page.evaluate(prefix=>Object.keys(localStorage).some(k=>k.startsWith(prefix)),backupKey+'.history.'));
    await page.locator('#catalog-preview').click();await page.locator('#confirm-import').click();assert(await page.locator('#catalog-notice').isHidden());
    assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  }finally{await browser.close();}
});
test('Owner unsigned and Ace unverified keep the review Item open; a blocked Subitem shows its real blocker',async()=>{
  const{browser,page,errors}=await launch(1440);try{
    const head=await page.locator('[data-item-row=I-REVIEW-PACK]').innerText();assert.match(head,/待我：DB業務案例核對/);assert.match(head,/Ace：固定版本技術驗收/);assert.doesNotMatch(head,/Item完成/);
    await page.locator('button[data-task=ONE-C-06]').click();assert.equal(await page.locator('[data-step=owner-confirm]').isChecked(),false);assert.match(await page.locator('.responsibility').innerText(),/不要求執行SQL或簽技術正確性/);
    const links=await page.locator('.subitem-links').innerText();assert.match(links,/OWNER-START/);assert.doesNotMatch(links,/尚未產出/);
    await page.locator('[data-owner=codex]').click();await page.locator('button[data-task=ONE-O-08]').click();assert.equal(await page.locator('#task-detail .status-tag').innerText(),'阻擋');assert(await page.locator('.blocked-reason').isVisible());assert.equal(await page.getByRole('button',{name:'標記完成',exact:true}).isEnabled(),false);
    assert.match(await page.locator('.responsibility').innerText(),/不需要您確認技術內容/);assert.deepEqual(errors,[]);
  }finally{await browser.close();}
});
test('Ace Issue draft: unfrozen pack refused, JSON fallback, frozen draft link, wrong version flagged, handbook stays 待覆核',async()=>{
  const{browser,page,errors,external}=await launch(390);try{
    await page.locator('[data-owner=ace]').click();await page.locator('button[data-task=ONE-J-01]').click();const before=await stored(page,M.KEY);
    await page.evaluate(()=>{KMTaskCatalog.reviewPack.digest='__FILL_R3_COMBINED_MANIFEST_SHA256__';KMTaskCatalog.reviewPack.pending=true;});
    await page.locator('#ace-open').click();await page.locator('#ace-result').selectOption('FIX_THEN_CONTINUE');await page.locator('#ace-scope').fill('DB structure only');await page.locator('#ace-repro').fill('verify-combined --expect-manifest-sha');await page.locator('#ace-evidence').fill('0035 <img src=x> literal');await page.locator('#ace-gaps').fill('RLS not verified');
    await page.locator('#ace-form button[type=submit]').click();assert.match(await page.locator('#ace-error').innerText(),/尚未由整合者填入/);assert(await page.locator('#ace-link').isHidden());
    const download=page.waitForEvent('download');await page.locator('#ace-export').click();const file=JSON.parse(fs.readFileSync(await (await download).path(),'utf8'));assert.equal(file.packFrozen,false);assert.equal(file.handbookStatus,'待覆核');assert.equal(file.ownerApproval,false);assert.equal(file.subitemId,'ONE-J-01');
    await page.screenshot({path:path.join(out,'ace-unfrozen-390.png'),fullPage:false});
    page.once('dialog',d=>d.accept());await page.locator('#ace-dialog header [data-close=ace-dialog]').click();assert.equal(await page.locator('#ace-dialog').getAttribute('open'),null);
    await page.evaluate(()=>{KMTaskCatalog.reviewPack.digest='a'.repeat(64);KMTaskCatalog.reviewPack.pending=false;});await page.locator('#ace-open').click();assert.equal(await page.locator('#ace-digest').inputValue(),'a'.repeat(64));
    await page.locator('#ace-result').selectOption('PAUSE');await page.locator('#ace-scope').fill('DB structure only');await page.locator('#ace-repro').fill('step 1');await page.locator('#ace-evidence').fill('table core.x column y');
    await page.locator('#ace-digest').fill('b'.repeat(64));await page.locator('#ace-form button[type=submit]').click();assert.match(await page.locator('#ace-error').innerText(),/digest與手冊目前候選不同/);assert(await page.locator('#ace-mismatch-row').isVisible());
    await page.locator('#ace-mismatch').check();await page.locator('#ace-form button[type=submit]').click();let href=await page.locator('#ace-link').getAttribute('href');let u=new URL(href);assert.equal(u.hostname,'github.com');assert.match(u.searchParams.get('title'),/VERSION-MISMATCH/);
    await page.locator('#ace-digest').fill('a'.repeat(64));await page.locator('#ace-form button[type=submit]').click();href=await page.locator('#ace-link').getAttribute('href');u=new URL(href);
    assert.equal(u.pathname,'/Kitchen-Mama/KM-Operation-System/issues/new');for(const re of [/TASK:ONE-J-01/,/ITEM:I-REVIEW-PACK/,/DIGEST:a{64}/,/RESULT:PAUSE/])assert.match(u.searchParams.get('body'),re);
    await page.screenshot({path:path.join(out,'ace-issue-draft-390.png'),fullPage:false});
    await page.evaluate(()=>document.addEventListener('click',e=>{if(e.target.closest('#ace-link'))e.preventDefault();},true));await page.locator('#ace-link').click();
    const reports=JSON.parse(await stored(page,M.ACE_KEY));assert.equal(reports.reports.length,1);assert.equal(reports.reports[0].handbookStatus,'待覆核');assert.equal(reports.reports[0].result,'PAUSE');assert.equal(reports.reports[0].mismatch,false);
    await page.locator('#ace-issue-url').fill('https://github.com/someone-else/repo/issues/1');await page.locator('#ace-record-link').click();assert.match(await page.locator('#ace-error').innerText(),/只接受此repository/);
    await page.locator('#ace-issue-url').fill('https://github.com/Kitchen-Mama/KM-Operation-System/issues/7');await page.locator('#ace-record-link').click();assert.equal(JSON.parse(await stored(page,M.ACE_KEY)).reports[0].issueLink,'https://github.com/Kitchen-Mama/KM-Operation-System/issues/7');
    assert.equal(await stored(page,M.KEY),before,'an Issue never changes task state');assert.equal(await page.locator('#task-detail .status-tag').innerText(),'待開始');assert.match(await page.locator('.ace-history').innerText(),/手冊狀態：待覆核/);
    assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  }finally{await browser.close();}
});
test('JSON import of a v26 export into a fresh workspace migrates by stable ID and keeps notes and personal checks',async()=>{
  const{browser,page,errors}=await launch(320);try{
    await page.locator('#import-file').setInputFiles({name:'v26.json',mimeType:'application/json',buffer:Buffer.from(v26raw)});await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)||'null')?.notes.length===1,M.KEY);
    const s=JSON.parse(await stored(page,M.KEY));assert.equal(s.catalogVersion,C.version);assert(s.tasks.some(t=>t.id==='TASK-v26-custom'));assert.equal(s.tasks.find(t=>t.id==='ONE-O-03').steps[0].done,true);assert.equal(s.tasks.find(t=>t.id==='ONE-C-19').archived,true);
    assert.equal(new Set(s.tasks.map(t=>t.id)).size,s.tasks.length);assert(await page.evaluate(()=>Object.keys(localStorage).some(k=>k.startsWith('km.one.tasks.before-workspace-migration.'))));
    await page.locator('[data-owner=all]').click();assert(await page.locator('[data-item-row=I-CUSTOM]').isVisible());assert(await noOverflow(page));
    await page.screenshot({path:path.join(out,'items-imported-320.png'),fullPage:true});assert.deepEqual(errors,[]);
  }finally{await browser.close();}
});
