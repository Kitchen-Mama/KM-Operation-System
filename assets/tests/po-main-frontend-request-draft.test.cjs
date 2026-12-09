'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '../..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const { extract } = require('./fixtures/po-main-frontend-extract.cjs');
const site = path.resolve(process.env.PO_RELEASE_ROOT || root);
const api = fs.readFileSync(path.join(site, 'assets/js/api/operation-system-db-api.js'), 'utf8');
const candidate = fs.readFileSync(path.join(site, 'assets/js/pages/request-order-draft.js'), 'utf8');
// Runtime-only UI regression: no GS, Sandbox output, network or server dependency.
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };

// Run the complete page IIFE, with only DOM/transport boundaries substituted. No browser or network.
function page(options = {}) {
  const events = [], alerts = [], confirms = [], warnings = [], elements = new Map();
  const groups = { innerHTML: '', firstElementChild: null, querySelector: () => null };
  elements.set('ro-groups', groups);
  const document = { getElementById: id => elements.get(id) || null, querySelectorAll: () => [], addEventListener() {} };
  const DB = {
    isScopedReadEligible: () => true, getRequestOrders: () => [],
    adaptRequestOrderWorkspace: data => data,
    updateRequestOrderStatus: payload => { events.push(['approve', payload]); return options.approve ? options.approve(payload) : Promise.resolve({ request_status: 'approved' }); },
    createPurchaseOrderFromRequest: payload => { events.push(['convert', payload]); return options.convert ? options.convert(payload) : Promise.resolve({ purchase_orders: [{ purchase_order_id: 'PO-OFFLINE', request_bucket: 'T2_T3' }] }); }
  };
  const window = { KM: { DB, api: {
    workspaceApiActive: () => true,
    getWorkspace: () => {
      events.push(['read']);
      return options.read ? options.read() : Promise.resolve({ success: true, data: { orders: [], lines: [], lineSources: [], warehouses: [], skuDetails: [], supplierPriceList: [] } });
    }
  } } };
  const c = vm.createContext({ window, document, Promise, Error, TypeError, setTimeout, clearTimeout,
    console: { warn: (...args) => warnings.push(args) },
    alert: s => alerts.push(s), confirm: s => { confirms.push(s); return options.confirm ? options.confirm(s, confirms.length) : true; }
  });
  const hooks = 'window.__test = {renderCard,renderTierBlock,buildRowModel,recomputeCard,_roDirty,_roLocks,_roNeedsReadback};';
  vm.runInContext((options.source || candidate).replace(/\}\)\(\);\s*$/, hooks + '\n})();'), c);
  return { c, window, DB, document, elements, events, alerts, confirms, warnings, hooks: window.__test };
}
const kinds = h => h.events.map(e => e[0]);





test('R12 uses one consent, converts immediately after approval ACK, then reads back once', async () => {
  const ack = deferred(), h = page({ approve: () => ack.promise, confirm: (_, n) => n === 1 });
  const running = h.window.roApprove('RO-OFFLINE');
  await Promise.resolve(); await Promise.resolve();
  assert.deepEqual(kinds(h), ['approve']);
  ack.resolve({ request_status: 'approved' }); await running;
  assert.deepEqual(kinds(h), ['approve', 'convert', 'read']);
  assert.equal(h.confirms.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(h.events[1][1])), { request_order_id: 'RO-OFFLINE', actor: 'operation-system' });
  assert.equal(Object.keys(h.hooks._roLocks).length, 0);
});

test('failed post-conversion read cannot prevent the acknowledged conversion or cause a resend', async () => {
  const h = page({ read: () => Promise.reject(new Error('workspace unavailable')) });
  await h.window.roApprove('RO-OFFLINE');
  assert.deepEqual(kinds(h), ['approve', 'convert', 'read']);
  assert.equal(h.warnings.length, 0);
  assert.equal(Object.keys(h.hooks._roLocks).length, 0);
});

