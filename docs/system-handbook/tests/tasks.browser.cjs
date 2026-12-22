'use strict';
const{test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),{pathToFileURL}=require('node:url');
const{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const{unansweredState,preInteractionHandoffState}=require('./task-fixtures.cjs');
const unansweredSetup=async p=>p.addInitScript(s=>{if(localStorage.getItem('km.one.tasks.workspace.v1')===null)localStorage.setItem('km.one.tasks.workspace.v1',JSON.stringify(s));},unansweredState());
const url=pathToFileURL(path.resolve(__dirname,'../web/tasks.html')).href,out=process.env.TASK_ARTIFACTS;
const C=require('../web/data/tasks.js'),TM=require('../web/task-model.js'),visible=role=>C.tasks.filter(t=>TM.executorOf(C,t)===role&&!C.hierarchy.items.find(i=>i.id===TM.itemOf(C,t)).queue).length,ownerCount=visible('role.owner'),claudeCount=visible('role.claude');
const pendingCount=C.tasks.filter(t=>!t.archived&&t.owner==='owner'&&t.status==='review'&&t.handoff&&!t.handoff.acknowledged&&C.hierarchy.subitems[t.id].ownerAction).length;
const decisionCount=C.tasks.filter(t=>t.decision&&!t.decision.choice&&t.owner==='owner'&&!t.archived&&t.status!=='done').length;
if(!out)throw Error('TASK_ARTIFACTS required');fs.mkdirSync(out,{recursive:true});
async function launch(width=1440,setup){const browser=await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE,headless:true}),context=await browser.newContext({viewport:{width,height:950},acceptDownloads:true}),page=await context.newPage(),errors=[],external=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/^https?:/.test(r.url()))external.push(r.url());});if(setup)await setup(page);await page.goto(url);await page.locator('.task-row').first().waitFor();return{browser,context,page,errors,external};}
async function editableTask(page){await page.locator('button[data-task=ONE-O-03]').click();}
for(const width of[1440,390,320])test('task workspace is usable at '+width,async()=>{const{browser,page,errors,external}=await launch(width);try{assert.equal(await page.locator('.task-row').count(),ownerCount);assert.equal(await page.locator('.chapter').count(),C.hierarchy.items.length);assert.equal(await page.locator('#today-count').innerText(),'2');assert(await page.locator('.brand img').evaluate(i=>i.complete&&i.naturalWidth>0));assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:path.join(out,'tasks-'+width+'.png'),fullPage:true});await page.locator('[data-owner=claude]').click();assert.equal(await page.locator('.task-row').count(),claudeCount);await page.locator('#search').fill('出貨主線驗收');assert.equal(await page.locator('.task-row').count(),1);await page.locator('#search').fill('');assert.equal(await page.locator('[data-owner=joint]').count(),0);await page.locator('[data-owner=codex]').click();assert.equal(await page.locator('.task-row').count(),visible('role.codex'));await page.locator('[data-owner=ace]').click();assert.equal(await page.locator('.task-row').count(),visible('role.ace'));assert.equal(await page.locator('.task-row').first().getAttribute('data-task'),'ONE-J-01');assert.deepEqual(errors,[]);assert.deepEqual(external,[]);}finally{await browser.close();}});
test('checks, comments and edits persist, and archive is reversible',async()=>{const{browser,page}=await launch();try{await editableTask(page);await page.locator('[data-step=s2]').check();await page.locator('#note-text').fill('<script>unsafe</script> 測試備註');await page.locator('.note-form button[type=submit]').click();assert.match(await page.locator('.note').innerText(),/<script>unsafe<\/script>/);assert.equal(await page.locator('#note-text').inputValue(),'');await page.reload();await editableTask(page);assert(await page.locator('[data-step=s2]').isChecked());assert.match(await page.locator('.note').innerText(),/測試備註/);await page.getByRole('button',{name:'編輯任務',exact:true}).click();await page.locator('#edit-title').fill('待驗收目標');await page.locator('#task-form button[type=submit]').click();assert.equal(await page.locator('#task-detail h2').innerText(),'待驗收目標');page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'封存任務',exact:true}).click();assert.equal(await page.locator('.task-row').count(),ownerCount-1);await page.locator('#archived').click();assert.equal(await page.locator('.task-row').count(),1);page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'還原任務',exact:true}).click();assert.equal(await page.locator('.task-row').count(),0);await page.locator('#archived').click();assert.equal(await page.locator('.task-row').count(),ownerCount);}finally{await browser.close();}});
test('new task, completion gate and export backup',async()=>{const{browser,page}=await launch();try{await page.locator('#add-task').click();await page.locator('#edit-title').fill('新增驗收項');await page.locator('#edit-steps').fill('驗收A\n驗收B');await page.locator('#task-form button[type=submit]').click();assert.equal(await page.locator('#task-detail h2').innerText(),'新增驗收項');const finish=page.getByRole('button',{name:'標記完成',exact:true});assert.equal(await finish.isEnabled(),false);for(const c of await page.locator('.step input').all())await c.check();await finish.click();assert.equal(await page.getByRole('button',{name:'已完成',exact:true}).count(),1);const download=page.waitForEvent('download');await page.locator('#export').click();const d=await download;const raw=fs.readFileSync(await d.path(),'utf8');assert.equal(JSON.parse(raw).tasks.length,C.tasks.length+1);}finally{await browser.close();}});
test('import previews conflicts, rejects invalid JSON and renders text safely',async()=>{const{browser,page}=await launch();try{await editableTask(page);await page.locator('[data-step=s2]').check();const current=await page.evaluate(()=>JSON.parse(localStorage.getItem(KMTaskModel.KEY)));current.tasks.find(t=>t.id==='ONE-O-03').title='<img src=x onerror=alert(1)>';const file={name:'backup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(current))};await page.locator('#import-file').setInputFiles(file);await page.locator('#import-dialog[open]').waitFor();assert.equal(await page.locator('#import-preview img').count(),0);assert.equal(await page.locator('[data-merge]').count(),1);await page.locator('[data-merge]').selectOption('incoming');await page.locator('#confirm-import').click();assert.equal(await page.locator('#task-detail h2').innerText(),'<img src=x onerror=alert(1)>');await page.locator('#import-file').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{no')});assert(await page.locator('#toast').isVisible());assert.equal(await page.locator('#task-detail img').count(),0);}finally{await browser.close();}});
test('other-tab updates block overwrites',async()=>{const{browser,page,context}=await launch();try{await editableTask(page);await page.locator('[data-step=s2]').check();const other=await context.newPage();await other.goto(url);await other.locator('.task-row').first().waitFor();await editableTask(other);await other.locator('[data-step=s3]').check();await page.waitForFunction(()=>document.getElementById('save-state').textContent==='寫入已暫停');assert.equal(await page.locator('.step input:not(:disabled)').count(),0);assert.match(await page.locator('#storage-warning').innerText(),/另一個視窗/);}finally{await browser.close();}});

test('decision reminders filter unanswered questions and persist explicit choices without approving',async()=>{
  const{browser,page,errors,external}=await launch(390,unansweredSetup),fixtureCount=4;
  try{
    assert.equal(await page.locator('#decision-count').innerText(),String(fixtureCount));
    await page.locator('#decision-filter').click();assert.equal(await page.locator('.task-row').count(),fixtureCount);
    await page.locator('button[data-task=P2-DEC-DRAFT-CANCEL]').click();
    assert.equal(await page.locator('.decision-form input:checked').count(),0);
    await page.screenshot({path:path.join(out,'tasks-decision-390.png'),fullPage:true});
    await page.locator('.decision-form input[value=RELEASE_RECREATE]').check();
    await page.getByRole('button',{name:'記錄決策',exact:true}).click();
    const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem(KMTaskModel.KEY)).tasks.find(t=>t.id==='P2-DEC-DRAFT-CANCEL'));
    assert.equal(saved.decision.choice,'RELEASE_RECREATE');assert.equal(saved.status,'ready');assert(saved.steps.every(s=>!s.done));
    await page.reload();assert.equal(await page.locator('#decision-count').innerText(),String(fixtureCount-1));
    await page.locator('#decision-filter').click();assert.equal(await page.locator('button[data-task=P2-DEC-DRAFT-CANCEL]').count(),0);
    assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  }finally{await browser.close();}
});

test('old catalog shows an explicit update notice and never silently replaces local state',async()=>{
  const M=require('../web/task-model.js'),old=M.initial(C);old.catalogVersion='one-tasks-v7-fixture';old.tasks=old.tasks.filter(t=>!t.decision&&!t.dependsOn.some(id=>id.startsWith('P2-DEC-')));old.notes.push({id:'KEEP-NOTE',taskId:'ONE-O-01',author:'我',text:'不可覆寫',createdAt:'2026-12-18T00:00:00Z'});
  const{browser,page}=await launch(320,async p=>{await p.addInitScript(s=>localStorage.setItem('km.one.tasks.workspace.v1',JSON.stringify(s)),old);});
  try{
    assert(await page.locator('#catalog-notice').isVisible());assert.equal(await page.locator('#decision-count').innerText(),'0');
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem(KMTaskModel.KEY)).catalogVersion),old.catalogVersion);
    await page.locator('#catalog-preview').click();assert.match(await page.locator('#import-preview').innerText(),/取消後釋放/);
    await page.locator('#confirm-import').click();assert.equal(await page.locator('#decision-count').innerText(),String(decisionCount));
    const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem(KMTaskModel.KEY)));assert.equal(saved.notes[0].text,'不可覆寫');assert.equal(saved.tasks.find(t=>t.id==='P2-DEC-DRAFT-CANCEL').decision.choice,C.tasks.find(t=>t.id==='P2-DEC-DRAFT-CANCEL').decision.choice);
    assert(await page.locator('#catalog-notice').isHidden());assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }finally{await browser.close();}
});

