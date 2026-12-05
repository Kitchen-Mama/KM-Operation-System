// Factory Stock篩選器功能

var _factoryDbLoadTried = false;

// F1-7J-A3 · bounded scoped read cutover. Canonical mode sources Factory Stock's 4 tables (factory_stock,
// factory_stock_movements, sku_details, warehouses) from ONE bounded getTable-based scoped read (KM.DB.loadScopedTables)
// — NO whole-DB loadOperationDb, NO app-prime dependency. Kill switch: window.KM_SCOPED_PAGE_READS = false → Legacy.
// BEFORE == AFTER: the scoped object is _opDbCache-shaped (same normalizers + filters), so _fsGet(key) equals the broad
// getter. Factory Stock stays NOT company-owned (shared-factory pool summed as-is; no factory→company inference); no
// Factory Stock initialization semantics change (read-only transport).
var _fsReadModel = null;   // scoped read-model or null = Legacy

// S4-R4 §5 — THE MOVEMENT LOG IS A HIDDEN TAB THAT WAS BEING PAID FOR ON EVERY MOUNT.
//
// factory_stock_movements has exactly one consumer, _getDbFactoryMovementData(), and two callers:
// _populateFactoryMovFilters() and renderFactoryMovementTable(). The second is search-gated
// (_factoryMovementSearched starts false and prints "click Search"). The FIRST ran at mount, from
// _initFactoryMovementLog — filling the dropdowns of a panel whose markup carries style="display:none".
// So the fourth read of every Factory Inventory mount populated filters nobody could see, for a table
// nobody had searched.
//
// The snapshot's three tables stay critical and are NOT deferred: factory_stock is the row universe,
// warehouses supplies company / factory name / country and sku_details supplies category / series —
// all four are columns of the first visible table.
var FS_MOVEMENTS = 'factoryInventory.movements';
if (typeof window !== 'undefined' && window.KM && window.KM.deferredRead) {
    window.KM.deferredRead.define(FS_MOVEMENTS, { tables: ['factory_stock_movements'] });
}
function _fsMovState_() {
    if (!(typeof window !== 'undefined' && window.KM && window.KM.deferredRead)) return 'READY';
    return window.KM.deferredRead.state(FS_MOVEMENTS);
}
function _fsAdoptMovements_(r) {
    if (r && r.ok && r.model) {
        _fsReadModel = _fsReadModel
            ? Object.assign({}, _fsReadModel, { factoryStockMovements: r.model.factoryStockMovements || [] })
            : r.model;
    }
}
/* The first consumer: opening the Movement Log tab. Renders the panel's own state first, so the tab
   is never blank while the read is in flight, and repaints when it settles. */
function _fsEnsureMovements_(root) {
    if (!(typeof window !== 'undefined' && window.KM && window.KM.deferredRead) || !_fsScopedActive()) return;
    var st = _fsMovState_();
    if (st === 'READY') return;
    var myGen = _fsReadGen_;
    window.KM.deferredRead.ensure(FS_MOVEMENTS).then(function (r) {
        if (r && r.superseded) return;
        /* STALE GUARD. _fsReadGen_ moves when a newer PRIMARY read takes ownership of the model; an
           answer belonging to the previous one must not be merged into the new one. */
        if (myGen !== _fsReadGen_) return;
        _fsAdoptMovements_(r);
        var rt = document.querySelector('#factory-stock-section');
        if (!rt) return;
        var panel = rt.querySelector('[data-fs-panel="movement"]');
        if (r && r.ok && panel) _populateFactoryMovFilters(panel);
        if (r && r.ok && panel) ['warehouse', 'movementType', 'category', 'series'].forEach(function (t) {
            _updateFactoryMovFilterText(t, panel);
        });
        renderFactoryMovementTable(rt);
    });
}
/* §7 — exactly one new canonical read, and only the Movement Log is affected. */
function fmvRetrySecondary() {
    if (!(typeof window !== 'undefined' && window.KM && window.KM.deferredRead)) return;
    var myGen = _fsReadGen_;
    var flight = window.KM.deferredRead.retry(FS_MOVEMENTS);
    renderFactoryMovementTable();   // LOADING, immediately, before the answer
    flight.then(function (r) {
        if (r && r.superseded) return;
        if (myGen !== _fsReadGen_) return;
        _fsAdoptMovements_(r);
        var rt = document.querySelector('#factory-stock-section');
        var panel = rt && rt.querySelector('[data-fs-panel="movement"]');
        if (r && r.ok && panel) {
            _populateFactoryMovFilters(panel);
            ['warehouse', 'movementType', 'category', 'series'].forEach(function (t) { _updateFactoryMovFilterText(t, panel); });
        }
        renderFactoryMovementTable(rt);
    });
}
if (typeof window !== 'undefined') window.fmvRetrySecondary = fmvRetrySecondary;
function _fsScopedActive() {
    return typeof window !== 'undefined' && window.KM_SCOPED_PAGE_READS !== false &&
        window.KM && window.KM.DB && typeof window.KM.DB.loadScopedTables === 'function' &&
        // F1-7M-B2-HOTFIX: cache-independent cloud eligibility (cold _opDbCache==null is still scoped-active) — was
        // getDataSourceMode() === 'google-sheet', which forced the first scoped page per session onto legacy getOperationDb.
        window.KM.DB.isScopedReadEligible && window.KM.DB.isScopedReadEligible();
}
function _fsGet(key) {
    if (_fsReadModel) return _fsReadModel[key] || [];
    var g = 'get' + key.charAt(0).toUpperCase() + key.slice(1);
    return (window.KM && window.KM.DB && window.KM.DB[g]) ? (window.KM.DB[g]() || []) : [];
}
// Post-write reconcile: canonical → scoped re-read (the writer refreshed the broad cache the page no longer reads);
// Legacy → run cb immediately (writer already reloaded the broad cache). Writer payloads/side effects are UNCHANGED.
// F1-7M-B4 bounded readback: a factory write can only mutate factory_stock + factory_stock_movements (proven — the
// sole setValue/appendRow targets in 21_factory_inventory_handlers.gs). sku_details and warehouses are static reference
// the write CANNOT modify and are already held in _fsReadModel from mount, so re-read ONLY the two mutable tables and
// MERGE their fresh slices onto the retained model instead of re-fetching all four. normalizeOperationDb returns EVERY
// table key (empties for absent ones), so only the two named camelCase slices are overlaid — a blanket assign would
// clobber the retained skuDetails/warehouses with []. Fallback: model not yet primed (no mount load) → full 4-table
// read (unchanged behavior). Server stays authoritative for the mutable facts; no local mutation, no stale-fact cache.
// F1-7M-D5 · paint a bounded INITIAL_LOADING affordance into the table body while the FIRST scoped read is in flight
// (was a blank region until data). Region-scoped only (never a whole-app mask); the subsequent render fully replaces the
// placeholder (READY/EMPTY). Reuses the shared KM.loadState contract. No-op if the region/loadState is unavailable.
function _fsShowInitialLoading_(root) {
    try {
        var el = root && root.querySelector('#factory-stock-scroll-body');
        if (el && window.KM && window.KM.loadState) window.KM.loadState.bindElement(el, 'Loading factory stock…').beginLoad(false);
    } catch (e) {}
}
// S4-R4 §8 — A FACTORY WRITE CHANGES BOTH TABLES, so deferring one does not let it go stale.
// An inventory adjustment appends to factory_stock_movements as well as updating factory_stock. Two
// cases, and the difference is whether anyone is holding the movements model:
//   · NOT holding it (the tab was never opened) — invalidate. Nothing on screen is wrong, and the next
//     tab open reads the post-write rows. Re-reading a table nobody is looking at is the cost this
//     round exists to remove.
//   · holding it — re-read it with factory_stock, exactly as before. A visible Movement Log that did
//     not gain the row the user just wrote would be a lie, and lazy loading must not create one.
function _fsAfterWrite(cb) {
    if (!_fsScopedActive()) { if (cb) cb(); return; }
    if (typeof window.KM.DB.loadFactoryInventoryWorkspace === 'function') {
        var visibleMovements = window.KM.deferredRead && _fsMovState_() === 'READY', gen = ++_fsReadGen_;
        _fsLoad = { status: 'LOADING', error: null, requests: _fsLoad.requests + 1 };
        return _fsLoadPrimary_().then(function (m) {
            if (gen !== _fsReadGen_) return;
            _fsReadModel = Object.assign({}, _fsReadModel, m);
            _fsLoad.status = 'READY';
            if (visibleMovements) return window.KM.DB.loadScopedTables(['factory_stock_movements']).then(function (moves) {
                if (gen !== _fsReadGen_) return;
                _fsReadModel.factoryStockMovements = moves.factoryStockMovements; if (cb) cb();
            });
            if (window.KM.deferredRead) window.KM.deferredRead.invalidate(FS_MOVEMENTS);
            if (cb) cb();
        }).catch(function (e) {
            if (gen !== _fsReadGen_) return;
            _fsReadModel = null; _fsLoad.status = 'ERROR'; _fsLoad.error = _fsReadFailure_(e);
            if (cb) cb();
        });
    }
    var holdsMovements = (_fsMovState_() === 'READY');
    if (!holdsMovements && window.KM && window.KM.deferredRead) window.KM.deferredRead.invalidate(FS_MOVEMENTS);
    if (!_fsReadModel) {
        window.KM.DB.loadScopedTables(['factory_stock', 'sku_details', 'warehouses', 'sku_regional_details'])
            .then(function (m) { _fsReadModel = m; if (cb) cb(); })
            .catch(function () { if (cb) cb(); });
        return;
    }
    if (!holdsMovements) {
        window.KM.DB.loadScopedTables(['factory_stock'])
            .then(function (m) { _fsReadModel = Object.assign({}, _fsReadModel, { factoryStock: m.factoryStock }); if (cb) cb(); })
            .catch(function () { if (cb) cb(); });
        return;
    }
    window.KM.DB.loadScopedTables(['factory_stock', 'factory_stock_movements'])
        .then(function (m) { _fsReadModel = Object.assign({}, _fsReadModel, { factoryStock: m.factoryStock, factoryStockMovements: m.factoryStockMovements }); if (cb) cb(); })
        .catch(function () { if (cb) cb(); });
}


// ============================================================================================================
// F1-7N-FB-4E §C/§F — THE READ STATE THIS PAGE NEVER HAD.
// ------------------------------------------------------------------------------------------------------------
// THE DEFECT, EXACTLY. The mount's scoped read ended in `.catch(function () { initFactoryStockPage(); })` — the error was
// SWALLOWED, the page re-entered with its read model still null, and the table body then printed
// "尚未連接資料來源" ("no data source connected yet"). So an HTTP 404, an expired redirect, a Google sign-in
// page and a genuinely empty table all produced the same sentence, and the one thing the operator could read
// from the screen was the one thing that was not true: the data source was connected, it just failed.
//
// Worse, `_fsDbLoadTried` is a MODULE-level flag that is never cleared, so after one failure NO later mount
// issued a request. Navigating away and back could not recover, and only a full browser reload could — which
// is exactly the reported symptom, and exactly what §D9 and §F forbid.
//
// So: the read now records a STATE, a failure clears the tried-flag so recovery needs no reload, and the four
// outcomes are four different renders. "尚未連接資料來源" is reachable ONLY from EMPTY_CONFIGURATION — a
// genuinely unconfigured API — which is the one case where it is true.
// ============================================================================================================
// ============================================================================================================
// S3-R1 §A — THE FAILURE PATH WAS AN UNBOUNDED RETRY LOOP, AND THE TABLE COULD NOT SAY SO.
// ------------------------------------------------------------------------------------------------------------
// MEASURED, from the shipped source, against a backend that always rejects: ONE page entry issued 41 requests
// and was still going when the harness cut it off. The mechanism is two lines that were each correct alone:
//
//     the guard          if (… && !_fsReadModel && !_factoryDbLoadTried) { _factoryDbLoadTried = true; read(); }
//     the rejection      .catch(… { _factoryDbLoadTried = false; …; initFactoryStockPage(); })
//
// F1-7N-FB-4E cleared the tried-flag so that a later mount could really retry — which was right — and then
// re-entered the very function whose guard reads that flag. So the "later mount" was immediate, and every
// rejection started the next request as fast as the network could refuse it. Against a slow or failing backend
// that is a request storm, and on screen it is a page that will not settle.
//
// THE FIX SEPARATES THE TWO QUESTIONS THE BOOLEAN WAS ANSWERING. "Has a read been attempted?" and "may another
// one start now?" are not the same question, and _fsLoad.status already answers the second one properly:
//
//     IDLE                 nothing has been tried for this entry  → a read may start
//     LOADING              one is in flight                       → never a second
//     ERROR / EMPTY_CONF.  one was tried and failed               → only an explicit Retry or a fresh route
//                                                                   entry may start another. NOT the re-render.
//
// Recovery without a browser reload — the property F1-7N-FB-4E §D9 exists to protect — is kept by BOTH of the
// deliberate paths: _fsRetryRead_ and the lifecycle mount each return the state to IDLE. What no longer starts
// a request is the re-render that the failure itself triggers.
//
// A-RC2 (below, in renderFactoryStockTable) is why nobody saw A-RC1: the table printed the same
// "not connected" sentence for LOADING, for ERROR and for a genuinely empty read, so the storm was invisible.
// ============================================================================================================
var _fsLoad = { status: 'IDLE', error: null, requests: 0 };
// Monotonic request identity (§A3): a response may only be committed if it is still the newest read dispatched.
// Timing assumptions are not used anywhere on this path — the number is compared, never the clock.
var _fsReadGen_ = 0;
function _fsLoadState_() { return _fsLoad; }
// The ONE gate on starting a scoped read. A failure is a terminal state for this entry; it is left by an
// explicit operator action or by a fresh route entry, never by the render that the failure produced.
function _fsMayStartRead_() { return _fsLoad.status === 'IDLE'; }
// A fresh route entry rereads lifecycle facts changed by PO/Shipment pages. Keep a live flight single-owned.
function _fsRearmOnEntry_() {
    if (_fsLoad.status === 'ERROR' || _fsLoad.status === 'EMPTY_CONFIGURATION' || _fsLoad.status === 'READY') {
        _fsLoad = { status: 'IDLE', error: null, requests: _fsLoad.requests };
        _fsReadModel = null;
        if (window.KM && window.KM.deferredRead) window.KM.deferredRead.invalidate(FS_MOVEMENTS);
        _factoryDbLoadTried = false;
    }
}
function _fsConfiguredApi_() {
    try { return !!(window.KM && window.KM.DB && typeof window.KM.DB.isProductionWriteEligible === 'function'
        && typeof window.KM.DB.getApiBaseUrl === 'function' && window.KM.DB.getApiBaseUrl()); } catch (e) { return false; }
}
// The typed reason a page may safely show: code, action, request id, retryability, next action. Never a raw
// HTML body, never a URL beyond the masked identity — the transport layer has already reduced both.
function _fsReadFailure_(err) {
    var t = (err && err.kmTransport) || {};
    // FACTORY-POLICY-RETRY-1: the workspace read throws its typed code as err.apiCode (loadFactoryInventoryWorkspace).
    var code = t.code || (err && err.code) || (err && err.apiCode) || 'READ_FAILED';
    // Classified from TYPED facts only, never from message text. Permanent for this page session, so never offered as retryable:
    //   - a Sandbox health-gate VERDICT (backend / pin / gate / caller / scope pairing): the guard has stopped the page; the remedy
    //     is a pin or deployment fix and a reload;
    //   - any other SANDBOX_* code (the guard's per-request policy refusal, or the Sandbox router gate), or a request the
    //     workspace loader proved, by object identity (the API foundation's isClientRefusal), was refused before it was sent (e.g.
    //     URL_UNPARSEABLE / BODY_UNPARSEABLE / KM_BODY_*). No field a server answer can carry decides this.
    var verdict = /^SANDBOX_(BACKEND_|PIN_|GATE_|CALLER_CREDENTIAL_|CONFIG_URL_NOT_HELD$|IMPORT_SCOPE_MISMATCH$)[A-Z0-9_]*$/.test(String(code));
    var policy = !verdict && (/^SANDBOX_[A-Z0-9_]{2,60}$/.test(String(code)) || !!(err && err.apiPolicyRefusal === true));
    var nonRetryable = verdict || policy || (code === 'API_ENDPOINT_CONFIGURATION_INVALID' || code === 'HTTP_NOT_FOUND_HTML'
        || code === 'AUTH_OR_ACCESS_HTML' || code === 'DEPLOYMENT_CONTRACT_MISMATCH');
    return {
        code: code, phase: t.phase || null, action: t.action || null, table: t.table || null,
        httpStatus: (t.httpStatus === undefined ? null : t.httpStatus), contentType: t.contentType || null,
        maskedEndpoint: t.maskedFinalEndpoint || t.maskedRequestedEndpoint || null,
        htmlSource: t.html_source || null,
        retryable: nonRetryable ? false : (t.retryable !== false),
        uiState: verdict ? 'NON_RETRYABLE_SANDBOX_VERDICT' : (policy ? 'NON_RETRYABLE_POLICY_REFUSAL'
            : (nonRetryable ? 'NON_RETRYABLE_CONFIGURATION_OR_DEPLOYMENT_ERROR' : 'TRANSIENT_ERROR')),
        message: (err && err.message) ? String(err.message) : 'The read failed.',
        nextAction: verdict
            ? 'The Sandbox page stopped itself: its backend, pin or gate does not match this build. Retrying sends nothing; fix the pin or deployment, then reload the page.'
            : policy
            ? 'This request was refused before it was sent: this environment’s policy does not allow this read, or the request is malformed. Retrying cannot change that, so nothing more is sent.'
            : (nonRetryable
                ? 'This will not be fixed by retrying: correct the Web App endpoint, sign in, or publish a new Apps Script deployment version.'
                : 'Press Retry. It issues exactly one new request.')
    };
}
function _fsEscHtml_(v) {
    return String(v == null ? '' : v).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; });
}
// ONE renderer for the two states that are NOT rows: a real failure, and a genuinely unconfigured API. Anything
// else is the caller's normal empty/rows render.
function _fsStateHtml_() {
    if (_fsLoad.status === 'LOADING') {
        return '<div style="padding:20px;text-align:center;color:#94A3B8">Loading…</div>';
    }
    if (_fsLoad.status === 'EMPTY_CONFIGURATION') {
        return '<div style="padding:20px;text-align:center;color:#94A3B8">尚未連接資料來源</div>';
    }
    if (_fsLoad.status === 'ERROR' && _fsLoad.error) {
        var e = _fsLoad.error;
        var bits = ['Reason: ' + e.code];
        if (e.action) bits.push('Action: ' + e.action);
        if (e.table) bits.push('Table: ' + e.table);
        if (e.httpStatus != null) bits.push('HTTP ' + e.httpStatus);
        if (e.contentType) bits.push(e.contentType);
        if (e.htmlSource) bits.push('Source: ' + e.htmlSource);
        if (e.maskedEndpoint) bits.push('Endpoint: ' + e.maskedEndpoint);
        bits.push(e.retryable ? 'Retryable: yes' : 'Retryable: no');
        return '<div role="alert" style="padding:12px;margin:8px;border-left:3px solid #B91C1C;background:#FEF2F2;color:#7F1D1D;'
            + 'font-size:12px;text-align:left;overflow-wrap:break-word;word-break:break-word;">'
            + '<div style="font-weight:600;margin-bottom:4px;">Could not load — nothing was read.</div>'
            + '<div style="margin-bottom:4px;">' + _fsEscHtml_(e.message) + '</div>'
            + '<div style="opacity:.85;margin-bottom:6px;">' + _fsEscHtml_(bits.join(' · ')) + '</div>'
            + '<div style="margin-bottom:6px;">' + _fsEscHtml_(e.nextAction) + '</div>'
            + (e.retryable ? '<button type="button" onclick="window._fsRetryRead_ && window._fsRetryRead_()" '
                + 'style="font-size:12px;padding:4px 10px;border:1px solid #B91C1C;background:#fff;color:#7F1D1D;cursor:pointer;">Retry</button>' : '')
            + '</div>';
    }
    return null;                       // not a state this renderer owns
}
// One Retry = exactly ONE new request (§C/§F). It clears the tried-flag and the cached failure first, so the
// recovery path is a real request rather than a re-render of the old error.
function _fsRetryRead_() {
    if (_fsLoad.status === 'LOADING') return;      // never a second concurrent read
    _fsLoad = { status: 'IDLE', error: null, requests: _fsLoad.requests };
    _factoryDbLoadTried = false;
    initFactoryStockPage();
}
window._fsMayStartRead_ = _fsMayStartRead_;
window._fsRearmOnEntry_ = _fsRearmOnEntry_;
window._fsRetryRead_ = _fsRetryRead_;
window._fsLoadState_ = _fsLoadState_;