test('unknown approval never converts; next press only reads and does not replay approval', async () => {
  const h = page({ approve: () => Promise.reject(Object.assign(new Error('REQUEST_TIMEOUT'), { kmTimeout: true })) });
  await h.window.roApprove('RO-OFFLINE');
  assert.deepEqual(kinds(h), ['approve', 'read']);
  assert.equal(h.hooks._roNeedsReadback['ro:RO-OFFLINE'], true);
  h.window.roApprove('RO-OFFLINE');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(kinds(h), ['approve', 'read', 'read']);
  assert.equal(h.hooks._roNeedsReadback['ro:RO-OFFLINE'], undefined);
  assert.ok(h.alerts.some(s => /MAY have been written/.test(s)));
});

test('declined initial approval, dirty factory, and dirty dates dispatch nothing', async () => {
  const declined = page({ confirm: () => false }); await declined.window.roApprove('RO-OFFLINE');
  assert.deepEqual(kinds(declined), []);
  for (const key of ['factory|RO-OFFLINE', 'sched|RO-OFFLINE|T2T3|inspection_date']) {
    const h = page(); h.hooks._roDirty[key] = { card: 'RO-OFFLINE' };
    await h.window.roApprove('RO-OFFLINE'); assert.deepEqual(kinds(h), []); assert.equal(h.alerts.length, 1);
  }
});

test('explicit server approval refusal remains visible and never converts', async () => {
  const h = page({ approve: () => Promise.reject(Object.assign(new Error('REQUEST_NOT_PENDING'), { kmServerAnswered: true })) });
  await h.window.roApprove('RO-OFFLINE');
  assert.deepEqual(kinds(h), ['approve', 'read']);
  assert.ok(h.alerts.some(s => /REQUEST_NOT_PENDING/.test(s)));
});

test('same-card clicks stay locked throughout approval, conversion, and final readback', async () => {
  const po = deferred(), readback = deferred(), h = page({ convert: () => po.promise, read: () => readback.promise });
  const first = h.window.roApprove('RO-OFFLINE');
  await new Promise(resolve => setImmediate(resolve));
  h.window.roApprove('RO-OFFLINE'); h.window.roConvertToPo('RO-OFFLINE');
  assert.deepEqual(kinds(h), ['approve', 'convert']); assert.equal(h.confirms.length, 1);
  po.resolve({ purchase_orders: [] }); await new Promise(resolve => setImmediate(resolve));
  h.window.roApprove('RO-OFFLINE'); h.window.roConvertToPo('RO-OFFLINE');
  assert.deepEqual(kinds(h), ['approve', 'convert', 'read']);
  readback.resolve({ success: true, data: { orders: [], lines: [] } }); await first;
  assert.equal(Object.keys(h.hooks._roLocks).length, 0);
});

test('recovery Create PO retains confirmation and never approves again', async () => {
  const no = page({ confirm: () => false }); await no.window.roConvertToPo('RO-OFFLINE');
  assert.deepEqual(kinds(no), ['read']); assert.equal(no.confirms.length, 1);
  const yes = page(); await yes.window.roConvertToPo('RO-OFFLINE');
  assert.deepEqual(kinds(yes), ['convert', 'read']); assert.equal(yes.confirms.length, 1);
});

test('recovery synchronous confirmation exception is visible, releases the lock, and sends nothing', async () => {
  const h = page({ confirm: () => { throw new Error('RECOVERY_CONFIRM_EXCEPTION'); } });
  await h.window.roConvertToPo('RO-OFFLINE');
  assert.ok(h.alerts.some(s => /Create PO failed: RECOVERY_CONFIRM_EXCEPTION/.test(s)));
  assert.deepEqual(kinds(h), ['read']);
  assert.equal(h.warnings.length, 0);
  assert.equal(Object.keys(h.hooks._roLocks).length, 0);
});

