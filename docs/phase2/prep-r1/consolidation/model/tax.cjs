'use strict';
// Synthetic reference model of the B5 contract. It never supplies, sums or recommends a tax rate.
const blank = v => v === null || v === undefined || v === '';
function resolve(db, marketplace_id, sku_id) {
  const ms = db.marketplace_skus.filter(r => r.marketplace_id === marketplace_id && r.sku_id === sku_id);
  if (!ms.length) return { state: 'NOT_LISTED' }; if (ms.length > 1) return { state: 'AMBIGUOUS_LISTING', ids: ms.map(r => r.marketplace_sku_id) };
  const sku = db.sku_details.find(r => r.sku_id === sku_id), mk = db.marketplaces.find(r => r.marketplace_id === marketplace_id), missing = [];
  if (!sku || blank(sku.series_id)) missing.push('series_id'); if (!mk || blank(mk.company_legal_entity_id)) missing.push('company_legal_entity_id');
  if (missing.length) return { state: 'KEY_MISSING', missing };
  const rates = db.tax_referral_rates.filter(r => r.series_id === sku.series_id && r.company_legal_entity_id === mk.company_legal_entity_id);
  if (!rates.length) return { state: 'NO_TAX_ROW' };
  return { state: rates.length === 1 ? 'ONE_ROW' : 'AMBIGUOUS', rates: rates.map(r => ({ tax_rate_id: r.tax_rate_id, duty_country: r.duty_country, country_of_origin: r.country_of_origin, hscode: r.hscode, components: db.tax_rate_components.filter(c => c.tax_rate_id === r.tax_rate_id) })) };
}
function span(r) { const f = blank(r.effective_from) ? -Infinity : Date.parse(r.effective_from), t = blank(r.effective_to) ? Infinity : Date.parse(r.effective_to); return Number.isNaN(f) || Number.isNaN(t) ? null : [f, t]; }
function compareComponents(rows) {
  const out = [];
  for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) {
    const a = rows[i], b = rows[j]; if (a.tax_rate_id !== b.tax_rate_id) continue;
    if (blank(a.component_code) || blank(b.component_code)) { out.push({ code: 'CODE_MISSING', ids: [a.tax_component_id, b.tax_component_id] }); continue; }
    if (a.component_code !== b.component_code) continue;
    const x = span(a), y = span(b), ids = [a.tax_component_id, b.tax_component_id];
    if (!x || !y) { out.push({ code: 'BAD_DATE', ids }); continue; }
    if (x[0] < y[1] && y[0] < x[1]) out.push({ code: 'REVIEW_NEEDED', ids }); else if (x[0] === y[1] || y[0] === x[1]) out.push({ code: 'END_DAY_UNDECIDED', ids });
  }
  return out;
}
const FX = ['fx_rate', 'fx_rate_date'];
function fxUpdate(row, patch) {
  const bad = Object.keys(patch).filter(k => !FX.includes(k)); if (bad.length) return { result: 'REJECTED_FIELDS', bad, row };
  if (!(patch.fx_rate > 0) || blank(patch.fx_rate_date)) return { result: 'REJECTED_VALUE', row };
  return !blank(row.fx_rate_date) && patch.fx_rate_date < row.fx_rate_date ? { result: 'REJECTED_OLDER', row } : { result: 'UPDATED', row: { ...row, ...patch } };
}
function convertAmount(c, fx) { return blank(c.amount_per_unit) || blank(c.amount_currency) || !fx || fx.from !== c.amount_currency ? { state: 'CANNOT_CONVERT' } : { state: 'DISPLAY_ONLY', amount: c.amount_per_unit * fx.rate, currency: fx.to, fx_date: fx.date }; }
function totalRate() { return { state: 'NOT_CALCULATED', why: 'HEADER_VS_COMPONENTS_UNDECIDED' }; }
function planImport(current, incoming) {
  const KEY = ['series_id', 'company_legal_entity_id', 'duty_country', 'country_of_origin', 'hscode', 'effective_from'], RATE = ['duty_rate', 'vat_rate', 'port_tax_rate'], k = r => JSON.stringify(KEY.map(x => r[x] ?? null));
  const seen = new Map(); incoming.forEach(r => seen.set(k(r), (seen.get(k(r)) || 0) + 1));
  return incoming.map((r, i) => {
    const missing = KEY.filter(x => blank(r[x])); if (missing.length) return { row: i, action: 'ERROR', missing }; if (seen.get(k(r)) > 1) return { row: i, action: 'ERROR', why: 'DUPLICATE_IN_FILE' };
    if (typeof r.hscode !== 'string') return { row: i, action: 'ERROR', why: 'HSCODE_NOT_TEXT' };
    const hit = current.filter(c => k(c) === k(r)); if (!hit.length) return { row: i, action: 'NEW' }; if (hit.length > 1) return { row: i, action: 'ERROR', why: 'AMBIGUOUS_TARGET' };
    const cleared = RATE.filter(x => blank(r[x]) && !blank(hit[0][x])); if (cleared.length) return { row: i, action: 'REVIEW', cleared };
    const changed = RATE.filter(x => (r[x] ?? null) !== (hit[0][x] ?? null)); return changed.length ? { row: i, action: 'CHANGE', changed } : { row: i, action: 'SAME' };
  });
}
module.exports = { resolve, compareComponents, fxUpdate, convertAmount, totalRate, planImport };