test('read review remains pending and next reminder focuses its detail without motion when reduced',async()=>{
  const{browser,page}=await launch(320);try{
    await page.emulateMedia({reducedMotion:'reduce'});
    const count=await page.locator('#review-count').innerText();
    await page.locator('#review-filter').click();assert.equal(await page.locator('.task-row').count(),Number(count));
    await page.locator('#next-attention').click();
    assert(await page.locator('#task-detail').evaluate(e=>e===document.activeElement));
    assert.equal(await page.locator('#task-detail').evaluate(e=>getComputedStyle(e).animationName),'none');
    await page.getByRole('button',{name:'標記已讀',exact:true}).click();assert.equal(await page.locator('#review-count').innerText(),count);
    assert.equal(await page.locator('#task-detail .status-tag').innerText(),'待確認');
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }finally{await browser.close();}
});

test('unsaved decision selection prompts before leaving and cancel preserves it',async()=>{
  const{browser,page}=await launch(1440,unansweredSetup);try{
    await page.locator('#decision-filter').click();await page.locator('button[data-task=P2-DEC-DRAFT-CANCEL]').click();
    await page.locator('.decision-form input[value=RELEASE_RECREATE]').check();page.once('dialog',d=>d.dismiss());
    await page.locator('[data-owner=claude]').click();assert(await page.locator('.decision-form input[value=RELEASE_RECREATE]').isChecked());
    assert.equal(await page.locator('[data-owner=owner]').getAttribute('aria-pressed'),'true');
  }finally{await browser.close();}
});

