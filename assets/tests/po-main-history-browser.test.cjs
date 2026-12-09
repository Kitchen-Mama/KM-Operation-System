'use strict';

// Offline browser only. No real browser profile, local server, or business API.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const test = require('node:test');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '../..');
const candidate = path.resolve(process.env.PO_RELEASE_ROOT || root);
const out = path.resolve(process.env.PO_HISTORY_ARTIFACTS || path.join(root, 'output/po-main-release-20261209'));
function dependency(rel) {
    const local=path.join(candidate,rel);
    return fs.existsSync(local)||!process.env.BASE_MAIN_ROOT ? local : path.join(process.env.BASE_MAIN_ROOT,rel);
}
const runtimePaths = Object.fromEntries(['js','html','css'].map(type=>['purchase-order-list.'+type,'assets/'+type+'/pages/purchase-order-list.'+type]));
const widths = [1440, 1024, 390];
const report = { offline: true, candidate: path.relative(root, candidate), cases: [], startedAt: new Date().toISOString() };
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const hash = text => crypto.createHash('sha256').update(text).digest('hex');
let candidateContents;

function fixtureData(extraHistory = false) {
    const orders = [], lines = [];
    function po(id, status, supplier, date, details) {
        orders.push({ purchaseOrderId: id, poNo: id, kmPoNo: 'KM-' + id,
            orderStatus: status, status, supplierName: supplier, supplierId: supplier,
            warehouseId: 'FACTORY', orderDate: date, createdAt: date,
            expectedCompletionDate: '2026-12-20', company: 'KM', currency: 'USD' });
        details.forEach((detail, i) => lines.push({ purchaseOrderId: id,
            purchaseOrderLineId: id + '-line-' + i, orderedQty: 10, completedQty: 10,
            shippedQty: 10, series: 'Series Alpha', ...detail }));
    }
    po('HISTORY-ZERO', 'completed', 'Supplier Alpha', '2026-12-01', [
        { sku: 'HIST-ALPHA', remainingQty: 0 }, { sku: 'HIST-SECOND', remainingQty: '0' }
    ]);
    po('HISTORY-OLD', 'completed', 'Supplier Beta', '2026-11-01', [{ sku: 'HIST-BETA', remainingQty: 0, series: 'Series Beta' }]);
    po('HISTORY-LONG', 'completed', 'Supplier Gamma', '2026-12-03', [{ sku: 'HIST-LONG', remainingQty: 0, series: 'Series Gamma', note: 'LONG-NOTE-' + 'Z'.repeat(320) }]);
    orders[orders.length - 1].kmPoNo = 'KM-LONG-' + 'X'.repeat(140) + '<img src=x onerror="window.__injected=true">';
    po('PARTIAL-REMAINING', 'completed', 'Supplier Alpha', '2026-12-02', [
        { sku: 'PARTIAL-ZERO-SKU', remainingQty: 0 },
        { sku: 'PARTIAL-POSITIVE-SKU', remainingQty: 7, shippedQty: 3 }
    ]);
    po('DRAFT-ZERO', 'draft', 'Supplier Alpha', '2026-12-02', [{ sku: 'DRAFT-SKU', orderedQty: 0, completedQty: 0, shippedQty: 0, remainingQty: 0 }]);
    po('PRODUCTION-ZERO', 'in_production', 'Supplier Alpha', '2026-12-02', [{ sku: 'PRODUCTION-SKU', completedQty: 0, shippedQty: 0, remainingQty: 0 }]);
    for (const [suffix, value] of [['EMPTY', ''], ['NULL', null], ['MISSING', undefined], ['INVALID', 'unknown']]) {
        po('UNKNOWN-' + suffix, 'completed', 'Supplier Beta', '2026-12-02', [{ sku: 'UNKNOWN-' + suffix + '-SKU', remainingQty: value, series: 'Series Beta' }]);
    }
    if (extraHistory) for (let i = 1; i <= 26; i++) {
        po('HISTORY-PAGE-' + String(i).padStart(2, '0'), 'completed', 'Supplier Delta', '2026-10-01', [{ sku: 'PAGE-SKU-' + i, remainingQty: 0, series: 'Series Delta' }]);
    }
    const skuDetails = lines.map(line => ({ sku: line.sku,
        category: line.series === 'Series Beta' ? 'Category Beta' : line.series === 'Series Gamma' ? 'Category Gamma' : 'Category Alpha', series: line.series }));
    const detailsByPurchaseOrderId = {};
    for (const line of lines) {
        line.raw = { purchase_order_id: line.purchaseOrderId, purchase_order_line_id: line.purchaseOrderLineId,
            completed_qty: line.completedQty, shipped_qty: line.shippedQty, remaining_qty: line.remainingQty };
        const detail = detailsByPurchaseOrderId[line.purchaseOrderId] ||= { lines: [] };
        detail.lines.push({ remainingQty: line.remainingQty, raw: { ...line.raw } });
    }
    return { orders, lines, skuDetails, detailsByPurchaseOrderId,
        warehouses: [{ warehouseId: 'FACTORY', warehouseName: 'Factory Offline' }] };
}

