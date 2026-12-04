'use strict';
// R18-U follow-up (Owner: "Package U's Amazon option fails") - the REAL Site Inventory page in headless Chrome for an Amazon site:
// render the route composer, pick From / To = Amazon / Qty / Service the way the operator does, and let the page save through the real
// 16_ writer (in-memory sheets, as km-walmart-route-browser-r16). The page files come from this tree or from KM_SITE_ROOT (a built site
// folder), so the pre- and post-merge builds run the same steps on their actual bytes. The re-validation after each edit
// (_execFromAvailabilityRefresh_) is the SHIPPED one, not stubbed. No network; fake origin; nothing written outside memory.
//
// Run: node assets/tests/amazon-to-browser-r18u.cjs     (KM_SITE_ROOT=<site dir>; KM_NODE_MODULES -> a node_modules holding playwright)
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { extract } = require('./ad4/extract.cjs');
const repo = path.resolve(__dirname, '../..');
const site = process.env.KM_SITE_ROOT ? path.resolve(process.env.KM_SITE_ROOT) : repo;
const readRepo = rel => fs.readFileSync(path.join(repo, rel), 'utf8');
const readSite = rel => fs.readFileSync(path.join(site, rel), 'utf8');
const runtime = process.env.KM_NODE_MODULES || 'C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1123-915-0_26.1123.915.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules';
const { chromium } = require(require.resolve('playwright', { paths: [runtime] }));
const GS = 'assets/specs/active/apps-script/';
const ORIGIN = 'http://km-amazon.test/';
const SKU = 'SKU-AMZ-1';
let checks = 0, failures = 0; const evidence = {};
function check(name, ok, detail) {
  if (ok) { checks++; console.log('PASS ' + name); }
  else { failures++; console.log('FAIL ' + name + (detail ? '\n  ' + String(detail).slice(0, 700) : '')); }
}

class Sheet {
  constructor(h) { this.data = [h.slice()]; this.writes = 0; }
  getLastRow() { return this.data.length; } getLastColumn() { return this.data[0].length; }
  getDataRange() { return this.getRange(1, 1, this.data.length, this.data[0].length); }
  appendRow(r) { this.writes++; this.data.push(r.slice()); }
  getRange(r, c, nr = 1, nc = 1) { const s = this; return {
    getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => (s.data[r + i - 1] || [])[c + j - 1] ?? '')),
    getValue: () => (s.data[r - 1] || [])[c - 1] ?? '',
    setValue: v => { s.writes++; s.data[r - 1][c - 1] = v; },
    setValues: rows => { s.writes++; rows.forEach((row, i) => row.forEach((v, j) => { s.data[r + i - 1][c + j - 1] = v; })); } }; }
  objects() { return this.data.slice(1).map(row => Object.fromEntries(this.data[0].map((k, i) => [k, row[i]]))); }
}
function server() {
  const c = { console, Proxy }; vm.createContext(c);
  let uu = 0;
  c.Utilities = { getUuid: () => ('U' + (++uu) + '-abcdef0123456789').slice(0, 16) };
  c.LockService = { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) };
  c.jsonResponse_ = o => o;
  for (const f of ['16_shipping_allocation_handlers.gs', '69_api_v1_route_identity_contract.gs']) vm.runInContext(readRepo(GS + f), c, { filename: f });
  vm.runInContext(extract(readRepo(GS + '13_procurement_handlers.gs'), n => ['procurementAppendByHeader_', 'procurementFindRow_', 'procurementNum_'].includes(n), () => false).map(x => x.text).join('\n'), c);
  c.procurementTimestamp_ = () => '2026-12-04 10:00:00';
  const H = new Sheet(c.SHIPPING_ALLOCATION_DRAFTS_HEADERS_FULL_), L = new Sheet(Array.from(c.SHIPPING_ALLOCATION_DRAFT_LINES_HEADERS_).concat(c.SAD_LINE_ETA_TAIL_COLUMNS_));
  const sheets = { shipping_allocation_drafts: H, shipping_allocation_draft_lines: L };
  c.SpreadsheetApp = { getActiveSpreadsheet: () => ({ getSheetByName: n => sheets[n] || null }), flush() {} };
  c.procurementEnsureSheet_ = (s, n) => sheets[n];
  const requests = [];
  const doPost = text => { const body = JSON.parse(text); requests.push(body); if (body.action !== 'upsertShippingAllocationDraftAtomic') return JSON.stringify({ success: false, error: 'Unknown action' }); return JSON.stringify(c.handleUpsertShippingAllocationDraftAtomic_(body)); };
  return { H, L, requests, doPost };
}

