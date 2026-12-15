'use strict';
// Real Weekly writers and rate/quote engine; in-memory Sheets/lock and a labelled tax-service stub.
// No private modules, network, schema provisioning or real commercial data.
const fs = require('node:fs');
const vm = require('node:vm');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { test } = require('node:test');

function world(extra = {}) {
  let writes = 0;
  const tables = {};
  class Sheet {
    constructor(headers, rows) { this.grid = [Array.from(headers), ...rows.map(r => headers.map(k => r[k] ?? ''))]; }
    getDataRange() { return { getValues: () => this.grid.map(r => r.slice()) }; }
    getLastRow() { return this.grid.length; }
    getLastColumn() { return this.grid[0].length; }
    getRange(row, col, nr = 1, nc = 1) {
      return {
        getValue: () => this.grid[row - 1][col - 1],
        getValues: () => this.grid.slice(row - 1, row - 1 + nr).map(r => r.slice(col - 1, col - 1 + nc)),
        setValue: value => {
          writes++;
          if (!(extra.dropTreatmentWrite && this.grid[0][col - 1] === 'import_duty_treatment')) this.grid[row - 1][col - 1] = value;
        }
      };
    }
  }
  const book = { getSheetByName: name => tables[name] || null };
  const c = vm.createContext({
    console, jsonResponse_: value => value,
    SpreadsheetApp: { getActiveSpreadsheet: () => book, flush() {} },
    Session: { getScriptTimeZone: () => 'Asia/Taipei' },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      computeDigest: (_a, value) => Array.from(crypto.createHash('sha256').update(value).digest()),
      formatDate: () => '2026-12-02'
    },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) }
  });
  for (const file of ['11_shipping_plan_handlers.gs', '12_shipment_handlers.gs', '17_carrier_handlers.gs']) {
    vm.runInContext(fs.readFileSync('assets/specs/active/apps-script/' + file, 'utf8'), c, { filename: file });
  }
  vm.runInContext(fs.readFileSync('assets/js/core/supply-planning-country-identity.js', 'utf8'), c);
  // Tax is a fixture, not a legal/country-rate assertion. The enum adapter accepts only this fixture's known battery value.
  c.kmBatteryKind_ = v => v === 'no_battery' ? v : null;
  c.shippingTaxQuote_ = (_ss, _lines, treatment, _country, _day, options) => ({
    known: ['included_in_rate', 'excluded_in_rate'].includes(treatment),
    amount: treatment === 'included_in_rate' ? 0 : 7,
    currency: options.freightCurrency, reason: treatment ? '' : 'DUTY_TREATMENT_UNKNOWN'
  });
  c.shippingTaxNumber_ = v => v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v);
  c.shippingQuoteComplete_ = q => !!q.rateCardId && q.estimatedFreightCost !== '' && q.estimatedDuty !== '';
  c.shipWriteReadStage_ = () => ({ ss: book, close() {} });
  c.editP1Gate15f2_ = () => null;
  c.editTokWritten15f2_ = v => v;
  c.editTok_ = v => v;
  c.editTokSame_ = (a, b) => a === b ? 'SAME' : 'DIFFERENT';
  c.editNextStamp_ = () => 'v2';
  c.shippingPlanTimestamp_ = () => 'v2';
  c.shippingPlanToday_ = () => '2026-12-02';

  const plan = {
    shipping_plan_id: 'PLAN', company: 'ResTW', country: 'UK', marketplace: 'Amazon',
    source_warehouse_id: 'FACTORY', destination: 'Amazon', destination_type: 'marketplace',
    status: extra.status || 'draft', carrier_id: 'CARRIER', shipping_method: 'truck', last_mile_delivery: 'parcel',
    customs_type: 'formal_customs', import_duty_treatment: extra.storedTreatment ?? '', updated_at: 'v1',
    currency: 'USD', estimated_total_cost: 999
  };
  const card = {
    rate_card_id: 'CARD', carrier_id: 'CARRIER', origin_country: 'CN', destination_country: 'UK',
    shipping_method: extra.cardMethod || 'truck', last_mile_delivery: 'parcel', shipping_method_label: 'Truck Parcel',
    charge_type: 'weight', charge_unit: 'kg', dim_divisor: 6000, min_box_weight: 0,
    min_box_weight_unit: 'kg', weight_tier: 21, weight_tier_unit: 'kg', unit_rate: 3,
    currency: 'USD', customs_fee: 42, customs_type: extra.cardCustoms || 'formal_customs',
    customs_type_label: '正式報關', import_duty_treatment: extra.treatment ?? 'excluded_in_rate',
    battery_type: 'no_battery', effective_from: '2026-07-01', status: 'active'
  };
  const add = (name, headers, rows) => { tables[name] = new Sheet(headers, rows); };
  let headers = Array.from(c.SHIPPING_PLANS_HEADERS_).concat('estimated_duty_currency');
  if (extra.missingTreatmentColumn) headers = headers.filter(k => k !== 'import_duty_treatment');
  add('shipping_plans', headers, [plan]);
  add('shipping_plan_lines', Array.from(c.SHIPPING_PLAN_LINES_HEADERS_), [{
    shipping_plan_line_id: 'LINE', shipping_plan_id: 'PLAN', sku: 'SKU', approved_qty: 40,
    plan_carton_qty: 2, gross_weight: 50, cbm: 0.2
  }]);
  add('carrier_rate_cards', Array.from(c.CARRIER_RATE_CARDS_HEADERS_), [card]);
  add('warehouses', ['warehouse_id', 'warehouse_code', 'warehouse_name', 'country', 'warehouse_type', 'company', 'is_active'], [
    { warehouse_id: 'FACTORY', warehouse_code: 'FACTORY', warehouse_name: 'Fixture Factory', country: 'CN', warehouse_type: 'FACTORY', company: 'ResTW', is_active: true }
  ]);
  add('carriers', ['carrier_id', 'carrier_name', 'status'], [{ carrier_id: 'CARRIER', carrier_name: 'Fixture', status: 'active' }]);
  add('sku_details', ['sku', 'battery_type'], [{ sku: 'SKU', battery_type: 'no_battery' }]);
  const stored = () => Object.fromEntries(tables.shipping_plans.grid[0].map((k, i) => [k, tables.shipping_plans.grid[1][i]]));
  const body = {
    shipping_plan_id: 'PLAN', expected_current_carrier_id: 'CARRIER', expected_updated_at: 'v1', customs_type: 'formal_customs'
  };
  function save(kind) {
    if (kind === 'service') return c.spRcWk1CustomsOnly_({ ...body, customs_only: true });
    const currentCard = c.shippingReadRateCards_(book)[0];
    return c.handleShippingPlanSelectRateCard_({ ...body, rate_card_id: 'CARD', rate_card_version: c.shipRateCardVersion_(currentCard) });
  }
  return { c, book, card, tables, stored, save, writes: () => writes };
}

