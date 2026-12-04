'use strict';
// R18-U (Owner, 2026-12-04) - the Walmart To is SHOWN as a disabled "not offered" entry with its reason, never made selectable.
// Display only: eligibility is unchanged (inventory-compat.js platformSkuMode / platformDestinationFor, Owner decision 12).
//
// Everything that decides an outcome is SHIPPED SOURCE, unmodified, in a vm sandbox:
//   candidates     - assets/js/utils/inventory-compat.js IRWarehouse.buildCandidates (+ platformBlocked)
//   picker options - IRWarehouse.buildRoutePickerOptions (via the page's _execRoutePickers_)
//   render / note  - inventory-replenishment.js _execPickerOptionsHtml_ / _execPickerNoteText_ / _execPickerNoteHtml_ / _execEsc
//   collect guard  - inventory-replenishment.js _execBlockedToReason_ (called by _saveAllocationDraftFromDom before the payload)
//
// Run: node assets/tests/walmart-to-blocked-reason-r18u.test.cjs
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), assert = require('node:assert/strict');
const { extract } = require('./ad4/extract.cjs');
const ROOT = path.join(__dirname, '..', '..');
const IR = require(path.join(ROOT, 'assets/js/utils/inventory-compat.js'));
const PAGE = fs.readFileSync(path.join(ROOT, 'assets/js/pages/inventory-replenishment.js'), 'utf8');

let passed = 0, failed = 0;
function test(name, fn) { try { fn(); passed++; console.log('PASS ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n  ' + String(e && e.message || e).split('\n').slice(0, 8).join('\n  ')); } }

// ---- the page's real render functions -----------------------------------------------------------------------------------------------
const PAGE_FNS = ['_execEsc', '_execRoutePickers_', '_execPickerOptionsHtml_', '_execPickerNoteText_', '_execPickerNoteHtml_', '_execBlockedToReason_', '_execWhType'];
const pg = { window: { IRWarehouse: IR.IRWarehouse } };
vm.createContext(pg);
vm.runInContext(extract(PAGE, n => PAGE_FNS.includes(n), () => false).map(x => x.text).join('\n'), pg);

// ---- master data (same shapes as walmart-site-to-option-r17) -----------------------------------------------------------------------
const W = (warehouseId, warehouseType, company, country, marketplace, extra) => Object.assign({ warehouseId, warehouseName: warehouseId, warehouseCode: warehouseId,
  warehouseType, company, country, marketplace, isActive: true }, extra || {});
const MASTER = [
  W('WH-CN-FACTORY', 'FACTORY', 'ResTW', 'CN', '', { isFactoryWarehouse: true }),
  W('WH-RESUS-US-3PL', '3PL', 'ResUS', 'US', ''),
  W('WH-KM-US-3PL', '3PL', 'KM', 'US', ''),
  W('WH-KM-US-WFS-WALMART', 'FBA', 'KM', 'US', 'KM Walmart'),
  W('WH-RESUS-US-WFS-WALMART', 'FBA', 'ResUS', 'US', 'Walmart'),
  W('WH-RESUS-US-WFS-ATL1', 'FBA', 'ResUS', 'US', 'Walmart', { address: 'ATL1' }),
  W('WH-KM-US-WFS-ATL1', 'FBA', 'KM', 'US', 'KM Walmart', { address: 'ATL1' }),
  W('WH-KM-US-FBA-1', 'FBA', 'KM', 'US', 'Amazon', { address: 'FBA' })
];
const site = (company, marketplace, fulfillmentModel) => ({ company, country: 'US', marketplace, fulfillmentModel });
const skuRow = (company, marketplace, sku, fulfillmentModel) => ({ company, country: 'US', marketplace, sku, fulfillmentModel });
const RESW = { company: 'ResUS', country: 'US', marketplace: 'Walmart' };
const KMW = { company: 'KM', country: 'US', marketplace: 'KM Walmart' };
const SITES = [site('KM', 'KM Walmart', 'hybrid'), site('ResUS', 'Walmart', 'hybrid'), site('KM', 'Amazon', 'platform_fulfilled'),
  site('KM', 'Shopify', 'self_fulfilled'), site('KM', 'Newegg', 'self_fulfilled')];
