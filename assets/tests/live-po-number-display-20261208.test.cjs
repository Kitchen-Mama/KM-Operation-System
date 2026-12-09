'use strict';

// Defaults to the checked-out runtime files. No external worktree, build, browser,
// network, credentials, packages, or generated output is needed on patched main.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '../..');
const site = path.resolve(process.env.PO_DISPLAY_SITE || process.env.PO_RELEASE_ROOT || root);
const referenceRoot = path.resolve(process.env.BASE_MAIN_ROOT || root);
function reference(file) { const local = path.join(root, file); return fs.existsSync(local) ? local : path.join(referenceRoot, file); }
const spec = require(reference('assets/specs/candidates/live-po-number-display-20261208/changes.cjs'));
const fixtures = require(reference('assets/specs/candidates/live-po-number-display-20261208/fixtures.json'));
const releaseFixture = require('./fixtures/po-main-live-regression-contract.json');
const policyFile = path.join(site, 'assets/specs/active/po-main-release-policy.json');
const releasePolicy = fs.existsSync(policyFile) ? JSON.parse(fs.readFileSync(policyFile, 'utf8')) : null;
const listPath = 'assets/js/pages/purchase-order-list.js';
const workspacePath = 'assets/js/pages/purchase-order-overview.js';
const apiPath = 'assets/js/api/operation-system-db-api.js';
const read = file => fs.readFileSync(path.join(site, file), 'utf8').replace(/\r\n/g, '\n');
const plain = object => JSON.parse(JSON.stringify(object));
const sha = text => crypto.createHash('sha256').update(text).digest('hex');
const forbidden = () => { throw new Error('Unexpected network, persistence, timer, or command'); };
function scopeContract(policy = releasePolicy) {
    if (!policy) return { sections: fixtures.scopeSections, token: spec.token };
    assert.equal(policy.release, releaseFixture.release, 'Unreviewed PO release');
    assert.equal(policy.allowed_unchanged, true);
    assert.equal(policy.reads_unchanged, true);
    assert.equal(releaseFixture.scope_overrides.length, 2, 'Only two reviewed R19 sections may change');
    const overrides = new Map();
    for (const override of releaseFixture.scope_overrides) {
        const key = JSON.stringify([override.file, override.start, override.end]);
        assert(!overrides.has(key), 'Duplicate PO release override');
        const original = fixtures.scopeSections.find(s => s.file === override.file && s.start === override.start && s.end === override.end);
        assert(original && original.sha256 === override.baseline_sha256, 'Override must match the untouched original fixture');
        assert.match(override.sha256, /^[a-f0-9]{64}$/);
        overrides.set(key, override.sha256);
    }
    return { token: releaseFixture.cache_token, sections: fixtures.scopeSections.map(section => ({ ...section,
        sha256: overrides.get(JSON.stringify([section.file, section.start, section.end])) || section.sha256 })) };
}
const activeContract = scopeContract();
// These explicit boundaries fence the PO functions, not whole shared files.
// Whole-file baseline hashes in fixtures are for the local builder only.
function assertScopeSections(sources) {
    for (const section of activeContract.sections) {
        const source = sources[section.file];
        const label = section.file + ': ' + section.start.trim();
        const start = source.indexOf(section.start);
        assert.ok(start >= 0, 'Missing protected section: ' + label);
        assert.equal(source.indexOf(section.start, start + section.start.length), -1, 'Ambiguous section: ' + label);
        const end = source.indexOf(section.end, start + section.start.length);
        assert.ok(end >= 0, 'Missing protected section end: ' + label);
        let body = source.slice(start, end + section.end.length);
        if (section.normalizeAlias) {
            const alias = spec.edits[apiPath][0];
            assert.ok(body.includes(alias.after), 'Missing read-only KM alias: ' + label);
            body = body.replace(alias.after, alias.before);
        }
        assert.equal(sha(body), section.sha256, 'Changed protected PO section: ' + label);
    }
}
function assertPoCacheTokens(html) {
    for (const file of [listPath, workspacePath, apiPath]) assert.ok(html.includes(file + '?v=' + poCacheToken(file)), 'Missing PO cache token: ' + file);
}
function poCacheToken(file) { return file === apiPath ? activeContract.token : 'po-title-clean-20261209-v1'; }
function element(value = '') {
    return { value, innerHTML: '', textContent: '', style: {}, attrs: {},
        setAttribute(k, v) { this.attrs[k] = v; }, querySelector() { return null; },
        querySelectorAll() { return []; }, classList: { toggle() {}, add() {}, remove() {} } };
}
function runtime() {
    const elements = {};
    const window = { KM: { DB: {} }, addEventListener() {} };
    const document = { getElementById: id => elements[id] || null,
        querySelectorAll: () => [], addEventListener() {},
        createElement: () => element(), body: { appendChild(el) { elements[el.id] = el; } } };
    const context = vm.createContext({ window, KM: window.KM, document, console,
        fetch: forbidden, XMLHttpRequest: forbidden, setTimeout: forbidden,
        setInterval: forbidden, alert: forbidden, confirm: forbidden,
        localStorage: { getItem: () => null, setItem: forbidden, removeItem: forbidden },
        sessionStorage: { getItem: () => null, setItem: forbidden, removeItem: forbidden },
        URL, URLSearchParams, AbortController });
    vm.runInContext(read(apiPath), context, { filename: apiPath });
    return { window, document, context, elements, db: window.KM.DB };
}
function page(file, orders = [], lines = []) {
    const rt = runtime();
    Object.assign(rt.db, { getPurchaseOrders: () => orders, getPurchaseOrderLines: () => lines,
        getSkuDetails: () => [], getWarehouses: () => [],
        updatePurchaseOrderHeader: forbidden, updatePurchaseOrderStatus: forbidden,
        receivePurchaseOrderLines: forbidden, createPurchaseOrderFromRequest: forbidden,
        isScopedReadEligible: () => false });
    const workspace = file === workspacePath;
    const hooks = workspace
        ? `window.__displayTest = { poNumbers: poNumbers, buildModels: buildModels, applyFilters: applyFilters,
            renderCard: renderCard, renderToolbar: renderToolbar, render: renderFromDb,
            setReadModel: function (v) { _poReadModel = v; }, state: state };`
        : `window.__displayTest = { poNumbers: poNumbers, buildModels: buildModels, applyFilters: applyFilters,
            renderPoGroup: renderPoGroup, renderGantt: renderGantt, render: renderRows,
            setReadModel: function (v) { _polReadModel = v; },
            openGantt: function () { polGanttOpen = true; } };`;
    const source = read(file);
    const end = source.lastIndexOf('})();');
    assert.ok(end > 0);
    vm.runInContext(source.slice(0, end) + hooks + '\n' + source.slice(end), rt.context, { filename: file });
    rt.hooks = rt.window.__displayTest;
    return rt;
}
function renderOrder(file, order) {
    const rt = page(file, [order]);
    const model = rt.hooks.buildModels()[0];
    const html = file === workspacePath ? rt.hooks.renderCard(model, model.group) : rt.hooks.renderPoGroup(model);
    return { rt, model, html };
}

