'use strict';

const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = process.env.PO_RELEASE_ROOT || path.resolve(__dirname, '../..');
const base = process.env.BASE_MAIN_ROOT || root;
function read(file) {
    const candidate = path.join(root, file);
    return fs.readFileSync(fs.existsSync(candidate) ? candidate : path.join(base, file), 'utf8');
}
const script = read('assets/js/pages/request-order-draft.js');
const source = script.replace(/\}\)\(\);\s*$/, `window.__ui = {
    recomputeCard, decisionTargets,
    get locks() { return Object.keys(_roLocks); },
    get gates() { return Object.keys(_roNeedsReadback); }
}; })();`);
assert.notEqual(source, script, 'the offline harness must expose its read-only probes');
const styles = ['base.css', 'components.css', 'pages/procurement.css'].map(file => read('assets/css/' + file));
const buckets = ['T1', 'T2', 'T3'];
let browser;

before(async () => {
    const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
    browser = await chromium.launch({ executablePath: process.env.CHROME_EXECUTABLE, headless: true });
});
after(async () => { if (browser) await browser.close(); });

function fixture() {
    const data = { orders: [], lines: [], lineSources: [], warehouses: [], skuDetails: [], supplierPriceList: [] };
    for (const id of ['R', 'OTHER']) {
        data.orders.push({ requestOrderId: id, requestOrderNo: 'REQ-' + id, company: 'KM', status: 'draft', createdAt: '2026-12-16' });
    }
    function add(order, sku, bucket, country) {
        const id = order === 'R' ? [sku, bucket, country].join('-') : 'OTHER-' + sku;
        const month = '2027-0' + bucket.slice(1);
        data.lines.push({ requestOrderId: order, requestOrderLineId: id, sku, series: 'SERIES', company: 'KM',
            requestBucket: bucket, requestMonth: month, requestedQty: 40, approvedQty: 40, unitsPerCarton: 40, lineStatus: 'draft' });
        data.lineSources.push({ requestOrderId: order, requestOrderLineId: id, sku, company: 'KM', country, marketplace: 'Amazon', sourceMonth: month });
    }
    for (const sku of ['SKU-A', 'SKU-B']) for (const bucket of buckets) for (const country of ['US', 'CA']) add('R', sku, bucket, country);
    add('OTHER', 'SKU-A', 'T1', 'US');
    add('OTHER', 'SKU-B', 'T1', 'CA');
    return data;
}

