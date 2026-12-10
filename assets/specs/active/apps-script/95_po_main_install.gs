// Explicit production schema setup only. Never called by routing, reads or normal order writes.
var PO_MAIN_INSTALL_BUILD_ = 'PO-MAIN-20261209-V1';

// Owner-only repair: preview first; fill BLANK order dates only from a unique linked Request submission.
function kmPoOrderDatesPreview20261210() {
var plan = poMainSchemaPlan_(), sheet = plan.ss.getSheetByName('purchase_orders'), grid = sheet.getDataRange().getValues();
var headers = grid[0].map(function (v) { return String(v).trim(); }), ids = {}, ready = [], skipped = [];
var idCol = headers.indexOf('purchase_order_id'), dateCol = headers.indexOf('order_date'), numberCol = headers.indexOf('po_no');
if (idCol < 0 || dateCol < 0 || numberCol < 0 || grid.length > 10000) throw new Error('PO_ORDER_DATE_REPAIR_SCHEMA_OR_LIMIT');
grid.slice(1).forEach(function (row) { var id = String(row[idCol] || '').trim(); ids[id] = (ids[id] || 0) + 1; });
grid.slice(1).forEach(function (row, index) {
var id = String(row[idCol] || '').trim(); if (!id || String(row[dateCol] || '').trim()) return;
var ref = { row: index + 2, vals: row, col: function (name) { return headers.indexOf(name); } };
var date = poLinkedRequestDate_(plan.ss, ref), number = String(row[numberCol] || '').trim();
if (ids[id] !== 1 || !date || !number) skipped.push({ purchase_order_id: id, reason: ids[id] !== 1 ? 'PO_ID_AMBIGUOUS' : !date ? 'REQUEST_SUBMISSION_DATE_MISSING' : 'PO_NUMBER_MISSING' });
else ready.push({ purchase_order_id: id, po_no: number, order_date: date });
});
return { read_only: true, candidates: ready, skipped: skipped, business_writes: 0 };
}
function kmPoOrderDatesApply20261210() {
var lock = LockService.getScriptLock(); if (!lock.tryLock(30000)) throw new Error('PO_ORDER_DATE_REPAIR_BUSY');
try {
var plan = kmPoOrderDatesPreview20261210(), results = [];
plan.candidates.forEach(function (entry) {
// Reuses the receipt fence, lock, validation and rollback of the normal header writer.
var response = poHeaderEdit_({ purchase_order_id: entry.purchase_order_id, po_no: entry.po_no, actor: 'owner-order-date-repair' });
var data = response && typeof response.getContent === 'function' ? JSON.parse(response.getContent()) : response;
results.push({ purchase_order_id: entry.purchase_order_id, success: !!(data && data.success), code: data && data.code || null });
});
return { owner_explicit_run: true, results: results, skipped: plan.skipped, existing_dates_overwritten: 0, inventory_writes: 0 };
} finally { lock.releaseLock(); }
}

function poMainSchemaPlan_() {
  if (typeof RTR_PRODUCTION_PROFILE_ === 'undefined' || RTR_PRODUCTION_PROFILE_.environment !== 'KM_PRODUCTION') throw new Error('PRODUCTION_PROFILE_REQUIRED');
  var gate = rtrProductionTargetCheck_();
  if (gate) throw new Error(gate.code || 'PRODUCTION_TARGET_REFUSED');
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  prodAssertDbTarget_(ss);
  var specs = [
    { name: 'request_order_lines', expected: REQUEST_ORDER_LINES_HEADERS_, additions: ['supplier_expected_ready_date'] },
    { name: 'purchase_order_lines', expected: PURCHASE_ORDER_LINES_HEADERS_, additions: ['supplier_expected_ready_date'] },
    { name: 'order_planning_gap', expected: OP_GAP_HEADERS_, additions: OP_GAP_MERGED_PRODUCTION_COLS_ }
  ];
  var plans = specs.map(function (spec) {
    var base = spec.expected.filter(function (h) { return spec.additions.indexOf(h) < 0; });
    var sheet = prodRequireSheet_(ss, spec.name, base);
    var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim(); });
    if (headers.some(function (h, i) { return !h || headers.indexOf(h) !== i; })) throw new Error('PO_MAIN_HEADERS_AMBIGUOUS:' + spec.name);
    var columns = spec.additions.filter(function (h) { return headers.indexOf(h) < 0; });
    var capacity = sheet.getMaxColumns();
    if (!isFinite(capacity) || Math.floor(capacity) !== capacity || capacity < headers.length) throw new Error('PO_MAIN_GRID_INVALID:' + spec.name);
    return { sheet: sheet, name: spec.name, headers: headers, columns: columns, capacity: capacity, missing: columns.length > 0 };
  });
  // Validate every target before the first additive schema write.
  prodRequireSheet_(ss, 'purchase_orders', PURCHASE_ORDERS_HEADERS_);
  prodRequireSheet_(ss, 'request_orders', REQUEST_ORDERS_HEADERS_);
  prodRequireSheet_(ss, 'request_order_line_sources', REQUEST_ORDER_LINE_SOURCES_HEADERS_);
  return { ss: ss, plans: plans };
}

function kmPoMainReadOnly20261209() {
  var plan = poMainSchemaPlan_();
  return { read_only: true, build: PO_MAIN_INSTALL_BUILD_, schema_ready: plan.plans.every(function (p) { return !p.missing; }),
    tables: plan.plans.map(function (p) { return { table: p.name, schema_ready: !p.missing, missing_columns: p.columns }; }),
    business_writes: 0, schema_writes: 0, property_writes: 0, triggers_created: 0 };
}

function kmPoMainInstall20261209() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('PO_MAIN_INSTALL_BUSY');
  var appended = [];
  try {
    var plan = poMainSchemaPlan_(), S = prodSafetyBundle_();
    var backupReference = 'PO-MAIN-HEADER-BACKUP:' + Utilities.getUuid();
    if (plan.plans.some(function (p) { return p.missing; })) {
      Logger.log(JSON.stringify({ event: 'PO_MAIN_HEADER_BACKUP', reference: backupReference,
        tables: plan.plans.map(function (p) { return { table: p.name, headers: p.headers }; }) }));
    }
    plan.plans.forEach(function (p) {
      if (!p.missing) return;
      var extra = p.headers.length + p.columns.length - p.capacity;
      if (extra > 0) p.sheet.insertColumnsAfter(p.capacity, extra);
      prodMigrateAppendColumns_(p.sheet, p.columns, {
        migrationId: 'PO-MAIN-20261209-ADDITIVE-HEADERS', expectedSpreadsheetId: plan.ss.getId(), expectedSheetName: p.name,
        expectedOldHeaderHash: S.headerHash(p.headers), expectedNewHeaderHash: S.headerHash(p.headers.concat(p.columns)),
        schemaVersion: 'PO-MAIN-20261209-V1', backupReference: backupReference, execute: true, actor: 'owner-explicit-editor-run'
      });
      appended.push(p.name);
    });
    var verified = poMainSchemaPlan_();
    if (verified.plans.some(function (p) { return p.missing; })) throw new Error('PO_MAIN_SCHEMA_READBACK_FAILED');
  } finally { lock.releaseLock(); }
  return { installed: true, appended_tables: appended, business_writes: 0, property_writes: 0, triggers_created: 0 };
}