const TXT = {
  SELF: '不可選：此 SKU 在此站點設定為自行出貨',
  MISSING: '不可選：此 SKU 尚未設定此站點的履約方式',
  BLANK: '不可選：此 SKU 的履約方式未明確設定為平台履約',
  CONFLICT: '不可選：此 SKU 在此站點的履約設定互相衝突',
  UNREADABLE: '不可選：SKU 履約設定尚未讀取',
  WH_MISSING: '不可選：主檔缺少此站點的平台倉'
};
// The page's own flow: _execWarehouseCandidates -> _execRoutePickers_ -> _execPickerOptionsHtml_ (the To select's inner HTML).
function page(scope, sku, sites, skus, opts) {
  opts = opts || {};
  const cand = IR.IRWarehouse.buildCandidates(opts.master || MASTER, Object.assign({}, scope, sku == null ? {} : { sku, marketplaces: sites, marketplaceSkus: skus }));
  const p = pg._execRoutePickers_(cand, null, opts.from || 'WH-CN-FACTORY', opts.to || '');
  const html = pg._execPickerOptionsHtml_(p.to, 'To…');
  const options = [...html.matchAll(/<option([^>]*)>([^<]*)<\/option>/g)].slice(1).map(m => ({ attrs: m[1], label: m[2],
    value: (m[1].match(/value="([^"]*)"/) || [])[1], disabled: / disabled(\s|=|$)/.test(m[1]), selected: / selected(\s|=|$)/.test(m[1]), blocked: (m[1].match(/data-wh-blocked="([^"]*)"/) || [])[1] }));
  return { cand, p, html, options, enabled: options.filter(o => !o.disabled).map(o => o.value), disabledOpts: options.filter(o => o.disabled) };
}
const one = (r) => { assert.equal(r.disabledOpts.length, 1, 'exactly one disabled entry:\n' + r.html); return r.disabledOpts[0]; };

