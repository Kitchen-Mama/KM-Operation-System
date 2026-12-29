(function () {
    'use strict';
    var C = window.KM_PRODUCTION_CONFIG_, nativeFetch = window.fetch.bind(window), flight = null;
    var G = { verdict: null, mode: 'PRODUCTION', profile: C && C.profile_id, identity: null };
    function clientRefusal(code) { var e = new Error(code); e.productionCode = code; return e; }
    // Frozen from the deployed v402 profile, not from the new configuration.
    var priorNumberingPolicy = '62adde03be1e67348704ca1c2e20c4daf35d51461e5a8eb2662e41877372971a';
    var priorShipmentPolicy = '11a7964090060282958f1fece63751d69119764e5831bae803c554a714f32b9f';
    var priorGroupingPolicy = 'ca7ddff7b1f4a98ed5e49b77fee73dac4b929c51cc12fe5f891d399b3d29ce49';
    var priorNumberingActions = Object.freeze([
        "adjustFactoryInventory", "adjustOverseasInventory", "aiPlanFirstLayer.get", "appendShippingPlanNote",
        "auditFcSpecialEventIds", "automationSchedule.get", "automationSchedule.update", "campaign.builder.get",
        "campaign.builder.save", "campaign.builder.status", "cancelRequestOrderTier", "cancelShipmentDraft",
        "cancelShippingAllocationDraft", "carrierLeadTime.upsert", "completeShippingPlan", "confirmShipmentAndDispatch",
        "createPurchaseOrderFromRequest", "createRequestOrderDraft", "createShipmentFromPlan", "createShippingPlansBatch",
        "deleteFcSpecialEvent", "deleteFcTargetRule", "document.diagnostic.shipment", "document.export",
        "document.exportNonce", "document.get", "document.list", "document.retry",
        "documentTemplate.getFields", "documentTemplate.list", "factoryInventory.workspace.get", "factoryStockGuard.get",
        "fcSummary.raw.get", "fcSummary.workspace.get", "finalizeShipmentFinalOutput", "fxRateBook.get",
        "gapJob.status.get", "generateShipmentLineAllocations", "getClientCapabilities", "getOperationDb",
        "getRecommendationDraftToken", "getShipmentFinalOutput", "getShippingAllocationDraftWorkspace", "getShippingMethodCandidates",
        "getTable", "import.commit", "import.history.list", "import.receipt.get",
        "import.template.get", "import.validate", "importCarrierRateCards", "importFcRegularForecastBatch",
        "importFcSpecialEventsBatch", "importMarketplaceSkusBatch", "importOverseasInventorySnapshotBatch", "inventoryReplenishment.workspace.get",
        "inventoryReplenishmentGap.get", "inventoryReplenishmentGap.job.cancel", "inventoryReplenishmentGap.job.start", "inventoryReplenishmentGap.recalculate.all",
        "inventoryScope.registry.get", "leadTime.raw.get", "openPoRemaining.raw.get", "orderPlanningGap.get",
        "orderPlanningGap.job.cancel", "orderPlanningGap.job.start", "orderPlanningGap.recalculate.all", "overseasStock.workspace.get",
        "pricing.update", "pricing.write.status", "productPricing.siteUniverse.get", "productPricing.workspace.get",
        "purchaseOrder.workspace.get", "rawInventory.get", "receivePurchaseOrderLines", "recommendation.workspace.get",
        "renderShipmentDocument", "replenishmentDemandAllocation.save", "requestOrder.allocationDraft.ensureAndEdit", "requestOrder.send.orchestrate",
        "requestOrder.send.status", "requestOrder.sendWorkset.get", "requestOrder.workspace.get", "requestOrderDraft.getActive",
        "requestOrderDraft.job.cancel", "requestOrderDraft.job.continue", "requestOrderDraft.job.start", "requestOrderDraft.job.status",
        "shipment.assignCarrier", "shipment.confirm.accept", "shipment.confirm.job.status", "shipment.confirm.scan.status",
        "shipment.consolidationPolicy.get", "shipment.consolidationPolicy.save", "shipment.dispatch.status", "shipment.documentValues.check",
        "shipment.eta.update", "shipment.rateCardOptions", "shipment.receipt.diagnose", "shipment.receipt.update",
        "shipment.removePlanFromConsolidated", "shipment.route.advance", "shipment.selectRateCard", "shipment.workspace.get",
        "shipmentDocument.generate", "shipmentDocument.get", "shipmentDocument.list", "shippingPlan.mixedCartons.save",
        "shippingPlan.rateCardOptions", "shippingPlan.selectRateCard", "siteSku.planning.list", "siteSku.planning.update",
        "skuDetails.workspace.get", "submitAllocationDraftsToShippingPlans", "submitRequestOrderAllocationDrafts", "submitShippingAllocationDrafts",
        "syncMarketplaceSkusToSkuRegionalDetails", "system.health", "system.sourceRevision", "updateMarketplaceSkuModel",
        "updatePurchaseOrderHeader", "updatePurchaseOrderLine", "updatePurchaseOrderStatus", "updateRecommendationDecisionLocked",
        "updateRequestOrderLineQty", "updateRequestOrderStatus", "updateShipment", "updateShippingPlanLineQty",
        "updateShippingPlanStatus", "updateSkuLifecycle", "upsertCampaign", "upsertCampaignSkuLines",
        "upsertFcSpecialEvent", "upsertFcTargetRule", "upsertMarketplace", "upsertMarketplaceSku",
        "upsertRequestOrderAllocationDraft", "upsertRequestOrderAllocationDraftLines", "upsertRequestOrderSiteConfirmations", "upsertShippingAllocationDraft",
        "upsertShippingAllocationDraftAtomic", "upsertShippingAllocationDraftLines", "upsertSkuDetail", "upsertSkuRegionalDetail",
        "upsertTaxRateComponent", "upsertTaxReferralRate", "warehouseAllocation.get", "weeklyShipping.workspace.get"
    ]);
    window.KM_PRODUCTION_GUARD_ = G;
    function fail(code, response) {
        G.verdict = code; G.identity = null;
        var modules = response && Array.isArray(response.modules) ? response.modules.filter(function (name) {
            return typeof name === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,95}$/.test(name);
        }).slice(0, 64) : [];
        G.modules = modules;
        var e = new Error(code + (modules.length ? ': ' + modules.join(', ') : ''));
        e.productionCode = code; e.modules = modules;
        return e;
    }
    function endpoint(url) { return url.origin + url.pathname === C.endpoint; }
    function control(action, body) {
        if (orderAiActions.indexOf(action) >= 0 && !orderAiScope(action, body)) throw new Error('PRODUCTION_ORDER_AI_SCOPE_REFUSED');
        if (action === 'automationSchedule.update' && ['shipmentConfirmScan','shipmentDocumentGeneration'].indexOf((body && body.payload || body || {}).key) < 0) throw new Error('PRODUCTION_LIVE_SCHEDULE_SCOPE_REFUSED');
        // FULL-DISPLAY-CACHE-5: the Snapshot schedule update carries exactly { enabled, hour, minute } (router rtrSnapshotScheduleScope_).
        if (action === 'siteAllocationSnapshotSchedule.update' && !snapshotScheduleScope(body)) throw new Error('PRODUCTION_SNAPSHOT_SCHEDULE_SCOPE_REFUSED');
        if (!C || C.allowed.indexOf(action) < 0) throw clientRefusal('PRODUCTION_ACTION_NOT_ENABLED');
        if (action === 'updateRecommendationDecisionLocked' && !rtrMonthlyAllocationEditScope_(body)) throw new Error('PRODUCTION_ALLOCATION_EDIT_SCOPE_REFUSED');
        if (/^import\./.test(action) && (!body || !C.import_scopes || !Object.prototype.hasOwnProperty.call(C.import_scopes, body.domain) ||
            (['import.template.get', 'import.validate', 'import.commit'].indexOf(action) >= 0 ?
                C.import_scopes[body.domain].indexOf(body.mode) < 0 :
                ['import.receipt.get', 'import.history.list'].indexOf(action) < 0))) throw new Error('PRODUCTION_IMPORT_SCOPE_REFUSED');
    }
    function snapshotScheduleScope(body) {
        var p = body && body.payload;
        if (!p || typeof p !== 'object' || Array.isArray(p)) return false;
        var keys = Object.keys(p);
        if (keys.length !== 3 || ['enabled', 'hour', 'minute'].some(function (k) { return keys.indexOf(k) < 0; })) return false;
        return typeof p.enabled === 'boolean' && typeof p.hour === 'number' && typeof p.minute === 'number';
    }
    function identity() {
        if (flight) return flight;
        if (!C || !/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,}\/exec$/.test(C.endpoint)) return Promise.reject(fail('PRODUCTION_CONFIGURATION_REQUIRED'));
        flight = nativeFetch(C.endpoint + '?action=getClientCapabilities', { method: 'GET', cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (r) {
            var p = r && r.production_gate;
            if (r && r.success === false && /^PRODUCTION_(MODULE_MISMATCH|TARGET_MISMATCH|TARGET_UNAVAILABLE|FLAT_V2_REQUIRED)$/.test(r.code || '')) throw fail(r.code, r);
            if (!r || !r.success || !p || p.environment !== 'KM_PRODUCTION' || p.environment !== C.environment || p.profile_id !== C.profile_id ||
                (p.policy_sha256 !== C.policy_sha256 && p.policy_sha256 !== priorNumberingPolicy && p.policy_sha256 !== priorShipmentPolicy && p.policy_sha256 !== priorGroupingPolicy) ||
                p.db_fp !== C.db_fp || p.bound_equals_constant !== true || p.module_stamps_ok !== true || p.flat_v2 !== true ||
                p.administration_enabled !== false || p.ai_plan_enabled !== false) throw fail('PRODUCTION_IDENTITY_MISMATCH');
            G.identity = p; G.modules = []; G.verdict = 'VERIFIED'; restrictUi(); return true;
        }).catch(function (e) { flight = null; if (!G.verdict) fail('PRODUCTION_IDENTITY_UNAVAILABLE'); throw e; });
        return flight;
    }
    G.ready = identity;
    G.environmentKey = function () { return G.verdict === 'VERIFIED' ? 'production:' + C.endpoint_sha256 + ':' + C.db_fp + ':' + C.profile_id : ''; };
    var orderAiActions = ['requestOrderDraft.job.start','requestOrderDraft.job.continue','requestOrderDraft.job.cancel','requestOrderDraft.job.status'];
    function orderAiScope(action, body) {
        var p = body && (body.payload || body);
        if (!p || typeof p !== 'object' || Array.isArray(p)) return false;
        if (action === 'requestOrderDraft.job.start') {
            var s = p.scope;
            return Object.keys(p).every(function (k) { return k === 'scope'; }) && s && !Array.isArray(s) &&
                Object.keys(s).length === 3 && ['company','country','marketplace'].every(function (k) {
                    return typeof s[k] === 'string' && !!s[k].trim() && !/^(all|\*)$/i.test(s[k].trim());
                });
        }
        return Object.keys(p).every(function (k) { return k === 'runId' || k === 'action'; }) &&
            (action === 'requestOrderDraft.job.status' && p.runId == null || typeof p.runId === 'string' && /^ROD-[A-Za-z0-9-]+-\d+$/.test(p.runId));
    }
    function verifiedPolicy() {
        return G.verdict === 'VERIFIED' && G.identity ? G.identity.policy_sha256 : '';
    }
    function currentPolicyVerified() {
        var policy = verifiedPolicy();
        return !!C && !!policy && policy !== priorNumberingPolicy && policy === C.policy_sha256;
    }
    function orderAiReady() {
        return (currentPolicyVerified() || verifiedPolicy() === priorGroupingPolicy || verifiedPolicy() === priorNumberingPolicy || verifiedPolicy() === priorShipmentPolicy) &&
            C.order_planning_ai_plan_enabled === true && G.identity.order_planning_ai_plan_enabled === true;
    }
    G.canEditMixedCartonNumbers = function () {
        return !!C && (currentPolicyVerified() || verifiedPolicy() === priorGroupingPolicy || verifiedPolicy() === priorShipmentPolicy) && C.mixed_carton_numbering_enabled === true &&
            G.identity.mixed_carton_numbering_enabled === true && C.allowed.indexOf('updateShipment') >= 0;
    };
    G.canMergeRequestTiers = function () {
        return (currentPolicyVerified() || verifiedPolicy() === priorGroupingPolicy) && C.request_po_grouping_enabled === true && G.identity.request_po_grouping_enabled === true;
    };
    G.canAddRequestSku = function () {
        return currentPolicyVerified() && G.identity.request_manual_sku_add_enabled === true;
    };
    G.canSetRequestFactoryPo = function () {
        return currentPolicyVerified() && G.identity.request_factory_po_enabled === true;
    };
    G.isActionAllowed = function (action) {
        if (!C || C.allowed.indexOf(action) < 0) return false;
        if (action === 'siteAllocationSnapshot.get') return currentPolicyVerified();
        if ((verifiedPolicy() === priorNumberingPolicy || verifiedPolicy() === priorShipmentPolicy) && priorNumberingActions.indexOf(action) < 0) return false;
        if (orderAiActions.indexOf(action) >= 0) return orderAiReady();
        return currentPolicyVerified() || verifiedPolicy() === priorGroupingPolicy || verifiedPolicy() === priorNumberingPolicy || verifiedPolicy() === priorShipmentPolicy;
    };
    function editsCartonNumbers(action, body) {
        return action === 'updateShipment' && (Object.prototype.hasOwnProperty.call(body, 'packing_carton_numbers') ||
            (body.payload && Object.prototype.hasOwnProperty.call(body.payload, 'packing_carton_numbers')));
    }
    window.fetch = function (input, init) {
        var u;
        try { u = new URL(typeof input === 'string' ? input : input.url, location.href); } catch (e) { return Promise.reject(e); }
        if (!/^(?:script\.google\.com|(?:[a-z0-9-]+\.)?script\.googleusercontent\.com|script\.googleapis\.com)$/.test(u.hostname)) return nativeFetch(input, init);
        if (!C || !endpoint(u) || typeof input !== 'string') return Promise.reject(new Error('PRODUCTION_ENDPOINT_MISMATCH'));
        if (['km_ct', 'access_session', 'password', 'password_key'].some(function (k) { return u.searchParams.has(k); })) return Promise.reject(new Error('PRODUCTION_CREDENTIAL_IN_URL'));
        var body = {}, action = u.searchParams.get('action') || '', requestInit;
        try {
            requestInit = Object.assign({}, init);
            var method = String(requestInit.method || 'GET').toUpperCase();
            if (method === 'POST') {
                requestInit.body = String(requestInit.body || '{}');
                body = JSON.parse(requestInit.body);
            }
            else if (method === 'GET') { u.searchParams.forEach(function (v, k) { body[k] = v; }); if (body.km_body) { var extra = JSON.parse(body.km_body); if (extra.action && extra.action !== action) throw new Error('REQUEST_ACTION_MISMATCH'); Object.assign(body, extra); } }
            else throw new Error('UNSUPPORTED_METHOD');
            if (!body || typeof body !== 'object' || Array.isArray(body) || (action && body.action && action !== body.action)) throw new Error('REQUEST_ACTION_MISMATCH');
            action = action || body.action; control(action, body);
            if (C.reads.indexOf(action) < 0) window.KM.passwordAccess.assertWriteAllowed();
        } catch (e) { return Promise.reject(e); }
        return identity().then(function () {
            var payload = body.payload || body;
            if (action === 'updateRequestOrderStatus' && payload.factory_po_numbers !== undefined && !G.canSetRequestFactoryPo()) throw clientRefusal('PRODUCTION_FACTORY_PO_BACKEND_UPDATE_REQUIRED');
            if (action === 'updateRequestOrderLineQty' && Array.isArray(payload.lines) && payload.lines.some(function (l) { return l && l.manual_add_key !== undefined; }) && !G.canAddRequestSku()) throw clientRefusal('PRODUCTION_MANUAL_SKU_BACKEND_UPDATE_REQUIRED');
            if (action === 'updateRequestOrderStatus' && payload.transition === 'set_po_grouping' && !G.canMergeRequestTiers()) throw clientRefusal('PRODUCTION_PO_GROUPING_BACKEND_UPDATE_REQUIRED');
            if (editsCartonNumbers(action, body) && !G.canEditMixedCartonNumbers()) {
                throw clientRefusal('PRODUCTION_MIXED_NUMBERING_BACKEND_UPDATE_REQUIRED');
            }
            if (!G.isActionAllowed(action)) {
                throw clientRefusal(orderAiActions.indexOf(action) >= 0 ? 'PRODUCTION_ORDER_AI_BACKEND_UPDATE_REQUIRED' :
                    action === 'adjustFactoryInventory' ? 'PRODUCTION_FACTORY_ADJUSTMENT_BACKEND_UPDATE_REQUIRED' : 'PRODUCTION_ACTION_NOT_ENABLED');
            }
            return nativeFetch(input, requestInit);
        });
    };
    if (window.XMLHttpRequest) {
        var open = XMLHttpRequest.prototype.open, send = XMLHttpRequest.prototype.send;
        XMLHttpRequest.prototype.open = function (m, url) { this.__kmProdUrl = String(url); return open.apply(this, arguments); };
        XMLHttpRequest.prototype.send = function () { if (/^https:\/\/(?:script\.google\.com|(?:[a-z0-9-]+\.)?script\.googleusercontent\.com|script\.googleapis\.com)\//.test(this.__kmProdUrl || '')) throw new Error('PRODUCTION_XHR_REFUSED'); return send.apply(this, arguments); };
    }
    if (navigator.sendBeacon) { var beacon = navigator.sendBeacon.bind(navigator); navigator.sendBeacon = function (url, data) { if (/^https:\/\/(?:script\.google\.com|(?:[a-z0-9-]+\.)?script\.googleusercontent\.com|script\.googleapis\.com)\//.test(String(url))) return false; return beacon(url, data); }; }
    function rtrMonthlyAllocationEditScope_(body) {
        return !!body && body.recommendationType === 'MONTHLY_ORDER' &&
            typeof body.draftId === 'string' && /^RD::MONTHLY_ORDER::\d{4}-\d{2}::/.test(body.draftId) &&
            !body.reconcile && !body.allowInsert && body.expectedToken && typeof body.expectedToken === 'object' && !Array.isArray(body.expectedToken) &&
            Array.isArray(body.edits) && body.edits.length > 0 && body.edits.length <= 3 && body.edits.every(function (edit) {
                if (!edit || Object.keys(edit).some(function (k) { return ['naturalKey', 'fields'].indexOf(k) < 0; })) return false;
                var key = edit.naturalKey, fields = edit.fields;
                return key && ['T1', 'T2', 'T3'].indexOf(key.request_bucket) >= 0 && /^\d{4}-\d{2}$/.test(key.request_month) &&
                    Object.keys(key).every(function (k) { return ['request_month', 'request_bucket'].indexOf(k) >= 0; }) &&
                    fields && Object.keys(fields).length > 0 && Object.keys(fields).every(function (k) {
                        return k === 'order_qty' ? typeof fields[k] === 'number' && isFinite(fields[k]) && fields[k] >= 0 : k === 'note' && typeof fields[k] === 'string';
                    });
            });
    }
    function restrictUi() {
        // ADMIN-RESTORE (2026-11-13): every Administration entry is visible; each action stays gated by production-config/01_
        // Shipment AI generation stays off; Order Planning requires its own verified backend capability.
        document.querySelectorAll('#replen-ai-plan-btn').forEach(function (el) { el.hidden = true; el.style.display = 'none'; });
        document.querySelectorAll('#ro-ai-plan-btn').forEach(function (el) { el.hidden = !orderAiReady(); el.style.display = orderAiReady() ? '' : 'none'; });
    }
    function mount() {
        restrictUi();
        var old = window.showSection;
        if (typeof old === 'function') window.showSection = function (name) {
            return old.apply(this, arguments);
        };
        new MutationObserver(restrictUi).observe(document.body, { childList: true, subtree: true });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
})();
