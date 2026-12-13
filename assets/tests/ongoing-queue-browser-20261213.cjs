'use strict';
// AZR-C browser fixture: 50 rows load stock and Ongoing through the REAL page queue in Chrome (1440 / 390),
// network blocked, fake read API only (any other API member throws). Synthetic rows; not Live acceptance.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { chromium } = require('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1130-87-0_26.1130.87.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright');
const { read, root } = require('./po-main-core-helpers.cjs'), { extract } = require('./fixtures/po-main-frontend-extract.cjs');
const names = ['_roOngoingCellHtml', '_roFmt', '_roEsc', '_roOverseasCell_', '_roOverseasReason_', '_roReadOverseasAllocation_', '_roAllocationPages_',
  '_roApplyOngoingPlan_', '_roOverseasKey_', '_roDrainOverseasAllocation_', '_roAutoOverseasAllocation_', '_roRowKey'];
const functions = extract(read('assets/js/pages/request-order.js'), n => names.includes(n), () => false).map(x => x.text).join('\n');
const out = process.env.KM_ONGOING_QUEUE_SCREENSHOT_DIR || path.join(root, 'output/ai-plan-zero-refresh-20261213/ongoing-browser');
fs.mkdirSync(out, { recursive: true });
(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
  try {
    for (const width of [1440, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 800 } }), errors = [];
      page.on('pageerror', e => errors.push(e.message)); await page.route('**/*', r => r.abort());
      await page.setContent('<meta name="viewport" content="width=device-width,initial-scale=1"><div class="ro-table" id="t"></div>');
      for (const css of ['base.css', 'components.css', 'layout.css', 'pages/request-order.css']) await page.addStyleTag({ path: path.join(root, 'assets/css', css) });
      await page.addStyleTag({ content: '.ro-table{margin:16px;overflow:auto;max-height:740px}.ro-table .scroll-row{width:420px}.ro-table .scroll-cell{box-sizing:border-box;flex-shrink:0}' });
      await page.addScriptTag({ content: 'var _roOverseasReads_={},_roOverseasAllocationEpoch_=1,_roOverseasScopes_={},_roOverseasQueue_=[],_roOverseasActive_=0,_roOverseasActiveOngoing_=0,_roAllocationVisibleItems_=[],_opGapRun_={phase:"IDLE"};' + functions });
      await page.evaluate(() => {
        const rows = []; for (let i = 0; i < 50; i++) rows.push({ company: ['CO-A', 'CO-B', 'CO-C'][i % 3], country: ['US', 'CA'][Math.floor(i / 3) % 2], marketplace: 'MKT-' + (1 + Math.floor(i / 6) % 2), sku: 'SYN-SKU-' + (1 + Math.floor(i / 12)) });
        window.requestOrderState = { data: rows, searched: true };
        window._opRecoScopeFor = it => ({ company: it.company, country: it.country, marketplace: it.marketplace, sku: it.sku });
        window._opGapIsLiveData_ = () => true; window._roUseDb = () => true; window._roRefreshSiteInventory_ = () => {};
        window._roSiteInventoryCell_ = () => ''; window._roOngoingDetailHtml_ = () => ''; window._roOverseasDetailHtml_ = () => '';
        window.trace = { calls: 0, active: 0, max: 0, ongoingMax: 0, ongoingActive: 0, order: [] };
        const failSku = 'SYN-SKU-5';
        const api = { getWorkspace(kind, p) {
          trace.calls++; trace.active++; trace.max = Math.max(trace.max, trace.active);
          const ong = p.readPurpose === 'ONGOING_DISPLAY'; if (ong) { trace.ongoingActive++; trace.ongoingMax = Math.max(trace.ongoingMax, trace.ongoingActive); }
          trace.order.push(p.readPurpose); const s = p.scope, k = [s.company, s.country, s.marketplace, s.sku].join('|');
          return new Promise(resolve => setTimeout(() => {
            trace.active--; if (ong) trace.ongoingActive--;
            if (ong && s.sku === failSku && s.company === 'CO-B') return resolve({ success: false, errors: [{ code: 'SYN_ONGOING_READ_FAILED' }] });
            const meta = { warehouseAllocationVersion: 'DAILY_3PL_V1', calculationDate: '2026-12-12', readPurpose: p.readPurpose };
            const data = { scope: { company: s.company, country: s.country, marketplace: s.marketplace }, dataVersion: 'v1', pagination: { page: 1, total: 1, totalPages: 1 } };
            data.lines = ong ? [{ recommendationLineId: 'O|' + k, sku: s.sku, ongoingAllocationVersion: 'ONGOING_COMPANY_T2_V1', ongoingAdmission: { complete: true },
              ongoingTimingSources: [{ incomingId: 'PO|' + k, qty: 1200 + s.company.length, effectiveDate: '2027-02-01', allocationMode: 'OWN' }] }]
              : [{ recommendationLineId: 'S|' + k, sku: s.sku, recommendationMode: 'STOCK_DISPLAY', overseasAllocation: { version: 'DAILY_3PL_V1', planningProduct: 'ORDER_PLANNING', calculationDate: '2026-12-12', reconciliation: [],
                siteAllocations: [{ company: s.company, country: s.country, marketplace: s.marketplace, sku: s.sku, fulfillmentModel: 'platform_fulfilled', openingQty: 300, incomingQty: 80, siteKey: 'k' }] } }];
            resolve({ success: true, meta, data });
          }, ong ? 250 : 150));
        } };
        window.KM = { api: new Proxy(api, { get(t, prop) { if (prop in t) return t[prop]; throw new Error('UNEXPECTED_API_CALL:' + String(prop)); } }) };
        window.renderRows = () => {
          document.getElementById('t').innerHTML = rows.map(it => '<div data-rowkey="' + _roRowKey(it) + '"><div class="scroll-row"><div class="scroll-cell">' + it.sku + ' ' + it.company + '</div>' +
            '<div class="scroll-cell" data-overseas-allocation>' + _roOverseasCell_(it) + '</div><div class="scroll-cell" data-ongoing-allocation>' + _roOngoingCellHtml(it) + '</div></div></div>').join('');
          _roAutoOverseasAllocation_(rows);
        };
        renderRows();
      });
      // fair progress: while stock first loads are still running, Ongoing values already appear
      await page.waitForFunction(() => document.querySelectorAll('[data-ongoing-allocation]').length === 50 && [...document.querySelectorAll('[data-ongoing-allocation]')].some(c => /1,20\d/.test(c.textContent)));
      const mid = await page.evaluate(() => ({ stockLoading: [...document.querySelectorAll('[data-overseas-allocation]')].filter(c => /Calculating/.test(c.textContent)).length, trace: { ...trace } }));
      assert(mid.stockLoading > 0, 'Ongoing progressed before every stock read finished');
      await page.screenshot({ path: path.join(out, 'loading-' + width + '.png') });
      // a quick second render (scope switch / repeated click) must not duplicate queued reads
      const before = await page.evaluate(() => trace.calls + _roOverseasQueue_.length + _roOverseasActive_);
      await page.evaluate(() => renderRows());
      assert.equal(await page.evaluate(() => trace.calls + _roOverseasQueue_.length + _roOverseasActive_), before, 'repeat render reuses in-flight and queued reads');
      await page.waitForFunction(() => _roOverseasQueue_.length === 0 && _roOverseasActive_ === 0 && _roOverseasActiveOngoing_ === 0, null, { timeout: 30000 });
      await page.evaluate(() => renderRows());
      await page.waitForFunction(() => _roOverseasQueue_.length === 0 && _roOverseasActive_ === 0);
      const end = await page.evaluate(() => ({ ongoing: [...document.querySelectorAll('[data-ongoing-allocation]')].map(c => c.textContent), stock: [...document.querySelectorAll('[data-overseas-allocation]')].map(c => c.textContent), trace: { ...trace } }));
      assert(end.trace.max <= 2 && end.trace.ongoingMax >= 1, JSON.stringify(end.trace));
      assert.equal(end.trace.calls, 100, 'exactly one stock and one Ongoing read per row');
      assert(end.ongoing.every(t => !/Calculating/.test(t)), 'no permanent Calculating');
      const failed = end.ongoing.filter(t => t === 'Unavailable').length; assert.equal(failed, 1, 'the failing row shows Unavailable, not 0');
      assert(end.ongoing.filter(t => /^1,20\d$/.test(t)).length === 49);
      assert(end.stock.every(t => t === '380'));
      // expiry: a stale stock value stays visible labelled Updating while it refreshes
      await page.evaluate(() => { Object.values(_roOverseasReads_).forEach(r => { r.at -= 300001; }); renderRows(); });
      assert(await page.evaluate(() => [...document.querySelectorAll('[data-overseas-allocation]')].every(c => /380.*Updating/.test(c.textContent))));
      const fits = await page.locator('[data-overseas-allocation]').first().evaluate(e => { const r = e.getBoundingClientRect(), s = e.querySelector('span').getBoundingClientRect(); return s.left >= r.left - 1 && s.right <= r.right + 1; });
      assert(fits, 'Updating label fits its cell at ' + width);
      await page.screenshot({ path: path.join(out, 'refreshing-' + width + '.png') });
      await page.waitForFunction(() => _roOverseasQueue_.length === 0 && _roOverseasActive_ === 0, null, { timeout: 30000 });
      assert.deepEqual(errors, []); await page.close();
    }
  } finally { await browser.close(); }
  console.log('Ongoing queue browser PASS 1440/390: fair progress, no duplicate reads, failure is Unavailable, refresh keeps the labelled value, read-only fake API, network blocked');
})().catch(e => { console.error(e); process.exitCode = 1; });