// ============================================================================================
// S4-R2 §7 — MOUNT-OWNED LISTENERS.
// The SKU search box is static markup that outlives the route; binding it on every mount left +1 live input handler per return trip.
// _fsOwned(x) routes addEventListener through the page's lifecycle listener scope, which
// KM.lifecycle releases on unmount. Where the owner is absent (a sandbox loading this file
// alone) it binds directly, so behaviour is unchanged wherever there is nothing to release it.
// ============================================================================================
function _fsOwned(t) {
    if (!t || typeof t.addEventListener !== 'function') return { addEventListener: function () {} };
    var sc = (window.KM && window.KM.lifecycle && typeof window.KM.lifecycle.listenerScope === 'function')
        ? window.KM.lifecycle.listenerScope('factory-stock-section') : null;
    if (!sc) return t;
    return { addEventListener: function (type, fn, opts) { sc.on(t, type, fn, opts); } };
}
function initFactoryStockPage() {
    console.log('✅ Factory Stock: initFactoryStockPage called');
    const root = document.querySelector('#factory-stock-section');
    if (!root) {
        console.error('❌ Factory Stock: Section not found');
        return;
    }

    var demoOn = window.KM && window.KM.DemoData && window.KM.DemoData.isEnabled && window.KM.DemoData.isEnabled();

    // Demo OFF: ensure the page data is loaded once, then re-init.
    // F1-7J-A3: canonical → bounded scoped read (factory_stock + movements + sku_details + warehouses); Legacy kill-switch
    // → broad loadOperationDb. Fail-closed: on scoped-read failure re-init WITHOUT a broad fallback (renders empty/bounded).
    if (!demoOn && _fsScopedActive() && !_fsReadModel && _fsMayStartRead_()) {
        _factoryDbLoadTried = true;
        var myGen = ++_fsReadGen_;      // §A3 — monotonic request identity, compared at the commit
        _fsLoad = { status: 'LOADING', error: null, requests: _fsLoad.requests + 1 };
        _fsShowInitialLoading_(root);   // F1-7M-D5: bounded INITIAL_LOADING affordance instead of a blank region
        // S3-R1 §A — the rejection is classified and LEFT classified. It does not clear the gate, because the
        // re-render below would then start the next request, which is the loop this round removed.
        // S4-R4 — three tables, not four. factory_stock_movements moved to FS_MOVEMENTS, read when the
        // Movement Log tab is first opened.
        _fsLoadPrimary_()
            .then(function (m) {
                if (myGen !== _fsReadGen_) return;          // a newer read owns the model
                _fsReadModel = m;
                _fsLoad = { status: 'READY', error: null, requests: _fsLoad.requests };
                initFactoryStockPage();
            })
            .catch(function (err) {
                if (myGen !== _fsReadGen_) return;          // a newer read owns the outcome, including the failure
                _fsLoad = { status: _fsConfiguredApi_() ? 'ERROR' : 'EMPTY_CONFIGURATION',
                    error: _fsConfiguredApi_() ? _fsReadFailure_(err) : null, requests: _fsLoad.requests };
                initFactoryStockPage();
            });
        return;
    }
    if (!demoOn && !_fsScopedActive() && !window._opDbCache && !_factoryDbLoadTried) {
        _factoryDbLoadTried = true;
        var loader = (window.KM && window.KM.DB && window.KM.DB.loadOperationDb)
            ? window.KM.DB.loadOperationDb
            : (window.reloadOperationDb || null);
        if (loader) {
            loader({ force: true }).then(function() { initFactoryStockPage(); }).catch(function() { initFactoryStockPage(); });
            return;
        }
    }

    // Demo OFF: rebuild filter options from DB-backed data (factory/company from factory_stock,
    // category/series joined from sku_details) BEFORE event binding below.
    if (!demoOn) {
        _populateFactoryFiltersFromDb(root);
    }

    // Always re-bind events (clean previous first)
    // Remove old outside-click handler
    if (root._clickHandler) {
        document.removeEventListener('click', root._clickHandler);
    }
    
    console.log('✅ Factory Stock: Data available:', !!window.factoryStockData, 'rows:', window.factoryStockData?.length);
    
    // 綁定dropdown trigger點擊事件 (use onclick to avoid duplicate listeners)
    root.querySelectorAll('.fc-dropdown-trigger').forEach(trigger => {
        trigger.onclick = function(e) {
            e.stopPropagation();
            const filterType = this.dataset.filter;
            const panel = root.querySelector(`.fc-dropdown-panel[data-filter="${filterType}"]`);
            
            root.querySelectorAll('.fc-dropdown-panel').forEach(p => {
                if (p !== panel) p.classList.remove('is-open');
            });
            
            if (panel) panel.classList.toggle('is-open');
        };
    });
    
    // 綁定checkbox change事件
    root.querySelectorAll('.fc-dropdown-panel').forEach(panel => {
        panel.onclick = e => e.stopPropagation();
        
        const filterType = panel.dataset.filter;
        const allCheckbox = panel.querySelector('input[value=""]');
        const otherCheckboxes = panel.querySelectorAll('input[type="checkbox"]:not([value=""])');
        
        // All checkbox事件 (use onchange to avoid duplicates)
        if (allCheckbox) {
            allCheckbox.onchange = function() {
                const isChecked = this.checked;
                otherCheckboxes.forEach(cb => cb.checked = isChecked);
                updateFilterText(filterType, root);
                renderFactoryStockTable(root);
            };
        }
        
        // 個別checkbox事件
        otherCheckboxes.forEach(checkbox => {
            checkbox.onchange = function() {
                const checkedCount = Array.from(otherCheckboxes).filter(cb => cb.checked).length;
                if (allCheckbox) {
                    allCheckbox.checked = checkedCount === otherCheckboxes.length;
                }
                updateFilterText(filterType, root);
                renderFactoryStockTable(root);
            };
        });
    });
    
    // 綁定SKU input事件
    const skuInput = root.querySelector('#factory-sku-input');
    if (skuInput) {
        _fsOwned(skuInput).addEventListener('input', () => renderFactoryStockTable(root));
    }
    
    // 點擊外部關閉dropdown
    const handleOutsideClick = e => {
        if (!root.contains(e.target)) {
            root.querySelectorAll('.fc-dropdown-panel').forEach(p => p.classList.remove('is-open'));
        }
    };
    if (root._clickHandler) {
        document.removeEventListener('click', root._clickHandler);
    }
    root._clickHandler = handleOutsideClick;
    document.addEventListener('click', handleOutsideClick);
    
    // 初始化所有篩選器的顯示文字
    // F1-7N-UX-FACTORY-INVENTORY-REMOVE-COMPANY-FILTER-R1 — 'company' removed from the Factory Inventory filter bar
    // (factory-warehouse identity already carries company context). Data authority (item.company) is untouched.
    ['factory', 'country', 'category', 'series', 'stockStatus'].forEach(type => {
        updateFilterText(type, root);
    });
    
    // 立即渲染資料
    renderFactoryStockTable(root);

    // Movement Log (search-gated) init — additive; uses isolated fmv-* selectors so the
    // snapshot filters/table above are not affected.
    _initFactoryMovementLog(root);

    // 同步滾動
    setTimeout(() => {
        const scrollCol = root.querySelector('.scroll-col');
        const scrollHeader = root.querySelector('.scroll-header');
        if (scrollCol && scrollHeader) {
            if (scrollCol._syncHandler) {
                scrollCol.removeEventListener('scroll', scrollCol._syncHandler);
            }
            scrollCol._syncHandler = () => {
                scrollHeader.style.transform = `translateX(-${scrollCol.scrollLeft}px)`;
            };
            scrollCol.addEventListener('scroll', scrollCol._syncHandler);
        }
        // Drag-to-resize on the Factory Inventory data columns (reuses the SKU Details resize engine
        // via the shared dual-layer adapter). Header cells are static, so this init runs once at mount;
        // filter/pagination re-renders reuse the same handles + injected width rule.
        if (window.KM && window.KM.ui && window.KM.ui.dualLayerResize) {
            window.KM.ui.dualLayerResize.init({
                sectionId: 'factory-stock-section',
                scrollHeaderSel: '#factory-stock-scroll-header',
                scrollBodySel: '#factory-stock-scroll-body',
                page: 'factory-stock', group: 'factory-inventory'
            });
        }
    }, 50);
}

// Backward compatibility
function initFactoryDropdown() {
    initFactoryStockPage();
}

function updateFilterText(filterType, root) {
    if (!root) root = document.querySelector('#factory-stock-section');
    const panel = root.querySelector(`.fc-dropdown-panel[data-filter="${filterType}"]`);
    const trigger = root.querySelector(`.fc-dropdown-trigger[data-filter="${filterType}"]`);
    if (!panel || !trigger) return;
    
    const textSpan = trigger.querySelector('.fc-dropdown-text');
    const checked = panel.querySelectorAll('input[type="checkbox"]:not([value=""]):checked');
    const total = panel.querySelectorAll('input[type="checkbox"]:not([value=""])');
    
    if (checked.length === 0) {
        textSpan.textContent = 'None';
    } else if (checked.length === total.length) {
        textSpan.textContent = 'All';
    } else {
        textSpan.textContent = `${checked.length} selected`;
    }
}

function renderFactoryStockTable(root) {
    if (!root) root = document.querySelector('#factory-stock-section');
    const fixedBody = root.querySelector('#factory-stock-fixed-body');
    const scrollBody = root.querySelector('#factory-stock-scroll-body');
    
    if (!fixedBody || !scrollBody) {
        console.error('❌ Factory Stock: DOM elements not found');
        return;
    }
    
    // S3-R1 §A — THE STATE RENDERER, WHICH THIS TABLE NEVER CONSULTED.
    //
    // F1-7N-FB-4E built _fsStateHtml_ so that LOADING, a typed transport failure and a genuinely unconfigured
    // API would be three different screens. It wired it into renderFactoryMovementTable and into the whole of
    // overseas-stock.js — and not into THIS function, the primary Factory Inventory table. So every one of the
    // three, plus a real empty result, printed the same sentence: "尚未連接資料來源" ("no data source connected
    // yet"). The typed error was unreachable, its Retry button was never drawn, and the request storm above was
    // invisible behind a screen that said the data source was not connected — the one thing that was not true.
    //
    // The suite could not see it either. F4 counts occurrences of the literal phrase, and the copy that lived
    // here was \u-escaped, so it counted one and passed while two different code paths rendered it. That check
    // is replaced this round by one that decodes escapes first — spelling is not what the operator reads.
    var _stF = _fsStateHtml_();
    if (_stF) {
        ['current', 'reserved', 'available', 'inproduction', 'pendingshipout'].forEach(function (k) {
            var el = document.getElementById('fi-kpi-' + k); if (el) el.textContent = '—';
        });
        fixedBody.innerHTML = ''; scrollBody.innerHTML = _stF; return;
    }

    // 檢查資料是否存在
    var _factoryData = null; // Default: no data
    if (window.KM && window.KM.DemoData && window.KM.DemoData.isEnabled && window.KM.DemoData.isEnabled()) {
        _factoryData = _getDemoFactoryStockData();
    } else {
        _factoryData = _getDbFactoryStockData();
    }
    // === End Demo Data Layer ===
    // Reaching here means the read SUCCEEDED and carried no rows, so the sentence says that and nothing else.
    // "Not connected" is now owned solely by EMPTY_CONFIGURATION, inside the state renderer above.
    if (!_factoryData || _factoryData.length === 0) {
        _renderFactoryKpis([]);
        fixedBody.innerHTML = '';
        scrollBody.innerHTML = '<div style="padding:20px;text-align:center;color:#94A3B8">No factory stock rows.</div>';
        return;
    }
    
    const getFilters = (type) => {
        const panel = root.querySelector(`.fc-dropdown-panel[data-filter="${type}"]`);
        if (!panel) return [];
        const allCheckbox = panel.querySelector('input[value=""]');
        const otherCheckboxes = panel.querySelectorAll('input:not([value=""])');
        const totalCount = otherCheckboxes.length;
        const checkedBoxes = Array.from(otherCheckboxes).filter(cb => cb.checked);
        const checkedCount = checkedBoxes.length;
        
        // 如果 All 被勾選，或所有子選項都被勾選，返回空陣列表示「不篩選」
        if ((allCheckbox && allCheckbox.checked) || checkedCount === totalCount) {
            return [];
        }
        
        // 返回已勾選的值
        return checkedBoxes.map(cb => cb.value);
    };
    
    const filters = {
        factory: getFilters('factory'),
        country: getFilters('country'),
        category: getFilters('category'),
        series: getFilters('series'),
        stockStatus: getFilters('stockStatus'),
        sku: root.querySelector('#factory-sku-input')?.value.toLowerCase() || ''
    };

    let data = _factoryData.filter(item => {
        if (filters.factory.length > 0 && !filters.factory.includes(item.factory)) return false;
        if (filters.country.length > 0 && !filters.country.includes(item.country)) return false;
        if (filters.category.length > 0 && !filters.category.includes(item.category)) return false;
        if (filters.series.length > 0 && !filters.series.includes(item.series)) return false;
        if (filters.stockStatus.length > 0 && !filters.stockStatus.includes(item.stockStatus)) return false;
        if (filters.sku && !item.sku.toLowerCase().includes(filters.sku)) return false;
        return true;
    });

    console.log(`✅ factory inventory render rows = ${data.length}`);

    // KPIs are computed from the FILTERED rows so they always reflect what the table shows.
    // available = MAX(current - reserved, 0). In Production / Pending Shipout have no authoritative
    // wired source → shown as "—" (not tracked), never fabricated.
    _renderFactoryKpis(data);

    if (data.length === 0) {
        fixedBody.innerHTML = '';
        scrollBody.innerHTML = '<div style="padding:20px;text-align:center;color:#94A3B8">No data found</div>';
        return;
    }

    var na = '<span class="fi-na" title="Not tracked yet">—</span>';
    fixedBody.innerHTML = data.map(item => `<div class="fixed-row">${_fmvEscapeHtml(item.sku)}</div>`).join('');
    scrollBody.innerHTML = data.map(item => `
        <div class="scroll-row">
            <div class="scroll-cell">${_fmvEscapeHtml(item.factory)}</div>
            <div class="scroll-cell scroll-cell--category">${_fmvEscapeHtml(item.category) || na}</div>
            <div class="scroll-cell scroll-cell--series">${_fmvEscapeHtml(item.series) || na}</div>
            <div class="scroll-cell scroll-cell--num">${_fsMetric_(item.currentStock)}</div>
            <div class="scroll-cell scroll-cell--num">${_fsMetric_(item.reservedStock)}</div>
            <div class="scroll-cell scroll-cell--num">${_fsMetric_(item.availableStock)}</div>
            <div class="scroll-cell scroll-cell--num">${_fsMetric_(item.inProduction, item.lifecycleIssues)}</div>
            <div class="scroll-cell scroll-cell--num">${_fsMetric_(item.pendingShipout, item.lifecycleIssues)}</div>
            <div class="scroll-cell">${_fmvEscapeHtml(item.lastMovement) || na}</div>
        </div>
    `).join('');
}

