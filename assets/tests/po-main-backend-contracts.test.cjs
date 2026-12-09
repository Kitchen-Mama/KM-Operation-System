'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), crypto = require('node:crypto');
const root = process.env.PO_RELEASE_ROOT || path.resolve(__dirname, '../..'), gs = 'assets/specs/active/apps-script/';
const baseRoot = process.env.BASE_MAIN_ROOT;
const resolve = p => fs.existsSync(path.join(root, p)) || !baseRoot ? path.join(root, p) : path.join(baseRoot, p);
const read = p => fs.readFileSync(resolve(p), 'utf8');
const { extract } = require(resolve('assets/tests/ad4/extract.cjs'));
const fixture = extract(read('assets/tests/order-mainline-phase1.cjs'), n => ['host', 'request', 'status', 'approved', 'convert'].includes(n),
  n => ['stockHeaders', 'movementHeaders'].includes(n)).map(x => x.text).join('\n');
const f = new Function('assert', 'vm', 'read', 'gs', 'crypto', fixture + '\nreturn {host,request,status,approved,convert};')(assert, vm, read, gs, crypto);
const hostCode = extract(read('assets/tests/po-main-backend-transactions.test.cjs'), n => n === 'host', () => false)[0].text;
const host = new Function('baseHost', 'vm', 'read', 'gs', 'extract', hostCode + '\nreturn host;')(f.host, vm, read, gs, extract);
function approved(h, buckets = ['T1']) { const id = f.request(h, buckets); assert.equal(f.status(h, id, 'submit').success, true); assert.equal(f.status(h, id, 'approve').success, true); return id; }
const convert = (h, id, extra = {}) => h.c.handleCreatePurchaseOrderFromRequest_({ request_order_id: id, actor: 'offline', ...extra });
const append = (h, name, row) => h.tables[name].appendRow(h.tables[name].grid[0].map(k => row[k] ?? ''));
const country = (h, value) => { const t = h.tables.warehouses.grid; t[1][t[0].indexOf('country')] = value; };

for (const [co, prefix] of [['TW', 'KM12612'], ['CN', 'KM22612']]) test(co + ' factory produces country + YYMM + 3-digit sequence under the conversion lock', () => {
  const h = host(); country(h, co); h.c.procurementToday_ = () => '2026-12-09';
  const id = approved(h, ['T1', 'T2', 'T3']), r = convert(h, id);
  assert.equal(r.success, true, JSON.stringify(r));
  assert.deepEqual(h.rows('purchase_orders').map(p => p.km_po_no), [prefix + '001', prefix + '002']);
  const before = h.writes(), old = JSON.stringify(h.rows('purchase_orders'));
  assert.equal(convert(h, id).data.reused, true); assert.equal(h.writes(), before);
  assert.equal(JSON.stringify(h.rows('purchase_orders')), old);
});

test('highwater considers cancelled/history PO numbers and durable counter; never rewrites history', () => {
  const h = host(); h.c.procurementToday_ = () => '2026-12-09';
  append(h, 'purchase_orders', { purchase_order_id: 'OLD', request_order_id: 'OLD-RO', km_po_no: 'KM22612041', order_status: 'cancelled' });
  const key = 'KM_PO_SEQUENCE:' + h.ss.getId() + ':KM22612';
  h.c.PropertiesService.getScriptProperties().setProperty(key, '45');
  const old = JSON.stringify(h.rows('purchase_orders')[0]), id = approved(h);
  assert.equal(convert(h, id).success, true);
  assert.equal(h.rows('purchase_orders')[1].km_po_no, 'KM22612046');
  assert.equal(JSON.stringify(h.rows('purchase_orders')[0]), old);
});

