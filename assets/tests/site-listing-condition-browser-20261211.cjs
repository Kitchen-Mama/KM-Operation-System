'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {extract}=require('./fixtures/po-main-frontend-extract.cjs');
const root=path.resolve(__dirname,'../..'),read=p=>fs.readFileSync(path.join(root,p),'utf8');
const {chromium}=require(require.resolve('playwright',{paths:[process.env.KM_NODE_MODULES]}));
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true}),out=path.join(root,'output/live-v10-20261211/screenshots');fs.mkdirSync(out,{recursive:true});let checks=0;
 try{for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:960}});await page.route('**/*',r=>r.abort());
  await page.setContent('<main id="ops-section">'+read('assets/html/pages/inventory-replenishment.html')+'</main>');
  for(const p of ['assets/css/base.css','assets/css/components.css','assets/css/pages/fc-overview.css','assets/css/pages/inventory-replenishment.css'])await page.addStyleTag({content:read(p)});
  await page.evaluate(()=>{document.querySelector('#replen-add-sku-modal').classList.add('is-open');document.querySelector('#replen-add-sku').value='CO1100-R';document.querySelector('#replen-add-site-sku').value='CO1100-R-LN';});
  await page.selectOption('#replen-add-condition','LIKE_NEW');
  const form=await page.evaluate(()=>{const modal=document.querySelector('#replen-add-sku-modal'),select=document.querySelector('#replen-add-condition'),label=select.previousElementSibling;return{value:select.value,options:[...select.options].map(o=>o.value),fits:modal.scrollWidth<=modal.clientWidth+1,labelFits:label.getBoundingClientRect().right<=modal.getBoundingClientRect().right,inside:modal.getBoundingClientRect().left>=0&&modal.getBoundingClientRect().right<=innerWidth};});
  assert.deepEqual(form,{value:'LIKE_NEW',options:['NEW','LIKE_NEW'],fits:true,labelFits:true,inside:true});checks+=5;
  await page.screenshot({path:path.join(out,'condition-add-'+width+'.png')});
  await page.setContent('<main><div id="labels"></div></main>');
  const source=read('assets/js/pages/fc-summary.js'),names=['_fcEscapeHtml','fcListingLabel_','fcRowIdentityKey','_fcUp','fcBuildRegularWriteRows'];
  await page.addScriptTag({content:'var REG_MONTH_KEYS=["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];\n'+extract(source,n=>names.includes(n),()=>false).map(x=>x.text).join('\n')});
  const result=await page.evaluate(()=>{
   const n={year:2027,company:'KM',country:'US',marketplace:'Shopify',sku:'CO1100-R',marketplaceSkuId:'N',siteSku:'CO1100-R',inventoryCondition:'NEW'},l={...n,marketplaceSkuId:'L',siteSku:'CO1100-R-LN',inventoryCondition:'LIKE_NEW'};
   document.querySelector('#labels').innerHTML=[n,l].map(r=>'<p>'+fcListingLabel_(r)+'</p>').join('');
   return{different:fcRowIdentityKey(n)!==fcRowIdentityKey(l),rows:fcBuildRegularWriteRows([n,l].map(identity=>({identity,base:{months:Array(12).fill(11)},months:{0:5}}))),labels:document.querySelector('#labels').innerText};
  });
  assert(result.different);assert.deepEqual(result.rows.map(r=>r.marketplace_sku_id),['N','L']);assert.deepEqual(result.rows.map(r=>r.feb),[11,11]);assert(result.labels.includes('CO1100-R-LN (Like New)'));checks+=4;await page.close();
 }}finally{await browser.close();}
 console.log('SITE_LISTING_BROWSER_PASS '+checks+' network_requests=0 business_writes=0');
})().catch(e=>{console.error(e);process.exitCode=1;});