// Compute + render the Factory Inventory KPI cards from the given (filtered) rows.
// Current / Reserved / Available are real sums; In Production / Pending Shipout stay "—" (no source).
function _renderFactoryKpis(rows) {
    var totals = (rows || []).reduce(function(acc, r) {
        acc.current += Number(r.currentStock) || 0;
        acc.reserved += Number(r.reservedStock) || 0;
        acc.available += Number(r.availableStock) || 0;
        return acc;
    }, { current: 0, reserved: 0, available: 0 });
    var set = function(id, val) {
        var el = document.getElementById(id);
        if (el) el.textContent = (val == null) ? '—' : Number(val).toLocaleString();
    };
    set('fi-kpi-current', totals.current);
    set('fi-kpi-reserved', totals.reserved);
    set('fi-kpi-available', totals.available);
    var known = _fsReadModel && _fsReadModel.warehouseLifecycle;
    ['inProduction', 'pendingShipout'].forEach(function (key, i) {
        var total = known && !(rows || []).some(function (r) { return r[key] == null; })
            ? (rows || []).reduce(function (n, r) { return n + r[key]; }, 0) : null;
        set(i ? 'fi-kpi-pendingshipout' : 'fi-kpi-inproduction', total);
    });
}

function _fsLoadPrimary_() {
    var db = window.KM.DB;
    if (typeof db.loadFactoryInventoryWorkspace !== 'function') return db.loadScopedTables(['factory_stock', 'sku_details', 'warehouses', 'sku_regional_details']);
    return db.loadFactoryInventoryWorkspace().catch(function (e) {
        if (['DEPLOYMENT_CONTRACT_MISMATCH', 'WORKSPACE_API_UNAVAILABLE'].indexOf(e.apiCode || e.code) < 0) throw e;
        return db.loadScopedTables(['factory_stock', 'sku_details', 'warehouses', 'sku_regional_details']);
    });
}
function _fsMetric_(n, issues) {
    return n == null ? '<span class="fi-na" title="' + _fsEscHtml_((issues || []).join('; ') || 'Lifecycle source unavailable; update Apps Script deployment') + '">—</span>' : Number(n).toLocaleString();
}

window.initFactoryStockPage = initFactoryStockPage;
window.initFactoryDropdown = initFactoryDropdown;
window.renderFactoryStockTable = renderFactoryStockTable;



// ========================================
// Demo Data Layer: Phase 2B - Factory Stock Mapping
// ========================================
function _getDemoFactoryStockData() {
    var rows = window.KM.DemoData.getFactoryStockRows({});
    return rows.map(function(r) {
        var current = Number(r.factory_stock) || 0;
        var reserved = Number(r.reserved_qty) || 0;
        var available = Math.max(current - reserved, 0);
        var cat = r.category || '';
        var ser = r.series || '';
        var catSer = (cat && ser) ? (cat + ' / ' + ser) : (cat || ser || '');
        return {
            sku: r.sku,
            company: 'Kitchen Mama',
            country: r.country || 'CN',
            marketplace: 'US',
            category: cat,
            series: ser,
            categorySeries: catSer,
            factory: r.factory_name || '',
            warehouseId: r.warehouse_id || '',
            currentStock: current,
            reservedStock: reserved,
            availableStock: available,
            stockStatus: available > 0 ? 'In Stock' : 'Out of Stock',
            lastMovement: r.next_production_date || '',
            inProduction: null,
            pendingShipout: null
        };
    });
}

// ========================================
// Cloud (Demo OFF) DB connection: factory_stock + sku_details join
// ========================================
// ----------------------------------------------------------------------------
// factory_stock_id convention (documentation only — no write logic here):
//   Format: FSTK-{SKU}-{COMPANY}-{FACTORY_CODE}
//   Factory codes:
//     CN_YOUXIN  = 東莞侑鑫
//     TW_SHENGYI = 南投勝一
//   Examples:
//     FSTK-C01100-R-KM-CN_YOUXIN
//     FSTK-C01100-R-RESTW-TW_SHENGYI
//     FSTK-SP3210-R-RESUS-CN_YOUXIN
// ----------------------------------------------------------------------------
function _getDbFactoryStockData() {
    // Source of truth = factory_stock ONLY (Factory Inventory domain). Rows with current_stock = 0 are kept.
    // Overseas inventory (overseas_inventory_snapshot) is NEVER read here — the two domains stay separate.
    // Company / Factory name / Country are joined from warehouses via warehouse_id
    //   (company = warehouses.company, factory = warehouses.warehouse_name, country = warehouses.country).
    // sku_details is used solely to join category/series metadata (NOT as a row universe).
    // available_factory_stock = MAX(currentStock - reservedStock, 0).
    // Lifecycle facts are separate read-only PO/Shipment joins; never add them to physical balances.
    var rows = _fsGet('factoryStock').slice();
    var life = _fsReadModel && _fsReadModel.warehouseLifecycle, byKey = Object.create(null), seen = Object.create(null);
    var key = function (w, s) { return JSON.stringify([w || '', s || '']); };
    rows.forEach(function (r) { seen[key(r.warehouseId, r.sku)] = true; });
    ((life && life.rows) || []).forEach(function (r) {
        var k = key(r.warehouseId, r.sku); byKey[k] = r;
        if (!seen[k] && (r.inProduction > 0 || r.pendingShipout > 0 || r.issues.length)) {
            rows.push({ warehouseId: r.warehouseId, sku: r.sku, lifecycleOnly: true }); seen[k] = true;
        }
    });
    var whMap = _factoryWarehouseMap();
    var skuMeta = _factorySkuMetaMap();
    return rows.map(function(r) {
        var meta = skuMeta[r.sku] || { category: '', series: '' };
        var wh = whMap[r.warehouseId] || {};
        var current = r.lifecycleOnly ? null : Number(r.currentStock) || 0;
        var reserved = r.lifecycleOnly ? null : Number(r.reservedStock) || 0;
        var available = r.lifecycleOnly ? null : Math.max(current - reserved, 0);
        var metric = byKey[key(r.warehouseId, r.sku)];
        var cat = meta.category || '';
        var ser = meta.series || '';
        var catSer = (cat && ser) ? (cat + ' / ' + ser) : (cat || ser || '');
        return {
            sku: r.sku,
            company: wh.company || r.company || '',
            country: wh.country || '',
            marketplace: '',
            category: cat,
            series: ser,
            categorySeries: catSer,
            factory: wh.warehouseName || r.factoryName || (r.warehouseId ? 'Unknown' : ''),
            warehouseId: r.warehouseId || '',
            currentStock: current,
            reservedStock: reserved,
            availableStock: available,
            stockStatus: available == null ? '' : available > 0 ? 'In Stock' : 'Out of Stock',
            lastMovement: r.lastTransactionAt || '',
            inProduction: metric ? metric.inProduction : null,
            pendingShipout: metric ? metric.pendingShipout : null,
            lifecycleIssues: metric ? metric.issues : []
        };
    });
}

// Rebuild factory/company/category/series filter options from DB-backed data (Demo OFF).
// Category/Series come from the sku_details join (NOT stored in factory_stock).
function _populateFactoryFiltersFromDb(root) {
    if (!root) root = document.querySelector('#factory-stock-section');
    if (!root) return;
    // Build options ONLY from actual factory_stock data (category/series via sku_details join).
    // No static/demo fallback: empty DB rebuilds panels with just the "All" entry (no fake options).
    var data = _getDbFactoryStockData();
    var distinct = function(key) {
        var arr = [];
        data.forEach(function(d) { var v = String(d[key] || '').trim(); if (v && arr.indexOf(v) === -1) arr.push(v); });
        arr.sort();
        return arr;
    };
    var rebuild = function(filterType, values) {
        var panel = root.querySelector('.fc-dropdown-panel[data-filter="' + filterType + '"]');
        if (!panel) return;
        var html = '<label class="fc-checkbox-item"><input type="checkbox" value="" checked> <strong>All</strong></label>';
        values.forEach(function(v) {
            html += '<label class="fc-checkbox-item"><input type="checkbox" value="' + v + '" checked> ' + v + '</label>';
        });
        panel.innerHTML = html;
    };
    rebuild('factory', distinct('factory'));
    // 'company' filter removed (F1-7N-UX-FACTORY-INVENTORY-REMOVE-COMPANY-FILTER-R1) — no company panel to rebuild.
    rebuild('country', distinct('country'));
    rebuild('category', distinct('category'));
    rebuild('series', distinct('series'));
    // Stock Status is a fixed set (In Stock / Out of Stock) — not rebuilt from data.
}

function _showFactoryDemoBadge() {
    var filterBar = document.querySelector('#factory-stock-section .fc-filter-bar');
    if (!filterBar) return;
    if (filterBar.querySelector('.demo-badge')) return;
    var badge = document.createElement('span');
    badge.className = 'demo-badge';
    badge.style.cssText = 'background:#8b5cf6;color:white;padding:2px 8px;border-radius:4px;font-size:11px;margin-left:12px;vertical-align:middle;';
    badge.textContent = 'Demo Data Mode';
    filterBar.appendChild(badge);
}

function _removeFactoryDemoBadge() {
    var badge = document.querySelector('#factory-stock-section .demo-badge');
    if (badge) badge.remove();
}

// Patch renderFactoryStockTable to show/hide badge
var _origRenderFactoryStockTable = renderFactoryStockTable;
renderFactoryStockTable = function(root) {
    _origRenderFactoryStockTable(root);
    if (window.KM && window.KM.DemoData && window.KM.DemoData.isEnabled && window.KM.DemoData.isEnabled()) {
        _showFactoryDemoBadge();
    } else {
        _removeFactoryDemoBadge();
    }
};
window.renderFactoryStockTable = renderFactoryStockTable;

// Debug helper
window.debugFactoryDemoData = function() {
    var enabled = window.KM && window.KM.DemoData && window.KM.DemoData.isEnabled && window.KM.DemoData.isEnabled();
    console.log('=== Factory Stock Demo Data Debug ===');
    console.log('Demo enabled:', enabled);
    if (!enabled) { console.log('Demo mode is OFF. Use setDemoDataMode(true) to enable.'); return; }
    var rows = window.KM.DemoData.getFactoryStockRows({});
    console.log('DemoData factoryStock rows:', rows.length);
    var mapped = _getDemoFactoryStockData();
    console.log('Mapped Factory Stock rows:', mapped.length);
    console.log('--- First 5 raw rows ---');
    console.table(rows.slice(0, 5));
    console.log('--- First 10 mapped rows ---');
    console.table(mapped.slice(0, 10));
};

// ========================================
// Factory Movement Log (Stage: search-gated read view)
// Source of truth = factory_stock_movements. Joins:
//   warehouse_id -> warehouses (factory/warehouse name), fallback factory_name field
//   sku -> sku_details (category / series)
// Self-contained: isolated fmv-* selectors + own state; the Factory Stock Snapshot is untouched.
// ========================================
var _factoryMovementSearched = false;       // no rows until Search is clicked
var _factoryMovBound = false;
var FACTORY_MOV_QTY_NUM = true;

