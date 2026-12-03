'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../..');
const RA = require('../js/core/supply-planning-route-authority.js');
const c = vm.createContext({ console, Utilities: { formatDate: d => d.toISOString().slice(0, 10) } });
for (const name of ['11_shipping_plan_handlers.gs', '12_shipment_handlers.gs', '17_carrier_handlers.gs', '22_shipment_dispatch_handlers.gs']) {
  vm.runInContext(fs.readFileSync(path.join(root, 'assets/specs/active/apps-script', name), 'utf8'), c, { filename: name });
}
let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.error('FAIL ' + name + ': ' + e.message); }
}
function book(tables) {
  return { getSheetByName(name) {
    if (!tables[name]) return null;
    const objects = tables[name], headers = [...new Set(objects.flatMap(Object.keys))];
    return { getDataRange: () => ({ getValues: () => [headers, ...objects.map(o => headers.map(k => o[k] ?? ''))] }) };
  } };
}
const base = { rate_card_id: 'R1', carrier_id: 'C1', origin_country: 'CN', destination_country: 'US',
  shipping_method: 'sea', last_mile_delivery: 'truck', status: 'active', charge_type: 'weight', charge_unit: 'kg',
  currency: 'CNY', unit_rate: 18, dim_divisor: 6000, import_duty_treatment: 'included_in_rate' }; // Synthetic rate, not a carrier quotation.
const freight = (rc, m) => c.shippingFreight_(rc, m);
test('weight uses shipment-level maximum of actual and dimensional kg', () => {
  assert.equal(freight(base, { grossWeightKg: 20, cbm: 1 }).freight, 3000);
  assert.equal(freight(base, { grossWeightKg: 200, cbm: 1 }).freight, 3600);
});
test('explicit density and minimum quantity price a volume card', () => {
  const rc = { ...base, charge_type: 'volume', charge_unit: 'cbm', unit_rate: 222,
    pricing_rule: JSON.stringify({ version: 1, density_kg_per_cbm: 500, min_quantity: 0.1 }) };
  assert.equal(freight(rc, { grossWeightKg: 1000, cbm: 1 }).freight, 444);
  assert.equal(freight(rc, { grossWeightKg: 1, cbm: 0.01 }).freight, 22.2);
});
test('rules never parse business notes or turn missing dimensions into zero', () => {
  assert.equal(freight(base, { grossWeightKg: 20, cbm: '' }).freight, '');
  assert.equal(freight({ ...base, pricing_rule: '{bad' }, { grossWeightKg: 20, cbm: 1 }).freight, '');
  assert.equal(freight({ ...base, pricing_rule: '{"version":2}' }, { grossWeightKg: 20, cbm: 1 }).freight, '');
  assert.equal(freight({ ...base, unit_rate: '' }, { grossWeightKg: 20, cbm: 1 }).freight, '');
  assert.equal(freight({ ...base, dim_divisor: '', note: 'density=500' }, { grossWeightKg: 20 }).freight, 360);
});
test('typed ranges distinguish inclusive 100 from strictly above 100', () => {
  const rule = extra => ({ ...base, dim_divisor: '', pricing_rule: JSON.stringify({ version: 1, min_quantity: 30, ...extra }) });
  const small = rule({ max_quantity: 100 }), large = rule({ min_quantity: 100, min_inclusive: false });
  assert.equal(freight(small, { grossWeightKg: 100 }).freight, 1800);
  assert.equal(freight(large, { grossWeightKg: 100 }).freight, '');
  assert.equal(freight(large, { grossWeightKg: 100.01 }).freight, 1800.18);
});
test('Shipping Plan tier eligibility uses the explicit chargeable rule, not physical kg', () => {
  const low = { ...base, rate_card_id: 'LOW', weight_tier: 0, pricing_rule: '{"version":1,"max_quantity":100,"max_inclusive":false}' };
  const high = { ...base, rate_card_id: 'HIGH', weight_tier: 100, pricing_rule: '{"version":1,"tier_min":100}' };
  assert.equal(c.spRcApplicableTiers_([low, high], { gw: 20, cbm: 1 }).length, 1);
  assert.equal(c.spRcApplicableTiers_([low, high], { gw: 20, cbm: 1 })[0].rate_card_id, 'HIGH');
});
test('minimum charge and percentage fuel apply after chargeable quantity', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(freight({ ...base, min_charge: 4000, fuel_surcharge: 10 }, { grossWeightKg: 20, cbm: 1 }))),
    { base: 4000, fuel: 400, freight: 4400, chargeable_quantity: 166.66666666666666, charge_unit: 'kg' });
});
const lt = (id, service, avg, carrier = 'C1') => ({ lead_time_id: id, service_id: service, carrier_id: carrier,
  origin_country: 'CN', destination_country: 'US', shipping_method: 'sea_express', last_mile_delivery: 'truck', avg_days: avg, is_active: true });
