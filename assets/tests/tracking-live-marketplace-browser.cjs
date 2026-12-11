'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const root = path.resolve(__dirname, '../..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const PNG = require('./_cp2m-r2-png.js');
const runtime = process.env.KM_NODE_MODULES || 'C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1123-915-0_26.1123.915.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules';
const { chromium } = require(require.resolve('playwright', { paths: [runtime] }));
const out = path.join(root, 'output/planning-campaign-tracking-20261211');
const scripts = ['assets/js/data/world-land-110m.js', 'assets/js/data/world-countries-110m.js', 'assets/js/data/geo-names-zh-hant.js', 'assets/js/data/geo-display-aliases-zh-tw.js',
  'assets/js/data/geo-admin1-display-names-zh-tw.js', 'assets/js/core/geo-name-resolver.js', 'assets/js/lib/km-geo-topology.js', 'assets/js/lib/km-globe.js',
  'assets/js/pages/shipping-history.js', 'assets/js/pages/global-logistics-map.js'];
function fixture() {
  const entries = [['A', 'US', 'Amazon', 'customs', '2026-12-01'], ['B', 'US', 'Shopify', 'customs', '2026-11-29'], ['C', 'DE', 'Amazon', 'customs', '2026-12-01'],
    ['D', 'US', 'Amazon', 'ocean', '2026-12-01'], ['E', 'US', '', 'ocean', ''], ['R', 'US', 'Amazon', 'warehouse', '2026-11-30']];
  return {
    shipments: entries.map(([id, country, marketplace, , eta]) => ({ shipmentId: id, shipmentNo: id, company: 'KM', country, marketplace, status: id === 'R' ? 'received' : 'in_transit', eta, sourceWarehouseId: 'CN', destinationWarehouseId: country, warehouseId: country })),
    shipmentLines: entries.map(([id]) => ({ shipmentLineId: 'L-' + id, shipmentId: id, sku: ['A','C','E'].includes(id)?'SHARED-SKU':'OTHER-SKU', siteSku: id === 'B'?'LISTING-B':'', lineStatus: id === 'E'?'cancelled':'active', shipmentQty: 10, shipmentReceivedQty: id === 'R' ? 10 : 0 })),
    shipmentRoutes: entries.map(([id, country, , type]) => ({ shipmentRouteId: 'N-' + id, shipmentId: id, sequenceNo: 1, nodeType: type, country, status: 'current', latitude: country === 'DE' ? 51 : 34, longitude: country === 'DE' ? 10 : -118 })),
    shipmentEvents: [{ shipmentEventId: 'ER', shipmentId: 'R', eventType: 'received', eventStatus: 'received', eventTime: '2026-11-30' }],
    warehouses: ['CN', 'US', 'DE'].map(country => ({ warehouseId: country, country, warehouseName: country })), logisticsLocations: [], shipmentRouteTemplates: [], shipmentRouteTemplateNodes: []
  };
}
let checks = 0;
function check(name, value) { assert(value, name); checks++; console.log('PASS ' + name); }
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const server = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (p === '/') { res.setHeader('Content-Type', 'text/html; charset=utf-8'); return res.end('<!doctype html><html><head><meta charset="utf-8"><link rel="icon" href="data:,"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>' + read('assets/html/pages/global-logistics-map.html') + '</body></html>'); }
    const file = path.resolve(root, '.' + p);
    if (!file.startsWith(root + path.sep) || !/^\/assets\/(?:js|css|img|html)\//.test(p)) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (e, b) => { if (e) { res.writeHead(404); return res.end(); } res.setHeader('Content-Type', ({ '.js': 'text/javascript', '.css': 'text/css', '.jpg': 'image/jpeg', '.png': 'image/png' })[path.extname(file)] || 'application/octet-stream'); res.end(b); });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const remote = [], errors = [];
  async function open(width, scoped, sourceMode, fail = false, loader = false) {
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', r => { if (!r.request().url().startsWith(base)) { remote.push(r.request().url()); return r.abort(); } return r.continue(); });
    await page.clock.setFixedTime(new Date('2026-11-30T04:00:00Z'));
    await page.goto(base);
    await page.addStyleTag({ content: read('assets/css/pages/global-logistics-map.css') });
    await page.addStyleTag({ content: '*{box-sizing:border-box}body{margin:0;font:14px Arial}button,input,select{font:inherit}#global-logistics-map-section{max-width:100%}' });
    await page.evaluate(({ model, scoped, sourceMode, fail, loader }) => {
      window._opDbCache = {}; window.readFail = fail; window.reads = 0; window.broadReads = 0;
      window.KM = { lifecycle: { register(id, hooks) { window.mapHooks = hooks; } }, DB: {
        getDataSourceMode: () => sourceMode, adaptShipmentWorkspace: data => data
      }, api: { workspaceApiActive: () => scoped, getWorkspace: async () => { window.reads++; return window.readFail ? { success: false, errors: [{ code: 'FIXTURE_REFUSED' }] } : { success: true, data: model }; } } };
      if (loader) KM.DB.loadOperationDb = async () => {
        window.broadReads++;
        if (window.readFail) {
          if (window.loaderFallback) { window._opDbCache._apiFailed = true; return window._opDbCache; }
          throw Error('fixture unavailable');
        }
      };
      const keys = { Shipments: 'shipments', ShipmentLines: 'shipmentLines', ShipmentRoutes: 'shipmentRoutes', ShipmentEvents: 'shipmentEvents', Warehouses: 'warehouses', LogisticsLocations: 'logisticsLocations', ShipmentRouteTemplates: 'shipmentRouteTemplates', ShipmentRouteTemplateNodes: 'shipmentRouteTemplateNodes' };
      Object.entries(keys).forEach(([name, key]) => { KM.DB['get' + name] = () => model[key]; });
    }, { model: fixture(), scoped, sourceMode, fail, loader });
    for (const script of scripts) await page.addScriptTag({ url: base + '/' + script });
    await page.evaluate(() => mapHooks.mount()); return page;
  }
  try {
    for (const width of [1440, 390]) {
      const page = await open(width, true, 'not-loaded');
      await page.waitForFunction(() => document.querySelectorAll('.glm-ship').length === 5 && KM.glmDiag().globeAlive);
      check(width + ' cold scoped live success needs no broad cache', await page.evaluate(() => reads === 1 && broadReads === 0));
      if (!await page.locator('[data-filter="marketplace"]').count()) await page.locator('[data-act="toggle-map-panel"]').click();
      check(width + ' Marketplace contains only actual persisted nonblank values', JSON.stringify(await page.locator('[data-filter="marketplace"] option').allTextContents()) === JSON.stringify(['All', 'Amazon', 'Shopify']));
      await page.evaluate(() => { window.originalCanvas = document.querySelector('.glm-globe-host canvas'); });
      await page.locator('[data-filter="destCountry"]').selectOption('US');
      check(width + ' no normal-user diagnostics or attention KPI clutter', await page.locator('[data-act="pos-diag-export"],[data-kpi]').count() === 0);
      check(width + ' only active lifecycle status shown', await page.locator('.glm-kpi-tile').count() === 1 && (await page.locator('.glm-kpi-tile').innerText()).includes('In Transit'));
      await page.locator('[data-filter="marketplace"]').selectOption('Amazon');
      check(width + ' Marketplace composes with country without guessing blank values', await page.locator('.glm-ship').count() === 2);
      check(width + ' received cards remain excluded', !await page.locator('.glm-ship[data-ship="R"]').count());
      await page.locator('[data-filter="marketplace"]').scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(out, 'filters-' + width + '.png'), fullPage: true });
      check(width + ' filter fits viewport', await page.locator('[data-filter="marketplace"]').evaluate(n => { const b = n.getBoundingClientRect(); return b.left >= 0 && b.right <= innerWidth; }));
      await page.locator('[data-act="clear-filters"]').click();
      check(width + ' clear resets Marketplace and all counts', await page.locator('.glm-ship').count() === 5 && await page.locator('[data-filter="marketplace"]').inputValue() === '');
      await page.locator('[data-filter="search"]').fill('shared-sku');await page.waitForTimeout(400);
      check(width + ' SKU search returns only actual matching active lines', JSON.stringify(await page.locator('.glm-ship').evaluateAll(ns=>ns.map(n=>n.dataset.ship).sort())) === JSON.stringify(['A','C']));
      await page.locator('[data-filter="search"]').fill('listing-b');await page.waitForTimeout(400);
      check(width + ' Site SKU search works', await page.locator('.glm-ship').count() === 1 && await page.locator('.glm-ship').getAttribute('data-ship') === 'B');
      await page.locator('[data-filter="search"]').fill('no-match');await page.waitForTimeout(400);
      check(width + ' unmatched SKU does not leak unrelated cards', await page.locator('.glm-ship').count() === 0);
      await page.locator('[data-act="clear-filters"]').click();
      check(width + ' filtering preserves the original canvas', await page.evaluate(() => originalCanvas === document.querySelector('.glm-globe-host canvas')));
      await page.locator('[data-act="toggle-map-panel"]').click();
      const canvas = page.locator('.glm-globe-host canvas').first();
      await canvas.scrollIntoViewIfNeeded(); await page.waitForTimeout(700);
      const shot = path.join(out, 'globe-' + width + '.png'); await page.screenshot({ path: shot, fullPage: true });
      const box = await canvas.boundingBox(), offset = await page.evaluate(() => scrollY);
      const desc = PNG.describeRegion(PNG.decodePng(shot), box.x, box.y + offset, box.width, box.height, { step: 4 });
      check(width + ' real WebGL canvas has rendered assets and is framed', box.width > 200 && box.height > 200 && desc.distinctColours > 100 && desc.nonBackgroundFraction > 0.08);
      const before = await canvas.screenshot();
      await page.mouse.move(box.x + box.width * .5, box.y + box.height * .5); await page.mouse.down();
      await page.mouse.move(box.x + box.width * .7, box.y + box.height * .55, { steps: 10 }); await page.mouse.up(); await page.waitForTimeout(500);
      check(width + ' globe remains interactive', !before.equals(await canvas.screenshot()));
      check(width + ' no document overflow', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await page.evaluate(() => { window.readFail = true; });
      await page.locator('[data-act="refresh"]').click();
      await page.waitForFunction(() => document.body.textContent.includes('FIXTURE_REFUSED'));
      check(width + ' failed scoped refresh shows no stale cards or KPI totals', !await page.locator('.glm-ship,.glm-kpi-tile').count() && await page.evaluate(() => broadReads === 0));
      await page.close();
    }
    for (const loader of [false, true]) {
      const page = await open(1440, false, 'mock', false, loader);
      await page.waitForFunction(() => document.body.textContent.includes('LIVE_SOURCE_REQUIRED'));
      check('mock cache blocked with loader=' + loader, !await page.locator('.glm-ship,.glm-kpi-tile').count()); await page.close();
    }
    const legacy = await open(1440, false, 'google-sheet', false, true);
    await legacy.waitForFunction(() => document.querySelectorAll('.glm-ship').length === 5);
    await legacy.evaluate(() => { window.readFail = true; }); await legacy.locator('[data-act="refresh"]').click();
    await legacy.waitForFunction(() => document.body.textContent.includes('MAP_READ_FAILED'));
    check('failed legacy refresh cannot reuse its previous good cache', !await legacy.locator('.glm-ship,.glm-kpi-tile').count()); await legacy.close();
    const swallowed = await open(1440, false, 'google-sheet', false, true);
    await swallowed.waitForFunction(() => document.querySelectorAll('.glm-ship').length === 5);
    await swallowed.evaluate(() => { window.readFail = true; window.loaderFallback = true; });
    await swallowed.locator('[data-act="refresh"]').click();
    await swallowed.waitForFunction(() => document.body.textContent.includes('LIVE_SOURCE_REQUIRED'));
    check('legacy loader swallowing failure with _apiFailed cannot masquerade as fresh live data', !await swallowed.locator('.glm-ship,.glm-kpi-tile').count()); await swallowed.close();
    check('no page errors and zero external requests', errors.length === 0 && remote.length === 0);
    console.log('TRACKING_LIVE_MARKETPLACE_BROWSER_PASS ' + checks + ' live_business_writes=0 outbound=0');
  } finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
})().catch(e => { console.error(e); process.exitCode = 1; });
