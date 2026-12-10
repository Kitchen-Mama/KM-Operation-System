'use strict';
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const runtime = process.env.KM_NODE_MODULES || 'C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1130-87-0_26.1130.87.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules';
const { chromium } = require(require.resolve('playwright', { paths: [runtime] }));
const out = path.resolve('output/shipment-warehouse-code-20261209'); fs.mkdirSync(out, { recursive: true });
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true }); let checks = 0;
  const check = (v, name) => { assert(v, name); checks++; };
  try {
    for (const width of [1440, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 1000 } }), errors = [], requests = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.route('**/*', r => { requests.push(r.request().url()); return r.abort(); });
      await page.setContent('<main style="padding:12px;font-family:Arial"></main>');
      for (const f of ['assets/css/base.css', 'assets/css/pages/shipping-history.css', 'assets/css/responsive-foundation.css']) await page.addStyleTag({ content: fs.readFileSync(f,'utf8') });
      await page.addScriptTag({ content: 'window.KM={DB:{}};' + fs.readFileSync('assets/js/pages/shipping-history.js','utf8') });
      await page.evaluate(() => {
        const w=(id,code,name,extra={})=>({warehouseId:id,warehouseCode:code,warehouseName:name,company:'KM',country:'US',warehouseType:'FBA',marketplace:'Amazon',isActive:true,...extra});
        window.warehouses=[w('A','ONT8','Ontario'),w('B','LAX9','Los Angeles'),w('C','DUP','Duplicate One'),w('D','DUP','Duplicate Two'),
          w('FOREIGN','FOREIGN','Foreign',{company:'ResUS'}),w('OTHER','OTHER','Other',{country:'AU'}),w('OFF','OFF','Inactive',{isActive:false}),
          w('FACTORY','FACTORY','Factory',{isFactoryWarehouse:true}),w('SOURCE','SOURCE','Source',{warehouseType:'3PL'}),
          w('TPL','TPL','Third party',{warehouseType:'3PL'})];
        window._shGetWarehouses=()=>warehouses;
        window.fixture={shipmentId:'SHIP',company:'KM',country:'US',marketplace:'Amazon',status:'draft',sourceWarehouseId:'SOURCE',destinationWarehouseId:'A',warehouseCode:'ONT8'};
        window.laneChanges=0;window._shLaneEdited_=()=>laneChanges++;
        window.render=()=>{document.querySelector('main').innerHTML=_shRenderDbCard(fixture,[],'draft');document.querySelector('.history-card-details').style.display='block';};render();
      });
      const search=page.getByRole('searchbox',{name:'Warehouse code search'}), select=page.locator('select[aria-label="Destination Warehouse"]');
      assert.deepEqual(await select.locator('option').evaluateAll(opts=>opts.map(o=>o.value)),['','C','D','B','A','TPL'],'original scoped candidates/order retained');checks++;
      await search.fill('lax9'); check(await select.inputValue()==='A','even a unique exact code only filters; selection stays unchanged');
      check(await select.evaluate(el=>el.size>=2),'typing immediately opens matching options without a second dropdown click');
      check(await select.locator('option[value="B"]').evaluate(o=>!o.hidden),'case-insensitive matching option is offered');
      check(await select.locator('option[value="C"]').evaluate(o=>o.hidden),'nonmatching candidates are hidden');
      check(await page.evaluate(()=>laneChanges)===0,'typing does not change the shipment lane');
      await select.selectOption('B');
      check(await select.evaluate(el=>el.size===1),'explicit selection closes the candidate list');
      check(await page.evaluate(()=>_shCollectExec('SHIP').warehouse_code)==='LAX9','code snapshot copied from master, never free text');
      await search.fill('NO-SUCH-WAREHOUSE'); check(await select.inputValue()==='B','unmatched code preserves selection');
      check(await page.getByRole('status').filter({hasText:'No matching warehouse'}).isVisible(),'no-match state visible');
      check((await page.evaluate(()=>_shCollectExec('SHIP'))).warehouse_id==='B','search query not saved');
      await search.fill('DUP');check(await select.inputValue()==='B','ambiguous code never chooses first warehouse');
      await page.screenshot({path:path.join(out,'warehouse-expanded-'+width+'.png'),fullPage:true});
      await select.selectOption('D');check(await page.evaluate(()=>_shCollectExec('SHIP').warehouse_code)==='DUP','click path still copies canonical code');
      await search.fill('Ontario');await search.press('Enter');check(await select.inputValue()==='D','Enter focuses the list without choosing its sole match');
      check(await select.evaluate(el=>document.activeElement===el),'Enter moves focus to the option list');
      await select.selectOption('A');
      await search.focus();
      await search.press('Escape');check(await search.inputValue()==='','Escape resets search only');check(await select.inputValue()==='A','Escape keeps chosen warehouse');
      check(await select.locator('option').evaluateAll(opts=>opts.every(o=>!o.hidden)),'Escape restores full eligible list');
      await select.selectOption('');check(await page.evaluate(()=>_shCollectExec('SHIP').destination_warehouse_id)==='','explicit clear semantics retained');
      await search.fill('TPL');check(await select.inputValue()==='','3PL search also requires explicit selection');
      await select.selectOption('TPL');
      check(await page.evaluate(()=>!document.getElementById('sh-whclear-SHIP')),'new legal selection removes explicit-clear marker');
      await page.evaluate(()=>{fixture.destinationWarehouseId='MISSING';fixture.warehouseCode='LEGACY';render();});
      await search.fill('missing');const held=await page.evaluate(()=>_shCollectExec('SHIP'));
      check(!('warehouse_id' in held)&&!('warehouse_code' in held),'unresolved saved destination remains untouched');
      await search.fill('LAX9');check(await page.evaluate(()=>!('warehouse_id' in _shCollectExec('SHIP'))),'typing never replaces a held destination');
      await select.selectOption('B');check(await page.evaluate(()=>_shCollectExec('SHIP').warehouse_id)==='B','explicit selection replaces held destination');
      check(await page.locator('.sh-wh-note').isHidden(),'resolved held-destination warning is hidden');
      await page.screenshot({path:path.join(out,'warehouse-'+width+'.png'),fullPage:true});
      check(await page.locator('.sh-wh-picker').evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&Array.from(el.querySelectorAll('input:not([type=hidden]),select')).every(n=>n.getBoundingClientRect().right<=r.right+1);}), 'search and picker fit viewport');
      await page.evaluate(()=>{fixture.status='shipped';render();});check(await search.count()===0,'read-only shipments have no search input');
      assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);await page.close();
    }
    console.log('PASS warehouse code search: '+checks+' desktop/mobile checks; zero network/business writes');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