async function setup(t, width = 1440) {
    const context = await browser.newContext({ viewport: { width, height: 1000 }, locale: 'en-US', offline: true, serviceWorkers: 'block' });
    const page = await context.newPage();
    const errors = [], network = [], dialogs = [];
    t.after(async () => {
        await context.close();
        assert.deepEqual({ errors, network, dialogs }, { errors: [], network: [], dialogs: [] });
    });
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', async dialog => { dialogs.push(dialog.message()); await dialog.dismiss(); });
    await page.route('**/*', route => { network.push(route.request().url()); return route.abort(); });
    await page.setContent('<!doctype html><html><body><section id="request-order-draft-section"><div id="ro-groups"></div></section></body></html>');
    for (const content of styles) await page.addStyleTag({ content });
    await page.evaluate(data => {
        const f = window.f = {
            data, writes: [], events: [], requests: [], gaps: [], confirms: [], alerts: [], releases: {},
            epoch: 1, environment: 'SYNTHETIC', legacy: false, cancelAttempts: 0
        };
        const orderLines = id => data.lines.filter(line => line.requestOrderId === id);
        const pause = key => new Promise(resolve => { f.releases[key] = resolve; });
        const typed = fields => Object.assign(new Error('Synthetic server refusal'), fields);
        function write(kind, payload) {
            f.writes.push({ kind, payload: structuredClone(payload) });
            f.events.push(kind);
        }
        window.alert = message => f.alerts.push(message);
        window.confirm = message => { f.confirms.push(message); return !f.decline; };
        window.KM = {
            api: {
                workspaceApiActive: () => !f.legacy,
                async getWorkspace(name, params, opts) {
                    const id = params.filters?.requestOrderId;
                    f.requests.push({ name, params, hasSignal: opts?.signal instanceof AbortSignal });
                    f.events.push(id ? 'read:' + id : 'read:all');
                    if (f.failRead) return { success: false, errors: [{ code: 'OFFLINE', message: 'Synthetic read failure' }] };
                    const copy = structuredClone(data);
                    if (!id) return { success: true, data: copy };
                    const lines = copy.lines.filter(line => line.requestOrderId === id);
                    const requestOrders = copy.orders.filter(order => order.requestOrderId === id)
                        .map(order => ({ ...order, lineCount: lines.length }));
                    const detailsByRequestOrderId = { [id]: { lines, lineSources: copy.lineSources.filter(s => s.requestOrderId === id) } };
                    const pagination = { pageNumber: 1, pageSize: 1, totalItems: requestOrders.length, totalPages: requestOrders.length };
                    if (f.corrupt === 'pagination') pagination.totalItems = 2;
                    if (f.corrupt === 'pageSize') pagination.pageSize = 2;
                    if (f.corrupt === 'missingLine') lines.pop();
                    if (f.corrupt === 'extraDetails') detailsByRequestOrderId.OTHER = { lines: [] };
                    if (f.corrupt === 'foreignHeader') requestOrders[0].requestOrderId = 'OTHER';
                    if (f.corrupt === 'foreignLine') lines[0].requestOrderId = 'OTHER';
                    if (f.corrupt === 'duplicateLine') { lines.push({ ...lines[0] }); requestOrders[0].lineCount++; }
                    if (f.corrupt === 'parentStatus') requestOrders[0].status = requestOrders[0].status === 'draft' ? 'cancelled' : 'draft';
                    if (f.corrupt === 'epoch') f.epoch++;
                    if (f.corrupt === 'environment') f.environment = 'CHANGED';
                    if (f.holdTarget === id) await pause('target:' + id);
                    return { success: true, data: { ...copy, requestOrders, detailsByRequestOrderId, pagination } };
                }
            },
            DB: {
                isScopedReadEligible: () => true,
                getRequestOrders: () => data.orders,
                getRequestOrderLines: () => data.lines,
                getRequestOrderLineSources: () => data.lineSources,
                adaptRequestOrderWorkspace(dto) {
                    if (!dto.requestOrders) return dto;
                    const details = Object.values(dto.detailsByRequestOrderId);
                    return { ...dto, orders: dto.requestOrders, lines: details.flatMap(d => d.lines), lineSources: details.flatMap(d => d.lineSources || []) };
                },
                sourceWriteEpoch: () => ({ planning: f.epoch }),
                envId: () => f.environment,
                async getOrderPlanningGap(scope) {
                    f.gaps.push(scope);
                    if (f.holdGap) await pause('gap:' + scope.country);
                    return { success: true, data: { gap_readiness: { ready: true }, rows: ['SKU-A', 'SKU-B']
                        .map(sku => ({ ...scope, sku, calculated_at: '2026-12-16' })) } };
                },
                async updateRequestOrderLineQty(payload) {
                    write('qty', payload);
                    if (f.holdQty) await pause('qty');
                    if (f.qtyMode === 'refusal') throw typed({ kmServerAnswered: true, zero_write: true });
                    const dateFields = { inspection_date: 'inspectionDate', expected_ready_date: 'expectedReadyDate',
                        expected_ship_date: 'expectedShipDate', supplier_expected_ready_date: 'supplierExpectedReadyDate' };
                    let updated = 0, skipped = 0, created = 0;
                    for (const [i, edit] of payload.lines.entries()) {
                        if (f.qtyMode === 'partial' && i > 0) throw typed({ kmServerAnswered: true, zero_write: false });
                        if (f.qtyMode === 'skipped' && i > 0) { skipped++; continue; }
                        let line = data.lines.find(row => row.requestOrderLineId === edit.request_order_line_id && row.lineStatus === 'draft');
                        if (edit.new_line) {
                            line = { requestOrderId: edit.request_order_id, requestOrderLineId: 'NEW-' + i,
                                sku: edit.sku, company: edit.company, requestBucket: edit.request_bucket,
                                requestedQty: 0, unitsPerCarton: edit.units_per_carton, lineStatus: 'draft' };
                            data.lines.push(line);
                            created++;
                        }
                        if (!line) throw new Error('Fixture received an invalid quantity edit');
                        line.approvedQty = edit.approved_qty;
                        for (const [field, key] of Object.entries(dateFields)) if (Object.hasOwn(edit, field)) line[key] = edit[field];
                        updated++;
                        f.epoch++;
                    }
                    if (f.qtyMode === 'unknown') throw new TypeError('Failed to fetch');
                    return { updated, skipped, created_lines: created, warnings: [] };
                },
                async cancelRequestOrderTier(payload) {
                    write('cancel', payload);
                    f.cancelAttempts++;
                    if (f.holdCancel) await pause('cancel');
                    if (f.lockError && f.cancelAttempts <= f.lockError.attempts) throw typed(f.lockError.fields);
                    if (f.cancelMode === 'refusal') throw typed({ kmServerAnswered: true, zero_write: true });
                    const ids = new Set(payload.request_order_line_ids);
                    let cancelled = 0;
                    for (const line of data.lines) {
                        if (!ids.has(line.requestOrderLineId) || line.lineStatus !== 'draft' || (f.cancelMode === 'partial' && cancelled)) continue;
                        line.lineStatus = 'cancelled';
                        cancelled++;
                        f.epoch++;
                    }
                    for (const order of data.orders) {
                        if (orderLines(order.requestOrderId).every(line => line.lineStatus === 'cancelled')) order.status = 'cancelled';
                    }
                    if (f.cancelMode === 'unknown') throw new TypeError('Failed to fetch');
                    if (f.cancelMode === 'readFailure') f.failRead = true;
                    return { cancelled_lines: cancelled, skipped: ids.size - cancelled,
                        cancelled_requests: data.orders.filter(order => order.status === 'cancelled').map(order => order.requestOrderId) };
                },
                async updateRequestOrderStatus(payload) {
                    write('status', payload);
                    const order = data.orders.find(row => row.requestOrderId === payload.request_order_id);
                    if (payload.transition === 'submit') order.status = 'pending_approval';
                    f.epoch++;
                }
            }
        };
        window._roGapEvidence_ = () => ({ parts: [{
            openingQty: 0, openingSource: 'platform stock: available + FC transfer + FC processing', calculationDate: '2026-12-16',
            incoming: [], omittedIncomingCount: 0, tiers: [1, 2, 3].map(i => ({ tier: 'T' + i, month: '2027-0' + i,
                demandQty: 40, coveredQty: 0, destinationGapQty: 40, overseasCoveredQty: 0, factoryCoveredQty: 0,
                newProductionNeedQty: 40, carryInQty: 0, productionBatchQty: 40, periodUseQty: 40, carryOutQty: 0,
                openingSupplyQty: 0, incomingAddedQty: 0, remainingSupplyQty: 0 }))
        }] });
    }, fixture());
    await page.addScriptTag({ content: source });
    await page.evaluate(async () => { await initRequestOrderDraftPage(); roToggleCard('R'); });
    await details(page).waitFor();
    return page;
}

