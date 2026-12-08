function normalizeMarketplaceRecord(raw) {
    var r = raw || {};
    // S8-R49-H — ABSENT IS NOT ZERO.
    //
    // This was `parseFloat(r.allocation_priority) || 0`, which collapsed FOUR distinct states — column absent,
    // blank cell, null/undefined, and unparseable text — into the number 0. That is not a neutral default:
    // §40 treats 0 as a VALID priority (the lowest), and under a shortage §24.7 still serves a 0-priority
    // receiver a weighted share because the weight is clamped at max(priority, 1). So "missing → 0" silently
    // granted a real priority and a share of the pool to a marketplace nobody had ranked, and it made §40's own
    // refusal of an unresolved priority unreachable from the browser. The database already keeps the
    // distinction: 03_master_data_handlers.gs writes nothing when the value is blank.
    //
    // Number() rather than parseFloat() on purpose. parseFloat is prefix-tolerant: parseFloat('1,000') is 1 and
    // parseFloat('7abc') is 7, so a malformed cell became a confident wrong number. Number() refuses both, and a
    // refusal surfaces downstream instead of quietly mis-ranking a marketplace.
    //
    // A NEGATIVE value is preserved, not clamped and not nulled. §40 rejects it with a RangeError ("must be
    // non-negative"), and that refusal is the one that should be seen; converting it here would hide a bad row.
    //
    // Written INLINE rather than as a sibling helper: several suites slice this function out of the file and
    // execute it on its own, so a helper defined outside it would be out of scope for them.
    var apRaw = (r.allocation_priority === null || r.allocation_priority === undefined)
        ? null : String(r.allocation_priority).trim();
    var apNum = (apRaw === null || apRaw === '') ? null : Number(apRaw);
    var allocationPriority = (apNum !== null && isFinite(apNum)) ? apNum : null;
    return {
        marketplaceId: String(r.marketplace_id || '').trim(),
        company: String(r.company || '').trim(),
        country: String(r.country || '').trim(),
        marketplace: String(r.marketplace || '').trim(),
        marketplaceDisplayName: String(r.marketplace_display_name || '').trim(),
        marketplaceAlias: String(r.marketplace_alias || '').trim(),
        // Fulfillment model: platform_fulfilled | self_fulfilled | hybrid (empty when column absent).
        fulfillmentModel: String(r.fulfillment_model || '').trim(),
        // Shared overseas inventory allocation priority (higher = higher priority).
        // NULL when absent/blank/unparseable — absent is NOT 0. See normalizeAllocationPriority above.
        allocationPriority: allocationPriority,
        currency: String(r.currency || '').trim(),
        status: String(r.status || '').trim(),
        createdBy: String(r.created_by || '').trim(),
        createdAt: String(r.created_at || '').trim(),
        updatedBy: String(r.updated_by || '').trim(),
        updatedAt: String(r.updated_at || '').trim(),
        note: String(r.note || '').trim(),
        raw: r
    };
}

/* PRICING-R2 §12 — MISSING IS NOT ZERO, AND NA IS NOT ZERO.
 *
 * Every price and FX field below used to read `parseFloat(x) || 0`, which turns four different facts into
 * the number 0: a blank cell (nobody has set one), the literal NA (someone said there deliberately is
 * none), a real zero, and a typo. That is survivable only while nothing important reads the result — and
 * the ONE existing consumer, fc-summary.js:3814, already routes AROUND this normalizer to `row.raw` for
 * exactly this reason, with a comment saying so. The hazard was known; the normalizer was just left.
 *
 * It cannot be left now. PRICING-R3 reconciles auto_* by FX, and a reconciliation that cannot tell "no
 * auto value yet" from "the auto value is 0" will publish a free product. So: number, or null.
 *
 * NA is preserved as a FACT rather than flattened into null, because "deliberately none" and "not filled
 * in" lead to different next actions — one is finished, the other is a gap.
 */
function normalizeMarketplaceSkuRecord(raw) {
    var r = raw || {};
    return {
        marketplaceSkuId: String(r.marketplace_sku_id || '').trim(),
        marketplaceId: String(r.marketplace_id || '').trim(),
        company: String(r.company || '').trim(),
        sku: String(r.sku || '').trim(),
        country: String(r.country || '').trim(),
        marketplace: String(r.marketplace || '').trim(),
        siteSku: String(r.site_sku || '').trim(),
        // Canonical platform-neutral product id (SKU Domain v2.0). Amazon ASIN stored here; UI may label
        // it "ASIN". Legacy `asin` is READ-fallback only during migration — never written.
        marketplaceProductId: String(r.marketplace_product_id || r.asin || '').trim(),
        asin: String(r.asin || '').trim(),   // legacy read-only alias (do not write)
        currency: String(r.currency || 'USD').trim(),
        regularPrice: parseFloat(r.regular_price) || 0,
        minimumPrice: parseFloat(r.minimum_price) || 0,
        msrp: parseFloat(r.msrp) || 0,
        marketplaceSkuStatus: String(r.marketplace_sku_status || '').trim(),
        replenishmentModel: String(r.replenishment_model || 'sales_driven').trim(),
        // Fulfillment model (SKU-level override). Empty when the column is absent — the
        // marketplace-level model then applies. Values: platform_fulfilled | self_fulfilled | hybrid.
        fulfillmentModel: String(r.fulfillment_model || '').trim(),
        launchDate: String(r.launch_date || '').trim(),
        createdAt: String(r.created_at || '').trim(),
        updatedAt: String(r.updated_at || '').trim(),
        raw: r
    };
}

