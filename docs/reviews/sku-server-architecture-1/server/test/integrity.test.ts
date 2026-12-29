// Integrity engine: Codex's 7 counterexamples (probe-result.json, ADS1-01/02) + controls, through the SAME code both
// sources use (buildShared / buildListings / read model). Synthetic rows only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildListings, buildShared } from '../src/integrity.ts';
import type { ListingSnapshot, Row, SharedSnapshot } from '../src/integrity.ts';
import { featureFor, listingList, listingOne, listSkus, skuDetail } from '../src/sku-read-model.ts';
import type { SkuQuery } from '../src/sku-read-model.ts';
import { feature, sku } from './fixtures.ts';

const Q: SkuQuery = { q: null, category: null, lifecycle: null, condition: null, sort: 'sku', limit: 100, cursor: null };
const shared = (o: Partial<SharedSnapshot> = {}): SharedSnapshot => ({
  product_series: [{ series_id: 'SER1', series: 'SYN Series One' }],
  sku_details: [sku({ sku_id: 'SKU1', sku: 'SYN-001', product_name: 'SYN Pan', series_id: 'SER1', series: 'SYN Series One', inventory_condition: 'NEW' }),
    sku({ sku_id: 'SKU2', sku: 'SYN-002', product_name: 'SYN Pot', series_id: null, series: null, inventory_condition: 'NEW' })],
  product_features: [feature({ feature_id: 'F1', series_id: 'SER1', language: 'en' })], ...o,
});
const sites = (ls: Row[]): ListingSnapshot => ({
  company_legal_entities: [{ company_legal_entity_id: 'C_KM' }],
  marketplaces: [{ marketplace_id: 'S_A', company_legal_entity_id: 'C_KM', country: 'US', marketplace: 'Amazon' },
    { marketplace_id: 'S_B', company_legal_entity_id: 'C_KM', country: 'US', marketplace: 'Walmart' }],
  marketplace_skus: ls,
});
const L = (id: string, m: string, s: string, x: string): Row => ({ marketplace_sku_id: id, marketplace_id: m, sku_id: s, site_sku: x });
const rev = <T>(a: readonly T[]): T[] => [...a].reverse();

test('CX1 same site + same SKU, different site_sku -> BOTH quarantined (LISTING_SKU_COLLISION), none served', () => {
  const ix = buildShared(shared());
  const lx = buildListings(ix, sites([L('L1', 'S_A', 'SKU1', 'AAA'), L('L2', 'S_A', 'SKU1', 'BBB')]));
  assert.equal(lx.listings.size, 0);
  for (const id of ['L1', 'L2']) assert.deepEqual(lx.listingReasons.get(id), ['LISTING_SKU_COLLISION']);
});

test('CX2 same site + same site_sku + same SKU, different ids -> both quarantined by BOTH keys', () => {
  const ix = buildShared(shared());
  const lx = buildListings(ix, sites([L('L1', 'S_A', 'SKU1', 'AAA'), L('L2', 'S_A', 'SKU1', ' aaa ')]));
  assert.equal(lx.listings.size, 0);
  for (const id of ['L1', 'L2']) assert.deepEqual(lx.listingReasons.get(id), ['LISTING_KEY_COLLISION', 'LISTING_SKU_COLLISION']);
});

test('CX3 duplicate Series PK -> parent quarantined, child SKU and Handbook quarantined, no "last row wins" name', () => {
  for (const order of [false, true]) {
    const ps = [{ series_id: 'SER1', series: 'SYN Series One' }, { series_id: 'SER1', series: 'SYN LAST WINS' }];
    const ix = buildShared(shared({ product_series: order ? rev(ps) : ps }));
    assert.deepEqual(ix.seriesReasons.get('SER1'), ['ID_DUPLICATE']);
    const d = skuDetail(ix, 'SKU1');
    assert.equal(d.state, 'QUARANTINED'); if (d.state === 'QUARANTINED') assert.deepEqual(d.reasons, ['SERIES_REF_QUARANTINED']);
    const f = featureFor(ix, 'SER1', 'en');
    assert.equal(f.state, 'SERIES_QUARANTINED');
    assert.doesNotMatch(JSON.stringify([d, f]), /LAST WINS/);
  }
});