test('explicit Owner 4B and limited FC technical pass stay separate and importing preserves notes',async()=>{
  const old=unansweredState();old.catalogVersion='one-tasks-v9-fixture';old.notes.push({id:'OWNER-FC-NOTE',taskId:'P2-DEC-BLANK-FC',author:'我',text:'原有FC備註',createdAt:'2026-12-18T00:00:00Z'});
  const{browser,page,external}=await launch(390,async p=>p.addInitScript(s=>localStorage.setItem('km.one.tasks.workspace.v1',JSON.stringify(s)),old));
  try{
    await page.locator('#catalog-preview').click();
    for(const id of ['P2-DEC-DRAFT-CANCEL','P2-DEC-PO-REUSE','P2-DEC-PO-HOLD','P2-DEC-BLANK-FC'])await page.locator('[data-merge='+id+']').selectOption('incoming');
    await page.locator('#confirm-import').click();assert.equal(await page.locator('#decision-count').innerText(),'0');
    await page.locator('#search').fill('P2-DEC-BLANK-FC');await page.locator('button[data-task=P2-DEC-BLANK-FC]').click();
    assert.equal(await page.locator('.decision-form input[value=LEGACY_NEW]').isChecked(),true);
    assert.equal(await page.locator('.decision-form input[value=HOLD_FOR_REVIEW]').isChecked(),false);
    assert(await page.locator('.decision-form button[type=submit]').isHidden());assert.match(await page.locator('.note').innerText(),/原有FC備註/);
    await page.locator('[data-owner=all]').click();await page.locator('#search').fill('P2-FC-LEGACY-NEW');await page.locator('button[data-task=P2-FC-LEGACY-NEW]').click();
    assert.equal(await page.locator('#task-detail .status-tag').innerText(),'已完成');assert.equal(await page.locator('.technical-verdict').innerText(),'技術通過');assert.match(await page.locator('.technical-review').innerText(),/跨程序/);assert.deepEqual(external,[]);
    await page.screenshot({path:path.join(out,'owner-4B-engineering-pending-390.png'),fullPage:true});
  }finally{await browser.close();}
});

