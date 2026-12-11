// ============================================================
// Kitchen Mama Operation System — Apps Script (modularized source mirror)
// 04_marketplace_forecast_import.gs — marketplace_skus + fc batch import
// NOTE: All .gs files in this folder share ONE global scope in the Apps
//       Script project. Copy them into the project TOGETHER. No imports.
//       Structure-only split — no behavior change vs apps-script-web-app.gs.
// ============================================================

// ========================================
// Batch Import Handler (read-support tabs: marketplace_skus, pricing_list, fc_regular_forecast)
// ========================================

/**
 * Batch import marketplace SKUs.
 * For each row:
 *  - validate required fields + sku exists in sku_details
 *  - upsert marketplace_skus (by marketplace_sku_id, else company+country+marketplace+sku)
 *  - for NEW marketplace_skus rows: auto-create pricing_list + fc_regular_forecast base rows
 * Does NOT create Factory Stock or Request Order rows.
 * Does NOT overwrite existing pricing_list prices or fc_regular_forecast values.
 *
 * Header-based column lookup; does not depend on column order.
 * Returns row-level results.
 */
// =========================================================================================================
// PRICING-R4E — WHAT A NEW pricing_list ROW RECEIVES, AND WHY IT IS FAIL-CLOSED ACROSS A CURRENCY BOUNDARY
// =========================================================================================================
//
// THE DEFECT THIS REPLACES, measured by PRICING-R4D against this file: a new CAD row was written with
// base_currency USD, fx_rate 1, auto_* copied straight from base_*, the effective price copied from auto_*,
// and all three ownership flags blank. Every number in it was a USD number wearing a CAD label, and because
// the flags were blank the later FX run — which is forbidden to touch an UNCLAIMED field — could correct
// auto_* and NOT the price the site was actually serving. Two correct behaviours, one wrong price.
//
// THE RULE NOW. A rate is a business fact that arrives with a request; there is no FX provider in this
// repository and no rate table in the database (PRICING_DATABASE_MAPPING §4B). So:
//
//   base_currency == local currency   the rate is 1. That is not an assumption about a market, it is what
//                                     "the same currency" MEANS, so auto_* and the effective price are
//                                     initialised and the row is complete.
//   base_currency != local currency   NO RATE EXISTS AT CREATION TIME. fx_rate, auto_* and the effective
//                                     price are all LEFT BLANK and the row is marked pending_fx. A blank
//                                     auto is a visible gap; a wrong auto is not.
//
// WHY THE ROW REPAIRS ITSELF. base_* is written either way, from sku_details, and the three ownership flags
// are written FALSE. At creation that is a FACT rather than a classification: the row was made by the
// system out of master data and no person has touched a price on it. PRICING-R2 §4A forbids inferring
// ownership for rows that already exist — this is the one moment when nobody has to be asked. So the first
// pricing.fxReconcile that supplies a rate for the pair computes auto_* from the base this row already
// carries, sees a flag that says AUTO, and moves the effective price with it. No migration, no backfill.
//
// BLANK IS NEVER ZERO, at any point below. A missing base price produces a missing auto and a missing
// effective price; 0 is a price and writing one would be a commercial claim nobody made.

/** The price_status a row carries while it waits for its first rate. No consumer filters on this column. */
var PRICING_CREATE_PENDING_STATUS_ = 'pending_fx';
var PRICING_CREATE_BANDS_ = ['regular', 'minimum', 'msrp'];

/**
 * Pure. Decides fx_rate / auto_* / override / ownership for ONE new row. Takes no sheet and no clock.
 *
 * PRICING-R4G §7 — THE OVERRIDE FIELDS ALWAYS COME BACK BLANK, on both branches. `out.override` exists
 * and is never written to; it is kept so the caller's shape is unchanged and so a reader can see that the
 * blankness is a decision rather than an omission. A row is created with a price the system computed, and
 * "the system computed it" is exactly what an EMPTY override plus a populated auto_* says. Writing the
 * same number into the override as well would say something else — that a person chose it — and nothing
 * afterwards could tell the two apart.
 *
 * The precision table belongs to 73_ (PRICING_FX_DECIMALS_ / pricingRoundFx_) and is REUSED rather than
 * copied: two roundings of one price is two answers to one question. When 73_ is not loaded the row is
 * pending rather than rounded by a second rule invented here.
 */
function pricingNewRowPlan_(baseCurrency, localCurrency, base, asOf, fxBook) {
  var out = { pending: true, reason: null, fx_rate: '', fx_rate_date: '',
    auto: { regular: '', minimum: '', msrp: '' },
    // PRICING-R4G — blank on every path out of this function. Nothing below assigns to it.
    override: { regular: '', minimum: '', msrp: '' },
    // FALSE, not blank, and this is the smallest value consistent with the frozen contract: at creation
    // there IS no override, which is what FALSE means, and it is a fact rather than a classification
    // because no person has touched the row. Resolution does not depend on it — a blank override resolves
    // to auto whatever the flag says — but recording it keeps a new row out of the UNKNOWN population that
    // the operator is reviewing by hand.
    flag: 'FALSE', unreadable: [], fx_doc_version: null };

  var b = String(baseCurrency == null ? '' : baseCurrency).trim().toUpperCase();
  var l = String(localCurrency == null ? '' : localCurrency).trim().toUpperCase();

  if (!l) { out.reason = 'LOCAL_CURRENCY_UNKNOWN'; return out; }
  if (!b) { out.reason = 'BASE_CURRENCY_UNKNOWN'; return out; }
  // THE WHOLE POINT. A rate for this pair is not something this file is allowed to decide.
  //
  // FX1-R4 — IT STILL IS NOT, AND NOW THERE IS SOMEWHERE TO ASK — but the asking happened ONCE,
  // before the loop. `fxBook` is a snapshot the caller took at the top of the import, so this
  // function reads no Property and no clock and remains as pure as its own documentation claims.
  // One import is therefore priced at ONE doc_version, and a save landing mid-batch cannot split
  // it into rows that were converted at different rates with nothing recording which.
  //
  // What does NOT change is the answer when there is no coefficient: fx_rate, auto_* and the
  // effective price stay BLANK and the row stays pending_fx. A blank auto is a visible gap; a zero
  // is a commercial claim nobody made, and a fallback rate would be exactly the guess this
  // contract was written to refuse. Saving a coefficient reprices nothing either — it only
  // changes what the NEXT import reads, and what a pricing.fxReconcile could later be asked to
  // apply to rows that are already waiting.
  out.fx_doc_version = (fxBook && typeof fxBook.doc_version === 'number') ? fxBook.doc_version : null;
  var fxRate = 1;
  if (b !== l) {
    fxRate = (typeof fxBookRateFromSnapshot_ === 'function') ? fxBookRateFromSnapshot_(fxBook, b, l, asOf) : null;
    if (!(typeof fxRate === 'number' && isFinite(fxRate) && fxRate > 0)) {
      out.reason = 'NO_CANONICAL_FX_RATE'; return out;
    }
  }

  if (typeof pricingRoundFx_ !== 'function' || typeof pricingDecimalsFor_ !== 'function') {
    out.reason = 'PRECISION_AUTHORITY_UNAVAILABLE'; return out;
  }
  if (pricingDecimalsFor_(l) === null) { out.reason = 'UNSUPPORTED_CURRENCY'; return out; }

  out.pending = false;
  out.fx_rate = fxRate;
  out.fx_rate_date = asOf;
  PRICING_CREATE_BANDS_.forEach(function (k) {
    var raw = base ? base[k] : '';
    var str = String(raw == null ? '' : raw).trim();
    if (str === '') return;                       // a blank base leaves a blank auto, and the override too
    var n = Number(str);
    // Present but not a number is a DATA FAULT, not a price. It is reported rather than coerced, because
    // Number('') is 0 and that is precisely the coercion this round exists to remove.
    if (!isFinite(n) || n < 0) { out.unreadable.push(k); return; }
    var r = pricingRoundFx_(n * fxRate, l);   // LOCAL = BASE x RATE, 73_’s direction, never inverted
    if (r === null) { out.unreadable.push(k); return; }
    out.auto[k] = r;
    // AND THAT IS ALL. Until PRICING-R4G this line had a partner — `out.effective[k] = r` — which copied
    // the computed value into the override column, so every row created by the system was born looking
    // like a row somebody had priced by hand.
  });
  return out;
}

