'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {extract}=require('./fixtures/po-main-frontend-extract.cjs');
const root=path.resolve(__dirname,'../..'),read=p=>fs.readFileSync(path.join(root,p),'utf8');
const runtime=process.env.KM_NODE_MODULES;
assert(runtime,'Set KM_NODE_MODULES to the bundled dependency directory');
const {chromium}=require(require.resolve('playwright',{paths:[runtime]}));
function escapeForFixture(v){const el=document.createElement('span');el.textContent=String(v);return el.innerHTML.replace(/"/g,'&quot;').replace(/'/g,'&#39;');}
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});let checks=0;
 const out=path.join(root,'output/live-v7-20261210/screenshots');fs.mkdirSync(out,{recursive:true});
 try{for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:900}});await page.route('**/*',r=>r.abort());
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.setContent('<main id="ops-section" style="padding:24px"><div class="replen-card" style="width:210px;max-width:100%"><h4>3rd Party Stock</h4><div id="stock"></div></div></main>');
  for(const p of ['assets/css/base.css','assets/css/components.css','assets/css/pages/inventory-replenishment.css','assets/css/pages/warehouse-allocation.css'])await page.addStyleTag({content:read(p)});
  await page.addScriptTag({content:'var escapeReplenHtml='+escapeForFixture.toString()+';\n'+extract(read('assets/js/pages/inventory-replenishment.js'),n=>n==='_irSiteOverseasDetail_',()=>false)[0].text});
  const result=await page.evaluate(()=>{
   const audit={qty:41,rows:[{warehouseId:'A',warehouseName:'KM AMZLG&S INC',qty:25,poolQty:100,perSite:{shop:25,target:75},unallocatedQty:0},{warehouseId:'B',warehouseName:'KM WINIT USWC',qty:16,poolQty:100,perSite:{shop:16,target:84},unallocatedQty:0}],siteKeys:['shop','target'],labels:{shop:'Shopify',target:'Target Plus'},poolQty:200,siteTotals:{shop:41,target:159},unallocatedQty:0,receiversComplete:true,policyConfirmed:true};
   document.querySelector('#stock').innerHTML=_irSiteOverseasDetail_({audit});
   const rows=[...document.querySelectorAll('.replen-tp-wh')];
   return {names:rows.map(r=>r.querySelector('.replen-card__label').textContent),values:rows.map(r=>r.querySelector('.replen-card__value').textContent),total:document.querySelector('.replen-tp-total .replen-card__value').textContent,
    overlap:rows.some(r=>r.querySelector('.replen-card__label').getBoundingClientRect().right>r.querySelector('.replen-card__value').getBoundingClientRect().left),tables:document.querySelectorAll('table').length,overflow:document.documentElement.scrollWidth>innerWidth,text:document.body.innerText};
  });
  assert.deepEqual(result.values,['25','16']);checks++;assert.equal(result.total,'41');checks++;assert.deepEqual(result.names,['KM AMZLG&S INC','KM WINIT USWC']);checks++;
  assert.equal(result.overlap,false);checks++;assert.equal(result.tables,0);checks++;assert.equal(result.overflow,false);checks++;
  assert.doesNotMatch(result.text,/Missing Forecast|sales demand basis|Shared stock remains/);checks++;assert.deepEqual(errors,[]);checks++;
  await page.screenshot({path:path.join(out,'stock-'+width+'.png')});
  const pending=await page.evaluate(()=>{document.querySelector('#stock').innerHTML=_irSiteOverseasDetail_({reason:'DAILY_ALLOCATION_DEMAND_UNKNOWN: km||us||target',physical:[{warehouseId:'A',warehouseName:'KM AMZLG&S INC',qty:100}]});return document.querySelector('#stock').innerText;});
  assert.match(pending,/--/);assert.doesNotMatch(pending,/100|Missing Forecast/);checks+=2;
  await page.close();
 }}finally{await browser.close();}
 console.log('LIVE_V7_STOCK_BROWSER_PASS '+checks+' network_writes=0');
})().catch(e=>{console.error(e);process.exitCode=1;});
