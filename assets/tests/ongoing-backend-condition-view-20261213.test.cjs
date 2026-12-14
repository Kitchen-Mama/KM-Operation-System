'use strict';
// AZR-C2 (2026-12-13) - the per-request condition view in 42_ (recoWsApplyConditionView_) matched every forecast row
// without a listing id against EVERY listing (quadratic). It now indexes the New listings once per request.
// This suite proves the change is exact (old vs new function on randomized synthetic rows, then old vs new whole
// handler for full / STOCK_DISPLAY / ONGOING_DISPLAY reads) and bounds the work with a deterministic operation count.
// Synthetic data only; no Live read, no write. Timing is reported, never asserted.
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const H = require('./po-main-core-helpers.cjs');

const BASE = 'b33f0dc28cfa20412519a105243caae9cd8500af';
const GS = 'assets/specs/active/apps-script/';
const baseSrc = name => execFileSync('git', ['show', BASE + ':' + GS + name + '.gs'], { cwd: H.root, encoding: 'utf8', maxBuffer: 64 << 20 }).replace(/\r\n?/g, '\n');
function context(base) {
  const c = H.loadBundle();
  if (base) vm.runInContext(baseSrc('42_api_v1_recommendation_workspace'), c, { filename: '42_base.gs' }); else H.loadGs(c, '42_api_v1_recommendation_workspace');
  H.loadGs(c, '43_api_v1_gap_materialization');
  c.LockService = { getScriptLock: () => ({ hasLock: () => true, tryLock: () => true, releaseLock() {} }) };
  return c;
}
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
function table(rows) { const headers = [...new Set(rows.flatMap(Object.keys))]; return { headers, rows: rows.map(r => headers.map(k => r[k] ?? '')) }; }

// ---- 1. function-level parity on randomized rows ------------------------------------------------------------------
function randomSnapshots(seed) {
  const r = rng(seed), pick = a => a[Math.floor(r() * a.length)];
  const pad = v => pick(['', ' ', '  ']) + v + pick(['', ' ']);            // trimmed equality must still hold
  const cos = ['CO-A', 'CO-B', 'CO-C'], cts = ['US', 'CA'], mks = ['MKT-1', 'MKT-2'], skus = ['SYN-1', 'SYN-2', 'SYN-3', 'SYN-4'];
  const conds = ['NEW', 'new', 'LIKE_NEW', '', 'Like_New', 'OTHER', ' NEW '];
  const listings = [], fc = [];
  const nL = 5 + Math.floor(r() * 40), nF = 5 + Math.floor(r() * 60);
  for (let i = 0; i < nL; i++) listings.push({ marketplace_sku_id: r() < 0.4 ? 'MSK-' + Math.floor(r() * 30) : '', company: pad(pick(cos)), country: pad(pick(cts)),
    marketplace: pad(pick(mks)), sku: pad(pick(skus)), site_sku: 'S' + i, inventory_condition: pick(conds), marketplace_sku_status: pick(['Active', 'inactive']) });
  for (let i = 0; i < nF; i++) fc.push({ marketplace_sku_id: r() < 0.3 ? 'MSK-' + Math.floor(r() * 30) : '', company: pad(pick(cos)), country: pad(pick(cts)),
    marketplace: pad(pick(mks)), sku: pad(pick(skus)), year: 2027, jan: Math.floor(r() * 100), inventory_condition: pick(conds),
    forecast_binding_status: r() < 0.1 ? 'REVIEW_REQUIRED' : '' });
  const other = n => Array.from({ length: n }, (_, i) => ({ company: pick(cos), country: pick(cts), marketplace: pick(mks), sku: pick(skus), inventory_condition: pick(conds), q: i }));
  return { marketplaceSkus: table(listings), fcRegularForecast: table(fc), fcSpecialEvents: table(other(5)), amazonDailySalesSnapshot: table(other(6)),
    amazonWeeklySalesSnapshot: table(other(4)), amazonInventorySnapshot: table(other(7)), warehouses: table([{ warehouse_id: 'WH-1' }]) };
}
test('condition view: the indexed lookup equals the full scan on 400 randomized synthetic snapshot sets (NEW and LIKE_NEW views)', () => {
  const now = context(false), base = context(true);
  for (let seed = 1; seed <= 400; seed++) {
    for (const condition of ['NEW', 'LIKE_NEW', undefined]) {
      const a = { snapshots: randomSnapshots(seed) }, b = { snapshots: randomSnapshots(seed) };
      now.recoWsApplyConditionView_(a, condition); base.recoWsApplyConditionView_(b, condition);
      assert.deepEqual(H.plain(a.snapshots), H.plain(b.snapshots), 'seed ' + seed + ' ' + condition);
      assert.deepEqual(H.plain(a.__rowCache), H.plain(b.__rowCache), 'rowCache seed ' + seed);
      assert.equal(a.__conditionView, b.__conditionView);
      assert.deepEqual(H.plain(a.__conditionRawSnapshots), H.plain(b.__conditionRawSnapshots));
    }
  }
});