const card = (page, id = 'R') => page.locator('#ro-card-' + id);
const mark = (page, bucket, sku = 'SKU-A', id = 'R') => card(page, id).locator(`.ro-sku-cancel[data-bucket="${bucket}"][data-sku="${sku}"]`);
const undo = (page, bucket, sku = 'SKU-A', id = 'R') => card(page, id).locator(`.ro-cancel-undo[data-bucket="${bucket}"][data-sku="${sku}"]`);
const save = (page, id = 'R') => card(page, id).locator('.ro-save-btn');
const submit = page => card(page).locator('.ro-submit-btn');
const details = page => card(page).locator('.ro-overview-table');
const alpha = page => details(page).locator('tbody > tr').filter({ hasText: 'SKU-A' });
const qty = (page, id = 'R') => page.locator('#ro-total-qty-' + id).textContent();
const lineInput = (page, id) => page.locator(`.ro-co-input[data-line-id="${id}"]`);
const lineIds = (bucket, sku = 'SKU-A') => ['CA', 'US'].map(country => [sku, bucket, country].join('-'));
const writes = page => page.evaluate(() => f.writes);
const gates = page => page.evaluate(() => __ui.gates);
const activity = page => page.evaluate(() => [f.writes.length, f.requests.length, f.gaps.length, f.confirms.length, f.alerts.length]);
const idle = page => page.waitForFunction(() => __ui.locks.length === 0);
const resolve = (page, key) => page.evaluate(key => f.releases[key](), key);
const defaults = { timeout: 15000 };

async function enableGrouping(page, behavior) {
    await page.evaluate(behavior => {
        window.KM_PRODUCTION_GUARD_ = {canMergeRequestTiers:()=>true};
        window.KM.DB.updateRequestOrderStatus = async payload => {
            f.writes.push({kind:'option',payload:structuredClone(payload)});f.events.push('option');
            if(behavior==='unknown') throw Object.assign(new Error('Synthetic lost response'),{zero_write:false});
            const order=f.data.orders.find(o=>o.requestOrderId===payload.request_order_id);
            if(behavior!=='mismatch') {order.poGroupingMode=payload.po_grouping_mode;order.note='KM_PO_GROUPING_V1:'+JSON.stringify({mode:payload.po_grouping_mode});}
            f.epoch++;
            return {po_grouping_mode:payload.po_grouping_mode};
        };
    },behavior);
    await page.evaluate(async()=>{await initRequestOrderDraftPage();roToggleCard('R');});
    await details(page).waitFor();
}

