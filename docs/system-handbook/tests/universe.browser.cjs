'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {PNG}=require(process.env.PNGJS_MODULE||'pngjs');
const architecture=require('../web/data/architecture.js');
const out=process.env.UNIVERSE_ARTIFACTS;
if(!out)throw Error('UNIVERSE_ARTIFACTS must point at a private output directory');
fs.mkdirSync(out,{recursive:true});
const url=pathToFileURL(path.resolve(__dirname,'../web/explore.html')).href;
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
async function readCanvas(canvas){return Buffer.from(await canvas.evaluate(el=>el.toDataURL('image/png').split(',')[1]),'base64');}
function pixels(bytes){const image=PNG.sync.read(bytes);let colored=0;const colors=new Set();for(let i=0;i<image.data.length;i+=4){const [r,g,b]=image.data.subarray(i,i+3);if(Math.max(r,g,b)-Math.min(r,g,b)>30&&Math.min(r,g,b)<180)colored++;colors.add([r>>3,g>>3,b>>3].join(','));}assert(colored>25,'Canvas has colored geometry, not just an empty grid');assert(colors.size>30,'Canvas has shaded rendered content');return {colored,colors:colors.size,width:image.width,height:image.height};}
async function launch(viewport,setup,options={}){
 const browser=await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE,headless:true});
 const context=await browser.newContext({viewport,deviceScaleFactor:1,...options}),page=await context.newPage(),errors=[],external=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(!r.url().startsWith('file:'))external.push(r.url());});
 if(setup)await setup(page);await page.goto(url);return {browser,context,page,errors,external};
}
const selection=(page,id)=>page.waitForSelector('#universe-selection[data-node="'+id+'"]');
const label=(page,id)=>page.locator('.universe-label[data-node="'+id+'"]');
for(const width of [1440,390,320])test('12-21 names and six-formula rules are shared by 3D, category and canvas at '+width,async()=>{
 const{browser,page,errors,external}=await launch({width,height:1000});
 try{
  await page.waitForSelector('#universe-ready[data-ready="true"]');
  await page.locator('#universe-node').selectOption('overseas-warehouses');await selection(page,'overseas-warehouses');
  const names=await page.locator('#universe-details').textContent();for(const name of ['WINIT US USWC','KM WINIT USWC','WINIT CA','AMZLG&S INC'])assert(names.includes(name),name);assert(!names.includes('Amazon FBA ABE2'));
  await page.locator('#universe-node').selectOption('suppliers');await selection(page,'suppliers');assert.match(await page.locator('#universe-details').textContent(),/CN侑鑫、TW勝一/);
  await page.locator('#universe-node').selectOption('order-calculations');await selection(page,'order-calculations');assert.match(await page.locator('#universe-details').textContent(),/原公司與跨公司同規則.*本月完工從T2、下月完工從T3/);
  pixels(await readCanvas(page.locator('#universe-stage canvas')));assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.screenshot({path:path.join(out,'rules-3d-'+width+'.png'),fullPage:true});
  await page.goto(pathToFileURL(path.resolve(__dirname,'../web/explore.html')).href+'?node=overseas-warehouses&mode=directory');assert.match(await page.locator('#inspector').textContent(),/KM WINIT USWC/);
  await page.screenshot({path:path.join(out,'network-directory-'+width+'.png'),fullPage:true});
  await page.goto(pathToFileURL(path.resolve(__dirname,'../web/index.html')).href+'?node=order-platform');await page.waitForFunction(()=>document.getElementById('selected-id').textContent==='order-platform');assert.match(await page.locator('#inspector-body').textContent(),/Platform Fulfilled＝站點庫存＋站點On the way/);
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 }finally{await browser.close();}
});
const centerLabel=(page,id)=>page.waitForFunction(node=>{
 const stage=document.getElementById('universe-stage'),target=stage.querySelector('.universe-label[data-node="'+node+'"]');
 return !target.hidden&&Math.abs(parseFloat(target.style.left)-stage.clientWidth/2)<4;
},id);

