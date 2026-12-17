'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const { test } = require('node:test');
const file = path.join(__dirname, 'order-mainline-po-documents.cjs');
const fixture = new Module(file, module);
fixture.filename = file;
fixture.paths = module.paths;
const source = fs.readFileSync(file, 'utf8');
fixture._compile(source.slice(0, source.indexOf("\ntest('actual Request")) + '\nmodule.exports = { world };', file);
const { world } = fixture.exports;
const rule = 'KitchenMama_{{PO_NO}}_{{KM_NO}}_{{SERIES}}_{{TOTAL_QTY}}_{{SHIP_MONTH}}';
function setup() {
  const h = world();
  const table = h.tables.document_templates.grid;
  table[1][table[0].indexOf('file_name_rule')] = rule;
  h.sheet('document_template_fields', h.c.DOCUMENT_TEMPLATE_FIELDS_HEADERS_, h.fields.filter(f => f.placeholder !== 'PO_NO'));
  h.put('purchase_orders', 'purchase_order_id', h.poId, 'po_no', 'SYN-FACTORY-100');
  h.put('purchase_orders', 'purchase_order_id', h.poId, 'km_po_no', 'SYN-KM-100');
  h.put('purchase_orders', 'purchase_order_id', h.poId, 'expected_ship_date', '2027-01-13');
  h.put('purchase_order_lines', 'purchase_order_line_id', h.lineId, 'ordered_qty', 100);
  return h;
}
test('actual prepare resolves filename-only PO identity, quantity and month without a template mutation', () => {
  const h = setup(), before = JSON.stringify(h.rows('document_template_fields'));
  const result = h.prepare();
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.payload.file_name, 'KitchenMama_SYN-FACTORY-100_SYN-KM-100_SERIES-A_100_2027-01');
  assert.equal(h.files.length, 0);
  assert.equal(JSON.stringify(h.rows('document_template_fields')), before);
  assert.equal(h.issue().success, true);
  assert.equal(h.po().order_status, 'issued');
  assert.equal(h.rows('factory_stock').length, 0);
});
test('read-only diagnostic and prepare agree on the filename without producing a file', () => {
  const h = setup(), writes = h.writes();
  h.c.shipmentToday_ = () => '2026-12-17';
  const result = h.c.handlePoDocumentDiagnostic_({ purchase_order_id: h.poId });
  assert.equal(result.system_payload_verdict, 'READY', JSON.stringify(result));
  assert.equal(result.expected_file_name, 'KitchenMama_SYN-FACTORY-100_SYN-KM-100_SERIES-A_100_2027-01');
  assert.equal(h.writes(), writes);
  assert.equal(h.files.length, 0);
  assert.equal(h.folders.length, 0);
});
test('template asset accepts only an exact Google file URL or ID with an edit suffix', () => {
  const c = world().c, id = 'SYNTHETIC_TEMPLATE_ID_123456';
  for (const value of [id, id + '/edit?tab=t.0',
    'https://docs.google.com/document/d/' + id + '/edit?tab=t.0',
    'https://docs.google.com/spreadsheets/d/' + id + '/edit#gid=0',
    'https://drive.google.com/file/d/' + id + '/view']) assert.equal(c.dgsTemplateAssetId_(value), id);
  for (const value of ['https://example.invalid/document/d/' + id + '/edit',
    'https://docs.google.com.example.invalid/document/d/' + id + '/edit',
    id + '/arbitrary/path', 'prefix ' + id + '/edit', '']) assert.equal(c.dgsTemplateAssetId_(value), value);
});
test('actual Send uses the normalized template ID for both probe and copy without rewriting settings', () => {
  const h = setup(), t = h.tables.document_templates.grid, col = t[0].indexOf('template_file_id');
  const id = t[1][col];
  t[1][col] = id + '/edit?tab=t.0';
  const seen = [], copy = h.io.copyTemplate;
  h.c.dofProbeIo_ = () => ({ probeFolder: () => ({ ok: true }), probeFile: fileId => {
    seen.push(['probe', fileId]); return { ok: fileId === id, mime: 'application/vnd.google-apps.spreadsheet' };
  } });
  h.io.copyTemplate = (fileId, ...args) => { seen.push(['copy', fileId]); assert.equal(fileId, id); return copy(fileId, ...args); };
  assert.equal(h.issue().success, true);
  assert.deepEqual(seen, [['probe', id], ['copy', id]]);
  assert.equal(t[1][col], id + '/edit?tab=t.0');
});
test('inaccessible normalized template remains blocking without copying or issuing the PO', () => {
  const h = setup();
  h.c.dofProbeIo_ = () => ({ probeFolder: () => ({ ok: true }), probeFile: () => ({ ok: false, reason: 'ACCESS_DENIED' }) });
  const r = h.issue();
  assert.equal(r.success, false);
  assert.equal(r.document_generation.reason, 'DOCUMENT_TEMPLATE_ASSET_INACCESSIBLE');
  assert.equal(h.po().order_status, 'draft');
  assert.equal(h.files.length, 0);
});
test('total quantity comes from every source line rather than a stale header or one site', () => {
  const h = setup(), first = h.lines()[0];
  h.sheet('purchase_order_lines', h.tables.purchase_order_lines.grid[0], [
    { ...first, ordered_qty: 40, line_amount: 80 },
    { ...first, purchase_order_line_id: 'SYN-SECOND', ordered_qty: 60, line_amount: 120 }
  ]);
  const result = h.prepare();
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.match(result.payload.file_name, /_100_2027-01$/);
});
for (const [field, value, token] of [
  ['po_no', '', 'PO_NO'], ['km_po_no', '', 'KM_NO'],
  ['expected_ship_date', '', 'SHIP_MONTH'], ['expected_ship_date', '2027-02-30', 'SHIP_MONTH']
]) test('missing or invalid canonical ' + field + ' stays blocked: ' + value, () => {
  const h = setup();
  h.put('purchase_orders', 'purchase_order_id', h.poId, field, value);
  const writes = h.writes(), result = h.issue();
  assert.equal(result.success, false);
  assert.equal(result.document_generation.reason, 'DOCUMENT_FILE_NAME_UNRESOLVED');
  assert(result.document_generation.missing.some(f => f.placeholder === token));
  assert.equal(h.writes(), writes);
  assert.equal(h.files.length, 0);
  assert.equal(h.folders.length, 0);
  assert.equal(h.rows('generated_documents').length, 0);
  assert.equal(h.po().order_status, 'draft');
});
test('explicit field definitions, including inactive definitions, are never replaced', () => {
  const c = setup().c;
  for (const is_active of [true, false]) {
    const values = {}, fields = [{ placeholder: 'PO_NO', is_active }];
    c.dgsPoFilenameScalars_({ header: { po_no: 'CANONICAL' } }, values, fields, '{{PO_NO}}');
    assert.equal(values.PO_NO, undefined);
  }
  const values = { PO_NO: 'EXPLICIT' };
  c.dgsPoFilenameScalars_({ header: { po_no: 'CANONICAL' } }, values, [], '{{PO_NO}}');
  assert.equal(values.PO_NO, 'EXPLICIT');
});
test('only requested known filename tokens are supplied, without inventing quantities', () => {
  const c = setup().c;
  for (const qty of ['', null, true, -1, 0, 1.5, Infinity, '100']) {
    const values = {};
    c.dgsPoFilenameScalars_({ header: { total_qty: qty, po_no: 'PO' } }, values, [], '{{TOTAL_QTY}}_{{CUSTOM}}');
    assert.deepEqual(values, {});
  }
  const values = {};
  c.dgsPoFilenameScalars_({ header: { total_qty: 100, po_no: 'PO' } }, values, [], '{{TOTAL_QTY}}_{{CUSTOM}}');
  assert.deepEqual(values, { TOTAL_QTY: 100 });
});
test('explicit required mapping errors still block before registry and Drive writes', () => {
  const h = setup();
  h.sheet('document_template_fields', h.c.DOCUMENT_TEMPLATE_FIELDS_HEADERS_, h.fields.map(f =>
    f.placeholder === 'PO_NO' ? { ...f, data_source_path: 'header.nonexistent', required: true } : f));
  const writes = h.writes(), r = h.issue();
  assert.equal(r.success, false);
  assert.equal(r.document_generation.reason, 'DOCUMENT_REQUIRED_FIELD_MISSING');
  assert.equal(h.writes(), writes);
  assert.equal(h.files.length, 0);
});
