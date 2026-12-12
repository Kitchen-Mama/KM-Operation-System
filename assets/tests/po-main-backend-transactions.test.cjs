const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const root = process.env.PO_RELEASE_ROOT || path.resolve(__dirname, '../..'), gs = 'assets/specs/active/apps-script/';
const baseRoot = process.env.BASE_MAIN_ROOT;
const resolve = p => fs.existsSync(path.join(root, p)) || !baseRoot ? path.join(root, p) : path.join(baseRoot, p);
const read = p => fs.readFileSync(resolve(p), 'utf8');
const { extract } = require(resolve('assets/tests/ad4/extract.cjs'));
const fixture = extract(read('assets/tests/order-mainline-phase1.cjs'),
  n => ['host', 'request', 'status', 'approved', 'convert'].includes(n), n => ['stockHeaders', 'movementHeaders'].includes(n)).map(p => p.text).join('\n');
const { host: baseHost, request, status, approved, convert } = new Function('assert', 'vm', 'read', 'gs', 'crypto', fixture + '\nreturn {host, request, status, approved, convert};')(assert, vm, read, gs, crypto);
function host() {
  const h = baseHost();
  h.ss.getId = () => 'OFFLINE-PO-TRANSACTIONS';
  const properties = new Map();
  h.c.PropertiesService = { getScriptProperties: () => ({
    getProperty: key => properties.get(key) ?? null,
    setProperty: (key, value) => properties.set(key, value)
  }) };
  for (const sh of Object.values(h.tables)) {
    const getRange = sh.getRange;
    sh.getRange = (...args) => ({ ...getRange(...args), setNumberFormat() { return this; } });
  }
  // The older transaction fixture predates country/type numbering; use a complete factory master.
  const wh = h.tables.warehouses.grid;
  for (const [key, value] of [['country', 'CN'], ['warehouse_type', 'FACTORY']]) {
    if (!wh[0].includes(key)) { wh[0].push(key); wh.slice(1).forEach(row => row.push(value)); }
  }
  vm.runInContext(extract(read(gs + '34_shipment_final_output_handlers.gs'),
    n => ['sfoRowsAsObjects_', 'sfoReadTable_'].includes(n), () => false).map(x => x.text).join('\n'), h.c);
  return h;
}
const names = ['request_orders', 'request_order_lines', 'request_order_line_sources', 'purchase_orders', 'purchase_order_lines'];
const snapshot = h => JSON.stringify(names.map(n => h.tables[n].grid));
const append = (h, name, row) => h.tables[name].appendRow(h.tables[name].grid[0].map(k => row[k] ?? ''));
test('non-full-carton units survive real Request Save -> Submit -> Approve -> PO conversion without rounding units', () => {
  const h = host(), id = request(h), line = h.rows('request_order_lines')[0];
  const saved = h.c.handleUpdateRequestOrderLineQty_({ lines: [{ request_order_line_id: line.request_order_line_id, approved_qty: 37 }] });
  assert.equal(saved.success, true, JSON.stringify(saved));
  assert.equal(status(h, id, 'submit').success, true);
  assert.equal(status(h, id, 'approve').success, true);
  const made = convert(h, id); assert.equal(made.success, true, JSON.stringify(made));
  const po = h.rows('purchase_order_lines')[0]; assert.equal(po.ordered_qty, 37); assert.equal(po.carton_qty, 4);
  assert.equal(h.rows('request_order_lines')[0].requested_qty, 40);
  const writes = h.writes(); assert.equal(convert(h, id).data.reused, true); assert.equal(h.writes(), writes);
});