function _fmvEscapeHtml(s) {
    return String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function _factoryWarehouseMap() {
    var rows = _fsGet('warehouses');   // F1-7J-A3: scoped read-model (canonical) / broad getter (Legacy)
    var map = {};
    rows.forEach(function(w) { if (w.warehouseId) map[w.warehouseId] = w; });
    return map;
}

function _factorySkuMetaMap() {
    var details = _fsGet('skuDetails');   // F1-7J-A3: scoped read-model (canonical) / broad getter (Legacy)
    if (window.KM.inventorySkuIdentity) details = window.KM.inventorySkuIdentity.expand(details, _fsGet('skuRegionalDetails'));
    var map = {};
    details.forEach(function(d) { if (d.sku) map[d.sku] = { category: d.category || '', series: d.series || '' }; });
    return map;
}

// Joined movement rows. locationName = warehouse name (by warehouse_id) || factory_name field.
function _getDbFactoryMovementData() {
    var rows = _fsGet('factoryStockMovements');   // F1-7J-A3: scoped read-model (canonical) / broad getter (Legacy)
    var whMap = _factoryWarehouseMap();
    var skuMeta = _factorySkuMetaMap();
    return rows.map(function(m) {
        var wh = whMap[m.warehouseId];
        var locationName = (wh && wh.warehouseName) ? wh.warehouseName : (m.factoryName || m.warehouseId || '');
        var meta = skuMeta[m.sku] || { category: '', series: '' };
        // Available before/after: prefer the normalizer's derived values (from the 4-way current/reserved
        // audit columns); the normalizer already falls back to legacy before_qty/after_qty when absent.
        var availBefore = (m.availableBefore != null) ? Number(m.availableBefore) : (Number(m.quantityBefore) || 0);
        var availAfter = (m.availableAfter != null) ? Number(m.availableAfter) : (Number(m.quantityAfter) || 0);
        return {
            sku: m.sku,
            locationName: locationName,
            category: meta.category,
            series: meta.series,
            movementType: m.movementType,
            quantity: Number(m.quantity) || 0,
            availableBefore: availBefore,
            availableAfter: availAfter,
            quantityBefore: Number(m.quantityBefore) || 0,
            quantityAfter: Number(m.quantityAfter) || 0,
            relatedEntityType: m.relatedEntityType,
            relatedEntityId: m.relatedEntityId,
            createdBy: m.createdBy,
            createdAt: m.createdAt,
            note: m.note
        };
    });
}

// Signed quantity display: +N for increases, -N for decreases (Movement Log requirement, Part G).
function _fmvSignedQty(n) {
    var v = Number(n) || 0;
    return (v > 0 ? '+' : '') + v.toLocaleString();
}

function _factoryMovDistinct(data, key) {
    var arr = [];
    data.forEach(function(d) { var v = String(d[key] || '').trim(); if (v && arr.indexOf(v) === -1) arr.push(v); });
    arr.sort();
    return arr;
}

function _factoryMovGetFilter(panel, type) {
    var p = panel.querySelector('.fmv-dropdown-panel[data-filter="' + type + '"]');
    if (!p) return [];
    var allCb = p.querySelector('input[value=""]');
    var others = p.querySelectorAll('input:not([value=""])');
    var checked = Array.prototype.filter.call(others, function(cb) { return cb.checked; });
    if ((allCb && allCb.checked) || checked.length === others.length) return [];
    return checked.map(function(cb) { return cb.value; });
}

function _updateFactoryMovFilterText(type, panel) {
    var p = panel.querySelector('.fmv-dropdown-panel[data-filter="' + type + '"]');
    var trigger = panel.querySelector('.fmv-dropdown-trigger[data-filter="' + type + '"]');
    if (!p || !trigger) return;
    var textSpan = trigger.querySelector('.fmv-dropdown-text');
    var checked = p.querySelectorAll('input[type="checkbox"]:not([value=""]):checked');
    var total = p.querySelectorAll('input[type="checkbox"]:not([value=""])');
    if (checked.length === 0) textSpan.textContent = 'None';
    else if (checked.length === total.length) textSpan.textContent = 'All';
    else textSpan.textContent = checked.length + ' selected';
}

function _populateFactoryMovFilters(movPanel) {
    var data = _getDbFactoryMovementData();
    var rebuild = function(type, values) {
        var p = movPanel.querySelector('.fmv-dropdown-panel[data-filter="' + type + '"]');
        if (!p) return;
        var html = '<label class="fc-checkbox-item"><input type="checkbox" value="" checked> <strong>All</strong></label>';
        values.forEach(function(v) {
            html += '<label class="fc-checkbox-item"><input type="checkbox" value="' + _fmvEscapeHtml(v) + '" checked> ' + _fmvEscapeHtml(v) + '</label>';
        });
        p.innerHTML = html;
    };
    rebuild('warehouse', _factoryMovDistinct(data, 'locationName'));
    rebuild('movementType', _factoryMovDistinct(data, 'movementType'));
    rebuild('category', _factoryMovDistinct(data, 'category'));
    rebuild('series', _factoryMovDistinct(data, 'series'));
}

function _bindFactoryMovControls(movPanel) {
    var onChange = function() { _factoryMovementSearched = false; renderFactoryMovementTable(); };
    movPanel.querySelectorAll('.fmv-dropdown-trigger').forEach(function(trigger) {
        trigger.onclick = function(e) {
            e.stopPropagation();
            var type = this.dataset.filter;
            var p = movPanel.querySelector('.fmv-dropdown-panel[data-filter="' + type + '"]');
            movPanel.querySelectorAll('.fmv-dropdown-panel').forEach(function(x) { if (x !== p) x.classList.remove('is-open'); });
            if (p) p.classList.toggle('is-open');
        };
    });
    movPanel.querySelectorAll('.fmv-dropdown-panel').forEach(function(panel) {
        panel.onclick = function(e) { e.stopPropagation(); };
        var type = panel.dataset.filter;
        var allCb = panel.querySelector('input[value=""]');
        var others = panel.querySelectorAll('input[type="checkbox"]:not([value=""])');
        if (allCb) {
            allCb.onchange = function() {
                var c = this.checked; others.forEach(function(cb) { cb.checked = c; });
                _updateFactoryMovFilterText(type, movPanel); onChange();
            };
        }
        others.forEach(function(cb) {
            cb.onchange = function() {
                var cnt = Array.prototype.filter.call(others, function(x) { return x.checked; }).length;
                if (allCb) allCb.checked = cnt === others.length;
                _updateFactoryMovFilterText(type, movPanel); onChange();
            };
        });
    });
    // Outside click closes fmv panels.
    if (!movPanel._fmvOutside) {
        movPanel._fmvOutside = function(e) {
            var root = document.querySelector('#factory-stock-section');
            if (root && !root.contains(e.target)) return;
            if (!e.target.closest('.fmv-dropdown-trigger') && !e.target.closest('.fmv-dropdown-panel')) {
                movPanel.querySelectorAll('.fmv-dropdown-panel').forEach(function(p) { p.classList.remove('is-open'); });
            }
        };
        document.addEventListener('click', movPanel._fmvOutside, true);
    }
}

function _initFactoryMovementLog(root) {
    if (!root) root = document.querySelector('#factory-stock-section');
    var movPanel = root.querySelector('[data-fs-panel="movement"]');
    if (!movPanel) return;
    // S4-R4 — CONTROLS YES, DATA NO. Binding is free; _populateFactoryMovFilters reads
    // factory_stock_movements, and this panel is display:none until the tab is clicked. The dropdowns
    // are filled by _fsEnsureMovements_ when that happens.
    _bindFactoryMovControls(movPanel);
    if (_fsMovState_() === 'READY') {
        _populateFactoryMovFilters(movPanel);
        ['warehouse', 'movementType', 'category', 'series'].forEach(function(t) { _updateFactoryMovFilterText(t, movPanel); });
    }
    var skuInput = root.querySelector('#factory-mov-sku-input');
    if (skuInput) skuInput.oninput = function() { _factoryMovementSearched = false; renderFactoryMovementTable(); };
    // Bind the Forecast-Review-style date range picker (replaces the old preset <select>).
    _bindFactoryMovDatePicker();
    _updateFactoryMovDateTriggerText();
    // Reset to instruction state on each mount.
    _factoryMovementSearched = false;
    renderFactoryMovementTable();
}

function renderFactoryMovementTable(root) {
    if (!root) root = document.querySelector('#factory-stock-section');
    var fixedBody = root.querySelector('#factory-movement-fixed-body');
    var scrollBody = root.querySelector('#factory-movement-scroll-body');
    if (!fixedBody || !scrollBody) return;

    /* S4-R4 §5/§7 — NOT_LOADED / LOADING / FAILED, each said out loud, ahead of the search gate.
       "Click Search" would be a lie while the rows are still being fetched, and a lie of a worse kind
       after the fetch was refused: it invites an action that cannot succeed and reads as "no data". */
    var _mst = _fsMovState_();
    if (_mst === 'LOADING' || _mst === 'NOT_LOADED') {
        fixedBody.innerHTML = '';
        scrollBody.innerHTML = '<div style="padding:20px;text-align:center;color:#94A3B8">Loading movement log\u2026</div>';
        return;
    }
    if (_mst === 'FAILED') {
        fixedBody.innerHTML = '';
        scrollBody.innerHTML = '<div role="alert" class="fmv-secondary-error">' +
            'The movement log could not be read. The Stock Snapshot tab is unaffected. ' +
            '<button type="button" class="btn btn-secondary" onclick="fmvRetrySecondary()">Retry</button>' +
            '</div>';
        return;
    }

    if (!_factoryMovementSearched) {
        fixedBody.innerHTML = '';
        scrollBody.innerHTML = '<div style="padding:20px;text-align:center;color:#94A3B8">Please select filters and click Search to view movement logs.</div>';
        return;
    }

    // F1-7N-FB-4E §F — a transport failure is NOT an empty table and is NOT an unconfigured data source.
    var _stF = _fsStateHtml_();
    if (_stF) { fixedBody.innerHTML = ''; scrollBody.innerHTML = _stF; return; }
    var data = _getDbFactoryMovementData();
    if (!data || data.length === 0) {
        fixedBody.innerHTML = '';
        scrollBody.innerHTML = '<div style="padding:20px;text-align:center;color:#94A3B8">No movement logs for the selected filters.</div>';
        return;
    }

    var movPanel = root.querySelector('[data-fs-panel="movement"]') || root;
    // Date range from the picker (inclusive, yyyy-MM-dd). Empty = no date filter. Filters by created_at.
    var startStr = _fmvMovDate.start ? _fmvFormatDate(_fmvMovDate.start) : '';
    var endStr = _fmvMovDate.end ? _fmvFormatDate(_fmvMovDate.end) : '';
    var filters = {
        warehouse: _factoryMovGetFilter(movPanel, 'warehouse'),
        movementType: _factoryMovGetFilter(movPanel, 'movementType'),
        category: _factoryMovGetFilter(movPanel, 'category'),
        series: _factoryMovGetFilter(movPanel, 'series'),
        sku: (root.querySelector('#factory-mov-sku-input') && root.querySelector('#factory-mov-sku-input').value.toLowerCase()) || ''
    };

    var filtered = data.filter(function(m) {
        if (startStr || endStr) {
            var rowDate = (m.createdAt || '').slice(0, 10);
            if (!rowDate) return false;
            if (startStr && rowDate < startStr) return false;
            if (endStr && rowDate > endStr) return false;
        }
        if (filters.warehouse.length > 0 && filters.warehouse.indexOf(m.locationName) === -1) return false;
        if (filters.movementType.length > 0 && filters.movementType.indexOf(m.movementType) === -1) return false;
        if (filters.category.length > 0 && filters.category.indexOf(m.category) === -1) return false;
        if (filters.series.length > 0 && filters.series.indexOf(m.series) === -1) return false;
        if (filters.sku && String(m.sku).toLowerCase().indexOf(filters.sku) === -1) return false;
        return true;
    });

    var sorted = filtered.slice().sort(function(a, b) {
        var ka = (a.createdAt || ''), kb = (b.createdAt || '');
        return ka < kb ? 1 : (ka > kb ? -1 : 0);
    });

    if (sorted.length === 0) {
        fixedBody.innerHTML = '';
        scrollBody.innerHTML = '<div style="padding:20px;text-align:center;color:#94A3B8">No data found</div>';
        return;
    }

    fixedBody.innerHTML = sorted.map(function(m) { return '<div class="fixed-row">' + _fmvEscapeHtml(m.sku) + '</div>'; }).join('');
    scrollBody.innerHTML = sorted.map(function(m) {
        return '<div class="scroll-row">' +
            '<div class="scroll-cell">' + _fmvEscapeHtml(m.locationName) + '</div>' +
            '<div class="scroll-cell">' + _fmvEscapeHtml(m.movementType) + '</div>' +
            '<div class="scroll-cell scroll-cell--num">' + _fmvSignedQty(m.quantity) + '</div>' +
            '<div class="scroll-cell">' + _fmvEscapeHtml(m.relatedEntityType) + '</div>' +
            '<div class="scroll-cell">' + _fmvEscapeHtml(m.relatedEntityId) + '</div>' +
            '<div class="scroll-cell scroll-cell--num">' + (Number(m.availableBefore) || 0).toLocaleString() + '</div>' +
            '<div class="scroll-cell scroll-cell--num">' + (Number(m.availableAfter) || 0).toLocaleString() + '</div>' +
            '<div class="scroll-cell">' + _fmvEscapeHtml(m.createdBy) + '</div>' +
            '<div class="scroll-cell">' + _fmvEscapeHtml(m.createdAt) + '</div>' +
            '<div class="scroll-cell">' + _fmvEscapeHtml(m.note) + '</div>' +
            '</div>';
    }).join('');

    // Movement table horizontal scroll sync.
    setTimeout(function() {
        var scrollCol = root.querySelector('#factory-movement-scroll-col');
        var scrollHeader = root.querySelector('#factory-movement-scroll-header');
        if (scrollCol && scrollHeader) {
            if (scrollCol._syncHandler) scrollCol.removeEventListener('scroll', scrollCol._syncHandler);
            scrollCol._syncHandler = function() { scrollHeader.style.transform = 'translateX(-' + scrollCol.scrollLeft + 'px)'; };
            scrollCol.addEventListener('scroll', scrollCol._syncHandler);
        }
    }, 50);
}

function runFactoryMovementSearch() {
    _factoryMovementSearched = true;
    renderFactoryMovementTable();
}

// ----------------------------------------------------------------------------
// Factory Movement Date Range Picker (same UX/style as Forecast Review / Overseas).
// Self-contained: own state + fmvd-* ids/classes. Filters by created_at. Apply requires Search again.
// ----------------------------------------------------------------------------
var _fmvMovDate = { start: null, end: null, preset: null };
var _fmvMovDateTemp = { start: null, end: null, preset: null };
var _fmvMovCalMonths = { start: new Date(), end: new Date() };
var _fmvDatePickerBound = false;
var FMV_PRESET_LABELS = {
    'today': 'Today', 'yesterday': 'Yesterday',
    'last-7-days': 'Last 7 days', 'last-30-days': 'Last 30 days',
    'last-60-days': 'Last 60 days', 'last-90-days': 'Last 90 days',
    'last-month': 'Last month', 'last-2-months': 'Last 2 months',
    'last-3-months': 'Last 3 months', 'last-year': 'Last year'
};

function _fmvFormatDate(date) {
    if (!date) return '';
    var y = date.getFullYear();
    var m = String(date.getMonth() + 1).padStart(2, '0');
    var d = String(date.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + d;
}
function _fmvSameDay(a, b) {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function _bindFactoryMovDatePicker() {
    if (_fmvDatePickerBound) return;
    var modal = document.getElementById('fmvDateModal');
    var backdrop = document.getElementById('fmvDateBackdrop');
    if (!modal || !backdrop) return;
    var cancelBtn = document.getElementById('fmvDateCancel');
    var clearBtn = document.getElementById('fmvDateClear');
    var applyBtn = document.getElementById('fmvDateApply');
    if (cancelBtn) cancelBtn.onclick = function() { closeFactoryMovDateModal(); };
    if (applyBtn) applyBtn.onclick = function() { _applyFactoryMovDate(); };
    if (clearBtn) clearBtn.onclick = function() { _clearFactoryMovDate(); };
    backdrop.onclick = function() { closeFactoryMovDateModal(); };
    document.addEventListener('keydown', function(e) {
        if (e.key === 'Escape' && modal.classList.contains('is-open')) closeFactoryMovDateModal();
    });
    modal.querySelectorAll('.fmvd-preset-item').forEach(function(item) {
        item.onclick = function() { _factoryPresetClick(item.dataset.preset); };
    });
    modal.querySelectorAll('.fmvd-calendar-nav').forEach(function(btn) {
        btn.onclick = function() { _factoryCalendarNav(btn.dataset.nav); };
    });
    _fmvDatePickerBound = true;
}

function openFactoryMovDateModal() {
    var modal = document.getElementById('fmvDateModal');
    var backdrop = document.getElementById('fmvDateBackdrop');
    if (!modal || !backdrop) return;
    _fmvMovDateTemp = { start: _fmvMovDate.start, end: _fmvMovDate.end, preset: _fmvMovDate.preset };
    _fmvMovCalMonths.start = _fmvMovDate.start ? new Date(_fmvMovDate.start) : new Date();
    _fmvMovCalMonths.end = _fmvMovDate.end ? new Date(_fmvMovDate.end) : new Date();
    backdrop.classList.add('is-open');
    modal.classList.add('is-open');
    _updateFactoryMovDateInputs();
    _updateFactoryPresetHighlight();
    _renderFactoryCalendars();
}

function closeFactoryMovDateModal() {
    var modal = document.getElementById('fmvDateModal');
    var backdrop = document.getElementById('fmvDateBackdrop');
    if (modal) modal.classList.remove('is-open');
    if (backdrop) backdrop.classList.remove('is-open');
}

function _applyFactoryMovDate() {
    _fmvMovDate = { start: _fmvMovDateTemp.start, end: _fmvMovDateTemp.end, preset: _fmvMovDateTemp.preset };
    _updateFactoryMovDateTriggerText();
    closeFactoryMovDateModal();
    // Changing the date requires pressing Search again (search-gated consistency).
    _factoryMovementSearched = false;
    renderFactoryMovementTable();
}

function _clearFactoryMovDate() {
    _fmvMovDate = { start: null, end: null, preset: null };
    _fmvMovDateTemp = { start: null, end: null, preset: null };
    _updateFactoryMovDateTriggerText();
    _updateFactoryPresetHighlight();
    closeFactoryMovDateModal();
    _factoryMovementSearched = false;
    renderFactoryMovementTable();
}

function _updateFactoryMovDateTriggerText() {
    var span = document.getElementById('factory-mov-date-text');
    if (!span) return;
    if (_fmvMovDate.preset) span.textContent = FMV_PRESET_LABELS[_fmvMovDate.preset] || 'Custom range';
    else if (_fmvMovDate.start && _fmvMovDate.end) span.textContent = _fmvFormatDate(_fmvMovDate.start) + ' ~ ' + _fmvFormatDate(_fmvMovDate.end);
    else span.textContent = 'All dates';
}

function _factoryPresetClick(preset) {
    var today = new Date();
    var start = new Date();
    var end = new Date(today);
    switch (preset) {
        case 'today': start = new Date(today); break;
        case 'yesterday': start.setDate(today.getDate() - 1); end.setDate(today.getDate() - 1); break;
        case 'last-7-days': start.setDate(today.getDate() - 7); break;
        case 'last-30-days': start.setDate(today.getDate() - 30); break;
        case 'last-60-days': start.setDate(today.getDate() - 60); break;
        case 'last-90-days': start.setDate(today.getDate() - 90); break;
        case 'last-month': start = new Date(today.getFullYear(), today.getMonth() - 1, 1); end = new Date(today.getFullYear(), today.getMonth(), 0); break;
        case 'last-2-months': start = new Date(today.getFullYear(), today.getMonth() - 2, 1); end = new Date(today.getFullYear(), today.getMonth(), 0); break;
        case 'last-3-months': start = new Date(today.getFullYear(), today.getMonth() - 3, 1); end = new Date(today.getFullYear(), today.getMonth(), 0); break;
        case 'last-year': start = new Date(today.getFullYear() - 1, 0, 1); end = new Date(today.getFullYear() - 1, 11, 31); break;
    }
    _fmvMovDateTemp.start = start;
    _fmvMovDateTemp.end = end;
    _fmvMovDateTemp.preset = preset;
    _fmvMovCalMonths.start = new Date(start);
    _fmvMovCalMonths.end = new Date(end);
    _updateFactoryMovDateInputs();
    _updateFactoryPresetHighlight();
    _renderFactoryCalendars();
}

function _updateFactoryPresetHighlight() {
    document.querySelectorAll('#factory-stock-section .fmvd-preset-item').forEach(function(item) {
        item.classList.toggle('is-active', item.dataset.preset === _fmvMovDateTemp.preset);
    });
}

function _updateFactoryMovDateInputs() {
    var s = document.getElementById('fmvStartDisplay');
    var e = document.getElementById('fmvEndDisplay');
    if (s) s.value = _fmvFormatDate(_fmvMovDateTemp.start);
    if (e) e.value = _fmvFormatDate(_fmvMovDateTemp.end);
}

function _factoryCalendarNav(nav) {
    switch (nav) {
        case 'prev-start': _fmvMovCalMonths.start.setMonth(_fmvMovCalMonths.start.getMonth() - 1); break;
        case 'next-start': _fmvMovCalMonths.start.setMonth(_fmvMovCalMonths.start.getMonth() + 1); break;
        case 'prev-end': _fmvMovCalMonths.end.setMonth(_fmvMovCalMonths.end.getMonth() - 1); break;
        case 'next-end': _fmvMovCalMonths.end.setMonth(_fmvMovCalMonths.end.getMonth() + 1); break;
    }
    _renderFactoryCalendars();
}

function _renderFactoryCalendars() {
    _renderFactoryCalendar('start');
    _renderFactoryCalendar('end');
}

function _renderFactoryCalendar(type) {
    var month = _fmvMovCalMonths[type];
    var cap = type.charAt(0).toUpperCase() + type.slice(1);
    var titleEl = document.getElementById('fmvCalendar' + cap + 'Title');
    var bodyEl = document.getElementById('fmvCalendar' + cap + 'Body');
    if (!titleEl || !bodyEl) return;
    var monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    titleEl.textContent = monthNames[month.getMonth()] + ' ' + month.getFullYear();
    var lastDay = new Date(month.getFullYear(), month.getMonth() + 1, 0);
    var startDow = new Date(month.getFullYear(), month.getMonth(), 1).getDay();
    var html = '';
    ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].forEach(function(d) { html += '<div class="fr-calendar-weekday">' + d + '</div>'; });
    for (var i = 0; i < startDow; i++) html += '<div class="fr-calendar-day is-disabled"></div>';
    var start = _fmvMovDateTemp.start, end = _fmvMovDateTemp.end, todayD = new Date();
    for (var day = 1; day <= lastDay.getDate(); day++) {
        var date = new Date(month.getFullYear(), month.getMonth(), day);
        var classes = ['fr-calendar-day'];
        if (start && _fmvSameDay(date, start)) classes.push('is-start');
        if (end && _fmvSameDay(date, end)) classes.push('is-end');
        if (start && end && date > start && date < end) classes.push('is-in-range');
        if (_fmvSameDay(date, todayD)) classes.push('is-today');
        html += '<div class="' + classes.join(' ') + '" data-date="' + date.toISOString() + '" data-type="' + type + '">' + day + '</div>';
    }
    bodyEl.innerHTML = html;
    bodyEl.querySelectorAll('.fr-calendar-day:not(.is-disabled)').forEach(function(dayEl) {
        dayEl.onclick = function() { _factoryDayClick(new Date(dayEl.dataset.date), dayEl.dataset.type); };
    });
}

function _factoryDayClick(date, calType) {
    var start = _fmvMovDateTemp.start, end = _fmvMovDateTemp.end;
    if (calType === 'start') {
        if (end && date > end) { _fmvMovDateTemp.start = end; _fmvMovDateTemp.end = date; }
        else { _fmvMovDateTemp.start = date; }
    } else {
        if (start && date < start) { _fmvMovDateTemp.end = start; _fmvMovDateTemp.start = date; }
        else { _fmvMovDateTemp.end = date; }
    }
    _fmvMovDateTemp.preset = null;
    _updateFactoryMovDateInputs();
    _updateFactoryPresetHighlight();
    _renderFactoryCalendars();
}

window.openFactoryMovDateModal = openFactoryMovDateModal;
window.closeFactoryMovDateModal = closeFactoryMovDateModal;

function switchFactoryTab(tab) {
    var root = document.querySelector('#factory-stock-section');
    if (!root) return;
    root.querySelectorAll('.fs-tab').forEach(function(b) { b.classList.toggle('is-active', b.dataset.fsTab === tab); });
    root.querySelectorAll('.fs-tab-panel').forEach(function(p) { p.style.display = (p.dataset.fsPanel === tab) ? '' : 'none'; });
    // S4-R4 — THE FIRST CONSUMER. Opening this tab is the first moment anything needs the movement
    // rows: both the dropdown options and the table itself come from them.
    if (tab === 'movement') { _fsEnsureMovements_(root); renderFactoryMovementTable(root); }
    else renderFactoryStockTable(root);
}

window.switchFactoryTab = switchFactoryTab;
window.runFactoryMovementSearch = runFactoryMovementSearch;
window.renderFactoryMovementTable = renderFactoryMovementTable;

// ============================================================================
// Factory Inventory Adjustment modal (2026-07-23)
// Select ONE factory_stock record, set the NEW Available quantity, add a required Reason/Note.
// Only Available is adjusted (Reserved is never editable). Confirm -> backend atomic write
// (factory_stock + factory_stock_movements) via KM.DB.adjustFactoryInventory, then re-GET + re-render.
// NOT an inline edit; a unique record must be selected first.
// ============================================================================
var _factoryAdjustRecords = [];
var _factoryAdjustByFactory = {};      // R1 §12: warehouse_id -> [global index into _factoryAdjustRecords]
var _factoryAdjustFactoryId = '';      // R1 §10: the CANONICAL warehouse_id, never the display label
var _factoryAdjustSelected = null;
var _factoryAdjustSubmitting = false;
// R1 §8 - latched on CONFIRMED_COMMITTED and cleared only by reopening the modal. It is what makes
// the post-success state one-way: Confirm can never be re-armed over a committed adjustment, which is
// how typing one character in Reason used to turn "Done" back into a second -13,000.
var _factoryAdjustCommitted = false;
var _factoryAdjustKeyBound = false;

function openFactoryInventoryAdjustModal() {
    var overlay = document.getElementById('factory-adjust-overlay');
    var modal = document.getElementById('factory-adjust-modal');
    if (!modal || !overlay) return;
    // Records come from the real DB-backed factory_stock join (this is a real write; never demo rows).
    // R1 §11: the Factory selector is built from THIS ALREADY-LOADED MODEL. factory_stock is the Factory
    // Inventory domain by definition, so every warehouse_id appearing here is an eligible factory stock
    // warehouse - there is nothing to filter out and, more to the point, nothing to fetch.
    _factoryAdjustRecords = _getDbFactoryStockData() || [];
    _factoryAdjustByFactory = {};
    var factoryLabel = {};
    _factoryAdjustRecords.forEach(function (rec, i) {
        var wid = String(rec.warehouseId || '').trim();
        if (!wid) return;                       // no canonical identity -> not selectable, never guessed
        if (!_factoryAdjustByFactory[wid]) _factoryAdjustByFactory[wid] = [];
        _factoryAdjustByFactory[wid].push(i);
        if (!factoryLabel[wid]) {
            factoryLabel[wid] = (rec.factory || wid) +
                (rec.company ? ' (' + rec.company + (rec.country ? '/' + rec.country : '') + ')' : '');
        }
    });
    var fsel = document.getElementById('factory-adjust-factory');
    if (fsel) {
        var fopts = ['<option value="">Select Factory…</option>'];
        Object.keys(_factoryAdjustByFactory).sort(function (a, b) {
            return String(factoryLabel[a]).localeCompare(String(factoryLabel[b]));
        }).forEach(function (wid) {
            // value = warehouse_id (identity). text = friendly label (display only).
            fopts.push('<option value="' + _fmvEscapeHtml(wid) + '">' + _fmvEscapeHtml(factoryLabel[wid]) + '</option>');
        });
        fsel.innerHTML = fopts.join('');
        fsel.value = '';
    }
    _factoryAdjustFactoryId = '';
    _factoryAdjustClearSkuSelect();
    _factoryAdjustSelected = null;
    _factoryAdjustSubmitting = false;
    _factoryAdjustCommitted = false;
    ['factory-adjust-sku', 'factory-adjust-warehouse', 'factory-adjust-company', 'factory-adjust-country', 'factory-adjust-current', 'factory-adjust-delta']
        .forEach(function(id) { var el = document.getElementById(id); if (el) el.textContent = '—'; });
    var newEl = document.getElementById('factory-adjust-new'); if (newEl) { newEl.value = ''; newEl.disabled = true; }
    var noteEl = document.getElementById('factory-adjust-note'); if (noteEl) noteEl.value = '';
    var refEl = document.getElementById('factory-adjust-reference'); if (refEl) refEl.value = '';
    var preview = document.getElementById('factory-adjust-preview'); if (preview) { preview.hidden = true; preview.innerHTML = ''; }
    var result = document.getElementById('factory-adjust-result'); if (result) { result.hidden = true; result.innerHTML = ''; }
    var btn = document.getElementById('factory-adjust-confirm-btn'); if (btn) { btn.disabled = true; btn.textContent = 'Confirm Adjustment'; btn.hidden = false; }
    // R1 §16: reopening restores the PRE-WRITE shape exactly - Confirm back, Done gone.
    var doneBtn = document.getElementById('factory-adjust-done-btn'); if (doneBtn) doneBtn.hidden = true;
    var cancelBtn = document.getElementById('factory-adjust-cancel-btn'); if (cancelBtn) cancelBtn.hidden = false;
    overlay.classList.add('is-open');
    modal.classList.add('is-open');
    // Close on Escape (bound once).
    if (!_factoryAdjustKeyBound) {
        document.addEventListener('keydown', function(e) {
            var m = document.getElementById('factory-adjust-modal');
            if (e.key === 'Escape' && m && m.classList.contains('is-open')) closeFactoryInventoryAdjustModal();
        });
        _factoryAdjustKeyBound = true;
    }
}

function closeFactoryInventoryAdjustModal() {
    var overlay = document.getElementById('factory-adjust-overlay');
    var modal = document.getElementById('factory-adjust-modal');
    if (overlay) overlay.classList.remove('is-open');
    if (modal) modal.classList.remove('is-open');
}

// R1 §12 - the truthful empty state. "Select a Factory first" is an instruction; "No data found" is a
// claim about the database, and it would be a false one.
function _factoryAdjustClearSkuSelect() {
    var sel = document.getElementById('factory-adjust-record');
    if (!sel) return;
    sel.innerHTML = '<option value="">Select a Factory first</option>';
    sel.value = '';
    sel.disabled = true;
}

// R1 §10/§13 - STEP 1. Changing Factory CLEARS the SKU selection outright. The same SKU code can carry a
// factory_stock row under two warehouses, and those are two different records; keeping the old selection
// because the code still exists elsewhere is how the wrong row gets adjusted.
function onFactoryAdjustFactoryChange() {
    if (_factoryAdjustCommitted) return;
    var fsel = document.getElementById('factory-adjust-factory');
    var wid = fsel ? String(fsel.value || '').trim() : '';
    _factoryAdjustFactoryId = wid;
    _factoryAdjustSelected = null;
    var sel = document.getElementById('factory-adjust-record');
    if (!wid || !_factoryAdjustByFactory[wid]) {
        _factoryAdjustClearSkuSelect();
    } else if (sel) {
        // ONLY this warehouse_id's records. No cross-factory row can be reached from here.
        var opts = ['<option value="">Select SKU…</option>'];
        _factoryAdjustByFactory[wid].slice().sort(function (a, b) {
            return String(_factoryAdjustRecords[a].sku).localeCompare(String(_factoryAdjustRecords[b].sku));
        }).forEach(function (i) {
            opts.push('<option value="' + i + '">' + _fmvEscapeHtml(String(_factoryAdjustRecords[i].sku)) + '</option>');
        });
        sel.innerHTML = opts.join('');
        sel.value = '';
        sel.disabled = false;
    }
    // Every downstream readout belongs to the cleared record, so it is cleared with it.
    ['factory-adjust-sku', 'factory-adjust-warehouse', 'factory-adjust-company', 'factory-adjust-country', 'factory-adjust-current', 'factory-adjust-delta']
        .forEach(function(id) { var el = document.getElementById(id); if (el) el.textContent = '—'; });
    var nEl = document.getElementById('factory-adjust-new'); if (nEl) { nEl.value = ''; nEl.disabled = true; }
    var pv = document.getElementById('factory-adjust-preview'); if (pv) { pv.hidden = true; pv.innerHTML = ''; }
    _factoryAdjustUpdateValidity();
}

function onFactoryAdjustRecordChange() {
    if (_factoryAdjustCommitted) return;
    var sel = document.getElementById('factory-adjust-record');
    var idx = sel ? parseInt(sel.value, 10) : NaN;
    var rec = (!isNaN(idx) && _factoryAdjustRecords[idx]) ? _factoryAdjustRecords[idx] : null;
    // R1 §12 - the option index resolves to a canonical factory_stock record, and that record must belong
    // to the SELECTED factory. A mismatch means the list is stale relative to the Factory selector, so the
    // selection is refused rather than committed against whatever row the index happens to point at.
    if (rec && _factoryAdjustFactoryId && String(rec.warehouseId || '').trim() !== _factoryAdjustFactoryId) rec = null;
    _factoryAdjustSelected = rec;
    var set = function(id, v) { var el = document.getElementById(id); if (el) el.textContent = (v == null || v === '') ? '—' : v; };
    var newEl = document.getElementById('factory-adjust-new');
    if (!rec) {
        ['factory-adjust-sku', 'factory-adjust-warehouse', 'factory-adjust-company', 'factory-adjust-country', 'factory-adjust-current', 'factory-adjust-delta']
            .forEach(function(id) { set(id, '—'); });
        if (newEl) { newEl.value = ''; newEl.disabled = true; }
        _factoryAdjustUpdateValidity();
        return;
    }
    set('factory-adjust-sku', rec.sku);
    set('factory-adjust-warehouse', rec.factory || rec.warehouseId || '—');
    set('factory-adjust-company', rec.company || '—');
    set('factory-adjust-country', rec.country || '—');
    set('factory-adjust-current', Number(rec.availableStock || 0).toLocaleString());
    set('factory-adjust-delta', '—');
    if (newEl) { newEl.disabled = false; newEl.value = ''; newEl.focus(); }
    onFactoryAdjustQtyInput();
}

// Parse the New Available input. { ok, value } | { ok:false, empty } | { ok:false, invalid }
function _factoryAdjustNewValue() {
    var el = document.getElementById('factory-adjust-new');
    var raw = el ? String(el.value).trim() : '';
    if (raw === '') return { ok: false, empty: true };
    if (!/^\d+$/.test(raw)) return { ok: false, invalid: true };   // integer >= 0 only
    return { ok: true, value: parseInt(raw, 10) };
}

function onFactoryAdjustQtyInput() {
    var rec = _factoryAdjustSelected;
    var deltaEl = document.getElementById('factory-adjust-delta');
    var preview = document.getElementById('factory-adjust-preview');
    if (!rec) { if (deltaEl) deltaEl.textContent = '—'; if (preview) preview.hidden = true; _factoryAdjustUpdateValidity(); return; }
    var cur = Number(rec.availableStock || 0);
    var nv = _factoryAdjustNewValue();
    if (nv.ok) {
        var delta = nv.value - cur;
        if (deltaEl) deltaEl.textContent = _fmvSignedQty(delta);
        // Preview "Current Available → New Available" before Confirm (Part D rule 4).
        if (preview) { preview.hidden = false; preview.innerHTML = 'Available: <strong>' + cur.toLocaleString() + '</strong> &rarr; <strong>' + nv.value.toLocaleString() + '</strong> (' + _fmvSignedQty(delta) + ')'; }
    } else {
        if (deltaEl) deltaEl.textContent = '—';
        if (preview) { preview.hidden = true; preview.innerHTML = ''; }
    }
    _factoryAdjustUpdateValidity();
}

function _factoryAdjustUpdateValidity() {
    var btn = document.getElementById('factory-adjust-confirm-btn');
    if (!btn) return;
    var rec = _factoryAdjustSelected;
    var nv = _factoryAdjustNewValue();
    var noteEl = document.getElementById('factory-adjust-note');
    var noteOk = noteEl && String(noteEl.value).trim() !== '';
    // Confirm enabled only when: a record is loaded, New Available is a valid int != current, note is filled.
    // R1 §8: and NEVER once the adjustment has committed. Without that last clause the Reason field's own
    // oninput re-armed this button after success - with the stale pre-write record still in hand, so the
    // "different from current" test passed and the button came back live under the word "Done".
    var valid = !!rec && nv.ok && nv.value !== Number(rec.availableStock || 0) && noteOk
        && !_factoryAdjustSubmitting && !_factoryAdjustCommitted;
    btn.disabled = !valid;
}

// ============================================================================================================
// R1 §3/§4 - WRITE TRUTH FOR THE FACTORY ADJUSTMENT.
//
// The four outcome classes are the SHARED ones (S3-R10, already used by the pricing write): no fifth
// vocabulary is introduced here.
//
//   CONFIRMED_COMMITTED    the row holds the adjustment
//   CONFIRMED_REJECTED     the SERVER answered and refused; 21_ validates everything before the first
//                          cell is touched, so a refusal really is a zero write
//   CONFIRMED_NOT_STARTED  the request never went out
//   OUTCOME_UNKNOWN        the row cannot be read back; NOT a claim that nothing was written
//
// THE WRITE IDENTITY IS THE TARGET STATE, and that is what makes verification possible without a new
// column, a new action or a second writer. This adjustment is an ABSOLUTE SET - the client sends
// new_available, never a delta - so "did it commit?" is answered by reading the row and comparing
// available to the target. A delta write could not be verified this way; this one can.
//
// Note what is NOT used as evidence: the HTTP status, and the router's own `zero_write`. A doGet answer
// saying zero_write is telling the truth about the GET leg it handled, while doPost ran - and committed -
// before the redirect that produced that GET ever existed. Trusting it is precisely how a committed
// adjustment was reported as a failure.
// ============================================================================================================

// The typed code, never the message text (§6 forbids patching around this with string matching).
function _factoryAdjustTransportCode(result) {
    var t = result && result.transport;
    return (t && t.code) ? String(t.code) : '';
}

// ONE bounded read, through an owner that already exists in each mode. It never writes, never locks and
// never resends. If it cannot answer, the outcome stays unknown - a failed verification is not a verdict.
function _factoryAdjustReadbackAvailable(warehouseId, sku) {
    var find = function () {
        var rows = _getDbFactoryStockData() || [];
        for (var i = 0; i < rows.length; i++) {
            if (String(rows[i].warehouseId || '') === String(warehouseId) && String(rows[i].sku || '') === String(sku)) {
                return Number(rows[i].availableStock || 0);
            }
        }
        return null;
    };
    try {
        if (_fsScopedActive() && window.KM.DB.loadScopedTables) {
            return window.KM.DB.loadScopedTables(['factory_stock']).then(function (m) {
                _fsReadModel = _fsReadModel ? Object.assign({}, _fsReadModel, { factoryStock: m.factoryStock }) : m;
                return find();
            }).catch(function () { return null; });
        }
        if (window.KM && window.KM.DB && typeof window.KM.DB.refreshFactoryStockTables === 'function') {
            return window.KM.DB.refreshFactoryStockTables().then(find).catch(function () { return null; });
        }
    } catch (e) {}
    return Promise.resolve(null);
}

// ctx = { warehouseId, sku, before, target }
function _factoryAdjustSettle(result, ctx) {
    if (result && result.success) {
        return Promise.resolve({ outcome: 'CONFIRMED_COMMITTED', data: result.data || {} });
    }
    var code = _factoryAdjustTransportCode(result);
    if (code === 'BACKEND_BUSINESS_REJECTION') {
        return Promise.resolve({ outcome: 'CONFIRMED_REJECTED',
            message: (result && result.error) || 'The adjustment was rejected.' });
    }
    // No transport record at all means the canonical dispatcher never produced an attempt - the request
    // was never sent. That is an inference from structure, not from a message.
    if (!code) {
        return Promise.resolve({ outcome: 'CONFIRMED_NOT_STARTED',
            message: (result && result.error) || 'The adjustment was not sent. Nothing was written.' });
    }
    // A DELIVERY fault. It proves nothing about the row, so the row is asked.
    return _factoryAdjustReadbackAvailable(ctx.warehouseId, ctx.sku).then(function (avail) {
        if (avail !== null && avail === ctx.target) {
            return { outcome: 'CONFIRMED_COMMITTED', data: {}, recovered: true };
        }
        if (avail !== null && avail === ctx.before) {
            return { outcome: 'CONFIRMED_NOT_STARTED',
                message: 'The answer was lost, and Available is still ' + ctx.before.toLocaleString()
                    + ', so the adjustment was NOT applied. Nothing was written — you can confirm it again.' };
        }
        return { outcome: 'OUTCOME_UNKNOWN',
            message: 'The answer to this adjustment was lost and the result could not be confirmed. '
                + 'It may or may not have been applied. Do NOT submit it again yet — close this dialog, '
                + 'refresh Factory Inventory and check the current Available and the Movement Log first.' };
    });
}

function confirmFactoryInventoryAdjustment() {
    // R1 §20: the double-submit guard now also refuses a click after the adjustment has committed, so a
    // second Confirm cannot ride in behind a success.
    if (_factoryAdjustSubmitting || _factoryAdjustCommitted) return;
    var rec = _factoryAdjustSelected;
    var nv = _factoryAdjustNewValue();
    var noteEl = document.getElementById('factory-adjust-note');
    var note = noteEl ? String(noteEl.value).trim() : '';
    var refEl = document.getElementById('factory-adjust-reference');
    var reference = refEl ? String(refEl.value).trim() : '';
    var resultEl = document.getElementById('factory-adjust-result');
    var show = function(html, isErr) {
        if (!resultEl) return;
        resultEl.hidden = false;
        resultEl.innerHTML = isErr ? ('<div style="color:#dc2626;font-weight:600;">Error: ' + _fmvEscapeHtml(html) + '</div>') : html;
    };

    if (!rec) { show('Please select a stock record.', true); return; }
    if (nv.empty) { show('New Available is required.', true); return; }
    if (nv.invalid) { show('New Available must be a whole number ≥ 0.', true); return; }
    if (nv.value === Number(rec.availableStock || 0)) { show('New Available equals Current Available; nothing to adjust.', true); return; }
    if (!note) { show('Reason / Note is required.', true); return; }
    if (!(window.KM && window.KM.DB && window.KM.DB.adjustFactoryInventory)) { show('Adjustment API is not available.', true); return; }

    _factoryAdjustSubmitting = true;
    var btn = document.getElementById('factory-adjust-confirm-btn');
    if (btn) { btn.disabled = true; btn.textContent = 'Applying…'; }
    // The verification context, captured BEFORE the request so a lost answer can still be settled: the
    // canonical record identity, the balance we are leaving, and the absolute target we are asking for.
    var ctx = { warehouseId: String(rec.warehouseId || ''), sku: String(rec.sku || ''),
        before: Number(rec.availableStock || 0), target: nv.value };

    // Returned so the settlement is awaitable. The inline onclick ignores it; a caller that needs to
    // know when the outcome is settled - a test, or any later sequencing - cannot work without it.
    return window.KM.DB.adjustFactoryInventory({
        warehouse_id: rec.warehouseId,
        sku: rec.sku,
        new_available: nv.value,
        note: note,
        reference_id: reference,
        created_by: 'operation-system'          // Phase 1 runtime identity; not user-entered
    }).then(function (result) {
        return _factoryAdjustSettle(result, ctx);
    }, function (err) {
        // A THROW is not a verdict either. _kmCanonicalWrite_ throws only when the shared transport is
        // absent, which means nothing was dispatched; anything else reaching here is settled by the row.
        if (err && err.__kmNotSent) return { outcome: 'CONFIRMED_NOT_STARTED', message: err.message };
        return _factoryAdjustSettle({ success: false, error: (err && err.message) || 'Adjustment request failed.',
            transport: { code: 'CLIENT_EXCEPTION' } }, ctx);
    }).then(function (settled) {
        _factoryAdjustSubmitting = false;
        if (settled.outcome !== 'CONFIRMED_COMMITTED') {
            // Modal stays OPEN and Confirm comes back, because every one of these is a state the operator
            // can still act on. OUTCOME_UNKNOWN says so without claiming the write did or did not land,
            // and nothing here resends anything.
            if (btn) { btn.disabled = false; btn.textContent = 'Confirm Adjustment'; }
            show(settled.message || 'Adjustment failed.', true);
            _factoryAdjustUpdateValidity();
            return;
        }
        _factoryAdjustCommitted = true;                 // one-way; only reopening clears it
        var d = settled.data || {};
        var lines = ['<div style="color:#16a34a;font-weight:600;margin-bottom:4px;">Adjustment applied.</div>'];
        if (d.movement_id) lines.push('<div>Movement: ' + _fmvEscapeHtml(d.movement_id) + '</div>');
        if (d.reference_id) lines.push('<div>Reference: ' + _fmvEscapeHtml(d.reference_id) + '</div>');
        if (d.before_available !== undefined && d.after_available !== undefined) {
            lines.push('<div>Available: ' + _fmvEscapeHtml(String(d.before_available)) + ' &rarr; '
                + _fmvEscapeHtml(String(d.after_available)) + ' (' + _fmvSignedQty(d.quantity) + ')</div>');
        } else {
            lines.push('<div>Available: ' + _fmvEscapeHtml(String(ctx.before)) + ' &rarr; '
                + _fmvEscapeHtml(String(ctx.target)) + ' (' + _fmvSignedQty(ctx.target - ctx.before) + ')</div>');
        }
        if (settled.recovered) {
            // The receipt was lost, so no movement id is shown. Inventing one would be worse than
            // admitting the delivery failed, and the Movement Log is where the real row can be seen.
            lines.push('<div style="margin-top:4px;">The reply was lost in transit, so this was confirmed by '
                + 'reading the record back. See the Movement Log for the recorded entry.</div>');
        }
        show(lines.join(''), false);
        // §8: Confirm LEAVES, Done arrives. The submit handler is no longer reachable from this dialog.
        if (btn) btn.hidden = true;
        var doneBtn = document.getElementById('factory-adjust-done-btn'); if (doneBtn) doneBtn.hidden = false;
        var cancelBtn = document.getElementById('factory-adjust-cancel-btn'); if (cancelBtn) cancelBtn.hidden = true;
        // The form is settled; freeze its inputs so nothing can be edited into a committed adjustment.
        ['factory-adjust-factory', 'factory-adjust-record', 'factory-adjust-new', 'factory-adjust-note', 'factory-adjust-reference']
            .forEach(function (id) { var el = document.getElementById(id); if (el) el.disabled = true; });
        // F1-7J-A3: the writer re-GET the broad cache; canonical mode re-reads the SCOPED tables before re-render (keeps
        // filters); refresh the movement log if its tab is visible so the new row shows immediately.
        var root = document.querySelector('#factory-stock-section');
        _fsAfterWrite(function () {
            renderFactoryStockTable(root);
            var movPanel = root && root.querySelector('[data-fs-panel="movement"]');
            var movVisible = movPanel && movPanel.style.display !== 'none';
            if (movVisible) { _factoryMovementSearched = true; renderFactoryMovementTable(root); }
        });
    });
}

window.openFactoryInventoryAdjustModal = openFactoryInventoryAdjustModal;
window.closeFactoryInventoryAdjustModal = closeFactoryInventoryAdjustModal;
window.onFactoryAdjustFactoryChange = onFactoryAdjustFactoryChange;
window.onFactoryAdjustRecordChange = onFactoryAdjustRecordChange;
window.onFactoryAdjustQtyInput = onFactoryAdjustQtyInput;
window.confirmFactoryInventoryAdjustment = confirmFactoryInventoryAdjustment;

// ============================================================
// F0-HOTFIX-FI1 — Factory Inventory Initial Stock Import (SET_CURRENT_STOCK). READ-then-write via the
// two-phase factoryInventory.import.validate / .commit actions. Identity = warehouse_id + sku. Reuses the
// generic ExcelJS template builder (KM.templateExport) for the .xlsx template and accepts .xlsx or .csv on
// upload (browser parse). NO supplier, NO marketplace, NO site_sku. The importer SETS current stock (never
// ADD), never writes reserved, never touches orders/shipments/forecast/recommendation. One request per phase;
// double-click sends ONE commit; the committed ACK is decoupled from a TARGETED readback (never a whole-DB
// reload). All authoritative validation is server-side; client checks are advisory only.
// __FIIPAGE_START__ (test extraction marker — do not remove)
var _FII_TEMPLATE_HEADERS = ['warehouse_id', 'warehouse_code', 'sku', 'current_stock_qty', 'effective_date', 'note'];
var _FII_REQUIRED_HEADERS = ['warehouse_id', 'sku', 'current_stock_qty'];
var _FII_MAX_ROWS = 5000;
var _FII_MAX_BYTES = 5 * 1024 * 1024;   // 5 MB
var _fiiRows = null;         // parsed rows (client)
var _fiiValidated = null;    // last server validate response.data
var _fiiBatchId = null;      // stable import batch id (generated at validate; REUSED on commit + retry — idempotency)
var _fiiSubmitting = false;  // commit double-submit guard (one commit per click)
var _fiiCompleted = false;   // F1-7N: after a successful commit the primary button becomes "Done" (closes; never re-imports)
var _fiiKeyBound = false;
// F1-7N-UX-INVENTORY-IMPORT-WAREHOUSE-SCOPE-GUARDS-R1 — the user MUST explicitly select a factory before import.
var _fiiFactory = { warehouseId: '', warehouseCode: '' };

function _fiiEl(id) { return document.getElementById(id); }
// PURE: eligible factory picker set — active canonical factories only (is_factory_warehouse + warehouse_type=FACTORY);
// never inferred from country/name. Mirrors the server factoryImportScopeCheck_ authority.
function _fiiEligibleFactories() {
  return (_fsGet('warehouses') || []).filter(function (w) {
    if (!w || !w.warehouseId) return false;
    if (w.isActive === false) return false;
    if (w.isFactoryWarehouse !== true) return false;
    var t = String(w.warehouseType || '').trim().toUpperCase();
    if (t && t !== 'FACTORY') return false;   // canonical FACTORY type when present
    return true;
  });
}
// PURE advisory row scope check (server is authority): factory selected + every row matches selected warehouse_id
// (and warehouse_code when both supplied). Returns { ok } or { ok:false, error }.
function _fiiFactoryScopeCheck(rows, scope) {
  scope = scope || {};
  var selWh = String(scope.warehouse_id || '').trim();
  if (!selWh) return { ok: false, error: 'Select a factory before importing.' };
  var selCode = String(scope.warehouse_code || '').trim();
  for (var i = 0; i < (rows || []).length; i++) {
    var row = rows[i] || {};
    var rn = (typeof row.__row === 'number') ? row.__row : (i + 1);
    var rwh = String(row.warehouse_id || '').trim();
    if (rwh && rwh !== selWh) return { ok: false, error: 'Row ' + rn + ' warehouse_id "' + rwh + '" does not match the selected factory "' + selWh + '". One import file = one factory.' };
    var rcode = String(row.warehouse_code || '').trim();
    if (rcode && selCode && rcode.toLowerCase() !== selCode.toLowerCase()) return { ok: false, error: 'Row ' + rn + ' warehouse_code "' + rcode + '" does not match the selected factory code "' + selCode + '".' };
  }
  return { ok: true };
}
function _fiiPopulateFactories() {
  var sel = _fiiEl('factory-import-factory'); if (!sel) return;
  var facs = _fiiEligibleFactories();
  sel.innerHTML = '<option value="">' + (facs.length ? 'Select factory…' : 'No active factories') + '</option>' +
    facs.map(function (w) {
      var name = w.warehouseName || w.warehouseCode || w.warehouseId;
      return '<option value="' + _fiiEsc(w.warehouseId) + '" data-code="' + _fiiEsc(w.warehouseCode || '') + '">' + _fiiEsc(name) + (w.warehouseCode ? ' (' + _fiiEsc(w.warehouseCode) + ')' : '') + ' — ' + _fiiEsc(w.warehouseId) + '</option>';
    }).join('');
  sel.value = _fiiFactory.warehouseId || '';
}
function _fiiOnFactoryChosen() {
  var sel = _fiiEl('factory-import-factory');
  var opt = sel && sel.selectedOptions && sel.selectedOptions[0];
  _fiiFactory = { warehouseId: sel ? String(sel.value || '').trim() : '', warehouseCode: opt ? String(opt.getAttribute('data-code') || '').trim() : '' };
  var fileEl = _fiiEl('factory-import-file'); if (fileEl) { fileEl.value = ''; fileEl.disabled = !_fiiFactory.warehouseId; }
  _fiiRows = null; _fiiValidated = null;
  _fiiHide('factory-import-summary'); _fiiHide('factory-import-preview-wrap'); _fiiHide('factory-import-result');
  var cb = _fiiEl('factory-import-confirm-btn'); if (cb) cb.disabled = true;
  var ro = _fiiEl('factory-import-scope-readout');
  if (ro) {
    if (_fiiFactory.warehouseId) { ro.style.display = 'block'; ro.innerHTML = 'Import scope — Factory: <strong>' + _fiiEsc(_fiiFactory.warehouseId) + (_fiiFactory.warehouseCode ? ' / ' + _fiiEsc(_fiiFactory.warehouseCode) : '') + '</strong>. One file = one factory.'; }
    else { ro.style.display = 'none'; ro.innerHTML = ''; }
  }
  _fiiSetText('factory-import-parsestat', '');
}
function _fiiSetText(id, t) { var e = _fiiEl(id); if (e) e.textContent = t; }
function _fiiShow(id) { var e = _fiiEl(id); if (e) e.hidden = false; }
function _fiiHide(id) { var e = _fiiEl(id); if (e) e.hidden = true; }
function _fiiEsc(v) { return (typeof _fmvEscapeHtml === 'function') ? _fmvEscapeHtml(v == null ? '' : v) : String(v == null ? '' : v); }
function _fiiParseError(msg) {
  _fiiRows = null; _fiiValidated = null;
  _fiiSetText('factory-import-parsestat', '');
  _fiiHide('factory-import-summary'); _fiiHide('factory-import-preview-wrap');
  var r = _fiiEl('factory-import-result'); if (r) { r.hidden = false; r.innerHTML = '<div class="fii-error">' + _fiiEsc(msg) + '</div>'; }
  var cb = _fiiEl('factory-import-confirm-btn'); if (cb) cb.disabled = true;
}

function openFactoryImportModal() {
  if (!_fiiImportUi_().reset()) return;
  var overlay = _fiiEl('factory-import-overlay'), modal = _fiiEl('factory-import-modal');
  if (!modal || !overlay) return;
  _fiiRows = null; _fiiValidated = null; _fiiBatchId = null; _fiiSubmitting = false; _fiiCompleted = false;
  _fiiFactory = { warehouseId: '', warehouseCode: '' };
  _fiiPopulateFactories();
  var roEl = _fiiEl('factory-import-scope-readout'); if (roEl) { roEl.style.display = 'none'; roEl.innerHTML = ''; }
  var fileEl = _fiiEl('factory-import-file'); if (fileEl) { fileEl.value = ''; fileEl.disabled = true; }   // enabled only after a factory is chosen
  _fiiSetText('factory-import-parsestat', '');
  _fiiHide('factory-import-summary'); _fiiHide('factory-import-preview-wrap'); _fiiHide('factory-import-result');
  var cb = _fiiEl('factory-import-confirm-btn'); if (cb) { cb.disabled = true; cb.textContent = 'Import'; }
  overlay.classList.add('is-open'); modal.classList.add('is-open');
  if (!_fiiKeyBound) {
    document.addEventListener('keydown', function (e) { var m = _fiiEl('factory-import-modal'); if (e.key === 'Escape' && m && m.classList.contains('is-open')) closeFactoryImportModal(); });
    _fiiKeyBound = true;
  }
}
function closeFactoryImportModal() { if (_fiiImportUi_().active()) return; var o = _fiiEl('factory-import-overlay'), m = _fiiEl('factory-import-modal'); if (o) o.classList.remove('is-open'); if (m) m.classList.remove('is-open'); }

function _fiiSanitizeFilePart_(s) { return String(s || '').trim().replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'NA'; }
// F1-7N-UX-FACTORY-IMPORT-TEMPLATE-SCOPE-AND-DONE-FIX-R1 — the template is SCOPED to the CURRENTLY selected factory
// (mirrors the Overseas scoped template): warehouse_id dropdown = the selected id only, example row prefilled with the
// selected factory. Regenerated fresh from _fiiFactory on every click (no Blob cache), so switching factories without a
// reload always yields the selected factory's template. If no factory is selected, do NOT emit an unscoped/default
// template — use the existing notice convention. Column contract + SET_CURRENT_STOCK semantics are unchanged.
function downloadFactoryImportTemplate() {
  if (!(window.KM && window.KM.templateExport && window.KM.templateExport.buildAndDownload)) { alert('Template engine (ExcelJS) not available.'); return; }
  if (!_fiiFactory.warehouseId) { alert('Select a factory first.'); return; }
  var selId = _fiiFactory.warehouseId, selCode = _fiiFactory.warehouseCode || '';
  var skus = (_fsGet('skuDetails') || []).map(function (s) { return s.sku; }).filter(Boolean);
  var columns = [
    { key: 'warehouse_id', header: 'warehouse_id', kind: 'business', width: 22, comment: 'REQUIRED. Prefilled with the selected factory (' + selId + '). Do NOT change — one file = one factory; the server rejects any other warehouse_id.', dropdown: [selId] },
    { key: 'warehouse_code', header: 'warehouse_code', kind: 'business', width: 18, comment: 'Optional human-readable check — must be the selected factory code' + (selCode ? ' (' + selCode + ')' : '') + '. Conflicting with warehouse_id rejects the row (WAREHOUSE_ID_CODE_MISMATCH).' },
    { key: 'sku', header: 'sku', kind: 'business', width: 22, comment: 'REQUIRED. SKU Details SKU or an explicitly registered Regional Details site_sku. Stock remains independent.' },
    { key: 'current_stock_qty', header: 'current_stock_qty', kind: 'business', width: 18, comment: 'REQUIRED non-negative whole number. 0 valid; BLANK = missing (not 0); negatives/decimals rejected. SETS current stock.' },
    { key: 'effective_date', header: 'effective_date', kind: 'business', width: 15, comment: 'Optional ISO date YYYY-MM-DD (audit only). Blank → server write date.' },
    { key: 'note', header: 'note', kind: 'business', width: 30, comment: 'Optional note (max 500 chars).' }
  ];
  var spec = {
    filename: 'Factory_Inventory_' + _fiiSanitizeFilePart_(selId) + '_Import_Template.xlsx',
    extendInputColumns: true,
    sheetName: 'Factory Inventory Import',
    instructionRow: 'This import updates ONE factory only — Factory: ' + selId + (selCode ? ' / ' + selCode : '') + '. warehouse_id is prefilled; do not mix factories. SET_CURRENT_STOCK — imported current_stock_qty BECOMES the factory current stock for warehouse_id + sku (it does NOT add). Reserved / in-production / pending shipout / orders / shipments are never changed. The server rejects any other / non-factory / inactive warehouse.',
    masterTemplate: true,
    columns: columns,
    exampleRow: { warehouse_id: selId, warehouse_code: selCode, sku: (skus[0] || 'CO1100-R'), current_stock_qty: 0, effective_date: '', note: 'initial import' },
    system: { template_id: 'factory_inventory_import', template_name: 'Factory Inventory Import', template_version: '2', module: 'factory_inventory', export_mode: 'import', source_system: 'operation-system', scope_warehouse_id: selId }
  };
  window.KM.templateExport.buildAndDownload(spec).catch(function (err) { alert('Template download failed: ' + (err && err.message ? err.message : err)); });
}

// ---- Parsing (browser; .xlsx via ExcelJS, .csv hand-parsed). Reads cell VALUES only. ----
function _fiiSplitCsvLine(line) {
  var out = [], cur = '', q = false;
  for (var i = 0; i < line.length; i++) {
    var c = line[i];
    if (q) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else { q = false; } } else { cur += c; } }
    else { if (c === '"') { q = true; } else if (c === ',') { out.push(cur); cur = ''; } else { cur += c; } }
  }
  out.push(cur);
  return out;
}
function _fiiAssertHeaders(headers) {
  var seen = {};
  headers.forEach(function (h) {
    if (String(h).trim() === '') throw new Error('Blank column header in the file.');
    if (seen[h]) throw new Error('Duplicate column header: ' + h);
    seen[h] = 1;
  });
  for (var i = 0; i < _FII_REQUIRED_HEADERS.length; i++) {
    if (headers.indexOf(_FII_REQUIRED_HEADERS[i]) < 0) throw new Error('Missing required column: ' + _FII_REQUIRED_HEADERS[i]);
  }
}
function _fiiCsvToRows(text) {
  var raw = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  while (raw.length && raw[raw.length - 1] === '') raw.pop();
  if (!raw.length) throw new Error('Empty file.');
  var headers = _fiiSplitCsvLine(raw[0]).map(function (h) { return String(h).trim().toLowerCase(); });
  _fiiAssertHeaders(headers);
  var rows = [];
  for (var i = 1; i < raw.length; i++) {
    if (raw[i] === '') continue;
    var cells = _fiiSplitCsvLine(raw[i]);
    var obj = { __row: i + 1 };
    headers.forEach(function (h, ci) { obj[h] = cells[ci] != null ? String(cells[ci]).trim() : ''; });
    if (String(obj.row_type || '').trim().toLowerCase() === 'example') continue;
    rows.push(obj);
    if (rows.length > _FII_MAX_ROWS) throw new Error('Too many rows (max ' + _FII_MAX_ROWS + ').');
  }
  return rows;
}
function _fiiParseCsv(file) {
  return new Promise(function (resolve, reject) {
    var reader = new FileReader();
    reader.onerror = function () { reject(new Error('Could not read the file.')); };
    reader.onload = function () { try { resolve(_fiiCsvToRows(String(reader.result || ''))); } catch (e) { reject(e); } };
    reader.readAsText(file);
  });
}
function _fiiCellText(cell) {
  var v = cell ? cell.value : null;
  if (v == null) return '';
  if (typeof v === 'object') {
    if (v.result != null) return String(v.result);         // formula → computed result (never the formula text)
    if (v.text != null) return String(v.text);
    if (Array.isArray(v.richText)) return v.richText.map(function (t) { return t.text; }).join('');
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    return '';
  }
  return String(v);
}
function _fiiXlsxRowValues(row) {
  var out = [];
  var n = row && row.cellCount ? row.cellCount : (row && row.actualCellCount ? row.actualCellCount : 0);
  var last = Math.max(n, (row && row._cells ? row._cells.length : 0), 32);
  for (var c = 1; c <= last; c++) out.push(_fiiCellText(row.getCell(c)).trim());
  return out;
}
function _fiiParseXlsx(file) {   // A final4 Cut B: the Factory read waits for the SAME awaitable XLSX readiness as the PO/Factory and Shipment downloads
  var te4_ = window.KM && window.KM.templateExport, rd4_ = (te4_ && typeof te4_.ready === 'function') ? te4_.ready() : Promise.resolve();
  return rd4_.then(function () { return _fiiParseXlsxNow_(file); }, function () { return Promise.reject(new Error('暫時無法讀取檔案，請重新整理後再試。資料未變更。')); });
}
function _fiiParseXlsxNow_(file) {
  return new Promise(function (resolve, reject) {
    if (!(window.ExcelJS && window.ExcelJS.Workbook)) { reject(new Error('暫時無法讀取檔案，請重新整理後再試。資料未變更。')); return; }
    var reader = new FileReader();
    reader.onerror = function () { reject(new Error('Could not read the file.')); };
    reader.onload = function () {
      var wb = new window.ExcelJS.Workbook();
      wb.xlsx.load(reader.result).then(function () {
        var ws = null;
        wb.eachSheet(function (sheet) { if (!ws && String(sheet.name) !== '_SYSTEM') ws = sheet; });
        if (!ws) { reject(new Error('No worksheet found.')); return; }
        var headerRowIdx = -1, headers = [];
        for (var r = 1; r <= Math.min(ws.rowCount, 12); r++) {
          var lc = _fiiXlsxRowValues(ws.getRow(r)).map(function (v) { return String(v).trim().toLowerCase(); });
          if (lc.indexOf('warehouse_id') >= 0 && lc.indexOf('sku') >= 0) { headerRowIdx = r; headers = lc; break; }
        }
        if (headerRowIdx < 0) { reject(new Error('Header row (warehouse_id, sku, current_stock_qty) not found.')); return; }
        // trim trailing blank header cells
        while (headers.length && headers[headers.length - 1] === '') headers.pop();
        try { _fiiAssertHeaders(headers); } catch (e) { reject(e); return; }
        var rows = [];
        for (var rr = headerRowIdx + 1; rr <= ws.rowCount; rr++) {
          var cells = _fiiXlsxRowValues(ws.getRow(rr));
          if (!cells.length || cells.every(function (c) { return String(c).trim() === ''; })) continue;
          var obj = { __row: rr };
          headers.forEach(function (h, ci) { obj[h] = cells[ci] != null ? String(cells[ci]).trim() : ''; });
          if (String(obj.row_type || '').trim().toLowerCase() === 'example') continue;
          rows.push(obj);
          if (rows.length > _FII_MAX_ROWS) { reject(new Error('Too many rows (max ' + _FII_MAX_ROWS + ').')); return; }
        }
        resolve(rows);
      }).catch(function (e) { reject(new Error('Could not parse the workbook: ' + (e && e.message ? e.message : e))); });
    };
    reader.readAsArrayBuffer(file);
  });
}