test('CX4 duplicate SKU PK -> SKU quarantined (ID_DUPLICATE), never the last row; its listings propagate SKU_REF_QUARANTINED', () => {
  for (const order of [false, true]) {
    const sk = [sku({ sku_id: 'SKU1', sku: 'SYN-001', product_name: 'SYN Pan', series_id: null, series: null, inventory_condition: 'NEW' }),
      sku({ sku_id: 'SKU1', sku: 'SYN-001B', product_name: 'SYN LAST SKU', series_id: null, series: null, inventory_condition: 'NEW' })];
    const ix = buildShared(shared({ sku_details: order ? rev(sk) : sk }));
    const d = skuDetail(ix, 'SKU1');
    assert.equal(d.state, 'QUARANTINED'); if (d.state === 'QUARANTINED') assert.ok(d.reasons.includes('ID_DUPLICATE'));
    const l = listSkus(ix, Q, '1'); assert.ok(l.ok); if (l.ok) assert.doesNotMatch(JSON.stringify(l.items), /LAST SKU/);
    const lx = buildListings(ix, sites([L('L1', 'S_A', 'SKU1', 'AAA')]));
    assert.deepEqual(lx.listingReasons.get('L1'), ['SKU_REF_QUARANTINED']);
  }
});

test('CX5 duplicate listing id across an authorised and an unauthorised site -> same NOT_AVAILABLE in both orders, no diagnostic leak', () => {
  const rows = [L('LX', 'S_A', 'SKU1', 'AAA'), L('LX', 'S_B', 'SKU2', 'BBB')];
  const scope = new Set(['S_A']);
  const out: string[] = [];
  for (const r of [rows, rev(rows)]) {
    const ix = buildShared(shared());
    const lx = buildListings(ix, sites(r));
    out.push(JSON.stringify(listingOne(lx, ix, 'LX', scope)));
    assert.equal(lx.listings.has('LX'), false);
    const list = listingList(lx, ix, scope);
    assert.deepEqual(list.items, []); assert.deepEqual(list.quarantined, []);     // LX touches S_B: not diagnosable for this scope
  }
  assert.equal(out[0], out[1]);
  assert.equal(JSON.parse(out[0] as string).state, 'NOT_AVAILABLE');
  // with both sites in scope the diagnostic IS visible (every raw row in scope)
  const ix = buildShared(shared()); const lx = buildListings(ix, sites(rows));
  const both = listingOne(lx, ix, 'LX', new Set(['S_A', 'S_B']));
  assert.equal(both.state, 'QUARANTINED'); if (both.state === 'QUARANTINED') assert.deepEqual(both.reasons, ['ID_DUPLICATE']);
});

test('CX6 Series name authority is sku_details.series: registry text never replaces it; disagreement reported as CONFLICT', () => {
  const ix = buildShared(shared({ sku_details: [sku({ sku_id: 'SKU1', sku: 'SYN-001', product_name: 'SYN Pan', series_id: 'SER1', series: 'SYN Owner Name', inventory_condition: 'NEW' })] }));
  const d = skuDetail(ix, 'SKU1');
  assert.equal(d.state, 'FOUND');
  if (d.state === 'FOUND') assert.deepEqual(d.item.series, { seriesId: 'SER1', name: 'SYN Owner Name', nameSource: 'sku_details', mapping: 'CONFLICT' });
  const f = featureFor(ix, 'SER1', 'en');
  assert.equal(f.state, 'FOUND');
  if (f.state === 'FOUND') { assert.equal(f.item.series.name, null); assert.equal(f.item.series.mapping, 'CONFLICT'); }   // no first-row pick
  assert.doesNotMatch(JSON.stringify([d, f]), /SYN Series One/);
});

test('CX6b Handbook names the Series only when every SKU text and the mapping agree (MATCH); SKU name blank stays null', () => {
  const ix = buildShared(shared());
  const f = featureFor(ix, 'SER1', 'en');
  assert.equal(f.state, 'FOUND'); if (f.state === 'FOUND') assert.deepEqual(f.item.series, { seriesId: 'SER1', name: 'SYN Series One', nameSource: 'sku_details', mapping: 'MATCH' });
  const ix2 = buildShared(shared({ sku_details: [sku({ sku_id: 'SKU1', sku: 'SYN-001', product_name: 'SYN Pan', series_id: 'SER1', series: null, inventory_condition: 'NEW' })] }));
  const d = skuDetail(ix2, 'SKU1'); assert.equal(d.state, 'FOUND');
  if (d.state === 'FOUND') assert.deepEqual(d.item.series, { seriesId: 'SER1', name: null, nameSource: 'none', mapping: 'SKU_NAME_BLANK' });
  // two SKUs on SER1 with different texts -> CONFLICT for the series, each SKU keeps its own text
  const ix3 = buildShared(shared({ sku_details: [
    sku({ sku_id: 'SKU1', sku: 'SYN-001', product_name: 'SYN Pan', series_id: 'SER1', series: 'SYN Series One', inventory_condition: 'NEW' }),
    sku({ sku_id: 'SKU4', sku: 'SYN-004', product_name: 'SYN Pan L', series_id: 'SER1', series: 'SYN Series 1', inventory_condition: 'NEW' })] }));
  const f3 = featureFor(ix3, 'SER1', 'en'); assert.equal(f3.state, 'FOUND'); if (f3.state === 'FOUND') assert.equal(f3.item.series.mapping, 'CONFLICT');
  const d4 = skuDetail(ix3, 'SKU4'); if (d4.state === 'FOUND') assert.equal(d4.item.series.name, 'SYN Series 1');
});