test('recovery pre-dispatch exception is visible, releases the lock, and never approves or converts', async () => {
  const h = page();
  Object.defineProperty(h.DB, 'createPurchaseOrderFromRequest', { get() { throw new Error('RECOVERY_CONVERTER_UNAVAILABLE'); } });
  await h.window.roConvertToPo('RO-OFFLINE');
  assert.ok(h.alerts.some(s => /Create PO failed: RECOVERY_CONVERTER_UNAVAILABLE/.test(s)));
  assert.deepEqual(kinds(h), ['read']);
  assert.equal(h.warnings.length, 0);
  assert.equal(Object.keys(h.hooks._roLocks).length, 0);
});

test('recovery final readback synchronous exception is visible without replaying the successful conversion', async () => {
  const h = page();
  const getWorkspace = h.window.KM.api.getWorkspace;
  let reads = 0;
  h.window.KM.api.getWorkspace = () => {
    if (++reads === 1) throw new Error('RECOVERY_READBACK_EXCEPTION');
    return getWorkspace();
  };
  await h.window.roConvertToPo('RO-OFFLINE');
  assert.ok(h.alerts.some(s => /Create PO failed: RECOVERY_READBACK_EXCEPTION/.test(s)));
  assert.deepEqual(kinds(h), ['convert', 'read']);
  assert.equal(reads, 2);
  assert.equal(h.confirms.length, 1);
  assert.equal(h.warnings.length, 0);
  assert.equal(Object.keys(h.hooks._roLocks).length, 0);
});

test('conversion refusal remains visible; recovery retries conversion only', async () => {
  let attempts = 0;
  const h = page({ convert: () => ++attempts === 1 ? Promise.reject(new Error('PO_CREATION_WRITE_FAILED:fixture')) : Promise.resolve({ reused: true, purchase_orders: [] }) });
  await h.window.roApprove('RO-OFFLINE');
  assert.ok(h.alerts.some(s => /PO_CREATION_WRITE_FAILED/.test(s)));
  await h.window.roConvertToPo('RO-OFFLINE');
  assert.deepEqual(kinds(h), ['approve', 'convert', 'read', 'convert', 'read']);
});

test('unexpected synchronous readback exceptions surface to the user, not just console.warn', async () => {
  const h = page({ read: () => { throw new Error('SYNCHRONOUS_READBACK_EXCEPTION'); } });
  await h.window.roApprove('RO-OFFLINE');
  assert.ok(h.alerts.some(s => /Approve \/ Create PO failed: SYNCHRONOUS_READBACK_EXCEPTION/.test(s)));
  assert.equal(h.events.filter(e => e[0] === 'convert').length, 1);
  assert.equal(Object.keys(h.hooks._roLocks).length, 0);
});

test('unexpected exception before Create PO dispatch is visible and does not manufacture success', async () => {
  const h = page();
  Object.defineProperty(h.DB, 'createPurchaseOrderFromRequest', { get() { throw new Error('CONVERTER_UNAVAILABLE'); } });
  await h.window.roApprove('RO-OFFLINE');
  assert.ok(h.alerts.some(s => /CONVERTER_UNAVAILABLE/.test(s)));
  assert.equal(h.events.filter(e => e[0] === 'convert').length, 0);
  assert.equal(Object.keys(h.hooks._roLocks).length, 0);
});



function normalizedLines(c) {
  vm.runInContext(extract(api, n => ['normalizeRequestOrderRecord', 'normalizeRequestOrderLineRecord'].includes(n), () => false).map(x => x.text).join('\n'), c);
  // Synthetic quantities, not a claim about the real request's per-line values: 354 cartons at 40 units each.
  const cartons = [...Array(14).fill(23), 32];
  return cartons.map((ctn, i) => c.normalizeRequestOrderLineRecord({ request_order_id: 'RO-OFFLINE', request_order_line_id: 'LINE-' + i,
    sku: 'CO1100-' + i, series: 'CO1100', company: ['KM', 'ResUS', 'ResTW'][i % 3], request_bucket: i % 2 ? 'T2' : 'T3',
    request_month: i % 2 ? '2027-02' : '2027-03', requested_qty: ctn * 40, approved_qty: ctn * 40,
    units_per_carton: 40, carton_qty: ctn, line_status: 'approved' }));
}