test('customs code mismatch refuses pricing even when the label says formal and duty is present', () => {
  const h = world({ cardCustoms: 'third_party_customs' });
  const criteria = { mode: 'rough', originCountry: 'CN', destinationCountry: 'UK', shippingMethod: 'truck',
    lastMile: 'parcel', customsType: 'formal_customs', batteryType: 'no_battery', quoteDate: '2026-12-02' };
  assert.equal(h.c.shippingRateMatch_(h.book, criteria).length, 0);
  assert.equal(h.c.shippingRateMatch_(h.book, { ...criteria, customsType: 'third_party_customs' }).length, 1);
  assert.equal(h.card.import_duty_treatment, 'excluded_in_rate');
  assert.equal(h.save('card').success, false);
  assert.equal(h.writes(), 0);
});

test('EU planning set does not silently use a DE warehouse rate as the whole region price', () => {
  const h = world();
  h.tables.shipping_plans.grid[1][h.tables.shipping_plans.grid[0].indexOf('country')] = 'EU';
  h.tables.carrier_rate_cards.grid[1][h.tables.carrier_rate_cards.grid[0].indexOf('destination_country')] = 'DE';
  const p = h.stored(), lines = h.c.spRcPlanLines_(h.book, 'PLAN');
  const lane = h.c.spRcLaneCards_(h.book, p, lines, '2026-12-02');
  assert.equal(lane.cards.length, 0);
  const options = h.c.spRcServices15_(h.book, p, lines, lane, '2026-12-02');
  assert.equal(options.length, 1);
  assert.equal(options[0].quote.priced, false);
  assert.equal(options[0].quote.reason, 'NOT_PRICED_UNTIL_WAREHOUSE');
  assert.equal(h.writes(), 0);
});