test('delegated Codex pass displays evidence separately and never selects a business option',async()=>{
  const{browser,page,errors}=await launch(390);try{
    await page.locator('[data-owner=all]').click();await page.locator('#search').fill('ONE-C-13');await page.locator('button[data-task=ONE-C-13]').click();
    assert.equal(await page.locator('.technical-verdict').innerText(),'技術通過');
    assert.match(await page.locator('.technical-review').innerText(),/Owner本輪同意/);
    assert.match(await page.locator('.technical-review').innerText(),/32-bit checksum/);
    assert.equal(await page.locator('#task-detail .status-tag').innerText(),'已完成');
    await page.locator('#decision-filter').click();assert.equal(await page.locator('.decision-form input:checked').count(),0);
    assert.equal(await page.locator('#decision-count').innerText(),String(decisionCount));assert.deepEqual(errors,[]);
  }finally{await browser.close();}
});

test('technical replay preparation passes without claiming manual acceptance',async()=>{
  const{browser,page}=await launch(320);try{
    await page.locator('[data-owner=all]').click();await page.locator('#search').fill('P2-LOCAL-REPLAY');
    await page.locator('button[data-task=P2-LOCAL-REPLAY]').click();
    assert.equal(await page.locator('.technical-verdict').innerText(),'技術通過');
    assert.match(await page.locator('.technical-review').innerText(),/人工UNRUN/);
    assert.equal(await page.locator('input[data-step=latest-entry-correction]').isChecked(),true);
    assert.equal(await page.locator('input[data-step=p9-unicode]').isChecked(),true);
    assert.equal(await page.locator('input[data-step=pinned-gs-source]').isChecked(),true);
    assert.equal(await page.locator('#task-detail .status-tag').innerText(),'已完成');
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }finally{await browser.close();}
});

test('Owner C and A remain read-only while production FC trust stays open',async()=>{
  const{browser,page}=await launch(390);try{
    for(const[id,choice]of [['P2-DEC-RESERVATION-WRITER','PER_POOL_SINGLE_WRITER'],['P2-DEC-FC-QUANTITY','ONE_IF_UNIQUE_EQUAL']]){
      await page.locator('#search').fill(id);await page.locator('button[data-task='+id+']').click();
      assert.equal(await page.locator('.decision-form input[value='+choice+']').isChecked(),true);
      assert(await page.locator('.decision-form button[type=submit]').isHidden());
      assert.equal(await page.locator('#task-detail .status-tag').innerText(),'已完成');
    }
    await page.locator('[data-owner=claude]').click();await page.locator('#search').fill('P2-FC-DEMAND-RECONCILE');await page.locator('button[data-task=P2-FC-DEMAND-RECONCILE]').click();
    assert.equal(await page.locator('input[data-step=quantity-policy]').isChecked(),true);
    assert.equal(await page.locator('input[data-step=report-snapshot-binding]').isChecked(),true);
    assert.equal(await page.locator('input[data-step=cross-process-provenance]').isChecked(),true);
    assert.equal(await page.locator('input[data-step=fc-key-storage]').isChecked(),false);
    assert.equal(await page.locator('#task-detail .status-tag').innerText(),'進行中');
    await page.screenshot({path:path.join(out,'owner-CA-engineering-pending-390.png'),fullPage:true});
  }finally{await browser.close();}
});
test('ready cancellation C is decided while real external adapter stays unchecked',async()=>{
  const{browser,page}=await launch(390);try{
    await page.locator('#search').fill('P2-DEC-READY-CANCEL');await page.locator('button[data-task=P2-DEC-READY-CANCEL]').click();
    assert.equal(await page.locator('.decision-form input[value=ONLY_PROVEN_NOT_STARTED]').isChecked(),true);
    assert(await page.locator('.decision-form button[type=submit]').isHidden());
    await page.locator('[data-owner=claude]').click();await page.locator('#search').fill('P2-SHIP-CANCEL-RECREATE');await page.locator('button[data-task=P2-SHIP-CANCEL-RECREATE]').click();
    assert.equal(await page.locator('input[data-step=ready-to-ship-cancel-policy]').isChecked(),true);
    assert.equal(await page.locator('input[data-step=real-external-adapter]').isChecked(),false);
    assert.equal(await page.locator('#task-detail .status-tag').innerText(),'進行中');
    await page.screenshot({path:path.join(out,'ready-cancel-C-pending-390.png'),fullPage:true});
  }finally{await browser.close();}
});

