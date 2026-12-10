(function (root) {
  'use strict';
  var TABLES = ['shipments', 'shipment_lines', 'shipping_plans', 'shipping_plan_lines'];
  var GETTERS = ['getShipments', 'getShipmentLines', 'getShippingPlans', 'getShippingPlanLines'];
  var TERMINAL = /^(completed|received|closed|cancelled|canceled|delivered)$/;
  function str(v) { return String(v == null ? '' : v).trim(); }
  function key(v) { return str(v).toLowerCase(); }
  function scopeOf(s) {
    if (!s || ['company', 'country', 'marketplace'].some(function (k) { return typeof s[k] !== 'string' || !str(s[k]); })) return null;
    if (/multi|merged|mixed|combined/.test(key(s.marketplace))) return null;
    return { company: str(s.company), country: str(s.country), marketplace: str(s.marketplace) };
  }
  function scopeKey(s) { return JSON.stringify([key(s.company), key(s.country), key(s.marketplace)]); }
  function fail(code) { return Object.freeze({ state: 'FAILED', code: code, reason: code }); }
  function reject(code) { var e = new Error(code); e.onWayCode = code; throw e; }
  function index(rows, field) {
    var out = new Map();
    rows.forEach(function (r) {
      var id = r && str(r[field]); if (!id) reject('IDENTITY_MISSING');
      if (out.has(id)) reject('IDENTITY_DUPLICATE'); out.set(id, r);
    }); return out;
  }
  function number(v, blankZero) {
    if (v == null || str(v) === '') { if (blankZero) return 0; reject('QUANTITY_INVALID'); }
    if (typeof v !== 'number' && (typeof v !== 'string' || !/^\+?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(str(v)))) reject('QUANTITY_INVALID');
    var n = Number(v); if (!isFinite(n) || n < 0 || n > Number.MAX_SAFE_INTEGER) reject('QUANTITY_INVALID'); return n;
  }
  function quantities(line) {
    var raw = line.raw;
    if (raw && typeof raw === 'object') {
      var qty = raw.shipment_qty; if (qty == null || str(qty) === '') qty = raw.qty;
      return [number(qty, false), number(raw.shipment_received_qty, true)];
    }
    return [number(line.shipmentQty, false), number(line.shipmentReceivedQty, true)];
  }
  function project(model, scope, options) {
    var site = scopeOf(scope); if (!site) return fail('SCOPE_INVALID');
    try {
      if (!model || GETTERS.some(function (g) { return !Array.isArray(model[g]); })) reject('MODEL_INCOMPLETE');
      var ships = index(model.getShipments, 'shipmentId'), plans = index(model.getShippingPlans, 'shippingPlanId');
      var planLines = index(model.getShippingPlanLines, 'shippingPlanLineId'); index(model.getShipmentLines, 'shipmentLineId');
      var totals = Object.create(null), wanted = scopeKey(site);
      model.getShipmentLines.forEach(function (line) {
        var shipment = ships.get(str(line.shipmentId)); if (!shipment) reject('SHIPMENT_UNRESOLVED');
        if (TERMINAL.test(key(shipment.status))) return;
        if (str(shipment.recordOrigin) === 'IMPORT_HISTORICAL' && str(shipment.openingSupplyMode) && !/^(DISPLAY_ONLY|COUNTED)$/.test(str(shipment.openingSupplyMode).toUpperCase())) return;
        var q = quantities(line), remaining = Math.max(q[0] - q[1], 0);
        if (!remaining) return;
        var receiver = shipment;
        if (str(line.shippingPlanLineId)) {
          var pl = planLines.get(str(line.shippingPlanLineId));
          receiver = pl && plans.get(str(pl.shippingPlanId));
          if (!receiver || !scopeOf(receiver)) reject('LINEAGE_UNRESOLVED');
        }
        var resolved = scopeOf(receiver); if (!resolved || scopeKey(resolved) !== wanted) return;
        if (options && options.dispatchedOnly) {
          var status = key(shipment.status);
          if (/^(draft|ready_to_ship|approved|pending)$/.test(status)) return;
          if (!/^(shipped|in_transit|arrived|partial_received|partially_received|stuck)$/.test(status)) reject('SHIPMENT_STATUS_UNKNOWN');
        }
        var sku = key(line.sku); if (!sku) reject('SKU_MISSING');
        var total = (totals[sku] || 0) + remaining;
        if (!isFinite(total) || total > Number.MAX_SAFE_INTEGER) reject('QUANTITY_INVALID');
        totals[sku] = total;
      });
      return Object.freeze({ state: 'READY', scope: Object.freeze(site), totals: Object.freeze(totals) });
    } catch (e) { return fail(e && e.onWayCode || 'PROJECTION_FAILED'); }
  }
  function validate(env, site) {
    if (!env || env.success !== true || !env.data) reject('READ_FAILED');
    var d = env.data;
    if (TABLES.some(function (t) { return !Array.isArray(d[t]) || !d.capped || d.capped[t] !== false; })) reject('RESPONSE_INCOMPLETE');
    var echo = d.requestEcho, echoed = echo && echo.siteScope, only = echo && echo.only;
    if (!echoed || ['company', 'country', 'marketplace'].some(function (k) { return echoed[k] !== site[k]; })) reject('SCOPE_UNPROVEN');
    if (!Array.isArray(only) || only.length !== TABLES.length || new Set(only).size !== TABLES.length || TABLES.some(function (t) { return only.indexOf(t) < 0; })) reject('TABLE_SCOPE_UNPROVEN');
    return d;
  }
  function createReader(options) {
    var opts = options || {}, cache = new Map();
    function start(site, id) {
      var entry = { result: Object.freeze({ state: 'LOADING' }), promise: null }; cache.set(id, entry);
      entry.promise = Promise.resolve().then(function () {
        if (!opts.api || typeof opts.api.getWorkspace !== 'function' || typeof opts.adapt !== 'function') reject('READER_UNAVAILABLE');
        return opts.api.getWorkspace('inventoryReplenishment', { only: TABLES.slice(), siteScope: site, include: { summary: false } });
      }).then(function (env) {
        var raw = validate(env, site), model = opts.adapt(raw);
        if (!model || GETTERS.some(function (g, i) { return !Array.isArray(model[g]) || model[g].length !== raw[TABLES[i]].length; })) reject('ADAPTER_DATA_UNVERIFIED');
        return project(model, site, opts);
      }).catch(function (e) { return fail(e && e.onWayCode || 'READ_FAILED'); }).then(function (result) {
        if (cache.get(id) !== entry) return fail('READ_SUPERSEDED');
        entry.result = result; return result;
      }); return entry.promise;
    }
    return {
      read: function (scope) {
        var site = scopeOf(scope); if (!site) return Promise.resolve(fail('SCOPE_INVALID'));
        var id = scopeKey(site), entry = cache.get(id); return entry ? entry.promise : start(site, id);
      },
      peek: function (scope) {
        var site = scopeOf(scope); if (!site) return fail('SCOPE_INVALID');
        var entry = cache.get(scopeKey(site)); return entry ? entry.result : Object.freeze({ state: 'NOT_LOADED' });
      },
      retry: function (scope) {
        var site = scopeOf(scope); return site ? start(site, scopeKey(site)) : Promise.resolve(fail('SCOPE_INVALID'));
      }
    };
  }
  var api = { createReader: createReader, project: project, version: 'LIVE-SHIPPING-ONWAY-20261208-V1' };
  root.KM = root.KM || {}; root.KM.shipmentOnWay = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
