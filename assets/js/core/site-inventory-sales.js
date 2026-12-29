(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.KMSALES = api;
}(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  var VERSION = 'SITE_AVG_SALES_V1', TTL = 300000;
  function copy(v) { return JSON.parse(JSON.stringify(v)); }
  function fail(code) { var e = new Error(code); e.code = code; throw e; }
  function validate(r, request) {
    var error = r && ((r.errors && r.errors[0]) || r.error);
    if (!r || r.success !== true) fail(error && /^SALES_[A-Z_]+$/.test(error.code) ? error.code : 'SALES_READ_FAILED');
    if (!r.meta || r.meta.projection !== VERSION || r.meta.allocationSnapshotRequired !== false) fail('SALES_BACKEND_UPDATE_REQUIRED');
    if (typeof r.meta.sourceRevision !== 'string' || !r.meta.sourceRevision || !/^\d{4}-\d{2}-\d{2}$/.test(r.meta.calculationDate || '')) fail('SALES_RESPONSE_INVALID');
    var s = r.data && r.data.scope, lines = r.data && r.data.lines, by = Object.create(null);
    if (!s || ['marketplaceId', 'company', 'country', 'marketplace'].some(function (k) { return s[k] !== request.scope[k]; }) || !Array.isArray(lines) || lines.length !== request.skus.length) fail('SALES_RESPONSE_SCOPE_MISMATCH');
    lines.forEach(function (l) {
      var b = l && l.horizonBasis, n = b && b.avgSalesPerDay;
      if (!l || typeof l.sku !== 'string' || by[l.sku] || request.skus.indexOf(l.sku) < 0 || !b ||
          (b.basisQualityError ? n !== null : typeof n !== 'number' || !isFinite(n) || n < 0)) fail('SALES_RESPONSE_INVALID');
      by[l.sku] = true;
    });
    return r;
  }
  function create(io) {
    var entries = Object.create(null), generation = 0;
    function invalidate() { generation++; entries = Object.create(null); }
    function stamp() {
      var auth = io.auth();
      if (typeof auth !== 'string' || !auth) fail('SALES_AUTH_REQUIRED');
      return JSON.stringify([auth, io.epoch(), io.env ? io.env() : '']);
    }
    function read(request) {
      var req = copy(request), started, key, g = generation;
      try {
        req.skus.sort();
        started = stamp(); key = JSON.stringify([started, req]);
        var old = entries[key];
        if (old && old.value && io.now() - old.at < TTL) return Promise.resolve(copy(old.value));
        if (old && old.pending) return old.pending.then(copy);
      } catch (e) { return Promise.reject(e); }
      var entry = {}, batches = [];
      for (var i = 0; i < req.skus.length; i += 200) batches.push({ scope: req.scope, skus: req.skus.slice(i, i + 200) });
      entry.pending = Promise.resolve().then(function () {
        if (!batches.length) fail('SALES_REQUEST_EMPTY');
        // Sequential batches avoid multiplying Apps Script executions; mixed revisions are refused.
        var out = null;
        return batches.reduce(function (p, b) { return p.then(function () {
          if (g !== generation || stamp() !== started) fail('SALES_SUPERSEDED');
          return io.load(copy(b)).then(function (v) {
            v = validate(v, b);
            if (!out) out = copy(v);
            else {
              if (out.meta.sourceRevision !== v.meta.sourceRevision || out.meta.calculationDate !== v.meta.calculationDate) fail('SALES_SOURCE_CHANGED');
              out.data.lines = out.data.lines.concat(copy(v.data.lines));
            }
          });
        }); }, Promise.resolve()).then(function () {
          if (g !== generation || stamp() !== started) fail('SALES_SUPERSEDED');
          entry.value = copy(out); entry.at = io.now(); entry.pending = null;
          return out;
        });
      }).catch(function (e) { if (entries[key] === entry) delete entries[key]; throw e; });
      entries[key] = entry;
      return entry.pending.then(copy);
    }
    return { read: read, invalidate: invalidate, stamp: stamp };
  }
  return { version: VERSION, create: create, validate: validate, ttlMs: TTL };
}));
