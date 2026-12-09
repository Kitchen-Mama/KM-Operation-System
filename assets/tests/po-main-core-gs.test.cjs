'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { plain, loadBundle, loadGs } = require('./po-main-core-helpers.cjs');
const wsName = '42_api_v1_recommendation_workspace', jobName = '46_api_v1_gap_materialization_job';
function job() { return loadGs(loadBundle(), jobName); }

for (const [name, value, expected, code] of [
    ['null absent', null, 'ABSENT', 'GAP_JOB_STATE_ABSENT'],
    ['undefined absent', undefined, 'ABSENT', 'GAP_JOB_STATE_ABSENT'],
    ['empty absent', '', 'ABSENT', 'GAP_JOB_STATE_ABSENT'],
    ['completed state', '{"status":"DONE","runId":"r1"}', 'OK', null],
    ['running state is not absence', '{"status":"RUNNING"}', 'OK', null],
    ['malformed JSON', '{', 'CORRUPT', 'GAP_JOB_STATE_MALFORMED_JSON'],
    ['whitespace not absence', ' ', 'CORRUPT', 'GAP_JOB_STATE_MALFORMED_JSON'],
    ['array not state', '[]', 'CORRUPT', 'GAP_JOB_STATE_NOT_OBJECT'],
    ['primitive not state', 'false', 'CORRUPT', 'GAP_JOB_STATE_NOT_OBJECT'],
    ['nontext', 123, 'CORRUPT', 'GAP_JOB_STATE_NOT_TEXT']
]) test('46 checked state: ' + name, () => {
    const ctx = job(), writes = [];
    const result = ctx.gapJobReadStateChecked_({ props: { get: () => value, set: (...args) => writes.push(args), del: (...args) => writes.push(args) } }, 'ORDER_PLANNING');
    assert.equal(result.contract, 'GAP_JOB_STATE_READ_V1');
    assert.equal(result.read, expected);
    assert.equal(result.code, code);
    assert.deepEqual(writes, []);
});

test('46 checked state: missing/throwing services and invalid product fail closed', () => {
    const ctx = job();
    assert.equal(ctx.gapJobReadStateChecked_(null, 'ORDER_PLANNING').read, 'UNREADABLE');
    assert.equal(ctx.gapJobReadStateChecked_({ props: { get() { throw new Error('offline failure'); } } }, 'ORDER_PLANNING').code, 'GAP_JOB_STATE_READ_FAILED');
    assert.equal(ctx.gapJobReadStateChecked_({ props: { get() { throw new Error('must not read'); } } }, 'INVALID').code, 'GAP_JOB_STATE_PRODUCT_INVALID');
});

test('47 readiness calls the real 46 checked-state dependency, never treating failure as NONE', () => {
    const ctx = loadGs(job(), '47_api_v1_recommendation_generation');
    let writes = 0;
    for (const value of ['{', '[]', '{"status":"RUNNING"}']) {
        ctx.gapJobDefaultEnv_ = () => ({ props: { get: () => value, set: () => writes++ } });
        const result = ctx.recGenGapReadyFromState_(ctx.recGenReadGapJobState_('ORDER_PLANNING'));
        assert.equal(result.ready, false);
    }
    ctx.gapJobDefaultEnv_ = () => ({ props: { get: () => null } });
    assert.equal(ctx.recGenGapReadyFromState_(ctx.recGenReadGapJobState_('ORDER_PLANNING')).ready, true);
    assert.equal(writes, 0);
});

test('42 actual monthly projection shares a single carton across periods through real VM bundle', () => {
    const ctx = loadGs(loadBundle(), wsName);
    const result = ctx.recoWsBuildMonthlyProjection_(['2027-01', '2027-02', '2027-03', '2027-04'], 0,
        { '2027-01': 10, '2027-02': 10, '2027-03': 10, '2027-04': 0 }, [], 40, null, null, null, 0, 0,
        { orderDate: '2026-12-09', productionLeadTimeDays: null, transitDays: null });
    assert.ok(result && result.length === 4);
    assert.deepEqual(plain(result.map(row => row.suggestedOrderQty)), [40, 0, 0, 0]);
    assert.deepEqual(plain(result.map(row => row.carryOutQty)), [30, 20, 10, 10]);
    assert.equal(result[0].productionTimingStatus, 'TIMING_UNVERIFIED');
    assert.equal(result[0].productionReadyUseQty, 0);
    assert.equal(ctx.RECO_WS_OVERSEAS_TO_PLATFORM_OPENING_, false);
    assert.equal(ctx.RECO_WS_FACTORY_STOCK_TO_PLATFORM_OPENING_, false);
});

test('42 half-synced merged-production owner fails closed rather than doing local carton math', () => {
    const ctx = loadGs(loadBundle(), wsName);
    delete ctx.KMCALC.planMergedProduction;
    const result = ctx.recoWsBuildMonthlyProjection_(['2027-01', '2027-02', '2027-03', '2027-04'], 0,
        { '2027-01': 10, '2027-02': 10, '2027-03': 10, '2027-04': 0 }, [], 40, null);
    assert.ok(result && result.length === 4);
    assert.deepEqual(plain(result.map(row => row.suggestedOrderQty)), [null, null, null, null]);
});

test('46 partition capacity refusal keeps active and foreign keys intact', () => {
    const ctx = job(), values = new Map([['OTHER_JOB', 'keep'], ['GAP_JOB_ORDER_PLANNING:PART:active:0000', 'active']]);
    let writes = 0;
    const env = { props: { keys: () => [...values.keys()], get: key => values.get(key),
        all: () => Object.fromEntries(values), del: key => values.delete(key), set: (key, value) => { writes++; values.set(key, value); } } };
    ctx.GAP_JOB_PROPS_STORE_BYTES_ = 100;
    assert.throws(() => ctx.gapJobPartitionStore_(env, 'ORDER_PLANNING', { factoryContentionMeta: { generationId: 'active' } }, { payload: 'x'.repeat(100) }, 'next'), /CONTENDED_FACTORY_PARTITION_STORE_CAPACITY/);
    assert.equal(values.get('OTHER_JOB'), 'keep');
    assert.equal(values.get('GAP_JOB_ORDER_PLANNING:PART:active:0000'), 'active');
    assert.equal(writes, 0);
});
