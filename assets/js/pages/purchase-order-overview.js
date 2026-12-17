// ========================================
// Purchase Order Workspace (Procurement Commitment / Execution) — Card architecture.
// Reads purchase_orders / purchase_order_lines / warehouses / sku_details via KM.DB.
// Factory tabs (All / CN侑鑫 / TW勝一) · Series / PO selectors · active lifecycle groups
// (Draft / In Production) · 25 cards per page · expandable 4-block card
// (SKU Summary / Production Timeline / Factory Notes / Factory Payment).
// order_status canonical (fallback legacy status). Cancelled hidden. Actions: Draft = Save /
// Send PO / Cancel · In Production = Update / Receive. Completed orders stay in Overview. Receive persists via
// KM.DB.receivePurchaseOrderLines; Save/Update via KM.DB.updatePurchaseOrderHeader. No faked success.
// See docs/planning/PURCHASE_ORDER_SPEC.md §3–§4B / REQUEST_ORDER_AND_PURCHASE_ORDER_SPEC.md §7.2.
// ========================================

(function () {
    'use strict';

    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    function poNumberText(value) {
        if (typeof value !== 'string' && !(typeof value === 'number' && isFinite(value))) return '';
        var text = String(value).trim();
        return /^(?:-+|n\/a|null|undefined)$/i.test(text) ? '' : text;
    }
    function poNumbers(o) {
        var km = poNumberText(o.kmPoNo);
        var original = poNumberText(o.poNo) || poNumberText(o.purchaseOrderNo);
        return { km: km, original: original,
            primary: km || original || poNumberText(o.purchaseOrderId) || '--',
            label: km ? 'KM PO No' : (original ? 'PO No' : 'PO ID') };
    }
    function poNumberCaption(o) {
        var n = poNumbers(o);
        return n.primary + (n.km && n.original ? ' | ' + n.original : '');
    }
    function poOriginalHtml(o) {
        var n = poNumbers(o);
        return n.km && n.original ? '<span style="display:block;white-space:normal;overflow-wrap:anywhere;word-break:break-word;">' + esc(n.original) + '</span>' : '';
    }

    function num(v) { var n = parseFloat(v); return isNaN(n) ? 0 : n; }
    function money(v, cur) {
        if (v === '' || v == null || isNaN(parseFloat(v))) return '--';
        return (cur ? esc(cur) + ' ' : '') + Number(v).toLocaleString(undefined, { maximumFractionDigits: 2 });
    }
    function dash(v) { var s = String(v == null ? '' : v).trim(); return s ? esc(s) : '--'; }
    // Normalize any date value to 'YYYY-MM-DD' (handles ISO prefixes AND JS Date strings like
    // "Sun Jul 26 2026 00:00:00 GMT+0800"). Returns null when unparseable.
    // REV19 · Asia/Taipei calendar dates, the same semantics as the ORDER helper _roDateInputValue_. A plain yyyy-MM-dd
    // passes through (it must be a real calendar date); a zoned timestamp ('...Z', '+08:00', or a JS Date string with
    // GMT+hhmm) converts to the Taipei calendar date, so '2026-12-29T16:00:00.000Z' is 2026-12-30, never cut to the UTC
    // day; anything else is INVALID and is reported as such ({ invalid, raw }), never blanked or guessed.
    var _poDateFmt = null;
    function _poTaipeiYmd_(t) {
        if (!_poDateFmt) _poDateFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' });
        var p = {};
        _poDateFmt.formatToParts(t).forEach(function (x) { p[x.type] = x.value; });
        return p.year + '-' + p.month + '-' + p.day;
    }
    function _poDateInfo_(v) {
        var raw = String(v == null ? '' : v).trim();
        if (!raw) return { value: '', invalid: false, raw: '' };
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
        if (m) {
            var u = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
            var real = u.getUTCFullYear() === +m[1] && u.getUTCMonth() === +m[2] - 1 && u.getUTCDate() === +m[3];
            return { value: real ? raw : '', invalid: !real, raw: raw };
        }
        var zoned = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/.test(raw) ||
            /^[A-Za-z]{3} [A-Za-z]{3} \d{1,2} \d{4} \d{2}:\d{2}:\d{2} GMT[+-]\d{4}/.test(raw);
        if (zoned) {
            var t = new Date(raw);
            if (!isNaN(t.getTime())) return { value: _poTaipeiYmd_(t), invalid: false, raw: raw };
        }
        return { value: '', invalid: true, raw: raw };
    }
    function toYMD(v) { return _poDateInfo_(v).value || null; }
    function dateOnly(v) {
        var d = _poDateInfo_(v);
        if (d.value) return d.value;
        return d.invalid ? '<span class="po-date-invalid" title="The stored value is not a valid date">Invalid date: ' + esc(d.raw) + '</span>' : '--';
    }
    function dateVal(v) { return _poDateInfo_(v).value; }
    function numVal(v) { return (v === '' || v == null || isNaN(parseFloat(v))) ? '' : parseFloat(v); }

    function useDb() {
        // F1-7M-B2-HOTFIX (Shape-2 cold-start): cloud eligibility INDEPENDENT of whether the broad _opDbCache is primed
        // (F1-7L zero-prime). The canonical read is the scoped purchaseOrder workspace (getWorkspace via
        // _poEffectiveWorkspace / workspaceApiActive('purchaseOrder'), cache-independent); the legacy kill-switch path loads
        // the broad cache on demand. The former isCloudWriteEnabled() gate required getDataSourceMode()==='google-sheet'
        // (== broad cache already loaded), never true on a cold F1-7L session → the "Demo mode" banner. isScopedReadEligible()
        // (API configured AND not explicit mock) is the shared cache-independent posture and also gates writes correctly.
        return !!(window.KM && window.KM.DB && typeof window.KM.DB.isScopedReadEligible === 'function' &&
            window.KM.DB.isScopedReadEligible() && window.KM.DB.getPurchaseOrders);
    }

    // Canonical order_status (falls back to legacy status for old rows).
    function poStatus(o) { return String(o.orderStatus || o.status || '').trim().toLowerCase(); }

    // ---- F1-7C · scoped Purchase Order workspace read cutover (mirrors the F1-7B Weekly pattern) ----
    function _poEffectiveWorkspace() {
        return !!(window.KM && window.KM.api && typeof window.KM.api.workspaceApiActive === 'function' &&
            window.KM.api.workspaceApiActive('purchaseOrder'));
    }
    var _poReadModel = null;   // workspace-sourced {orders, lines, skuDetails, warehouses}, or null = Legacy (broad cache)
    var _poReadSeq = 0;
    var _poRegion = null;
    function _poRegion_() {
        if (_poRegion) return _poRegion;
        if (typeof document === 'undefined' || !(window.KM && window.KM.loadState)) return null;
        var el = document.getElementById('po-groups'); if (!el) return null;
        _poRegion = window.KM.loadState.bindElement(el, 'Loading purchase orders…');
        return _poRegion;
    }
    // Scoped read: Workspace (canonical) → getWorkspace('purchaseOrder') → adapt; Legacy → broad cache. Fail-closed.
    // This is also the scoped POST-WRITE refresh (loadAndRender re-enters here) — never a broad reload FROM Workspace mode.
    function _poRefresh_() {
        var mySeq = ++_poReadSeq;
        var rg = _poRegion_();
        if (_poEffectiveWorkspace()) {
            var el = document.getElementById('po-groups');
            var hasContent = !!(el && el.firstElementChild && !el.querySelector('.procurement-empty') && !el.querySelector('.km-region-loading'));
            if (rg) rg.beginLoad(hasContent);
            if (!(window.KM.api && typeof window.KM.api.getWorkspace === 'function')) { _poRenderError_({ code: 'WORKSPACE_UNAVAILABLE', message: 'Purchase Order Workspace API unavailable.' }); return Promise.resolve(false); }
            // F1-7N-FB-2 §H — `documents` is a BOUNDED include: without it the workspace no longer reads the
            // generated_documents registry at all, so the Document Panel cost is opt-in per page load.
            // REV19 4.2: the read is AWAITABLE (true = rendered from the server) so a PO command holds its card until the
            // authoritative readback has rendered. A superseded read settles with the newest read.
            return _poTrackRead_(Promise.resolve(window.KM.api.getWorkspace('purchaseOrder', { page: { number: 1, size: 2000 }, include: { documents: true } })).then(function (env) {
                if (mySeq !== _poReadSeq) return _poLastRead;
                if (env && env.success) {
                    _poReadModel = window.KM.DB.adaptPurchaseOrderWorkspace(env.data);
                    if (rg) rg.set(_poReadModel.orders.length ? window.KM.loadState.STATES.READY : window.KM.loadState.STATES.EMPTY);
                    renderFromDb();
                    return true;
                }
                _poRenderError_((env && env.errors && env.errors[0]) || { code: 'WORKSPACE_ERROR', message: 'Purchase Order workspace request failed.' });
                return false;
            }).catch(function (e) { if (mySeq !== _poReadSeq) return _poLastRead; _poRenderError_({ code: 'PO_READ_FAILED', message: String(e && e.message || e) }); return false; }));
        }
        // Legacy broad-DB path (unchanged behavior) — the broad load lives ONLY here.
        _poReadModel = null;
        if (!window._opDbCache && window.KM.DB.loadOperationDb) {
            return _poTrackRead_(window.KM.DB.loadOperationDb({ force: true }).then(function () { renderFromDb(); return true; }).catch(function () { renderFromDb(); return false; }));
        }
        renderFromDb();
        return Promise.resolve(true);
    }
    // REV19 4.2: the newest read of this page (a Promise of true / false) while it is in flight; a PO command releases its
    // card only after the readback it started has settled.
    var _poLastRead = null, _poPendingRead = null;
    function _poTrackRead_(p) {
        _poLastRead = _poPendingRead = p;
        p.then(function () { if (_poPendingRead === p) _poPendingRead = null; }, function () { if (_poPendingRead === p) _poPendingRead = null; });
        return p;
    }
    // S4-R7 §8 — with a Retry, through loadAndRender, this page's one canonical read.
    function _poRenderError_(err) {
        _poReadModel = null;
        var rg = _poRegion_(); if (rg) rg.set(window.KM.loadState.STATES.ERROR);
        var groups = document.getElementById('po-groups');
        if (groups) groups.innerHTML = '<div class="procurement-empty" role="alert" style="color:#B91C1C;">Purchase Order read error: ' + esc((err && err.message) || 'failed') + ' [' + esc((err && err.code) || 'READ_FAILED') + ']' +
            ' <button type="button" class="btn btn-secondary" onclick="poRetryRead()" style="margin-left:8px;padding:2px 10px;font-size:12px;cursor:pointer;">Retry</button></div>';
        hideToolbar();
    }
    function poRetryRead() {
        var groups = document.getElementById('po-groups');
        if (groups) groups.innerHTML = '<div class="procurement-empty">Retrying\u2026</div>';
        loadAndRender();
    }
    if (typeof window !== 'undefined') { window.poRetryRead = poRetryRead; }

    var PO_STATUS_LABEL = {
        draft: 'Draft', issued: 'In Production', supplier_confirmed: 'Supplier Confirmed',
        confirmed: 'Supplier Confirmed', in_production: 'In Production', partial_completed: 'Partial Completed',
        completed: 'Completed', partial_shipped: 'Partial Shipped', shipped: 'Shipped',
        ready_to_ship: 'Ready to Ship', closure: 'Closure', cancelled: 'Cancelled'
    };

    // Received / post-production orders remain in Overview, not this active workspace.
    var GROUP_OF = {
        draft: 'draft',
        issued: 'in_production', supplier_confirmed: 'in_production', confirmed: 'in_production',
        in_production: 'in_production', partial_completed: 'in_production'
    };
    function groupOf(status) { return GROUP_OF[status] || null; }

    var PAGE_SIZE = 25;

    var FACTORY_TABS = [
        { key: 'all', label: 'All' },
        { key: 'cn_youxin', label: 'CN侑鑫', strong: ['YOUXIN', '侑鑫'], weak: ['CN'] },
        { key: 'tw_shengyi', label: 'TW勝一', strong: ['SHENGYI', '勝一'], weak: ['TW'] }
    ];

    var state = { factory: 'all', series: 'all', po: 'all', page: 1 };

    // ---- lookups (built per render) ----
    function whNameMap() {
        var m = {};
        (_poReadModel ? _poReadModel.warehouses : ((window.KM.DB.getWarehouses && window.KM.DB.getWarehouses()) || [])).forEach(function (w) {
            if (w.warehouseId) m[String(w.warehouseId).trim().toUpperCase()] = w.warehouseName || '';
        });
        return m;
    }
    function skuSeriesMap() {
        var m = {};
        (_poReadModel ? _poReadModel.skuDetails : ((window.KM.DB.getSkuDetails && window.KM.DB.getSkuDetails()) || [])).forEach(function (s) {
            if (s.sku && s.series) m[String(s.sku).trim().toUpperCase()] = s.series;
        });
        return m;
    }
    function factoryLabel(o, whMap) {
        var fid = String(o.factoryId || '').trim();
        var wid = String(o.warehouseId || '').trim();
        return (fid && whMap[fid.toUpperCase()]) || (wid && whMap[wid.toUpperCase()]) || fid || wid || '--';
    }
    function factoryTabKey(o, whMap) {
        var hay = (String(o.factoryId || '') + ' ' + String(o.warehouseId || '') + ' ' + factoryLabel(o, whMap)).toUpperCase();
        for (var i = 1; i < FACTORY_TABS.length; i++) {
            var t = FACTORY_TABS[i];
            if ((t.strong || []).some(function (tok) { return hay.indexOf(tok.toUpperCase()) !== -1; })) return t.key;
        }
        for (var j = 1; j < FACTORY_TABS.length; j++) {
            var t2 = FACTORY_TABS[j];
            if ((t2.weak || []).some(function (tok) { return hay.indexOf(tok.toUpperCase()) !== -1; })) return t2.key;
        }
        return 'other';
    }
    function distinctSeries(lines, ssMap) {
        var seen = {}, out = [];
        (lines || []).forEach(function (l) {
            var s = String(l.series || '').trim() || (l.sku ? (ssMap[String(l.sku).trim().toUpperCase()] || '') : '');
            s = String(s || '').trim();
            if (s && !seen[s]) { seen[s] = 1; out.push(s); }
        });
        return out;
    }

    // Aggregate PO lines by SKU (§4 Block 1): SUM km/resus/restw/ordered/completed/carton.
    function aggregateBySku(lines) {
        var map = {}, order = [];
        (lines || []).forEach(function (l) {
            var sku = String(l.sku || '').trim();
            var key = sku.toLowerCase() || '(blank)';
            if (!map[key]) { map[key] = { sku: sku, km: 0, resus: 0, restw: 0, ordered: 0, completed: 0, carton: 0 }; order.push(key); }
            var a = map[key];
            a.km += num(l.kmQty); a.resus += num(l.resusQty); a.restw += num(l.restwQty);
            a.ordered += num(l.orderedQty); a.completed += num(l.completedQty); a.carton += num(l.cartonQty);
        });
        return order.map(function (k) { return map[k]; });
    }

    // Build one view-model per PO.
    function buildModels() {
        // F1-7C: source from the scoped Purchase Order workspace read-model when canonical; else the Legacy broad cache.
        var orders = _poReadModel ? _poReadModel.orders : ((window.KM.DB.getPurchaseOrders && window.KM.DB.getPurchaseOrders()) || []);
        var lines = _poReadModel ? _poReadModel.lines : ((window.KM.DB.getPurchaseOrderLines && window.KM.DB.getPurchaseOrderLines()) || []);
        var whMap = whNameMap(), ssMap = skuSeriesMap();
        var byPo = {};
        lines.forEach(function (l) { (byPo[l.purchaseOrderId] = byPo[l.purchaseOrderId] || []).push(l); });

        return orders.map(function (o) {
            var poLines = byPo[o.purchaseOrderId] || [];
            var aggSku = aggregateBySku(poLines);
            var totalQty = 0, totalCarton = 0;
            aggSku.forEach(function (a) { totalQty += a.ordered; totalCarton += a.carton; });
            var series = distinctSeries(poLines, ssMap);
            var status = poStatus(o);
            return {
                o: o, lines: poLines, aggSku: aggSku,
                id: o.purchaseOrderId,
                poNo: poNumbers(o).primary,
                status: status,
                group: groupOf(status),
                orderDate: o.orderDate || '',
                seriesList: series,
                supplierExpectedReady: o.supplierExpectedReadyDate || '',
                factoryTab: factoryTabKey(o, whMap),
                factoryName: factoryLabel(o, whMap),
                totalSku: aggSku.length,   // COUNT(DISTINCT sku)
                totalQty: totalQty,
                totalCarton: totalCarton,
                // F1-7N-FB-1B §P — backend-projected generated_documents DTOs (never a browser Drive query).
                documents: o.documents || [],
                documentFolderUrl: o.documentFolderUrl || '',
                documentGenerationStatus: o.documentGenerationStatus || '',
                documentGenerationError: o.documentGenerationError || null,
                canRetryDocuments: o.canRetryDocuments === true
            };
        }).filter(function (m) { return m.group; });   // before filters, selectors and pagination
    }

    function applyFilters(models) {
        return models.filter(function (m) {
            if (state.factory !== 'all' && m.factoryTab !== state.factory) return false;
            if (state.series !== 'all' && m.seriesList.indexOf(state.series) === -1) return false;
            if (state.po !== 'all' && String(m.id) !== state.po) return false;
            return true;
        }).sort(function (a, b) {
            var ad = toYMD(a.orderDate) || '9999-12-31';
            var bd = toYMD(b.orderDate) || '9999-12-31';
            return ad.localeCompare(bd) || String(a.poNo).localeCompare(String(b.poNo)) || String(a.id).localeCompare(String(b.id));
        });
    }

    // ---- render ----
    function loadAndRender() {
        var groups = document.getElementById('po-groups');
        var note = document.getElementById('po-mode-note');
        if (!groups) return Promise.resolve(false);
        if (!useDb()) {
            if (note) note.innerHTML = '<span class="procurement-page__note--demo">Demo mode — connect the Operation DB (Google Sheet) to view Purchase Orders. No live data is shown.</span>';
            groups.innerHTML = '<div class="procurement-empty">Purchase Orders are stored in the Operation DB. Enable the cloud DB to use this page.</div>';
            hideToolbar();
            return Promise.resolve(false);
        }
        if (note) note.innerHTML = '';
        return _poRefresh_();   // Workspace (canonical) or Legacy — the broad-DB load lives only in the Legacy branch. REV19: awaitable.
    }

    function hideToolbar() {
        var tb = document.getElementById('po-toolbar'); if (tb) tb.style.display = 'none';
        var pg = document.getElementById('po-pagination'); if (pg) pg.style.display = 'none';
    }

    function renderFromDb() {
        var groupsEl = document.getElementById('po-groups');
        if (!groupsEl) return;
        var models = buildModels();

        if (!models.length) {
            hideToolbar();
            groupsEl.innerHTML = '<div class="procurement-empty">No active purchase orders.</div>';
            return;
        }

        renderToolbar(models);
        var filtered = applyFilters(models);

        if (!filtered.length) {
            groupsEl.innerHTML = '<div class="procurement-empty">No purchase orders match the current factory / series / PO filters.</div>';
            renderPagination(0, 1);
            return;
        }

        // Pagination across the full filtered list (25 cards/page).
        var totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
        if (state.page > totalPages) state.page = totalPages;
        var start = (state.page - 1) * PAGE_SIZE;
        var pageItems = filtered.slice(start, start + PAGE_SIZE);

        function section(title, groupKey) {
            var items = pageItems.filter(function (m) { return m.group === groupKey; });
            var body = items.length
                ? renderWorkspaceSeries(items, groupKey)
                : '<p class="procurement-group__empty">No ' + esc(title) + ' purchase orders.</p>';
            return '<div class="procurement-group">' +
                '<h3 class="procurement-group__title">' + esc(title) + ' <span class="procurement-group__count">' + items.length + '</span></h3>' +
                body + '</div>';
        }

        groupsEl.innerHTML = section('Draft', 'draft') +
            section('In Production', 'in_production');
        renderPagination(filtered.length, totalPages);
        _poApplyLocks_();   // REV19: a command still in flight keeps its PO card busy on the re-rendered buttons
    }

    function renderWorkspaceSeries(items, groupKey) {
        var groups = {}, keys = [];
        items.forEach(function (m) {
            var series = m.seriesList.slice().sort();
            var key = JSON.stringify([m.o.warehouseId || m.o.factoryId || m.factoryName, series.length ? series : [m.id], groupKey]);
            if (!groups[key]) { groups[key] = []; keys.push(key); }
            groups[key].push(m);
        });
        return keys.map(function (k) {
            var members = groups[k];
            return '<section class="po-series-group" style="margin-bottom:20px;border-top:2px solid #CBD5E1;">' +
                '<h4 style="margin:12px 0;">' + esc(members[0].seriesList.join(', ')) + ' / ' + esc(members[0].factoryName) + '</h4>' +
                members.map(function (m) { return renderCard(m, groupKey); }).join('') + '</section>';
        }).join('');
    }

    function renderToolbar(models) {
        var tb = document.getElementById('po-toolbar');
        if (tb) tb.style.display = '';
        var tabsEl = document.getElementById('po-tabs');
        if (tabsEl) {
            tabsEl.innerHTML = FACTORY_TABS.map(function (t) {
                return '<button class="po-tab' + (state.factory === t.key ? ' is-active' : '') + '" ' +
                    'onclick="poSetFactory(\'' + t.key + '\')">' + esc(t.label) + '</button>';
            }).join('');
        }
        var sSel = document.getElementById('po-series-select');
        if (sSel) {
            var seen = {}, series = [];
            models.forEach(function (m) { m.seriesList.forEach(function (s) { if (!seen[s]) { seen[s] = 1; series.push(s); } }); });
            series.sort();
            sSel.innerHTML = '<option value="all">All Series</option>' +
                series.map(function (s) { return '<option value="' + esc(s) + '"' + (state.series === s ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('');
        }
        var pSel = document.getElementById('po-po-select');
        if (pSel) {
            var pos = models.slice().sort(function (a, b) { return String(a.poNo).localeCompare(String(b.poNo)); });
            pSel.style.maxWidth = '100%';
            pSel.style.minWidth = '0';
            pSel.style.width = '240px';
            if (pSel.parentElement) { pSel.parentElement.style.minWidth = '0'; pSel.parentElement.style.maxWidth = '100%'; }
            pSel.setAttribute('aria-label', 'KM PO No / PO No');
            var poLabel = pSel.parentElement && pSel.parentElement.querySelector('span');
            if (poLabel) poLabel.textContent = 'KM PO No / PO No';
            pSel.innerHTML = '<option value="all">All POs</option>' +
                pos.map(function (m) { return '<option value="' + esc(m.id) + '"' + (state.po === String(m.id) ? ' selected' : '') + '>' + esc(poNumberCaption(m.o)) + '</option>'; }).join('');
        }
    }

    function renderPagination(total, totalPages) {
        var pg = document.getElementById('po-pagination');
        if (!pg) return;
        if (total <= PAGE_SIZE) { pg.style.display = 'none'; pg.innerHTML = ''; return; }
        pg.style.display = '';
        var from = (state.page - 1) * PAGE_SIZE + 1;
        var to = Math.min(state.page * PAGE_SIZE, total);
        pg.innerHTML =
            '<button class="pc-btn pc-btn--ghost" ' + (state.page <= 1 ? 'disabled' : '') + ' onclick="poGoPage(' + (state.page - 1) + ')">‹ Previous</button>' +
            '<span class="po-page-info">Page ' + state.page + ' of ' + totalPages + ' · showing ' + from + '–' + to + ' of ' + total + '</span>' +
            '<button class="pc-btn pc-btn--ghost" ' + (state.page >= totalPages ? 'disabled' : '') + ' onclick="poGoPage(' + (state.page + 1) + ')">Next ›</button>';
    }

    function renderCard(m, groupKey) {
        var id = m.id;

        // Header (§3.3, no Parent PO): PO No · Order Date · [Series + Total Qty] · Expected Completion.
        // Total Qty = SUM(ordered_qty) (same as footer Total Qty) — visible without expanding.
        var seriesTxt = m.seriesList.length ? esc(m.seriesList.join(', ')) : '--';
        var seriesQtyItem =
            '<div class="sp-summary-item">' +
                '<span class="sp-summary-label">Series</span><span class="sp-summary-value">' + seriesTxt + '</span>' +
                '<span class="sp-summary-label sp-summary-label--stacked">Total Qty</span>' +
                '<span class="sp-summary-value">' + m.totalQty.toLocaleString() + '</span>' +
            '</div>';
        var summary =
            '<div class="sp-summary-item"><span class="sp-summary-value"><span class="po-no" style="white-space:normal;overflow-wrap:anywhere;word-break:break-word;">' + esc(m.poNo) + '</span>' + poOriginalHtml(m.o) + '</span></div>' +
            summaryItem('Order Date', dateOnly(m.orderDate)) +
            seriesQtyItem +
            summaryItem('Expected Completion', dateOnly(m.o.expectedCompletionDate));

        var actions =
            '<button class="sp-btn sp-btn-expand" onclick="poToggleCard(\'' + esc(id) + '\')">Expand</button>' +
            renderActions(m, groupKey);

        return '' +
        '<div class="sp-card po-card" id="po-card-' + esc(id) + '" data-status="' + esc(m.status) + '">' +
            '<div class="sp-card-header">' +
                '<div class="sp-card-summary">' + summary + '</div>' +
                '<div class="sp-card-actions">' + actions + '</div>' +
            '</div>' +
            '<div class="sp-card-details">' +
                '<div class="po-blocks-grid">' +
                    renderSkuSummaryBlock(m) +
                    renderTimelineBlock(m) +
                    renderNotesBlock(m) +
                    renderPaymentBlock(m) +
                '</div>' +
                renderPoDocumentsBlock(m) +
            '</div>' +
        '</div>';
    }

    // F1-7N-FB-1(K) — Purchase Order Documents, rendered by the ONE shared Document Panel contract that the
    // Shipment Draft / Shipment Overview cards use. It shows the yyyyMMdd batch-date folder and the PO files
    // from the generated_documents registry, and shows nothing at all when the panel renderer is unavailable
    // (no divergent fallback markup, no fabricated folder). Placement: inside the expanded PO detail
    // workspace, below the existing execution blocks — not a separate dashboard.
    function renderPoDocumentsBlock(m) {
        if (typeof window === 'undefined' || typeof window.shDocumentPanelHtml !== 'function') return '';
        return window.shDocumentPanelHtml({
            title: 'Purchase Order Documents', entity_type: 'purchase_order', entity_id: m.id,
            folder_url: m.documentFolderUrl || '', folder_name: m.documentFolderName || '',
            folder_error: m.documentFolderError || '',
            documents: m.documents || [], pending: !!m.documentsPending,
            generation_status: m.documentGenerationStatus || '', error: m.documentGenerationError || null,
            can_retry: m.canRetryDocuments === true
        });
    }

    function summaryItem(label, valueHtml) {
        return '<div class="sp-summary-item"><span class="sp-summary-label">' + label + '</span>' +
            '<span class="sp-summary-value">' + valueHtml + '</span></div>';
    }

    // Actions by lifecycle group (§3.3).
    function renderActions(m, groupKey) {
        var id = "'" + m.id + "'";
        if (groupKey === 'completed') return '';   // read-only
        // REV19 4.2: every action names its PO and command, so the per-PO lock finds it again after any re-render.
        function tag(cmd) { return ' data-km-entity="po:' + esc(m.id) + '" data-km-cmd="' + cmd + '"'; }
        if (groupKey === 'in_production') {
            return '<button class="sp-btn sp-btn-submit"' + tag('edit') + ' onclick="poUpdate(' + id + ')">Update</button>' +
                   '<button class="sp-btn sp-btn-submit"' + tag('receive') + ' onclick="poReceive(' + id + ')">Receive</button>';
        }
        // Draft. "Cancel PO" is the real data cancel; a dialog's Cancel only closes the dialog.
        return '<button class="sp-btn sp-btn-submit"' + tag('save') + ' onclick="poSave(' + id + ')">Save</button>' +
               '<button class="sp-btn sp-btn-submit"' + tag('issue') + ' onclick="poSendPo(' + id + ', this)">Send PO</button>' +
               '<button class="sp-btn sp-btn-cancel"' + tag('cancel') + ' onclick="poCancel(' + id + ', this)">Cancel PO</button>';
    }

    // Block 1 — SKU Summary (aggregated by SKU; Ordered READ-ONLY). Columns:
    // SKU · KM · ResUS · ResTW · Ordered · Completed · Carton. Footer: Total SKU / Total Qty / Total Carton.
    function renderSkuSummaryBlock(m) {
        var rows = m.aggSku.map(function (a) {
            return '<tr>' +
                '<td>' + dash(a.sku) + '</td>' +
                '<td class="pc-num">' + a.km.toLocaleString() + '</td>' +
                '<td class="pc-num">' + a.resus.toLocaleString() + '</td>' +
                '<td class="pc-num">' + a.restw.toLocaleString() + '</td>' +
                '<td class="pc-num">' + a.ordered.toLocaleString() + '</td>' +
                '<td class="pc-num">' + a.completed.toLocaleString() + '</td>' +
                '<td class="pc-num">' + a.carton.toLocaleString() + '</td>' +
            '</tr>';
        }).join('');
        var body = m.aggSku.length ? rows : '<tr><td colspan="7" class="ro-total-hint">No PO lines.</td></tr>';
        return '<div class="sp-section po-block">' +
            '<h4 class="sp-section-title">SKU Summary</h4>' +
            '<div class="procurement-table-wrap"><table class="sp-sku-table procurement-table">' +
                '<thead><tr><th>SKU</th><th class="pc-num">KM</th><th class="pc-num">ResUS</th>' +
                '<th class="pc-num">ResTW</th><th class="pc-num">Ordered</th><th class="pc-num">Completed</th>' +
                '<th class="pc-num">Carton</th></tr></thead>' +
                '<tbody>' + body + '</tbody>' +
                '<tfoot><tr class="sp-sku-footer" style="font-weight:600;border-top:2px solid #CBD5E1;">' +
                    '<td>Total SKU: ' + m.totalSku + '</td>' +
                    '<td colspan="3">--</td>' +
                    '<td class="pc-num">Qty: ' + m.totalQty.toLocaleString() + '</td>' +
                    '<td>--</td>' +
                    '<td class="pc-num">Ctn: ' + m.totalCarton.toLocaleString() + '</td>' +
                '</tr></tfoot>' +
            '</table></div>' +
            '<div class="ro-total-hint">Ordered qty is read-only (fixed at PO creation).</div>' +
        '</div>';
    }

    // Block 2 — Production Timeline (DISPLAY ONLY; edit via Update).
    function renderTimelineBlock(m) {
        var o = m.o;
        function row(label, val) {
            return '<div class="po-field-row"><span class="po-field-label">' + label + '</span>' +
                '<span class="po-field-value">' + dateOnly(val) + '</span></div>';
        }
        function future(label) {
            return '<div class="po-field-row po-field-row--future"><span class="po-field-label">' + label + '</span>' +
                '<span class="po-field-value">-- <em>(future)</em></span></div>';
        }
        return '<div class="sp-section po-block">' +
            '<h4 class="sp-section-title" style="display:flex;align-items:center;justify-content:space-between;gap:8px;">Production Timeline' +
            (m.group === 'draft' || m.group === 'in_production' ? '<button type="button" class="sp-btn sp-btn-expand" title="Edit production dates" onclick="poUpdate(\'' + esc(m.id) + '\')">Edit Dates</button>' : '') + '</h4>' +
            row('Inspection Date', o.inspectionDate) +
            row('Expected Completion', o.expectedCompletionDate) +
            row('Expected Ship Date', o.expectedShipDate) +
            row('Supplier Expected Ready', o.supplierExpectedReadyDate) +
            future('Outer Carton Lot') +
            future('Nameplate Version') +
        '</div>';
    }

    // Block 3 — Factory Notes (placeholder / display).
    function renderNotesBlock(m) {
        var note = String(m.o.note || '').trim();
        return '<div class="sp-section po-block">' +
            '<h4 class="sp-section-title">Factory Notes</h4>' +
            '<div class="po-field-row"><span class="po-field-label">Factory PO No</span><span class="po-field-value">' + dash(m.o.poNo) + '</span></div>' +
            (m.group === 'draft' || m.group === 'in_production' ? '<button type="button" class="sp-btn sp-btn-expand" onclick="poUpdate(\'' + esc(m.id) + '\')">Edit Factory PO / Notes</button>' : '') +
            (note ? '<div class="po-note-display">' + esc(note) + '</div>'
                  : '<div class="po-field-value po-note-placeholder">-- <em>(no notes)</em></div>') +
        '</div>';
    }

    // Block 4 — Factory Payment (DISPLAY ONLY): Supplier · Deposit · Balance · Total · Payment Status.
    function renderPaymentBlock(m) {
        var o = m.o;
        var total = (o.subtotalAmount === '' || o.subtotalAmount == null) ? o.totalAmount : o.subtotalAmount;
        function row(label, val) {
            return '<div class="po-field-row"><span class="po-field-label">' + label + '</span>' +
                '<span class="po-field-value">' + val + '</span></div>';
        }
        return '<div class="sp-section po-block">' +
            '<h4 class="sp-section-title">Factory Payment</h4>' +
            row('Supplier', dash(o.supplierName || o.supplierId)) +
            row('Deposit', money(o.depositAmount, o.currency)) +
            row('Balance', money(o.balanceAmount, o.currency)) +
            row('Total', money(total, o.currency)) +
            row('Payment Status', dash(o.paymentStatus)) +
            row('Deposit Due Date', dateOnly(o.depositDueDate)) +   // = order_date + 5 business days (Send PO)
        '</div>';
    }

    // ---- card toggle ----
    function toggleCard(id) {
        var card = document.getElementById('po-card-' + id);
        if (!card) return;
        var b = card.querySelector('.sp-btn-expand');
        card.classList.toggle('is-expanded');
        if (b) b.textContent = card.classList.contains('is-expanded') ? 'Collapse' : 'Expand';
    }

    // ---- model lookup helper ----
    function modelById(id) {
        var models = buildModels();
        for (var i = 0; i < models.length; i++) if (models[i].id === id) return models[i];
        return null;
    }

    // ========================================
    // Receive modal (§4A) — one PO. Columns: SKU · Ordered · Completed · Unreceived · Receive Qty.
    // Unreceived Qty = ordered_qty − completed_qty (production progress; NOT remaining_qty).
    // Receive Qty default = Unreceived; validated 0 ≤ x ≤ Unreceived; confirm → receivePurchaseOrderLines.
    // ========================================
    // PG12R3 (M-C / m-5): the Receive modal is built from the server precondition read (13_ receivePurchaseOrderLines, mode preconditions; zero
    // writes) of this one PO, in Workspace AND Legacy (kill-switch) mode alike. It does not use the workspace read (Legacy routes that to a
    // KM.DB.getOperationDb this client does not have) nor the Legacy broad cache (dates there are yyyy-MM-dd only). No read -> no modal.
    function receive(id) {
        var m = modelById(id);
        if (!m) { alert('Purchase order not found.'); return; }
        closeModal();
        if (!(window.KM && window.KM.DB && typeof window.KM.DB.getPurchaseOrderReceiptPreconditions === 'function')) {
            alert('Receiving needs a fresh read of this PO from the server, which this page cannot make. Nothing was received. Reload the page.'); return; }
        var readKey = id + ':receive-read';
        if (!_poBeginCmd(readKey, null)) return;
        Promise.resolve().then(function () { return window.KM.DB.getPurchaseOrderReceiptPreconditions(id); }).then(function (d) {
            var fl = ((d && d.lines) || []).map(function (l) { return { purchaseOrderLineId: l.purchase_order_line_id, sku: l.sku, orderedQty: l.ordered_qty, completedQty: l.completed_qty,
                tokC: l.expected_completed_qty, tokU: l.expected_line_updated_at == null ? '' : String(l.expected_line_updated_at) }; });
            if (!fl.length) { alert('The current state of this PO could not be read. Nothing was received. Reload and try again.'); return; }
            _poReceiveModal_(id, m, fl);
        }).catch(function (e) { alert('The current state of this PO could not be read (' + (e && e.message ? e.message : e) + '). Nothing was received. Reload and try again.'); }).then(function () { _poEndCmd(readKey, null); });
    }
    function _poReceiveModal_(id, m, freshLines) {
        var rows = freshLines.map(function (l, i) {
            var ordered = num(l.orderedQty);
            var completed = num(l.completedQty);
            var unreceived = ordered - completed;   // NOT remaining_qty
            var done = unreceived <= 0;
            var input = done
                ? '<span class="po-rcv-done">0</span>'
                : '<input type="number" class="pc-input po-rcv-input" data-line="' + esc(l.purchaseOrderLineId) +
                    '" data-unreceived="' + unreceived + '" data-completed="' + esc(String(l.tokC)) + '" data-updated="' + esc(String(l.tokU == null ? '' : l.tokU)) + '" min="0" step="1" value="' + unreceived + '" style="width:90px;text-align:right;">';
            return '<tr>' +
                '<td>' + dash(l.sku) + '</td>' +
                '<td class="pc-num">' + ordered.toLocaleString() + '</td>' +
                '<td class="pc-num po-rcv-completed">' + completed.toLocaleString() + '</td>' +
                '<td class="pc-num">' + unreceived.toLocaleString() + '</td>' +
                '<td class="pc-num">' + input + '</td>' +
            '</tr>';
        }).join('');
        var body =
            '<p class="po-modal-sub">Receiving records production-completed quantity on this PO only. ' +
                'Enter a Receive Qty (≤ Unreceived) per line; already-completed quantity cannot be received again.</p>' +
            '<div class="procurement-table-wrap"><table class="procurement-table po-rcv-table">' +
                '<thead><tr><th>SKU</th><th class="pc-num">Ordered Qty</th><th class="pc-num">Completed Qty</th>' +
                '<th class="pc-num">Unreceived Qty</th><th class="pc-num">Receive Qty</th></tr></thead>' +
                '<tbody>' + (freshLines.length ? rows : '<tr><td colspan="5">No PO lines.</td></tr>') + '</tbody>' +
            '</table></div>';
        openModal('Receive — ' + esc(m.poNo), body,
            '<button class="pc-btn pc-btn--default" onclick="poCloseModal()">Cancel</button>' +
            '<button class="pc-btn pc-btn--primary" onclick="poConfirmReceive(\'' + esc(id) + '\')">Confirm Receive</button>');
    }

    // F1-7M-D3 · per-command in-flight guard + button feedback. PO Overview write commands had NO double-click guard:
    // a rapid second click fired a DUPLICATE write. This suppresses the SECOND identical client write (keyed by
    // po-id + action) and gives an immediate "Processing…" affordance on the pressed button — purely client-side; the
    // backend idempotency is UNCHANGED. The key clears on success (after the canonical loadAndRender readback) AND on
    // failure (button restored). It never disables the whole page — only the one pressed control; unrelated cards stay live.
    // REV19 4.2 · the guard is ONE lock per PO (key 'PO-ID:action' -> entity 'po:PO-ID'): while Save, Send PO, Cancel PO or
    // a receipt is in flight on a PO, every other write on that PO is refused in the handler and its card buttons are
    // disabled; other POs stay usable. The pressed button shows its own busy label (Saving… / Sending… / Cancelling… /
    // Receiving…) with aria-busy and a stable width. _poEndCmd no longer releases at once: the PO stays locked until the
    // authoritative readback this command started has rendered (or settled); a re-render re-applies the lock. An answer
    // that never arrived (no server answer) is read back before any further write on that PO; the receipt keeps its own
    // held-operation rule (the SAME key and lines are resent), unchanged.
    var _poInFlightCmds = {};      // entity -> { cmd, label, btn }
    var _poNeedsReadback = {};     // entity -> true after an unknown Save / Send / Cancel outcome, until a readback rendered
    var PO_BUSY_LABEL = { issue: 'Sending...', edit: 'Updating...', cancel: 'Cancelling...', receive: 'Receiving...', 'receive-read': 'Loading...' };
    function _poEntity_(key) { var s = String(key), i = s.lastIndexOf(':'); return 'po:' + (i >= 0 ? s.slice(0, i) : s); }
    function _poMark_(b, L, pressed) {
        try {
            var d = b.dataset;
            if (d.poBusy !== '1') {
                d.poBusy = '1'; d.poPrevDisabled = b.disabled ? '1' : '0'; d.poLabel = b.textContent;
                var w = b.offsetWidth || 0;   // keep the width stable while the label changes
                if (w > 0 && b.style) { d.poPrevWidth = b.style.width || ''; b.style.width = w + 'px'; b.style.whiteSpace = 'nowrap'; b.style.overflow = 'hidden'; b.style.textOverflow = 'ellipsis'; }
            }
            b.disabled = true;
            if (pressed) { b.textContent = L.label; b.setAttribute('aria-busy', 'true'); }
        } catch (e) { /* a detached button is harmless */ }
    }
    function _poUnmark_(b) {
        try {
            var d = b.dataset; if (!d || d.poBusy !== '1') return;
            b.disabled = d.poPrevDisabled === '1'; b.removeAttribute('aria-busy');
            if (d.poLabel != null) b.textContent = d.poLabel;
            if (b.style && d.poPrevWidth != null) { b.style.width = d.poPrevWidth; b.style.whiteSpace = ''; b.style.overflow = ''; b.style.textOverflow = ''; }
            delete d.poBusy; delete d.poPrevDisabled; delete d.poLabel; delete d.poPrevWidth;
        } catch (e) { /* a detached button is harmless */ }
    }
    function _poBtnsOf_(entity) {
        if (typeof document === 'undefined' || !document.querySelectorAll) return [];
        return Array.prototype.filter.call(document.querySelectorAll('[data-km-entity]'), function (b) { return b.getAttribute('data-km-entity') === entity; });
    }
    function _poApplyLocks_() {
        Object.keys(_poInFlightCmds).forEach(function (e) {
            var L = _poInFlightCmds[e];
            _poBtnsOf_(e).forEach(function (b) { _poMark_(b, L, b.getAttribute('data-km-cmd') === (L.cmd === 'receive-read' ? 'receive' : L.cmd)); });
        });
    }
    function _poBeginCmd(key, btn, takeover) {
        var entity = _poEntity_(key);
        // takeover: only the held-receipt resend offered synchronously by the command that is ending on this PO
        if (takeover && _poInFlightCmds[entity] && _poInFlightCmds[entity].ending) delete _poInFlightCmds[entity];
        if (_poInFlightCmds[entity]) return false;   // any second write on this PO before completion → no second write
        var cmd = String(key).slice(String(key).lastIndexOf(':') + 1);
        if (cmd !== 'receive' && _poNeedsReadback[entity]) {   // the last answer on this PO never arrived: read back, send nothing
            var R = _poInFlightCmds[entity] = { cmd: 'readback', label: 'Checking…', btn: null };
            _poApplyLocks_();
            Promise.resolve(loadAndRender()).then(function (ok) { if (ok) delete _poNeedsReadback[entity]; return ok; }, function () { return false; }).then(function (ok) {
                if (_poInFlightCmds[entity] === R) delete _poInFlightCmds[entity];
                _poBtnsOf_(entity).forEach(_poUnmark_);
                alert(ok ? 'The last action on this PO got no confirmed answer. The page now shows what the server holds: check it, then press again. Nothing was sent.'
                         : 'The server state of this PO still cannot be read. Nothing was sent. Reload the page and check before trying again.');
            });
            return false;
        }
        var L = _poInFlightCmds[entity] = { cmd: cmd, label: PO_BUSY_LABEL[cmd] || 'Processing…', btn: btn || null };
        if (btn) _poMark_(btn, L, true);
        _poApplyLocks_();
        return true;
    }
    // Releases after the readback this command started (a loadAndRender / bounded readback called right after it), so the
    // lock covers the authoritative readback; with no readback pending it releases on the next tick.
    function _poEndCmd(key, btn) {
        var entity = _poEntity_(key), L = _poInFlightCmds[entity];
        if (!L || L.ending) return;
        L.ending = true;
        Promise.resolve().then(function () { return _poPendingRead; }).then(null, function () { return null; }).then(function () {
            if (_poInFlightCmds[entity] === L) delete _poInFlightCmds[entity];
            if (btn) _poUnmark_(btn);
            if (!_poInFlightCmds[entity]) _poBtnsOf_(entity).forEach(_poUnmark_);
        });
    }
    // An answer that never arrived (transport failure / timeout / unreadable answer) MAY have been applied: say so, read
    // back, and keep the PO gated until a readback has rendered. Returns true when handled.
    function _poUnknown_(id, e, what) {
        if (!e || e.kmServerAnswered || e.zero_write === true) return false;
        _poNeedsReadback['po:' + id] = true;
        alert(what + ': no confirmed answer from the server (' + (e && e.message ? e.message : e) + '). It MAY have been written. The page now reads back the server state; check it before trying again.');
        loadAndRender();   // the gate stays until the NEXT press on this PO has read back (a late landing is still caught)
        return true;
    }

    // DC2-R2 D3 - ONE OPERATION ID PER INTENDED RECEIPT, HELD UNTIL THE SERVER HAS ANSWERED IT.
    // DC2-R1 derived the key from the figures (32-bit FNV-1a over line:unreceived:qty), and two different
    // receipts can share one: PO-REVIEW / POL-REVIEW with 839:8 and 1429:2 both gave PORCV-UI-abe317bb. The id is
    // now random, and the server verifies the content: the same id with other lines or quantities is refused
    // (PO_RECEIPT_IDEMPOTENCY_KEY_CONTENT_MISMATCH), never taken as already done. An operation whose answer never
    // arrived stays pending, in this page and in sessionStorage across a reload: the next Confirm on that PO
    // resends it with the SAME id and the SAME lines, and no new id is minted until the server has answered.
    // It is held before dispatch; a server answer settles it either way, because every refusal of that handler is
    // zero-write.
    var _poPendingRcv = {};
    function _poRcvKey_(id) { return 'km.po.receipt.pending.' + id; }
    function _poRcvPending_(id) {
        if (_poPendingRcv[id]) return _poPendingRcv[id];
        try { var s = sessionStorage.getItem(_poRcvKey_(id)); if (s) _poPendingRcv[id] = JSON.parse(s); } catch (e) {}
        return _poPendingRcv[id] || null;
    }
    function _poRcvHold_(id, op) {
        if (op) _poPendingRcv[id] = op; else delete _poPendingRcv[id];
        try { if (op) sessionStorage.setItem(_poRcvKey_(id), JSON.stringify(op)); else sessionStorage.removeItem(_poRcvKey_(id)); } catch (e) {}
    }
    // PG12R2 (m-1): a NEW receipt's key binds its content: PORCV-UI2-<32 hex random>-<16 hex of sha256(canon)>. The server (13_ poRcvRequestDigest_)
    // recomputes it and refuses the key with any other line, quantity or precondition. A held receipt keeps its key and lines (same canon).
    // PG12R2-CANON-BEGIN
    function _poRcvCanon_(poId, lines) {
        function v(x) { return x === undefined || x === null ? null : String(x); }
        var arr = (lines || []).map(function (l) { l = l || {}; return [v(l.purchase_order_line_id), v(l.receive_qty), v(l.expected_completed_qty), v(l.expected_line_updated_at)]; });
        arr.sort(function (a, b) { var x = String(a[0]), y = String(b[0]); return x < y ? -1 : (x > y ? 1 : 0); });
        return JSON.stringify(['PORCV-UI2', String(poId), arr]);
    }
    function _poBindKey_(poId, lines) {
        if (!(typeof crypto !== 'undefined' && crypto && crypto.subtle && typeof crypto.getRandomValues === 'function' && typeof TextEncoder !== 'undefined')) return Promise.reject(new Error('NO_WEB_CRYPTO'));
        function hex(u) { return Array.prototype.map.call(u, function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
        var rnd = new Uint8Array(16); crypto.getRandomValues(rnd);
        return crypto.subtle.digest('SHA-256', new TextEncoder().encode(_poRcvCanon_(poId, lines))).then(function (d) { return 'PORCV-UI2-' + hex(rnd) + '-' + hex(new Uint8Array(d)).slice(0, 16); });
    }
    // PG12R2-CANON-END
    // PG12R2 (m-5): after a precondition / identity refusal the page shows the CURRENT figures: Workspace -> the scoped read; Legacy -> a forced broad read
    function _poReloadFresh_() {
        if (_poEffectiveWorkspace()) { loadAndRender(); return; }
        if (window.KM.DB && typeof window.KM.DB.loadOperationDb === 'function') { window.KM.DB.loadOperationDb({ force: true }).then(renderFromDb).catch(renderFromDb); return; }
        loadAndRender();
    }
    function _poIsPreconditionRefusal_(e) { var c = String((e && e.code) || ''); return !!(e && e.kmServerAnswered) && (c.indexOf('PO_RECEIPT_PRECONDITION_') === 0 || c.indexOf('PO_RECEIPT_REQUEST_IDENTITY_') === 0); }
    function _poNewOpId_() {
        try { if (typeof crypto !== 'undefined' && crypto && typeof crypto.randomUUID === 'function') return 'PORCV-UI-' + crypto.randomUUID().replace(/-/g, ''); } catch (e) {}
        var r = ''; for (var i = 0; i < 4; i++) r += ('0000000' + Math.floor(Math.random() * 0x100000000).toString(16)).slice(-8);
        return 'PORCV-UI-' + Date.now().toString(16) + r;
    }

    // R71-FE-3 (small-6 13_): a PO write refused because a receipt's PO header is not yet written. Zero writes. The page names the receipt
    // that must be resent first and NEVER retries the refused write itself. Held in this tab with the named key -> offer the resend with the SAME
    // key and lines (it cannot be counted twice); otherwise -> reload. STATE_UNKNOWN -> reload, nothing retried. Returns true when handled.
    function _poHeaderGate_(id, e, what) {
        var code = e && e.serverCode;
        if (code === 'PO_RECEIPT_HEADER_STATE_UNKNOWN') {
            alert('Not changed - the receipt evidence of this PO could not be read (' + ((e.data && e.data.why) || 'unknown') + '). Nothing was written and nothing was retried. Reload the page, then try again.');
            loadAndRender(); return true;
        }
        if (code !== 'PO_RECEIPT_HEADER_PENDING') return false;
        var d = e.data || {};
        var op = _poRcvPending_(id), key = d.receipt_key || '';
        var head = 'Not changed - receipt ' + key + ' on this PO was cut off before the PO header was written. Nothing was written; your ' + what + ' was NOT retried.';
        if (d.lines_carry_it === false) { alert(head + String.fromCharCode(10, 10) + 'Its lines do not carry it either: ask the owner to review this PO before anything else is changed.'); loadAndRender(); return true; }
        if (op && op.key && op.key === key) {
            if (confirm(head + String.fromCharCode(10, 10) + 'This tab still holds that receipt. Resend it now with the SAME id and the same lines (it cannot be counted twice)? Then do your ' + what + ' again.')) _poResendHeld_(id);
            else loadAndRender();
            return true;
        }
        alert(head + String.fromCharCode(10, 10) + 'That receipt is not held in this tab. Reload this page; the tab that entered it (or the owner) must resend it first. Then do your ' + what + ' again.');
        loadAndRender(); return true;
    }
    // the held receipt of this PO, resent with its SAME key and lines (only from the header-pending offer above)
    function _poResendHeld_(id) {
        var op = _poRcvPending_(id); if (!op || !op.key) { loadAndRender(); return; }
        var key = id + ':receive'; if (!_poBeginCmd(key, null, true)) return;   // REV19: offered from inside the ending command on this PO
        window.KM.DB.receivePurchaseOrderLines({ purchase_order_id: id, lines: op.lines, actor: 'operation-system', idempotency_key: op.key })
            .then(function (d) { _poRcvHold_(id, null); _poEndCmd(key, null); _poRcvRecorded_(op.key, d); loadAndRender(); })
            .catch(function (e) {
                var cls_ = _poRcvClass_(e), answered = cls_ !== 'NOANSWER', unproven = cls_ === 'HOLD' || cls_ === 'GATE';   // R71-FE-4: a HELD receipt stays held on a gate refusal
                var released_ = _poHeldReleasedBy_(e);   // R71-FE-5 (F-1): a held receipt is released only by an outcome-proving refusal
                if (released_) _poRcvHold_(id, null);
                _poEndCmd(key, null);
                alert('The resend of receipt ' + op.key + ' did not complete: ' + (e && e.message ? e.message : e) + (released_ ? '' : String.fromCharCode(10) + 'Receipt STILL HELD in this tab: resend it again later with the SAME id and quantities (' + _poHeldText_(op) + ') before changing this PO.'));
                if (_poIsPreconditionRefusal_(e)) _poReloadFresh_(); else loadAndRender();   // PG12R2 (m-5)
            });
    }
    // R71-FE-3: a same-key resend that completed the missing PO header is RECORDED (said once; the hold is already released by the caller)
    function _poRcvRecorded_(rkey, d) {
        if (d && d.server_code === 'PO_RECEIPT_HEADER_COMPLETED') alert('Receipt ' + rkey + ' is recorded: its lines were already saved and the PO header is now completed. Nothing was counted twice.');
    }

    // R71-FE-4 (review N-1): what a server answer to a receipt means for its HOLD.
    //   HOLD      the answer is about THIS key and uncertain (OUTCOME_UNKNOWN / PARTIALLY_RECORDED), or LINE_UNRESOLVED / STOCK_BOOKS_UNKNOWN
    //             without a proven zero write -> keep it; any retry resends the SAME key and lines
    //   GATE      a pre-write refusal of the books gate (RECEIPT_UNRESOLVED, PO_RECEIPT_HEADER_*, or a gate answer with zero_write === true):
    //             nothing of THIS receipt was posted -> a NEW receipt is discarded (never resent later under its old quantities)
    //   SETTLED   any other server answer;  NOANSWER  no server answer (network / timeout / non-JSON) -> keep it
    function _poRcvClass_(e) {
        if (!(e && e.kmServerAnswered)) return 'NOANSWER';
        var c = String(e.code || ''), d = e.data || {}, zw = d.zero_write === true || e.stage === 'gate';
        if (c === 'PO_RECEIPT_OUTCOME_UNKNOWN' || c === 'PO_RECEIPT_PARTIALLY_RECORDED') return 'HOLD';
        if (c === 'PO_RECEIPT_RECEIPT_UNRESOLVED' || c.indexOf('PO_RECEIPT_HEADER_') === 0) return 'GATE';
        if (c === 'PO_RECEIPT_LINE_UNRESOLVED' || c === 'PO_RECEIPT_STOCK_BOOKS_UNKNOWN') return zw ? 'GATE' : 'HOLD';
        return 'SETTLED';
    }
    // R71-FE-5 (review F-1): the ONLY refusals that release a receipt this tab already HOLDS (a success always does). A refusal of the RESEND
    // proves nothing about the ORIGINAL attempt unless it says what the books hold: 13_ (r71-int-2) l.2887 IDEMPOTENCY_KEY_CONTENT_MISMATCH (the
    // key is posted with other content) and l.2899 RECORDED_STATUS_STALE (data.already_recorded: the receipt is on the books). Lock busy,
    // EVIDENCE_READ_FAILED, any other zero-write and any unknown shape keep the hold (same key, same lines).
    function _poHeldReleasedBy_(e) {
        var c = String((e && e.code) || '');
        // PG12R2: PRECONDITION_* / REQUEST_IDENTITY_UNBOUND are answered only after the in-lock ledger read found this key NOT recorded (receipt_key_recorded false).
        // REQUEST_IDENTITY_MISMATCH is answered before any read, so it proves nothing about the original: the hold is KEPT.
        return !!(e && e.kmServerAnswered) && (c === 'PO_RECEIPT_IDEMPOTENCY_KEY_CONTENT_MISMATCH' || (c === 'PO_RECEIPT_RECORDED_STATUS_STALE' && !!(e.data && e.data.already_recorded === true)) ||
            ((c.indexOf('PO_RECEIPT_PRECONDITION_') === 0 || c === 'PO_RECEIPT_REQUEST_IDENTITY_UNBOUND') && !!(e.data && e.data.receipt_key_recorded === false)));
    }
    function _poHeldText_(op) { return ((op && op.lines) || []).map(function (l) { return String(l.purchase_order_line_id) + ' x ' + String(l.receive_qty); }).join(', '); }

    function confirmReceive(id) {
        var overlay = document.getElementById('po-modal');
        if (!overlay) return;
        var lines = [], invalid = null;
        overlay.querySelectorAll('.po-rcv-input').forEach(function (inp) {
            if (invalid) return;
            var unreceived = num(inp.getAttribute('data-unreceived'));
            var v = inp.value === '' ? 0 : parseFloat(inp.value);
            if (isNaN(v) || v < 0) { invalid = 'Receive Qty must be 0 or a positive number.'; return; }
            if (v > unreceived) { invalid = 'Receive Qty cannot exceed Unreceived Qty (' + unreceived.toLocaleString() + ').'; return; }
            if (v > 0) lines.push({ purchase_order_line_id: inp.getAttribute('data-line'), receive_qty: v,   // PG12R2: the line state this receipt was entered against
                expected_completed_qty: num(inp.getAttribute('data-completed')), expected_line_updated_at: String(inp.getAttribute('data-updated') || '') });
        });
        var op = _poRcvPending_(id), wasHeld_ = !!op;   // R71-FE-4: a gate refusal discards only a NEW receipt
        if (op) {
            // The previous receipt on this PO is unanswered: only that exact operation may be sent, to settle it.
            if (JSON.stringify(op.lines) !== JSON.stringify(lines) &&
                !confirm((op.unproven ? 'The previous receipt on this PO is NOT CONFIRMED (' + op.unproven + ') - do not re-enter it; ask the owner to review. It will be sent again ' :
                    'The previous receipt on this PO got no answer, so it may already be recorded. It will be sent again ') +
                    'exactly as it was (same lines, same quantities, same id) to find out; it cannot be counted twice. ' +
                    'Enter a different receipt after that. Sent now: ' + _poHeldText_(op) + ' - the quantities on screen are NOT sent.')) return;   // R71-FE-4: the HELD qty
        } else {
            if (invalid) { alert(invalid); return; }
            if (!lines.length) { alert('Enter a Receive Qty greater than 0 on at least one line.'); return; }
            op = null;   // PG12R2 (m-1): minted below - the key binds this exact content
        }
        var btn = overlay.querySelector('.pc-btn--primary'), key = id + ':receive';
        if (!_poBeginCmd(key, btn)) return;   // in-flight → suppress the duplicate write
        (op ? Promise.resolve(op) : _poBindKey_(id, lines).then(function (k) { return { key: k, lines: lines }; })).then(function (o) { op = o; _poSendHeldOrNew_(); },
            function (eK) { _poEndCmd(key, btn); alert('This browser cannot make a receipt key (' + (eK && eK.message ? eK.message : eK) + '). Nothing was received.'); });
        function _poSendHeldOrNew_() {
        _poRcvHold_(id, op);
        window.KM.DB.receivePurchaseOrderLines({ purchase_order_id: id, lines: op.lines, actor: 'operation-system',
            idempotency_key: op.key })
            .then(function (d) { _poRcvHold_(id, null); _poEndCmd(key, btn); closeModal(); _poRcvRecorded_(op.key, d); loadAndRender(); })   // R71-FE-3: HEADER_COMPLETED = recorded
            .catch(function (e) {
                var answered = !!(e && e.kmServerAnswered);
                // FE-RECEIPT-1 (candidate): the server answers these when it cannot PROVE the outcome (13_ PO13 r3). Such an answer does not settle
                // the pending operation: the hold is KEPT, so any retry resends the SAME key and lines, and no new receipt is minted for this PO here.
                // R71-FE-4 (review N-1): only an uncertain answer about THIS key is held; a gate refusal proves this receipt was not posted
                var cls_ = _poRcvClass_(e), unproven = cls_ === 'HOLD';
                // R71-FE-5 (F-1): a NEW receipt keeps the fe-4 rules; a HELD one is released only by _poHeldReleasedBy_
                if (wasHeld_ ? _poHeldReleasedBy_(e) : (cls_ === 'SETTLED' || cls_ === 'GATE')) _poRcvHold_(id, null);
                _poEndCmd(key, btn);
                if (_poIsPreconditionRefusal_(e)) {   // PG12R2 (m-5): stale / identity -> nothing posted for THIS request; never retried automatically
                    alert('This receipt was NOT posted (' + e.code + '). ' + (e && e.message ? e.message : '') + String.fromCharCode(10) +
                        (_poRcvPending_(id) ? 'The receipt this tab holds (' + _poHeldText_(op) + ') stays held; its SAME id is resent later.' : 'The quantities you typed were NOT kept. The PO now shows its current figures; enter a receipt only for what is still due.'));
                    closeModal(); _poReloadFresh_(); return; }
                if (answered && e.code === 'PO_RECEIPT_LINE_STAMP_IN_FUTURE') {   // JR2 (review J-M1): a line stamp ahead of the clock - not posted, not retried
                    alert('This receipt was NOT posted (PO_RECEIPT_LINE_STAMP_IN_FUTURE). ' + (e && e.message ? e.message : '') + String.fromCharCode(10) +
                        'Do not send it again now: ask the owner to review the updated_at of the PO line named above. ' +
                        (_poRcvPending_(id) ? 'The receipt this tab holds (' + _poHeldText_(op) + ') stays held; its SAME id is resent later.' : 'The quantities you typed were NOT kept.'));
                    closeModal(); loadAndRender(); return; }
                if (cls_ === 'GATE') {
                    alert('This receipt was NOT posted (' + e.code + '). An existing receipt on this PO must be resolved first. ' + (e && e.message ? e.message : '') +
                        (wasHeld_ ? String.fromCharCode(10) + 'The receipt this tab holds (' + _poHeldText_(op) + ') stays held; its SAME id is resent later.' : String.fromCharCode(10) + 'Nothing is kept for it: enter it again once the existing receipt is resolved.'));
                    closeModal(); loadAndRender(); return; }
                if (wasHeld_ && cls_ !== 'HOLD' && !_poHeldReleasedBy_(e)) {   // R71-FE-5 (F-1): e.g. lock busy on the resend - the ORIGINAL outcome is still unknown
                    alert('Receipt STILL HELD - not settled. The receipt this tab holds (' + op.key + ': ' + _poHeldText_(op) + ') was not answered for good (' + ((e && (e.code || e.message)) || 'no answer') + '). ' +
                        'Press Confirm again later: the SAME receipt (same id, same quantities) is resent; it cannot be counted twice. Do not enter it again as a new receipt.');
                    return; }
                if (unproven) { op.unproven = e.code; _poRcvHold_(id, op);
                    alert('Receipt NOT CONFIRMED - do not re-enter it. The server could not prove whether this receipt is recorded (' + e.code + '). ' +
                        'Ask the owner to review this PO and its factory stock. If you press Confirm again, the SAME receipt is resent (it cannot be counted twice).');
                    closeModal(); loadAndRender(); return; }
                alert('Receive failed: ' + (e && e.message ? e.message : e) + (answered ? '' :
                    '\nThe server did not answer, so this receipt may already be recorded. Confirm again to resend the same receipt and find out.'));
                if (answered && e.code === 'PO_RECEIPT_IDEMPOTENCY_KEY_CONTENT_MISMATCH') { closeModal(); loadAndRender(); }
            });
        }
    }

    // ========================================
    // Edit modal (Save on Draft / Update on In Production) — the ONLY editing path (§3.4).
    // Edits Production Timeline dates + Payment + Note; persists via updatePurchaseOrderHeader.
    // ========================================
    var PAYMENT_STATUS_OPTS = ['unpaid', 'partial', 'paid'];
    function edit(id) {
        var m = modelById(id);
        if (!m) { alert('Purchase order not found.'); return; }
        var o = m.o;
        closeModal();
        function dateRow(field, label, val) {
            // REV19: a stored value that is not a date is named (and Save refuses to blank it), never shown as an empty date.
            var d = _poDateInfo_(val);
            return '<div class="po-field-row"><span class="po-field-label">' + label + '</span>' +
                '<input type="date" class="pc-input po-edit" data-f="' + field + '" data-label="' + esc(label) + '" value="' + esc(d.value) + '"' +
                (d.invalid ? ' data-stored-invalid="' + esc(d.raw) + '"' : '') + '>' +
                (d.invalid ? '<span class="po-date-invalid">Stored value "' + esc(d.raw) + '" is not a valid date. Enter the correct date (it is not cleared automatically).</span>' : '') +
                '</div>';
        }
        function numRow(field, label, val) {
            var v = numVal(val);
            return '<div class="po-field-row"><span class="po-field-label">' + label + '</span>' +
                '<input type="number" step="0.01" min="0" class="pc-input po-edit" data-f="' + field + '" value="' + (v === '' ? '' : v) + '"></div>';
        }
        var cur = String(o.paymentStatus || '').trim().toLowerCase();
        var opts = PAYMENT_STATUS_OPTS.slice();
        if (cur && opts.indexOf(cur) === -1) opts.unshift(cur);
        var statusRow = '<div class="po-field-row"><span class="po-field-label">Payment Status</span>' +
            '<select class="pc-input po-edit" data-f="payment_status">' +
                '<option value=""' + (cur ? '' : ' selected') + '>--</option>' +
                opts.map(function (s) { return '<option value="' + esc(s) + '"' + (cur === s ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') +
            '</select></div>';
        var body =
            '<h5 class="po-edit-group">Production Timeline</h5>' +
            dateRow('inspection_date', 'Inspection Date', o.inspectionDate) +
            dateRow('expected_completion_date', 'Expected Completion', o.expectedCompletionDate) +
            dateRow('expected_ship_date', 'Expected Ship Date', o.expectedShipDate) +
            dateRow('supplier_expected_ready_date', 'Supplier Expected Ready', o.supplierExpectedReadyDate) +
            '<h5 class="po-edit-group">Factory Payment</h5>' +
            numRow('deposit_amount', 'Deposit', o.depositAmount) +
            numRow('balance_amount', 'Balance', o.balanceAmount) +
            numRow('paid_amount', 'Paid', o.paidAmount) +
            dateRow('deposit_due_date', 'Deposit Due Date', o.depositDueDate) +   // auto = order_date + 5 business days at Send PO; editable here
            statusRow +
            '<h5 class="po-edit-group">Factory Notes</h5>' +
            '<label class="po-field-row"><span class="po-field-label">Factory PO No</span><input type="text" maxlength="120" class="pc-input po-edit" data-f="po_no" value="' + esc(o.poNo || '') + '"></label>' +
            '<textarea class="pc-input po-edit" data-f="note" rows="4" placeholder="Factory notes…">' + esc(String(o.note || '')) + '</textarea>';
        openModal('Edit — ' + esc(m.poNo), body,
            '<button class="pc-btn pc-btn--default" onclick="poCloseModal()">Cancel</button>' +
            '<button class="pc-btn pc-btn--primary" onclick="poConfirmEdit(\'' + esc(id) + '\')">Save</button>');
    }

    // REV19: Save refuses (explicitly) instead of clearing: a stored non-date still untouched, or a half-typed date (badInput).
    function _poEditDateProblems_(overlay) {
        var out = [];
        overlay.querySelectorAll('input[type="date"].po-edit').forEach(function (el) {
            var label = el.getAttribute('data-label') || el.getAttribute('data-f');
            if (el.validity && el.validity.badInput) out.push(label + ': the date is incomplete or not a real date.');
            else if (el.hasAttribute('data-stored-invalid') && !String(el.value || '').trim()) {
                out.push(label + ': stored value "' + el.getAttribute('data-stored-invalid') + '" is not a valid date. Enter the correct date (it is not cleared automatically).');
            }
        });
        return out;
    }
    function _poEditReadbackMatches_(id, payload) {
        var m = modelById(id), raw = m && m.o && m.o.raw;
        if (!raw) return false;
        return Object.keys(payload).filter(function (k) { return k !== 'purchase_order_id' && k !== 'actor'; }).every(function (k) {
            if (!Object.prototype.hasOwnProperty.call(raw, k)) return false;
            var actual = String(raw[k] == null ? '' : raw[k]).trim(), wanted = String(payload[k]).trim();
            if (/_date$/.test(k)) return wanted ? toYMD(raw[k]) === toYMD(payload[k]) : actual === '';
            if (/_amount$/.test(k)) return !actual || !wanted ? actual === wanted : Number(raw[k]) === Number(payload[k]);
            return String(raw[k] == null ? '' : raw[k]).trim() === String(payload[k]).trim();
        });
    }
    function _poEditUnverified_(message) {
        var error = new Error(message); error.code = 'PO_HEADER_SAVE_UNVERIFIED'; error.kmServerAnswered = true; return error;
    }
    function confirmEdit(id) {
        var overlay = document.getElementById('po-modal');
        if (!overlay) return;
        var dateProblems = _poEditDateProblems_(overlay);
        if (dateProblems.length) { alert('Cannot save - fix these dates first:' + String.fromCharCode(10, 10) + dateProblems.join(String.fromCharCode(10))); return; }
        var payload = { purchase_order_id: id, actor: 'operation-system' };
        var any = false;
        overlay.querySelectorAll('.po-edit[data-f]').forEach(function (el) {
            payload[el.getAttribute('data-f')] = el.value;
            any = true;
        });
        if (!any) { alert('Nothing to save.'); return; }
        var btn = overlay.querySelector('.pc-btn--primary'), key = id + ':edit';
        if (!_poBeginCmd(key, btn)) return;   // in-flight → suppress the duplicate write
        return Promise.resolve().then(function () { return window.KM.DB.updatePurchaseOrderHeader(payload); })
            // F1-7M-B2-3: confirmEdit is STATUS-INVARIANT (edits dates/payment/note only, never order_status) → the PO
            // keeps its group/section/position, so a bounded single-PO readback + in-place merge is coherent. sendPo/
            // receive/cancel stay on the full loadAndRender readback (section-move / removal → not single-PO reconcilable).
            // REV19: the PO stays locked until the bounded readback has rendered (it was released before the readback).
            .then(function (result) {
                var fields = result && result.updated_fields || [];
                var missing = Object.keys(payload).filter(function (f) { return f !== 'purchase_order_id' && f !== 'actor' && fields.indexOf(f) < 0; });
                if (missing.length) throw _poEditUnverified_('Backend did not confirm these fields: ' + missing.join(', ') + '. Update the PO backend before retrying.');
                return _poBoundedReadback_(id).then(function () {
                    if (!_poEditReadbackMatches_(id, payload)) throw _poEditUnverified_('The saved PO could not be verified from the database. Check Status before retrying.');
                    closeModal(); _poEndCmd(key, btn);
                });
            })
            .catch(function (e) { if (_poUnknown_(id, e, 'Save')) { closeModal(); _poEndCmd(key, btn); return; } if (_poHeaderGate_(id, e, 'edit')) { closeModal(); _poEndCmd(key, btn); return; } _poEndCmd(key, btn); alert('Save failed: ' + (e && e.message ? e.message : e)); });   // R71-FE-3
    }

    // F1-7M-B2-3 · bounded post-write readback for a status-invariant PO edit: re-read ONLY the written PO
    // (filters.purchaseOrderId) and merge it in place, instead of the full up-to-2000-order workspace. Server stays
    // authoritative (fresh header+lines). Sequence-guarded via _poReadSeq (a newer full reload wins). On ANY failure or a
    // not-found bounded result, degrade to the full loadAndRender readback — fresh FULL data, never a silent stale.
    function _poBoundedReadback_(id) {
        if (!_poEffectiveWorkspace() || !(window.KM.api && typeof window.KM.api.getWorkspace === 'function')) return loadAndRender();
        var mySeq = ++_poReadSeq;
        return _poTrackRead_(Promise.resolve(window.KM.api.getWorkspace('purchaseOrder', { filters: { purchaseOrderId: id }, include: { summary: false, filterOptions: false, documents: true } })).then(function (env) {
            if (mySeq !== _poReadSeq) return _poLastRead;   // a newer read superseded this bounded readback
            if (env && env.success && _poReadModel && _poMergeOnePo_(id, window.KM.DB.adaptPurchaseOrderWorkspace(env.data))) {
                renderFromDb();
                return true;
            }
            return loadAndRender();   // not-found / no held model / adapt miss → fresh FULL readback (not stale)
        }).catch(function () { if (mySeq !== _poReadSeq) return _poLastRead; return loadAndRender(); }));
    }
    // Merge ONE PO's fresh order + lines into the held read-model (status-invariant → replace in place, position preserved).
    // Reference masters (skuDetails/warehouses) + the toolbar option universe are untouched. Returns false if the bounded
    // read did not contain the PO (→ caller degrades to full readback).
    function _poMergeOnePo_(id, bounded) {
        if (!_poReadModel || !bounded) return false;
        var one = (bounded.orders || []).filter(function (o) { return String(o.purchaseOrderId) === String(id); })[0];
        if (!one) return false;
        var orders = _poReadModel.orders || [], idx = -1;
        for (var i = 0; i < orders.length; i++) { if (String(orders[i].purchaseOrderId) === String(id)) { idx = i; break; } }
        if (idx >= 0) orders[idx] = one; else orders.push(one);
        _poReadModel.orders = orders;
        _poReadModel.lines = (_poReadModel.lines || []).filter(function (l) { return String(l.purchaseOrderId) !== String(id); })
            .concat((bounded.lines || []).filter(function (l) { return String(l.purchaseOrderId) === String(id); }));
        return true;
    }

    // ---- shared modal (reuses .pc-modal) ----
    function openModal(title, bodyHtml, footHtml) {
        closeModal();
        var overlay = document.createElement('div');
        overlay.id = 'po-modal';
        overlay.className = 'pc-modal-overlay';
        overlay.innerHTML =
            '<div class="pc-modal">' +
                '<div class="pc-modal__head"><h3>' + title + '</h3>' +
                    '<button class="pc-modal__close" onclick="poCloseModal()">×</button></div>' +
                '<div class="pc-modal__body">' + bodyHtml + '</div>' +
                '<div class="pc-modal__foot">' + footHtml + '</div>' +
            '</div>';
        overlay.addEventListener('click', function (e) { if (e.target === overlay) closeModal(); });
        document.body.appendChild(overlay);
    }
    function closeModal() { var m = document.getElementById('po-modal'); if (m) m.remove(); }

    // ---- draft actions (existing handlers only; never fake success) ----
    function save(id) { edit(id); }
    function update(id) { edit(id); }

    function _poSendLockMessage_(env) {
        if (!env || env.stage !== 'lock' || env.zero_write !== true) return '';
        if (env.code === 'PO_LOCK_UNAVAILABLE') return env.client_lock_retries > 0
            ? 'Send PO could not get the shared server lock after a bounded wait. The last attempt did not start; no further attempts will be sent.\n\nAnother update is still busy. Check server activity before trying again.'
            : 'Another update held the shared server lock. This request did not start and was not automatically retried.\n\nWait briefly, then press Send PO once. If this keeps happening, check server activity.';
        if (env.code === 'PO_LOCK_ERROR') return 'Send PO could not check the shared lock. No document preparation was started.\n\nCheck server status before trying again.';
        return '';
    }

    function _poCanWaitForLock_(env) {
        return !!(env && env.success === false && env.stage === 'lock' && env.code === 'PO_LOCK_UNAVAILABLE' &&
            env.zero_write === true && env.retryable === true &&
            (env.writes_performed === undefined || env.writes_performed === 0) &&
            !env.document_generation && !env.document_id && !env.partial_file_id &&
            (!env.data || (!env.data.document_generation && !env.data.document_id && !env.data.partial_file_id && env.data.zero_write !== false)) &&
            (env.files_created === undefined || env.files_created === 0));
    }

    // Continue only a confirmed pre-start refusal, never a document attempt or an unknown outcome.
    function _poIssueWithLockWait_(payload, progress) {
        var frozen = JSON.stringify(payload), retries = 0;
        progress = typeof progress === 'function' ? progress : function () { return false; };
        function answer(res, error, rejected) {
            var env = rejected ? error && error.envelope : res;
            if (_poCanWaitForLock_(env) && retries < 2 && progress('Waiting...') !== false) {
                var delay = ++retries * 1200;
                return new Promise(function (resolve) { setTimeout(resolve, delay); }).then(function () {
                    if (progress('Sending...') === false) return finish();
                    return dispatch();
                });
            }
            return finish();
            function finish() {
                if (env && env.code === 'PO_LOCK_UNAVAILABLE' && retries > 0) {
                    var noted = Object.assign({}, env, { client_lock_retries: retries });
                    if (rejected) error.envelope = noted; else res = noted;
                }
                if (rejected) throw error;
                return res;
            }
        }
        function dispatch() {
            return Promise.resolve().then(function () {
                return window.KM.DB.updatePurchaseOrderStatus(JSON.parse(frozen));
            }).then(function (res) { return answer(res, null, false); }, function (e) { return answer(null, e, true); });
        }
        return dispatch();
    }

    function _poSendProgress_(key, label) {
        var entity = _poEntity_(key), active = _poInFlightCmds[entity];
        var card = document.getElementById('po-card-' + String(key).slice(0, -6));
        if (!active || active.ending || !card || card.getAttribute('data-status') !== 'draft') return false;
        active.label = label;
        if (active.btn) _poMark_(active.btn, active, true);
        _poApplyLocks_();
        return true;
    }

    function sendPo(id, btn) {
        var card = document.getElementById('po-card-' + id);
        var status = card ? String(card.getAttribute('data-status') || '') : '';
        if (status !== 'draft') {
            alert('Send PO applies to a Draft PO. This PO is already "' + (PO_STATUS_LABEL[status] || status) + '".');
            return;
        }
        if (!confirm('Send / issue this PO to the supplier?\n\nThe Purchase Order document is generated first; the PO moves to In Production (order_status: issued) only if it succeeds. No email is sent.')) return;
        var key = id + ':issue';
        if (!_poBeginCmd(key, btn)) return;   // in-flight → suppress the duplicate write (status precheck reads DOM, unchanged until readback)
        _poIssueWithLockWait_({ purchase_order_id: id, transition: 'issue', actor: 'operation-system' }, function (label) { return _poSendProgress_(key, label); })
            .then(function (res) {
                var lockMessage = _poSendLockMessage_(res);
                if (lockMessage) { _poEndCmd(key, btn); alert(lockMessage); return; }
                // F1-7N-FB-1B §C — the required PO document is a HARD gate. On failure the PO is still Draft and
                // nothing was written, so say exactly that instead of a generic error.
                if (res && res.success === false && res.stage === 'document_generation') {
                    var dg = res.document_generation || {};
                    var miss = (dg.missing || []).slice(0, 6).map(function (m) { return (m && (m.placeholder || m.field)) || ''; }).filter(Boolean).join(', ');
                    alert('Send PO blocked — the Purchase Order document could not be produced.\n\n' +
                        'Reason: ' + (dg.reason || 'unknown') + '\n' +
                        (miss ? 'Missing fields: ' + miss + '\n' : '') +
                        (dg.configuration_required ? 'Fix in Admin › Document Templates.\n' : '') +
                        '\nThe PO remains Draft. No status was written and no email was sent.');
                }
                loadAndRender();
                _poEndCmd(key, btn);   // REV19: released after this readback has rendered
            })
            .catch(function (e) {
                _poEndCmd(key, btn);
                if (_poUnknown_(id, e, 'Send PO')) return;   // REV19: no answer is never "not sent"
                // F1-7N-FB-3A §I — THE fix for "Send PO failed: … could not be produced." updatePurchaseOrderStatus
                // signals failure by throwing, so the resolve-path branch above never saw the envelope. It is now
                // attached to the Error, and the blocked-document case is rendered here with its real cause: the
                // stage that blocked, the reason code, the unresolved required placeholders, whether the fix is
                // configuration, and whether a retry can help. The PO is still Draft either way.
                if (_poHeaderGate_(id, e, 'Send PO')) return;   // R71-FE-3: zero writes, never retried here
                var env = (e && e.envelope) || null;
                var lockMessage = _poSendLockMessage_(env);
                if (lockMessage) { alert(lockMessage); return; }
                if (env && env.stage === 'document_generation') {
                    var dg = env.document_generation || {};
                    var missing = (dg.missing || []).map(function (m) { return (m && (m.placeholder || m.field)) || String(m || ''); }).filter(Boolean);
                    alert('Send PO blocked — the required Purchase Order document could not be produced.\n' +
                        '\nBlocking stage : ' + (env.document_stage || dg.stage || 'unknown') +
                        '\nReason code    : ' + (dg.reason_code || dg.reason || 'unknown') +
                        (dg.template_error ? ('\nTemplate       : ' + dg.template_error) : '') +
                        (missing.length ? ('\nUnresolved required field(s): ' + missing.slice(0, 8).join(', ') + (missing.length > 8 ? (' … +' + (missing.length - 8)) : '')) : '') +
                        (dg.drive_reason ? ('\nDrive          : ' + dg.drive_reason) : '') +
                        (dg.configuration_required ? '\n\nThis is a CONFIGURATION problem — fix it in Admin \u203A Document Templates.' : '') +
                        (dg.retryable === false ? '\nRetry will not help until the cause above is resolved.' : '') +
                        '\n\nThe PO remains Draft. No issue status was written and no email was sent.' +
                        (env.document_stage === 'prepare' && dg.configuration_required ? '\nRetry will not help until this required field or its configured default can be resolved.' : '\nAn attempt record or partial files may exist; check document status before retrying.') +
                        '\n\nFor the full picture run TEMP_DOCUMENT_DIAGNOSE_PURCHASE_ORDER (or document.diagnostic.purchaseOrder) ' +
                        'with this purchase_order_id — it reports the template, every unresolved placeholder, Drive readiness, ' +
                        'the folder authority and the exact blocking stage, read-only.');
                    return;
                }
                alert('Send PO failed: ' + (e && e.message ? e.message : e));
            });
    }

    function cancel(id, btn) {
        if (!confirm('Cancel this PO? It will be kept in the database.')) return;
        var key = id + ':cancel';
        if (!_poBeginCmd(key, btn)) return;   // in-flight → suppress the duplicate write
        window.KM.DB.updatePurchaseOrderStatus({ purchase_order_id: id, transition: 'cancel', actor: 'operation-system' })
            .then(function () { loadAndRender(); _poEndCmd(key, btn); })   // REV19: released after this readback has rendered
            .catch(function (e) { _poEndCmd(key, btn); if (_poUnknown_(id, e, 'Cancel PO')) return; if (_poHeaderGate_(id, e, 'cancel')) return; alert('Cancel failed: ' + (e && e.message ? e.message : e)); });   // R71-FE-3
    }

    // ---- selectors / pagination ----
    function setFactory(k) { state.factory = k; state.page = 1; renderFromDb(); }
    function setSeries(v) { state.series = v; state.page = 1; renderFromDb(); }
    function setPo(v) { state.po = v; state.page = 1; renderFromDb(); }
    function goPage(p) { state.page = Math.max(1, p); renderFromDb(); }

    // ---- markup ensure + lifecycle ----
    function ensureMarkup() {
        if (document.getElementById('purchase-order-overview-section')) return Promise.resolve(true);
        if (window.KM && window.KM.partialLoader && window.KM.partialLoader.loadPartial) {
            return window.KM.partialLoader
                .loadPartial('purchase-order-overview', 'assets/html/pages/purchase-order-overview.html?v=po-main-release-20261209-v1', '#purchase-order-overview-mount')
                .then(function () { return true; })
                .catch(function (err) { console.warn('[PurchaseOrderOverview] partial load failed:', err); return false; });
        }
        return Promise.resolve(false);
    }

    // Expose inline handlers.
    window.poToggleCard = toggleCard;
    window.poSave = save;
    window.poSendPo = sendPo;
    window.poCancel = cancel;
    window.poUpdate = update;
    window.poReceive = receive;
    window.poConfirmReceive = confirmReceive;
    window.poConfirmEdit = confirmEdit;
    window.poCloseModal = closeModal;
    window.poSetFactory = setFactory;
    window.poSetSeries = setSeries;
    window.poSetPo = setPo;
    window.poGoPage = goPage;
    window.initPurchaseOrderOverviewPage = loadAndRender;
    // S7-R2B1 — the shared panel's Retry cannot know how to re-read THIS page. Register the bounded single-PO
    // readback (already asks documents: true; degrades to loadAndRender on a miss) as this type's refresh.
    if (typeof window.shRegisterDocumentRefresh === 'function') {
        window.shRegisterDocumentRefresh('purchase_order', function (poId) { _poBoundedReadback_(poId); });
    }

    if (window.KM && window.KM.lifecycle) {
        KM.lifecycle.register('purchase-order-overview-section', {
            mount: function () {
                ensureMarkup().then(function () {
                    var sec = document.getElementById('purchase-order-overview-section');
                    if (sec) sec.classList.add('active');
                    state = { factory: 'all', series: 'all', po: 'all', page: 1 };
                    loadAndRender();
                });
            },
            unmount: function () { closeModal(); }
        });
    }
})();