test('scope: PO commands match the reviewed release; normalizer, adapter and transport stay protected', () => {
    assert.deepEqual(Object.keys(spec.edits).sort(), [listPath, workspacePath, apiPath, 'index.html'].sort());
    const sources = Object.fromEntries([listPath, workspacePath, apiPath].map(file => [file, read(file)]));
    for (const [file, source] of Object.entries(sources)) new vm.Script(source, { filename: file });
    assertScopeSections(sources);
    const apiEdits = spec.edits[apiPath];
    assert.equal(apiEdits.length, 1);
    assert.equal(apiEdits[0].after,
        "        kmPoNo: String(r.km_po_no || '').trim() || String(r.km_purchase_order_no || '').trim(),");
});

test('release contract keeps every original fence and rejects unknown releases', () => {
    assert.equal(activeContract.sections.length, fixtures.scopeSections.length);
    assert.deepEqual(activeContract.sections.map(s => [s.file, s.start, s.end]), fixtures.scopeSections.map(s => [s.file, s.start, s.end]));
    assert.throws(() => scopeContract({ release: 'UNREVIEWED', allowed_unchanged: true, reads_unchanged: true }), /Unreviewed PO release/);
    assert.deepEqual(scopeContract(null), { sections: fixtures.scopeSections, token: spec.token });
});

