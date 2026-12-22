'use strict';
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const root = path.resolve(process.env.KM_TEST_ROOT || path.join(__dirname, '../..'));
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const runtime = process.env.KM_NODE_MODULES;
const { chromium } = require(require.resolve('playwright', { paths: [runtime] }));
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const out = path.resolve(process.env.KM_TEST_OUTPUT || path.join(root, 'output/normal-events'));
  fs.mkdirSync(out, { recursive: true });
  let checks = 0;
  try {
    for (const width of [1440, 390, 320]) {
      const page = await browser.newPage({ viewport: { width, height: 950 }, timezoneId: 'Asia/Taipei' });
      const errors = [], outbound = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.route('**/*', r => { outbound.push(r.request().url()); return r.abort(); });
      await page.setContent('<meta name="viewport" content="width=device-width,initial-scale=1">' + read('assets/html/pages/inventory-replenishment.html'));
      for (const f of ['base.css', 'components.css', 'layout.css', 'responsive-foundation.css', 'pages/inventory-replenishment.css']) await page.addStyleTag({ content: read('assets/css/' + f) });
      for (const f of ['assets/js/api/operation-system-db-api.js', 'assets/js/core/supply-planning-planning-demand.js', 'assets/js/core/supply-planning-site-calendar.js', 'assets/js/pages/inventory-replenishment.js']) await page.addScriptTag({ content: read(f) });
      const result = await page.evaluate(() => {
        Date.now = () => Date.parse('2026-12-22T20:00:00Z');
        const scope = { marketplaceId: 'MKT-A', country: 'US', company: 'COMPANY-A', marketplace: 'Amazon', sku: 'SKU-S' };
        _irRenderScope_ = () => ({ marketplaceId: scope.marketplaceId, country: scope.country, ltsFilter: '' });
        _irEffectiveWorkspace = () => true; _irExposureStateForRender_ = () => 'IDLE';
        const raw = { marketplace_id: scope.marketplaceId, company: scope.company, marketplace: scope.marketplace,
          country: scope.country, sku: scope.sku, event_name: 'Normal', event_start_date: '2026-12-18', event_end_date: '2026-12-31', fc_qty: 4000 };
        const events = [raw, { ...raw, event_name: 'Spring Deal', event_start_date: '2027-03-22', event_end_date: '2027-03-26', fc_qty: 2400 }].map(normalizeFcSpecialEventRecord);
        _irReadModel = { getMarketplaces: [scope], getMarketplaceSkus: [{ ...scope, replenishmentModel: 'sales_driven' }], getSkuDetails: [], getFcSpecialEvents: events };
        const sales = _getCloudReplenishmentData()[0];
        _irReadModel.getMarketplaceSkus[0].replenishmentModel = 'forecast_driven';
        const forecast = _getCloudReplenishmentData()[0];
        const host = document.createElement('section'); host.id = 'normal-event-proof';
        host.style.cssText = 'position:fixed;inset:0;background:white;padding:16px;overflow:auto;z-index:999999';
        host.innerHTML = '<article class="replen-card" style="width:280px;max-width:100%"><h4 class="replen-card__title">Current &amp; Upcoming Events</h4>' + sales.upcomingEventsText + '</article>';
        const ops = document.getElementById('ops-section'); ops.style.display = 'block'; ops.appendChild(host);
        host.querySelector('details').open = true;
        const fit = [...host.querySelectorAll('.replen-card__row')].every(row => {
          const label = row.querySelector('.replen-card__label'), value = row.querySelector('.replen-card__value');
          return label.scrollWidth <= label.clientWidth + 1 && label.getBoundingClientRect().right <= value.getBoundingClientRect().left + 1;
        });
        return { sales: Math.ceil(sales.upcomingEventQty), forecast: Math.ceil(forecast.upcomingEventQty),
          text: host.innerText, titles: [...host.querySelectorAll('.replen-card__value')].map(e => e.title), fit, overflow: host.scrollWidth > host.clientWidth };
      });
      assert.equal(result.sales, 4972); checks++;
      assert.equal(result.forecast, 4972); checks++;
      assert.match(result.text, /Normal.*In progress/); checks++;
      assert.match(result.text, /Spring Deal.*Upcoming/); checks++;
      assert.match(result.titles[0], /4000 \/ 14 days x 9 remaining days/); checks++;
      assert.equal(result.fit, true); checks++;
      assert.equal(result.overflow, false); checks++;
      assert.deepEqual(errors, []); checks++;
      assert.deepEqual(outbound, []); checks++;
      await page.screenshot({ path: path.join(out, 'normal-events-' + width + '.png'), fullPage: true });
      await page.close();
    }
    console.log('NORMAL_EVENTS_BROWSER_PASS ' + checks + ' external_requests=0 live_writes=0');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
