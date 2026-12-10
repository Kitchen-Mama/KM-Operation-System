'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),Module=require('node:module');
const runtime=process.env.KM_NODE_MODULES||'C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1130-87-0_26.1130.87.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules';
const {chromium}=require(require.resolve('playwright',{paths:[runtime]}));
const file=path.resolve('assets/tests/po-main-backend-transactions.test.cjs'),text=fs.readFileSync(file,'utf8'),m=new Module(file,module);
m.filename=file;m.paths=module.paths;m._compile(text.slice(0,text.indexOf("\ntest('non-full"))+'\nmodule.exports={host,approved,convert};',file);
const {host,approved,convert}=m.exports;
const read=p=>fs.readFileSync(p,'utf8'),out=path.resolve('output/po-edit-repair-20261210');fs.mkdirSync(out,{recursive:true});
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});let checks=0;
 const check=(value,message)=>{assert(value,message);checks++;};
 try{for(const width of [1440,390]){
  const h=host(),ro=approved(h);convert(h,ro);const po=h.rows('purchase_orders')[0],id=po.purchase_order_id;
  const linesBefore=JSON.stringify(h.tables.purchase_order_lines.grid),page=await browser.newPage({viewport:{width,height:1000}}),errors=[],requests=[],dialogs=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('dialog',async d=>{dialogs.push(d.message());await d.accept();});
  await page.route('**/*',r=>{requests.push(r.request().url());return r.abort();});
  let legacy=false,writes=0;
  await page.exposeFunction('writeHeader',payload=>{writes++;return legacy?{updated_fields:['inspection_date']}:JSON.parse(JSON.stringify(h.c.handleUpdatePurchaseOrderHeader_(payload).data));});
  await page.exposeFunction('readFixture',()=>({success:true,data:{purchaseOrders:h.rows('purchase_orders').map(raw=>({raw})),
   detailsByPurchaseOrderId:{[id]:{lines:h.rows('purchase_order_lines').map(raw=>({raw,remainingQty:raw.remaining_qty}))}},
   skuDetails:[],warehouses:[{warehouseId:'FACTORY-A',warehouseName:'Offline Factory'}]}}));
  await page.setContent('<!doctype html><html><body>'+read('assets/html/pages/purchase-order-overview.html')+'</body></html>');
  for(const css of ['assets/css/base.css','assets/css/components.css','assets/css/pages/procurement.css'])await page.addStyleTag({content:read(css)});
  await page.addScriptTag({content:read('assets/js/api/operation-system-db-api.js')});
  await page.evaluate(()=>{
   Object.assign(window.KM.DB,{isScopedReadEligible:()=>true,envId:()=> 'sandbox:offline',getPurchaseOrders:()=>[],getPurchaseOrderLines:()=>[],getSkuDetails:()=>[],getWarehouses:()=>[],
    updatePurchaseOrderHeader:payload=>window.writeHeader(payload)});
   window.KM.api={workspaceApiActive:()=>true,getWorkspace:()=>window.readFixture()};
  });
  await page.addScriptTag({content:read('assets/js/pages/purchase-order-overview.js')});
  await page.evaluate(()=>window.initPurchaseOrderOverviewPage());
  const card=page.locator('[id="po-card-'+id+'"]');await card.waitFor();
  await card.getByRole('button',{name:'Save',exact:true}).click();
  const modal=page.locator('#po-modal');await modal.waitFor();
  await modal.locator('[data-f="po_no"]').fill('RCKM261201');
  await modal.locator('[data-f="supplier_expected_ready_date"]').fill('2027-01-05');
  await modal.locator('[data-f="inspection_date"]').fill('2027-01-04');
  check(await modal.locator('.pc-modal').evaluate(el=>el.getBoundingClientRect().width<=innerWidth),'editor fits '+width);
  await page.screenshot({path:path.join(out,'edit-'+width+'.png'),fullPage:true});
  await modal.getByRole('button',{name:'Save',exact:true}).click();await modal.waitFor({state:'detached'});
  const saved=h.rows('purchase_orders')[0];check(saved.po_no==='RCKM261201','Factory PO number persisted');
  check(saved.supplier_expected_ready_date==='2027-01-05','supplier ready date persisted');
  check(saved.inspection_date==='2027-01-04','inspection date persisted');
  check(writes===1,'exactly one save');check(JSON.stringify(h.tables.purchase_order_lines.grid)===linesBefore,'no quantity/line changes');
  check(saved.order_status==='draft','Save never sends or confirms PO');
  check((await card.innerText()).includes('RCKM261201'),'readback renders actual DB value');
  check(dialogs.length===0,'no failure dialogs on real successful save');
  legacy=true;await card.getByRole('button',{name:'Save',exact:true}).click();
  await modal.locator('[data-f="po_no"]').fill('UNSUPPORTED-LEGACY');await modal.getByRole('button',{name:'Save',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#po-modal .pc-btn--primary').disabled===false);
  check(await modal.isVisible(),'legacy ACK never dismisses editor as saved');
  check(dialogs.some(s=>s.includes('did not confirm')),'unsupported backend fields are explicit');
  check(h.rows('purchase_orders')[0].po_no==='RCKM261201','legacy refusal does not fake DB changes');
  check(errors.length===0,errors.join(';'));check(requests.length===0,'zero outbound traffic');
  await page.screenshot({path:path.join(out,'legacy-refusal-'+width+'.png'),fullPage:true});await page.close();
 }}finally{await browser.close();}
 console.log('PO_EDIT_REPAIR_BROWSER_PASS '+checks+' real offline GS writes; zero external/business production requests');
})().catch(e=>{console.error(e);process.exitCode=1;});
