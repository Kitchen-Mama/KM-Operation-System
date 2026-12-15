(function () {
    'use strict';
    var C = window.KM_PRODUCTION_CONFIG_, nativeFetch = window.fetch.bind(window), flight = null;
    var G = { verdict: null, mode: 'PRODUCTION', profile: C && C.profile_id, identity: null };
    function clientRefusal(code) { var e = new Error(code); e.productionCode = code; return e; }
    // During the manual GS rollout, retain the exact prior policy for its existing actions only.
    var priorPolicy = '27eedfe4914bcebb1431b7680f5720046e937f49e3f35a7f205212f4c949add8';
    // Owner-authorized manual rollout; remove after backend verification, with a 24-hour maximum.
    var euManualRolloutNext = 'a7ada7f0073b8592da66551d4ad8ad00077c136b323a23e12f9fa7d3eb3f8c4d';
    var euManualRolloutPrior = 'c2eaf726c396630b0adb7f95382553164bd642be432d3b2f7ec9cf486a6a5db8';
    var euManualRolloutUntil = Date.parse('2026-12-16T04:32:14Z');
    var preWarehousePolicy = 'cc77c5a4692be7e787c65557198f7d673bcc06ece2cfb658f6655601fffd9420';
    var preStatusPolicy = 'ab29a81c6c86068efdaebd4d2e2ee19846dc953709c14e1373e17cbe8d8842ab';
    var preMixedPolicy = '320bc376386e5da3c6af894746f69e8b2ceb1291992a0ba1aa698703a00c8221';
    var preCampaignPolicy = 'ead55e3515dc2e807724274b5c27c0b519b0c8f969364e314f0737c1e0e3c87c';
    var preRepairPolicy = '0afcd8ef72dbffe76d670a765d7769ea1fa382691a0dfdf4f8b59d0b1ffb0161';
    var preAppendPolicy = '5e7d63c7f31a05dc261748eca7f9ab96e993b13586f21e1645cb246e56af8e47';
    var preRepricePolicy = '6d4a8af2ba5379008716e21b10acd3e8044c4f3b95120936a25450fb2fcbfa64';
    var preReviewPolicy = 'e2eafb38f249636bc4657eb8ce00817a267a7547607ee05a1d0017adb3775138';
    var preDocumentRecoveryPolicy = '0026f8ebcc150b0ed8cfd9e411d1ceefa13053283af228a42025dfd40c55d4f7';
    var preCartonOrderPolicy = 'bc5fbba6d72658b1dd4aa5095b75b5b53017f383671236715115069ac5c6b15c';
    var preShipmentPresentationPolicy = '354126dc9ac9f5af0b9e36c09619aa2cce443d08cfb932ad4e86ce799adc4e07';
    var preEuDestinationPolicy = 'b7f1312171e1c458337dd16653f649d231418d0bddc7c8b61e6319ead8f62ed8';
    var preNoRatePolicy = '21998a70bf573bb35f588b295dd0421eafb5336e12190542bc27ef954b7e0547';
    var preEuDocumentCustomsPolicy = "ee2356e6e9b7bbf581b274d9e85ad62b0fde94cee8e11ebef607dd14ab228a0c";
    var preOverseasNoDocsPolicy = "8cbae3c11b6e6444e65c90cfc1f14097a222969e71e0151f9e5d953c9b566f08";
    var preCancelledPlanEditPolicy = "f1e0bdd348032e242d335b2e4496e573734672849237069cb23fff0f256b8762";
    var preDispatchStatusPolicy = "a4acb5a8e7716df04346f11d1f5c170e58aea1fbb5189b49230fa04b7f2132bf";
    var preScopedDispatchPolicy = "b3399adbda1363a7c9fda69a65c584c10bfb4c767419a96a62e9b5b71a2ac136";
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
    var preLiveConfirmPolicy = "c90ab7ff3b0ab63f8e0630a529275fab4a7661cd120a2b564ea88b4a7313dfb5";
    var liveActions = ["shipment.confirm.accept","shipment.confirm.job.status","shipment.confirm.scan.status","automationSchedule.update"];
    var prePoChainPolicy = "b837a0c81d35e209b5ae66c4119249e14b20b79f4e96158602e02cc7586a25bb";
    var poChainActions = ["requestOrder.allocationDraft.ensureAndEdit","requestOrder.send.orchestrate","createRequestOrderDraft","updateRequestOrderLineQty","updateRequestOrderStatus","cancelRequestOrderTier","createPurchaseOrderFromRequest","updatePurchaseOrderStatus","updatePurchaseOrderHeader","updatePurchaseOrderLine","receivePurchaseOrderLines","updateRecommendationDecisionLocked"];
    // Owner-approved rollout compatibility: this exact prior policy and its frozen action snapshot only.
    var preOrderAiPolicy = 'a258fd47865482ba1a197a759ed3bd4d9012c7e1d32ca6eedad219f518c5b7a5';
    var preCampaignUiPolicy = '138c7528f8f8d44b079ab9139b28670c74f697373a3f0dc524d579aef57cd779';
    var preOrderPlanQuantityPolicy = '186439b66a4a43b7d0a4a991f1410426b8c868f350a977e55445d9bef6698487';
    var preNewOnlyPlanningPolicy = '1e2012c92c42746ca4047eee3eee1c6e4c465c26e3cee03adb088b7d3b599f8f';
    var prePoTimingPolicy = '382060cf58d776bbc11450fb42d04631bda78f7168389d2992ad4da00fbc7dc3';
    var preZeroRefreshV2Policy = '823a35b94d6a2d2fa5f4a0c2e35ef0ad2961a7e54a0125996a3a995fd3d76109';
    var preZeroRefreshPolicy = '0c41d5b9e72182f007837e0ba7697dcdfb8e99aad90e604a18ac4caede022ce7';
    var preReadyFcPolicy = 'e08697948189d6b6d75a5361841cfd978c0ccff527b1790aa87cf0693b47586a';
    var preGapProofPolicy = '5d3ce0bd3191f0580e4ea695972ca6389147b83aeb75272167b82c66d11b5b24';
    var preOngoingPerformancePolicy = 'c6085bb436b34ca2795894a2f731c0c9d42e15bcbb86bd1456a4e263aad2e0a6';
    var preStockDisplayPolicy = '1dae4b8a91b0a65f7f976942b5d01ecebeec65d9c0396a18beee2d41006c51ac';
    var prePlanningReadPolicy = '4e1ad624679af1d1f6867c8dc6372af62e73b8cee10a211b1a0c3c00daefc1af';
    var preOngoingCompanyPolicy = '76a6acef00b154134b8c959db492b86231a7bfa6f9332020b054ecd75b7673a1';
    var prePlatformOverseasPolicy = '81b6dbe2dd123464292021209da6ab9fc61558bf3de4e206f06e8e7b14d860df';
    var preMonthlyWarehousePolicy = '94ae91bcf9074cd7bba7de7bb7e0f8493993b3bba2173efead76ef4cd2bb0a80';
    var preListingFcPolicy = 'e981ba275eb714616423d8648e03208f63c33039c9eee5642ff7b48962087a1f';
    var preMonthlySupplyPolicy = '94592c516978c4725464d7995135ce007fa1d70dc42488712ac2fcabc2d2bba6';
    var preRefurbPolicy = '48d7d4168b0f205785c9389da36fd21710e841eab3123a0992ee62f0f817fb17';
    var preFcZeroPolicy = '57a36c04db26a8f217fb9ff8cf123d7d602208a95808bbfd4bc4f59298dff91e';
    var preFcZeroActions = Object.freeze(["adjustOverseasInventory","aiPlanFirstLayer.get","appendShippingPlanNote","auditFcSpecialEventIds","automationSchedule.get","automationSchedule.update","campaign.builder.get","campaign.builder.save","campaign.builder.status","cancelRequestOrderTier","cancelShipmentDraft","cancelShippingAllocationDraft","carrierLeadTime.upsert","completeShippingPlan","confirmShipmentAndDispatch","createPurchaseOrderFromRequest","createRequestOrderDraft","createShipmentFromPlan","createShippingPlansBatch","deleteFcSpecialEvent","deleteFcTargetRule","document.diagnostic.shipment","document.export","document.exportNonce","document.get","document.list","document.retry","documentTemplate.getFields","documentTemplate.list","factoryInventory.workspace.get","factoryStockGuard.get","fcSummary.raw.get","fcSummary.workspace.get","finalizeShipmentFinalOutput","fxRateBook.get","gapJob.status.get","generateShipmentLineAllocations","getClientCapabilities","getOperationDb","getRecommendationDraftToken","getShipmentFinalOutput","getShippingAllocationDraftWorkspace","getShippingMethodCandidates","getTable","import.commit","import.history.list","import.receipt.get","import.template.get","import.validate","importCarrierRateCards","importFcRegularForecastBatch","importFcSpecialEventsBatch","importMarketplaceSkusBatch","importOverseasInventorySnapshotBatch","inventoryReplenishment.workspace.get","inventoryReplenishmentGap.get","inventoryReplenishmentGap.job.cancel","inventoryReplenishmentGap.job.start","inventoryReplenishmentGap.recalculate.all","inventoryScope.registry.get","leadTime.raw.get","openPoRemaining.raw.get","orderPlanningGap.get","orderPlanningGap.job.cancel","orderPlanningGap.job.start","orderPlanningGap.recalculate.all","overseasStock.workspace.get","pricing.update","pricing.write.status","productPricing.siteUniverse.get","productPricing.workspace.get","purchaseOrder.workspace.get","rawInventory.get","receivePurchaseOrderLines","recommendation.workspace.get","renderShipmentDocument","replenishmentDemandAllocation.save","requestOrder.allocationDraft.ensureAndEdit","requestOrder.send.orchestrate","requestOrder.send.status","requestOrder.sendWorkset.get","requestOrder.workspace.get","requestOrderDraft.getActive","requestOrderDraft.job.cancel","requestOrderDraft.job.continue","requestOrderDraft.job.start","requestOrderDraft.job.status","shipment.assignCarrier","shipment.confirm.accept","shipment.confirm.job.status","shipment.confirm.scan.status","shipment.consolidationPolicy.get","shipment.consolidationPolicy.save","shipment.dispatch.status","shipment.documentValues.check","shipment.eta.update","shipment.rateCardOptions","shipment.receipt.diagnose","shipment.receipt.update","shipment.removePlanFromConsolidated","shipment.route.advance","shipment.selectRateCard","shipment.workspace.get","shipmentDocument.generate","shipmentDocument.get","shipmentDocument.list","shippingPlan.mixedCartons.save","shippingPlan.rateCardOptions","shippingPlan.selectRateCard","siteSku.planning.list","siteSku.planning.update","skuDetails.workspace.get","submitAllocationDraftsToShippingPlans","submitRequestOrderAllocationDrafts","submitShippingAllocationDrafts","syncMarketplaceSkusToSkuRegionalDetails","system.health","system.sourceRevision","updateMarketplaceSkuModel","updatePurchaseOrderHeader","updatePurchaseOrderLine","updatePurchaseOrderStatus","updateRecommendationDecisionLocked","updateRequestOrderLineQty","updateRequestOrderStatus","updateShipment","updateShippingPlanLineQty","updateShippingPlanStatus","updateSkuLifecycle","upsertCampaign","upsertCampaignSkuLines","upsertFcSpecialEvent","upsertFcTargetRule","upsertMarketplace","upsertMarketplaceSku","upsertRequestOrderAllocationDraft","upsertRequestOrderAllocationDraftLines","upsertRequestOrderSiteConfirmations","upsertShippingAllocationDraft","upsertShippingAllocationDraftAtomic","upsertShippingAllocationDraftLines","upsertSkuDetail","upsertSkuRegionalDetail","upsertTaxRateComponent","upsertTaxReferralRate","warehouseAllocation.get","weeklyShipping.workspace.get"]);
    var preStockPolicy = '0a3428b3c4bf6e1a74ebc5315e95aba7d91a62f6554c48591595b3c11e426161';
    var preOrderAiActions = Object.freeze(["adjustOverseasInventory","aiPlanFirstLayer.get","appendShippingPlanNote","auditFcSpecialEventIds","automationSchedule.get","automationSchedule.update","campaign.builder.get","campaign.builder.save","campaign.builder.status","cancelRequestOrderTier","cancelShipmentDraft","cancelShippingAllocationDraft","carrierLeadTime.upsert","completeShippingPlan","confirmShipmentAndDispatch","createPurchaseOrderFromRequest","createRequestOrderDraft","createShipmentFromPlan","createShippingPlansBatch","deleteFcSpecialEvent","deleteFcTargetRule","document.diagnostic.shipment","document.export","document.exportNonce","document.get","document.list","document.retry","documentTemplate.getFields","documentTemplate.list","factoryInventory.workspace.get","factoryStockGuard.get","fcSummary.raw.get","fcSummary.workspace.get","finalizeShipmentFinalOutput","fxRateBook.get","gapJob.status.get","generateShipmentLineAllocations","getClientCapabilities","getOperationDb","getRecommendationDraftToken","getShipmentFinalOutput","getShippingAllocationDraftWorkspace","getShippingMethodCandidates","getTable","import.commit","import.history.list","import.receipt.get","import.template.get","import.validate","importCarrierRateCards","importFcRegularForecastBatch","importFcSpecialEventsBatch","importMarketplaceSkusBatch","importOverseasInventorySnapshotBatch","inventoryReplenishment.workspace.get","inventoryReplenishmentGap.get","inventoryReplenishmentGap.job.cancel","inventoryReplenishmentGap.job.start","inventoryReplenishmentGap.recalculate.all","inventoryScope.registry.get","leadTime.raw.get","openPoRemaining.raw.get","orderPlanningGap.get","orderPlanningGap.job.cancel","orderPlanningGap.job.start","orderPlanningGap.recalculate.all","overseasStock.workspace.get","pricing.update","pricing.write.status","productPricing.siteUniverse.get","productPricing.workspace.get","purchaseOrder.workspace.get","rawInventory.get","receivePurchaseOrderLines","recommendation.workspace.get","renderShipmentDocument","replenishmentDemandAllocation.save","requestOrder.allocationDraft.ensureAndEdit","requestOrder.send.orchestrate","requestOrder.send.status","requestOrder.sendWorkset.get","requestOrder.workspace.get","requestOrderDraft.getActive","shipment.assignCarrier","shipment.confirm.accept","shipment.confirm.job.status","shipment.confirm.scan.status","shipment.consolidationPolicy.get","shipment.consolidationPolicy.save","shipment.dispatch.status","shipment.documentValues.check","shipment.eta.update","shipment.rateCardOptions","shipment.receipt.diagnose","shipment.receipt.update","shipment.removePlanFromConsolidated","shipment.route.advance","shipment.selectRateCard","shipment.workspace.get","shipmentDocument.generate","shipmentDocument.get","shipmentDocument.list","shippingPlan.mixedCartons.save","shippingPlan.rateCardOptions","shippingPlan.selectRateCard","siteSku.planning.list","siteSku.planning.update","skuDetails.workspace.get","submitAllocationDraftsToShippingPlans","submitRequestOrderAllocationDrafts","submitShippingAllocationDrafts","syncMarketplaceSkusToSkuRegionalDetails","system.health","system.sourceRevision","updateMarketplaceSkuModel","updatePurchaseOrderHeader","updatePurchaseOrderLine","updatePurchaseOrderStatus","updateRecommendationDecisionLocked","updateRequestOrderLineQty","updateRequestOrderStatus","updateShipment","updateShippingPlanLineQty","updateShippingPlanStatus","updateSkuLifecycle","upsertCampaign","upsertCampaignSkuLines","upsertFcSpecialEvent","upsertFcTargetRule","upsertMarketplace","upsertMarketplaceSku","upsertRequestOrderAllocationDraft","upsertRequestOrderAllocationDraftLines","upsertRequestOrderSiteConfirmations","upsertShippingAllocationDraft","upsertShippingAllocationDraftAtomic","upsertShippingAllocationDraftLines","upsertSkuDetail","upsertSkuRegionalDetail","upsertTaxRateComponent","upsertTaxReferralRate","warehouseAllocation.get","weeklyShipping.workspace.get"]);
    function control(action, body) {
        if (orderAiActions.indexOf(action) >= 0 && !orderAiScope(action, body)) throw new Error('PRODUCTION_ORDER_AI_SCOPE_REFUSED');
        if (action === 'automationSchedule.update' && ['shipmentConfirmScan','shipmentDocumentGeneration'].indexOf((body && body.payload || body || {}).key) < 0) throw new Error('PRODUCTION_LIVE_SCHEDULE_SCOPE_REFUSED');
        if (!C || C.allowed.indexOf(action) < 0) throw clientRefusal('PRODUCTION_ACTION_NOT_ENABLED');
        if (action === 'updateRecommendationDecisionLocked' && !rtrMonthlyAllocationEditScope_(body)) throw new Error('PRODUCTION_ALLOCATION_EDIT_SCOPE_REFUSED');
        if (/^import\./.test(action) && (!body || !C.import_scopes || !Object.prototype.hasOwnProperty.call(C.import_scopes, body.domain) ||
            (['import.template.get', 'import.validate', 'import.commit'].indexOf(action) >= 0 ?
                C.import_scopes[body.domain].indexOf(body.mode) < 0 :
                ['import.receipt.get', 'import.history.list'].indexOf(action) < 0))) throw new Error('PRODUCTION_IMPORT_SCOPE_REFUSED');
    }
    function identity() {
        if (flight) return flight;
        if (!C || !/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,}\/exec$/.test(C.endpoint)) return Promise.reject(fail('PRODUCTION_CONFIGURATION_REQUIRED'));
        flight = nativeFetch(C.endpoint + '?action=getClientCapabilities', { method: 'GET', cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (r) {
            var p = r && r.production_gate;
            var euManualPrior = p && C.policy_sha256 === euManualRolloutNext && p.policy_sha256 === euManualRolloutPrior && Date.now() < euManualRolloutUntil;
            if (r && r.success === false && /^PRODUCTION_(MODULE_MISMATCH|TARGET_MISMATCH|TARGET_UNAVAILABLE|FLAT_V2_REQUIRED)$/.test(r.code || '')) throw fail(r.code, r);
            if (!r.success || !p || p.environment !== 'KM_PRODUCTION' || p.profile_id !== C.profile_id ||
                (!euManualPrior && p.policy_sha256 !== C.policy_sha256 && p.policy_sha256 !== preZeroRefreshV2Policy && p.policy_sha256 !== preZeroRefreshPolicy && p.policy_sha256 !== preReadyFcPolicy && p.policy_sha256 !== preGapProofPolicy && p.policy_sha256 !== preOngoingPerformancePolicy && p.policy_sha256 !== preStockDisplayPolicy && p.policy_sha256 !== prePlanningReadPolicy && p.policy_sha256 !== preOngoingCompanyPolicy && p.policy_sha256 !== prePlatformOverseasPolicy && p.policy_sha256 !== preMonthlyWarehousePolicy && p.policy_sha256 !== prePoTimingPolicy && p.policy_sha256 !== preNewOnlyPlanningPolicy && p.policy_sha256 !== preOrderPlanQuantityPolicy && p.policy_sha256 !== preCampaignUiPolicy && p.policy_sha256 !== preListingFcPolicy && p.policy_sha256 !== preMonthlySupplyPolicy && p.policy_sha256 !== preRefurbPolicy && p.policy_sha256 !== preFcZeroPolicy && p.policy_sha256 !== preStockPolicy && p.policy_sha256 !== preOrderAiPolicy && p.policy_sha256 !== prePoChainPolicy && p.policy_sha256 !== preLiveConfirmPolicy && p.policy_sha256 !== priorPolicy && p.policy_sha256 !== preWarehousePolicy && p.policy_sha256 !== preStatusPolicy && p.policy_sha256 !== preMixedPolicy && p.policy_sha256 !== preCampaignPolicy && p.policy_sha256 !== preRepairPolicy && p.policy_sha256 !== preAppendPolicy && p.policy_sha256 !== preRepricePolicy && p.policy_sha256 !== preReviewPolicy && p.policy_sha256 !== preDocumentRecoveryPolicy && p.policy_sha256 !== preCartonOrderPolicy && p.policy_sha256 !== preShipmentPresentationPolicy && p.policy_sha256 !== preEuDestinationPolicy && p.policy_sha256 !== preNoRatePolicy && p.policy_sha256 !== preCancelledPlanEditPolicy && p.policy_sha256 !== preOverseasNoDocsPolicy && p.policy_sha256 !== preEuDocumentCustomsPolicy && p.policy_sha256 !== preDispatchStatusPolicy && p.policy_sha256 !== preScopedDispatchPolicy) || p.db_fp !== C.db_fp || p.bound_equals_constant !== true || p.module_stamps_ok !== true || p.flat_v2 !== true ||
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
    function orderAiReady() {
        return G.verdict === 'VERIFIED' && C.order_planning_ai_plan_enabled === true && G.identity &&
            G.identity.policy_sha256 === C.policy_sha256 && G.identity.order_planning_ai_plan_enabled === true;
    }
    G.isActionAllowed = function (a) {
        if (!C || C.allowed.indexOf(a) < 0) return false;
        if (a === 'adjustFactoryInventory') return G.verdict === 'VERIFIED' && !!G.identity && G.identity.policy_sha256 === C.policy_sha256;
        if (orderAiActions.indexOf(a) >= 0) return !!orderAiReady();
        if (G.verdict === 'VERIFIED' && G.identity && (G.identity.policy_sha256 === preZeroRefreshV2Policy || G.identity.policy_sha256 === preZeroRefreshPolicy || G.identity.policy_sha256 === preReadyFcPolicy || G.identity.policy_sha256 === preGapProofPolicy || G.identity.policy_sha256 === preOngoingPerformancePolicy || G.identity.policy_sha256 === preStockDisplayPolicy || G.identity.policy_sha256 === prePlanningReadPolicy || G.identity.policy_sha256 === preOngoingCompanyPolicy || G.identity.policy_sha256 === prePlatformOverseasPolicy || G.identity.policy_sha256 === preMonthlyWarehousePolicy || G.identity.policy_sha256 === prePoTimingPolicy || G.identity.policy_sha256 === preNewOnlyPlanningPolicy || G.identity.policy_sha256 === preOrderPlanQuantityPolicy || G.identity.policy_sha256 === preFcZeroPolicy || (G.identity.policy_sha256 === preRefurbPolicy || (G.identity.policy_sha256 === preMonthlySupplyPolicy || G.identity.policy_sha256 === preListingFcPolicy || G.identity.policy_sha256 === preCampaignUiPolicy)))) return preFcZeroActions.indexOf(a) >= 0;
        if (G.verdict === 'VERIFIED' && G.identity && (G.identity.policy_sha256 === preOrderAiPolicy || G.identity.policy_sha256 === preStockPolicy)) return preOrderAiActions.indexOf(a) >= 0;
        return !!C && C.allowed.indexOf(a) >= 0 &&
        !(poChainActions.indexOf(a) >= 0 && (!G.identity || G.identity.policy_sha256 !== C.policy_sha256)) &&
        !(liveActions.indexOf(a) >= 0 && (!G.identity || (G.identity.policy_sha256 !== C.policy_sha256 && G.identity.policy_sha256 !== prePoChainPolicy))) &&
        !(a === 'shipment.dispatch.status' && (!G.identity || ((G.identity.policy_sha256 !== C.policy_sha256 && G.identity.policy_sha256 !== prePoChainPolicy) && G.identity.policy_sha256 !== preLiveConfirmPolicy && G.identity.policy_sha256 !== preScopedDispatchPolicy))) &&
        !(a === 'factoryInventory.workspace.get' && (!G.identity || ((G.identity.policy_sha256 !== C.policy_sha256 && G.identity.policy_sha256 !== prePoChainPolicy) && G.identity.policy_sha256 !== preLiveConfirmPolicy && G.identity.policy_sha256 !== preStatusPolicy && G.identity.policy_sha256 !== preMixedPolicy && G.identity.policy_sha256 !== preCampaignPolicy && G.identity.policy_sha256 !== preRepairPolicy && G.identity.policy_sha256 !== preAppendPolicy && G.identity.policy_sha256 !== preRepricePolicy && G.identity.policy_sha256 !== preReviewPolicy && G.identity.policy_sha256 !== preDocumentRecoveryPolicy && G.identity.policy_sha256 !== preCartonOrderPolicy && G.identity.policy_sha256 !== preShipmentPresentationPolicy && G.identity.policy_sha256 !== preEuDestinationPolicy && G.identity.policy_sha256 !== preNoRatePolicy && G.identity.policy_sha256 !== preCancelledPlanEditPolicy && G.identity.policy_sha256 !== preOverseasNoDocsPolicy && G.identity.policy_sha256 !== preEuDocumentCustomsPolicy && G.identity.policy_sha256 !== preDispatchStatusPolicy && G.identity.policy_sha256 !== preScopedDispatchPolicy))) &&
        !(a === 'gapJob.status.get' && (!G.identity || ((G.identity.policy_sha256 !== C.policy_sha256 && G.identity.policy_sha256 !== prePoChainPolicy) && G.identity.policy_sha256 !== preLiveConfirmPolicy && G.identity.policy_sha256 !== preMixedPolicy && G.identity.policy_sha256 !== preCampaignPolicy && G.identity.policy_sha256 !== preRepairPolicy && G.identity.policy_sha256 !== preAppendPolicy && G.identity.policy_sha256 !== preRepricePolicy && G.identity.policy_sha256 !== preReviewPolicy && G.identity.policy_sha256 !== preDocumentRecoveryPolicy && G.identity.policy_sha256 !== preCartonOrderPolicy && G.identity.policy_sha256 !== preShipmentPresentationPolicy && G.identity.policy_sha256 !== preEuDestinationPolicy && G.identity.policy_sha256 !== preNoRatePolicy && G.identity.policy_sha256 !== preCancelledPlanEditPolicy && G.identity.policy_sha256 !== preOverseasNoDocsPolicy && G.identity.policy_sha256 !== preEuDocumentCustomsPolicy && G.identity.policy_sha256 !== preDispatchStatusPolicy && G.identity.policy_sha256 !== preScopedDispatchPolicy))) &&
        !(a === 'shippingPlan.mixedCartons.save' && (!G.identity || ((G.identity.policy_sha256 !== C.policy_sha256 && G.identity.policy_sha256 !== prePoChainPolicy) && G.identity.policy_sha256 !== preLiveConfirmPolicy && G.identity.policy_sha256 !== preCampaignPolicy && G.identity.policy_sha256 !== preRepairPolicy && G.identity.policy_sha256 !== preAppendPolicy && G.identity.policy_sha256 !== preRepricePolicy && G.identity.policy_sha256 !== preReviewPolicy && G.identity.policy_sha256 !== preDocumentRecoveryPolicy && G.identity.policy_sha256 !== preCartonOrderPolicy && G.identity.policy_sha256 !== preShipmentPresentationPolicy && G.identity.policy_sha256 !== preEuDestinationPolicy && G.identity.policy_sha256 !== preNoRatePolicy && G.identity.policy_sha256 !== preCancelledPlanEditPolicy && G.identity.policy_sha256 !== preOverseasNoDocsPolicy && G.identity.policy_sha256 !== preEuDocumentCustomsPolicy && G.identity.policy_sha256 !== preDispatchStatusPolicy && G.identity.policy_sha256 !== preScopedDispatchPolicy))) &&
        !(/^campaign\.builder\./.test(a) && (!G.identity || ((G.identity.policy_sha256 !== C.policy_sha256 && G.identity.policy_sha256 !== prePoChainPolicy) && G.identity.policy_sha256 !== preLiveConfirmPolicy && G.identity.policy_sha256 !== preRepairPolicy && G.identity.policy_sha256 !== preAppendPolicy && G.identity.policy_sha256 !== preRepricePolicy && G.identity.policy_sha256 !== preReviewPolicy && G.identity.policy_sha256 !== preDocumentRecoveryPolicy && G.identity.policy_sha256 !== preCartonOrderPolicy && G.identity.policy_sha256 !== preShipmentPresentationPolicy && G.identity.policy_sha256 !== preEuDestinationPolicy && G.identity.policy_sha256 !== preNoRatePolicy && G.identity.policy_sha256 !== preCancelledPlanEditPolicy && G.identity.policy_sha256 !== preOverseasNoDocsPolicy && G.identity.policy_sha256 !== preEuDocumentCustomsPolicy && G.identity.policy_sha256 !== preDispatchStatusPolicy && G.identity.policy_sha256 !== preScopedDispatchPolicy))) &&
        !(a === 'updateRecommendationDecisionLocked' && (!G.identity || G.identity.policy_sha256 === priorPolicy)); };
    window.fetch = function (input, init) {
        var u;
        try { u = new URL(typeof input === 'string' ? input : input.url, location.href); } catch (e) { return Promise.reject(e); }
        if (!/^(?:script\.google\.com|(?:[a-z0-9-]+\.)?script\.googleusercontent\.com|script\.googleapis\.com)$/.test(u.hostname)) return nativeFetch(input, init);
        if (!C || !endpoint(u) || typeof input !== 'string') return Promise.reject(new Error('PRODUCTION_ENDPOINT_MISMATCH'));
        if (['km_ct', 'access_session', 'password', 'password_key'].some(function (k) { return u.searchParams.has(k); })) return Promise.reject(new Error('PRODUCTION_CREDENTIAL_IN_URL'));
        var body = {}, action = u.searchParams.get('action') || '', method = String(init && init.method || 'GET').toUpperCase();
        try {
            if (method === 'POST') body = JSON.parse(init.body || '{}');
            else if (method === 'GET') { u.searchParams.forEach(function (v, k) { body[k] = v; }); if (body.km_body) { var extra = JSON.parse(body.km_body); if (extra.action && extra.action !== action) throw new Error('REQUEST_ACTION_MISMATCH'); Object.assign(body, extra); } }
            else throw new Error('UNSUPPORTED_METHOD');
            if (!body || typeof body !== 'object' || Array.isArray(body) || (action && body.action && action !== body.action)) throw new Error('REQUEST_ACTION_MISMATCH');
            action = action || body.action; control(action, body);
            if (C.reads.indexOf(action) < 0) window.KM.passwordAccess.assertWriteAllowed();
        } catch (e) { return Promise.reject(e); }
        return identity().then(function () {
            if (action === 'adjustFactoryInventory' && !G.isActionAllowed(action)) throw clientRefusal('PRODUCTION_FACTORY_ADJUSTMENT_BACKEND_UPDATE_REQUIRED');
            if (!G.isActionAllowed(action)) throw new Error(orderAiActions.indexOf(action) >= 0 ? 'PRODUCTION_ORDER_AI_BACKEND_UPDATE_REQUIRED' : poChainActions.indexOf(action) >= 0 ? 'PRODUCTION_PO_BACKEND_UPDATE_REQUIRED' : action === 'factoryInventory.workspace.get'
                ? 'PRODUCTION_WAREHOUSE_BACKEND_UPDATE_REQUIRED' : action === 'shipment.dispatch.status'
                ? 'PRODUCTION_DISPATCH_STATUS_BACKEND_UPDATE_REQUIRED' : action === 'gapJob.status.get'
                ? 'PRODUCTION_STATUS_BACKEND_UPDATE_REQUIRED' : action === 'shippingPlan.mixedCartons.save'
                ? 'PRODUCTION_MIXED_CARTONS_BACKEND_UPDATE_REQUIRED' : /^campaign\.builder\./.test(action)
                ? 'PRODUCTION_CAMPAIGN_BACKEND_UPDATE_REQUIRED' : 'PRODUCTION_ALLOCATION_EDIT_BACKEND_UPDATE_REQUIRED');
            return nativeFetch(input, init);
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
