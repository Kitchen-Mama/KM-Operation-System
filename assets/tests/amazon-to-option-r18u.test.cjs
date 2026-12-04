'use strict';
// R18-U follow-up (Owner report: "Package U's Amazon option fails") - the Amazon logical To through the REAL builder, render and collect.
// Runs on this tree, or on any built site via KM_SITE_ROOT (e.g. a Sandbox frontend overlay's site/ folder), so a pre- and post-merge
// build can be compared on their actual bytes. Read-only; no network, no write.
//
//   candidates  - assets/js/utils/inventory-compat.js IRWarehouse.buildCandidates (+ platformBlocked when present)
//   pickers     - IRWarehouse.buildRoutePickerOptions via the page's _execRoutePickers_ / _execPickerOptionsHtml_
//   collect     - the page's real _saveAllocationDraftFromDom on a minimal DOM row (side effects stubbed)
//
// Run: node assets/tests/amazon-to-option-r18u.test.cjs            (KM_SITE_ROOT=<site dir> to test a build; KM_JSON=1 prints the option lists)
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), assert = require('node:assert/strict');
const { extract } = require('./ad4/extract.cjs');
const ROOT = process.env.KM_SITE_ROOT ? path.resolve(process.env.KM_SITE_ROOT) : path.join(__dirname, '..', '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const IR = (() => { const m = { exports: {} }; vm.runInNewContext(read('assets/js/utils/inventory-compat.js'), { module: m, exports: m.exports, console }); return m.exports; })();
const PAGE = read('assets/js/pages/inventory-replenishment.js');

let passed = 0, failed = 0; const dump = {};
function test(name, fn) { try { fn(); passed++; console.log('PASS ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n  ' + String(e && e.message || e).split('\n').slice(0, 8).join('\n  ')); } }

const PAGE_FNS = ['_execEsc', '_execRoutePickers_', '_execPickerOptionsHtml_', '_execWhType', '_execBlockedToReason_'];
const pg = { window: { IRWarehouse: IR.IRWarehouse } };
vm.createContext(pg);
vm.runInContext(extract(PAGE, n => PAGE_FNS.includes(n), () => false).map(x => x.text).join('\n'), pg);

const W = (warehouseId, warehouseType, company, country, marketplace, extra) => Object.assign({ warehouseId, warehouseName: warehouseId, warehouseCode: warehouseId,
  warehouseType, company, country, marketplace, isActive: true }, extra || {});
const MASTER = [
  W('WH-CN-FACTORY', 'FACTORY', 'ResTW', 'CN', '', { isFactoryWarehouse: true }),
  W('WH-RESUS-US-3PL', '3PL', 'ResUS', 'US', ''), W('WH-KM-US-3PL', '3PL', 'KM', 'US', ''), W('WH-KM-DE-3PL', '3PL', 'KM', 'DE', ''),
  W('WH-RESUS-US-FBA-ONT8', 'FBA', 'ResUS', 'US', 'Amazon', { address: 'ONT8' }),
  W('WH-KM-US-FBA-1', 'FBA', 'KM', 'US', 'Amazon', { address: 'FBA' }),
  W('WH-RESUS-US-WFS-WALMART', 'FBA', 'ResUS', 'US', 'Walmart')
];
const site = (company, marketplace, fulfillmentModel, country) => ({ company, country: country || 'US', marketplace, fulfillmentModel });
const skuRow = (company, marketplace, sku, fulfillmentModel, country) => ({ company, country: country || 'US', marketplace, sku, fulfillmentModel });
const SITES = [site('ResUS', 'Amazon', 'platform_fulfilled'), site('KM', 'Amazon', 'hybrid'), site('ResUS', 'Walmart', 'hybrid'), site('KM', 'Amazon', 'platform_fulfilled', 'DE')];

// the page's flow for one row: _execWarehouseCandidates (scope + sku + marketplaces + marketplaceSkus) -> pickers -> To select HTML
function page(scope, sku, skus, opts) {
  opts = opts || {};
  const cand = IR.IRWarehouse.buildCandidates(opts.master || MASTER, Object.assign({}, scope, sku == null ? {} : { sku, marketplaces: SITES, marketplaceSkus: skus }));
  const p = pg._execRoutePickers_(cand, null, 'WH-CN-FACTORY', opts.to || '');
  const html = pg._execPickerOptionsHtml_(p.to, 'To…');
  const options = [...html.matchAll(/<option([^>]*)>([^<]*)<\/option>/g)].slice(1).map(m => ({ value: (m[1].match(/value="([^"]*)"/) || [])[1], label: m[2],
    disabled: / disabled(\s|=|$)/.test(m[1]), selected: / selected(\s|=|$)/.test(m[1]), type: (m[1].match(/data-wh-type="([^"]*)"/) || [])[1] || '' }));
  return { cand, p, html, options };
}
const AMZ = (company, country) => ({ company, country: country || 'US', marketplace: 'Amazon' });
const list = r => r.options.map(o => (o.disabled ? '[disabled] ' : '') + o.value + ' | ' + o.label);

const CASES = [
  ['A ResUS/US/Amazon platform site, SKU has an own Amazon FBA warehouse', AMZ('ResUS'), 'SKU-A', [], {}, 'MARKETPLACE_DESTINATION:Amazon:US', ['WH-RESUS-US-3PL']],
  ['B ResUS/US/Amazon, NO own Amazon FBA warehouse in the master (Decision B: the one Amazon logical To is still offered)', AMZ('ResUS'), 'SKU-A', [], { master: MASTER.filter(w => !(w.company === 'ResUS' && w.marketplace === 'Amazon')) }, 'MARKETPLACE_DESTINATION:Amazon:US', ['WH-RESUS-US-3PL']],
  ['C KM/US/Amazon hybrid site, SKU self_fulfilled (Amazon is not judged per SKU)', AMZ('KM'), 'SKU-A', [skuRow('KM', 'Amazon', 'SKU-A', 'self_fulfilled')], {}, 'MARKETPLACE_DESTINATION:Amazon:US', ['WH-KM-US-3PL']],
  ['D KM/US/Amazon hybrid site, SKU platform_fulfilled', AMZ('KM'), 'SKU-A', [skuRow('KM', 'Amazon', 'SKU-A', 'platform_fulfilled')], {}, 'MARKETPLACE_DESTINATION:Amazon:US', ['WH-KM-US-3PL']],
  ['E KM/US/Amazon, marketplace_skus unreadable (null)', AMZ('KM'), 'SKU-A', null, {}, 'MARKETPLACE_DESTINATION:Amazon:US', ['WH-KM-US-3PL']],
  ['F KM/DE/Amazon (EU country token)', AMZ('KM', 'DE'), 'SKU-A', [], {}, 'MARKETPLACE_DESTINATION:Amazon:DE', ['WH-KM-DE-3PL']],
  ['G ResUS/US/Amazon without a SKU (card-level call)', AMZ('ResUS'), null, [], {}, 'MARKETPLACE_DESTINATION:Amazon:US', ['WH-RESUS-US-3PL']]
];
for (const [name, scope, sku, skus, opts, token, whs] of CASES) {
  test(name + ': Amazon offered, enabled, selectable; no disabled entry', () => {
    const r = page(scope, sku, skus, opts); dump[name] = list(r);
    assert.deepEqual(r.options.filter(o => !o.disabled).map(o => o.value), whs.concat([token]), r.html);
    assert.equal(r.options.filter(o => o.disabled).length, 0, 'an Amazon site never shows a disabled entry');
    const a = r.options.find(o => o.value === token);
    assert.deepEqual([a.label, a.type, a.disabled], ['Amazon', 'MARKETPLACE_DESTINATION', false]);
    const s = page(scope, sku, skus, Object.assign({}, opts, { to: token }));
    assert.deepEqual([s.p.selectedToId, s.p.toNote, s.options.filter(o => o.selected).map(o => o.value)], [token, null, [token]]);
    assert.equal(r.cand.platformBlocked == null, true);
  });
}

// The REAL collector, To select standing on the Amazon option exactly as rendered.
test('H the real collector keeps the chosen Amazon logical To (token, marketplace Amazon, no warehouse id), route complete', () => {
  const r = page(AMZ('ResUS'), 'SKU-A', [], { to: 'MARKETPLACE_DESTINATION:Amazon:US' });
  const html = r.html, opts = [...html.matchAll(/<option([^>]*)>([^<]*)<\/option>/g)].map(m => {
    const attrs = {}; for (const a of m[1].matchAll(/([a-z-]+)="([^"]*)"/g)) attrs[a[1]] = a[2];
    return { value: attrs.value || '', disabled: / disabled(\s|=|$)/.test(m[1]), attrs, getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }, hasAttribute(k) { return k in this.attrs; } };
  });
  const idx = opts.findIndex(o => o.value === 'MARKETPLACE_DESTINATION:Amazon:US');
  const COLLECT_FNS = ['_saveAllocationDraftFromDom', '_execBlockedToReason_', '_isRouteComplete', '_irCanonicalDateOrBlank_', '_irIsComposerEl_', '_irComposerKind_', '_irRouteProvenanceOf_', '_irRouteSignature_'];
  const c = { console, window: { IRWarehouse: IR.IRWarehouse, IRDraft: IR.IRDraft, KM: {} } };
  vm.createContext(c);
  vm.runInContext(extract(PAGE, n => COLLECT_FNS.includes(n), n => ['REPLEN_TARGET_DAYS', 'replenAllocationDraft', 'IR_ISO_DATE_RE_'].includes(n)).map(x => x.text).join('\n'), c);
  let seq = 0;
  Object.assign(c, { _replenCtx: () => ({ company: 'ResUS', country: 'US', marketplace: 'Amazon' }), _persistAllocationDraft() {}, _scheduleDraftDbPersist() {}, _irMarkRouteTouched_() {},
    _newDraftLineId: () => 'L' + (++seq), _newRouteInstanceId: () => 'CRI-' + (++seq), _irIsHistoricalDraft_: () => false, _execSyncEmptyState_() {}, _irRouteCancelHeld_: () => false });
  const node = (attrs, extra) => Object.assign({ attrs: Object.assign({}, attrs), getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
    setAttribute(k, v) { this.attrs[k] = String(v); }, removeAttribute(k) { delete this.attrs[k]; }, hasAttribute(k) { return k in this.attrs; } }, extra || {});
  const fromOpts = [node({ value: '' }, { value: '' }), node({ value: 'WH-CN-FACTORY', 'data-wh-name': 'WH-CN-FACTORY', 'data-wh-code': 'WH-CN-FACTORY', 'data-wh-type': 'FACTORY' }, { value: 'WH-CN-FACTORY' })];
  const fields = { source_warehouse_id: node({}, { options: fromOpts, selectedIndex: 1, value: 'WH-CN-FACTORY' }),
    destination_warehouse_id: node({}, { options: opts, selectedIndex: idx, value: opts[idx].value }),
    shipping_method: node({}, { value: 'sea' }), qty: node({}, { value: '40' }), last_mile_delivery: node({}, { value: '' }) };
  const row = node({ 'data-route-provenance': 'USER_EXPLICIT_ADD_ROUTE' }, { className: 'exec-route-row', parentNode: null,
    querySelector(sel) { const m = /data-field="([^"]+)"/.exec(sel); return (m && fields[m[1]]) || null; } });
  c.document = { getElementById: id => (id === 'shipping-methods-SKU-A' ? { querySelectorAll: () => [row] } : null) };
  c._saveAllocationDraftFromDom('SKU-A');
  const got = vm.runInContext('replenAllocationDraft.bySku["SKU-A"][0]', c);
  dump['H collect'] = [JSON.stringify({ token: got.destination_token, wh: got.destination_warehouse_id, mkt: got.destination_marketplace, type: got.destination_type, incomplete: got.route_incomplete })];
  assert.deepEqual([got.destination_token, got.destination_warehouse_id, got.destination_marketplace, got.destination_type, got.route_incomplete],
    ['MARKETPLACE_DESTINATION:Amazon:US', '', 'Amazon', 'MARKETPLACE_DESTINATION', false], JSON.stringify(got));
});

if (process.env.KM_JSON) console.log('OPTIONS_JSON ' + JSON.stringify(dump));
console.log('AMAZON_TO_OPTION_R18U root=' + (process.env.KM_SITE_ROOT ? 'KM_SITE_ROOT' : 'repo') + ' ' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exitCode = 1;