test('scope: unrelated API additions pass but protected PO command/normalizer/transport changes fail', () => {
    const sources = Object.fromEntries([listPath, workspacePath, apiPath].map(file => [file, read(file)]));
    assertScopeSections({ ...sources, [apiPath]: sources[apiPath] + '\nfunction unrelatedForecastDisplay() { return true; }\n' });
    for (const section of fixtures.scopeSections) {
        // Inserting a statement just inside each function proves every fence is active.
        const changed = sources[section.file].replace(section.start, section.start + '\n        void "unexpected PO behavior change";');
        assert.throws(() => assertScopeSections({ ...sources, [section.file]: changed }), /Changed protected PO section/);
    }
});

test('normalizer: existing canonical KM field, alias fallback and precedence; raw is untouched', () => {
    const rt = runtime();
    const cases = [
        [{ km_po_no: ' KM-A ', km_purchase_order_no: ' KM-B ' }, 'KM-A'],
        [{ km_purchase_order_no: ' KM-B ' }, 'KM-B'],
        [{ km_po_no: ' ', km_purchase_order_no: ' KM-B ' }, 'KM-B'],
        [{ km_po_no: null, km_purchase_order_no: null }, ''],
        [{}, '']
    ];
    for (const [fields, expected] of cases) {
        const raw = Object.freeze({ purchase_order_id: 'p1', po_no: 'ORIGINAL-1', purchase_order_no: 'LEGACY-1', ...fields });
        const before = JSON.stringify(raw);
        const normalized = rt.db.normalizePurchaseOrder(raw);
        assert.equal(normalized.kmPoNo, expected);
        assert.equal(normalized.poNo, 'ORIGINAL-1');
        assert.equal(normalized.purchaseOrderNo, 'LEGACY-1');
        assert.equal(normalized.raw, raw);
        const workspace = rt.db.adaptPurchaseOrderWorkspace({ purchaseOrders: [{ raw }] });
        const broad = rt.window.normalizeOperationDb({ purchase_orders: [raw] });
        assert.equal(workspace.orders[0].kmPoNo, expected);
        assert.equal(broad.purchaseOrders[0].kmPoNo, expected);
        assert.equal(JSON.stringify(raw), before);
    }
});

for (const file of [listPath, workspacePath]) {
    for (const fixture of fixtures.cases) {
        test(path.basename(file) + ': ' + fixture.name, () => {
            const order = Object.freeze({ ...fixture.order, orderStatus: 'issued', orderDate: '2026-12-01' });
            const before = JSON.stringify(order);
            const { rt, html } = renderOrder(file, order);
            const numbers = plain(rt.hooks.poNumbers(order));
            assert.equal(numbers.primary, fixture.primary);
            assert.equal(numbers.label, fixture.label);
            assert.equal(numbers.original, fixture.original);
            assert.ok(html.includes(fixture.primary));
            assert.doesNotMatch(html, /KM PO No|PO No:|PO ID:/);
            if (numbers.km && numbers.original) assert.ok(html.includes(fixture.original));
            assert.equal(JSON.stringify(order), before);
            assert.doesNotMatch(html, /KM226/);
        });
    }
    test(path.basename(file) + ': malformed KM values cannot override original', () => {
        const rt = page(file);
        for (const kmPoNo of [null, undefined, '', ' ', '--', 'N/A', 'null', 'undefined', {}, [], NaN, Infinity, false]) {
            assert.equal(rt.hooks.poNumbers({ kmPoNo, poNo: 'HIST-1', purchaseOrderId: 'id' }).primary, 'HIST-1');
        }
    });
    test(path.basename(file) + ': long hostile numbers are escaped and have wrapping constraints', () => {
        const km = '<img src=x onerror="bad()">&\'' + 'X'.repeat(320);
        const original = '<script>bad()</script>' + 'Y'.repeat(320);
        const { html } = renderOrder(file, { purchaseOrderId: 'safe-id', orderStatus: 'issued', kmPoNo: km, poNo: original });
        assert.ok(html.includes('&lt;img src=x onerror=&quot;bad()&quot;&gt;&amp;&#39;'));
        assert.ok(html.includes('&lt;script&gt;bad()&lt;/script&gt;'));
        assert.ok(html.includes('X'.repeat(320)) && html.includes('Y'.repeat(320)));
        assert.doesNotMatch(html, /<img|<script>/);
        assert.ok(html.includes('white-space:normal;overflow-wrap:anywhere;word-break:break-word;'));
        assert.ok(html.includes('safe-id'));
    });
}