test('stored sea_express never joins ordinary sea lead rows', () => {
  assert.equal(RA.canonicalMethodKey('sea_express'), 'Sea Express');
  assert.equal(RA.leadDays({ carrierId: 'C1' }, [lt('EXP', '', 40), { ...lt('SEA', '', 50), shipping_method: 'sea' }], 'sea_express').days, 40);
});
test('front-end normalizers preserve service identity and inactive transit rows', () => {
  const api = fs.readFileSync(path.join(root, 'assets/js/api/operation-system-db-api.js'), 'utf8');
  const start = api.indexOf('function normalizeCarrierRateCardRecord('), end = api.indexOf('// Request Order line source', start);
  const n = vm.createContext({ customsTypeLabelFallback_: () => '' });
  vm.runInContext(api.slice(start, end), n);
  assert.equal(n.normalizeCarrierRateCardRecord({ service_id: 'S1', pricing_rule: '{"version":1}' }).serviceId, 'S1');
  const lead = n.normalizeCarrierLeadTimeRecord({ service_id: 'S1', is_active: false });
  assert.equal(lead.serviceId, 'S1'); assert.equal(RA.leadTimeActive(lead), false);
});
test('lead time does not silently depend on sheet order', () => {
  const q = { originCountry: 'CN', destinationCountry: 'US', lastMile: 'truck' }, rows = [lt('L1', 'S1', 19), lt('L2', 'S2', 16)];
  assert.equal(RA.leadDays(q, rows, 'sea_express').days, null);
  assert.deepEqual(RA.leadDays(q, rows, 'sea_express'), RA.leadDays(q, rows.slice().reverse(), 'sea_express'));
});
test('service and carrier identify the selected lead rather than a neighbouring product', () => {
  const q = { carrierId: 'C1', serviceId: 'S2', originCountry: 'CN', destinationCountry: 'US', lastMile: 'truck' };
  const rows = [lt('L1', 'S1', 19), lt('L2', 'S2', 16), lt('OTHER', 'S2', 99, 'C2')];
  assert.equal(RA.leadDays(q, rows, 'sea_express').days, 16);
  assert.equal(RA.leadDays(q, rows.slice().reverse(), 'sea_express').days, 16);
});
const wh = [{ warehouse_id: 'CN', country: 'CN' }, { warehouse_id: 'US', country: 'US' }];
const template = (id, extra = {}) => ({ route_template_id: id, origin_country: 'CN', destination_country: 'US',
  carrier_id: 'C1', transit_type: 'sea', last_mile_delivery: 'truck', is_active: true, ...extra });
const shipment = extra => ({ source_warehouse_id: 'CN', destination_warehouse_id: 'US', country: 'US', carrier_id: 'C1',
  shipping_method: 'sea', last_mile_delivery: 'truck', ...extra });
function route(templates, ship, cards = []) {
  return c.csdResolveTemplate_(book({ shipment_route_templates: templates, warehouses: wh, carrier_rate_cards: cards }), key => ship[key] ?? '', '');
}
test('carrier-specific template takes precedence over a compatible generic template', () => {
  const r = route([template('GENERIC', { carrier_id: '' }), template('OWN')], shipment());
  assert.equal(r.ok, true); assert.equal(r.templateId, 'OWN');
});
test('selected rate service disambiguates product templates, without matching labels', () => {
  const r = route([template('T1', { service_id: 'S1' }), template('T2', { service_id: 'S2' })],
    shipment({ rate_card_id: 'R1' }), [{ ...base, service_id: 'S2' }]);
  assert.equal(r.ok, true); assert.equal(r.templateId, 'T2');
});
test('source warehouse scope cannot be matched away; rate customs stay rate-owned', () => {
  assert.equal(route([template('WRONG', { origin_warehouse_id: 'OTHER' })], shipment()).ok, false);
  assert.equal(route([template('TRANSPORT', { customs_type: 'formal_customs' })], shipment({ shipments_customs_type: 'third_party_customs' })).ok, true);
  assert.equal(c.shippingRateMatch_(book({ carrier_rate_cards: [{ ...base, customs_type: 'formal_customs' }] }), { mode: 'exact', customsType: 'third_party_customs' }).length, 0);
});
test('generic template works when compatible and no specific service applies', () => {
  assert.equal(route([template('GENERIC', { carrier_id: '' })], shipment()).templateId, 'GENERIC');
  assert.equal(route([template('WRONG', { last_mile_delivery: 'air' })], shipment()).ok, false);
  assert.equal(route([template('OLD', { effective_to: '2026-01-01' })], shipment({ etd: '2026-12-03' })).ok, false);
});
c.shippingBatteryClass_ = () => 'no_battery';
c.shippingTaxQuote_ = (_, lines, treatment, country, day, options) => ({ known: true, amount: 0, currency: options.freightCurrency });
const quoteCtx = { carrierId: 'C1', originCountry: 'CN', country: 'US', shippingMethod: 'sea', lastMile: 'truck', quoteDate: '2026-12-03', grossWeightKg: 200, cbm: 1, totalQty: 40, lines: [] };
test('explicit card missing or duplicated never falls back to another card', () => {
  const ss = book({ carrier_rate_cards: [base] });
  assert.equal(c.shipmentExactRateAndCost_(ss, { ...quoteCtx, planRateCardId: 'MISSING' }).rateReview, true);
  assert.equal(c.shipmentExactRateAndCost_(ss, { ...quoteCtx, planRateCardId: 'MISSING' }).rateCardId, '');
  assert.equal(c.shipmentExactRateAndCost_(book({ carrier_rate_cards: [base, base] }), { ...quoteCtx, planRateCardId: 'R1' }).rateCardId, '');
});
test('two price products require a choice, not first-row selection', () => {
  const r = c.shipmentExactRateAndCost_(book({ carrier_rate_cards: [base, { ...base, rate_card_id: 'R2', unit_rate: 2 }] }), quoteCtx);
  assert.equal(r.rateReview, true); assert.equal(r.rateCardId, '');
});
test('explicit valid card prices through the real shipment quotation path', () => {
  const r = c.shipmentExactRateAndCost_(book({ carrier_rate_cards: [base] }), { ...quoteCtx, planRateCardId: 'R1' });
  assert.equal(r.rateCardId, 'R1'); assert.equal(r.estimatedFreightCost, 3600); assert.equal(r.estimatedDuty, 0);
});
console.log(JSON.stringify({ passed, failed }));
process.exitCode = failed ? 1 : 0;