const W = (id, type, company, country, marketplace, extra) => Object.assign({ warehouseId: id, warehouseName: id, warehouseCode: id, warehouseType: type, company, country, marketplace, isActive: true }, extra || {});
const WH_ALL = [W('WH-CN-FACTORY', 'FACTORY', 'ResTW', 'CN', '', { isFactoryWarehouse: true }), W('WH-RESUS-US-3PL', '3PL', 'ResUS', 'US', ''),
  W('WH-RESUS-US-FBA-ONT8', 'FBA', 'ResUS', 'US', 'Amazon', { address: 'ONT8' }), W('WH-KM-US-FBA-1', 'FBA', 'KM', 'US', 'Amazon', { address: 'FBA' })];
const SCENARIOS = [
  { name: 'A ResUS/US/Amazon platform site, own Amazon FBA row', fulfil: 'platform_fulfilled', skus: [], whs: WH_ALL },
  { name: 'B ResUS/US/Amazon, NO own Amazon FBA row', fulfil: 'platform_fulfilled', skus: [], whs: WH_ALL.filter(w => !(w.company === 'ResUS' && w.marketplace === 'Amazon')) },
  { name: 'C ResUS/US/Amazon hybrid, SKU self_fulfilled', fulfil: 'hybrid', skus: [{ marketplaceSkuId: 'MS1', sku: SKU, company: 'ResUS', country: 'US', marketplace: 'Amazon', fulfillmentModel: 'self_fulfilled' }], whs: WH_ALL }
];
const PAGE_HTML = '<!doctype html><html><head><meta charset="utf-8"><link rel="icon" href="data:,"></head><body><section id="ops-section">' +
  '<select id="replenCountry"><option value="US" selected>US</option></select>' +
  '<select id="replenMarketplace"><option value="MP-RESUS-AMZ" selected>Amazon</option></select>' +
  '<div class="ir-exec-plan"><div id="shipping-methods-' + SKU + '"></div></div></section></body></html>';