test('PO option is gated on an old/unknown backend and makes no write',defaults,async t=>{
    const page=await setup(t);assert(await card(page).locator('.ro-po-merge').isDisabled());assert.deepEqual(await writes(page),[]);
});
test('merge option and multiple cancellations stage locally; Save persists option then one cancellation union and one read',defaults,async t=>{
    const page=await setup(t);await enableGrouping(page);
    const checkbox=card(page).locator('.ro-po-merge');await card(page).locator('.ro-po-options summary').click();
    await checkbox.check();await mark(page,'T1').click();await mark(page,'T2').click();
    assert.deepEqual(await writes(page),[]);assert(await checkbox.isChecked());
    await page.evaluate(()=>roSubmit('R'));assert.deepEqual(await writes(page),[]);
    const before=await page.evaluate(()=>f.requests.length);await save(page).click();await idle(page);
    const records=await writes(page);assert.deepEqual(records.map(r=>r.kind),['option','cancel']);
    assert.equal(records[0].payload.transition,'set_po_grouping');assert.equal(records[0].payload.expected_po_grouping_mode,'SPLIT');
    assert.equal(records[0].payload.expected_note,'');assert.equal(records[1].payload.request_order_line_ids.length,4);
    assert.equal(await page.evaluate(()=>f.requests.length),before+1);assert(await checkbox.isChecked());
    assert.deepEqual(await gates(page),[]);assert.match((await page.evaluate(()=>f.alerts)).pop(),/Draft saved/);
});
for(const behavior of ['unknown','mismatch'])test('unconfirmed merge setting blocks completion/replay; unknown stops before cancellation: '+behavior,defaults,async t=>{
    const page=await setup(t);await enableGrouping(page,behavior);
    await card(page).locator('.ro-po-options summary').click();await card(page).locator('.ro-po-merge').check();await mark(page,'T1').click();
    await save(page).click();await idle(page);
    const records=await writes(page);
    if(behavior==='unknown')assert.deepEqual(records.map(r=>r.kind),['option']);
    assert(!(await page.evaluate(()=>f.alerts)).some(s=>/^Draft saved/.test(s)));
    assert.deepEqual(await gates(page),['ro:R']);const count=records.length;
    await page.evaluate(()=>roSaveDraft('R'));await idle(page);assert.equal((await writes(page)).length,count);
});

async function editLine(page, id, value) {
    await lineInput(page, id).evaluate((input, value) => {
        const approved = input.closest('tr').querySelector('.ro-appr-input');
        for (const el of [approved, input]) {
            el.value = String(value);
            el.dispatchEvent(new Event('input', { bubbles: true }));
        }
    }, value);
}

async function assertOneTargetedRead(page) {
    const requests = await page.evaluate(() => f.requests.slice(1));
    assert.deepEqual(requests, [{
        name: 'requestOrder', hasSignal: true,
        params: { filters: { requestOrderId: 'R' }, page: { number: 1, size: 1 },
            include: { summary: false, orders: true, details: true, filterOptions: false } }
    }]);
}

for (const width of [1440, 1024, 390, 320]) test('mark and Undo controls fit at ' + width, defaults, async t => {
    const page = await setup(t, width);
    const controls = card(page).locator('.ro-sku-cancel');
    assert.equal(await controls.count(), 6);
    const bounds = await controls.evaluateAll(nodes => nodes.map(el => {
        const r = el.getBoundingClientRect(), td = el.closest('td').getBoundingClientRect();
        return { width: r.width, height: r.height, left: r.left, right: r.right, cellLeft: td.left, cellRight: td.right };
    }));
    for (const r of bounds) {
        assert(r.height >= 28 && r.width >= 38);
        assert(r.left >= r.cellLeft - 1 && r.right <= r.cellRight + 1);
    }
    assert.notEqual(await mark(page, 'T2').getAttribute('aria-label'), await mark(page, 'T3').getAttribute('aria-label'));
    await mark(page, 'T2').click();
    assert(await mark(page, 'T3').isVisible());
    const box = await undo(page, 'T2').boundingBox();
    assert(box && box.width >= 28 && box.height >= 28 && box.x >= -1 && box.x + box.width <= width + 1);
    if (process.env.RO_DISPLAY_ARTIFACTS) {
        fs.mkdirSync(process.env.RO_DISPLAY_ARTIFACTS, { recursive: true });
        await page.screenshot({ path: path.join(process.env.RO_DISPLAY_ARTIFACTS, 'sku-pending-' + width + '.png'), fullPage: true });
    }
    await undo(page, 'T2').click();
    assert(await mark(page, 'T2').isVisible());
    assert.deepEqual(await writes(page), []);
});