// =====================================================================================================================================
test('1 ResUS/Walmart hybrid + SKU self_fulfilled: 3PL enabled, ONE disabled "Walmart" entry with the HYBRID_SKU_SELF text, no token', () => {
  const r = page(RESW, 'SKU-A', SITES, [skuRow('ResUS', 'Walmart', 'SKU-A', 'self_fulfilled')]);
  assert.deepEqual(r.enabled, ['WH-RESUS-US-3PL']);
  const d = one(r);
  assert.deepEqual([d.value, d.blocked, d.label, d.selected], ['', 'HYBRID_SKU_SELF', 'Walmart — ' + TXT.SELF, false]);
  assert.equal(r.html.includes('MARKETPLACE_DESTINATION'), false, 'a blocked entry carries no token and no type');
  assert.equal(/data-wh-(marketplace|company|type|name)="[^"]*"[^>]*disabled|disabled[^>]*data-wh-(marketplace|company|type|name)=/.test(r.html), false);
  assert.deepEqual([r.cand.platformBlocked && r.cand.platformBlocked.reason, r.cand.to.some(t => t.logicalDestination)], ['HYBRID_SKU_SELF', false]);
});
test('2 hybrid SKU unresolved (missing / blank / conflict / unreadable / other value): a disabled entry with its own text, never enabled', () => {
  for (const [skus, text, mode] of [
    [[], TXT.MISSING, 'missing'],
    [[skuRow('ResUS', 'Walmart', 'SKU-A', '')], TXT.BLANK, 'blank'],
    [[skuRow('ResUS', 'Walmart', 'SKU-A', 'self_fulfilled'), skuRow('ResUS', 'Walmart', 'SKU-A', 'platform_fulfilled')], TXT.CONFLICT, 'conflict'],
    [null, TXT.UNREADABLE, 'unreadable'],
    [[skuRow('ResUS', 'Walmart', 'SKU-A', 'wfs')], TXT.BLANK, 'wfs']]) {
    const r = page(RESW, 'SKU-A', SITES, skus), d = one(r);
    assert.deepEqual([mode, d.value, d.blocked, d.label], [mode, '', 'HYBRID_SKU_MODE_UNRESOLVED', 'Walmart — ' + text]);
    assert.deepEqual(r.enabled, ['WH-RESUS-US-3PL'], mode + ' is never a selectable Walmart');
  }
});
test('3 platform SKU but the master lacks the site\'s own platform warehouse: disabled entry with the master-data text', () => {
  const master = MASTER.filter(w => !(w.company === 'ResUS' && w.warehouseType === 'FBA'));
  const r = page(RESW, 'SKU-A', SITES, [skuRow('ResUS', 'Walmart', 'SKU-A', 'platform_fulfilled')], { master }), d = one(r);
  assert.deepEqual([d.value, d.blocked, d.label], ['', 'PLATFORM_WAREHOUSE_MISSING', 'Walmart — ' + TXT.WH_MISSING]);
  assert.equal(r.html.includes('KM Walmart'), false, 'KM\'s rows never stand in');
});
test('4 hidden: site never uses its platform (self), no marketplaces row, no SKU, Amazon site -> no disabled entry, platformBlocked null', () => {
  const cases = [
    page(RESW, 'SKU-A', [site('ResUS', 'Walmart', 'self_fulfilled')], []),
    page(RESW, 'SKU-A', [], []),
    page(RESW, null),
    page({ company: 'KM', country: 'US', marketplace: 'Amazon' }, 'SKU-A', SITES, [])];
  cases.forEach((r, i) => { assert.equal(r.disabledOpts.length, 0, 'case ' + i + '\n' + r.html); assert.equal(r.cand.platformBlocked || null, null, 'case ' + i); });
  assert.deepEqual(cases[3].enabled, ['WH-KM-US-3PL', 'MARKETPLACE_DESTINATION:Amazon:US']);
});
test('5 platform-fulfilled SKU (and a platform_fulfilled site): the enabled Walmart option, token and HTML exactly as before', () => {
  const expected = '<option value="">To…</option>' +
    '<option value="WH-RESUS-US-3PL" data-wh-name="WH-RESUS-US-3PL" data-wh-code="WH-RESUS-US-3PL" data-wh-type="3PL" data-wh-country="US">WH-RESUS-US-3PL</option>' +
    '<option value="MARKETPLACE_DESTINATION:Walmart:US" data-wh-name="Walmart" data-wh-code="" data-wh-type="MARKETPLACE_DESTINATION" data-wh-country="US" data-wh-marketplace="Walmart" data-wh-company="ResUS">Walmart</option>';
  for (const [sites, skus] of [[SITES, [skuRow('ResUS', 'Walmart', 'SKU-A', 'platform_fulfilled')]], [[site('ResUS', 'Walmart', 'platform_fulfilled')], []]]) {
    const r = page(RESW, 'SKU-A', sites, skus);
    assert.equal(r.html, expected);
    assert.equal(r.cand.platformBlocked || null, null);
    const s = page(RESW, 'SKU-A', sites, skus, { to: 'MARKETPLACE_DESTINATION:Walmart:US' });
    assert.deepEqual([s.p.selectedToId, s.options.filter(o => o.selected).map(o => o.value), s.p.toNote], ['MARKETPLACE_DESTINATION:Walmart:US', ['MARKETPLACE_DESTINATION:Walmart:US'], null]);
  }
});
test('6 a saved Walmart token on a SKU that is now self_fulfilled: not selected, select blank, the existing STALE note, nothing re-inserted', () => {
  const r = page(RESW, 'SKU-A', SITES, [skuRow('ResUS', 'Walmart', 'SKU-A', 'self_fulfilled')], { to: 'MARKETPLACE_DESTINATION:Walmart:US' });
  assert.deepEqual([r.p.selectedToId, r.p.toNote && r.p.toNote.state, r.p.toNote && r.p.toNote.reason], ['', 'STALE', 'NOT_A_CANDIDATE']);
  assert.equal(r.options.some(o => o.selected), false);
  assert.equal(r.html.includes('MARKETPLACE_DESTINATION:Walmart:US'), false);
  one(r);
});
test('7 the disabled entry cannot become a destination: rendered disabled, never selected, not a legal To, and the collect guard blanks it', () => {
  const r = page(RESW, 'SKU-A', SITES, [skuRow('ResUS', 'Walmart', 'SKU-A', 'self_fulfilled')], { to: '' }), d = one(r);
  assert.deepEqual([d.disabled, d.selected, r.p.toEmpty, r.p.selectedToId], [true, false, false, '']);
  assert.equal(r.p.to.filter(o => !o.disabled).some(o => o.value === ''), false);
  // the page's guard, on a select whose selected option is the blocked entry (forced by a script or an old browser)
  assert.equal(typeof pg._execBlockedToReason_, 'function', '_execBlockedToReason_ exists');
  const opt = (attrs, disabled) => ({ disabled: !!disabled, getAttribute: k => (k in attrs ? attrs[k] : null), hasAttribute: k => k in attrs });
  const sel = (o) => ({ options: [opt({}), opt({ 'data-wh-type': '3PL' }), o], selectedIndex: 2 });
  assert.equal(pg._execBlockedToReason_(sel(opt({ 'data-wh-blocked': 'HYBRID_SKU_SELF' }, true))), 'HYBRID_SKU_SELF');
  assert.equal(pg._execBlockedToReason_(sel(opt({ 'data-wh-blocked': 'HYBRID_SKU_SELF' }, false))), 'HYBRID_SKU_SELF', 'the attribute alone is enough');
  assert.equal(pg._execBlockedToReason_({ options: [opt({}), opt({ 'data-wh-type': '3PL' })], selectedIndex: 1 }), '');
  assert.equal(pg._execBlockedToReason_(null), '');
  // ... and the collect calls it BEFORE the destination payload is built, blanking value, name, type and code
  const body = extract(PAGE, n => n === '_saveAllocationDraftFromDom', () => false).map(x => x.text).join('\n');
  const g = body.indexOf('_execBlockedToReason_('), p = body.indexOf('resolveDestinationPayload(');
  assert(g > 0 && p > g, 'guard precedes resolveDestinationPayload');
  assert.match(body.slice(g, p), /destRawValue = ''[^\n]*destination = ''[^\n]*destType = ''[^\n]*destinationCode = ''/);
});
test('7b a site whose ONLY To would be the blocked platform: select disabled (toEmpty) and the note says why, not "no destination"', () => {
  const master = MASTER.filter(w => w.warehouseId !== 'WH-RESUS-US-3PL');
  const r = page(RESW, 'SKU-A', SITES, [skuRow('ResUS', 'Walmart', 'SKU-A', 'self_fulfilled')], { master });
  assert.deepEqual([r.p.toEmpty, r.p.toNote && r.p.toNote.state, r.p.toNote && r.p.toNote.reason], [true, 'BLOCKED', 'HYBRID_SKU_SELF']);
  const note = pg._execPickerNoteHtml_(r.p.toNote, r.p.toEmpty, 'to');
  assert.match(note, /data-state="BLOCKED"/); assert.match(note, /exec-from-check--unusable/);
  assert(note.includes('Walmart — ' + TXT.SELF), note);
});
test('8 never mixed: KM shows only "KM Walmart", ResUS only "Walmart"; Amazon sites get no Walmart entry; Walmart sites never Amazon', () => {
  const k = page(KMW, 'SKU-A', SITES, [skuRow('KM', 'KM Walmart', 'SKU-A', 'self_fulfilled')]), kd = one(k);
  assert.equal(kd.label, 'KM Walmart — ' + TXT.SELF); assert.deepEqual(k.enabled, ['WH-KM-US-3PL']);
  const r = page(RESW, 'SKU-A', SITES, [skuRow('ResUS', 'Walmart', 'SKU-A', 'self_fulfilled'), skuRow('KM', 'KM Walmart', 'SKU-A', 'platform_fulfilled')]);
  assert.equal(one(r).label.startsWith('Walmart — '), true); assert.equal(r.html.includes('KM Walmart'), false, 'ResUS never borrows KM\'s platform SKU row');
  const kp = page(KMW, 'SKU-A', SITES, [skuRow('KM', 'KM Walmart', 'SKU-A', 'platform_fulfilled'), skuRow('ResUS', 'Walmart', 'SKU-A', 'self_fulfilled')]);
  assert.deepEqual([kp.enabled, kp.disabledOpts.length], [['WH-KM-US-3PL', 'MARKETPLACE_DESTINATION:KM Walmart:US'], 0]);
  const a = page({ company: 'KM', country: 'US', marketplace: 'Amazon' }, 'SKU-A', SITES, [skuRow('KM', 'Amazon', 'SKU-A', 'self_fulfilled')]);
  assert.equal(/walmart/i.test(a.html), false);
  for (const x of [k, r, kp]) assert.equal(/amazon/i.test(x.html), false);
});
test('9 other sites unchanged: Shopify / Newegg (self) render exactly the 3PL list, no disabled entry', () => {
  for (const mkt of ['Shopify', 'Newegg']) {
    const r = page({ company: 'KM', country: 'US', marketplace: mkt }, 'SKU-A', SITES, []);
    assert.equal(r.html, '<option value="">To…</option><option value="WH-KM-US-3PL" data-wh-name="WH-KM-US-3PL" data-wh-code="WH-KM-US-3PL" data-wh-type="3PL" data-wh-country="US">WH-KM-US-3PL</option>');
    assert.equal(r.cand.platformBlocked || null, null);
  }
});
test('10 the candidate contract is unchanged: platformBlocked never adds to cand.to, and the From list is untouched', () => {
  const skus = [skuRow('ResUS', 'Walmart', 'SKU-A', 'self_fulfilled')];
  const c = IR.IRWarehouse.buildCandidates(MASTER, Object.assign({}, RESW, { sku: 'SKU-A', marketplaces: SITES, marketplaceSkus: skus }));
  assert.deepEqual(c.to.map(t => t.warehouseId), ['WH-RESUS-US-3PL']);
  assert.deepEqual(c.from.map(t => t.warehouseId), ['WH-CN-FACTORY', 'WH-RESUS-US-3PL']);
  assert.equal(typeof IR.IRWarehouse.PLATFORM_REASON_TEXT, 'object');
});