async function runScenario(browser, sc) {
  const srv = server(), errors = [];
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', r => (r.request().url() === ORIGIN ? r.fulfill({ status: 200, contentType: 'text/html', body: PAGE_HTML }) : r.abort()));
  await page.exposeFunction('kmFixtureDoPost', srv.doPost);
  await page.goto(ORIGIN);
  await page.addScriptTag({ content: 'window.KM={lifecycle:{register(){}}};' });
  for (const f of ['assets/js/utils/inventory-compat.js', 'assets/js/core/supply-planning-country-identity.js', 'assets/js/core/supply-planning-active-route-classification.js',
    'assets/js/api/operation-system-db-api.js', 'assets/js/core/method-registry.js', 'assets/js/pages/inventory-replenishment.js']) await page.addScriptTag({ content: readSite(f) });
  await page.evaluate(({ sku, sc }) => {
    window.fixtureModel = {
      getMarketplaces: [{ marketplaceId: 'MP-RESUS-AMZ', company: 'ResUS', country: 'US', marketplace: 'Amazon', fulfillmentModel: sc.fulfil, status: 'active' }],
      getMarketplaceSkus: sc.skus, getShippingAllocationDrafts: [], getShippingAllocationDraftLines: [], getWarehouses: sc.whs
    };
    _irEffectiveWorkspace = () => false; _irReadModel = fixtureModel; _replenDemoOn = () => false;
    window.isOperationDbApiConfigured = () => true;
    const cards = [{ rate_card_id: 'SEA-1', carrier_id: 'C1', origin_country: 'CN', destination_country: 'US', shipping_method: 'sea', last_mile_delivery: '', shipping_method_label: 'Sea', weight_tier: 20, status: 'active' }];
    KM.methodRegistry.adopt(_replenSelectedScope(), KM.DB.adaptInventoryReplenishmentWorkspace({ carrier_rate_cards: cards, carrier_lead_times: [] }));
    _irRouteEtaFor = () => ({ available: false, date: '', text: '--', source: 'NO_LEAD_TIME' });
    _execFromAvailFor_ = () => null;   // factory availability not judged here (as r16); _execFromAvailabilityRefresh_ stays the shipped one
    getReplenishmentData = () => [{ sku, company: 'ResUS', country: 'US', marketplace: 'Amazon', unitsPerCarton: 40 }];
    KM.DB.getApiBaseUrl = () => 'https://script.invalid/exec';
    _kmFetchBounded_ = async (url, init) => new Response(await window.kmFixtureDoPost(init.body), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }, { sku: SKU, sc });
  const host = page.locator('#shipping-methods-' + SKU);
  await page.evaluate(sku => _execRenderEmptyState_(sku), SKU);
  const opts = () => host.locator('select[data-field="destination_warehouse_id"]').first().locator('option').evaluateAll(os => os.map(o => ({ v: o.value, t: o.textContent, d: o.disabled })));
  const out = { scope: await page.evaluate(() => _replenSelectedScope()), before: await opts() };
  let selectError = '';
  try {
    await host.locator('select[data-field="source_warehouse_id"]').first().selectOption('WH-CN-FACTORY');
    out.afterFrom = await opts();
    await host.locator('select[data-field="destination_warehouse_id"]').first().selectOption('MARKETPLACE_DESTINATION:Amazon:US', { timeout: 3000 });
    out.toValue = await host.locator('select[data-field="destination_warehouse_id"]').first().inputValue();
    await host.locator('input[data-field="qty"]').first().fill('40');
    await host.locator('select[data-field="shipping_service"]').first().selectOption({ label: 'Sea' }, { timeout: 3000 });
    await page.waitForTimeout(700);
    await page.waitForFunction(k => !_draftDbInFlight[k] && !_draftDbTimers[k], SKU, { timeout: 15000 });
  } catch (e) { selectError = String(e && e.message || e).split('\n')[0]; }
  out.selectError = selectError;
  out.afterTo = await opts();
  out.model = await page.evaluate(sku => (replenAllocationDraft.bySku[sku] || []).map(r => ({ kind: r.route_kind || '', token: r.destination_token, mkt: r.destination_marketplace, wh: r.destination_warehouse_id, incomplete: r.route_incomplete, state: r.route_save_state || '' })), SKU);
  const h = (srv.requests[0] || {}).header || {};
  out.request = srv.requests.length ? { n: srv.requests.length, intent: h.intent, company: h.company, marketplace: h.marketplace, destination_marketplace: h.destination_marketplace, dest_id: h.recommended_destination_warehouse_id } : null;
  out.saved = srv.H.objects().map(x => ({ marketplace: x.marketplace, destination_marketplace: x.destination_marketplace, dest_id: x.recommended_destination_warehouse_id }));
  out.errors = errors;
  await page.close();
  return out;
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (const sc of SCENARIOS) {
      const o = await runScenario(browser, sc); evidence[sc.name] = o;
      const amz = o.before.find(x => x.v === 'MARKETPLACE_DESTINATION:Amazon:US');
      check(sc.name + ': To offers Amazon, enabled, no disabled entry', !!amz && !amz.d && !o.before.some(x => x.d), JSON.stringify(o.before));
      check(sc.name + ': the operator can select Amazon and finish the route (no select / save error)', !o.selectError && o.toValue === 'MARKETPLACE_DESTINATION:Amazon:US', o.selectError + ' to=' + o.toValue + ' afterFrom=' + JSON.stringify(o.afterFrom));
      check(sc.name + ': the page saves ONE CREATE with destination_marketplace Amazon and no warehouse id; 16_ stores it', !!o.request && o.request.n === 1 && o.request.destination_marketplace === 'Amazon' && o.request.dest_id === '' && o.saved.length === 1 && o.saved[0].destination_marketplace === 'Amazon', JSON.stringify({ r: o.request, s: o.saved, m: o.model }));
      check(sc.name + ': no runtime errors', o.errors.length === 0, o.errors.join(' | '));
    }
  } finally { await browser.close(); }
  if (process.env.KM_JSON) console.log('EVIDENCE_JSON ' + JSON.stringify(evidence));
  console.log('AMAZON_TO_BROWSER_R18U root=' + (process.env.KM_SITE_ROOT ? 'KM_SITE_ROOT' : 'repo') + ' ' + checks + ' passed, ' + failures + ' failed, live_business_writes=0');
  if (failures) process.exitCode = 1;
})().catch(e => { console.error(e); process.exitCode = 1; });
