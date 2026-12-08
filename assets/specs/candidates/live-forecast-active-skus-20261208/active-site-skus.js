// LIVE-FORECAST-ACTIVE-SKUS-20261208: authoring catalog, independent of forecast year.
var _fcActiveSkuCatalog_ = { generation: 0, data: null, flight: null };
function _fcActiveSkuDemo_() {
  return !!(window.KM && window.KM.DemoData && window.KM.DemoData.isEnabled && window.KM.DemoData.isEnabled());
}
function _fcActiveSkuHistorical_() { return typeof _evtEditingActive_ === 'function' && _evtEditingActive_(); }
function _fcActiveSkuReset_() {
  _fcActiveSkuCatalog_ = { generation: _fcActiveSkuCatalog_.generation + 1, data: null, flight: null };
}
function _fcActiveSkuNeeded_() { return !_fcActiveSkuDemo_() && !_fcActiveSkuHistorical_() && !_fcActiveSkuCatalog_.data; }
function _fcActiveSkuLoad_() {
  if (!_fcActiveSkuNeeded_()) return Promise.resolve();
  var state = _fcActiveSkuCatalog_;
  if (state.flight) return state.flight;
  state.flight = Promise.resolve().then(function () {
    var api = window.KM && window.KM.api;
    if (!api || typeof api.getWorkspace !== 'function') throw new Error('Site Inventory SKU reader is unavailable.');
    // This main version exposes Site Inventory through this existing workspace, not siteInventory.getAll.
    return api.getWorkspace('inventoryReplenishment', { only: ['marketplaces', 'marketplace_skus'], include: { summary: false } });
  }).then(function (env) {
    if (_fcActiveSkuCatalog_ !== state) throw new Error('Site Inventory SKU read was superseded. Reopen the builder.');
    var data = env && env.data;
    if (!env || env.success !== true || !data || !Array.isArray(data.marketplaces) || !Array.isArray(data.marketplace_skus)) {
      throw new Error('Site Inventory SKU list could not be read. Nothing was created.');
    }
    if (!data.capped || data.capped.marketplaces !== false || data.capped.marketplace_skus !== false) {
      throw new Error('Site Inventory SKU list is incomplete. Nothing was created.');
    }
    var DB = window.KM.DB;
    if (!DB || typeof DB.adaptInventoryReplenishmentWorkspace !== 'function') throw new Error('Site Inventory SKU adapter is unavailable.');
    var adapted = DB.adaptInventoryReplenishmentWorkspace(data);
    if (!adapted || !Array.isArray(adapted.getMarketplaces) || !Array.isArray(adapted.getMarketplaceSkus)) throw new Error('Site Inventory SKU list is invalid.');
    state.data = { marketplaces: adapted.getMarketplaces, rows: adapted.getMarketplaceSkus };
  }).then(function () { state.flight = null; }, function (error) { state.flight = null; throw error; });
  return state.flight;
}
function _fcActiveSkuMarketplaces_() {
  if (_fcActiveSkuDemo_() || _fcActiveSkuHistorical_()) return _fcGetMarketplaces();
  return _fcActiveSkuCatalog_.data ? _fcActiveSkuCatalog_.data.marketplaces : [];
}
function _fcActiveSkuRows_(site) {
  function key(v) { return String(v == null ? '' : v).trim().toUpperCase(); }
  if (!site || !key(site.company) || !key(site.country) || !key(site.marketplace)) return [];
  var data = _fcActiveSkuCatalog_.data;
  if (!data && !_fcActiveSkuDemo_()) return [];
  var DB = window.KM && window.KM.DB;
  var rows = data ? data.rows : (DB && DB.getMarketplaceSkus ? DB.getMarketplaceSkus() : []);
  var markets = data ? data.marketplaces : _fcGetMarketplaces();
  var matches = markets.filter(function (m) {
    return key(m.company) === key(site.company) && key(m.country) === key(site.country) && key(m.marketplace) === key(site.marketplace);
  });
  if (matches.length !== 1) return [];
  var mid = String(matches[0].marketplaceId || '').trim();
  return rows.filter(function (r) {
    // Exactly Site Inventory's lifecycle rule: blank/other statuses remain eligible; two explicit exclusions.
    if (/^(inactive|discontinued)$/i.test(String(r.marketplaceSkuStatus || '').trim())) return false;
    if (!String(r.sku || '').trim()) return false;
    if (r.marketplaceId) return !!mid && String(r.marketplaceId) === mid;
    return key(r.company) === key(site.company) && key(r.country) === key(site.country) && key(r.marketplace) === key(site.marketplace);
  }).map(function (r) { return Object.assign({}, r, { company: site.company, country: site.country, marketplace: site.marketplace }); });
}