test('CX7 is covered by contract.test.ts + supabase-source.test.ts (select lists come from observed headers)', () => { assert.ok(true); });

test('CT1 legitimate controls: same site_sku on two sites, and one SKU on two sites -> all served', () => {
  const ix = buildShared(shared());
  const lx = buildListings(ix, sites([L('L1', 'S_A', 'SKU1', 'AAA'), L('L2', 'S_B', 'SKU1', 'AAA'), L('L3', 'S_B', 'SKU2', 'CCC')]));
  assert.deepEqual([...lx.listings.keys()].sort(), ['L1', 'L2', 'L3']);
  assert.deepEqual(lx.listingReasons.ids(), []);
  assert.deepEqual(listingList(lx, ix, new Set(['S_A'])).items.map(i => i.marketplaceSkuId), ['L1']);
  // a served listing on a site OUT of scope answers exactly like an id that does not exist (no existence leak)
  assert.equal(listingOne(lx, ix, 'L1', new Set(['S_A'])).state, 'FOUND');
  assert.deepEqual(listingOne(lx, ix, 'L2', new Set(['S_A'])), { state: 'NOT_AVAILABLE' });
  assert.deepEqual(listingOne(lx, ix, 'L2', new Set(['S_A'])), listingOne(lx, ix, 'NO_SUCH', new Set(['S_A'])));
});

test('CT2 raw business-key collision is recorded even when the partner row is later quarantined for another reason', () => {
  // L2 has an unknown SKU (would be filtered by FK); collision with L1 must still be recorded BEFORE that filter.
  const ix = buildShared(shared());
  const lx = buildListings(ix, sites([L('L1', 'S_A', 'SKU1', 'AAA'), L('L2', 'S_A', 'SKU_GONE', 'aaa')]));
  assert.deepEqual(lx.listingReasons.get('L1'), ['LISTING_KEY_COLLISION']);
  assert.deepEqual(lx.listingReasons.get('L2'), ['LISTING_KEY_COLLISION', 'SKU_REF_UNKNOWN']);
  assert.equal(lx.listings.size, 0);
  // same for SKU code: a colliding SKU whose partner has an unknown series
  const ix2 = buildShared(shared({ sku_details: [sku({ sku_id: 'SKU1', sku: 'SYN-001', product_name: 'a', series_id: null, series: null, inventory_condition: 'NEW' }),
    sku({ sku_id: 'SKU9', sku: 'syn-001', product_name: 'b', series_id: 'SER_GONE', series: 'x', inventory_condition: 'NEW' })] }));
  assert.deepEqual(ix2.skuReasons.get('SKU1'), ['SKU_CODE_COLLISION']);
});

test('CT3 every answer is row-order invariant (reverse all six tables)', () => {
  const s = shared({ sku_details: [...shared().sku_details,
    sku({ sku_id: 'SKU1', sku: 'SYN-001', product_name: 'dup', series_id: null, series: null, inventory_condition: 'NEW' }),
    sku({ sku_id: 'SKU3', sku: 'SYN-003', product_name: 'c', series_id: 'SER1', series: 'SYN Series One', inventory_condition: 'new' })],
    product_features: [...shared().product_features, feature({ feature_id: 'F2', series_id: 'SER1', language: 'EN' }), feature({ feature_id: 'F3', series_id: 'SER1', language: 'zh-TW' })] });
  const ls = [L('L1', 'S_A', 'SKU2', 'AAA'), L('L2', 'S_A', 'SKU2', 'BBB'), L('LX', 'S_A', 'SKU2', 'Q'), L('LX', 'S_B', 'SKU2', 'R'), L('L5', 'S_B', 'SKU3', 'Z')];
  const ans = (sh: SharedSnapshot, l: Row[]) => {
    const ix = buildShared(sh); const lx = buildListings(ix, sites(l));
    return JSON.stringify({ list: listSkus(ix, Q, '1'), d: ['SKU1', 'SKU2', 'SKU3'].map(i => skuDetail(ix, i)), f: [featureFor(ix, 'SER1', 'en'), featureFor(ix, 'SER1', 'zh-TW')],
      lo: ['L1', 'L2', 'LX', 'L5'].map(i => [listingOne(lx, ix, i, new Set(['S_A'])), listingOne(lx, ix, i, new Set(['S_A', 'S_B']))]), ll: listingList(lx, ix, new Set(['S_A', 'S_B'])) });
  };
  const a = ans(s, ls);
  const b = ans({ sku_details: rev(s.sku_details), product_series: rev(s.product_series), product_features: rev(s.product_features) }, rev(ls));
  assert.equal(a, b);
});

