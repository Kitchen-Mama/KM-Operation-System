// Additive, authenticated getTable projection. Loading this file creates no setting or trigger.
var SISA_BUILD_VERSION_ = 'SITE-SALES-INDEPENDENT-1';
var SISA_PROJECTION_ = 'SITE_AVG_SALES_V1';
var SISA_TABLES_ = ['skuDetails', 'marketplaceSkus', 'marketplaces', 'fcSpecialEvents',
  'amazonDailySalesSnapshot', 'amazonWeeklySalesSnapshot', 'campaigns', 'campaignSkuLines'];

function sisaError_(code) { var e = new Error(code); e.sisaCode = code; throw e; }
function sisaStr_(v) { return v == null ? '' : String(v).trim(); }
function sisaCompany_(ss, id) {
  var sh = ss.getSheetByName('company_legal_entities');
  if (!sh || sh.getLastRow() < 2) return '';
  var h = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0], a = h.indexOf('company_legal_entity_id'), b = h.indexOf('company');
  if (a < 0 || b < 0) return '';
  // Read only the two identity columns, never contacts or addresses.
  var n = sh.getLastRow() - 1, ids = sh.getRange(2, a + 1, n, 1).getValues(), names = sh.getRange(2, b + 1, n, 1).getValues(), out = [];
  ids.forEach(function (r, i) { if (sisaStr_(r[0]) === id) out.push(sisaStr_(names[i][0])); });
  return out.length === 1 ? out[0] : '';
}
function sisaBind_(read, scope, companyById) {
  var markets = recoWsRows_(read, 'marketplaces').filter(function (r) { return sisaStr_(r.marketplace_id) === scope.marketplaceId; });
  if (markets.length !== 1) sisaError_('SALES_SCOPE_AMBIGUOUS');
  var m = Object.assign({}, markets[0]);
  m.company = sisaStr_(m.company) || companyById(sisaStr_(m.company_legal_entity_id));
  if (!m.company || ['company', 'country', 'marketplace'].some(function (k) { return sisaStr_(m[k]) !== scope[k]; })) sisaError_('SALES_SCOPE_MISMATCH');
  var byId = Object.create(null), duplicate = Object.create(null);
  recoWsRows_(read, 'skuDetails').forEach(function (r) {
    var id = sisaStr_(r.sku_id); if (!id) return;
    if (byId[id]) duplicate[id] = true; else byId[id] = r;
  });
  var listings = recoWsRows_(read, 'marketplaceSkus').filter(function (r) {
    var id = sisaStr_(r.marketplace_id);
    return id ? id === scope.marketplaceId : ['company', 'country', 'marketplace'].every(function (k) { return sisaStr_(r[k]) === scope[k]; });
  }).map(function (r) {
    var x = Object.assign({}, r), id = sisaStr_(r.sku_id), d = id ? byId[id] : null;
    if (id && (duplicate[id] || !d || (sisaStr_(r.sku) && sisaStr_(r.sku) !== sisaStr_(d.sku)))) sisaError_('SALES_SKU_IDENTITY_CONFLICT');
    x.sku = sisaStr_(x.sku) || sisaStr_(d && d.sku);
    ['company', 'country', 'marketplace'].forEach(function (k) {
      if (sisaStr_(r[k]) && sisaStr_(r[k]) !== scope[k]) sisaError_('SALES_LISTING_SCOPE_CONFLICT');
      x[k] = scope[k];
    });
    return x;
  });
  read.__rowCache = Object.assign({}, read.__rowCache || {}, { marketplaces: [m], marketplaceSkus: listings });
  return listings;
}
function sisaRead_(body, io) {
  var p = body && body.payload, s = p && p.scope, skus = p && p.skus;
  if (!s || !Array.isArray(skus) || !skus.length || skus.length > 200) sisaError_('SALES_REQUEST_INVALID');
  var scope = {}, seen = Object.create(null);
  ['marketplaceId', 'company', 'country', 'marketplace'].forEach(function (k) {
    if (typeof s[k] !== 'string' || !s[k].trim() || s[k].length > 180 || s[k] !== s[k].trim()) sisaError_('SALES_SCOPE_INVALID');
    scope[k] = s[k];
  });
  skus.forEach(function (k) { if (typeof k !== 'string' || !k || k !== k.trim() || k.length > 200 || seen[k]) sisaError_('SALES_SKUS_INVALID'); seen[k] = true; });
  var before = io.revision();
  if (typeof before !== 'string' || !before) sisaError_('SALES_SOURCE_BUSY');
  var ss = io.openTarget(), date = io.date(scope), read = io.read(ss, { only: SISA_TABLES_.slice() });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !read || !read.snapshots) sisaError_('SALES_SOURCE_UNAVAILABLE');
  var listings = sisaBind_(read, scope, function (id) { return io.company(ss, id); });
  var lines = skus.map(function (sku) {
    var listed = listings.some(function (r) { return r.sku === sku; });
    var result = listed ? recoWsResolveSalesRate_(read, scope, sku, date) : { ok: false, reason: 'SALES_LISTING_NOT_IN_SCOPE' };
    return { sku: sku, horizonBasis: recoWsBasisOf_(result, null, null, null) };
  });
  if (before !== io.revision() || date !== io.date(scope)) sisaError_('SALES_SOURCE_CHANGED');
  return { success: true, data: { scope: scope, lines: lines }, errors: [], meta: {
    projection: SISA_PROJECTION_, version: SISA_BUILD_VERSION_, source: 'amazon_daily_sales_snapshot',
    formula: 'EXISTING_KMCALC_NORMALIZED_CALENDAR_30', calculationDate: date, sourceRevision: before,
    allocationSnapshotRequired: false } };
}
function handleSiteInventorySalesGet_(body) {
  try {
    var base = recommendationWorkspaceDefaultIo_();
    return jsonResponse_(sisaRead_(body, {
      openTarget: base.openTarget, read: base.readCanonicalSnapshots, company: sisaCompany_,
      revision: function () { return typeof kmSrcInventoryRevision_ === 'function' ? kmSrcInventoryRevision_() : null; },
      date: function (scope) { var c = recoWsSiteInventoryContext_(gapCalcResolveContext_('INVENTORY'), scope); return c && c.calculationDate; }
    }));
  } catch (e) { return jsonResponse_({ success: false, errors: [{ code: e && e.sisaCode || 'SALES_READ_UNAVAILABLE' }] }); }
}