test('missing/unsupported factory country and invalid/exhausted counter fail closed before any PO persists', () => {
  for (const [co, saved, reason] of [['', null, 'COUNTRY_UNRESOLVED'], ['US', null, 'COUNTRY_UNRESOLVED'], ['CN', 'bad', 'SEQUENCE_INVALID'], ['CN', '999', 'SEQUENCE_EXHAUSTED']]) {
    const h = host(); country(h, co); h.c.procurementToday_ = () => '2026-12-09';
    if (saved) h.c.PropertiesService.getScriptProperties().setProperty('KM_PO_SEQUENCE:' + h.ss.getId() + ':KM22612', saved);
    const id = approved(h), r = convert(h, id);
    assert.equal(r.success, false); assert.match(r.error, new RegExp(reason));
    assert.equal(h.rows('purchase_orders').length, 0); assert.equal(h.rows('purchase_order_lines').length, 0);
    assert.equal(h.rows('request_orders')[0].request_status, 'approved');
  }
});

test('a concurrent conversion cannot allocate another number or PO while the first holds ScriptLock', () => {
  const h = host(), id = approved(h); let competing;
  const sh = h.tables.purchase_order_lines, original = sh.appendRow;
  sh.appendRow = row => { if (!competing) competing = convert(h, id); return original(row); };
  assert.equal(convert(h, id).success, true); assert.equal(competing.code, 'PO_LOCK_UNAVAILABLE');
  assert.equal(h.rows('purchase_orders').length, 1);
});

test('15-line mixed-company request: create -> submit -> approve -> one T2/T3 PO, blank money permitted, retry unchanged', () => {
  const h = host(), cartons = [...Array(14).fill(23), 32];
  vm.runInContext(read(gs + '68_request_generation_lifecycle.gs'), h.c);
  const created = h.c.handleCreateRequestOrderDraft_({ company: '', warehouse_id: 'FACTORY-A', source_ref_type: 'request_order_allocation_batch',
    planning_cycle: '2026-12', series: 'CO1100', lines: cartons.map((ctn, i) => ({ sku: 'SKU-A', series: 'CO1100',
      company: ['KM', 'ResUS', 'ResTW'][i % 3], request_bucket: i % 2 ? 'T2' : 'T3', request_month: i % 2 ? '2027-02' : '2027-03',
      requested_qty: ctn * 40, units_per_carton: 40, request_allocation_draft_id: 'OFFLINE-DRAFT-' + i,
      inspection_date: '2027-01-10', expected_ready_date: '2027-01-15', supplier_expected_ready_date: '2027-01-16', expected_ship_date: '2027-01-20' })) });
  assert.equal(created.success, true, JSON.stringify(created)); const id = created.data.request_order_id;
  assert.equal(f.status(h, id, 'submit').success, true); assert.equal(f.status(h, id, 'approve').success, true);
  const r = convert(h, id); assert.equal(r.success, true, JSON.stringify(r)); assert.equal(r.data.po_count, 1);
  const po = h.rows('purchase_orders')[0]; assert.equal(po.total_qty, 14160); assert.equal(po.total_cartons, 354);
  assert.equal(po.subtotal_amount, ''); assert.equal(po.request_bucket, 'T2_T3');
  assert.equal(h.rows('purchase_order_lines').length, 15);
  for (const l of h.rows('purchase_order_lines')) { assert.equal(l.unit_cost, ''); assert.equal(l.expected_completion_date, '2027-01-15'); assert.equal(l.supplier_expected_ready_date, '2027-01-16'); }
  const before = h.writes(); assert.equal(convert(h, id).data.reused, true); assert.equal(h.writes(), before);
});