for (const bucket of buckets) test('mark and Undo ' + bucket + ' filter only that SKU and month, without I/O', defaults, async t => {
    const page = await setup(t);
    const beforeMark = await activity(page);
    await mark(page, bucket).click();
    assert.equal(await mark(page, bucket).count(), 0);
    assert(await mark(page, bucket, 'SKU-B').isVisible());
    assert(await undo(page, bucket).isVisible());
    assert.equal(await qty(page), '400');
    assert.equal(await page.locator('#ro-total-ctn-R').textContent(), '10');
    assert.equal(await alpha(page).getAttribute('data-ro-selected-gap'), '160');
    assert.equal(await alpha(page).locator('.ro-decision-tile').count(),0,'compact overview has no embedded tiles');
    assert.match(await alpha(page).getAttribute('data-ro-selected-months'), /2027-0[123]、2027-0[123]/, 'selected months remain distinct from the full-period inventory and demand');
    const targets = await page.evaluate(() => __ui.decisionTargets('R').filter(target => target.sku === 'SKU-A'));
    assert.equal(targets.length, 2);
    assert(targets.every(target => target.months.length === 2 && !target.months.includes('2027-0' + bucket.slice(1))));
    assert.equal(await qty(page, 'OTHER'), '80');
    assert.equal(await page.evaluate(() => f.data.lines.filter(line => line.lineStatus === 'cancelled').length), 0);
    await undo(page, bucket).click();
    assert.equal(await qty(page), '480');
    assert.equal(await alpha(page).getAttribute('data-ro-selected-gap'), '240');
    assert.equal(await card(page).locator('.ro-pending-cancels').isVisible(), false);
    assert.deepEqual(await activity(page), beforeMark);
});

test('Save confirms and sends one union, then one canonical targeted read', defaults, async t => {
    const page = await setup(t);
    const stale = await mark(page, 'T1').elementHandle();
    await mark(page, 'T1').click();
    await stale.evaluate(button => roCancelSkuTier(button));
    await mark(page, 'T3', 'SKU-B').click();
    assert.equal(await card(page).locator('.ro-cancel-undo').count(), 2);
    assert.equal(await qty(page), '320');
    assert.deepEqual(await writes(page), []);
    await save(page).click();
    await idle(page);
    const ids = [...lineIds('T1'), ...lineIds('T3', 'SKU-B')].sort();
    const calls = await writes(page);
    assert.deepEqual(calls.map(w => w.kind), ['cancel']);
    assert.deepEqual(calls[0].payload.request_order_line_ids.slice().sort(), ids);
    assert.deepEqual(await page.evaluate(() => f.data.lines.filter(l => l.lineStatus === 'cancelled').map(l => l.requestOrderLineId).sort()), ids);
    const confirms = await page.evaluate(() => f.confirms);
    assert.equal(confirms.length, 1);
    assert.match(confirms[0], /SKU-A.*T1[\s\S]*SKU-B.*T3/);
    await assertOneTargetedRead(page);
    await details(page).waitFor();
    assert.equal(await qty(page), '320');
    assert.equal(await card(page).locator('.ro-pending-cancels').isVisible(), false);
    assert.equal(await submit(page).isDisabled(), false);
    assert.deepEqual(await gates(page), []);
});

test('all months can be staged while the card remains visible; Save retains cancelled history', defaults, async t => {
    const page = await setup(t);
    for (const sku of ['SKU-A', 'SKU-B']) {
        for (const bucket of buckets) await mark(page, bucket, sku).click();
        assert.equal(await alpha(page).count(), 0);
        if (sku === 'SKU-A') assert.equal(await details(page).locator('tbody > tr').count(), 1);
    }
    assert.equal(await qty(page), '0');
    assert(await save(page).isVisible());
    assert.deepEqual(await writes(page), []);
    await save(page).click();
    await idle(page);
    assert.equal(await card(page).count(), 0);
    assert.equal(await card(page, 'OTHER').count(), 1);
    const history = await page.evaluate(() => ({
        header: f.data.orders.find(o => o.requestOrderId === 'R').status,
        lines: f.data.lines.filter(l => l.requestOrderId === 'R').map(l => l.lineStatus),
        others: f.data.lines.filter(l => l.requestOrderId === 'OTHER').map(l => l.lineStatus)
    }));
    assert.deepEqual(history, { header: 'cancelled', lines: Array(12).fill('cancelled'), others: ['draft', 'draft'] });
    assert.equal((await writes(page)).length, 1);
    await assertOneTargetedRead(page);
});

test('declining Save preserves intent; foreign and duplicate identities cannot be staged', defaults, async t => {
    const page = await setup(t);
    await mark(page, 'T1').click();
    await page.evaluate(() => { f.decline = true; });
    await save(page).click();
    assert(await undo(page, 'T1').isVisible());
    assert.deepEqual(await writes(page), []);
    await undo(page, 'T1').click();
    await page.evaluate(() => {
        const el = document.querySelector('#ro-card-R .ro-sku-cancel');
        el.closest('#ro-card-R').dataset.status = 'pending_approval';
        roCancelSkuTier(el);
    });
    assert.equal(await card(page).locator('.ro-cancel-undo').count(), 0);
    await page.evaluate(async () => {
        f.data.lines.push({ ...f.data.lines[0] });
        await initRequestOrderDraftPage();
        roToggleCard('R');
    });
    await mark(page, 'T1').click();
    assert.equal(await card(page).locator('.ro-cancel-undo').count(), 0);
    assert.deepEqual(await writes(page), []);
});