// ---- review r1 (APPROVE WITH NITS) --------------------------------------------------------------------------------------------------
test('11 a hybrid site with NO platform warehouse in the master ("Target") shows no SKU-mode entry for a self / unresolved SKU (hidden)', () => {
  const TARGET = { company: 'KM', country: 'US', marketplace: 'Target' };
  const sites = SITES.concat([site('KM', 'Target', 'hybrid')]);
  for (const skus of [[skuRow('KM', 'Target', 'SKU-A', 'self_fulfilled')], [], null]) {
    const r = page(TARGET, 'SKU-A', sites, skus);
    assert.deepEqual([r.disabledOpts.length, r.cand.platformBlocked || null, r.enabled], [0, null, ['WH-KM-US-3PL']], r.html);
    assert.equal(/Target —|Walmart/.test(r.html), false);
  }
  // the approved table row stays: a platform SKU at a site whose platform warehouse is missing is the master gap, and is shown
  const p = page(TARGET, 'SKU-A', sites, [skuRow('KM', 'Target', 'SKU-A', 'platform_fulfilled')]), d = one(p);
  assert.deepEqual([d.blocked, d.label], ['PLATFORM_WAREHOUSE_MISSING', 'Target — ' + TXT.WH_MISSING]);
  // and the ResUS Walmart self SKU still shows its reason: its site HAS platform warehouses (same filter as platformDestinationFor)
  assert.equal(one(page(RESW, 'SKU-A', SITES, [skuRow('ResUS', 'Walmart', 'SKU-A', 'self_fulfilled')])).blocked, 'HYBRID_SKU_SELF');
  // the other company's platform rows never count for this site
  const onlyKm = MASTER.filter(w => !(w.company === 'ResUS' && w.warehouseType === 'FBA'));
  assert.equal(page(RESW, 'SKU-A', SITES, [skuRow('ResUS', 'Walmart', 'SKU-A', 'self_fulfilled')], { master: onlyKm }).disabledOpts.length, 0);
});