// ---- 2. operation count (deterministic; no wall clock) -------------------------------------------------------------
function countStr(c, fn) { const orig = c.recoWsStr_; let n = 0; c.recoWsStr_ = function (v) { n++; return orig(v); }; try { fn(); } finally { c.recoWsStr_ = orig; } return n; }
function scaled(nL, nF) {
  const listings = Array.from({ length: nL }, (_, i) => ({ marketplace_sku_id: '', company: 'CO-' + (i % 3), country: 'US', marketplace: 'MKT-' + (i % 4), sku: 'SYN-' + Math.floor(i / 12), site_sku: 'S' + i, inventory_condition: 'NEW' }));
  const fc = Array.from({ length: nF }, (_, i) => ({ marketplace_sku_id: '', company: 'CO-' + (i % 3), country: 'US', marketplace: 'MKT-' + (i % 4), sku: 'SYN-' + Math.floor(i / 24), year: 2027, jan: 1 }));
  return { snapshots: { marketplaceSkus: table(listings), fcRegularForecast: table(fc) } };
}
test('condition view work grows linearly: string normalisations for 1,800 listings x 3,600 FC rows', () => {
  const now = context(false), base = context(true);
  const nNew = countStr(now, () => now.recoWsApplyConditionView_(scaled(1800, 3600), 'NEW'));
  const nBase = countStr(base, () => base.recoWsApplyConditionView_(scaled(1800, 3600), 'NEW'));
  const nNewHalf = countStr(now, () => now.recoWsApplyConditionView_(scaled(900, 1800), 'NEW'));
  assert(nBase > 20 * nNew, 'base ' + nBase + ' vs indexed ' + nNew);
  assert(nNew < 2.2 * nNewHalf, 'doubling the rows must not much more than double the work: ' + nNewHalf + ' -> ' + nNew);
  process.stdout.write('# recoWsStr_ calls in the condition view: base ' + nBase + ', indexed ' + nNew + ' (half size ' + nNewHalf + ')\n');
});