test('PO header company follows the selected factory owner while line company and rights remain the demand company',()=>{
  const h=host(),id=approved(h),wh=h.tables.warehouses.grid,co=wh[0].indexOf('company');
  wh.slice(1).forEach(row=>row[co]='ResTW');
  const before=h.rows('request_order_lines').map(r=>({company:r.company,km_qty:r.km_qty,resus_qty:r.resus_qty,restw_qty:r.restw_qty}));
  const result=convert(h,id);assert.equal(result.success,true,JSON.stringify(result));
  assert(h.rows('purchase_orders').every(p=>p.company==='ResTW'));
  assert.deepEqual(h.rows('purchase_order_lines').map(r=>({company:r.company,km_qty:r.km_qty,resus_qty:r.resus_qty,restw_qty:r.restw_qty})),before);
});

test('a factory with unknown owner refuses conversion before any PO write',()=>{
  const h=host(),id=approved(h),wh=h.tables.warehouses.grid,co=wh[0].indexOf('company');wh.slice(1).forEach(row=>row[co]='');
  const before=snapshot(h),result=convert(h,id);assert.equal(result.success,false);assert.equal(result.error,'PO_FACTORY_OWNER_UNRESOLVED');assert.equal(snapshot(h),before);
});
function fail(h, name, op, predicate = () => true, after = false, times = 1) {
  const sh = h.tables[name]; let remaining = times;
  function invoke(event, run) {
    if (remaining && predicate(event)) { remaining--; if (after) run(); throw Error('SYNTHETIC_' + name + '_' + op); }
    return run();
  }
  if (op === 'setValue' || op === 'setValues') {
    const get = sh.getRange;
    sh.getRange = (...args) => { const range = get(...args), write = range[op]; return { ...range,
      [op]: value => invoke({ row: args[0], col: args[1], value }, () => write(value)) }; };
    return () => { sh.getRange = get; };
  }
  const original = sh[op]; sh[op] = (...args) => invoke({ args }, () => original(...args));
  return () => { sh[op] = original; };
}
function checkRollback(h, run) {
  const before = snapshot(h), r = run();
  assert.equal(r.success, false, JSON.stringify(r)); assert.equal(r.rollback_verified, true, JSON.stringify(r));
  assert.equal(r.compensated, true); assert.equal(snapshot(h), before);
  return r;
}
for (const action of ['status', 'edit', 'cancel', 'convert']) test('busy shared lock refuses ' + action + ' before any business writes', () => {
  const h = host(), id = request(h), line = h.rows('request_order_lines')[0];
  const before = snapshot(h), writes = h.writes();
  h.c.LockService.getScriptLock = () => ({ tryLock: () => false, releaseLock() {} });
  const r = action === 'status' ? status(h, id, 'submit') : action === 'edit' ? h.c.handleUpdateRequestOrderLineQty_({ lines: [{ request_order_line_id: line.request_order_line_id, approved_qty: 20 }] })
    : action === 'cancel' ? h.c.handleCancelRequestOrderTier_({ request_order_line_ids: [line.request_order_line_id] }) : convert(h, id);
  assert.equal(r.code, 'PO_LOCK_UNAVAILABLE'); assert.equal(snapshot(h), before); assert.equal(h.writes(), writes);
});
for (const transition of ['submit', 'approve', 'reject', 'cancel']) {
  for (const after of [false, true]) test(transition + ': line status failure ' + (after ? 'after landing' : 'before landing') + ' restores the entire decision', () => {
    const h = host(), id = request(h, ['T1', 'T2']);
    if (['approve', 'reject'].includes(transition)) assert.equal(status(h, id, 'submit').success, true);
    const col = h.tables.request_order_lines.grid[0].indexOf('line_status') + 1;
    fail(h, 'request_order_lines', 'setValue', e => e.col === col && e.row === 3, after);
    checkRollback(h, () => status(h, id, transition, { rejected_reason: 'fixture revision' }));
  });
}
test('rejection resubmit failure also restores version, rejection reason and previous note', () => {
  const h = host(), id = request(h); status(h, id, 'submit'); status(h, id, 'reject', { rejected_reason: 'fixture revision' });
  fail(h, 'request_order_lines', 'setValue'); checkRollback(h, () => status(h, id, 'submit'));
});
test('source quantity write failure restores approved quantity, company totals and source rows', () => {
  const h = host(), id = request(h), line = h.rows('request_order_lines')[0];
  append(h, 'request_order_line_sources', { request_order_line_source_id: 'SOURCE-A', request_order_line_id: line.request_order_line_id,
    request_order_id: id, sku: line.sku, company: 'KM', tier_type: 'T1', approved_qty: 40 });
  const col = h.tables.request_order_line_sources.grid[0].indexOf('updated_at') + 1;
  fail(h, 'request_order_line_sources', 'setValue', e => e.col === col);
  checkRollback(h, () => h.c.handleUpdateRequestOrderLineQty_({ lines: [{ request_order_line_id: line.request_order_line_id, approved_qty: 20 }] }));
});
test('landed manual allocation/source append is removed without losing pre-existing allocation', () => {
  const h = host(), id = request(h);
  fail(h, 'request_order_line_sources', 'appendRow', () => true, true);
  checkRollback(h, () => h.c.handleUpdateRequestOrderLineQty_({ lines: [{ new_line: true, request_order_id: id,
    sku: 'SKU-A', company: 'ResUS', request_bucket: 'T1', approved_qty: 10, units_per_carton: 10 }] }));
});
test('partial tier cancellation restores every selected line and header', () => {
  const h = host(), id = request(h, ['T1', 'T2']), lines = h.rows('request_order_lines');
  fail(h, 'request_order_lines', 'setValue', e => e.row === 3);
  checkRollback(h, () => h.c.handleCancelRequestOrderTier_({ request_order_line_ids: lines.map(l => l.request_order_line_id) }));
  assert.equal(h.rows('request_orders')[0].request_status, 'draft');
});
test('edit and tier cancellation cannot interleave inside submission', () => {
  const h = host(), id = request(h), line = h.rows('request_order_lines')[0], col = h.tables.request_orders.grid[0].indexOf('request_status') + 1;
  let edited, cancelled;
  h.tables.request_orders.beforeWrite = e => { if (e.col === col && e.value === 'pending_approval') {
    h.tables.request_orders.beforeWrite = null;
    edited = h.c.handleUpdateRequestOrderLineQty_({ lines: [{ request_order_line_id: line.request_order_line_id, approved_qty: 999 }] });
    cancelled = h.c.handleCancelRequestOrderTier_({ request_order_line_ids: [line.request_order_line_id] });
  } };
  assert.equal(status(h, id, 'submit').success, true); assert.equal(edited.code, 'PO_LOCK_UNAVAILABLE'); assert.equal(cancelled.code, 'PO_LOCK_UNAVAILABLE');
  assert.equal(h.rows('request_order_lines')[0].approved_qty, 40); assert.equal(h.rows('request_order_lines')[0].line_status, 'submitted');
});
for (const quantity of ['', -1, 1.5, 'not-a-number', Infinity, true]) test('invalid approved quantity refuses an entire edit batch: ' + String(quantity), () => {
  const h = host(), id = request(h, ['T1', 'T2']), lines = h.rows('request_order_lines'), before = snapshot(h), writes = h.writes();
  const r = h.c.handleUpdateRequestOrderLineQty_({ lines: [
    { request_order_line_id: lines[0].request_order_line_id, approved_qty: 20 },
    { request_order_line_id: lines[1].request_order_line_id, approved_qty: quantity }
  ] });
  assert.equal(r.code, 'REQUEST_APPROVED_QTY_INVALID'); assert.equal(snapshot(h), before); assert.equal(h.writes(), writes);
});
test('zero lines are excluded from PO groups while requested history stays unchanged', () => {
  const h = host(), id = request(h, ['T1', 'T2', 'T3']), lines = h.rows('request_order_lines');
  const requested = lines.map(l => l.requested_qty);
  assert.equal(h.c.handleUpdateRequestOrderLineQty_({ lines: lines.slice(1).map(l => ({ request_order_line_id: l.request_order_line_id, approved_qty: 0 })) }).success, true);
  assert.equal(status(h, id, 'submit').success, true); assert.equal(status(h, id, 'approve').success, true);
  const r = convert(h, id); assert.equal(r.success, true, JSON.stringify(r)); assert.equal(r.data.po_count, 1);
  assert.equal(h.rows('purchase_order_lines').length, 1); assert.equal(h.rows('purchase_orders')[0].total_qty, 40);
  assert.deepEqual(h.rows('request_order_lines').map(l => l.requested_qty), requested);
  assert(h.rows('request_order_lines').slice(1).every(l => !l.purchase_order_line_id));
});
test('legacy pending/approved all-zero requests cannot approve or convert', () => {
  const h = host(), id = request(h), line = h.rows('request_order_lines')[0];
  h.put('request_order_lines', 'request_order_line_id', line.request_order_line_id, 'approved_qty', 0);
  for (const state of ['pending_approval', 'approved']) {
    h.put('request_orders', 'request_order_id', id, 'request_status', state);
    const before = snapshot(h), writes = h.writes(), r = state === 'approved' ? convert(h, id) : status(h, id, 'approve');
    assert.equal(r.code, 'REQUEST_NO_POSITIVE_LINES'); assert.equal(snapshot(h), before); assert.equal(h.writes(), writes);
  }
});
for (const table of ['purchase_orders', 'purchase_order_lines']) {
  for (const after of [false, true]) {
    for (const occurrence of [1, 2]) test('conversion ' + table + ' append #' + occurrence + ' failure ' + (after ? 'after landing' : 'before landing') + ' fully rolls back and retries', () => {
      const h = host(), id = approved(h, ['T1', 'T2', 'T3']); let seen = 0;
      const undo = fail(h, table, 'appendRow', () => ++seen === occurrence, after);
      checkRollback(h, () => convert(h, id)); undo();
      const r = convert(h, id); assert.equal(r.success, true, JSON.stringify(r)); assert.equal(h.rows('purchase_orders').length, 2);
      assert.equal(h.rows('purchase_order_lines').length, 3); const writes = h.writes();
      assert.equal(convert(h, id).data.reused, true); assert.equal(h.writes(), writes);
    });
  }
}
for (const after of [false, true]) {
  test('conversion backlink failure ' + (after ? 'after landing' : 'before landing') + ' restores prior backlinks', () => {
    const h = host(), id = approved(h, ['T1', 'T2']), col = h.tables.request_order_lines.grid[0].indexOf('purchase_order_line_id') + 1;
    fail(h, 'request_order_lines', 'setValue', e => e.col === col && e.row === 3, after);
    checkRollback(h, () => convert(h, id));
  });
  test('conversion final header status failure ' + (after ? 'after landing' : 'before landing') + ' restores PO and Request together', () => {
    const h = host(), id = approved(h, ['T1', 'T2']), col = h.tables.request_orders.grid[0].indexOf('request_status') + 1;
    fail(h, 'request_orders', 'setValue', e => e.col === col && e.value === 'converted_to_po', after);
    checkRollback(h, () => convert(h, id));
  });
}
test('a throwing rollback delete that actually landed is classified by readback, not the exception alone', () => {
  const h = host(), id = approved(h); fail(h, 'purchase_orders', 'appendRow', () => true, true);
  fail(h, 'purchase_order_lines', 'deleteRow', () => true, true);
  checkRollback(h, () => convert(h, id));
});
test('unverified cleanup is never called compensated; marker blocks Request mutations and PO issue', () => {
  const h = host(), id = approved(h); fail(h, 'purchase_orders', 'appendRow', () => true, true);
  fail(h, 'purchase_orders', 'deleteRow', () => true, false, Infinity);
  const r = convert(h, id); assert.equal(r.compensated, false); assert.equal(r.rollback_verified, false); assert.equal(r.retry_safe, false);
  assert.equal(r.code, 'PROCUREMENT_RECOVERY_REQUIRED'); assert.equal(r.recovery_marker_recorded, true);
  const po = h.rows('purchase_orders')[0]; assert(po);
  const before = snapshot(h), writes = h.writes();
  for (const run of [() => convert(h, id), () => status(h, id, 'done'),
    () => h.c.handleUpdateRequestOrderLineQty_({ lines: [{ request_order_line_id: h.rows('request_order_lines')[0].request_order_line_id, approved_qty: 5 }] }),
    () => h.c.handleCancelRequestOrderTier_({ request_order_line_ids: [h.rows('request_order_lines')[0].request_order_line_id] }),
    () => h.c.handleUpdatePurchaseOrderStatus_({ purchase_order_id: po.purchase_order_id, transition: 'issue' })]) assert.equal(run().code, 'PROCUREMENT_RECOVERY_REQUIRED');
  assert.equal(snapshot(h), before); assert.equal(h.writes(), writes);
});
test('even if a recovery marker cannot be saved, a header-only partial result cannot be reused', () => {
  const h = host(), id = approved(h); fail(h, 'purchase_orders', 'appendRow', () => true, true);
  fail(h, 'purchase_orders', 'deleteRow', () => true, false, Infinity);
  const note = h.tables.request_orders.grid[0].indexOf('note') + 1;
  fail(h, 'request_orders', 'setValue', e => e.col === note, false, Infinity);
  const r = convert(h, id); assert.equal(r.recovery_marker_recorded, false); assert.equal(r.compensated, false);
  const before = snapshot(h); assert.equal(convert(h, id).error, 'PO_CONVERSION_STATE_INCONSISTENT'); assert.equal(snapshot(h), before);
});
test('compensation preserves unrelated rows including an independently changed note', () => {
  const h = host(), id = approved(h), other = request(h), original = h.tables.purchase_orders.appendRow;
  h.tables.purchase_orders.appendRow = row => { h.put('request_orders', 'request_order_id', other, 'note', 'independent change'); original(row); throw Error('SYNTHETIC_APPEND_AFTER_OTHER_EDIT'); };
  const r = convert(h, id); assert.equal(r.compensated, true, JSON.stringify(r));
  assert.equal(h.rows('request_orders').find(r => r.request_order_id === other).note, 'independent change');
  assert.equal(h.rows('purchase_orders').length, 0); assert.equal(h.rows('purchase_order_lines').length, 0);
});
test('missing schema and duplicate affected IDs refuse before any business write', () => {
  for (const broken of ['missing_table', 'duplicate_line']) {
    const h = host(), id = request(h), line = h.rows('request_order_lines')[0];
    if (broken === 'missing_table') delete h.tables.purchase_order_lines;
    else append(h, 'request_order_lines', line);
    const writes = h.writes(), r = broken === 'missing_table' ? convert(h, id) : status(h, id, 'submit');
    assert.equal(r.code, 'REQUEST_MUTATION_PRECHECK_FAILED'); assert.equal(h.writes(), writes);
  }
});
test('a dangling pre-existing backlink is surfaced, not overwritten by a fresh conversion', () => {
  const h = host(), id = approved(h), line = h.rows('request_order_lines')[0];
  h.put('request_order_lines', 'request_order_line_id', line.request_order_line_id, 'purchase_order_line_id', 'DANGLING');
  const before = snapshot(h); assert.equal(convert(h, id).error, 'PO_CONVERSION_STATE_INCONSISTENT'); assert.equal(snapshot(h), before);
});
test('failure while repairing a legacy missing group preserves the already-created PO and backlinks', () => {
  const h = host(), id = approved(h, ['T1', 'T2']); assert.equal(convert(h, id).success, true);
  const second = h.rows('purchase_orders').find(p => p.request_bucket === 'T2_T3');
  for (const name of ['purchase_order_lines', 'purchase_orders']) {
    const sh = h.tables[name], col = sh.grid[0].indexOf('purchase_order_id');
    for (let i = sh.grid.length - 1; i > 0; i--) if (sh.grid[i][col] === second.purchase_order_id) sh.deleteRow(i + 1);
  }
  const secondLine = h.rows('request_order_lines').find(l => l.request_bucket === 'T2');
  h.put('request_order_lines', 'request_order_line_id', secondLine.request_order_line_id, 'purchase_order_line_id', '');
  h.put('request_orders', 'request_order_id', id, 'request_status', 'approved');
  const undo = fail(h, 'purchase_orders', 'appendRow', () => true, true);
  checkRollback(h, () => convert(h, id)); undo();
  const original = JSON.stringify(h.rows('purchase_orders')[0]);
  const r = convert(h, id); assert.equal(r.success, true, JSON.stringify(r)); assert.equal(r.data.recovered, true);
  assert.equal(JSON.stringify(h.rows('purchase_orders')[0]), original); assert.equal(h.rows('purchase_orders').length, 2);
});
test('rollback restores a formula rather than replacing it with its evaluated value', () => {
  const h = host(), id = request(h); status(h, id, 'submit');
  const sh = h.tables.request_orders, col = sh.grid[0].indexOf('note') + 1, formula = '=CONCAT("fixture"," note")';
  h.put('request_orders', 'request_order_id', id, 'note', 'fixture note');
  let currentFormula = formula;
  const getData = sh.getDataRange, getRange = sh.getRange;
  sh.getDataRange = () => ({ ...getData(), getFormulas: () => sh.grid.map((r, i) => r.map((v, c) => i === 1 && c === col - 1 ? currentFormula : '')) });
  sh.getRange = (...args) => { const r = getRange(...args), write = r.setValue; return { ...r, setValue(value) {
    if (args[0] === 2 && args[1] === col) { currentFormula = String(value).startsWith('=') ? value : ''; return write(currentFormula ? 'fixture note' : value); }
    return write(value);
  } }; };
  fail(h, 'request_order_lines', 'setValue');
  checkRollback(h, () => status(h, id, 'reject', { rejected_reason: 'fixture rejection' }));
  assert.equal(currentFormula, formula);
});
test('missing line status schema cannot trigger automatic header creation on reject', () => {
  const h = host(), id = request(h); status(h, id, 'submit');
  const sh = h.tables.request_order_lines, col = sh.grid[0].indexOf('line_status'); sh.grid.forEach(r => r.splice(col, 1));
  const before = snapshot(h), writes = h.writes(), r = status(h, id, 'reject', { rejected_reason: 'fixture rejection' });
  assert.equal(r.code, 'REQUEST_MUTATION_PRECHECK_FAILED'); assert.equal(snapshot(h), before); assert.equal(h.writes(), writes);
});

