'use strict';
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const runtime = process.env.KM_NODE_MODULES;
const { chromium } = require(require.resolve('playwright', { paths: [runtime] }));
const root = path.resolve(__dirname, '../..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
let checks = 0;
function check(value, message) { assert(value, message); checks++; }
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (const width of [1440, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } }), remote = [], errors = [];
      await page.route('**/*', route => { remote.push(route.request().url()); return route.abort(); });
      page.on('pageerror', e => errors.push(e.message));
      await page.setContent('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{font:14px Arial;margin:0}*{box-sizing:border-box}</style>' + read('assets/html/pages/carrier-rate-card.html'));
      await page.addStyleTag({ content: read('assets/css/pages/carrier-rate-card.css') });
      await page.evaluate(() => {
        window.__writes = []; window.KM_SCOPED_PAGE_READS = false; window.confirm = () => true;
        window.__cards = ['no_battery', 'lithium_battery', 'alkaline_battery', ''].map((batteryType, i) => ({
          rateCardId: 'RATE-' + i, carrierId: 'CARRIER', originCountry: 'CN', destinationCountry: 'UK',
          shippingMethod: 'truck', shippingMethodLabel: 'Same service title', lastMileDelivery: 'parcel',
          destinationWarehouseCode: 'BHX4', customsType: 'formal_customs', customsTypeLabel: 'Formal',
          chargeType: 'weight', chargeUnit: 'kg', weightTier: 21, weightTierUnit: 'kg',
          effectiveFrom: '2026-07-01', effectiveTo: '', status: 'active', currency: 'USD', batteryType,
          unitRate: 3 + i, updatedAt: 'v1', editVersion: 'CRC1-' + String(i).repeat(64)
        }));
        window.__originalBatteries = __cards.map(r => r.batteryType);
        window.KM = { DB: { isScopedReadEligible: () => true, getCarrierRateCards: () => __cards,
          getCarriers: () => [{ carrierId: 'CARRIER', carrierName: 'Fixture Carrier', status: 'active' }], getCarrierLeadTimes: () => [],
          saveCarrierRateCardsQuick: async body => { __writes.push(body); return { success: true, data: { verified: true,
            rows: body.rows.map(r => ({ rate_card_id: r.rate_card_id, unit_rate: r.unit_rate, updated_at: 'v2', rate_edit_version: 'CRC1-' + 'f'.repeat(64) })) } }; }
        } };
      });
      await page.addScriptTag({ content: read('assets/js/pages/carrier-rate-card.js') });
      await page.evaluate(() => crcQuickOpen());
      await page.selectOption('[data-quick-service]', '0');
      check((await page.locator('.crc-quick thead').innerText()).includes('貨物類型'), width + ': cargo column visible');
      const cargo = page.locator('.crc-quick tbody [data-cargo-type]');
      assert.deepEqual(await cargo.allTextContents(), ['普貨', '帶電', '帶電', '未設定']); checks++;
      assert.deepEqual(await cargo.evaluateAll(xs => xs.map(x => x.getAttribute('title'))), ['no_battery', 'lithium_battery', 'alkaline_battery', '']); checks++;
      await page.fill('[data-price-index="1"]', '9.5');
      await page.click('[data-quick-save]');
      await page.waitForFunction(() => __writes.length === 1 && document.querySelector('[data-quick-notice]').textContent.includes('Saved'));
      const result = await page.evaluate(() => ({ writes: __writes, original: __originalBatteries, after: __cards.map(r => r.batteryType) }));
      assert.deepEqual(result.after, result.original); checks++;
      assert.deepEqual(result.writes[0].rows.map(r => [r.rate_card_id, r.unit_rate]), [['RATE-1', 9.5]]); checks++;
      check(!Object.hasOwn(result.writes[0].rows[0], 'battery_type'), width + ': price edit never rewrites battery enum');
      await page.selectOption('[data-quick-service]', '0');
      await page.click('[data-quick-add]');
      assert.equal(await page.locator('[name="battery_type"] option[value="no_battery"]').textContent(), '普貨 / No batteries'); checks++;
      assert.equal(await page.locator('[name="battery_type"] option[value="lithium_battery"]').textContent(), '帶電 / Lithium batteries'); checks++;
      const out = path.join(root, 'output/carrier-cost-20261202'); fs.mkdirSync(out, { recursive: true });
      await page.locator('[data-quick-close]').click();
      await page.evaluate(() => crcQuickOpen()); await page.selectOption('[data-quick-service]', '0');
      await page.screenshot({ path: path.join(out, 'cargo-type-' + width + '.png') });
      check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), width + ': no page overflow');
      const rects = await page.locator('.crc-quick th').evaluateAll(xs => xs.map(x => x.getBoundingClientRect().toJSON()));
      check(rects.every((r, i) => !i || r.x >= rects[i - 1].right - 1), width + ': stable non-overlapping columns');
      assert.deepEqual(remote, []); assert.deepEqual(errors, []); checks += 2;
      await page.close();
    }
    console.log('CARRIER_CARGO_TYPE_BROWSER_PASS ' + checks);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