// ---- 3. whole-handler parity: full monthly, STOCK_DISPLAY and ONGOING_DISPLAY, every scope ----------------------------
function world() {
  const companies = ['KM', 'ResUS', 'ResTW'], scopes = [];
  for (const company of companies) for (const [country, marketplace] of [['US', 'Amazon'], ['US', 'Shopify'], ['CA', 'Amazon']]) scopes.push({ company, country, marketplace });
  const skus = ['SYN-1', 'SYN-2', 'SYN-3'];
  const ms = [];
  scopes.forEach(sc => skus.forEach((s, i) => {
    ms.push({ ...sc, marketplace_sku_id: (sc.company === 'KM' && i === 0) ? 'MSK-' + sc.company + sc.country + sc.marketplace : '', sku: s, site_sku: s + '-' + sc.company + '-' + sc.country,
      inventory_condition: 'NEW', marketplace_sku_status: i === 2 && sc.company === 'ResUS' ? 'inactive' : 'Active', replenishment_model: 'forecast_driven', fulfillment_model: sc.marketplace === 'Shopify' ? 'self_fulfilled' : 'platform_fulfilled' });
    if (i === 1 && sc.company === 'KM') ms.push({ ...sc, marketplace_sku_id: '', sku: s, site_sku: s + '-LN-' + sc.country, inventory_condition: 'LIKE_NEW', marketplace_sku_status: 'Active', replenishment_model: 'forecast_driven', fulfillment_model: 'platform_fulfilled' });
  }));
  const fc = [];
  scopes.forEach(sc => skus.forEach((s, i) => {
    const id = (sc.company === 'KM' && i === 0) ? 'MSK-' + sc.company + sc.country + sc.marketplace : '';
    fc.push({ ...sc, marketplace_sku_id: id, sku: ' ' + s, year: 2026, dec: 20 + i });
    fc.push({ ...sc, marketplace_sku_id: id, sku: s, year: 2027, jan: 100, feb: 90 + i, mar: 80, apr: 40 });
  }));
  const rows = {
    marketplaceSkus: ms,
    marketplaces: scopes.map(sc => ({ ...sc, marketplace_id: sc.company + sc.country + sc.marketplace, fulfillment_model: sc.marketplace === 'Shopify' ? 'self_fulfilled' : 'platform_fulfilled', status: 'active', allocation_priority: 1 })),
    warehouses: [{ warehouse_id: 'F', company: 'ResTW', country: 'CN', is_factory_warehouse: true, is_active: true, warehouse_type: 'FACTORY' },
      { warehouse_id: 'WH', company: 'KM', country: 'US', is_factory_warehouse: false, is_active: true, warehouse_type: '3PL' }],
    overseasInventorySnapshot: skus.map((s, i) => ({ warehouse_id: 'WH', sku: s, wh_available_stock: 15 * i })),
    amazonInventorySnapshot: scopes.filter(sc => sc.marketplace === 'Amazon').flatMap(sc => skus.map((s, i) => ({ ...sc, sku: s, available_qty: 10 + i }))),
    fcRegularForecast: fc,
    purchaseOrderLines: skus.flatMap((s, i) => [0, 1].map(j => ({ purchase_order_line_id: 'L' + i + j, purchase_order_id: 'P' + j, sku: s, company: 'ResTW', ordered_qty: 600, completed_qty: j * 100, shipped_qty: 0,
      requested_qty: 600, supplier_warehouse_id: 'F', km_qty: 200, resus_qty: 200, restw_qty: 200, expected_completion_date: j ? '2027-01-15' : '2026-12-10' }))),
    purchase_orders: [0, 1].map(j => ({ purchase_order_id: 'P' + j, company: 'ResTW', warehouse_id: 'F', order_status: 'issued', expected_completion_date: j ? '2027-01-15' : '2026-12-10' })),
    skuDetails: skus.map(s => ({ sku: s, units_per_carton: 10 })), factoryStock: [], fcTargetRules: [], fcSpecialEvents: [], amazonDailySalesSnapshot: [], replenishmentDemandAllocationRules: [],
    shipments: [], shipmentLines: [], requestOrderLineSources: []
  };
  const names = { marketplaceSkus: 'marketplace_skus', marketplaces: 'marketplaces', warehouses: 'warehouses', overseasInventorySnapshot: 'overseas_inventory_snapshot', factoryStock: 'factory_stock', purchaseOrderLines: 'purchase_order_lines', purchase_orders: 'purchase_orders', fcRegularForecast: 'fc_regular_forecast', replenishmentDemandAllocationRules: 'replenishment_demand_allocation_rules' };
  const writes = [];
  const ss = { getSpreadsheetTimeZone: () => 'Asia/Taipei', getSheetByName(name) { const key = Object.keys(names).find(k => names[k] === name); if (!key) return null; const values = () => { const t = table(rows[key]); return [t.headers, ...t.rows]; };
    const range = { getValues: values, setValues: () => writes.push(name), setValue: () => writes.push(name) };
    return { getLastRow: () => rows[key].length + 1, getLastColumn: () => table(rows[key]).headers.length || 1, getDataRange: () => range, getRange: (r, col, nr, nc) => ({ getValues: () => values().slice(r - 1, r - 1 + nr).map(x => x.slice(col - 1, col - 1 + nc)), setValues: () => writes.push(name), setValue: () => writes.push(name) }),
      appendRow: () => writes.push(name), insertRowsAfter: () => writes.push(name), deleteRow: () => writes.push(name) }; } };
  return { scopes, skus, rows, ss, writes };
}
function run(c, w, scope, sku, readPurpose) {
  const snapshots = Object.fromEntries(Object.entries(w.rows).filter(([k]) => k !== 'purchase_orders').map(([k, r]) => [k, table(r)]));
  const io = { now: () => 0, nextSeq: () => 1, openTarget: () => w.ss, configMonth: () => '2026-12', configDate: () => '2026-12-12', readCanonicalSnapshots: () => ({ snapshots, __poCache: {} }) };
  const payload = { scope: sku ? { ...scope, sku } : scope, pagination: { page: 1, size: 100 } };
  if (readPurpose) { payload.planningProduct = 'ORDER_PLANNING'; payload.readPurpose = readPurpose; }
  return H.plain(c.handleRecommendationWorkspaceGet_({ payload }, io));
}
test('whole handler, base vs indexed: identical envelopes for every scope, SKU and read purpose; no business write', () => {
  const now = context(false), base = context(true), w = world(), before = JSON.stringify(w.rows);
  let compared = 0, ongoingWithSources = 0;
  for (const scope of w.scopes) for (const sku of [null, ...w.skus]) for (const purpose of [null, 'STOCK_DISPLAY', 'ONGOING_DISPLAY']) {
    if (purpose && !sku) continue;
    const a = run(now, w, scope, sku, purpose), b = run(base, w, scope, sku, purpose);
    assert.deepEqual(a, b, JSON.stringify([scope, sku, purpose]));
    if (purpose === 'ONGOING_DISPLAY' && a.success) ongoingWithSources += (a.data.lines || []).filter(l => (l.ongoingTimingSources || []).length).length;
    compared++;
  }
  assert(compared >= 60, 'compared ' + compared);
  assert(ongoingWithSources > 0, 'the fixture must exercise real Ongoing allocation');
  assert.deepEqual(w.writes, []); assert.equal(JSON.stringify(w.rows), before);
  process.stdout.write('# handler envelopes compared: ' + compared + ' (ONGOING lines with dated sources: ' + ongoingWithSources + ')\n');
});

test('the 42_ module stamp moved with the file and is pinned in 01_ and 63_', () => {
  const stamp = /var RECO_WS_BUILD_VERSION_ = "([^"]+)";/.exec(H.read(GS + '42_api_v1_recommendation_workspace.gs'))[1];
  assert.match(stamp, /-CONDVIEWIDX1-SITEDISPLAY1$/);
  for (const f of ['01_router.gs', '63_api_v1_system_health.gs']) assert(H.read(GS + f).includes('"' + stamp + '"'), f);
});