function handleImportMarketplaceSkusBatch_(body) {
  var rows = body.rows;
  if (!rows || !rows.length) {
    return jsonResponse_({ success: false, error: 'No rows provided' });
  }
  var suppliedListingIds = {};
  for (var cv = 0; cv < rows.length; cv++) {
    var suppliedListingId = String((rows[cv] || {}).marketplace_sku_id || '').trim();
    if (suppliedListingId && suppliedListingIds[suppliedListingId]) return jsonResponse_({success:false,error:'Duplicate marketplace_sku_id in batch',zero_write:true});
    if (suppliedListingId) suppliedListingIds[suppliedListingId] = true;
    if (rows[cv] && rows[cv].inventory_condition !== undefined &&
        !/^(NEW|LIKE_NEW)$/.test(String(rows[cv].inventory_condition).trim().toUpperCase())) return jsonResponse_({ success:false,error:'Condition must be NEW or LIKE_NEW',error_code:'invalid_inventory_condition' });
  }

  var options = body.options || {};
  var updateExisting = options.updateExisting !== false; // default true
  var priceStatusDefault = String(options.priceStatusDefault || 'draft').trim();
  var forecastStatusDefault = String(options.forecastStatusDefault || 'draft').trim();
  var createdBy = String(options.createdBy || 'import').trim();

  // FX1-R4 — ONE READ FOR THE WHOLE BATCH, and it is here rather than in the row planner for two
  // reasons. A read inside the loop is a Property read PER ROW; and a save landing mid-import
  // would price part of the batch at one doc_version and the rest at another, with nothing in the
  // result saying where the line fell. The snapshot is carried into every row and reported back,
  // so the version a batch was priced at is a fact the caller can read rather than infer.
  //
  // An unreadable book does NOT fail the import: the snapshot says so, every cross-currency row
  // goes pending_fx exactly as it did before any of this existed, and the book surfaces its own
  // problem on the Administration page.
  var fxBook = (typeof fxBookSnapshotForImport_ === 'function') ? fxBookSnapshotForImport_() : null;

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var skuSheet = ss.getSheetByName('sku_details');
  var mpSheet = ss.getSheetByName('marketplace_skus');
  var prSheet = ss.getSheetByName('pricing_list');
  var fcSheet = ss.getSheetByName('fc_regular_forecast');

  if (!skuSheet) return jsonResponse_({ success: false, error: 'sku_details sheet not found' });
  if (!mpSheet) return jsonResponse_({ success: false, error: 'marketplace_skus sheet not found' });
  if (!prSheet) return jsonResponse_({ success: false, error: 'pricing_list sheet not found' });
  if (!fcSheet) return jsonResponse_({ success: false, error: 'fc_regular_forecast sheet not found' });

  // --- sku_details: sku -> {category, series} ---
  var skuData = skuSheet.getDataRange().getValues();
  var skuHeaders = skuData[0].map(function(h) { return String(h).trim().toLowerCase(); });
  var sd_sku = skuHeaders.indexOf('sku');
  var sd_cat = skuHeaders.indexOf('category');
  var sd_ser = skuHeaders.indexOf('series');
  var sd_sell = skuHeaders.indexOf('selling_price');
  var sd_min = skuHeaders.indexOf('minimum_price');
  var sd_msrp = skuHeaders.indexOf('msrp');
  // §2 — base_currency comes from the MASTER row. It was never read here before, which is how every
  // auto-created row ended up asserting USD whatever sku_details actually said.
  var sd_basecur = skuHeaders.indexOf('base_currency');
  // ASIN lookup is OPTIONAL: prefer 'asin', fall back to 'amz_asin'; -1 means unavailable (no fail).
  var sd_asin = skuHeaders.indexOf('asin');
  if (sd_asin === -1) sd_asin = skuHeaders.indexOf('amz_asin');
  var skuMap = {};
  for (var i = 1; i < skuData.length; i++) {
    var s = String(skuData[i][sd_sku] || '').trim();
    if (s) {
      skuMap[s] = {
        category: sd_cat !== -1 ? String(skuData[i][sd_cat] || '').trim() : '',
        series: sd_ser !== -1 ? String(skuData[i][sd_ser] || '').trim() : '',
        sellingPrice: sd_sell !== -1 ? skuData[i][sd_sell] : '',
        minimumPrice: sd_min !== -1 ? skuData[i][sd_min] : '',
        msrp: sd_msrp !== -1 ? skuData[i][sd_msrp] : '',
        baseCurrency: sd_basecur !== -1 ? String(skuData[i][sd_basecur] || '').trim() : '',
        asin: sd_asin !== -1 ? String(skuData[i][sd_asin] || '').trim() : ''
      };
    }
  }

  // --- marketplace_skus: headers + existing keys ---
  var mpData = mpSheet.getDataRange().getValues();
  var mpHeaders = mpData[0].map(function(h) { return String(h).trim().toLowerCase(); });
  var mpCol = function(n) { return mpHeaders.indexOf(n); };
  var mp_id = mpCol('marketplace_sku_id'), mp_sku = mpCol('sku'),
      mp_company = mpCol('company'), mp_country = mpCol('country'), mp_mp = mpCol('marketplace'),
      // SKU Domain v2.0: canonical marketplace_product_id; legacy asin READ-fallback only (never written).
      mp_prodid = mpCol('marketplace_product_id'), mp_asin = mpCol('asin');
  var mpKeyToRow = {};
  var mpIdToRow = {};
  var mpSiteToId = {};
  var mpAsinByComposite = {}; // company|country|marketplace|sku -> non-empty product id
  var mpAsinByIdSku = {};     // marketplace_id||sku -> non-empty product id
  for (var i = 1; i < mpData.length; i++) {
    var rowSku = mp_sku !== -1 ? String(mpData[i][mp_sku] || '').trim() : '';
    var ck = [
      mp_company !== -1 ? String(mpData[i][mp_company] || '').trim() : '',
      mp_country !== -1 ? String(mpData[i][mp_country] || '').trim() : '',
      mp_mp !== -1 ? String(mpData[i][mp_mp] || '').trim() : '',
      rowSku,
      mpCol('inventory_condition') >= 0 ? String(mpData[i][mpCol('inventory_condition')] || 'NEW').trim().toUpperCase() : 'NEW'
    ].join('|');
    var existingId = mp_id !== -1 ? String(mpData[i][mp_id] || '').trim() : '';
    mpKeyToRow[ck] = { row: i + 1, id: existingId };
    if (existingId) mpIdToRow[existingId] = { row: i + 1, key: ck, id: existingId, condition: ck.split('|').pop() };
    if (existingId && mpCol('site_sku') >= 0) mpSiteToId[ck.split('|').slice(0,3).concat(String(mpData[i][mpCol('site_sku')] || '').trim()).join('|')] = existingId;
    // Capture existing non-empty product ids (marketplace_product_id first, legacy asin fallback).
    var existingAsin = (mp_prodid !== -1 ? String(mpData[i][mp_prodid] || '').trim() : '') ||
                       (mp_asin !== -1 ? String(mpData[i][mp_asin] || '').trim() : '');
    if (existingAsin) {
      if (mpAsinByComposite[ck] === undefined) mpAsinByComposite[ck] = existingAsin;
      if (existingId && rowSku) mpAsinByIdSku[existingId + '||' + rowSku] = existingAsin;
    }
  }

  // --- pricing_list: headers + existing marketplace_sku_id set ---
  var prData = prSheet.getDataRange().getValues();
  var prHeaders = prData[0].map(function(h) { return String(h).trim().toLowerCase(); });
  var prCol = function(n) { return prHeaders.indexOf(n); };
  var pr_mpid = prCol('marketplace_sku_id');
  // SKU Domain v2.0: write canonical marketplace_product_id; legacy asin READ-fallback only.
  var pr_prodid = prCol('marketplace_product_id');
  var pr_asin = prCol('asin');
  var pricingMpIds = {};
  var pricingByMpId = {}; // marketplace_sku_id -> { row, asin } for existing-row ASIN sync
  for (var i = 1; i < prData.length; i++) {
    if (pr_mpid !== -1) {
      var pv = String(prData[i][pr_mpid] || '').trim();
      if (pv) {
        pricingMpIds[pv] = true;
        if (pricingByMpId[pv] === undefined) {
          pricingByMpId[pv] = { row: i + 1, asin: (pr_prodid !== -1 ? String(prData[i][pr_prodid] || '').trim() : '') || (pr_asin !== -1 ? String(prData[i][pr_asin] || '').trim() : '') };
        }
      }
    }
  }

  // --- fc_regular_forecast: headers + existing composite keys ---
  var fcData = fcSheet.getDataRange().getValues();
  var fcHeaders = fcData[0].map(function(h) { return String(h).trim().toLowerCase(); });
  var fcCol = function(n) { return fcHeaders.indexOf(n); };
  var fc_year = fcCol('year'), fc_company = fcCol('company'), fc_country = fcCol('country'),
      fc_mp = fcCol('marketplace'), fc_sku = fcCol('sku');
  var fcKeys = {};
  for (var i = 1; i < fcData.length; i++) {
    var fk0 = [String(fcData[i][fc_year] || '').trim(), String(fcData[i][fcCol('marketplace_sku_id')] || '').trim()].join('|');
    fcKeys[fk0] = true;
  }

  // --- Required-header validation (before any writes) ---
  // Header existence only; cell values (e.g. asin) may still be blank.
  var requiredHeaders = {
    sku_details: ['sku', 'category', 'series', 'selling_price', 'minimum_price', 'msrp'],
    marketplace_skus: ['marketplace_sku_id', 'marketplace_id', 'sku', 'company', 'country', 'marketplace', 'site_sku', 'marketplace_product_id', 'currency', 'marketplace_sku_status', 'replenishment_model', 'launch_date', 'created_at', 'updated_at'],
    pricing_list: ['pricing_id', 'marketplace_sku_id', 'sku', 'country', 'marketplace', 'site_sku', 'marketplace_product_id', 'currency', 'base_currency', 'base_regular_price', 'base_minimum_price', 'base_msrp', 'fx_rate', 'fx_rate_date', 'auto_regular_price', 'auto_minimum_price', 'auto_msrp', 'regular_price', 'minimum_price', 'msrp', 'price_source', 'price_status', 'created_by', 'created_at', 'updated_by', 'updated_at', 'note'],
    fc_regular_forecast: ['forecast_id', 'year', 'company', 'country', 'marketplace', 'sku', 'category', 'series', 'jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec', 'total_fc', 'fc_share', 'forecast_status', 'source', 'created_at', 'updated_at', 'marketplace_sku_id', 'site_sku', 'inventory_condition', 'forecast_binding_status']
  };
  var headerSets = {
    sku_details: skuHeaders,
    marketplace_skus: mpHeaders,
    pricing_list: prHeaders,
    fc_regular_forecast: fcHeaders
  };
  var missingHeaders = [];
  ['sku_details', 'marketplace_skus', 'pricing_list', 'fc_regular_forecast'].forEach(function(sheetName) {
    var hs = headerSets[sheetName];
    requiredHeaders[sheetName].forEach(function(h) {
      if (hs.indexOf(h) === -1) missingHeaders.push(sheetName + '.' + h);
    });
  });
  if (missingHeaders.length) {
    return jsonResponse_({ success: false, error: 'Missing required header(s): ' + missingHeaders.join(', ') });
  }

  var now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var currentYear = String(new Date().getFullYear());
  var months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

  // --- marketplaces registry: resolve marketplace_id by company|country|marketplace (optional) ---
  var mpRegistryMap = {};
  var mktSheet = ss.getSheetByName('marketplaces');
  if (mktSheet) {
    var mktData = mktSheet.getDataRange().getValues();
    if (mktData.length >= 2) {
      var mktHeaders = mktData[0].map(function(h) { return String(h).trim().toLowerCase(); });
      var mk_id = mktHeaders.indexOf('marketplace_id');
      var mk_company = mktHeaders.indexOf('company');
      var mk_country = mktHeaders.indexOf('country');
      var mk_mp = mktHeaders.indexOf('marketplace');
      for (var mki = 1; mki < mktData.length; mki++) {
        var mkKey = [
          mk_company !== -1 ? String(mktData[mki][mk_company] || '').trim() : '',
          mk_country !== -1 ? String(mktData[mki][mk_country] || '').trim() : '',
          mk_mp !== -1 ? String(mktData[mki][mk_mp] || '').trim() : ''
        ].join('|');
        var mkId = mk_id !== -1 ? String(mktData[mki][mk_id] || '').trim() : '';
        if (mkId) mpRegistryMap[mkKey] = mkId;
      }
    }
  }

  var results = [];
  var batchProcessed = {};

  for (var idx = 0; idx < rows.length; idx++) {
    var row = rows[idx] || {};
    var rowIndex = idx + 1;
    var sku = String(row.sku || '').trim();
    var company = String(row.company || '').trim();
    var country = String(row.country || '').trim();
    var marketplace = String(row.marketplace || '').trim();
    var siteSku = String(row.site_sku || '').trim();
    var currency = String(row.currency || '').trim();
    var providedId = String(row.marketplace_sku_id || '').trim();
    var condition = String(row.inventory_condition === undefined && providedId && mpIdToRow[providedId] ? mpIdToRow[providedId].condition : row.inventory_condition || 'NEW').trim().toUpperCase();
    if (condition === 'LIKE_NEW' && mpCol('inventory_condition') < 0) { results.push({rowIndex:rowIndex,sku:sku,status:'error',message:'marketplace_skus.inventory_condition schema update required'}); continue; }

    // Required fields
    var missing = [];
    if (!sku) missing.push('sku');
    if (!company) missing.push('company');
    if (!country) missing.push('country');
    if (!marketplace) missing.push('marketplace');
    if (!siteSku) missing.push('site_sku');
    if (!currency) missing.push('currency');
    if (missing.length) {
      results.push({ rowIndex: rowIndex, sku: sku, status: 'error', message: 'Missing required: ' + missing.join(', '), marketplace_sku_id: '', pricing_id: '', forecast_id: '' });
      continue;
    }

    // sku must exist in sku_details
    if (!skuMap[sku]) {
      results.push({ rowIndex: rowIndex, sku: sku, status: 'error', message: 'SKU not found in sku_details', marketplace_sku_id: '', pricing_id: '', forecast_id: '' });
      continue;
    }

    var compositeKey = [company, country, marketplace, sku, condition].join('|');

    // Duplicate within this batch
    if (batchProcessed[compositeKey]) {
      results.push({ rowIndex: rowIndex, sku: sku, status: 'skipped', message: 'Duplicate row in batch', marketplace_sku_id: '', pricing_id: '', forecast_id: '' });
      continue;
    }
    batchProcessed[compositeKey] = true;

    // Auto-resolve ASIN (user no longer supplies it):
    //   A) row.asin if provided (back-compat), B) existing by marketplace_id+sku,
    //   C) existing by company+country+marketplace+sku, D) sku_details.asin, E) blank.
    var rowMpIdForAsin = String(row.marketplace_id || '').trim() || mpRegistryMap[[company, country, marketplace].join('|')] || '';
    // Canonical input = marketplace_product_id; accept legacy `asin` field for back-compat input only.
    var resolvedAsin = String(row.marketplace_product_id || row.asin || '').trim();
    if (!resolvedAsin && rowMpIdForAsin && mpAsinByIdSku[rowMpIdForAsin + '||' + sku]) resolvedAsin = mpAsinByIdSku[rowMpIdForAsin + '||' + sku];
    if (!resolvedAsin && mpAsinByComposite[compositeKey]) resolvedAsin = mpAsinByComposite[compositeKey];
    if (!resolvedAsin && skuMap[sku] && skuMap[sku].asin) resolvedAsin = skuMap[sku].asin;
    // product_url — regional-only identity field. Taken from the Add SKU input (blank when not supplied).
    var resolvedProductUrl = String(row.product_url || '').trim();

    // SKU Domain v2.0 — Flow B: sku_regional_details is the HIGHER-PRIORITY source for site_sku /
    // marketplace_product_id. If a regional row already exists, its values override the operational input.
    var reg = condition === 'NEW' ? skuRegionalLookup_(ss, sku, company, country, marketplace) : null;
    if (reg) {
      if (reg.siteSku) siteSku = reg.siteSku;
      if (reg.marketplaceProductId) resolvedAsin = reg.marketplaceProductId;
    }

    // Determine existing marketplace_skus row
    var providedId = String(row.marketplace_sku_id || '').trim();
    var existing = null;
    if (providedId && mpIdToRow[providedId]) existing = mpIdToRow[providedId];
    else if (mpKeyToRow[compositeKey]) existing = mpKeyToRow[compositeKey];
    if (existing && existing.key && existing.key.split('|').slice(0,4).join('|') !== [company,country,marketplace,sku].join('|')) {
      results.push({rowIndex:rowIndex,sku:sku,status:'error',message:'Listing identity does not match supplied company/site/SKU'});continue;
    }
    if (providedId && mpKeyToRow[compositeKey] && mpKeyToRow[compositeKey].id !== providedId) {
      results.push({rowIndex:rowIndex,sku:sku,status:'error',message:'Another listing already uses this condition for the site SKU'});continue;
    }
    var listingSiteKey = [company,country,marketplace,siteSku].join('|');
    if (mpSiteToId[listingSiteKey] && (!existing || mpSiteToId[listingSiteKey] !== (existing.id || providedId))) {
      results.push({rowIndex:rowIndex,sku:sku,status:'error',message:'Site SKU already belongs to another listing; use a distinct Site SKU for Like New'});continue;
    }

    // ---- Existing: update allowed marketplace fields only (no pricing/forecast change) ----
    if (existing) {
      if (!updateExisting) {
        results.push({ rowIndex: rowIndex, sku: sku, status: 'skipped', message: 'Already exists; update disabled', marketplace_sku_id: existing.id || providedId, pricing_id: '', forecast_id: '' });
        continue;
      }
      var trow = existing.row;
      var listingMetaPlan = fcRegListingMetaPlan_(ss, existing.id || providedId, condition, siteSku);
      if (!listingMetaPlan.ok) { results.push({rowIndex:rowIndex,sku:sku,status:'error',message:listingMetaPlan.error});continue; }
      if (mpCol('inventory_condition') >= 0 && row.inventory_condition !== undefined) mpSheet.getRange(trow, mpCol('inventory_condition') + 1).setValue(condition);
      if (mpCol('site_sku') !== -1) mpSheet.getRange(trow, mpCol('site_sku') + 1).setValue(siteSku);
      // Product id: write to canonical marketplace_product_id only (NEVER asin). Only when non-empty.
      if (resolvedAsin && mp_prodid !== -1) mpSheet.getRange(trow, mp_prodid + 1).setValue(resolvedAsin);
      if (mpCol('currency') !== -1) mpSheet.getRange(trow, mpCol('currency') + 1).setValue(currency);
      if (row.marketplace_sku_status !== undefined && mpCol('marketplace_sku_status') !== -1) mpSheet.getRange(trow, mpCol('marketplace_sku_status') + 1).setValue(String(row.marketplace_sku_status).trim());
      if (row.replenishment_model !== undefined && mpCol('replenishment_model') !== -1) mpSheet.getRange(trow, mpCol('replenishment_model') + 1).setValue(String(row.replenishment_model).trim());
      // Fulfillment model: written only when supplied (Hybrid template) AND the column exists.
      if (row.fulfillment_model !== undefined && String(row.fulfillment_model).trim() !== '' && mpCol('fulfillment_model') !== -1) mpSheet.getRange(trow, mpCol('fulfillment_model') + 1).setValue(String(row.fulfillment_model).trim());
      if (row.launch_date !== undefined && mpCol('launch_date') !== -1) mpSheet.getRange(trow, mpCol('launch_date') + 1).setValue(String(row.launch_date).trim());
      if (mpCol('updated_at') !== -1) mpSheet.getRange(trow, mpCol('updated_at') + 1).setValue(now);
      fcRegApplyListingMeta_(listingMetaPlan);

      // Sync resolved ASIN to the matching pricing_list row (by marketplace_sku_id), when safe.
      // Only touches asin (+ metadata); never clears, never touches prices.
      var existingMpSkuId = existing.id || providedId;
      var asinSynced = false;
      if (resolvedAsin && existingMpSkuId && pricingByMpId[existingMpSkuId] && pr_prodid !== -1) {
        var prRef = pricingByMpId[existingMpSkuId];
        if (prRef.asin !== resolvedAsin) {
          prSheet.getRange(prRef.row, pr_prodid + 1).setValue(resolvedAsin);   // canonical marketplace_product_id (never asin)
          if (prCol('updated_at') !== -1) prSheet.getRange(prRef.row, prCol('updated_at') + 1).setValue(now);
          if (prCol('updated_by') !== -1) prSheet.getRange(prRef.row, prCol('updated_by') + 1).setValue(createdBy);
          prRef.asin = resolvedAsin;
          asinSynced = true;
        }
      }

      // SKU Domain v2.0 — operational edit → regional: keep sku_regional_details identity in sync
      // (creates the regional row if absent). Regional stays the higher-priority source.
      try { if (condition === 'NEW') skuRegionalSyncIdentity_(ss, sku, company, country, marketplace, siteSku, resolvedAsin, resolvedProductUrl); } catch (e) {}

      results.push({ rowIndex: rowIndex, sku: sku, status: 'updated', message: 'marketplace_skus updated' + (asinSynced ? ' + pricing_list product id synced' : '') + ' (prices untouched)', marketplace_sku_id: existingMpSkuId, pricing_id: '', forecast_id: '' });
      continue;
    }

    // ---- New: create marketplace_skus + pricing_list + fc_regular_forecast ----
    var mpId = providedId || ('MPSKU-' + country + '-' + marketplace.substring(0, 3).toUpperCase() + '-' + sku + '-' + Utilities.getUuid().substring(0, 6));

    // Resolve marketplace_id: use provided value, else look up registry by company|country|marketplace.
    var resolvedMarketplaceId = String(row.marketplace_id || '').trim() || mpRegistryMap[[company, country, marketplace].join('|')] || '';

    var newMp = new Array(mpHeaders.length).fill('');
    if (mpCol('marketplace_sku_id') !== -1) newMp[mpCol('marketplace_sku_id')] = mpId;
    if (mpCol('marketplace_id') !== -1) newMp[mpCol('marketplace_id')] = resolvedMarketplaceId;
    if (mpCol('sku') !== -1) newMp[mpCol('sku')] = sku;
    if (mpCol('company') !== -1) newMp[mpCol('company')] = company;
    if (mpCol('country') !== -1) newMp[mpCol('country')] = country;
    if (mpCol('marketplace') !== -1) newMp[mpCol('marketplace')] = marketplace;
    if (mpCol('site_sku') !== -1) newMp[mpCol('site_sku')] = siteSku;
    if (mpCol('inventory_condition') >= 0) newMp[mpCol('inventory_condition')] = condition;
    if (mp_prodid !== -1) newMp[mp_prodid] = resolvedAsin;   // canonical marketplace_product_id (never asin)
    if (mpCol('currency') !== -1) newMp[mpCol('currency')] = currency;
    if (mpCol('marketplace_sku_status') !== -1) newMp[mpCol('marketplace_sku_status')] = String(row.marketplace_sku_status || 'active').trim();
    if (mpCol('replenishment_model') !== -1) newMp[mpCol('replenishment_model')] = String(row.replenishment_model || 'sales_driven').trim();
    // Fulfillment model (SKU-level): blank unless the Hybrid template supplied it.
    if (mpCol('fulfillment_model') !== -1) newMp[mpCol('fulfillment_model')] = String(row.fulfillment_model || '').trim();
    if (mpCol('launch_date') !== -1) newMp[mpCol('launch_date')] = String(row.launch_date || '').trim();
    if (mpCol('created_at') !== -1) newMp[mpCol('created_at')] = now;
    if (mpCol('updated_at') !== -1) newMp[mpCol('updated_at')] = now;
    mpSheet.appendRow(newMp);
    mpKeyToRow[compositeKey] = { row: -1, id: mpId };
    mpIdToRow[mpId] = { row: -1, key: compositeKey, id: mpId, condition: condition };
    mpSiteToId[listingSiteKey] = mpId;

    // SKU Domain v2.0 — Flow A: ensure/update the matching sku_regional_details row. Syncs identity
    // (site_sku / marketplace_product_id / product_url) creating the row if absent; NEVER overwrites
    // compliance-document fields. Regional stays the higher-priority source.
    try { if (condition === 'NEW') skuRegionalSyncIdentity_(ss, sku, company, country, marketplace, siteSku, resolvedAsin, resolvedProductUrl); } catch (e) {}

    // pricing_list (create if missing; never overwrite existing)
    var pricingId = '';
    if (!pricingMpIds[mpId]) {
      pricingId = 'PRC-' + Utilities.getUuid().substring(0, 8);

      // Did the import row supply any pricing? If not, auto-generate from sku_details (MVP, fx_rate = 1).
      var rowProvidesPricing = (row.base_regular_price !== undefined || row.base_minimum_price !== undefined ||
                                row.base_msrp !== undefined || row.regular_price !== undefined ||
                                row.minimum_price !== undefined || row.msrp !== undefined);

      var sdRef = skuMap[sku] || {};
      var priceSource, priceStatus, priceNote, baseCurrency;
      var baseRegular, baseMinimum, baseMsrp, fxRate, fxRateDate;
      var autoRegular, autoMinimum, autoMsrp, ovrRegular, ovrMinimum, ovrMsrp;
      var priceFlag = '';          // PRICING-R4E — '' on the import branch, 'FALSE' on the derived branch
      var pricePending = null;     // the reason this row carries no rate yet, for the row's own result line

      if (rowProvidesPricing) {
        // Import-provided pricing (existing behavior preserved).
        priceSource = 'import';
        priceStatus = priceStatusDefault;
        priceNote = '';
        baseCurrency = String(row.base_currency || '').trim();
        baseRegular = (row.base_regular_price !== undefined ? row.base_regular_price : '');
        baseMinimum = (row.base_minimum_price !== undefined ? row.base_minimum_price : '');
        baseMsrp = (row.base_msrp !== undefined ? row.base_msrp : '');
        fxRate = (row.fx_rate !== undefined ? row.fx_rate : '');
        fxRateDate = String(row.fx_rate_date || '').trim();
        autoRegular = (row.auto_regular_price !== undefined ? row.auto_regular_price : '');
        autoMinimum = (row.auto_minimum_price !== undefined ? row.auto_minimum_price : '');
        autoMsrp = (row.auto_msrp !== undefined ? row.auto_msrp : '');
        // PRICING-R4G — THIS BRANCH KEEPS COPYING, and that is correct rather than an oversight. What it
        // copies is a price a PERSON TYPED INTO THE IMPORT FILE, which is a user override by definition.
        // §7 forbids copying BASE or AUTO into the override; it does not forbid storing an override the
        // operator supplied. The flags stay blank here for the reason recorded at the write block below.
        ovrRegular = (row.regular_price !== undefined ? row.regular_price : '');
        ovrMinimum = (row.minimum_price !== undefined ? row.minimum_price : '');
        ovrMsrp = (row.msrp !== undefined ? row.msrp : '');
      } else {
        // PRICING-R4E — derived from sku_details, and fail-closed across a currency boundary.
        priceSource = 'auto_from_sku_details';
        baseRegular = (sdRef.sellingPrice !== undefined ? sdRef.sellingPrice : '');
        baseMinimum = (sdRef.minimumPrice !== undefined ? sdRef.minimumPrice : '');
        baseMsrp = (sdRef.msrp !== undefined ? sdRef.msrp : '');

        // §2 — THE MASTER ROW WINS. The import row is the next-best statement of what the base price is
        // denominated in, and 'USD' is a last resort that is recorded as one. The old code had only the
        // last resort, so a master row saying EUR was overruled by a constant.
        var baseCurFromMaster = String(sdRef.baseCurrency || '').trim();
        var baseCurFromFile = String(row.base_currency || '').trim();
        baseCurrency = baseCurFromMaster || baseCurFromFile || 'USD';

        var plan = pricingNewRowPlan_(baseCurrency, currency,
          { regular: baseRegular, minimum: baseMinimum, msrp: baseMsrp }, now, fxBook);

        fxRate = plan.fx_rate;
        fxRateDate = plan.fx_rate_date;
        autoRegular = plan.auto.regular; autoMinimum = plan.auto.minimum; autoMsrp = plan.auto.msrp;
        ovrRegular = plan.override.regular; ovrMinimum = plan.override.minimum; ovrMsrp = plan.override.msrp;

        // Ownership is DETERMINABLE at creation and is recorded rather than left blank: the system made
        // this row and no person has set a price on it. This is what lets the first FX run repair a
        // pending row without anybody classifying anything.
        priceFlag = plan.flag;

        if (plan.pending) {
          pricePending = plan.reason;
          priceStatus = PRICING_CREATE_PENDING_STATUS_;
          priceNote = 'Auto-created from sku_details. No FX rate exists for ' + baseCurrency + '>' +
            String(currency || '(unknown)').trim() + ' at creation time (' + plan.reason + '), so fx_rate, ' +
            'auto_* and the effective prices are intentionally blank. Run pricing.fxReconcile with a rate ' +
            'for this pair; base_* is already on the row and the AUTO flags let the effective prices follow.';
        } else {
          priceStatus = priceStatusDefault;
          priceNote = 'Auto-created from sku_details at ' + baseCurrency + ' = ' + currency +
            ' (rate ' + fxRate + ', rate book v' + plan.fx_doc_version + ').';
        }
        if (plan.unreadable.length) {
          priceNote += ' Base value not readable as a price, left blank: ' + plan.unreadable.join(', ') + '.';
        }
      }

      var newPr = new Array(prHeaders.length).fill('');
      if (prCol('pricing_id') !== -1) newPr[prCol('pricing_id')] = pricingId;
      if (prCol('marketplace_sku_id') !== -1) newPr[prCol('marketplace_sku_id')] = mpId;
      if (prCol('marketplace_id') !== -1) newPr[prCol('marketplace_id')] = resolvedMarketplaceId;
      if (prCol('company') !== -1) newPr[prCol('company')] = company;
      if (prCol('sku') !== -1) newPr[prCol('sku')] = sku;
      if (prCol('country') !== -1) newPr[prCol('country')] = country;
      if (prCol('marketplace') !== -1) newPr[prCol('marketplace')] = marketplace;
      if (prCol('site_sku') !== -1) newPr[prCol('site_sku')] = siteSku;
      if (pr_prodid !== -1) newPr[pr_prodid] = resolvedAsin;   // canonical marketplace_product_id (never asin)
      if (prCol('currency') !== -1) newPr[prCol('currency')] = currency;
      if (prCol('base_currency') !== -1) newPr[prCol('base_currency')] = baseCurrency;
      if (prCol('base_regular_price') !== -1) newPr[prCol('base_regular_price')] = baseRegular;
      if (prCol('base_minimum_price') !== -1) newPr[prCol('base_minimum_price')] = baseMinimum;
      if (prCol('base_msrp') !== -1) newPr[prCol('base_msrp')] = baseMsrp;
      if (prCol('fx_rate') !== -1) newPr[prCol('fx_rate')] = fxRate;
      if (prCol('fx_rate_date') !== -1) newPr[prCol('fx_rate_date')] = fxRateDate;
      if (prCol('auto_regular_price') !== -1) newPr[prCol('auto_regular_price')] = autoRegular;
      if (prCol('auto_minimum_price') !== -1) newPr[prCol('auto_minimum_price')] = autoMinimum;
      if (prCol('auto_msrp') !== -1) newPr[prCol('auto_msrp')] = autoMsrp;
      // PRICING-R4G §7 — the MANUAL OVERRIDE columns. Blank on the derived branch, always. A site's
      // displayed price comes from auto_* through the resolver until a person overrides it here.
      if (prCol('regular_price') !== -1) newPr[prCol('regular_price')] = ovrRegular;
      if (prCol('minimum_price') !== -1) newPr[prCol('minimum_price')] = ovrMinimum;
      if (prCol('msrp') !== -1) newPr[prCol('msrp')] = ovrMsrp;
      // PRICING-R4E — the ownership flags. Written ONLY on the derived branch: an import row that supplied
      // its own prices is a statement by a person about a file, and this file does not know whether that
      // person meant to own those prices. Blank stays blank there, which is the UNKNOWN the schema means.
      if (priceFlag) {
        if (prCol('regular_price_is_manual') !== -1) newPr[prCol('regular_price_is_manual')] = priceFlag;
        if (prCol('minimum_price_is_manual') !== -1) newPr[prCol('minimum_price_is_manual')] = priceFlag;
        if (prCol('msrp_is_manual') !== -1) newPr[prCol('msrp_is_manual')] = priceFlag;
      }
      if (prCol('price_source') !== -1) newPr[prCol('price_source')] = priceSource;
      if (prCol('price_status') !== -1) newPr[prCol('price_status')] = priceStatus;
      if (prCol('note') !== -1) newPr[prCol('note')] = priceNote;
      if (prCol('created_by') !== -1) newPr[prCol('created_by')] = createdBy;
      if (prCol('created_at') !== -1) newPr[prCol('created_at')] = now;
      if (prCol('updated_by') !== -1) newPr[prCol('updated_by')] = createdBy;
      if (prCol('updated_at') !== -1) newPr[prCol('updated_at')] = now;
      prSheet.appendRow(newPr);
      pricingMpIds[mpId] = true;
    }

    // fc_regular_forecast (create if missing for current year; never overwrite existing)
    var forecastId = '';
    var fk = [currentYear, mpId].join('|');
    if (!fcKeys[fk]) {
      forecastId = 'FC-' + currentYear + '-' + Utilities.getUuid().substring(0, 8);
      var newFc = new Array(fcHeaders.length).fill('');
      if (fcCol('forecast_id') !== -1) newFc[fcCol('forecast_id')] = forecastId;
      if (fcCol('year') !== -1) newFc[fcCol('year')] = currentYear;
      if (fcCol('company') !== -1) newFc[fcCol('company')] = company;
      if (fcCol('country') !== -1) newFc[fcCol('country')] = country;
      if (fcCol('marketplace') !== -1) newFc[fcCol('marketplace')] = marketplace;
      if (fcCol('sku') !== -1) newFc[fcCol('sku')] = sku;
      newFc[fcCol('marketplace_sku_id')] = mpId;
      newFc[fcCol('site_sku')] = siteSku;
      newFc[fcCol('inventory_condition')] = condition;
      newFc[fcCol('forecast_binding_status')] = 'BOUND';
      if (fcCol('category') !== -1) newFc[fcCol('category')] = skuMap[sku].category;
      if (fcCol('series') !== -1) newFc[fcCol('series')] = skuMap[sku].series;
      for (var m = 0; m < months.length; m++) {
        if (fcCol(months[m]) !== -1) newFc[fcCol(months[m])] = 0;
      }
      if (fcCol('total_fc') !== -1) newFc[fcCol('total_fc')] = 0;
      if (fcCol('fc_share') !== -1) newFc[fcCol('fc_share')] = '';
      if (fcCol('forecast_status') !== -1) newFc[fcCol('forecast_status')] = forecastStatusDefault;
      if (fcCol('source') !== -1) newFc[fcCol('source')] = 'system_auto';
      if (fcCol('created_at') !== -1) newFc[fcCol('created_at')] = now;
      if (fcCol('updated_at') !== -1) newFc[fcCol('updated_at')] = now;
      fcSheet.appendRow(newFc);
      fcKeys[fk] = true;
    }

    results.push({
      rowIndex: rowIndex,
      sku: sku,
      status: 'created',
      message: 'Created marketplace_sku' + (pricingId ? ' + pricing_list' : '') + (forecastId ? ' + fc_regular_forecast' : '') +
        (pricePending ? ' — pricing row is PENDING_FX (' + pricePending + '): no rate exists for this currency pair yet, so its prices are blank rather than guessed' : ''),
      marketplace_sku_id: mpId,
      pricing_id: pricingId,
      forecast_id: forecastId,
      pricing_pending_fx: pricePending || ''
    });
  }

  var summary = { total: rows.length, created: 0, updated: 0, skipped: 0, error: 0 };
  results.forEach(function(r) { if (summary[r.status] !== undefined) summary[r.status]++; });

  // FX1-R4 — WHICH BOOK PRICED THIS BATCH. Reported, not inferred: without it, two imports run
  // either side of a save are indistinguishable in the result.
  return jsonResponse_({ success: true, data: { summary: summary, results: results, year: currentYear,
    fx: { doc_version: fxBook ? fxBook.doc_version : null, readable: !!(fxBook && fxBook.ok) } } });
}