// Owner-run display preview only. No fake completed-gap lineage is ever created.
function siasDisplayTestOnce_(env) {
  if (typeof SIAS_DISPLAY_PREVIEW_BUILD_ === 'undefined' || SIAS_DISPLAY_PREVIEW_BUILD_ !== 'SIAS-DISPLAY-PREVIEW-1')
    return { success: false, code: 'DISPLAY_TEST_BACKEND_UPDATE_REQUIRED' };
  var guarded = Object.assign({}, env);
  guarded.withScriptLock = function (ms, fn) {
    return env.withScriptLock(ms, function () {
      var job = siasReadJson_(env, SIAS_JOB_KEY_);
      if (job && job.__corrupt) return { success: false, code: 'SNAPSHOT_JOB_STATE_CORRUPT' };
      if (siasJobLive_(job, env.nowMs())) return { success: false, code: 'SNAPSHOT_ALREADY_RUNNING', runId: job.runId };
      return fn();
    });
  };
  var out = siasStart_(guarded, { mode: 'DAILY', upstream: { manualDisplayOnly: true, requestedAt: env.nowIso() } });
  return Object.assign({}, out, { displayOnly: true, recommendationsAuthorized: false,
    replacement: 'A successful normal daily run after both gaps replaces this preview; not an exact-time guarantee.' });
}
function runSiteAllocationSnapshotDisplayTestOnce() {
  var out;
  try { out = siasDisplayTestOnce_(siasDefaultEnv_()); }
  catch (e) { out = { success: false, code: 'DISPLAY_TEST_START_FAILED' }; }
  Logger.log(JSON.stringify(out));
  return out;
}
function siteAllocationSnapshotDisplayTestStatus() {
  var env = siasDefaultEnv_(), job = siasReadJson_(env, SIAS_JOB_KEY_), meta = siasReadJson_(env, SIAS_META_KEY_), out;
  if ((job && job.__corrupt) || (meta && meta.__corrupt)) out = { success: false, code: 'SNAPSHOT_CONTROL_UNREADABLE' };
  else out = { success: true, status: job && job.status || 'NO_JOB', runId: job && job.runId || null,
    displayOnly: !!(job && job.upstream && job.upstream.manualDisplayOnly),
    unitsPublishedByJob: job && Array.isArray(job.published) ? job.published.length : 0,
    publishedUnits: Object.keys(meta && meta.units || {}).length,
    code: job && /^[A-Z][A-Z0-9_]+$/.test(job.error || '') ? job.error : null };
  Logger.log(JSON.stringify(out)); return out;
}
