'use strict';
const fs = require('node:fs'), path = require('node:path'), Module = require('node:module');
const assert = require('node:assert/strict'), { test } = require('node:test');
const root = path.resolve(__dirname, '../..');
const read = file => fs.readFileSync(path.join(root, 'assets/specs/active/apps-script', file + '.gs'), 'utf8');
const fixture = path.join(__dirname, 'daily-warehouse-workspace.test.cjs'), source = fs.readFileSync(fixture, 'utf8'), m = new Module(fixture, module);
m.filename = fixture; m.paths = module.paths;
m._compile(source.slice(0, source.indexOf('\nconst w = world()')) + '\nmodule.exports = { world, table };', fixture);
const { world, table } = m.exports;
const H = new Function(read('90_generated_supply_planning_bundle') + '\n' + read('42_api_v1_recommendation_workspace') + '\n' + read('43_api_v1_gap_materialization') + `
return { handle: handleRecommendationWorkspaceGet_, invMap: gapInvMapFromLines_, opMap: gapOpMapFromLines_,
 invSlice: gapProcessScopeSlice_, opSlice: gapProcessOrderPlanningScopeSlice_,
 invHeaders: INV_GAP_HEADERS_, opHeaders: OP_GAP_HEADERS_.concat(OP_GAP_MERGED_PRODUCTION_COLS_),
 invRead: handleGetInventoryReplenishmentGap_, opRead: handleGetOrderPlanningGap_,
 warehouseEligible: recoWsWarehouseConditionEligible_ };`)();