// ========================================
// FC Regular Forecast Batch Import Handler
// ========================================
//
// FC-SUMMARY-R2B-B1-PERF §15.1-§15.4 — THIS HANDLER USED TO VALIDATE ROW 1, WRITE ROW 1, THEN
// VALIDATE ROW 2.
//
// Three faults followed from that one shape, and all three are closed here.
//
//   ATOMICITY. A bad row 5 left rows 1-4 committed and row 5 half-written — half, because a row was
//   itself written CELL BY CELL. Validation now completes for the whole batch before the first cell
//   is touched, so an invalid batch writes nothing at all.
//
//   CONCURRENCY. There was no lock anywhere in this file. Two concurrent batches touching one row
//   interleaved PER CELL, so the surviving row could be a mixture of both; two batches creating the
//   same business key each read "no match" and each appended, leaving two rows under one key. The
//   script lock now covers the authoritative read, the race-sensitive validation and the writes.
//   It covers NOTHING else: parsing, the pure rules and the sku_details reference read all happen
//   before it is taken, because the lock is project-wide and contended, and A3-R6 established that
//   the remedy for contention is to hold it over less rather than to wait for it longer.
//
//   COST. 17 or 18 setValue calls per updated row and one appendRow per inserted row became, for a
//   40-row import, well over 700 Spreadsheet mutations. Owned columns are now written as bounded
//   contiguous BLOCKS and every insert joins ONE append block.
//
// WHAT IS DELIBERATELY NOT DONE: a full-width row write. The columns this writer owns are NOT
// contiguous — `fc_share` sits between `total_fc` and `forecast_status`, and `created_at` between
// `source` and `updated_at`. Writing the whole row would destroy a runtime-calculated column this
// writer does not own and an audit stamp it must never touch. The runs below are computed from the
// SHEET HEADER at runtime, so a reordered sheet changes the blocks rather than corrupting a column.