test('Submit cannot bypass pending Save, even through a direct handler call', defaults, async t => {
    const page = await setup(t);
    await mark(page, 'T1').click();
    assert(await submit(page).isDisabled());
    await page.evaluate(() => roSubmit('R'));
    assert.deepEqual(await writes(page), []);
    assert.equal(await page.evaluate(() => f.requests.length), 1);
    await save(page).click();
    await idle(page);
    assert.equal(await submit(page).isDisabled(), false);
    await submit(page).click();
    await idle(page);
    assert.deepEqual((await writes(page)).map(w => w.kind), ['cancel', 'status']);
    assert.equal(await card(page).getAttribute('data-status'), 'pending_approval');
});

test('mixed Save waits for persisted quantity and dates before cancelling; staged-row edits are excluded', defaults, async t => {
    const page = await setup(t);
    await editLine(page, 'SKU-A-T1-US', 17);
    await mark(page, 'T1').click();
    await editLine(page, 'SKU-B-T2-US', 77);
    await card(page).locator('.ro-sched[data-tier="T2T3"][data-field="expected_ready_date"]').fill('2027-02-07');
    await page.evaluate(() => { f.holdQty = true; });
    await save(page).click({ timeout: 3000 });
    await page.waitForFunction(() => !!f.releases.qty);
    const [first] = await writes(page);
    assert.deepEqual(await page.evaluate(() => f.events), ['read:all', 'qty']);
    assert(first.payload.lines.every(l => !lineIds('T1').includes(l.request_order_line_id)));
    assert(first.payload.lines.some(l => l.request_order_line_id === 'SKU-B-T2-US' && l.approved_qty === 77 && l.expected_ready_date === '2027-02-07'));
    await resolve(page, 'qty');
    await idle(page);
    assert.deepEqual(await page.evaluate(() => f.events), ['read:all', 'qty', 'cancel', 'read:R']);
    await assertOneTargetedRead(page);
    assert.equal(await qty(page), '437');
    assert.equal(await lineInput(page, 'SKU-B-T2-US').inputValue(), '77');
    assert.deepEqual(await gates(page), []);
    assert.match(await page.evaluate(() => f.alerts.at(-1)), /Draft saved/);
});

test('a card lock survives re-render and preserves another card’s pending cancellation and dirty quantity', defaults, async t => {
    const page = await setup(t);
    await page.evaluate(() => roToggleCard('OTHER'));
    await mark(page, 'T1', 'SKU-A', 'OTHER').click();
    await editLine(page, 'OTHER-SKU-B', 71);
    await mark(page, 'T1').click();
    await page.evaluate(() => { f.holdCancel = true; });
    await save(page).click();
    await page.waitForFunction(() => !!f.releases.cancel);
    await page.evaluate(() => {
        __ui.recomputeCard('R');
        roCancelSkuTier(document.querySelector('#ro-card-R .ro-sku-cancel[data-bucket="T2"]'));
        roUndoSkuCancel(document.querySelector('#ro-card-R .ro-cancel-undo'));
        roSaveDraft('R');
    });
    assert(await mark(page, 'T2').isDisabled());
    assert(await undo(page, 'T1').isDisabled());
    assert.equal(await card(page).locator('.ro-cancel-undo').count(), 1);
    assert.equal(await save(page, 'OTHER').isDisabled(), false);
    await resolve(page, 'cancel');
    await idle(page);
    assert.equal((await writes(page)).length, 1);
    assert.equal(await lineInput(page, 'OTHER-SKU-B').inputValue(), '71');
    assert.equal(await undo(page, 'T1', 'SKU-A', 'OTHER').count(), 1);
    assert.equal(await qty(page, 'OTHER'), '71');
    assert.equal(await page.evaluate(() => f.data.lines.find(l => l.requestOrderLineId === 'OTHER-SKU-B').approvedQty), 40);
});

test('overlapping cards use the authoritative full-read fallback without replaying either write', defaults, async t => {
    const page = await setup(t);
    await page.evaluate(() => { roToggleCard('OTHER'); f.holdTarget = 'R'; });
    await mark(page, 'T1').click();
    await save(page).click();
    await page.waitForFunction(() => !!f.releases['target:R']);
    await mark(page, 'T1', 'SKU-A', 'OTHER').click();
    await save(page, 'OTHER').click();
    await page.waitForFunction(() => f.writes.length === 2 && !__ui.locks.includes('ro:OTHER'));
    assert.deepEqual(await page.evaluate(() => __ui.locks), ['ro:R']);
    await resolve(page, 'target:R');
    await idle(page);
    assert.equal(await mark(page, 'T1').count(), 0);
    assert.equal(await mark(page, 'T1', 'SKU-A', 'OTHER').count(), 0);
    assert.equal(await qty(page, 'OTHER'), '40');
    assert.deepEqual(await gates(page), []);
    assert.deepEqual(await page.evaluate(() => f.events), ['read:all', 'cancel', 'read:R', 'cancel', 'read:all']);
});

