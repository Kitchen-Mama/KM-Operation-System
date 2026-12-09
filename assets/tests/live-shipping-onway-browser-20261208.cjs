const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { chromium } = require('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1130-87-0_26.1130.87.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright');
const root = path.resolve(__dirname, '../..');
const site = process.env.SITE_ROOT || root;
const out = process.env.BROWSER_OUTPUT || path.join(root, 'output/live-shipping-onway-20261208/verification');
fs.mkdirSync(out, { recursive: true });
(async () => {
    const browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
    try {
        for (const width of [1920, 1440, 1024, 768, 390, 320]) {
            const page = await browser.newPage({ viewport: { width, height: 1000 } }), errors = [];
            page.on('pageerror', e => errors.push(e.message)); await page.route('**/*', r => r.abort());
            await page.setContent('<meta name="viewport" content="width=device-width, initial-scale=1">' + fs.readFileSync(path.join(site, 'assets/html/pages/shipping-plan.html'), 'utf8'));
            for (const css of ['base.css', 'components.css', 'layout.css', 'pages/shipping-plan.css']) await page.addStyleTag({ path: path.join(site, 'assets/css', css) });
            await page.addStyleTag({ content: 'body{padding:12px}#shippingplan-section{display:block!important}.sp-details-grid{align-items:start}@media(min-width:1000px){#shippingplan-section{margin-left:240px;width:calc(100% - 240px)}}' });
            await page.addScriptTag({ path: path.join(site, 'assets/js/api/operation-system-db-api.js') });
            await page.addScriptTag({ path: path.join(site, 'assets/js/core/shipment-on-way-display.js') });
            await page.evaluate(() => {
                window.calls = []; window.pendingReads = [];
                KM.api = { getWorkspace: (name, options) => {
                    calls.push({ name, options });
                    return new Promise((resolve, reject) => pendingReads.push({ resolve, reject, options }));
                } };
            });
            await page.addScriptTag({ path: path.join(site, 'assets/js/pages/shipping-plan.js') });
            await page.evaluate(() => {
                spFactoryGuardRefresh = spRcRefresh = function () {};
                _spContractOk_ = () => true;
                _spGateAttrs_ = () => '';
                window.plan = { shippingPlanId: 'P1', company: 'KM', country: 'US', marketplace: 'Amazon', status: 'draft', shippingPlanNo: 'WSP-20261208-1', planVersion: 1, carrierId: 'CAR_AGL', carrierName: 'AGL', shippingMethod: 'Sea Express - Truck', currency: 'RMB', estimatedTotalCost: 7892.54, raw: { estimated_freight_cost: 7892.54, estimated_customs_fee: 0, estimated_duty: 867.87, estimated_duty_currency: 'USD' } };
                window.lines = ['CO1100-R', 'CO1150-AG-LONG-REFERENCE-20261209', 'ZERO'].map((sku, i) => ({ shippingPlanId: 'P1', shippingPlanLineId: 'PL' + i, sku, approvedQty: 40, unitsPerCarton: 40, cartonQty: 1, raw: { snapshot_current_stock: 100, snapshot_avg_sales_per_day: 5, snapshot_days_of_supply: 20 }, snapshotCurrentStock: 100, snapshotAvgSalesPerDay: 5, snapshotDaysOfSupply: 20 }));
                _spRenderDbSection('shippingPlanCards', [plan], 'draft', { P1: lines }, '', {});
                window.finishRead = function (slot, quantity) {
                    var read = pendingReads[slot];
                    read.resolve({ success: true, data: { shipments: [{ shipment_id: 'S1', company: 'KM', country: 'US', marketplace: 'Amazon', status: 'on_the_way' }], shipment_lines: [{ shipment_line_id: 'SL1', shipment_id: 'S1', sku: 'CO1100-R', shipment_qty: quantity, shipment_received_qty: 20 }], shipping_plans: [], shipping_plan_lines: [], capped: { shipments: false, shipment_lines: false, shipping_plans: false, shipping_plan_lines: false }, requestEcho: { only: read.options.only, siteScope: read.options.siteScope } } });
                };
            });
            const card = page.locator('#sp-card-P1');
            assert.deepEqual(await card.locator('thead th').allTextContents(), ['SKU', 'Current Stock', 'Avg. Sales', 'Days of Supply', 'On the way', 'Shipping Qty', 'Cartons']);
            await card.locator('.sp-btn-expand').click();
            await page.waitForFunction(() => calls.length === 1);
            const input = card.locator('input[data-line-id="PL0"]'); await input.fill('80');
            assert.equal(await page.locator('#sp-foot-pcs-P1').textContent(), '160');
            await page.evaluate(() => finishRead(0, 100));
            await page.waitForFunction(() => document.querySelector('.sp-onway-cell').textContent === '80');
            assert.equal(await input.inputValue(), '80', 'asynchronous read must preserve unsaved quantities');
            assert.deepEqual(await card.locator('.sp-onway-cell').allTextContents(), ['80', '0', '0']);
            assert.equal(await card.locator('tfoot td').count(), 7);
            assert.equal(await page.locator('#sp-foot-pcs-P1').textContent(), '160');
            await card.locator('.sp-btn-expand').click(); await card.locator('.sp-btn-expand').click();
            assert.equal(await page.evaluate(() => calls.length), 1, 'reopening uses same read');
            assert.notEqual(await card.locator('th.sp-shipping-qty').evaluate(e => getComputedStyle(e).backgroundColor), await card.locator('th').first().evaluate(e => getComputedStyle(e).backgroundColor));
            async function checkColumnStyles() {
                const styles = await card.evaluate(e => {
                    const style = selector => getComputedStyle(e.querySelector(selector));
                    return {
                        onWay: Array.from(e.querySelectorAll('.sp-onway-cell')).map(c => getComputedStyle(c).textAlign),
                        total: style('tfoot .sp-shipping-qty').textAlign,
                        qtyHeader: style('th.sp-shipping-qty').backgroundColor,
                        cartonsHeader: style('th.sp-shipping-cartons').backgroundColor,
                        qtyCells: Array.from(e.querySelectorAll('td.sp-shipping-qty')).map(c => getComputedStyle(c).backgroundColor),
                        cartonsCells: Array.from(e.querySelectorAll('td.sp-shipping-cartons')).map(c => getComputedStyle(c).backgroundColor)
                    };
                });
                assert(styles.onWay.length && styles.onWay.every(v => v === 'left'));
                assert.equal(styles.total, 'left');
                assert.equal(styles.qtyHeader, styles.cartonsHeader);
                assert(styles.cartonsCells.length && styles.qtyCells.every(v => v === 'rgb(239, 246, 255)'));
                assert(styles.cartonsCells.every(v => v === styles.qtyCells[0]));
            }
            async function checkDetailsFit() {
                const overflow = await card.locator('.sp-card-details').evaluate(e => Array.from(e.querySelectorAll('.sp-section, .sp-sku-table, tbody, tfoot, td, input, .sp-cost-row, .sp-rationale-item')).filter(n => n.getClientRects().length && n.scrollWidth > n.clientWidth + 1).map(n => ({ tag: n.tagName, class: n.className, text: n.textContent.slice(0, 50), actual: n.scrollWidth, width: n.clientWidth })));
                assert.deepEqual(overflow, [], 'details must not need internal scrolling at ' + width);
                const hiddenCells = await card.locator('tbody td').evaluateAll(cells => cells.filter(c => {
                    const bounds = c.getBoundingClientRect(), section = c.closest('.sp-section').getBoundingClientRect();
                    return bounds.width <= 0 || bounds.left < section.left - 1 || bounds.right > section.right + 1;
                }).length);
                assert.equal(hiddenCells, 0, 'all SKU fields remain visible');
            }
            await checkColumnStyles();
            await checkDetailsFit();
            assert(await card.evaluate(e => e.getBoundingClientRect().right <= innerWidth + 1), 'card fits viewport');
            assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'page has no horizontal overflow');
            await input.blur();
            await page.screenshot({ path: path.join(out, 'shipping-' + width + '-ready.png'), fullPage: true });
            await page.evaluate(() => {
                _spReadSeq++; _spOnWayReader = null; _spOnWayRefreshExpanded_();
            });
            await page.waitForFunction(() => calls.length === 2);
            await page.evaluate(() => pendingReads[1].reject(new Error('offline')));
            await card.locator('.sp-onway-retry').first().waitFor();
            assert.equal(await input.inputValue(), '80');
            await page.screenshot({ path: path.join(out, 'shipping-' + width + '-unavailable.png'), fullPage: true });
            await card.locator('.sp-onway-retry').first().click();
            await page.waitForFunction(() => calls.length === 3);
            await page.evaluate(() => finishRead(2, 60));
            await page.waitForFunction(() => document.querySelector('.sp-onway-cell').textContent === '40');
            assert.equal(await input.inputValue(), '80');
            // A page read invalidates old callbacks, without repainting the current card from an old result.
            await page.evaluate(() => { _spOnWayReader = null; _spOnWayRefreshExpanded_(); });
            await page.waitForFunction(() => calls.length === 4);
            await page.evaluate(() => { _spReadSeq++; _spOnWayReader = null; _spOnWayRefreshExpanded_(); });
            await page.waitForFunction(() => calls.length === 5);
            await page.evaluate(() => finishRead(4, 200));
            await page.waitForFunction(() => document.querySelector('.sp-onway-cell').textContent === '180');
            await page.evaluate(() => finishRead(3, 900));
            await page.waitForTimeout(20);
            assert.equal(await card.locator('.sp-onway-cell').first().textContent(), '180');
            await page.evaluate(() => {
                var original = KM.mixedCartons;
                const packingRow = l => ({ sku: l.sku, quantity: l.approvedQty, source: { source: l } });
                KM.mixedCartons = { uiRecords: x => x, layout: x => ({ blocks: [
                    { mixed: true, cartons: 2, rows: x.slice(0, 2).map(packingRow) },
                    { mixed: false, cartons: 1, rows: x.slice(2).map(packingRow) }
                ] }) };
                document.querySelector('#sp-card-P1 tbody').innerHTML = _spPackingRows_(lines, plan, {});
                KM.mixedCartons = original;
            });
            assert.equal(await card.locator('tbody tr').first().locator('td').count(), 7);
            assert.equal(await card.locator('tbody tr').nth(1).locator('td').count(), 6);
            assert.equal(await card.locator('tbody td[rowspan]').first().getAttribute('rowspan'), '2');
            await checkColumnStyles();
            await checkDetailsFit();
            if (width <= 390) assert.equal(await card.locator('tbody td[rowspan]').first().evaluate(e => getComputedStyle(e, '::before').content), '"Cartons (shared)"');
            await page.screenshot({ path: path.join(out, 'shipping-' + width + '-mixed.png'), fullPage: true });
            await page.evaluate(() => _spRenderDbSection('shippingPlanCards', [plan], 'pending_approval', { P1: lines }, '', {}));
            await page.locator('#sp-card-P1 .sp-btn-expand').click();
            await checkColumnStyles();
            await checkDetailsFit();
            assert.equal(await card.locator('input[data-line-id]').count(), 0);
            assert.equal(await page.locator('#sp-foot-pcs-P1').textContent(), '120');
            await page.screenshot({ path: path.join(out, 'shipping-' + width + '-pending.png'), fullPage: true });
            assert.deepEqual(errors, []); console.log('PASS ' + width + ' ready, zero, retry, draft preservation, stale read, mixed cartons, overflow');
            await page.close();
        }
    } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