test('explicit supplier setup preview/checksum validation and frozen prices remain compatible', () => {
  const h = host(), id = approved(h);
  h.sheet('supplier_price_list', ['supplier_id', 'supplier_name', 'sku', 'unit_cost', 'currency', 'is_active', 'effective_from', 'supplier_sku'],
    [{ supplier_id: 'SUP-Q', supplier_name: 'Quote Supplier', sku: 'SKU-A', unit_cost: 3.5, currency: 'USD', is_active: true, effective_from: '2026-01-01', supplier_sku: 'Q-SKU' }]);
  const purchase_setup = { warehouse_id: 'FACTORY-A', supplier_id: 'SUP-Q', supplier_name: 'Quote Supplier' }, before = h.writes();
  const preview = convert(h, id, { purchase_setup, purchase_setup_preview: true });
  assert.equal(preview.success, true, JSON.stringify(preview)); assert.equal(h.writes(), before);
  assert.equal(convert(h, id, { purchase_setup, purchase_setup_checksum: 'stale' }).error, 'PO_PURCHASE_SETUP_CHANGED_REVIEW_REQUIRED');
  assert.equal(h.writes(), before);
  assert.equal(convert(h, id, { purchase_setup, purchase_setup_checksum: preview.data.quote_checksum }).success, true);
  assert.equal(h.rows('purchase_order_lines')[0].unit_cost, 3.5);
  assert.equal(h.rows('purchase_orders')[0].supplier_name, 'Quote Supplier');
});

test('pending-only schedule save uses optimistic dates and production transaction rollback; stale dates are zero-write', () => {
  const h = host(), id = f.request(h); assert.equal(f.status(h, id, 'submit').success, true);
  const line = h.rows('request_order_lines')[0], expected_schedule = Object.fromEntries(['inspection_date', 'expected_ready_date', 'expected_ship_date', 'supplier_expected_ready_date'].map(k => [k, h.c.procurementDateOnly_(line[k])]));
  const body = { lines: [{ request_order_line_id: line.request_order_line_id, expected_schedule, supplier_expected_ready_date: '2027-01-14' }] };
  assert.equal(h.c.handleUpdateRequestOrderLineQty_(body).success, true);
  assert.equal(h.rows('request_order_lines')[0].supplier_expected_ready_date, '2027-01-14');
  const before = h.writes(); assert.equal(h.c.handleUpdateRequestOrderLineQty_(body).code, 'RO_SCHEDULE_CONFLICT'); assert.equal(h.writes(), before);
});

test('51 DTO projects native Date and zoned strings as calendar dates, preserves unknowns and request months, writes nothing', () => {
  const h = host(), source = { expected_ready_date: new Date('2027-01-14T16:00:00Z'), supplier_expected_ready_date: '2027-01-15T16:00:00.000Z',
    inspection_date: 'not-a-date', request_month: '2027-02' }, before = h.writes();
  const row = h.c.roWsCalendarRows_([source])[0];
  assert.equal(row.expected_ready_date, '2027-01-15'); assert.equal(row.supplier_expected_ready_date, '2027-01-16');
  assert.equal(row.inspection_date, 'not-a-date'); assert.equal(row.request_month, '2027-02');
  assert.ok(source.expected_ready_date instanceof Date); assert.equal(h.writes(), before);
  assert.match(read(gs + '51_api_v1_request_order_workspace.gs'), /purchase_setup_version/);
});

test('production build symbols and schema contract contain no Sandbox provisioners or policy dependency', () => {
  const h = host(); for (const file of ['15_request_allocation_handlers.gs', '24_recommendation_orchestrator.gs', '47_api_v1_recommendation_generation.gs', '66_api_v1_request_order_send.gs', '68_request_generation_lifecycle.gs']) vm.runInContext(read(gs + file), h.c);
  for (const symbol of ['PROC_BUILD_VERSION_', 'RAEE_BUILD_VERSION_', 'RPO_BUILD_VERSION_', 'RECGEN_BUILD_VERSION_', 'RO_WS_BUILD_VERSION_', 'ROS_BUILD_VERSION_', 'RA10_BUILD_VERSION_']) assert.match(h.c[symbol], /^PO-MAIN-20261209-/);
  const source = read(gs + '13_procurement_handlers.gs'); assert.doesNotMatch(source, /kmSandboxUat|rtrNormalProcurement_|rtrMpoSendSeam_/);
  assert.match(source, /kmPoMainInstall20261209/);
  assert.equal(h.c.REQUEST_ORDER_LINES_HEADERS_.filter(k => k === 'supplier_expected_ready_date').length, 1);
  assert.equal(h.c.PURCHASE_ORDER_LINES_HEADERS_.filter(k => k === 'supplier_expected_ready_date').length, 1);
});