test('PO header edit persists Factory PO No and Supplier Expected Ready; quantities and status stay fixed', () => {
  const h=host(),id=approved(h);convert(h,id);const po=h.rows('purchase_orders')[0];
  const lines=JSON.stringify(h.tables.purchase_order_lines.grid),beforeStatus=po.order_status;
  const r=h.c.handleUpdatePurchaseOrderHeader_({purchase_order_id:po.purchase_order_id,po_no:'RCKM261201',
    supplier_expected_ready_date:'2027-01-05',inspection_date:'2027-01-04',payment_status:'partial',deposit_amount:'12.50',note:'Factory update'});
  assert.equal(r.success,true,JSON.stringify(r));
  const saved=h.rows('purchase_orders')[0];
  assert.equal(saved.po_no,'RCKM261201');assert.equal(saved.supplier_expected_ready_date,'2027-01-05');
  assert.equal(saved.deposit_amount,12.5);assert.equal(saved.note,'Factory update');assert.equal(saved.order_status,beforeStatus);
  assert.equal(JSON.stringify(h.tables.purchase_order_lines.grid),lines);
  assert(r.data.updated_fields.includes('po_no'));assert(r.data.updated_fields.includes('supplier_expected_ready_date'));
});
for(const field of [{po_no:'=1+1'},{supplier_expected_ready_date:'2027-02-30'},{deposit_amount:-1},{unsupported_field:'x'}])
test('invalid PO header patch is refused before any write '+JSON.stringify(field),()=>{
  const h=host(),id=approved(h);convert(h,id);const po=h.rows('purchase_orders')[0],before=snapshot(h),writes=h.writes();
  const r=h.c.handleUpdatePurchaseOrderHeader_({purchase_order_id:po.purchase_order_id,inspection_date:'2027-01-04',...field});
  assert.equal(r.success,false);assert.equal(r.zero_write,true);assert.equal(h.writes(),writes);assert.equal(snapshot(h),before);
});
for(const after of [false,true])test('PO header write fault '+(after?'after':'before')+' landing restores the whole edit',()=>{
  const h=host(),id=approved(h);convert(h,id);const po=h.rows('purchase_orders')[0],before=snapshot(h);
  const col=h.tables.purchase_orders.grid[0].indexOf('po_no')+1;
  fail(h,'purchase_orders','setValue',e=>e.col===col,after);
  const r=h.c.handleUpdatePurchaseOrderHeader_({purchase_order_id:po.purchase_order_id,inspection_date:'2027-01-04',po_no:'NEW-NUMBER'});
  assert.equal(r.success,false);assert.equal(r.rollback_verified,true,JSON.stringify(r));assert.equal(snapshot(h),before);
});
test('PO order date comes from Request submission, not next-day conversion or Send PO',()=>{
  const h=host(),id=request(h);
  h.c.procurementTimestamp_=()=> '2026-12-09 23:59:59';status(h,id,'submit');status(h,id,'approve');
  h.c.procurementTimestamp_=()=> '2026-12-10 12:00:00';h.c.procurementToday_=()=> '2026-12-10';
  convert(h,id);const po=h.rows('purchase_orders')[0];assert.equal(po.order_date,'2026-12-09');
  let candidate;
  h.c.pcPoPrepareForIssue_=(_ss,_id,_actor,date)=>{candidate=date;return {ok:false,reason:'OFFLINE_DOCUMENT_STOP'};};
  h.c.handleUpdatePurchaseOrderStatus_({purchase_order_id:po.purchase_order_id,transition:'issue'});
  assert.equal(candidate,'2026-12-09');assert.equal(h.rows('purchase_orders')[0].order_date,'2026-12-09');
  assert.equal(h.c.poRequestSubmissionDate_('2026-12-09T18:00:00Z'),'2026-12-10');
  assert.equal(h.c.poRequestSubmissionDate_('not-a-date'),'');
});
test('owner Order Date repair previews zero-write, fills only known blank dates, and is idempotent',()=>{
  const h=host(),id=approved(h);convert(h,id);const po=h.rows('purchase_orders')[0],sh=h.tables.purchase_orders;
  const at=sh.grid[0].indexOf('order_date');sh.grid[1][at]='';
  vm.runInContext(read(gs+'95_po_main_install.gs'),h.c);h.c.poMainSchemaPlan_=()=>({ss:h.ss});
  const count=h.writes(),preview=h.c.kmPoOrderDatesPreview20261210();
  assert.equal(preview.candidates.length,1);assert.equal(h.writes(),count);
  assert.equal(h.c.kmPoOrderDatesApply20261210().results[0].success,true);
  const date=h.rows('purchase_orders')[0].order_date;assert.match(date,/^\d{4}-\d{2}-\d{2}$/);
  const writes=h.writes();assert.equal(h.c.kmPoOrderDatesApply20261210().results.length,0);assert.equal(h.writes(),writes);
});
