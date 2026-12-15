// Kitchen Mama Operation System — API FOUNDATION (Phase API-1, Round A).
// -----------------------------------------------------------------------------
// A PURE, DEPENDENCY-FREE, ZERO-BUSINESS-LOGIC transport-foundation layer that becomes the base of the
// future Workspace API. It ONLY routes; it authors no domain calculation, no allocation, no recommendation,
// no submit, no formula. Every existing page keeps working unchanged: with the feature flag OFF
// (USE_WORKSPACE_API = false, the production default) every request delegates to the legacy surface
// (`window.KM.DB.*` / `WEB_APP_FETCH`) exactly as today.
//
// Architecture (each layer is independent + separately testable):
//     ApiClient  →  ApiTransport  →  ApiDispatcher  →  WorkspaceResolver  →  ResponseEnvelope
//                              ↘  ErrorEnvelope   ↘  Cache (memory only, TTL=0)  ↘  LegacyAdapter
//
// Contracts frozen here:
//   • Response envelope : { success, data, meta, errors }
//   • Error envelope    : errors[] of { code, message, details }  — NEVER a raw thrown String.
//   • Feature flag       : USE_WORKSPACE_API (default false → legacy).
//   • Workspace Registry : the 7 domain workspaces are REGISTERED only (not implemented this round).
//   • Security           : forbidden schema/structural operations (create sheet / append header /
//                          modify schema / migrate) are refused at the API boundary, mirroring KMSAFE
//                          (S0.5). The server-side KMSAFE gate remains the ultimate authority; this is a
//                          redundant client-side fail-closed guard.
//
// Determinism: no wall-clock reads, no RNG, no locale collation. Input is never mutated. Envelopes are JSON-safe.

