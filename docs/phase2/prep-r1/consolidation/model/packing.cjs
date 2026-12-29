'use strict';
// Synthetic reference model of the B4 contract. The packing draft owns no stock.
const blank = v => v === null || v === undefined || v === '';
function pairRule(a, b, rules) {
  const direct = rules.filter(r => r.sku === a && r.compatible_sku === b), reverse = rules.filter(r => r.sku === b && r.compatible_sku === a), all = [...direct, ...reverse];
  if (!all.length) return 'NO_RULE';
  if (all.some(r => typeof r.is_allowed !== 'boolean')) return 'RULE_INCOMPLETE';
  if (new Set(all.map(r => r.is_allowed)).size > 1) return 'RULE_CONFLICT';                 // priority meaning unknown: never picked by it
  if (!direct.length || !reverse.length) return all[0].is_allowed ? 'ALLOWED_ONE_DIRECTION' : 'FORBIDDEN';
  return all[0].is_allowed ? 'ALLOWED' : 'FORBIDDEN';
}
const FACTS = ['company', 'battery_type', 'destination'];
function checkCarton(contents, lines, rules) {
  const flags = [], ls = contents.map(c => lines.find(l => l.id === c.line_id)), skus = [...new Set(ls.map(l => l.sku))];
  for (let i = 0; i < skus.length; i++) for (let j = i + 1; j < skus.length; j++) { const r = pairRule(skus[i], skus[j], rules); if (r !== 'ALLOWED') flags.push({ code: r, pair: [skus[i], skus[j]] }); }
  if (skus.length > 1) for (const f of FACTS) { if (ls.some(l => blank(l[f]))) flags.push({ code: 'FACT_MISSING', fact: f }); else if (new Set(ls.map(l => l[f])).size > 1) flags.push({ code: 'POLICY_UNDECIDED', fact: f }); }
  return flags;
}
function checkDraft(draft, lines, rules) {
  const issues = [];
  for (const c of draft.cartons) { for (const x of c.contents) if (!(Number.isInteger(x.qty) && x.qty > 0)) issues.push({ code: 'BAD_QTY', carton: c.no }); checkCarton(c.contents, lines, rules).forEach(f => issues.push({ carton: c.no, ...f })); }
  if (new Set(draft.cartons.map(c => c.no)).size !== draft.cartons.length) issues.push({ code: 'DUPLICATE_CARTON_NO' });
  for (const l of lines) {
    const packed = draft.cartons.flatMap(c => c.contents).filter(x => x.line_id === l.id).reduce((t, x) => t + x.qty, 0);
    if (packed < l.shipment_qty) issues.push({ code: 'NOT_FULLY_PACKED', line: l.id, qty: l.shipment_qty - packed }); if (packed > l.shipment_qty) issues.push({ code: 'OVER_PACKED', line: l.id, qty: packed - l.shipment_qty });
  }
  return issues;
}
const SURE = new Set(['BAD_QTY', 'DUPLICATE_CARTON_NO', 'OVER_PACKED', 'NOT_FULLY_PACKED', 'FORBIDDEN']);
function confirm(draft, lines, rules, base) {
  if (draft.base_version !== base) return { result: 'STALE_DRAFT' };
  const issues = checkDraft(draft, lines, rules), blocking = issues.filter(i => SURE.has(i.code)), undecided = issues.filter(i => !SURE.has(i.code));
  return blocking.length ? { result: 'FIX_REQUIRED', issues: blocking } : undecided.length ? { result: 'NEEDS_DECISION', issues: undecided } : { result: 'CONFIRMED', writes: ['PACKING_RESULT'] };
}
// Can the existing carton range columns express this packing without splitting a line?
function fitsExistingRange(draft) {
  const by = {}; for (const c of draft.cartons) for (const x of c.contents) (by[x.line_id] = by[x.line_id] || []).push({ no: c.no, qty: x.qty });
  for (const list of Object.values(by)) { list.sort((a, b) => a.no - b.no); if (list.some((x, i) => i && x.no !== list[i - 1].no + 1)) return { fits: false, why: 'NOT_CONTIGUOUS' }; if (new Set(list.map(x => x.qty)).size > 1) return { fits: false, why: 'UNEQUAL_UNITS' }; }
  return { fits: true };
}
const cartonCount = d => ({ real: d.cartons.length, sumOfLines: d.cartons.reduce((t, c) => t + new Set(c.contents.map(x => x.line_id)).size, 0) });
function classify({ skusInCarton, plansInShipment, shipmentsInContainer }) { return { mixedCarton: skusInCarton > 1, consolidatedShipment: plansInShipment > 1, containerConsolidation: shipmentsInContainer > 1 }; }
module.exports = { pairRule, checkCarton, checkDraft, confirm, fitsExistingRange, cartonCount, classify };
