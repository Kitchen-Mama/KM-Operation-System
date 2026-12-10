'use strict';

// Offline only: real card markup, CSS and action handlers; no business API or browser profile.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(process.env.PO_RELEASE_ROOT || path.join(__dirname, '../..'));
const base = path.resolve(process.env.BASE_MAIN_ROOT || root);
const read = p => fs.readFileSync(path.join(fs.existsSync(path.join(root, p)) ? root : base, p), 'utf8');
const source = read('assets/js/pages/request-order-draft.js');
const instrumented = source.replace(/\}\)\(\);\s*$/, 'window.__ui = {renderCard,createdDate,_roApplyLocks_,validateCard,recomputeCard};\n})();');

test('Created is a date only, uses Taipei for instants, and leaves stored timestamps untouched', () => {
    const window = { KM: { DB: {} } };
    vm.runInNewContext(instrumented, { window, document: { addEventListener() {} }, console });
    const cases = [
        ['2026-12-09T07:06:39.000Z', '2026-12-09'],
        ['2026-12-09T18:06:39.000Z', '2026-12-10'],
        ['2026-12-09T23:06:39-08:00', '2026-12-10'],
        ['2026-12-09', '2026-12-09'],
        ['2026-12-09 07:06:39', '2026-12-09'],
        ['2024-02-29', '2024-02-29'],
        ['2026-02-29', '--'], ['2026-12-09 29:06:39', '--'],
        ['', '--'], [null, '--'], ['<img src=x onerror=alert(1)>', '--']
    ];
    for (const [createdAt, expected] of cases) {
        assert.equal(window.__ui.createdDate(createdAt), expected);
        for (const status of ['draft', 'pending_approval', 'approved', 'converted_to_po']) {
            const order = Object.freeze({ requestOrderId: 'RO-A', status, createdAt });
            const html = window.__ui.renderCard(order, []);
            assert.ok(html.includes('>Created</span><span class="sp-summary-value">' + expected + '</span>'));
            assert.equal(order.createdAt, createdAt);
        }
    }
});

function data() {
    const orders = ['A', 'B'].map(id => ({ requestOrderId: 'RO-' + id, requestOrderNo: 'REQ-20261209-' + id,
        status: 'draft', company: 'KM', createdAt: '2026-12-09T07:06:39.000Z' }));
    const lines = orders.map(o => ({ requestOrderId: o.requestOrderId, requestOrderLineId: o.requestOrderId + '-L',
        sku: 'CO1100-R', series: 'CO1100', company: 'KM', requestBucket: 'T1', requestMonth: '2027-01',
        requestedQty: 37, approvedQty: 37, unitsPerCarton: 40, cartonQty: 1, lineStatus: 'draft' }));
    return { orders, lines, lineSources: [], warehouses: [], skuDetails: [], supplierPriceList: [] };
}