function _fiiOnFileChosen() {
  var fileEl = _fiiEl('factory-import-file');
  var file = fileEl && fileEl.files && fileEl.files[0];
  _fiiValidated = null; _fiiRows = null;
  _fiiHide('factory-import-summary'); _fiiHide('factory-import-preview-wrap'); _fiiHide('factory-import-result');
  var cb = _fiiEl('factory-import-confirm-btn'); if (cb) cb.disabled = true;
  if (!file) { _fiiSetText('factory-import-parsestat', ''); return; }
  if (file.size > _FII_MAX_BYTES) { _fiiParseError('File too large (max 5 MB).'); return; }
  var name = String(file.name || '').toLowerCase();
  var isXlsx = /\.xlsx$/.test(name), isCsv = /\.csv$/.test(name);
  if (!isXlsx && !isCsv) { _fiiParseError('Unsupported file type. Use .xlsx or .csv.'); return; }
  _fiiSetText('factory-import-parsestat', 'Parsing…');
  (isXlsx ? _fiiParseXlsx(file) : _fiiParseCsv(file))
    .then(function (rows) { _fiiRows = rows; return _fiiValidate(); })
    .catch(function (err) { _fiiParseError(err && err.message ? err.message : String(err)); });
}

// Advisory-only client duplicate check (server is authoritative). Returns {identical, conflict} counts.
function _fiiClientDupScan(rows) {
  var seen = {}, identical = 0, conflict = 0;
  (rows || []).forEach(function (r) {
    var wh = String(r.warehouse_id || '').trim(), sku = String(r.sku || '').trim(), q = String(r.current_stock_qty == null ? '' : r.current_stock_qty).trim();
    if (!wh || !sku) return;
    var k = wh + '||' + sku;
    if (!seen.hasOwnProperty(k)) seen[k] = q;
    else if (seen[k] === q) identical++; else conflict++;
  });
  return { identical: identical, conflict: conflict };
}
function _fiiMakeBatchId() {
  var d = new Date();
  var ymd = '' + d.getFullYear() + ('0' + (d.getMonth() + 1)).slice(-2) + ('0' + d.getDate()).slice(-2);
  var suffix = (Math.abs((Date.now() % 0xffffffff)).toString(16) + '00000000').slice(0, 8).toUpperCase();
  return 'FII-' + ymd + '-' + suffix;
}
function _fiiValidate() {
  var rows = _fiiRows || [];
  if (!rows.length) { _fiiParseError('No data rows found in the file.'); return Promise.resolve(); }
  // F1-7N advisory scope pre-check (server re-validates authoritatively): factory selected + one-factory-per-file.
  var _scope = { warehouse_id: _fiiFactory.warehouseId, warehouse_code: _fiiFactory.warehouseCode };
  var _sc = _fiiFactoryScopeCheck(rows, _scope);
  if (!_sc.ok) { _fiiParseError(_sc.error); return Promise.resolve(); }
  _fiiSetText('factory-import-parsestat', 'Validating ' + rows.length + ' row(s)…');
  _fiiBatchId = _fiiMakeBatchId();
  if (!(window.KM && window.KM.DB && window.KM.DB.factoryInventoryImportValidate)) { _fiiParseError('Import API not available.'); return Promise.resolve(); }
  return Promise.resolve(window.KM.DB.factoryInventoryImportValidate({ rows: rows, importBatchId: _fiiBatchId, created_by: 'operation-system', scope: _scope }))
    .then(function (resp) {
      if (!resp || resp.success === false) { _fiiParseError((resp && resp.error) || 'Validation failed.'); return; }
      _fiiValidated = resp.data || null;
      if (_fiiValidated && _fiiValidated.importBatchId) _fiiBatchId = _fiiValidated.importBatchId;
      _fiiRenderPreview(_fiiValidated);
    })
    .catch(function (err) { _fiiParseError(err && err.message ? err.message : String(err)); });
}