test('ONE exposes every principle, the complete source index and distinct cross-domain relationships',async()=>{
 const {browser,page,errors,external}=await launch({width:1440,height:1000});
 try{
  await page.waitForSelector('#universe-ready[data-ready="true"]');
  assert.equal(await page.locator('.brand').innerText(),'Kitchen Mama ONE\n暫用名稱 · 企業架構與作業指南');
  assert.equal(await page.locator('#universe-domain option').count(),8);assert.equal(await page.locator('#universe-node option').count(),architecture.nodes.length);
  await page.locator('#universe-node').selectOption('source-coverage');await selection(page,'source-coverage');
  const index=page.getByRole('navigation',{name:'原表逐列去向'});assert.equal(await index.locator('.universe-coverage-row').count(),14);
  await index.locator('button[data-node="shipping-calculations"]').click();await selection(page,'shipping-calculations');
  const children=page.getByRole('navigation',{name:'下層項目'});assert.equal(await children.locator('button[data-node]').count(),4);
  await children.locator('button[data-node="platform-sales"]').click();await selection(page,'platform-sales');assert.match(await page.locator('#universe-details').innerText(),/非活動日/);
  await page.locator('#universe-node').selectOption('profitability');await selection(page,'profitability');
  assert(await page.getByRole('navigation',{name:'規則／資料關聯'}).locator('button[data-node="sku-management"]').count());
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 }finally{await browser.close();}
});