(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; }
  if (typeof window !== 'undefined') {
    window.KM = window.KM || {};
    window.KM.apiFoundation = api;                       // the factory/namespace
    if (!window.KM.api) { window.KM.api = api.createDefault(); }   // the default live instance (inert while flag is off)
  }
  if (typeof root !== 'undefined' && root) { root.KMAPI = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var API_VERSION = '1';

  // ---- feature flag (production default = legacy) --------------------------------------------------------
  var FEATURE_FLAGS_DEFAULT = { USE_WORKSPACE_API: false };

  // ---- enums ---------------------------------------------------------------------------------------------
  var REQUEST_KIND = { WORKSPACE: 'workspace', COMMAND: 'command' };
  var SOURCE = { LEGACY: 'legacy', WORKSPACE: 'workspace', GUARD: 'guard' };
  var WORKSPACE_STATUS = { REGISTERED: 'REGISTERED', IMPLEMENTED: 'IMPLEMENTED' };

  // ---- canonical error taxonomy (structured; never a bare string) ---------------------------------------
  var API_ERROR_CODES = {
    INVALID_REQUEST: 'INVALID_REQUEST',
    UNKNOWN_ACTION: 'UNKNOWN_ACTION',
    UNKNOWN_WORKSPACE: 'UNKNOWN_WORKSPACE',
    WORKSPACE_NOT_IMPLEMENTED: 'WORKSPACE_NOT_IMPLEMENTED',
    FORBIDDEN_OPERATION: 'FORBIDDEN_OPERATION',
    LEGACY_ADAPTER_MISSING: 'LEGACY_ADAPTER_MISSING',
    TRANSPORT_NOT_CONFIGURED: 'TRANSPORT_NOT_CONFIGURED',
    TRANSPORT_URL_INVALID: 'TRANSPORT_URL_INVALID',
    TRANSPORT_ERROR: 'TRANSPORT_ERROR',
    TRANSPORT_NON_JSON_RESPONSE: 'TRANSPORT_NON_JSON_RESPONSE',
    // F1-7N-FB-4C-R1 — the four states that were previously all reported as BACKEND_ERROR, which is why a
    // one-time load failure on SKU Details / SKU Regional Details looked like a mystery instead of a fact.
    CLIENT_ACTION_REQUIRED: 'CLIENT_ACTION_REQUIRED',              // caught BEFORE any network call
    DEPLOYMENT_CONTRACT_MISMATCH: 'DEPLOYMENT_CONTRACT_MISMATCH',  // the deployment does not know this action
    REQUEST_METHOD_DOWNGRADED: 'REQUEST_METHOD_DOWNGRADED',        // a POST arrived at doGet (redirect follow)
    RESPONSE_ACTION_MISMATCH: 'RESPONSE_ACTION_MISMATCH',          // the answer is not to the question we asked
    // F1-7N-FB-4E §C/§L — the codes that let a shared transport fault be NAMED rather than approximated.
    API_ENDPOINT_CONFIGURATION_INVALID: 'API_ENDPOINT_CONFIGURATION_INVALID',  // refused LOCALLY, before the network
    HTTP_NOT_FOUND_HTML: 'HTTP_NOT_FOUND_HTML',                    // a 404 web page — source identified separately
    AUTH_OR_ACCESS_HTML: 'AUTH_OR_ACCESS_HTML',                    // a Google sign-in / access page
    RESPONSE_REQUEST_ID_MISMATCH: 'RESPONSE_REQUEST_ID_MISMATCH',  // the answer belongs to a different request
    RESPONSE_CORRELATION_UNPROVEN: 'RESPONSE_CORRELATION_UNPROVEN',// cannot be tied to this request either way
    INTERNAL_ERROR: 'INTERNAL_ERROR'
  };

  // F1-7N-FB-4C-R1 §E — THE ROUTER'S TERMINAL "I DO NOT KNOW THIS ACTION" RESPONSES.
  //
  // This is the SAME authority operation-system-db-api.js already uses (KM_UNKNOWN_ACTION_PATTERNS_). It is
  // duplicated here deliberately and with the reason recorded, because km-api-foundation.js loads INDEPENDENTLY
  // of the db-api module and must not acquire a load-order dependency on it; a mirrored regression test pins the
  // two lists byte-identical so they cannot drift.
  //
  // WHY IT MATTERS HERE. The db-api runners already classified these strings as DEPLOYMENT_CONTRACT_MISMATCH and
  // told the operator to publish a new deployment. The WORKSPACE path - the one both SKU pages use - did not: its
  // normalizer turned any bare `error` string into { code:'BACKEND_ERROR' }. So the one response this codebase
  // already knew how to explain reached these two pages as an unexplained backend error with no next action.
  var UNKNOWN_ACTION_PATTERNS = [
    /^Invalid POST action\b/i,
    /^Missing or invalid action parameter\b/i,
    /^Invalid action\b/i,
    /^Unsupported action\b/i
  ];
  function isUnknownActionText(errText) {
    var t = String(errText == null ? '' : errText).trim();
    for (var i = 0; i < UNKNOWN_ACTION_PATTERNS.length; i++) { if (UNKNOWN_ACTION_PATTERNS[i].test(t)) return true; }
    return false;
  }
  // doGet's terminal message lists ONLY the actions doGet itself serves. Seeing that specific list is therefore
  // positive evidence that the request was answered by doGet - i.e. it arrived as a GET - even though every
  // workspace read is sent as a POST. That is the redirect downgrade, not a stale deployment.
  var DOGET_TERMINAL_HINT = /Use:\s*getOperationDb\s*,\s*getTable/i;
  function looksLikeDoGetAnswer(errText) { return DOGET_TERMINAL_HINT.test(String(errText == null ? '' : errText)); }

  // ---- forbidden schema/structural operations (mirror of KMSAFE S0/S0.5 STRUCTURAL_OPS + schema verbs) ---
  // Authority is server-side KMSAFE (supply-planning-production-safety.js). This frozen mirror lets the API
  // boundary fail-closed WITHOUT a load-order dependency on the safety bundle; a caller may inject extra
  // forbidden tokens. Matching is exact (case-insensitive) OR by a forbidden verb prefix.
  var FORBIDDEN_ACTIONS = [
    // ── exact KMSAFE STRUCTURAL_OPS mirror (structural / destructive sheet APIs) ──
    'clear', 'clearContent', 'clearContents', 'deleteRow', 'deleteRows', 'deleteColumn', 'deleteColumns',
    'insertRowsBefore', 'insertRowsAfter', 'insertColumnsBefore', 'insertColumnsAfter', 'insertColumns', 'insertColumn',
    'deleteSheet', 'insertSheet', 'copyTo', 'moveTo', 'setName', 'renameSheet', 'resetSheet', 'reinitializeSheet',
    // ── KMSAFE WHOLE_SHEET_OPS mirror ──
    'wholeSheetSetValues', 'replaceSheet', 'rebuildSheet',
    // ── header-write + schema-migration verbs (S0.5 barriers) ──
    'createSheet', 'insertRow', 'insertRows', 'appendHeader', 'writeHeader', 'setHeader',
    'modifySchema', 'alterSchema', 'migrate', 'migrateSchema', 'runMigration', 'provisionSchema', 'clearSheet'
  ];
  var FORBIDDEN_VERB_PREFIXES = ['createsheet', 'insertsheet', 'deletesheet', 'appendheader', 'writeheader',
    'modifyschema', 'alterschema', 'migrate', 'provisionschema', 'insertcolumn', 'deletecolumn',
    'clearsheet', 'replacesheet', 'rebuildsheet'];

  // ---- the 7 domain workspaces (REGISTERED only this round) ---------------------------------------------
  var DEFAULT_WORKSPACES = [
    { name: 'weeklyShipping', label: 'Weekly Shipping',
      tables: ['shipping_plans', 'shipping_plan_lines', 'carriers', 'carrier_rate_cards', 'sku_details'], legacyRead: 'getOperationDb' },
    { name: 'inventoryReplenishment', label: 'Inventory Replenishment',
      tables: ['marketplace_skus', 'sku_details', 'overseas_inventory_snapshot', 'amazon_inventory_snapshot', 'fc_regular_forecast', 'shipping_allocation_drafts'], legacyRead: 'getOperationDb' },
    { name: 'requestOrder', label: 'Request Order',
      tables: ['request_orders', 'request_order_lines', 'request_order_line_sources', 'fc_regular_forecast', 'marketplace_skus'], legacyRead: 'getOperationDb' },
    { name: 'purchaseOrder', label: 'Purchase Order',
      tables: ['purchase_orders', 'purchase_order_lines', 'request_orders'], legacyRead: 'getOperationDb' },
    { name: 'shipment', label: 'Shipment',
      tables: ['shipments', 'shipment_lines', 'shipping_plans', 'carriers', 'warehouses'], legacyRead: 'getOperationDb' },
    { name: 'fcSummary', label: 'FC Summary',
      tables: ['fc_regular_forecast', 'fc_special_events', 'fc_target_rules', 'campaigns', 'campaign_sku_lines', 'marketplace_skus'], legacyRead: 'getOperationDb' },
    { name: 'skuDetails', label: 'SKU Details',
      tables: ['sku_details', 'tax_referral_rates', 'tax_rate_components', 'marketplace_skus', 'sku_regional_details'], legacyRead: 'getOperationDb' },
    // F1-7N-FB-4E-R3 §C — Overseas Stock. Its FOUR tables were four separate getTable requests at mount, which
    // R3 §A measured; on Apps Script each request is a separate Web App execution, so this collapses four cold
    // starts into one. `legacyRead` is the four-table scoped fan-out, NOT getOperationDb: the fallback for this
    // page has never been a whole-DB read and must not become one.
    { name: 'overseasStock', label: 'Overseas Stock',
      tables: ['overseas_inventory_snapshot', 'overseas_inventory_movements', 'warehouses', 'sku_details'],
      legacyRead: 'getTable(x4)' },
    { name: 'factoryInventory', label: 'Factory Inventory',
      tables: ['factory_stock', 'warehouses', 'sku_details', 'sku_regional_details'], legacyRead: 'getTable(x4)' },
    // Recommendation READ-ONLY workspace (F1-4B-A) — targeted canonical tables consumed by KMPA/KMPS (never getOperationDb).
    { name: 'recommendation', label: 'Recommendation',
      tables: ['sku_details', 'marketplace_skus', 'warehouses', 'marketplaces', 'fc_regular_forecast', 'fc_special_events',
        'amazon_inventory_snapshot', 'overseas_inventory_snapshot', 'factory_stock', 'shipping_plans', 'shipments'], legacyRead: 'getOperationDb' }
  ];

  // ---- small helpers -------------------------------------------------------------------------------------
  function isObj(x) { return x && typeof x === 'object' && !Array.isArray(x); }
  function normName(v) { return String(v === undefined || v === null ? '' : v).trim(); }
  function lc(v) { return normName(v).toLowerCase(); }

  // =======================================================================================================
  // FACTORY — every dependency is injectable so the whole layer is deterministically testable.
  // =======================================================================================================
  function createApiFoundation(deps) {
    deps = deps || {};

    var flags = {};
    (function () { for (var k in FEATURE_FLAGS_DEFAULT) flags[k] = FEATURE_FLAGS_DEFAULT[k]; })();
    if (isObj(deps.flags)) { for (var f in deps.flags) flags[f] = deps.flags[f]; }

    // Legacy authority is resolved at CALL TIME (never captured once) unless a fixed instance is injected
    // (tests). This prevents a stale-KM.DB reference if window.KM.DB is attached/replaced after the
    // Foundation loads — the LegacyAdapter always delegates to the currently-active KM.DB. (API-1.5 fix.)
    var injectedLegacy = deps.legacy || null;
    function resolveLegacy() {
      if (injectedLegacy) return injectedLegacy;
      return (typeof window !== 'undefined' && window.KM && window.KM.DB) || {};
    }

    // ---- forbidden set (frozen mirror + optional injected extras) --------------------------------------
    var _forbidden = {};
    FORBIDDEN_ACTIONS.forEach(function (a) { _forbidden[lc(a)] = true; });
    if (Array.isArray(deps.forbidden)) { deps.forbidden.forEach(function (a) { _forbidden[lc(a)] = true; }); }
    function isForbiddenAction(action) {
      var a = lc(action);
      if (a === '') return false;
      if (_forbidden[a] === true) return true;
      for (var i = 0; i < FORBIDDEN_VERB_PREFIXES.length; i++) { if (a.indexOf(FORBIDDEN_VERB_PREFIXES[i]) === 0) return true; }
      return false;
    }

    // ---- ResponseEnvelope + ErrorEnvelope (the ONLY shapes crossing the boundary) ---------------------
    function buildMeta(extra) {
      var m = { apiVersion: API_VERSION, source: null, mode: null, workspace: null, action: null, cached: false };
      if (isObj(extra)) { for (var k in extra) m[k] = extra[k]; }
      return m;
    }
    function buildResponse(data, meta) {
      return { success: true, data: (data === undefined ? null : data), meta: buildMeta(meta), errors: [] };
    }
    function buildError(code, message, details, meta) {
      return {
        success: false, data: null, meta: buildMeta(meta),
        errors: [{ code: normName(code) || API_ERROR_CODES.INTERNAL_ERROR, message: String(message == null ? code : message), details: (details === undefined ? null : details) }]
      };
    }
    // Map any thrown value → structured error envelope (NEVER re-throw a string).
    function errorFromException(err, meta) {
      var code = API_ERROR_CODES.INTERNAL_ERROR, msg = 'internal error', details = null;
      if (err && typeof err === 'object') {
        if (err.apiCode) code = err.apiCode;
        else if (err.safetyToken) { code = API_ERROR_CODES.FORBIDDEN_OPERATION; details = { safetyToken: err.safetyToken }; }
        else code = API_ERROR_CODES.TRANSPORT_ERROR;
        msg = err.message ? String(err.message) : code;
        // A non-JSON transport response carries SAFE diagnostic fields (status / content-type / sanitized
        // prefix) — surfaced in details so the page can show an honest cause, never the full HTML / secrets.
        if (code === API_ERROR_CODES.TRANSPORT_NON_JSON_RESPONSE) {
          details = { httpStatus: (err.transportStatus === undefined ? null : err.transportStatus),
            contentType: err.transportContentType || null, responsePrefix: err.responsePrefix || null };
        }
      } else if (typeof err === 'string') { code = API_ERROR_CODES.TRANSPORT_ERROR; msg = err; }
      return buildError(code, msg, details, meta);
    }

    // ---- SAFE response parsing (Hotfix — non-JSON never reaches a blind JSON.parse) --------------------
    // The single guard between the network Response and the canonical envelope. Apps Script can return an
    // HTML page instead of JSON — a Google login/redirect page (wrong "who has access"), an exception page,
    // a stale/wrong deployment, or a GitHub Pages fallback. A blind resp.json() would then throw the opaque
    // "Unexpected token '<' … is not valid JSON" and surface as a bare TRANSPORT_ERROR. Instead we read the
    // body as TEXT, detect a non-JSON/HTML body, and throw a STRUCTURED TRANSPORT_NON_JSON_RESPONSE carrying
    // ONLY safe diagnostics (HTTP status, Content-Type, a sanitized ≤200-char prefix). Never the full HTML.
    function _safeResponsePrefix(s) {
      var t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
      if (t.length > 200) t = t.slice(0, 200) + '…';
      return t;
    }
    function _nonJsonError(status, ctype, body) {
      var e = new Error('Server returned a non-JSON response (HTTP ' + (status == null ? '?' : status) + ', ' +
        (ctype || 'unknown content-type') + '). The endpoint likely returned an HTML page (login / redirect / ' +
        'error / wrong URL) instead of the JSON API envelope.');
      e.apiCode = API_ERROR_CODES.TRANSPORT_NON_JSON_RESPONSE;
      e.transportStatus = (typeof status === 'number') ? status : null;
      e.transportContentType = ctype || null;
      e.responsePrefix = _safeResponsePrefix(body);
      return e;
    }
    function _parseJsonTextOrThrow(raw, status, ctype) {
      var text = (typeof raw === 'string') ? raw : (raw == null ? '' : String(raw));
      var trimmed = text.replace(/^﻿/, '').trim();
      if (trimmed === '' || /^<(!doctype|html|\?xml|head|body)/i.test(trimmed)) throw _nonJsonError(status, ctype, trimmed);
      try { return JSON.parse(trimmed); } catch (e) { throw _nonJsonError(status, ctype, trimmed); }
    }
    function safeReadJsonResponse(resp) {
      if (!resp || typeof resp !== 'object') return resp;   // already a parsed value (some injected fetchers)
      var status = (typeof resp.status === 'number') ? resp.status : null;
      var ctype = '';
      try { if (resp.headers && typeof resp.headers.get === 'function') ctype = resp.headers.get('content-type') || ''; } catch (e0) { /* ignore */ }
      // Prefer text() so a non-JSON body never throws an opaque SyntaxError inside json().
      if (typeof resp.text === 'function') {
        return Promise.resolve(resp.text()).then(function (raw) { return _parseJsonTextOrThrow(raw, status, ctype); });
      }
      // Response-like with only json() (e.g. injected test fetchers) → guard the parse so a non-JSON/HTML
      // body still becomes a structured TRANSPORT_NON_JSON_RESPONSE instead of an opaque rejection.
      if (typeof resp.json === 'function') {
        return Promise.resolve().then(function () { return resp.json(); }).then(function (v) { return v; },
          function (err) { throw _nonJsonError(status, ctype, (err && err.message) || ''); });
      }
      return resp;   // plain object → already the parsed envelope
    }

    // ---- Cache Layer (memory only; TTL = 0 → interface present, never actually caches) -----------------
    var _cacheStore = {};
    var cache = {
      ttl: 0,
      get: function (/* key */) { return null; },                 // TTL=0 ⇒ always a miss (no stale data)
      set: function (key, val) { if (this.ttl > 0 && key != null) { _cacheStore[String(key)] = val; } return val; },
      invalidate: function (key) { if (key != null) delete _cacheStore[String(key)]; },
      clear: function () { _cacheStore = {}; },
      size: function () { return Object.keys(_cacheStore).length; }
    };

    // ---- Workspace Registry + WorkspaceResolver --------------------------------------------------------
    var _registry = {};
    function register(name, def) {
      var n = normName(name);
      if (n === '') { var e = new Error('workspace name required'); e.apiCode = API_ERROR_CODES.INVALID_REQUEST; throw e; }
      def = def || {};
      _registry[n] = {
        name: n, label: def.label || n, status: def.status || WORKSPACE_STATUS.REGISTERED,
        tables: Array.isArray(def.tables) ? def.tables.slice() : [],
        legacyRead: def.legacyRead || 'getOperationDb',
        resolver: (typeof def.resolver === 'function') ? def.resolver : null
      };
      return _registry[n];
    }
    function getWorkspace(name) { return _registry[normName(name)] || null; }
    function hasWorkspace(name) { return Object.prototype.hasOwnProperty.call(_registry, normName(name)); }
    function listWorkspaces() { return Object.keys(_registry).map(function (k) {
      var d = _registry[k]; return { name: d.name, label: d.label, status: d.status, tables: d.tables.slice(), implemented: d.status === WORKSPACE_STATUS.IMPLEMENTED }; }); }
    function resolveWorkspace(name) {
      var d = getWorkspace(name);
      if (!d) return { found: false, status: null, implemented: false, def: null };
      return { found: true, status: d.status, implemented: d.status === WORKSPACE_STATUS.IMPLEMENTED, def: d };
    }
    // seed the 7 registered workspaces (a caller may override with deps.workspaces)
    (Array.isArray(deps.workspaces) ? deps.workspaces : DEFAULT_WORKSPACES).forEach(function (w) { register(w.name, w); });

    // ---- LegacyAdapter — the backward-compatibility bridge to KM.DB.* / WEB_APP_FETCH ------------------
    var legacyAdapter = {
      resolve: resolveLegacy,
      // F1-7N-FB-4C-R1 §E — exported so a page (and the regression suite) can build/inspect a canonical envelope
      // and assert the refusal, instead of trusting that every resolver remembered the rule.
      buildRequestEnvelope: buildRequestEnvelope,
      assertSendableEnvelope: assertSendableEnvelope,
      isUnknownActionText: isUnknownActionText,
      looksLikeDoGetAnswer: looksLikeDoGetAnswer,
      unknownActionPatterns: function () { return UNKNOWN_ACTION_PATTERNS.map(function (r) { return r.source; }); },
      hasCommand: function (action) { return typeof resolveLegacy()[normName(action)] === 'function'; },
      command: function (action, payload) {
        var lg = resolveLegacy(), a = normName(action);
        if (typeof lg[a] !== 'function') { var e = new Error('legacy command not found: ' + a); e.apiCode = API_ERROR_CODES.UNKNOWN_ACTION; return Promise.reject(e); }
        try { return Promise.resolve(lg[a](payload)); } catch (err) { return Promise.reject(err); }   // preserve a legacy throw as a rejection (→ structured error)
      },
      read: function (name, params) {
        var lg = resolveLegacy(), d = getWorkspace(name);
        var reader = (d && d.legacyRead) || 'getOperationDb';
        if (typeof lg[reader] !== 'function') { var e = new Error('legacy reader not found: ' + reader); e.apiCode = API_ERROR_CODES.LEGACY_ADAPTER_MISSING; return Promise.reject(e); }
        try { return Promise.resolve(lg[reader](params)); } catch (err) { return Promise.reject(err); }
      }
    };

    // ---- ApiTransport (Hotfix T1) — Workspace POST/GET over the EXISTING canonical Web App endpoint. --------
    // The URL is resolved AT CALL TIME (never captured once) from the single frontend authority — no duplicate
    // literal URL lives here. Priority: injected deps.baseUrl / deps.getBaseUrl (tests) → window.KM.DB.getApiBaseUrl()
    // → window.KM.config.operationDbWebAppUrl. Blank → TRANSPORT_NOT_CONFIGURED; present-but-malformed → TRANSPORT_URL_INVALID.
    var _fetcher = (typeof deps.fetch === 'function') ? deps.fetch : (typeof fetch !== 'undefined' ? fetch : null);
    function txErr(code, msg) { var e = new Error(msg || code); e.apiCode = code; return e; }
    function resolveBaseUrl() {
      if (typeof deps.baseUrl === 'string' && deps.baseUrl) return deps.baseUrl;
      if (typeof deps.getBaseUrl === 'function') { try { var u0 = deps.getBaseUrl(); if (u0) return String(u0); } catch (e) { /* fall through */ } }
      if (typeof window !== 'undefined' && window.KM) {
        if (window.KM.DB && typeof window.KM.DB.getApiBaseUrl === 'function') { try { var u1 = window.KM.DB.getApiBaseUrl(); if (u1) return String(u1); } catch (e2) { /* fall through */ } }
        if (window.KM.config && window.KM.config.operationDbWebAppUrl) return String(window.KM.config.operationDbWebAppUrl);
      }
      return '';
    }
    // F1-7N-FB-4E §B — THE ENDPOINT CHECK USED TO ACCEPT ANY HTTPS STRING.
    //
    // That is how a `/dev` URL, an Apps Script EDITOR URL, an already-consumed `script.googleusercontent.com`
    // echo target and the site's OWN GitHub Pages origin could all be dispatched: each one is a well-formed
    // https URL, so the only thing that could reject them was the network — as a 404 HTML page, which is
    // exactly the failure this round is closing. A URL fault is knowable WITHOUT asking the network, so it is
    // now decided locally by the shared authority (KM.transport), which requires the stable
    // `/macros/s/<deployment>/exec` shape and NAMES what it found instead.
    //
    // The two legacy codes are retained as the reported code for the two legacy cases (blank / malformed) so
    // existing assertions and consumers keep their meaning; everything the old check silently ACCEPTED now
    // reports API_ENDPOINT_CONFIGURATION_INVALID with an endpointClass and a reason.
    function classifyUrl(u) {
      var s = (typeof u === 'string') ? u.trim() : '';
      var tf = null;
      try { if (typeof window !== 'undefined' && window.KM && window.KM.transportFactory) tf = window.KM.transportFactory; } catch (e) { tf = null; }
      if (!tf && typeof deps.transportFactory !== 'undefined') tf = deps.transportFactory;
      if (tf && typeof tf.classifyEndpoint === 'function') {
        var fo = (typeof deps.frontendOrigin === 'string') ? deps.frontendOrigin
          : (function () { try { return (typeof window !== 'undefined' && window.location && window.location.origin) ? String(window.location.origin) : ''; } catch (e2) { return ''; } })();
        var c = tf.classifyEndpoint(s, { frontendOrigin: fo });
        if (c.ok) return { ok: true, url: s, endpointClass: c.endpointClass, maskedEndpoint: c.maskedEndpoint };
        var code = (c.endpointClass === 'BLANK') ? API_ERROR_CODES.TRANSPORT_NOT_CONFIGURED
          : (c.endpointClass === 'RELATIVE' || c.endpointClass === 'NOT_HTTPS') ? API_ERROR_CODES.TRANSPORT_URL_INVALID
          : API_ERROR_CODES.API_ENDPOINT_CONFIGURATION_INVALID;
        return { ok: false, code: code, endpointClass: c.endpointClass, reason: c.reason, maskedEndpoint: c.maskedEndpoint };
      }
      // The shared authority is not loaded (a bare unit context). Keep the original decision EXACTLY, so the
      // fallback can never be more permissive than the authority it stands in for on the one axis it knows.
      if (s === '') return { ok: false, code: API_ERROR_CODES.TRANSPORT_NOT_CONFIGURED };
      var isLocal = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(s);
      var isHttps = s.indexOf('https://') === 0;
      if (!isHttps && !isLocal) return { ok: false, code: API_ERROR_CODES.TRANSPORT_URL_INVALID };
      if (!/^https?:\/\/[^\s]+$/.test(s)) return { ok: false, code: API_ERROR_CODES.TRANSPORT_URL_INVALID };
      return { ok: true, url: s };
    }
    function maskEndpoint(u) {
      if (!u) return '';
      var m = String(u).match(/^(https?:\/\/[^/]+)\//);
      var origin = m ? m[1] : String(u);
      return /script\.google\.com/.test(u) ? (origin + '/.../exec') : (origin + '/...');   // never expose the Script ID
    }
    var transport = {
      resolveBaseUrl: resolveBaseUrl,
      safeReadJsonResponse: safeReadJsonResponse,   // SAFE parse: non-JSON/HTML → structured TRANSPORT_NON_JSON_RESPONSE
      configured: function () { return typeof _fetcher === 'function' && classifyUrl(resolveBaseUrl()).ok; },
      get: function (params) {
        if (typeof _fetcher !== 'function') return Promise.reject(txErr(API_ERROR_CODES.TRANSPORT_NOT_CONFIGURED, 'no fetch available'));
        var c = classifyUrl(resolveBaseUrl());
        if (!c.ok) return Promise.reject(txErr(c.code));
        var qs = isObj(params) ? params : {};
        var url = c.url + (c.url.indexOf('?') < 0 ? '?' : '&') + Object.keys(qs).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(qs[k]); }).join('&');
        return _fetcher(url, { method: 'GET', cache: 'no-store' });
      },
      post: function (body, opts) {
        if (typeof _fetcher !== 'function') return Promise.reject(txErr(API_ERROR_CODES.TRANSPORT_NOT_CONFIGURED, 'no fetch available'));
        var c = classifyUrl(resolveBaseUrl());
        if (!c.ok) return Promise.reject(txErr(c.code));
        // F1-7N-FB-4C-R1 §E — THE ACTION IS NEVER ONLY IN THE BODY.
        //
        // THIS IS THE ROOT-CAUSE FIX. An Apps Script /exec POST is always answered with a 302 to
        // script.googleusercontent.com, and the Fetch spec says a 302 following a POST is re-issued as a GET
        // WITH THE BODY DROPPED. Normally the redirect target carries the computed response, so nobody notices.
        // When that chain instead resolves back to /exec - which happens on a cold or re-authorising session -
        // the request arrives at doGet carrying NOTHING, and doGet answers with its terminal
        // "Missing or invalid action parameter. Use: getOperationDb, getTable, …" message. The action was built
        // correctly; the TRANSPORT lost it. That is exactly the one-time first-load failure reported on SKU
        // Details and SKU Regional Details, and exactly why a later retry looked fine.
        //
        // `redirect: 'error'` is NOT an option here: the googleusercontent redirect is how Apps Script returns
        // any POST response at all, so refusing to follow it would break every write in the system. So instead
        // the action and request id are ALSO placed in the query string, where a method downgrade cannot remove
        // them. doPost still reads the body and is completely unaffected; a downgraded GET now arrives at doGet
        // WITH its action, which lets the router name the fault (see 01_router.gs POST_ONLY_ACTION_ON_GET)
        // instead of reporting an anonymous missing parameter.
        var dto = isObj(body) ? body : {};
        var url = c.url;
        var act = normName(dto.action);
        if (act !== '') {
          var qp = 'action=' + encodeURIComponent(act) + '&km_via=post';
          var rid = normName(dto.requestId);
          if (rid !== '') qp += '&km_rid=' + encodeURIComponent(rid);
          url += (url.indexOf('?') < 0 ? '?' : '&') + qp;
        }
        var init = { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(dto) };
        if (opts && opts.signal) init.signal = opts.signal;   // AbortSignal end-to-end (no client double-request)
        // F1-7N-FB-4E §E — REPORT THE REQUEST COUNT AND DURATION. This is the path every one of the six failing
        // pages reads through, so leaving it unmeasured would make the performance report structurally blind to
        // the exact surfaces the incident is about. Observation only: no URL, no payload, no row, and wrapped so
        // it can never affect the request.
        // THE CLOCK STAYS OUT OF THIS FILE. The Foundation is held to a determinism rule - no wall clock, no
        // RNG, no locale collation - and its own suite asserts it. So the measurement is taken by asking the
        // transport module for a timing closure; this layer records WHAT happened and never WHEN.
        var _pdone = null;
        try {
          if (typeof window !== 'undefined' && window.KM && window.KM.transport && typeof window.KM.transport.beginExternal === 'function') {
            _pdone = window.KM.transport.beginExternal(act, 'read');
          }
        } catch (e0) { _pdone = null; }
        function _reportPost(code) { try { if (_pdone) _pdone(code); } catch (e) { /* observation must never affect the request */ } }
        return Promise.resolve(_fetcher(url, init)).then(function (r) { _reportPost(null); return r; },
          function (e) { _reportPost('HTTP_TRANSPORT_ERROR'); throw e; });
      }
    };
    function getTransportStatus() {
      var u = resolveBaseUrl(), c = classifyUrl(u);
      var source = (typeof deps.baseUrl === 'string' && deps.baseUrl) ? 'deps'
        : (typeof deps.getBaseUrl === 'function') ? 'deps.getBaseUrl'
        : (typeof window !== 'undefined' && window.KM && window.KM.DB && typeof window.KM.DB.getApiBaseUrl === 'function') ? 'KM.DB'
        : (typeof window !== 'undefined' && window.KM && window.KM.config && window.KM.config.operationDbWebAppUrl) ? 'KM.config' : 'none';
      return { configured: (typeof _fetcher === 'function') && c.ok, source: source, maskedEndpoint: c.ok ? maskEndpoint(c.url) : '', urlStatus: c.ok ? 'ok' : c.code, weeklyEnabled: workspaceApiActive('weeklyShipping') };
    }

    // ---- API-2 · per-workspace feature flag (global master AND per-workspace enable) --------------------
    // CANONICAL (production-cutover) workspaces have completed their READ cutover and are ACTIVE BY DEFAULT,
    // INDEPENDENT of the global master USE_WORKSPACE_API flag. For a canonical workspace the ONLY gate — and
    // the single emergency kill switch — is its per-workspace flag: setWorkspaceEnabled(name, false). This is
    // NOT a second overlapping flag; it REMOVES the master-flag dependency for that one workspace so normal
    // page usage reaches the canonical Runtime without any console command (F1-4B-FM2B production cutover).
    // Non-canonical workspaces keep the hybrid gate (master AND per-workspace, both default false).
    // F1-7B-R1: weeklyShipping READ is now production-canonical (its API-3A read cutover is complete + verified).
    // Canonical = master-flag-independent; the ONLY gate/kill-switch is setWorkspaceEnabled('weeklyShipping', false).
    // F1-7C: purchaseOrder READ is now production-canonical too.
    var WORKSPACE_CANONICAL = { recommendation: true, weeklyShipping: true, purchaseOrder: true, requestOrder: true, shipment: true, fcSummary: true, skuDetails: true, inventoryReplenishment: true, overseasStock: true, factoryInventory: true };
    var WORKSPACE_ENABLED_DEFAULT = { weeklyShipping: true, inventoryReplenishment: true, requestOrder: true, purchaseOrder: true, shipment: true, fcSummary: true, skuDetails: true, recommendation: true, overseasStock: true, factoryInventory: true };
    var wsEnabled = {}; for (var _w in WORKSPACE_ENABLED_DEFAULT) wsEnabled[_w] = WORKSPACE_ENABLED_DEFAULT[_w];
    if (isObj(deps.workspaceFlags)) { for (var _wf in deps.workspaceFlags) wsEnabled[_wf] = deps.workspaceFlags[_wf] === true; }
    function getWorkspaceFlags() { var o = {}; for (var k in wsEnabled) o[k] = wsEnabled[k]; return o; }
    function isCanonicalWorkspace(name) { return WORKSPACE_CANONICAL[normName(name)] === true; }
    function setWorkspaceEnabled(name, on) { var n = normName(name); wsEnabled[n] = !!on; return wsEnabled[n]; }
    // F1-7N-FA-3C-R6E-P0 — Request Order "Site Confirm required" capability. Backend-owned flag (00_config.gs
    // REQUEST_ORDER_SITE_CONFIRM_REQUIRED_), MIRRORED here so the UI reflects backend authority — the exact pattern used
    // for the workspace-enabled defaults above. Default-of-record is TRUE; it is set FALSE for the R6E controlled
    // Request-Order-Send test so Send does not reject SOLELY because Site Confirm is absent (every OTHER Send gate stays
    // mandatory). Reversible: setRequestOrderSiteConfirmRequired(true) restores the original Site Confirm gate exactly.
    // ONE logical flag across layers — keep this default in sync with 00_config.gs (same value).
    var _siteConfirmRequired = (typeof deps.requestOrderSiteConfirmRequired === 'boolean') ? deps.requestOrderSiteConfirmRequired : false;
    function requestOrderSiteConfirmRequired() { return _siteConfirmRequired === true; }
    function setRequestOrderSiteConfirmRequired(on) { _siteConfirmRequired = (on === true); return _siteConfirmRequired; }
    // F1-7N-FA-3C-R6D1 — Inventory AI Plan DB-generation capability (backend-owned flag mirror; same pattern). Default
    // OFF: the "Generate AI Plan" button stays page-state-only (no DB write) until the USER enables it for the controlled
    // Stage-3 run. Keep in sync with 00_config.gs INVENTORY_AI_PLAN_DB_GENERATION_ENABLED_ (one logical flag). Reversible.
    var _invAiPlanDbGen = (typeof deps.inventoryAiPlanDbGenerationEnabled === 'boolean') ? deps.inventoryAiPlanDbGenerationEnabled : false;
    function inventoryAiPlanDbGenerationEnabled() { return _invAiPlanDbGen === true; }
    function setInventoryAiPlanDbGenerationEnabled(on) { _invAiPlanDbGen = (on === true); return _invAiPlanDbGen; }
    // F1-7N-FA-3C-R6E1-R1 — Request Order flat V2 cutover capability (backend-owned flag mirror). 00_config.gs
    // REQUEST_ORDER_DRAFT_V2_FLAT_CUTOVER_ is PERMANENTLY TRUE (production cutover complete; canonical table
    // request_order_allocation_drafts, 53 headers). Default TRUE and, per the fail-closed rule, an INDETERMINATE
    // capability resolves to TRUE (FLAT_V2) — the frontend NEVER silently selects the retired legacy authority against
    // the 53-col canonical table. (The Request Order read path is additionally shape-agnostic — it adapts to the DTO
    // shape the backend sends — so this mirror is the DECLARED authority + drives the capability diagnostic; it is not
    // a second selector.) Kept in sync with 00_config.gs via the getClientCapabilities transport.
    var _flatV2Cutover = (typeof deps.requestOrderDraftV2FlatCutover === 'boolean') ? deps.requestOrderDraftV2FlatCutover : true;
    function requestOrderDraftV2FlatCutover() { return _flatV2Cutover === true; }
    function setRequestOrderDraftV2FlatCutover(on) { _flatV2Cutover = (on === true); return _flatV2Cutover; }
    // F1-7N-FA-3C-R6E1-R1 — SINGLE-AUTHORITY apply + diagnostic. Backend 00_config.gs is the owner-of-record; the
    // bootstrap (operation-system-db-api.js _kmApplyClientCapabilities_) reads getClientCapabilities and applies it HERE
    // through the existing setters — the frontend keeps NO independently hardcoded flag posture, only these mirrors fed
    // from one place. FAIL-SAFE defaults (spec §B): flat V2 = true (FLAT_V2, never legacy), site confirm = true, inventory
    // generation = false — applied whenever caps is null/absent or a field is not a strict boolean.
    var _capabilitySource = 'unloaded', _capabilityVersion = null;
    function applyClientCapabilities(caps) {
      var ok = isObj(caps);
      var flat = (ok && typeof caps.requestOrderDraftV2FlatCutover === 'boolean') ? caps.requestOrderDraftV2FlatCutover : true;
      var site = (ok && typeof caps.requestOrderSiteConfirmRequired === 'boolean') ? caps.requestOrderSiteConfirmRequired : true;
      var inv  = (ok && typeof caps.inventoryAiPlanDbGenerationEnabled === 'boolean') ? caps.inventoryAiPlanDbGenerationEnabled : false;
      setRequestOrderDraftV2FlatCutover(flat);
      setRequestOrderSiteConfirmRequired(site);
      setInventoryAiPlanDbGenerationEnabled(inv);
      _capabilitySource = ok ? 'backend' : 'failsafe-default';
      _capabilityVersion = (ok && caps.capabilitiesVersion) ? String(caps.capabilitiesVersion) : null;
      return getClientCapabilitySnapshot();
    }
    // Read-only capability diagnostic: the three EFFECTIVE values + provenance. No secrets / ids / row data.
    function getClientCapabilitySnapshot() {
      return {
        source: _capabilitySource, capabilitiesVersion: _capabilityVersion,
        requestOrderDraftV2FlatCutover: requestOrderDraftV2FlatCutover(),
        requestOrderSiteConfirmRequired: requestOrderSiteConfirmRequired(),
        inventoryAiPlanDbGenerationEnabled: inventoryAiPlanDbGenerationEnabled(),
        failSafeDefaults: { requestOrderDraftV2FlatCutover: true, requestOrderSiteConfirmRequired: true, inventoryAiPlanDbGenerationEnabled: false }
      };
    }
    function workspaceApiActive(name) {
      var n = normName(name);
      var d = getWorkspace(n); var impl = d && d.status === WORKSPACE_STATUS.IMPLEMENTED && typeof d.resolver === 'function';
      if (!impl) return false;
      // canonical workspace → master-flag-independent; gate is solely the per-workspace kill switch.
      if (WORKSPACE_CANONICAL[n] === true) return wsEnabled[n] === true;
      return flags.USE_WORKSPACE_API === true && wsEnabled[n] === true;
    }
    // Gate: CANONICAL → per-workspace flag ONLY (default ON; kill switch = setWorkspaceEnabled(name,false)).
    // Non-canonical → master OFF → legacy always; master ON + IMPLEMENTED → needs the per-workspace flag;
    // master ON + UNIMPLEMENTED → workspace path (→ WORKSPACE_NOT_IMPLEMENTED, no silent legacy fallback).
    // No dual execution: exactly one branch runs.
    function effectiveMode(name) {
      var n = normName(name);
      var d = getWorkspace(n);
      var impl = d && d.status === WORKSPACE_STATUS.IMPLEMENTED && typeof d.resolver === 'function';
      if (WORKSPACE_CANONICAL[n] === true) {
        if (!impl) return SOURCE.LEGACY;   // canonical but somehow unimplemented → fail safe to legacy
        return wsEnabled[n] === true ? SOURCE.WORKSPACE : SOURCE.LEGACY;
      }
      if (flags.USE_WORKSPACE_API !== true) return SOURCE.LEGACY;
      if (!impl) return SOURCE.WORKSPACE;
      return wsEnabled[n] === true ? SOURCE.WORKSPACE : SOURCE.LEGACY;
    }

    // ---- F1-7N-FB-4C-R1 §E · THE ONE CANONICAL IMMUTABLE REQUEST-ENVELOPE BUILDER ---------------------
    //
    // Every workspace DTO was previously an object literal built per resolver, then handed to transport.post.
    // Nothing checked that `action` was present, nothing prevented a later options merge from removing it, and
    // nothing froze the payload - so "the action went missing" was a possible outcome with no detection point.
    // This builder makes a missing action IMPOSSIBLE TO SEND: it throws before any network call.
    //
    // The payload is deep-cloned and frozen, so a caller that keeps a reference to its own include/filter object
    // and mutates it later (or a second page mount that reuses one) cannot change a request already in flight.
    // Page include/filter parameters live inside `payload`; transport metadata (action, requestId, apiVersion)
    // lives beside it and is frozen separately - they are never the same object.
    function deepFreezeClone(v) {
      if (v === null || typeof v !== 'object') return v;
      if (Array.isArray(v)) { var arr = v.map(deepFreezeClone); return Object.freeze(arr); }
      var out = {};
      for (var k in v) { if (Object.prototype.hasOwnProperty.call(v, k)) out[k] = deepFreezeClone(v[k]); }
      return Object.freeze(out);
    }
    // ----------------------------------------------------------------------------------------------------
    // F1-7N-FB-4E-R3 §D — THE METHOD-DOWNGRADE PROOF, IN ONE PLACE, BECAUSE TWO PLACES NOW NEED IT.
    //
    // The five facts were computed inline inside normalizeWorkspaceEnvelope, which was fine while the only
    // consumer was the error classifier. R3 adds a second consumer — the bounded retry gate — and a retry
    // that decided on its own re-derivation of the same evidence could disagree with the message the user is
    // shown. So the derivation moves here and both call it.
    //
    // The facts, each from a specific field and none of them from the router's prose:
    //   1. the client dispatched POST      — this transport has no GET path for a workspace read
    //   2. it reached the router as a GET  — received_method === 'GET'
    //   3. doGet answered                  — handler === 'doGet', or code POST_ONLY_ACTION_ON_GET
    //   4. the POST body was unavailable   — post_body_present === false, or that same code
    //   5. the answer is THIS request's    — request_id echoes the id we sent
    // ----------------------------------------------------------------------------------------------------
    function downgradeProof(serverEnv, sentRequestId) {
      var env = isObj(serverEnv) ? serverEnv : {};
      var rcode = normName(env.code);
      var rmethod = String(env.received_method == null ? '' : env.received_method).toUpperCase();
      var rhandler = normName(env.handler);
      var rid = normName(env.request_id);
      var bodyPresent = env.post_body_present;
      var actionInQuery = (env.action_present_in_query === undefined)
        ? (normName(env.attempted_action) !== '' ? true : null)
        : (env.action_present_in_query === true);
      var evidence = {
        client_dispatched_post: true,
        router_received_method: rmethod || null,
        router_handler: rhandler || (rcode === 'POST_ONLY_ACTION_ON_GET' ? 'doGet' : null),
        router_code: rcode || null,
        post_body_present: (bodyPresent === undefined) ? null : (bodyPresent === true),
        action_present_in_query: actionInQuery,
        sent_as_post_marker: env.sent_as_post === true,
        request_id_echoed: rid || null,
        request_id_correlated: (rid !== '' && rid === normName(sentRequestId))
      };
      var getHandlerAnswered = (rmethod === 'GET') || (evidence.router_handler === 'doGet') || (rcode === 'POST_ONLY_ACTION_ON_GET');
      var bodyLost = (bodyPresent === false) || (rcode === 'POST_ONLY_ACTION_ON_GET');
      return {
        evidence: evidence, action_in_query: actionInQuery,
        get_handler_answered: getHandlerAnswered, body_lost: bodyLost,
        proved: !!(getHandlerAnswered && bodyLost && evidence.request_id_correlated)
      };
    }
    function actionRequiredError(action, where) {
      var e = new Error('CLIENT_ACTION_REQUIRED: a request envelope was built without an action' + (where ? ' (' + where + ')' : '') +
        '. No network call was made.');
      e.apiCode = API_ERROR_CODES.CLIENT_ACTION_REQUIRED;
      e.details = { action: (action === undefined ? null : action), zero_write: true, retryable: false,
        next_action: 'This is a client-side construction fault, not a server or network problem. Reload the page; if it persists the page build is inconsistent with the API client build.' };
      return e;
    }
    function buildRequestEnvelope(action, payload, context) {
      var a = normName(action);
      // BLANK ACTION THROWS BEFORE FETCH. undefined, null, '' and whitespace all land here.
      if (a === '') throw actionRequiredError(action, 'buildRequestEnvelope');
      var env = {
        apiVersion: API_VERSION,
        action: a,
        requestId: makeRequestId(context && context.requestId),
        payload: deepFreezeClone(isObj(payload) ? payload : {}),
        context: deepFreezeClone({
          actor: (context && context.actor) || null,
          clientVersion: (context && context.clientVersion) || null
        })
      };
      // Frozen, so `Object.assign(dto, opts)` / `delete dto.action` from any caller is a no-op rather than a
      // silently malformed request. In strict mode it throws; in sloppy mode it is ignored - either way the
      // action survives, which is the property that matters.
      return Object.freeze(env);
    }
    // Last line of defence at the transport boundary: even a hand-built DTO cannot reach the network without an
    // action. This is what makes §E's guarantee hold for every existing resolver without rewriting each one.
    function assertSendableEnvelope(dto, where) {
      if (!isObj(dto) || normName(dto.action) === '') throw actionRequiredError(dto && dto.action, where);
      return dto;
    }

    // ---- API-2 · requestId (correlation, NOT idempotency) + call sequence (stale-response protection) ---
    var _idSeq = 0, _callSeq = 0;
    var _idGen = (typeof deps.idGen === 'function') ? deps.idGen : function () { _idSeq++; return 'REQ-C' + ('000000' + _idSeq).slice(-6); };
    function makeRequestId(provided) { var p = normName(provided); return /^REQ-[A-Za-z0-9_-]{1,40}$/.test(p) ? p : _idGen(); }

    // ---- API-2 · workspace transport invoke → parsed canonical envelope (tests inject deps.workspaceInvoke) --
    // ------------------------------------------------------------------------------------------------------
    // F1-7N-FB-4E-R4A1 §4 — ONE READ BOUNDARY, NOT ONE PER LAYER.
    //
    // This file used to dispatch every workspace read through its own private POST shim: no endpoint classifier,
    // no HTML fingerprint, no redirect-target classification, no retry policy and no metrics. That is why the
    // shared transport already knew that an Apps Script POST cannot survive the /exec 302 while every workspace
    // read kept sending one — the knowledge and the code path were in different files.
    //
    // Reads now go through KM.transport.request({ kind: 'read' }), which dispatches a GET from the stable /exec
    // with the same body in `km_body`, owns the bounded redirect-target recovery, and hands back the router's own
    // envelope VERBATIM. Everything below this line is unchanged: the envelope is still classified by
    // normalizeWorkspaceEnvelope, which remains the single authority on action echo, request-id correlation and
    // the five-fact downgrade proof.
    //
    // A GENUINE transport failure has no envelope — an HTML 404, a dead network, a timeout. Rather than let the
    // normalizer report that as a malformed response, it is expressed as a client-side envelope carrying the
    // TYPED transport code, so the page shows what actually happened. That envelope deliberately does NOT claim
    // an echoed request id: nothing answered, so correlation is NOT_ECHOED (reported, tolerated) rather than a
    // manufactured match.
    // ------------------------------------------------------------------------------------------------------
    //
    // FACTORY-POLICY-RETRY-1 (review blocker) — A CLIENT REFUSAL IS PROVED BY IDENTITY, NEVER BY A FIELD. A server
    // envelope's errors[] is passed through verbatim (normalizeWorkspaceEnvelope), so details.policy_refusal,
    // meta.__km_synthesized and meta.source can all arrive from the server. The error object built below is
    // recorded in this private set only when the transport proves, by ITS OWN identity set, that the result is a
    // refusal it synthesized; isClientRefusal(errObj) answers from the set. A copy of the object is not in it.
    var _clientRefusalErrors = (typeof WeakSet === 'function') ? new WeakSet() : null;
    function isClientRefusal(errObj) {
      return !!(_clientRefusalErrors && errObj && typeof errObj === 'object' && _clientRefusalErrors.has(errObj));
    }
    function transportFailureEnvelope(action, res, tp) {
      var d = (res && isObj(res.details)) ? res.details : {};
      var errObj = {
        code: (res && res.code) || API_ERROR_CODES.TRANSPORT_ERROR,
        message: (res && res.message) || 'The read could not be completed.',
        details: Object.assign({}, d, { action: normName(action), zero_write: true })
      };
      if (_clientRefusalErrors && tp && typeof tp.isClientRefusal === 'function' && tp.isClientRefusal(res) === true) {
        _clientRefusalErrors.add(errObj);
      }
      return {
        success: false,
        data: null,
        meta: { action: normName(action), source: 'transport', __km_synthesized: true },
        errors: [errObj]
      };
    }
    var _workspaceInvokeRaw = (typeof deps.workspaceInvoke === 'function') ? deps.workspaceInvoke : function (action, dto, signal) {
      var tp = _sharedTransport();
      if (tp && typeof tp.request === 'function') {
        return tp.request({ action: action, kind: 'read', payload: dto,
          requestId: dto && dto.requestId, signal: signal })
          .then(function (res) {
            var env = (res && isObj(res.envelope)) ? res.envelope : transportFailureEnvelope(action, res, tp);
            // The transport is the ONLY layer that knows which id went on the wire, so it is the one that
            // records it. A bounded recovery is a second physical request with its own id, and this is where
            // that fact reaches the correlation check instead of being lost.
            var wireRid = (res && isObj(res.details) && res.details.request_id) ? res.details.request_id : (dto && dto.requestId);
            recordPhysicalRequest(env, { requestId: wireRid, action: action });
            return env;
          });
      }
      // FALLBACK for a page that loaded without the transport module: the previous private POST shim. It keeps
      // working, and it keeps its old failure modes — which is why it is a fallback and not the path.
      return transport.post(dto, { signal: signal }).then(function (resp) { return safeReadJsonResponse(resp); });
    };
    // F1-7N-FB-4C-R1 §E — ONE choke point every workspace read passes through, so the "action is required" rule
    // holds for every existing resolver without each one having to remember it. A blank action throws here, and
    // it throws SYNCHRONOUSLY relative to the network: no request is issued.
    // F1-7N-FB-4E-R3 §D/§E — THE CHOKE POINT NOW ALSO OWNS RETRY AND IN-FLIGHT REUSE, AND BOTH POLICIES
    // COME FROM THE SHARED TRANSPORT RATHER THAN BEING RE-DECIDED HERE.
    //
    // §D — THE FIRST-LOAD FAILURE, AND WHY IT WAS NEVER A MISSING POLICY. An Apps Script /exec POST is answered
    // with a 302 to script.googleusercontent.com, and per the Fetch spec a 302 following a POST is re-issued as
    // a GET WITH THE BODY DROPPED. On a cold or re-authorising session that chain resolves back to /exec, the
    // request lands at doGet carrying only the query string, and the read cannot run. km-transport.js already
    // classes that as REQUEST_METHOD_DOWNGRADED and already treats it as auto-retryable for a READ, with a
    // bounded single attempt — and it is right to: the deployment is fine, one hop lost the body, and a fresh
    // POST re-establishes the session redirect.
    //
    // But EVERY workspace read went through this file's own private transport shim, which has no classifier, no
    // contract validator and no retry. So the policy existed and the one read path that needed it did not use
    // it, and the user was performing the retry by hand — navigating away and coming back until a load stuck.
    // That is the SKU Details first-load failure exactly.
    //
    // The gate is deliberately narrow. It fires ONLY on the five-fact proof (downgradeProof above, the same
    // derivation the message is built from), ONLY for a workspace READ, and ONLY ONCE. It is NOT a blanket GET
    // retry, it is NOT applied to writes — no write reaches this function; _kmWeeklyCommand_ and the direct
    // writers are separate paths and keep their existing no-replay rule — and the retry is a fresh POST, never
    // a GET. A downgrade that repeats on the second attempt is returned unchanged, so §D.7 holds: a genuinely
    // downgraded request is still reported as REQUEST_METHOD_DOWNGRADED.
    //
    // There is no back-off delay, and that is deliberate rather than an omission: this Foundation is held to a
    // determinism rule (no wall clock, no RNG — its own suite asserts it), and a redirect-session artifact is
    // not congestion, so waiting would add latency without adding a chance of success.
    //
    // §E — IN-FLIGHT REUSE, KEYED BY ACTION + CANONICAL SCOPE. Leaving a page mid-read and returning used to
    // start a second identical request; now the second caller attaches to the SAME promise and issues nothing.
    // The key carries the whole payload (canonicalScope sorts keys at every level), so a read of scope A can
    // never be handed to a page showing scope B — which is why this uses the transport's scope-keyed facility
    // and not its metadata latch, whose action-only key is unsafe for business reads by design. Nothing is
    // retained after settlement: an OPEN request is shared, a finished one is not, so no stale answer and no
    // poisoned failure. A signal-bearing call is never shared, because one caller's abort must not cancel
    // another's read.
    // ------------------------------------------------------------------------------------------------------
    // F1-7N-FB-4E-R4A — THE PHYSICAL-REQUEST RECORD.
    //
    // THE RULE R3 BROKE, stated as the invariant it violated:
    //
    //     A REQUEST ID BELONGS TO ONE PHYSICAL WIRE REQUEST, NOT TO EVERY CONSUMER ATTACHED TO ITS PROMISE.
    //
    // R3 §E made one physical read serve several equivalent consumers, and that part was right: the key is
    // action + canonical scope, the payload is in the key, nothing is retained after settlement. What was wrong
    // was WHERE the sharing boundary sat. `_workspaceInvoke` shared the RAW envelope, and each consumer then ran
    // `normalizeWorkspaceEnvelope(serverEnv, ITS OWN dto, seq)` — comparing the id the server echoed against an
    // id THAT CONSUMER NEVER SENT. Every consumer but the physical sender was told
    // RESPONSE_REQUEST_ID_MISMATCH and threw away a valid answer. That is the live report exactly: a workspace
    // page shows the correlation error, and leaving and returning "fixes" it — because the second visit is no
    // longer racing the first and becomes the physical sender itself.
    //
    // Note which half was correct. The COALESCING was correct; the CORRELATION was correct; they were merely
    // composed in the wrong order. So the repair is to move the boundary, not to weaken either half:
    // correlation is decided ONCE, against the id that actually went on the wire, and every consumer reads that
    // one verdict.
    //
    // WHY A WeakMap AND NOT A FIELD ON THE ENVELOPE. The record has to be unforgeable by the thing being
    // checked. A marker stamped onto the parsed response (`serverEnv.__km_physical_request_id`) could be
    // supplied by the response JSON itself, and any server or proxy could then nominate its own answer as
    // correlated — which is precisely the check this exists to make impossible. A WeakMap keyed by the parsed
    // envelope object cannot be reached from JSON, is created from the DTO WE DISPATCHED, and is collected with
    // the envelope. Nothing about the response can put an entry in it.
    //
    // FAIL-CLOSED IN THREE PLACES, because a correlation check that can be talked out of failing is not one:
    //   * no record (an injected transport, no WeakMap, a non-object answer) -> the consumer's own id is used,
    //     which is exactly the pre-R3 behaviour: no path silently loses validation.
    //   * one envelope object seen for two different physical ids (a stub that returns a shared constant) ->
    //     AMBIGUOUS, and the consumer's own id is used again rather than trusting an unclear record.
    //   * a record whose action is not this consumer's action -> not this answer; the local id is used.
    // ------------------------------------------------------------------------------------------------------
    var _physicalRequests = (typeof WeakMap === 'function') ? new WeakMap() : null;
    var _PHYSICAL_AMBIGUOUS = '\u0000AMBIGUOUS';
    function recordPhysicalRequest(serverEnv, dto, opts) {
      if (!_physicalRequests || !isObj(serverEnv)) return serverEnv;
      var sent = normName(dto && dto.requestId);
      var prior = _physicalRequests.get(serverEnv);
      if (prior) {
        // F1-7N-FB-4E-R4A1 — `ifAbsent` exists because two layers can now know about the same answer, and only
        // ONE of them knows the truth. The shared transport knows the id it actually put on the wire, including
        // when a bounded redirect recovery made that a SECOND request with its own id. This choke point only
        // knows the id it asked for. So the transport records authoritatively and this layer records only when
        // nothing is on file — rather than treating the disagreement as ambiguity and discarding both.
        if (opts && opts.ifAbsent) return serverEnv;
        // The same parsed object answering two different physical requests cannot be attributed to either.
        if (prior.requestId !== sent) prior.requestId = _PHYSICAL_AMBIGUOUS;
        return serverEnv;
      }
      _physicalRequests.set(serverEnv, { requestId: sent, action: normName(dto && dto.action) });
      return serverEnv;
    }
    // The id THIS answer was actually asked for. Not "the id this consumer holds" — that is the bug — and not
    // anything read out of the response.
    function sentRequestIdFor(serverEnv, dto) {
      var local = normName(dto && dto.requestId);
      if (!_physicalRequests || !isObj(serverEnv)) return local;
      var rec = _physicalRequests.get(serverEnv);
      if (!rec || rec.requestId === _PHYSICAL_AMBIGUOUS) return local;
      if (rec.action && normName(dto && dto.action) && rec.action !== normName(dto && dto.action)) return local;
      return rec.requestId;
    }
    function _sharedTransport() {
      try { return (typeof window !== 'undefined' && window.KM && window.KM.transport) ? window.KM.transport : null; }
      catch (e) { return null; }
    }
    var _workspaceInvoke = function (action, dto, signal) {
      assertSendableEnvelope(dto, 'workspaceInvoke:' + (normName(action) || '(blank)'));
      if (normName(action) !== normName(dto.action)) {
        // The two are the same value at every call site today; if they ever diverge the DTO is authoritative and
        // the disagreement is a construction bug worth failing on rather than silently preferring one.
        throw actionRequiredError(dto.action, 'workspaceInvoke: action argument "' + normName(action) + '" disagrees with envelope action "' + normName(dto.action) + '"');
      }
      var tp = _sharedTransport();
      // THE id this function will put on the wire. Named here, once, so that everything downstream reasons
      // about the PHYSICAL request rather than about whichever consumer happens to be asking.
      var physicalRequestId = normName(dto.requestId);

      // Every answer is attributed to the request that actually fetched it, at the moment it arrives — first
      // attempt and retry alike, since both are dispatched from this same physical DTO.
      function once() {
        return Promise.resolve(_workspaceInvokeRaw(action, dto, signal)).then(function (serverEnv) {
          // ifAbsent: the shared transport records the id it actually sent. This is the fallback for an
          // injected or private dispatcher, and it must not overwrite a more authoritative record.
          return recordPhysicalRequest(serverEnv, dto, { ifAbsent: true });
        });
      }
      function withBoundedDowngradeRetry() {
        return once().then(function (serverEnv) {
          if (!isObj(serverEnv) || serverEnv.success === true) return serverEnv;
          // The id THIS answer was actually asked for — which after a bounded recovery is not the id this
          // function started with. Read from the record rather than assumed from the DTO.
          var pf = downgradeProof(serverEnv, sentRequestIdFor(serverEnv, dto) || physicalRequestId);
          if (!pf.proved) return serverEnv;
          // The shared transport owns the answer to "may this be replayed?". Asked, never assumed.
          var allowed = tp && typeof tp.isAutoRetryable === 'function'
            ? tp.isAutoRetryable({ kind: 'read', code: 'REQUEST_METHOD_DOWNGRADED' })
            : false;
          if (!allowed) return serverEnv;
          if (signal && signal.aborted) return serverEnv;
          return once();                                  // exactly one more attempt, again as a POST
        });
      }

      // A scope key needs the payload; without one the read is simply not shared (fail-closed to old behaviour).
      // ==========================================================================================================
      // F1-7N-FC-1B-E3-R4-A2-R1-R3 §16.3 — WHY A READ IS NOT SHARED IS NOW RECORDED, NOT SILENT.
      //
      // The `!signal` condition is DELIBERATE and stays. A consumer that brought its own AbortSignal cannot be
      // handed a shared request: the signal is passed down to the transport, so the first consumer aborting
      // would cancel the underlying fetch out from under everyone attached to it. Sharing a cancellable
      // request is a correctness fault, and strictly worse than the duplicate it would avoid.
      //
      // What was wrong is that the skip was INVISIBLE. A live report showed two identical workspace reads with
      // coalesced_count = 0, and there was no way to tell "these were sequential, so there was nothing to
      // share" from "these overlapped and the latch was bypassed". Those have different fixes. The reason is
      // now recorded on the transport, so the next report can say which it was.
      //
      // (The inventory primary read passes NO signal and therefore DOES take the shared path — which is why
      //  the live duplicate cannot be explained by this condition, and the dispatch ledger in the page is
      //  what identifies the two owners instead.)
      var scope = '', shareSkip = null;
      if (tp && typeof tp.canonicalScope === 'function' && !signal) {
        scope = tp.canonicalScope({ v: dto.apiVersion || null, p: dto.payload || null });
        if (scope === '') shareSkip = 'NO_CANONICAL_SCOPE_KEY';
      } else if (signal) {
        shareSkip = 'CONSUMER_SUPPLIED_ABORT_SIGNAL';
      } else {
        shareSkip = 'TRANSPORT_HAS_NO_CANONICAL_SCOPE';
      }
      if (tp && typeof tp.scopedSingleFlight === 'function' && scope !== '') {
        return tp.scopedSingleFlight(normName(dto.action), scope, withBoundedDowngradeRetry);
      }
      if (shareSkip && tp && typeof tp.noteShareSkipped === 'function') tp.noteShareSkipped(normName(dto.action), shareSkip);
      return withBoundedDowngradeRetry();
    };

    // ---- API-2 · Weekly Shipping READ workspace resolver (the FIRST implemented workspace) ---------------
    function buildWeeklyRequestDTO(params) {
      params = params || {};
      return {
        apiVersion: API_VERSION, action: 'weeklyShipping.workspace.get', requestId: makeRequestId(params.requestId),
        payload: {
          filters: isObj(params.filters) ? params.filters : {},
          search: (params.search == null || params.search === '') ? null : String(params.search),
          sort: (Array.isArray(params.sort) && params.sort.length) ? params.sort : [{ field: 'updated_at', direction: 'desc' }],
          page: { number: (params.page && params.page.number) || 1, size: (params.page && params.page.size) || 25 },
          include: Object.assign({ summary: true, plans: true, details: true, filterOptions: true }, isObj(params.include) ? params.include : {})
        },
        context: { actor: (params.context && params.context.actor) || null, clientVersion: (params.context && params.context.clientVersion) || null }
      };
    }
    function normalizeWorkspaceEnvelope(serverEnv, dto, seq) {
      var meta = { source: SOURCE.WORKSPACE, mode: SOURCE.WORKSPACE, workspace: 'weeklyShipping', action: dto.action, requestId: dto.requestId, sequence: seq, cached: false };
      if (!isObj(serverEnv) || serverEnv.success === undefined) {
        return buildError(API_ERROR_CODES.TRANSPORT_ERROR, 'malformed workspace response', { received: (serverEnv === undefined ? null : serverEnv) }, meta);
      }
      var outMeta = buildMeta(meta);
      if (isObj(serverEnv.meta)) { for (var k in serverEnv.meta) { if (outMeta[k] === null || outMeta[k] === undefined) outMeta[k] = serverEnv.meta[k]; } }
      outMeta.requestId = dto.requestId; outMeta.source = SOURCE.WORKSPACE; outMeta.workspace = 'weeklyShipping'; outMeta.action = dto.action; outMeta.sequence = seq;
      // F1-7N-FB-4C-R1 §D — VERIFY THE ANSWER IS TO THE QUESTION WE ASKED.
      //
      // The server already stamps its own action into meta (skdBuildEnvelope_ and its siblings). The previous code
      // then OVERWROTE outMeta.action with the request's action unconditionally, destroying the only evidence that
      // would prove a response came from a different handler than the one addressed. It is now COMPARED first.
      // Absence of the echo is tolerated (an older deployment does not send one, and that is a separate, reported
      // condition); only a genuine MISMATCH fails, which cannot be a false positive.
      var _serverAction = (isObj(serverEnv.meta) && typeof serverEnv.meta.action === 'string') ? normName(serverEnv.meta.action) : '';
      outMeta.serverAction = _serverAction || null;
      if (_serverAction && _serverAction !== normName(dto.action)) {
        return { success: false, data: null, meta: outMeta, errors: [{
          code: API_ERROR_CODES.RESPONSE_ACTION_MISMATCH,
          message: 'The deployment answered a different action than the one requested (asked "' + dto.action + '", answered "' + _serverAction + '"). The response was discarded; nothing was read.',
          details: { requested_action: dto.action, answered_action: _serverAction, request_id: dto.requestId, zero_write: true, retryable: true,
            next_action: 'Reload the page. If it repeats, the deployment is serving mismatched handlers — publish a new deployment version.' }
        }] };
      }

      // F1-7N-FB-4E §C — AND VERIFY THE ANSWER BELONGS TO THIS REQUEST.
      //
      // The action echo proves the answer is to the right QUESTION; it does not prove it is to the right ASK.
      // Two concurrent reads of the same action are indistinguishable without the request id, so a slow first
      // answer could repaint over a newer one and look like stale data rather than a correlation fault. Only a
      // genuine MISMATCH fails; a deployment that echoes no id is REPORTED (requestIdCorrelation), never
      // silently treated as proof.
      //
      // F1-7N-FB-4E-R4A — COMPARED AGAINST THE ID THAT WAS ACTUALLY SENT, WHICH IS NOT ALWAYS THIS CONSUMER'S.
      //
      // When a read is coalesced, several consumers hold their own request ids and exactly ONE of those ids was
      // dispatched. Comparing the echo against a consumer-local id that never left the browser produced a
      // MISMATCH on a valid answer — the R4A defect. The comparison now uses the PHYSICAL id (see
      // sentRequestIdFor), and the check is not weakened by it: the physical id comes from the DTO this client
      // dispatched, never from the response, so an answer still cannot nominate itself as correlated. A
      // genuinely foreign id — including another live request's real id — still fails, and fails for every
      // attached consumer rather than for whichever one lost the race.
      var _sentRid = sentRequestIdFor(serverEnv, dto);
      outMeta.physicalRequestId = _sentRid || null;
      // Stated rather than inferred: this consumer attached to a request it did not issue. The page keeps its
      // own handle in meta.requestId, so a log can still tie a render back to the call that asked for it.
      outMeta.coalesced = (_sentRid !== '' && _sentRid !== normName(dto.requestId));
      var _echoRid = normName(serverEnv.request_id || (isObj(serverEnv.meta) ? serverEnv.meta.requestId : ''));
      outMeta.requestIdCorrelation = !_sentRid ? 'NOT_REQUESTED'
        : (_echoRid === '' ? 'NOT_ECHOED' : (_echoRid === _sentRid ? 'MATCH' : 'MISMATCH'));
      if (outMeta.requestIdCorrelation === 'MISMATCH') {
        return { success: false, data: null, meta: outMeta, errors: [{
          code: API_ERROR_CODES.RESPONSE_REQUEST_ID_MISMATCH,
          message: 'The answer carried a different request id than the one sent, so it belongs to another request. It was discarded; nothing was read.',
          // request_id is the id that WAS SENT. consumer_request_id appears only when this consumer attached to
          // someone else's request, so an operator reading the message is never shown an id no one dispatched.
          details: { action: dto.action, request_id: _sentRid, answered_request_id: _echoRid,
            consumer_request_id: outMeta.coalesced ? dto.requestId : null, coalesced: outMeta.coalesced,
            zero_write: true, retryable: true,
            next_action: 'Retry the read. If it repeats, reload the page so the Apps Script session redirect is re-established.' }
        }] };
      }

      // A server business failure MUST stay success:false (never masked); a nested {success:false} is not a success.
      if (serverEnv.success !== true) {
        // F1-7K-HOTFIX-ROUTER-CLOSURE-R1 — error-envelope hardening. Precedence (unchanged errors[] behavior first):
        //   1. serverEnv.errors[] (array)      → surfaced verbatim (byte-compatible with prior behavior)
        //   2. serverEnv.error (non-empty str) → classified (see below) — previously DROPPED, which masked real
        //      router-level failures (unknown action / top-level catch) as the generic WORKSPACE_ERROR.
        //   3. neither                         → the generic WORKSPACE_ERROR (unchanged fallback).
        // No stack/secret is exposed beyond the already-returned safe message; success behavior is untouched.
        var _outErrs;
        if (Array.isArray(serverEnv.errors) && serverEnv.errors.length) {
          _outErrs = serverEnv.errors;
        } else if (typeof serverEnv.error === 'string' && serverEnv.error.trim()) {
          var _txt = serverEnv.error;
          // F1-7N-FB-4C-R1 §D — the router's terminal unknown-action answer is NOT a backend error. It is one of
          // two named facts, and telling them apart is the whole point:
          //
          //   REQUEST_METHOD_DOWNGRADED   the message is doGet's own action list, so a POST was answered by
          //                               doGet — a redirect follow dropped the body. Retryable; the deployment
          //                               is fine. This is the SKU Details / SKU Regional Details failure.
          //   DEPLOYMENT_CONTRACT_MISMATCH the deployment genuinely does not carry this action. NOT retryable —
          //                               retrying cannot publish a deployment.
          if (isUnknownActionText(_txt)) {
            // F1-7N-FB-4E §L/§M — DECIDE FROM EVIDENCE, NOT FROM THE MESSAGE.
            //
            // The previous code concluded REQUEST_METHOD_DOWNGRADED from a REGEX ON THE ROUTER'S PROSE
            // (/Use:\s*getOperationDb\s*,\s*getTable/) and then printed a sentence that CONTRADICTED ITSELF:
            // "its body — and therefore its action — was dropped in transit", said about a request whose
            // action was sitting in the query string and had just been NAMED BACK by the router. Both halves
            // cannot be true, and §M requires the contradiction to be fixed rather than reworded.
            //
            // §L allows the downgrade claim only when ALL FIVE facts are proved. Each now comes from a
            // specific place, and none of them is the message:
            //   1. the client dispatched POST      — this transport has no GET path for a workspace read
            //   2. it reached the router as a GET  — serverEnv.received_method === 'GET'
            //   3. doGet answered                  — serverEnv.handler, or code POST_ONLY_ACTION_ON_GET
            //   4. the POST body was unavailable    — serverEnv.post_body_present === false, or that same code
            //   5. the answer is THIS request's     — serverEnv.request_id === the id we sent
            // Short of that we report the narrower truth. A deployment older than the typed contract sends
            // none of these fields, so its answer is RESPONSE_CORRELATION_UNPROVEN — a GET handler plainly
            // answered (only doGet emits that action list) but nothing ties the answer to this request, and
            // the same publish step fixes either reading.
            // F1-7N-FB-4E-R3 §D — ONE derivation, shared with the retry gate (see downgradeProof above), so the
            // decision to retry and the message shown can never be based on different readings of the answer.
            // F1-7N-FB-4E-R4A — the SECOND consumer-local comparison, and it had the same defect: fact 5 of
            // the five-fact proof is "the answer is THIS request's", and for a coalesced consumer that was
            // false for the wrong reason. A real downgrade would then be demoted to the narrower
            // RESPONSE_CORRELATION_UNPROVEN — a true statement about the wrong request. Same physical id.
            var _pf = downgradeProof(serverEnv, _sentRid);
            var _evidence = _pf.evidence;
            var _actionInQuery = _pf.action_in_query;
            var _getHandlerAnswered = _pf.get_handler_answered;
            if (_pf.proved) {
              _outErrs = [{
                code: API_ERROR_CODES.REQUEST_METHOD_DOWNGRADED,
                message: 'This read was sent as a POST but reached the server as a GET, so the POST body was lost and the server could not run it. '
                  + (_actionInQuery === true
                      ? 'The action itself survived in the request URL — that is how the server could name it — so nothing was misaddressed, and nothing was read or written.'
                      : 'Nothing was read or written.'),
                details: { action: dto.action, request_id: dto.requestId, received_by: 'doGet', zero_write: true, retryable: true,
                  evidence: _evidence, router_message: _txt,
                  next_action: 'Retry the read. If it repeats on every first load, hard-reload the page so the Apps Script session redirect is re-established.' }
              }];
            } else if (_getHandlerAnswered || looksLikeDoGetAnswer(_txt)) {
              _outErrs = [{
                code: API_ERROR_CODES.RESPONSE_CORRELATION_UNPROVEN,
                message: 'The GET handler answered this read, but the answer carries no evidence tying it to the request that was sent, so it proves nothing about what happened and was discarded. Nothing was read.',
                details: { action: dto.action, request_id: dto.requestId, received_by: 'doGet', zero_write: true, retryable: true,
                  evidence: _evidence, router_message: _txt,
                  next_action: 'Retry the read once. If it repeats, publish a NEW Apps Script deployment version so the router reports the typed method/handler facts, then reload.' }
              }];
            } else {
              _outErrs = [{
                code: API_ERROR_CODES.DEPLOYMENT_CONTRACT_MISMATCH,
                message: 'The deployed Apps Script Web App does not contain the action "' + dto.action + '". The code may be saved in the editor without being published: create a NEW DEPLOYMENT VERSION, then reload. Nothing was read.',
                details: { action: dto.action, missing_action: dto.action, request_id: dto.requestId, zero_write: true, retryable: false,
                  router_message: _txt,
                  next_action: 'Publish a new Apps Script deployment version containing this action, then hard-reload the page.' }
              }];
            }
          } else {
            _outErrs = [{ code: 'BACKEND_ERROR', message: _txt, details: { action: dto.action, request_id: dto.requestId } }];
          }
        } else {
          _outErrs = [{ code: 'WORKSPACE_ERROR', message: 'workspace returned failure', details: { action: dto.action, request_id: dto.requestId } }];
        }
        return { success: false, data: null, meta: outMeta, errors: _outErrs };
      }
      return { success: true, data: (serverEnv.data === undefined ? null : serverEnv.data), meta: outMeta, errors: [] };
    }
    function weeklyShippingResolver(params, helpers, opts) {
      var signal = opts && opts.signal, seq = opts && opts.sequence;
      if (signal && signal.aborted) { var e = new Error('aborted'); e.apiCode = 'ABORTED'; return Promise.reject(e); }
      var dto = buildWeeklyRequestDTO(params);
      return Promise.resolve(_workspaceInvoke(dto.action, dto, signal)).then(function (serverEnv) { return normalizeWorkspaceEnvelope(serverEnv, dto, seq); });
    }
    // graduate weeklyShipping from REGISTERED → IMPLEMENTED (keeps its seeded table set)
    register('weeklyShipping', { label: 'Weekly Shipping', tables: getWorkspace('weeklyShipping').tables, legacyRead: 'getOperationDb', status: WORKSPACE_STATUS.IMPLEMENTED, resolver: weeklyShippingResolver });

    // ---- F1-4B-FM1-T · Recommendation READ workspace resolver — SCOPE-ONLY (server owns destination + calc context) --
    // The client sends ONLY the business scope + filters + pagination + include. It NEVER sends destinationWarehouseId,
    // calculationMonth, or planningCycle — the server owns destination fanout (MARKETPLACE vs WAREHOUSE) and the
    // calculation-month authority. No client formula / demandDriver override (Phase-1 driver stays FORECAST server-side).
    function buildRecommendationRequestDTO(params) {
      params = params || {};
      var scope = isObj(params.scope) ? params.scope : {};
      var f = isObj(params.filters) ? params.filters : {};
      var dto = {
        apiVersion: API_VERSION, action: 'recommendation.workspace.get', requestId: makeRequestId(params.requestId),
        payload: {
          scope: {
            company: normName(scope.company) || null, country: normName(scope.country) || null, marketplace: normName(scope.marketplace) || null,
            sku: normName(scope.sku) || null, siteSku: normName(scope.siteSku) || null
          },
          filters: { lts: normName(f.lts) || null, series: normName(f.series) || null, category: normName(f.category) || null, sku: normName(f.sku) || null, siteSku: normName(f.siteSku) || null },
          pagination: { page: (params.pagination && params.pagination.page) || 1, size: (params.pagination && params.pagination.size) || 100 },
          include: Object.assign({ diagnostics: true }, isObj(params.include) ? params.include : {})
        },
        context: { actor: (params.context && params.context.actor) || null, clientVersion: (params.context && params.context.clientVersion) || null }
      };
      if (params.planningProduct === 'ORDER_PLANNING') dto.payload.planningProduct = 'ORDER_PLANNING';
      if (params.planningProduct === 'ORDER_PLANNING' && ['STOCK_DISPLAY','ONGOING_DISPLAY'].indexOf(params.readPurpose) !== -1) dto.payload.readPurpose = params.readPurpose;
      if (params.planningProduct !== 'ORDER_PLANNING' && params.readPurpose === 'SITE_INVENTORY_DISPLAY') dto.payload.readPurpose = 'SITE_INVENTORY_DISPLAY';
      return dto;
    }
    function recommendationResolver(params, helpers, opts) {
      var signal = opts && opts.signal, seq = opts && opts.sequence;
      if (signal && signal.aborted) { var e = new Error('aborted'); e.apiCode = 'ABORTED'; return Promise.reject(e); }
      var dto = buildRecommendationRequestDTO(params);
      return Promise.resolve(_workspaceInvoke(dto.action, dto, signal)).then(function (serverEnv) {
        // reuse the canonical normalizer, then relabel the workspace/action for this resolver.
        var env = normalizeWorkspaceEnvelope(serverEnv, dto, seq);
        env.meta.workspace = 'recommendation'; env.meta.action = dto.action;
        recordRecoDiag_(dto, env);   // F1-4B-FM2A: capture safe last-request telemetry for the console diagnostic
        return env;
      });
    }
    register('recommendation', { label: 'Recommendation', tables: getWorkspace('recommendation').tables, legacyRead: 'getOperationDb', status: WORKSPACE_STATUS.IMPLEMENTED, resolver: recommendationResolver });

    // ---- F1-7C · Purchase Order READ workspace resolver -----------------------------------------------------
    // Scoped read for the PO pages. The client sends filters/sort/page/include; the server (50_) owns the read-model,
    // including the CANONICAL remaining_qty = max(0, completed - shipped). No client formula, no FIFO, no shipment calc.
    function buildPurchaseOrderRequestDTO(params) {
      params = params || {};
      return {
        apiVersion: API_VERSION, action: 'purchaseOrder.workspace.get', requestId: makeRequestId(params.requestId),
        payload: {
          filters: isObj(params.filters) ? params.filters : {},
          search: (params.search == null || params.search === '') ? null : String(params.search),
          sort: (Array.isArray(params.sort) && params.sort.length) ? params.sort : [{ field: 'order_date', direction: 'desc' }],
          page: { number: (params.page && params.page.number) || 1, size: (params.page && params.page.size) || 2000 },
          include: Object.assign({ summary: true, orders: true, details: true, filterOptions: true }, isObj(params.include) ? params.include : {})
        },
        context: { actor: (params.context && params.context.actor) || null, clientVersion: (params.context && params.context.clientVersion) || null }
      };
    }
    function purchaseOrderResolver(params, helpers, opts) {
      var signal = opts && opts.signal, seq = opts && opts.sequence;
      if (signal && signal.aborted) { var e = new Error('aborted'); e.apiCode = 'ABORTED'; return Promise.reject(e); }
      var dto = buildPurchaseOrderRequestDTO(params);
      return Promise.resolve(_workspaceInvoke(dto.action, dto, signal)).then(function (serverEnv) {
        var env = normalizeWorkspaceEnvelope(serverEnv, dto, seq);
        env.meta.workspace = 'purchaseOrder'; env.meta.action = dto.action;
        return env;
      });
    }
    register('purchaseOrder', { label: 'Purchase Order', tables: getWorkspace('purchaseOrder').tables, legacyRead: 'getOperationDb', status: WORKSPACE_STATUS.IMPLEMENTED, resolver: purchaseOrderResolver });

    // ---- F1-7D · Request Order READ workspace resolver ------------------------------------------------------
    // Scoped read for the Request Order Draft page (persisted Draft/Pending/Approved cards). The client sends
    // filters/search/sort/page/include; the server (51_) composes ONLY persisted request_orders/request_order_lines
    // (+ the masters the page consumes). NO Gap/Forecast/Recommendation, NO draft generation/persistence, NO RO->PO.
    function buildRequestOrderRequestDTO(params) {
      params = params || {};
      return {
        apiVersion: API_VERSION, action: 'requestOrder.workspace.get', requestId: makeRequestId(params.requestId),
        payload: {
          filters: isObj(params.filters) ? params.filters : {},
          search: (params.search == null || params.search === '') ? null : String(params.search),
          sort: (Array.isArray(params.sort) && params.sort.length) ? params.sort : [{ field: 'created_at', direction: 'desc' }],
          page: { number: (params.page && params.page.number) || 1, size: (params.page && params.page.size) || 2000 },
          include: Object.assign({ summary: true, orders: true, details: true, filterOptions: true }, isObj(params.include) ? params.include : {})
        },
        context: { actor: (params.context && params.context.actor) || null, clientVersion: (params.context && params.context.clientVersion) || null }
      };
    }
    function requestOrderResolver(params, helpers, opts) {
      var signal = opts && opts.signal, seq = opts && opts.sequence;
      if (signal && signal.aborted) { var e = new Error('aborted'); e.apiCode = 'ABORTED'; return Promise.reject(e); }
      var dto = buildRequestOrderRequestDTO(params);
      return Promise.resolve(_workspaceInvoke(dto.action, dto, signal)).then(function (serverEnv) {
        var env = normalizeWorkspaceEnvelope(serverEnv, dto, seq);
        env.meta.workspace = 'requestOrder'; env.meta.action = dto.action;
        return env;
      });
    }
    register('requestOrder', { label: 'Request Order', tables: getWorkspace('requestOrder').tables, legacyRead: 'getOperationDb', status: WORKSPACE_STATUS.IMPLEMENTED, resolver: requestOrderResolver });

    // ---- F1-7F · Shipment READ workspace resolver -----------------------------------------------------------
    // Scoped read for the Shipment Draft/Overview + On-the-Way Map. The client sends filters/search/sort/page/include;
    // the server (57_) composes persisted shipment facts only (no FIFO, no allocation/PO/receipt/factory authority).
    // The MAP-extra tables (routes/events/locations/templates) are fetched only when the include flag is set.
    function buildShipmentRequestDTO(params) {
      params = params || {};
      return {
        apiVersion: API_VERSION, action: 'shipment.workspace.get', requestId: makeRequestId(params.requestId),
        payload: {
          filters: isObj(params.filters) ? params.filters : {},
          search: (params.search == null || params.search === '') ? null : String(params.search),
          sort: (Array.isArray(params.sort) && params.sort.length) ? params.sort : [{ field: 'updated_at', direction: 'desc' }],
          page: { number: (params.page && params.page.number) || 1, size: (params.page && params.page.size) || 3000 },
          include: Object.assign({ summary: true, filterOptions: true }, isObj(params.include) ? params.include : {})
        },
        context: { actor: (params.context && params.context.actor) || null, clientVersion: (params.context && params.context.clientVersion) || null }
      };
    }
    function shipmentResolver(params, helpers, opts) {
      var signal = opts && opts.signal, seq = opts && opts.sequence;
      if (signal && signal.aborted) { var e = new Error('aborted'); e.apiCode = 'ABORTED'; return Promise.reject(e); }
      var dto = buildShipmentRequestDTO(params);
      return Promise.resolve(_workspaceInvoke(dto.action, dto, signal)).then(function (serverEnv) {
        var env = normalizeWorkspaceEnvelope(serverEnv, dto, seq);
        env.meta.workspace = 'shipment'; env.meta.action = dto.action;
        return env;
      });
    }
    register('shipment', { label: 'Shipment', tables: getWorkspace('shipment').tables, legacyRead: 'getOperationDb', status: WORKSPACE_STATUS.IMPLEMENTED, resolver: shipmentResolver });

    // ---- F1-7G · FC Summary READ workspace resolver ---------------------------------------------------------
    // Scoped read for the FC Summary page primary render (Regular/Special-Event/Target-Rule tables + filter/year
    // universes). The server (58_) returns raw passthrough of the FULL four primary-render tables (fc_regular_forecast,
    // fc_special_events, fc_target_rules, marketplaces); the client keeps ALL filtering/SKU-search/pagination (the
    // page is deliberately non-cascading, so it needs the complete set). Emits ONLY raw persisted forecast rows — no
    // Target% adjustment, no blending, no Gap/Recommendation. The page's SECONDARY builder/import surfaces are NOT
    // served here (they stay on the broad cache, lazy). NOT the bounded 53_ fcSummary.raw.get owner.
    function buildFcSummaryRequestDTO(params) {
      params = params || {};
      return {
        apiVersion: API_VERSION, action: 'fcSummary.workspace.get', requestId: makeRequestId(params.requestId),
        payload: {
          include: Object.assign({ summary: true }, isObj(params.include) ? params.include : {})
        },
        context: { actor: (params.context && params.context.actor) || null, clientVersion: (params.context && params.context.clientVersion) || null }
      };
    }
    function fcSummaryResolver(params, helpers, opts) {
      var signal = opts && opts.signal, seq = opts && opts.sequence;
      if (signal && signal.aborted) { var e = new Error('aborted'); e.apiCode = 'ABORTED'; return Promise.reject(e); }
      var dto = buildFcSummaryRequestDTO(params);
      return Promise.resolve(_workspaceInvoke(dto.action, dto, signal)).then(function (serverEnv) {
        var env = normalizeWorkspaceEnvelope(serverEnv, dto, seq);
        env.meta.workspace = 'fcSummary'; env.meta.action = dto.action;
        return env;
      });
    }
    register('fcSummary', { label: 'FC Summary', tables: getWorkspace('fcSummary').tables, legacyRead: 'getOperationDb', status: WORKSPACE_STATUS.IMPLEMENTED, resolver: fcSummaryResolver });

    // ---- F1-7H · SKU Details READ workspace resolver --------------------------------------------------------
    // Scoped read for the SKU Details master-data surface. The server (59_) returns raw passthrough of the master/
    // reference tables: BASE = sku_details + tax_referral_rates + tax_rate_components (sku-details.js primary render +
    // Tax subpage); include.regional adds marketplace_skus + sku_regional_details (the SECONDARY regional page — a
    // deferred, trivial follow-up). Emits ONLY raw persisted master/reference rows — NO write side effects, NO Factory
    // Stock initialization (that stays with master-SKU creation), NO Forecast/Gap/Recommendation. The client keeps ALL
    // filtering/search/pagination (the page needs the complete set for its lifecycle sections + option universes).
    // F1-7N-FB-4C-R1 §E — built through the CANONICAL IMMUTABLE BUILDER. This is the request both SKU Details and
    // SKU Regional Details send (they differ only by include.regional), so it is the one that had to become
    // unforgeable: the action is required and the payload is frozen, so neither a blank action nor a late mutation
    // of a caller's include object can produce the malformed request this round was raised to fix. The remaining
    // workspace resolvers still build literals and are covered by the _workspaceInvoke choke point, which refuses
    // any envelope without an action.
    var SKU_DETAILS_ACTION = 'skuDetails.workspace.get';
    function buildSkuDetailsRequestDTO(params) {
      params = params || {};
      return buildRequestEnvelope(SKU_DETAILS_ACTION, {
        include: Object.assign({ summary: true }, isObj(params.include) ? params.include : {})
      }, {
        requestId: params.requestId,
        actor: (params.context && params.context.actor) || null,
        clientVersion: (params.context && params.context.clientVersion) || null
      });
    }
    function skuDetailsResolver(params, helpers, opts) {
      var signal = opts && opts.signal, seq = opts && opts.sequence;
      if (signal && signal.aborted) { var e = new Error('aborted'); e.apiCode = 'ABORTED'; return Promise.reject(e); }
      var dto = buildSkuDetailsRequestDTO(params);
      return Promise.resolve(_workspaceInvoke(dto.action, dto, signal)).then(function (serverEnv) {
        var env = normalizeWorkspaceEnvelope(serverEnv, dto, seq);
        // meta.action is already dto.action, VERIFIED against the server's echo by the normalizer. Re-stamping it
        // here is what previously erased the mismatch evidence, so it is deliberately not done.
        env.meta.workspace = 'skuDetails';
        return env;
      });
    }
    register('skuDetails', { label: 'SKU Details', tables: getWorkspace('skuDetails').tables, legacyRead: 'getOperationDb', status: WORKSPACE_STATUS.IMPLEMENTED, resolver: skuDetailsResolver });

    // ---- F1-7N-FB-4E-R3 §C - Overseas Stock READ workspace resolver ------------------------------------
    // ONE scoped read replacing the four-request getTable fan-out. The server (70_) returns RAW passthrough under
    // the sheet's own column names, so the client normalizes it with the SAME normalizeOperationDb the fan-out
    // fed and the render is unchanged. Built through the canonical immutable builder, like skuDetails: the action
    // is required and the payload is frozen, so neither a blank action nor a late mutation can produce a
    // malformed request.
    var OVERSEAS_STOCK_ACTION = 'overseasStock.workspace.get';
    function buildOverseasStockRequestDTO(params) {
      params = params || {};
      return buildRequestEnvelope(OVERSEAS_STOCK_ACTION, {
        include: Object.assign({ summary: true }, isObj(params.include) ? params.include : {})
      }, {
        requestId: params.requestId,
        actor: (params.context && params.context.actor) || null,
        clientVersion: (params.context && params.context.clientVersion) || null
      });
    }
    function overseasStockResolver(params, helpers, opts) {
      var signal = opts && opts.signal, seq = opts && opts.sequence;
      if (signal && signal.aborted) { var e = new Error('aborted'); e.apiCode = 'ABORTED'; return Promise.reject(e); }
      var dto = buildOverseasStockRequestDTO(params);
      return Promise.resolve(_workspaceInvoke(dto.action, dto, signal)).then(function (serverEnv) {
        var env = normalizeWorkspaceEnvelope(serverEnv, dto, seq);
        env.meta.workspace = 'overseasStock';
        return env;
      });
    }
    register('overseasStock', { label: 'Overseas Stock', tables: getWorkspace('overseasStock').tables, legacyRead: 'getTable(x4)', status: WORKSPACE_STATUS.IMPLEMENTED, resolver: overseasStockResolver });
    function factoryInventoryResolver(params, helpers, opts) {
      var signal = opts && opts.signal;
      if (signal && signal.aborted) { var e = new Error('aborted'); e.apiCode = 'ABORTED'; return Promise.reject(e); }
      var dto = buildRequestEnvelope('factoryInventory.workspace.get', {}, { requestId: params && params.requestId });
      return Promise.resolve(_workspaceInvoke(dto.action, dto, signal)).then(function (serverEnv) {
        var env = normalizeWorkspaceEnvelope(serverEnv, dto, opts && opts.sequence);
        env.meta.workspace = 'factoryInventory'; return env;
      });
    }
    register('factoryInventory', { label: 'Factory Inventory', tables: getWorkspace('factoryInventory').tables,
      legacyRead: 'getTable(x4)', status: WORKSPACE_STATUS.IMPLEMENTED, resolver: factoryInventoryResolver });

    // ---- F1-7I · Inventory Replenishment READ workspace resolver -------------------------------------------
    // Scoped read for the Inventory Replenishment page primary render (the main-table assembly). The server (60_) returns
    // raw passthrough of the 19 primary-render tables; the client keeps ALL scope-derivation / filtering / assembly and
    // the incoming reconstruction (presentation-side). Gap (inventoryReplenishmentGap.get), Recommendation
    // (recommendation.workspace.get) and the allocation-draft SSOT (getShippingAllocationDraftWorkspace) stay on their
    // EXISTING separate scoped owners — this workspace does NOT duplicate them and creates NO Request Order (FLOW-A).
    // F1-7N-FC-1B-E3-R4-A1 — THE DTO WAS THE MISSING LINK, AND THE LIVE LOG SAID SO.
    //
    // R4 wired the page to ask for `recentWindow` and the handler to honour it, and left the DTO in between
    // building `payload: { include }` and nothing else. Every field the caller passed except `include` was
    // silently discarded, so the request that reached Apps Script was byte-for-byte the pre-R4 one. The live
    // second-load report is unambiguous about it: `recent_window = null`, `tables_read = 21`,
    // `rows_returned = 13107` — the server never applied a projection because it was never asked to.
    //
    // This is the reason a falling row count is NOT evidence that the window worked. 13 107 is simply how big
    // this database is; it was never 101 319 in production. The only proof that the contract holds is the
    // server ECHOING what it was asked for and what it applied, which it now does, and which the stage report
    // now reads. A reduction nobody can trace is indistinguishable from a smaller dataset.
    //
    // `only` is the second half. The live report also carries `server_execution_ms = 30833` for 13 107 rows,
    // which says the cost is in OPENING AND READING TWENTY-ONE SHEETS, not in moving rows. Trimming the
    // response cannot touch that; asking for fewer tables can. Both fields are optional and absent means the
    // request is exactly what it was.
    function buildInventoryReplenishmentRequestDTO(params) {
      params = params || {};
      var payload = {
        include: Object.assign({ summary: true }, isObj(params.include) ? params.include : {})
      };
      if (params.recentWindow === true) payload.recentWindow = true;
      if (Array.isArray(params.only) && params.only.length) {
        payload.only = params.only.map(function (t) { return String(t); });
      }
      // S8-R4B-2D §3/§4 — THE SITE SCOPE, AND WHY AN INCOMPLETE ONE IS FORWARDED RATHER THAN DROPPED.
      //
      // This builder is a WHITELIST: a field it does not name is discarded before the request is built, which
      // is how R4 shipped a recentWindow the server never received. siteScope is named here or the scoped
      // exposure read does not exist.
      //
      // The three fields are normalised (String + trim) and NOTHING ELSE from the caller's object travels —
      // the whitelist is the point, and a pass-through would give it away.
      //
      // IT IS NOT DROPPED WHEN INCOMPLETE. Dropping a blank field here would turn a caller's bug into an
      // ALL-SITE read that looks exactly like a correct one, which is the single failure this round exists to
      // make impossible. A blank is forwarded, 60_ refuses it by name, and the browser gets a typed error
      // instead of another site's shipments.
      // A MALFORMED scope is forwarded too, for the same reason: `typeof === 'object'` as a GATE would
      // silently drop a string or an array and issue the all-site read. Reading the three fields off a
      // non-object yields blanks, the blanks reach 60_, and 60_ refuses by name.
      if (params.siteScope !== undefined && params.siteScope !== null) {
        var _ss = params.siteScope;
        function _ssf(k) {
          var v = (_ss && typeof _ss === 'object' && !Array.isArray(_ss)) ? _ss[k] : null;
          return String(v === undefined || v === null ? '' : v).trim();
        }
        payload.siteScope = { company: _ssf('company'), country: _ssf('country'), marketplace: _ssf('marketplace') };
      }
      return {
        apiVersion: API_VERSION, action: 'inventoryReplenishment.workspace.get', requestId: makeRequestId(params.requestId),
        payload: payload,
        context: { actor: (params.context && params.context.actor) || null, clientVersion: (params.context && params.context.clientVersion) || null }
      };
    }
    function inventoryReplenishmentResolver(params, helpers, opts) {
      var signal = opts && opts.signal, seq = opts && opts.sequence;
      if (signal && signal.aborted) { var e = new Error('aborted'); e.apiCode = 'ABORTED'; return Promise.reject(e); }
      var dto = buildInventoryReplenishmentRequestDTO(params);
      return Promise.resolve(_workspaceInvoke(dto.action, dto, signal)).then(function (serverEnv) {
        var env = normalizeWorkspaceEnvelope(serverEnv, dto, seq);
        env.meta.workspace = 'inventoryReplenishment'; env.meta.action = dto.action;
        return env;
      });
    }
    register('inventoryReplenishment', { label: 'Inventory Replenishment', tables: getWorkspace('inventoryReplenishment').tables, legacyRead: 'getOperationDb', status: WORKSPACE_STATUS.IMPLEMENTED, resolver: inventoryReplenishmentResolver });

    // ---- F1-4B-FM2A · Recommendation Workspace console diagnostic (SAFE, bounded; no network, no secrets) ------
    // A single read-only view for a controlled single-tester activation. It reflects the ACTUAL last request
    // state (never invented success); unavailable fields stay null. NEVER exposes a Spreadsheet ID, raw sheet
    // rows, a full request/response payload, a token, or personal data — the recorder whitelists safe keys only.
    // F1-4B-FM2B · deployment/runtime version guard. FRONTEND_CONSUMER_VERSION + RECOMMENDATION_TRANSPORT_VERSION
    // are client-side constants baked into THIS bundle (they prove the browser loaded the expected frontend).
    // lastRuntimeVersion / lastBundleHash are surfaced from the server response meta when present (they prove
    // Apps Script loaded the expected handler/bundle) and stay null otherwise — never invented, never a secret.
    var RECOMMENDATION_TRANSPORT_VERSION = 'reco-transport-1';   // scope-only DTO + canonical-envelope contract
    var FRONTEND_CONSUMER_VERSION = 'reco-consumers-fm2b';       // Inventory + Order Planning READ consumer contract
    var _recoDiag = {
      lastRequestId: null, lastScope: null, lastHttpStatus: null, lastErrorCode: null, lastDataVersion: null,
      lastCalculationMonth: null, lastPlanningCycle: null, lastDestinationCount: null, lastLineCount: null,
      lastClientDurationMs: null, lastRuntimeVersion: null, lastBundleHash: null
    };
    var _RECO_DIAG_KEYS = { lastRequestId: 1, lastScope: 1, lastHttpStatus: 1, lastErrorCode: 1, lastDataVersion: 1,
      lastCalculationMonth: 1, lastPlanningCycle: 1, lastDestinationCount: 1, lastLineCount: 1, lastClientDurationMs: 1,
      lastRuntimeVersion: 1, lastBundleHash: 1 };
    // Whitelisted merge — a caller (consumer page) may push only safe timing/scope fields; unknown keys ignored.
    function recordRecommendationDiagnostic(patch) {
      if (!isObj(patch)) return;
      for (var k in patch) { if (_RECO_DIAG_KEYS[k] === 1) _recoDiag[k] = (patch[k] === undefined ? null : patch[k]); }
    }
    // Auto-record the safe, response-derived fields on every resolved recommendation request.
    function recordRecoDiag_(dto, env) {
      var meta = (env && env.meta) || {}, data = (env && env.data) || null;
      var lines = (data && Array.isArray(data.lines)) ? data.lines : [];
      var destKeys = {}; lines.forEach(function (l) { if (l && l.destinationKey) destKeys[l.destinationKey] = 1; });
      var sc = (dto && dto.payload && dto.payload.scope) ? dto.payload.scope : null;
      recordRecommendationDiagnostic({
        lastRequestId: meta.requestId || null,
        lastScope: sc ? { company: sc.company || null, country: sc.country || null, marketplace: sc.marketplace || null, sku: sc.sku || null, siteSku: sc.siteSku || null } : null,
        lastErrorCode: (env && env.success === false && Array.isArray(env.errors) && env.errors[0]) ? (env.errors[0].code || null) : null,
        lastDataVersion: (data && data.dataVersion) ? data.dataVersion : null,
        lastCalculationMonth: meta.calculationMonth || (data && data.scope && data.scope.calculationMonth) || null,
        lastPlanningCycle: meta.planningCycle || (data && data.scope && data.scope.planningCycle) || null,
        lastDestinationCount: lines.length ? Object.keys(destKeys).length : ((env && env.success === true) ? 0 : null),
        lastLineCount: (env && env.success === true) ? lines.length : null,
        lastRuntimeVersion: meta.runtimeVersion || meta.recommendationRuntimeVersion || (data && data.dataVersion && data.dataVersion.runtimeVersion) || null,
        lastBundleHash: meta.bundleHash || (data && data.dataVersion && data.dataVersion.bundleHash) || null
      });
    }
    function getRecommendationWorkspaceDiagnostic() {
      var d = resolveWorkspace('recommendation');
      var w = (typeof window !== 'undefined') ? window : null;
      var out = {
        masterFlagEnabled: flags.USE_WORKSPACE_API === true,
        recommendationFlagEnabled: wsEnabled.recommendation === true,
        recommendationCanonical: WORKSPACE_CANONICAL.recommendation === true,   // FM2B: active-by-default, master-flag-independent
        effectiveMode: effectiveMode('recommendation'),
        endpointImplemented: !!(d && d.implemented),
        inventoryConsumerReady: !!(w && typeof w.loadRecommendationWorkspace_ === 'function'),
        orderPlanningConsumerReady: !!(w && typeof w._opLoadRecommendation === 'function'),
        orderPlanningOptIn: !!(w && typeof w._opGetRecommendationOptIn === 'function' && w._opGetRecommendationOptIn() === true),
        frontendConsumerVersion: FRONTEND_CONSUMER_VERSION,
        recommendationTransportVersion: RECOMMENDATION_TRANSPORT_VERSION
      };
      for (var k in _recoDiag) out[k] = _recoDiag[k];
      return out;
    }

    // ---- ApiDispatcher — routes a normalized request → envelope. Catches EVERYTHING (never throws). ----
    function dispatchCommand(req) {
      var action = normName(req.name);
      var baseMeta = { action: action, mode: req.mode };
      // security fail-closed (defense in depth; client also checks up front)
      if (isForbiddenAction(action)) {
        return Promise.resolve(buildError(API_ERROR_CODES.FORBIDDEN_OPERATION,
          'forbidden schema/structural operation refused at the API boundary (KMSAFE mirror): ' + action,
          { action: action }, { action: action, mode: req.mode, source: SOURCE.GUARD }));
      }
      if (req.mode === SOURCE.WORKSPACE) {
        return Promise.resolve(buildError(API_ERROR_CODES.WORKSPACE_NOT_IMPLEMENTED,
          'workspace command runtime not implemented in API-1 foundation', { action: action },
          Object.assign(baseMeta, { source: SOURCE.WORKSPACE })));
      }
      if (!legacyAdapter.hasCommand(action)) {
        return Promise.resolve(buildError(API_ERROR_CODES.UNKNOWN_ACTION,
          'no legacy command registered for action: ' + action, { action: action },
          Object.assign(baseMeta, { source: SOURCE.LEGACY })));
      }
      return legacyAdapter.command(action, req.payload)
        .then(function (data) { return buildResponse(data, { source: SOURCE.LEGACY, action: action, mode: req.mode }); })
        .catch(function (err) { return errorFromException(err, Object.assign(baseMeta, { source: SOURCE.LEGACY })); });
    }
    function dispatchWorkspace(req) {
      var name = normName(req.name);
      var baseMeta = { workspace: name, mode: req.mode };
      var d = getWorkspace(name);
      if (!d) {
        return Promise.resolve(buildError(API_ERROR_CODES.UNKNOWN_WORKSPACE, 'unknown workspace: ' + name, { workspace: name }, baseMeta));
      }
      if (req.mode === SOURCE.WORKSPACE) {
        if (d.status !== WORKSPACE_STATUS.IMPLEMENTED || !d.resolver) {
          return Promise.resolve(buildError(API_ERROR_CODES.WORKSPACE_NOT_IMPLEMENTED,
            'workspace registered but not implemented (API-1 foundation): ' + name, { workspace: name },
            Object.assign(baseMeta, { source: SOURCE.WORKSPACE })));
        }
        return Promise.resolve().then(function () { return d.resolver(req.params, { buildResponse: buildResponse, buildError: buildError }, { signal: req.signal, sequence: req.sequence }); })
          .then(function (data) { return (data && data.success !== undefined) ? data : buildResponse(data, { source: SOURCE.WORKSPACE, workspace: name, mode: req.mode }); })
          .catch(function (err) { return errorFromException(err, Object.assign(baseMeta, { source: SOURCE.WORKSPACE, sequence: req.sequence })); });
      }
      // legacy mode → preserve today's behavior (whole-DB read via legacy reader)
      return legacyAdapter.read(name, req.params)
        .then(function (data) { return buildResponse(data, { source: SOURCE.LEGACY, workspace: name, mode: req.mode }); })
        .catch(function (err) { return errorFromException(err, Object.assign(baseMeta, { source: SOURCE.LEGACY })); });
    }
    function dispatch(req) {
      try {
        if (!isObj(req)) return Promise.resolve(buildError(API_ERROR_CODES.INVALID_REQUEST, 'request object required', null));
        if (req.kind === REQUEST_KIND.COMMAND) return dispatchCommand(req);
        if (req.kind === REQUEST_KIND.WORKSPACE) return dispatchWorkspace(req);
        return Promise.resolve(buildError(API_ERROR_CODES.INVALID_REQUEST, 'unknown request kind: ' + req.kind, { kind: req.kind }));
      } catch (err) { return Promise.resolve(errorFromException(err, null)); }
    }

    // ---- ApiClient — the public facade. Per-workspace flag decides legacy vs workspace (§effectiveMode). --
    function commandMode() { return flags.USE_WORKSPACE_API ? SOURCE.WORKSPACE : SOURCE.LEGACY; }   // no workspace command implemented yet
    var client = {
      getWorkspace: function (name, params, opts) {
        if (!hasWorkspace(name)) {
          return Promise.resolve(buildError(API_ERROR_CODES.UNKNOWN_WORKSPACE, 'unknown workspace: ' + normName(name), { workspace: normName(name) }, { workspace: normName(name) }));
        }
        var seq = ++_callSeq, signal = opts && opts.signal;
        if (signal && signal.aborted) {
          return Promise.resolve(buildError('ABORTED', 'request aborted before dispatch', { workspace: normName(name) }, { workspace: normName(name), sequence: seq, source: SOURCE.GUARD }));
        }
        // F1-7N-FB-4C-R1 §C.6/§E — SNAPSHOT THE CALLER'S PARAMS SYNCHRONOUSLY, HERE.
        //
        // This is a REAL defect the §G race tests caught, not a hypothetical. dispatchWorkspace runs the resolver
        // inside `Promise.resolve().then(...)`, so the request DTO — and therefore the copy of the caller's
        // include/filter object — was built one microtask AFTER getWorkspace returned. A page that called
        // getWorkspace and then mutated its own options object (or two page mounts sharing one options object,
        // which is exactly hypothesis §C.6) could still change a request that had already been issued.
        //
        // Freezing the DTO's payload was not enough, because the DTO did not exist yet. The snapshot has to be
        // taken at the synchronous entry point, and it is: nothing the caller does after this line can reach the
        // request. Cloning also removes the aliasing between two concurrent calls that passed the same object.
        return dispatch({ kind: REQUEST_KIND.WORKSPACE, name: name, params: deepFreezeClone(isObj(params) ? params : {}),
          mode: effectiveMode(name), signal: signal, sequence: seq });
      },
      executeCommand: function (action, payload) {
        // SECURITY: forbidden schema/structural ops are refused in BOTH modes, before anything runs.
        if (isForbiddenAction(action)) {
          return Promise.resolve(buildError(API_ERROR_CODES.FORBIDDEN_OPERATION,
            'forbidden schema/structural operation refused at the API boundary (KMSAFE mirror): ' + normName(action),
            { action: normName(action) }, { action: normName(action), source: SOURCE.GUARD }));
        }
        return dispatch({ kind: REQUEST_KIND.COMMAND, name: action, payload: payload, mode: commandMode() });
      }
    };

    // ---- flags API (production stays false; tests flip) ------------------------------------------------
    function getFlags() { var out = {}; for (var k in flags) out[k] = flags[k]; return out; }
    function setWorkspaceApiEnabled(on) { flags.USE_WORKSPACE_API = !!on; return flags.USE_WORKSPACE_API; }

    return {
      // constants / enums
      API_VERSION: API_VERSION, WORKSPACE_STATUS: WORKSPACE_STATUS, REQUEST_KIND: REQUEST_KIND, SOURCE: SOURCE,
      API_ERROR_CODES: API_ERROR_CODES, FORBIDDEN_ACTIONS: FORBIDDEN_ACTIONS.slice(),
      // flags (global master + per-workspace map — API-2)
      flags: flags, getFlags: getFlags, setWorkspaceApiEnabled: setWorkspaceApiEnabled,
      getWorkspaceFlags: getWorkspaceFlags, setWorkspaceEnabled: setWorkspaceEnabled,
      workspaceApiActive: workspaceApiActive, effectiveMode: effectiveMode, isCanonicalWorkspace: isCanonicalWorkspace,
      // F1-7N-FA-3C-R6E-P0 — Request Order Site Confirm capability (backend-owned flag mirror; reversible).
      requestOrderSiteConfirmRequired: requestOrderSiteConfirmRequired, setRequestOrderSiteConfirmRequired: setRequestOrderSiteConfirmRequired,
      // F1-7N-FA-3C-R6D1 — Inventory AI Plan DB-generation capability (backend-owned flag mirror; default OFF; reversible).
      inventoryAiPlanDbGenerationEnabled: inventoryAiPlanDbGenerationEnabled, setInventoryAiPlanDbGenerationEnabled: setInventoryAiPlanDbGenerationEnabled,
      // F1-7N-FA-3C-R6E1-R1 — flat V2 cutover mirror + SINGLE-AUTHORITY apply/diagnostic (backend getClientCapabilities → here).
      requestOrderDraftV2FlatCutover: requestOrderDraftV2FlatCutover, setRequestOrderDraftV2FlatCutover: setRequestOrderDraftV2FlatCutover,
      applyClientCapabilities: applyClientCapabilities, getClientCapabilitySnapshot: getClientCapabilitySnapshot,
      // Weekly workspace helpers (API-2)
      weekly: { buildRequestDTO: buildWeeklyRequestDTO, normalizeEnvelope: normalizeWorkspaceEnvelope, makeRequestId: makeRequestId },
      // Recommendation workspace helpers (F1-4B-A)
      recommendation: { buildRequestDTO: buildRecommendationRequestDTO, makeRequestId: makeRequestId },
      // Recommendation Workspace console diagnostic (F1-4B-FM2A) — safe, bounded, read-only.
      getRecommendationWorkspaceDiagnostic: getRecommendationWorkspaceDiagnostic,
      recordRecommendationDiagnostic: recordRecommendationDiagnostic,
      // ApiClient (facade)
      client: client, getWorkspace: client.getWorkspace, executeCommand: client.executeCommand,
      // FACTORY-POLICY-RETRY-1 — true only for an errors[] object this instance synthesized for a transport client refusal
      isClientRefusal: isClientRefusal,
      // independent layers (each testable in isolation)
      transport: transport, getTransportStatus: getTransportStatus,
      dispatcher: { dispatch: dispatch, dispatchCommand: dispatchCommand, dispatchWorkspace: dispatchWorkspace },
      workspaceResolver: { resolve: resolveWorkspace, register: register, get: getWorkspace, has: hasWorkspace, list: listWorkspaces },
      registry: { register: register, get: getWorkspace, has: hasWorkspace, list: listWorkspaces },
      responseEnvelope: { build: buildResponse, buildMeta: buildMeta },
      errorEnvelope: { build: buildError, fromException: errorFromException },
      cache: cache,
      legacyAdapter: legacyAdapter,
      // security predicate
      isForbiddenAction: isForbiddenAction,
      // F1-7N-FB-4C-R1 §E — exposed on the TOP-LEVEL surface (the one pages and tests actually hold) so the
      // "action is required" rule can be exercised directly rather than inferred from a resolver’s behaviour.
      buildRequestEnvelope: buildRequestEnvelope,
      assertSendableEnvelope: assertSendableEnvelope,
      isUnknownActionText: isUnknownActionText,
      looksLikeDoGetAnswer: looksLikeDoGetAnswer
    };
  }

  function createDefault() { return createApiFoundation({}); }

  return {
    createApiFoundation: createApiFoundation,
    createDefault: createDefault,
    API_VERSION: API_VERSION,
    FEATURE_FLAGS_DEFAULT: FEATURE_FLAGS_DEFAULT,
    WORKSPACE_STATUS: WORKSPACE_STATUS,
    REQUEST_KIND: REQUEST_KIND,
    SOURCE: SOURCE,
    API_ERROR_CODES: API_ERROR_CODES,
    FORBIDDEN_ACTIONS: FORBIDDEN_ACTIONS.slice(),
    DEFAULT_WORKSPACES: DEFAULT_WORKSPACES.map(function (w) { return { name: w.name, label: w.label, tables: w.tables.slice(), legacyRead: w.legacyRead }; })
  };
});
