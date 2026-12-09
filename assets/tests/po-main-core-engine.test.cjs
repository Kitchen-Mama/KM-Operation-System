'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { plain, loadBundle, ledger } = require('./po-main-core-helpers.cjs');

for (const [name, needs, upc, batches, carry] of [
    ['one carton across three periods', [10, 10, 10, 0], 40, [40, 0, 0, 0], [30, 20, 10, 10]],
    ['later shortfall only', [35, 10, 1, 0], 40, [40, 40, 0, 0], [5, 35, 34, 34]],
    ['zero remains zero', [0, 0, 0, 0], 40, [0, 0, 0, 0], [0, 0, 0, 0]],
    ['fractional needs conserve carry', [0.1, 0.2, 0.3, 0], 1, [1, 0, 0, 0], [0.9, 0.7, 0.4, 0.4]]
]) test('merged production: ' + name, () => {
    const ctx = loadBundle(), input = { needs, unitsPerCarton: upc }, before = JSON.stringify(input);
    const result = ctx.KMCALC.planMergedProduction(input);
    assert.equal(result.ready, true);
    assert.deepEqual(plain(result.periods.map(p => p.batchQty)), batches);
    assert.deepEqual(plain(result.periods.map(p => p.carryOutQty)), carry);
    assert.equal(JSON.stringify(input), before);
});

for (const value of [null, undefined, '', -1, NaN, Infinity]) test('unknown production need stays unknown: ' + String(value), () => {
    const result = loadBundle().KMCALC.planMergedProduction({ needs: [10, value, 0], unitsPerCarton: 40 });
    assert.equal(result.ready, false);
    assert.equal(result.totalBatchQty, null);
    assert.equal(result.periods[1].batchQty, null);
    assert.equal(result.periods[2].carryOutQty, null);
});

test('merged production randomized conservation and carton boundaries', () => {
    const ctx = loadBundle();
    for (let i = 0; i < 120; i++) {
        const needs = [i % 19, (i * 3) % 23, (i * 7) % 31, i % 11], upc = 1 + i % 40;
        const p = ctx.KMCALC.planMergedProduction({ needs, unitsPerCarton: upc });
        assert.equal(p.totalBatchQty, Math.ceil(needs.reduce((a, b) => a + b, 0) / upc) * upc);
        assert.equal(p.finalCarryQty, p.totalBatchQty - needs.reduce((a, b) => a + b, 0));
        assert.ok(p.finalCarryQty >= 0 && p.finalCarryQty < upc);
    }
});

for (const [name, lead, transit, need, expected] of [
    ['known timely', 2, 3, '2026-12-20', 'ON_TIME'],
    ['unknown lead', null, 3, '2026-12-20', 'TIMING_UNVERIFIED'],
    ['unknown transit', 2, null, '2026-12-20', 'TIMING_UNVERIFIED'],
    ['factory provably late', 20, null, '2026-12-20', 'TIMING_LATE'],
    ['past need', null, null, '2026-12-01', 'TIMING_LATE'],
    ['bad calendar date', 2, 3, '2027-02-30', 'TIMING_UNVERIFIED'],
    ['explicit zero is known', 0, 0, '2026-12-09', 'ON_TIME']
]) test('production timing: ' + name, () => {
    const result = loadBundle().KMCALC.classifyProductionTiming({ orderDate: '2026-12-09', productionLeadTimeDays: lead,
        transitDays: transit, periods: [{ tier: 'T1', needByDate: need, batchQty: 40, useQty: 10 }] });
    assert.equal(result.periods[0].timingStatus, expected);
    assert.equal(result.periods[0].batchQty, 40);
    assert.equal(result.periods[0].readyUseQty, expected === 'ON_TIME' ? 10 : 0);
});

test('validated ledger is the recommendation total; T4 does not become actionable', () => {
    const ctx = loadBundle(), row = ledger(ctx, [10, 10, 10, 100]);
    const parsed = ctx.KMREC.readProductionLedger(row);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.totalBatchT1T3, 40);
    const dto = ctx.KMREC.generateOrderPlanningRecommendation(row, { unitsPerCarton: 40 });
    assert.equal(dto.totalRecommendedQty, 40);
    assert.equal(dto.productionTiming.status, 'TIMING_UNVERIFIED');
    assert.equal(dto.forwardVisibility.t4SuggestedQty, 120);
});

for (const [key, value] of [['production_basis', 'LEGACY'], ['production_units_per_carton', null],
    ['t2_period_use_qty', ''], ['t1_carry_out_qty', 29], ['t2_suggested_qty', -1], ['t3_suggested_qty', 1]]) {
    test('ledger refuses incomplete/inconsistent evidence: ' + key, () => {
        const ctx = loadBundle(), row = { ...ledger(ctx), [key]: value };
        assert.equal(ctx.KMREC.readProductionLedger(row).ok, false);
        assert.equal(ctx.KMREC.generateOrderPlanningRecommendation(row, { unitsPerCarton: 40 }).totalRecommendedQty, null);
    });
}

test('changed carton size requires recalculation, not silent rerounding', () => {
    const ctx = loadBundle(), dto = ctx.KMREC.generateOrderPlanningRecommendation(ledger(ctx), { unitsPerCarton: 60 });
    assert.equal(dto.totalRecommendedQty, null);
    assert.equal(dto.totalUnavailableReason, 'UNITS_PER_CARTON_CHANGED_SINCE_CALCULATION');
});

test('shipment and marketplace incoming retain their distinct canonical vocabularies', () => {
    const ctx = loadBundle();
    assert.equal(ctx.KMDR.classifyIncomingStatus('approved'), 'ACTIVE_INCOMING');
    assert.equal(ctx.KMDR.classifyIncomingStatus('cancelled'), 'KNOWN_NOT_INCOMING');
    assert.equal(ctx.KMDR.classifyIncomingStatus('not-a-state'), 'UNKNOWN_STATUS');
    assert.equal(ctx.KMSF.classifyShipmentStatus('not-a-state'), null);
});

test('daily allocation uses only eligible dated lots and terminates under a VM budget', () => {
    const ctx = loadBundle(), axes = { company: 'KM', country: 'US', sku: 'TEST-SKU' };
    ctx.input = { ...axes, calculationDate: '2026-12-09', lots: [
        { ...axes, id: 'A', warehouseId: 'A', date: '2026-12-09', opening: true, qty: 10 },
        { ...axes, id: 'B', warehouseId: 'B', date: '2026-12-09', opening: true, qty: 10 }
    ], receivers: [
        { ...axes, key: 'flex', priority: 1, warehouseIds: ['A', 'B'], ownedOpeningQty: 0, demand: [{ date: '2026-12-10', qty: 10 }] },
        { ...axes, key: 'restricted', priority: 1, warehouseIds: ['A'], ownedOpeningQty: 0, demand: [{ date: '2026-12-11', qty: 10 }] }
    ] };
    const before = JSON.stringify(ctx.input);
    const result = vm.runInContext('KMDWA.allocate(input)', ctx, { timeout: 2000 });
    assert.equal(result.ready, true);
    assert.equal(result.bySite.flex.allocatedQty, 10);
    assert.equal(result.bySite.restricted.allocatedQty, 10);
    assert.equal(result.reconciliation.reduce((sum, lot) => sum + lot.allocatedQty, 0), 20);
    assert.equal(JSON.stringify(ctx.input), before);
});
