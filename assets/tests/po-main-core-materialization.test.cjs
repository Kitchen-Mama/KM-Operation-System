'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { plain, loadBundle, loadGs } = require('./po-main-core-helpers.cjs');
const scope = { company: 'KM', country: 'US', marketplace: 'SHOPIFY' };
function world() {
    const ctx = loadBundle();
    for (const name of ['42_api_v1_recommendation_workspace', '43_api_v1_gap_materialization',
        '46_api_v1_gap_materialization_job', '47_api_v1_recommendation_generation']) loadGs(ctx, name);
    return ctx;
}
function mapped(ctx) {
    const monthlyProjection = ctx.recoWsBuildMonthlyProjection_(['2027-01', '2027-02', '2027-03', '2027-04'], 0,
        { '2027-01': 10, '2027-02': 10, '2027-03': 10, '2027-04': 0 }, [], 40, null);
    const row = ctx.gapOpMapFromLines_([{ monthlyProjection }], scope, 'TEST-SKU', '2026-12');
    row.calculated_at = row.updated_at = '2026-12-09 12:00:00';
    return row;
}
function sheet(headers) {
    const rows = [Array.from(headers)];
    const state = { writes: 0, rows };
    state.getLastColumn = () => rows[0].length;
    state.getLastRow = () => rows.length;
    state.getDataRange = () => ({ getValues: () => rows.map(row => row.slice()) });
    state.getRange = (r, c, nr = 1, nc = 1) => ({
        getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => rows[r - 1 + i]?.[c - 1 + j] ?? '')),
        setValues(values) { state.writes++; values.forEach((row, i) => row.forEach((value, j) => { (rows[r - 1 + i] ||= [])[c - 1 + j] = value; })); }
    });
    state.appendRow = row => { state.writes++; rows.push(row.slice()); };
    return state;
}
function fullSheet(ctx) { return sheet([...ctx.OP_GAP_HEADERS_, ...ctx.OP_GAP_MERGED_PRODUCTION_COLS_]); }

test('43 actual mapper preserves 42 merged ledger and KMREC validates batch total 40', () => {
    const ctx = world(), row = mapped(ctx), ledger = ctx.KMREC.readProductionLedger(row);
    assert.match(ctx.GAP_MAT_BUILD_VERSION_, /PO-MAIN-20261209$/);
    assert.equal(row.calculation_status, 'READY');
    assert.equal(row.production_basis, 'MERGED_BATCH_V1');
    assert.match(row.note, /PRODUCTION_BASIS: MERGED_BATCH_V1/);
    assert.equal(ledger.ok, true);
    assert.equal(ledger.totalBatchT1T3, 40);
    assert.deepEqual(plain(ledger.tiers.map(t => t.carryOutQty)), [30, 20, 10, 10]);
});

test('43 real upsert/readback returns all ledger columns and new readiness payload', () => {
    const ctx = world(), sh = fullSheet(ctx), row = mapped(ctx);
    assert.equal(ctx.gapUpsertByKey_(sh, row), 'insert');
    const ss = { getSheetByName: () => sh };
    ctx.prodRequireSheet_ = () => sh;
    ctx.gapJobDefaultEnv_ = () => ({ props: { get: () => null } });
    const response = ctx.handleGetOrderPlanningGap_({ payload: { scope } }, { openTarget: () => ss });
    assert.equal(response.success, true);
    assert.equal(response.data.gap_readiness.contract, 'GAP_READINESS_V1');
    assert.equal(ctx.KMREC.readProductionLedger(response.data.rows[0]).ok, true);
    assert.equal(ctx.KMREC.generateOrderPlanningRecommendation(response.data.rows[0], { unitsPerCarton: 40 }).totalRecommendedQty, 40);
    assert.equal(sh.writes, 1, 'Readback itself cannot write');
});