var FC_REG_LOCK_MS_ = 30000;   // matches the campaign and target-rule writers
var FCREG_BUILD_VERSION_ = 'F1-7N-FC-1B-E3-R4-A2-R1-R6-R7-R73';

// Labels/condition follow listing edits; forecast quantities and forecast_id never move.
function fcRegListingMetaPlan_(ss, id, condition, siteSku) {
  var sh=ss.getSheetByName('fc_regular_forecast');
  if (!sh) return {ok:true,ops:[]};
  var data=sh.getDataRange().getValues(),h=data[0].map(function(v){return String(v).trim().toLowerCase();});
  var ci=h.indexOf('inventory_condition'),si=h.indexOf('site_sku'),ii=h.indexOf('marketplace_sku_id');
  if (ci<0 || si<0 || ii<0) return {ok:false,error:'FORECAST_LISTING_SCHEMA_REQUIRED'};
  var ops=[];
  data.slice(1).forEach(function(r,i){if(String(r[ii] || '').trim()===id){
    if(condition != null && r[ci]!==condition)ops.push({row:i+2,col:ci+1,value:condition});
    if(siteSku != null && r[si]!==siteSku)ops.push({row:i+2,col:si+1,value:siteSku});
  }});
  return {ok:true,sheet:sh,ops:ops};
}
function fcRegApplyListingMeta_(plan) {
  (plan.ops || []).forEach(function(op){plan.sheet.getRange(op.row,op.col).setValue(op.value);});
}