test('Overview list: existing free-text search matches both numbers, legacy alias, ID and SKU case-insensitively', () => {
    const orders = [
        { purchaseOrderId: 'id-a', orderStatus: 'issued', kmPoNo: 'KM-EXIST-A', poNo: 'Factory-A', purchaseOrderNo: 'Legacy-A' },
        { purchaseOrderId: 'id-b', orderStatus: 'issued', poNo: 'Historical-B' },
        { purchaseOrderId: 'id-draft', orderStatus: 'draft', kmPoNo: 'KM-EXIST-A' }
    ];
    const lines = [{ purchaseOrderId: 'id-a', sku: 'Widget-A', orderedQty: 10 }];
    const rt = page(listPath, orders, lines);
    rt.elements['pol-f-sku'] = element();
    const models = rt.hooks.buildModels();
    for (const [term, id] of [['km-exist-a', 'id-a'], ['FACTORY-A', 'id-a'], ['legacy-a', 'id-a'], ['id-a', 'id-a'], ['widget-a', 'id-a'], ['Historical-B', 'id-b']]) {
        rt.elements['pol-f-sku'].value = term;
        assert.deepEqual(plain(rt.hooks.applyFilters(models)).map(m => m.o.purchaseOrderId), [id]);
    }
    rt.elements['pol-f-sku'].value = 'no-match';
    assert.equal(rt.hooks.applyFilters(models).length, 0);
    rt.window.initPurchaseOrderListPage();
    assert.equal(rt.elements['pol-f-sku'].attrs['aria-label'], 'SKU / PO No / KM PO No');
    // Scoped and broad getters produce the same display model; no extra read/write.
    rt.hooks.setReadModel({ orders, lines, skuDetails: [], warehouses: [] });
    assert.deepEqual(plain(rt.hooks.buildModels()), plain(models));
});

test('Workspace: PO selector retains both numbers and filters by stable ID even with duplicate KM numbers', () => {
    const orders = [
        { purchaseOrderId: 'id-a', orderStatus: 'draft', kmPoNo: 'KM-SAME', poNo: 'Factory-A' },
        { purchaseOrderId: 'id-b', orderStatus: 'issued', kmPoNo: 'KM-SAME', poNo: 'Factory-B' },
        { purchaseOrderId: 'id-c', orderStatus: 'completed', poNo: 'Completed-C' }
    ];
    const rt = page(workspacePath, orders);
    rt.elements['po-po-select'] = element();
    const models = rt.hooks.buildModels();
    rt.hooks.renderToolbar(models);
    const selector = rt.elements['po-po-select'];
    assert.ok(selector.innerHTML.includes('value="id-a">KM-SAME | Factory-A'));
    assert.ok(selector.innerHTML.includes('value="id-b">KM-SAME | Factory-B'));
    assert.doesNotMatch(selector.innerHTML, /Completed-C/);
    assert.equal(selector.style.maxWidth, '100%');
    rt.hooks.state.po = 'id-b';
    assert.deepEqual(plain(rt.hooks.applyFilters(models)).map(m => m.id), ['id-b']);
    rt.hooks.setReadModel({ orders, lines: [], skuDetails: [], warehouses: [] });
    assert.deepEqual(plain(rt.hooks.buildModels()), plain(models));
});