test('CT4 Handbook: exact series_id + canonical language; ambiguous key refused; missing language NOT_SET (no fallback)', () => {
  const ix = buildShared(shared({ product_features: [feature({ feature_id: 'F1', series_id: 'SER1', language: 'en' }), feature({ feature_id: 'F2', series_id: 'SER1', language: 'zh-TW' }),
    feature({ feature_id: 'F3', series_id: 'SER1', language: 'ja' }), feature({ feature_id: 'F4', series_id: 'SER1', language: ' JA ' })] }));
  assert.equal(featureFor(ix, 'SER1', 'en').state, 'FOUND');
  assert.equal(featureFor(ix, 'SER1', 'EN').state, 'FOUND');                 // canonical form of the same tag
  assert.equal(featureFor(ix, 'SER1', 'en-US').state, 'NOT_SET');            // never falls back to en
  assert.equal(featureFor(ix, 'SER1', 'zh').state, 'NOT_SET');               // never falls back to zh-TW
  assert.equal(featureFor(ix, 'SER1', 'ja').state, 'AMBIGUOUS');
  assert.equal(featureFor(ix, 'SER1', 'not a tag!').state, 'LANGUAGE_INVALID');
  assert.equal(featureFor(ix, 'SER_X', 'en').state, 'SERIES_NOT_AVAILABLE');
  const f = featureFor(ix, 'SER1', 'en');
  if (f.state === 'FOUND') {
    assert.equal(f.item.productTitle, 'SYN title'); assert.equal(f.item.productDescription, 'SYN description'); assert.equal(f.item.genericKeyword, 'syn keyword');
    assert.deepEqual(f.item.bulletPoints, [{ position: 1, text: 'SYN b1' }, { position: 3, text: 'SYN b3' }, { position: 7, text: 'SYN b7' }]);
  }
});

test('CT5 condition is never defaulted: blank / lower-case / number quarantine the SKU and propagate to its listing', () => {
  for (const [v, why] of [[null, 'CONDITION_BLANK'], ['', 'CONDITION_BLANK'], ['new', 'CONDITION_UNKNOWN'], [1, 'CONDITION_TYPE_INVALID']] as const) {
    const ix = buildShared(shared({ sku_details: [sku({ sku_id: 'SKU1', sku: 'SYN-001-NEW', product_name: 'a', series_id: null, series: null, inventory_condition: v })] }));
    const d = skuDetail(ix, 'SKU1'); assert.equal(d.state, 'QUARANTINED'); if (d.state === 'QUARANTINED') assert.deepEqual(d.reasons, [why]);
    assert.deepEqual(buildListings(ix, sites([L('L1', 'S_A', 'SKU1', 'A')])).listingReasons.get('L1'), ['SKU_REF_QUARANTINED']);
  }
});

test('CT6 rows of a DUPLICATE id still take part in business-key checks (raw rows, before PK quarantine)', () => {
  const ix = buildShared(shared());
  for (const order of [false, true]) {
    const ls = [L('LX', 'S_A', 'SKU1', 'AAA'), L('LX', 'S_A', 'SKU1', 'AAA'), L('L9', 'S_A', 'SKU2', ' aaa ')];
    const lx = buildListings(ix, sites(order ? rev(ls) : ls));
    assert.deepEqual(lx.listingReasons.get('L9'), ['LISTING_KEY_COLLISION']);
    assert.ok((lx.listingReasons.get('LX') ?? []).includes('ID_DUPLICATE'));
    assert.equal(lx.listings.size, 0);
  }
  // SKU key as well: duplicate-id listing of SKU1 on S_A + another listing of SKU1 on S_A
  const lx2 = buildListings(ix, sites([L('LY', 'S_A', 'SKU1', 'P'), L('LY', 'S_A', 'SKU1', 'P'), L('L8', 'S_A', 'SKU1', 'Q')]));
  assert.deepEqual(lx2.listingReasons.get('L8'), ['LISTING_SKU_COLLISION']);
});