function _fiiRenderPreview(data) {
  data = data || {}; var s = data.summary || {};
  _fiiSetText('factory-import-parsestat', '');
  var sumEl = _fiiEl('factory-import-summary');
  if (sumEl) {
    sumEl.hidden = false;
    var affWh = {}, affSku = {}; (data.previewRows || []).forEach(function (p) { if (p.warehouse_id) affWh[p.warehouse_id] = 1; if (p.sku) affSku[p.sku] = 1; });
    sumEl.innerHTML =
      '<div class="fii-mode">Mode: <strong>SET_CURRENT_STOCK</strong> · Batch <code>' + _fiiEsc(data.importBatchId || '') + '</code></div>' +
      '<div class="fii-counts">Total ' + (s.totalRows || 0) + ' · Valid ' + (s.validRows || 0) + ' · Invalid <strong class="' + ((s.invalidRows || 0) > 0 ? 'fii-bad' : '') + '">' + (s.invalidRows || 0) + '</strong>' +
      ' · Create ' + (s.createRows || 0) + ' · Update ' + (s.updateRows || 0) + ' · Unchanged ' + (s.unchangedRows || 0) + ' · Duplicate ' + (s.duplicateRows || 0) +
      ' · Factories ' + Object.keys(affWh).length + ' · SKUs ' + Object.keys(affSku).length + '</div>';
  }
  var wrap = _fiiEl('factory-import-preview-wrap'), body = _fiiEl('factory-import-preview-body');
  if (wrap && body) {
    wrap.hidden = false;
    body.innerHTML = (data.previewRows || []).map(function (p) {
      var cls = 'fii-st-' + String(p.status || '').toLowerCase();
      var diff = (p.difference == null) ? '—' : (p.difference > 0 ? '+' + p.difference : String(p.difference));
      return '<tr class="' + cls + '">' +
        '<td>' + _fiiEsc(String(p.row)) + '</td>' +
        '<td>' + _fiiEsc(p.warehouse_id) + '</td>' +
        '<td>' + _fiiEsc(p.sku) + '</td>' +
        '<td class="fii-num">' + (p.existingCurrentStock == null ? '—' : _fiiEsc(String(p.existingCurrentStock))) + '</td>' +
        '<td class="fii-num">' + (p.importedCurrentStock == null ? '—' : _fiiEsc(String(p.importedCurrentStock))) + '</td>' +
        '<td class="fii-num">' + _fiiEsc(diff) + '</td>' +
        '<td>' + _fiiEsc(p.status) + '</td>' +
        '<td>' + (p.issue ? '<code>' + _fiiEsc(p.issue) + '</code>' : '') + '</td>' +
        '<td>' + _fiiEsc(p.note) + '</td>' +
        '</tr>';
    }).join('');
  }
  // ATOMIC gate: any blocking (invalid) row disables Confirm; nothing-to-write also disables it.
  var canImport = (s.invalidRows || 0) === 0 && ((s.createRows || 0) + (s.updateRows || 0)) > 0;
  var cb = _fiiEl('factory-import-confirm-btn');
  if (cb) { cb.disabled = !canImport; cb.textContent = 'Import'; }
  var note = _fiiEl('factory-import-blocknote');
  if (note) note.textContent = (s.invalidRows || 0) > 0 ? ('Import blocked — ' + s.invalidRows + ' invalid row(s). Fix the file and re-upload. Nothing will be written.') :
    (((s.createRows || 0) + (s.updateRows || 0)) === 0 ? 'Nothing to import (all rows unchanged).' : 'This import will SET Factory Current Stock to the imported quantities. It will NOT add. It will NOT change reserved / in-production / pending shipout / orders / shipments.');
}