test('new technical pass and stock-adjustment A do not approve business or execute adjustments',async()=>{
  const{browser,page}=await launch(390);try{
    await page.locator('[data-owner=all]').click();await page.locator('#search').fill('P2-DB-RECONCILE');await page.locator('button[data-task=P2-DB-RECONCILE]').click();
    assert.equal(await page.locator('.technical-verdict').innerText(),'技術通過');assert.match(await page.locator('.technical-review').innerText(),/不是實際去重/);
    await page.locator('#search').fill('P2-DEC-STOCK-CORRECTION');await page.locator('button[data-task=P2-DEC-STOCK-CORRECTION]').click();
    assert.equal(await page.locator('.decision-form input[value=SERVER_ADJUSTMENT]').isChecked(),true);assert(await page.locator('.decision-form button[type=submit]').isHidden());
    await page.locator('[data-owner=claude]').click();await page.locator('#search').fill('P2-STOCK-CORRECTION-COMMAND');await page.locator('button[data-task=P2-STOCK-CORRECTION-COMMAND]').click();
    assert.equal(await page.locator('.step input:checked').count(),3);assert.equal(await page.locator('input[data-step=codex-local-review]').isChecked(),false);assert.equal(await page.locator('#task-detail .status-tag').innerText(),'進行中');
    await page.screenshot({path:path.join(out,'stock-adjustment-A-390.png'),fullPage:true});
  }finally{await browser.close();}
});

test('storage failure is visible and never claims persistence',async()=>{const{browser,page}=await launch(390,async p=>{await p.addInitScript(()=>{Storage.prototype.getItem=function(){throw new DOMException('denied','SecurityError');};});});try{assert.equal(await page.locator('#save-state').innerText(),'僅此頁暫存');await editableTask(page);await page.locator('[data-step=s2]').check();assert(await page.locator('[data-step=s2]').isChecked());assert.match(await page.locator('#storage-warning').innerText(),/記憶體/);}finally{await browser.close();}});
test('catalog refresh previews conflicts and preserves user notes and decisions',async()=>{const C=require('../web/data/tasks.js'),M=require('../web/task-model.js'),old=M.initial(C);old.catalogVersion='one-tasks-old-fixture';old.tasks=old.tasks.filter(t=>t.id!=='ONE-O-09');old.tasks[0].title='我的進度必須保留';old.notes.push({id:'USER-NOTE',taskId:old.tasks[0].id,author:'我',text:'原有備註',createdAt:'2026-12-17T00:00:00Z'});const{browser,page}=await launch(1440,async p=>{await p.addInitScript(state=>localStorage.setItem('km.one.tasks.workspace.v1',JSON.stringify(state)),old);});try{await page.locator('#catalog-update').click();assert.match(await page.locator('#import-preview').innerText(),/定調共用範本/);await page.locator('#confirm-import').click();const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem(KMTaskModel.KEY)));assert.equal(saved.catalogVersion,C.version);assert.equal(saved.tasks[0].title,'我的進度必須保留');assert.equal(saved.notes[0].text,'原有備註');assert(saved.tasks.some(t=>t.id==='ONE-O-09'));assert(await page.locator('#catalog-update').isHidden());}finally{await browser.close();}});