test('the canonical canvas can render the expanded eight-step workflow with finite positions',async()=>{
 const {browser,page,errors,external}=await launch({width:1440,height:1000});
 try{
  await page.goto(pathToFileURL(path.resolve(__dirname,'../web/index.html')).href);
  await page.locator('#tab-flow').click();await page.waitForFunction(()=>document.getElementById('visible-count').textContent==='8 個節點');
  assert.equal(await page.locator('#graph canvas').count()>0,true);
  await page.screenshot({path:path.join(out,'workflow-1440.png'),fullPage:true});assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 }finally{await browser.close();}
});
for(const width of [1440,390,320])test('3D renders, frames and rotates at '+width,async()=>{
 const {browser,page,errors,external}=await launch({width,height:width===1440?900:844});
 try{
  await page.waitForSelector('#universe-ready[data-ready="true"]');await page.waitForFunction(()=>Number(document.getElementById('universe-stage').dataset.frame)>0);
  const canvas=page.locator('#universe-stage canvas'),first=await readCanvas(canvas);const stats=pixels(first);assert(stats.width>=300&&stats.height>=400);
  assert(await page.locator('#mode-universe').getAttribute('aria-pressed')==='true');assert(await page.locator('#directory-view').isHidden());
  const geometry=await page.evaluate(()=>({width:innerWidth,doc:document.documentElement.scrollWidth,labels:[...document.querySelectorAll('.universe-label:not([hidden])')].map(e=>{const r=e.getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height};})}));
  assert(geometry.doc<=geometry.width);for(const r of geometry.labels)assert(r.x>=0&&r.x+r.w<=geometry.width+1);
  assert.equal(await page.locator('.universe-label.is-primary:not([hidden])').count(),architecture.domainIds.length+1,'All seven principles and the root are labelled');
  for(let i=0;i<geometry.labels.length;i++)for(let j=i+1;j<geometry.labels.length;j++){const a=geometry.labels[i],b=geometry.labels[j];assert(!(a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y),'Visible labels do not overlap');}
  await page.screenshot({path:path.join(out,'3d-'+width+'.png'),fullPage:true});
  await page.locator('#universe-rotate').click();const frame=await page.locator('#universe-stage').getAttribute('data-frame');
  await page.waitForFunction(f=>Number(document.getElementById('universe-stage').dataset.frame)>Number(f)+1,frame);
  const second=await readCanvas(canvas);pixels(second);assert.notEqual(hash(first),hash(second),'Automatic rotation changes canvas pixels');
  await page.locator('#universe-rotate').click();await page.locator('#universe-reset').click();
  await page.locator('#universe-domain').selectOption('sites');await page.locator('#universe-node').selectOption('overseas-warehouses');
  assert.match(await page.locator('#universe-details').innerText(),/實際海外倉12個.*Warehouse name/);
  assert.match(await page.locator('#universe-details').innerText(),/WINIT US USWC/);
  assert.equal(await page.locator('#universe-details .command').getAttribute('href'),'index.html?node=overseas-warehouses');
  await centerLabel(page,'overseas-warehouses');const focusStats=pixels(await readCanvas(canvas));
  assert.equal(await label(page,'overseas-warehouses').textContent(),architecture.nodes.find(n=>n.id==='overseas-warehouses').label);
  assert(await page.locator('.universe-inspector').evaluate(el=>el.scrollWidth<=el.clientWidth));
  await page.screenshot({path:path.join(out,'3d-focus-'+width+'.png'),fullPage:true});
  await page.locator('#mode-directory').click();assert(await page.locator('#directory-view').isVisible());
  if(width===1440){
   await page.locator('#catalogue [data-node="companies"]').click();
   await page.locator('#catalogue [data-node="kt"]').click();
   assert.match(await page.locator('#inspector [data-section="questions"]').innerText(),/KT 有自己的銷售站點嗎/);
   assert.equal(await page.locator('#inspector [data-section="state"] .node-evidence-link').count(),1);
   await page.locator('#domains').getByRole('button',{name:/產品與供應管理/}).click();
   assert.equal(await page.locator('#inspector [data-section="blueprint"] .node-evidence-link').first().getAttribute('href'),architecture.sources.workbook.href);
  }
  await page.locator('#mode-universe').click();await centerLabel(page,'overseas-warehouses');pixels(await readCanvas(canvas));
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);console.log('PIXEL_CHECK '+width+' '+JSON.stringify({overview:stats,focus:focusStats}));
 }finally{await browser.close();}
});
test('label focus tweens, survives resize and recursive links select their canonical nodes',async()=>{
 const {browser,page}=await launch({width:1440,height:900});
 try{
  await page.waitForSelector('#universe-ready[data-ready="true"]');await label(page,'sites').waitFor({state:'visible'});
  const samples=await label(page,'sites').evaluate(el=>new Promise(resolve=>{
   const canvas=el.closest('#universe-stage'),start=performance.now(),xs=[parseFloat(el.style.left)];
   el.click();
   function track(now){xs.push(parseFloat(el.style.left));if(now-start<800)requestAnimationFrame(track);else resolve({xs,center:canvas.clientWidth/2});}
   requestAnimationFrame(track);
  }));
  assert(Math.abs(samples.xs[0]-samples.center)>20,'The original label was away from the center');
  assert(samples.xs.some(x=>Math.abs(x-samples.xs[0])>6&&Math.abs(x-samples.center)>6),'Focus passes through intermediate positions');
  await selection(page,'sites');await centerLabel(page,'sites');
  await page.setViewportSize({width:1080,height:760});await centerLabel(page,'sites');
  const children=page.getByRole('navigation',{name:'下層項目'});
  for(const id of ['operation-user-guide','guide-basics'])await children.locator('button[aria-controls="universe-children-'+id+'"]').click();
  assert.equal(await children.locator('#universe-children-inventory button[data-node="warehouse-account"]').count(),1);
  const toggle=children.locator('button[aria-controls="universe-children-inventory"]');
  assert.equal(await toggle.getAttribute('aria-expanded'),'false');await toggle.press('Enter');assert.equal(await toggle.getAttribute('aria-expanded'),'true');
  await children.locator('button[data-node="warehouse-account"]').click();
  await selection(page,'warehouse-account');await centerLabel(page,'warehouse-account');
  assert(await page.locator('#universe-details h2').evaluate(el=>document.activeElement===el));
  await page.getByRole('navigation',{name:'上層項目'}).locator('button[data-node="inventory"]').click();await selection(page,'inventory');
  await page.locator('#universe-node').selectOption('request-po');
  assert.deepEqual(await page.getByRole('navigation',{name:'流程關聯'}).locator('button').evaluateAll(els=>els.map(el=>el.dataset.node)),['ai-plan','production']);
  await page.getByRole('navigation',{name:'流程關聯'}).locator('button[data-node="production"]').click();await selection(page,'production');
 }finally{await browser.close();}
});
for(const width of [1440,390])test('reduced motion focuses on the first rendered frame; the galaxy core is pickable at '+width,async()=>{
 const {browser,page,errors,external}=await launch({width,height:width===1440?900:844},null,{reducedMotion:'reduce'});
 try{
  await page.waitForSelector('#universe-ready[data-ready="true"]');
  assert(await page.locator('#universe-rotate').isDisabled());
  const coreLabel=label(page,architecture.rootId);await coreLabel.waitFor({state:'visible'});
  const position=await coreLabel.evaluate(el=>new Promise(resolve=>{
   const stage=el.closest('#universe-stage');el.click();
   requestAnimationFrame(()=>resolve({x:parseFloat(el.style.left),center:stage.clientWidth/2}));
  }));
  assert(Math.abs(position.x-position.center)<2);
  const canvas=page.locator('#universe-stage canvas'),bounds=await canvas.boundingBox();
  const point={x:bounds.x+bounds.width/2,y:bounds.y+bounds.height/2};
  await page.mouse.move(point.x,point.y);assert.equal(await canvas.evaluate(el=>el.style.cursor),'pointer');
  await page.mouse.click(point.x,point.y);await selection(page,architecture.rootId);
  const bytes=await readCanvas(canvas),stats=pixels(bytes);assert(stats.colored>300,'The focused galaxy contains visible color');
  const bitmap=PNG.sync.read(bytes),index=(Math.floor(bitmap.height/2)*bitmap.width+Math.floor(bitmap.width/2))*4;
  assert(bitmap.data[index]-bitmap.data[index+1]>70,'The galaxy core renders at the pickable center');
  await canvas.screenshot({path:path.join(out,'galaxy-focus-'+width+'.png')});
  console.log('PIXEL_CHECK reduced-motion '+width+' '+JSON.stringify(stats));
  await page.emulateMedia({reducedMotion:'no-preference'});await page.waitForFunction(()=>!document.getElementById('universe-rotate').disabled);
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 }finally{await browser.close();}
});
test('node selection, keyboard rotation and scene export work without data writes',async()=>{
 const {browser,page,errors,external}=await launch({width:1440,height:900});
 try{
  await page.waitForSelector('#universe-ready[data-ready="true"]');
  await page.locator('#universe-node').selectOption('request-po');assert.match(await page.locator('#universe-details [data-section="state"]').innerText(),/不是跨 Series 單一交易/);
  assert.equal(await page.locator('#universe-details a[href$="#wf-surplus-resolution-20261216"]').count(),1);
  await page.locator('#universe-node').selectOption('order-calculations');await selection(page,'order-calculations');
  assert.match(await page.locator('#universe-details [data-section="decisions"]').innerText(),/原公司與跨公司同規則.*本月完工從T2、下月完工從T3/);
  await page.locator('#universe-node').selectOption('request-po');await selection(page,'request-po');
  const blueprint=page.locator('#universe-details [data-section="blueprint"]');
  assert.equal(await blueprint.locator('h3').textContent(),'藍圖規則／流程');
  assert.match(await blueprint.locator('.node-evidence').first().textContent(),/Owner 藍圖說明/);
  assert.equal(await blueprint.locator('.node-evidence-link').first().getAttribute('href'),architecture.sources.workbook.href);
  assert.equal(await page.locator('#universe-details [data-section="state"] [data-kind="blueprint"]').count(),0);
  const canvas=page.locator('#universe-stage canvas'),before=await readCanvas(canvas);await canvas.press('ArrowRight');await page.waitForTimeout(300);assert.notEqual(hash(before),hash(await readCanvas(canvas)));
  const download=page.waitForEvent('download');await page.locator('#universe-image').click();const d=await download;await d.saveAs(path.join(out,'scene-export.png'));pixels(fs.readFileSync(path.join(out,'scene-export.png')));
  assert.deepEqual(await page.evaluate(()=>Object.keys(localStorage)),[]);assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 }finally{await browser.close();}
});
test('unavailable WebGL presents an explicit fallback and usable two-dimensional view',async()=>{
 const {browser,page,errors}=await launch({width:390,height:844},p=>p.addInitScript(()=>{const original=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(type,...args){return /^webgl/.test(type)?null:original.call(this,type,...args);};}));
 try{await page.waitForSelector('#universe-error:not([hidden])');assert.match(await page.locator('#universe-error').innerText(),/無法顯示 3D/);await page.locator('#mode-directory').click();assert(await page.locator('#directory-view').isVisible());assert.deepEqual(errors,[]);}finally{await browser.close();}
});

