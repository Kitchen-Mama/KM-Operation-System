// ========================================
// Request Order Draft (Procurement Planning Draft) — Procurement Layer Phase 1
// Reads request_orders / request_order_lines via KM.DB. Card + expand UI with the
// Draft / Pending Approval / Approved workflow. API-ready: all writes go through
// KM.DB.* and reload the DB; sessionStorage is used only as a working-draft recovery
// for the manual-create modal (never as the final source of truth).
// See docs/planning/REQUEST_ORDER_AND_PURCHASE_ORDER_SPEC.md.
// ========================================

(function () {
    'use strict';

    // ---- helpers ----
    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    function num(v) { var n = parseFloat(v); return isNaN(n) ? 0 : n; }
    function money(v, cur) {
        if (v === '' || v == null || isNaN(parseFloat(v))) return '--';
        return (cur ? esc(cur) + ' ' : '') + Number(v).toLocaleString(undefined, { maximumFractionDigits: 2 });
    }
    function dash(v) { var s = String(v == null ? '' : v).trim(); return s ? esc(s) : '--'; }
    function createdDate(v) {
        var raw = String(v == null ? '' : v).trim();
        // Legacy unzoned timestamps are local dates; zoned instants use the Taipei date helper.
        var local = /^(\d{4}-\d{2}-\d{2})[T ](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?$/.exec(raw);
        return dash(_roDateInputValue_(local ? local[1] : raw).value);
    }

    function useDb() {
        // F1-7M-B2-HOTFIX (Shape-2 cold-start): cloud eligibility INDEPENDENT of whether the broad _opDbCache is primed
        // (F1-7L zero-prime). The canonical read is the scoped requestOrder workspace (getWorkspace via
        // _roDraftEffectiveWorkspace / workspaceApiActive('requestOrder'), cache-independent); the legacy kill-switch path
        // loads the broad cache on demand. The former isCloudWriteEnabled() gate required getDataSourceMode()==='google-sheet'
        // (== broad cache already loaded), never true on a cold F1-7L session → the "Demo mode — connect the Operation DB"
        // banner. isScopedReadEligible() (API configured AND not explicit mock) is the shared cache-independent posture and
        // also correctly gates the create/manage write actions (a write POST works whenever configured). Mock/unconfigured
        // → banner preserved.
        return !!(window.KM && window.KM.DB && typeof window.KM.DB.isScopedReadEligible === 'function' &&
            window.KM.DB.isScopedReadEligible() && window.KM.DB.getRequestOrders);
    }

    var RO_RECOVERY_LABEL = '已核准、轉PO待完成';   // REV19 4.2: Approved, the Purchase Order is not created yet
    var RO_STATUS_LABEL = {
        draft: 'Draft', pending_approval: 'Pending Approval', approved: 'Approved',
        converted_to_po: 'Converted to PO', cancelled: 'Cancelled'
    };

    // Canonical company list. In Manual Allocation Mode a Draft row ALWAYS renders these three editable
    // inputs (missing company = 0), independent of which request_order_lines / _sources already exist.
    var RO_CANON_COMPANIES = ['KM', 'ResUS', 'ResTW'];

    // Per-card request_order_lines cache (id -> lines), used as the Company Allocation popup fallback
    // when request_order_line_sources has no rows for a SKU/company.
    var roLinesCache = {};
    var roDecisionReads = {};
    // Unsaved cancellation intent is separate from persisted line_status and uses original line identities.
    var roPendingCancels = {};
    function pendingCancelEntries(id) { return Object.keys(roPendingCancels[id] || {}).map(function (k) { return roPendingCancels[id][k]; }); }
    function pendingCancelKey(sku, bucket) { return JSON.stringify([sku,bucket]); }
    function pendingLineSignature(lines) {
        return JSON.stringify(lines.map(function (l) { return [l.requestOrderLineId,l.requestOrderId,l.sku,l.requestBucket,companyOf(l),l.requestMonth,Number(l.approvedQty),Number(l.requestedQty)]; }).sort(function (a,b) { return String(a[0]).localeCompare(String(b[0])); }));
    }
    function pendingSourceSignature(lines) {
        var ids = lines.map(function (l) { return l.requestOrderLineId; });
        return JSON.stringify(_roGetLineSources().filter(function (s) { return ids.indexOf(s.requestOrderLineId) >= 0; }).map(function (s) {
            return JSON.stringify(Object.keys(s).sort().map(function (k) { return [k,s[k]]; }));
        }).sort());
    }
    function pendingPreviewHeld(id) {
        if (_roBusy_(id)) return true;
        if (!_roNeedsReadback['ro:' + id]) return false;
        cancelProgress(id,'上次 Save 結果尚未確認。請先按 Save 核對目前資料；此時不新增或撤回標記。');
        return true;
    }
    function pendingGroupLines(id, entry) {
        return (roLinesCache[id] || []).filter(function (l) { return l.requestOrderId === id && l.sku === entry.sku && l.requestBucket === entry.bucket && l.lineStatus !== 'cancelled'; });
    }
    function isPendingLine(id, line) {
        var entry = (roPendingCancels[id] || {})[pendingCancelKey(line.sku,line.requestBucket)];
        return !!(entry && !entry.conflict && entry.ids.indexOf(line.requestOrderLineId) >= 0);
    }
    function isPendingRow(id, row) {
        var entry = (roPendingCancels[id] || {})[pendingCancelKey(row.getAttribute('data-sku'),row.getAttribute('data-bucket'))];
        return !!(entry && !entry.conflict);
    }
    function syncPendingCancellations() {
        Object.keys(roPendingCancels).forEach(function (id) {
            var order = _roGetOrders().find(function (o) { return o.requestOrderId === id; });
            roLinesCache[id] = _roGetLines().filter(function (l) { return l.requestOrderId === id; });
            pendingCancelEntries(id).forEach(function (entry) {
                var held = roLinesCache[id].filter(function (l) { return entry.ids.indexOf(l.requestOrderLineId) >= 0; });
                if (held.length === entry.ids.length && pendingLineSignature(held) === entry.signature && held.every(function (l) { return l.lineStatus === 'cancelled'; })) {
                    delete roPendingCancels[id][pendingCancelKey(entry.sku,entry.bucket)];
                } else {
                    var active = pendingGroupLines(id,entry);
                    entry.conflict = !order || order.status !== 'draft' || pendingLineSignature(active) !== entry.signature || pendingSourceSignature(active) !== entry.sourceSignature;
                }
            });
            if (!pendingCancelEntries(id).length) delete roPendingCancels[id];
        });
    }
    function pendingCancelPreview(id, referencesOnly) {
        var card = document.getElementById('ro-card-' + id); if (!card) return;
        var entries = pendingCancelEntries(id), banner = card.querySelector('.ro-pending-cancels');
        if (!banner) { banner = document.createElement('div'); banner.className = 'ro-pending-cancels'; banner.setAttribute('role','status'); card.querySelector('.sp-card-details').prepend(banner); }
        banner.hidden = !entries.length;
        banner.innerHTML = entries.length ? '<strong>待儲存取消 ' + entries.length + ' 項</strong><span>按上方 Save 才生效</span><ul>' + entries.map(function (e) {
            return '<li><span>' + esc(e.sku + ' · ' + e.bucket) + (e.conflict ? '（來源已變，請撤回後重新選擇）' : '') + '</span><button type="button" class="sp-btn ro-cancel-undo" data-card="' + esc(id) + '" data-sku="' + esc(e.sku) + '" data-bucket="' + esc(e.bucket) + '" data-km-entity="ro:' + esc(id) + '" data-km-cmd="undo-cancel" onclick="roUndoSkuCancel(this)" title="撤回取消" aria-label="撤回 ' + esc(e.sku + ' ' + e.bucket) + ' 的取消">&#8630;</button></li>';
        }).join('') + '</ul>' : '';
        card.querySelectorAll('.ro-tier tr[data-rk]').forEach(function (row) { row.hidden = isPendingRow(id,row); });
        var host = card.querySelector('[data-ro-details]'), data = host && host._roDecisionData;
        if (data) {
            var targets = decisionTargets(id);
            var responses = targets.map(function (target) { var i = data.targets.findIndex(function (t) { return ['company','country','marketplace','sku'].every(function (k) { return t[k] === target[k]; }); }); return data.results[i] || null; });
            host.innerHTML = (targets.length ? decisionTable(targets,responses,id) : '本次預覽沒有保留的站點申請') + manualDecisionNote(id);
        }
        recomputeCard(id, referencesOnly);
    }
    function undoSkuCancel(button) {
        var id = button.getAttribute('data-card'); if (pendingPreviewHeld(id)) return;
        if (roPendingCancels[id]) delete roPendingCancels[id][pendingCancelKey(button.getAttribute('data-sku'),button.getAttribute('data-bucket'))];
        pendingCancelPreview(id);
    }
    if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('beforeunload', function (e) {
        if (!Object.keys(roPendingCancels).some(function (id) { return pendingCancelEntries(id).length; }) && !Object.keys(roPoGroupingEdits || {}).length && !Object.keys(roPendingAdds || {}).some(function (id) { return roPendingAdds[id].length; })) return;
        e.preventDefault(); e.returnValue = '';
    });

    // ---- F1-7D · scoped Request Order workspace read cutover (mirrors the F1-7B Weekly / F1-7C PO pattern) ----
    // The Draft page's PRIMARY render (and every post-write refresh) sources persisted request_orders /
    // request_order_lines from ONE scoped workspace — never the whole Operation DB. It carries NO Gap/Forecast/
    // Recommendation/RO->PO logic; the workspace composes persisted truth only (see 51_).
    function _roEffectiveWorkspace() {
        return !!(window.KM && window.KM.api && typeof window.KM.api.workspaceApiActive === 'function' &&
            window.KM.api.workspaceApiActive('requestOrder'));
    }
    // Workspace-sourced {orders, lines, lineSources, warehouses, skuDetails, supplierPriceList}, or null = Legacy (broad cache).
    var _roReadModel = null;
    var _roReadSeq = 0;
    var _roLastRead = null;   // REV19 4.2: the newest workspace read (a Promise of true / false)
    var _roCancelReadInFlight = null;
    var _roRegion = null;
    function _roRegion_() {
        if (_roRegion) return _roRegion;
        if (typeof document === 'undefined' || !(window.KM && window.KM.loadState)) return null;
        var el = document.getElementById('ro-groups'); if (!el) return null;
        _roRegion = window.KM.loadState.bindElement(el, 'Loading request orders…');
        return _roRegion;
    }
    // Read-model-first accessors: Workspace mode reads the scoped DTO; Legacy reads the broad-cache getters unchanged.
    function _roGetOrders() { return _roReadModel ? _roReadModel.orders : ((window.KM.DB.getRequestOrders && window.KM.DB.getRequestOrders()) || []); }
    function _roGetLines() { return _roReadModel ? _roReadModel.lines : ((window.KM.DB.getRequestOrderLines && window.KM.DB.getRequestOrderLines()) || []); }
    function _roGetLineSources() { return _roReadModel ? _roReadModel.lineSources : ((window.KM.DB.getRequestOrderLineSources && window.KM.DB.getRequestOrderLineSources()) || []); }
    function _roGetWarehousesArr() { return _roReadModel ? _roReadModel.warehouses : ((window.KM.DB.getWarehouses && window.KM.DB.getWarehouses()) || []); }
    function _roGetSkuMaster() { return _roReadModel ? _roReadModel.skuDetails : ((window.KM.DB.getSkuDetails && window.KM.DB.getSkuDetails()) || []); }
    function _roGetSupplierPriceListArr() { return _roReadModel ? _roReadModel.supplierPriceList : ((window.KM.DB.getSupplierPriceList && window.KM.DB.getSupplierPriceList()) || []); }

    // Scoped read: Workspace (canonical) → getWorkspace('requestOrder') → adapt; Legacy → broad cache. Fail-closed.
    // This is ALSO the scoped POST-WRITE refresh (loadAndRender re-enters here) — never a broad reload FROM Workspace mode.
    function _roRefresh_() {
        closeDecisionProof();
        var mySeq = ++_roReadSeq;
        roDecisionReads = {};
        var rg = _roRegion_();
        if (_roEffectiveWorkspace()) {
            var el = document.getElementById('ro-groups');
            var hasContent = !!(el && el.firstElementChild && !el.querySelector('.procurement-empty') && !el.querySelector('.km-region-loading'));
            if (rg) rg.beginLoad(hasContent);
            if (!(window.KM.api && typeof window.KM.api.getWorkspace === 'function')) { _roRenderError_({ code: 'WORKSPACE_UNAVAILABLE', message: 'Request Order Workspace API unavailable.' }); return Promise.resolve(false); }
            // REV19 4.2: the read is AWAITABLE (true = rendered from the server, false = read failed) so a command holds its
            // card until the authoritative readback has rendered. A superseded read settles with the newest read.
            _roLastRead = Promise.resolve(window.KM.api.getWorkspace('requestOrder', { page: { number: 1, size: 2000 } })).then(function (env) {
                if (mySeq !== _roReadSeq) return _roLastRead;
                if (env && env.success) {
                    _roReadModel = window.KM.DB.adaptRequestOrderWorkspace(env.data);
                    if (rg) rg.set(_roReadModel.orders.length ? window.KM.loadState.STATES.READY : window.KM.loadState.STATES.EMPTY);
                    renderFromDb();
                    return true;
                }
                _roRenderError_((env && env.errors && env.errors[0]) || { code: 'WORKSPACE_ERROR', message: 'Request Order workspace request failed.' });
                return false;
            }).catch(function (e) { if (mySeq !== _roReadSeq) return _roLastRead; _roRenderError_({ code: 'RO_READ_FAILED', message: String(e && e.message || e) }); return false; });
            return _roLastRead;
        }
        // Legacy broad-DB path (unchanged behavior) — the broad load lives ONLY here.
        _roReadModel = null;
        if (!window._opDbCache && window.KM.DB.loadOperationDb) {
            return window.KM.DB.loadOperationDb({ force: true }).then(function () { renderFromDb(); return true; }).catch(function () { renderFromDb(); return false; });
        }
        renderFromDb();
        return Promise.resolve(true);
    }
    // S4-R7 §8 — the refusal was truthful and offered no way back. The Retry calls loadAndRender,
    // which is this page's one canonical read; there is deliberately no second read implementation.
    function _roRenderError_(err) {
        _roReadModel = null;
        var rg = _roRegion_(); if (rg) rg.set(window.KM.loadState.STATES.ERROR);
        var groups = document.getElementById('ro-groups');
        if (groups) groups.innerHTML = '<div class="procurement-empty" role="alert" style="color:#B91C1C;">Request Order read error: ' + esc((err && err.message) || 'failed') + ' [' + esc((err && err.code) || 'READ_FAILED') + ']' +
            ' <button type="button" class="btn btn-secondary" onclick="rodRetryRead()" style="margin-left:8px;padding:2px 10px;font-size:12px;cursor:pointer;">Retry</button></div>';
    }
    function rodRetryRead() {
        var groups = document.getElementById('ro-groups');
        if (groups) groups.innerHTML = '<div class="procurement-empty">Retrying\u2026</div>';
        loadAndRender();
    }
    if (typeof window !== 'undefined') { window.rodRetryRead = rodRetryRead; }

    // ---- load + render ----
    function loadAndRender() {
        var groups = document.getElementById('ro-groups');
        var note = document.getElementById('ro-mode-note');
        if (!groups) return Promise.resolve(false);

        if (!useDb()) {
            if (note) note.innerHTML = '<span class="procurement-page__note--demo">Demo mode — connect the Operation DB (Google Sheet) to create and manage Request Orders. No live data is shown.</span>';
            groups.innerHTML = '<div class="procurement-empty">Request Orders are stored in the Operation DB. Enable the cloud DB to use this page.</div>';
            return Promise.resolve(false);
        }
        if (note) note.innerHTML = '';

        return _roRefresh_();   // Workspace (canonical) or Legacy — the broad-DB load lives only in the Legacy branch. REV19: awaitable.
    }

    function renderFromDb() {
        var groupsEl = document.getElementById('ro-groups');
        if (!groupsEl) return;

        var orders = _roGetOrders();
        var lines = _roGetLines();
        var linesByRo = {};
        lines.forEach(function (l) { (linesByRo[l.requestOrderId] = linesByRo[l.requestOrderId] || []).push(l); });

        // REV19 4.2 (Owner): the Request Order view shows ONLY Draft and Pending Approval. Approval now runs the existing
        // idempotent Create PO at once, so a converted request lives in the Purchase Order Workspace. An Approved request
        // whose PO is NOT yet created (conversion failed, the page closed, a reload) is NOT hidden: it stays under
        // Pending Approval as the recovery item 已核准、轉PO待完成, which retries the conversion only. Cancelled and Done are hidden.
        function visible(o) {
            if (o.status === 'cancelled' || o.status === 'converted_to_po') return false;
            if (o.status === 'approved' && String(o.completedAt || '').trim()) return false;
            return true;
        }
        var pool = orders.filter(visible);

        var sections = [
            ['draft', 'Draft'],
            ['pending_approval', 'Pending Approval']
        ];
        var html = sections.map(function (s) {
            var items = pool.filter(function (o) {
                if (s[0] === 'pending_approval') return o.status === 'pending_approval' || o.status === 'approved';
                return o.status === s[0];
            });
            var body = items.length
                ? items.map(function (o) { return renderCard(o, linesByRo[o.requestOrderId] || []); }).join('')
                : '<p class="procurement-group__empty">No ' + esc(s[1]) + ' requests.</p>';
            return '<div class="procurement-group">' +
                '<h3 class="procurement-group__title">' + esc(s[1]) + ' <span class="procurement-group__count">' + items.length + '</span></h3>' +
                body + '</div>';
        }).join('');

        if (!pool.length) {
            html = '<div class="procurement-empty">No request orders yet. Click <strong>+ New Manual Draft</strong> to create one.</div>' + html;
        }
        groupsEl.innerHTML = html;
        syncPendingCancellations();
        _roDirtyRestore_();   // REV19: put back unsaved edits after every re-render
        Object.keys(roPendingCancels).forEach(pendingCancelPreview);
        _roApplyLocks_();   // REV19: a command still in flight keeps its card busy on the re-rendered buttons
    }

    // Default Tier 1 factory/warehouse (used when the request carries no warehouse/factory id).
    var DEFAULT_TIER1_WH = 'WH-TW-CN-FACTORY-YOUXIN';

    // warehouse_id (upper) -> warehouse_name, for the Factory/WH display (spec: show warehouse_name).
    function roWhNameMap() {
        var m = {};
        _roGetWarehousesArr().forEach(function (w) {
            if (w.warehouseId) m[String(w.warehouseId).trim().toUpperCase()] = w.warehouseName || '';
        });
        return m;
    }
    function roFactoryDisplay(o, whMap) {
        var wid = String(o.warehouseId || '').trim();
        var fid = String(o.factoryId || '').trim();
        if (wid) return whMap[wid.toUpperCase()] || wid;
        if (fid) return fid;
        return whMap[DEFAULT_TIER1_WH] || DEFAULT_TIER1_WH;
    }
    function roFactoryControl(o) {
        if (o.status !== 'draft' && o.status !== 'pending_approval') return esc(roFactoryDisplay(o, roWhNameMap()));
        var current = String(o.warehouseId || o.factoryId || DEFAULT_TIER1_WH), options = getFactoryOptions(o.company);
        var known = options.some(function (w) { return w.id === current; });
        return '<span class="ro-factory-control"><select class="pc-input ro-factory-select" aria-label="Factory for ' + esc(o.requestOrderNo || o.requestOrderId) + '" data-card="' + esc(o.requestOrderId) + '">' +
            (!known ? '<option value="' + esc(current) + '">' + esc(roFactoryDisplay(o, roWhNameMap())) + '</option>' : '') +
            options.map(function (w) { return '<option value="' + esc(w.id) + '"' + (w.id === current ? ' selected' : '') + '>' + esc(w.name || w.code || w.id) + '</option>'; }).join('') +
            '</select><button type="button" class="sp-btn" data-km-entity="ro:' + esc(o.requestOrderId) + '" data-km-cmd="factory" title="Save factory" aria-label="Save factory" onclick="roSaveFactory(\'' + esc(o.requestOrderId) + '\')">Save</button></span>';
    }
    function saveFactory(id) {
        if (_roHold_(id)) return;
        var order = _roGetOrders().find(function (o) { return o.requestOrderId === id; });
        var card = document.getElementById('ro-card-' + id), select = card && card.querySelector('.ro-factory-select');
        if (!order || !select || !select.value) return;
        var value = select.value;
        var sent = _roDirtySnapshot_(id, 'factory|');
        return _roCmd_(id, 'factory', 'Saving...', function () {
            return transition(id, 'set_factory', { warehouse_id: value, expected_warehouse_id: order.warehouseId || '', expected_factory_id: order.factoryId || '' })
                .then(function () { _roDirtyClear_(sent); return loadAndRender(); })
                .then(function (ok) {
                    var fresh = _roGetOrders().find(function (o) { return o.requestOrderId === id; });
                    if (!ok || !fresh || fresh.warehouseId !== value) throw new Error('Factory readback failed. Reload before retrying.');
                }).catch(function (e) { return _roFail_('ro:' + id, 'Save factory', e); });
        });
    }
    // Distinct non-empty values helper (Company summary / Series summary from lines).
    function roDistinct(arr) {
        var seen = {}, out = [];
        (arr || []).forEach(function (v) { v = String(v == null ? '' : v).trim(); if (v && !seen[v]) { seen[v] = 1; out.push(v); } });
        return out;
    }
    function roSummary(label, valueHtml) {
        return '<div class="sp-summary-item"><span class="sp-summary-label">' + label + '</span>' +
            '<span class="sp-summary-value">' + valueHtml + '</span></div>';
    }
    // Read an unmapped column straight off the raw record (Schedule / Payment fields have no source yet).
    function roRaw(o, key) { var r = o && o.raw; var v = r ? r[key] : ''; return (v == null ? '' : String(v).trim()); }

    // Safe DOM-id fragment from arbitrary strings (SKU / RO id may contain non-id chars).
    function safeKey(s) { return String(s == null ? '' : s).replace(/[^A-Za-z0-9_]/g, '-'); }
    // Tier bucket → block: T2/T3 → 'T2T3'; everything else (T1 / blank / legacy) → 'T1'.
    function tierOf(bucket) { var b = String(bucket || '').trim().toUpperCase(); return (b === 'T2' || b === 'T3') ? 'T2T3' : 'T1'; }
    function companyOf(l) { return String(l.company || '').trim() || '—'; }

    // Group active lines into rows keyed by (bucket, sku); each row aggregates its per-company lines.
    // Returns { rows: [{ bucket, sku, upc, series, requested, cells: { company: {lineId, approved, requested} } }],
    //           companies: [distinct company set for the card] }.
    function buildRowModel(activeLines) {
        var byKey = {}, order = [], coSet = {};
        activeLines.forEach(function (l) {
            var bucket = String(l.requestBucket || '').trim() || 'T1';
            var sku = l.sku || '';
            var co = companyOf(l);
            coSet[co] = 1;
            var k = bucket + '||' + sku;
            // REV22: one company can hold TWO lines of the same SKU + tier on one RO (a Send RO, one line per site). Each cell is ONE
            // line (its id is what Save writes), so a second line of that company gets its own row instead of being summed into the
            // first line's cell - summing put the total on the first line and never sent the second.
            for (var _n = 2; byKey[k] && byKey[k].cells[co] && byKey[k].cells[co].lineId && l.requestOrderLineId && byKey[k].cells[co].lineId !== l.requestOrderLineId; _n++) k = bucket + '||' + sku + '||#' + _n;
            if (!byKey[k]) { byKey[k] = { bucket: bucket, sku: sku, upc: num(l.unitsPerCarton), series: l.series || '', requested: 0, cells: {}, addKey:l.manualAddKey || '', month:l.requestMonth || '' }; order.push(k); }
            var row = byKey[k];
            if (l.manualAddKey) {row.addKey=l.manualAddKey;row.month=l.requestMonth;}
            if (!row.upc) row.upc = num(l.unitsPerCarton);
            row.requested += num(l.requestedQty);
            var cell = row.cells[co] || { lineId: l.requestOrderLineId, approved: 0, requested: 0 };
            cell.approved += num(l.approvedQty);
            cell.requested += num(l.requestedQty);
            if (!cell.lineId) cell.lineId = l.requestOrderLineId;
            row.cells[co] = cell;
        });
        // Prefer a stable KM / ResUS / ResTW-style ordering: known first, then the rest alphabetically.
        var known = ['KM', 'ResUS', 'ResTW'];
        var companies = known.filter(function (c) { return coSet[c]; })
            .concat(Object.keys(coSet).filter(function (c) { return known.indexOf(c) === -1; }).sort());
        return { rows: order.map(function (k) { return byKey[k]; }), companies: companies };
    }

    function renderCard(o, roLines) {
        var id = o.requestOrderId;
        roLinesCache[id] = roLines || [];   // cache for the Company Allocation popup fallback
        var statusLabel = RO_STATUS_LABEL[o.status] || o.status || '—';
        if (o.status === 'approved') statusLabel = RO_RECOVERY_LABEL;   // REV19: Approved, Create PO not finished
        var isDraft = o.status === 'draft';
        var whMap = roWhNameMap();

        // Cancelled lines are hidden (X = soft cancel). If the whole request is cancelled it is filtered upstream.
        var active = roLines.filter(function (l) { return l.lineStatus !== 'cancelled'; });
        if (isDraft) {
            active=active.map(function(l){
                var a=(roPendingAdds[id]||[]).filter(function(a){return String(l.note||'').split('\n').indexOf('[RO_MANUAL_ADD_V1:'+a.key+'_'+companyOf(l)+']')>=0;});
                return a.length===1?Object.assign({},l,{manualAddKey:a[0].key}):l;
            });
            active = active.concat(pendingAddLines(id,active));
        }
        var model = buildRowModel(active);
        var companies = model.companies;   // companies actually present on lines (drives the header summary)

        // A2 — Manual Allocation Mode: DRAFT cards always expose KM / ResUS / ResTW so any company can be
        // (re)allocated even if it had no original line. Companies without a line render as editable 0-cells
        // and, when given a qty, create a new request_order_line on Save (line-per-company model).
        var tableCompanies = companies;
        if (isDraft) {
            tableCompanies = RO_CANON_COMPANIES.slice();
            companies.forEach(function (c) { if (tableCompanies.indexOf(c) === -1) tableCompanies.push(c); });
        }

        // Company summary from the real per-line company column (KM / ResUS / ResTW …).
        var companyList = companies.filter(function (c) { return c !== '—'; });
        var companyDisp = companyList.length ? esc(companyList.join(' / ')) : dash(o.company);
        var seriesDisp = roDistinct(active.map(function (l) { return l.series; }));
        var seriesHtml = seriesDisp.length ? esc(seriesDisp.join(', ')) : '--';
        var totalQty = active.reduce(function (s, l) { return s + num(l.approvedQty); }, 0);
        var totalCartons = active.reduce(function (s, l) { return s + num(l.cartonQty); }, 0);

        var summary =
            roSummary('Status', '<span class="plan-status-badge plan-status-badge--' + esc(o.status) + '">' + esc(statusLabel) + (num(o.requestOrderVersion) > 1 ? ' (v' + num(o.requestOrderVersion) + ')' : '') + '</span>') +
            roSummary('Request No', esc(o.requestOrderNo || id)) +   // no bold — same value typography as its siblings (2026-07-28)
            roSummary('Company', companyDisp) +
            roSummary('Factory', roFactoryControl(o)) +
            roSummary('Series', seriesHtml) +
            roSummary('Total Qty', '<span id="ro-total-qty-' + esc(id) + '">' + totalQty.toLocaleString() + '</span>') +
            roSummary('Total Ctn', '<span id="ro-total-ctn-' + esc(id) + '">' + totalCartons.toLocaleString() + '</span>') +
            roSummary('Est. Amount', money(o.estimatedAmount, o.currency)) +
            roSummary('Created', createdDate(o.createdAt)) +
            (poGroupingMode(o) === 'MERGED' ? roSummary('PO', 'T1 + T2/T3 合併一單') : '');

        var actions = '<button class="sp-btn sp-btn-expand" onclick="roToggleCard(\'' + esc(id) + '\')">Expand</button>' + renderActions(o);
        var rejectedBanner = (String(o.rejectedReason || '').trim())
            ? '<div class="procurement-card__banner">Last rejection: ' + esc(o.rejectedReason) + '</div>'
            : '';

        var t1Rows = model.rows.filter(function (r) { return tierOf(r.bucket) === 'T1'; });
        var t23Rows = model.rows.filter(function (r) { return tierOf(r.bucket) === 'T2T3'; });

        return '' +
        '<div class="sp-card ro-decision-card" id="ro-card-' + esc(id) + '" data-status="' + esc(o.status) + '">' +
            '<div class="sp-card-header">' +
                '<div class="sp-card-summary">' + summary + '</div>' +
                '<div class="sp-card-actions">' + actions + '</div>' +
            '</div>' +
            '<div class="sp-card-details">' +
                rejectedBanner +
                '<div class="ro-decision-grid">' +
                    renderTotalBlock(id, tableCompanies) +
                    renderTierBlock(o, 'T1', 'T1 Request', t1Rows, tableCompanies, isDraft, active) +
                    renderTierBlock(o, 'T2T3', 'T2 + T3 Request', t23Rows, tableCompanies, isDraft, active) +
                '</div>' +
            '</div>' +
        '</div>';
    }

    // Presentation grouping only: commands and concurrency tokens remain on the original RO / line IDs.
    function renderSeriesCards(orders, linesByRo) {
        var groups = {}, keys = [];
        orders.forEach(function (o) {
            var lines = (linesByRo[o.requestOrderId] || []).filter(function (l) { return l.lineStatus !== 'cancelled'; });
            var series = roDistinct(lines.map(function (l) { return l.series; })).sort();
            var key = JSON.stringify(series.length ? series : ['(No series)']);
            if (!groups[key]) { groups[key] = { series: series, orders: [], lines: [] }; keys.push(key); }
            groups[key].orders.push(o); groups[key].lines = groups[key].lines.concat(lines);
        });
        return keys.map(function (key) {
            var group = groups[key];
            if (group.orders.length === 1) return renderCard(group.orders[0], group.lines);
            var rows = {}, skuKeys = [];
            group.lines.forEach(function (l) {
                var sku = String(l.sku || ''), co = companyOf(l);
                if (!rows[sku]) { rows[sku] = {}; skuKeys.push(sku); }
                rows[sku][co] = (rows[sku][co] || 0) + num(l.requestedQty);
            });
            var companies = roDistinct(RO_CANON_COMPANIES.concat(group.lines.map(companyOf)));
            var totals = companies.map(function () { return 0; });
            var body = skuKeys.map(function (sku) {
                var sum = 0;
                var cells = companies.map(function (co, i) { var q = rows[sku][co] || 0; totals[i] += q; sum += q; return '<td class="pc-num">' + q.toLocaleString() + '</td>'; }).join('');
                return '<tr><td>' + esc(sku) + '</td>' + cells + '<td class="pc-num">' + sum.toLocaleString() + '</td></tr>';
            }).join('');
            var members = group.orders.map(function (o) {
                return renderCard(o, linesByRo[o.requestOrderId] || []).replace('class="sp-card ro-decision-card"', 'class="ro-decision-card ro-series-member"');
            }).join('');
            return '<div class="sp-card ro-series-card"><h4 class="sp-section-title">' + esc(group.series.join(', ') || 'No series') + '</h4>' +
                '<div class="procurement-table-wrap"><table class="sp-sku-table procurement-table"><thead><tr><th>SKU</th>' + companyHeaders(companies) +
                '<th class="pc-num">Requested total</th></tr></thead><tbody>' + body + '</tbody><tfoot><tr><td>Total</td>' +
                totals.map(function (q) { return '<td class="pc-num">' + q.toLocaleString() + '</td>'; }).join('') +
                '<td class="pc-num">' + totals.reduce(function (a, b) { return a + b; }, 0).toLocaleString() + '</td></tr></tfoot></table></div>' + members + '</div>';
        }).join('');
    }

    // Company column headers (KM / ResUS / ResTW …). '—' shown as "Unassigned".
    function companyHeaders(companies) {
        return companies.map(function (c) { return '<th class="pc-num" data-ro-company="' + esc(c) + '">' + esc(c === '—' ? 'Unassigned' : c) + '</th>'; }).join('');
    }

    // Block 1 — SKU In Total (READ-ONLY). Rebuilt live from the tier blocks by recomputeCard().
    function renderTotalBlock(id, companies) {
        return '<section class="sp-section ro-total-section ro-decision-details">' +
            '<div class="ro-details-heading"><h4 class="sp-section-title">SKU Details</h4><button type="button" class="ro-details-refresh" title="重新讀取計算參考" aria-label="重新讀取計算參考" onclick="roRefreshDecisionDetails(this)">&#8635;</button></div>' +
            '<span class="ro-details-status" role="status">計算參考尚未讀取</span>' +
            '<div class="procurement-table-wrap"><table class="sp-sku-table procurement-table ro-overview-table">' +
                '<thead><tr><th>SKU' + companies.map(function (co) { return '<span hidden data-ro-company="' + esc(co) + '"></span>'; }).join('') + '</th>' +
                    '<th class="pc-num" title="計算日起至 T3 月底的合格供給；各站依日期抵用，不代表共用庫存池">總庫存</th><th class="pc-num" title="本月剩餘 FC 加上期間內 T1 至 T3 的銷售與活動需求">總需求</th>' +
                    '<th class="pc-num" title="本次保留的申請月份之同批建議量，不含已取消月份">建議下單量</th><th class="pc-num" title="下方 T1 與 T2/T3 的核准數量合計">核准下單量</th></tr></thead>' +
                '<tbody id="ro-total-body-' + esc(id) + '"></tbody>' +
                '<tfoot><tr class="sp-sku-footer" style="font-weight:600;border-top:2px solid #CBD5E1;">' +
                    '<td>SKUs: <span id="ro-total-skus-' + esc(id) + '">0</span></td>' +
                    '<td colspan="3"></td><td class="pc-num"><span id="ro-total-appr-' + esc(id) + '">0</span></td>' +
                '</tr></tfoot>' +
            '</table></div>' +
            '<span hidden id="ro-total-ctn2-' + esc(id) + '">0</span><div hidden class="ro-details-content" data-ro-details="' + esc(id) + '"></div>' +
        '</section>';
    }

    // Blocks 2 & 3 — tier decision tables (editable Approved + company split; schedule; X / Add Note).
    function renderTierBlock(o, tier, title, rows, companies, isDraft, activeLines) {
        var id = o.requestOrderId;
        if (!rows.length) {
            return '<div class="sp-section ro-tier" data-tier="' + tier + '" data-card="' + esc(id) + '">' +
                '<h4 class="sp-section-title">' + esc(title) + (isDraft ? ' <button type="button" class="sp-btn ro-add-sku" onclick="roAddSku(\'' + esc(id) + '\',\'' + tier + '\')">+ Add SKU</button>' : '') + '</h4>' +
                '<p class="procurement-group__empty">No ' + esc(title) + ' lines.</p></div>';
        }
        var body = rows.map(function (r, i) {
            var rk = safeKey(id) + '_' + tier + '_' + i;
            var rowReq = r.requested;
            var upc = r.upc || 0;
            // Row total from the per-company approved values.
            var rowApproved = companies.reduce(function (s, co) { return s + (r.cells[co] ? num(r.cells[co].approved) : 0); }, 0);
            // Company allocation total across the canonical KM / ResUS / ResTW (Allocation Persistence basis).
            var companyTotal = RO_CANON_COMPANIES.reduce(function (s, co) { return s + (r.cells[co] ? num(r.cells[co].approved) : 0); }, 0);
            // A2 — Manual Allocation Mode determined at ROW RENDER TIME: active when the row's Approved qty
            // (rowApproved) does NOT equal the KM+ResUS+ResTW company allocation total. When active, ALL three
            // canonical company inputs are editable and any missing company defaults to 0 — independent of which
            // request_order_lines / _sources already exist. It also turns on live the moment the user makes
            // Approved diverge from the company sum (roOnApprovedInput, sticky via data-manual).
            var manualAllocationMode = isDraft && (rowApproved !== companyTotal);
            var locked = !isDraft || !manualAllocationMode;   // company inputs are editable only in Manual Allocation Mode
            var coCells = companies.map(function (co) {
                var cell = r.cells[co];
                if (!cell) {
                    // Non-draft: no line for this company → static placeholder.
                    if (!isDraft) return '<td class="pc-num">--</td>';
                    // A2 — Manual Allocation phantom cell: no line yet. Editable when the row is unlocked;
                    // on Save (qty > 0) a NEW request_order_line is created for this company (data-new-line).
                    return '<td class="pc-num"><input type="number" min="0" step="1" class="ro-co-input pc-input pc-input--qty' + (locked ? '' : ' ro-co-editable') + '" ' +
                        'data-card="' + esc(id) + '" data-rk="' + rk + '" data-company="' + esc(co) + '" data-req="0" ' +
                        'data-new-line="1" data-sku="' + esc(r.sku) + '" data-bucket="' + esc(r.bucket) + '" data-upc="' + upc + '" ' +
                        (locked ? 'readonly ' : '') + 'value="0" ' +
                        'oninput="roOnCompanyInput(this)" style="text-align:right;width:80px;"></td>';
                }
                var val = num(cell.approved);
                return '<td class="pc-num"><input type="number" min="0" step="1" class="ro-co-input pc-input pc-input--qty' + (locked ? '' : ' ro-co-editable') + '" ' +
                    (r.addKey ? 'data-new-line="1" data-add-key="' + esc(r.addKey) + '" data-month="' + esc(r.month) + '" data-sku="' + esc(r.sku) + '" data-bucket="' + esc(r.bucket) + '" data-upc="' + upc + '" ' : 'data-line-id="' + esc(cell.lineId) + '" ') + 'data-card="' + esc(id) + '" data-rk="' + rk + '" ' +
                    'data-company="' + esc(co) + '" data-req="' + num(cell.requested) + '" ' +
                    (locked ? 'readonly ' : '') + 'value="' + val + '" ' +
                    'oninput="roOnCompanyInput(this)" style="text-align:right;width:80px;"></td>';
            }).join('');
            var ctn = upc > 0 ? Math.ceil(rowApproved / upc) : 0;
            var apprInput = isDraft
                ? '<input type="number" min="0" step="1" class="ro-appr-input pc-input pc-input--qty" ' +
                    'data-card="' + esc(id) + '" data-rk="' + rk + '" data-tier="' + tier + '" data-req="' + rowReq + '" data-upc="' + upc + '" ' +
                    'data-manual="' + (manualAllocationMode ? '1' : '') + '" ' +
                    'value="' + rowApproved + '" oninput="roOnApprovedInput(this)" style="text-align:right;width:90px;">'
                : rowApproved.toLocaleString();
            var bucketTag = ' <span class="ro-bucket-tag">' + esc(r.bucket) + '</span>';
            // REV22: a company with two lines of this SKU + tier (one per site) has two rows; name each row's site(s). Such a row is
            // identified by its OWN line ids (data-row-lines), never by which line the read happened to return first.
            var rowLines = '';
            {
                var ids = {}, srcSites = [];
                Object.keys(r.cells).forEach(function (co) { if (r.cells[co].lineId) ids[r.cells[co].lineId] = 1; });
                rowLines = Object.keys(ids).sort().join(',');
                _roGetLineSources().forEach(function (s) {
                    var site = [s.country, s.marketplace].filter(Boolean).join(' / ');
                    if (s.requestOrderLineId && ids[s.requestOrderLineId] && site && srcSites.indexOf(site) < 0) srcSites.push(site);
                });
                if (srcSites.length) bucketTag += ' <span class="ro-site-tag">' + esc(srcSites.join(', ')) + '</span>';
            }
            // Inline validation message (draft only) — appended under the Approved input; no column added.
            var apprCell = isDraft
                ? apprInput + '<div class="ro-row-msg" id="ro-msg-' + rk + '" style="display:none;color:#DC2626;font-size:11px;line-height:1.3;margin-top:2px;text-align:right;"></div>'
                : apprInput;
            return '<tr data-rk="' + rk + '" data-sku="' + esc(r.sku) + '" data-bucket="' + esc(r.bucket) + '" data-upc="' + upc + '" data-req="' + rowReq + '" data-approved="' + rowApproved + '" data-company-qty="' + esc(JSON.stringify(companies.reduce(function (map,co) { map[co] = r.cells[co] ? num(r.cells[co].approved) : 0; return map; },{}))) + '"' + (rowLines ? ' data-row-lines="' + esc(rowLines) + '"' : '') + '>' +
                '<td>' + dash(r.sku) + bucketTag + '</td>' + coCells +
                '<td class="pc-num">' + rowReq.toLocaleString() + '</td>' +
                '<td class="pc-num">' + apprCell + '</td>' +
                '<td class="pc-num" id="ro-ctn-' + rk + '">' + ctn.toLocaleString() + '</td>' +
            '</tr>';
        }).join('');

        // Schedule prefill from the first line of the tier (fields are written to all tier lines on Save).
        var tierLines = activeLines.filter(function (l) { return tierOf(l.requestBucket) === tier; });
        var s0 = tierLines[0] || {};
        function sched(field, label, val) {
            // REV19: a type=date input only holds 'yyyy-MM-dd'; anything else is silently emptied by the browser (and the next
            // Save/Submit then sent a blank). Normalise to the Taipei calendar date; flag a stored value that is not a date.
            var d = _roDateInputValue_(val);
            return '<label class="ro-sched-field"><span>' + label + '</span>' +
                '<input type="date" class="ro-sched" data-card="' + esc(id) + '" data-tier="' + tier + '" data-field="' + field + '" data-label="' + esc(label) + '" value="' + esc(d.value) + '"' +
                (d.invalid ? ' data-stored-invalid="' + esc(d.raw) + '"' : '') + (isDraft || o.status === 'pending_approval' ? ' onclick="if(this.showPicker){try{this.showPicker()}catch(e){}}"' : ' readonly') + '>' +
                (d.invalid ? '<span class="ro-sched-invalid" style="color:#B91C1C;font-size:11px;">Stored value "' + esc(d.raw) + '" is not a valid date</span>' : '') + '</label>';
        }
        var actionBtns = isDraft
            ? '<button class="ro-tier-x" title="Cancel this request tier (soft — kept in DB)" data-km-entity="ro:' + esc(id) + '" data-km-cmd="cancel-tier:' + tier + '" onclick="roCancelTier(\'' + esc(id) + '\',\'' + tier + '\')">✕</button>' +
              '<button type="button" class="sp-btn ro-add-sku" onclick="roAddSku(\'' + esc(id) + '\',\'' + tier + '\')">+ Add SKU</button>' +
              '<button class="sp-btn ro-tier-note-btn" onclick="roAddNote(\'' + esc(id) + '\',\'' + tier + '\')">+ Add Note</button>'
            : '';

        return '<div class="sp-section ro-tier" data-tier="' + tier + '" data-card="' + esc(id) + '">' +
            '<h4 class="sp-section-title" style="display:flex;justify-content:space-between;align-items:center;">' +
                '<span>' + esc(title) + '</span><span class="ro-tier-actions">' + actionBtns + '</span></h4>' +
            '<div class="procurement-table-wrap ro-tier-summary"></div>' +
            '<dialog class="pc-modal ro-details-modal ro-tier-detail-dialog" aria-label="SKU 站點與月份"><div class="pc-modal__head"><h3>站點與月份</h3><button type="button" class="pc-modal__close" aria-label="關閉" onclick="this.closest(\'dialog\').close()">&times;</button></div><div class="pc-modal__body procurement-table-wrap"><div class="ro-tier-gap-reference"></div><h4>申請與核准</h4><table class="sp-sku-table procurement-table">' +
                '<thead><tr><th>SKU</th>' + companyHeaders(companies) +
                    '<th class="pc-num" title="Requested quantity">Req.</th><th class="pc-num" title="Approved quantity">Appr.</th><th class="pc-num" title="Cartons">Ctn</th></tr></thead>' +
                '<tbody>' + body + '</tbody></table></div></dialog>' +
            '<div class="ro-sched-row">' +
                sched('inspection_date', 'Inspection Date', s0.inspectionDate) +
                sched('expected_ready_date', 'Expected Completion', s0.expectedReadyDate) +
                sched('expected_ship_date', 'Expected Ship Date', s0.expectedShipDate) +
                sched('supplier_expected_ready_date', 'Supplier Expected Ready', s0.supplierExpectedReadyDate) +
            '</div>' +
            renderTierNotes(activeLines.filter(function(l){return tierOf(l.requestBucket)===tier;})) +
            '<div class="ro-note-box" data-tier="'+tier+'" id="ro-note-box-' + esc(id) + '-' + tier + '" style="display:none;">' +
                '<textarea class="ro-note-text" placeholder="Add a note for this tier…"></textarea>' +
                '<button class="sp-btn sp-btn-submit" data-km-entity="ro:' + esc(id) + '" data-km-cmd="note:' + tier + '" onclick="roSaveTierNote(\'' + esc(id) + '\',\'' + tier + '\')">Save Note</button>' +
            '</div>' +
        '</div>';
    }

    // Map action kinds onto the Weekly Shipping Plan button styles so the cards look identical.
    function btn(onclick, label, kind) {
        var cls = (kind === 'danger') ? 'sp-btn sp-btn-cancel' : (kind === 'ghost' ? 'sp-btn' : 'sp-btn sp-btn-submit');
        return '<button class="' + cls + '" onclick="' + onclick + '">' + label + '</button>';
    }

    function renderActions(o) {
        var id = "'" + o.requestOrderId + "'";
        // REV19 4.2: every write button names its entity and command, so the card lock finds it again after any re-render.
        function tag(cmd) { return ' data-km-entity="ro:' + esc(o.requestOrderId) + '" data-km-cmd="' + cmd + '"'; }
        function act(cmd, fn, label, kind) {
            var cls = (kind === 'danger') ? 'sp-btn sp-btn-cancel' : (kind === 'ghost' ? 'sp-btn' : 'sp-btn sp-btn-submit');
            return '<button class="' + cls + '"' + tag(cmd) + ' onclick="' + fn + '(' + id + ')">' + label + '</button>';
        }
        if (o.status === 'draft') {
            // Save / Submit carry marker classes so live validation can disable them while invalid.
            // "Cancel Request" is the real data cancel; a dialog's Cancel only closes the dialog.
            return renderPoGroupingOption(o) + '<button class="sp-btn sp-btn-submit ro-save-btn"' + tag('save') + ' onclick="roSaveDraft(' + id + ')">Save</button>' +
                   '<button class="sp-btn sp-btn-submit ro-submit-btn"' + tag('submit') + ' onclick="roSubmit(' + id + ')">Submit</button>' +
                   act('cancel', 'roCancel', 'Cancel Request', 'danger');
        }
        if (o.status === 'pending_approval') {
            return act('save-dates', 'roSavePendingDates', 'Save Dates', 'primary') +
                   act('approve', 'roApprove', 'Approve', 'primary') +
                   act('reject', 'roReject', 'Reject', 'danger');
        }
        if (o.status === 'approved') {
            // The recovery item: retries the existing idempotent conversion ONLY (no second approval, no extra PO).
            return '<span class="procurement-card__hint">' + RO_RECOVERY_LABEL + ' — Create PO retries the conversion only (no new approval; an existing PO is reused).</span>' +
                   act('convert', 'roConvertToPo', 'Create PO', 'primary');
        }
        if (o.status === 'converted_to_po') {
            return '<span class="procurement-card__hint">Converted to Purchase Order.</span>' +
                   act('done', 'roDone', 'Done', 'ghost');
        }
        return '';
    }

    var roPoGroupingEdits = {};
    function poGroupingMode(o) { return o.poGroupingMode || 'SPLIT'; }
    function poGroupingReady() {
        var g = window.KM_PRODUCTION_GUARD_;
        return !!g && typeof g.canMergeRequestTiers === 'function' && g.canMergeRequestTiers();
    }
    function mergedPo(id) { return _roGetOrders().some(function (o) { return o.requestOrderId === id && poGroupingMode(o) === 'MERGED'; }); }
    function groupingBlocked(id) {
        var invalid = _roGetOrders().some(function (o) { return o.requestOrderId === id && poGroupingMode(o) === 'INVALID'; });
        if (invalid || mergedPo(id) && !poGroupingReady()) { alert(invalid ? 'PO 合併設定無法確認，請先核對資料。' : '本張申請已設定合併 PO；後端版本尚未確認，請先更新 GS。未送出核准或轉單。'); return true; }
        return false;
    }
    function renderPoGroupingOption(o) {
        var pending = roPoGroupingEdits[o.requestOrderId], mode = pending ? pending.mode : poGroupingMode(o);
        return '<details class="ro-po-options"><summary title="下單選項" aria-label="下單選項">&#9881; Option</summary><label><input type="checkbox" data-card="' + esc(o.requestOrderId) + '" class="ro-po-merge"' +
            (mode === 'MERGED' ? ' checked' : '') + (!poGroupingReady() || mode === 'INVALID' ? ' disabled' : '') + ' onchange="roSetPoGrouping(this)">T1 + T2/T3 合併一張 PO</label>' +
            '<small>' + (poGroupingReady() ? '按 Save 保存；核准後依此建單。' : '需先更新 GS 才能啟用。') + '</small>' + (pending ? '<small>選項尚未儲存</small>' : '') + '</details>';
    }
    function setPoGrouping(input) {
        var id = input.getAttribute('data-card'), order = _roGetOrders().filter(function (o) { return o.requestOrderId === id; });
        if (_roHold_(id) || !poGroupingReady() || order.length !== 1 || order[0].status !== 'draft') { input.checked = order.length === 1 && poGroupingMode(order[0]) === 'MERGED'; return; }
        var mode = input.checked ? 'MERGED' : 'SPLIT';
        if (mode === poGroupingMode(order[0])) delete roPoGroupingEdits[id];
        else roPoGroupingEdits[id] = {mode:mode,expected:poGroupingMode(order[0]),note:String(order[0].note || '').trim()};
    }

    // ---- card toggle (matches Weekly Shipping Plan: .is-expanded drives .sp-card-details) ----
    function toggleCard(id) {
        var card = document.getElementById('ro-card-' + id);
        if (!card) return;
        var b = card.querySelector('.sp-btn-expand');
        card.classList.toggle('is-expanded');
        if (card.classList.contains('ro-series-member')) {
            var details = card.querySelector('.sp-card-details');
            if (details) details.style.display = card.classList.contains('is-expanded') ? 'block' : 'none';
        }
        if (b) b.textContent = card.classList.contains('is-expanded') ? 'Collapse' : 'Expand';
        if (card.classList.contains('is-expanded')) {
            recomputeCard(id);
            loadDecisionDetails(id);
        }
    }

    function decisionTargets(id, onlyTier) {
        var lines = (roLinesCache[id] || []).filter(function (l) { return l.lineStatus !== 'cancelled' && !isPendingLine(id,l) && (!onlyTier || tierOf(l.requestBucket) === onlyTier); });
        var ids = {}, targets = {}, order = [];
        lines.forEach(function (l) { ids[l.requestOrderLineId] = l; });
        _roGetLineSources().forEach(function (s) {
            var line = ids[s.requestOrderLineId];
            if (!line || s.sourceType === 'manual_sku_add' || s.requestOrderId && s.requestOrderId !== id || !s.company || !s.country || !s.marketplace || s.sku !== line.sku || s.company !== companyOf(line)) return;
            var key = JSON.stringify([s.company, s.country, s.marketplace, s.sku]);
            if (!targets[key]) { targets[key] = {company:s.company,country:s.country,marketplace:s.marketplace,sku:s.sku,months:[]}; order.push(key); }
            var month = _roMonthValue_(s.sourceMonth || line.requestMonth);
            if (/^\d{4}-\d{2}$/.test(month) && targets[key].months.indexOf(month) < 0) targets[key].months.push(month);
        });
        return order.map(function (key) { return targets[key]; });
    }

    function decisionFacts(target, response) {
        var readiness = response && response.data && response.data.gap_readiness;
        if (!response || !response.success || !readiness || readiness.ready !== true) return {reason:readiness && readiness.state || 'READ_FAILED'};
        var rows = (response.data.rows || []).filter(function (r) { return r.company === target.company && r.country === target.country && r.marketplace === target.marketplace && r.sku === target.sku; });
        if (rows.length !== 1 || typeof _roGapEvidence_ !== 'function') return {reason:'DETAILS_UNAVAILABLE'};
        var row = rows[0], proof = _roGapEvidence_(row);
        if (!proof || !target.months.length) return {reason:row.calculation_status === 'BLOCKED' ? 'BLOCKED' : 'DETAILS_UNAVAILABLE'};
        var months = proof.parts[0].tiers.map(function (t) { return t.month; });
        if (target.months.some(function (m) { return months.indexOf(m) < 0; })) return {reason:'MONTH_MISMATCH'};
        var selected = proof.parts.map(function (p) { return p.tiers.filter(function (t) { return target.months.indexOf(t.month) >= 0; }); });
        var cutoff = target.months.slice().sort().pop() + '-01', way = 0, ongoing = 0, complete = true;
        proof.parts.forEach(function (part) {
            if (part.omittedIncomingCount) complete = false;
            part.incoming.forEach(function (e) {
                if (e.date > cutoff) return;
                if (e.source === 'ONGOING_ORDER' || e.source === 'ONGOING_PO') ongoing += e.qty;
                // Qualified incoming is persisted as KM by the canonical owner, not KM_SHIPMENT_LINE.
                else if (['KM','KM_SHIPMENT_LINE','SHIPMENT','PLANNED_SHIPMENT','UNATTRIBUTED_SHIPMENT','SHIPPED_IN_TRANSIT'].indexOf(e.source) >= 0) way += e.qty;
                else complete = false;
            });
        });
        function total(field) { return selected.reduce(function (s, ts) { return s + ts.reduce(function (n, t) { return n + t[field]; }, 0); }, 0); }
        var lastMonth = target.months.slice().sort().pop(), horizonDemand = 0, horizonGap = 0, horizonComplete = complete;
        proof.parts.forEach(function (p) {
            var cm = p.currentMonth;
            if (!cm || !/^\d{4}-\d{2}-\d{2}$/.test(cm.requiredByDate || '') || decisionDate(cm.requiredByDate) !== cm.requiredByDate || p.omittedIncomingCount) { horizonComplete = false; return; }
            var incoming = p.incoming.filter(function (e) { return e.date <= cm.requiredByDate; }).reduce(function (n,e) { return n + e.qty; },0);
            horizonDemand += cm.demandQty;
            horizonGap += Math.max(0,cm.demandQty - p.openingQty - incoming);
            p.tiers.filter(function (t) { return t.month <= lastMonth; }).forEach(function (t) { horizonDemand += t.demandQty; horizonGap += t.destinationGapQty; });
        });
        var starts = proof.parts.map(function (p) { return p.calculationDate; }).filter(function (d,i,a) { return a.indexOf(d) === i; });
        var end = new Date(Date.UTC(Number(lastMonth.slice(0,4)),Number(lastMonth.slice(5,7)),0)).toISOString().slice(0,10);
        var period = decisionPeriodFacts(proof, months[2] || lastMonth, target.months, complete);
        return {opening:proof.parts.reduce(function (s,p) { return s + p.openingQty; },0),
            way:complete ? way : null,ongoing:complete ? ongoing : null,overseas:total('overseasCoveredQty'),factory:total('factoryCoveredQty'),
            gap:total('destinationGapQty'),horizonGap:horizonComplete ? horizonGap : null,horizonDemand:horizonComplete ? horizonDemand : null,
            period:starts.length === 1 ? starts[0] + ' 至 ' + end : '計算起日待核對，至 ' + end,
            covered:total('coveredQty'),demand:total('demandQty'),credited:complete ? total('coveredQty') + total('overseasCoveredQty') + total('factoryCoveredQty') +
                selected.reduce(function (s,ts) { return s + ts.reduce(function (n,t) { return n + Math.min(t.carryInQty,t.newProductionNeedQty); },0); },0) : null,
            suggested:total('productionBatchQty'),
            carryUsed:selected.reduce(function (s,ts) { return s + ts.reduce(function (n,t) { return n + Math.min(t.carryInQty,t.newProductionNeedQty); },0); },0),
            newNeed:total('newProductionNeedQty'),parts:selected,proof:proof,at:row.calculated_at || '',months:target.months,overview:period};
    }

    // Summarize saved chronology only. This does not recalculate recommendations.
    function decisionPeriodFacts(proof, lastMonth, selectedMonths, complete) {
        var out = {opening:0,available:0,way:0,ongoing:0,overseas:0,factory:0,demand:0,stock:null,current:0,currentCovered:0,months:[],known:complete};
        var byMonth = Object.create(null), cutoff = lastMonth + '-31', openingKnown = true;
        proof.parts.forEach(function (p) {
            var cm = p.currentMonth;
            if (!cm || !cm.requiredByDate || decisionDate(cm.requiredByDate) !== cm.requiredByDate) out.known = false;
            out.opening += p.openingQty;
            if(p.openingSource==='allocated overseas warehouse stock (not the shared whole pool)')out.overseas+=p.openingQty;
            else if(p.openingSource==='platform stock: available + FC transfer + FC processing')out.available+=p.openingQty;
            else { out.known=false; openingKnown=false; }
            p.incoming.forEach(function (e) {
                if (e.date > cutoff) return;
                if (e.source === 'ONGOING_ORDER' || e.source === 'ONGOING_PO') out.ongoing += e.qty;
                else if (['KM','KM_SHIPMENT_LINE','SHIPMENT','PLANNED_SHIPMENT','UNATTRIBUTED_SHIPMENT','SHIPPED_IN_TRANSIT'].indexOf(e.source) >= 0) out.way += e.qty;
                else out.known = false;
            });
            if (cm) {
                out.current += cm.demandQty;
                out.currentCovered += Math.min(cm.demandQty,p.openingQty+p.incoming.filter(function (e) { return e.date<=cm.requiredByDate; }).reduce(function (s,e) { return s+e.qty; },0));
            }
            p.tiers.filter(function (t) { return t.month <= lastMonth; }).forEach(function (t) {
                var row = byMonth[t.month] || (byMonth[t.month] = {tier:t.tier,month:t.month,demand:0,covered:0,need:0,suggested:0,selected:selectedMonths.indexOf(t.month)>=0});
                row.demand += t.demandQty;
                row.covered += t.coveredQty + t.overseasCoveredQty + t.factoryCoveredQty;
                row.need += t.newProductionNeedQty;
                row.suggested += t.productionBatchQty;
                out.overseas += t.overseasCoveredQty; out.factory += t.factoryCoveredQty;
            });
        });
        out.months = Object.keys(byMonth).sort().map(function (m) { return byMonth[m]; });
        var starts=roDistinct(proof.parts.map(function(p){return p.calculationDate;})), end=new Date(Date.UTC(Number(lastMonth.slice(0,4)),Number(lastMonth.slice(5,7)),0)).toISOString().slice(0,10);
        out.period=(starts.length===1?starts[0]:'待確認')+' 至 '+end;
        out.demand = out.known ? out.current + out.months.reduce(function (s,m) { return s+m.demand; },0) : null;
        out.stock = out.known ? out.available+out.way+out.ongoing+out.overseas+out.factory : null;
        if (!openingKnown) { out.available=null; out.overseas=null; }
        if (!out.known) { out.current=null; out.currentCovered=null; out.way=null; out.ongoing=null; }
        return out;
    }

    function decisionQty(value) { return typeof value === 'number' && isFinite(value) ? value.toLocaleString() : '--'; }

    function decisionDate(value) {
        var date = _roDateInputValue_(value);
        return date.invalid || !date.value ? '--' : date.value;
    }

    function decisionEquations(facts) {
        var review = facts.parts.map(function (tiers,index) { return tiers.map(function (t) {
            var f = t.forecast, p = facts.proof.parts[index];
            return '<section class="ro-review-period"><h4>' + esc(t.tier + ' · ' + t.month) + '</h4>' +
                '<p class="ro-review-verdict">本期仍需新製 <strong>' + decisionQty(t.newProductionNeedQty) + '</strong>；建議下單 <strong>' + decisionQty(t.productionBatchQty) + '</strong></p>' +
                '<dl class="ro-review-metrics"><div><dt>銷售與活動需求</dt><dd>' + decisionQty(t.demandQty) + '</dd></div>' +
                '<div><dt>可售庫存＋在途</dt><dd>− ' + decisionQty(t.coveredQty) + '</dd></div>' +
                '<div><dt>海外倉</dt><dd>− ' + decisionQty(t.overseasCoveredQty) + '</dd></div>' +
                '<div><dt>工廠</dt><dd>− ' + decisionQty(t.factoryCoveredQty) + '</dd></div></dl>' +
                '<p class="ro-review-note">計算日期初' + (p.openingSource === 'allocated overseas warehouse stock (not the shared whole pool)' ? '海外倉本站配給' : '庫存') + ' ' + decisionQty(p.openingQty) + '；扣除前期用量並按到貨時點計算，本期抵用 ' + decisionQty(t.coveredQty) + '。</p>' +
                (f ? '<p class="ro-review-note">需求來源：一般銷售 ' + decisionQty(f.adjustedRegular) + ' ＋ 活動 ' + decisionQty(f.special) + '</p>' : '') +
                '<p class="ro-review-note">前期已備新製餘量 ' + decisionQty(t.carryInQty) + '；本期下單後預計餘 ' + decisionQty(t.carryOutQty) + '，留待後期使用。</p></section>';
        }).join(''); }).join('');
        return review + '<details class="ro-review-technical"><summary>計算明細與庫存流轉</summary>' + decisionTechnicalEquations(facts) + '</details>';
    }

    function decisionTechnicalEquations(facts) {
        return facts.parts.map(function (tiers, index) { return tiers.map(function (t) {
            var p = facts.proof.parts[index], f = t.forecast;
            var demand = f && [f.regularBase,f.targetPct,f.adjustedRegular,f.special].every(function (n) { return typeof n === 'number' && isFinite(n); })
                ? '<div>一般預測 ' + decisionQty(f.regularBase) + ' × ' + decisionQty(f.targetPct) + '% → ' + decisionQty(f.adjustedRegular) + ' + 活動 ' + decisionQty(f.special) + ' = 需求 ' + decisionQty(t.demandQty) + '</div>'
                : '<div>需求 ' + decisionQty(t.demandQty) + '（此批未保存預測拆分）</div>';
            if (f && /^DEFAULT_ZERO_/.test(f.provenance || '')) demand += '<div>一般預測未填，依規則以 0 計；活動另計</div>';
            var opening = p.openingSource === 'platform stock: available + FC transfer + FC processing' ? '站點庫存' : p.openingSource === 'allocated overseas warehouse stock (not the shared whole pool)' ? '海外倉期初本站配給' : '期初可用庫存（來源類型待確認）';
            var previous = p.tiers.filter(function (r) { return r.month < t.month; });
            var flow = previous.map(function (r) { return '<div>' + esc(r.tier + ' ' + r.month) + '：期初 ' + decisionQty(r.openingSupplyQty) + ' + 到貨 ' + decisionQty(r.incomingAddedQty) + ' − 已使用 ' + decisionQty(r.coveredQty) + ' = 剩餘 ' + decisionQty(r.remainingSupplyQty) + '</div>'; }).join('');
            var cm = p.currentMonth;
            if (cm) {
                var cmIncoming = p.incoming.filter(function (e) { return e.date <= cm.requiredByDate; }).reduce(function (n,e) { return n + e.qty; },0);
                flow = '<div>' + esc(cm.month) + ' 剩餘 ' + decisionQty(cm.remainingDays) + ' 天需求 ' + decisionQty(cm.demandQty) + '</div>' +
                    (p.omittedIncomingCount ? '<div>本月到貨拆分未完整保存</div>' : '<div>期初 ' + decisionQty(p.openingQty) + ' + 本月到貨 ' + decisionQty(cmIncoming) + ' − 本月抵用 ' + decisionQty(Math.min(p.openingQty + cmIncoming,cm.demandQty)) + ' = 留到 T1 ' + decisionQty(Math.max(0,p.openingQty + cmIncoming-cm.demandQty)) + '</div>') + flow;
            } else flow = '<div>本月剩餘需求明細未保存</div>' + flow;
            return '<div class="ro-details-equation"><strong>' + esc(t.tier + ' · ' + t.month) + '</strong>' +
                demand + '<div>' + opening + ' ' + decisionQty(p.openingQty) + '（計算日 ' + esc(p.calculationDate) + '）</div>' + flow +
                '<div>本期期初 ' + decisionQty(t.openingSupplyQty) + ' + 期內到貨 ' + decisionQty(t.incomingAddedQty) + '；需求日前可用 ' + decisionQty(t.coveredQty) + '</div>' +
                '<div>需求 ' + decisionQty(t.demandQty) + ' − 可抵 ' + decisionQty(t.coveredQty) + ' = 缺口 ' + decisionQty(t.destinationGapQty) + '</div>' +
                '<div>缺口 ' + decisionQty(t.destinationGapQty) + ' − 海外倉 ' + decisionQty(t.overseasCoveredQty) + ' − 工廠 ' + decisionQty(t.factoryCoveredQty) + ' = 新製 ' + decisionQty(t.newProductionNeedQty) + '</div>' +
                '<div>前期餘量 ' + decisionQty(t.carryInQty) + ' + 本期下單 ' + decisionQty(t.productionBatchQty) + ' − 本期使用 ' + decisionQty(t.periodUseQty) + ' = 餘量 ' + decisionQty(t.carryOutQty) + '</div></div>';
        }).join(''); }).join('');
    }

    function closeDecisionProof() {
        var modal = document.getElementById('ro-decision-proof');
        if (modal) { modal.close(); modal.remove(); }
    }

    function openDecisionProof(button) {
        var template = document.getElementById(button.getAttribute('data-proof'));
        if (!template) return;
        var content = template.content.cloneNode(true);
        closeDecisionProof();
        var modal = document.createElement('dialog');
        modal.id = 'ro-decision-proof'; modal.className = 'pc-modal ro-details-modal ro-review-modal';
        modal.setAttribute('aria-labelledby', 'ro-decision-proof-title');
        modal.innerHTML = '<div class="pc-modal__head"><h3 id="ro-decision-proof-title">下單審核摘要</h3><button type="button" class="pc-modal__close" aria-label="關閉下單審核摘要" title="關閉">&times;</button></div><div class="pc-modal__body"></div>';
        modal.querySelector('h3').textContent = button.getAttribute('data-proof-title') || '下單審核摘要';
        modal.querySelector('.pc-modal__body').appendChild(content);
        modal.querySelector('button').onclick = function () { modal.close(); };
        modal.addEventListener('close', function () { modal.remove(); if (button.isConnected) button.focus(); }, {once:true});
        modal.addEventListener('click', function (e) {
            if (e.target !== modal) return;
            var r = modal.getBoundingClientRect();
            if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) modal.close();
        });
        document.body.appendChild(modal); modal.showModal();
    }

    function decisionTable(targets, responses, cardId, siteOnly) {
        var states = {LOADING:'讀取中',STALE_RUN:'待重算',IN_FLIGHT:'計算中',FAILED:'計算失敗',READ_FAILED:'讀取失敗',BLOCKED:'計算受阻',MONTH_MISMATCH:'月份不符',DETAILS_UNAVAILABLE:'明細未提供'};
        var groups = Object.create(null);
        targets.forEach(function (t, i) { (groups[t.sku] || (groups[t.sku] = [])).push({target:t, facts:decisionFacts(t, responses[i]), index:i}); });
        function siteReview(entry, proofId) {
            var t = entry.target, f = entry.facts || decisionFacts(t, responses[entry.index]);
            proofId = proofId || 'ro-details-proof-' + safeKey(cardId || 'preview') + '-' + entry.index;
            return '<section class="ro-site-review"><div class="ro-site-review-heading"><strong>' + esc([t.company,t.country,t.marketplace].join(' / ')) + '</strong><span>' + esc(f.reason ? states[f.reason] || '計算未確認' : '計算日 ' + decisionDate(f.at)) + '</span></div>' +
                decisionTiles(f) + decisionPeriodLedger(f) +
                (f.reason ? '' : '<button type="button" class="ro-details-gap" data-proof-title="缺口明細" data-proof="' + esc(proofId) + '" onclick="roOpenDecisionProof(this)">缺口明細</button><template id="' + esc(proofId) + '"><p class="ro-proof-scope"><strong>' + esc(t.sku) + '</strong> · ' + esc([t.company,t.country,t.marketplace].join(' / ')) + '</p>' + decisionEquations(Object.assign({},f,{parts:f.proof.parts.map(function (p) { return p.tiers.filter(function (r) { return r.month<=t.months.slice().sort().pop(); }); })})) + '</template>') + '</section>';
        }
        if (siteOnly) return '<div class="ro-site-reviews">' + targets.map(function (t,i) { return siteReview({target:t,index:i}); }).join('') + '</div>';
        return Object.keys(groups).sort().map(function (sku) {
            var entries = groups[sku], templateId = decisionSkuTemplateId(cardId,sku), combined = aggregateDecisionFacts(entries);
            var sites = entries.map(function (entry,i) {
                var f=entry.facts, siteId=templateId+'-site-'+i, label=[entry.target.company,entry.target.country,entry.target.marketplace].join(' / ');
                return '<tr><td><button type="button" class="ro-details-gap" data-proof-title="' + esc(label) + '" data-proof="' + esc(siteId) + '" onclick="roOpenDecisionProof(this)">' + esc(label) + '</button></td><td class="pc-num">'+decisionQty(f.overview&&f.overview.stock)+'</td><td class="pc-num">'+decisionQty(f.overview&&f.overview.demand)+'</td><td class="pc-num">'+decisionQty(f.suggested)+'</td></tr><template id="'+esc(siteId)+'">'+siteReview(entry,siteId+'-monthly')+'</template>';
            }).join('');
            return '<template id="' + esc(templateId) + '" data-ro-sku="' + esc(sku) + '">' + decisionTiles(combined) + decisionPeriodLedger(combined) +
                '<table class="ro-site-summary"><thead><tr><th>站點</th><th>總庫存</th><th>總需求</th><th>建議下單量</th></tr></thead><tbody>'+sites+'</tbody></table></template>';
        }).join('');
    }

    function decisionSkuTemplateId(id, sku) { return 'ro-details-sites-'+safeKey(id||'preview')+'-'+encodeURIComponent(sku); }

    function aggregateDecisionFacts(entries) {
        function sum(field) { return entries.length && entries.every(function (e) { return !e.facts.reason && typeof e.facts[field]==='number'; }) ? entries.reduce(function (s,e) { return s+e.facts[field]; },0) : null; }
        var out={gap:sum('gap'),suggested:sum('suggested'),newNeed:sum('newNeed'),carryUsed:sum('carryUsed'),months:[],overview:{months:[]}}, byMonth=Object.create(null);
        out.overview.period=roDistinct(entries.map(function(e){return e.facts.overview&&e.facts.overview.period;}).filter(Boolean)).join(' / ');
        ['opening','available','way','ongoing','overseas','factory','stock','demand','current','currentCovered'].forEach(function (key) {
            out.overview[key]=entries.length&&entries.every(function (e) { return e.facts.overview&&typeof e.facts.overview[key]==='number'; }) ? entries.reduce(function (s,e) { return s+e.facts.overview[key]; },0) : null;
        });
        entries.forEach(function (e) {
            out.months=out.months.concat(e.target.months);
            ((e.facts.overview||{}).months||[]).forEach(function (m) {
                var row=byMonth[m.month]||(byMonth[m.month]={tier:m.tier,month:m.month,demand:0,covered:0,need:0,suggested:0,selected:false});
                row.demand+=m.demand;row.covered+=m.covered;row.need+=m.need;
                if(m.selected){row.selected=true;row.suggested+=m.suggested;}
            });
        });
        out.months=roDistinct(out.months).sort();out.overview.months=Object.keys(byMonth).sort().map(function (m) { return byMonth[m]; });
        return out;
    }

    function decisionPeriodLedger(f) {
        var p=f.overview;
        if(!p)return '';
        function row(label,demand,covered,suggested,tip){return '<tr'+(tip?' title="'+esc(tip)+'"':'')+'><th>'+esc(label)+'</th><td>'+decisionQty(demand)+'</td><td>'+decisionQty(covered)+'</td><td>'+decisionQty(suggested)+'</td></tr>';}
        return '<table class="ro-period-ledger"><thead><tr><th>期別</th><th>需求</th><th title="依需求日抵用的既有供給；不含新下單的生產量">庫存抵用</th><th title="僅合計本次保留的申請月份">建議下單</th></tr></thead><tbody>'+
            row('本月剩餘 FC',p.current,p.currentCovered,null,'本月先消耗庫存，剩餘供給才進入 T1')+
            p.months.map(function(m){return row(m.tier+' · '+m.month,m.demand,m.covered,m.selected?m.suggested:null,m.selected?'本次申請月份':'未申請；僅列前期需求與消耗');}).join('')+'</tbody></table>';
    }

    function decisionTiles(f) {
        function qty(n) { return decisionQty(n); }
        function tile(label,value,tip,body) {
            return '<details open class="ro-decision-tile"><summary title="' + esc(tip) + '"><span>' + label + '</span><strong>' + qty(value) + '</strong></summary><div class="ro-tile-breakdown">' + body + '</div></details>';
        }
        var p=f.overview||{}, extra=typeof f.suggested==='number'&&typeof f.newNeed==='number'&&typeof f.carryUsed==='number'?f.suggested-f.newNeed+f.carryUsed:null;
        function line(label,value,tip) { return '<p'+(tip?' title="'+esc(tip)+'"':'')+'><span>' + label + '</span><b>' + qty(value) + '</b></p>'; }
        return '<div class="ro-tile-scope" title="本月剩餘 FC 與 T1 至 T3 均影響庫存">期間：'+esc(p.period||'待確認')+'</div><div class="ro-tile-scope" title="建議量只計本次保留的申請月份">申請月份：' + esc((f.months || []).join('、') || '待確認') + '</div><div class="ro-decision-tiles">' +
            tile('總需求',p.demand,'本月剩餘 FC，加上期間內各月銷售與活動需求。',line('本月剩餘 FC',p.current)+
                (p.months||[]).map(function(m){return line(m.tier+' · '+esc(m.month),m.demand,'銷售預測與活動需求合計');}).join('')) +
            tile('總庫存',p.stock,'計算日起至 T3 月底的合格供給合計；依到貨日與需求日抵用，不是各站共用庫存池。',
                line('可售庫存',p.available,'計算日期初的站點可售庫存')+line('在途貨量',p.way,'期間內合格到貨，不含未確認來源')+line('海外倉庫存',p.overseas,'本期間已配給本站的量，包含已配給期初庫存；不是整個海外倉庫存')+line('工廠庫存',p.factory,'本期間已配給本站的量')+line('待生產庫存',p.ongoing,'期間內可抵用的既有 Ongoing，不含本次新下單')) +
            tile('建議下單量',f.suggested,'建議量來自同批計算；不等於下方人工核准量。',
                line('待補缺口',f.newNeed,'申請月份需求扣除依日期可用的庫存、海外倉及工廠配給')+line('減：前期下單餘量',f.carryUsed,'前期整箱下單的剩餘量，本期不用重下')+line('加：整箱補足',extra)+line('建議下單量',f.suggested))+'</div>';
    }

    function manualDecisionNote(id) {
        var skus=roDistinct((roLinesCache[id]||[]).filter(function(l){return l.lineStatus!=='cancelled' && !isPendingLine(id,l) && /\[RO_MANUAL_ADD_V1:/.test(l.note||'');}).map(function(l){return l.sku;}).concat((roPendingAdds[id]||[]).map(function(a){return a.sku;})));
        return skus.length?'<p class="ro-tile-scope" role="status">手動新增 SKU：'+esc(skus.join('、'))+'。未提供站點預測，不納入需求合計；數量請見下方申請與核准。</p>':'';
    }
    function loadDecisionDetails(id, force) {
        var card = document.getElementById('ro-card-' + id), host = card && card.querySelector('[data-ro-details]');
        if (!host) return Promise.resolve();
        var seq = _roReadSeq, targets = decisionTargets(id), db = window.KM && window.KM.DB;
        var epoch = db && typeof db.sourceWriteEpoch === 'function' ? db.sourceWriteEpoch() : {};
        var stamp = JSON.stringify([seq,decisionDate(new Date().toISOString()),epoch,targets]);
        if (!force && host.dataset.loaded === stamp) return Promise.resolve();
        if (!force && host._roReadStamp===stamp && host._roReadPromise) return host._roReadPromise;
        host._roDecisionData = null;
        var token = String(Number(host.dataset.readToken || 0) + 1); host.dataset.readToken = token;
        if (!targets.length) { host.innerHTML = manualDecisionNote(id) || '未提供站點來源'; setDecisionStatus(id,'未提供站點預測'); recomputeCard(id); return Promise.resolve(); }
        host.textContent = '讀取中…';
        setDecisionStatus(id,'讀取中…');recomputeCard(id);
        var results=targets.map(function(){return {success:false,data:{gap_readiness:{ready:false,state:'LOADING'}}};}),jobs=[],byScope=Object.create(null),cursor=0,done=0;
        targets.forEach(function(target,i){
            var scope={company:target.company,country:target.country,marketplace:target.marketplace},key=JSON.stringify([seq,epoch,decisionDate(new Date().toISOString()),scope]);
            if(!byScope[key]){byScope[key]={scope:scope,key:key,indices:[]};jobs.push(byScope[key]);if(force)delete roDecisionReads[key];}
            byScope[key].indices.push(i);
        });
        function current(){return seq===_roReadSeq&&host.isConnected&&host.dataset.readToken===token;}
        function fresh(){return JSON.stringify(db&&typeof db.sourceWriteEpoch==='function'?db.sourceWriteEpoch():{})===JSON.stringify(epoch);}
        function publish(){
            if(!current()||!fresh())return;
            host.innerHTML = decisionTable(targets, results, id) + manualDecisionNote(id);
            host._roDecisionData = {targets:targets,results:results};
            if (pendingCancelEntries(id).length) pendingCancelPreview(id,true); else recomputeCard(id,true);
        }
        function worker(){
            if(!current()||!fresh()||cursor>=jobs.length)return Promise.resolve();
            var job=jobs[cursor++];
            if(!roDecisionReads[job.key])roDecisionReads[job.key]={promise:Promise.resolve().then(function(){return db&&typeof db.getOrderPlanningGap==='function'?db.getOrderPlanningGap(job.scope):null;}).catch(function(){return null;})};
            var record=roDecisionReads[job.key];
            return record.promise.then(function(r){
                if(!current()||!fresh())return;
                job.indices.forEach(function(i){results[i]=r;});done++;
                if(job.indices.some(function(i){return !!decisionFacts(targets[i],r).reason;})&&roDecisionReads[job.key]===record)delete roDecisionReads[job.key];
                setDecisionStatus(id,'讀取中 '+done+'/'+jobs.length);publish();
                return worker();
            });
        }
        host.dataset.loading='true';host._roReadStamp=stamp;publish();
        host._roReadPromise=Promise.all([worker(),worker()]).then(function(){
            if(!current())return;
            host.dataset.loading='false';
            if(!fresh()){host._roDecisionData=null;host.innerHTML='';delete host.dataset.loaded;setDecisionStatus(id,'來源已更新，請重新讀取');recomputeCard(id);return;}
            var failed=results.filter(function(r,i){return !!decisionFacts(targets[i],r).reason;}).length;
            setDecisionStatus(id,failed?'部分計算未確認；點 SKU 查看原因或重新讀取':'');publish();
            if(!failed)host.dataset.loaded=stamp;else delete host.dataset.loaded;
        }).catch(function(){
            if(current()){host.dataset.loading='false';delete host.dataset.loaded;setDecisionStatus(id,'讀取失敗，請重新讀取');publish();}
        }).finally(function(){if(current())host._roReadPromise=null;});
        return host._roReadPromise;
    }

    function setDecisionStatus(id, message) {
        var card=document.getElementById('ro-card-'+id), el=card&&card.querySelector('.ro-details-status');
        if(el)el.textContent=message;
    }

    function currentDecisionGroups(id) {
        var card=document.getElementById('ro-card-'+id),host=card&&card.querySelector('[data-ro-details]'),data=host&&host._roDecisionData,groups=Object.create(null);
        if(!data)return groups;
        decisionTargets(id).forEach(function(t){
            var i=data.targets.findIndex(function(s){return ['company','country','marketplace','sku'].every(function(k){return s[k]===t[k];});});
            (groups[t.sku]||(groups[t.sku]=[])).push({target:t,facts:decisionFacts(t,data.results[i])});
        });
        return groups;
    }

    function refreshDecisionDetails(button) {
        closeDecisionProof();
        var card = button.closest('.ro-decision-card');
        if (card) return loadDecisionDetails(card.id.slice(8), true);
    }

    // ---- Approved / company-split editing (decision layer) ----
    // Company inputs for a given row (same card + rk).
    function rowCompanyInputs(card, rk) {
        return Array.prototype.slice.call(card.querySelectorAll('.ro-co-input[data-rk="' + rk + '"]'));
    }
    // Toggle editability of all company inputs of a row (KM / ResUS / ResTW, including phantom cells).
    function setRowCompaniesEditable_(card, rk, editable) {
        rowCompanyInputs(card, rk).forEach(function (ci) {
            ci.readOnly = !editable;
            ci.classList.toggle('ro-co-editable', editable);
        });
    }
    // Edit Approved: enter Manual Allocation Mode the moment Approved != the company allocation total
    // (KM + ResUS + ResTW). Manual mode is STICKY (data-manual on the Approved input) so once entered the
    // user can freely redistribute across all three companies — including a company that had no line (its
    // phantom input becomes editable, default 0, and creates a new request_order_line on Save). No auto-reset.
    function onApprovedInput(input) {
        var card = document.getElementById('ro-card-' + input.getAttribute('data-card'));
        if (!card) return;
        var rk = input.getAttribute('data-rk');
        var approved = parseInt(input.value, 10) || 0;
        var coSum = rowCompanyInputs(card, rk).reduce(function (s, ci) { return s + (parseInt(ci.value, 10) || 0); }, 0);
        if (approved !== coSum) input.setAttribute('data-manual', '1');   // sticky: stays manual once diverged
        setRowCompaniesEditable_(card, rk, input.getAttribute('data-manual') === '1');
        recomputeCard(input.getAttribute('data-card'));
    }
    // Edit a company cell → keep Manual Allocation Mode active (sticky) and recompute + validate live.
    function onCompanyInput(input) {
        var card = document.getElementById('ro-card-' + input.getAttribute('data-card'));
        if (card) {
            var appr = card.querySelector('.ro-appr-input[data-rk="' + input.getAttribute('data-rk') + '"]');
            if (appr) appr.setAttribute('data-manual', '1');
            var tier = input.closest('.ro-tier'), row = input.closest('tr[data-rk]');
            if (appr && tier && tier._roApprovalTargets && Object.prototype.hasOwnProperty.call(tier._roApprovalTargets, row.getAttribute('data-sku'))) {
                var values = rowCompanyInputs(card, input.getAttribute('data-rk')).map(function (ci) { return ci.value.trim() === '' ? NaN : Number(ci.value); });
                appr.value = values.every(function (q) { return Number.isSafeInteger(q) && q >= 0; }) ? values.reduce(function (a,b) { return a+b; },0) : '';
                _roDirtyTrack_({target:appr});
            }
        }
        recomputeCard(input.getAttribute('data-card'));
    }

    function summaryTargetKey(tier, sku) {
        var ids = [];
        tier.querySelectorAll('tr[data-rk]').forEach(function (row) {
            if (row.getAttribute('data-sku') === sku) ids.push([row.getAttribute('data-bucket'),row.getAttribute('data-row-lines') || row.getAttribute('data-rk')]);
        });
        return 'summary|' + tier.getAttribute('data-card') + '|' + JSON.stringify([tier.getAttribute('data-tier'),sku,ids.sort()]);
    }

    function setSummaryTarget(tier, sku, value) {
        if (!tier._roApprovalTargets) tier._roApprovalTargets = Object.create(null);
        tier._roApprovalTargets[sku] = value;
        var card = tier.closest('.ro-decision-card');
        tier.querySelectorAll('tr[data-rk]').forEach(function (row) {
            if (row.getAttribute('data-sku') !== sku) return;
            var appr = row.querySelector('.ro-appr-input');
            if (appr) appr.setAttribute('data-manual','1');
            setRowCompaniesEditable_(card,row.getAttribute('data-rk'),true);
        });
    }

    function onSummaryApprovedInput(input) {
        var tier = input.closest('.ro-tier'), sku = input.getAttribute('data-sku');
        if (!tier || tier.closest('.ro-decision-card').getAttribute('data-status') !== 'draft') return;
        setSummaryTarget(tier,sku,input.value);
        _roDirty[summaryTargetKey(tier,sku)] = {card:tier.getAttribute('data-card'),value:input.value,sku:sku,summaryTier:tier.getAttribute('data-tier'),what:'Approved value'};
        // Do not redistribute source lines or replace the input while the COO is typing.
        validateCard(tier.getAttribute('data-card'));
        syncOverviewApprovals(tier.getAttribute('data-card'));
    }

    function overviewApprovedTotals(card) {
        var totals=Object.create(null);
        card.querySelectorAll('.ro-tier').forEach(function(tier){
            var values=Object.create(null);
            tier.querySelectorAll('tr[data-rk]').forEach(function(row){
                if(isPendingRow(tier.getAttribute('data-card'),row))return;
                var sku=row.getAttribute('data-sku'),input=row.querySelector('.ro-appr-input'),raw=input?input.value:row.getAttribute('data-approved'),q=Number(raw);
                var value=String(raw).trim()!==''&&Number.isSafeInteger(q)&&q>=0?q:null;
                values[sku]=values[sku]===null||value===null?null:(values[sku]||0)+value;
            });
            Object.keys(values).forEach(function(sku){
                if(tier._roApprovalTargets&&Object.prototype.hasOwnProperty.call(tier._roApprovalTargets,sku)){
                    var raw=tier._roApprovalTargets[sku],q=Number(raw);
                    values[sku]=String(raw).trim()!==''&&Number.isSafeInteger(q)&&q>=0?q:null;
                }
                totals[sku]=totals[sku]===null||values[sku]===null?null:(totals[sku]||0)+values[sku];
            });
        });
        return totals;
    }

    function syncOverviewApprovals(id) {
        var card=document.getElementById('ro-card-'+id);if(!card)return;
        var totals=overviewApprovedTotals(card),sum=0;
        card.querySelectorAll('.ro-overview-table tbody tr[data-ro-sku]').forEach(function(row){
            var q=totals[row.getAttribute('data-ro-sku')];row.lastElementChild.textContent=decisionQty(q);
            row.classList.toggle('ro-summary-mismatch',q!==Number(row.getAttribute('data-ro-company-total')));
            sum=sum===null||typeof q!=='number'?null:sum+q;
        });
        var footer=document.getElementById('ro-total-appr-'+id);if(footer)footer.textContent=decisionQty(sum);
    }

    function openTierSku(button) {
        var tier = button.closest('.ro-tier'), modal = tier && tier.querySelector('.ro-tier-detail-dialog');
        if (!modal) return;
        var sku = button.getAttribute('data-sku');
        modal.querySelectorAll('tr[data-rk]').forEach(function (row) { row.hidden = row.getAttribute('data-sku') !== sku || isPendingRow(tier.getAttribute('data-card'),row); });
        modal.querySelector('h3').textContent = sku + ' · 站點與月份';
        modal.addEventListener('close', function () { if (button.isConnected) button.focus(); }, {once:true});
        modal.showModal();
        var reference = modal.querySelector('.ro-tier-gap-reference');
        reference.textContent = '讀取站點缺口…';
        loadDecisionDetails(tier.getAttribute('data-card')).then(function () {
            if (!modal.open || modal.querySelector('h3').textContent !== sku + ' · 站點與月份') return;
            var card = tier.closest('.ro-decision-card'), host = card.querySelector('[data-ro-details]'), data = host && host._roDecisionData;
            var targets = decisionTargets(tier.getAttribute('data-card'),tier.getAttribute('data-tier')).filter(function (t) { return t.sku === sku; });
            if (!data || !targets.length) { reference.textContent = '站點缺口明細未提供'; return; }
            var responses = targets.map(function (t) { var ix = data.targets.findIndex(function (s) { return ['company','country','marketplace','sku'].every(function (k) { return s[k] === t[k]; }); }); return data.results[ix] || null; });
            reference.innerHTML = decisionTable(targets,responses,tier.getAttribute('data-card') + '-' + tier.getAttribute('data-tier'),true);
        });
    }

    function refreshTierSummaries(card, companies) {
        card.querySelectorAll('.ro-tier').forEach(function (tier) {
            var host = tier.querySelector('.ro-tier-summary'); if (!host) return;
            var groups = Object.create(null);
            tier.querySelectorAll('tr[data-rk]').forEach(function (row) {
                if (isPendingRow(tier.getAttribute('data-card'),row)) return;
                var sku = row.getAttribute('data-sku'), rk = row.getAttribute('data-rk');
                var a = groups[sku] || (groups[sku] = {co:{}, req:0, approved:0, carton:0, buckets:{}});
                a.buckets[row.getAttribute('data-bucket')] = true;
                a.req += num(row.getAttribute('data-req'));
                var appr = row.querySelector('.ro-appr-input');
                if (appr) a.approved += num(appr.value);
                else a.approved += num(row.getAttribute('data-approved'));
                var inputs = rowCompanyInputs(card,rk), saved = JSON.parse(row.getAttribute('data-company-qty') || '{}');
                companies.forEach(function (co) { var input = inputs.filter(function (x) { return x.getAttribute('data-company') === co; })[0]; a.co[co] = (a.co[co] || 0) + num(input ? input.value : saved[co]); });
                a.carton += num(String((document.getElementById('ro-ctn-' + rk) || {}).textContent || '').replace(/,/g,''));
            });
            host.innerHTML = '<table class="sp-sku-table procurement-table"><thead><tr><th>SKU</th>' + companyHeaders(companies) + '<th class="pc-num">Req.</th><th class="pc-num">Appr.</th><th class="pc-num">Ctn</th></tr></thead><tbody>' + Object.keys(groups).sort().map(function (sku) {
                var a = groups[sku];
                var draft = card.getAttribute('data-status') === 'draft';
                var value = tier._roApprovalTargets && Object.prototype.hasOwnProperty.call(tier._roApprovalTargets,sku) ? tier._roApprovalTargets[sku] : a.approved;
                var approval = draft ? '<input type="number" min="0" step="1" class="pc-input pc-input--qty ro-summary-appr-input" aria-label="' + esc(sku) + ' ' + tier.getAttribute('data-tier') + ' 核准量" data-sku="' + esc(sku) + '" value="' + esc(value) + '" oninput="roOnSummaryApprovedInput(this)"><span class="ro-summary-error" role="status"></span>' : decisionQty(a.approved);
                var cancelButtons = draft ? '<span class="ro-sku-cancel-actions">' + ['T1','T2','T3'].filter(function (bucket) { return a.buckets[bucket]; }).map(function (bucket) {
                    var label = '取消 ' + sku + ' 的 ' + bucket + ' 申請（所有公司／站點）';
                    return '<button type="button" class="ro-sku-cancel" title="' + esc(label) + '" aria-label="' + esc(label) + '" data-card="' + esc(tier.getAttribute('data-card')) + '" data-sku="' + esc(sku) + '" data-bucket="' + bucket + '" data-km-entity="ro:' + esc(tier.getAttribute('data-card')) + '" data-km-cmd="' + esc('cancel-sku:' + bucket + ':' + encodeURIComponent(sku)) + '" onclick="roCancelSkuTier(this)"><span>' + bucket + '</span><span aria-hidden="true">&times;</span></button>';
                }).join('') + '</span>' : '';
                return '<tr><td><button type="button" class="ro-details-gap" aria-haspopup="dialog" data-sku="' + esc(sku) + '" onclick="roOpenTierSku(this)">' + esc(sku) + '</button>' + cancelButtons + '</td>' + companies.map(function (co) { return '<td class="pc-num">' + (draft ? '<button type="button" class="ro-details-gap" title="' + esc(co) + ' 站點分配" data-sku="' + esc(sku) + '" onclick="roOpenTierSku(this)">' + decisionQty(a.co[co] || 0) + '</button>' : decisionQty(a.co[co] || 0)) + '</td>'; }).join('') + '<td class="pc-num">' + decisionQty(a.req) + '</td><td class="pc-num">' + approval + '</td><td class="pc-num">' + decisionQty(a.carton) + '</td></tr>';
            }).join('') + '</tbody></table>';
        });
    }

    // Rebuild the read-only SKU In Total block + header totals from the tier inputs (company sums).
    function recomputeCard(id, referencesOnly) {
        var card = document.getElementById('ro-card-' + id);
        if (!card) return;
        var companies = [];
        card.querySelectorAll('.ro-total-section thead [data-ro-company]').forEach(function (th) {
            companies.push(th.getAttribute('data-ro-company'));
        });
        // Per-row carton (from company sums) + per-sku aggregation across tiers.
        var bySku = {};   // sku -> { co:{}, requested, approved, carton }
        card.querySelectorAll('.ro-tier tr[data-rk]').forEach(function (tr) {
            if (isPendingRow(id,tr)) return;
            var rk = tr.getAttribute('data-rk'), sku = tr.getAttribute('data-sku');
            var appr = card.querySelector('.ro-appr-input[data-rk="' + rk + '"]');
            // Read-only rows have no Approved input; retain the persisted row metadata on expand.
            var upc = parseFloat((appr || tr).getAttribute('data-upc')) || 0;
            var req = num((appr || tr).getAttribute('data-req'));
            var coInputs = rowCompanyInputs(card, rk);
            var coSum = 0, coMap = {};
            coInputs.forEach(function (ci) { var v = parseInt(ci.value, 10) || 0; coSum += v; coMap[ci.getAttribute('data-company')] = v; });
            if (!coInputs.length) { coMap = JSON.parse(tr.getAttribute('data-company-qty') || '{}'); coSum = num(tr.getAttribute('data-approved')); }
            var carton = upc > 0 ? Math.ceil(coSum / upc) : 0;
            var ctnCell = document.getElementById('ro-ctn-' + rk);
            if (ctnCell) ctnCell.textContent = carton.toLocaleString();
            var agg = bySku[sku] || (bySku[sku] = { co: {}, requested: 0, approved: 0, carton: 0 });
            companies.forEach(function (c) { agg.co[c] = (agg.co[c] || 0) + (coMap[c] || 0); });
            agg.requested += req; agg.approved += coSum; agg.carton += carton;
        });
        // Render SKU In Total tbody + footers.
        var skus = Object.keys(bySku), decisionGroups=currentDecisionGroups(id),approvalTotals=overviewApprovedTotals(card);
        var totAppr = 0, totCtn = 0;
        var rowsHtml = skus.map(function (sku) {
            var a = bySku[sku]; totAppr += a.approved; totCtn += a.carton;
            a.targetApproved=approvalTotals[sku];
            var entries=decisionGroups[sku]||[],f=aggregateDecisionFacts(entries),p=f.overview||{},known=entries.length&&entries.every(function(e){return !e.facts.reason;});
            var skuLink=entries.length?'<button type="button" class="ro-details-gap" data-proof-title="'+esc(sku)+' · SKU Details" data-proof="'+esc(decisionSkuTemplateId(id,sku))+'" aria-haspopup="dialog" onclick="roOpenDecisionProof(this)">'+esc(sku)+'</button>':dash(sku);
            var reason=entries.some(function(e){return e.facts.reason;})?'計算未確認':entries.length?'':'未提供站點預測';
            if(known&&(p.stock==null||p.demand==null))reason='計算證據不完整';
            var host=card.querySelector('[data-ro-details]');
            if(!known&&host&&host.dataset.loading==='true')reason='讀取中';
            var state=reason?'<span class="ro-details-state">'+esc(reason)+'</span>':'';
            return '<tr data-ro-sku="'+esc(sku)+'" data-ro-company-total="'+esc(a.approved)+'" data-ro-selected-gap="'+esc(f.gap)+'" data-ro-selected-months="'+esc(f.months.join('、'))+'"'+(a.targetApproved!==a.approved?' class="ro-summary-mismatch"':'')+'><td>'+skuLink+state+'</td>'+
                '<td class="pc-num" title="'+esc(reason||p.period)+'">'+decisionQty(known?p.stock:null)+'</td><td class="pc-num">'+decisionQty(known?p.demand:null)+'</td>'+
                '<td class="pc-num">'+decisionQty(known?f.suggested:null)+'</td><td class="pc-num">'+decisionQty(a.targetApproved)+'</td></tr>';
        }).join('');
        var body = document.getElementById('ro-total-body-' + id);
        if (body) body.innerHTML = rowsHtml || '<tr><td colspan="5" class="ro-total-hint">No active lines.</td></tr>';
        var set = function (pfx, v) { var el = document.getElementById(pfx + id); if (el) el.textContent = v; };
        set('ro-total-skus-', skus.length);
        set('ro-total-appr-', totAppr.toLocaleString());
        set('ro-total-ctn2-', totCtn.toLocaleString());
        set('ro-total-qty-', totAppr.toLocaleString());     // header Total Qty / Ctn
        set('ro-total-ctn-', totCtn.toLocaleString());
        // Re-run live validation after every recompute (expand + every Approved / company input change).
        if(!referencesOnly)refreshTierSummaries(card, companies);
        syncOverviewApprovals(id);
        _roApplyLocks_();
        validateCard(id);
    }

    // ---- real-time validation (runs on every input + on expand; blocks Save/Submit while invalid) ----
    // Procurement accepts partial cartons. Whole-unit quantities and exact company allocation still apply;
    // shipment cartonization and all inventory/shipping validations remain separate.
    function setInvalid_(el, bad) {
        if (!el) return;
        if (bad) { el.style.borderColor = '#DC2626'; el.style.background = '#FEF2F2'; el.classList.add('ro-invalid'); }
        else { el.style.borderColor = ''; el.style.background = ''; el.classList.remove('ro-invalid'); }
    }
    // Validate ONE tier row live; toggles red borders + inline message. Returns detailed messages ([] = ok).
    function validateRowLive_(card, tr, id) {
        if (isPendingRow(id,tr)) return [];
        var rk = tr.getAttribute('data-rk'), sku = tr.getAttribute('data-sku');
        var appr = card.querySelector('.ro-appr-input[data-rk="' + rk + '"]');
        if (!appr) return [];   // read-only (non-draft) row — nothing to validate
        var approved = Number(appr.value);
        var coInputs = rowCompanyInputs(card, rk);
        var coSum = coInputs.reduce(function (s, ci) { return s + Number(ci.value); }, 0);
        function invalidQty(input) { var q = Number(input.value); return String(input.value).trim() === '' || !Number.isSafeInteger(q) || q < 0; }
        var qtyBad = invalidQty(appr) || coInputs.some(invalidQty);
        var splitBad = (coSum !== approved);
        var inlineMsgs = [], detailMsgs = [];
        if (splitBad) { inlineMsgs.push('Approved qty must equal company allocation total.'); detailMsgs.push(sku + ': company split (' + coSum + ') ≠ Approved (' + approved + ')'); }
        if (qtyBad) { inlineMsgs.push('Quantities must be non-negative whole numbers.'); detailMsgs.push(sku + ': invalid whole-unit quantity'); }
        setInvalid_(appr, splitBad || qtyBad);
        coInputs.forEach(function (ci) { setInvalid_(ci, splitBad || invalidQty(ci)); });
        var msgEl = document.getElementById('ro-msg-' + rk);
        if (msgEl) { msgEl.innerHTML = inlineMsgs.join('<br>'); msgEl.style.display = inlineMsgs.length ? 'block' : 'none'; }
        return detailMsgs;
    }
    // Toggle the Save / Submit buttons of a card.
    function setSaveBlocked_(card, blocked) {
        card.querySelectorAll('.ro-save-btn, .ro-submit-btn').forEach(function (b) {
            // REV19 4.2: while a command holds this card the button stays disabled; the validation verdict is recorded and
            // becomes the button state when the command releases (never a blanket enable).
            if (b.dataset && b.dataset.kmBusy === '1') b.dataset.kmPrevDisabled = blocked ? '1' : '0';
            else b.disabled = blocked;
            b.classList.toggle('is-disabled', blocked);
            b.style.opacity = blocked ? '0.5' : '';
            b.style.cursor = blocked ? 'not-allowed' : '';
            b.title = blocked ? 'Fix the highlighted validation errors first.' : '';
        });
    }
    // Validate the whole card live (all tiers: SKU In Total is read-only; T1 + T2/T3 are editable),
    // apply per-row UI state, block/unblock Save+Submit, and return detailed messages ([] = valid).
    function validateCard(id) {
        var card = document.getElementById('ro-card-' + id);
        if (!card) return [];
        var bad = [];
        card.querySelectorAll('.ro-tier tr[data-rk]').forEach(function (tr) {
            bad = bad.concat(validateRowLive_(card, tr, id));
        });
        card.querySelectorAll('.ro-summary-appr-input').forEach(function (input) {
            var tier = input.closest('.ro-tier'), sku = input.getAttribute('data-sku'), sum = 0;
            tier.querySelectorAll('tr[data-rk]').forEach(function (row) {
                if (row.getAttribute('data-sku') === sku && !isPendingRow(id,row)) rowCompanyInputs(card,row.getAttribute('data-rk')).forEach(function (ci) { sum += Number(ci.value); });
            });
            var q = Number(input.value), invalid = input.value.trim() === '' || !Number.isSafeInteger(q) || q < 0;
            var mismatch = invalid || !Number.isSafeInteger(sum) || sum !== q;
            setInvalid_(input,mismatch); input.setAttribute('aria-invalid',mismatch ? 'true' : 'false');
            var message = invalid ? '請填非負整數' : mismatch ? '分配 ' + decisionQty(sum) + ' ≠ 核准 ' + decisionQty(q) : '';
            var status = input.parentNode.querySelector('.ro-summary-error'); if (status) status.textContent = message;
            input.closest('tr').classList.toggle('ro-summary-mismatch',mismatch);
            if (mismatch) bad.push(sku + ' ' + tier.getAttribute('data-tier') + ': ' + message);
        });
        if (pendingCancelEntries(id).some(function (e) { return e.conflict; })) bad.push('待取消明細已變更，請撤回標記並重新核對。');
        setSaveBlocked_(card, bad.length > 0);
        if (pendingCancelEntries(id).length) card.querySelectorAll('.ro-submit-btn').forEach(function (b) {
            if (b.dataset.kmBusy === '1') b.dataset.kmPrevDisabled = '1'; else b.disabled = true;
            b.title = '請先 Save 儲存待取消項目，再 Submit。';
        });
        return bad;
    }

    // ---- REV19 4.2 · ONE command lock per Request Order card (and one for the Create dialog) ----
    // A write command holds its entity from the click until the write AND the authoritative readback have settled.
    // Any other command on the same entity is refused in the handler itself (not only by a disabled button); other
    // cards stay usable. The lock lives in this module, not in the DOM: a re-render or a page change re-applies it to
    // the new buttons and never releases it. finally-style release runs on success, on a rejection, on a synchronous
    // throw and with the DOM unmounted, and the validation state is re-applied afterwards. An answer that never
    // arrived is never shown as "not written": the entity is read back before anything on it may be sent again.
    // The server lock and its idempotency stay the final authority.
    var NL = String.fromCharCode(10);
    var _roLocks = {};           // entity -> { cmd, label }
    var _roNeedsReadback = {};   // entity -> true after an unknown outcome, until a readback has rendered
    function _roBtnsOf_(entity) {
        if (typeof document === 'undefined' || !document.querySelectorAll) return [];
        return Array.prototype.filter.call(document.querySelectorAll('[data-km-entity]'), function (b) { return b.getAttribute('data-km-entity') === entity; });
    }
    function _roMarkBtn_(b, L) {
        try {
            var d = b.dataset, pressed = b.getAttribute('data-km-cmd') === L.cmd;
            if (d.kmBusy !== '1') {
                d.kmBusy = '1'; d.kmPrevDisabled = b.disabled ? '1' : '0'; d.kmPrevLabel = b.textContent; d.kmPrevMinWidth = b.style.minWidth || '';
                // Only the executing button needs a width floor; sibling labels stay untouched.
                if (pressed && b.offsetWidth > 0) b.style.minWidth = Math.ceil(b.getBoundingClientRect().width) + 'px';
            }
            b.disabled = true;
            if (pressed) { b.textContent = L.label; b.setAttribute('aria-busy', 'true'); } else b.removeAttribute('aria-busy');
        } catch (e) { /* a detached button is harmless */ }
    }
    function _roUnmarkBtn_(b) {
        try {
            var d = b.dataset; if (!d || d.kmBusy !== '1') return;
            b.textContent = d.kmPrevLabel; b.disabled = d.kmPrevDisabled === '1';
            b.style.minWidth = d.kmPrevMinWidth || '';
            delete d.kmBusy; delete d.kmPrevDisabled; delete d.kmPrevLabel; delete d.kmPrevMinWidth;
            b.removeAttribute('aria-busy');
        } catch (e) { /* a detached button is harmless */ }
    }
    function _roApplyLocks_() {
        Object.keys(_roLocks).forEach(function (e) { var L = _roLocks[e]; _roBtnsOf_(e).forEach(function (b) { _roMarkBtn_(b, L); }); });
    }
    // A thrown value that proves the request never left (a synchronous throw before dispatch).
    function _roSend_(fn, payload) {
        var p;
        try { p = fn(payload); } catch (e) { e = (e instanceof Error) ? e : new Error(String(e)); e.kmNotSent = true; return Promise.reject(e); }
        return Promise.resolve(p);
    }
    // No answer, a transport failure, a timeout or an unreadable answer: the write MAY have been applied.
    function _roIsUnknown_(e) {
        if (!e) return true;
        if (e.kmNotSent || e.kmServerAnswered || e.zero_write === true) return false;
        var n = String(e.name || ''), m = String(e.message || e);
        if (e.kmTimeout || n === 'TypeError' || n === 'AbortError' || n === 'SyntaxError') return true;
        if (!(e instanceof Error)) return true;
        return /^API returned [0-9]+|REQUEST_TIMEOUT|INDETERMINATE|Failed to fetch|NetworkError|Load failed/i.test(m);
    }
    function _roReadback_(entity) {
        return Promise.resolve(loadAndRender()).then(function (ok) { if (ok) delete _roNeedsReadback[entity]; return !!ok; }, function () { return false; });
    }
    function _roReadbackFirst_(entity) {
        return _roReadback_(entity).then(function (ok) {
            alert(ok ? 'The last action here got no confirmed answer. The page now shows what the server holds: check it, then press again. Nothing was sent.'
                     : 'The server state still cannot be read. Nothing was sent. Reload the page and check before trying again.');
            return false;
        });
    }
    function _roFail_(entity, what, e) {
        var msg = (e && e.message) ? e.message : String(e);
        if (_roIsUnknown_(e)) {
            _roNeedsReadback[entity] = true;
            alert(what + ': no confirmed answer from the server (' + msg + '). It MAY have been written. The page now reads back the server state; check it before trying again.');
            // the gate stays until the NEXT press has read back: a late landing after this readback is still caught
            return Promise.resolve(loadAndRender()).then(function (ok) { return !!ok; }, function () { return false; });
        }
        alert(what + ' failed: ' + msg + (e && e.kmNotSent ? NL + 'Nothing was sent.' : ''));
        if (what === 'Submit' && e && e.code === 'PO_LOCK_UNAVAILABLE' && e.zero_write === true) return Promise.resolve(true);
        return e && e.kmNotSent ? Promise.resolve(true) : Promise.resolve(loadAndRender());
    }
    function _roRun_(entity, cmd, label, work, after) {
        if (_roLocks[entity]) return Promise.resolve({ busy: true });
        var L = _roLocks[entity] = { cmd: cmd, label: label };
        _roApplyLocks_();
        var ctx = { setLabel: function (t) { L.label = t; _roApplyLocks_(); } };
        return Promise.resolve(_roNeedsReadback[entity] ? _roReadbackFirst_(entity) : true)
            .then(function (go) { return go ? work(ctx) : null; })
            .then(null, function (e) { try { console.warn('[RequestOrderDraft] ' + cmd + ' ended with an unexpected error', e); } catch (e2) { /* ignore */ } })
            .then(function () {
                if (_roLocks[entity] === L) delete _roLocks[entity];
                _roBtnsOf_(entity).forEach(_roUnmarkBtn_);
                try { if (after) after(); } catch (e3) { /* the DOM may be gone */ }
                return { busy: false };
            });
    }
    function _roCmd_(id, cmd, label, work) {
        return _roRun_('ro:' + id, cmd, label, work, function () { validateCard(id); });
    }
    function _roBusy_(id) { return !!_roLocks['ro:' + id]; }
    // Busy, or an earlier answer never arrived: then the press only reads the server back (nothing is sent, no validation
    // against a stale card) and the caller stops.
    function _roHold_(id) {
        if (_roBusy_(id)) return true;
        if (!_roNeedsReadback['ro:' + id]) return false;
        _roCmd_(id, 'readback', 'Checking…', function () { return null; });
        return true;
    }
    // ---- actions (all API-ready via KM.DB.*) ----
    // Collect per-line edits: each company cell = one request_order_line's approved_qty; schedule fields
    // (per tier) are applied to every line in that tier; optional tier note likewise.
    // Stable payload key per company cell: existing line → its line id; A2 phantom cell (no line, qty > 0)
    // → a NEW:: key that the backend turns into a new request_order_line (line-per-company). Phantom cells
    // with qty 0 are ignored (no empty line created). Returns null when the cell should be skipped.
    // ---- REV19 · calendar dates for <input type=date> ----
    // A stored schedule date reaches the page as 'yyyy-MM-dd' (13_ writes it; 51_ now sends Sheets Dates that way) or, from an
    // older backend, as a JSON instant ('2026-12-29T16:00:00.000Z' = 2026-12-30 in Taipei). Returns { value, invalid, raw }:
    // value is what the date input can hold; a non-empty value that is not a real date is reported (invalid), never dropped.
    function _roMonthValue_(v) {
        var raw=String(v==null?'':v).trim();
        if(/^\d{4}-(0[1-9]|1[0-2])$/.test(raw))return raw;
        // Sheet month cells may arrive as UTC timestamps of Taipei midnight.
        if(/^\d{4}-\d{2}-\d{2}/.test(raw)&&_roDateInputValue_(raw.slice(0,10)).invalid)return '';
        var day=_roDateInputValue_(raw);
        return day.invalid||!day.value?'':day.value.slice(0,7);
    }
    function _roDateInputValue_(v) {
        var raw = String(v == null ? '' : v).trim();
        if (!raw) return { value: '', invalid: false, raw: '' };
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
        if (m) {
            var u = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
            var ok = u.getUTCFullYear() === +m[1] && u.getUTCMonth() === +m[2] - 1 && u.getUTCDate() === +m[3];
            return { value: ok ? raw : '', invalid: !ok, raw: raw };
        }
        if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/.test(raw)) {
            var t = new Date(raw);
            if (!isNaN(t.getTime())) {
                var p = {};
                new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' })
                    .formatToParts(t).forEach(function (x) { p[x.type] = x.value; });
                return { value: p.year + '-' + p.month + '-' + p.day, invalid: false, raw: raw };
            }
        }
        return { value: '', invalid: true, raw: raw };
    }
    // Save/Submit refuse (explicitly) instead of clearing: a stored non-date still untouched, or a half-typed date (badInput).
    function _roDateProblems_(id) {
        var card = document.getElementById('ro-card-' + id), out = [];
        if (!card) return out;
        card.querySelectorAll('.ro-sched').forEach(function (s) {
            var label = s.getAttribute('data-label') || s.getAttribute('data-field');
            var tier = s.getAttribute('data-tier') === 'T2T3' ? 'T2 + T3' : 'T1';
            if (s.validity && s.validity.badInput) out.push(tier + ' ' + label + ': the date is incomplete or not a real date.');
            else if (s.hasAttribute('data-stored-invalid') && !String(s.value || '').trim()) {
                out.push(tier + ' ' + label + ': stored value "' + s.getAttribute('data-stored-invalid') + '" is not a valid date. Enter the correct date (it is not cleared automatically).');
            }
        });
        return out;
    }

    // ---- REV19 · unsaved edits survive re-renders ----
    // Every write (this card or another), Save Note and any late read re-render the whole list from the database. Edits the
    // Owner has typed but not saved are kept here and put back after each render; they are only sent by this card's own
    // Save/Submit, and dropped once that succeeds (or when the card is no longer an editable Draft).
    var _roDirty = {};
    function _roDirtyKey_(el) {
        var card = el.getAttribute('data-card') || ((el.closest && el.closest('.ro-decision-card')) || { id: '' }).id.replace(/^ro-card-/, '');
        if (!card || !el.classList) return null;
        if (el.classList.contains('ro-factory-select')) return { card: card, key: 'factory|' + card };
        if (el.classList.contains('ro-sched')) return { card: card, key: 'sched|' + card + '|' + el.getAttribute('data-tier') + '|' + el.getAttribute('data-field') };
        // A row is identified by its bucket + SKU (the row model's own key), never by its position: a T2 and a T3 row of one SKU
        // stay distinct, and a row that disappears takes its unsaved value with it instead of handing it to the next row.
        var tr = el.closest ? el.closest('tr[data-rk]') : null;
        // REV22: every row of a SKU + tier that has two rows (one company, two sites) adds its own line ids, and an input that holds a line is
        // keyed by that line, so an unsaved value never moves to the other site's line on a re-render.
        var row = tr ? JSON.stringify([tr.getAttribute('data-bucket') || '', tr.getAttribute('data-sku') || '']) + (tr.getAttribute('data-row-lines') ? '|lines:' + tr.getAttribute('data-row-lines') : '') : '';
        if (el.classList.contains('ro-co-input') && el.getAttribute('data-line-id')) return { card: card, key: 'co|' + card + '|line:' + el.getAttribute('data-line-id') };
        if (el.classList.contains('ro-co-input')) return row ? { card: card, key: 'co|' + card + '|' + row + '|' + el.getAttribute('data-company') } : null;
        if (el.classList.contains('ro-appr-input')) return row ? { card: card, key: 'appr|' + card + '|' + row } : null;
        if (el.classList.contains('ro-note-text')) {
            var box = el.closest ? el.closest('.ro-tier') : null;
            return { card: card, key: 'note|' + card + '|' + (box ? box.getAttribute('data-tier') : '') };
        }
        return null;
    }
    function _roDirtyTrack_(ev) {
        var el = ev && ev.target;
        if (!el || !el.closest || !el.closest('#ro-groups')) return;
        var k = _roDirtyKey_(el);
        if (!k) return;
        var tr = el.closest('tr[data-rk]');
        _roDirty[k.key] = { card: k.card, value: el.value, sku: tr ? (tr.getAttribute('data-sku') || '') : '',
            what: el.classList.contains('ro-appr-input') ? 'Approved value' : (el.classList.contains('ro-co-input') ? 'allocation' : '') };
    }
    if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('input', _roDirtyTrack_, true);
    function _roDirtyFind_(key, ent) {
        var card = document.getElementById('ro-card-' + ent.card);
        if (!card) return null;
        var list = card.querySelectorAll('.ro-sched, .ro-co-input, .ro-appr-input, .ro-note-text, .ro-factory-select');
        for (var i = 0; i < list.length; i++) {
            var k = _roDirtyKey_(list[i]);
            if (k && k.key === key) return list[i];
        }
        return null;
    }
    function _roDirtyRestore_() {
        var touched = {}, dropped = {};
        Object.keys(_roDirty).forEach(function (key) {
            var ent = _roDirty[key], card = document.getElementById('ro-card-' + ent.card);
            if (!card || !(card.getAttribute('data-status') === 'draft' || card.getAttribute('data-status') === 'pending_approval' && /^(sched|factory)\|/.test(key))) { delete _roDirty[key]; return; }
            if (ent.summaryTier) {
                var tier = card.querySelector('.ro-tier[data-tier="' + ent.summaryTier + '"]');
                if (tier && summaryTargetKey(tier,ent.sku) === key) { setSummaryTarget(tier,ent.sku,ent.value); touched[ent.card] = true; return; }
            }
            var el = _roDirtyFind_(key, ent);
            if (!el) {   // the row it belonged to no longer exists (e.g. another user cancelled a line): say so, never drop it silently
                delete _roDirty[key];
                if (ent.what && ent.sku) { var dl = dropped[ent.card] || (dropped[ent.card] = []), dm = ent.what + ' for ' + ent.sku; if (dl.indexOf(dm) < 0) dl.push(dm); }
                return;
            }
            el.value = ent.value;
            if (el.classList.contains('ro-co-input') || el.classList.contains('ro-appr-input')) {
                var rk = el.getAttribute('data-rk'), appr = card.querySelector('.ro-appr-input[data-rk="' + rk + '"]');
                if (appr) appr.setAttribute('data-manual', '1');
                setRowCompaniesEditable_(card, rk, true);
            }
            if (el.classList.contains('ro-note-text')) { var box = el.closest('.ro-note-box'); if (box) box.style.display = 'block'; }
            if (card.getAttribute('data-status') === 'draft') touched[ent.card] = true;
        });
        Object.keys(touched).forEach(function (id) { recomputeCard(id); });
        Object.keys(dropped).forEach(function (id) {   // REV22 R3: shown until the next render of this card
            var card = document.getElementById('ro-card-' + id);
            if (!card) return;
            var div = document.createElement('div');
            div.className = 'ro-dirty-dropped'; div.setAttribute('role', 'status');
            div.style.cssText = 'color:#B45309;font-size:12px;margin:4px 0;';
            div.textContent = 'Your unsaved ' + dropped[id].join(', ') + ' was cleared because the lines changed.';
            var tier = card.querySelector('.ro-tier');
            if (tier && tier.parentNode) tier.parentNode.insertBefore(div, tier); else card.appendChild(div);
        });
    }
    function _roDirtySnapshot_(id, prefix) {
        var snap = {};
        // Without a prefix = what Save/Submit send (dates, allocation); an unsaved tier note is NOT sent by them, so it stays dirty.
        Object.keys(_roDirty).forEach(function (k) { if (_roDirty[k].card === id && (prefix ? k.indexOf(prefix) === 0 : !/^(note|factory)\|/.test(k))) snap[k] = _roDirty[k].value; });
        return snap;
    }
    function _roDirtyClear_(snap) {   // drop what was sent; an edit typed while the write was in flight stays
        Object.keys(snap).forEach(function (k) { if (_roDirty[k] && _roDirty[k].value === snap[k]) delete _roDirty[k]; });
    }

    function cellPayloadKey(ci) {
        var lid = ci.getAttribute('data-line-id');
        if (lid) return { key: lid, isNew: false };
        if (ci.getAttribute('data-new-line') === '1') {
            var qty = parseInt(ci.value, 10) || 0;
            if (qty <= 0) return null;   // nothing to allocate → no new line
            return { key: 'NEW::' + ci.getAttribute('data-rk') + '::' + ci.getAttribute('data-company'), isNew: true };
        }
        return null;
    }

    function collectDraftLineEdits(id, changedOnly) {
        var card = document.getElementById('ro-card-' + id);
        if (!card) return [];
        var byLine = {};
        card.querySelectorAll('.ro-co-input').forEach(function (ci) {
            if (isPendingRow(id,ci.closest('tr[data-rk]'))) return;
            var k = cellPayloadKey(ci); if (!k) return;
            if (k.isNew) {
                byLine[k.key] = byLine[k.key] || {
                    new_line: true,
                    request_order_id: id,
                    sku: ci.getAttribute('data-sku') || '',
                    company: ci.getAttribute('data-company') || '',
                    request_bucket: ci.getAttribute('data-bucket') || '',
                    units_per_carton: parseFloat(ci.getAttribute('data-upc')) || 0
                };
                if (ci.getAttribute('data-add-key')) {
                    byLine[k.key].manual_add_key = ci.getAttribute('data-add-key') + '_' + ci.getAttribute('data-company');
                    byLine[k.key].request_month = ci.getAttribute('data-month');
                }
            } else {
                byLine[k.key] = byLine[k.key] || { request_order_line_id: k.key };
            }
            byLine[k.key].approved_qty = parseInt(ci.value, 10) || 0;
        });
        // Schedule per tier → map onto that tier's line ids AND any new lines being created in that tier.
        card.querySelectorAll('.ro-tier').forEach(function (tierEl) {
            var sched = {};
            tierEl.querySelectorAll('.ro-sched').forEach(function (s) { sched[s.getAttribute('data-field')] = String(s.value || '').trim(); });
            if (!Object.keys(sched).length) return;
            tierEl.querySelectorAll('.ro-co-input').forEach(function (ci) {
                var k = cellPayloadKey(ci); if (!k || !byLine[k.key]) return;   // only attach to rows we are sending
                if (sched.inspection_date !== undefined) byLine[k.key].inspection_date = sched.inspection_date;
                if (sched.expected_ready_date !== undefined) byLine[k.key].expected_ready_date = sched.expected_ready_date;
                if (sched.expected_ship_date !== undefined) byLine[k.key].expected_ship_date = sched.expected_ship_date;
                if (sched.supplier_expected_ready_date !== undefined) byLine[k.key].supplier_expected_ready_date = sched.supplier_expected_ready_date;
            });
        });
        return Object.keys(byLine).map(function (k) { return byLine[k]; }).filter(function (edit) {
            if (!changedOnly || edit.new_line) return true;
            var original = (roLinesCache[id] || []).filter(function (line) { return line.requestOrderLineId === edit.request_order_line_id; });
            if (original.length !== 1) return true;
            var line = original[0], dates = { inspection_date: 'inspectionDate', expected_ready_date: 'expectedReadyDate', expected_ship_date: 'expectedShipDate', supplier_expected_ready_date: 'supplierExpectedReadyDate' };
            if (Number(edit.approved_qty) !== Number(line.approvedQty)) return true;
            return Object.keys(dates).some(function (field) { return edit[field] !== undefined && edit[field] !== _roDateInputValue_(line[dates[field]]).value; });
        });
    }

    function _roSubmitWrite_(fn, payload, ctx, attempt) {
        return _roSend_(fn, payload).catch(function (e) {
            // Only this typed refusal proves the lock was never acquired and no write began.
            if (!e || e.code !== 'PO_LOCK_UNAVAILABLE' || e.zero_write !== true || attempt >= 2) throw e;
            ctx.setLabel('Waiting for lock...');
            return new Promise(function (resolve) { setTimeout(resolve, 1000 * (attempt + 1)); }).then(function () {
                ctx.setLabel('Submitting...');
                return _roSubmitWrite_(fn, payload, ctx, attempt + 1);
            });
        });
    }

    function saveDraft(id) {
        if (_roHold_(id)) return;   // REV19: one command per card at a time
        syncPendingCancellations();
        var bad = validateCard(id);
        bad = bad.concat(_roDateProblems_(id));   // REV19
        if (bad.length) { alert('Cannot save — fix these first:' + NL + NL + bad.join(NL)); return; }
        var entries = pendingCancelEntries(id), ids = [].concat.apply([],entries.map(function (e) { return e.ids; }));
        var option = roPoGroupingEdits[id];
        if (option && !poGroupingReady()) { alert('合併 PO 選項需要先更新 GS；本次尚未送出。'); return; }
        var lines = collectDraftLineEdits(id,ids.length > 0 || !!option || (roPendingAdds[id] || []).length > 0);
        if (lines.some(function (l) { return l.manual_add_key; }) && !manualAddReady()) { alert('Add SKU 需要先更新 GS；尚未送出。'); return; }
        if (!lines.length && !ids.length && !option) { alert('Nothing to save.'); return; }
        if (ids.length && !confirm('儲存本張 Request：取消 ' + entries.length + ' 個 SKU／分期項目（' + ids.length + ' 筆明細）。\n' + entries.map(function (e) { return e.sku + ' · ' + e.bucket; }).join('\n') + '\n取消保留歷史；其餘數量與日期修改也會保存。若中途出錯，可能只有部分已儲存；系統會停止並核對，不會自動重送。')) return;
        var sent = _roDirtySnapshot_(id);   // REV19
        var originalIds = (roLinesCache[id] || []).map(function (l) { return l.requestOrderLineId; });
        var entity = 'ro:' + id;
        return _roCmd_(id, 'save', 'Saving…', function (ctx) {
            var warnings = [], cancelResult = null, failure = null, phase = option ? 'option' : 'edits', optionWritten = false;
            // Existing endpoints are sequential, not a cross-endpoint transaction. Never continue after an unconfirmed write.
            var write = option ? transition(id,'set_po_grouping',{po_grouping_mode:option.mode,expected_po_grouping_mode:option.expected,expected_note:option.note}).then(function (data) {
                if (!data || data.po_grouping_mode !== option.mode) throw new Error('合併 PO 選項未確認，已停止後續儲存。');
                optionWritten = true;
            }) : Promise.resolve();
            write = write.then(function () { phase = 'edits'; return lines.length ? _roSend_(window.KM.DB.updateRequestOrderLineQty,{lines:lines}) : null; });
            return write.then(function (data) {
                warnings = data && data.warnings || [];
                if (!ids.length) return;
                if (lines.length && (!data || data.updated !== lines.length || data.skipped !== 0)) {
                    var incomplete = new Error('數量／日期未完整確認，取消尚未送出。');
                    incomplete.kmServerAnswered = true; incomplete.zero_write = false; throw incomplete;
                }
                phase = 'cancellations'; ctx.setLabel('Cancelling…');
                return cancelSkuWrite(id,{request_order_line_ids:ids,actor:'operation-system'},0).then(function (result) { cancelResult = result; });
            }).catch(function (e) { failure = e; }).then(function () {
                // A proven pre-write lock refusal needs no refresh when this save had no earlier quantity write.
                if (failure && failure.kmServerAnswered === true && failure.zero_write === true && !lines.length && !optionWritten) {
                    cancelProgress(id,'寫入尚未開始，標記已保留；請稍後再按 Save。');
                    alert('Save 未寫入：' + failure.message + '\n取消標記已保留。'); return;
                }
                ctx.setLabel('Checking…');
                if (failure && (_roIsUnknown_(failure) || failure.zero_write !== true && !failure.kmNotSent)) _roNeedsReadback[entity] = true;
                return readCancelledRequest(id).then(function (ok) {
                    var all = _roGetLines();
                    var verifiedCancels = !ids.length || cancelResult && cancelResult.cancelled_lines === ids.length && cancelResult.skipped === 0 && entries.every(function (entry) {
                        return entry.ids.every(function (lid) { var hits = all.filter(function (l) { return l.requestOrderLineId === lid; }); return hits.length === 1 && hits[0].requestOrderId === id && hits[0].sku === entry.sku && hits[0].requestBucket === entry.bucket && hits[0].lineStatus === 'cancelled'; });
                    });
                    var dateFields = {inspection_date:'inspectionDate',expected_ready_date:'expectedReadyDate',expected_ship_date:'expectedShipDate',supplier_expected_ready_date:'supplierExpectedReadyDate'};
                    var verifiedEdits = lines.every(function (edit) {
                        var hits = all.filter(function (l) { return l.requestOrderId === id && (edit.new_line ? (!!edit.manual_add_key || originalIds.indexOf(l.requestOrderLineId) < 0) && l.sku === edit.sku && companyOf(l) === edit.company && l.requestBucket === edit.request_bucket : l.requestOrderLineId === edit.request_order_line_id); });
                        return hits.length === 1 && hits[0].lineStatus !== 'cancelled' && Number(hits[0].approvedQty) === Number(edit.approved_qty) && (!edit.manual_add_key || String(hits[0].note || '').split('\n').indexOf('[RO_MANUAL_ADD_V1:' + edit.manual_add_key + ']') >= 0 && hits[0].requestMonth === edit.request_month) && Object.keys(dateFields).every(function (field) { return edit[field] === undefined || _roDateInputValue_(hits[0][dateFields[field]]).value === edit[field]; });
                    });
                    var parents = _roGetOrders().filter(function (o) { return o.requestOrderId === id; });
                    var remaining = all.some(function (l) { return l.requestOrderId === id && l.lineStatus !== 'cancelled'; });
                    var verifiedParent = parents.length === 1 && parents[0].status === (remaining ? 'draft' : 'cancelled');
                    var verifiedOption = !option || parents.length === 1 && poGroupingMode(parents[0]) === option.mode;
                    var optionConfirmed = option && ok && verifiedOption && roPoGroupingEdits[id] === option;
                    if (optionConfirmed) delete roPoGroupingEdits[id];
                    var verified = ok && !failure && verifiedParent && verifiedCancels && verifiedEdits && verifiedOption;
                    if (verified) { _roDirtyClear_(sent); delete roPendingAdds[id]; delete _roNeedsReadback[entity]; renderFromDb(); }
                    else if (!failure || !ok || _roNeedsReadback[entity]) _roNeedsReadback[entity] = true;
                    if (optionConfirmed && !verified) renderFromDb();
                    var fresh = document.getElementById('ro-card-' + id);
                    if (fresh) {
                        fresh.classList.add('is-expanded'); var expand = fresh.querySelector('.sp-btn-expand'); if (expand) expand.textContent = 'Collapse';
                        recomputeCard(id);
                        cancelProgress(id,verified ? '已儲存，取消與數量已核對。' : '保存未完整確認，請核對目前資料；未確認步驟不自動重送。');
                        // Reference calculations are independent; they do not hold the card's write lock.
                        var readSeq = _roReadSeq;
                        Promise.resolve().then(function () { if (readSeq === _roReadSeq) return loadDecisionDetails(id); }).catch(function () {});
                    }
                    if (verified) alert(warnings.length ? 'Draft saved with warnings:' + NL + warnings.join(NL) : 'Draft saved.');
                    else alert('Save 尚未完整確認' + (failure ? '（' + (phase === 'option' ? '合併 PO 選項' : phase === 'edits' ? '數量／日期' : '取消') + '：' + failure.message + '）' : '') + '。已停止後續步驟；請核對讀回資料，不會自動重送。');
                }).catch(function () {
                    _roNeedsReadback[entity] = true;
                    alert('Save 已嘗試送出，但結果讀回失敗。請先核對 Request，不要重送。');
                });
            });
        });
    }

    function savePendingDates(id) {
        if (_roHold_(id)) return;
        var bad = _roDateProblems_(id);
        if (bad.length) { alert('Cannot save dates: ' + bad.join(NL)); return; }
        var card = document.getElementById('ro-card-' + id), edits = [];
        if (!card || card.getAttribute('data-status') !== 'pending_approval') return;
        card.querySelectorAll('.ro-tier').forEach(function (tierEl) {
            var dates = {};
            tierEl.querySelectorAll('.ro-sched').forEach(function (el) { dates[el.getAttribute('data-field')] = el.value; });
            var tierLines = (roLinesCache[id] || []).filter(function (l) { return l.lineStatus !== 'cancelled' && tierOf(l.requestBucket) === tierEl.getAttribute('data-tier'); });
            var first = tierLines[0] || {}, fields = { inspection_date: 'inspectionDate', expected_ready_date: 'expectedReadyDate', expected_ship_date: 'expectedShipDate', supplier_expected_ready_date: 'supplierExpectedReadyDate' };
            Object.keys(dates).forEach(function (k) { if (dates[k] === _roDateInputValue_(first[fields[k]]).value) delete dates[k]; });
            if (!Object.keys(dates).length) return;
            tierLines.forEach(function (l) {
                var expected = { inspection_date: _roDateInputValue_(l.inspectionDate).value,
                    expected_ready_date: _roDateInputValue_(l.expectedReadyDate).value,
                    expected_ship_date: _roDateInputValue_(l.expectedShipDate).value,
                    supplier_expected_ready_date: _roDateInputValue_(l.supplierExpectedReadyDate).value };
                if (Object.keys(dates).some(function (k) { return dates[k] !== expected[k]; })) {
                    edits.push(Object.assign({ request_order_line_id: l.requestOrderLineId, expected_schedule: expected }, dates));
                }
            });
        });
        if (!edits.length) { alert('No date changes to save.'); return; }
        var sent = _roDirtySnapshot_(id);
        return _roCmd_(id, 'save-dates', 'Saving...', function () {
            return _roSend_(window.KM.DB.updateRequestOrderLineQty, { lines: edits }).then(function () {
                _roDirtyClear_(sent); return loadAndRender();
            }, function (e) { return _roFail_('ro:' + id, 'Save dates', e); });
        });
    }

    function transition(id, t, extra) {
        var payload = Object.assign({ request_order_id: id, transition: t, actor: 'operation-system' }, extra || {});
        return _roSend_(window.KM.DB.updateRequestOrderStatus, payload);   // REV19: the caller holds the card lock and reads back
    }

    function submit(id) {
        if (_roHold_(id)) return;
        if ((roPendingAdds[id] || []).length) { alert('請先按 Save 保存新增 SKU，核對後再 Submit。'); return; }
        if (groupingBlocked(id)) return;
        if (roPoGroupingEdits[id]) { alert('請先按 Save 保存合併 PO 選項，核對後再 Submit。'); return; }
        if (pendingCancelEntries(id).length) { alert('請先按 Save 儲存待取消項目，核對後再 Submit。'); return; }
        var bad = validateCard(id);
        bad = bad.concat(_roDateProblems_(id));   // REV19
        if (bad.length) { alert('Fix quantity, company allocation or date errors before Submit:' + NL + NL + bad.join(NL)); return; }
        var lines = collectDraftLineEdits(id, true);
        var sent = _roDirtySnapshot_(id);   // REV19
        // REV19: ONE command covers save-before-submit, the submit and the readback.
        return _roCmd_(id, 'submit', lines.length ? 'Saving…' : 'Submitting…', function (ctx) {
            var saved = lines.length ? _roSubmitWrite_(window.KM.DB.updateRequestOrderLineQty, { lines: lines }, ctx, 0) : Promise.resolve();
            return saved.then(function () { _roDirtyClear_(sent); ctx.setLabel('Submitting…'); return _roSubmitWrite_(window.KM.DB.updateRequestOrderStatus, { request_order_id: id, transition: 'submit', actor: 'operation-system' }, ctx, 0); })
                .then(function () { return loadAndRender(); }, function (e) { return _roFail_('ro:' + id, 'Submit', e); });
        });
    }

    // ---- X (cancel tier) + Add Note ----
    function cancelProgress(id, message) {
        var card = document.getElementById('ro-card-' + id), host = card && card.querySelector('.sp-card-details');
        if (!host) return;
        var status = host.querySelector('.ro-cancel-progress');
        if (!status) { status = document.createElement('p'); status.className = 'ro-cancel-progress'; status.setAttribute('role','status'); status.style.cssText = 'margin:8px 0;color:#526172;font-size:12px;'; host.prepend(status); }
        status.textContent = message;
    }

    function cancelSkuWrite(id, payload, attempt) {
        return _roSend_(window.KM.DB.cancelRequestOrderTier, payload).catch(function (e) {
            // Only the server's exact pre-lock refusal proves this attempt never wrote.
            if (!e || e.kmServerAnswered !== true || e.code !== 'PO_LOCK_UNAVAILABLE' || e.stage !== 'lock' || e.zero_write !== true || attempt >= 1) throw e;
            cancelProgress(id, '等待寫入鎖，準備重試（1/1）…');
            return new Promise(function (resolve) { setTimeout(resolve,1000); }).then(function () { return cancelSkuWrite(id,payload,attempt+1); });
        });
    }

    function readCancelledRequest(id) {
        if (!_roEffectiveWorkspace() || !_roReadModel || _roCancelReadInFlight) return loadAndRender();
        var baseline = _roReadModel, seq = ++_roReadSeq;
        var db = window.KM.DB, epoch = JSON.stringify(typeof db.sourceWriteEpoch === 'function' ? db.sourceWriteEpoch() : null);
        var environment = typeof db.envId === 'function' ? db.envId() : null;
        roDecisionReads = {};
        // A signal-bearing read never attaches to a pre-write in-flight workspace request.
        var opts = typeof AbortController === 'function' ? {signal:new AbortController().signal} : null;
        if (!opts) return loadAndRender();
        var read = Promise.resolve().then(function () {
            return window.KM.api.getWorkspace('requestOrder',{filters:{requestOrderId:id},page:{number:1,size:1},include:{summary:false,orders:true,details:true,filterOptions:false}},opts);
        }).then(function (env) {
            // Concurrent cards fall back to the existing full read, which verifies both results.
            if (seq !== _roReadSeq) return _roLastRead !== read ? Promise.resolve(_roLastRead).then(function (ok) { return environment === (typeof db.envId === 'function' ? db.envId() : null) && ok; }) : false;
            if (baseline !== _roReadModel || epoch !== JSON.stringify(typeof db.sourceWriteEpoch === 'function' ? db.sourceWriteEpoch() : null) || environment !== (typeof db.envId === 'function' ? db.envId() : null)) return false;
            var d = env && env.success && env.data, p = d && d.pagination, orders = d && d.requestOrders;
            var details = d && d.detailsByRequestOrderId, raw = details && details[id] && details[id].lines;
            if (!p || p.pageNumber !== 1 || p.pageSize !== 1 || p.totalItems !== 1 || p.totalPages !== 1 || !Array.isArray(orders) || orders.length !== 1 || orders[0].requestOrderId !== id ||
                !details || Object.keys(details).length !== 1 || !Array.isArray(raw) || !Number.isSafeInteger(orders[0].lineCount) || raw.length !== orders[0].lineCount) return false;
            var fresh = window.KM.DB.adaptRequestOrderWorkspace(d), seen = {};
            if (!fresh || !Array.isArray(fresh.orders) || fresh.orders.length !== 1 || fresh.orders[0].requestOrderId !== id || !Array.isArray(fresh.lines) || fresh.lines.length !== raw.length || !Array.isArray(fresh.lineSources)) return false;
            if (!fresh.lines.every(function (l) { if (l.requestOrderId !== id || !l.requestOrderLineId || seen[l.requestOrderLineId]) return false; seen[l.requestOrderLineId] = true; return true; })) return false;
            if (baseline.lines.some(function (l) { return l.requestOrderId !== id && seen[l.requestOrderLineId]; })) return false;
            var replaced = {}; baseline.lines.filter(function (l) { return l.requestOrderId === id; }).concat(fresh.lines).forEach(function (l) { replaced[l.requestOrderLineId] = true; });
            _roReadModel = Object.assign({},baseline,{
                orders:baseline.orders.filter(function (o) { return o.requestOrderId !== id; }).concat(fresh.orders),
                lines:baseline.lines.filter(function (l) { return l.requestOrderId !== id; }).concat(fresh.lines),
                lineSources:baseline.lineSources.filter(function (s) { return s.requestOrderId !== id && !replaced[s.requestOrderLineId]; }).concat(fresh.lineSources.filter(function (s) { return s.requestOrderId === id || seen[s.requestOrderLineId]; }))
            });
            renderFromDb();
            return true;
        }).catch(function () { return false; });
        _roLastRead = read; _roCancelReadInFlight = read;
        return read.then(function (ok) { if (_roCancelReadInFlight === read) _roCancelReadInFlight = null; return ok; });
    }

    function cancelSkuTier(button) {
        var id = button.getAttribute('data-card'), sku = button.getAttribute('data-sku'), bucket = button.getAttribute('data-bucket');
        if (pendingPreviewHeld(id)) return;
        if ((roPendingAdds[id] || []).some(function (a) { return a.sku === sku && a.bucket === bucket; })) {
            roPendingAdds[id] = roPendingAdds[id].filter(function (a) { return a.sku !== sku || a.bucket !== bucket; });
            repaintAddedCard(id); return;
        }
        var card = document.getElementById('ro-card-' + id);
        var orders = _roGetOrders().filter(function (o) { return o.requestOrderId === id; });
        if (!card || card.getAttribute('data-status') !== 'draft' || orders.length !== 1 || orders[0].status !== 'draft' || ['T1','T2','T3'].indexOf(bucket) < 0) return;
        var lines = (roLinesCache[id] || []).filter(function (l) { return l.requestOrderId === id && l.sku === sku && l.requestBucket === bucket && l.lineStatus !== 'cancelled'; });
        var ids = lines.map(function (l) { return l.requestOrderLineId; });
        if (!ids.length || ids.some(function (lid,i) { return !lid || ids.indexOf(lid) !== i; })) { alert('明細身分不完整，請重新讀取後再操作。未送出取消。'); return; }
        var key = pendingCancelKey(sku,bucket), map = roPendingCancels[id] || (roPendingCancels[id] = {});
        if (map[key]) return;
        map[key] = {sku:sku,bucket:bucket,ids:ids.slice().sort(),signature:pendingLineSignature(lines),sourceSignature:pendingSourceSignature(lines),conflict:false};
        closeDecisionProof(); pendingCancelPreview(id);
    }

    function cancelTier(id, tier) {
        if (pendingPreviewHeld(id)) return;
        var card = document.getElementById('ro-card-' + id);
        if (!card) return;
        var tierEl = card.querySelector('.ro-tier[data-tier="' + tier + '"]');
        if (!tierEl) return;
        var buttons = Array.prototype.slice.call(tierEl.querySelectorAll('.ro-sku-cancel'));
        buttons.forEach(cancelSkuTier);
    }
    var roPendingAdds = {};
    function manualAddReady() {
        var g = window.KM_PRODUCTION_GUARD_;
        return !!g && typeof g.canAddRequestSku === 'function' && g.canAddRequestSku();
    }
    function pendingAddLines(id, persisted) {
        var out = [];
        (roPendingAdds[id] || []).forEach(function (a) {
            RO_CANON_COMPANIES.forEach(function (co) {
                var marker = '[RO_MANUAL_ADD_V1:' + a.key + '_' + co + ']';
                if (persisted.some(function (l) { return String(l.note || '').split('\n').indexOf(marker) >= 0; })) return;
                out.push({requestOrderId:id,sku:a.sku,company:co,requestBucket:a.bucket,requestMonth:a.month,unitsPerCarton:a.upc,
                    series:a.series,requestedQty:a.quantities[co],approvedQty:a.quantities[co],lineStatus:'draft',manualAddKey:a.key});
            });
        });
        return out;
    }
    function repaintAddedCard(id) {
        closeDecisionProof();
        var old = document.getElementById('ro-card-' + id), orders = _roGetOrders().filter(function(o){return o.requestOrderId===id;});
        if (!old || orders.length!==1) return;
        var wrapper=document.createElement('div');wrapper.innerHTML=renderCard(orders[0],_roGetLines().filter(function(l){return l.requestOrderId===id;}));
        old.replaceWith(wrapper.firstElementChild);
        _roDirtyRestore_();
        if(pendingCancelEntries(id).length)pendingCancelPreview(id);
        var card = document.getElementById('ro-card-' + id);
        if (card) {card.classList.add('is-expanded');var b=card.querySelector('.sp-btn-expand');if(b)b.textContent='Collapse';recomputeCard(id);loadDecisionDetails(id);}
    }
    function addSku(id,tier) {
        if (_roHold_(id)) return;
        if (!manualAddReady()) {alert('Add SKU 需要先更新 GS；尚未送出。');return;}
        var order = _roGetOrders().filter(function (o) {return o.requestOrderId===id;});
        if (order.length!==1 || order[0].status!=='draft' || ['T1','T2T3'].indexOf(tier)<0) return;
        var old=document.getElementById('ro-add-sku-dialog');if(old)return;
        var all=_roGetSkuMaster(), count={};
        all.forEach(function(s){count[s.sku]=(count[s.sku]||0)+1;});
        var choices=all.filter(function(s){return count[s.sku]===1 && !_roSkuTerminal(s) && Number.isSafeInteger(Number(s.unitsPerCarton)) && Number(s.unitsPerCarton)>0;}).sort(function(a,b){return String(a.sku).localeCompare(String(b.sku));});
        var modal=document.createElement('dialog');modal.id='ro-add-sku-dialog';modal.className='pc-modal ro-details-modal';
        modal.setAttribute('aria-labelledby','ro-add-sku-title');
        modal.innerHTML='<form method="dialog"><div class="pc-modal__head"><h3 id="ro-add-sku-title">Add SKU</h3><button type="button" class="pc-modal__close" aria-label="關閉">&times;</button></div><div class="pc-modal__body ro-add-sku-fields">' +
            '<label>SKU<select name="sku" required><option value="">選擇 SKU</option>' + choices.map(function(s){return '<option value="'+esc(s.sku)+'">'+esc(s.sku)+'</option>';}).join('') + '</select></label>' +
            '<label>分期<select name="bucket">' + (tier==='T1'?['T1']:['T2','T3']).map(function(b){return '<option>'+b+'</option>';}).join('') + '</select></label>' +
            '<label>申請月份<input type="month" name="month" required></label>' + RO_CANON_COMPANIES.map(function(co){return '<label>'+co+'<input type="number" name="'+co+'" min="0" step="1" value="0" required></label>';}).join('') +
            '<p role="status" class="ro-add-sku-error"></p><button type="submit" class="sp-btn sp-btn-save">加入下單卡</button></div></form>';
        function close(){modal.close();}
        modal.querySelector('.pc-modal__close').onclick=close;
        modal.addEventListener('close',function(){modal.remove();},{once:true});
        var form=modal.querySelector('form');
        form.elements.bucket.onchange=function(){var months=roDistinct((roLinesCache[id]||[]).filter(function(l){return l.requestBucket===form.elements.bucket.value && l.lineStatus!=='cancelled';}).map(function(l){return _roMonthValue_(l.requestMonth);}));form.elements.month.value=months.length===1?months[0]:'';};
        form.elements.bucket.onchange();
        form.onsubmit=function(ev){
            ev.preventDefault();if(_roHold_(id))return;
            var sku=form.elements.sku.value,bucket=form.elements.bucket.value,month=form.elements.month.value,quantities={},master=choices.filter(function(s){return s.sku===sku;});
            RO_CANON_COMPANIES.forEach(function(co){quantities[co]=Number(form.elements[co].value);});
            var duplicate=(roLinesCache[id]||[]).some(function(l){return l.sku===sku && l.requestBucket===bucket && l.lineStatus!=='cancelled';}) || (roPendingAdds[id]||[]).some(function(a){return a.sku===sku && a.bucket===bucket;});
            var valid=master.length===1 && /^(T1|T2|T3)$/.test(bucket) && tierOf(bucket)===tier && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) && RO_CANON_COMPANIES.every(function(co){return form.elements[co].value.trim()!=='' && Number.isSafeInteger(quantities[co]) && quantities[co]>=0;}) && RO_CANON_COMPANIES.reduce(function(n,co){return n+quantities[co];},0)>0;
            if(!valid || duplicate){modal.querySelector('[role=status]').textContent=duplicate?'此 SKU 已有相同分期，請修改既有明細。':'請核對 SKU、分期、月份及公司數量。';return;}
            var key='ADD_'+Date.now()+'_'+Math.random().toString(36).slice(2,14);
            (roPendingAdds[id]||(roPendingAdds[id]=[])).push({sku:sku,bucket:bucket,month:month,upc:Number(master[0].unitsPerCarton),series:master[0].series||'',quantities:quantities,key:key});
            close();repaintAddedCard(id);cancelProgress(id,'SKU 已加入本機下單卡，尚未儲存；請按上方 Save。手動新增不推定站點缺口。');
        };
        document.body.appendChild(modal);modal.showModal();
    }
    function addNote(id, tier) {
        var box = document.getElementById('ro-note-box-' + id + '-' + tier);
        if (box) box.style.display = (box.style.display === 'none' ? 'block' : 'none');
    }
    function renderTierNotes(lines) {
        var notes=Object.create(null);
        lines.forEach(function(l){
            var text=String(l.note||'').split('\n').filter(function(s){return !/^\[RO_MANUAL_ADD_V1:[A-Za-z0-9_-]+\]$/.test(s);}).join('\n').trim();
            if(!text)return;
            (notes[text]||(notes[text]=[])).push(l.sku);
        });
        return Object.keys(notes).map(function(text){return '<div class="ro-saved-note"><strong>'+esc(roDistinct(notes[text]).join(', '))+'</strong><p>'+esc(text)+'</p></div>';}).join('');
    }
    function saveTierNote(id, tier) {
        if (_roHold_(id)) return;
        var box = document.getElementById('ro-note-box-' + id + '-' + tier);
        var card = document.getElementById('ro-card-' + id);
        if (!box || !card) return;
        var ta = box.querySelector('.ro-note-text');
        var note = ta ? String(ta.value || '').trim() : '';
        if (!note) { alert('Enter a note first.'); return; }
        var tierEl = card.querySelector('.ro-tier[data-tier="' + tier + '"]');
        var ids = [];
        tierEl.querySelectorAll('.ro-co-input').forEach(function (ci) { var lid = ci.getAttribute('data-line-id'); if (lid && ids.indexOf(lid) === -1) ids.push(lid); });
        if (!ids.length) { alert('No lines to attach the note to.'); return; }
        var lines = ids.map(function (lid) {
            var old=(roLinesCache[id]||[]).filter(function(l){return l.requestOrderLineId===lid;})[0],text=String(old&&old.note||'');
            var next=text===note||text.slice(-(note.length+1))==='\n'+note?text:(text?text+'\n':'')+note;
            return { request_order_line_id: lid, note: next };
        });
        var sentNote = _roDirtySnapshot_(id, 'note|' + id + '|' + tier);   // REV19: only the note is sent; unsaved dates/allocation stay dirty
        return _roCmd_(id, 'note:' + tier, 'Saving…', function () {
            return _roSend_(window.KM.DB.updateRequestOrderLineQty, { lines: lines }).then(function () {
                _roDirtyClear_(sentNote);
                alert('Note saved to the tier lines (request_order_lines.note).'); return loadAndRender();
            }, function (e) { return _roFail_('ro:' + id, 'Save note', e); });
        });
    }

    // ---- Company Allocation popup (read-only) ----
    var COMPANY_LABEL = function (c) { return (c === '—' || !c) ? 'Unassigned' : c; };

    function closeAllocation() {
        var m = document.getElementById('ro-alloc-modal'); if (m) m.remove();
        var o = document.getElementById('ro-alloc-overlay'); if (o) o.remove();
        document.removeEventListener('keydown', allocEscHandler, true);
    }
    function allocEscHandler(e) { if (e.key === 'Escape') closeAllocation(); }

    // Build allocation rows for (card, sku, company): prefer request_order_line_sources, else fall back
    // to this card's request_order_lines grouped by bucket (site-level source pending).
    function allocationRows(id, sku, company) {
        var cardLines = (roLinesCache[id] || []).filter(function (l) {
            return l.lineStatus !== 'cancelled' && l.sku === sku && (String(l.company || '').trim() || '—') === company;
        });
        var lineIds = {};
        cardLines.forEach(function (l) { if (l.requestOrderLineId) lineIds[l.requestOrderLineId] = 1; });

        var sources = _roGetLineSources();
        var matched = sources.filter(function (s) {
            if (s.requestOrderLineId && lineIds[s.requestOrderLineId]) return true;
            return (s.requestOrderId === id && s.sku === sku && (String(s.company || '').trim() || '—') === company);
        });

        if (matched.length) {
            return { pending: false, rows: matched.map(function (s) {
                return { company: s.company || company, sku: s.sku || sku, tier: s.tierType, month: _roMonthValue_(s.sourceMonth) || s.sourceMonth,
                    country: s.country, marketplace: s.marketplace, requested: s.requestedQty, approved: s.approvedQty,
                    shortage: s.shortageQty, note: s.note };
            }) };
        }
        // Fallback — request_order_lines grouped by bucket (no site detail available).
        return { pending: true, rows: cardLines.map(function (l) {
            return { company: l.company || company, sku: l.sku, tier: l.requestBucket, month: _roMonthValue_(l.requestMonth) || l.requestMonth,
                country: '', marketplace: '', requested: l.requestedQty, approved: l.approvedQty,
                shortage: (l.shortageQty === '' || l.shortageQty == null) ? '' : l.shortageQty, note: l.note };
        }) };
    }

    function showAllocation(id, sku, company) {
        closeAllocation();   // never stack popups
        var data = allocationRows(id, sku, company);
        if (!data.rows.length) {
            data = { pending: true, rows: [], empty: true };
        }
        function cell(v) { return (v === '' || v == null) ? '--' : esc(String(v)); }
        function numCell(v) { return (v === '' || v == null) ? '--' : num(v).toLocaleString(); }
        var bodyRows = data.rows.map(function (r) {
            return '<tr>' +
                '<td>' + esc(COMPANY_LABEL(r.company)) + '</td>' +
                '<td>' + cell(r.sku) + '</td>' +
                '<td>' + cell(r.tier) + '</td>' +
                '<td>' + cell(r.month) + '</td>' +
                '<td>' + cell(r.country) + '</td>' +
                '<td>' + cell(r.marketplace) + '</td>' +
                '<td class="pc-num">' + numCell(r.requested) + '</td>' +
                '<td class="pc-num">' + numCell(r.approved) + '</td>' +
                '<td class="pc-num">' + numCell(r.shortage) + '</td>' +
                '<td>' + cell(r.note) + '</td>' +
            '</tr>';
        }).join('');
        var pendingBanner = data.empty
            ? '<div class="ro-alloc-pending">No allocation detail.</div>'
            : (data.pending ? '<div class="ro-alloc-pending">Site-level source pending — showing request line summary (request_order_line_sources not populated).</div>' : '');
        var table = data.rows.length
            ? '<div class="procurement-table-wrap"><table class="sp-sku-table procurement-table">' +
                '<thead><tr><th>Company</th><th>SKU</th><th>Tier</th><th>Month</th><th>Country</th><th>Marketplace</th>' +
                '<th class="pc-num">Requested</th><th class="pc-num">Approved</th><th class="pc-num">Shortage</th><th>Note</th></tr></thead>' +
                '<tbody>' + bodyRows + '</tbody></table></div>'
            : '';

        var overlay = document.createElement('div');
        overlay.id = 'ro-alloc-overlay';
        overlay.className = 'pc-modal-overlay';
        overlay.onclick = closeAllocation;
        document.body.appendChild(overlay);

        var modal = document.createElement('div');
        modal.id = 'ro-alloc-modal';
        modal.className = 'pc-modal ro-alloc-modal';
        modal.innerHTML =
            '<div class="pc-modal__head"><h3>Company Allocation Detail</h3>' +
                '<button class="pc-modal__close" onclick="roCloseAllocation()">×</button></div>' +
            '<div class="pc-modal__body">' +
                '<div class="ro-alloc-sub">' + esc(COMPANY_LABEL(company)) + ' · ' + esc(sku) + '</div>' +
                pendingBanner + table +
                '<div class="ro-alloc-foot">Read-only — source of truth: <code>request_order_line_sources</code>.</div>' +
            '</div>';
        document.body.appendChild(modal);
        document.addEventListener('keydown', allocEscHandler, true);
    }

    function cancel(id) {
        if (_roHold_(id)) return;
        if (!confirm('Cancel this request order? It will be hidden but kept in the database.')) return;
        return _roCmd_(id, 'cancel', 'Cancelling…', function () {
            return transition(id, 'cancel').then(function () { return loadAndRender(); }, function (e) { return _roFail_('ro:' + id, 'Cancel', e); });
        });
    }

    var roFactoryPoDialogs=Object.create(null);
    function factoryPoDialog(id) {
        if(roFactoryPoDialogs[id])return roFactoryPoDialogs[id];
        if(document.getElementById('ro-factory-po-dialog'))return Promise.resolve(null);
        var groups=Object.create(null);
        (roLinesCache[id]||[]).forEach(function(l){if(l.lineStatus==='cancelled'||!(num(l.approvedQty)>0))return;groups[mergedPo(id)?'MERGED':tierOf(l.requestBucket)==='T1'?'T1':'T2_T3']=true;});
        var keys=['T1','T2_T3','MERGED'].filter(function(k){return groups[k];});
        if(!keys.length){alert('No active positive quantities to approve.');return Promise.resolve(null);}
        roFactoryPoDialogs[id]=new Promise(function(resolve){
            var modal=document.createElement('dialog');modal.className='pc-modal ro-factory-po-modal';modal.id='ro-factory-po-dialog';
            var labels={T1:'T1',T2_T3:'T2 + T3',MERGED:'T1 + T2 + T3'};
            modal.innerHTML='<form><div class="pc-modal__head"><h3>Factory PO</h3><button type="button" class="pc-modal__close" title="Close" aria-label="Close">&times;</button></div><div class="pc-modal__body">'+keys.map(function(k){return '<label class="ro-factory-po-field">Factory PO · '+labels[k]+'<input class="pc-input" data-group="'+k+'" required maxlength="120" autocomplete="off"></label>';}).join('')+'<p role="alert" class="ro-factory-po-error"></p></div><div class="pc-modal__foot"><button type="button" class="pc-btn pc-btn--default" data-cancel>Cancel</button><button type="submit" class="pc-btn pc-btn--primary">Approve &amp; Create PO</button></div></form>';
            function close(value){modal.close();modal.remove();delete roFactoryPoDialogs[id];resolve(value);}
            modal.querySelector('.pc-modal__close').onclick=modal.querySelector('[data-cancel]').onclick=function(){close(null);};
            modal.addEventListener('cancel',function(e){e.preventDefault();close(null);});
            modal.querySelector('form').onsubmit=function(e){
                e.preventDefault();var values={},invalid=false;
                modal.querySelectorAll('[data-group]').forEach(function(input){var text=input.value.trim();if(!text||text.length>120||/^[=]/.test(text)||/[\x00-\x1f\x7f]/.test(text))invalid=true;values[input.dataset.group]=text;});
                if(invalid){modal.querySelector('[role="alert"]').textContent='Enter Factory PO text (1–120 characters; no formula or line breaks).';return;}
                close(values);
            };
            document.body.appendChild(modal);modal.showModal();modal.querySelector('input').focus();
        });
        return roFactoryPoDialogs[id];
    }
    function approve(id) {
        if (groupingBlocked(id)) return;
        if (_roDirty['factory|' + id]) { alert('Save the selected factory before approving.'); return; }
        if (Object.keys(_roDirty).some(function (k) { return _roDirty[k].card === id && k.indexOf('sched|') === 0; })) {
            alert('Save Dates before approving this request.'); return;
        }
        if (_roHold_(id)) return;
        var guard=window.KM_PRODUCTION_GUARD_;
        if(guard&&!(typeof guard.canSetRequestFactoryPo==='function'&&guard.canSetRequestFactoryPo())){alert('Factory PO requires the matching Apps Script 01 / 13 update. Nothing was sent.');return;}
        // R12: confirmed approval proceeds directly to Create PO under the same card lock and consent. If conversion does not
        // finish, the request stays visible as the recovery item (已核准、轉PO待完成); its retry converts only.
        return factoryPoDialog(id).then(function(numbers){
            if(!numbers||_roHold_(id))return;
            return _roCmd_(id, 'approve', 'Approving…', function (ctx) {
            return transition(id, 'approve', {factory_po_numbers:numbers}).then(function () {
                ctx.setLabel('Creating PO…');
                return _roConvertChain_(id, true);
            }).catch(function (e) { return _roFail_('ro:' + id, 'Approve / Create PO', e); });
            });
        });
    }
    // The recovery item's Create PO: the existing idempotent conversion only (no approval is sent).
    function convertCommand(id) {
        if (_roHold_(id)) return;
        if (groupingBlocked(id)) return;
        return _roCmd_(id, 'convert', 'Creating PO…', function () {
            return Promise.resolve().then(function () { return _roConvertChain_(id); })
                .catch(function (e) { return _roFail_('ro:' + id, 'Create PO', e); });
        });
    }
    // Only an acknowledged Approve carries consent. Recovery keeps its own conversion confirmation.
    // The backend still validates approved status and owns conversion idempotency. Read back after conversion.
    var _roChain = {};
    function _roConvertChain_(id, approvalConfirmed) {
        var ch = _roChain[id] = { run: null, wake: null };
        function modalOpen() { var m = document.getElementById('ro-po-setup'); return !!(m && m.dataset.requestId === id); }
        function loop() {
            if (ch.run) { var r = ch.run; ch.run = null; return r.then(loop); }
            if (modalOpen()) return new Promise(function (res) { ch.wake = res; }).then(loop);
            return null;
        }
        function done() { if (_roChain[id] === ch) delete _roChain[id]; }
        try { if (approvalConfirmed === true) runConvert(id); else convertToPo(id); } catch (e) { done(); return Promise.reject(e); }
        return Promise.resolve(loop()).then(function () { done(); return loadAndRender(); }, function (e) { done(); throw e; });
    }

    function reject(id) {
        if (_roHold_(id)) return;
        var reason = prompt('Reject this request order.' + NL + NL + 'Enter a reason (required):');
        if (reason == null) return;
        reason = String(reason).trim();
        if (!reason) { alert('A reason is required to reject.'); return; }
        return _roCmd_(id, 'reject', 'Rejecting…', function () {
            return transition(id, 'reject', { rejected_reason: reason }).then(function () { return loadAndRender(); }, function (e) { return _roFail_('ro:' + id, 'Reject', e); });
        });
    }

    // F1-5A-PO-R2 — in-flight guard is UX ONLY (prevents the second network call on a fast double-click). The
    // idempotency AUTHORITY is the backend ScriptLock + request_order_id detection; the frontend never decides
    // whether conversion already happened. An idempotent reuse/repair (data.reused / data.repaired) is surfaced.
    var _convertInFlight = {};
    function convertToPo(id) {
        if (groupingBlocked(id)) return;
        if (_convertInFlight[id]) return;
        // Phase 1: supplier/price setup is not a conversion prerequisite. Unknown money stays blank.
        if (!confirm(mergedPo(id) ? '本張申請已選擇合併：有效 T1 + T2 + T3 建立一張 PO。已取消明細不納入。' : 'Convert this approved request into Purchase Order(s)?\n\nActive T1 → one PO; active T2+T3 → one combined PO. Cancelled lines are excluded.')) return;
        runConvert(id);
    }

    // The same 'maintained supplier' filter as the Purchase Setup supplier list (active + named).
    function _roHasMaintainedSupplier() {
        return _roGetSupplierPriceListArr().some(function (r) {
            var active = String(r.isActive == null ? '' : r.isActive).trim().toLowerCase();
            if (active && active !== 'true' && active !== '1' && active !== 'active' && active !== 'yes') return false;
            return !!r.supplierName;
        });
    }

    function closePurchaseSetup() {
        var modal = document.getElementById('ro-po-setup');
        if (modal && !_convertInFlight[modal.dataset.requestId]) {
            // A dialog Cancel only closes the dialog: nothing is cancelled. The request stays Approved (recovery item).
            var rid = modal.dataset.requestId;
            modal.remove();
            var ch = _roChain[rid]; if (ch && ch.wake) { var w = ch.wake; ch.wake = null; w(); }
        }
    }

    function openPurchaseSetup(id, order) {
        closePurchaseSetup();
        if (document.getElementById('ro-po-setup')) return;
        var suppliers = [], seen = {};
        _roGetSupplierPriceListArr().forEach(function (r) {
            var active = String(r.isActive == null ? '' : r.isActive).trim().toLowerCase();
            if (active && active !== 'true' && active !== '1' && active !== 'active' && active !== 'yes') return;
            if (!r.supplierName) return;
            var key = JSON.stringify([r.supplierId || '', r.supplierName]);
            if (seen[key]) return; seen[key] = true;
            suppliers.push({ id: r.supplierId || '', name: r.supplierName });
        });
        suppliers.sort(function (a, b) { return a.name.localeCompare(b.name); });
        var factories = _roGetWarehousesArr().filter(function (w) { return w.isFactoryWarehouse === true && w.isActive !== false; });
        var overlay = document.createElement('div');
        overlay.id = 'ro-po-setup'; overlay.className = 'pc-modal-overlay'; overlay.dataset.requestId = id;
        overlay.innerHTML = '<div class="pc-modal" role="dialog" aria-modal="true" aria-labelledby="ro-po-title">' +
            '<div class="pc-modal__head"><h3 id="ro-po-title">Purchase Order Setup</h3><button class="pc-modal__close" aria-label="Close" onclick="roClosePurchaseSetup()">&times;</button></div>' +
            '<div class="pc-modal__body"><div class="pc-modal__grid">' +
            '<label>Production Factory<select id="ro-po-factory" class="pc-input" onchange="roResetPurchaseQuote()"><option value="">Select factory</option>' + factories.map(function (w) {
                return '<option value="' + esc(w.warehouseId) + '">' + esc(w.warehouseName || w.warehouseId) + '</option>';
            }).join('') + '</select></label>' +
            '<label>Supplier<select id="ro-po-supplier" class="pc-input" onchange="roResetPurchaseQuote()"><option value="">Select supplier</option>' + suppliers.map(function (s, i) {
                return '<option value="' + i + '" data-id="' + esc(s.id) + '" data-name="' + esc(s.name) + '">' + esc(s.name) + '</option>';
            }).join('') + '</select></label></div>' +
            '<div id="ro-po-error" class="pc-modal__msg pc-modal__msg--error" role="alert"></div><div id="ro-po-quote" class="procurement-table-wrap"></div></div>' +
            '<div class="pc-modal__foot"><button class="pc-btn pc-btn--default" onclick="roClosePurchaseSetup()">Cancel</button>' +
            '<button id="ro-po-check" class="pc-btn pc-btn--default" onclick="roCheckPurchaseQuote()">Check Prices</button>' +
            '<button id="ro-po-confirm" class="pc-btn pc-btn--primary" onclick="roConfirmPurchaseSetup()" disabled>Create PO</button></div></div>';
        document.body.appendChild(overlay);
        document.getElementById('ro-po-factory').value = order.warehouseId || order.factoryId || '';
        var selected = suppliers.findIndex(function (s) { return order.supplierId ? s.id === order.supplierId : s.name === order.supplierName; });
        if (selected >= 0) document.getElementById('ro-po-supplier').value = String(selected);
        document.getElementById('ro-po-factory').focus();
    }

    function resetPurchaseQuote() {
        var modal = document.getElementById('ro-po-setup');
        if (!modal) return;
        delete modal.dataset.checksum;
        document.getElementById('ro-po-confirm').disabled = true;
        document.getElementById('ro-po-quote').innerHTML = '';
        document.getElementById('ro-po-error').textContent = '';
    }

    function purchaseSelection() {
        var modal = document.getElementById('ro-po-setup');
        if (!modal) return null;
        var warehouse = document.getElementById('ro-po-factory').value;
        var supplier = document.getElementById('ro-po-supplier').selectedOptions[0];
        if (!warehouse || !supplier || !supplier.dataset.name) {
            document.getElementById('ro-po-error').textContent = 'Select a production factory and supplier.';
            return null;
        }
        return { warehouse_id: warehouse, supplier_id: supplier.dataset.id, supplier_name: supplier.dataset.name };
    }

    function checkPurchaseQuote() {
        var modal = document.getElementById('ro-po-setup'), setup = purchaseSelection();
        if (!modal || !setup || _convertInFlight[modal.dataset.requestId]) return;
        resetPurchaseQuote();
        var signature = JSON.stringify(setup), id = modal.dataset.requestId;
        _convertInFlight[id] = true;
        document.getElementById('ro-po-check').disabled = true;
        window.KM.DB.createPurchaseOrderFromRequest({ request_order_id: id, purchase_setup: setup, purchase_setup_preview: true, actor: 'operation-system' })
            .then(function (data) {
                if (document.getElementById('ro-po-setup') !== modal || JSON.stringify(purchaseSelection()) !== signature) return;
                if (!data || !data.purchase_setup_preview || !data.quote_checksum) throw new Error('Purchase preview unavailable; refresh this Request.');
                modal.dataset.checksum = data.quote_checksum;
                document.getElementById('ro-po-quote').innerHTML = '<table class="procurement-table"><thead><tr><th>SKU</th><th>Supplier SKU</th><th>Qty</th><th>Unit Cost</th><th>Amount</th></tr></thead><tbody>' +
                    data.purchase_setup_preview.lines.map(function (l) {
                        return '<tr><td>' + esc(l.sku) + '</td><td>' + dash(l.supplier_sku) + '</td><td>' + esc(l.quantity) + '</td><td>' + esc(l.currency) + ' ' + esc(l.unit_cost) + '</td><td>' + money(Math.round(l.quantity * l.unit_cost * 100) / 100, l.currency) + '</td></tr>';
                    }).join('') + '</tbody></table>';
                document.getElementById('ro-po-confirm').disabled = false;
            }).catch(function (e) { document.getElementById('ro-po-error').textContent = e.message || String(e); })
            .then(function () { _convertInFlight[id] = false; var btn = document.getElementById('ro-po-check'); if (btn) btn.disabled = false; });
    }

    function confirmPurchaseSetup() {
        var modal = document.getElementById('ro-po-setup'), setup = purchaseSelection();
        if (!modal || !setup || !modal.dataset.checksum || _convertInFlight[modal.dataset.requestId]) return;
        runConvert(modal.dataset.requestId, setup, modal.dataset.checksum);
    }

    function runConvert(id, setup, checksum) {
        if (groupingBlocked(id)) return;
        var ch = _roChain[id];
        if (!ch) {   // never a lock-free conversion
            if (_roHold_(id)) return;
            return _roCmd_(id, 'convert', 'Creating PO…', function () { return _roDoConvert_(id, setup, checksum).then(function () { return loadAndRender(); }); });
        }
        ch.run = _roDoConvert_(id, setup, checksum);
        if (ch.wake) { var w = ch.wake; ch.wake = null; w(); }
        return ch.run;
    }
    function _roDoConvert_(id, setup, checksum) {
        _convertInFlight[id] = true;
        var btn = document.getElementById('ro-po-confirm');
        if (btn) btn.disabled = true;
        var controls = document.querySelectorAll('#ro-po-setup select, #ro-po-check');
        controls.forEach(function (el) { el.disabled = true; });
        var payload = { request_order_id: id, actor: 'operation-system' };
        if (setup) { payload.purchase_setup = setup; payload.purchase_setup_checksum = checksum; }
        return _roSend_(window.KM.DB.createPurchaseOrderFromRequest, payload)
            .then(function (data) {
                var modal = document.getElementById('ro-po-setup'); if (modal) modal.remove();
                // PO v2 may create up to two POs (T1 and T2_T3). Support the array; fall back to the single-PO shape.
                var pos = (data && data.purchase_orders) || [];
                var reused = data && (data.reused || data.repaired);
                var msg;
                if (pos.length) {
                    msg = (reused ? 'Already converted — showing the existing ' : '') +
                        pos.length + ' Purchase Order' + (pos.length > 1 ? 's' : '') + (reused ? ':' : ' created:') + NL + NL +
                        pos.map(function (p) { return '• ' + (p.request_bucket || '') + ': ' + (p.po_no || p.purchase_order_no || p.purchase_order_id); }).join(NL);
                } else {
                    msg = 'Purchase Order created: ' + ((data && data.purchase_order_no) || 'OK');
                }
                alert(msg + NL + NL + 'Open Purchase Order Workspace to continue.');
            }, function (e) {
                if (_roIsUnknown_(e)) {   // the conversion MAY have landed: read back; a later retry is reused by the server
                    var m0 = document.getElementById('ro-po-setup'); if (m0) m0.remove();
                    return _roFail_('ro:' + id, 'Create PO', e);
                }
                var error = 'Convert failed: ' + (e && e.message ? e.message : e);
                var msgEl = document.getElementById('ro-po-error');
                if (setup) resetPurchaseQuote();
                if (msgEl) msgEl.textContent = error; else alert(error + NL + 'The request stays Approved as ' + RO_RECOVERY_LABEL + '; Create PO retries the conversion only.');
            })
            .then(function () {
                controls.forEach(function (el) { el.disabled = false; });
                if (btn) { var modal = document.getElementById('ro-po-setup'); btn.disabled = !modal || !modal.dataset.checksum; }
                _convertInFlight[id] = false;   // release the UX guard (runs after success or failure)
            });
    }

    function done(id) {
        if (_roHold_(id)) return;
        if (!confirm('Mark this request as Done? It will be hidden from the default view (kept in the database).')) return;
        return _roCmd_(id, 'done', 'Saving…', function () {
            return transition(id, 'done').then(function () { return loadAndRender(); }, function (e) { return _roFail_('ro:' + id, 'Done', e); });
        });
    }

    // ---- manual create modal ----
    // (The "From Shortage (soon)" placeholder button + its createFromShortage handler were removed
    //  2026-07-28 — UI entry only; the future Shortage runtime / DB fields / calculations are untouched.)

    function createManualDraft() {
        if (!useDb()) { alert('Connect the Operation DB (Google Sheet) to create Request Orders.'); return; }
        openCreateModal();
    }

    // ==== New Manual Draft — front-end data-source contracts (no new DB tables, no mock data) ========
    // Company / Supplier / Factory / SKU are all Dropdowns sourced from EXISTING providers; the locked
    // commercial fields are resolved (never fabricated). See the Completion Report for the Spec Gaps.
    // F1-7D: source the create-modal masters from the scoped read-model when the workspace is canonical (so the
    // modal never depends on a broad Operation DB load); Legacy mode reads the broad-cache getters unchanged.
    function _roActiveWarehouses() { return _roGetWarehousesArr(); }
    function _roSkuMaster() { return _roGetSkuMaster(); }
    function _roSupplierPriceList() { return _roGetSupplierPriceListArr(); }
    function _roEq(a, b) { return String(a == null ? '' : a).trim().toLowerCase() === String(b == null ? '' : b).trim().toLowerCase(); }
    function _roActiveFlag(v) { return v !== false; }   // tri-state: only an explicit false is inactive

    // Company options = the system's existing canonical company list (no free text, no hardcoded sample-only).
    function getCompanyOptions() { return RO_CANON_COMPANIES.slice(); }

    // Supplier options — the ONLY trustworthy supplier provider today is the supplier_price_list master
    // (getSupplierPriceList: a maintained table with supplier identity + is_active, NOT PO-history dedup,
    // NOT hardcoded). It has no company column, so `company` cannot narrow it — all ACTIVE suppliers are
    // returned. Empty master → [] (Phase-1: Supplier is optional; an empty master never blocks Factory/SKU/Create).
    function getSupplierOptions(company) {
        var seen = {}, out = [];
        _roSupplierPriceList().forEach(function (r) {
            if (!_roActiveFlag(r.isActive)) return;
            var name = String(r.supplierName == null ? '' : r.supplierName).trim();
            if (!name) return;
            var key = name.toLowerCase();
            if (seen[key]) return; seen[key] = 1;
            out.push({ id: String(r.supplierId == null ? '' : r.supplierId).trim(), name: name });
        });
        out.sort(function (a, b) { return a.name.localeCompare(b.name); });
        return out;
    }

    // Factory options — canonical source is `warehouses` (is_factory_warehouse=true, is_active). Option
    // VALUE = real warehouse_id; label shows factory code / warehouse name. NOT filtered by company (REV20 E5,
    // below). No supplier→factory link exists in the data, so
    // supplier cannot narrow factories (Spec Gap — reported).
    // REV20 E5 authority: REQUEST_ORDER_AND_PURCHASE_ORDER_SPEC.md §1001 - company is recorded at LINE level and does
    // not split the header; "a shared factory may consolidate multiple companies' demand under one header"; and :90 -
    // request_orders.warehouse_id defaults to WH-TW-CN-FACTORY-YOUXIN. So the list is every ACTIVE factory warehouse
    // for any legal company - the same rule 13_ validateManualRequestOrderDraft_ applies (exists, unique,
    // is_factory_warehouse, is_active; no master-company test). Supporting context only: SC-11.1 D-1
    // (RECOMMENDATION_SOURCE_CONTRACT_SPEC.md) and inventory-compat.js Decision C (factory = company-agnostic source;
    // warehouses.company is administrative). `company` is kept for callers (the select still needs a company first);
    // it no longer hides a factory owned by another company. Non-factory warehouses (3PL / FBA / others) and inactive
    // factories are never listed; overseas 3PL company isolation is untouched (it is not a factory).
    function getFactoryOptions(company) {
        var out = [];
        _roActiveWarehouses().forEach(function (w) {
            if (!w || !w.warehouseId) return;
            if (w.isFactoryWarehouse !== true) return;
            if (!_roActiveFlag(w.isActive)) return;
            out.push({ id: String(w.warehouseId), code: w.warehouseCode || '', name: w.warehouseName || '' });
        });
        out.sort(function (a, b) { return String(a.code || a.name || a.id).localeCompare(String(b.code || b.name || b.id)); });
        return out;
    }

    // D-RO-P1-4: no frozen Request-Order SKU lifecycle restriction exists in the spec → treat all sku_details
    // records as eligible EXCEPT clearly terminal/inactive ones. 'Running in the Market' / 'Upcoming SKU' are eligible.
    var RO_TERMINAL_LIFECYCLE = { 'closure': 1, 'discontinued': 1, 'inactive': 1, 'invalid': 1, 'deleted': 1 };
    function _roSkuTerminal(skuRec) {
        var lc = String(skuRec && skuRec.lifecycle != null ? skuRec.lifecycle : '').trim().toLowerCase();
        return RO_TERMINAL_LIFECYCLE[lc] === 1;
    }

    // Resolve one SKU line for Phase-1 Manual Request Order (D-RO-P1-1/3). SKU authority = canonical sku_details;
    // units_per_carton = sku_details. Supplier is OPTIONAL — supplier_sku / unit_cost / currency are enriched from
    // supplier_price_list ONLY when a supplier + active mapping exist, and stay BLANK/null (NEVER a fabricated 0)
    // otherwise. A line is 'ok' when the SKU is an active canonical record with a usable units_per_carton — supplier
    // absence never blocks. status: 'no-sku' | 'sku-not-found' | 'sku-inactive' | 'no-upc' | 'ok'.
    function _roResolveCommercial(company, supplierName, factoryId, sku) {
        if (!sku) return { status: 'no-sku' };
        var skuRec = _roSkuMaster().filter(function (s) { return _roEq(s.sku, sku); })[0];
        if (!skuRec) return { status: 'sku-not-found' };            // SKU not in canonical sku_details
        if (_roSkuTerminal(skuRec)) return { status: 'sku-inactive' };
        var upc = parseInt(skuRec.unitsPerCarton, 10);
        if (!(upc > 0)) return { status: 'no-upc', unitsPerCarton: null, supplierSku: null, unitCost: null, currency: null };
        // Optional supplier enrichment — never required, never fabricated when absent.
        var supplierSku = null, unitCost = null, currency = null;
        if (supplierName) {
            var priceRows = _roSupplierPriceList().filter(function (r) {
                return _roActiveFlag(r.isActive) && _roEq(r.supplierName, supplierName) && _roEq(r.sku, sku);
            });
            priceRows.sort(function (a, b) { return String(b.effectiveFrom || '').localeCompare(String(a.effectiveFrom || '')); });
            var price = priceRows[0];
            if (price) {
                supplierSku = (price.supplierSku != null && String(price.supplierSku).trim() !== '') ? String(price.supplierSku).trim() : null;
                unitCost = (price.unitCost != null && price.unitCost !== '' && !isNaN(parseFloat(price.unitCost))) ? parseFloat(price.unitCost) : null;
                currency = (price.currency) ? String(price.currency).trim() : null;
            }
        }
        return { status: 'ok', unitsPerCarton: upc, supplierSku: supplierSku, unitCost: unitCost, currency: currency };
    }
    function _roLineStatusText(status) {
        if (status === 'no-sku') return 'Select a SKU';
        if (status === 'sku-not-found') return 'SKU not found in SKU Details';
        if (status === 'sku-inactive') return 'SKU is not active (terminal lifecycle)';
        if (status === 'no-upc') return 'Units/Carton not configured for this SKU';
        return 'Not available';
    }
    function _roCreateVal(id) { var el = document.getElementById(id); return el ? String(el.value || '').trim() : ''; }

    // ---- select population ----
    function _roFillCompanySelect() {
        var sel = document.getElementById('ro-c-company');
        if (!sel) return;
        sel.innerHTML = '<option value="">Select company</option>' +
            getCompanyOptions().map(function (c) { return '<option value="' + esc(c) + '">' + esc(c) + '</option>'; }).join('');
    }
    // Supplier is OPTIONAL in Phase 1 (D-RO-P1-2) — it never gates anything. supplier_price_list has no company
    // column, so options are company-independent. Empty master → disabled placeholder, but Factory/SKU/Create stay usable.
    function _roFillSupplierSelect() {
        var sel = document.getElementById('ro-c-supplier');
        if (!sel) return;
        var opts = getSupplierOptions('');
        if (!opts.length) { sel.innerHTML = '<option value="">Not configured — optional in Phase 1</option>'; sel.disabled = true; return; }
        sel.innerHTML = '<option value="">— None (optional) —</option>' + opts.map(function (o) {
            return '<option value="' + esc(o.name) + '" data-id="' + esc(o.id) + '">' + esc(o.name) + '</option>';
        }).join('');
        sel.disabled = false;
    }
    // Factory ID (D-RO-P1-1) — the required production authority. Enabled as soon as a Company is chosen; NEVER
    // gated by Supplier. Options come from the canonical factory-warehouse authority; option value = warehouse_id.
    function _roFillFactorySelect(company) {
        var sel = document.getElementById('ro-c-factory');
        if (!sel) return;
        if (!company) { sel.innerHTML = '<option value="">Select company first</option>'; sel.disabled = true; return; }
        var opts = getFactoryOptions(company);
        if (!opts.length) { sel.innerHTML = '<option value="">No factory warehouse for this company</option>'; sel.disabled = true; return; }
        sel.innerHTML = '<option value="">Select factory</option>' + opts.map(function (o) {
            var label = o.code ? (o.code + (o.name ? ' — ' + o.name : '')) : (o.name || o.id);
            return '<option value="' + esc(o.id) + '" data-code="' + esc(o.code) + '">' + esc(label) + '</option>';
        }).join('');
        sel.disabled = false;
    }
    function _roBuildSkuDatalistHtml() {
        var seen = {}, opts = '';
        _roSkuMaster().forEach(function (s) {
            var sku = String(s.sku == null ? '' : s.sku).trim();
            if (!sku || seen[sku]) return;
            if (_roSkuTerminal(s)) return;               // D-RO-P1-4: hide only terminal/inactive SKUs
            seen[sku] = 1;
            opts += '<option value="' + esc(sku) + '">' + esc(sku + (s.productName ? ' — ' + s.productName : '')) + '</option>';
        });
        return opts;
    }

    // ---- cascading + per-line resolution ----
    function onCreateCompanyChange() {
        var company = _roCreateVal('ro-c-company');
        _roFillFactorySelect(company);            // Company → Factory options (NO supplier dependency)
        _roResolveAllLines();
        _roUpdateCreateGate();
    }
    function onCreateSupplierChange() {
        // Supplier is optional: choosing/clearing it only re-enriches supplier_sku / unit_cost — never gates Factory/SKU.
        _roResolveAllLines();
        _roUpdateCreateGate();
    }
    function onCreateFactoryChange() {
        _roResolveAllLines();                     // Factory → re-resolve every SKU line
        _roUpdateCreateGate();
    }
    function _roResolveLineRow(tr) {
        if (!tr) return;
        var company = _roCreateVal('ro-c-company');
        var supplier = _roCreateVal('ro-c-supplier');
        var factory = _roCreateVal('ro-c-factory');
        var skuEl = tr.querySelector('[data-f="sku"]');
        var sku = skuEl ? String(skuEl.value || '').trim() : '';
        var res = _roResolveCommercial(company, supplier, factory, sku);
        function set(f, v) { var el = tr.querySelector('[data-f="' + f + '"]'); if (el) el.value = (v == null ? '' : v); }
        set('units_per_carton', res.unitsPerCarton != null ? res.unitsPerCarton : '');
        set('supplier_sku', res.supplierSku != null ? res.supplierSku : '');
        set('unit_cost', res.unitCost != null ? res.unitCost : '');
        set('currency', res.currency != null ? res.currency : '');
        // F1-S3-UI: inline helper text ONLY for a real actionable error. A valid (or empty) row shows NO text —
        // optional Phase-1 values (supplier / supplier_sku / unit_cost / currency) are intentionally blank and
        // must NEVER surface as info (this removes the old "Currency null" line that inflated the SKU column and
        // misaligned the row). The empty .ro-c-line-msg collapses to zero height (CSS :empty), so the five inputs
        // stay on one baseline; an error grows the row DOWNWARD (cells are vertical-align:top).
        var msg = tr.querySelector('.ro-c-line-msg');
        var isError = !!sku && res.status !== 'ok';
        if (msg) {
            if (isError) { msg.textContent = _roLineStatusText(res.status); msg.className = 'ro-c-line-msg ro-c-line-msg--error'; }
            else { msg.textContent = ''; msg.className = 'ro-c-line-msg'; }
        }
        tr.classList.toggle('is-error', isError);
        if (skuEl) { if (isError) skuEl.setAttribute('aria-invalid', 'true'); else skuEl.removeAttribute('aria-invalid'); }
    }
    function _roResolveAllLines() {
        document.querySelectorAll('#ro-c-lines tbody tr').forEach(function (tr) { _roResolveLineRow(tr); });
    }
    function onCreateLineSku(input) {
        var tr = input && input.closest ? input.closest('tr') : null;
        _roResolveLineRow(tr);
        _roUpdateCreateGate();
    }
    // Enable Create Draft when Company + Factory (the required production authority) are chosen and every SKU line
    // resolves cleanly (canonical active sku_details + qty>0). Supplier is NOT required (D-RO-P1-2). Full validation
    // (incl. single-currency across lines that carry a currency) still runs on submit.
    function _roUpdateCreateGate() {
        var btn = document.getElementById('ro-c-create-btn');
        if (!btn) return;
        var company = _roCreateVal('ro-c-company');
        var supplier = _roCreateVal('ro-c-supplier');   // optional
        var factory = _roCreateVal('ro-c-factory');
        var ok = !!(company && factory);
        if (ok) {
            var anyValid = false, anyError = false;
            document.querySelectorAll('#ro-c-lines tbody tr').forEach(function (tr) {
                var skuEl = tr.querySelector('[data-f="sku"]');
                var sku = skuEl ? String(skuEl.value || '').trim() : '';
                if (!sku) return;
                var res = _roResolveCommercial(company, supplier, factory, sku);
                var qtyEl = tr.querySelector('[data-f="requested_qty"]');
                var qty = qtyEl ? parseInt(qtyEl.value, 10) : 0;
                if (res.status === 'ok' && qty > 0) anyValid = true; else anyError = true;
            });
            ok = anyValid && !anyError;
        }
        btn.disabled = !ok;
    }

    // REV19 4.2 · Create dedupe in the handler. ONE attempt per dialog session: a double click or a resend of the same
    // attempt never sends twice; a 2nd / 3rd distinct Request Order is a NEW attempt (a new dialog after success).
    // Each attempt carries ONE client_request_id, sent with every send of that attempt (a retry after a lost answer, a
    // resend) and replaced only for a genuinely new Create. The MPO5 Sandbox window deduplicates on it; the plain 13_
    // manual path (Main / Production, window closed) ignores the field, so there the page's own guard stands alone.
    // An attempt whose answer never arrived is read back before anything is sent again (the readback looks for the new
    // request by company, factory and lines), and a later resend still carries the SAME client_request_id.
    var _roCreateAttempt = null;   // { id, state: 'idle' | 'inflight' | 'unknown', before: [request_order_id] }
    function _roNewCreateAttempt_() {
        // client_request_id: [A-Za-z0-9_-], 16..64 characters (the MPO5 router's format); 128 random bits when available
        var hex = '';
        try {
            var u = new Uint8Array(16); window.crypto.getRandomValues(u);
            hex = Array.prototype.map.call(u, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
        } catch (e) {
            for (var i = 0; i < 4; i++) hex += ('0000000' + Math.floor(Math.random() * 4294967296).toString(16)).slice(-8);
        }
        return { id: 'ROC-' + Date.now().toString(36) + '-' + hex, state: 'idle', before: null };
    }
    function _roFindCreated_(A, payload) {
        var before = {}; (A.before || []).forEach(function (x) { before[x] = 1; });
        var want = (payload.lines || []).map(function (l) { return String(l.sku).toUpperCase() + '|' + Number(l.requested_qty); }).sort().join(',');
        var lines = _roGetLines();
        return _roGetOrders().filter(function (o) {
            if (before[o.requestOrderId]) return false;
            if (String(o.company || '') !== String(payload.company || '')) return false;
            if (String(o.warehouseId || '') !== String(payload.warehouse_id || '')) return false;
            var got = lines.filter(function (l) { return l.requestOrderId === o.requestOrderId; })
                .map(function (l) { return String(l.sku).toUpperCase() + '|' + num(l.requestedQty); }).sort().join(',');
            return got === want;
        })[0] || null;
    }
    function openCreateModal() {
        if (!_roCreateAttempt || _roCreateAttempt.state === 'idle') _roCreateAttempt = _roNewCreateAttempt_();
        var existing = document.getElementById('ro-create-modal');
        if (existing) existing.remove();
        var overlay = document.createElement('div');
        overlay.id = 'ro-create-modal';
        overlay.className = 'pc-modal-overlay';
        overlay.innerHTML =
            '<div class="pc-modal">' +
                '<div class="pc-modal__head"><h3>New Request Order Draft</h3>' +
                    '<button class="pc-modal__close" onclick="roCloseCreateModal()">×</button></div>' +
                '<div class="pc-modal__body">' +
                    '<div class="pc-modal__grid">' +
                        '<label>Company<select id="ro-c-company" class="pc-input" onchange="roOnCreateCompanyChange()"></select></label>' +
                        '<label>Factory ID<select id="ro-c-factory" class="pc-input" onchange="roOnCreateFactoryChange()" disabled></select></label>' +
                        '<label>Supplier (Optional — Phase 2)<select id="ro-c-supplier" class="pc-input" onchange="roOnCreateSupplierChange()"></select></label>' +
                    '</div>' +
                    '<div class="pc-modal__msg" id="ro-c-msg"></div>' +
                    '<h4 class="pc-modal__subtitle">SKU Lines</h4>' +
                    '<div class="procurement-table-wrap"><table class="procurement-table" id="ro-c-lines">' +
                        '<thead><tr><th>SKU</th><th>Requested Qty</th><th>Units/Ctn</th><th>Supplier SKU</th><th>Unit Cost</th><th>Need Reason</th><th></th></tr></thead>' +
                        '<tbody></tbody>' +
                    '</table></div>' +
                    '<datalist id="ro-c-sku-list">' + _roBuildSkuDatalistHtml() + '</datalist>' +
                    '<button class="pc-btn pc-btn--ghost" onclick="roAddCreateLine()">+ Add SKU Line</button>' +
                '</div>' +
                '<div class="pc-modal__foot">' +
                    '<button class="pc-btn pc-btn--default" onclick="roCloseCreateModal()">Cancel</button>' +
                    '<button class="pc-btn pc-btn--primary" id="ro-c-create-btn" data-km-entity="ro-create" data-km-cmd="create" onclick="roSubmitCreateModal()" disabled>Create Draft</button>' +
                '</div>' +
            '</div>';
        document.body.appendChild(overlay);
        _roFillCompanySelect();
        _roFillSupplierSelect();                  // optional; company-independent
        _roFillFactorySelect('');                 // enabled once a Company is chosen (no supplier gate)
        addCreateLine();
        _roUpdateCreateGate();
        _roApplyLocks_();   // a Create still in flight keeps the new dialog's button busy
        if (_roCreateAttempt && _roCreateAttempt.state === 'unknown') {
            var m = document.getElementById('ro-c-msg');
            if (m) { m.textContent = 'The previous Create got no confirmed answer. Create Draft first reads the server; nothing is resent before that.'; m.className = 'pc-modal__msg pc-modal__msg--error'; }
        }
    }

    function addCreateLine() {
        var tbody = document.querySelector('#ro-c-lines tbody');
        if (!tbody) return;
        var tr = document.createElement('tr');
        // SKU = searchable (datalist, sourced from sku_details, validated on resolve). Units/Ctn / Supplier
        // SKU / Unit Cost are LOCKED (readonly + tabindex -1; auto-resolved, never user-typed). Currency is
        // a hidden per-line canonical value (no input box). Requested Qty + Need Reason stay editable.
        tr.innerHTML =
            '<td><input class="pc-input" list="ro-c-sku-list" data-f="sku" placeholder="Search SKU…" autocomplete="off" oninput="roOnCreateLineSku(this)" onchange="roOnCreateLineSku(this)">' +
                '<input type="hidden" data-f="currency"><div class="ro-c-line-msg"></div></td>' +
            '<td><input class="pc-input pc-input--qty" type="number" min="1" step="1" data-f="requested_qty" oninput="roUpdateCreateGate()"></td>' +
            '<td><input class="pc-input pc-input--locked" type="number" data-f="units_per_carton" readonly tabindex="-1" placeholder="—"></td>' +
            '<td><input class="pc-input pc-input--locked" data-f="supplier_sku" readonly tabindex="-1" placeholder="—"></td>' +
            '<td><input class="pc-input pc-input--locked" type="number" data-f="unit_cost" readonly tabindex="-1" placeholder="—"></td>' +
            '<td><input class="pc-input" data-f="need_reason"></td>' +
            '<td><button class="pc-btn pc-btn--rm" onclick="roRemoveCreateLine(this)">×</button></td>';
        tbody.appendChild(tr);
        // F1-S3-UI a11y: give the per-line error slot a stable id and link the SKU input to it (aria-describedby).
        // aria-describedby to an empty (collapsed) slot announces nothing — only a real error is read out.
        var _m = tr.querySelector('.ro-c-line-msg'), _s = tr.querySelector('[data-f="sku"]');
        if (_m && _s) { tbody._roMsgSeq = (tbody._roMsgSeq || 0) + 1; _m.id = 'ro-c-line-msg-' + tbody._roMsgSeq; _s.setAttribute('aria-describedby', _m.id); }
        _roResolveLineRow(tr);
        _roUpdateCreateGate();
    }
    function removeCreateLine(btn) {
        var tr = btn && btn.closest ? btn.closest('tr') : null;
        if (tr) tr.remove();
        _roUpdateCreateGate();
    }

    function closeCreateModal() {
        var m = document.getElementById('ro-create-modal');
        if (m) m.remove();
    }

    function submitCreateModal() {
        var msgEl = document.getElementById('ro-c-msg');
        function fail(m) {
            if (msgEl) { msgEl.textContent = m; msgEl.className = 'pc-modal__msg pc-modal__msg--error'; }
            else alert(m);
        }
        var company = _roCreateVal('ro-c-company');
        var supplierSel = document.getElementById('ro-c-supplier');
        var supplierName = _roCreateVal('ro-c-supplier');   // the option value IS the supplier name
        var supplierId = (supplierSel && supplierSel.selectedIndex >= 0 && supplierSel.options[supplierSel.selectedIndex]) ? (supplierSel.options[supplierSel.selectedIndex].getAttribute('data-id') || '') : '';
        var factorySel = document.getElementById('ro-c-factory');
        var warehouseId = _roCreateVal('ro-c-factory');     // Factory option value = canonical warehouse_id
        var factoryCode = (factorySel && factorySel.selectedIndex >= 0 && factorySel.options[factorySel.selectedIndex]) ? (factorySel.options[factorySel.selectedIndex].getAttribute('data-code') || '') : '';

        if (!company) return fail('Select a Company.');
        if (!warehouseId) return fail('Select a Factory.');   // Supplier is optional (D-RO-P1-2) — not required.

        var rows = Array.prototype.slice.call(document.querySelectorAll('#ro-c-lines tbody tr'));
        var lines = [], currencies = {}, sawSku = false;
        for (var i = 0; i < rows.length; i++) {
            var tr = rows[i];
            var skuEl = tr.querySelector('[data-f="sku"]');
            var sku = skuEl ? String(skuEl.value || '').trim() : '';
            if (!sku) continue;
            sawSku = true;
            var res = _roResolveCommercial(company, supplierName, warehouseId, sku);
            if (res.status !== 'ok') return fail('Line "' + sku + '": ' + _roLineStatusText(res.status) + ' — cannot create draft.');
            var qtyEl = tr.querySelector('[data-f="requested_qty"]');
            var qty = qtyEl ? parseInt(qtyEl.value, 10) : 0;
            if (!(qty > 0)) return fail('Line "' + sku + '": Requested Qty must be greater than 0.');
            var reasonEl = tr.querySelector('[data-f="need_reason"]');
            if (res.currency) currencies[res.currency] = 1;   // only lines with a (supplier-sourced) currency count
            lines.push({
                sku: sku,
                requested_qty: qty,
                units_per_carton: res.unitsPerCarton,
                supplier_sku: res.supplierSku,    // null when no supplier mapping — never a fabricated value
                unit_cost: res.unitCost,          // null when no supplier mapping — never a fake 0
                currency: res.currency,           // null when no supplier mapping
                need_reason: reasonEl ? String(reasonEl.value || '').trim() : ''
            });
        }
        if (!sawSku || !lines.length) return fail('Add at least one SKU line (with a SKU).');
        var curKeys = Object.keys(currencies);
        if (curKeys.length > 1) return fail('Lines resolve to conflicting currencies (' + curKeys.join(', ') + '). All lines in a draft must share one currency.');
        var currency = curKeys[0] || '';   // may be blank in Phase 1 (no supplier → no unit cost/currency)

        // Warehouse Name is display-only; warehouse_id (canonical) is auto-carried from the Factory choice.
        // factory_id is the CANONICAL warehouse_id: 13_ resolves factory_id by warehouse_id only, so sending the
        // readable warehouse_code (option data-code) was refused WAREHOUSE_FACTORY_ID_CONFLICT for every coded
        // factory. The code stays the option label (display only) and is not sent. supplier_name is
        // transported for compatibility while supplier_id (when known) carries the canonical identity.
        var payload = {
            company: company,
            supplier_id: supplierId || '',
            supplier_name: supplierName,
            factory_id: warehouseId,
            warehouse_id: warehouseId,
            currency: currency,
            source: 'manual',
            created_by: 'operation-system',
            lines: lines
        };
        var A = _roCreateAttempt || (_roCreateAttempt = _roNewCreateAttempt_());
        if (A.state === 'inflight' || _roLocks['ro-create']) return;   // the same attempt is never sent twice
        // REV19 (review F1): an attempt id belongs to the EXACT payload it sent. The unknown check matches what was SENT
        // (A.sent), never what the dialog holds now; a different payload is never sent under A's id.
        var sig = JSON.stringify(payload);
        if (A.state === 'idle' && A.sent && A.sig !== sig) A = _roCreateAttempt = _roNewCreateAttempt_();   // edited after a settled refusal: a new Create
        return _roRun_('ro-create', 'create', A.state === 'unknown' ? 'Checking…' : 'Creating…', function () {
            if (A.state === 'unknown') {
                return loadAndRender().then(function (ok) {
                    if (!ok) { fail('The server state could not be read. Nothing was sent. Try again.'); return; }
                    var found = _roFindCreated_(A, A.sent);
                    var same = A.sig === sig;
                    if (_roCreateAttempt === A) _roCreateAttempt = same ? A : _roNewCreateAttempt_();   // edited lines = a NEW Create with a NEW id
                    if (found) {
                        if (_roCreateAttempt === A) _roCreateAttempt = null;
                        if (same) closeCreateModal();
                        var rec = 'The earlier Create is recorded on the server: ' + (found.requestOrderNo || found.requestOrderId) + '. Nothing new was sent.';
                        if (same) alert(rec);
                        else fail(rec + ' The lines in this dialog differ from it: press Create Draft to create them as a NEW request.');
                        return;
                    }
                    A.state = 'idle';
                    fail(same ? 'The earlier Create is not on the server. Nothing was sent now: press Create Draft again to send it.'
                              : 'The earlier Create (different lines) is not on the server. Nothing was sent now: press Create Draft to create the lines in this dialog as a NEW request.');
                });
            }
            payload.client_request_id = A.id;   // the SAME id on every send of this attempt (and only for this exact payload)
            A.sent = JSON.parse(sig); A.sig = sig;
            A.before = _roGetOrders().map(function (o) { return o.requestOrderId; });
            A.state = 'inflight';
            return _roSend_(window.KM.DB.createRequestOrderDraft, payload).then(function (data) {
                A.state = 'done';
                if (_roCreateAttempt === A) _roCreateAttempt = null;
                closeCreateModal();
                alert('Request Order Draft created: ' + ((data && data.request_order_no) || 'OK'));
                return loadAndRender();
            }, function (e) {
                if (_roIsUnknown_(e)) {
                    A.state = 'unknown';
                    fail('Create: no confirmed answer from the server (' + ((e && e.message) || e) + '). It MAY have been created. Press Create Draft again: the server is read first and nothing is resent before that.');
                    return;
                }
                A.state = 'idle';
                fail('Create failed: ' + (e && e.message ? e.message : e));
            });
        });
    }

    // ---- markup ensure + lifecycle ----
    function ensureMarkup() {
        if (document.getElementById('request-order-draft-section')) return Promise.resolve(true);
        if (window.KM && window.KM.partialLoader && window.KM.partialLoader.loadPartial) {
            return window.KM.partialLoader
                .loadPartial('request-order-draft', 'assets/html/pages/request-order-draft.html?v=po-main-release-20261209-v1', '#request-order-draft-mount')
                .then(function () { return true; })
                .catch(function (err) { console.warn('[RequestOrderDraft] partial load failed:', err); return false; });
        }
        return Promise.resolve(false);
    }

    // Expose the action handlers globally (inline onclick).
    window.roToggleCard = toggleCard;
    window.roRefreshDecisionDetails = refreshDecisionDetails;
    window.roOpenTierSku = openTierSku;
    window.roOpenDecisionProof = openDecisionProof;
    window.roOnApprovedInput = onApprovedInput;
    window.roOnSummaryApprovedInput = onSummaryApprovedInput;
    window.roOnCompanyInput = onCompanyInput;
    window.roCancelTier = cancelTier;
    window.roCancelSkuTier = cancelSkuTier;
    window.roUndoSkuCancel = undoSkuCancel;
    window.roAddNote = addNote;
    window.roAddSku = addSku;
    window.roSaveTierNote = saveTierNote;
    window.roShowAllocation = showAllocation;
    window.roCloseAllocation = closeAllocation;
    window.roSaveDraft = saveDraft;
    window.roSavePendingDates = savePendingDates;
    window.roSubmit = submit;
    window.roCancel = cancel;
    window.roApprove = approve;
    window.roReject = reject;
    window.roConvertToPo = convertCommand;   // REV19: the recovery item's Create PO (the decision is still convertToPo)
    window.roClosePurchaseSetup = closePurchaseSetup;
    window.roConfirmPurchaseSetup = confirmPurchaseSetup;
    window.roCheckPurchaseQuote = checkPurchaseQuote;
    window.roResetPurchaseQuote = resetPurchaseQuote;
    window.roDone = done;
    window.roCreateManualDraft = createManualDraft;
    window.roAddCreateLine = addCreateLine;
    window.roRemoveCreateLine = removeCreateLine;
    window.roCloseCreateModal = closeCreateModal;
    window.roSubmitCreateModal = submitCreateModal;
    window.roOnCreateCompanyChange = onCreateCompanyChange;
    window.roOnCreateSupplierChange = onCreateSupplierChange;
    window.roOnCreateFactoryChange = onCreateFactoryChange;
    window.roSetPoGrouping = setPoGrouping;
    window.roSaveFactory = saveFactory;
    window.roOnCreateLineSku = onCreateLineSku;
    window.roUpdateCreateGate = _roUpdateCreateGate;
    window.initRequestOrderDraftPage = loadAndRender;

    if (window.KM && window.KM.lifecycle) {
        KM.lifecycle.register('request-order-draft-section', {
            mount: function () {
                ensureMarkup().then(function () {
                    var sec = document.getElementById('request-order-draft-section');
                    if (sec) sec.classList.add('active');
                    loadAndRender();
                });
            },
            unmount: function () { closeDecisionProof(); closeCreateModal(); closePurchaseSetup(); }
        });
    }
})();