// The REAL collector (_saveAllocationDraftFromDom) on a minimal DOM row; only its persistence side effects and id minting are stubbed.
function collectWithTo(toOptions, selectedIndex) {
  const COLLECT_FNS = ['_saveAllocationDraftFromDom', '_execBlockedToReason_', '_isRouteComplete', '_irCanonicalDateOrBlank_', '_irIsComposerEl_', '_irComposerKind_', '_irRouteProvenanceOf_', '_irRouteSignature_'];
  const c = { console, window: { IRWarehouse: IR.IRWarehouse, IRDraft: IR.IRDraft, KM: {} } };
  vm.createContext(c);
  vm.runInContext(extract(PAGE, n => COLLECT_FNS.includes(n), n => ['REPLEN_TARGET_DAYS', 'replenAllocationDraft', 'IR_ISO_DATE_RE_'].includes(n)).map(x => x.text).join('\n'), c);
  let seq = 0; const touched = [], persisted = [];
  Object.assign(c, { _replenCtx: () => ({ company: 'ResUS', country: 'US', marketplace: 'Walmart' }), _persistAllocationDraft: () => persisted.push(1), _scheduleDraftDbPersist: () => {},
    _irMarkRouteTouched_: (s, id) => touched.push(id), _newDraftLineId: () => 'L' + (++seq), _newRouteInstanceId: () => 'CRI-' + (++seq), _irIsHistoricalDraft_: () => false,
    _execSyncEmptyState_: () => {}, _irRouteCancelHeld_: () => false });
  const node = (attrs, extra) => Object.assign({ attrs: Object.assign({}, attrs), getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
    setAttribute(k, v) { this.attrs[k] = String(v); }, removeAttribute(k) { delete this.attrs[k]; }, hasAttribute(k) { return k in this.attrs; } }, extra || {});
  const opt = (value, attrs, disabled) => node(Object.assign({ value }, attrs), { value, disabled: !!disabled });
  const select = (options, idx) => node({}, { options, selectedIndex: idx, value: options[idx] ? options[idx].value : '' });
  const fields = {
    source_warehouse_id: select([opt(''), opt('WH-CN-FACTORY', { 'data-wh-name': 'WH-CN-FACTORY', 'data-wh-code': 'WH-CN-FACTORY', 'data-wh-type': 'FACTORY' })], 1),
    destination_warehouse_id: select(toOptions, selectedIndex),
    shipping_method: node({}, { value: 'sea' }), qty: node({}, { value: '40' }), last_mile_delivery: node({}, { value: '' })
  };
  const row = node({ 'data-route-provenance': 'USER_EXPLICIT_ADD_ROUTE' }, { className: 'exec-route-row', parentNode: null,
    querySelector(sel) { const m = /data-field="([^"]+)"/.exec(sel); return (m && fields[m[1]]) || null; } });
  c.document = { getElementById: id => (id === 'shipping-methods-SKU-A' ? { querySelectorAll: () => [row] } : null) };
  c._saveAllocationDraftFromDom('SKU-A');
  const rows = vm.runInContext('replenAllocationDraft.bySku["SKU-A"] || []', c);
  assert.equal(rows.length, 1, 'one route collected'); return { r: rows[0], touched, persisted };
}
const TO_3PL = () => ({ value: 'WH-RESUS-US-3PL', attrs: { 'data-wh-name': 'WH-RESUS-US-3PL', 'data-wh-code': 'WH-RESUS-US-3PL', 'data-wh-type': '3PL', 'data-wh-country': 'US' } });
function toOpts(extra) {
  const mk = (o, disabled) => Object.assign({ value: o.value, disabled: !!disabled, attrs: Object.assign({ value: o.value }, o.attrs || {}),
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }, hasAttribute(k) { return k in this.attrs; } });
  return [mk({ value: '' }), mk(TO_3PL()), mk(extra.o, extra.disabled)];
}
test('7c the REAL collector on a To select forced onto the blocked entry: no destination at all (token, warehouse id, marketplace, type, code)', () => {
  const blockedAsRendered = { o: { value: '', attrs: { 'data-wh-blocked': 'HYBRID_SKU_SELF' } }, disabled: true };
  // a tampered / older-build entry that still carries the token and the logical type, but is marked blocked
  const blockedWithToken = { o: { value: 'MARKETPLACE_DESTINATION:Walmart:US', attrs: { 'data-wh-blocked': 'HYBRID_SKU_SELF', 'data-wh-name': 'Walmart', 'data-wh-type': 'MARKETPLACE_DESTINATION', 'data-wh-marketplace': 'Walmart', 'data-wh-company': 'ResUS', 'data-wh-country': 'US' } }, disabled: true };
  for (const x of [blockedAsRendered, blockedWithToken]) {
    const { r } = collectWithTo(toOpts(x), 2);
    assert.deepEqual([r.destination_token, r.destination_warehouse_id, r.destination_marketplace || '', r.destination_type, r.destination_warehouse_code, r.destination],
      ['', '', '', '', '', ''], JSON.stringify(r));
    assert.equal(r.route_incomplete, true, 'a route with no To is never complete, so it is never written');
  }
  // controls: the same token WITHOUT the blocked mark is collected as the logical Walmart (the guard is what removed it above) ...
  const { r: ok } = collectWithTo(toOpts({ o: { value: 'MARKETPLACE_DESTINATION:Walmart:US', attrs: blockedWithToken.o.attrs && Object.fromEntries(Object.entries(blockedWithToken.o.attrs).filter(([k]) => k !== 'data-wh-blocked')) } }), 2);
  assert.deepEqual([ok.destination_token, ok.destination_marketplace, ok.destination_type], ['MARKETPLACE_DESTINATION:Walmart:US', 'Walmart', 'MARKETPLACE_DESTINATION']);
  // ... and a real 3PL choice is unaffected
  const { r: w } = collectWithTo(toOpts(blockedAsRendered), 1);
  assert.deepEqual([w.destination_token, w.destination_warehouse_id, w.destination_marketplace || '', w.route_incomplete], ['WH-RESUS-US-3PL', 'WH-RESUS-US-3PL', '', false]);
});

console.log('WALMART_TO_BLOCKED_REASON_R18U ' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exitCode = 1;