test('Overview list: Gantt and detail modal show escaped KM plus original; links still use PO ID', () => {
    const order = { purchaseOrderId: 'po-stable', orderStatus: 'issued', status: 'issued', kmPoNo: 'KM-<A>', poNo: 'Factory-&A', expectedCompletionDate: '2026-12-10' };
    const rt = page(listPath, [order]);
    rt.elements['pol-gantt-body'] = element();
    rt.hooks.openGantt();
    rt.hooks.renderGantt(rt.hooks.buildModels());
    const html = rt.elements['pol-gantt-body'].innerHTML;
    assert.ok(html.includes('KM-&lt;A&gt;'));
    assert.ok(html.includes('Factory-&amp;A'));
    assert.doesNotMatch(html, /KM PO No:|PO No:/);
    assert.ok(html.includes("polOpenOverview('po-stable')"));
    assert.ok(html.includes('height:auto;min-height:24px;'));
    rt.window.polView('po-stable');
    const modal = rt.elements['pol-view-modal'].innerHTML;
    assert.ok(modal.includes('KM-&lt;A&gt; | Factory-&amp;A'));
    assert.doesNotMatch(modal, /KM PO No:|PO No:/);
    assert.ok(modal.includes('overflow-wrap:anywhere'));
});

test('integration: render + search + pagination reset stay display-only', () => {
    const orders = Array.from({ length: 30 }, (_, i) => Object.freeze({ purchaseOrderId: 'id-' + i,
        orderStatus: 'issued', poNo: 'Original-' + i, kmPoNo: 'Existing-KM-' + i, orderDate: '2026-12-01' }));
    const before = JSON.stringify(orders);
    const list = page(listPath, orders);
    for (const id of ['pol-tbody', 'pol-result-meta', 'pol-pagination', 'pol-f-sku']) list.elements[id] = element();
    list.hooks.render();
    assert.ok(list.elements['pol-pagination'].innerHTML.includes('Page 1 of 2'));
    list.window.polGoPage(2);
    assert.ok(list.elements['pol-pagination'].innerHTML.includes('Page 2 of 2'));
    list.elements['pol-f-sku'].value = 'Original-29';
    list.window.polSearch();
    assert.ok(list.elements['pol-tbody'].innerHTML.includes('Existing-KM-29'));
    assert.equal(list.elements['pol-pagination'].style.display, 'none');
    const workspace = page(workspacePath, orders);
    workspace.elements['po-groups'] = element();
    workspace.elements['po-po-select'] = element();
    workspace.hooks.render();
    workspace.window.poSetPo('id-29');
    assert.ok(workspace.elements['po-groups'].innerHTML.includes('Existing-KM-29'));
    assert.doesNotMatch(workspace.elements['po-groups'].innerHTML, /id="po-card-id-28"/);
    assert.equal(JSON.stringify(orders), before);
});

test('index: all three PO assets have their display cache token', () => {
    assertPoCacheTokens(read('index.html'));
});

test('scope: unrelated Forecast script cache bumps do not freeze index or shared API files', () => {
    const sources = Object.fromEntries([listPath, workspacePath, apiPath].map(file => [file, read(file)]));
    const html = read('index.html');
    const forecast = /assets\/js\/pages\/forecast\.js\?v=[^"']+/;
    assert.match(html, forecast);
    for (const version of ['forecast-active-sku-20990101-v2', spec.token]) {
        const changed = html.replace(forecast, 'assets/js/pages/forecast.js?v=' + version);
        assert.notEqual(changed, html);
        assertPoCacheTokens(changed);
        assertScopeSections({ ...sources, 'index.html': changed });
    }
    for (const file of [listPath, workspacePath, apiPath]) {
        assert.throws(() => assertPoCacheTokens(html.replace(file + '?v=' + poCacheToken(file), file + '?v=stale')), /Missing PO cache token/);
    }
});