test('verified Save releases the card before slow Details references finish', defaults, async t => {
    const page = await setup(t);
    await page.evaluate(() => { f.holdGap = true; });
    await mark(page, 'T1').click();
    await save(page).click();
    await page.waitForFunction(() => Object.keys(f.releases).some(key => key.startsWith('gap:')));
    await idle(page);
    await assertOneTargetedRead(page);
    assert.equal(await qty(page), '400');
    assert.equal(await mark(page, 'T2').isDisabled(), false);
    assert.deepEqual(await gates(page), []);
});

test('legacy mode retains its existing authoritative read path', defaults, async t => {
    const page = await setup(t);
    await page.evaluate(() => { f.legacy = true; });
    await mark(page, 'T1').click();
    await save(page).click();
    await idle(page);
    assert.equal(await mark(page, 'T1').count(), 0);
    assert.equal(await qty(page), '400');
    assert.equal(await page.evaluate(() => f.requests.length), 1);
    assert.deepEqual(await gates(page), []);
});

test('partial and unknown quantity writes stop before cancellation and require a fresh read before retry', async t => {
    for (const mode of ['partial', 'unknown', 'skipped']) await t.test(mode, defaults, async tt => {
        const page = await setup(tt);
        await editLine(page, 'SKU-B-T2-US', 61);
        await editLine(page, 'SKU-B-T3-US', 62);
        await mark(page, 'T1').click();
        await page.evaluate(mode => { f.qtyMode = mode; }, mode);
        await save(page).click();
        await idle(page);
        assert.deepEqual((await writes(page)).map(w => w.kind), ['qty']);
        assert.deepEqual(await gates(page), ['ro:R']);
        assert(await undo(page, 'T1').isVisible());
        await assertOneTargetedRead(page);
        await save(page).click();
        await idle(page);
        assert.deepEqual((await writes(page)).map(w => w.kind), ['qty']);
        assert.equal(await page.evaluate(() => f.requests.at(-1).params.filters), undefined);
        assert.deepEqual(await gates(page), []);
    });
});

test('partial cancellation, lost acknowledgement, and failed read stop and never replay on the recovery press', async t => {
    for (const mode of ['partial', 'unknown', 'readFailure', 'refusal']) await t.test(mode, defaults, async tt => {
        const page = await setup(tt);
        await mark(page, 'T1').click();
        await page.evaluate(mode => { f.cancelMode = mode; }, mode);
        await save(page).click();
        await idle(page);
        assert.deepEqual((await writes(page)).map(w => w.kind), ['cancel']);
        if (mode === 'refusal') {
            assert(await undo(page, 'T1').isVisible());
            assert.deepEqual(await gates(page), []);
            assert.equal(await page.evaluate(() => f.requests.length), 1);
            return;
        }
        await assertOneTargetedRead(page);
        assert.deepEqual(await gates(page), ['ro:R']);
        assert.match(await page.evaluate(() => f.alerts.at(-1)), /尚未完整確認|讀回失敗/);
        await page.evaluate(() => { f.failRead = false; roSaveDraft('R'); });
        await idle(page);
        assert.deepEqual((await writes(page)).map(w => w.kind), ['cancel']);
        assert.equal(await page.evaluate(() => f.requests.length), 3);
        assert.deepEqual(await gates(page), []);
        if (mode === 'partial') {
            assert.equal(await page.evaluate(() => f.data.lines.filter(l => l.lineStatus === 'cancelled').length), 1);
            assert(await save(page).isDisabled());
            assert.equal(await undo(page, 'T1').count(), 1);
        }
    });
});

test('a partial second step does not replay the quantity and date edits that already landed', defaults, async t => {
    const page = await setup(t);
    await mark(page, 'T1').click();
    await editLine(page, 'SKU-B-T2-US', 77);
    await card(page).locator('.ro-sched[data-tier="T2T3"][data-field="expected_ship_date"]').fill('2027-02-09');
    await page.evaluate(() => { f.cancelMode = 'partial'; });
    await save(page).click();
    await idle(page);
    assert.deepEqual(await page.evaluate(() => f.events), ['read:all', 'qty', 'cancel', 'read:R']);
    assert.deepEqual(await gates(page), ['ro:R']);
    assert.deepEqual(await page.evaluate(() => {
        const line = f.data.lines.find(l => l.requestOrderLineId === 'SKU-B-T2-US');
        return [line.approvedQty, line.expectedShipDate];
    }), [77, '2027-02-09']);
    assert.equal(await page.evaluate(() => f.data.lines.filter(l => l.lineStatus === 'cancelled').length), 1);
    await page.evaluate(() => roSaveDraft('R'));
    await idle(page);
    assert.deepEqual((await writes(page)).map(w => w.kind), ['qty', 'cancel']);
    assert.deepEqual(await gates(page), []);
    assert(await save(page).isDisabled(), 'the remaining mark conflicts with the partial cancellation');
    assert.equal(await lineInput(page, 'SKU-B-T2-US').inputValue(), '77');
});