for(const width of [1440,390])test('Universal KM index exposes the agreed blueprint at '+width,async()=>{
 const {browser,page,errors,external}=await launch({width,height:900});
 try{
  await page.goto(pathToFileURL(path.resolve(__dirname,'../web/index.html')).href+'?node=request-po');
  await page.waitForFunction(version=>document.getElementById('architecture-version').textContent.includes(version),architecture.version);
  if(width<640)await page.locator('#toggle-nav').click();
  const link=page.locator('#sidebar a[href$="#wf-surplus-resolution-20261216"]');
  assert(await link.isVisible());assert.match(await link.getAttribute('title'),/尚未實作/);
  assert.match(await page.locator('#inspector-body [data-section="state"]').textContent(),/不是跨 Series 單一交易/);
  assert.equal(await page.locator('#inspector-body [data-section="blueprint"] .node-evidence-link').first().getAttribute('href'),architecture.sources.workbook.href);
  const bounds=await link.evaluate(el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,width:innerWidth};});
  assert(bounds.left>=0&&bounds.right<=bounds.width);
  await page.screenshot({path:path.join(out,'index-'+width+'.png'),fullPage:true});
  if(width<640)await page.locator('#toggle-nav').click();
  await page.locator('#tab-report').click();
  const adopted=page.locator('[data-report-section="decisions"]'),blueprint=page.locator('[data-report-section="blueprint"]');
  assert.match(await adopted.innerText(),/原公司與跨公司同規則.*本月完工從T2、下月完工從T3/);
  assert.match(await adopted.innerText(),/同一實體倉.*庫存帳按公司分開/);
  assert.match(await blueprint.innerText(),/PO Receive|接收 PO/);
  assert(await adopted.getByRole('link',{name:'來源',exact:true}).count()>0);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await adopted.scrollIntoViewIfNeeded();
  await page.screenshot({path:path.join(out,'report-decisions-'+width+'.png')});
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 }finally{await browser.close();}
});