// F1-7N: the primary button is relabeled "Done" after a successful commit; clicking it then closes (never re-imports).
function _fiiDone() {
  _fiiCompleted = false; _fiiSubmitting = false;
  _fiiRows = null; _fiiValidated = null; _fiiBatchId = null;
  _fiiHide('factory-import-result'); _fiiHide('factory-import-summary'); _fiiHide('factory-import-preview-wrap');
  closeFactoryImportModal();                                      // clears the overlay + modal is-open state (no invisible backdrop)
}
function _fiiImportUi_() {
    if (!(window.KM && window.KM.importFeedback)) throw new Error('Import feedback is not loaded. Reload this page.');
    return window.KM.importFeedback.controller('factory-legacy', {"roots":["factory-import-modal"],"buttons":"#factory-import-confirm-btn"});
}

function confirmFactoryImport() {
  var ui = _fiiImportUi_();
  if (ui.blocked()) return;
  if (_fiiCompleted) { _fiiDone(); return; }                     // the button is now "Done" → close, do NOT re-import
  if (_fiiSubmitting) return;                                     // double-click → ONE commit
  if (!_fiiValidated || !_fiiBatchId) return;
  if ((_fiiValidated.summary && _fiiValidated.summary.invalidRows) > 0) return;   // never commit a blocking batch
  if (!ui.begin()) return;
  _fiiSubmitting = true;
  var btn = _fiiEl('factory-import-confirm-btn'); if (btn) { btn.disabled = true; btn.textContent = 'Importing…'; }
  ui.writing();
  Promise.resolve().then(function () { return window.KM.DB.factoryInventoryImportCommit({ rows: _fiiRows, importBatchId: _fiiBatchId, created_by: 'operation-system', scope: { warehouse_id: _fiiFactory.warehouseId, warehouse_code: _fiiFactory.warehouseCode } }); })
    .then(function (resp) {
      ui.finish(resp);
      if (!resp || resp.success === false) {
        _fiiSubmitting = false; if (btn && !ui.blocked() && !ui.done()) { btn.disabled = false; btn.textContent = 'Import'; }
        _fiiRenderResult(resp, true); return;
      }
      _fiiRenderResult(resp, false);
      // F1-7N: commit succeeded — the primary button becomes an enabled "Done" that CLOSES (via _fiiCompleted branch).
      _fiiCompleted = true; _fiiSubmitting = false;
      if (btn) { btn.textContent = 'Done'; btn.disabled = false; }
      return _fiiRefreshAfterCommit();                            // decoupled targeted readback (never whole-DB reload) — runs exactly once here
    })
    .catch(function (err) {
      ui.fail(err);
      // Commit ACK unknown (transport error) — reassure, do NOT resend automatically.
      _fiiSubmitting = false; if (btn && !ui.blocked() && !ui.done()) { btn.disabled = false; btn.textContent = 'Import'; }
      _fiiRenderResult({ error: (err && err.message) ? err.message : String(err) }, true);
    });
}
function _fiiRenderResult(resp, isErr) {
  var el = _fiiEl('factory-import-result'); if (!el) return;
  el.hidden = false;
  if (isErr) { el.innerHTML = '<div class="fii-error">Import failed: ' + _fiiEsc(resp && resp.error ? resp.error : 'unknown error') + '</div>'; return; }
  var d = (resp && resp.data) || {};
  el.innerHTML = '<div class="fii-ok">Import committed.</div>' +
    '<div>Batch <code>' + _fiiEsc(d.importBatchId || '') + '</code></div>' +
    '<div>Created ' + (d.createdRows || 0) + ' · Updated ' + (d.updatedRows || 0) + ' · Unchanged ' + (d.unchangedRows || 0) + ' · Movements ' + (d.movementRows || 0) + ' · Failed ' + (d.failedRows || 0) + '</div>';
}
function _fiiRefreshAfterCommit() {
  var root = document.querySelector('#factory-stock-section');
  // F1-7J-A3: canonical → scoped re-read (bounded); Legacy → the existing targeted broad re-GET (refreshFactoryStockTables).
  if (_fsScopedActive()) {
    return new Promise(function (resolve) {
      _fsAfterWrite(function () {
        if (typeof renderFactoryStockTable === 'function') renderFactoryStockTable(root);
        var mp = root && root.querySelector('[data-fs-panel="movement"]');
        if (mp && mp.style.display !== 'none' && typeof renderFactoryMovementTable === 'function') { _factoryMovementSearched = true; renderFactoryMovementTable(root); }
        resolve();
      });
    });
  }
  if (!(window.KM && window.KM.DB && window.KM.DB.refreshFactoryStockTables)) { if (typeof renderFactoryStockTable === 'function') renderFactoryStockTable(root); return; }
  return Promise.resolve(window.KM.DB.refreshFactoryStockTables())
    .then(function () {
      if (typeof renderFactoryStockTable === 'function') renderFactoryStockTable(root);
      var movPanel = root && root.querySelector('[data-fs-panel="movement"]');
      if (movPanel && movPanel.style.display !== 'none' && typeof renderFactoryMovementTable === 'function') { _factoryMovementSearched = true; renderFactoryMovementTable(root); }
    })
    .catch(function () {
      var res = _fiiEl('factory-import-result'); if (res) res.innerHTML += '<div class="fii-reconfirm">Import committed. Reconfirming Factory Inventory…</div>';
    });
}
// __FIIPAGE_END__ (test extraction marker — do not remove)