test('targeted read rejects an inexact snapshot before verifying Save', async t => {
    for (const mode of ['pagination', 'pageSize', 'missingLine', 'extraDetails', 'foreignHeader', 'foreignLine', 'duplicateLine', 'epoch', 'environment']) {
        await t.test(mode, defaults, async tt => {
            const page = await setup(tt);
            await mark(page, 'T1').click();
            await page.evaluate(mode => { f.corrupt = mode; }, mode);
            await save(page).click();
            await idle(page);
            await assertOneTargetedRead(page);
            assert.deepEqual(await gates(page), ['ro:R']);
            assert.equal(await undo(page, 'T1').count(), 1);
            assert.equal((await writes(page)).length, 1);
            assert.match(await page.evaluate(() => f.alerts.at(-1)), /尚未完整確認/);
        });
    }
});

test('Save is not verified when the parent status contradicts its remaining lines', async t => {
    for (const fullyCancelled of [false, true]) await t.test(fullyCancelled ? 'no active lines' : 'active lines remain', defaults, async tt => {
        const page = await setup(tt);
        if (fullyCancelled) {
            for (const sku of ['SKU-A', 'SKU-B']) for (const bucket of buckets) await mark(page, bucket, sku).click();
        } else {
            await mark(page, 'T1').click();
        }
        await page.evaluate(() => { f.corrupt = 'parentStatus'; });
        await save(page).click();
        await idle(page);
        await assertOneTargetedRead(page);
        assert.deepEqual(await gates(page), ['ro:R']);
        assert.equal((await writes(page)).length, 1);
        assert.match(await page.evaluate(() => f.alerts.at(-1)), /尚未完整確認/);
    });
});

test('only the exact typed pre-lock zero-write refusal permits one cancellation retry', async t => {
    const exact = { kmServerAnswered: true, code: 'PO_LOCK_UNAVAILABLE', stage: 'lock', zero_write: true };
    for (const [name, fields, attempts, expected] of [
        ['recovers', exact, 1, 2], ['exhausts', exact, 2, 2],
        ['wrong stage', { ...exact, stage: 'write' }, 1, 1],
        ['untyped response', { ...exact, kmServerAnswered: false }, 1, 1],
        ['string flag', { ...exact, zero_write: 'true' }, 1, 1]
    ]) await t.test(name, defaults, async tt => {
        const page = await setup(tt);
        await mark(page, 'T1').click();
        await page.evaluate(config => { f.lockError = config; }, { fields, attempts });
        await save(page).click();
        await idle(page);
        const calls = await writes(page);
        assert.equal(calls.length, expected);
        assert(calls.every(call => call.kind === 'cancel'));
        if (expected === 2) assert.deepEqual(calls[0], calls[1]);
        assert.equal(await page.evaluate(() => f.confirms.length), 1);
        if (name === 'recovers') {
            await assertOneTargetedRead(page);
            assert.equal(await undo(page, 'T1').count(), 0);
        } else {
            assert.equal(await undo(page, 'T1').count(), 1);
            assert.equal(await page.evaluate(() => f.data.lines.filter(l => l.lineStatus === 'cancelled').length), 0);
        }
    });
});

test('an authoritative pending-group change blocks Save until the mark is withdrawn', async t => {
    for (const mode of ['quantity', 'source']) await t.test(mode, defaults, async tt => {
        const page = await setup(tt);
        await mark(page, 'T1').click();
        await page.evaluate(async mode => {
            if (mode === 'quantity') f.data.lines[0].approvedQty = 49;
            else f.data.lineSources[0].country = 'JP';
            f.epoch++;
            await initRequestOrderDraftPage();
            roToggleCard('R');
        }, mode);
        assert(await undo(page, 'T1').isVisible());
        assert(await save(page).isDisabled());
        await page.evaluate(() => roSaveDraft('R'));
        assert.deepEqual(await writes(page), []);
        assert.equal(await page.evaluate(() => f.confirms.length), 0);
        await undo(page, 'T1').click();
        assert.equal(await save(page).isDisabled(), false);
    });
});

test('Mark stays local even when a previous unknown Save has closed the write gate', defaults, async t => {
    const page = await setup(t);
    await mark(page, 'T1').click();
    await page.evaluate(() => { f.cancelMode = 'unknown'; });
    await save(page).click();
    await idle(page);
    await details(page).waitFor();
    assert.deepEqual(await gates(page), ['ro:R']);
    const beforeMark = await activity(page);
    await mark(page, 'T2').evaluate(button => roCancelSkuTier(button));
    await idle(page);
    assert.deepEqual(await activity(page), beforeMark);
    assert.deepEqual(await gates(page), ['ro:R']);
});