for (const kind of ['card', 'service']) {
  for (const treatment of ['included_in_rate', 'excluded_in_rate']) {
    test(kind + ' Save snapshots and returns ' + treatment + ' from the selected card', () => {
      const h = world({ treatment, storedTreatment: treatment === 'included_in_rate' ? 'excluded_in_rate' : '' });
      const r = h.save(kind);
      assert.equal(r.success, true, JSON.stringify(r));
      assert.equal(h.stored().estimated_total_cost, treatment === 'included_in_rate' ? 192 : 199);
      assert.equal(h.stored().import_duty_treatment, treatment);
      assert.equal(r.import_duty_treatment, treatment);
    });
  }
  test(kind + ' Save refuses a missing snapshot column before any write', () => {
    const h = world({ missingTreatmentColumn: true }), r = h.save(kind);
    assert.equal(r.success, false, JSON.stringify(r));
    assert.equal(r.code, 'SHIPPING_PLAN_COLUMNS_MISSING');
    assert.equal(h.writes(), 0);
  });
  test(kind + ' Save verifies the treatment read-back, not only money fields', () => {
    const h = world({ dropTreatmentWrite: true }), r = h.save(kind);
    assert.equal(r.success, false, JSON.stringify(r));
    assert.equal(r.code, 'RATE_CARD_SELECTION_UNVERIFIED');
    assert(r.data.fields.includes('import_duty_treatment'));
    assert.equal(r.zero_write, false);
  });
  test(kind + ' Save cannot edit a pending-approval plan', () => {
    const h = world({ status: 'pending_approval' }), r = h.save(kind);
    assert.equal(r.code, 'SHIPPING_PLAN_NOT_EDITABLE');
    assert.equal(h.writes(), 0);
  });
}

test('a service with no matching quote clears the previous treatment with its old money', () => {
  const h = world({ cardMethod: 'air', storedTreatment: 'included_in_rate' }), r = h.save('service');
  assert.equal(r.success, true, JSON.stringify(r));
  assert.equal(r.priced, false);
  assert.equal(h.stored().estimated_total_cost, '');
  assert.equal(h.stored().import_duty_treatment, '');
  assert.equal(r.import_duty_treatment, '');
  assert.equal(h.stored().carrier_id, 'CARRIER');
});

test('a selected card with unknown duty does not borrow a previous known treatment', () => {
  const h = world({ treatment: '', storedTreatment: 'included_in_rate' }), r = h.save('service');
  assert.equal(r.success, true, JSON.stringify(r));
  assert.equal(r.priced, false);
  assert.equal(h.stored().import_duty_treatment, '');
  assert.equal(h.stored().estimated_total_cost, '');
});

test('the shipping-plan owner stamp and both deployment expectations move together', () => {
  const stamp = world().c.SP_BUILD_VERSION_;
  assert(stamp.endsWith('-DUTY2-FR1'));
  for (const name of ['01_router.gs', '63_api_v1_system_health.gs']) {
    const source = fs.readFileSync('assets/specs/active/apps-script/' + name, 'utf8');
    const expected = /"symbol":\s*"SP_BUILD_VERSION_",\s*"expected":\s*"([^"]+)"/.exec(source);
    assert.equal(expected && expected[1], stamp, name);
  }
});

