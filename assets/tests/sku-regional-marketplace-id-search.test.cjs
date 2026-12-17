const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { extract } = require('./ad4/extract.cjs');

const root = path.resolve(__dirname, '../..');
const source = fs.readFileSync(path.join(root, 'assets/js/pages/sku-regional-details.js'), 'utf8');
const names = ['lc', 'compositeKey', '_rows', '_srdGetRegional', '_srdGetMasters', '_srdGetMktSkus',
  'buildIndexes', 'masterBySku', 'mName', 'mSeries', 'mCategory', 'masterList'];
const pageBody = source.slice(source.indexOf("'use strict';") + "'use strict';".length, source.lastIndexOf('})();'));
const picked = extract(pageBody.replace(/^ {4}/gm, ''), n => names.includes(n), () => false);
assert.equal(picked.length, names.length, 'all real page helpers must be loaded');
const functions = picked.map(n => n.text).join('\n');
const masters = [
  { sku: 'FIX-A', productName: 'Fixture Can Opener', series: 'Series-1', category: 'Kitchen' },
  { sku: 'FIX-B', productName: 'Fixture Peeler', series: 'Series-2', category: 'Tools' }
];
const regional = [
  { sku: 'FIX-A', company: 'KM', country: 'US', marketplace: 'Amazon', marketplaceProductId: 'SYNTH-ASIN-ONE' },
  { sku: 'FIX-A', company: 'ResUS', country: 'CA', marketplace: 'Amazon', marketplaceProductId: 'SYNTH-ASIN-TWO' },
  { sku: 'FIX-B', company: 'KM', country: 'US', marketplace: 'Target Plus', marketplaceProductId: 'TARGET-123' }
];

function world(rows = regional, mkts = [], scoped = true) {
  const data = { skuDetails: masters, skuRegionalDetails: rows, marketplaceSkus: mkts };
  const c = vm.createContext({ _srdReadModel: scoped ? data : null, _srdMasterIndex: null, _srdMktIndex: null,
    srdState: { search: '', filters: { category: [], series: [] } },
    window: { KM: { DB: { getSkuRegionalDetails: () => rows, getSkuDetails: () => masters, getMarketplaceSkus: () => mkts } } }
  });
  vm.runInContext(functions, c); c.buildIndexes();
  return { c, find(query) { c.srdState.search = query; return Array.from(c.masterList(), r => r.sku); } };
}

for (const scoped of [true, false]) {
  test((scoped ? 'scoped' : 'legacy') + ' search matches full, partial and case-insensitive IDs across all sites', () => {
    const h = world(regional, [], scoped);
    assert.deepEqual(h.find('SYNTH-ASIN-TWO'), ['FIX-A']);
    assert.deepEqual(h.find('  synth-asin-oNe  '), ['FIX-A']);
    assert.deepEqual(h.find('asin-tw'), ['FIX-A']);
    assert.deepEqual(h.find('target-123'), ['FIX-B']);
    assert.deepEqual(h.find('SYNTH-ASIN'), ['FIX-A']);
  });
}

test('existing SKU, name, Series, Category, empty and no-match search keep their behavior', () => {
  const h = world();
  for (const query of ['FIX-A', 'can opener', 'series-1', 'kitchen']) assert.deepEqual(h.find(query), ['FIX-A']);
  assert.deepEqual(h.find('   '), ['FIX-A', 'FIX-B']);
  assert.deepEqual(h.find('missing'), []);
  assert.deepEqual(h.find('.*'), [], 'literal substring, not a regular expression');
});

test('category and Series filters still constrain ID results', () => {
  const h = world();
  h.c.srdState.filters.category = ['Tools'];
  assert.deepEqual(h.find('SYNTH-ASIN'), []);
  h.c.srdState.filters.category = [];
  h.c.srdState.filters.series = ['Series-1'];
  assert.deepEqual(h.find('SYNTH-ASIN'), ['FIX-A']);
  assert.deepEqual(h.find('TARGET-123'), []);
});

test('blank regional IDs fall back only to the same SKU/company/country/marketplace', () => {
  const row = { ...regional[0], marketplaceProductId: '' };
  const h = world([row], [
    { ...row, marketplaceProductId: 'MATCH-1' },
    { ...row, company: 'ResUS', marketplaceProductId: 'WRONG-COMPANY' },
    { ...row, country: 'CA', marketplaceProductId: 'WRONG-COUNTRY' },
    { ...row, marketplace: 'Shopify', marketplaceProductId: 'WRONG-MARKETPLACE' },
    { ...row, sku: 'FIX-B', marketplaceProductId: 'WRONG-SKU' }
  ]);
  assert.deepEqual(h.find('match-1'), ['FIX-A']);
  assert.deepEqual(h.find('wrong'), []);
});

test('an authoritative regional ID does not match an obsolete marketplace ID', () => {
  const h = world([regional[0]], [{ ...regional[0], marketplaceProductId: 'OBSOLETE-ID' }]);
  assert.deepEqual(h.find('SYNTH-ASIN-ONE'), ['FIX-A']);
  assert.deepEqual(h.find('OBSOLETE-ID'), []);
});

test('shared IDs return all distinct matching masters, never an arbitrary first SKU', () => {
  const rows = [regional[0], { ...regional[2], marketplaceProductId: regional[0].marketplaceProductId }];
  const h = world(rows);
  assert.deepEqual(h.find('SYNTH-ASIN-ONE'), ['FIX-A', 'FIX-B']);
  assert.deepEqual(rows, [regional[0], { ...regional[2], marketplaceProductId: regional[0].marketplaceProductId }]);
});

test('fresh regional data replaces old searchable IDs without retaining an index', () => {
  const h = world();
  assert.deepEqual(h.find('SYNTH-ASIN-ONE'), ['FIX-A']);
  h.c._srdReadModel = { skuDetails: masters, skuRegionalDetails: [{ ...regional[0], marketplaceProductId: 'NEW-ID' }], marketplaceSkus: [] };
  h.c.buildIndexes();
  assert.deepEqual(h.find('SYNTH-ASIN-ONE'), []);
  assert.deepEqual(h.find('NEW-ID'), ['FIX-A']);
});

test('toolbar describes the available ID search and script URL invalidates the old cache', () => {
  const html = fs.readFileSync(path.join(root, 'assets/html/pages/sku-regional-details.html'), 'utf8');
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(html, /id="srd-search"[^>]*placeholder="Search SKU \/ Marketplace ID \/ ASIN"/);
  assert.match(html, /aria-label="Search SKU, Marketplace ID or ASIN"/);
  assert.match(index, /sku-regional-details\.js\?v=marketplace-id-search-20261217/);
});
