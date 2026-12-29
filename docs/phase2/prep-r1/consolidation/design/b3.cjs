'use strict';
const PO = 'purchase_orders', PL = 'purchase_order_lines', SRC = 'request_order_line_sources';
const m = (to, note = '', authority = 'PROPOSAL', refs = 'O08') => ({ to, note, authority, refs });
const each = (cols, f) => Object.fromEntries(cols.map(c => [c, f(c)]));
const leave = (to, gate, refs) => ({ final: 'LEAVE_AFTER_GATE', to, gate, authority: 'PROPOSAL', refs });
const carryH = ['request_order_no', 'request_order_version', 'tier_group', 'estimated_amount', 'source', 'source_ref_type', 'source_ref_id', 'submitted_by', 'submitted_at', 'approved_by', 'approved_at', 'rejected_by', 'rejected_at', 'rejected_reason', 'request_batch_id', 'request_scope', 'source_calculation_run_id', 'request_date', 'cancel_reason'];
const carryL = ['request_month', 'expected_ready_date', 'shortage_qty', 'estimated_amount', 'calculation_method', 'tier_type', 'reallocation_qty', 'cancelled_by', 'cancelled_at', 'cancel_reason'];
const label = { request_order_no: '需求單編號（不等於 PO 編號）', request_order_version: '需求單版本（不等於 po_version）', tier_group: '級距群組', estimated_amount: '需求階段的預估金額（不等於實際金額）', source: '需求來源（不等於 source_type）', source_ref_type: '來源參照類型', source_ref_id: '來源參照 ID', submitted_by: '需求送出人', submitted_at: '需求送出時間', approved_by: '核准人', approved_at: '核准時間', rejected_by: '駁回人', rejected_at: '駁回時間', rejected_reason: '駁回原因', request_batch_id: '需求批次', request_scope: '需求範圍', source_calculation_run_id: '來源計算批次', request_date: '需求日期（不等於 order_date）', cancel_reason: '取消原因', request_month: '需求月份', expected_ready_date: '需求階段的預計備妥日', shortage_qty: '短缺數量', calculation_method: '計算方式', tier_type: '級距類型', reallocation_qty: '調撥數量', cancelled_by: '取消人', cancelled_at: '取消時間' };
const wide = { month: 'request_month', recommended_qty: 'recommended_qty', order_qty: 'order_qty', carton_qty: 'carton_qty', status: 'line_status', submitted_by: 'submitted_by', submitted_at: 'submitted_at', user_edited: 'user_edited', user_edited_by: 'user_edited_by', note: 'note' };
const drafts = {}; for (const t of ['t1', 't2', 't3']) for (const [a, b] of Object.entries(wide)) drafts[t + '_' + a] = leave('request_order_allocation_draft_lines.' + b + '（該月份一列）', 'G-P1', 'P-P4');
const T = ['order_planning_gap', 'request_order_allocation_drafts', 'request_order_allocation_draft_lines', PO, PL, SRC, 'request_order_po_links', 'request_order_site_confirmations', 'request_orders', 'request_order_lines'];
const role = t => /^request_order(s|_lines)$/.test(t) ? { name: t, role: 'HISTORY', final: 'HISTORY' } : { name: t, role: 'FINAL' };
module.exports = {
  id: 'B3', md: 'PROCUREMENT.md', csv: 'procurement-columns.csv', roles: { FINAL: '最終使用', HISTORY: '轉換後唯讀歷史' },
  sourceTabs: T, legacyTables: T, tabs: Object.fromEntries(T.map(t => [t, role(t)])), carryH, carryL,
  overrides: {
    order_planning_gap: { calculation_month: { authority: 'UNKNOWN', refs: 'E6' } },
    request_order_allocation_drafts: drafts,
    request_orders: {
      ...each(carryH, c => m(PO + '.' + c, 'PO 沒有同義欄，提案新增')),
      ...each(['company', 'supplier_id', 'supplier_name', 'factory_id', 'warehouse_id', 'currency', 'note', 'updated_by', 'updated_at'], c => m(PO + '.' + c, '同名；值一致才接')),
      ...each(['total_sku', 'total_qty', 'total_cartons'], c => m(PO + '.' + c, '同名但階段不同：需求合計不一定等於下單合計')),
      ...each(['created_by', 'created_at', 'cancelled_by', 'cancelled_at', 'completed_by', 'completed_at'], c => m(PO + '.' + c, '同名但事件不同：需求階段與 PO 階段各有一次，衝突時不覆蓋')),
      request_order_id: m(PO + '.request_order_id', '舊需求 ID，保留作追溯鍵'), parent_request_order_id: m(PO + '.parent_purchase_order_id', '要先換成新 ID；拆單與改版語意待核'),
      request_status: m(PO + '.order_status', '狀態值與轉移未知，不可直接抄', 'UNKNOWN', 'E1'), converted_purchase_order_id: m(PO + '.purchase_order_id', '統一後就是同一筆；舊值留作追溯')
    },
    request_order_lines: {
      ...each(carryL, c => m(PL + '.' + c, 'PO 行沒有同義欄，提案新增')),
      ...each(['request_order_id', 'sku', 'series', 'company', 'request_bucket', 'inspection_date', 'expected_ship_date', 'requested_qty', 'approved_qty', 'units_per_carton', 'carton_qty', 'supplier_id', 'supplier_name', 'supplier_sku', 'unit_cost', 'currency', 'note', 'created_at', 'updated_at', 'supplier_expected_ready_date', 'factory_item_no', 'factory_item_name', 'supplier_warehouse_id', 'recommended_qty'], c => m(PL + '.' + c, '同名；值一致才接')),
      ...each(['km_qty', 'resus_qty', 'restw_qty'], c => m(PL + '.' + c, '同名；是否等於來源依公司加總待核', 'PROPOSAL', 'P-P3')),
      line_status: m(PL + '.line_status', '狀態值未知，不可直接抄', 'UNKNOWN', 'E1'), request_order_line_id: m(PL + '.request_order_line_id', '舊需求行 ID，保留作追溯鍵'),
      purchase_order_line_id: m(PL + '.purchase_order_line_id', '統一後就是同一行；舊值留作追溯'), linked_purchase_order_line_id: m('（留在歷史表）', '與 purchase_order_line_id 的差別未知', 'UNKNOWN', 'E4')
    },
    [PO]: {
      ...each(['po_no', 'km_po_no', 'purchase_order_no'], () => ({ authority: 'UNKNOWN', refs: 'E4,Q6' })), purchase_order_id: { refs: 'Q6', authority: 'OWNER_DECIDED', note: '系統 ID 於需求單第一次建立時產生' },
      ...each(['subtotal_amount', 'total_sku', 'total_qty', 'total_cartons', 'total_amount'], () => leave('由 purchase_order_lines 加總', 'G-P3', 'P-P2')),
      supplier_name: { note: '建議保留為下單當時名稱；是否需要待核', refs: 'P-P1' }, payment_term_id: { refs: 'O09', authority: 'OWNER_DECIDED', note: 'payment_terms_master 延後；欄位保留、不建外鍵' }, request_order_id: { refs: 'O08', note: '舊資料追溯用' }
    },
    [PL]: {
      request_order_id: leave('經 request_order_line_id 查得', 'G-P3', 'P-P2'), series: leave('sku → sku_details.series_id → product_series', 'G-P3', 'P-P1'),
      ...each(['km_qty', 'resus_qty', 'restw_qty'], () => leave('request_order_line_sources 依公司加總', 'G-P3', 'P-P3')),
      remaining_qty: leave('由數量欄計算（公式未知）', 'G-P3', 'P-P2,E5'), line_amount: leave('數量 × unit_cost（用哪個數量未知）', 'G-P3', 'P-P2'), supplier_name: { note: '建議保留為下單當時名稱；是否需要待核', refs: 'P-P1' }
    },
    [SRC]: { sku: leave('經所屬行查得', 'G-P3', 'P-P2'), line_source_id: { authority: 'UNKNOWN', refs: 'E4' } },
    request_order_site_confirmations: { confirmation_id: { authority: 'UNKNOWN', refs: 'E4' }, site_confirmation_id: { authority: 'UNKNOWN', refs: 'E4' } }
  },
  additions: {
    [PO]: carryH.map(c => ({ column: c, from: 'request_orders.' + c, meaning: label[c], refs: 'O08' })),
    [PL]: carryL.map(c => ({ column: c, from: 'request_order_lines.' + c, meaning: label[c], refs: 'O08' }))
  }
};