for (const kind of ['legacy', 'partial', 'duplicate', 'missing-required']) test('43 schema preflight: ' + kind + ' refuses before any write', () => {
    const ctx = world();
    let headers = [...ctx.OP_GAP_HEADERS_, ...ctx.OP_GAP_MERGED_PRODUCTION_COLS_];
    if (kind === 'legacy') headers = [...ctx.OP_GAP_HEADERS_];
    if (kind === 'partial') headers.pop();
    if (kind === 'duplicate') headers.push('production_basis');
    if (kind === 'missing-required') headers = headers.filter(h => h !== 'sku');
    const sh = sheet(headers);
    assert.equal(ctx.gapOpMergedSchemaPreflight_(headers).ok, false);
    assert.throws(() => ctx.gapUpsertByKey_(sh, mapped(ctx)), /ORDER_PLANNING_GAP_SCHEMA_/);
    assert.equal(sh.writes, 0);
    assert.equal(sh.getLastRow(), 1);
});

test('43 BLOCKED update clears old READY ledger rather than retaining stale optional columns', () => {
    const ctx = world(), sh = fullSheet(ctx);
    ctx.gapUpsertByKey_(sh, mapped(ctx));
    const blocked = ctx.gapOpMapFromLines_([{ blocked: true, blockedReason: 'TEST_BLOCKED' }], scope, 'TEST-SKU', '2026-12');
    assert.equal(ctx.gapUpsertByKey_(sh, blocked), 'update');
    const row = ctx.gapReadObjects_({ getSheetByName: () => sh }, 'order_planning_gap')[0];
    assert.equal(row.calculation_status, 'BLOCKED');
    for (const field of ctx.OP_GAP_MERGED_PRODUCTION_COLS_) assert.equal(row[field], '', field);
});

test('43 rollback/old-writer basis fence is read-only and rejects an unmarked stale ledger', () => {
    const ctx = world(), sh = fullSheet(ctx), row = mapped(ctx);
    row.note = 'Old writer rewrote this row';
    ctx.gapUpsertByKey_(sh, row);
    const before = JSON.stringify(sh.rows), writes = sh.writes;
    const read = ctx.gapReadObjects_({ getSheetByName: () => sh }, 'order_planning_gap')[0];
    assert.equal(read.production_basis, '');
    assert.equal(ctx.KMREC.readProductionLedger(read).ok, false);
    assert.equal(JSON.stringify(sh.rows), before);
    assert.equal(sh.writes, writes);
});

for (const [axis, value, expected] of [['s', 'old-state', 'FACTORY_XCO_STATE_VERSION_UNSUPPORTED'],
    ['v', 'old-allocator', 'FACTORY_XCO_ALLOCATOR_VERSION_UNSUPPORTED'],
    ['pv', 'old-policy', 'FACTORY_XCO_POLICY_VERSION_UNSUPPORTED']]) test('43 XCO persisted compatibility rejects ' + axis, () => {
    const ctx = world(), state = ctx.gapOpXcoNewState_();
    assert.equal(ctx.gapOpXcoCompat_(state), null);
    state[axis] = value;
    assert.equal(ctx.gapOpXcoCompat_(state).code, expected);
});