/**
 * Group {c: zeroBasedCol, v: value} pairs into MAXIMAL CONTIGUOUS runs.
 *
 * This is what keeps "only the owned columns are written" and "as few calls as possible" from being
 * in tension: a run is emitted only over columns that are actually owned AND adjacent, so an
 * unowned column between two owned ones ends the run instead of being swallowed by it.
 */
function fcRegContiguousRuns_(pairs) {
  var sorted = pairs.slice().sort(function (a, b) { return a.c - b.c; });
  var runs = [], cur = null;
  for (var i = 0; i < sorted.length; i++) {
    if (cur && sorted[i].c === cur.start + cur.values.length) { cur.values.push(sorted[i].v); continue; }
    cur = { start: sorted[i].c, values: [sorted[i].v] };
    runs.push(cur);
  }
  return runs;
}

/**
 * Batch import / upsert fc_regular_forecast rows.
 * company/country/marketplace/year are supplied by the frontend modal (resolved from the
 * marketplaces registry) — NOT from the CSV. CSV carries only sku + jan..dec.
 *
 * Business key: year + company + country + marketplace + sku.
 * - Existing key  -> update months/category/series/total_fc/source/updated_at; preserve forecast_id.
 *                    forecast_status updated only if existing blank or options.overwriteStatus === true.
 * - New key       -> create with forecast_id = FC-{year}-{8 lowercase hex}.
 * Header-validated before any write. Does NOT touch fc_special_events / fc_target_rules.
 */
