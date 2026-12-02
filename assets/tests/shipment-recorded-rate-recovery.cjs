'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { parts } = require('./helpers/write-command-flight-world.cjs');
const c = vm.createContext({});
vm.runInContext(parts(fs.readFileSync('assets/js/pages/shipping-history.js', 'utf8'), ['_shCostPendingMessage_']), c);
const message = state => c._shCostPendingMessage_({
    current: { state, rate_card_id: 'RC-FIXTURE', cost_pending_reason: 'RATE_CARD_ALREADY_RECORDED' },
    service: { carrier_id: 'CAR-FIXTURE', carrier_state: 'ASSIGNED' }
});

for (const state of ['NONE', 'UNREADABLE']) test(state + ': recorded quote without a selection receipt gives an actionable recovery', () => {
    assert.match(message(state), /selection receipt/i);
    assert.match(message(state), /Transport rate card > Edit/);
    assert.match(message(state), /Use this rate card/);
    assert.match(message(state), /RATE_CARD_ALREADY_RECORDED/);
    assert.doesNotMatch(message(state), /confirmation can continue/);
});
test('an interrupted selection requires checking its outcome before choosing again', () => {
    assert.match(message('PENDING'), /incomplete.*check.*outcome/i);
    assert.doesNotMatch(message('PENDING'), /Use this rate card/);
});
test('a healthy quote remains ready and stale prices keep their distinct warning', () => {
    assert.equal(message('COMPLETE'), '');
    assert.match(message('STALE'), /no longer matches/);
    assert.doesNotMatch(message('STALE'), /selection receipt/);
});

test('real options refuse an inherited ID and cost until explicit selection issues a verified receipt', () => {
    const { createEuWorld } = require('./helpers/shipment-import-eu-world.cjs');
    const world = new Function('createEuWorld', 'vm', 'fs', parts(fs.readFileSync('assets/tests/shipment-no-rate-policy.cjs', 'utf8'), ['world']) + ';return world;')(createEuWorld, vm, fs);
    const h = world('no_battery'), server = h.c;
    // The public pricing mirror omits the tax helpers; this fixture only permits included duty.
    server.shippingTaxDay_ = (_ss, day) => day;
    server.shippingTaxQuote_ = (_ss, _lines, treatment, _country, _day, options) => ({
        known: treatment === 'included_in_rate', amount: treatment === 'included_in_rate' ? 0 : '', currency: options.freightCurrency
    });
    server.shippingTaxNumber_ = value => value === '' || value == null ? null : Number(value);
    server.shippingQuoteComplete_ = quote => !!quote.rateCardId && quote.estimatedFreightCost !== '' && quote.estimatedDuty !== '' && quote.estimatedTotalCost !== '';
    const card = { rate_card_id: 'RC-FIXTURE', carrier_id: 'CAR', origin_country: 'CN', destination_country: 'UK',
        shipping_method: 'truck', last_mile_delivery: 'parcel', shipping_method_label: 'Fixture Parcel',
        charge_type: 'weight', charge_unit: 'kg', unit_rate: 2, currency: 'USD', import_duty_treatment: 'included_in_rate',
        battery_type: 'no_battery', effective_from: '2026-01-01', status: 'active' };
    h.sheet('carrier_rate_cards', server.CARRIER_RATE_CARDS_HEADERS_, [card]);
    const ship = h.rows('shipments')[0];
    Object.assign(ship, { rate_card_id: card.rate_card_id, rate_card_version: '', shipment_total_gross_weight: 50,
        shipment_total_cbm: 0.2, shipment_total_cartons: 1, estimated_total_cost: 100,
        import_duty_treatment: 'included_in_rate', etd: '2026-11-28', eta: '2026-12-30' });
    h.sheet('shipments', [...new Set([...h.tables.shipments.grid[0], ...Object.keys(ship)])], [ship]);
    const before = h.writes(), options = h.options();
    assert.equal(options.current.state, 'NONE');
    assert.equal(options.current.chosen, false);
    assert.equal(options.current.cost_pending_reason, 'RATE_CARD_ALREADY_RECORDED');
    assert.equal(h.writes(), before);
    assert.match(c._shCostPendingMessage_(options), /Transport rate card > Edit/);
    const selected = server.handleShipmentSelectRateCard_({ shipment_id: 'S', rate_card_id: card.rate_card_id,
        rate_card_version: server.shipRateCardVersion_(card), expected_current_rate_card_id: card.rate_card_id });
    const result = selected.getContent ? JSON.parse(selected.getContent()) : selected;
    assert.equal(result.success, true, JSON.stringify(result));
    assert.equal(result.verified, true);
    const saved = h.rows('shipments')[0];
    assert.match(saved.rate_card_version, /^rcv1:[0-9a-f]{24}\|sel1:[0-9a-f]{24}$/);
    for (const field of ['status', 'shipment_total_qty', 'etd', 'eta', 'rate_card_id', 'estimated_total_cost']) assert.equal(saved[field], ship[field], field);
    assert.equal(h.options().current.state, 'COMPLETE');
    assert.equal(h.options().current.chosen, true);
    assert.equal(c._shCostPendingMessage_(h.options()), '');
});