test('43 prepass retains source-grain/version/input evidence for 46 chunked persistence', () => {
    const ctx = world();
    const result = { contendedSkus: { SKU: 1 }, partition: { receiver: 10 }, partitionBySource: { receiver: { CN: 10 } },
        blockedSkus: {}, reallocation: { receiver: { i: 10, n: 0, o: 0 } }, xco: ctx.gapOpXcoNewState_(),
        xcoLedgerBySku: { SKU: { sourceLedger: [], transfers: [], totals: { finalQty: 10 } } }, contendedSkuCount: 1, contendedReceiverCount: 1, issues: [] };
    // Only acquisition/first-allocation fixtures are injected; the actual prepass
    // serialization and actual 46 chunk writer/reader run unchanged.
    ctx.gapOpFindFactoryContentionCandidates_ = () => ({ candidateScopeCount: 2, candidateSkuCount: 1, candidateScopes: [scope], candidateSkus: { SKU: 1 } });
    ctx.gapOpHarvestReceivers_ = () => ({ receivers: [{ company: 'KM', sku: 'SKU' }], calculationDate: '2026-12-09' });
    ctx.gapOpComputeFactoryContention_ = () => result;
    const pre = ctx.gapOpRunFactoryContentionPrepass_({}, {}, {});
    const properties = new Map();
    const env = { props: { set: (key, value) => properties.set(key, value), get: key => properties.get(key) } };
    const meta = ctx.gapJobPartitionWrite_(env, 'ORDER_PLANNING', pre.contention, 'test-run');
    const restored = ctx.gapJobPartitionRead_(env, 'ORDER_PLANNING', { factoryContentionMeta: meta });
    assert.deepEqual(plain(restored), plain(pre.contention));
    assert.deepEqual(plain(restored.partitionBySource), { receiver: { CN: 10 } });
    assert.equal(restored.xco.s, ctx.GAP_OP_XCO_STATE_SCHEMA_);
});

test('43 cross-company final pass executes real KMXCO and retains per-source conservation', () => {
    const ctx = world();
    const receivers = ['KM', 'ResUS'].map(company => ({ company, country: 'US', marketplace: 'SHOPIFY', sku: 'SKU', demandQty: 40,
        requiredByDate: '2027-01-01', allocationPriority: 1, tierNeed: { T1: 10, T2: 10, T3: 10, T4: 0 },
        key: ctx.gapReceiverKey_(company, 'US', 'SHOPIFY', 'SKU') }));
    const pools = { factoryPoolsBySku: { SKU: [{ poolKey: 'CN::SKU', poolType: 'FACTORY', warehouseId: 'CN', sourceCountry: 'CN',
        effectiveSupplyQty: 80, availableDate: '2026-12-09' }] }, overseasPoolsBySku: {}, eligibleFactoryWarehouseIds: ['CN'] };
    const result = ctx.gapOpComputeFactoryContention_(receivers, pools, { calculationDate: '2026-12-09' });
    assert.deepEqual(plain(result.issues), []);
    assert.equal(result.xco.v, ctx.KMXCO.VERSION);
    assert.equal(result.xcoLedgerBySku.SKU.sourceLedger.length, 2);
    assert.equal(result.xcoLedgerBySku.SKU.totals.finalQty, 80);
    assert.equal(Object.values(result.partition).reduce((a, b) => a + b, 0), 80);
});

test('43 run invalidation rewrites only prior scopes; 46 folds counts and carries refusal', () => {
    const ctx = world(), sh = fullSheet(ctx), row = mapped(ctx);
    ctx.gapUpsertByKey_(sh, row);
    const rewrite = ctx.gapOpXcoInvalidateWritten_(sh, [scope], { 'TEST-SKU': 'SOURCE_CHANGED' }, ctx.gapOpMapFromLines_,
        '2026-12-09 12:01:00', '2026-12-09', 'test-run', { tz: () => 'Asia/Taipei' });
    assert.equal(rewrite.rows, 1);
    const state = { readyCount: 1, errorCount: 0, blockedCount: 0 };
    ctx.gapJobFoldXcoInvalidation_(state, { invalidated: { 'TEST-SKU': 'SOURCE_CHANGED' }, rewrite });
    assert.equal(state.readyCount, 0);
    assert.equal(state.blockedCount, 1);
    assert.equal(state.xcoInvalidated['TEST-SKU'], 'SOURCE_CHANGED');
    const read = ctx.gapReadObjects_({ getSheetByName: () => sh }, 'order_planning_gap')[0];
    assert.equal(read.calculation_status, 'BLOCKED');
    assert.match(read.note, /RUN=test-run/);
    assert.equal(ctx.KMREC.readProductionLedger(read).ok, false);
});