for(const width of [1440,390])test('local standards navigation and fixed typography at '+width,async()=>{
 const {browser,page,errors,external}=await launch({width,height:900});
 try{
  await page.getByRole('link',{name:'版式標準'}).click();
  assert(await page.getByText('本機展示基準 v1 · 工程提議').isVisible());
  assert.match(await page.locator('.standards-scope').textContent(),/尚未經 Owner 核准/);
  assert.equal(await page.locator('tbody tr').count(),9);
  const sizes=await page.locator('tbody tr [class^="km-"]').evaluateAll(els=>els.map(el=>getComputedStyle(el).fontSize));
  assert.deepEqual(sizes,['32px','24px','20px','18px','16px','14px','16px','14px','12px']);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.screenshot({path:path.join(out,'standards-'+width+'.png'),fullPage:true});
  await page.getByRole('link',{name:'架構探索'}).click();await page.waitForSelector('#universe-ready[data-ready="true"]');
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 }finally{await browser.close();}
});

test('round 5c541d60 corrections reach the category view, 3D panel, canvas, search and export without data writes',async()=>{
 const {browser,page,errors,external}=await launch({width:1440,height:1000});
 try{
  await page.waitForSelector('#universe-ready[data-ready="true"]');
  await page.locator('#universe-node').selectOption('receiving');await selection(page,'receiving');
  const refs=await page.getByRole('navigation',{name:'規則／資料關聯'}).locator('button[data-node]').evaluateAll(els=>els.map(el=>el.dataset.node));
  for(const id of ['inventory','production','returns'])assert(refs.includes(id),'3D reference '+id);
  assert.match(await page.locator('#universe-details').textContent(),/PO、生產與工廠收貨/);
  await page.locator('#universe-node').selectOption('request-po');await selection(page,'request-po');
  assert.match(await page.locator('#universe-details').textContent(),/12-17 最新：正式 app 前端 5c541d60/);
  assert(await page.locator('#universe-details a[href$="#release-5c541d60-20261217"]').count()>0,'release28 source link');
  await page.locator('#mode-directory').click();assert(await page.locator('#directory-view').isVisible());
  await page.locator('#domains').getByRole('button',{name:/營運工作流、審批與任務/}).click();
  await page.locator('#catalogue').getByRole('button',{name:/收貨與入庫/}).click();
  const relations=page.getByRole('navigation',{name:'項目關聯'});
  for(const id of ['production','returns','inventory'])assert.equal(await relations.locator('a[href="#'+id+'"]').count(),1,'category relation '+id);
  await relations.locator('a[href="#production"]').click();assert.equal(await page.locator('#inspector h2').textContent(),'PO、生產與工廠收貨');
  await page.locator('#domains').getByRole('button',{name:/營運工作流、審批與任務/}).click();await page.locator('#search').fill('review');
  assert(await page.locator('#catalogue').getByRole('button',{name:/活動建立、監控與 Review/}).count());
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);assert.deepEqual(await page.evaluate(()=>Object.keys(localStorage)),[]);
  await page.goto(pathToFileURL(path.resolve(__dirname,'../web/index.html')).href+'?node=sku-management');
  await page.waitForFunction(()=>document.getElementById('selected-id').textContent==='sku-management');
  const canvasText=await page.locator('#inspector-body').textContent();
  assert.match(canvasText,/待核對/);assert.match(canvasText,/原列於「權威、紀錄與快照」/);
  await page.locator('#node-search').fill('2026-12-17 主檔唯讀快照');
  const download=page.waitForEvent('download');await page.locator('#export-button').click();const d=await download;
  const exported=JSON.parse(fs.readFileSync(await d.path(),'utf8'));
  assert.equal(exported.schema,'UNIVERSAL_KM_NOTES_V1');assert.equal(exported.architectureVersion,architecture.version);assert.deepEqual(exported.notes,[]);
  const keys=await page.evaluate(()=>Object.keys(localStorage));assert(keys.every(k=>k==='universal-km.canvas.workspace.v1'),keys.join(','));
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 }finally{await browser.close();}
});