function handleImportFcRegularForecastBatch_(body) {
  body = body || {};
  var rows = body.rows;
  if (!rows || !rows.length) {
    return jsonResponse_({ success: false, error: 'No rows provided' });
  }

  var options = body.options || {};
  var forecastStatusDefault = String(options.forecastStatusDefault || 'draft').trim();
  var sourceDefault = String(options.sourceDefault || 'import').trim();
  var overwriteStatus = options.overwriteStatus === true;

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var fcSheet = ss.getSheetByName('fc_regular_forecast');
  var skuSheet = ss.getSheetByName('sku_details');
  if (!fcSheet) return jsonResponse_({ success: false, error: 'fc_regular_forecast sheet not found' });
  if (!skuSheet) return jsonResponse_({ success: false, error: 'sku_details sheet not found' });

  var months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

  // ============================================================================================
  // STEPS 1-4 — OUTSIDE THE LOCK. Nothing here can change fc_regular_forecast, and none of it needs
  // to be serialized. sku_details is REFERENCE data this write has no handler for, so reading it
  // under the lock would only lengthen the critical section for no safety at all.
  // ============================================================================================
  var skuData = skuSheet.getDataRange().getValues();
  var skuHeaders = skuData[0].map(function (h) { return String(h).trim().toLowerCase(); });
  var requiredSku = ['sku', 'category', 'series'];
  var missingHeaders = [];
  requiredSku.forEach(function (h) { if (skuHeaders.indexOf(h) === -1) missingHeaders.push('sku_details.' + h); });
  if (missingHeaders.length) {
    return jsonResponse_({ success: false, error: 'Missing required header(s): ' + missingHeaders.join(', ') });
  }
  var sd_sku = skuHeaders.indexOf('sku'), sd_cat = skuHeaders.indexOf('category'), sd_ser = skuHeaders.indexOf('series');
  var skuMap = {};
  for (var i = 1; i < skuData.length; i++) {
    var s = String(skuData[i][sd_sku] || '').trim();
    if (s) skuMap[s] = { category: String(skuData[i][sd_cat] || '').trim(), series: String(skuData[i][sd_ser] || '').trim() };
  }

  var currentYear = String(new Date().getFullYear());
  var bk = function (y, id) { return [y, id].join('|'); };
  var listingRef = ss.getSheetByName('marketplace_skus');
  var listingRefData = listingRef ? listingRef.getDataRange().getValues() : [[]];
  var listingRefHeaders = listingRefData[0].map(function(h){return String(h).trim().toLowerCase();});

  // Normalise + validate EVERY row before anything is written. `plan[i]` is null for a row that will
  // not be written; `results[i]` always exists and always describes row i.
  var results = new Array(rows.length);
  var plan = new Array(rows.length);
  var batchSeen = {};
  var invalid = [];
  for (var idx = 0; idx < rows.length; idx++) {
    var row = rows[idx] || {};
    var year = String(row.year || '').trim() || currentYear;
    var company = String(row.company || '').trim();
    var country = String(row.country || '').trim();
    var marketplace = String(row.marketplace || '').trim();
    var sku = String(row.sku || '').trim();
    if (!sku && (row.site_sku || row.marketplace_sku_id)) {
      var candidates = listingRefData.slice(1).filter(function(l){
        function val(k){return String(l[listingRefHeaders.indexOf(k)] || '').trim();}
        return val('company') === company && val('country') === country && val('marketplace') === marketplace &&
          (!row.site_sku || val('site_sku') === String(row.site_sku).trim()) &&
          (!row.marketplace_sku_id || val('marketplace_sku_id') === String(row.marketplace_sku_id).trim());
      });
      if (candidates.length === 1) sku = String(candidates[0][listingRefHeaders.indexOf('sku')] || '').trim();
    }
    var baseResult = { rowIndex: idx + 1, year: year, company: company, country: country,
                       marketplace: marketplace, sku: sku };

    var miss = [];
    if (!year) miss.push('year');
    if (!company) miss.push('company');
    if (!country) miss.push('country');
    if (!marketplace) miss.push('marketplace');
    if (!sku) miss.push('sku');
    if (miss.length) {
      results[idx] = Object.assign({}, baseResult, { status: 'error', message: 'Missing required: ' + miss.join(', '), forecast_id: '' });
      invalid.push('row ' + (idx + 1) + ': missing ' + miss.join(', '));
      continue;
    }
    if (!skuMap[sku]) {
      results[idx] = Object.assign({}, baseResult, { status: 'error', message: 'SKU not found in sku_details', forecast_id: '' });
      invalid.push('row ' + (idx + 1) + ': SKU ' + sku + ' not found in sku_details');
      continue;
    }

    // Resolve the listing under the same lock as the authoritative FC read below.
    var key = [year, company, country, marketplace, sku, row.marketplace_sku_id || '', row.site_sku || ''].join('|');
    // A duplicate WITHIN the batch is not an invalid batch — it is one row asked for twice, and the
    // established answer is to write the first and skip the rest. Unchanged from before.
    if (batchSeen[key]) {
      results[idx] = Object.assign({}, baseResult, { status: 'skipped', message: 'Duplicate row in batch', forecast_id: '' });
      continue;
    }
    batchSeen[key] = true;

    var invalidMonth = months.some(function(m){var v=row[m];return v !== '' && v != null && (!isFinite(Number(v)) || Number(v)<0);});
    if (invalidMonth) { invalid.push('row '+(idx+1)+': INVALID_FORECAST_QUANTITY'); continue; }
    var monthVals = months.map(function (m) { return Math.ceil(Number(row[m]) || 0); });
    var totalFc = monthVals.reduce(function (a, b) { return a + b; }, 0);
    plan[idx] = { key: key, base: baseResult, meta: skuMap[sku], monthVals: monthVals, totalFc: totalFc,
                  year: year, company: company, country: country, marketplace: marketplace, sku: sku, input: row };
  }

  // §15.1 — ONE INVALID ROW MEANS THE BATCH WRITES NOTHING.
  //
  // This is a deliberate CHANGE from the previous behaviour, which imported the good rows and reported
  // the bad ones. Partial import is the harder failure to recover from: the operator cannot tell, from
  // a summary, which half of a re-submitted file will be an update and which a create, and the file
  // they fix and re-upload replays the rows that already landed. Refusing the whole batch keeps the
  // sheet exactly as it was and makes the fix-and-resubmit loop total.
  if (invalid.length) {
    var summaryI = { total: rows.length, created: 0, updated: 0, skipped: 0, error: 0 };
    results.forEach(function (x) { if (x && summaryI[x.status] !== undefined) summaryI[x.status]++; });
    return jsonResponse_({ success: false, error: 'REGULAR_FORECAST_BATCH_INVALID',
      detail: invalid.length + ' of ' + rows.length + ' row(s) are invalid, so nothing was written. '
        + invalid.slice(0, 5).join('; ') + (invalid.length > 5 ? '; …' : ''),
      zero_write: true,
      // `results` is SPARSE — only classified rows have an entry — and Array.prototype.map skips
      // holes rather than visiting them, so mapping it dropped every valid row from the receipt.
      data: { summary: summaryI, results: (function () {
        var out = [];
        for (var z = 0; z < rows.length; z++) {
          out.push(results[z] || { rowIndex: z + 1, status: 'skipped',
            message: 'Not written — the batch was refused', forecast_id: '' });
        }
        return out;
      })() } });
  }

  // ============================================================================================
  // STEPS 5-9 — UNDER THE LOCK. Authoritative read, race-sensitive resolution, plan, write, release.
  // No network call and no reference read happens in here.
  // ============================================================================================
  var lock = LockService.getScriptLock();
  try {
    if (!lock.tryLock(FC_REG_LOCK_MS_)) {
      return jsonResponse_({ success: false, error: 'REGULAR_FORECAST_LOCK_TIMEOUT',
        detail: 'Another Regular Forecast write is in progress. Nothing was written.', zero_write: true });
    }

    var fcData = fcSheet.getDataRange().getValues();
    var fcHeaders = fcData[0].map(function (h) { return String(h).trim().toLowerCase(); });
    var fcCol = function (n) { return fcHeaders.indexOf(n); };

    var requiredFc = ['forecast_id', 'year', 'company', 'country', 'marketplace', 'sku', 'category', 'series']
      .concat(months)
      .concat(['total_fc', 'fc_share', 'forecast_status', 'source', 'created_at', 'updated_at', 'marketplace_sku_id', 'site_sku', 'inventory_condition', 'forecast_binding_status']);
    var missingFc = [];
    requiredFc.forEach(function (h) { if (fcHeaders.indexOf(h) === -1) missingFc.push('fc_regular_forecast.' + h); });
    if (missingFc.length) {
      return jsonResponse_({ success: false, error: 'Missing required header(s): ' + missingFc.join(', '), zero_write: true });
    }

    var listingSheet = ss.getSheetByName('marketplace_skus');
    if (!listingSheet) return jsonResponse_({success:false,error:'FORECAST_LISTING_AUTHORITY_MISSING',zero_write:true});
    var listingData = listingSheet.getDataRange().getValues(), listingHeaders = listingData[0].map(function(h){return String(h).trim().toLowerCase();});
    if (['marketplace_sku_id','sku','company','country','marketplace','site_sku','inventory_condition'].some(function(h){return listingHeaders.indexOf(h)<0;}))
      return jsonResponse_({success:false,error:'FORECAST_LISTING_SCHEMA_REQUIRED',zero_write:true});
    var listings = listingData.slice(1).map(function(r){var o={};listingHeaders.forEach(function(h,i){o[h]=String(r[i] == null ? '' : r[i]).trim();});return o;});
    var resolvedSeen = {}, bindingErrors = [];
    plan.forEach(function(it, ix){
      if (!it) return;
      var id = String(it.input.marketplace_sku_id || '').trim(), siteSku = String(it.input.site_sku || '').trim();
      var matches = listings.filter(function(l){
        return l.marketplace_sku_id && ['company','country','marketplace','sku'].every(function(k){return l[k] === it[k];}) &&
          (!id || l.marketplace_sku_id === id) && (!siteSku || l.site_sku === siteSku);
      });
      if (matches.length !== 1 || !/^(NEW|LIKE_NEW)$/.test(matches[0].inventory_condition || 'NEW')) {
        bindingErrors.push('row '+(ix+1)+': FORECAST_LISTING_AMBIGUOUS_OR_MISSING; supply marketplace_sku_id or distinct site_sku'); return;
      }
      var l = matches[0], condition = l.inventory_condition || 'NEW';
      if (it.input.inventory_condition && String(it.input.inventory_condition).trim().toUpperCase() !== condition) {
        bindingErrors.push('row '+(ix+1)+': FORECAST_CONDITION_MISMATCH'); return;
      }
      it.listing = l; it.key = bk(it.year,l.marketplace_sku_id);
      it.base.marketplace_sku_id = l.marketplace_sku_id; it.base.site_sku = l.site_sku; it.base.inventory_condition = condition;
      if (resolvedSeen[it.key]) { bindingErrors.push('row '+(ix+1)+': FORECAST_DUPLICATE_LISTING_YEAR'); return; }
      resolvedSeen[it.key] = true;
    });
    if (bindingErrors.length) return jsonResponse_({success:false,error:'REGULAR_FORECAST_BATCH_INVALID',detail:bindingErrors.join('; '),zero_write:true});

    // Bound listing + year is the only write key. Unbound legacy rows remain untouched.
    var bkToRow = {};
    for (var r = 1; r < fcData.length; r++) {
      var rsku = String(fcData[r][fcCol('sku')] || '').trim();
      if (!rsku) continue;
      var boundId = String(fcData[r][fcCol('marketplace_sku_id')] || '').trim();
      if (!boundId && String(fcData[r][fcCol('forecast_binding_status')] || '') !== 'REVIEW_REQUIRED' && String(fcData[r][fcCol('inventory_condition')] || 'NEW').toUpperCase() === 'NEW') {
        var legacy = listings.filter(function(l){return (l.inventory_condition || 'NEW') === 'NEW' && ['company','country','marketplace','sku'].every(function(k){return l[k] === String(fcData[r][fcCol(k)] || '').trim();});});
        if (legacy.length === 1) boundId = legacy[0].marketplace_sku_id;
      }
      if (!boundId) continue;
      var key0 = bk(String(fcData[r][fcCol('year')] || '').trim(), boundId);
      if (bkToRow[key0]) return jsonResponse_({success:false,error:'FORECAST_DUPLICATE_LISTING_YEAR',zero_write:true});
      bkToRow[key0] = {
        row: r + 1,
        forecastId: String(fcData[r][fcCol('forecast_id')] || '').trim(),
        status: String(fcData[r][fcCol('forecast_status')] || '').trim()
      };
    }

    var now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');

    // --- STEP 7: the whole write plan, in memory. Still zero mutations at this point. -----------
    var updateOps = [];   // { row, runs: [{start, values}] }
    var insertRows = [];  // full-width arrays for ONE append block
    for (var p = 0; p < plan.length; p++) {
      var it = plan[p];
      if (!it) continue;                                   // a skipped duplicate: no write, result already set
      var existing = bkToRow[it.key];

      if (existing && existing.row !== -1) {
        // UPDATE — only the columns this writer owns. fc_share and created_at are absent by
        // construction: they are never added to `pairs`, so no run can span them.
        var pairs = [];
        pairs.push({c:fcCol('marketplace_sku_id'),v:it.listing.marketplace_sku_id});
        pairs.push({c:fcCol('site_sku'),v:it.listing.site_sku});
        pairs.push({c:fcCol('inventory_condition'),v:it.listing.inventory_condition || 'NEW'});
        pairs.push({c:fcCol('forecast_binding_status'),v:'BOUND'});
        if (fcCol('category') !== -1) pairs.push({ c: fcCol('category'), v: it.meta.category });
        if (fcCol('series') !== -1) pairs.push({ c: fcCol('series'), v: it.meta.series });
        for (var mi = 0; mi < months.length; mi++) {
          if (fcCol(months[mi]) !== -1) pairs.push({ c: fcCol(months[mi]), v: it.monthVals[mi] });
        }
        if (fcCol('total_fc') !== -1) pairs.push({ c: fcCol('total_fc'), v: it.totalFc });
        if (fcCol('source') !== -1) pairs.push({ c: fcCol('source'), v: sourceDefault });
        if (fcCol('forecast_status') !== -1 && (!existing.status || overwriteStatus)) {
          pairs.push({ c: fcCol('forecast_status'), v: forecastStatusDefault });
        }
        if (fcCol('updated_at') !== -1) pairs.push({ c: fcCol('updated_at'), v: now });
        updateOps.push({ row: existing.row, runs: fcRegContiguousRuns_(pairs) });
        results[p] = Object.assign({}, it.base, { status: 'updated', message: 'Updated existing forecast', forecast_id: existing.forecastId });
      } else {
        var fid = 'FC-' + it.year + '-' + Utilities.getUuid().replace(/-/g, '').substring(0, 8);
        var newRow = new Array(fcHeaders.length).fill('');
        if (fcCol('forecast_id') !== -1) newRow[fcCol('forecast_id')] = fid;
        if (fcCol('year') !== -1) newRow[fcCol('year')] = it.year;
        if (fcCol('company') !== -1) newRow[fcCol('company')] = it.company;
        if (fcCol('country') !== -1) newRow[fcCol('country')] = it.country;
        if (fcCol('marketplace') !== -1) newRow[fcCol('marketplace')] = it.marketplace;
        if (fcCol('sku') !== -1) newRow[fcCol('sku')] = it.sku;
        newRow[fcCol('marketplace_sku_id')] = it.listing.marketplace_sku_id;
        newRow[fcCol('site_sku')] = it.listing.site_sku;
        newRow[fcCol('inventory_condition')] = it.listing.inventory_condition || 'NEW';
        newRow[fcCol('forecast_binding_status')] = 'BOUND';
        if (fcCol('category') !== -1) newRow[fcCol('category')] = it.meta.category;
        if (fcCol('series') !== -1) newRow[fcCol('series')] = it.meta.series;
        for (var mj = 0; mj < months.length; mj++) {
          if (fcCol(months[mj]) !== -1) newRow[fcCol(months[mj])] = it.monthVals[mj];
        }
        if (fcCol('total_fc') !== -1) newRow[fcCol('total_fc')] = it.totalFc;
        if (fcCol('fc_share') !== -1) newRow[fcCol('fc_share')] = '';
        if (fcCol('forecast_status') !== -1) newRow[fcCol('forecast_status')] = forecastStatusDefault;
        if (fcCol('source') !== -1) newRow[fcCol('source')] = sourceDefault;
        if (fcCol('created_at') !== -1) newRow[fcCol('created_at')] = now;
        if (fcCol('updated_at') !== -1) newRow[fcCol('updated_at')] = now;
        insertRows.push(newRow);
        bkToRow[it.key] = { row: -1, forecastId: fid, status: forecastStatusDefault };
        results[p] = Object.assign({}, it.base, { status: 'created', message: 'Created new forecast', forecast_id: fid });
      }
    }

    // --- STEP 8: THE FIRST MUTATION. Everything above this line is memory. ----------------------
    for (var u = 0; u < updateOps.length; u++) {
      var op = updateOps[u];
      for (var q = 0; q < op.runs.length; q++) {
        var run = op.runs[q];
        fcSheet.getRange(op.row, run.start + 1, 1, run.values.length).setValues([run.values]);
      }
    }
    if (insertRows.length) {
      // ONE block for every insert, appended past the last row the locked snapshot saw.
      fcSheet.getRange(fcSheet.getLastRow() + 1, 1, insertRows.length, fcHeaders.length).setValues(insertRows);
    }

    var summary = { total: rows.length, created: 0, updated: 0, skipped: 0, error: 0 };
    results.forEach(function (x) { if (x && summary[x.status] !== undefined) summary[x.status]++; });
    return jsonResponse_({ success: true, data: { summary: summary, results: results,
      write_plan: { updated_rows: updateOps.length, inserted_rows: insertRows.length,
                    set_values_calls: updateOps.reduce(function (n, o) { return n + o.runs.length; }, 0)
                      + (insertRows.length ? 1 : 0),
                    append_row_calls: 0, set_value_calls: 0 } } });
  } catch (e) {
    return jsonResponse_({ success: false, error: String(e && e.message ? e.message : e) });
  } finally {
    try { lock.releaseLock(); } catch (e2) {}
  }
}