// R3-IMPORT (2026-10-29, local candidate) - Import Inventory opens the shared batch import (KM.importBatch, lazy-loaded) with the two
// Owner-decided modes. One file = one factory, chosen in the modal from the same eligible list the old modal used. After a commit
// the page re-reads factory_stock + movements through the same targeted readback (_fiiRefreshAfterCommit).
function _fiiOpenLegacyBatchImport() {
  var facs = _fiiEligibleFactories();
  function go() {
    window.KM.importBatch.open({
      domain: 'factory_inventory', title: 'Import Factory Inventory',
      modes: [
        { value: 'SET', label: 'Set current stock (overwrite)', help: 'Each listed factory + SKU gets the file quantity as its current stock; the movement records the difference. Not below reserved. SKUs not in the file are untouched.' },
        { value: 'ADD', label: 'Add to current stock (Add New)', help: 'The file quantity is added: 100 + 30 = 130, one +30 movement. Sending the same batch again stays 130. A new SKU starts from 0. The add column is never prefilled.' }
      ],
      scopeFields: [{ key: 'warehouse_id', label: 'Factory', required: true, options: facs.map(function (w) { return { value: w.warehouseId, label: (w.warehouseName || w.warehouseCode || w.warehouseId) + (w.warehouseCode ? ' (' + w.warehouseCode + ')' : '') }; }) }],
      scopeLabel: function (v) { return v && v.warehouse_id ? 'One file = one factory: ' + v.warehouse_id + '. The export holds ALL its stock rows, not the visible page.' : 'Choose the factory first.'; },
      actor: function () { return (window.KM && window.KM.currentUser && window.KM.currentUser.email) || ''; },
      onCommitted: function () { return _fiiRefreshAfterCommit(); }
    });
  }
  if (window.KM && window.KM.importBatch) return go();
  var L = window.KM && window.KM.scriptLoader;
  if (!L) { alert('The import module could not be loaded.'); return; }
  return L.load('assets/js/utils/import-batch.js?v=po200-shared-20261127-v2').then(function (ok) { if (ok && window.KM.importBatch) go(); else alert('The import module could not be loaded. Nothing was changed.'); });
}
function _fiiOpenBatchImport() {
  function go() { return window.KM.poFactoryImport.open({ onCommitted: _fiiAdoptCombinedReadback }); }
  if (window.KM && window.KM.poFactoryImport) return go();
  return window.KM.scriptLoader.load('assets/js/utils/po-factory-import.js?v=po200-20261127-v1').then(function (ok) {
    if (!ok || !window.KM.poFactoryImport) throw new Error('Import module unavailable');
    return go();
  }).catch(function (e) { alert(String(e.message || e)); });
}
function _fiiAdoptCombinedReadback() {
  // The shared importer has already read and verified both books. Adopt that
  // snapshot instead of re-rendering the page's older scoped model.
  if (_fsScopedActive()) {
    if (!_fsReadModel) throw new Error('Factory view not ready. Reload the page; do not import again.');
    ++_fsReadGen_;
    _fsReadModel = Object.assign({}, _fsReadModel, {
      factoryStock: window.KM.DB.getFactoryStock(),
      factoryStockMovements: window.KM.DB.getFactoryStockMovements()
    });
    _fsLoad = { status: 'READY', error: null, requests: _fsLoad.requests };
    if (window.KM.deferredRead) window.KM.deferredRead.invalidate(FS_MOVEMENTS);
  }
  initFactoryStockPage();
}
window._fiiOpenBatchImport = _fiiOpenBatchImport;
window.openFactoryImportModal = openFactoryImportModal;
window.closeFactoryImportModal = closeFactoryImportModal;
window.downloadFactoryImportTemplate = downloadFactoryImportTemplate;
window._fiiOnFileChosen = _fiiOnFileChosen;
window._fiiOnFactoryChosen = _fiiOnFactoryChosen;
window.confirmFactoryImport = confirmFactoryImport;
window._fiiDone = _fiiDone;

// ========================================
// Lifecycle 註冊
// ========================================
// Ensure the Factory Stock markup is present before initFactoryStockPage runs.
// Idempotent: if #factory-stock-section already exists, resolves immediately (no re-fetch, no
// duplicate). Loads the partial via KM.partialLoader; on any failure it warns and resolves (never throws).
function _ensureFactoryStockMarkup() {
    if (document.getElementById('factory-stock-section')) {
        return Promise.resolve(true);
    }
    if (window.KM && window.KM.partialLoader && window.KM.partialLoader.loadPartial) {
        return window.KM.partialLoader
            .loadPartial('factory-stock', 'assets/html/pages/factory-stock.html?v=warehouse-lifecycle-20261125-v1', '#factory-stock-mount')
            .then(function() {
                if (!document.getElementById('factory-stock-section')) {
                    console.warn('[FactoryStock] partial loaded but #factory-stock-section not found');
                }
                return true;
            })
            .catch(function(err) {
                console.warn('[FactoryStock] failed to load partial:', err);
                return false;
            });
    }
    console.warn('[FactoryStock] KM.partialLoader unavailable; markup not loaded.');
    return Promise.resolve(false);
}

if (window.KM && window.KM.lifecycle) {
    KM.lifecycle.register('factory-stock-section', {
        mount() {
            console.log('[FactoryStock] mount');
            // Markup is partial-loaded (Phase 3-2). Ensure it exists, then (re)apply the .active
            // class (showSection ran before the async injection on first open) and init.
            _ensureFactoryStockMarkup().then(function() {
                var sec = document.getElementById('factory-stock-section');
                if (sec) sec.classList.add('active');
                // S3-R1 §A — a FRESH ENTRY is the one automatic path allowed to re-arm a failed read. This is
                // what keeps F1-7N-FB-4E §D9's promise (recovery needs no browser reload) now that the failure
                // itself no longer re-arms: come back to the page and it tries once more. LOADING and READY are
                // untouched, so re-entry never duplicates a live flight or re-reads data already held.
                if (window._fsRearmOnEntry_) window._fsRearmOnEntry_();
                if (window.initFactoryStockPage) {
                    window.initFactoryStockPage();
                }
            });
        },
        unmount() {
            console.log('[FactoryStock] unmount');
            var root = document.querySelector('#factory-stock-section');
            if (root) {
                var scrollCol = root.querySelector('.scroll-col');
                if (scrollCol && scrollCol._syncHandler) {
                    scrollCol.removeEventListener('scroll', scrollCol._syncHandler);
                }
                if (root._clickHandler) {
                    document.removeEventListener('click', root._clickHandler);
                }
            }
        }
    });
}

// ============================================================================
// F1-7N-UX-WAREHOUSE-ACTIONS-MORE-OPTIONS-R1 — "More Options" dropdown (UI-only consolidation of Import Inventory +
// Inventory Adjustment). Mirrors the Site Inventory / SKU Details More Options idiom: page-scoped trigger + list,
// outside-click + Escape close, keyboard nav, guarded single global-listener binding. Each item calls the EXISTING
// handler verbatim — no second flow, no inventory/API/formula change, no write on open.
// ============================================================================
var _factoryActionsBound = false;
function _factoryActionsEls() {
    return {
        menu: document.getElementById('factoryActionsMenu'),
        trigger: document.getElementById('factoryActionsTrigger'),
        list: document.getElementById('factoryActionsList')
    };
}
function _factoryActionsItems() {
    var e = _factoryActionsEls();
    if (!e.list) return [];
    return Array.prototype.slice.call(e.list.querySelectorAll('.fs-actions-menu__item'))
        .filter(function (b) { return !b.disabled; });
}
function _factoryActionsOpen() {
    var e = _factoryActionsEls();
    if (!e.list || !e.trigger || !e.list.hidden) return;
    e.list.hidden = false;
    e.trigger.setAttribute('aria-expanded', 'true');
    if (e.menu) e.menu.classList.add('is-open');
    _factoryBindActionsMenuGlobal();
    var first = _factoryActionsItems()[0];
    if (first) first.focus();
}
function _factoryActionsClose(returnFocus) {
    var e = _factoryActionsEls();
    if (!e.list || e.list.hidden) return;
    e.list.hidden = true;
    if (e.trigger) e.trigger.setAttribute('aria-expanded', 'false');
    if (e.menu) e.menu.classList.remove('is-open');
    if (returnFocus && e.trigger) e.trigger.focus();
}
// Click trigger → toggle. stopPropagation so the just-fired click doesn't hit the outside-click closer.
function toggleFactoryActionsMenu(ev) {
    if (ev) { try { ev.stopPropagation(); } catch (_e) {} }
    var e = _factoryActionsEls();
    if (!e.list) return;
    if (e.list.hidden) _factoryActionsOpen(); else _factoryActionsClose(false);
}
// Run one action = reuse the EXISTING handler verbatim, then close the menu (one item → one handler call).
function runFactoryAction(kind) {
    _factoryActionsClose(false);
    if (kind === 'import') return _fiiOpenBatchImport();   // R3-IMPORT: the shared import (SET / ADD); the old one-mode modal stays in the code as the rollback path
    if (kind === 'adjust' && typeof openFactoryInventoryAdjustModal === 'function') return openFactoryInventoryAdjustModal();
    if (kind === 'twSettings' && typeof openTwFactorySettingsModal === 'function') return openTwFactorySettingsModal();
}
// Bind outside-click + keyboard ONCE (guarded — repeated open/close never stacks listeners). Acts only while open.
function _factoryBindActionsMenuGlobal() {
    if (_factoryActionsBound) return;
    document.addEventListener('click', function (ev) {
        var e = _factoryActionsEls();
        if (!e.list || e.list.hidden) return;
        if (ev.target && ev.target.closest && ev.target.closest('#factoryActionsMenu')) return; // inside
        _factoryActionsClose(false);
    });
    document.addEventListener('keydown', function (ev) {
        var e = _factoryActionsEls();
        if (!e.list || e.list.hidden) return;
        var items = _factoryActionsItems();
        if (!items.length) return;
        var idx = items.indexOf(document.activeElement);
        if (ev.key === 'Escape') { ev.preventDefault(); _factoryActionsClose(true); }
        else if (ev.key === 'ArrowDown') { ev.preventDefault(); (items[(idx + 1) % items.length] || items[0]).focus(); }
        else if (ev.key === 'ArrowUp') { ev.preventDefault(); (items[(idx - 1 + items.length) % items.length] || items[items.length - 1]).focus(); }
        else if (ev.key === 'Home') { ev.preventDefault(); items[0].focus(); }
        else if (ev.key === 'End') { ev.preventDefault(); items[items.length - 1].focus(); }
        else if (ev.key === 'Tab') { _factoryActionsClose(false); }
    });
    _factoryActionsBound = true;
}
window.toggleFactoryActionsMenu = toggleFactoryActionsMenu;
window.runFactoryAction = runFactoryAction;

// ============================================================================
// F1-7N-TW-FACTORY-OPERATIONAL-CONFIG-R1 — TW Factory Settings modal. Two Phase-1 TW operational-policy toggles
// (New SKU Participation, General Allocation) persisted in the KM_FACTORY_OPERATION_CONFIG Script-Property blob via
// factoryOperationConfig.get / .save. READ-only on open; SAVE changes operational policy ONLY (no inventory write,
// no Sheet tab, no row create/delete). Missing config → both OFF. No localStorage.
// ============================================================================
var _twSettingsSubmitting = false;
var _twSettingsKeyBound = false;
function _twSettingsEls() {
    return {
        overlay: document.getElementById('tw-factory-settings-overlay'),
        modal: document.getElementById('tw-factory-settings-modal'),
        newsku: document.getElementById('tw-setting-newsku'),
        genalloc: document.getElementById('tw-setting-genalloc'),
        result: document.getElementById('tw-factory-settings-result'),
        saveBtn: document.getElementById('tw-factory-settings-save-btn')
    };
}
function closeTwFactorySettingsModal() {
    var e = _twSettingsEls();
    if (e.overlay) e.overlay.classList.remove('is-open');
    if (e.modal) e.modal.classList.remove('is-open');
    _twSettingsSubmitting = false;
}
// Open + READ-BACK the current policy from the backend config (never localStorage). Absent config → both OFF.
function openTwFactorySettingsModal() {
    var e = _twSettingsEls();
    if (!e.overlay || !e.modal) return;
    if (e.result) { e.result.hidden = true; e.result.innerHTML = ''; }
    // fail-safe defaults shown immediately; the async read overwrites them with the persisted policy.
    if (e.newsku) e.newsku.checked = false;
    if (e.genalloc) e.genalloc.checked = false;
    if (e.saveBtn) { e.saveBtn.disabled = false; e.saveBtn.textContent = 'Save'; }
    _twSettingsSubmitting = false;
    e.overlay.classList.add('is-open');
    e.modal.classList.add('is-open');
    if (!_twSettingsKeyBound) {
        document.addEventListener('keydown', function (ev) {
            var els = _twSettingsEls();
            if (!els.modal || !els.modal.classList.contains('is-open')) return;
            if (ev.key === 'Escape') { ev.preventDefault(); closeTwFactorySettingsModal(); }
        });
        _twSettingsKeyBound = true;
    }
    if (window.KM && window.KM.DB && typeof window.KM.DB.getFactoryOperationConfig === 'function') {
        window.KM.DB.getFactoryOperationConfig().then(function (data) {
            var tw = (data && data.tw) || {};
            var els = _twSettingsEls();
            if (els.newsku) els.newsku.checked = tw.newSkuParticipationEnabled === true;
            if (els.genalloc) els.genalloc.checked = tw.generalAllocationEnabled === true;
        }).catch(function (err) {
            console.warn('[FactoryStock] TW settings read failed:', err);
        });
    }
}
// SAVE = operational policy ONLY. Sends the two booleans; no inventory payload, no row mutation.
function saveTwFactorySettings() {
    if (_twSettingsSubmitting) return;
    var e = _twSettingsEls();
    if (!e.modal) return;
    var payload = { tw: {
        newSkuParticipationEnabled: !!(e.newsku && e.newsku.checked),
        generalAllocationEnabled: !!(e.genalloc && e.genalloc.checked)
    } };
    if (!(window.KM && window.KM.DB && typeof window.KM.DB.saveFactoryOperationConfig === 'function')) {
        if (e.result) { e.result.hidden = false; e.result.textContent = 'API not configured — settings not saved.'; }
        return;
    }
    _twSettingsSubmitting = true;
    if (e.saveBtn) { e.saveBtn.disabled = true; e.saveBtn.textContent = 'Saving…'; }
    window.KM.DB.saveFactoryOperationConfig(payload).then(function () {
        closeTwFactorySettingsModal();
    }).catch(function (err) {
        _twSettingsSubmitting = false;
        if (e.saveBtn) { e.saveBtn.disabled = false; e.saveBtn.textContent = 'Save'; }
        if (e.result) { e.result.hidden = false; e.result.textContent = 'Save failed: ' + ((err && err.message) || err); }
    });
}
window.openTwFactorySettingsModal = openTwFactorySettingsModal;
window.closeTwFactorySettingsModal = closeTwFactorySettingsModal;
window.saveTwFactorySettings = saveTwFactorySettings;
