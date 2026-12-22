'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm'), path = require('node:path');
const { parts } = require('./helpers/write-command-flight-world.cjs');
const root = process.env.KM_TEST_ROOT || path.resolve(__dirname, '../..');
const source = fs.readFileSync(path.join(root, 'assets/js/pages/inventory-replenishment.js'), 'utf8');
const api = fs.readFileSync(path.join(root, 'assets/js/api/operation-system-db-api.js'), 'utf8');
const PD = require(path.join(root, 'assets/js/core/supply-planning-planning-demand.js'));
const CAL = require(path.join(root, 'assets/js/core/supply-planning-site-calendar.js'));
const epoch = Date.parse('2026-12-22T20:00:00Z');
const scope = { marketplaceId: 'MKT-A', company: 'COMPANY-A', country: 'US', marketplace: 'Amazon', sku: 'SKU-S' };
function world() {
  const c = vm.createContext({ Date, window: { KM: { core: { planningDemand: PD }, siteCalendar: CAL } } });
  vm.runInContext(parts(api, ['_fcParseEventPeriodDates', 'normalizeFcSpecialEventRecord']), c);
  vm.runInContext(source.slice(source.indexOf('window.IRMap = (function'), source.indexOf('// Format an Upcoming Event date range')), c);
  c.IRMap = c.window.IRMap;
  vm.runInContext(parts(source, ['_irParseYMD', '_irFmtEventDate', '_irFmtEventRange', '_irRenderUpcoming']), c);
  return c;
}
function raw(extra = {}) { return { marketplace_id: scope.marketplaceId, company: scope.company,
  country: scope.country, marketplace: scope.marketplace, sku: scope.sku, event_name: 'Normal',
  event_start_date: '2026-12-18', event_end_date: '2026-12-31', fc_qty: 4000, ...extra }; }
const plain = x => JSON.parse(JSON.stringify(x));
test('Normal events enter the same remaining-day calculation as named special events', () => {
  const c = world(), IR = c.IRMap;
  const event = c.normalizeFcSpecialEventRecord(raw());
  const before = JSON.stringify(event), list = IR.upcomingEvents([event], scope, epoch);
  assert.equal(list.length, 1);
  assert.equal(list[0].remainingDays, 9);
  assert.equal(list[0].totalDays, 14);
  assert.equal(list[0].fcQty, 4000 * 9 / 14);
  assert.equal(IR.upcomingEventQty([event], scope, epoch), list[0].fcQty);
  assert.equal(JSON.stringify(event), before);
});
test('current Normal plus future event are counted once, without Target% adjustment', () => {
  const c = world(), IR = c.IRMap;
  const events = [raw(), raw({ event_name: 'Spring Deal', event_start_date: '2027-03-22', event_end_date: '2027-03-26', fc_qty: 2400 })].map(c.normalizeFcSpecialEventRecord);
  assert.equal(Math.ceil(IR.upcomingEventQty(events, scope, epoch)), 4972);
  const html = c._irRenderUpcoming(IR.upcomingEvents(events, scope, epoch));
  assert.match(html, /Normal/); assert.match(html, /In progress/); assert.match(html, /Upcoming/);
  assert.match(html, /4000 \/ 14 days x 9 remaining days/);
  assert.match(html, /Remaining FC after 2026-12-22/);
});
test('no Normal row for a SKU means no fabricated Normal FC or cross-site borrowing', () => {
  const c = world(), e = c.normalizeFcSpecialEventRecord(raw());
  for (const change of [{ sku: 'SKU-R' }, { company: 'OTHER' }, { marketplaceId: 'OTHER' }, { country: 'CA' }, { marketplace: 'Walmart' }]) {
    assert.equal(c.IRMap.upcomingEvents([e], { ...scope, ...change }, epoch).length, 0);
  }
});
test('elapsed, canceled, draft and out-of-window events do not count', () => {
  const c = world();
  const events = [{ event_end_date: '2026-12-21' }, { status: 'cancelled' }, { status: 'draft' },
    { event_start_date: '2027-04-01', event_end_date: '2027-04-02' }].map(x => c.normalizeFcSpecialEventRecord(raw(x)));
  assert.equal(c.IRMap.upcomingEventQty(events, scope, epoch), 0);
});
test('legacy Normal period parses dates and the last selling day has no future demand', () => {
  const c = world(), IR = c.IRMap;
  const e = c.normalizeFcSpecialEventRecord(raw({ event_start_date: '', event_end_date: '', event_period: '2026-12-18 - 2026-12-31' }));
  assert.equal(IR.upcomingEvents([e], scope, epoch)[0].remainingDays, 9);
  assert.equal(IR.upcomingEventQty([e], scope, Date.parse('2026-12-31T20:00:00Z')), 0);
  assert.equal(IR.upcomingEventQty([e], scope, Date.parse('2026-12-17T20:00:00Z')), 4000);
});
test('invalid event quantities stay unknown, and event text cannot inject HTML', () => {
  const c = world(), IR = c.IRMap;
  const e = c.normalizeFcSpecialEventRecord(raw({ fc_qty: 'bad', event_name: '<img src=x onerror=alert(1)>' }));
  const list = IR.upcomingEvents([e], scope, epoch);
  assert.equal(IR.upcomingEventQty([e], scope, epoch), null);
  const html = c._irRenderUpcoming(list);
  assert(!html.includes('<img')); assert(html.includes('&lt;img')); assert(html.includes('>--</span>'));
});
test('same instant uses site planning date, and both demand modes share the event surface', () => {
  const c = world(), e = c.normalizeFcSpecialEventRecord(raw());
  const instant = Date.parse('2026-12-23T01:00:00Z');
  const us = c.IRMap.upcomingEvents([e], scope, instant)[0];
  const auScope = { ...scope, country: 'AU' }, au = { ...e, country: 'AU' };
  const other = c.IRMap.upcomingEvents([au], auScope, instant)[0];
  assert.equal(us.calculationDate, '2026-12-22'); assert.equal(other.calculationDate, '2026-12-23');
  assert.equal(other.remainingDays, 8);
  for (const replenishmentModel of ['sales_driven', 'forecast_driven']) assert.deepEqual(
    plain(c.IRMap.upcomingEvents([e], { ...scope, replenishmentModel }, epoch)).map(x => x.fcQty), [4000 * 9 / 14]);
});