for (const width of [1440, 1024, 390]) test('Partial-carton Save and Submit retain isolated, readable busy states at ' + width, async () => {
    const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
    const browser = await chromium.launch({ executablePath: process.env.CHROME_EXECUTABLE, headless: true });
    try {
        const context = await browser.newContext({ viewport: { width, height: 1000 }, deviceScaleFactor: 1.25 });
        const page = await context.newPage();
        const errors = [], requests = [];
        page.on('pageerror', e => errors.push(e.message));
        await page.route('**/*', route => { requests.push(route.request().url()); return route.abort(); });
        await page.setContent('<!doctype html><html><head></head><body><section id="request-order-draft-section"><div id="ro-groups"></div></section></body></html>');
        for (const css of ['assets/css/base.css', 'assets/css/components.css', 'assets/css/pages/procurement.css']) {
            await page.addStyleTag({ content: read(css) });
        }
        await page.evaluate(fixture => {
            window.fixture = fixture; window.events = []; window.alerts = [];
            window.alert = s => window.alerts.push(s);
            window.confirm = () => true;
            function wait(kind, payload) {
                window.events.push({ kind, payload });
                return new Promise((resolve, reject) => { window[kind + 'Resolve'] = resolve; window[kind + 'Reject'] = reject; });
            }
            window.KM = { DB: {
                isScopedReadEligible: () => true, getRequestOrders: () => fixture.orders,
                getWarehouses: () => [], getSkuDetails: () => [], adaptRequestOrderWorkspace: d => d,
                updateRequestOrderLineQty: payload => wait('save', payload),
                updateRequestOrderStatus: payload => wait('submit', payload)
            }, api: { workspaceApiActive: () => true, getWorkspace: () => wait('read') } };
        }, data());
        await page.addScriptTag({ content: instrumented });
        await page.evaluate(() => {
            window.paint = () => {
                document.getElementById('ro-groups').innerHTML = window.fixture.orders.map(o =>
                    window.__ui.renderCard(o, window.fixture.lines.filter(l => l.requestOrderId === o.requestOrderId))).join('');
                window.__ui._roApplyLocks_();
            };
            window.paint();
        });
        const card = page.locator('#ro-card-RO-A'), other = page.locator('#ro-card-RO-B');
        const save = card.locator('.ro-save-btn'), submit = card.locator('.ro-submit-btn');
        assert.deepEqual(await page.evaluate(() => window.__ui.validateCard('RO-A')), []);
        await page.evaluate(() => window.__ui.recomputeCard('RO-A'));
        assert.equal(await page.locator('#ro-total-qty-RO-A').textContent(), '37');
        assert.equal(await page.locator('#ro-total-ctn-RO-A').textContent(), '1');
        async function state(active, label) {
            await page.waitForFunction(({ active, label }) => document.querySelector('#ro-card-RO-A .ro-' + active + '-btn').textContent === label, { active, label });
            const result = await page.evaluate(() => {
                const states = id => [...document.querySelectorAll('#ro-card-' + id + ' .ro-save-btn, #ro-card-' + id + ' .ro-submit-btn')].map(b => {
                    const s = getComputedStyle(b), r = b.getBoundingClientRect();
                    const range = document.createRange(); range.selectNodeContents(b);
                    return { text: b.textContent, disabled: b.disabled, busy: b.getAttribute('aria-busy'),
                        clipped: range.getBoundingClientRect().width > r.width - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) + 1,
                        width: r.width, right: r.right, ellipsis: s.textOverflow === 'ellipsis' };
                });
                return { a: states('RO-A'), b: states('RO-B'), width: innerWidth, docWidth: document.documentElement.scrollWidth };
            });
            assert.deepEqual(result.a.map(b => b.text), active === 'save' ? [label, 'Submit'] : ['Save', label]);
            assert.ok(result.a.every(b => b.disabled && !b.clipped && !b.ellipsis));
            assert.deepEqual(result.a.map(b => b.busy), active === 'save' ? ['true', null] : [null, 'true']);
            assert.ok(result.b.every(b => !b.disabled && !b.busy && !b.clipped));
            assert.deepEqual(result.b.map(b => b.text), ['Save', 'Submit']);
            assert.ok(result.docWidth <= result.width + 1, JSON.stringify(result));
            return result;
        }
        async function finishRead() {
            await page.waitForFunction(() => typeof window.readResolve === 'function');
            await page.evaluate(() => { const done = window.readResolve; delete window.readResolve; done({ success: true, data: window.fixture }); });
            await page.waitForFunction(() => !document.querySelector('#ro-card-RO-A .ro-save-btn').disabled);
            assert.equal(await save.textContent(), 'Save'); assert.equal(await submit.textContent(), 'Submit');
        }
        const initial = [await save.boundingBox(), await submit.boundingBox()];
        await save.click();
        let busy = await state('save', 'Saving\u2026');
        assert.equal(await page.evaluate(() => window.events[0].payload.lines[0].approved_qty), 37);
        assert.deepEqual(busy.a.map(b => b.width), initial.map(r => r.width));
        await page.evaluate(() => { window.roSubmit('RO-A'); window.roSaveDraft('RO-A'); });
        assert.deepEqual(await page.evaluate(() => window.events.map(e => e.kind)), ['save']);
        await page.evaluate(() => window.paint());
        await state('save', 'Saving\u2026');
        const out = path.resolve(process.env.RO_DISPLAY_ARTIFACTS || path.join(root, 'output/ro-draft-display-20261209'));
        fs.mkdirSync(out, { recursive: true });
        await page.screenshot({ path: path.join(out, 'save-' + width + '.png'), fullPage: true });
        await page.evaluate(() => window.saveResolve({}));
        await finishRead();
        await submit.click();
        busy = await state('submit', 'Submitting\u2026');
        assert.deepEqual(await page.evaluate(() => window.events.map(e => e.kind)), ['save', 'read', 'submit']);
        assert.deepEqual(busy.a.map(b => b.width), initial.map(r => r.width));
        await page.screenshot({ path: path.join(out, 'submit-' + width + '.png'), fullPage: true });
        await page.evaluate(() => window.submitResolve({}));
        await finishRead();
        await save.click();
        await page.evaluate(() => window.saveReject(Object.assign(new Error('OFFLINE_REFUSED'), { kmServerAnswered: true })));
        await finishRead();
        assert.ok((await page.evaluate(() => window.alerts)).some(s => s.includes('OFFLINE_REFUSED')));
        assert.equal(await other.locator('.ro-submit-btn').textContent(), 'Submit');
        for (const value of ['1.5', '-1', '38']) {
            const bad = await page.evaluate(value => {
                document.querySelector('#ro-card-RO-A .ro-appr-input').value = value;
                return window.__ui.validateCard('RO-A');
            }, value);
            assert(bad.length > 0, value + ' must remain invalid (whole units / exact split)');
            assert(await save.isDisabled()); assert(await submit.isDisabled());
        }
        assert.deepEqual(errors, []); assert.deepEqual(requests, []);
        await context.close();
    } finally { await browser.close(); }
});
