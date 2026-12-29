'use strict';
const svc = c => ({ final: 'LEAVE_AFTER_GATE', gate: 'G-R1', to: 'carrier_services.' + c, authority: 'PROPOSAL', refs: 'P-R7' });
const loc = c => ({ final: 'LEAVE_AFTER_GATE', gate: 'G-R2', to: 'logistics_locations.' + c, authority: 'PROPOSAL', refs: 'P-R1,E7' });
module.exports = {
  id: 'B1', md: 'ROUTES.md', csv: 'routes-columns.csv', roles: { FINAL: '最終保留' },
  sourceTabs: ['logistics_locations', 'route_templates', 'route_template_nodes', 'shipment_routes', 'shipment_events'],
  legacyTables: ['logistics_locations', 'shipment_route_templates', 'shipment_route_template_nodes', 'shipment_routes', 'shipment_events'],
  tabs: {
    logistics_locations: { name: 'logistics_locations', role: 'FINAL' },
    route_templates: { name: 'route_templates', physical: 'shipment_route_templates', role: 'FINAL' },
    route_template_nodes: { name: 'route_template_nodes', physical: 'shipment_route_template_nodes', role: 'FINAL' },
    shipment_routes: { name: 'shipment_routes', role: 'FINAL' },
    shipment_events: { name: 'shipment_events', role: 'FINAL' }
  },
  overrides: {
    route_templates: {
      origin_country: svc('origin_country'), destination_country: svc('destination_country'), destination_region: svc('destination_region'),
      carrier_id: svc('carrier_id'), last_mile_delivery: svc('last_mile_delivery'),
      transit_type: { authority: 'UNKNOWN', refs: 'E7' }, customs_type: { authority: 'UNKNOWN', refs: 'E7' }
    },
    route_template_nodes: {
      node_code: { authority: 'UNKNOWN', refs: 'E7', note: '不等同 location_code；保留為節點自己的代碼' },
      node_name: { refs: 'P-R1', note: '與前包不同：保留。佔位節點沒有地點，名稱只存在這裡' },
      country: loc('country'), region: loc('region'), city: loc('city'), latitude: loc('latitude'), longitude: loc('longitude'),
      logistics_location_id: { refs: 'P-R1,E7', note: '佔位節點可空；只能由人工確認對應，不由代碼相同自動填' }
    },
    shipment_routes: {
      actual_arrival_date: { final: 'LEAVE_AFTER_GATE', gate: 'G-R3', to: 'shipment_events（依事件推算）', authority: 'PROPOSAL', refs: 'P-R4' },
      actual_departure_date: { final: 'LEAVE_AFTER_GATE', gate: 'G-R3', to: 'shipment_events（依事件推算）', authority: 'PROPOSAL', refs: 'P-R4' },
      location_ref_type: { authority: 'UNKNOWN', note: '值域未知；未知時不解讀 location_ref_id' }
    },
    shipment_events: {
      event_sequence: { refs: 'P-R5' }, event_time: { refs: 'P-R5' },
      updated_by: { note: '有更新欄，表示舊設計可能允許原列修改；「只追加」仍是提案' }, updated_at: { note: '同 updated_by' }
    }
  },
  additions: { shipment_routes: [{ column: 'updated_by', meaning: '最後修改路線的人；現有表頭只有 updated_at', refs: 'P-R6,Q11', note: '若既有技術稽核已記錄修改人，則不需要' }] }
};
