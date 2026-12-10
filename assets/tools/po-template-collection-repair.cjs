'use strict';
const assert = require('node:assert/strict');

// Offline planner only. Re-read exact cells before applying its result externally.
function planPoCollectionRepair(rows) {
  assert(Array.isArray(rows), 'FIELD_ROWS_REQUIRED');
  const po = rows.filter(r => r.document_type === 'purchase_order' && /^(true|1|yes)$/i.test(String(r.is_active)));
  const ids = new Set(), locations = new Set(), groups = new Map(), changes = [];
  for (const r of po) {
    assert(r.field_id && !ids.has(r.field_id), 'FIELD_ID_DUPLICATE'); ids.add(r.field_id);
    assert(Number.isInteger(r.sheet_row) && r.sheet_row > 1 && !locations.has(r.sheet_row), 'FIELD_ROW_INVALID'); locations.add(r.sheet_row);
    const key = JSON.stringify([r.template_id, r.worksheet_name || '']);
    assert(r.template_id, 'TEMPLATE_ID_REQUIRED');
    if (!groups.has(key)) groups.set(key, []); groups.get(key).push(r);
  }
  for (const fields of groups.values()) {
    const controllers = fields.filter(r => r.placeholder === 'LINE_ITEMS');
    assert.equal(controllers.length, 1, 'COLLECTION_CONTROLLER_AMBIGUOUS');
    const r = controllers[0];
    assert(r.data_scope === 'line' && r.collection_key === 'LINE_ITEMS', 'COLLECTION_BINDING_INVALID');
    assert.equal(fields.filter(f => f.field_type === 'collection' && f.collection_key === 'LINE_ITEMS' && f !== r).length, 0, 'COLLECTION_CONTROLLER_DUPLICATE');
    for (const name of ['SKU', 'ORDERED_QTY']) assert(fields.some(f => f.placeholder === name && f.field_type === 'collection_item' && f.collection_key === r.collection_key), 'COLLECTION_CHILD_MISSING:' + name);
    if (r.field_type === 'collection') continue;
    assert(r.field_type === 'collection_item' && r.data_source_table === 'purchase_order_lines' && !r.data_source_field && !r.transform_rule &&
      r.data_source_path === 'purchase_order_lines where purchase_order_id = current purchase_order_id', 'UNRECOGNIZED_COLLECTION_CONFIGURATION');
    changes.push({ field_id: r.field_id, template_id: r.template_id, row: r.sheet_row, column: 'H', cell: 'H' + r.sheet_row, expected: 'collection_item', value: 'collection' });
  }
  return { sheet: 'document_template_fields', templates: groups.size, changes };
}
module.exports = { planPoCollectionRepair };
