'use strict';
const u = (note, refs = 'E8') => ({ authority: 'UNKNOWN', refs, note });
module.exports = {
  id: 'B4', md: 'PACKING.md', csv: 'packing-columns.csv', roles: { FINAL: '最終保留', OPTION: '選項，未採用' },
  sourceTabs: ['mixed_carton_rules', 'shipment_lines', 'shipment_cartons（新增候選表）', 'shipment_carton_contents（新增候選表）'],
  legacyTables: ['mixed_carton_rules', 'shipment_lines'],
  tabs: {
    mixed_carton_rules: { name: 'mixed_carton_rules', role: 'FINAL' }, shipment_lines: { name: 'shipment_lines', role: 'FINAL' },
    'shipment_cartons（新增候選表）': { name: 'shipment_cartons', role: 'OPTION', newFinal: 'OPTION' }, 'shipment_carton_contents（新增候選表）': { name: 'shipment_carton_contents', role: 'OPTION', newFinal: 'OPTION' }
  },
  overrides: {
    mixed_carton_rules: {
      priority: u('多條規則衝突時怎麼用未知'), max_units_per_carton: u('是整箱合計上限，或單一 SKU 上限，未知'), allowed_sku_group: u('群組由誰定義、格式為何未知'),
      compatible_sku: u('A 可配 B 是否等於 B 可配 A 未知', 'Q9'), company: u('文字；空白是否代表全公司適用未知'), is_allowed: { refs: 'Q9' }
    },
    shipment_lines: {
      shipment_carton_qty: { note: '多行共用同一箱號時，直接加總會重複計箱' }, carton_no_start: u('多行共用同一箱號是否代表同箱，現況未知'), carton_no_end: u('同 carton_no_start'),
      units_per_carton: { note: '一行只有一個值；同一行各箱件數不同就表達不了' }, shipment_carton_cbm: { note: '混箱時歸哪一行未知' }, gross_weight: { note: '混箱時歸哪一行未知' }, net_weight: { note: '混箱時歸哪一行未知' }
    }
  },
  additions: {}
};