async function waitForCandidate() {
    const timeout = Number(process.env.PO_HISTORY_WAIT_MS || 10000), start = Date.now();
    let previous = '';
    while (Date.now() - start <= timeout) {
        const names = ['purchase-order-list.js', 'purchase-order-list.html', 'purchase-order-list.css'];
        if (names.every(name => fs.existsSync(path.join(candidate, runtimePaths[name])))) {
            const contents = names.map(name => fs.readFileSync(path.join(candidate, runtimePaths[name]), 'utf8'));
            const stamp = hash(contents.join('\n'));
            if (stamp === previous && /history/i.test(contents[0])) {
                report.candidateHashes = Object.fromEntries(names.map((name, i) => [name, hash(contents[i])]));
                candidateContents = Object.fromEntries(names.map((name, i) => [name, contents[i]]));
                return;
            }
            previous = stamp;
        }
        await delay(1000);
    }
    throw new Error('PO History runtime JS/HTML/CSS not ready within offline test wait window');
}

async function loadPage(browser, width, mode = 'workspace', extraHistory = false) {
    const context = await browser.newContext({ viewport: { width, height: 950 }, serviceWorkers: 'block' });
    const page = await context.newPage(), errors = [], blocked = [];
    page.setDefaultTimeout(5000);
    await page.clock.setFixedTime(new Date('2026-12-09T04:00:00Z'));
    page.on('pageerror', error => errors.push(error.message));
    await context.route('**/*', route => { blocked.push(route.request().url()); return route.abort('blockedbyclient'); });
    await page.setContent('<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><main class="content-area">' + candidateContents['purchase-order-list.html'] + '</main></body></html>');
    // The application's shared date picker lives in index, not the page partial.
    // Parse just its DOM; never load index scripts or connect any endpoint.
    await page.evaluate(index => {
        const doc = new DOMParser().parseFromString(index, 'text/html');
        for (const id of ['frDateBackdrop', 'frDateModal']) {
            const el = doc.getElementById(id);
            if (!el) throw new Error('Shared date markup missing: ' + id);
            document.body.appendChild(document.importNode(el, true));
        }
    }, fs.readFileSync(dependency('index.html'), 'utf8'));
    const sheets = await page.evaluate(index => Array.from(new DOMParser().parseFromString(index,'text/html').querySelectorAll('link[rel="stylesheet"]')).map(el=>el.getAttribute('href')).filter(href=>href&&href.startsWith('assets/')&&!href.includes('purchase-order-list.css')),fs.readFileSync(dependency('index.html'),'utf8'));
    for(const href of sheets) await page.addStyleTag({path:dependency(href.split('?')[0])});
    await page.addStyleTag({ content: candidateContents['purchase-order-list.css'] });
    await page.evaluate(({ data, mode }) => {
        window.__r12 = { reads: [], writes: [], calls: [], blockedCalls: [], before: JSON.stringify(data), data };
        const forbidden = name => (...args) => {
            window.__r12.writes.push({ name, args });
            throw new Error('Offline harness refused business command: ' + name);
        };
        const db = {
            isScopedReadEligible: () => true,
            getPurchaseOrders: () => data.orders, getPurchaseOrderLines: () => data.lines,
            getSkuDetails: () => data.skuDetails, getWarehouses: () => data.warehouses,
            adaptPurchaseOrderWorkspace: dto => ({ orders: dto.orders.map(order => ({ ...order })),
                lines: dto.lines.map(line => ({ ...line })), skuDetails: dto.skuDetails, warehouses: dto.warehouses }),
            loadOperationDb: forbidden('loadOperationDb')
        };
        window.KM = { DB: new Proxy(db, { get(target, name) { return name in target ? target[name] : forbidden('DB.' + String(name)); } }),
            api: { workspaceApiActive: name => mode === 'workspace' && name === 'purchaseOrder',
                getWorkspace: async (name, args) => {
                    window.__r12.reads.push({ name, args });
                    if (name !== 'purchaseOrder') throw new Error('Unexpected mocked workspace');
                    return { success: true, data };
                } } };
        window._opDbCache = { _sourceMode: 'mock-offline' };
        window.showSection = name => window.__r12.calls.push({ type: 'showSection', name });
        window.alert = message => { throw new Error('Unexpected alert: ' + message); };
        window.confirm = forbidden('confirm');
        for (const name of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource']) window[name] = forbidden(name);
        navigator.sendBeacon = forbidden('sendBeacon');
        document.getElementById('purchase-order-list-section').classList.add('active');
    }, { data: fixtureData(extraHistory), mode });
    await page.addScriptTag({ path: dependency('assets/js/utils/multi-select-filter.js') });
    // Execute the candidate unmodified through its public lifecycle entry point.
    await page.addScriptTag({ content: candidateContents['purchase-order-list.js'] });
    await page.evaluate(() => window.initPurchaseOrderListPage());
    await page.waitForFunction(() => document.querySelector('#pol-tbody .pol-group-start'));
    assert.equal(await page.evaluate(() => typeof window.lucide), 'undefined', 'Harness must not hide missing lucide behind a stub/library');
    return { context, page, errors, blocked };
}

async function assertNoPageOverflow(page, label) {
    const size = await page.evaluate(() => ({ width: innerWidth,
        document: document.documentElement.scrollWidth, body: document.body.scrollWidth,
        culprits: Array.from(document.body.querySelectorAll('*')).filter(el => {
            const r = el.getBoundingClientRect();
            return r.width && r.right > innerWidth + 1 && !el.closest('.procurement-table-wrap');
        }).slice(0, 8).map(el => ({ id: el.id, class: el.className, right: el.getBoundingClientRect().right })) }));
    assert(size.document <= size.width + 1 && size.body <= size.width + 1, label + ': page overflow ' + JSON.stringify(size));
}

async function assertNoWrites(page) {
    const state = await page.evaluate(() => ({ writes: window.__r12.writes,
        unchanged: window.__r12.before === JSON.stringify(window.__r12.data), injected: !!window.__injected, navigation: window.__r12.calls }));
    assert.deepEqual(state.writes, []);
    assert.deepEqual(state.navigation, []);
    assert.equal(state.unchanged, true);
    assert.equal(state.injected, false);
}

async function assertRowsContain(locator, expected, absent = []) {
    const text = await locator.innerText();
    assert(!/(?:KM )?PO No:/.test(text), 'Order titles must show numbers without prefixes');
    for (const value of expected) assert(text.includes(value), 'Expected visible PO/SKU: ' + value + '\n' + text);
    for (const value of absent) assert(!text.includes(value), 'Unexpected visible PO/SKU: ' + value + '\n' + text);
}

async function assertCentered(page, modal) {
    const box = await modal.boundingBox(), viewport = page.viewportSize();
    assert(box && box.width > 0 && box.height > 0, 'History modal is blank');
    assert(box.x >= -1 && box.x + box.width <= viewport.width + 1, 'Modal horizontal overflow: ' + JSON.stringify(box));
    assert(box.y >= -1 && box.y + box.height <= viewport.height + 1, 'Modal vertical overflow: ' + JSON.stringify(box));
    assert(Math.abs(box.x + box.width / 2 - viewport.width / 2) <= 3, 'Modal not horizontally centered: ' + JSON.stringify(box));
    assert(Math.abs(box.y + box.height / 2 - viewport.height / 2) <= 3, 'Modal not vertically centered: ' + JSON.stringify(box));
    await assertNoPageOverflow(page, 'modal-' + viewport.width);
}

async function assertHistoryTableFraming(page) {
    const table = page.locator('.pol-history-table-wrap');
    const headers = page.locator('#pol-history-head th');
    assert.equal(await headers.count(), 10, 'History must retain all 10 columns');
    if (page.viewportSize().width >= 1024) {
        const box = await table.boundingBox();
        for (let i = 0; i < 10; i++) {
            const header = await headers.nth(i).boundingBox();
            assert(header && header.x >= box.x - 1 && header.x + header.width <= box.x + box.width + 1,
                'Desktop History column ' + (i + 1) + ' is pushed out of view by long PO: ' + JSON.stringify({ header, table: box }));
        }
        assert.equal(await table.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true,
            'Desktop History table must show all columns without horizontal scrolling');
        assert.equal(await page.locator('#pol-history-tbody td.pc-num').evaluateAll(cells => cells.every(el => {
            const rect = el.getBoundingClientRect(), wrapper = el.closest('.pol-history-table-wrap').getBoundingClientRect();
            return rect.x >= wrapper.x - 1 && rect.right <= wrapper.right + 1 && el.scrollWidth <= el.clientWidth + 1;
        })), true, 'Desktop quantities must remain readable inside History table');
        const long = page.locator('#pol-history-tbody [data-po-id="HISTORY-LONG"]');
        if (await long.count()) assert.equal(await long.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true,
            'Desktop long PO anchor must wrap within its allocated column');
    }
}

async function chooseHistoryFilter(page, key, text) {
    const mount = page.locator('#pol-h-' + key + '-mount');
    await mount.locator('.kmf-trigger').click();
    const search = mount.locator('.kmf-search');
    await search.fill(text);
    const options = mount.locator('.kmf-item:visible');
    assert.equal(await options.count(), 1, key + ' option search did not narrow to one result');
    await options.locator('input[type="checkbox"]').check();
    await mount.locator('.kmf-trigger').click();
}

async function assertFocusTrap(page, modal) {
    const focusable = `button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]`;
    await modal.evaluate((el, selector) => {
        const all = Array.from(el.querySelectorAll(selector)).filter(e => e.getClientRects().length && !e.closest('[hidden], [inert]'));
        all[all.length - 1].focus();
    }, focusable);
    await page.keyboard.press('Tab');
    assert.equal(await modal.evaluate((el, selector) => {
        const all = Array.from(el.querySelectorAll(selector)).filter(e => e.getClientRects().length && !e.closest('[hidden], [inert]'));
        return document.activeElement === all[0];
    }, focusable), true, 'Tab must wrap to first modal control');
    await page.keyboard.press('Shift+Tab');
    assert.equal(await modal.evaluate((el, selector) => {
        const all = Array.from(el.querySelectorAll(selector)).filter(e => e.getClientRects().length && !e.closest('[hidden], [inert]'));
        return document.activeElement === all[all.length - 1];
    }, focusable), true, 'Shift+Tab must wrap to last modal control');
}

async function assertUnqueried(page) {
    assert.equal(await page.locator('#pol-history-tbody tr').count(),0,'Unqueried History must not retain even hidden old rows');
    for(const id of ['pol-history-meta','pol-history-results','pol-history-pagination']) assert.equal(await page.locator('#'+id).isVisible(),false,'Unqueried '+id+' should be hidden');
}
async function assertFilterAlignment(page, selector) {
    const geometry=await page.locator(selector).evaluate(bar=>{
        const rect=el=>{const r=el.getBoundingClientRect();return {top:r.top,bottom:r.bottom,height:r.height,left:r.left,right:r.right};};
        return {fields:Array.from(bar.querySelectorAll(':scope > .procurement-filter')).map(field=>({
            name:field.querySelector(':scope > label').textContent,field:rect(field),label:rect(field.querySelector(':scope > label')),
            control:rect(field.querySelector('.kmf-trigger,.history-date-trigger,.pc-input'))})),
            commands:Array.from(bar.querySelectorAll(':scope > .pc-btn')).map(button=>({name:button.textContent,rect:rect(button)}))};
    });
    const close=(a,b,label)=>assert(Math.abs(a-b)<=1,label+': '+a+' != '+b+' '+JSON.stringify(geometry));
    const controlHeight=geometry.fields[0].control.height;
    assert(controlHeight>=32,'Actual filter controls must have usable dimensions');
    for(const field of geometry.fields){
        close(field.label.height,16,selector+' '+field.name+' label height');
        close(field.label.top,field.field.top,selector+' '+field.name+' label top');
        close(field.control.top-field.label.bottom,4,selector+' '+field.name+' label/control gap');
        close(field.control.height,controlHeight,selector+' '+field.name+' control height');
        close(field.control.bottom,field.field.bottom,selector+' '+field.name+' control bottom');
    }
    for(const command of geometry.commands){
        close(command.rect.height,controlHeight,selector+' '+command.name+' command height');
        const row=geometry.fields.filter(field=>Math.abs(field.field.bottom-command.rect.bottom)<=2);
        row.forEach(field=>{close(command.rect.top,field.control.top,'same-row command/control top');close(command.rect.bottom,field.control.bottom,'same-row command/control bottom');});
    }
    report.alignment ||= [];report.alignment.push({width:page.viewportSize().width,selector,...geometry});
    return geometry;
}

async function runViewport(browser, width) {
    const state = await loadPage(browser, width);
    const { page } = state;
    try {
        const mainRows = page.locator('#pol-tbody');
        await assertRowsContain(mainRows, ['PRODUCTION-ZERO'], ['HISTORY-ZERO', 'HISTORY-OLD', 'HISTORY-LONG']);
        await page.locator('#pol-tabs [data-tab="ready"]').click();
        await assertRowsContain(mainRows, ['PARTIAL-ZERO-SKU', 'PARTIAL-POSITIVE-SKU', 'UNKNOWN-EMPTY', 'UNKNOWN-NULL', 'UNKNOWN-MISSING', 'UNKNOWN-INVALID'], ['HISTORY-ZERO', 'HISTORY-OLD', 'HISTORY-LONG']);
        await assertNoPageOverflow(page, 'main-' + width);
        const mainGeometry=await assertFilterAlignment(page,'#pol-filter-bar');
        await page.screenshot({ path: path.join(out, 'po-main-' + width + '.png'), fullPage: true });

        // Main SKU filtering must not archive a partially remaining order or hide
        // its other SKU rows; History's own query must be independent of main.
        await page.locator('#pol-f-sku').fill('PARTIAL-ZERO-SKU');
        await page.locator('#pol-filter-bar').getByRole('button', { name: 'Search', exact: true }).click();
        await assertRowsContain(mainRows, ['PARTIAL-ZERO-SKU', 'PARTIAL-POSITIVE-SKU'], ['UNKNOWN-EMPTY']);
        const trigger = page.locator('#pol-history-trigger');
        await trigger.click();
        const modal = page.locator('#pol-history-dialog'), overlay = page.locator('#pol-history-overlay');
        await modal.waitFor({ state: 'visible' });
        assert.equal(await modal.getAttribute('role'), 'dialog');
        assert.equal(await modal.getAttribute('aria-modal'), 'true');
        assert.equal(await page.locator('#pol-history-close').evaluate(el => !!el.innerText.trim()), true,
            'History Close must have a visible fallback glyph without lucide');
        await assertCentered(page, modal);
        const historyRows = page.locator('#pol-history-tbody');
        const historyOnly = ['HISTORY-ZERO', 'HISTORY-OLD', 'HIST-LONG'];
        const nonHistory = ['PARTIAL-REMAINING', 'DRAFT-ZERO', 'PRODUCTION-ZERO', 'UNKNOWN-'];
        await assertUnqueried(page);
        const historyGeometry=await assertFilterAlignment(page,'.pol-history-filters');
        for(const field of historyGeometry.fields){
            const main=mainGeometry.fields.find(item=>item.name.split(' / ')[0]===field.name.split(' / ')[0]);
            assert(main,'Missing matching main filter: '+field.name);
            assert.equal(field.control.height,main.control.height);assert.equal(field.label.height,main.label.height);
            assert.equal(field.control.top-field.field.top,main.control.top-main.field.top);
        }
        await page.screenshot({path:path.join(out,'po-history-unqueried-'+width+'.png')});
        await modal.getByRole('button',{name:'Search',exact:true}).click();
        await assertRowsContain(historyRows, historyOnly, nonHistory);
        await assertHistoryTableFraming(page);
        await page.screenshot({ path: path.join(out, 'po-history-' + width + '.png'), fullPage: false });
        await assertFocusTrap(page, modal);

        for (const [key, text, expected] of [['supplier', 'Supplier Alpha', 'HISTORY-ZERO'], ['category', 'Category Beta', 'HISTORY-OLD'], ['series', 'Series Gamma', 'HIST-LONG']]) {
            await chooseHistoryFilter(page, key, text);
            await assertUnqueried(page);
            await modal.getByRole('button',{name:'Search',exact:true}).click();
            await assertRowsContain(historyRows, [expected], historyOnly.filter(id => id !== expected));
            await modal.getByRole('button', { name: 'Reset', exact: true }).click();
            await assertUnqueried(page);
            await modal.getByRole('button',{name:'Search',exact:true}).click();
            await assertRowsContain(historyRows, historyOnly, nonHistory);
        }
        await page.locator('#pol-h-sku').fill('hist-beta');
        await assertUnqueried(page);
        await modal.getByRole('button', { name: 'Search', exact: true }).click();
        await assertRowsContain(historyRows, ['HISTORY-OLD', 'HIST-BETA'], ['HISTORY-ZERO', 'HIST-LONG']);
        await modal.getByRole('button', { name: 'Reset', exact: true }).click();
        await assertUnqueried(page);
        await modal.getByRole('button',{name:'Search',exact:true}).click();
        await assertHistoryTableFraming(page);

        await page.locator('#pol-h-date').click();
        const date = page.locator('#frDateModal');
        await date.waitFor({ state: 'visible' });
        await page.locator('#frCalendarStartBody .fr-calendar-day:not(.is-disabled)').getByText('1', { exact: true }).click();
        await page.locator('#frCalendarEndBody .fr-calendar-day:not(.is-disabled)').getByText('1', { exact: true }).click();
        assert.equal(await page.locator('#frStartDisplay').inputValue(), '2026-12-01');
        await assertCentered(page, date);
        await page.screenshot({ path: path.join(out, 'po-history-date-' + width + '.png'), fullPage: false });
        await page.locator('#frDateApply').click();
        await assertUnqueried(page);
        await modal.getByRole('button',{name:'Search',exact:true}).click();
        await assertRowsContain(historyRows, ['HISTORY-ZERO'], ['HISTORY-OLD', 'HIST-LONG']);
        await modal.getByRole('button', { name: 'Reset', exact: true }).click();
        await assertUnqueried(page);
        await modal.getByRole('button',{name:'Search',exact:true}).click();

        const rowLink = historyRows.locator('[data-po-id="HISTORY-ZERO"]');
        await rowLink.click();
        const view = page.locator('#pol-view-modal');
        await view.waitFor({ state: 'visible' });
        await assertRowsContain(view, ['HIST-ALPHA', 'HIST-SECOND']);
        assert.equal(await view.getByRole('button', { name: /Save|Edit|Send|Receive|Update|Open in Overview/i }).count(), 0, 'History detail must be read-only');
        await assertCentered(page, view.locator('.pc-modal'));
        await page.screenshot({ path: path.join(out, 'po-history-view-' + width + '.png'), fullPage: false });
        await page.keyboard.press('Escape');
        assert.equal(await view.count(), 0);
        assert.equal(await rowLink.evaluate(el => el === document.activeElement), true, 'View must restore row-link focus');
        await assertNoWrites(page);
        await page.keyboard.press('Escape');
        assert.equal(await overlay.isVisible(), false);
        assert.equal(await trigger.evaluate(el => el === document.activeElement), true, 'Escape must restore History trigger focus');

        await trigger.click();
        await assertUnqueried(page);
        await page.locator('#pol-history-close').click();
        assert.equal(await overlay.isVisible(), false);
        assert.equal(await trigger.evaluate(el => el === document.activeElement), true, 'Close must restore History trigger focus');
        await trigger.click();
        await assertUnqueried(page);
        const dialogBox = await modal.boundingBox();
        await overlay.click({ position: { x: 2, y: Math.max(1, dialogBox.y / 2) } });
        assert.equal(await overlay.isVisible(), false);
        assert.equal(await trigger.evaluate(el => el === document.activeElement), true, 'Backdrop must restore History trigger focus');
        await assertNoPageOverflow(page, 'closed-' + width);
        await assertNoWrites(page);
        assert.deepEqual(state.errors, []);
        assert.equal(await page.evaluate(() => window.__r12.reads.length), 1, 'Only one mocked purchaseOrder workspace read is allowed');
        return { width, checks: 'classification, main SKU independence, history filters, centered modals, focus trap/restore, read-only row view', pageerrors: state.errors, abortedNetwork: state.blocked };
    } catch (error) {
        await page.screenshot({ path: path.join(out, 'po-failure-' + width + '.png'), fullPage: true });
        error.message += '\npageerrors: ' + JSON.stringify(state.errors);
        throw error;
    } finally { await state.context.close(); }
}

async function runPagination(browser, width) {
    const { context, page, errors, blocked } = await loadPage(browser, width, 'broad', true);
    try {
        await page.locator('#pol-history-trigger').click();
        await assertUnqueried(page);
        await page.locator('#pol-history-dialog').getByRole('button',{name:'Search',exact:true}).click();
        const pagination = page.locator('#pol-history-pagination');
        const rows = page.locator('#pol-history-tbody .pol-group-start');
        assert.equal(await rows.count(), 25);
        assert.match(await pagination.innerText(), /Page 1 of 2/);
        await pagination.getByRole('button', { name: 'Next', exact: true }).click();
        assert.equal(await rows.count(), 4);
        assert.match(await pagination.innerText(), /Page 2 of 2/);
        await assertCentered(page, page.locator('#pol-history-dialog'));
        await assertHistoryTableFraming(page);
        await page.screenshot({ path: path.join(out, 'po-history-page2-' + width + '.png'), fullPage: false });
        await page.locator('#pol-h-sku').fill('hist-alpha');
        await assertUnqueried(page);
        await page.locator('#pol-h-sku').press('Enter');
        assert.equal(await rows.count(), 1);
        assert.equal(await pagination.isVisible(), false);
        await assertRowsContain(page.locator('#pol-history-tbody'), ['HIST-ALPHA', 'HIST-SECOND']);
        await page.locator('#pol-history-dialog').getByRole('button', { name: 'Reset', exact: true }).click();
        await assertUnqueried(page);
        await page.locator('#pol-history-dialog').getByRole('button',{name:'Search',exact:true}).click();
        assert.equal(await rows.count(), 25);
        assert.match(await pagination.innerText(), /Page 1 of 2/);
        const table = page.locator('.pol-history-table-wrap');
        await table.evaluate(el => { el.scrollLeft = el.scrollWidth; });
        await assertNoPageOverflow(page, 'scrolled-history-table-' + width);
        await page.screenshot({ path: path.join(out, 'po-history-scroll-' + width + '.png'), fullPage: false });
        await assertNoWrites(page);
        assert.deepEqual(errors, []);
        assert.equal(await page.evaluate(() => window.__r12.reads.length), 0, 'Broad-cache test must not query workspace');
        return { width, mode: 'broad', checks: '29-history-order pagination, Enter search resets page, reset, horizontal table scroll, no lucide/no writes', pageerrors: errors, abortedNetwork: blocked };
    } catch (error) {
        await page.screenshot({ path: path.join(out, 'po-pagination-failure-' + width + '.png'), fullPage: true });
        error.message += '\npageerrors: ' + JSON.stringify(errors);
        throw error;
    } finally { await context.close(); }
}

async function main() {
    fs.mkdirSync(out, { recursive: true });
    await waitForCandidate();
    const browser = await chromium.launch({ headless: true,
        ...(process.env.CHROME_EXECUTABLE ? {executablePath:process.env.CHROME_EXECUTABLE} : {}) });
    try {
        for (const width of widths) {
            try { report.cases.push({ ...await runViewport(browser, width), passed: true }); }
            catch (error) { report.cases.push({ width, passed: false, error: error.stack }); }
            try { report.cases.push({ ...await runPagination(browser, width), passed: true }); }
            catch (error) { report.cases.push({ width, mode: 'broad', passed: false, error: error.stack }); }
        }
    } finally { await browser.close(); }
    report.candidateStable = Object.entries(report.candidateHashes).every(([name, value]) => hash(fs.readFileSync(path.join(candidate, runtimePaths[name]), 'utf8')) === value);
    assert.equal(report.candidateStable, true, 'Candidate changed during run; rerun before reporting final results');
    assert(report.cases.every(item => item.passed), JSON.stringify(report.cases.filter(item => !item.passed), null, 2));
}
test('offline History browser: 1440/1024/390, alignment and explicit queries', {timeout:120000}, async()=>{
    try { await main(); } catch(error) { report.error=error.stack; throw error; }
    finally { report.finishedAt=new Date().toISOString();fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'po-history-offline-results.json'),JSON.stringify(report,null,2)+'\n'); }
});
module.exports = { fixtureData };