test('Claude hands a candidate to current Owner with a persistent notification and separate approval at mobile size',async()=>{
  const initial=preInteractionHandoffState(),initialPending=initial.tasks.filter(t=>t.owner==='owner'&&t.status==='review'&&t.handoff&&!t.handoff.acknowledged&&C.hierarchy.subitems[t.id].ownerAction).length;
  const{browser,page,errors}=await launch(390,p=>p.addInitScript(s=>{if(localStorage.getItem('km.one.tasks.workspace.v1')===null)localStorage.setItem('km.one.tasks.workspace.v1',JSON.stringify(s));},initial));
  try{
    await page.locator('[data-owner=all]').click();await page.locator('button[data-task=ONE-C-20]').click();
    const handoff=page.getByRole('button',{name:'交接給我確認',exact:true});assert.equal(await handoff.isEnabled(),false);
    for(const c of await page.locator('.step input').all())await c.check();await handoff.click();
    await page.locator('#handoff-summary').fill('事件整理候選，接續補角色 <img src=x>');await page.locator('#handoff-evidence').fill('ACT/events.csv');await page.getByRole('button',{name:'確認交接',exact:true}).click();
    assert.equal(await page.locator('[data-owner=all]').getAttribute('aria-pressed'),'true');assert.match(await page.locator('#task-detail .detail-id').innerText(),/ONE-C-20 · I-PERMISSION · 執行：我/);assert.doesNotMatch(await page.locator('#task-detail').innerText(),/共同/);
    assert.equal(await page.locator('.step input:not(:checked)').count(),1);assert.equal(await page.getByRole('button',{name:'標記完成',exact:true}).isEnabled(),false);
    assert.match(await page.locator('#handoff-inbox').innerText(),new RegExp((initialPending+1)+' 項候選'));assert.equal(await page.locator('#task-detail img').count(),0);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.screenshot({path:path.join(out,'tasks-handoff-390.png'),fullPage:true});
    await page.reload();
    await page.locator('#handoff-inbox').getByRole('button',{name:'補齊每一頁互動事件並交我補權限',exact:true}).click();await page.getByRole('button',{name:'標記已讀',exact:true}).click();
    assert.match(await page.locator('#handoff-inbox').innerText(),new RegExp(initialPending+' 項候選'));assert.equal(await page.getByRole('button',{name:'標記完成',exact:true}).isEnabled(),false);assert.equal(await page.locator('#task-detail .status-tag').innerText(),'待確認');assert.deepEqual(errors,[]);
  }finally{await browser.close();}
});

test('round-i static interaction handoff is unread without granting roles or completing the task',async()=>{
  const{browser,page,errors,external}=await launch(320);try{
    await page.locator('#handoff-inbox').getByRole('button',{name:'補齊每一頁互動事件並交我補權限',exact:true}).click();
    assert.match(await page.locator('#task-detail .detail-id').innerText(),/I-PERMISSION · 執行：我/);assert.match(await page.locator('.responsibility').innerText(),/來源初填草稿/);
    assert.match(await page.locator('#task-detail').innerText(),/33頁面入口＋17共用元件/);
    assert.equal(await page.locator('input[data-step=owner-confirm]').isChecked(),false);
    assert.equal(await page.locator('.technical-verdict').innerText(),'部分覆核');
    assert(await page.locator('#task-detail').evaluate(e=>parseFloat(getComputedStyle(e).paddingLeft)>=12));
    assert.equal(await page.getByRole('button',{name:'標記完成',exact:true}).isEnabled(),false);
    await page.screenshot({path:path.join(out,'round-i-handoff-320.png'),fullPage:true});
    await page.reload();await page.locator('#handoff-inbox').getByRole('button',{name:'補齊每一頁互動事件並交我補權限',exact:true}).click();
    assert.equal(await page.locator('input[data-step=owner-confirm]').isChecked(),false);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  }finally{await browser.close();}
});

test('notification opens its task from other filters and collaboration is editable independently of Owner',async()=>{const{browser,page}=await launch();try{await page.locator('[data-owner=claude]').click();await page.locator('#search').fill('no-results');await page.locator('#handoff-inbox').getByRole('button',{name:'補齊每一頁互動事件並交我補權限',exact:true}).click();assert.match(await page.locator('#task-detail .detail-id').innerText(),/ONE-C-20/);assert.equal(await page.locator('#search').inputValue(),'');await page.getByRole('button',{name:'編輯任務',exact:true}).click();assert.equal(await page.locator('#edit-participants').inputValue(),'joint');assert.match(await page.locator('#legacy-joint').textContent(),/不是執行Owner/);await page.locator('#edit-participants').selectOption('claude');await page.locator('#edit-owner').selectOption('claude');await page.locator('#task-form button[type=submit]').click();await page.locator('[data-owner=owner]').click();await page.locator('button[data-task=ONE-C-20]').click();assert.match(await page.locator('#task-detail .detail-id').innerText(),/執行：我/);const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem(KMTaskModel.KEY)).tasks.find(t=>t.id==='ONE-C-20'));assert.equal(saved.owner,'claude');assert.equal(saved.participants,'claude');}finally{await browser.close();}});