// Inventory namespace migration (2026-07-21): Factory Stock balance columns are `fac_*`, Overseas
// Warehouse Inventory columns are `wh_*`. TEMPORARY dual-read prefers the new canonical header and falls
// back to the pre-migration name only while the header is absent. REMOVAL CONDITION: delete the old-key
// fallback once the live sheets are renamed and verified (see project-current-state migration entry).
window.KM.DB.adaptInventoryReplenishmentWorkspace = function(data) {
    data = data || {};
    return {
        getMarketplaces: (data.marketplaces || []).map(normalizeMarketplaceRecord).filter(function(r) { return r.marketplaceId || r.marketplace; }),
        getMarketplaceSkus: (data.marketplace_skus || []).map(normalizeMarketplaceSkuRecord).filter(function(r) { return r.sku; }),
        getSkuDetails: (data.sku_details || []).map(normalizeSkuDetailsRecord).filter(function(r) { return r.sku; }),
        getWarehouses: (data.warehouses || []).map(normalizeWarehouseRecord).filter(function(r) { return r.warehouseId || r.warehouseName; }),
        getAmazonInventorySnapshot: (data.amazon_inventory_snapshot || []).map(normalizeAmazonInventorySnapshotRecord).filter(function(r) { return r.sku; }),
        getAmazonInventoryHealthSnapshot: (data.amazon_inventory_health_snapshot || []).map(normalizeAmazonInventoryHealthSnapshotRecord).filter(function(r) { return r.sku; }),
        getAmazonDailySalesSnapshot: (data.amazon_daily_sales_snapshot || []).map(normalizeAmazonDailySalesSnapshotRecord).filter(function(r) { return r.sku; }),
        getAmazonWeeklySalesSnapshot: (data.amazon_weekly_sales_snapshot || []).map(normalizeAmazonWeeklySalesSnapshotRecord).filter(function(r) { return r.sku; }),
        getFcRegularForecast: (data.fc_regular_forecast || []).map(normalizeFcRegularForecastRecord).filter(function(r) { return r.forecastId || r.sku; }),
        getFcTargetRules: (data.fc_target_rules || []).map(normalizeFcTargetRuleRecord).filter(function(r) { return r.scopeId || r.ruleId; }),
        getFcSpecialEvents: (data.fc_special_events || []).map(normalizeFcSpecialEventRecord).filter(function(r) { return r.event || r.sku || r.scopeId; }),
        getOverseasInventorySnapshot: (data.overseas_inventory_snapshot || []).map(normalizeOverseasInventorySnapshotRecord).filter(function(r) { return r.warehouseId && r.sku; }),
        getFactoryStock: (data.factory_stock || []).map(normalizeFactoryStockRecord).filter(function(r) { return r.factoryStockId || r.sku; }),
        getShipments: (data.shipments || []).map(normalizeShipmentRecord).filter(function(r) { return r.shipmentId; }),
        getShipmentLines: (data.shipment_lines || []).map(normalizeShipmentLineRecord).filter(function(r) { return r.shipmentLineId || r.shipmentId; }),
        getShippingPlans: (data.shipping_plans || []).map(normalizeShippingPlanRecord).filter(function(r) { return r.shippingPlanId; }),
        getShippingPlanLines: (data.shipping_plan_lines || []).map(normalizeShippingPlanLineRecord).filter(function(r) { return r.shippingPlanLineId || r.shippingPlanId; }),
        getShippingAllocationDrafts: (data.shipping_allocation_drafts || []).map(normalizeShippingAllocationDraftRecord).filter(function(r) { return r.allocationDraftId; }),
        getShippingAllocationDraftLines: (data.shipping_allocation_draft_lines || []).map(normalizeShippingAllocationDraftLineRecord).filter(function(r) { return r.allocationDraftLineId || r.allocationDraftId; }),
        // F1-7J-A2: carrier reference (Execution-Plan panel) — present ONLY when the workspace was called with
        // include.carrierPlanning; [] otherwise. Same normalizers + filters as normalizeOperationDb → equal to the broad
        // getCarrierLeadTimes / getCarrierRateCards getters (BEFORE == AFTER). Reference data only (no carrier selection).
        getCarrierLeadTimes: (data.carrier_lead_times || []).map(normalizeCarrierLeadTimeRecord).filter(function(r) { return r.leadTimeId || r.carrierId; }),
        getCarrierRateCards: (data.carrier_rate_cards || []).map(normalizeCarrierRateCardRecord).filter(function(r) { return r.rateCardId || r.carrierId; }),
        getCarriers: (data.carriers || []).map(normalizeCarrierRecord).filter(function(r) { return r.carrierId; }),
        getShipmentRouteTemplates: (data.shipment_route_templates || []).map(normalizeShipmentRouteTemplateRecord).filter(function(r) { return r.routeTemplateId; })
    };
};