const scope = { company: 'KM', country: 'US', marketplace: 'Shopify' };
const objects = t => t.rows.map(r => Object.fromEntries(t.headers.map((k, i) => [k, r[i]])));
function likeWorld(mixed = false) {
 const w = world();
 w.snapshots.marketplaceSkus = table(objects(w.snapshots.marketplaceSkus).flatMap(r => [
  ...(mixed ? [{ ...r, inventory_condition: 'NEW' }] : []),
  { ...r, inventory_condition: 'LIKE_NEW', site_sku: 'SYNTHETIC-USED' }
 ]));
 return w;
}
function workspace(w, requestedScope = scope) {
 return H.handle({ payload: { scope: requestedScope, pagination: { page: 1, size: 100 } } }, {
  now: () => 0, nextSeq: () => 1, openTarget: () => ({ getSheetByName: () => null }),
  configMonth: () => '2026-11', configDate: () => '2026-11-24',
  inventoryContextForScope: () => ({ calculationDate: '2026-11-24', calculationMonth: '2026-11', planningCycle: 'RECO-2026-11', timezone: 'America/Los_Angeles' }),
  readCanonicalSnapshots: () => ({ snapshots: w.snapshots })
 });
}
function storedSheet(headers) {
 const rows = [headers.map(k => ({ ...scope, sku: 'SKU', calculation_status: 'READY', d90_suggested_qty: 999,
  t1_suggested_qty: 999, t1_demand_qty: 999, production_basis: 'MERGED_BATCH_V1', operator_note: 'KEEP' }[k] ?? ''))];
 return { rows, getLastColumn: () => headers.length, getLastRow: () => rows.length + 1,
  getRange: (r, c = 1, nr = 1, nc = headers.length) => ({ getValues: () => r === 1 ? [headers.slice(c - 1, c - 1 + nc)] : rows.slice(r - 2, r - 2 + nr).map(row => row.slice(c - 1, c - 1 + nc)),
   setValues: values => values.forEach((row, i) => { rows[r - 2 + i] ||= []; row.forEach((v, j) => { rows[r - 2 + i][c - 1 + j] = v; }); }) }),
  appendRow: row => rows.push(row.slice()) };
}
test('all-Like New scope is successful SKIPPED, not MISSING_SKU_MAPPING; sources stay unchanged', () => {
 const w = likeWorld(), before = JSON.stringify(w.snapshots), e = workspace(w);
 assert.equal(e.success, true, JSON.stringify(e)); assert.equal(e.data.lines.length, 1);
 const l = e.data.lines[0]; assert.equal(l.skipped, true); assert.equal(l.blockedReason, 'LIKE_NEW_NOT_PLANNED');
 assert.equal(l.horizons, undefined); assert.equal(l.monthlyProjection, undefined);
 assert.equal(JSON.stringify(w.snapshots), before);
});
test('same master SKU: default New result is unchanged and explicit Like New cannot borrow it', () => {
 const w = likeWorld(true), e = workspace(w), baseline = workspace(world());
 assert.equal(e.success, true); assert.equal(e.data.lines.length, 1);
 assert.deepEqual(e.data.lines[0].horizons, baseline.data.lines[0].horizons);
 assert.equal(e.data.lines[0].skipped, undefined);
 assert.equal(workspace(w, { ...scope, inventoryCondition: 'LIKE_NEW' }).data.lines[0].skipped, true);
});
test('different Like New-only SKU remains in mixed scope as a skipped tombstone', () => {
 const w = world(), listings = objects(w.snapshots.marketplaceSkus);
 w.snapshots.marketplaceSkus = table(listings.concat({ ...listings[0], sku: 'SYNTHETIC-OTHER', inventory_condition: 'LIKE_NEW' }));
 const e = workspace(w); assert.equal(e.success, true);
 assert.equal(e.data.lines.length, 2); assert.equal(e.data.lines.find(l => l.sku === 'SYNTHETIC-OTHER').skipped, true);
 assert.equal(e.data.lines.find(l => l.sku === 'SKU').blocked, false);
});
test('genuinely missing mapping still fails; it is not hidden by the exclusion', () => {
 const e = workspace(likeWorld(), { ...scope, sku: 'SYNTHETIC-MISSING' });
 assert.equal(e.success, false); assert.equal(e.errors[0].code, 'MISSING_SKU_MAPPING');
});
test('Inventory bulk clears old positive quantities and counts skipped rather than blocked or failed', () => {
 const e = workspace(likeWorld()), sh = storedSheet(H.invHeaders);
 const acc = H.invSlice([scope], { now: () => new Date('2026-11-24T00:00:00Z'), openTarget: () => ({}), tz: () => 'Asia/Taipei', workspaceGet: () => e },
  sh, { product: 'INVENTORY', map: H.invMap }, 'SYNTHETIC-GAP');
 assert.deepEqual([acc.ready, acc.blocked, acc.skipped, acc.errors], [0, 0, 1, 0]);
 const row = Object.fromEntries(H.invHeaders.map((k, i) => [k, sh.rows[0][i]]));
 assert.equal(row.calculation_status, 'SKIPPED'); assert.equal(row.d90_suggested_qty, ''); assert.match(row.note, /^LIKE_NEW_NOT_PLANNED/);
});
test('Order bulk skips Like New without harvesting supply and clears the old production ledger', () => {
 const e = workspace(likeWorld()), sh = storedSheet(H.opHeaders.concat('operator_note'));
 const acc = H.opSlice([scope], { now: () => new Date('2026-11-24T00:00:00Z'), tz: () => 'Asia/Taipei', workspaceGet: () => e }, {}, sh,
  { factoryPoolsBySku: {}, overseasPoolsByKey: {}, priorityByMkt: {}, poolIssues: [{ sku: 'SKU', code: 'FACTORY_RESERVED_STOCK_INVALID', warehouseId: 'SYNTHETIC-WH' }] }, H.opMap, undefined, 'SYNTHETIC-GAP');
 assert.deepEqual([acc.ready, acc.blocked, acc.skipped, acc.errors, acc.receiversConsidered], [0, 0, 1, 0, 0]);
 const row = Object.fromEntries(H.opHeaders.map((k, i) => [k, sh.rows[0][i]]));
 assert.equal(row.calculation_status, 'SKIPPED'); assert.equal(row.t1_suggested_qty, ''); assert.equal(row.t1_demand_qty, ''); assert.equal(row.production_basis, '');
 assert.equal(sh.rows[0][H.opHeaders.length], 'KEEP');
});
test('explicit Like New gap reads refuse New rows before opening the DB', () => {
 for (const read of [H.invRead, H.opRead]) {
  const e = read({ payload: { scope: { ...scope, inventoryCondition: 'LIKE_NEW' } } }, { openTarget: () => { throw Error('DB must not open'); } });
  assert.equal(e.success, false); assert.equal(e.errors[0].code, 'LIKE_NEW_NOT_PLANNED');
 }
});
test('stock purpose isolation survives independently of planning', () => {
 const general = { warehouse_purpose: 'GENERAL', is_replenishment_enabled: true }, refurb = { warehouse_purpose: 'REFURBISH', is_replenishment_enabled: true };
 assert.equal(H.warehouseEligible(general, 'NEW'), true); assert.equal(H.warehouseEligible(refurb, 'NEW'), false);
 assert.equal(H.warehouseEligible(refurb, 'LIKE_NEW'), true); assert.equal(H.warehouseEligible(general, 'LIKE_NEW'), false);
});