function readonlyTotals(source) {
  const h = page({ source }), lines = normalizedLines(h.c), out = {};
  const model = h.hooks.buildRowModel(lines);
  const html = h.hooks.renderTierBlock({ requestOrderId: 'RO-OFFLINE', status: 'approved' }, 'T2T3', 'T2 + T3', model.rows, model.companies, false, lines);
  // Minimal DOM boundary for the exact generated rows. Business calculations/rendering above are real page functions.
  const attrs = text => Object.fromEntries([...text.matchAll(/([\w-]+)="([^"]*)"/g)].map(m => [m[1], m[2]]));
  const rows = [...html.matchAll(/<tr (data-rk="[^>]+)>([\s\S]*?)<\/tr>/g)].map(m => {
    const a = attrs(m[1]);
    const inputs = [...m[2].matchAll(/<input ([^>]+)>/g)].map(n => { const ia = attrs(n[1]); return { value: ia.value, getAttribute: k => ia[k] ?? null }; });
    return { getAttribute: k => a[k] ?? null, inputs };
  });
  assert.equal(rows.length, 15);
  const card = { querySelector: () => null, querySelectorAll: selector => {
    if (selector === '.ro-tier tr[data-rk]') return rows;
    if (selector === '.ro-total-section thead th.pc-num') return model.companies.map(textContent => ({ textContent }));
    const key = /data-rk="([^"]+)"/.exec(selector);
    return key ? rows.find(r => r.getAttribute('data-rk') === key[1]).inputs : [];
  } };
  h.elements.set('ro-card-RO-OFFLINE', card);
  for (const prefix of ['ro-total-qty-', 'ro-total-ctn-', 'ro-total-body-', 'ro-total-appr-', 'ro-total-ctn2-', 'ro-total-skus-']) {
    const el = { textContent: '', innerHTML: '' }; h.elements.set(prefix + 'RO-OFFLINE', el); out[prefix] = el;
  }
  h.hooks.recomputeCard('RO-OFFLINE');
  return { h, lines, out, html };
}



test('R12 read-only expand retains UPC/requested metadata and totals 14,160 / 354', () => {
  const r = readonlyTotals(candidate);
  assert.equal(r.lines.reduce((n, l) => n + l.cartonQty, 0), 354);
  assert.equal(r.out['ro-total-qty-'].textContent, (14160).toLocaleString());
  assert.equal(r.out['ro-total-ctn-'].textContent, '354');
  assert.match(r.html, /data-upc="40" data-req="920"/);
  assert.match(r.out['ro-total-body-'].innerHTML, /920/);
});

test('R12 editable draft rows still use the current Approved input metadata', () => {
  const h = page(), input = { getAttribute: k => ({ 'data-upc': '20', 'data-req': '80' })[k] };
  const tr = { getAttribute: k => ({ 'data-rk': 'r', 'data-sku': 'S', 'data-upc': '40', 'data-req': '40' })[k] };
  const card = { querySelector: () => input, querySelectorAll: s => s === '.ro-tier tr[data-rk]' ? [tr] : s.includes('.ro-co-input') ? [{ value: '60', getAttribute: () => 'KM' }] : [] };
  h.elements.set('ro-card-RO-OFFLINE', card);
  const cartons = { textContent: '' }; h.elements.set('ro-total-ctn-RO-OFFLINE', cartons);
  // Validation is separately tested in the existing suite; this fixture deliberately has no editable DOM.
  input.value = '60'; input.style = {}; input.classList = { add() {}, remove() {} };
  card.querySelectorAll = s => s === '.ro-tier tr[data-rk]' ? [tr] : s.includes('.ro-co-input') ? [{ value: '60', style: {}, classList: { add() {}, remove() {} }, getAttribute: () => 'KM' }] : [];
  h.hooks.recomputeCard('RO-OFFLINE'); assert.equal(cartons.textContent, '3');
});