function setField(table,field,value){table.grid[1][table.grid[0].indexOf(field)]=value;}
test('Owner EU France default is a labelled planning quote, never an actual destination write',()=>{
 const h=world();setField(h.tables.shipping_plans,'country','EU');setField(h.tables.carrier_rate_cards,'destination_country','FR');
 const p=h.stored(),lines=h.c.spRcPlanLines_(h.book,'PLAN'),lane=h.c.spRcLaneCards_(h.book,p,lines,'2026-12-15');
 assert.equal(lane.estimate_only,true);assert.equal(lane.estimate_country,'FR');assert.equal(lane.cards.length,1);
 const q=h.c.spRcQuote_(h.book,p,lane.cards[0],lines,h.c.spRcTotals_(lines),'2026-12-15',lane.origin,lane);
 assert.equal(q.rateCardId,'CARD');assert.equal(q.estimatedTotalCost,199);
 assert.equal(h.stored().country,'EU');assert.equal(h.stored().destination_warehouse_id,'');assert.equal(h.writes(),0);
});
test('EU with a chosen German warehouse never falls back to the France estimate',()=>{
 const h=world();setField(h.tables.shipping_plans,'country','EU');setField(h.tables.shipping_plans,'destination_warehouse_id','DE-WH');
 h.tables.warehouses.grid.push(['DE-WH','DE-CODE','Synthetic DE warehouse','DE','OVERSEAS','ResTW',true]);
 setField(h.tables.carrier_rate_cards,'destination_country','FR');
 const lane=h.c.spRcLaneCards_(h.book,h.stored(),h.c.spRcPlanLines_(h.book,'PLAN'),'2026-12-15');
 assert.equal(lane.estimate_only,false);assert.equal(lane.estimate_country,'');assert.equal(lane.cards.length,0);assert.equal(h.writes(),0);
});
test('EU France default keeps missing customs unpriced and never infers them',()=>{
 const h=world();setField(h.tables.shipping_plans,'country','EU');setField(h.tables.shipping_plans,'customs_type','');setField(h.tables.carrier_rate_cards,'destination_country','FR');
 const r=h.c.spRcPricingSnapshot_(h.book,h.stored(),h.c.spRcPlanLines_(h.book,'PLAN'),'2026-12-15');
 assert.equal(r.priced,false);assert.equal(r.unpriced_reason,'PLAN_CUSTOMS_REQUIRED');assert.equal(h.stored().customs_type,'');assert.equal(h.writes(),0);
});
test('a France-only planning card cannot be selected on a pending-approval EU plan',()=>{
 const h=world({status:'pending_approval'});setField(h.tables.shipping_plans,'country','EU');setField(h.tables.carrier_rate_cards,'destination_country','FR');
 assert.equal(h.save('card').code,'SHIPPING_PLAN_NOT_EDITABLE');assert.equal(h.writes(),0);
});

test('pending-approval EU quote options report France as preview only with zero business writes',()=>{
 const h=world({status:'pending_approval'});setField(h.tables.shipping_plans,'country','EU');setField(h.tables.carrier_rate_cards,'destination_country','FR');
 const r=h.c.handleShippingPlanRateCardOptions_({shipping_plan_id:'PLAN'});
 assert.equal(r.success,true,JSON.stringify(r));assert.equal(r.editable,false);assert.equal(r.estimate_country,'FR');
 assert.equal(r.options[0].estimate_country,'FR');assert.equal(r.options[0].estimate_basis,'EU_FR_PLANNING_ESTIMATE');assert.equal(r.options[0].quote.priced,true);
 assert.equal(h.stored().country,'EU');assert.equal(h.stored().estimated_total_cost,999);assert.equal(h.writes(),0);
});
