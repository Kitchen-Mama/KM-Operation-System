'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const { extract } = require('./ad4/extract.cjs');
const root = path.resolve(__dirname, '../..');
const file = 'assets/js/pages/global-logistics-map.js';
const source = fs.readFileSync(path.join(root, file), 'utf8');
let checks = 0;
function check(name, fn) { fn(); checks++; console.log('PASS ' + name); }
function context(text) {
  const names = ['allVms', 'filteredVms', 'computeKpis', 'glmSearchHay_', 'low', 'parseDate'];
  const code = extract(text.replace(/^  /gm, ''), n => names.includes(n), () => false).map(p => p.text).join('\n');
  const c = vm.createContext({ state: { filters: { search: '' }, vms: {} }, KPIS: ['customs', 'arrivingSoon', 'deliveredToday'].map(id => ({ id })), Date });
  vm.runInContext(code, c); return c;
}
function row(id, values = {}) {
  return { shipmentId: id, company: 'KM', marketplace: 'Amazon', destCountry: 'US', originCountry: 'CN', carrier: 'C1', method: 'Sea', status: 'in_transit', stage: 'customs',
    routeTemplateId: 'T1', displayNo: id, etaMs: Date.parse('2026-12-01T00:00:00Z'), track: { active: true }, flags: { customs: true, arrivingSoon: true }, ...values };
}
const rows = [row('A'), row('B', { marketplace: 'Shopify' }), row('C', { destCountry: 'DE' }), row('D', { flags: {} }), row('R', { track: { active: false }, flags: { deliveredToday: true } })];
const c = context(source);
c.state.vms = Object.fromEntries(rows.map(r => [r.shipmentId, r]));
const ids = () => Array.from(c.filteredVms(), r => r.shipmentId);
const counts = () => Object.fromEntries(c.computeKpis().map(k => [k.id, k.value]));
check('base counts exclude received from active Attention', () => assert.deepEqual(counts(), { customs: 3, arrivingSoon: 3, deliveredToday: 1 }));
c.state.filters.destCountry = 'US';
check('country count excludes foreign customs shipment', () => assert.equal(counts().customs, 2));
c.state.filters.marketplace = 'Amazon';
check('marketplace and country compose', () => assert.deepEqual(ids(), ['A', 'D']));
check('Attention shares both facets and still counts received today separately', () => assert.deepEqual(counts(), { customs: 1, arrivingSoon: 1, deliveredToday: 1 }));
c.state.filters.kpi = 'customs';
check('selected tile yields exactly its count', () => assert.deepEqual(ids(), ['A']));
check('tile selection does not collapse other tile counts', () => assert.equal(counts().arrivingSoon, 1));
for (const [key, value] of Object.entries({ search: 'missing', company: 'Other', originCountry: 'TW', carrier: 'C2', method: 'Air', status: 'shipped', stage: 'ocean', routeTemplateId: 'T2', etaFrom: '2026-12-02', etaTo: '2026-11-30', exceptionOnly: true, delayedOnly: true, shipmentIds: ['C'] })) {
  const before = c.state.filters[key]; c.state.filters[key] = value;
  check('count and list share ' + key, () => { assert.equal(ids().length, 0); assert.equal(counts().customs, 0); });
  c.state.filters[key] = before;
}
check('new release cache chain is pinned', () => {
  const token = 'tracking-live-marketplace-20261130-v1';
  assert(fs.readFileSync(path.join(root, 'index.html'), 'utf8').includes('assets/js/app.js?v=carrier-cargo-type-20261202-v1'));
  assert(fs.readFileSync(path.join(root, 'assets/js/app.js'), 'utf8').includes(file + '?v=' + token));
});
const old = context(execFileSync('git', ['show', 'ec68cccd:' + file], { cwd: root, encoding: 'utf8' }));
old.state.vms = c.state.vms; old.state.filters = { search: '', marketplace: 'Amazon', destCountry: 'US', kpi: 'customs' };
check('baseline actually exhibits the reviewed count/list mismatch', () => {
  assert.equal(old.computeKpis().find(k => k.id === 'customs').value, 3);
  assert.equal(old.filteredVms().length, 2);
});
console.log('TRACKING_LIVE_MARKETPLACE_UNIT_PASS ' + checks);
