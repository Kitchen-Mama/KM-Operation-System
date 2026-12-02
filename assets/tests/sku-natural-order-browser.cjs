'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '../..');
const runtime = process.env.KM_NODE_MODULES || 'C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1123-915-0_26.1123.915.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules';
const { chromium } = require(require.resolve('playwright', { paths: [runtime] }));
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const baseline = process.argv.includes('--baseline');
const script = file => baseline ? execFileSync('git', ['show', '4c3a13e9:' + file], { cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }) : read(file);
const out = path.join(root, 'output/sku-natural-order-20261130');
const unsorted = ['SP10', 'CO1150', 'CO10', 'CO2-B10', 'CO9007199254740993', 'CO1100', 'CO2', 'co3', 'CO2-B2', 'CO9007199254740992', 'SP2', 'CO002'];
const ordered = ['CO2', 'CO002', 'CO2-B2', 'CO2-B10', 'co3', 'CO10', 'CO1100', 'CO1150', 'CO9007199254740992', 'CO9007199254740993', 'SP2', 'SP10'];
const fixtures = unsorted.concat(Array.from({ length: 31 }, (_, i) => 'SKU' + (31 - i))).map((sku, i) => ({
  sku, company: 'KM', country: 'US', marketplace: 'Amazon', category: i < unsorted.length ? 'Openers' : 'Other',
  marketplaceId: 'SITE-US', replenishmentModel: 'forecast_driven', currentInventory: i + 1, thirdPartyStock: 0, onTheWay: 0,
  avgDailySales: 1, forecast60d: 10, upcomingEventQty: 0, daysOfSupply: 10, cnStock: null, twStock: null,
  basicFcT3: 10, siteStock: i + 1, remaining: 0, boxSize: 10, _dbPlaceholder: true
}));
const keys = rows => rows.map(r => [r.sku, r.company, r.country, r.marketplace].join('|'));
let checks = 0;
function eq(name, actual, expected) { assert.deepEqual(actual, expected, name); checks++; console.log('PASS ' + name); }
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (const width of [1440, 390]) {
      for (const kind of ['inventory', 'planning']) {
        const page = await browser.newPage({ viewport: { width, height: 1000 } });
        const errors = [], remote = [];
        page.on('pageerror', e => errors.push(e.message));
        await page.route('**/*', r => { remote.push(r.request().url()); return r.abort(); });
        const html = kind === 'inventory' ? 'inventory-replenishment' : 'request-order';
        await page.setContent('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>' + read('assets/html/pages/' + html + '.html') + '</body></html>');
        for (const file of ['base.css', 'components.css', 'layout.css', 'responsive-foundation.css', 'pages/' + html + '.css']) {
          const full = path.join(root, 'assets/css', file);
          if (fs.existsSync(full)) await page.addStyleTag({ content: fs.readFileSync(full, 'utf8') });
        }
        await page.addScriptTag({ content: script('assets/js/pages/' + html + '.js') });
        await page.evaluate(({ rows, kind }) => {
          window.testRows = Object.freeze(rows.map(r => Object.freeze(r)));
          window.sourceSnapshot = JSON.stringify(testRows);
          // Only the data/read boundary is substituted. Both renderers and all row builders are real.
          window.KM = window.KM || {}; KM.DB = KM.DB || {};
          for (const name of ['getSkuDetails', 'getMarketplaces', 'getFcRegularForecast', 'getFcSpecialEvents']) KM.DB[name] = () => [];
          if (kind === 'inventory') {
            getReplenishmentData = () => testRows;
            _irSearchApplied_ = () => true;
            _irRenderScope_ = () => ({ country: 'US', marketplace: 'Amazon', marketplaceId: 'SITE-US' });
            _irSearch.status = 'READY';
            _irPaintCacheStatus_ = () => {};
            _irPendingRouteSkus_ = () => ({});
            initSalesTrendChart = () => {}; // The unrelated CDN chart is not loaded in this offline harness.
            document.getElementById('ops-section').style.display = 'block';
            renderReplenishment();
          } else {
            requestOrderState.data = testRows;
            requestOrderState.searched = true;
            requestOrderState.page = 1; requestOrderState.pageSize = 5;
            requestOrderState.categoryTab = 'All'; requestOrderState.showMode = 'all';
            requestOrderState.filters = { country: [], marketplace: [], risk: [], sku: '' };
            document.getElementById('request-order-section').style.display = 'block';
            renderRequestOrderTable();
          }
        }, { rows: fixtures, kind });
        const prefix = width + ' ' + kind + ' ';
        const fixed = kind === 'inventory' ? '#replenFixedBody .fixed-row' : '#ro-fixed-body .fixed-row';
        const scroll = kind === 'inventory' ? '#replenScrollBody .scroll-row' : '#ro-scroll-body .ro-row-wrapper';
        const fixedKeys = () => page.locator(fixed).evaluateAll(nodes => nodes.map(n => n.getAttribute('data-rowkey')));
        const scrollKeys = () => page.locator(scroll).evaluateAll(nodes => nodes.map(n => n.getAttribute('data-rowkey')));
        const allExpected = ordered.slice(0, 10).concat(Array.from({ length: 31 }, (_, i) => 'SKU' + (i + 1)), ordered.slice(10));
        const toKeys = names => names.map(sku => (kind === 'inventory' ? ['KM', 'US', 'Amazon', sku] : [sku, 'KM', 'US', 'Amazon']).join('|'));
        if (kind === 'inventory') {
          eq(prefix + 'natural SKU order including suffixes, case, leading zeros and long numbers', await fixedKeys(), toKeys(allExpected));
          eq(prefix + 'fixed and scrolling columns keep the same identities', await scrollKeys(), await fixedKeys());
          eq(prefix + 'actual row builders did not fall back to failed rows', await page.locator('[data-row-failed]').count(), 0);
          await page.evaluate(() => setReplenCategoryTab('Openers'));
          eq(prefix + 'category filter preserves natural order', await fixedKeys(), toKeys(ordered));
          eq(prefix + 'category counts remain upstream scoped', await page.locator('#replenCategoryTabs .replen-category-rail__count').allTextContents(), ['43', '12', '31']);
          eq(prefix + 'category result columns align', await scrollKeys(), await fixedKeys());
          eq(prefix + 'quantity remains attached to CO1150', await page.locator('#replenScrollBody [data-sku="CO1150"] .scroll-cell').nth(3).textContent(), '2');
          await page.locator('#replenFixedBody [data-sku="CO1100"] .replen-row-chevron').click();
          eq(prefix + 'chevron still addresses CO1100 after sorting', await page.locator('#replenFixedBody [data-sku="CO1100"] .replen-row-chevron').getAttribute('aria-expanded'), 'true');
          await page.locator('#replenFixedBody [data-sku="CO1100"] .replen-row-chevron').click();
          await page.evaluate(() => renderReplenishment());
          eq(prefix + 're-render keeps natural order', await fixedKeys(), toKeys(ordered));
        } else {
          const collected = [];
          for (let i = 0; i < Math.ceil(fixtures.length / 5); i++) {
            const names = await fixedKeys(); collected.push(...names);
            eq(prefix + 'page ' + (i + 1) + ' fixed/scroll identity alignment', await scrollKeys(), names);
            if (i + 1 < Math.ceil(fixtures.length / 5)) await page.evaluate(() => roNextPage());
          }
          eq(prefix + 'global natural sort occurs BEFORE pagination', collected, toKeys(allExpected));
          await page.evaluate(() => { requestOrderState.categoryTab = 'Openers'; requestOrderState.page = 1; requestOrderState.pageSize = 50; renderRequestOrderTable(); });
          eq(prefix + 'category filter keeps natural order', await fixedKeys(), toKeys(ordered));
          await page.evaluate(() => { requestOrderState.filters.sku = 'CO11'; renderRequestOrderTable(); });
          eq(prefix + 'SKU filter keeps CO1100 before CO1150', await fixedKeys(), toKeys(['CO1100', 'CO1150']));
          await page.evaluate(() => {
            const duplicate = Object.freeze({ ...testRows[5], company: 'ResUS', country: 'DE', marketplace: 'Shopify', marketplaceId: 'SITE-DE' });
            requestOrderState.data = Object.freeze([duplicate, testRows[1], testRows[5]]);
            requestOrderState.filters = { country: [], marketplace: [], risk: [], sku: '' };
            renderRequestOrderTable();
          });
          eq(prefix + 'same SKU across sites stays separate and stable', await fixedKeys(), keys([{ ...fixtures[5], company: 'ResUS', country: 'DE', marketplace: 'Shopify' }, fixtures[5], fixtures[1]]));
          await page.evaluate(() => { requestOrderState.filters.country = ['US']; renderRequestOrderTable(); });
          eq(prefix + 'country filter still respects scope', await fixedKeys(), toKeys(['CO1100', 'CO1150']));
        }
        eq(prefix + 'source rows and quantities were never mutated', await page.evaluate(() => JSON.stringify(testRows) === sourceSnapshot), true);
        eq(prefix + 'no page errors', errors, []);
        eq(prefix + 'zero outbound requests', remote, []);
        await page.screenshot({ path: path.join(out, kind + '-' + width + '.png'), fullPage: true });
        await page.close();
      }
    }
    if (!baseline) {
      const token = 'sku-natural-order-20261130-v1';
      eq('Order Planning entry cache token', read('index.html').includes('assets/js/pages/request-order.js?v=' + token), true);
      eq('app entry cache token', read('index.html').includes('assets/js/app.js?v=carrier-cargo-type-20261202-v1'), true);
      eq('Site Inventory route cache token', read('assets/js/app.js').includes('assets/js/pages/inventory-replenishment.js?v=' + token), true);
    }
    console.log('SKU_NATURAL_ORDER_BROWSER_PASS ' + checks + ' outbound=0 live_business_writes=0');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