// c9884669 local preview: relationship reading labels are the same in the category view, the 3D side panel and the no-WebGL side panel.
const expectedNames=id=>Object.fromEntries(architecture.relationships.filter(r=>r[0]===id||r[1]===id).map(r=>[r[0]===id?r[1]:r[0],r[2]]));
const panelNames=page=>page.getByRole('navigation',{name:'規則／資料關聯'}).locator('button[data-node]').evaluateAll(els=>Object.fromEntries(els.map(el=>[el.dataset.node,(el.querySelector('.relation-name')||{}).textContent||''])));
const categoryNames=page=>page.getByRole('navigation',{name:'項目關聯'}).locator('a[data-relation]').evaluateAll(els=>Object.fromEntries(els.map(el=>[el.getAttribute('href').slice(1),el.querySelector('.relation-name').textContent])));
async function allPanelNames(page){
 // Walk every node through the keyboard-accessible picker and read the side panel (same code path with or without WebGL).
 return page.evaluate(()=>{const select=document.getElementById('universe-node'),out={};
  for(const option of [...select.options]){if(option.value==='global-marketplace-warehouse')continue;select.value=option.value;select.dispatchEvent(new Event('change'));
   const nav=[...document.querySelectorAll('#universe-details nav')].find(n=>n.getAttribute('aria-label')==='規則／資料關聯');
   out[option.value]=nav?Object.fromEntries([...nav.querySelectorAll('button[data-node]')].map(b=>[b.dataset.node,(b.querySelector('.relation-name')||{}).textContent||''])):{};}
  return out;});
}
async function assertNamesFit(page,selector){
 const boxes=await page.locator(selector).evaluateAll(els=>els.map(el=>{const name=el.querySelector('.relation-name'),label=[...el.children].find(c=>c!==name&&c.tagName==='SPAN');
  const r=name.getBoundingClientRect(),l=label?label.getBoundingClientRect():null,host=el.closest('nav').getBoundingClientRect();
  return {name:{x:r.x,y:r.y,w:r.width,h:r.height},label:l&&{x:l.x,y:l.y,w:l.width,h:l.height},host:{x:host.x,w:host.width},vis:getComputedStyle(name).visibility,disp:getComputedStyle(name).display};}));
 assert(boxes.length>0,'names rendered for '+selector);
 for(const b of boxes){
  assert(b.name.w>0&&b.name.h>0&&b.vis==='visible'&&b.disp!=='none','name is visible');
  assert(b.name.x>=b.host.x-1&&b.name.x+b.name.w<=b.host.x+b.host.w+1,'name stays inside its panel');
  if(b.label){const a=b.name,c=b.label;assert(!(a.x<c.x+c.w-0.5&&a.x+a.w>c.x+0.5&&a.y<c.y+c.h-0.5&&a.y+a.h>c.y+0.5),'name does not overlap the node label');}
 }
}
for(const width of [1440,390,320])test('relationship names match across category view and 3D side panel at '+width,async()=>{
 const {browser,page,errors,external}=await launch({width,height:width===1440?900:844});
 try{
  await page.waitForSelector('#universe-ready[data-ready="true"]');
  if(width===1440){
   const all=await allPanelNames(page);assert.equal(Object.keys(all).length,architecture.nodes.length-1);
   for(const n of architecture.nodes.filter(n=>n.id!=='global-marketplace-warehouse'))assert.deepEqual(all[n.id],expectedNames(n.id),'3D panel names for '+n.id);
  }
  await page.locator('#universe-node').selectOption('receiving');await selection(page,'receiving');
  assert.deepEqual(await panelNames(page),expectedNames('receiving'));
  assert.equal(await page.locator('#universe-details button[data-node="production"] .relation-name').textContent(),'收貨分工');
  await assertNamesFit(page,'#universe-details nav[aria-label="規則／資料關聯"] button[data-relation]');
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.getByRole('navigation',{name:'規則／資料關聯'}).scrollIntoViewIfNeeded();
  await page.screenshot({path:path.join(out,'names-3d-'+width+'.png'),fullPage:width!==1440});
  await page.getByRole('navigation',{name:'規則／資料關聯'}).screenshot({path:path.join(out,'names-3d-panel-'+width+'.png')});
  await page.locator('#universe-details button[data-node="production"]').click();await selection(page,'production');
  assert.equal(await page.locator('#universe-details button[data-node="receiving"] .relation-name').textContent(),'收貨分工','same name from the other end');
  await page.locator('#mode-directory').click();assert(await page.locator('#directory-view').isVisible());
  await page.locator('#domains').getByRole('button',{name:/營運工作流、審批與任務/}).click();
  await page.locator('#catalogue').getByRole('button',{name:/收貨與入庫/}).click();
  assert.deepEqual(await categoryNames(page),expectedNames('receiving'),'category view names equal the data');
  await assertNamesFit(page,'#inspector nav[aria-label="項目關聯"] a[data-relation]');
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.getByRole('navigation',{name:'項目關聯'}).scrollIntoViewIfNeeded();
  await page.screenshot({path:path.join(out,'names-category-'+width+'.png'),fullPage:width!==1440});
  await page.getByRole('navigation',{name:'項目關聯'}).screenshot({path:path.join(out,'names-category-nav-'+width+'.png')});
  // Hierarchy/flow links in the category view carry no relationship name.
  assert.equal(await page.getByRole('navigation',{name:'項目關聯'}).locator('a:not([data-relation]) .relation-name').count(),0);
  if(width===1440){
   for(const [domainName,item,id] of [[/營運洞察、風險預警與 AI 協作/,/SKU 站點成本與獲利/,'profitability'],[/營運工作流、審批與任務/,/Shipment 與在途/,'shipment'],[/系統、資料與統一視覺準則/,/角色與動作/,'roles']]){
    await page.locator('#domains').getByRole('button',{name:domainName}).click();await page.locator('#catalogue').getByRole('button',{name:item}).first().click();
    assert.equal(await page.locator('#inspector h2').textContent(),architecture.nodes.find(n=>n.id===id).label);
    assert.deepEqual(await categoryNames(page),expectedNames(id),'category names for '+id);
   }
  }
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);assert.deepEqual(await page.evaluate(()=>Object.keys(localStorage)),[]);
 }finally{await browser.close();}
});
for(const width of [390,320])test('without WebGL the side panel and category view show the same relationship names at '+width,async()=>{
 const {browser,page,errors,external}=await launch({width,height:844},p=>p.addInitScript(()=>{const original=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(type,...args){return /^webgl/.test(type)?null:original.call(this,type,...args);};}));
 try{
  await page.waitForSelector('#universe-error:not([hidden])');assert.match(await page.locator('#universe-error').innerText(),/無法顯示 3D/);
  assert.equal(await page.locator('#universe-stage canvas').count(),0,'no WebGL canvas was attached');
  const all=await allPanelNames(page);for(const n of architecture.nodes.filter(n=>n.id!=='global-marketplace-warehouse'))assert.deepEqual(all[n.id],expectedNames(n.id),'fallback panel names for '+n.id);
  await page.locator('#universe-node').selectOption('eta');
  assert.equal(await page.locator('#universe-details button[data-node="shipment"] .relation-name').textContent(),'在途顯示');
  await assertNamesFit(page,'#universe-details nav[aria-label="規則／資料關聯"] button[data-relation]');
  await page.getByRole('navigation',{name:'規則／資料關聯'}).scrollIntoViewIfNeeded();
  await page.screenshot({path:path.join(out,'names-fallback-panel-'+width+'.png'),fullPage:true});
  await page.locator('#mode-directory').click();assert(await page.locator('#directory-view').isVisible());
  await page.locator('#domains').getByRole('button',{name:/商業規則與供應鏈計算/}).click();
  await page.locator('#catalogue').getByRole('button',{name:/在途時間分段/}).click();
  assert.deepEqual(await categoryNames(page),expectedNames('eta'));
  await assertNamesFit(page,'#inspector nav[aria-label="項目關聯"] a[data-relation]');
  await page.getByRole('navigation',{name:'項目關聯'}).scrollIntoViewIfNeeded();
  await page.screenshot({path:path.join(out,'names-fallback-category-'+width+'.png'),fullPage:true});
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 }finally{await browser.close();}
});
test('clicking a scene object changes the selection and the side panel',async()=>{
 const {browser,page,errors,external}=await launch({width:1440,height:900},null,{reducedMotion:'reduce'});
 try{
  await page.waitForSelector('#universe-ready[data-ready="true"]');await page.waitForFunction(()=>Number(document.getElementById('universe-stage').dataset.frame)>0);
  assert.equal(await page.locator('#universe-selection').getAttribute('data-node'),architecture.rootId);
  const canvas=page.locator('#universe-stage canvas'),before=await readCanvas(canvas);
  // Primary labels sit just above their box; probe below each label until the pointer reports a pickable object, then click there.
  const targets=await page.locator('.universe-label.is-primary:not([hidden])').evaluateAll(els=>els.filter(el=>el.dataset.node!=='km').map(el=>{const r=el.getBoundingClientRect();return {id:el.dataset.node,x:r.x+r.width/2,y:r.bottom};}));
  let clicked=null;
  for(const t of targets){for(const dy of [6,12,18,26]){await page.mouse.move(t.x,t.y+dy);if(await canvas.evaluate(el=>el.style.cursor)==='pointer'){await page.mouse.click(t.x,t.y+dy);clicked=t;break;}}if(clicked)break;}
  assert(clicked,'a domain box is pickable below its label');
  await page.waitForFunction(root=>document.getElementById('universe-selection').dataset.node!==root,architecture.rootId);
  const picked=await page.locator('#universe-selection').getAttribute('data-node');
  assert(architecture.domainIds.includes(picked),'click selected a domain box: '+picked);
  assert.equal(await page.locator('#universe-details h2').textContent(),architecture.nodes.find(n=>n.id===picked).label);
  await page.waitForFunction(f=>Number(document.getElementById('universe-stage').dataset.frame)>Number(f),await page.locator('#universe-stage').getAttribute('data-frame'));
  const after=await readCanvas(canvas);pixels(after);assert.notEqual(hash(before),hash(after),'selection changes the rendered scene');
  console.log('CLICK_SELECT '+JSON.stringify({probe:clicked,picked}));
  await page.screenshot({path:path.join(out,'click-select-1440.png')});
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 }finally{await browser.close();}
});
